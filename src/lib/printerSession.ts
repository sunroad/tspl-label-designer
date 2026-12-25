/**
 * 网页蓝牙打印会话（对齐菜包码打印工站网页打印实现）：
 * - 连接保存在模块级会话中：关闭/重开打印弹窗不断开、不重连；
 * - 记住上次连接的打印机：整页刷新或重新打开后用 getDevices() 找回已授权设备并恢复连接；
 * - 意外断开（休眠、后台回收）自动重连 3 次，仍失败后提示，并在用户点击/聚焦/切回标签页时重试；
 * - 仅在用户主动点击「断开连接」时清除记忆设备。
 */
import {
  bluetoothUnavailableReason,
  connectPrinter,
  describeBluetoothError,
  encodeTSPL,
  getBluetoothApi,
  requestPrinter,
  writeTSPL,
  type AvailabilityChangedEvent,
  type BtDevice,
  type PrinterConnection,
} from './bluetoothPrint';

export type PrintPhase = 'idle' | 'connecting' | 'printing';

export interface AuthorizedPrinter {
  id: string;
  name: string;
  device: BtDevice;
}

export interface PrinterSnapshot {
  unavailable: string | null;
  phase: PrintPhase;
  /** phase 为 connecting 时：true 表示后台自动重连/恢复，用户可随时点击重新连接将其打断 */
  autoConnecting: boolean;
  connected: boolean;
  deviceName: string;
  serviceInfo: string;
  connectedDeviceId: string;
  error: string;
  status: string;
  progress: { sent: number; total: number } | null;
  customUuid: string;
  adapterAvailable: boolean | null;
  authorized: AuthorizedPrinter[];
  refreshing: boolean;
  /** 上次连接的打印机名称（整页刷新后恢复连接前展示） */
  lastDeviceName: string;
}

interface ActiveConnection {
  connection: PrinterConnection;
  onDisconnected: () => void;
}

interface RememberedPrinter {
  id: string;
  name: string;
}

const REMEMBERED_PRINTER_KEY = 'tspl:rememberedPrinter';
const MAX_RECONNECT_ATTEMPTS = 3;
const RECONNECT_DELAYS_MS = [200, 700, 1500];

function readRememberedPrinter(): RememberedPrinter | null {
  try {
    const raw = localStorage.getItem(REMEMBERED_PRINTER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RememberedPrinter> | null;
    if (!parsed || typeof parsed.id !== 'string' || !parsed.id) return null;
    return { id: parsed.id, name: typeof parsed.name === 'string' ? parsed.name : '' };
  } catch {
    return null;
  }
}

function writeRememberedPrinter(device: BtDevice): RememberedPrinter {
  const remembered: RememberedPrinter = { id: device.id, name: device.name || '未命名蓝牙设备' };
  try {
    localStorage.setItem(REMEMBERED_PRINTER_KEY, JSON.stringify(remembered));
  } catch {
    /* 私密模式等不可写时忽略，内存会话仍保持 */
  }
  return remembered;
}

function clearRememberedPrinter(): void {
  try {
    localStorage.removeItem(REMEMBERED_PRINTER_KEY);
  } catch {
    /* 忽略 */
  }
}

let state: PrinterSnapshot = {
  unavailable: null,
  phase: 'idle',
  autoConnecting: false,
  connected: false,
  deviceName: '',
  serviceInfo: '',
  connectedDeviceId: '',
  error: '',
  status: '',
  progress: null,
  customUuid: '',
  adapterAvailable: null,
  authorized: [],
  refreshing: false,
  lastDeviceName: '',
};

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function patch(partial: Partial<PrinterSnapshot>): void {
  state = { ...state, ...partial };
  emit();
}

export function getPrinterSnapshot(): PrinterSnapshot {
  return state;
}

export function subscribePrinter(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

let active: ActiveConnection | null = null;
let started = false;
/** 会话代号：重新连接/主动断开/自动恢复时递增，用来作废仍在进行的旧连接与重试 */
let session = 0;
let reconnectTimer = 0;
let restoring = false;
let gestureRetryArmed = false;
/** 当前会话正在连接/使用的设备；旧会话收尾时若该设备已被新会话接管，不断开共享的 GATT 连接 */
let currentDevice: BtDevice | null = null;

function clearReconnectTimer(): void {
  if (reconnectTimer) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = 0;
  }
}

function beginSession(): number {
  session += 1;
  clearReconnectTimer();
  restoring = false;
  return session;
}

function disconnectActive(): void {
  if (!active) return;
  const current = active;
  active = null;
  try {
    current.connection.device.removeEventListener('gattserverdisconnected', current.onDisconnected);
  } catch {
    /* 忽略 */
  }
  current.connection.disconnect();
}

function markConnected(connection: PrinterConnection, status: string): void {
  currentDevice = connection.device;
  const remembered = writeRememberedPrinter(connection.device);
  patch({
    connected: true,
    deviceName: remembered.name,
    lastDeviceName: remembered.name,
    connectedDeviceId: connection.device.id,
    serviceInfo: `服务 ${connection.serviceUuid} · 特征 ${connection.characteristic.uuid}`,
    phase: 'idle',
    autoConnecting: false,
    error: '',
    status,
    progress: null,
  });
  disarmGestureRetry();
}

function bindConnection(connection: PrinterConnection, token: number): void {
  const onDisconnected = (): void => {
    if (token !== session) return;
    if (!active || active.connection !== connection) return;
    try {
      connection.device.removeEventListener('gattserverdisconnected', onDisconnected);
    } catch {
      /* 忽略 */
    }
    active = null;
    void handleUnexpectedDisconnect(connection.device, token);
  };
  connection.device.addEventListener('gattserverdisconnected', onDisconnected);
  active = { connection, onDisconnected };
}

/** 意外断开时先自动重连，重试耗尽后才显示未连接 */
async function handleUnexpectedDisconnect(device: BtDevice, token: number): Promise<void> {
  if (token !== session) return;
  patch({
    connected: false,
    deviceName: '',
    serviceInfo: '',
    connectedDeviceId: '',
    progress: null,
    error: '',
    phase: 'connecting',
    autoConnecting: true,
    status: '打印机连接已断开，正在自动重连…',
  });
  await reconnectOnce(device, token, 0);
}

async function reconnectOnce(device: BtDevice, token: number, attempt: number): Promise<void> {
  if (token !== session) return;
  currentDevice = device;
  try {
    const connection = await connectPrinter(device);
    if (token !== session) {
      if (currentDevice !== connection.device) {
        try { connection.disconnect(); } catch { /* 忽略 */ }
      }
      return;
    }
    bindConnection(connection, token);
    markConnected(connection, '已重新连接打印机，可直接点击「打印标签」。');
    void refreshAuthorizedDevices();
  } catch {
    if (token !== session) return;
    if (attempt < MAX_RECONNECT_ATTEMPTS - 1) {
      const delay = RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)];
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = 0;
        void reconnectOnce(device, token, attempt + 1);
      }, delay);
      return;
    }
    currentDevice = null;
    patch({
      connected: false,
      deviceName: '',
      serviceInfo: '',
      connectedDeviceId: '',
      phase: 'idle',
      autoConnecting: false,
      progress: null,
      status: '',
      error: '打印机连接已断开，自动重连失败；请确认打印机已开机，然后重新点击「选择蓝牙打印机」。',
      lastDeviceName: readRememberedPrinter()?.name || state.lastDeviceName,
    });
    armGestureRetry();
  }
}

/** 刷新浏览器已授权过的蓝牙设备列表 */
export async function refreshAuthorizedDevices(): Promise<void> {
  const api = getBluetoothApi();
  if (!api?.getDevices) {
    patch({ authorized: [] });
    return;
  }
  patch({ refreshing: true });
  try {
    const devices = await api.getDevices();
    patch({
      authorized: devices.map((device) => ({
        id: device.id,
        name: device.name || '未命名蓝牙设备',
        device,
      })),
    });
  } catch {
    patch({ authorized: [] });
  } finally {
    patch({ refreshing: false });
  }
}

async function connectWith(open: () => Promise<PrinterConnection>, pendingStatus: string, target?: BtDevice): Promise<void> {
  // 用户发起的连接可打断后台自动重连/恢复；仅在另一个用户连接进行中时忽略重复点击
  if (state.unavailable || state.phase === 'printing') return;
  if (state.phase === 'connecting' && !state.autoConnecting) return;
  const token = beginSession();
  clearRememberedPrinter();
  disconnectActive();
  currentDevice = target ?? null;
  patch({
    lastDeviceName: '',
    error: '',
    status: pendingStatus,
    phase: 'connecting',
    autoConnecting: false,
    connected: false,
    deviceName: '',
    serviceInfo: '',
    connectedDeviceId: '',
    progress: null,
  });

  let connection: PrinterConnection;
  try {
    connection = await open();
  } catch (err) {
    if (token !== session) return;
    currentDevice = null;
    const info = describeBluetoothError(err);
    patch({
      phase: 'idle',
      error: info.cancelled ? '' : info.message,
      status: info.cancelled ? '未选择设备：如需连接，请重新点击「选择蓝牙打印机」；若列表为空，请查看下方「看不到蓝牙设备？」中的常见原因' : '',
    });
    return;
  }
  if (token !== session) {
    if (currentDevice !== connection.device) {
      try { connection.disconnect(); } catch { /* 忽略 */ }
    }
    return;
  }
  bindConnection(connection, token);
  markConnected(connection, '已连接打印机，点击「打印标签」发送当前标签');
  void refreshAuthorizedDevices();
}

/**
 * 恢复上次连接的打印机：
 * 同一页面内直接用已有 BluetoothDevice 连接；整页刷新/重新打开后通过 getDevices() 找回已授权设备再连接。
 */
async function restoreRememberedPrinter(): Promise<void> {
  if (restoring || active || state.connected) return;
  if (state.unavailable || state.phase !== 'idle') return;
  const remembered = readRememberedPrinter();
  if (!remembered) return;
  patch({ lastDeviceName: remembered.name });
  const api = getBluetoothApi();
  if (!api?.getDevices) return;

  const token = beginSession();
  restoring = true;
  patch({ phase: 'connecting', autoConnecting: true, error: '', status: `正在恢复上次连接的打印机「${remembered.name}」…` });
  try {
    const devices = await api.getDevices();
    if (token !== session) return;
    const device = devices.find((item) => item.id === remembered.id);
    if (!device) {
      patch({ phase: 'idle', autoConnecting: false, status: '' });
      return;
    }
    await reconnectOnce(device, token, 0);
  } catch (err) {
    if (token !== session) return;
    const info = describeBluetoothError(err);
    patch({ phase: 'idle', autoConnecting: false, connected: false, status: '', error: info.message });
    armGestureRetry();
  } finally {
    if (token === session) restoring = false;
  }
}

/** 弹出浏览器设备选择器并连接打印机；必须在用户点击事件中同步调用 */
export function openPrinterChooser(): void {
  void connectWith(
    () => requestPrinter(state.customUuid),
    '请在浏览器弹出的设备列表中选择蓝牙打印机…',
  );
}

/** 连接「已授权设备」列表中的设备 */
export function connectAuthorizedPrinter(device: BtDevice): void {
  void connectWith(
    () => connectPrinter(device),
    `正在连接「${device.name || '未命名蓝牙设备'}」…`,
    device,
  );
}

/** 主动断开当前打印机，并清除记忆设备（不再自动重连） */
export function disconnectPrinter(): void {
  if (state.phase === 'printing') return;
  beginSession();
  currentDevice = null;
  disconnectActive();
  clearRememberedPrinter();
  patch({
    connected: false,
    deviceName: '',
    serviceInfo: '',
    connectedDeviceId: '',
    lastDeviceName: '',
    progress: null,
    error: '',
    phase: 'idle',
    status: '已断开蓝牙打印机连接。',
  });
  disarmGestureRetry();
}

export function setCustomPrinterUuid(uuid: string): void {
  patch({ customUuid: uuid });
}

/** 向已连接打印机发送 TSPL 指令字节流 */
export async function sendTspl(tspl: string): Promise<{ ok: boolean; message: string }> {
  if (state.phase === 'connecting') {
    return { ok: false, message: '正在连接蓝牙打印机，请稍候重试。' };
  }
  if (!active || state.phase !== 'idle') {
    return { ok: false, message: '打印机尚未就绪，请先连接蓝牙打印机。' };
  }
  if (!active.connection.device.gatt?.connected) {
    const device = active.connection.device;
    const token = session;
    disconnectActive();
    patch({
      connected: false,
      deviceName: '',
      serviceInfo: '',
      connectedDeviceId: '',
      phase: 'connecting',
      autoConnecting: true,
      error: '',
      progress: null,
      status: '打印机连接已断开，正在自动重连…',
    });
    void reconnectOnce(device, token, 0);
    return { ok: false, message: '打印机连接已断开，正在自动重连，请稍后重试。' };
  }
  let data: Uint8Array<ArrayBuffer>;
  try {
    data = encodeTSPL(tspl);
  } catch (err) {
    const message = err instanceof Error ? err.message : '生成打印数据失败';
    patch({ error: message });
    return { ok: false, message };
  }
  if (!data.length) {
    const message = '打印指令为空，无法发送。';
    patch({ error: message });
    return { ok: false, message };
  }
  const connection = active.connection;
  patch({ error: '', status: '', phase: 'printing', progress: { sent: 0, total: data.length } });
  try {
    await writeTSPL(connection.characteristic, data, {
      onProgress: (sent, total) => patch({ progress: { sent, total } }),
    });
    const message = `已发送 ${data.length} 字节到「${state.deviceName || '打印机'}」，请检查出纸。`;
    patch({ phase: 'idle', status: message });
    return { ok: true, message };
  } catch (err) {
    const info = describeBluetoothError(err);
    patch({ phase: 'idle', error: info.message });
    return { ok: false, message: info.message };
  }
}

function disarmGestureRetry(): void {
  if (!gestureRetryArmed) return;
  gestureRetryArmed = false;
  document.removeEventListener('pointerdown', onGestureRetry, true);
  document.removeEventListener('keydown', onGestureRetry, true);
}

function armGestureRetry(): void {
  if (gestureRetryArmed || typeof document === 'undefined') return;
  gestureRetryArmed = true;
  document.addEventListener('pointerdown', onGestureRetry, true);
  document.addEventListener('keydown', onGestureRetry, true);
}

function onGestureRetry(): void {
  disarmGestureRetry();
  void restoreRememberedPrinter();
}

function retryRememberedOnWake(): void {
  if (active || state.connected || state.phase !== 'idle' || restoring) return;
  void restoreRememberedPrinter();
}

function onVisibilityChange(): void {
  if (document.visibilityState === 'visible') retryRememberedOnWake();
}

function onWindowFocus(): void {
  retryRememberedOnWake();
}

/** 应用启动/打开打印弹窗时启动蓝牙会话（读取授权列表、适配器状态，并在未连接时恢复上次打印机） */
export function startPrinterSession(): void {
  const unavailable = bluetoothUnavailableReason();
  if (state.unavailable !== unavailable) patch({ unavailable });
  if (!started) {
    started = true;
    if (!unavailable) {
      window.addEventListener('focus', onWindowFocus);
      window.addEventListener('pageshow', retryRememberedOnWake);
      document.addEventListener('visibilitychange', onVisibilityChange);
      void refreshAuthorizedDevices();
      const api = getBluetoothApi();
      api?.getAvailability?.().then((available) => {
        patch({ adapterAvailable: available });
      }).catch(() => {
        /* 不支持检测时保持未知 */
      });
      const onAvailabilityChanged = (event: AvailabilityChangedEvent): void => {
        patch({ adapterAvailable: event.value });
      };
      api?.addEventListener?.('availabilitychanged', onAvailabilityChanged);
    }
  }
  if (!unavailable && !active && !restoring && state.phase === 'idle' && readRememberedPrinter()) {
    void restoreRememberedPrinter();
  }
}

/**
 * 工具栏打印按钮点击：打开弹窗并直接触发浏览器设备选择器（与菜包码打印工站「设置」一致）。
 * 必须在点击事件中同步调用，requestDevice 需要用户手势；已连接或正在恢复时只打开弹窗。
 */
export function openPrintDialog(): void {
  startPrinterSession();
  if (state.unavailable) return;
  if (!state.connected && state.phase === 'idle') openPrinterChooser();
}

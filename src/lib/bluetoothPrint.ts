/**
 * Web Bluetooth（BLE GATT）打印：把 TSPL 指令分片写入打印机可写特征。
 * 仅 Chrome / Edge（桌面与 Android）支持；经典蓝牙 SPP 打印机无法通过网页连接。
 * 编码与写入节奏对齐佳博 webpage-serial-sdk/bluetooth-printer.html：
 * GBK 编码、CRLF 行尾、带响应写入按 100 字节分片并间隔 50ms。
 */
import { encodeGbk } from './gbk';
import { parseBitmapHexStrict } from './bitmap';

/** 无响应写入的单包负载：BLE 未协商 MTU 时 ATT 有效负载上限为 20 字节 */
export const BLE_CHUNK_SIZE = 20;
/** 带响应写入的分片大小：Chrome 的 writeValue 会自动按 MTU 拆包 */
export const RESPONSE_CHUNK_SIZE = 100;
const WRITE_DELAY_MS = 50;
/** 单次 GATT 连接超时：打印机不在附近时 gatt.connect() 可能长时间不返回，超时后释放以便重试 */
export const CONNECT_TIMEOUT_MS = 10000;

/** 常见 BLE 串口透传 / 标签打印机服务；requestDevice 时必须声明才能访问其特征 */
export const COMMON_PRINTER_SERVICES: { uuid: string; label: string }[] = [
  { uuid: '000018f0-0000-1000-8000-00805f9b34fb', label: 'BLE 串口透传 (18F0)' },
  { uuid: '0000ffe0-0000-1000-8000-00805f9b34fb', label: '串口透传 (FFE0)' },
  { uuid: '0000ff00-0000-1000-8000-00805f9b34fb', label: '打印机服务 (FF00)' },
  { uuid: '0000fff0-0000-1000-8000-00805f9b34fb', label: '打印机服务 (FFF0)' },
  { uuid: '0000fee7-0000-1000-8000-00805f9b34fb', label: '打印机服务 (FEE7)' },
  { uuid: '0000ff80-0000-1000-8000-00805f9b34fb', label: '打印机服务 (FF80)' },
  { uuid: '49535343-fe7d-4ae5-8fa9-9fafd205e455', label: 'Microchip 串口透传' },
  { uuid: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', label: '热敏打印机 (E7810A71)' },
  { uuid: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f', label: '打印机服务 (BEF8D6C9)' },
];

/** 常见可写特征，特征不唯一时优先选择 */
const PREFERRED_WRITE_CHARACTERISTICS: Record<string, true> = {
  '00002af0-0000-1000-8000-00805f9b34fb': true,
  '0000ffe1-0000-1000-8000-00805f9b34fb': true,
  '0000ff02-0000-1000-8000-00805f9b34fb': true,
  '0000fff2-0000-1000-8000-00805f9b34fb': true,
  '0000ff01-0000-1000-8000-00805f9b34fb': true,
  '0000fee8-0000-1000-8000-00805f9b34fb': true,
  '0000fee9-0000-1000-8000-00805f9b34fb': true,
  '49535343-8841-43f4-a8d4-ecbe34729bb3': true,
  'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f': true,
};

// Web Bluetooth 不在 TypeScript 内置 DOM 类型中，这里声明用到的最小接口
export interface BtCharacteristicProperties {
  write: boolean;
  writeWithoutResponse: boolean;
}

export interface BtCharacteristic {
  uuid: string;
  properties: BtCharacteristicProperties;
  writeValue(value: BufferSource): Promise<void>;
  writeValueWithoutResponse(value: BufferSource): Promise<void>;
}

export interface BtService {
  uuid: string;
  getCharacteristics(): Promise<BtCharacteristic[]>;
}

export interface BtServer {
  readonly connected: boolean;
  connect(): Promise<BtServer>;
  disconnect(): void;
  getPrimaryServices(): Promise<BtService[]>;
}

export interface BtDevice {
  readonly id: string;
  readonly name?: string;
  readonly gatt?: BtServer;
  addEventListener(type: 'gattserverdisconnected', listener: () => void): void;
  removeEventListener(type: 'gattserverdisconnected', listener: () => void): void;
}

export interface AvailabilityChangedEvent {
  value: boolean;
}

export interface BluetoothApi {
  requestDevice(options: { acceptAllDevices: boolean; optionalServices: string[] }): Promise<BtDevice>;
  /** 已授权设备列表（仅浏览器此前授权过的设备，不是扫描结果） */
  getDevices?(): Promise<BtDevice[]>;
  /** 蓝牙适配器是否可用（系统蓝牙关闭或无权限时为 false） */
  getAvailability?(): Promise<boolean>;
  addEventListener?(type: 'availabilitychanged', listener: (event: AvailabilityChangedEvent) => void): void;
  removeEventListener?(type: 'availabilitychanged', listener: (event: AvailabilityChangedEvent) => void): void;
}

export function getBluetoothApi(): BluetoothApi | null {
  if (typeof navigator === 'undefined') return null;
  return (navigator as Navigator & { bluetooth?: BluetoothApi }).bluetooth ?? null;
}

/** 返回当前环境无法使用蓝牙打印的原因；null 表示可用 */
export function bluetoothUnavailableReason(): string | null {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return '当前页面不是安全上下文：蓝牙打印需要在 HTTPS 或 localhost 下访问';
  }
  if (!getBluetoothApi()) {
    return '当前浏览器不支持 Web Bluetooth，请使用桌面版 Chrome / Edge 或 Android Chrome';
  }
  return null;
}

/**
 * 规范化服务 UUID：支持 4 位（18f0）、8 位、带 0x 前缀，或完整 128 位 UUID。
 * 简写按蓝牙基础 UUID 0000xxxx-0000-1000-8000-00805f9b34fb 展开。
 */
export function normalizeUuid(input: string): string {
  const raw = input.trim().toLowerCase().replace(/^0x/, '');
  if (/^[0-9a-f]{4}$/.test(raw)) return `0000${raw}-0000-1000-8000-00805f9b34fb`;
  if (/^[0-9a-f]{8}$/.test(raw)) return `${raw}-0000-1000-8000-00805f9b34fb`;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(raw)) return raw;
  throw new Error('自定义服务 UUID 格式不正确：请输入 4 位十六进制（如 18f0）或完整 128 位 UUID');
}

export function chunkBytes(data: Uint8Array, size: number = BLE_CHUNK_SIZE): Uint8Array<ArrayBuffer>[] {
  const step = Math.max(1, Math.floor(size));
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  for (let offset = 0; offset < data.length; offset += step) {
    chunks.push(data.slice(offset, offset + step));
  }
  return chunks;
}

const CRLF = new Uint8Array([0x0d, 0x0a]);
/** BITMAP 行：前 5 个参数 + 逗号后为十六进制点阵数据（文本表示） */
const BITMAP_LINE = /^(\s*BITMAP\s+[^,]+,[^,]+,[^,]+,[^,]+,[^,]+,)(.*)$/i;

/**
 * 把 TSPL 文本编码为打印机字节流：GBK 编码、行尾统一为 CRLF，并以 CRLF 结尾。
 * TSPL 按行解析指令，最后一条 PRINT 没有行尾结束符时打印机不会执行出纸；
 * 佳博等国产 TSPL 打印机按 GBK 解析中文，UTF-8 会乱码；GBK 不支持的字符输出 '?'。
 * BITMAP 行的点阵数据在文本中为十六进制，发送时还原为原始字节（可含 0x00/0x0A 等）。
 */
export function encodeTSPL(text: string): Uint8Array<ArrayBuffer> {
  const normalized = text.replace(/\r\n|\r/g, '\n');
  if (!normalized) return new Uint8Array(0);
  const body = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  const push = (bytes: Uint8Array<ArrayBuffer>): void => {
    parts.push(bytes);
    total += bytes.length;
  };
  for (const line of body.split('\n')) {
    const bitmap = line.match(BITMAP_LINE);
    if (bitmap) {
      const data = parseBitmapHexStrict(bitmap[2]);
      if (!data) throw new Error('BITMAP 点阵数据无效：应为非空、偶数位十六进制字符串');
      push(encodeGbk(bitmap[1]));
      push(data);
    } else {
      push(encodeGbk(line));
    }
    push(CRLF);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** 从已授权的 GATT 服务里挑选可写特征；优先常见打印特征与带响应的写入 */
export async function findWritableCharacteristic(
  services: BtService[],
): Promise<{ serviceUuid: string; characteristic: BtCharacteristic }> {
  const candidates: { serviceUuid: string; characteristic: BtCharacteristic; score: number }[] = [];
  for (const service of services) {
    let characteristics: BtCharacteristic[];
    try {
      characteristics = await service.getCharacteristics();
    } catch {
      continue; // 个别服务不可读，跳过
    }
    for (const characteristic of characteristics) {
      const { write, writeWithoutResponse } = characteristic.properties;
      if (!write && !writeWithoutResponse) continue;
      const score = (PREFERRED_WRITE_CHARACTERISTICS[characteristic.uuid] ? 4 : 0)
        + (write ? 2 : 0) + (writeWithoutResponse ? 1 : 0);
      candidates.push({ serviceUuid: service.uuid, characteristic, score });
    }
  }
  if (!candidates.length) {
    throw new Error('未找到可写入的蓝牙特征：该设备可能不支持 BLE 串口透传，或需要填写打印机的自定义服务 UUID');
  }
  candidates.sort((a, b) => b.score - a.score);
  const { serviceUuid, characteristic } = candidates[0];
  return { serviceUuid, characteristic };
}

export interface PrinterConnection {
  device: BtDevice;
  serviceUuid: string;
  characteristic: BtCharacteristic;
  disconnect(): void;
}

/** 同一设备正在进行的 GATT 连接：自动重连与用户点击连接共用同一次尝试，避免互相取消 */
const pendingConnects = new WeakMap<BtDevice, Promise<BtServer>>();

function connectGatt(device: BtDevice, gatt: BtServer): Promise<BtServer> {
  const pending = pendingConnects.get(device);
  if (pending) return pending;
  let attempt: Promise<BtServer>;
  attempt = gatt.connect().finally(() => {
    if (pendingConnects.get(device) === attempt) pendingConnects.delete(device);
  });
  pendingConnects.set(device, attempt);
  return attempt;
}

function connectWithTimeout(device: BtDevice, gatt: BtServer): Promise<BtServer> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (!gatt.connected) {
        try { gatt.disconnect(); } catch { /* 忽略 */ }
      }
      reject(new Error(`蓝牙连接超时（${CONNECT_TIMEOUT_MS / 1000} 秒）：请确认打印机已开机、在附近，且未被其他设备连接`));
    }, CONNECT_TIMEOUT_MS);
    connectGatt(device, gatt).then((server) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      resolve(server);
    }, (error) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

export async function connectPrinter(device: BtDevice): Promise<PrinterConnection> {
  const gatt = device.gatt;
  if (!gatt) throw new Error('该蓝牙设备不支持 GATT 连接');
  const server = gatt.connected ? gatt : await connectWithTimeout(device, gatt);
  try {
    const services = await server.getPrimaryServices();
    if (!services.length) {
      throw new Error('设备没有可访问的打印服务：若打印机使用自定义服务，请在高级选项填写服务 UUID 后重新选择设备');
    }
    const { serviceUuid, characteristic } = await findWritableCharacteristic(services);
    return {
      device,
      serviceUuid,
      characteristic,
      disconnect: () => {
        try { server.disconnect(); } catch { /* 已断开 */ }
      },
    };
  } catch (error) {
    try { server.disconnect(); } catch { /* 忽略清理失败 */ }
    throw error;
  }
}

/** 弹出浏览器设备选择器并连接打印机；customServiceInput 为空时只探测常见打印服务 */
export async function requestPrinter(customServiceInput?: string): Promise<PrinterConnection> {
  const api = getBluetoothApi();
  if (!api) throw new Error('当前浏览器不支持 Web Bluetooth');
  const optionalServices = COMMON_PRINTER_SERVICES.map((service) => service.uuid);
  if (customServiceInput?.trim()) {
    const custom = normalizeUuid(customServiceInput);
    if (!optionalServices.includes(custom)) optionalServices.unshift(custom);
  }
  const device = await api.requestDevice({ acceptAllDevices: true, optionalServices });
  return connectPrinter(device);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface WriteOptions {
  chunkSize?: number;
  /** 每包之间的间隔 */
  delayMs?: number;
  onProgress?: (sent: number, total: number) => void;
}

/**
 * 分片写入 TSPL 数据。带响应写入（佳博 SDK 路径）按 100 字节分片并逐包等待响应；
 * 仅支持无响应写入的特征按 20 字节分片，避免超过未协商 MTU 的 ATT 负载上限。
 */
export async function writeTSPL(
  characteristic: BtCharacteristic,
  data: Uint8Array,
  options: WriteOptions = {},
): Promise<void> {
  const useResponse = characteristic.properties.write;
  const chunkSize = options.chunkSize ?? (useResponse ? RESPONSE_CHUNK_SIZE : BLE_CHUNK_SIZE);
  const delayMs = options.delayMs ?? WRITE_DELAY_MS;
  let sent = 0;
  for (const chunk of chunkBytes(data, chunkSize)) {
    if (useResponse) await characteristic.writeValue(chunk);
    else await characteristic.writeValueWithoutResponse(chunk);
    sent += chunk.length;
    options.onProgress?.(sent, data.length);
    // 留出时间让打印机缓冲区消费当前包（含末尾 PRINT 指令）
    await sleep(delayMs);
  }
}

export interface BluetoothErrorInfo {
  /** 用户在系统选择器中取消 */
  cancelled: boolean;
  message: string;
}

export function describeBluetoothError(error: unknown): BluetoothErrorInfo {
  if (error instanceof DOMException) {
    switch (error.name) {
      case 'NotFoundError':
        return { cancelled: true, message: '未选择设备（若设备列表为空，请查看「看不到蓝牙设备？」中的常见原因）' };
      case 'SecurityError':
        return { cancelled: false, message: '蓝牙访问被安全策略拦截：请通过 HTTPS 或 localhost 访问，并允许浏览器使用蓝牙' };
      case 'NotAllowedError':
        return { cancelled: false, message: '蓝牙权限被拒绝，请在浏览器站点设置中允许蓝牙后重试' };
      case 'NotSupportedError':
        return { cancelled: false, message: '当前浏览器或设备不支持 Web Bluetooth，请使用桌面版 Chrome / Edge 或 Android Chrome' };
      case 'NetworkError':
        return { cancelled: false, message: '蓝牙连接失败：请确认打印机已开机、在附近且未被其他设备连接' };
      case 'InvalidStateError':
        return { cancelled: false, message: '系统蓝牙未开启或蓝牙适配器不可用' };
      case 'AbortError':
        return { cancelled: false, message: '蓝牙连接已中断，请重试' };
    }
  }
  if (error instanceof Error && error.message) return { cancelled: false, message: error.message };
  return { cancelled: false, message: '蓝牙操作失败，请重试' };
}

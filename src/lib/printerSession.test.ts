import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BtCharacteristic, BtDevice, BtServer } from './bluetoothPrint';
import { connectAuthorizedPrinter, getPrinterSnapshot, sendTspl } from './printerSession';

function makePrinter() {
  const pending: { resolve?: (server: BtServer) => void } = {};
  const characteristic: BtCharacteristic = {
    uuid: '00002af0-0000-1000-8000-00805f9b34fb',
    properties: { write: true, writeWithoutResponse: false },
    writeValue: vi.fn(async () => {}),
    writeValueWithoutResponse: vi.fn(async () => {}),
  };
  const gatt = {
    connected: false,
    connect: vi.fn(() => {
      if (gatt.connected) return Promise.resolve(gatt as unknown as BtServer);
      return new Promise<BtServer>((resolve) => { pending.resolve = resolve; });
    }),
    disconnect: vi.fn(() => { gatt.connected = false; }),
    getPrimaryServices: vi.fn(async () => [{
      uuid: '000018f0-0000-1000-8000-00805f9b34fb',
      getCharacteristics: async () => [characteristic],
    }]),
  };
  const device = {
    id: 'printer-1',
    name: 'GP-M322P_5D9D_BLE',
    gatt,
    addEventListener: () => {},
    removeEventListener: () => {},
  } as unknown as BtDevice;
  const acceptConnection = () => {
    gatt.connected = true;
    pending.resolve?.(gatt as unknown as BtServer);
    pending.resolve = undefined;
  };
  return { device, gatt, acceptConnection };
}

async function flush() {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('window', {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    addEventListener: () => {},
    removeEventListener: () => {},
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('自动重连卡住时，点击已授权设备的「连接」立即接管并完成连接', async () => {
  const { device, gatt, acceptConnection } = makePrinter();
  vi.stubGlobal('navigator', {
    bluetooth: { getDevices: async () => [device], getAvailability: async () => true },
  });

  // 首次连接成功
  connectAuthorizedPrinter(device);
  acceptConnection();
  await flush();
  expect(getPrinterSnapshot().connected).toBe(true);
  expect(getPrinterSnapshot().autoConnecting).toBe(false);

  // 打印机断电：写入时发现链路断开，进入自动重连（gatt.connect 挂起不返回）
  gatt.connected = false;
  const result = await sendTspl('SIZE 40 mm,30 mm\r\n');
  expect(result.ok).toBe(false);
  await flush();
  expect(getPrinterSnapshot().phase).toBe('connecting');
  expect(getPrinterSnapshot().autoConnecting).toBe(true);

  // 用户在自动重连中点击「连接」：必须打断自动重连并发起用户连接，而不是被忽略
  connectAuthorizedPrinter(device);
  await flush();
  expect(getPrinterSnapshot().phase).toBe('connecting');
  expect(getPrinterSnapshot().autoConnecting).toBe(false);
  expect(getPrinterSnapshot().status).toContain('正在连接');

  acceptConnection();
  await flush();
  const snapshot = getPrinterSnapshot();
  expect(snapshot.connected).toBe(true);
  expect(snapshot.phase).toBe('idle');
  expect(snapshot.autoConnecting).toBe(false);
  expect(snapshot.status).toContain('已连接');
  // 旧自动重连收尾不得断开新会话共享的 GATT 连接
  expect(gatt.connected).toBe(true);
});

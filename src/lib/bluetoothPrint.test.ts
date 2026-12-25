import { expect, it, vi } from 'vitest';
import {
  chunkBytes,
  encodeTSPL,
  findWritableCharacteristic,
  normalizeUuid,
  writeTSPL,
  type BtCharacteristic,
  type BtService,
} from './bluetoothPrint';

function characteristic(uuid: string, properties: Partial<BtCharacteristic['properties']> = {}): BtCharacteristic {
  return {
    uuid,
    properties: { write: false, writeWithoutResponse: false, ...properties },
    writeValue: vi.fn(async () => {}),
    writeValueWithoutResponse: vi.fn(async () => {}),
  };
}

function service(uuid: string, characteristics: BtCharacteristic[]): BtService {
  return { uuid, getCharacteristics: async () => characteristics };
}

it('UUID 简写展开为蓝牙基础 UUID，完整 UUID 原样返回', () => {
  expect(normalizeUuid('18F0')).toBe('000018f0-0000-1000-8000-00805f9b34fb');
  expect(normalizeUuid(' 0xffe0 ')).toBe('0000ffe0-0000-1000-8000-00805f9b34fb');
  expect(normalizeUuid('12345678')).toBe('12345678-0000-1000-8000-00805f9b34fb');
  expect(normalizeUuid('49535343-FE7D-4AE5-8FA9-9FAFD205E455')).toBe('49535343-fe7d-4ae5-8fa9-9fafd205e455');
  expect(() => normalizeUuid('18f')).toThrow(/UUID/);
});

it('TSPL 数据按 20 字节分片，整倍数不产生空包', () => {
  const data = new TextEncoder().encode('A'.repeat(45));
  expect(chunkBytes(data).map((chunk) => chunk.length)).toEqual([20, 20, 5]);
  expect(chunkBytes(new Uint8Array(40)).map((chunk) => chunk.length)).toEqual([20, 20]);
  expect(chunkBytes(new Uint8Array(0))).toEqual([]);
});

it('优先选择常见打印特征，其次带响应写入，忽略只读特征', async () => {
  const notifyOnly = characteristic('00002af1-0000-1000-8000-00805f9b34fb');
  const plain = characteristic('0000abcd-0000-1000-8000-00805f9b34fb', { writeWithoutResponse: true });
  const known = characteristic('00002af0-0000-1000-8000-00805f9b34fb', { writeWithoutResponse: true });
  const readable = characteristic('0000ff01-0000-1000-8000-00805f9b34fb', { write: true });
  const { characteristic: chosen } = await findWritableCharacteristic([
    service('0000ffe0-0000-1000-8000-00805f9b34fb', [notifyOnly]),
    service('0000ff00-0000-1000-8000-00805f9b34fb', [plain]),
    service('000018f0-0000-1000-8000-00805f9b34fb', [known, readable]),
  ]);
  expect(chosen).toBe(readable);
  await expect(findWritableCharacteristic([service('x', [notifyOnly])])).rejects.toThrow(/未找到可写入的蓝牙特征/);
});

it('TSPL 按 GBK 编码并统一为 CRLF 行尾，以 CRLF 结束命令流，GBK 外字符输出问号', () => {
  expect(Array.from(encodeTSPL('A\n中文'))).toEqual([0x41, 0x0d, 0x0a, 0xd6, 0xd0, 0xce, 0xc4, 0x0d, 0x0a]);
  expect(Array.from(encodeTSPL('A\r\nB\rC'))).toEqual([0x41, 0x0d, 0x0a, 0x42, 0x0d, 0x0a, 0x43, 0x0d, 0x0a]);
  expect(Array.from(encodeTSPL('A\r\n'))).toEqual([0x41, 0x0d, 0x0a]);
  expect(Array.from(encodeTSPL('😀'))).toEqual([0x3f, 0x3f, 0x0d, 0x0a]);
  expect(Array.from(encodeTSPL(''))).toEqual([]);
});

it('带响应写入按 100 字节分片，无响应写入按 20 字节分片并回报进度', async () => {
  const payload = new TextEncoder().encode('B'.repeat(130));
  const withResponse = characteristic('w', { write: true, writeWithoutResponse: true });
  const progress: number[] = [];
  await writeTSPL(withResponse, payload, { delayMs: 0, onProgress: (sent) => progress.push(sent) });
  expect(withResponse.writeValue).toHaveBeenCalledTimes(2);
  expect(vi.mocked(withResponse.writeValue).mock.calls.map(([chunk]) => (chunk as Uint8Array).length)).toEqual([100, 30]);
  expect(withResponse.writeValueWithoutResponse).not.toHaveBeenCalled();
  expect(progress).toEqual([100, 130]);

  const withoutResponse = characteristic('n', { writeWithoutResponse: true });
  const sent: Uint8Array[] = [];
  vi.mocked(withoutResponse.writeValueWithoutResponse).mockImplementation(async (chunk) => {
    sent.push(new Uint8Array(chunk as Uint8Array));
  });
  await writeTSPL(withoutResponse, payload, { delayMs: 0 });
  expect(sent.map((chunk) => chunk.length)).toEqual([20, 20, 20, 20, 20, 20, 10]);
  const joined = new Uint8Array(130);
  let offset = 0;
  for (const chunk of sent) { joined.set(chunk, offset); offset += chunk.length; }
  expect(new TextDecoder().decode(joined)).toBe('B'.repeat(130));
});

/**
 * GBK 编码工具：打印机按 GBK 解析中文 TSPL。
 * 通过浏览器内置 GBK 解码器反推「字符 → GBK 双字节」表，避免引入外部编码库。
 * 与菜包码打印工站网页蓝牙打印保持同一实现。
 */
let gbkTable: Map<string, number> | null | undefined;

function getGbkTable(): Map<string, number> | null {
  if (gbkTable !== undefined) return gbkTable;
  try {
    const decoder = new TextDecoder('gbk', { fatal: true });
    const table = new Map<string, number>();
    for (let lead = 0x81; lead <= 0xfe; lead++) {
      for (let trail = 0x40; trail <= 0xfe; trail++) {
        if (trail === 0x7f) continue;
        try {
          const char = decoder.decode(new Uint8Array([lead, trail]));
          if (char.length === 1 && !table.has(char)) table.set(char, (lead << 8) | trail);
        } catch {
          /* 未定义码位 */
        }
      }
    }
    gbkTable = table;
  } catch {
    // 极旧内核无 GBK 解码器：交由 encodeGbk 给出明确错误，而不是在渲染期抛出
    gbkTable = null;
  }
  return gbkTable;
}

/** 把文本编码为 GBK 字节流；无法编码的字符按既有打印行为输出 '?' */
export function encodeGbk(text: string): Uint8Array<ArrayBuffer> {
  const table = getGbkTable();
  if (!table) throw new Error('当前环境不支持 GBK 编码，无法生成打印机字节流');
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
      continue;
    }
    const mapped = table.get(text[i]);
    if (mapped === undefined) bytes.push(0x3f);
    else bytes.push(mapped >> 8, mapped & 0xff);
  }
  return Uint8Array.from(bytes);
}

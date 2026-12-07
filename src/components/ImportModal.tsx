import { useState } from 'react';
import { btnStyle, btnPrimaryStyle, fieldLabelStyle } from './ui';

export type ImportFormat = 'tsc' | 'zpl';

interface Props {
  initialText: string;
  targetDpi: number;
  onImport: (text: string, format: ImportFormat, sourceDpi: number) => void;
  onClose: () => void;
}

const FORMATS: { id: ImportFormat; label: string }[] = [
  { id: 'tsc', label: 'TSPL' },
  { id: 'zpl', label: 'ZPL II' },
];

export default function ImportModal({ initialText, targetDpi, onImport, onClose }: Props) {
  const [text, setText] = useState(initialText);
  const [format, setFormat] = useState<ImportFormat>('tsc');
  const [sourceDpi, setSourceDpi] = useState(targetDpi);
  const selected = FORMATS.find((item) => item.id === format) ?? FORMATS[0];

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(16,24,40,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}>
      <div style={{ background: '#fff', borderRadius: 12, width: 620, maxWidth: '92vw', maxHeight: '84vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #e4e7ec', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span style={{ fontWeight: 700 }}>导入打印机指令</span>
          <label style={{ ...fieldLabelStyle, margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
            格式
            <select value={format} onChange={(e) => setFormat(e.target.value as ImportFormat)}
              style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #d0d5dd', fontSize: 13 }}>
              {FORMATS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
        </div>
        {format === 'zpl' && <label style={{ ...fieldLabelStyle, padding: '12px 16px 0', display: 'flex', alignItems: 'center', gap: 8 }}>
          源 ZPL DPI
          <input type="number" min={1} value={sourceDpi} onChange={(e) => setSourceDpi(Number(e.target.value))}
            style={{ width: 84, padding: '6px 8px', border: '1px solid #d0d5dd', borderRadius: 6 }} />
          <span>目标 {targetDpi} DPI</span>
        </label>}
        <div style={{ padding: 16, overflow: 'auto', flex: 1 }}>
          <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false}
            aria-label={`${selected.label} 指令`}
            style={{ width: '100%', height: 260, padding: 12, borderRadius: 8, border: '1px solid #d0d5dd', fontSize: 13, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', lineHeight: 1.6, boxSizing: 'border-box', resize: 'vertical' }} />
          <div style={{ fontSize: 11, color: '#98a2b3', marginTop: 8 }}>
            {format === 'tsc'
              ? '支持导入：SIZE / GAP / SPEED / DENSITY / DIRECTION / PRINT / TEXT / BARCODE / QRCODE / BAR / BOX / ELLIPSE / CIRCLE / ARC / BLOCK / REVERSE / DIAGONAL / PUTBMP / PUTPCX / PDF417 / DMATRIX / AZTEC / MAXICODE。位置与尺寸均按「点(dot)」原样存储，与 TSPL 指令数值 1:1；仅 SIZE/GAP 使用 mm。内容中的变量占位符（如 %name%、##name##）会自动加入变量管理，预览值默认 0；已有变量的预览值不变。其余指令会提示跳过。'
              : 'ZPL II 自研映射：保留 ^A/^A@ 字体名、N/R/I/B 旋转，并把字符宽高点值反推为 TSPL xMult/yMult；条码/二维码/方框等尽量还原。'}
          </div>
        </div>
        <div style={{ padding: '12px 18px', borderTop: '1px solid #e4e7ec', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button style={btnStyle} onClick={onClose}>取消</button>
          <button style={btnPrimaryStyle} onClick={() => onImport(text, format, sourceDpi > 0 ? sourceDpi : targetDpi)}>导入</button>
        </div>
      </div>
    </div>
  );
}

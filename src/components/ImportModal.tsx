import { useMemo, useState } from 'react';
import { tokenizeZpl } from '../lib/zpl';
import { d2mm, mm2d } from '../lib/units';
import { btnStyle, btnPrimaryStyle, fieldLabelStyle } from './ui';

export type ImportFormat = 'tsc' | 'zpl';

interface Props {
  initialText: string;
  targetDpi: number;
  onImport: (text: string, format: ImportFormat, targetDpi: number, size?: { width: number; height: number }) => void;
  onClose: () => void;
}

const FORMATS: { id: ImportFormat; label: string }[] = [
  { id: 'tsc', label: 'TSPL' },
  { id: 'zpl', label: 'ZPL II' },
];

export default function ImportModal({ initialText, targetDpi, onImport, onClose }: Props) {
  const [text, setText] = useState(initialText);
  const [format, setFormat] = useState<ImportFormat>('tsc');
  const [outputDpi, setOutputDpi] = useState(targetDpi);
  const [widthOverride, setWidthOverride] = useState<string | null>(null);
  const [heightOverride, setHeightOverride] = useState<string | null>(null);
  const { widthDots, heightDots } = useMemo(() => tokenizeZpl(text), [text]);
  const width = widthOverride === null
    ? (heightOverride !== null && widthDots && heightDots ? Number(heightOverride) * widthDots / heightDots : widthDots ? d2mm(widthDots, outputDpi) : 60)
    : Number(widthOverride);
  const height = heightOverride === null
    ? (widthOverride !== null && widthDots && heightDots ? Number(widthOverride) * heightDots / widthDots : heightDots ? d2mm(heightDots, outputDpi) : 40)
    : Number(heightOverride);
  const validSize = Number.isInteger(outputDpi) && outputDpi > 0 && width > 0 && height > 0;
  const dimensionMismatch = widthDots > 0 && heightDots > 0 && widthOverride !== null && heightOverride !== null
    && Math.abs(widthDots / width - heightDots / height) / (widthDots / width) > 0.02;
  const setMeasuredSize = (axis: 'width' | 'height', value: string) => {
    if (axis === 'width') setWidthOverride(value);
    else setHeightOverride(value);
  };
  const coordinateScale = widthDots && width > 0 ? width * outputDpi / (25.4 * widthDots)
    : heightDots && height > 0 ? height * outputDpi / (25.4 * heightDots) : 1;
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
        <div style={{ padding: '12px 16px 0', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
          <label style={fieldLabelStyle}>打印头 DPI
            <input type="number" min={1} step={1} value={outputDpi} onChange={(e) => setOutputDpi(Number(e.target.value))}
              style={{ width: '100%', boxSizing: 'border-box', padding: '6px 8px', border: '1px solid #d0d5dd', borderRadius: 6 }} />
          </label>
          {format === 'tsc' && <div style={{ gridColumn: '1 / -1', fontSize: 12, color: '#667085' }}>
            TSPL 指令不包含 DPI；按所选打印头 DPI 预览，元素点坐标保持原值。
          </div>}
          {format === 'zpl' && <>
            <label style={fieldLabelStyle}>标签宽度 (mm)
              <input type="number" min={0.01} step="any" value={widthOverride ?? Number(width.toFixed(2))}
                onChange={(e) => setMeasuredSize('width', e.target.value)}
                style={{ width: '100%', boxSizing: 'border-box', padding: '6px 8px', border: '1px solid #d0d5dd', borderRadius: 6 }} />
            </label>
            <label style={fieldLabelStyle}>标签长度 (mm)
              <input type="number" min={0.01} step="any" value={heightOverride ?? Number(height.toFixed(2))}
                onChange={(e) => setMeasuredSize('height', e.target.value)}
                style={{ width: '100%', boxSizing: 'border-box', padding: '6px 8px', border: '1px solid #d0d5dd', borderRadius: 6 }} />
            </label>
            <div style={{ gridColumn: '1 / -1', fontSize: 12, color: '#667085' }}>
              ZPL 纸张：{widthDots || '未指定 ^PW'} × {heightDots || '未指定 ^LL'} 点；目标打印头 {outputDpi} DPI：
              {validSize ? ` ${mm2d(width, outputDpi)} × ${mm2d(height, outputDpi)} 点` : '请输入有效的 DPI 和宽高'}。
              按确认的纸张尺寸换算全部元素；目标 DPI 会写入打印机设置。
            </div>
            {validSize && Math.abs(coordinateScale - 1) > 0.02 && <div style={{ gridColumn: '1 / -1', fontSize: 12, color: '#667085' }}>
              ZPL 坐标按纸张尺寸等比缩放 ×{Number(coordinateScale.toFixed(3))}。
            </div>}
            {dimensionMismatch && <div role="alert" style={{ gridColumn: '1 / -1', color: '#b54708', fontSize: 12 }}>
              指令的宽长比例与纸张尺寸不一致；按宽度等比缩放元素，请核对 ^PW / ^LL。
            </div>}
          </>}
        </div>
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
          <button style={btnPrimaryStyle} disabled={!Number.isInteger(outputDpi) || outputDpi <= 0 || (format === 'zpl' && !validSize)}
            onClick={() => onImport(text, format, outputDpi, format === 'zpl' ? { width, height } : undefined)}>导入</button>
        </div>
      </div>
    </div>
  );
}

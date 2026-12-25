import { useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, FileCode2, FileUp, X } from 'lucide-react';
import { detectImportFormat, type ImportFormat } from '../lib/importFormat';
import { tokenizeZpl } from '../lib/zpl';
import { d2mm } from '../lib/units';

interface Props {
  targetDpi: number;
  onImport: (text: string, format: ImportFormat, targetDpi: number, size?: { width: number; height: number }) => void;
  onClose: () => void;
}

export default function ImportModal({ targetDpi, onImport, onClose }: Props) {
  const [text, setText] = useState('');
  const [outputDpi, setOutputDpi] = useState(targetDpi);
  const [actualSize, setActualSize] = useState<{ width: string; height: string } | null>(null);
  const [fileName, setFileName] = useState('');
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState('');
  const readId = useRef(0);
  const titleId = useId();
  const dpiId = useId();
  const fileId = useId();
  const [dragging, setDragging] = useState(false);
  const format = detectImportFormat(text);
  const zplSize = useMemo(() => format === 'zpl' ? tokenizeZpl(text) : null, [format, text]);
  const validDpi = Number.isInteger(outputDpi) && outputDpi > 0;
  const inferredWidth = zplSize && validDpi ? String(Number(d2mm(zplSize.widthDots, outputDpi).toFixed(3)) || 60) : '';
  const inferredHeight = zplSize && validDpi ? String(Number(d2mm(zplSize.heightDots, outputDpi).toFixed(3)) || 40) : '';
  const validSize = !actualSize || (Number(actualSize.width) > 0 && Number(actualSize.height) > 0);

  const readFile = async (file: File) => {
    const id = ++readId.current;
    setText('');
    setActualSize(null);
    setFileName(file.name);
    setReadError('');
    setReading(true);
    try {
      const content = await file.text();
      if (id === readId.current) setText(content);
    } catch {
      if (id === readId.current) setReadError('文件读取失败，请重新选择。');
    } finally {
      if (id === readId.current) setReading(false);
    }
  };

  return (
    <div className="import-overlay">
      <div className="import-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="import-header">
          <div className="import-heading-icon"><FileCode2 size={22} strokeWidth={1.8} /></div>
          <div className="import-heading-text">
            <h2 id={titleId}>导入打印机指令</h2>
            <p>将已有标签指令转换为可编辑的设计稿</p>
          </div>
          <button type="button" className="import-close" aria-label="关闭导入窗口" onClick={onClose}><X size={18} /></button>
        </header>

        <div className="import-body">
          <div className="import-setting">
            <div>
              <label htmlFor={dpiId} className="import-label">打印头分辨率</label>
              <p>用于换算标签尺寸和预览效果</p>
            </div>
            <div className="import-dpi-input">
              <input id={dpiId} type="number" min={1} step={1} value={outputDpi} onChange={(e) => setOutputDpi(Number(e.target.value))} />
              <span>DPI</span>
            </div>
          </div>
          {zplSize && (
            <div className="import-dimensions">
              <div className="import-dimensions-heading">
                <span className="import-label">导入标签尺寸</span>
                <span>{zplSize.widthDots ? `^PW${zplSize.widthDots}` : '缺少 ^PW'} · {zplSize.heightDots ? `^LL${zplSize.heightDots}` : '缺少 ^LL'}（点）</span>
              </div>
              <div className="import-size-fields">
                <label>宽度 <span><input type="number" min="0.1" step="any" value={actualSize?.width ?? inferredWidth}
                  onChange={(e) => setActualSize({ width: e.target.value, height: actualSize?.height ?? inferredHeight })} /> mm</span></label>
                <span aria-hidden="true">×</span>
                <label>长度 <span><input type="number" min="0.1" step="any" value={actualSize?.height ?? inferredHeight}
                  onChange={(e) => setActualSize({ width: actualSize?.width ?? inferredWidth, height: e.target.value })} /> mm</span></label>
              </div>
              <p>按所选 DPI 从点数换算；如实际纸张尺寸不同，可直接修改，元素将等比缩放。</p>
            </div>
          )}

          <div className="import-section-title">
            <span className="import-label">上传指令文件</span>
            <span className="import-file-types">.zpl / .tspl / .tsc / .txt / .prn</span>
          </div>
          <label htmlFor={fileId} className={`import-dropzone${dragging ? ' is-dragging' : ''}`}
            onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => { event.preventDefault(); if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const file = event.dataTransfer.files[0];
              if (file) void readFile(file);
            }}>
            <input id={fileId} className="import-file-input" type="file" accept=".zpl,.tspl,.tsc,.txt,.prn,text/plain" aria-label="选择 ZPL 或 TSPL 文件"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void readFile(file);
              }} />
            <span className="import-upload-icon"><FileUp size={21} strokeWidth={1.8} /></span>
            <span className="import-upload-copy"><strong>{fileName || '点击选择文件，或拖拽到此处'}</strong><small>自动识别 ZPL II 与 TSPL 格式</small></span>
            <span className="import-choose-file">选择文件</span>
          </label>

          <div className="import-divider"><span>或直接粘贴指令</span></div>
          <label className="import-label" htmlFor={`${titleId}-text`}>指令内容</label>
          <textarea id={`${titleId}-text`} value={text} onChange={(e) => {
            readId.current += 1;
            setReading(false);
            setReadError('');
            setFileName('');
            setText(e.target.value);
            setActualSize(null);
          }} spellCheck={false} aria-label="打印机指令" className="import-textarea"
            placeholder={'在这里粘贴 ZPL 或 TSPL 指令…\n例如：SIZE 60 mm,40 mm'} />
          <div className="import-meta">
            <div role="status" className={`import-status${readError || (text.trim() && !format) ? ' is-error' : ''}${format && !reading ? ' is-success' : ''}`}>
              {format && !reading && !readError && <Check size={14} strokeWidth={2.2} />}
              {readError || (reading ? `正在读取 ${fileName}…` : text.trim()
                ? format ? `已识别 ${format === 'zpl' ? 'ZPL II' : 'TSPL'} 格式` : '无法识别指令格式，请检查内容'
                : '选择文件或粘贴指令后自动识别格式')}
            </div>
            <details className="import-help">
              <summary>导入说明 <ChevronDown size={14} /></summary>
              <p>{format === 'zpl'
                ? '标签宽长从 ZPL 指令的 ^PW / ^LL 读取，按所选打印头 DPI 换算；元素点坐标保持原值。ZPL II 自研映射：保留 ^A/^A@ 字体名、N/R/I/B 旋转，并把字符宽高点值反推为 TSPL xMult/yMult；条码/二维码/方框等尽量还原。'
                : format === 'tsc'
                  ? 'TSPL 指令不包含 DPI；按所选打印头 DPI 预览，元素点坐标保持原值。支持导入：SIZE / GAP / SPEED / DENSITY / DIRECTION / PRINT / TEXT / BARCODE / QRCODE / BAR / BOX / ELLIPSE / CIRCLE / ARC / BLOCK / REVERSE / DIAGONAL / PUTBMP / PUTPCX / BITMAP / PDF417 / DMATRIX / AZTEC / MAXICODE。BITMAP 的点阵数据在文本中用十六进制表示（宽为每行字节数，0=黑点、1=白点）。位置与尺寸均按「点(dot)」原样存储，与 TSPL 指令数值 1:1；仅 SIZE/GAP 使用 mm。内容中的变量占位符（如 %name%、##name##、{{name}}）会自动加入变量管理，预览值默认 0；已有变量的预览值不变。其余指令会提示跳过。'
                  : '按所选打印头 DPI 预览；元素点坐标保持原值。支持粘贴 ZPL II 或 TSPL 指令。'}</p>
            </details>
          </div>
        </div>

        <footer className="import-footer">
          <span>导入后可继续编辑标签内容</span>
          <div className="import-actions">
            <button type="button" className="import-cancel" onClick={onClose}>取消</button>
            <button type="button" className="import-submit" disabled={reading || !format || !validDpi || !validSize}
              onClick={() => { if (format) onImport(text, format, outputDpi, actualSize ? { width: Number(actualSize.width), height: Number(actualSize.height) } : undefined); }}>导入标签</button>
          </div>
        </footer>
      </div>
    </div>
  );
}

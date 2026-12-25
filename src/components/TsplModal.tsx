import { useState } from 'react';
import { btnStyle, btnPrimaryStyle } from './ui';
import { encodeTSPL } from '../lib/bluetoothPrint';
import TsplEditor from './TsplEditor';

interface Props {
  tsp: string;
  format?: 'tspl' | 'zpl';
  warnings?: string[];
  onApply?: (text: string) => void;
  onClose: () => void;
}

export default function TsplModal({ tsp, format = 'tspl', warnings = [], onApply, onClose }: Props) {
  // 代码可编辑：复制/下载/应用均基于编辑后的内容
  const [text, setText] = useState(tsp);
  const [copyState, setCopyState] = useState('复制');
  const [downloadError, setDownloadError] = useState('');
  const hasBitmap = format !== 'zpl' && /^\s*BITMAP\s/im.test(text);

  const doCopy = async () => {
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.top = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
      } catch {
        return false;
      }
    };
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) ok = fallback();
    setCopyState(ok ? '已复制 ✓' : '请手动复制');
    setTimeout(() => setCopyState('复制'), ok ? 1500 : 2000);
  };

  const download = () => {
    setDownloadError('');
    let b: Blob;
    if (format === 'zpl') {
      b = new Blob([text], { type: 'text/plain;charset=utf-8' });
    } else {
      // 下载可直接发送给打印机的字节流：GBK 编码、CRLF 行尾，BITMAP 十六进制数据还原为原始字节
      try {
        b = new Blob([encodeTSPL(text)], { type: 'application/octet-stream' });
      } catch (err) {
        setDownloadError(err instanceof Error ? err.message : '生成打印数据失败');
        return;
      }
    }
    const a = document.createElement('a');
    const href = URL.createObjectURL(b);
    a.href = href;
    a.download = format === 'zpl' ? 'label.zpl' : 'label.tspl';
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(16,24,40,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}>
      <div style={{ background: '#fff', borderRadius: 12, width: 620, maxWidth: '92vw', height: '84vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #e4e7ec', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 700 }}>{format === 'zpl' ? 'ZPL II 指令（可直接编辑）' : 'TSPL 指令（可直接编辑）'}</span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button style={btnPrimaryStyle} onClick={doCopy}>{copyState}</button>
            <button style={btnStyle} onClick={download}>下载 .{format}</button>
            {onApply && <button style={btnStyle} onClick={() => onApply(text)}>应用</button>}
            <button style={btnStyle} onClick={onClose}>关闭</button>
          </span>
        </div>
        {(warnings.length > 0 || downloadError) && <div role="status" style={{ padding: '8px 18px', maxHeight: 110, overflowY: 'auto', color: '#9a3412', fontSize: 12, background: '#fffbeb' }}>
          {downloadError && <div style={{ color: '#b42318' }}>{downloadError}</div>}
          {warnings.map((warning, index) => <div key={index}>{warning}</div>)}
        </div>}
        {hasBitmap && <div style={{ padding: '6px 18px', fontSize: 11, color: '#475467', background: '#f8fafc', borderBottom: '1px solid #e4e7ec', lineHeight: 1.6 }}>
          BITMAP 点阵数据以十六进制显示，便于编辑与导入；蓝牙打印和下载 .tspl 时会自动转换为原始字节流。
        </div>}
        {format === 'zpl'
          ? <textarea aria-label="ZPL II 指令" spellCheck={false} value={text} onChange={(event) => setText(event.target.value)}
              style={{ flex: 1, minHeight: 0, padding: 18, resize: 'none', border: 0, outline: 'none', fontFamily: 'monospace', fontSize: 13 }} />
          : <TsplEditor value={text} onChange={setText} />}
      </div>
    </div>
  );
}

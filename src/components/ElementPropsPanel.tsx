import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Plus } from 'lucide-react';
import type { LabelElement, Barcode2dElement, ImageElement } from '../types';
import { Field, Num, Sel, SectionHeader, btnStyle, iconBtnStyle } from './ui';
import { BARCODE_TYPES, BARCODE2D_TYPES, ECCS, FONTS, ROTATIONS, loadCustomFonts, addCustomFont } from '../lib/fonts';
import {
  bitmapWidthBytes, hexToBitmapBytes, importBitmapImage, rasterizeBitmapSource,
  resizeBitmapHeight, resizeBitmapWidth, sanitizeBitmapHex,
} from '../lib/bitmap';
import type { VariableDefinition } from '../lib/variables';

interface Props {
  el: LabelElement | null;
  variables?: VariableDefinition[];
  selectedCount?: number;
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<LabelElement>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

const TYPE_LABEL: Record<LabelElement['type'], string> = {
  text: '文本', barcode: '条形码', qrcode: '二维码', barcode2d: '二维条码',
  line: '直线', box: '方框', ellipse: '椭圆', circle: '圆', arc: '圆弧',
  block: '填充块', reverse: '反白区', diagonal: '反斜线', image: '图像',
};

const IMAGE_FORMAT_OPTIONS = [
  { value: 'BMP', label: 'BMP · PUTBMP（打印机内存文件）' },
  { value: 'PCX', label: 'PCX · PUTPCX（打印机内存文件）' },
  { value: 'BITMAP', label: 'BITMAP · 随标签发送原始点阵' },
];

/** 图像元素 BITMAP 格式：本地图片转 1 位点阵、保留原图供改尺寸重生成、十六进制编辑 */
function BitmapFields({ el, onChange }: { el: ImageElement; onChange: (patch: Partial<LabelElement>) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const widthBytes = bitmapWidthBytes(el.width);
  const width = widthBytes * 8;
  const height = Math.max(1, Math.round(el.height));
  const required = widthBytes * height;
  const hex = sanitizeBitmapHex(el.bitmapData);
  const actual = hexToBitmapBytes(hex).length;

  // 有原图时按原图重新生成点阵；无原图（如导入的 BITMAP）只能保留现有点阵并补 0 / 截断
  const applySize = (nextWidth: number, nextHeight: number) => {
    const source = el.bitmapSource;
    if (!source) {
      onChange({ width: nextWidth, height: nextHeight });
      return;
    }
    const request = ++requestRef.current;
    onChange({ width: nextWidth, height: nextHeight });
    setBusy(true);
    setError('');
    rasterizeBitmapSource(source, nextWidth, nextHeight).then((bitmapData) => {
      if (request === requestRef.current) onChange({ bitmapData });
    }).catch((err) => {
      if (request === requestRef.current) setError(err instanceof Error ? err.message : '点阵生成失败');
    }).finally(() => {
      if (request === requestRef.current) setBusy(false);
    });
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    const request = ++requestRef.current;
    setBusy(true);
    setError('');
    try {
      const result = await importBitmapImage(file, width, height);
      if (request !== requestRef.current) return;
      onChange({ width: result.width, height: result.height, bitmapData: result.bitmapData, bitmapSource: result.source });
    } catch (err) {
      if (request === requestRef.current) setError(err instanceof Error ? err.message : '图片处理失败');
    } finally {
      if (request === requestRef.current) setBusy(false);
    }
  };

  return (
    <>
      <Field name="宽 (字节，1 字节 = 8 点)">
        <Num value={widthBytes} step={1} min={1} onChange={(v) => {
          if (el.bitmapSource) {
            const next = resizeBitmapWidth(v, width, height);
            applySize(next.width, next.height);
          } else {
            onChange({ width: Math.max(1, Math.round(v)) * 8 });
          }
        }} />
      </Field>
      <Field name="高 (点)">
        <Num value={height} step={1} min={1} onChange={(v) => {
          if (el.bitmapSource) {
            const next = resizeBitmapHeight(v, width, height);
            applySize(next.width, next.height);
          } else {
            onChange({ height: Math.max(1, Math.round(v)) });
          }
        }} />
      </Field>
      <Field name="叠印模式">
        <Sel value={el.bitmapMode ?? 0} options={[
          { value: 0, label: '0 · 覆盖 (OVERWRITE)' },
          { value: 1, label: '1 · 叠加 (OR)' },
          { value: 2, label: '2 · 异或 (XOR)' },
        ]} onChange={(v) => {
          const mode = Number(v);
          onChange({ bitmapMode: mode === 1 || mode === 2 ? mode : 0 });
        }} />
      </Field>
      <Field name="点阵数据">
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
          <button type="button" disabled={busy} style={{ ...btnStyle, fontSize: 12, padding: '4px 10px' }}
            onClick={() => fileRef.current?.click()}>{busy ? '处理中…' : '选择图片…'}</button>
          {el.bitmapSource && (
            <button type="button" disabled={busy} style={{ ...btnStyle, fontSize: 12, padding: '4px 10px' }}
              onClick={() => applySize(width, height)}>重新生成</button>
          )}
          <span style={{ fontSize: 11, color: '#667085' }}>
            {el.bitmapSource ? '改宽高会保持比例并从原图重新生成' : '按当前宽高等比缩放，转为 1 位黑白点阵'}
          </span>
          <input ref={fileRef} type="file" accept="image/*" aria-label="选择图片生成点阵" style={{ display: 'none' }}
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; void pickFile(file); }} />
        </div>
        <textarea aria-label="点阵数据（十六进制）" spellCheck={false} value={hex}
          onChange={(e) => onChange({ bitmapData: sanitizeBitmapHex(e.target.value) })}
          placeholder="十六进制原始点阵数据：逐行排列，每字节 MSB 为最左点，0=黑点、1=白点"
          style={{ width: '100%', height: 72, padding: '5px 8px', borderRadius: 6, border: '1px solid #d0d5dd', fontSize: 11, fontFamily: 'monospace', boxSizing: 'border-box', color: '#1d2939', resize: 'vertical' }} />
        <div style={{ fontSize: 11, color: actual === required ? '#067647' : '#b54708', marginTop: 4, lineHeight: 1.5 }}>
          {widthBytes} 字节（{width} 点）× {height} 行 = {required} 字节
          {actual === required ? ' ✓' : `（当前 ${actual} 字节，导出时自动补白 FF / 截断）`}
        </div>
        <div style={{ fontSize: 11, color: '#667085', marginTop: 4, lineHeight: 1.5 }}>
          {el.bitmapSource
            ? '已保留原图副本：修改宽/高会保持比例并从原图重新生成点阵。'
            : '未保留原图：修改宽/高只对现有点阵补白 FF / 截断；重新选择图片可按新尺寸生成。'}
        </div>
        {error && <div role="alert" style={{ fontSize: 11, color: '#b42318', marginTop: 4 }}>{error}</div>}
      </Field>
    </>
  );
}

/** 字体选择器：内置 + 自定义字体下拉，末尾提供「+ 添加自定义字体」入口 */
function FontPicker({ value, onChange }: { value: string; onChange: (font: string) => void }) {
  // 自定义字体列表（状态，随添加/持久化刷新）
  const [custom, setCustom] = useState<string[]>(() => loadCustomFonts());
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');

  const known = [...FONTS, ...custom.map((n) => ({ value: n, label: `${n} (自定义)` }))];
  // 导入的字体可能尚未加入本地列表，仍需显示当前真实值。
  const options = value && !known.some((option) => option.value === value)
    ? [...known, { value, label: `${value} (导入)` }]
    : known;

  const commitAdd = () => {
    const name = draft.trim();
    if (!name) { setAdding(false); setDraft(''); return; }
    setCustom(addCustomFont(name));
    onChange(name); // 添加后直接选中新字体
    setAdding(false);
    setDraft('');
  };

  return (
    <div>
      <Sel value={value} options={[...options, { value: '__add__', label: '＋ 添加自定义字体…' }]}
        onChange={(font) => { if (font === '__add__') { setAdding(true); setDraft(''); } else onChange(font); }} />
      {adding && (
        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
          <input
            autoFocus
            placeholder="字体名，如 TST24.BF2"
            style={{ flex: 1, padding: '5px 8px', borderRadius: 6, border: '1px solid #d0d5dd', fontSize: 13, boxSizing: 'border-box', color: '#1d2939' }}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') commitAdd(); if (e.key === 'Escape') { setAdding(false); setDraft(''); } }}
          />
          <button style={{ ...btnStyle, fontSize: 12, padding: '3px 10px' }} onClick={commitAdd}>添加</button>
          <button style={{ ...btnStyle, fontSize: 12, padding: '3px 8px', color: '#667085' }} onClick={() => { setAdding(false); setDraft(''); }}>取消</button>
        </div>
      )}
    </div>
  );
}

function ContentField({ value, variables, onChange, multiline = false }: { value: string; variables: VariableDefinition[]; onChange: (value: string) => void; multiline?: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const caretRef = useRef<{ start: number; end: number } | null>(null);
  const pendingCaretRef = useRef<number | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [menuOpen]);

  useEffect(() => {
    const caret = pendingCaretRef.current;
    pendingCaretRef.current = null;
    const input = inputRef.current;
    if (caret === null) {
      // 内容被外部改写（切换元素、撤销等）后旧光标位置失效，回退到末尾插入
      if (document.activeElement !== input) caretRef.current = null;
      return;
    }
    if (!input) return;
    input.focus();
    input.setSelectionRange(caret, caret);
  }, [value]);

  const rememberCaret = () => {
    const input = inputRef.current;
    if (!input) return;
    caretRef.current = {
      start: input.selectionStart ?? input.value.length,
      end: input.selectionEnd ?? input.value.length,
    };
  };

  const insertVariable = (token: string) => {
    const { start: rawStart, end: rawEnd } = caretRef.current ?? { start: value.length, end: value.length };
    const start = Math.min(Math.max(rawStart, 0), value.length);
    const end = Math.min(Math.max(rawEnd, start), value.length);
    pendingCaretRef.current = start + token.length;
    onChange(value.slice(0, start) + token + value.slice(end));
    setMenuOpen(false);
  };

  const baseStyle = { width: '100%', minWidth: 0, padding: '5px 8px', borderRadius: 6, border: '1px solid #d0d5dd', fontSize: 13, boxSizing: 'border-box' as const, color: '#1d2939' };
  return <Field name="内容">
    <div style={{ display: 'flex', gap: 6, alignItems: multiline ? 'flex-start' : 'center' }}>
      {multiline
        ? <textarea ref={inputRef as RefObject<HTMLTextAreaElement>} aria-label="内容" rows={2}
            style={{ ...baseStyle, display: 'block', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.45 }}
            value={value} onChange={(e) => onChange(e.target.value)}
            onSelect={rememberCaret} onKeyUp={rememberCaret} onMouseUp={rememberCaret} onBlur={rememberCaret} />
        : <input ref={inputRef as RefObject<HTMLInputElement>} aria-label="内容" style={baseStyle}
            value={value} onChange={(e) => onChange(e.target.value)}
            onSelect={rememberCaret} onKeyUp={rememberCaret} onMouseUp={rememberCaret} onBlur={rememberCaret} />}
      {variables.length > 0 && <div ref={menuRef} style={{ position: 'relative', flexShrink: 0 }}>
        <button type="button" title="插入变量" aria-label="插入变量" aria-expanded={menuOpen}
          style={iconBtnStyle} onClick={() => setMenuOpen((open) => !open)}>
          <Plus size={16} strokeWidth={1.8} />
        </button>
        {menuOpen && <div style={{ position: 'absolute', top: '100%', right: 0, zIndex: 10, marginTop: 4,
          minWidth: 120, maxHeight: 200, overflowY: 'auto', background: '#fff', border: '1px solid #d0d5dd',
          borderRadius: 6, boxShadow: '0 4px 12px rgba(0,0,0,.12)' }}>
          {variables.map(({ token }) => <button key={token} type="button"
            style={{ display: 'block', width: '100%', padding: '6px 10px', textAlign: 'left', border: 0,
              background: 'transparent', color: '#1d2939', cursor: 'pointer', fontSize: 13 }}
            onClick={() => insertVariable(token)}>{token}</button>)}
        </div>}
      </div>}
    </div>
  </Field>;
}

export default function ElementPropsPanel({ el, variables = [], open, onToggle, onChange, onDuplicate, onDelete, selectedCount }: Props) {
  return (
    <div className="section-group">
      <SectionHeader title="元素属性设置" open={open} onToggle={onToggle} />
      {open && (
        <div className="section-content">
          {!el && <div style={{ fontSize: 12, color: '#98a2b3' }}>{selectedCount && selectedCount > 1 ? `已选中 ${selectedCount} 个元素，可在顶部工具栏对齐。` : '点击画布中的元素查看并编辑属性。'}</div>}
          {el && (
            <div>
              <div style={{ fontWeight: 700, marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{TYPE_LABEL[el.type]}</span>
                <span style={{ display: 'flex', gap: 6 }}>
                  <button style={{ ...btnStyle, fontSize: 12, padding: '3px 8px' }} onClick={onDuplicate}>复制</button>
                  <button style={{ ...btnStyle, fontSize: 12, padding: '3px 8px', color: '#b42318' }} onClick={onDelete}>删除</button>
                </span>
              </div>

              <Field name="X (点)"><Num value={el.x} onChange={(v) => onChange({ x: v })} step={0.1} /></Field>
              <Field name="Y (点)"><Num value={el.y} onChange={(v) => onChange({ y: v })} step={0.1} /></Field>

              {el.type === 'text' && (
                <>
                  <ContentField value={el.content} variables={variables} onChange={(content) => onChange({ content })} />
                  <Field name="字体">
                    <FontPicker value={el.font} onChange={(font) => onChange({ font })} />
                  </Field>
                  <Field name="横向放大 (xMult)"><Num value={el.xMult} onChange={(v) => onChange({ xMult: v })} step={0.5} /></Field>
                  <Field name="纵向放大 (yMult)"><Num value={el.yMult} onChange={(v) => onChange({ yMult: v })} step={0.5} /></Field>
                </>
              )}

              {el.type === 'barcode' && (
                <>
                  <ContentField value={el.content} variables={variables} onChange={(content) => onChange({ content })} />
                  <Field name="码制">
                    <Sel value={el.codeType} options={BARCODE_TYPES} onChange={(codeType) => onChange({ codeType })} />
                  </Field>
                  <Field name="高度 (点)"><Num value={el.height} onChange={(v) => onChange({ height: v })} step={0.5} /></Field>
                  <Field name="可读字符">
                    <Sel value={el.humanReadable} options={[{ value: 1, label: '显示 (1)' }, { value: 0, label: '隐藏 (0)' }]}
                      onChange={(v) => onChange({ humanReadable: parseInt(v) })} />
                  </Field>
                  <Field name="窄条宽 (点)"><Num value={el.narrow} onChange={(v) => onChange({ narrow: v })} /></Field>
                  <Field name="宽条宽 (点)"><Num value={el.wide} onChange={(v) => onChange({ wide: v })} /></Field>
                </>
              )}

              {el.type === 'qrcode' && (
                <>
                  <ContentField value={el.content} variables={variables} onChange={(content) => onChange({ content })} multiline />
                  <Field name="纠错等级"><Sel value={el.ecc} onChange={(v) => onChange({ ecc: v })} options={ECCS} /></Field>
                  <Field name="模块宽度 (点)"><Num value={el.cellWidth} onChange={(v) => onChange({ cellWidth: v })} min={1} max={10} /></Field>
                </>
              )}

              {el.type === 'line' && (
                <>
                  <Field name="长度 (点)"><Num value={el.width} onChange={(v) => onChange({ width: v })} step={0.5} /></Field>
                  <Field name="粗细 (点)"><Num value={el.height} onChange={(v) => onChange({ height: v })} step={0.1} /></Field>
                </>
              )}

              {el.type === 'box' && (
                <>
                  <Field name="宽 (点)"><Num value={el.width} onChange={(v) => onChange({ width: v })} step={0.5} /></Field>
                  <Field name="高 (点)"><Num value={el.height} onChange={(v) => onChange({ height: v })} step={0.5} /></Field>
                  <Field name="线宽 (点)"><Num value={el.thickness} onChange={(v) => onChange({ thickness: v })} step={0.1} /></Field>
                </>
              )}

              {el.type === 'barcode2d' && (
                <>
                  <ContentField value={el.content} variables={variables} onChange={(content) => onChange({ content })} />
                  <Field name="码制">
                    <Sel value={el.codeType} options={BARCODE2D_TYPES}
                      onChange={(codeType) => onChange({ codeType: codeType as Barcode2dElement['codeType'] })} />
                  </Field>
                  <Field name="宽 (点)"><Num value={el.width} onChange={(v) => onChange({ width: v })} step={0.5} /></Field>
                  <Field name="高 (点)"><Num value={el.height} onChange={(v) => onChange({ height: v })} step={0.5} /></Field>
                </>
              )}

              {el.type === 'ellipse' && (
                <>
                  <Field name="宽 (点)"><Num value={el.width} onChange={(v) => onChange({ width: v })} step={0.5} /></Field>
                  <Field name="高 (点)"><Num value={el.height} onChange={(v) => onChange({ height: v })} step={0.5} /></Field>
                  <Field name="线宽 (点)"><Num value={el.thickness} onChange={(v) => onChange({ thickness: v })} step={0.1} /></Field>
                </>
              )}

              {el.type === 'circle' && (
                <>
                  <Field name="直径 (点)"><Num value={el.diameter} onChange={(v) => onChange({ diameter: v })} step={0.5} /></Field>
                  <Field name="线宽 (点)"><Num value={el.thickness} onChange={(v) => onChange({ thickness: v })} step={0.1} /></Field>
                </>
              )}

              {el.type === 'arc' && (
                <>
                  <Field name="宽 (点)"><Num value={el.width} onChange={(v) => onChange({ width: v })} step={0.5} /></Field>
                  <Field name="高 (点)"><Num value={el.height} onChange={(v) => onChange({ height: v })} step={0.5} /></Field>
                  <Field name="起始角度 (0-360)"><Num value={el.startAngle} onChange={(v) => onChange({ startAngle: v })} /></Field>
                  <Field name="扫过角度 (0-360)"><Num value={el.sweepAngle} onChange={(v) => onChange({ sweepAngle: v })} /></Field>
                  <Field name="线宽 (点)"><Num value={el.thickness} onChange={(v) => onChange({ thickness: v })} step={0.1} /></Field>
                </>
              )}

              {el.type === 'block' && (
                <>
                  <Field name="宽 (点)"><Num value={el.width} onChange={(v) => onChange({ width: v })} step={0.5} /></Field>
                  <Field name="高 (点)"><Num value={el.height} onChange={(v) => onChange({ height: v })} step={0.5} /></Field>
                </>
              )}

              {el.type === 'reverse' && (
                <>
                  <Field name="宽 (点)"><Num value={el.width} onChange={(v) => onChange({ width: v })} step={0.5} /></Field>
                  <Field name="高 (点)"><Num value={el.height} onChange={(v) => onChange({ height: v })} step={0.5} /></Field>
                </>
              )}

              {el.type === 'diagonal' && (
                <>
                  <Field name="横向长度 (点)"><Num value={el.width} onChange={(v) => onChange({ width: v })} step={0.5} /></Field>
                  <Field name="纵向高度 (点)"><Num value={el.height} onChange={(v) => onChange({ height: v })} step={0.5} /></Field>
                  <Field name="线宽 (点)"><Num value={el.thickness} onChange={(v) => onChange({ thickness: v })} step={0.1} /></Field>
                </>
              )}

              {el.type === 'image' && (
                <>
                  {el.format !== 'BITMAP' && (
                    <Field name="文件名">
                      <input style={{ width: '100%', padding: '5px 8px', borderRadius: 6, border: '1px solid #d0d5dd', fontSize: 13, boxSizing: 'border-box', color: '#1d2939' }}
                        value={el.fileName} onChange={(e) => onChange({ fileName: e.target.value })} />
                    </Field>
                  )}
                  <Field name="格式">
                    <Sel value={el.format} options={IMAGE_FORMAT_OPTIONS}
                      onChange={(format) => onChange({ format: format as ImageElement['format'] })} />
                  </Field>
                  {el.format === 'BMP' && (
                    <>
                      <Field name="宽 (点)"><Num value={el.width} onChange={(v) => onChange({ width: v })} step={0.5} /></Field>
                      <Field name="高 (点)"><Num value={el.height} onChange={(v) => onChange({ height: v })} step={0.5} /></Field>
                    </>
                  )}
                  {el.format === 'BITMAP' && <BitmapFields key={el.id} el={el} onChange={onChange} />}
                </>
              )}

              <Field name="旋转角度"><Sel value={el.rotation ?? 0} onChange={(v) => onChange({ rotation: parseInt(v) })} options={ROTATIONS} /></Field>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

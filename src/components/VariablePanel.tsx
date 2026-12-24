import { useRef, useState, type FormEvent } from 'react';
import { ListChecks, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { VariableDefinition } from '../lib/variables';
import { diffVariables, formatVariablesText, parseVariablesText, VARIABLE_TOKEN } from '../lib/variables';
import { btnPrimaryStyle, btnStyle, fieldLabelStyle, iconBtnStyle, inputStyle, SectionHeader } from './ui';

interface Props {
  variables: VariableDefinition[];
  open: boolean;
  onToggle: () => void;
  onChange: (variables: VariableDefinition[], renames?: [string, string][]) => void;
}
export default function VariablePanel({ variables, open, onToggle, onChange }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null);
  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as Element).closest('button')) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const rect = dialog.getBoundingClientRect();
    dragRef.current = { pointerId: event.pointerId, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };
  const moveDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const rect = dialog.getBoundingClientRect();
    dialog.style.position = 'fixed';
    dialog.style.margin = '0';
    dialog.style.left = `${Math.max(0, Math.min(event.clientX - dragRef.current.offsetX, window.innerWidth - rect.width))}px`;
    dialog.style.top = `${Math.max(0, Math.min(event.clientY - dragRef.current.offsetY, window.innerHeight - rect.height))}px`;
  };
  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };
  const closeDialog = () => { dragRef.current = null; reset(); };
  const showDialog = () => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    if (!dialog.style.left) return;
    const rect = dialog.getBoundingClientRect();
    dialog.style.left = `${Math.max(0, Math.min(rect.left, window.innerWidth - rect.width))}px`;
    dialog.style.top = `${Math.max(0, Math.min(rect.top, window.innerHeight - rect.height))}px`;
  };
  const [editing, setEditing] = useState<string | null>(null);
  const [selectedToken, setSelectedToken] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [batch, setBatch] = useState(false);
  const [batchText, setBatchText] = useState('');

  const selected = variables.find((item) => item.token === selectedToken);
  const reset = () => { setEditing(null); setToken(''); setPreview(''); setError(''); setBatch(false); setBatchText(''); };
  const add = () => { reset(); showDialog(); };
  const edit = (item: VariableDefinition) => {
    reset(); setEditing(item.token); setToken(item.token); setPreview(item.preview);
    showDialog();
  };
  const openBatch = () => {
    reset();
    setBatch(true);
    setBatchText(formatVariablesText(variables));
    showDialog();
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    const name = token.trim();
    if (!VARIABLE_TOKEN.test(name)) { setError('格式须为 包围符号+name+相同包围符号，或 {{name}}（如 %name%、##name##、#%name#%、{{name}}；名称以字母或下划线开头）'); return; }
    if (!preview.trim()) { setError('请输入预览值'); return; }
    if (variables.some((item) => item.token === name && item.token !== editing)) {
      setError('变量已存在'); return;
    }
    const value = { token: name, preview: preview.replace(/\r\n?/g, '\n') };
    onChange(editing === null ? [...variables, value] : variables.map((item) => item.token === editing ? value : item),
      editing !== null && editing !== name ? [[editing, name]] : undefined);
    if (editing !== null) setSelectedToken(name);
    dialogRef.current?.close();
  };
  const saveBatch = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseVariablesText(batchText);
    if (parsed.error) { setError(parsed.error); return; }
    const { variables: next, renames } = diffVariables(variables, parsed.variables);
    onChange(next, renames);
    setSelectedToken((current) => current && next.some((item) => item.token === current) ? current : null);
    dialogRef.current?.close();
  };

  return (
    <div className="section-group" style={{ marginTop: 12 }}>
      <SectionHeader title="变量管理" open={open} onToggle={onToggle} />
      {open && <div className="section-content">
        <div className="variable-toolbar" style={{ display: 'flex', justifyContent: 'center', gap: 4, marginBottom: 8 }}>
          <button type="button" title="添加变量" aria-label="添加变量" style={{ ...iconBtnStyle, flexShrink: 0 }} onClick={add}>
            <Plus size={16} strokeWidth={1.8} />
          </button>
          <button type="button" title="编辑变量" aria-label="编辑选中变量" disabled={!selected} style={{ ...iconBtnStyle, flexShrink: 0 }} onClick={() => selected && edit(selected)}>
            <Pencil size={16} strokeWidth={1.8} />
          </button>
          <button type="button" title="批量编辑变量" aria-label="批量编辑变量" style={{ ...iconBtnStyle, flexShrink: 0 }} onClick={openBatch}>
            <ListChecks size={16} strokeWidth={1.8} />
          </button>
          <button type="button" title="删除变量" aria-label="删除选中变量" disabled={!selected} style={{ ...iconBtnStyle, flexShrink: 0, color: '#b42318' }} onClick={() => {
            if (!selected) return;
            onChange(variables.filter((item) => item.token !== selected.token));
            setSelectedToken(null);
          }}>
            <Trash2 size={16} strokeWidth={1.8} />
          </button>
        </div>
        <table className="variable-table">
          <thead>
            <tr>
              <th scope="col" style={{ width: 36 }}>序号</th>
              <th scope="col">变量</th>
              <th scope="col">预览</th>
            </tr>
          </thead>
          <tbody>
            {variables.map((item, index) => <tr key={item.token} tabIndex={0} aria-selected={selectedToken === item.token}
              onClick={() => setSelectedToken(item.token)}
              onDoubleClick={() => edit(item)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedToken(item.token); }
              }}>
              <td>{index + 1}</td>
              <td>{item.token}</td>
              <td className="variable-preview">{item.preview}</td>
            </tr>)}
            {variables.length === 0 && <tr><td colSpan={3} style={{ padding: '12px 2px', color: '#667085', textAlign: 'center' }}>暂无变量</td></tr>}
          </tbody>
        </table>
      </div>}
      <dialog ref={dialogRef} aria-labelledby="variable-dialog-title" onClose={closeDialog} style={{ width: batch ? 'min(480px, calc(100vw - 32px))' : 'min(360px, calc(100vw - 32px))', border: '1px solid #d0d5dd', borderRadius: 8, padding: 0, boxShadow: '0 12px 36px #10182833' }}>
        <div onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} style={{ padding: '12px 16px', borderBottom: '1px solid #d0d5dd', display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'move', touchAction: 'none', userSelect: 'none' }}>
          <h2 id="variable-dialog-title" style={{ fontSize: 16, margin: 0 }}>{batch ? '批量编辑变量' : editing === null ? '添加变量' : '编辑变量'}</h2>
          <button type="button" aria-label="关闭" title="关闭" style={iconBtnStyle} onClick={() => dialogRef.current?.close()}><X size={16} /></button>
        </div>
        {batch ? <form onSubmit={saveBatch} style={{ padding: 20 }}>
          <label style={fieldLabelStyle} htmlFor="variable-batch">每行一个“变量=预览值”</label>
          <textarea id="variable-batch" spellCheck={false} value={batchText}
            onChange={(e) => { setBatchText(e.target.value); setError(''); }}
            placeholder={'%name%=张三\n%addr%=第一行\\n第二行'}
            style={{ ...inputStyle, minHeight: 200, fontFamily: 'monospace', resize: 'vertical' }} />
          <div style={{ color: '#667085', fontSize: 12, marginTop: 5 }}>空行忽略；预览值中的换行写作 \n、反斜杠写作 \\；同名变量更新预览值，删除行即删除变量；变量改名且保留原预览值时，会同步替换画布中的占位符。</div>
          {error && <div role="alert" style={{ color: '#b42318', fontSize: 12, marginTop: 6 }}>{error}</div>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <button type="button" style={btnStyle} onClick={() => dialogRef.current?.close()}>取消</button>
            <button type="submit" style={btnPrimaryStyle}>应用</button>
          </div>
        </form> : <form onSubmit={save} style={{ padding: 20 }}>
          <label style={fieldLabelStyle} htmlFor="variable-token">变量格式（两侧相同符号或双花括号）</label>
          <input id="variable-token" style={inputStyle} value={token} onChange={(e) => { setToken(e.target.value); setError(''); }} placeholder="%name% / ##name## / #%name#% / {{name}}" required />
          <div style={{ color: '#667085', fontSize: 12, marginTop: 5 }}>例如 %name%、##name##、#%name#%、{'{{name}}'}；名称以字母或下划线开头。</div>
          <label style={{ ...fieldLabelStyle, marginTop: 12 }} htmlFor="variable-preview">预览值（必填，支持换行）</label>
          <textarea id="variable-preview" rows={3} value={preview} onChange={(e) => { setPreview(e.target.value); setError(''); }}
            placeholder="画布上显示的示例数据，可多行输入" required
            style={{ ...inputStyle, minHeight: 72, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.45 }} />
          {error && <div role="alert" style={{ color: '#b42318', fontSize: 12, marginTop: 6 }}>{error}</div>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <button type="button" style={btnStyle} onClick={() => dialogRef.current?.close()}>取消</button>
            <button type="submit" style={btnPrimaryStyle}>{editing === null ? '添加变量' : '保存变量'}</button>
          </div>
        </form>}
      </dialog>
    </div>
  );
}

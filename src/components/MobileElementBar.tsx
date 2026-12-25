import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { LabelElement } from '../types';
import { ADD_ITEMS, TYPE_LABEL } from './ElementLibrary';
import ElementIcon from './ElementIcon';

interface Props {
  elements: LabelElement[];
  selectedIds: string[];
  onSelect: (ids: string[]) => void;
  onAdd: (type: LabelElement['type']) => void;
}

function elementSummary(el: LabelElement): string {
  const raw = 'content' in el ? el.content : 'fileName' in el ? el.fileName : '';
  const summary = raw.replace(/\s+/g, ' ').trim()
    || (el.type === 'image' && el.format === 'BITMAP' ? 'BITMAP' : '');
  return summary ? `${TYPE_LABEL[el.type]} · ${summary}` : TYPE_LABEL[el.type];
}

/** 移动端顶部：用两个自定义下拉列表替代左侧元素库（添加元素 / 选择元素） */
export default function MobileElementBar({ elements, selectedIds, onSelect, onAdd }: Props) {
  const [open, setOpen] = useState<'add' | 'list' | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const addPanelId = useId();
  const listPanelId = useId();
  const selectedEl = selectedIds.length === 1 ? elements.find((e) => e.id === selectedIds[0]) ?? null : null;
  const listPlaceholder = elements.length === 0 ? '（空）'
    : selectedIds.length > 1 ? `已选 ${selectedIds.length} 项` : '选择元素…';

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!barRef.current?.contains(event.target as Node)) setOpen(null);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(null);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('keydown', closeEscape); };
  }, [open]);

  return (
    <div className="mobile-element-bar" ref={barRef}>
      <div className="mobile-element-select">
        <span className="mobile-element-caption">添加元素</span>
        <button type="button" className="mobile-dropdown-trigger"
          aria-haspopup="listbox" aria-expanded={open === 'add'} aria-controls={open === 'add' ? addPanelId : undefined}
          onClick={() => setOpen((current) => current === 'add' ? null : 'add')}>
          <span className="mobile-dropdown-value is-placeholder">选择元素…</span>
          <ChevronDown size={16} className="mobile-dropdown-chevron" />
        </button>
        {open === 'add' && (
          <div id={addPanelId} className="mobile-dropdown-panel" role="listbox" aria-label="添加元素">
            <div className="mobile-add-grid">
              {ADD_ITEMS.map(({ type, label }) => (
                <button key={type} type="button" role="option" aria-selected={false} className="mobile-add-option"
                  onClick={() => { onAdd(type); setOpen(null); }}>
                  <span style={{ color: '#475467', lineHeight: 0 }}><ElementIcon type={type} /></span>
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="mobile-element-select mobile-element-select--right">
        <span className="mobile-element-caption">元素列表{elements.length ? `（${elements.length}）` : ''}</span>
        <button type="button" className="mobile-dropdown-trigger" disabled={elements.length === 0}
          aria-haspopup="listbox" aria-expanded={open === 'list'} aria-controls={open === 'list' ? listPanelId : undefined}
          onClick={() => setOpen((current) => current === 'list' ? null : 'list')}>
          <span className={`mobile-dropdown-value${selectedEl ? '' : ' is-placeholder'}`}>
            {selectedEl ? elementSummary(selectedEl) : listPlaceholder}
          </span>
          <ChevronDown size={16} className="mobile-dropdown-chevron" />
        </button>
        {open === 'list' && (
          <div id={listPanelId} className="mobile-dropdown-panel" role="listbox" aria-label="选择元素">
            {elements.length === 0 && <div className="mobile-dropdown-empty">（空）</div>}
            {elements.map((el) => (
              <button key={el.id} type="button" role="option" aria-selected={selectedIds.includes(el.id)}
                className={`mobile-element-option${selectedIds.includes(el.id) ? ' is-selected' : ''}`}
                onClick={() => { onSelect([el.id]); setOpen(null); }}>
                <span className="mobile-element-option-icon"><ElementIcon type={el.type} size={14} /></span>
                <span className="mobile-element-option-type">{TYPE_LABEL[el.type]}</span>
                {'content' in el && <span className="mobile-element-option-content">{el.content}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

import React from 'react';
import type { LabelElement } from '../types';
import { getBox, textGlyphScale } from '../lib/tspl';
import { DOT_FONTS, charDotSize } from '../lib/fonts';
import { bitmapSvgPath, bitmapWidthBytes, hexToBitmapBytes } from '../lib/bitmap';
import { d2mm as baseD2mm } from '../lib/units';
import { symbolImage } from './preview';

interface Props {
  el: LabelElement;
  zoom: number;
  dpi: number;
  selected: boolean;
  onPointerDown: (e: React.PointerEvent, el: LabelElement) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: (e: React.PointerEvent) => void;
  onPointerCancel?: (e: React.PointerEvent) => void;
}

type CodeElement = Extract<LabelElement, { type: 'barcode' | 'qrcode' | 'barcode2d' }>;

const inkContext = document.createElement('canvas').getContext('2d')!;
const inkCache = new Map<string, TextMetrics>();

function inkMetrics(text: string, size: number): TextMetrics {
  const key = `${size}:${text}`;
  let metrics = inkCache.get(key);
  if (!metrics) {
    inkContext.font = `${size}px monospace`;
    metrics = inkContext.measureText(text);
    inkCache.set(key, metrics);
  }
  return metrics;
}

function EncodedSymbol({ el, width, height }: { el: CodeElement; width: number; height: number }) {
  const codeType = el.type === 'qrcode' ? '' : el.codeType;
  const ecc = el.type === 'qrcode' ? el.ecc : '';
  const href = React.useMemo(() => symbolImage(el), [el.type, el.content, codeType, ecc]);
  return href
    ? <g>
        {el.type !== 'barcode' && <rect x={0} y={0} width={width} height={height} fill="#fff" />}
        <image href={href} x={0} y={0} width={width} height={height}
          preserveAspectRatio="none" />
      </g>
    : <text x={width / 2} y={height / 2} textAnchor="middle" dominantBaseline="middle"
        style={{ fontSize: Math.min(12, height / 3), fill: '#b42318' }}>数据无效</text>;
}

export default function ElementRenderer({
  el, zoom, dpi, selected, onPointerDown, onPointerMove, onPointerUp, onPointerCancel,
}: Props) {
  // getBox 返回「点(dot)」；先 d2mm 换算成 mm，再乘 zoom(px/mm) 得画布像素
  const { w, h } = getBox(el, dpi);
  const d2mm = (dots: number): number => baseD2mm(dots, dpi);
  const wp = d2mm(w) * zoom;
  const hp = d2mm(h) * zoom;

  let inner: React.ReactNode = null;
  if (el.type === 'text') {
    const { sx, sy } = textGlyphScale(el);
    const f = DOT_FONTS[el.font];
    if (f) {
      // 沿用点阵字体的字符尺寸和排布，仅使用普通 SVG 文本绘制。
      // 内置 1–5：每字符固定 [宽, 高]；.BF2：半角 1 单元、全角 2 单元，行高固定。
      const chars = Array.from(el.content);
      const lineHDots = f[1];
      const dot = d2mm(1) * zoom; // 单点(dot)对应的屏幕像素边长
      let inkTop = Infinity;
      let inkBottom = -Infinity;
      let x = 0;
      const cells = chars.map((ch, i) => {
        const size = charDotSize(el.font, ch) ?? f;
        const cw = d2mm(size[0]) * zoom;
        const yOffDots = Math.max(0, Math.floor((lineHDots - size[1]) / 2));
        const yOff = yOffDots * dot;
        const chH = d2mm(size[1]) * zoom;
        const metrics = inkMetrics(ch, chH);
        const baseline = yOff + metrics.fontBoundingBoxAscent;
        if (metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent > 0) {
          inkTop = Math.min(inkTop, baseline - metrics.actualBoundingBoxAscent);
          inkBottom = Math.max(inkBottom, baseline + metrics.actualBoundingBoxDescent);
        }
        const node = (
          <text key={i} x={x} y={baseline}
            textLength={cw} lengthAdjust="spacingAndGlyphs"
            style={{ fontSize: chH, fill: '#111', fontFamily: 'monospace', whiteSpace: 'pre' }}>
            {ch}
          </text>
        );
        x += cw;
        return node;
      });
      // 保留各字符的相对位置，把整行的可见笔画对齐到文本包围盒。
      const baseH = d2mm(lineHDots) * zoom;
      const inkScale = inkBottom > inkTop ? baseH / (inkBottom - inkTop) : 1;
      const inkOffset = inkBottom > inkTop ? -inkTop * inkScale : 0;
      inner = <g transform={`scale(${sx} ${sy})`}>
        <g transform={`translate(0 ${inkOffset}) scale(1 ${inkScale})`}>{cells}</g>
      </g>;
    } else {
      // 自定义 / TTF：3mm 为 1× 基准；xMult/yMult 可含小数以还原 ZPL 绝对点值
      const baseH = 3 * zoom;
      const metrics = inkMetrics(el.content, baseH);
      const inkHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
      const scale = inkHeight > 0 ? baseH / inkHeight : 1;
      inner = (
        <g transform={`scale(${sx} ${sy})`}>
          <g transform={`scale(1 ${scale})`}>
            <text x={0} y={inkHeight > 0 ? metrics.actualBoundingBoxAscent : metrics.fontBoundingBoxAscent}
              style={{ fontSize: baseH, fill: '#111', fontFamily: 'monospace', whiteSpace: 'pre' }}>
              {el.content}
            </text>
          </g>
        </g>
      );
    }
  } else if (el.type === 'barcode') {
    const barHeight = d2mm(el.height) * zoom;
    inner = (
      <g>
        <EncodedSymbol el={el} width={wp} height={barHeight} />
        {el.humanReadable === 1 && (
          <text x={wp / 2} y={barHeight + 2.5 * zoom} textAnchor="middle"
            style={{ fontSize: 2.25 * zoom, fill: '#111', fontFamily: 'monospace' }}>
            {el.content}
          </text>
        )}
      </g>
    );
  } else if (el.type === 'qrcode') {
    inner = <EncodedSymbol el={el} width={wp} height={hp} />;
  } else if (el.type === 'line') {
    inner = <rect x={0} y={0} width={wp} height={Math.max(hp, 1)} fill="#111" />;
  } else if (el.type === 'box') {
    const t = Math.max(d2mm(el.thickness) * zoom, 1);
    inner = <rect x={0} y={0} width={wp} height={hp} fill="none" stroke="#111" strokeWidth={t} />;
  } else if (el.type === 'ellipse') {
    const t = Math.max(d2mm(el.thickness) * zoom, 1);
    inner = <ellipse cx={wp / 2} cy={hp / 2} rx={wp / 2} ry={hp / 2} fill="none" stroke="#111" strokeWidth={t} />;
  } else if (el.type === 'circle') {
    const t = Math.max(d2mm(el.thickness) * zoom, 1);
    inner = <circle cx={wp / 2} cy={hp / 2} r={wp / 2} fill="none" stroke="#111" strokeWidth={t} />;
  } else if (el.type === 'block') {
    inner = <rect x={0} y={0} width={wp} height={hp} fill="#111" />;
  } else if (el.type === 'reverse') {
    // 反白区：预览用半透明斜线填充示意（实际打印时区域内黑白反转）
    inner = (
      <g>
        <rect x={0} y={0} width={wp} height={hp} fill="#94a3b8" fillOpacity={0.3} />
        <line x1={0} y1={0} x2={wp} y2={hp} stroke="#64748b" strokeWidth={1} />
      </g>
    );
  } else if (el.type === 'diagonal') {
    const t = Math.max(d2mm(el.thickness) * zoom, 1);
    inner = <line x1={0} y1={0} x2={wp} y2={hp} stroke="#111" strokeWidth={t} />;
  } else if (el.type === 'arc') {
    // 圆弧：以 width/height 外接矩形的中心为椭圆心，按起始/扫过角计算起点终点
    const t = Math.max(d2mm(el.thickness) * zoom, 1);
    const rx = wp / 2, ry = hp / 2, cx = rx, cy = ry;
    const a1 = (el.startAngle * Math.PI) / 180;
    const a2 = ((el.startAngle + el.sweepAngle) * Math.PI) / 180;
    const x1 = cx + rx * Math.cos(a1), y1 = cy + ry * Math.sin(a1);
    const x2 = cx + rx * Math.cos(a2), y2 = cy + ry * Math.sin(a2);
    const largeArc = Math.abs(el.sweepAngle) > 180 ? 1 : 0;
    const sweep = el.sweepAngle >= 0 ? 1 : 0;
    inner = (
      <path d={`M ${x1} ${y1} A ${rx} ${ry} 0 ${largeArc} ${sweep} ${x2} ${y2}`}
        fill="none" stroke="#111" strokeWidth={t} />
    );
  } else if (el.type === 'image') {
    if (el.format === 'BITMAP' && hexToBitmapBytes(el.bitmapData).length > 0) {
      // BITMAP 点阵：按「点」坐标生成合并路径，再缩放到画布像素
      const widthBytes = bitmapWidthBytes(el.width);
      const height = Math.max(1, Math.round(el.height));
      const dot = d2mm(1) * zoom;
      inner = (
        <path d={bitmapSvgPath(el.bitmapData, widthBytes, height)} transform={`scale(${dot})`}
          fill="#111" shapeRendering="crispEdges" />
      );
    } else {
      // 位图占位：带交叉对角线与文件名的占位框，不真实渲染图片内容
      inner = (
        <g>
          <rect x={0} y={0} width={wp} height={hp} fill="#f1f5f9" stroke="#94a3b8" strokeWidth={1} />
          <line x1={0} y1={0} x2={wp} y2={hp} stroke="#cbd5e1" strokeWidth={1} />
          <line x1={wp} y1={0} x2={0} y2={hp} stroke="#cbd5e1" strokeWidth={1} />
          <text x={wp / 2} y={hp / 2} textAnchor="middle" dominantBaseline="middle"
            style={{ fontSize: Math.max(8, Math.min(wp, hp) * 0.18), fill: '#64748b', fontFamily: 'monospace' }}>
            {el.format === 'BITMAP' ? 'BITMAP' : el.fileName}
          </text>
        </g>
      );
    }
  } else if (el.type === 'barcode2d') {
    inner = <EncodedSymbol el={el} width={wp} height={hp} />;
  }

  return (
    <g
      key={el.id}
      transform={`translate(${d2mm(el.x) * zoom},${d2mm(el.y) * zoom}) rotate(${el.rotation ?? 0})`}
      onPointerDown={(e) => onPointerDown(e, el)}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      style={{ cursor: 'move', userSelect: 'none', WebkitUserSelect: 'none' }}
    >
      {inner}
      {selected && (
        <rect x={-2} y={-2} width={wp + 4} height={hp + 4}
          fill="none" stroke="#1d4ed8" strokeWidth={1} strokeDasharray="4 3" />
      )}
    </g>
  );
}

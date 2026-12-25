export type ElementType =
  | 'text' | 'barcode' | 'qrcode' | 'line' | 'box'
  | 'ellipse' | 'circle' | 'block' | 'reverse' | 'diagonal' | 'arc'
  | 'image' | 'barcode2d';

export interface BaseElement {
  id: string;
  type: ElementType;
  /** 左上角 X，单位 点(dot)，与 TSPL 指令数值 1:1 */
  x: number;
  /** 左上角 Y，单位 点(dot) */
  y: number;
  /** 旋转角度：0 / 90 / 180 / 270 */
  rotation?: number;
}

export interface TextElement extends BaseElement {
  type: 'text';
  font: string;
  xMult: number;
  yMult: number;
  content: string;
}

export interface BarcodeElement extends BaseElement {
  type: 'barcode';
  codeType: string;
  /** 条码高度，单位 点(dot) */
  height: number;
  /** 可读字符：0 隐藏 / 1 显示 */
  humanReadable: number;
  /** 窄条宽度，单位 点(dot) */
  narrow: number;
  /** 宽条宽度，单位 点(dot) */
  wide: number;
  content: string;
}

export interface QrElement extends BaseElement {
  type: 'qrcode';
  ecc: string;
  /** 模块宽度，单位 点(dot) */
  cellWidth: number;
  /** TSPL 可选二维码型号和掩码；由导入指令保留。 */
  model?: string;
  mask?: string;
  /** 动态字段导入时估计的最小 QR 版本，避免预览缩小二维码。 */
  minVersion?: number;
  content: string;
}

export interface LineElement extends BaseElement {
  type: 'line';
  /** 长度，单位 点(dot) */
  width: number;
  /** 粗细，单位 点(dot) */
  height: number;
}

export interface BoxElement extends BaseElement {
  type: 'box';
  /** 宽，单位 点(dot) */
  width: number;
  /** 高，单位 点(dot) */
  height: number;
  /** 线宽，单位 点(dot) */
  thickness: number;
}

/** 椭圆（ELLIPSE），width/height 为外接矩形的宽高，单位 点(dot) */
export interface EllipseElement extends BaseElement {
  type: 'ellipse';
  width: number;
  height: number;
  /** 线宽，单位 点(dot) */
  thickness: number;
}

/** 圆（CIRCLE），diameter 为直径，单位 点(dot) */
export interface CircleElement extends BaseElement {
  type: 'circle';
  diameter: number;
  /** 线宽，单位 点(dot) */
  thickness: number;
}

/** 填充块（BLOCK），实心矩形 */
export interface BlockElement extends BaseElement {
  type: 'block';
  width: number;
  height: number;
}

/** 反白区域（REVERSE），矩形范围内反白显示 */
export interface ReverseElement extends BaseElement {
  type: 'reverse';
  width: number;
  height: number;
}

/** 反斜线（DIAGONAL），从左下到右上的斜线 */
export interface DiagonalElement extends BaseElement {
  type: 'diagonal';
  /** 横向长度，单位 点(dot) */
  width: number;
  /** 纵向高度，单位 点(dot) */
  height: number;
  /** 线宽，单位 点(dot) */
  thickness: number;
}

/** 圆弧（ARC），width/height 为所在椭圆外接矩形的宽高，单位 点(dot) */
export interface ArcElement extends BaseElement {
  type: 'arc';
  width: number;
  height: number;
  /** 起始角度 0-360 */
  startAngle: number;
  /** 扫过角度 0-360 */
  sweepAngle: number;
  /** 线宽，单位 点(dot) */
  thickness: number;
}

/** BITMAP 叠印模式：0 覆盖 / 1 OR / 2 XOR */
export type BitmapMode = 0 | 1 | 2;

/**
 * 位图/图像：BMP / PCX 引用打印机内存中的文件（PUTBMP / PUTPCX）；
 * BITMAP 将 1 位点阵数据随标签一起发送（BITMAP x,y,宽字节,高,模式,原始点阵）。
 */
export interface ImageElement extends BaseElement {
  type: 'image';
  /** 打印机内存中的图片文件名（BITMAP 格式不使用） */
  fileName: string;
  /** 显示宽，单位 点(dot)；PCX 无宽高，此值为预览占位；BITMAP 为 8 的整数倍 */
  width: number;
  /** 显示高，单位 点(dot) */
  height: number;
  format: 'BMP' | 'PCX' | 'BITMAP';
  /**
   * BITMAP 格式的原始点阵数据（十六进制字符串）：
   * 每行 ceil(width/8) 字节，逐行排列；每字节 MSB 为最左点，0=黑点、1=白点（TSPL BITMAP 约定）。
   */
  bitmapData?: string;
  /** BITMAP 叠印模式，默认 0（覆盖） */
  bitmapMode?: BitmapMode;
  /**
   * BITMAP 格式：上传图片的缩放副本（data URL，最长边 ≤ 1024px）。
   * 修改宽高时按原图重新生成点阵，避免在已二值化的点阵上缩放导致失真。
   */
  bitmapSource?: string;
}

/** 二维条码（PDF417 / DMATRIX / AZTEC / MAXICODE） */
export interface Barcode2dElement extends BaseElement {
  type: 'barcode2d';
  codeType: 'PDF417' | 'DMATRIX' | 'AZTEC' | 'MAXICODE';
  /** 显示宽，单位 点(dot)；仅 PDF417/DMATRIX 携带，其余为预览占位 */
  width: number;
  /** 显示高，单位 点(dot) */
  height: number;
  content: string;
}

export type LabelElement =
  | TextElement
  | BarcodeElement
  | QrElement
  | LineElement
  | BoxElement
  | EllipseElement
  | CircleElement
  | BlockElement
  | ReverseElement
  | DiagonalElement
  | ArcElement
  | ImageElement
  | Barcode2dElement;

export interface PrinterOffset {
  /** 打印机可打印区域相对纸张左上角的偏移，单位 点(dot)，仅用于预览 */
  x: number;
  y: number;
}

export interface LabelSettings {
  /** 标签宽度，单位 mm（SIZE 指令用 mm） */
  width: number;
  /** 标签高度，单位 mm */
  height: number;
  /** 标签间隙，单位 mm */
  gap: number;
  /** 打印内容整体 X 偏移，单位 点(dot)，不改变元素在画布中的坐标 */
  printOffsetX: number;
  /** 打印内容整体 Y 偏移，单位 点(dot) */
  printOffsetY: number;
  /** 打印速度 (IPS) */
  speed: number;
  /** 打印浓度 */
  density: number;
  /** 打印方向 */
  direction: number;
  /** 打印份数 */
  copies: number;
  /** 打印头分辨率（点/英寸），用于点↔mm 换算，默认 203 */
  dpi: number;
}

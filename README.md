# TSPL 标签可视化设计器

一个纯前端的 TSPL（TSC 打印机指令语言）标签设计器。支持可视化拖拽设计、实时预览，以及 TSPL 指令的导出与导入。不依赖打印机连接。

## 界面预览

**标签设计画布**：添加元素、调整标签参数并实时预览。

![标签设计画布、元素列表和参数面板](docs/screenshots/designer.png)

**TSPL 指令编辑器**：查看、编辑、复制或下载生成的打印指令。

![TSPL 指令编辑弹窗](docs/screenshots/tspl-editor.png)

## 功能

- **可视化画布**：按真实物理尺寸（203 DPI，mm ↔ 点换算）预览标签，支持鼠标拖拽移动元素
- **元素多选**：在画布空白处拖动框选相交的元素；按住 Shift/Cmd/Ctrl 框选可追加选择。画布或左侧元素列表中按住 Cmd（macOS）/Ctrl（Windows）点击，可追加或取消选择；普通点击单选，拖动已选元素可整体移动。选中至少两个元素后点击工具栏的对齐图标可选择六种对齐方式；选中至少三个元素后还可选择横向或纵向分散，保持两端元素的位置并均分包围盒间距（可读条码的包围盒包含下方文字）。按 Delete/Backspace 可一次删除选中元素
- **编辑快捷键**：Cmd/Ctrl+A 全选画布元素；选中元素后按 Cmd/Ctrl+C 复制，Cmd/Ctrl+V 粘贴（每次向右下偏移 2 mm）；方向键移动 1 点，Shift+方向键移动 10 点；Cmd/Ctrl+Z 撤销，Cmd/Ctrl+Shift+Z 或 Ctrl+Y 重做。输入框与弹窗保持原有键盘操作
- **适应画布**：点击画布右上角的图标，按当前视口、标尺和标签尺寸将画布放大或缩小到完整可见的最大尺寸
- **新建空白**：清空画布元素并恢复默认标签参数；可通过撤销恢复原设计
- **本地自动保存**：标签设置与元素配置自动保存到当前浏览器本地，下次打开时自动恢复；「新建空白」后的状态也会保存（当次会话仍可撤销）
- **撤销与重做**：工具栏记录最近 30 次标签、元素和变量编辑；一次拖动算一次操作
- **十三类元素**：文本、条形码、二维码、二维条码（PDF417/DataMatrix/Aztec/MaxiCode）、直线、方框、椭圆、圆、圆弧、填充块、反白区、反斜线、图像（BMP/PCX 占位）
- **属性编辑**：坐标、字体、码制、放大倍数、旋转角度等
- **标签信息设置**：标签宽高、间隙、打印速度、浓度、方向、份数（可折叠）
- **导出 TSPL**：一键查看、复制、下载 `.tspl` 指令文件
- **蓝牙打印**：工具栏打印按钮打开蓝牙打印对话框，通过 Web Bluetooth（BLE GATT）选择打印机并把当前标签的 TSPL 指令发送到打印机（含变量预览值）。发送格式对齐佳博 webpage-serial-sdk 蓝牙示例：GBK 编码、CRLF 行尾，带响应写入按 100 字节分片并间隔 50ms，无响应写入按 20 字节分片；默认探测佳博及常见 BLE 串口透传/打印服务（18F0、49535343、E7810A71 等），支持在高级选项中填写自定义服务 UUID。需桌面版 Chrome / Edge 或 Android Chrome，并通过 HTTPS 或 localhost 访问；Safari、Firefox、iOS 浏览器及仅支持经典蓝牙 SPP 的打印机不支持
- **导出 ZPL II**：自研映射，尽量保留文字、条码与二维码、字体名与旋转；无法忠实转换的元素会给出警告
- **导入打印机指令**：支持导入 TSPL，或导入 ZPL II（自研映射：保留字体名、旋转、由字号反推的倍增）。导入 ZPL 时可查看 `^PW` / `^LL` 按所选 DPI 换算的宽长，并按实际纸张尺寸校正；内容中的变量占位符仍会自动补进变量管理
- **变量管理**：定义 `%name%`、`##name##`、`#%name#%` 等自选包围符号的占位符（两侧符号相同，名称以字母或下划线开头），并设置必填预览值；在文本、条码、二维码和二维条码内容中插入变量。在 TSPL 编辑器中点击「应用」或导入 TSPL 时，内容中出现的新变量会自动加入变量管理，预览值为 `0`；已有变量的预览值不变。画布用预览值显示，导出的 `.tspl` 原样保留占位符，供业务程序替换真实数据。变量定义保存在当前浏览器本地，导出的 TSPL 文件不包含预览值。

## 快速开始

```bash
npm install
npm run dev
```

构建产物：

```bash
npm run build   # 输出到 dist/
npm run preview # 预览构建产物
npm run release # 编译并将 dist/ 内容打包为根目录的 tspl-label-designer-<版本号>.zip
```

## 项目结构

```
src/
  main.tsx                  # 入口
  App.tsx                   # 主组件，状态管理
  types.ts                  # 元素与标签类型定义
  defaults.ts               # 默认标签/元素
  index.css                 # 全局样式
  lib/
    units.ts                # mm ↔ 点(dot) 换算
    fonts.ts                # 字体表 / 码制 / 旋转角度常量
    tspl.ts                 # 元素 → TSPL 指令生成 + 包围盒估算
    parse.ts                # TSPL 指令 → 元素解析
    tsplSyntax.ts           # TSPL 指令清单 + 语法高亮
    id.ts                   # 元素 ID 生成
    documentStorage.ts      # 标签设置与元素配置的本地缓存
  components/
    Canvas.tsx              # 画布（拖拽 + 缩放）
    ElementRenderer.tsx     # 单个元素渲染
    ElementLibrary.tsx      # 左侧元素库
    LabelInfoPanel.tsx      # 右侧「标签信息设置」
    ElementPropsPanel.tsx   # 右侧「元素属性设置」
    TsplModal.tsx           # 导出弹窗
    TsplEditor.tsx          # TSPL 代码编辑器（语法高亮 + 标签补全）
    ImportModal.tsx         # 导入弹窗
    ui.tsx                  # 基础 UI 组件
    preview.ts              # 条码/二维码 SVG 编码
```

## 单位约定

TSPL 中不同字段单位不同，本项目已统一处理：

| 字段 | 单位 |
| --- | --- |
| `SIZE` / `GAP` | mm |
| `TEXT` / `BARCODE` / `QRCODE` 坐标 | 点 (dot) |
| 条码高度、`BAR` / `BOX` 尺寸 | 点 (dot) |
| `SPEED` / `DENSITY` / `DIRECTION` | 无单位数值 |

## 内置字体

内置 0–5：中文方格不变，纯英数宽高均为对应中文的一半；同一段文本中英混排时，英数保持表中的半宽，字高与中文一致。`.BF2` 为中文点阵（半角/全角）：

| 字体 | 中文 | 英数 | 说明 |
| --- | --- | --- | --- |
| 0 | 8×8 | 4×4 | 英数半尺寸 |
| 1 | 16×16 | 8×8 | 英数半尺寸 |
| 2 | 20×20 | 10×10 | 英数半尺寸 |
| 3 | 24×24 | 12×12 | 英数半尺寸 |
| 4 | 30×30 | 15×15 | 英数半尺寸 |
| 5 | 38×38 | 19×19 | 英数半尺寸 |
| TSS24.BF2 | 24×24 | 12×24 | 简体中文（GB 码） |
| TST24.BF2 | 24×24 | 12×24 | 繁体中文（Big5 码） |
| Arial | — | — | TTF 矢量 |

字体下拉框末尾可「＋ 添加自定义字体」，自定义字体名持久化到本地；点阵未知的自定义字体按 TTF 等比估算预览。

## 说明

- 画布条码、二维码和二维条码使用 bwip-js 编码为可扫码的 SVG；无效内容显示“数据无效”。预览沿用画布尺寸，实际打印精度以打印机渲染为准；缩放过小或留白不足时可放大画布再扫码。
- 支持导入的指令：`SIZE` / `GAP` / `SPEED` / `DENSITY` / `DIRECTION` / `PRINT` / `TEXT` / `BARCODE` / `QRCODE` / `BAR` / `BOX` / `ELLIPSE` / `CIRCLE` / `ARC` / `BLOCK` / `REVERSE` / `DIAGONAL` / `PUTBMP` / `PUTPCX` / `PDF417` / `DMATRIX` / `AZTEC` / `MAXICODE`，其余指令导入时会提示跳过

## 技术栈

TypeScript · React 18 · Vite

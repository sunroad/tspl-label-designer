# TSPL 标签可视化设计器

一个纯前端的 TSPL（TSC 打印机指令语言）标签设计器。支持可视化拖拽设计、实时预览，以及 TSPL 指令的导出与导入。不依赖打印机连接。

## 界面预览

**标签设计画布**：可视化拖拽排版，右侧编辑标签参数、管理变量和元素属性。

![标签设计画布、元素列表、变量管理与参数面板](docs/screenshots/designer.png)

**变量管理**：按「变量=预览值」批量编辑，改名时同步替换画布占位符。

![批量编辑变量弹窗](docs/screenshots/variables.png)

**TSPL 指令编辑器**：查看、编辑、复制或下载生成的打印指令。

![TSPL 指令编辑弹窗](docs/screenshots/tspl-editor.png)

**蓝牙打印**：通过 Web Bluetooth（BLE GATT）选择打印机并发送当前标签。

![蓝牙打印弹窗](docs/screenshots/bluetooth-print.png)

## 功能

- **可视化画布**：按真实物理尺寸（默认 203 DPI，可自定义打印头 DPI，mm ↔ 点换算）预览标签，支持鼠标拖拽移动元素；拖动时与其他元素及画布边缘、中线吸附对齐并显示引导线
- **标尺与屏幕校准**：工具栏可切换刻度（关闭 / MM / 点）和缩放；「校准屏幕比例」用真实尺子测量屏幕上的测量条，反推屏幕 PPI 后按物理 1:1 显示
- **视图布局**：工具栏视图菜单可切换双侧面板、仅左侧面板、仅右侧面板、仅画布
- **元素多选**：在画布空白处拖动框选相交的元素；按住 Shift/Cmd/Ctrl 框选可追加选择。画布或左侧元素列表中按住 Cmd（macOS）/Ctrl（Windows）点击，可追加或取消选择；普通点击单选，拖动已选元素可整体移动。选中至少两个元素后点击工具栏的对齐图标可选择六种对齐方式；选中至少三个元素后还可选择横向或纵向分散，保持两端元素的位置并均分包围盒间距（可读条码的包围盒包含下方文字）。按 Delete/Backspace 可一次删除选中元素
- **编辑快捷键**：Cmd/Ctrl+A 全选画布元素；选中元素后按 Cmd/Ctrl+C 复制，Cmd/Ctrl+V 粘贴（每次向右下偏移 2 mm）；方向键移动 1 点，Shift+方向键移动 10 点；Cmd/Ctrl+Z 撤销，Cmd/Ctrl+Shift+Z 或 Ctrl+Y 重做。输入框与弹窗保持原有键盘操作
- **适应画布**：点击画布右上角的图标，按当前视口、标尺和标签尺寸将画布放大或缩小到完整可见的最大尺寸
- **新建空白**：清空画布元素并恢复默认标签参数；可通过撤销恢复原设计
- **本地自动保存**：标签设置与元素配置自动保存到当前浏览器本地，下次打开时自动恢复；「新建空白」后的状态也会保存（当次会话仍可撤销）。变量定义、自定义字体和屏幕校准结果同样保存在本地
- **撤销与重做**：工具栏记录最近 30 次标签、元素和变量编辑；一次拖动算一次操作
- **十三类元素**：文本、条形码、二维码、二维条码（PDF417/DataMatrix/Aztec/MaxiCode）、直线、方框、椭圆、圆、圆弧、填充块、反白区、反斜线、图像（BMP/PCX 引用打印机内存文件；BITMAP 随标签发送原始点阵，可上传本地图片自动转 1 位黑白点阵或直接编辑十六进制数据）
- **属性编辑**：坐标、字体、码制、放大倍数、旋转角度等；内容输入框旁的 ＋ 菜单会在当前光标位置插入变量；二维码内容支持多行输入，导出 TSPL 时将换行编码为 `\[L]` / `\[R]`、导入时还原，导出 ZPL 时通过 `^FH_` 十六进制转义保留换行
- **标签信息与打印机设置**：标签宽高、间隙；TSPL 偏移（`REFERENCE`）、打印速度、浓度、方向、份数、打印头 DPI；打印机偏移仅校准预览，不写入 TSPL（正值向右、向下）
- **导出 TSPL**：一键查看、复制、下载 `.tspl` 指令文件
- **蓝牙打印**：工具栏打印按钮打开蓝牙打印对话框并直接触发浏览器设备选择器（对齐菜包码打印工站网页打印实现），通过 Web Bluetooth（BLE GATT）连接打印机并把当前标签的 TSPL 指令发送到打印机（含变量预览值）。连接保存在页面会话中：关闭/重开弹窗不断开，记住上次连接的打印机并在刷新后通过 `getDevices()` 自动恢复，意外断开自动重连 3 次，用户点击/切回页面时再次重试；仅在点击「断开连接」时清除记忆设备。发送格式对齐佳博 webpage-serial-sdk 蓝牙示例：GBK 编码、CRLF 行尾，带响应写入按 100 字节分片并间隔 50ms，无响应写入按 20 字节分片；默认探测佳博及常见 BLE 串口透传/打印服务（18F0、49535343、E7810A71 等），支持复用已授权设备（浏览器支持 `navigator.bluetooth.getDevices` 时），并可在高级选项中填写自定义服务 UUID。需桌面版 Chrome / Edge 或 Android Chrome，并通过 HTTPS 或 localhost 访问；Safari、Firefox、iOS 浏览器及仅支持经典蓝牙 SPP 的打印机不支持
- **导出 ZPL II**：自研映射，尽量保留文字、条码与二维码、字体名与旋转，以及内容中的换行；无法忠实转换的元素会给出警告
- **导入打印机指令**：上传 `.tspl` / `.zpl` / `.tsc` / `.txt` / `.prn` 文件或粘贴指令，自动识别 TSPL 或 ZPL II 格式。导入 TSPL 时可选择打印头 DPI；导入 ZPL II 使用自研映射（保留字体名、旋转、由字号反推的倍增），可查看 `^PW` / `^LL` 按所选 DPI 换算的宽长，并按实际纸张尺寸校正（元素等比缩放）。内容中的变量占位符会自动补进变量管理
- **变量管理**：定义 `%name%`、`##name##`、`#%name#%` 等自选包围符号的占位符（两侧使用相同的 1–4 个符号）或 `{{name}}` 格式（名称以字母或下划线开头），并设置必填预览值（支持多行输入；批量编辑中换行写作 `\n`，反斜杠写作 `\\`）；在文本、条码、二维码和二维条码内容中，可通过输入框旁的 ＋ 菜单在当前光标位置插入变量。点击「批量编辑变量」可按每行 `变量=预览值` 编辑：空行忽略，同名变量更新预览值，删除行即删除变量，格式错误会指出具体行号；变量改名且保留原预览值时，会通过预览值匹配同步替换画布中的占位符（多个变量同时改名时一次性替换，避免链式覆盖）。在 TSPL 编辑器中点击「应用」或导入 TSPL 时，内容中出现的新变量会自动加入变量管理，预览值为 `0`；已有变量的预览值不变。画布用预览值显示，导出的 `.tspl` 原样保留占位符，供业务程序替换真实数据。变量定义保存在当前浏览器本地，导出的 TSPL 文件不包含预览值。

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
  App.tsx                   # 主组件，状态管理与工具栏操作
  types.ts                  # 元素与标签类型定义
  defaults.ts               # 默认标签/元素
  index.css                 # 全局样式
  lib/
    units.ts                # mm ↔ 点(dot) 换算、屏幕 PPI 校准
    fonts.ts                # 字体表 / 码制 / 旋转角度常量 / 自定义字体
     tspl.ts                 # 元素 → TSPL 指令生成 + 包围盒估算
     bitmap.ts               # BITMAP 1 位点阵：十六进制/字节转换、图片转点阵、预览路径
     parse.ts                # TSPL 指令 → 元素解析
    tsplSyntax.ts           # TSPL 指令清单 + 语法高亮
    zpl.ts                  # ZPL II 导出与导入映射
    importFormat.ts         # 导入文件/文本的 TSPL / ZPL 格式识别
    variables.ts            # 变量定义、预览替换、批量编辑与改名同步
    documentStorage.ts      # 标签设置与元素配置的本地缓存
    guides.ts               # 拖拽吸附与对齐引导线计算
    bluetoothPrint.ts       # Web Bluetooth 连接、GBK 编码与分包写入
    gbk.ts                  # GBK 编码（反推 TextDecoder 码表）
    printerSession.ts       # 网页蓝牙打印会话：记住/恢复设备、自动重连、发送 TSPL
    asciiDot.ts             # 内置点阵字体的字符点阵化
    id.ts                   # 元素 ID 生成
  components/
    Canvas.tsx              # 画布（拖拽、框选、吸附、缩放、标尺）
    Ruler.tsx               # 水平/垂直标尺
    ElementRenderer.tsx     # 单个元素渲染
    ElementIcon.tsx         # 元素类型图标
    ElementLibrary.tsx      # 左侧元素库与元素列表
    AlignToolbar.tsx        # 对齐与分散工具条
    LabelInfoPanel.tsx      # 右侧「标签信息设置」「打印机设置」
    VariablePanel.tsx       # 右侧「变量管理」与批量编辑弹窗
    ElementPropsPanel.tsx   # 右侧「元素属性设置」
    TsplModal.tsx           # TSPL / ZPL 指令弹窗
    TsplEditor.tsx          # TSPL 代码编辑器（语法高亮 + 标签补全）
    ImportModal.tsx         # 导入打印机指令弹窗
    PrintModal.tsx          # 蓝牙打印弹窗
    CalibrateModal.tsx      # 屏幕比例校准弹窗
    ui.tsx                  # 基础 UI 组件
    preview.ts              # 条码/二维码 SVG 编码
```

## 单位约定

TSPL 中不同字段单位不同，本项目已统一处理：

| 字段 | 单位 |
| --- | --- |
| `SIZE` / `GAP` | mm |
| `TEXT` / `BARCODE` / `QRCODE` 坐标、`REFERENCE` 偏移 | 点 (dot) |
| 条码高度、`BAR` / `BOX` 尺寸 | 点 (dot) |
| `SPEED` / `DENSITY` / `DIRECTION` / `PRINT` | 无单位数值 |

## 内置字体

内置点阵字体按 TSPL 手册规格估算包围盒与预览尺寸；数字字体 1–5 为固定字宽（仅英数），中文点阵需选 TSS / TST 字体：

| 字体 | 中文 | 英数 | 说明 |
| --- | --- | --- | --- |
| 0 | — | 可缩放 | TrueType（TSPL2，按 3 mm 基准估算） |
| 1 | — | 8×12 | 固定字宽点阵 |
| 2 | — | 12×20 | 固定字宽点阵 |
| 3 | — | 16×24 | 固定字宽点阵 |
| 4 | — | 24×32 | 固定字宽点阵 |
| 5 | — | 32×48 | 固定字宽点阵 |
| TSS16.BF2 | 16×16 | 8×16 | 简体中文（GB 码） |
| TST16.BF2 | 16×16 | 8×16 | 繁体中文（Big5 码） |
| TSS24.BF2 | 24×24 | 12×24 | 简体中文（GB 码） |
| TST24.BF2 | 24×24 | 12×24 | 繁体中文（Big5 码） |
| Arial | — | — | TTF 矢量 |

字体下拉框末尾可「＋ 添加自定义字体」，自定义字体名持久化到本地；点阵未知的自定义字体按 TTF 等比估算预览。

## 说明

- 画布条码、二维码和二维条码使用 bwip-js 编码为可扫码的 SVG；无效内容显示“数据无效”。预览沿用画布尺寸，实际打印精度以打印机渲染为准；缩放过小或留白不足时可放大画布再扫码。
- 点阵字体在画布上按字符格宽高近似绘制，实际字形以打印机固件为准。
- 支持导入的指令：`SIZE` / `GAP` / `SPEED` / `DENSITY` / `DIRECTION` / `REFERENCE` / `PRINT` / `TEXT` / `BARCODE` / `QRCODE` / `BAR` / `BOX` / `ELLIPSE` / `CIRCLE` / `ARC` / `BLOCK` / `REVERSE` / `DIAGONAL` / `PUTBMP` / `PUTPCX` / `BITMAP` / `PDF417` / `DMATRIX` / `AZTEC` / `MAXICODE`；`CLS` / `REFLECT` / `CODEPAGE` / `SHIFT` / `OFFSET` / `SET` / `DOWNLOAD` / `EOP` 及其余未知指令导入时会提示跳过
- `BITMAP x,y,width,height,mode,data`：`width` 为每行字节数（1 字节 = 8 点），`height` 为行数，`mode` 为 0 覆盖 / 1 OR / 2 XOR；`data` 为 `width × height` 字节原始点阵，逐行排列，每字节 MSB 为最左点、0 = 黑点、1 = 白点（与 TSPL BITMAP 一致；不足部分按白点 0xFF 补齐）。属性面板中宽度按「字节」输入（与指令参数一致），高度按「点」输入；上传图片时宽度自动按 8 点对齐。上传图片时会保留一份缩放后的原图副本（最长边 ≤ 1024px），之后修改宽/高会保持比例并从原图重新生成点阵，也可点「重新生成」按当前尺寸重转。设计器与指令编辑器用十六进制展示点阵数据（便于编辑和导入），蓝牙打印和下载 `.tspl` 时自动还原为原始字节流，因此适合随标签下发的动态图片

## 技术栈

TypeScript · React 18 · Vite

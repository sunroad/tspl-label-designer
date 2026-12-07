# ZPL 可读风格导出 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `generateZPL` 输出明文中文与可读字段风格（`^CW`/`^FW`/`^GB...,B,0`/`MM,A`），并保持导出→导入 round-trip。

**Architecture:** 只改 `src/lib/zpl.ts` 的导出路径：重写 `field()`、扩展 `fontCommand`/`generateZPL` 页眉（统一旋转时写 `^FW`、自定义字体写 `^CW`），方框与二维码改输出格式。导入与 UI 不动。以 `src/lib/zpl.test.ts` 驱动，TDD 逐步替换旧断言。

**Tech Stack:** TypeScript、Vitest（`npx vitest run src/lib/zpl.test.ts`）、现有 `DOT_FONTS` / `LabelElement` 类型。

**Spec:** `docs/superpowers/specs/2026-03-16-zpl-readable-export-design.md`

---

## File map

| File | Responsibility |
|------|----------------|
| `src/lib/zpl.ts` | `field`、字体槽位、`^FW` 页眉、`generateZPL` 字段行 |
| `src/lib/zpl.test.ts` | 导出断言与 round-trip；导入用例保持不动 |

---

### Task 1: `field()` 明文 + 局部转义

**Files:**
- Modify: `src/lib/zpl.ts`（`field`，约 52–56 行）
- Modify: `src/lib/zpl.test.ts`（导出相关前两个用例）

- [ ] **Step 1: 改写失败断言（字段编码）**

把 `src/lib/zpl.test.ts` 里第一个用例改为期望明文中文与 `MM,A`（其余 GB/`^FW` 等可先放宽，本任务只锁 `field` 相关；若整测因其它未改项失败，下一步只实现 `field`，其余失败留给后续任务）。

将第一个测试改为：

```ts
it('将演示标签转换为有纸张尺寸、文字、条码、二维码和打印份数的 ZPL II', () => {
  const { code, warnings } = generateZPL(DEFAULT_LABEL, DEFAULT_ELEMENTS);
  expect(code).toMatch(/^\^XA\n/);
  expect(code).toContain('^CI28');
  expect(code).toContain('^PW480\n^LL320\n');
  expect(code).toContain('^FD产品名称^FS');
  expect(code).not.toContain('_E4_BA_A7'); // 不再整段 hex「产」
  expect(code).toContain('^BC');
  expect(code).toContain('^FDMM,Ahttps://example.com^FS');
  expect(code).toMatch(/\^PQ1\n\^XZ$/);
  expect(warnings).toEqual(expect.arrayContaining([
    expect.stringContaining('非 ASCII'),
    expect.stringContaining('介质校准'),
  ]));
});
```

将第二个测试改为：

```ts
it('偏移、DPI、旋转、份数和指令字符均按 ZPL 字段语义输出', () => {
  const text: LabelElement = {
    id: 't', type: 'text', x: 1.6, y: 3.4, font: '3', xMult: 2, yMult: 1,
    rotation: 90, content: 'A^~_中文',
  };
  const { code } = generateZPL(
    { ...DEFAULT_LABEL, width: 25.4, height: 50.8, dpi: 300, printOffsetX: 4, printOffsetY: -2, copies: 3, gap: 0 },
    [text],
  );
  expect(code).toContain('^PW300\n^LL600\n^LS4\n^LT-2');
  expect(code).toContain('^FH_^FDA_5E_7E_5F中文^FS');
  expect(code).toContain('^PQ3\n^XZ');
});
```

- [ ] **Step 2: 跑测试确认 field 相关失败**

Run: `npx vitest run src/lib/zpl.test.ts`

Expected: 至少上述用例因仍输出整段 `_XX` / `LA,` hex 而 FAIL。

- [ ] **Step 3: 实现 `field()`**

替换 `src/lib/zpl.ts` 中的 `field`：

```ts
/** ^CI28 下明文 UTF-8；仅 ^ ~ _ 经 ^FH_ 转义，避免注入指令或误触发 hex。 */
function field(value: string): string {
  if (!/[\^~_]/.test(value)) return `^FD${value}^FS`;
  let escaped = '';
  for (const ch of value) {
    if (ch === '^' || ch === '~' || ch === '_') {
      for (const byte of new TextEncoder().encode(ch)) {
        escaped += `_${byte.toString(16).padStart(2, '0').toUpperCase()}`;
      }
    } else {
      escaped += ch;
    }
  }
  return `^FH_^FD${escaped}^FS`;
}
```

同时把二维码行从 `field(\`LA,${el.content}\`)` 临时改为 `field(\`MM,A${el.content}\`)`（本任务一并改载荷前缀，命令形态留给 Task 3）。

- [ ] **Step 4: 再跑测试**

Run: `npx vitest run src/lib/zpl.test.ts`

Expected: Task 1 两个用例中与 `field`/中文/`MM,A` 内容相关的断言通过；其它旧断言若仍 FAIL 可先不管，但不要引入语法错误。若第一个用例仍因旧的 `toContain('^FH^FD')` 残留而失败，确认 Step 1 已删掉旧断言。

- [ ] **Step 5: Commit**

```bash
git add src/lib/zpl.ts src/lib/zpl.test.ts
git commit -m "$(cat <<'EOF'
feat(zpl): 导出字段改为明文 UTF-8，仅转义危险字符

EOF
)"
```

---

### Task 2: `^GB` 输出 `,B,0`

**Files:**
- Modify: `src/lib/zpl.ts`（`generateZPL` 中 line/block/box/reverse）
- Modify: `src/lib/zpl.test.ts`

- [ ] **Step 1: 加强演示用例对 GB 的断言**

在第一个测试中追加（或替换旧的 `^GB160,3,3^FS`）：

```ts
  expect(code).toContain('^GB160,3,3,B,0^FS');
  expect(code).toMatch(/\^GB\d+,\d+,\d+,B,0\^FS/);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/lib/zpl.test.ts -t '将演示标签转换'`

Expected: FAIL（仍是 `^GB160,3,3^FS` 无 `,B,0`）。

- [ ] **Step 3: 实现 GB 后缀**

在 `generateZPL` 中：

```ts
case 'line':
case 'block': {
  const origin = `^FO${dot(el.x)},${dot(el.y)}`;
  lines.push(`${origin}^GB${dot(el.width)},${dot(el.height)},${dot(el.height)},B,0^FS`);
  break;
}
case 'box': {
  const origin = `^FO${dot(el.x)},${dot(el.y)}`;
  lines.push(`${origin}^GB${dot(el.width)},${dot(el.height)},${dot(el.thickness)},B,0^FS`);
  break;
}
case 'reverse': {
  const origin = `^FO${dot(el.x)},${dot(el.y)}`;
  lines.push(`${origin}^GB${dot(el.width)},${dot(el.height)},${dot(el.height)},B,0^FR^FS`);
  break;
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/lib/zpl.test.ts -t '将演示标签转换'`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/zpl.ts src/lib/zpl.test.ts
git commit -m "$(cat <<'EOF'
feat(zpl): 方框与线条导出补齐 ^GB ...,B,0

EOF
)"
```

---

### Task 3: 页级 `^FW` + 二维码命令形态

**Files:**
- Modify: `src/lib/zpl.ts`（`generateZPL` 页眉与 barcode/qr/text 方向字母）
- Modify: `src/lib/zpl.test.ts`

- [ ] **Step 1: 新增/更新断言**

在第一个演示用例中增加：

```ts
  expect(code).toContain('^FWN'); // DEFAULT_ELEMENTS 全 0°
  expect(code).toMatch(/\^BQ,2,4\^FDMM,Ahttps:\/\/example\.com\^FS/);
```

第二个用例（单元素 90°）增加：

```ts
  expect(code).toContain('^FWR');
  expect(code).toMatch(/\^A3,\d+,\d+\^FO/); // 有 ^FW 时省略方向字母；字体在 FO 前
```

新增混合旋转用例：

```ts
it('旋转不一致时不写页级 ^FW，字段自带方向', () => {
  const elements: LabelElement[] = [
    { id: 'a', type: 'text', x: 10, y: 20, font: '3', xMult: 1, yMult: 1, rotation: 0, content: 'A' },
    { id: 'b', type: 'text', x: 30, y: 40, font: '3', xMult: 1, yMult: 1, rotation: 90, content: 'B' },
  ];
  const { code } = generateZPL(DEFAULT_LABEL, elements);
  expect(code).not.toMatch(/\^FW[NRIB]/);
  expect(code).toContain('^A3N,');
  expect(code).toContain('^A3R,');
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/lib/zpl.test.ts -t '演示标签|指令字符|旋转不一致'`

Expected: FAIL（尚无 `^FW`、二维码仍可能是 `^BQN`）。

- [ ] **Step 3: 实现页级旋转与命令形态**

在 `generateZPL` 开头（warnings 之后、循环之前）计算：

```ts
const oriented = elements.filter((el) => el.type === 'text' || el.type === 'barcode' || el.type === 'qrcode');
const rotations = oriented.map((el) => el.rotation ?? 0);
const pageRotation = oriented.length > 0 && rotations.every((r) => r === rotations[0]) ? rotations[0] : null;
const omitOrient = pageRotation !== null;
```

页眉构建改为：

```ts
const lines = ['^XA'];
if (pageRotation !== null) lines.push(`^FW${orientation(pageRotation)}`);
lines.push(
  '^CI28',
  `^PW${mm2d(label.width, label.dpi)}`,
  `^LL${mm2d(label.height, label.dpi)}`,
  `^LS${dot(label.printOffsetX)}`,
  `^LT${dot(label.printOffsetY)}`,
  `^PR${label.speed}`,
  `^MD${label.density - 10}`,
);
```

（`^CW` 插入点留给 Task 4：在 `^FW` 之后、`^CI28` 之前。）

更新 `fontCommand`：

```ts
function fontCommand(
  font: string,
  rotation: number,
  height: number,
  width: number,
  omitOrient = false,
  slot?: string,
): string {
  const orient = omitOrient ? '' : orientation(rotation);
  if (slot) return `^A${slot}${orient},${height},${width}`;
  if (/^[0-9]$/.test(font)) return `^A${font}${orient},${height},${width}`;
  // ^A@ 的方向位在 omit 时留空，写成 ^A@,h,w,name（导入 parseOrientSize 已支持回落 ^FW）
  return `^A@${orient},${height},${width},${font}`;
}
```

文字行改为「字体在 FO 前」：

```ts
const box = estimateZplTextBox(el.content, width, height);
const fo = pivotToFo(el.x, el.y, box.w, box.h, el.rotation ?? 0);
const origin = `^FO${dot(fo.x)},${dot(fo.y)}`;
lines.push(`${fontCommand(el.font, el.rotation ?? 0, height, width, omitOrient)}${origin}${field(el.content)}`);
```

条码：`omitOrient` 时用 `^BC,` / `^B3,`（逗号后直接高度），否则保持 `^BCN,` 等。

二维码：

```ts
const orientPart = omitOrient ? '' : orientation(el.rotation ?? 0);
lines.push(`${origin}^BQ${orientPart},2,${dot(el.cellWidth)}${field(`MM,A${el.content}`)}`);
```

- [ ] **Step 4: 跑测试**

Run: `npx vitest run src/lib/zpl.test.ts`

Expected: Task 1–3 相关用例 PASS；round-trip 用例可能因 `^A@R` 变成 `^FWR`+`^A@,` 需在本任务末尾把 `自研导出再导入` 中的 `expect(code).toContain('^A@R,72,24,TSS24.BF2')` 改为：

```ts
  expect(code).toContain('^FWR');
  expect(code).toContain('^A@,72,24,TSS24.BF2');
  expect(code).toContain('^A3,24,24'); // 原 ^A3I 在统一 180° 时省略 I——注意该用例两元素旋转分别为 90 与 180，应走「不一致」分支！
```

核对 `自研导出再导入时字体与旋转可 round-trip`：元素旋转为 90 与 180，**不应**有 `^FW`；断言保持：

```ts
  expect(code).not.toMatch(/\^FW[NRIB]/);
  expect(code).toContain('^A@R,72,24,TSS24.BF2');
  expect(code).toContain('^A3I,24,24');
```

并确认解析后的 elements 仍 round-trip。

- [ ] **Step 5: Commit**

```bash
git add src/lib/zpl.ts src/lib/zpl.test.ts
git commit -m "$(cat <<'EOF'
feat(zpl): 同向旋转导出 ^FW，并调整字段方向与二维码形态

EOF
)"
```

---

### Task 4: `^CW` 槽位与 `^An`

**Files:**
- Modify: `src/lib/zpl.ts`
- Modify: `src/lib/zpl.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('自定义 TTF 经 ^CW 映射为 ^An，同向时配合 ^FW', () => {
  const elements: LabelElement[] = [
    {
      id: 't', type: 'text', x: 100, y: 64, font: 'SCN.TTF',
      xMult: 2.5, yMult: 2.5, rotation: 90, content: '产品编码: %POPartNumber%',
    },
  ];
  const { code } = generateZPL(DEFAULT_LABEL, elements);
  expect(code).toContain('^FWR');
  expect(code).toContain('^CW1,E:SCN.TTF');
  expect(code).toMatch(/\^A1,\d+,\d+\^FO/);
  expect(code).toContain('^FD产品编码: %POPartNumber%^FS');
  expect(code).not.toContain('^A@');
});
```

可选：超过 9 个自定义字体时 warning + 回退 `^A@`（若时间紧可只测前 9 个映射；实现仍应按 spec 回退）。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/lib/zpl.test.ts -t '自定义 TTF'`

Expected: FAIL（无 `^CW1`）。

- [ ] **Step 3: 实现字体槽位**

在 `generateZPL` 中，`pageRotation` 计算之后：

```ts
function isCustomFont(font: string): boolean {
  return !(font in DOT_FONTS) && !/^[0-9]$/.test(font);
}

const fontSlots = new Map<string, string>();
for (const el of elements) {
  if (el.type !== 'text' || !isCustomFont(el.font)) continue;
  if (fontSlots.has(el.font)) continue;
  if (fontSlots.size >= 9) continue;
  fontSlots.set(el.font, String(fontSlots.size + 1));
}
```

页眉在 `^FW` 之后插入：

```ts
for (const [name, slot] of fontSlots) {
  lines.push(`^CW${slot},E:${name}`);
}
```

文字分支：

```ts
const slot = fontSlots.get(el.font);
if (!slot && isCustomFont(el.font)) {
  warnings.push(`${at}：自定义字体超过 9 个，${el.font} 回退为 ^A@。`);
}
// fontCommand(..., omitOrient, slot)
lines.push(`${fontCommand(el.font, el.rotation ?? 0, height, width, omitOrient, slot)}${origin}${field(el.content)}`);
```

保留「字体需打印机安装」类既有 warning。

- [ ] **Step 4: 跑测试**

Run: `npx vitest run src/lib/zpl.test.ts`

Expected: 全部 PASS（含导入用例）。若 round-trip 中 `TSS24.BF2` 仍走 `^A@`（因其在 `DOT_FONTS`），符合 spec。

- [ ] **Step 5: Commit**

```bash
git add src/lib/zpl.ts src/lib/zpl.test.ts
git commit -m "$(cat <<'EOF'
feat(zpl): 自定义字体导出 ^CW 槽位与 ^An

EOF
)"
```

---

### Task 5: 全量回归与 header 顺序核对

**Files:**
- Modify: `src/lib/zpl.test.ts`（如需补 header 顺序断言）
- Verify: `src/lib/zpl.ts`

- [ ] **Step 1: 增加页眉顺序断言**

```ts
it('可读导出页眉顺序为 XA → FW → CW → CI28 → 尺寸', () => {
  const elements: LabelElement[] = [
    { id: 't', type: 'text', x: 10, y: 10, font: 'SCN.TTF', xMult: 1, yMult: 1, rotation: 90, content: '你好' },
  ];
  const { code } = generateZPL({ ...DEFAULT_LABEL, gap: 0 }, elements);
  expect(code).toMatch(/^\^XA\n\^FWR\n\^CW1,E:SCN\.TTF\n\^CI28\n\^PW/);
});
```

- [ ] **Step 2: 跑全文件测试**

Run: `npx vitest run src/lib/zpl.test.ts`

Expected: 全部 PASS。

- [ ] **Step 3: 对照 spec 自检清单**

- [ ] 明文中文 / 局部 `^FH_`
- [ ] `^CWn,E:…` + `^An`
- [ ] 同向 `^FW`；异向无 `^FW`
- [ ] `^GB...,B,0`
- [ ] 二维码 `MM,A` 明文
- [ ] 无业务 `//` 注释、无强制 `^MNY`
- [ ] 导入用例未改且仍绿

- [ ] **Step 4: Commit**

```bash
git add src/lib/zpl.ts src/lib/zpl.test.ts
git commit -m "$(cat <<'EOF'
test(zpl): 锁定可读导出页眉顺序并完成回归

EOF
)"
```

---

## Spec coverage self-check

| Spec 项 | Task |
|---------|------|
| `field()` 明文 + `^`/`~`/`_` | Task 1 |
| `^CW` + `^An`，>9 回退 | Task 4 |
| 同向 `^FW` / 异向字段方向 | Task 3 |
| `^GB...,B,0` | Task 2 |
| 二维码 `MM,A` | Task 1+3 |
| 字体在 FO 前 | Task 3 |
| 不改 import/UI/注释/`^MNY` | 全计划未触及 |
| 测试计划 1–6 | Tasks 1–5 |

## Execution handoff

Plan complete and saved to `docs/superpowers/plans/2026-03-16-zpl-readable-export.md`. Two execution options:

**1. Subagent-Driven (recommended)** — 每个 Task 派一个新子代理，Task 间做审查，迭代快  

**2. Inline Execution** — 本会话按 executing-plans 连续执行，设检查点  

Which approach?

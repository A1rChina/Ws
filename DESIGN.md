---
name: Ways SCM · Tone UI v12
description: 汽车/制造业供应链协同工作台设计系统（基于 Tone UI v12.0.0 · Radix Sand 暖中性基底 × 纯墨单色 90/9/1 克制原则）
version: 1.0.0
source: vendor/tone/01-tokens.generated.css
modes:
  - light
  - dark
colors:
  canvas: "#f7f7f5"
  surface: "#ffffff"
  sidebar: "#f2f2ef"
  recessed: "#eeeeea"
  border: "#e6e6e1"
  border-strong: "#d2d1cb"
  border-control: "#8f8d86"
  ink: "#1a1a17"
  ink-secondary: "#383733"
  ink-muted: "#504f4a"
  ink-faint: "#63625d"
  accent: "#1a1a17"
  on-accent: "#fdfdfc"
  success: "#1a7e64"
  success-ink: "#156f57"
  success-soft: "#eef8f3"
  success-border: "#cde8db"
  warning: "#b87700"
  warning-solid: "#ffc53d"
  warning-ink: "#8a4f00"
  warning-soft: "#fcf8e3"
  warning-border: "#eedfa4"
  danger: "#ce2d32"
  danger-ink: "#bf2328"
  danger-soft: "#fdf1f2"
  danger-border: "#f4d1d2"
  info: "#2563a8"
  info-ink: "#1d5796"
  info-soft: "#f2f6fb"
  info-border: "#d7e4f2"
  ai: "#5b5bd6"
  ai-ink: "#524ec2"
  ai-soft: "#f4f4fd"
  ai-border: "#dcdef9"
  chart-1: "#1a1a17"
  chart-2: "#65645f"
  chart-3: "#a1a09a"
  chart-4: "#e54d2e"
  chart-5: "#29a383"
  chart-div-neg: "#e5484d"
  chart-div-mid: "#e3e3e0"
  chart-div-pos: "#29a383"
typography:
  sans: '"Tone CJK Sans", "Inter", "MiSans VF", "HarmonyOS Sans SC", "OPPO Sans 4.0", -apple-system, "PingFang SC", "Microsoft YaHei UI", sans-serif'
  display: '"Tone CJK Sans", "Instrument Sans", "Inter", "MiSans VF", -apple-system, "PingFang SC", "Microsoft YaHei UI", sans-serif'
  mono: '"Tone Mono", "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
  ui-base: 15px
  scale:
    xs: 12px
    sm: 13px
    caption: 14px
    base: 15px
    lg: 17px
    xl: 19px
    2xl: 25px
  weights:
    regular: 400
    medium: 500
    semibold: 600
  numeric: tabular-nums
rounded:
  sm: 6px
  md: 10px
  lg: 16px
  xl: 22px
  pill: 9999px
  corner-shape: superellipse(1.75)
spacing:
  unit: 4px
  inline-gap: 6px
  field-gap: 12px
  section-gap: 24px
  control-h-sm: 32px
  control-h-md: 36px
  control-h-lg: 42px
z-index:
  base: 0
  sticky: 20
  header: 30
  dock: 40
  modal: 50
  popover: 60
  toast: 70
  tooltip: 80
motion:
  press-in: 90ms
  control: 160ms
  surface: 220ms
  sheet: 300ms
  spring: 360ms
  reduced-motion-fade: 120ms
---

# Ways SCM 设计系统（DESIGN.md）

> 本文档遵循 Stitch `DESIGN.md` 规范，作为 **Ways SCM**（Vanilla JS + `esbuild` 单文件打包，底座为 **Tone UI v12.0.0**）的唯一视觉与交互事实来源。所有前端新增或重构都应优先复用 `vendor/tone/` 的 tokens 与纯 CSS 配方，禁止另起平行颜色、阴影、圆角和组件规范。

## 1. Overview（设计定位）

- **气质关键词**：克制、精密、暖中性、高可读、工整表格。
- **90 / 9 / 1 色彩配比**：
  - **90% 暖沙基底**：`--tone-bg`（`#f7f7f5`）画布轻托纯白卡片 `--tone-bg-card`（`#ffffff`），用细边 `--tone-border` 与柔影 `--tone-shadow-card` 区分层级。
  - **9% 纯墨与次级灰阶**：标题、正值、主操作按钮使用 `--tone-ink` / `--tone-accent`（`#1a1a17`）；说明、表头、辅助图标使用 `--tone-ink-muted` / `--tone-ink-faint`。
  - **1% 语义强调**：绿色（成功/已配料/齐套）、琥珀（预警/待拣料/冲突待核）、红色（缺口/逾期/删除）、蓝色（信息/待配料/预测/进行中）、靛紫（特殊系统/智能辅助）仅用于状态标签、关键数字差额和危险操作提示。
- **零框架约束**：本项目不引入 React/Vue/Tailwind。直接通过 Tone DOM Contract v1（`data-variant` / `data-size` / `data-state` / `data-tone`）驱动纯 CSS 组件配方。

## 2. Colors（色彩与语义映射）

业务样式 **禁止硬编码 hex / rgb**，统一使用 `--tone-*` 变量（同时为 `[data-tone-mode="dark"]` 暗色模式做好兼容）。

| 业务语义 | 背景（soft） | 描边（border） | 文字（ink） | 强调/实心 | Badge `data-tone` |
| --- | --- | --- | --- | --- | --- |
| 默认 / 已取消 / 中性 | `--tone-bg-subtle` | `--tone-border` | `--tone-ink-muted` | `--tone-ink` | `neutral` |
| 主强调 / 正式 / 当前选中 | `--tone-accent-soft` | `--tone-accent-border` | `--tone-accent-ink` | `--tone-accent` | `accent` |
| 成功 / 已配料 / 齐套 / 已签收 / 在线 | `--tone-success-soft` | `--tone-success-border` | `--tone-success-ink` | `--tone-success` | `success` |
| 预警 / 待拣料 / 冲突待核 / 低库存 | `--tone-warning-soft` | `--tone-warning-border` | `--tone-warning-ink` | `--tone-warning` | `warning` |
| 危险 / 缺口 / 逾期 / 失败 / 不可逆 | `--tone-danger-soft` | `--tone-danger-border` | `--tone-danger-ink` | `--tone-danger` | `destructive` |
| 信息 / 待配料 / 预测 / 金蝶待同步 | `--tone-info-soft` | `--tone-info-border` | `--tone-info-ink` | `--tone-info` | `info` |
| 扩展标识 / 特殊工艺 / 批量操作 | `--tone-ai-soft` | `--tone-ai-border` | `--tone-ai-ink` | `--tone-ai` | `ai` |

### 废弃的硬编码色映射表

| 旧硬编码色 | 替换为 Token |
| --- | --- |
| `#10b981` / `#065f46` / `#6ee7b7` | `--tone-success` / `--tone-success-ink` / `--tone-success-border` |
| `#f59e0b` / `#92400e` / `#953c00` / `#ffebc7` / `#fef3c7` / `#fef08a` | `--tone-warning` / `--tone-warning-ink` / `--tone-warning-soft` / `--tone-warning-border` |
| `#b42318` | `--tone-danger-ink` |
| `#6366f1` | `--tone-ai` / `--tone-info`（按语义区分：预测/关联用 `--tone-info`，特殊分组/批处理用 `--tone-ai`） |
| `#cbd5e1` / `#94a3b8` | `--tone-border-strong` / `--tone-ink-faint` |
| `#fff` / `#000` / `#111` / `#333` / `#444` / `#555` / `#777` / `#999` / `#aaa` / `#1a1a17` | `--tone-bg-surface` / `--tone-ink` / `--tone-ink-secondary` / `--tone-ink-muted` / `--tone-ink-faint` / `--tone-border-control` |

### 图表色板

- 分类序列：`--tone-chart-1` → `--tone-chart-5`（主项用纯墨 `#1a1a17`，对比项用暖灰，正/预警再用语义色）。
- 热力/密度顺序：`--tone-chart-seq-1` → `--tone-chart-seq-5`。
- 正负差额（如金蝶差额 = 余额 − 台账）：负差 `--tone-chart-div-neg`、持平 `--tone-chart-div-mid`、正差 `--tone-chart-div-pos`。

## 3. Typography（排版与数字）

- **字族**：无衬线 `--tone-font-sans`、展示标题 `--tone-font-display`、物料编码/单号/数量对账 `--tone-font-mono`。
- **数字规范**：全局启用 `font-variant-numeric: tabular-nums`；所有 KPI、金额/数量、日期列、齐套率与表格数字列保持右对齐或等宽对齐（`.tone-tabular` / `.tone-telemetry-num`）。
- **字重宪章**：仅使用 `400`（正文）、`500`（次级标题/标签/表头）、`600`（主标题/关键数字/按钮），避免随意使用 300/700/800。
- **字号下限**：UI 常规文字不小于 `12px`（`--tone-text-xs`），正文 `14px`–`15px`，页面 `h1` 使用 `--tone-font-display` 紧凑字距。
- **文本对比度**：正文与次级说明文字对背景对比度不低于 `4.5:1`（`--tone-ink-faint` 为下限），按钮和徽章文字满足至少 `4:1`。

## 4. Surfaces, Radius & Elevation（表面、圆角与层级）

- **同心圆角阶梯**：外层卡片/弹窗 `--tone-radius-lg`（16px）→ 内嵌面板/控件组 `--tone-radius-md`（10px）→ 小徽章/输入框/按钮 `--tone-radius-sm`（6px）→ 胶囊状态/快捷片 `--tone-radius-pill`（9999px）。
- **阴影与边框**：常规卡片用 `--tone-shadow-card` + `1px solid var(--tone-border)`；浮层/Popover/矩阵快捷弹窗/下拉用 `--tone-shadow-popover` 或 `.tone-glass-floating`；禁止手写厚重黑影。
- **层级秩序**：严格引用 `--tone-z-sticky` / `--tone-z-header` / `--tone-z-dock` / `--tone-z-modal` / `--tone-z-popover` / `--tone-z-toast` / `--tone-z-tooltip`，不再随意写 `z-index: 9999`。

## 5. Components & DOM Contract（组件配方与契约）

优先使用 `vendor/tone/` 已引入的配方（新增 CSS 仅补业务布局与特殊交互）：

| 组件 | 类名与契约 | 使用规范 |
| --- | --- | --- |
| **按钮** | `.tone-btn` + `data-variant="primary\|secondary\|ghost\|destructive\|accent\|link"` + `data-size="xs\|sm\|md\|lg\|icon\|icon-sm\|icon-lg"` | 主操作每区最多 1 个 `primary`；异步提交叠加 `.tone-btn-spinner` 保持锁宽防抖；危险动作（删除/取消计划/清空）用 `destructive` |
| **徽章** | `.tone-badge` + `data-tone="neutral\|accent\|ai\|success\|warning\|destructive\|info"` + `data-size="sm\|md"` | 状态含义必须与 `data-tone` 一一对应，不再把“已配料/待配料”全部标记为 `neutral` |
| **卡片** | `.tone-card`（可选 `data-variant="subtle"`、`data-interactive="true"`）+ `.tone-card-header / -title / -body / -footer` | 统计卡、工作台区块、排产矩阵容器统一用三段式结构；可点击卡启用交互按压反馈 |
| **表单域** | `.tone-field` + `.tone-label` + `.tone-input` / `.tone-textarea` + `.tone-input-group` + `.tone-field-error` | 错误提示直接挂 `.tone-field-error`；焦点态走 `--tone-shadow-input-focus` |
| **分段/标签/开关** | `.tone-segmented` / `.tone-tabs` / `.tone-switch` / `.tone-checkbox` | 筛选切换、周期粒度（日/周/月）、视图切换优先复用 Tone 配方，收敛手写 `.switch` 与 `.seg-control` |
| **提示与横幅** | `.tone-alert` / `.tone-banner` / `.tone-callout` | 跨页返回条、冲突警告、金蝶同步状态、退料说明统一采用语义横幅，不再零散手写背景框 |
| **空态 / 加载 / 进度** | `.tone-empty-state` / `.tone-empty-well` / `.tone-skeleton` / `.tone-spinner` / `.tone-progress` / `.tone-meter` | 空态包含明确说明 + 引导操作（如“重置筛选”/“新增计划”）；齐套率与完工率统一用 `.tone-progress` / `.tone-meter` |
| **表格与详情** | `.tone-table-wrap` + `.tone-table` + `.tone-pagination` + `.tone-descriptions` | 台账、BOM、批次、版本记录表格统一表头留白、悬浮行态、固定列阴影和分页控件；详情属性统一使用 `.tone-descriptions` |
| **浮层与通知** | `.tone-dialog-*` / `.tone-drawer-content` / `.tone-popover-content` / `.tone-toast-viewport` / `.tone-toast-item` | 弹窗与三段式抽屉保持固定头/可滚体/固定底栏；Toast 栈按 severity 区分色阶并支持撤销/常驻错误 |
| **文件上传** | `.tone-dropzone` | 复用 Tone 虚线/悬停/拖入态，与导入库存、金蝶对账模板一致 |

## 6. Page & Module Patterns（页面模式）

- **总览（Overview）**：KPI 统计卡（`.tone-card` + `.tone-tabular` 指标 + 单行对比）+ 异常清单（语义 badge + 直达入口）+ 快捷排产/交付入口。
- **客户需求（Demand）**：分布柱图（语义图表色）+ 正式订单拆批进度卡（`.tone-progress`）+ 未来 3 月预测滚动时间轴 + 明细表切换（`.tone-segmented`）。
- **交付计划（Delivery）**：日/周/月切换（`.tone-segmented`）+ 分类页签（`.tone-tabs`）+ 批次状态 badge + 发货/签收三段式抽屉。
- **生产计划矩阵（Plan Matrix）**：固定列头 + 语义状态芯片（已配料 `success` / 待拣料 `warning` / 待配料 `info`）+ 迷你完工进度条 + 毛玻璃浮动快捷编辑 Popover（`.tone-popover-content` / `.tone-glass-floating`）。
- **物料齐套与库存（Kitting & Inventory）**：同步横幅（`.tone-banner`）+ KPI 筛选胶囊 + 工具栏 + `.tone-table` + 行内快速编辑（采购周期）+ 金蝶差额发散色。
- **BOM / 包装配料（BOM & Packaging）**：主从结构卡片 + 表格粘贴/结构化行编辑 + 重复项 `.tone-alert` 预警 + 可打印发料单（`@media print`）。
- **仓储扫码 / 移动端（Warehouse & PDA）**：大触控热区（≥ 40–44px）、清晰的成功/失败即时反馈、低冗余标签排版、适配手机浏览器底部安全区。

## 7. Motion, Accessibility & Print（动效、无障碍与打印）

- **触感动效**：使用 `--tone-dur-press-in`（90ms）按压、`--tone-dur-control`（160ms）切换、`--tone-dur-surface`（220ms）浮层、`--tone-dur-spring`（360ms）回弹；杜绝浮夸大位移。
- **无障碍降级**：在 `@media (prefers-reduced-motion: reduce)` 下将位移动效压缩至 `1ms`，仅保留 120ms 淡入淡出。所有交互元素保留 `:focus-visible` 焦点环（`--tone-shadow-focus`）。
- **打印规范（A4 发料单与库位标签）**：复用 `07-a11y-print.css` 基线，打印时自动隐藏导航栏、按钮、Toast 与背景填充，保证纯白纸面与高对比黑色线条。

## 8. Do's and Don'ts（必须与禁止）

- **Do**：用 `--tone-*` 变量表达所有颜色、边框、阴影、圆角和层级；新增状态统一走 `data-tone`。
- **Do**：用 `npm run build` 更新 `dist/index.html` 并用 `npm test` 验证业务回归。
- **Do**：每个页面保持最多 1 个主视觉焦点和 1 个主 `primary` 操作按钮，次要操作用 `secondary` 或 `ghost`。
- **Do**：空列表与筛选无结果统一渲染 `.tone-empty-well` / `.tone-empty-state` 并给出可点击下一步动作。
- **Don't**：不要在 `style.css` 或视图 JS 中新增裸 hex / `rgb()` / `rgba()` 状态色或任意 `z-index`。
- **Don't**：不要为相同概念（如徽章、提示框、分段按钮、空态、抽屉）发明新的平行类名前缀。
- **Don't**：不要在 `data-tone` 上用错语义（如给“已配料”或“待配料”填 `neutral`），也不要省略图标的 `aria-hidden` 与表单 `label`。
- **Don't**：不要绕过 `vendor/tone/01-tokens.generated.css` 手改生成的 token 文件；项目级扩展集中在 `style.css` 的 `:root` 别名层。

# AGENTS.md · Ways SCM 协作约定

本文件面向所有参与本仓库开发的 **人类协作者与 AI 伙伴**（Codex / Antigravity / Claude / Cursor 等），用于保持代码、设计系统与工作意图同步。

## 1. 开工前必读

1. 运行与部署说明：[README.md](README.md)
2. 业务文档目录与变更规则：[docs/README.md](docs/README.md) · [docs/history.md](docs/history.md)
3. **UI 与视觉唯一事实来源**：[DESIGN.md](DESIGN.md)（Tone UI v12.0.0 · 90/9/1 暖沙与纯墨克制体系）

## 2. 分支与协作同步规范

- **避免直接向 `main` 推送大改动**：请先 `git fetch origin` 确认最新基线，再基于 `origin/main` 开独立分支（如 `feat/...`、`fix/...`、`ui/...`、`codex/...`）提交 Pull Request。
- **PR 是工作与构想同步的主入口**：每个 PR 说明应包含：
  - 改动背景与设计构想（为什么这样改、权衡了什么）
  - 影响模块与关键文件（尤其注意易冲突文件：`app.js`、`style.css`、`dist/index.html`）
  - 明确列出验证命令结果（`npm test`、`npm run build`）与视觉/流程验证范围
- **架构与设计决策落盘**：凡涉及视觉规范、业务规则或目录结构的约定变更，同步更新 [DESIGN.md](DESIGN.md) 或 [docs/history.md](docs/history.md)（必要时更新本文件），不要只留在聊天记录里。
- **同步 `dist/index.html`**：`README.md` 规定前端修改后须运行 `npm run build` 并提交 `dist/index.html`。多人并行改前端时，若 `dist/index.html` 冲突，请先合并源码（`app.js` / `*.mjs` / `style.css` / `shell.html`），再重新运行 `npm run build` 生成，**不要手工解冲突 `dist/index.html`**。

## 3. 前端与 Tone UI v12 硬约束

- **零框架栈**：Vanilla JS + `esbuild` 单文件打包，不引入 React/Vue/Tailwind。直接复用 `vendor/tone/` 的纯 CSS 配方与 DOM Contract v1（`data-variant` / `data-size` / `data-state` / `data-tone`）。
- **禁止硬编码颜色**：[style.css](style.css) 与各视图 JS 必须使用 `--tone-*` 变量，禁止新增裸 hex 或 `rgb()/rgba()`（打印/条码固定高对比色统一使用 `--tone-neutral-*`）。
- **语义化状态色**：
  - 徽章统一走 `tag()` / `makeTag()`（`success` / `info` / `warning` / `destructive` / `ai`），不要把有语义的状态标成 `neutral`。
  - 暗色模式**文字**必须使用 `--tone-danger-ink` / `--tone-success-ink` / `--tone-warning-ink` / `--tone-info-ink`，避免直接使用深色实心 `--tone-danger` / `--tone-success` 作字色。
- **优先复用现成 helper 与契约**：
  - 进度条：`toneProgress()`（`.tone-progress` / `.tone-progress-inline`）
  - 异步提交锁宽加载态：`setBtnLoading()`（`.tone-btn[data-loading="true"]` + `.tone-btn-spinner`）
  - 标签栏：`.tabs.tone-tabs-list` + `.tone-tabs-trigger`（不要把外层纵向 `.tone-tabs` 直接加到 `role="tablist"` 上）
  - 分段切换：`.switch.tone-segmented` / `.seg-control.tone-segmented`
  - 详情属性列表：`detail()`（`<dl class="notice tone-descriptions">`）
  - 空态：块级用 `.tone-empty-well`，表格 `<td>` 内包一层 `.tone-empty-well.tone-empty-cell`
  - 通知横幅与提示：`.tone-banner` / `.tone-callout` / `.tone-alert` / `.tone-toast-item`
- **不手改生成文件**：不要直接修改 `vendor/tone/01-tokens.generated.css`；项目级覆盖与扩展写在 `style.css`。

## 4. 常用命令与提交前自检

```bash
npm run build      # 生成 dist/index.html（前端改动必跑并提交）
npm run offline    # 生成本地离线演示 Ways-SCM.html（已 gitignore）
npm test           # 运行全部单元测试（node --test tests.mjs）
```

提交前确认：
- [ ] `npm test` 全部通过（当前基线 53/53）
- [ ] 前端改动已执行 `npm run build` 更新 `dist/index.html`
- [ ] `style.css` 未新增裸 hex / `rgb()/rgba()`
- [ ] 若改动 UI，已在桌面端、深色模式（及必要时的移动端 `390×844`）核查对比度与溢出

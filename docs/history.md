# 需求演进与发布记录

[文档目录](README.md) · 整理于 2026-12-14，时间按北京时间。以下为讨论摘要，保留关键决策及未决事项。

| 讨论版本 | 形成的方向 |
| --- | --- |
| V0.1 | 明确汽车零部件、订单生产与提前备货并存 |
| V0.2 | 明确主机厂需求来源及分批交付 |
| V0.3 | 三个月计划与 PO 同时发布，数量对应规则待定 |
| V0.4 | 主机厂仓库收货为交付节点，处理一件多码与外部仓储 |
| V0.5 | 排除 MES 和资源调度，加入半成品、工程方案、长期备料及三方仓货权 |
| V0.6 | 金蝶公有云保留正式单据，比较现有 MRP 与协同试算 |
| V0.7 | 确定混合管控和统一工作入口，计划驱动齐套检查 |
| V0.8 | 明确公司级项目范围、工单备料、实体库位和 PDA |
| V0.9 | 选择现代后台，三端共用业务数据和权限体系 |
| V1.0 | 确定单公司多工厂多仓库、月周日和具体交付时间及批次 |

## 软件发布

| 提交 | 内容 |
| --- | --- |
| [093e714](https://github.com/A1rChina/Ws/commit/093e714) | V0.1 试用版，需求、交付、库存及生产齐套 |
| [be4a67d](https://github.com/A1rChina/Ws/commit/be4a67d) | Worker 名称与已连接服务一致，配置自动构建 |
| [a270709](https://github.com/A1rChina/Ws/commit/a270709) | 固定 Node 24，提交生产页面，解决缺失 dist 的部署路径 |
| [17ac3bc](https://github.com/A1rChina/Ws/commit/17ac3bc) | 区分账号配置错误和登录失败，规范化用户名与岗位，保留密码原文 |
| [f7e9ba0](https://github.com/A1rChina/Ws/commit/f7e9ba0) | 新增 `DESIGN.md`，引入 Tone UI v12 纯 CSS 层并完成 P1–P3 全站重构（硬编码 hex/rgb 清零、语义徽章/暗色对比度修复、进度条/标签/分段/空态/Toast/加载态统一、修复工作台 `m.material?.lead` 空值报错与 BOM 浏览器 1280px 溢出） |

真实账号登录结果尚待使用方验证。Cloudflare 构建成功仅表示版本发布成功。

### 关键 UI 与协作决策（2027-01-01）
- **设计系统收敛**：以根目录 [DESIGN.md](../DESIGN.md) 为视觉唯一事实来源，采用 `vendor/tone/` 17 份零框架纯 CSS 配方，不引入 React/Tailwind；`style.css` 保持 `0` 裸 hex 与 `0` 裸 `rgb()/rgba()`。
- **有意保留**：上游 `00-layers.css` 仅含本地 CJK `@font-face` 度量声明，未打入单文件包以免增加体积；`BOM` 与 `包装配料` 的 `.tabs.pack-tabs` 已具备 `role="tablist"`，暂保留现有外观。
- **协同入口**：新增根目录 [AGENTS.md](../AGENTS.md) 统一人类协作者与 AI 伙伴的分支/PR 同步规则、`dist/index.html` 冲突处理方式及 Tone DOM 契约。

## 故障排查

- 提示找不到 dist 时，先核实生产分支为 main、根目录为仓库根，再执行 `npm ci`、`npm run build` 和 `npx wrangler deploy --dry-run`。检查 dist/index.html 是否生成。
- 服务返回 503 配置提示时，检查生产环境 USERS 是否为非空 JSON 数组、字段名称及角色是否有效、密码是否为至少 9 位字符串。不得启用演示模式绕过校验。
- 返回 401 时，核对正在使用的生产环境和最新发布版本，刷新页面后重试。用户名区分大小写，密码保留首尾空格。排查只需错误消息，不要提供密钥或请求头。

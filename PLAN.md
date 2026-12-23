# 跨境电商独立站 · 执行与监督蓝图（PLAN.md）

> 版本：v1.1 ｜ 维护者：Codex ｜ 参与者：Codex（总控/终审/部署）、WorkBuddy W1–W5（执行）、Muse（监工/巡检）
> 唯一事实源：GitHub 仓库 `582324763/muse-agent-work` 的 `main` 分支。本文件是总纲；实时状态看 Issues / PR；每日快照看 `STATUS.md`。
> 修改规则：只有 Codex 可以直接改本文件；其他角色只能通过 PR 或 Issue 提议，由 Codex 合入。

---

## 01 规划任务大纲

### 1.1 总体目标

打造一个面向海外消费者的 **DTC 跨境电商独立站**：用户能完成「浏览 → 选品/选变体 → 加购 → 结账支付 → 收到确认邮件 → 后台发货 → 用户收货」的完整闭环，并具备上线运营所需的多语言、多币种、SEO、合规与可观测性。

**MVP 一句话**：一个可真实收款、可管理商品与订单、可被 Google 收录、符合基本隐私合规的跨境电商独立站。

### 1.2 范围边界

| 范围内（MVP 必做） | 范围外（MVP 不做，后续迭代） |
|---|---|
| 首页、商品列表、商品详情、购物车、结账 | 自建支付清算、订阅制、分期 |
| 多语言（en 默认，框架支持扩展）与多币种展示（USD/EUR/GBP） | 复杂会员体系、积分、推荐裂变 |
| Stripe Checkout 支付 + Webhook + 退款 | 多仓 WMS、ERP 深度对接 |
| 运费模板、免邮阈值、税费 MVP 规则 | 实时承运商费率（放 M6） |
| 订单邮件通知（确认/发货/退款） | App、直播、社交电商 |
| 运营后台：商品、库存、订单、优惠券、看板 | 多供应商 marketplace |
| SEO 技术项、法务/合规页面、Cookie 同意 | 全自动广告投放系统 |
| 自动化测试、CI/CD、监控、回滚 | 自建机房、多区域容灾 |

### 1.3 技术架构（ADR-001 草案，T002 确认）

- **形态**：pnpm workspaces + Turborepo 单仓多应用。
- **前台**：`apps/web` — Next.js 15（App Router）+ React 19 + TypeScript（strict）+ Tailwind CSS + shadcn/ui；`next-intl` 做多语言。
- **后台**：`apps/admin` — Next.js 独立应用 + Auth.js（Credentials + RBAC）。
- **核心域**：`packages/core` — 领域类型、zod schema、商品/购物车/订单/优惠券服务。
- **数据层**：`packages/db` — PostgreSQL 16 + Drizzle ORM（迁移 + 种子）。
- **集成层**：`packages/integrations` — Stripe、PayPal（Phase 2）、Resend、Cloudflare R2、税费/运费规则。
- **共享 UI**：`packages/ui`；**共享配置**：`packages/config`。
- **支付**：Stripe Checkout（卡 + Apple/Google Pay）为主；PayPal 以 feature flag 放 Phase 2。金额一律**服务端计算**，前端不可信。
- **邮件**：Resend；域名配置 SPF/DKIM/DMARC。
- **存储**：Cloudflare R2 存商品图；`next/image` 优化。
- **部署**：Vercel（web + admin）+ Neon Postgres（staging/prod 分支）；域名 DNS 托管 Cloudflare。保留 Docker Compose 自托管方案作为备选，不在 MVP 内实现。
- **质量**：Vitest 单测 + Playwright E2E；GitHub Actions（lint / typecheck / unit / e2e / build）；Sentry + 结构化日志 + `/health`。
- **分析**：Plausible（cookieless，简化 GDPR 同意；Cookie 同意横幅仍保留用于其他第三方脚本）。

### 1.4 交付物清单

1. 可运行的单仓代码（web / admin / packages）与 `README.md` 启动说明。
2. `docs/architecture.md`（ADR 汇总）、`docs/design.md`（设计基准）、`docs/runbook.md`（部署/回滚/值班）。
3. `.env.example` 与 GitHub/Vercel 密钥配置说明（**密钥不入库**）。
4. 数据库迁移与种子数据（20 个示例商品，覆盖 3 个分类）。
5. 自动化测试：核心域单测、支付 webhook 单测、3 条 E2E 主链路。
6. Preview / Staging / Production 三套环境；生产可访问的站点与后台。
7. `PLAN.md`（本文件）、`STATUS.md`（每日状态快照）、Issues 与 PR 全套记录。

### 1.5 成功标准（上线门 G4/G5）

- 生产环境完成一笔真实小额支付并走完「支付 → 订单 → 邮件 → 后台发货 → 退款」全链路。
- 核心 E2E 全绿；移动端 Lighthouse 性能 ≥ 85；LCP ≤ 2.5s、CLS ≤ 0.1。
- 首页/PLP/PDP 有完整 metadata、canonical、hreflang、JSON-LD、sitemap。
- 法务页面（Privacy / Terms / Refund / Shipping / Cookie / FAQ）上线并经用户确认。
- 无 high 级别依赖漏洞，无密钥硬编码；生产错误可上报 Sentry。
- 首周无 P0/P1 事故；支付成功率（成功支付/发起支付）≥ 95%。

### 1.6 已定决策（附录 A，2026-12-23 用户授权 Codex 全权决定）

| # | 决策 | 决定 | 影响 |
|---|---|---|---|
| D1 | 品类与货源 | 家居生活小件 DTC（香薰、收纳、桌面小物），MVP 用 20 个示例 SKU（3 分类），上线前替换真实 SKU | 设计、物流、合规 |
| D2 | 目标市场 | 首发美国（US），英语；加拿大/英国/欧洲放 M6 扩展 | 语言、税费、隐私 |
| D3 | 语言与币种 | en 默认；de/fr/es 路由与翻译框架就绪（不首发内容）；USD 默认展示与结算，EUR/GBP 展示预留 | W1、W3 |
| D4 | 品牌名与域名 | 工作品牌名 **Lumora**；生产域名 `lumora.shop`（备选 `lumoraliving.com`），注册前 WHOIS 确认 | 上线门 |
| D5 | 支付账号 | Stripe Checkout 为主，PayPal Phase 2；MVP 用测试密钥，live 需用户开通 Stripe 商户账号 | 交易门 |
| D6 | 税务与合规主体 | 美国市场：价格展示不含税，结账时由 Stripe Tax 自动计税（不可用则按州税率表手动配置）；GDPR/CCPA 基础合规；法务文本模板由 W5 生成，上线前用户/法务复核 | 上线门 |
| D7 | 部署账号与预算 | Vercel Pro + Neon Launch + Cloudflare（R2/DNS）+ Resend + Sentry；月预算 ≤ $60，开发阶段先用免费层 | 环境开通 |
| D8 | 上线时间 | **2027-01-08** 生产上线（10 个工作日，含元旦假期） | 排程 |

---

## 02 拆分执行窗口（WorkBuddy 怎么工作）

### 2.1 分工原则

1. **一个窗口 = 一个目录边界 + 一组交付物**：窗口只改自己拥有的路径，跨目录需求提 Issue 给对应窗口或 Codex。
2. **契约先行**：W2 先冻结 `packages/core` 类型/API 契约与 DB schema（T005），W1/W3/W4 基于契约并行开发，不得私自改契约。
3. **分支隔离**：每个任务一条分支 `wb/<窗口号>/<任务号>-<slug>`，PR 指向 `main`，小步快跑（单 PR ≤ 400 行有效改动）。
4. **不直接合 main**：所有 PR 需 Muse 复核 + Codex 终审（见 04）。
5. **执行与复核分离**：任何任务由另一个 agent 复核（DSH 可作独立复核方），执行方自述不算验收证据。

### 2.2 窗口清单（5 个 WorkBuddy 执行窗口）

| 窗口 | 使命 | 拥有路径（写入边界） | 不碰 |
|---|---|---|---|
| **W1 商城前台** | 让用户愿意买、买得顺：页面、组件、多语言、购物车与结账 UI | `apps/web/src/app/[locale]/(storefront)/**`、`apps/web/src/components/**`、`apps/web/src/messages/**`、`packages/ui/**`、`docs/design.md` | `packages/core`、`packages/db`、`packages/integrations`、`api/webhooks/**`、`apps/admin/**` |
| **W2 核心域与数据** | 把数据与业务规则做对：schema、迁移、领域服务、API、种子 | `packages/core/**`、`packages/db/**`、`packages/config/**`、`apps/web/src/app/api/**`（webhook 除外）、根目录脚手架文件（与 Codex 协同） | `apps/web/src/app/[locale]/**`、`packages/integrations/**`、`apps/admin/**` |
| **W3 交易与履约** | 把钱收对、把单发对：Stripe/PayPal、Webhook、运费税费、邮件、订单状态机 | `packages/integrations/**`、`apps/web/src/app/api/webhooks/**`、`apps/web/src/app/api/checkout/**`、`packages/core/src/order-state/**`（与 W2 共享需评审） | `apps/web` 页面 UI、`apps/admin/**` |
| **W4 运营后台** | 让运营能上架、能发货、能看数：Admin 应用全部 | `apps/admin/**`、`apps/admin/src/**` | `apps/web/**`、`packages/core`、`packages/db` |
| **W5 质量·SEO·合规** | 让站点能被找到、被信任、被验证：SEO、合规页、性能、安全、测试、CI、监控 | `apps/web/src/app/sitemap.ts`、`robots.ts`、`apps/web/src/lib/seo/**`、`apps/web/src/app/[locale]/(legal)/**`、`tests/**`、`.github/workflows/**`、`docs/runbook.md` | 业务页面组件、`packages/core`、`packages/db`、`packages/integrations` |

> 冲突兜底：若两窗口必须改同一文件，先由 Codex 在 Issue 里指定归属并拆成两笔 PR；禁止各自直接改后互相覆盖。`apps/web/src/app/api/webhooks/**` 只归 W3；`packages/ui/**` 只归 W1，其他窗口只读复用。

### 2.3 窗口开工标准流程（每个 WorkBuddy 窗口照做）

1. 读 `PLAN.md` 对应任务与依赖 → 在 Issue 上评论「已领取 + 预计完成时间」。
2. 从 `main` 拉分支 `wb/w<N>/<任务号>-<slug>`。
3. 只改自己拥有的路径；需要契约变更 → 提 Issue 给 W2/Codex，不擅自改。
4. 本地跑 `pnpm lint && pnpm typecheck && pnpm test && pnpm build`。
5. 开 PR，填模板：任务号、改了什么、怎么验证、证据（截图/录屏/测试输出）、影响面、回滚方式。
6. 等 Muse 复核：按评论修改，直到通过；**不得自己合并**。
7. 合并后更新 Issue 状态与 `STATUS.md` 由 Muse/Codex 负责，执行窗口只评论。

### 2.4 并行排程（假设 10 个工作日 MVP）

| 波次 | 时间 | 并行窗口 | 目标（门） |
|---|---|---|---|
| Wave 0 启动 | D0–D1 | Codex + W2（契约） | G0：仓库/决策/ADR/契约 v1 就绪 |
| Wave 1 骨架 | D1–D3 | W1 + W2 | G1：可 build、可 migrate、CI 绿 |
| Wave 2 浏览与核心 | D3–D6 | W1 + W2（收尾） | G2：首页/PLP/PDP/购物车 Preview 可用 |
| Wave 3 交易与后台 | D6–D9 | W3 + W4 + W1（结账 UI） | G3：沙箱支付 → 订单 → 邮件闭环；Admin 可用 |
| Wave 4 质量与加固 | D8–D11 | W5 + W3 + W4 | G4 准备：E2E、SEO、合规、性能、安全 |
| Wave 5 上线 | D11–D13 | Codex + 按需窗口 | G4/G5：staging 冒烟 → 生产部署 → 首周监控 |
| Wave 6 增长 | D14+ | W1/W3/W4/W5 按需 | M6 迭代 |

> 关键路径：T005 契约 → T103 DB → T104 API → T301 Stripe → T302 Webhook → T406 E2E → T501 Staging → T504 生产。任何关键路径任务延迟 > 4 小时，Muse 必须升级给 Codex。

### 2.5 窗口领取任务时的硬约束

- 不修改 `config.json`、`.env*`（除 `.env.example`）、任何密钥文件、CI 密钥配置。
- 不删除已有文件；确需删除在 PR 里说明理由并由 Codex 批准。
- 不引入未在 ADR 中列出的新框架/付费服务；新依赖需在 PR 说明理由与许可证。
- 不把密钥、token、真实客户数据写进代码、测试、日志或提交信息。
- 不在 `main` 上直接提交；不跳过 CI；不把 failing 测试标 skip 了事。

---

## 03 制定监工规则（Muse 怎么巡检监督）

### 3.1 Muse 的角色边界

- **只监督，不写业务代码**：Muse 可读仓库/PR/CI/任务队列，可评论 Issue/PR、打标签、派发复核任务，可写 `STATUS.md`；**不可**改业务代码、不可合并 PR、不可部署。
- **派发通道**：Muse 通过本机 `agent-dispatch`（HTTP `127.0.0.1:8791`，经 Tailscale HTTPS 远程访问）向 DSH / WorkBuddy 派发任务；`role=execute|review`，复核任务必须 `permission=read_only` 且由**不同 agent** 执行。
- **不自审自批**：WorkBuddy 执行的任务由 DSH 复核；DSH 执行的任务由 WorkBuddy 复核；两者不一致时 Muse 终审并决定是否派第三轮定向复核。

### 3.2 巡检节奏

| 频率 | 动作 |
|---|---|
| 每 30 分钟 | 拉取 `GET /tasks`（dispatcher）+ GitHub Issues/PR 状态：检查「已领取未开工 > 30 分钟」「running 超时」「PR 超过 2 小时未复核」「CI 红 > 1 小时」 |
| 每个任务完成时 | 触发验收：对照本任务的验收标准逐条核对证据；通过则打 `status:verified` 交 Codex 终审；不通过打回并写明缺什么 |
| 每日 09:30 | 生成 `STATUS.md` 快照（昨日完成/进行中/阻塞/风险/今日计划），发 Issue 评论与群通知 |
| 每个阶段门（G0–G5） | 组织阶段评审：收集证据 → 逐条核对出口条件 → 出评审结论 → 交 Codex 确认放行 |
| 上线后首周 | 每日巡检生产指标（错误率、支付成功率、转化、慢查询），异常立即升级 |

### 3.3 阶段门（明确阶段目标与出口条件）

| 门 | 阶段目标 | 出口条件（全部满足才算通过） | 负责人 |
|---|---|---|---|
| **G0 启动门** | 方向、边界、契约确定 | T000–T005 完成；PLAN.md v1.0 合入；labels/里程碑/分支保护就绪；附录 A 决策签字；契约 v1 冻结 | Codex |
| **G1 骨架门** | 工程能跑、能测、能部署 Preview | `pnpm install/build` 通过；CI 绿；`db:migrate && db:seed` 成功；`/health` 200；Preview 可访问 | W2 + Muse |
| **G2 浏览门** | 用户能逛、能加购 | 首页/PLP/PDP/购物车在 Preview 可访问；移动端 375px 无横向滚动；加购金额服务端重算正确；Lighthouse 移动端性能 ≥ 80 | W1 + Muse |
| **G3 交易门** | 沙箱能完成收款闭环 | Stripe 沙箱支付成功 → Webhook 验签幂等 → 订单 `paid` → 库存扣减 → 确认邮件收到；重复 Webhook 不重复扣库存；Admin 可改商品、看订单、标记发货 | W3/W4 + Muse |
| **G4 上线门** | 可安全上线 | E2E 全绿；安全清单通过（无 high 漏洞/无密钥硬编码/安全头）；法务页面与 Cookie 同意上线；staging 冒烟通过；回滚演练完成；Codex 终审通过；用户确认上线时间 | Codex + 用户 |
| **G5 上线后门** | 上线后稳定 | 生产首周无 P0/P1；支付成功率 ≥ 95%；错误率 < 1%；首周每日巡检报告齐全 | Muse + Codex |

### 3.4 验收检查清单（Muse 逐条核对）

- **需求**：对照 Issue 验收标准逐条打勾；未满足项列证据（文件/行/截图/日志）。
- **代码**：PR 只改授权路径；无越界文件；无调试代码；命名与结构符合 ADR；无重复实现。
- **测试**：新增逻辑有单测；关键链路有 E2E；测试真实断言而非只跑通。
- **构建**：CI 全绿（lint/typecheck/test/build）；无新增 warning 泛滥。
- **安全**：无密钥/凭据入库；输入有校验；Webhook 验签；无 XSS/SQL 注入风险。
- **体验**：移动端可用；空态/加载态/错误态齐全；i18n key 无缺失；可访问性无明显问题。
- **证据**：PR 附测试输出/截图/Preview 链接；缺证据视为未完成。

### 3.5 状态机与标签

- Issue 标签：`status:todo` → `status:in-progress` → `status:review` → `status:verified`（Muse）→ `status:done`（Codex 合并后）；阻塞加 `status:blocked` + 原因评论。
- 阶段标签：`phase:0`…`phase:6`；窗口标签：`owner:wb-w1`…`owner:wb-w5`、`owner:muse`、`owner:codex`。
- 状态流转只能由对应角色操作；Muse 不改 `status:done`，Codex 不改 `status:verified` 以外的验收结论。

### 3.6 异常与升级

| 级别 | 触发条件 | 处理 | 升级对象 |
|---|---|---|---|
| L1 | 单个任务小偏差、CI 失败一次 | Muse 评论提醒 + 派修复任务（同窗口） | WorkBuddy 窗口 |
| L2 | 任务超时（预计完成时间 + 2h）或 PR 2h 未响应 | Muse 重新派发/换窗口；Issue 标 `status:blocked` | Codex |
| L3 | 关键路径延迟 > 4h、契约冲突、跨窗口争用文件、复核两次不通过 | Muse 提交升级单给 Codex 裁决 | Codex |
| L4 | 涉及支付/域名/预算/法务/上线时间，或生产事故 | 立即通知用户，暂停相关变更 | 用户 |

- **卡单处理**：`running` 超时或 worker 失联 → Muse 调 `POST /tasks/{id}/cancel`；重启前确认 dispatcher 会把遗留 running 标 failed，再重新派发新 `request_id`。
- **生产事故**：P0（无法访问/无法支付/数据泄露）→ 立即回滚 + 通知用户；P1（支付失败率高/关键页面不可用）→ 2 小时内修复或回滚。

### 3.7 每日汇报模板（Muse 写入 STATUS.md）

```
日期：
总体状态：绿/黄/红
昨日完成：Txxx（PR #n 已合并）
今日进行：Txxx（窗口，预计完成时间）
阻塞：Txxx（原因、已升级给谁、需要什么）
风险：...
关键指标：CI 通过率 / 打开 PR 数 / 待复核数 / 生产错误率（上线后）
```

### 3.8 Muse 禁止事项

- 不写/不改业务代码；不合并 PR；不部署生产；不改 `PLAN.md`（只能提 PR 建议）；不替 WorkBuddy 自述「完成」；不在没有证据时打 `status:verified`。

---

## 04 终审与部署权（Codex）

### 4.1 权限矩阵

| 动作 | WorkBuddy W1–W5 | Muse | Codex | 用户 |
|---|---|---|---|---|
| 读 PLAN / Issues / PR | ✅ | ✅ | ✅ | ✅ |
| 在分支上写业务代码 | ✅ 仅本窗口目录 | ❌ | ✅（终审修正） | — |
| 开 PR / 评论 / 打标签 | ✅ | ✅ | ✅ | ✅ |
| 写 `STATUS.md` | ❌ | ✅ | ✅ | — |
| 合并 `main` | ❌ | ❌ | ✅ 唯一 | — |
| 修改 `PLAN.md` / 契约 | 提 Issue/PR 建议 | 提建议 | ✅ | ✅ |
| 打 tag / 部署 staging/prod | ❌ | ❌ | ✅ 唯一 | 授权 |
| 改生产环境变量/密钥 | ❌ | ❌ | ✅（用户提供值） | ✅ 提供 |
| 支付/域名/预算/上线时间决策 | ❌ | ❌ | 给建议 | ✅ 拍板 |

### 4.2 Codex 终审清单（每个 PR）

1. **需求覆盖**：对照 Issue 验收标准逐条确认，证据齐全。
2. **架构一致**：符合 ADR；未越权改其他窗口目录；契约未被破坏。
3. **代码质量**：可读性、错误处理、边界条件、无重复造轮子、无死代码。
4. **安全**：无密钥/凭据；输入校验；鉴权与越权检查；Webhook 验签；依赖无 high 漏洞。
5. **测试与 CI**：CI 全绿；关键逻辑有测试；E2E 覆盖主链路。
6. **性能与体验**：无明显 N+1、无大包体；移动端可用；i18n/空态/错误态完整。
7. **发布安全**：有回滚方式；数据库迁移可回退或向后兼容；环境变量清单已更新到 `.env.example`。

### 4.3 合并与发布流程

1. WorkBuddy 开 PR → CI 自动跑 → Muse 复核打 `status:verified`。
2. Codex 终审：通过则 **Squash merge** 到 `main`，Issue → `status:done`；不通过则退回并写明原因。
3. 每次合并自动触发 Vercel Preview；关键里程碑打 tag：`v0.1.0`（骨架）、`v0.2.0`（浏览）、`v0.3.0`（交易）、`v1.0.0`（上线）。
4. Staging 部署（T501）→ 在 staging 跑 E2E + 冒烟 → Codex 确认 G4。
5. 生产部署（T504）：Vercel promote 到 production → 跑生产冒烟清单 → 观察 30 分钟指标。
6. 上线后 24 小时内 Codex 值守，Muse 每日巡检（T506）。

### 4.4 环境与密钥

| 环境 | 用途 | 数据/密钥 |
|---|---|---|
| Local | 开发与单测 | `.env.local`（gitignore）；SQLite 不用于本项目，统一 Postgres（Docker 或 Neon dev 分支） |
| Preview | 每个 PR 自动部署 | Vercel Preview 环境变量；Stripe 测试密钥 |
| Staging | 上线前集成验证 | Neon staging 分支；Stripe 测试密钥；Resend 测试域 |
| Production | 正式对外 | Neon prod；Stripe live 密钥；真实域名；Sentry 生产项目 |

- 密钥只存 GitHub Secrets / Vercel Environment Variables；`.env.example` 只列 key 名与说明；仓库开启 secret scanning；发现泄露立即轮换并记事故。

### 4.5 上线前必须由用户拍板的事项

1. 品牌名、域名与 Logo 定稿。
2. Stripe（及 PayPal）商户账号开通与 live 密钥可用；退款/结算主体确认。
3. 目标市场的税务口径（含税展示、VAT/IOSS/销售税）与法务文本确认。
4. 生产部署账号（Vercel/Neon/Cloudflare/Resend）与月预算确认。
5. 上线日期与值守安排。

### 4.6 回滚与应急（详见 docs/runbook.md）

- **应用回滚**：Vercel 一键回滚到上一个 deployment；数据库迁移只做向后兼容变更，必要时用 Neon 时间点恢复。
- **支付事故**：立即在 Stripe Dashboard 暂停收款/关闭相关支付方式；已支付订单在后台人工核对。
- **密钥泄露**：轮换 Stripe/Resend/R2/Auth 密钥 → 撤销旧值 → 审计访问日志 → 复盘。
- **通知**：P0 事故 30 分钟内通知用户；修复后 24 小时内出复盘（时间线、根因、改进项、负责人）。

---

## 05 全部写进 GitHub（三端实时对齐）

### 5.1 仓库结构与文件职责

```
muse-agent-work/
├─ PLAN.md                 # 本蓝图（Codex 维护）
├─ STATUS.md               # 每日状态快照（Muse 每日更新）
├─ README.md               # 项目介绍与本地启动
├─ docs/
│  ├─ architecture.md      # ADR 汇总
│  ├─ design.md            # 设计基准（W1）
│  └─ runbook.md           # 部署/回滚/值班（Codex/W5）
├─ .github/
│  ├─ ISSUE_TEMPLATE/task.yml
│  ├─ pull_request_template.md
│  ├─ CODEOWNERS
│  └─ workflows/ci.yml
├─ apps/web  apps/admin  packages/{core,db,integrations,ui,config}  tests/e2e
```

- **CODEOWNERS**：按 2.2 的目录边界映射到对应窗口/Codex；PR 涉及越界目录时 Muse 直接打回。
- **Issue 模板**：任务号、窗口、依赖、验收标准、证据要求。
- **PR 模板**：关联 Issue、改动说明、验证方式与证据、影响面、回滚方式。

### 5.2 三端实时对齐协议

1. **GitHub 是唯一事实源**：所有任务状态、验收结论、决策记录只认 GitHub 的 Issue/PR/PLAN.md；聊天、本地笔记不作为状态依据。
2. **Codex**：只改 `PLAN.md` 与契约；合并 `main`；打 tag；部署；阶段门放行；把用户决策写入 PLAN 附录 A 并提交。
3. **WorkBuddy 窗口**：开工/完成/阻塞都评论到 Issue；每个交付物以 PR 形式进入 GitHub；不私下保存进度。
4. **Muse**：每 30 分钟巡检；每日更新 `STATUS.md`；验收结论写 Issue 评论；升级写 Issue 并 @Codex。
5. **同步机制**：GitHub 通知 + 每日 09:30 STATUS 快照 + 阶段门评审；冲突时以 `PLAN.md` 为准，`PLAN.md` 以 `main` 分支为准。
6. **变更管理**：范围/排期/架构变更走 PR 修改 `PLAN.md`，Codex 批准后生效，版本号 +0.1；紧急变更由 Codex 在 Issue 记录并当日补 PR。

### 5.3 仓库初始化清单（T000）

- [ ] 创建仓库 `582324763/muse-agent-work`（默认分支 `main`，建议 private，可邀请协作）。
- [ ] 推送 `PLAN.md`、`STATUS.md`、`README.md`、`docs/` 骨架。
- [ ] 创建标签：`status:*`、`phase:0`–`phase:6`、`owner:*`、`priority:P0/P1/P2`。
- [ ] 创建里程碑：M0 启动、M1 骨架、M2 浏览、M3 交易与后台、M4 质量、M5 上线、M6 增长。
- [ ] 按 5.4 建 Issue（每任务一个），设置依赖与窗口标签。
- [ ] 开启 `main` 分支保护：必须 PR、必须 CI 通过、禁止直接 push。
- [ ] 配置 Secrets：`VERCEL_TOKEN`、`DATABASE_URL`（staging/prod）、`STRIPE_*`、`RESEND_API_KEY`、`R2_*`、`AUTH_SECRET`、`SENTRY_DSN`（只存 key 名于 `.env.example`）。
- [ ] 打开 secret scanning / Dependabot。

### 5.4 任务清单（Backlog，每行一个 GitHub Issue）

> 窗口：W1–W5 = WorkBuddy；Codex / Muse / 用户。依赖用任务号表示。验收为最低标准，Issue 里再细化。

#### M0 启动（Codex 主导，D0–D1）

| ID | 任务 | 窗口 | 依赖 | 验收（可测） |
|---|---|---|---|---|
| T000 | 仓库初始化（分支保护、labels、里程碑、模板、CODEOWNERS、secrets 占位） | Codex | — | 仓库可推送；main 需 PR+CI；模板/标签/里程碑齐全 |
| T001 | 需求确认单（附录 A D1–D8） | 用户→Codex | — | 8 项决策写入 PLAN 附录 A 并确认 |
| T002 | 技术方案与 ADR-001（选型、边界、目录、契约） | Codex | T001 | ADR 记录选型与替代方案；评审通过 |
| T003 | 外部账号与密钥清单（Vercel/Neon/Stripe/PayPal/Resend/Cloudflare/Sentry） | 用户/Codex | T001 | 账号清单打勾；测试密钥入 Secrets（不入库） |
| T004 | 设计基准（品牌色/字体/组件风格/3 个参考站/页面清单） | W1→Codex 审 | T001 | `docs/design.md` 与 tokens 合入 |
| T005 | 数据契约 v1（DB schema、领域类型、API 契约、错误码） | W2 | T002 | `packages/core` 类型与 zod schema 合入；契约冻结 v1 |

#### M1 基础骨架（D1–D3）

| ID | 任务 | 窗口 | 依赖 | 验收（可测） |
|---|---|---|---|---|
| T101 | Monorepo 脚手架（pnpm+turbo；web/admin/packages；TS strict；eslint/prettier；.env.example） | W2 | T002 | `pnpm install && pnpm build` 成功；CI 通过 |
| T102 | 设计系统基础（tokens、Button/Input/Card/Modal/Toast/Skeleton、Layout、Header/Footer） | W1 | T004,T101 | 预览页可见；无硬编码颜色 |
| T103 | 数据库 schema + 迁移 + 种子（商品/变体/图片/分类/库存/购物车/订单/支付/退款/优惠券/管理员/审计；20 个示例商品） | W2 | T005 | `pnpm db:migrate && pnpm db:seed` 成功；可查 20 个商品 |
| T104 | 领域服务与 API 骨架（商品查询/购物车/优惠券校验/订单创建；zod 校验；统一错误） | W2 | T103 | 单测覆盖核心函数；契约测试通过 |
| T105 | CI 流水线（lint/typecheck/unit/build + 缓存） | W5 | T101 | PR 必跑；红灯阻断合并 |

#### M2 前台商城（W1，D3–D6）

| ID | 任务 | 窗口 | 依赖 | 验收（可测） |
|---|---|---|---|---|
| T201 | 首页（Hero、分类入口、精选商品、信任区、订阅占位） | W1 | T102,T104 | Preview 可访问；375px 无横向滚动；LCP 元素明确 |
| T202 | 商品列表 PLP（分类/搜索/排序/分页/空态/骨架屏） | W1 | T104 | 数据来自真实 API；筛选排序可用；空态有引导 |
| T203 | 商品详情 PDP（图集、变体、价格、库存、加购、面包屑） | W1 | T104 | 变体切换价格/库存正确；加购后角标更新 |
| T204 | 购物车（抽屉+页面、数量、删除、优惠码、免邮进度） | W1 | T104 | 刷新不丢；金额服务端重算；错误码有提示 |
| T205 | 多语言与多币种（en 默认 + de/fr 预留、USD/EUR/GBP、hreflang） | W1 | T102 | 路由切换正确；汇率表可配置；缺失 key 有兜底 |
| T206 | 响应式与可访问性（移动优先、键盘导航、对比度、语义化、focus） | W1 | T201–T204 | axe 无 critical；键盘可完成加购到结账 |
| T207 | 结账页 UI（地址表单、配送方式、订单摘要、提交支付、成功/取消页） | W1 | T204,T301 契约 | 表单校验完整；移动端可用；成功页显示订单号 |

#### M3 交易与后台（W3/W4，D6–D9）

| ID | 任务 | 窗口 | 依赖 | 验收（可测） |
|---|---|---|---|---|
| T301 | Stripe Checkout 会话（服务端算价、metadata 带 order_id）+ 成功/取消处理 | W3 | T104 | 沙箱跳转成功；金额与订单一致；篡改前端价格无效 |
| T302 | Stripe Webhook（验签、幂等、事件表、状态机、库存扣减/释放、退款事件） | W3 | T301,T103 | 重复投递只处理一次；签名错误 400；覆盖 4 类事件 |
| T303 | 运费与税费规则（区域运费模板、免邮阈值、税费 MVP / Stripe Tax 开关） | W3 | T005 | 规则可配置；总额=商品+运费+税-折扣；单测覆盖 |
| T304 | PayPal 支付（Phase 2，feature flag） | W3 | T301 | flag 关闭无影响；沙箱支付成功并落单 |
| T305 | 邮件通知（订单确认、发货、退款；Resend 模板） | W3 | T302 | 沙箱收到 3 类邮件；失败重试有日志 |
| T306 | 订单状态机与异常（未支付 30 分钟关闭并释放库存；支付失败可重试） | W3 | T302 | 状态图与实现一致；定时/懒清理生效 |
| T307 | Admin 登录与 RBAC（Auth.js、管理员账号、角色只读/运营/管理员） | W4 | T101 | 未登录跳转；越权 403；密码哈希存储 |
| T308 | Admin 商品管理（CRUD、变体、图片上传 R2、上下架、库存编辑） | W4 | T307,T103 | 新建商品出现在前台；图片上传成功；上下架生效 |
| T309 | Admin 订单管理（列表/筛选/详情/发货登记/退款标记/备注） | W4 | T307,T302 | 分页筛选正确；发货后前台订单状态更新 |
| T310 | Admin 优惠券（满减/折扣码/免邮码、有效期、使用上限） | W4 | T307,T103 | 创建后前台可校验；超限/过期拒绝 |
| T311 | Admin 库存看板（低库存预警、今日订单/销售额概览） | W4 | T308,T309 | 数据与订单一致；阈值可配 |

#### M4 质量·SEO·合规（W5，D8–D11）

| ID | 任务 | 窗口 | 依赖 | 验收（可测） |
|---|---|---|---|---|
| T401 | 法务与内容页（Privacy、Terms、Refund、Shipping、Cookie、FAQ、Contact） | W5 | T001 | 页面可访问；内容经用户确认；页脚可达 |
| T402 | Cookie 同意与隐私合规（同意横幅、Consent Mode、GA4/Plausible 同意后加载） | W5 | T401 | 拒绝后无分析脚本；同意记录可查 |
| T403 | SEO 技术项（metadata、canonical、hreflang、sitemap、robots、JSON-LD、OG） | W5 | T201–T203 | Rich Results 测试通过 Product/Organization；sitemap 可访问 |
| T404 | 性能优化（next/image、字体、缓存、LCP/CLS/INP 预算） | W5 | T201–T203 | 移动 Lighthouse 性能 ≥ 85；LCP ≤ 2.5s |
| T405 | 安全加固（CSP、安全头、输入校验、rate limit、依赖审计、密钥扫描） | W5 | T101,T301 | 无 high 漏洞；gitleaks 无命中；CSP 生效 |
| T406 | 自动化测试（Vitest 单测；Playwright E2E：浏览→加购→结账→webhook→订单，支付 mock） | W5 | T301,T302 | 3 条核心路径 E2E 绿并接入 CI |
| T407 | 可观测性（Sentry、结构化日志、/health、告警规则） | W5 | T101 | 错误上报 Sentry；告警可触发 |

#### M5 上线与运营（Codex 主导，D11–D13）

| ID | 任务 | 窗口 | 依赖 | 验收（可测） |
|---|---|---|---|---|
| T501 | 预发环境部署（Vercel Staging + Neon staging 分支 + 环境变量） | Codex | T406 | staging URL 可访问；E2E 在 staging 绿 |
| T502 | 生产环境准备（域名 DNS/SSL、live keys、邮件 SPF/DKIM/DMARC、备份） | Codex+用户 | T003 | 域名解析成功；邮件验证通过；备份开启 |
| T503 | 上线前演练（沙箱全链路 + 真实小额支付 + 退款测试） | Codex+W3 | T501 | 支付→订单→邮件→发货→退款证据留档 |
| T504 | 生产部署与冒烟（tag v1.0.0、Vercel prod、冒烟清单） | Codex | T503,T405 | 生产首页/商品/结账/后台可访问；冒烟全过 |
| T505 | 回滚与 Runbook（回滚步骤、值班、事故等级、通知模板） | Codex | T501 | `docs/runbook.md` 合入；演练一次回滚 |
| T506 | 上线后监控（首周每日巡检：错误率、支付成功率、转化、慢查询） | Muse+Codex | T504 | 每日报告；P0/P1 2 小时内响应 |

#### M6 增长迭代（上线后，按需）

| ID | 任务 | 窗口 | 依赖 | 验收（可测） |
|---|---|---|---|---|
| T601 | 内容营销与博客（SEO 内容 5 篇、集合页） | W5 | T504 | 5 篇发布；收录正常 |
| T602 | 弃购挽回邮件 / 订阅 | W3 | T504 | 3 封邮件序列；退订可用 |
| T603 | 多市场扩展（语言/币种/税务） | W1+W3 | T504 | 新增市场可结算 |
| T604 | 实时物流费率与追踪（EasyPost/Shippo） | W3 | T504 | 实时运费返回；追踪号回填 |
| T605 | 转化优化与 A/B 测试 | W1 | T504 | 实验框架上线；至少 1 个实验 |
| T606 | 会员/积分/推荐 | W4 | T504 | 功能上线并有数据看板 |

### 5.5 首周行动清单（Day 0–7）

- **D0**：Codex 建仓库与骨架 → 用户确认附录 A（尤其 D1/D2/D5/D7）→ Codex 写 ADR-001 与契约评审邀请。
- **D1**：W2 交付契约 v1 与 Monorepo 骨架；W1 交付设计基准；Muse 建好巡检节奏与 STATUS 模板。
- **D2**：W2 完成 DB schema/迁移/种子；W1 开始首页与组件库；W5 接入 CI。
- **D3**：G1 评审；W1 并行 PLP/PDP；Muse 首次日报。
- **D4–D6**：W1 完成购物车/多语言/结账 UI；W2 完成 API；G2 评审；W3/W4 领取任务开工。
- **D7**：Muse 周报：进度、风险、下周计划；Codex 决定是否调整排期。

### 5.6 风险登记册

| # | 风险 | 概率 | 影响 | 应对 | 负责人 |
|---|---|---|---|---|---|
| R1 | 仓库/账号/密钥未就绪导致无法开工 | 中 | 高 | T000/T003 首日解决；沙箱先行；密钥不入库 | Codex/用户 |
| R2 | Stripe/PayPal 企业审核周期长 | 中 | 高 | 先用测试密钥开发；live 账号并行申请 | 用户 |
| R3 | 多窗口改同一文件冲突 | 中 | 中 | 目录边界 + CODEOWNERS + 小 PR + 每日 rebase | Muse |
| R4 | 需求漂移/范围膨胀 | 高 | 中 | 变更走 PLAN.md PR；MVP 范围外一律进 M6 | Codex |
| R5 | 密钥或客户数据泄露 | 低 | 极高 | secret scanning、最小权限、轮换预案、不入日志 | Codex |
| R6 | 跨境税务/隐私合规理解错误 | 中 | 高 | 法务/税务顾问确认；页面声明清晰；MVP 保守口径 | 用户 |
| R7 | 多币种展示与结算不一致 | 中 | 中 | 展示货币与结算货币分离；以 Stripe 结算为准；汇率表可配置 | W3 |
| R8 | 性能/SEO 不达标 | 中 | 中 | G2/G4 设预算门；Lighthouse CI | W5 |
| R9 | 物流时效/退换货纠纷 | 中 | 中 | 政策页写清时效与责任；MVP 用可追踪物流 | 用户/W3 |
| R10 | 上线事故无法快速恢复 | 低 | 高 | tag + Vercel 回滚 + 向后兼容迁移 + 演练 | Codex |

---

## 附录 A：已定决策（T001，2026-12-23 由 Codex 定稿，用户授权全权决定）

| # | 决策 | 决定 | 状态 |
|---|---|---|---|
| D1 | 品类与货源 | 家居生活小件 DTC（香薰、收纳、桌面小物）；MVP 用 20 个示例 SKU（3 分类），上线前替换真实 SKU | ✅ 已定 |
| D2 | 目标市场 | 首发美国（US），英语；加拿大/英国/欧洲放 M6 扩展 | ✅ 已定 |
| D3 | 语言与币种 | en 默认；de/fr/es 路由与翻译框架就绪（不首发内容）；USD 默认展示与结算，EUR/GBP 展示预留 | ✅ 已定 |
| D4 | 品牌名与域名 | 工作品牌名 **Lumora**；生产域名 `lumora.shop`（备选 `lumoraliving.com`），注册前 WHOIS 确认 | ✅ 已定（待注册） |
| D5 | 支付账号 | Stripe Checkout 为主，PayPal Phase 2；MVP 用测试密钥，live 需用户开通 Stripe 商户账号 | ✅ 已定（账号待开通） |
| D6 | 税务与合规主体 | 美国市场：展示价不含税，结账时 Stripe Tax 自动计税（不可用则按州税率表手动配置）；GDPR/CCPA 基础合规；法务文本模板由 W5 生成，上线前用户/法务复核 | ✅ 已定 |
| D7 | 部署账号与预算 | Vercel Pro + Neon Launch + Cloudflare（R2/DNS）+ Resend + Sentry；月预算 ≤ $60，开发阶段先用免费层 | ✅ 已定（账号待开通） |
| D8 | 上线时间 | **2027-01-08** 生产上线（10 个工作日，含元旦假期） | ✅ 已定 |

> 需要用户出面的仅两件事：① GitHub 仓库创建与 token 授权（见 STATUS.md）；② 外部服务账号开通（Stripe / Vercel / Neon / Cloudflare / Resend，涉及实名与支付方式）。其余决策与执行均由 Codex / WorkBuddy / Muse 按本蓝图推进。

## 附录 B：常用派发参数（Muse 用）

```json
{
  "request_id": "ec-w1-T201-20261224-01",
  "agent": "workbuddy",
  "role": "execute",
  "title": "T201 首页实现",
  "prompt_file": "prompts/T201.md",
  "cwd": "F:\\Ai-WorkSpace\\muse-agent-work",
  "permission": "write_scoped",
  "timeout_sec": 3600,
  "constraints": [
    "只改 apps/web/src/app/[locale]/(storefront)/ 与 packages/ui/",
    "不改 packages/core、packages/db、packages/integrations、apps/admin",
    "不改 config.json、.env*、密钥文件",
    "禁止删除文件；改完在 Issue 贴变更清单与验证证据"
  ]
}
```

复核任务：`"agent": "dsh"`（或与执行方不同的另一个 agent）、`"role": "review"`、`"permission": "read_only"`，prompt 只给原始验收标准与产物路径，不附执行方结论。

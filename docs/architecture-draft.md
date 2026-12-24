# ADR-001：技术栈、模块边界与契约（T002 草案）

| 项目 | 内容 |
|---|---|
| 状态 | 草案 v2（按独立复核意见修订），待复审与 Codex 终审；不是已生效 ADR，不冻结任何实现 |
| 任务 | T002 技术方案与 ADR-001（DSH 独立起草） |
| 日期 | 2026-12-23 |
| 依据 | `PLAN.md` v1.1 全文、附录 A D1–D8；终审权、合并权在 Codex |
| 交付边界 | 仅修改本文件；不改 `PLAN.md`，不 `git push`，不写密钥、不部署 |

> 阅读约定：文中的「采用 / 建议」均为提案；标为「待裁决」的事项由 Codex 决定。若本文件与 `PLAN.md` 冲突，以 `PLAN.md` 的 `main` 分支为准。T005 的最终类型、zod schema 和错误码以 Codex 审批的契约 v1 为准。

## 1. 背景、约束与架构驱动

目标是 10 个工作日内交付首发美国的家居生活小件 DTC 独立站 **Lumora**：英语、USD 展示与结算，Stripe Checkout 真实小额支付闭环，20 个示例 SKU、3 个分类，运营后台可用，并满足基础 SEO、隐私合规与可观测性。PayPal、订阅、多仓 WMS、实时承运商费率和 Docker 自托管均不在 MVP 实现范围。

| 架构驱动 | 对方案的约束 |
|---|---|
| 五窗口并行、周期短 | 单仓、契约先行、目录边界清晰；先做纵向主链路，避免自研支付/鉴权/路由基础设施 |
| 交易正确性 | 金额只信服务端，且在创建 Checkout Session 前冻结为不可变订单快照；价格、库存、优惠券在数据库事务内校验；支付确认只信验签后的 Webhook，Webhook 只校验等值、不改写订单金额，差异进对账异常 |
| SEO 与移动性能 | 首屏可服务端渲染/静态化；metadata、canonical、hreflang、JSON-LD 可由路由层生成；移动 Lighthouse ≥ 85、LCP ≤ 2.5s、CLS ≤ 0.1 |
| 安全与合规 | 托管支付降低 PCI 面；后台最小权限；密钥只存 Secrets/环境变量；不把真实客户数据写入测试、日志、仓库 |
| 低运维、预算 ≤ $60/月 | 选托管部署与托管 Postgres；开发先用免费层；不引入未列入 ADR 的付费服务 |
| 可回滚 | 应用可按 deployment 回滚；迁移只做向后兼容变更；保留 Neon 分支/时间点恢复能力 |
| 可替换性 | 领域模型不依赖 Stripe/Resend 的 SDK 类型；Provider 细节收敛在集成层，支付以 feature flag 隔离 PayPal |

## 2. ADR-001 选型与替代方案对比

### 2.1 前台与后台：Next.js 15 App Router + React 19 + TypeScript strict + Tailwind CSS + shadcn/ui

**提议**：`apps/web` 与 `apps/admin` 为两个独立 Next.js 应用；App Router、React Server Components、Route Handlers；全仓 TS strict；W1 以 Tailwind + shadcn/ui 落地 `docs/design.md`。

**理由**
- App Router 的 RSC、SSR/SSG/ISR、Metadata API 同时满足商品页 SEO、移动首屏与购物车交互；`next/image` 与 Vercel 部署直接配套。
- 前台与后台分应用，隔离 cookie、路由、构建与故障域；后台不能把管理页面或权限依赖带进消费者 bundle。
- shadcn/ui 组件源码归 W1 的 `packages/ui`，配色/排版受设计 tokens 控制，不被第三方主题锁死。

**替代方案与不采纳原因**
- Remix / React Router：Web 标准与数据加载模型优秀，但仍要自建大部分 SEO 元数据、图片优化和部署组合；与既定 Vercel 路线相比新增集成面，10 天内收益不足。
- Astro：内容站/SEO 强，但购物车、结账、后台是重交互应用，多套岛屿/服务端范式增加五窗口交接成本。
- SvelteKit：可行但无法复用本方案选定的 React/shadcn 资产与组件生态。
- Vite SPA + 独立 API：首屏、SEO、metadata 需额外 SSR 方案，不选。

**采用约束**
- Next.js、React、Tailwind、shadcn/ui 及其 Radix 依赖的兼容小版本由 T101 锁定并写入 lockfile；不以浮动版本上生产。
- 对外业务与后台写操作统一通过 Route Handler → `packages/core` 服务完成；MVP 不使用 Server Actions 承载业务写，避免出现第二套绕过 zod 校验、算价、幂等与鉴权的写契约。契约测试和 W5 E2E 都针对各应用 `/api/**` Route Handler 边界（前台在 `apps/web`，后台在 `apps/admin`）。
- 后台的鉴权与授权在服务端校验，不能只靠布局/中间件隐藏。

### 2.2 单仓：pnpm workspaces + Turborepo

**提议**：单仓库、多 workspace 包；pnpm 管理依赖与锁文件，Turborepo 按任务依赖增量执行并缓存 `lint / typecheck / test / build`。

**理由**
- pnpm 内容寻址存储与较严格依赖解析，减少幽灵依赖；workspace 协议显式表达包依赖。
- Turborepo 上手轻、配置少，适合 10 天交付；缓存/并行能缩短五窗口 CI 时间。
- 契约、数据库、集成、UI、配置物理分包，便于 CODEOWNERS 与写入边界落地。

**替代方案与不采纳原因**
- npm / Yarn workspaces：也可行，但 pnpm 的依赖隔离与团队约定更契合多包严格分层；Yarn PnP 兼容成本更高。
- Nx：插件与生成器强，但配置、概念和学习成本更大，MVP 不需要。
- 单 Next 应用同时承载前后台：路由、鉴权与构建耦合，后台发布会牵连前台，不选。
- 多仓库：契约同步、原子改动和本地联调成本高，不选。

**采用约束**
- 根 `package.json` 的 `packageManager` 固定 pnpm；Node 20/22 LTS 中的具体版本与 pnpm 版本由 T101 锁定；根仅一份 lockfile。
- 内部依赖用 `workspace:*`，通过包 `exports` 引用；禁止跨包相对路径偷引 `src` 内部文件。
- 共享依赖版本统一维护，新依赖在 PR 中说明用途与许可证；远程缓存不在 MVP 范围内。

### 2.3 数据层：PostgreSQL 16 + Drizzle ORM（Neon 托管）

**提议**：`packages/db` 持有 Drizzle schema、SQL 迁移文件、种子与数据库客户端；`packages/core` 通过该包完成领域读写；本地 Docker Postgres 或 Neon dev 分支，staging/prod 用独立 Neon 分支。

**理由**
- Drizzle 贴近 SQL，schema/迁移可版本化、可审阅，类型贯通 TypeScript，不引入重量级运行时或独立 ORM 服务。
- PostgreSQL 的事务、唯一约束、CHECK、行锁与 `SELECT ... FOR UPDATE` 能兜底库存、优惠券额度、Webhook 幂等这些核心一致性要求；这是选择 Postgres、不选 SQLite 的关键原因。
- Neon 分支与 Vercel Preview 契合，支持按环境隔离与时间点恢复。

**替代方案与不采纳原因**
- Prisma：迁移与类型体验成熟，但生成客户端与额外抽象层更重；团队选定 Drizzle 的 SQL 可控性，不选。
- Kysely / 手写 SQL：可控但 schema 与迁移需更多自建胶水，周期内不选。
- SQLite：`PLAN.md` 明确禁止；并发写入、事务与生产/预览一致性都不满足本项目的支付场景。
- MySQL/MariaDB：可用但非既定 Neon 路线，且不利 Neon 分支/恢复工作流。

**采用约束**
- 开发可用 `drizzle-kit` 生成迁移，但不得用 `push` 直接改 staging/prod；迁移文件入库，执行由明确发布步骤负责，不在每个请求/冷启动时自动迁移。
- 迁移遵循 expand → migrate → contract 的向后兼容原则；破坏性变更不能与应用单次回滚耦合。staging/prod 执行前确认备份/PITR。
- Dollar/金额用整数最小货币单位或可靠数值类型，禁止 JS 浮点参与金额计算；数量非负，SKU/slug 等唯一性由数据库约束兜底。
- Serverless 连接方案必须在 T103（以 T005 契约冻结为前置，见结论）完成事务探测：Webhook 入账、库存与优惠券额度需要交互式事务；若使用 Neon HTTP 驱动，不得在未验证多语句事务/行锁语义前用于这些路径，优先选用经测试支持的连接池/事务驱动，并限制连接数。

### 2.4 支付：Stripe Checkout（托管收银台），PayPal Phase 2

**提议**：MVP 以 Stripe Checkout 托管收银台完成卡与 Apple Pay / Google Pay；`packages/integrations` 封装 Stripe，`packages/core` 负责算价、订单、库存、优惠券与状态机；PayPal 由 `PAYPAL_ENABLED` 默认关闭的 feature flag 隔离。

**理由**
- 托管收银台减少卡数据接触面与 PCI 范围，卡号、3DS、钱包适配由 Stripe 负责；前后端联调量显著小于自绘支付表单。
- 满足 D5：真实可收款、可退款；Apple/Google Pay 通过 Stripe 开通，但必须在 T003/T301 验证商户域名与钱包可用性，不能假设代码写完即自动可用。
- 订单金额以创建 Session 前服务端冻结快照为准，支付确认只信验签后的 Webhook（仅等值校验），可防前端改价、假成功页与重复投递。

**替代方案与不采纳原因**
- Stripe Elements / Payment Element 自绘收银台：UI 更自由，但要自建更多支付状态、钱包与合规细节，10 天内风险和成本更高。
- PayPal 首发：D5 已定 Stripe 主、PayPal 在 Phase 2；双通道同时上线扩大测试矩阵。
- Paddle / Lemon Squeezy 等 Merchant of Record：会改变商户主体、税务与结算安排，不符合 D5/D6。
- 自建支付清算、订阅、分期：明确在 MVP 范围外。

**信任链与约束**
1. 客户端只提交变体、数量、优惠码、联系/地址与配送选择；单价、折扣、运费、税费、总额全部服务端重算。服务端先快照购物车/算价，再创建待支付订单并预留库存，最后创建 Checkout Session；`Idempotency-Key` 防止双击生成重复订单/会话。
2. Checkout Session 的 `metadata` 携带内部 `order_id`，金额与币种来自服务端订单；Stripe API 版本在 SDK 配置中固定。成功/取消跳转只改变页面，不改变支付状态。
3. Webhook 对原始请求体验签；签名错误返回 400；处理失败保留可重试状态并让 Stripe 重试。幂等分两层：
   - **事件层**：持久化 `WebhookEvent`，以 `(provider, eventId)` 复合唯一；同一事件重复投递返回 200，且不重复扣库存、不重复发邮件。
   - **业务层（跨事件同支付去重）**：支付事实以 `(provider, providerObjectId)` 唯一标识（PaymentIntent/Charge，Checkout Session 先解析到对应 PaymentIntent）；订单维度再以条件更新/部分唯一约束保证「每单至多一条成功支付」。不同 `event.id` 指向同一笔成功支付时（例如 `checkout.session.completed` 与 `payment_intent.succeeded` 被同时订阅或先后到达），首个通过校验的事件落支付事实并提交库存、核销优惠券、写 outbox，后续事件只记录为重复/审计 no-op；若同一支付对象被指向不同订单或金额，则进入对账异常、不产生业务副作用。退款流水以 `(provider, providerRefundId)`（或 `charge.refunded` 中提取的退款记录 id）业务去重，重复/乱序退款事件不重复累加。
   `WebhookEvent` 去重记录、支付事实去重、订单状态变化、库存提交、优惠券核销、邮件 outbox 写入在同一数据库事务内完成或具备等价补偿。
4. 入账前校验 `metadata.order_id`、支付对象与订单快照的币种（USD）、应付总额和关联关系一致；只与创建 Session 前冻结的订单快照做等值比较。不一致时不置 `paid`、不提交库存、不核销优惠券、不发确认/发货邮件、不改写任何订单金额字段；仅记录该笔外部支付事实并写入对账异常 `PaymentReconciliationCase` 供人工对账/退款（见 5.2、5.3），同时告警。未知事件类型验签后确认接收但不改变业务。
5. 退款、失败、过期等事件不得逆转已确认的支付事实；状态机拒绝非法回退。所有测试密钥/live 密钥与 Webhook Secret 分环境配置。
6. **金额权威时点（强制，见 C-04）**：税额与总额的权威时点是「创建 Checkout Session 之前的服务端算价冻结」，不是 Webhook；两种 TAX 模式每环境同一时刻只启用一种，不允许 core 与 Stripe Tax 重复计税。
   - `manual`：core 按可配置运费模板、免邮阈值、州/区域税率表计算 `subtotal、discount、shipping、tax、total`，连同 `taxMode=manual` 与配置版本写入待支付订单快照，再创建 Checkout Session；不启用 Stripe 自动计税。
   - `stripe_tax`：core 固定商品/折扣/运费，在已收集联系地址与配送选择后、创建 Session 前，由服务端调用 Stripe Tax Calculation（或等价预估）取得税额；core 复核 `subtotal + shipping + tax - discount = total` 与 USD 币种后，把税额/总额、`taxMode=stripe_tax`、计算引用与规则版本一并冻结进订单快照；Checkout Session 只按该冻结快照的金额与 USD 创建。不得先用占位税/估算税创建 Session 再在 Webhook 补算，也不得把地址变更后的重新计税结果写回订单。
   - **Webhook 只做等值校验，永不补全或改写订单的税额、总额、行项目或币种。** 任何税额/总额/币种差异都不得置 `paid` 或履约，一律记录支付事实并进入对账异常/告警/人工退款。订单快照不可变；退款只追加 Refund 流水，同样不修改原订单金额快照。

**MVP 订阅的 4 类 Stripe 事件清单（验签后按白名单路由；精确事件名由 T302 在契约中锁定）**

| 类别 | `event.type`（Stripe） | 处理语义 |
|---|---|---|
| 支付成功 | `checkout.session.completed` | 解析 `metadata.order_id` 与 PaymentIntent/Charge，完成事件去重、跨事件支付去重与快照等值校验；全部通过才置 `paid` 并执行库存提交、优惠券核销、确认邮件 outbox |
| 支付失败 | `payment_intent.payment_failed` | 仅追加失败支付尝试与安全原因摘要；订单保持 `pending_payment`，不置 `paid`、不发确认/发货邮件，用户可在有效期内重试 |
| 会话过期 | `checkout.session.expired` | 标记该会话失效；订单是否取消/释放库存由超时清理与状态机条件更新决定，绝不覆盖已确认的支付事实 |
| 退款结果 | `charge.refunded`（如 T302 实测异步退款还需状态更新，再加 `refund.updated`/`refund.failed`） | 按 provider 退款记录 id 幂等追加 Refund 流水、累计退款额，按状态机进入部分/全额退款并写退款邮件 outbox；不改写原订单应付快照 |

未列入白名单的事件验签后返回 200 并标记 `ignored`，不改变业务。若启用异步到账方式（MVP 的卡/Apple Pay/Google Pay 为同步成功），T302 另订阅 `checkout.session.async_payment_succeeded` / `checkout.session.async_payment_failed`，不纳入本次 4 类。

### 2.5 后台鉴权：Auth.js（Credentials + RBAC），仅 Admin 使用

**提议**：`apps/admin` 独立使用 Auth.js Credentials Provider，管理员存储在自有 Postgres，角色为只读/运营/管理员；前台顾客 MVP 不做账户体系，结账为游客流程。

**理由**
- 与 Next.js App Router 集成，无额外 SaaS 鉴权费用和供应商锁定，符合预算与 D7。
- 管理员目录与审计日志在自有数据库，便于最小权限与越权测试；自研会话/cookie/密码重置风险更高。
- 前台与后台认证域分离，减少顾客 cookie 与管理员会话交叉。

**替代方案与不采纳原因**
- 自研登录会话：密码哈希、CSRF、会话固定、限流等细节全部自担，不选。
- Clerk / Auth0 等托管服务：省事但增加月费/外部依赖与用户数据出境评估，MVP 不需要。
- 企业 SSO/SAML：范围外。

**采用约束**
- Auth.js / `@auth/*` 具体版本由 T307 在 Next.js 15 + React 19 下验证后锁定；若兼容性受阻，提交 Codex 裁决，不擅自切换鉴权框架。
- 密码只存强自适应哈希（优先 Argon2id，运行时受限时用 bcrypt 并写明成本）；不设默认密码，不在种子/仓库/日志写明文；首个管理员由 Codex/用户一次性初始化。会话采用 JWT 还是数据库 session、是否要求 MFA 属待裁决项 C-07。
- 每个服务端 Route Handler 都显式校验角色与对象级权限（如未来引入 Server Action 须同等校验）；中间件只做登录跳转的 UX 门。无权限统一 403，不暴露管理员是否存在；登录需限流并防止用户枚举。
- 角色权限矩阵必须先于 W4 功能冻结；所有写操作记审计日志（操作者、动作、对象、时间、必要变更摘要），不记录密码、token、完整支付敏感数据。

### 2.6 多语言：next-intl（en 默认，de/fr/es 预留）

**提议**：`apps/web` 使用 next-intl 做 App Router 语言路由、消息目录与 ICU 格式化；`en` 为默认与首发内容，`de/fr/es` 只保证路由与翻译框架就绪。

**理由**
- 原生覆盖 Server Components/Client Components 与 App Router 路由，支持 ICU 复数/插值，适合 RSC 端渲染。
- 消息字典集中在 `apps/web/src/messages/**`，W1 可维护；缺失键可在 CI 检测并有英文回退，避免页面出现裸 key。

**替代方案与不采纳原因**
- 自研 locale 解析 + 字典：省一个依赖，但路由匹配、回退、复数/格式化、类型安全都要自建，交给非 i18n 专长窗口风险大。
- i18next / react-intl：成熟但 Next RSC 集成与客户端 bundle 成本更高，配置面更大；本项目的路由级 i18n 用 next-intl 更直接。

**采用约束**
- 语言与币种正交：`locale` 只决定界面语言，`currency` 由定价/展示服务决定；USD 结算，EUR/GBP 仅展示预留（见 C-08）。
- `en` 前缀与 `de/fr/es` 首发索引范围由 C-08 裁决；确定后 W1 与 W5 的 canonical/hreflang 必须一致。
- 法务页由 W5 实现但消息键在 W1 目录，需先解决跨窗口交付方式（C-02/C-08），不得直接互相踩文件。
- 货币、日期、数字用 next-intl 格式化，业务计算与存储永远用整数金额/UTC，不依赖本地格式解析。

### 2.7 部署与托管数据库：Vercel（web + admin）+ Neon Postgres + Cloudflare DNS

**提议**：同一单仓建两个 Vercel Project（`apps/web`、`apps/admin`）；Neon 每套环境独立分支；DNS 托管在 Cloudflare。商品图、事务邮件、错误追踪、产品分析分别见 §2.8 的支撑服务对比。Docker Compose 仅保留为备选方案，不在 MVP 实现。

**理由**
- Vercel 与 Next.js 的构建、Preview、回滚原生配套，覆盖 G1/G4 的 Preview/Staging/Production 要求，减少运维投入。
- Neon 的分支、PITR 与 serverless Postgres 减少数据库运维，并与 Vercel Preview 环境隔离契合。
- 托管组合把 10 天工期的运维面压到最小；成本是否可持续以 T003 核价与账单为准。

**替代方案与不采纳原因**
- 自建 Docker Compose / VPS：需要自管反代、TLS、数据库备份、滚动发布、监控，且 PLAN 已放 MVP 外；只作退出备选。
- AWS ECS/RDS 或 Kubernetes：灵活但运维与配置成本远超 10 天与预算。
- Supabase：与 Neon+Drizzle 定位重叠，额外平台锁定，不选。
- Fly.io/Railway 等：部署可用，但 Preview/DB 分支/回滚的既有组合不如 Vercel+Neon 直接。

**采用约束与环境隔离**
- Local：Docker Postgres 或 Neon dev 分支；`.env.local` 不入库。Preview：每 PR 自动部署，Vercel Preview 环境变量、Stripe 测试密钥、独立 Webhook Secret；不接 Neon prod 或 live 密钥。Staging：Neon staging 分支 + Stripe 测试密钥 + Resend 测试域。Production：Neon prod + live 密钥 + 真实域名。
- Vercel Function 超时/冷启动必须纳入 Webhook 设计：验签后尽快完成必需事务，邮件通过 outbox 后异步发送/重试，不在请求内做长任务。数据库连接池上限、Function 区域与 Neon 主区域由 T501 联调确定。
- 域名、DNS/SSL、Neon 备份/PITR、成本告警由 T502/T003 落地。免费层开发，付费项开通需符合 D7 与预算；不新增未批准的付费服务。
- 所有环境密钥只存 GitHub Secrets / Vercel Environment Variables；`.env.example` 只列 key 名与说明。发现泄漏立即轮换。后台独立子域与 cookie domain 由 T003/T501 定，建议 `admin.<生产域名>` 与前台完全隔离。

### 2.8 支撑服务与规则引擎选型对比（Resend / R2 / Sentry / Plausible / 运费税费）

> 以下供应商是 `PLAN.md` 1.3 已列基线，这里补齐与替代方案的对比及采用约束。各 SaaS 套餐、免费额度与超额单价易变，不在 ADR 写死金额；由 T003 核价并确保合计不超过 D7 的 $60/月上限，超出时由 Codex/用户批准降级或调整，不静默升级套餐。

#### 2.8.1 事务邮件：Resend

**提议**：订单确认、发货、退款三类事务邮件经 `packages/integrations` 的邮件适配器调用 Resend；模板与业务数据由 W3 管理，outbox 与重试由核心域持久化。

**理由**：API 与 SMTP 都简单，Next.js/TypeScript 集成成本低；域名级 SPF/DKIM/DMARC 配置清晰，有测试/开发域便于 staging 不向真实客户发信；按量计费适合 MVP 小流量，符合 D7。

**替代方案与不采纳原因**：Amazon SES 单价低但需额外 AWS 账号、沙箱/配额与域验证运维，10 天内不划算；SendGrid 成熟但配置面与模板体系更重；Postmark 事务送达强但成本与套餐适合更大流量；自建 SMTP 需自担 IP 信誉、退信与运维，不选。

**采用约束**：发信只在服务端进行，API Key 只在环境变量/Secrets；`EmailOutbox` 用 `dedupeKey` 唯一保证 Webhook 重放不重复发信；发送失败记录安全错误摘要并按退避重试；日志与告警不写完整收件邮箱/正文；模板只发送必要订单信息；staging 固定测试域/测试收件人。

#### 2.8.2 商品图片对象存储：Cloudflare R2

**提议**：商品原图与派生展示图存 R2 私有桶，经受限预签名或服务端代理上传；展示走受控公开 URL/自定义域，`next/image` 远程白名单仅放行该域。

**理由**：S3 兼容 API 降低锁定，可沿用成熟 S3 SDK；无出口流量费对图片分发友好，免费额度适合 MVP；与已在 Cloudflare 托管的 DNS 同一账号域，开通与账单简单。

**替代方案与不采纳原因**：AWS S3 标准成熟但出口流量计费与 IAM/账号配置更重；Vercel Blob 集成直接但用量/流量计费与平台锁定，且与 Cloudflare DNS 路线不一致；Cloudinary 图片变换强但引入额外图像管线与成本，MVP 用 `next/image` 足够；自建 MinIO 需运维与备份，不选。

**采用约束**：R2 写凭据只在服务端；预签名限定 key 前缀、`content-type`、大小和短有效期，或由服务端代理上传；桶默认私有，禁止任意覆盖/列举；`packages/integrations` 的 R2 适配器由 W3 提供、W4 只读复用（C-03）；孤儿文件/商品保存失败清理策略由 T308 明确；图片 `alt`、尺寸由 W1/W4 内容负责。

#### 2.8.3 错误追踪：Sentry

**提议**：Sentry SaaS 接收 `apps/web`、`apps/admin` 的客户端/服务端异常，按环境（Preview/Staging/Production）分项目或分环境标签；与结构化日志、`/health`、告警配合。

**理由**：Next.js App Router / Server Components / Route Handlers 的 SDK 支持成熟，能定位 release 与 source map；错误聚合、告警与性能摘要开箱即用；免费层覆盖小流量上线与开发阶段，符合 D7。

**替代方案与不采纳原因**：Datadog/New Relic 功能全但定价与接入成本高，MVP 不需要完整 APM；Rollbar/Bugsnag 聚焦异常但 Next.js 生态与源码映射集成不如 Sentry 直接；仅用 `console`/平台日志缺少聚合与发布归因；自托管 Sentry 运维成本高，不选。

**采用约束**：启用 `beforeSend`/PII 清洗，过滤邮箱、地址、电话、Cookie、Authorization、支付 payload、Stripe Secret；不开启 Session Replay 或仅对消费端非敏感页面开启并全量遮罩；采样率可配，避免高流量事件烧额度；不把 Sentry 当成审计日志或唯一日志存储；source map 仅上传到 Sentry，不公开泄漏；告警规则由 T407/W5 落地。

#### 2.8.4 产品分析：Plausible

**提议**：使用 Plausible 云版做轻量、隐私友好的访问/转化事件分析；脚本只在服务端配置的环境 ID 下由 W5 的同意门控加载（见 C-12）。

**理由**：默认不使用 Cookie、不跨站追踪、不采集个人数据，脚本小，符合「简化 GDPR 同意」与移动性能预算；界面简单，适合 MVP 只看页面/结账漏斗；相比 GA4 不需要复杂的 Consent Mode 与数据出境评估。

**替代方案与不采纳原因**：GA4 免费且生态全，但脚本重、同意模式复杂、数据出境与合规评估成本高；Umami 开源可自托管，但自托管需数据库与运维，云版生态不如 Plausible 成熟；Matomo 功能全但需 Cookie/同意配置且更重；不接分析则失去基础运营数据。

**采用约束**：即便 Plausible cookieless，仍按 T402「拒绝后无分析脚本、同意记录可查」执行：默认不加载，仅用户明确同意后加载；不发送邮箱、订单号、姓名等 PII，只发匿名页面/步骤事件；同意记录由 W5 管理且可撤销；Plausible 云版费用按 T003 核价，超预算时降级为不接分析或经批准更换，不影响主链路。

#### 2.8.5 运费与税费规则引擎：确定性自研规则（配置驱动）+ Stripe Tax 适配器

**提议**：MVP 不引入第三方运费比价/实时承运商引擎，也不引入 Avalara/TaxJar 等重型税务平台。运费按区域模板、固定运费与免邮阈值配置；税费按 `manual`（美国州/区域税率表）或 `stripe_tax` 开关单选。确定性运费/手动税纯规则与单一舍入放在 `packages/core`；`packages/integrations` 仅提供 Stripe Tax 等外部税计算适配与协议映射；`packages/core` 负责权威算价、校验与快照冻结。

**理由**：PLAN 1.2 明确实时承运商费率放 M6，T303 只要求区域运费模板、免邮阈值、税费 MVP/Stripe Tax 开关可配置；自研确定性规则可单测、可复现、无外部可用性依赖，且由订单快照冻结规则版本后满足 P0-1 金额权威时点。Stripe Tax 在已有的 Stripe 账号内开关，无需新供应商与独立合同。

**替代方案与不采纳原因**：EasyPost/Shippo 实时费率与面单属于 M6/T604，需外部账号、重量尺寸与失败降级，MVP 范围外；Avalara/TaxJar 税率覆盖强但接入、合同与成本远超 10 天小流量 MVP，且本阶段不提供专业税务意见；纯硬编码运费/税率无法满足 T303「规则可配置」与运营改价需求；把全部金额交给 Stripe 动态计算则会在 Session 内随地址变化产生不可控差额，与 P0-1 冻结口径冲突。

**采用约束（配置/API/窗口归属，见 C-04 与 §5.6.1）**
- **W2（契约与数据）**：在 `packages/core/**` 定义运费区域、运费模板、免邮阈值、税率表、税务设置的 zod schema/类型/确定性纯规则求值、单一舍入、外部税估算 port、读取与 Admin 配置用例服务及版本号；在 `packages/db/**` 建配置表与迁移/种子（美元整数金额、basis points、生效区间、启停）；在 `apps/web/src/app/api/cart/**`、`api/shipping/**`、`api/tax/**` 等 W2 自有路由提供无状态报价/配置读取用例，不写 `checkout/**` 或 `webhooks/**`。
- **W3（外部税适配与交易接入，T303）**：仅在 `packages/integrations/**` 实现 Stripe Tax 等外部税计算适配器、原始协议映射及单测，并接入 `apps/web/src/app/api/checkout/**` 与 Webhook 等值校验；手动税/运费纯规则调用 W2 core 导出，不复制规则、不改 `packages/core`、`packages/db`。若适配需改 core 契约，由 W3 先提 Issue，经 W2/Codex 明确授权后另行评审，不默认跨写。
- **W4（后台配置 UI）**：仅在 `apps/admin/**` 提供运费/税费配置页面与 Route Handler（`apps/admin/src/app/api/admin/**`），调用 W2 管理用例；不直接写 `packages/db`。
- 配置变更写审计日志；不物理删除被快照引用的版本；订单快照记录 `shippingRuleId`、`taxRuleId`/`taxCalculationRef` 与配置版本，历史订单重算/对账只用其快照版本。
- 计价公式统一为 `subtotal + shipping + tax - discount = total` 且 `total >= 0`；免邮阈值口径（建议按折扣后商品小计、不含运费税）、舍入与税基（运费是否应税）由 T005 在契约中固定并由 core 单点实现，不由各窗口各自解释。

### 2.9 质量、可观测性与合规基线（与 PLAN 配套）

- Vitest 覆盖 core 算价、优惠券、运费税费规则、多币种展示换算、状态机、库存/幂等与错误码；Playwright 覆盖浏览→加购→结账→Webhook→订单主链路，支付使用可重复 mock/测试模式；GitHub Actions 运行 lint / typecheck / unit / e2e / build，红灯阻断合并。
- Sentry + 结构化日志 + `/health`；日志带 requestId，但必须过滤邮箱、地址、支付凭据、token、Cookie 与密钥。健康检查不泄露环境变量或内部堆栈。
- Plausible 与 Cookie 同意口径存在张力：`PLAN.md` 1.3 写 cookieless 简化同意，T402 又要求拒绝后不加载分析脚本。实现前由 W5/Codex 明确脚本加载条件与同意记录（C-12）；本草案不据此写任何追踪代码，且 2.8.4 约束已按「默认不加载、同意后加载」从严预留。

## 3. 系统边界、依赖方向与主链路

> 图中箭头方向 = 编译期依赖方向（`A ──► B` 表示 A 依赖 B）。依赖必须指向更底层；禁止反向 import。

```
顾客浏览器                                         运营浏览器
      │                                                  │
      ▼                                                  ▼
apps/web（前台 Next.js）                         apps/admin（后台 Next.js + Auth.js）
RSC / UI / 前台 Route Handlers                   Admin 页面 / Admin Route Handlers
      │                                                  │
      ├──────────────┬───────────────────────────────────┤
      ▼              ▼                                   ▼
packages/ui     packages/integrations（仅服务端）    packages/config（最底层）
（纯展示组件）    Stripe / Resend / R2 / 税费适配器
                        │ 实现 core 定义的 Provider ports；仅依赖 config + core 公共契约
                        │
                        ├──────────────────────────────► 外部服务：Stripe Checkout / Webhooks / Tax、Resend、Cloudflare R2
                        │
                        ▼
                  packages/core（领域契约 zod/types + 服务端领域服务 + 状态机）
                        ├──► packages/db（Drizzle / PostgreSQL / 迁移 / 种子）
                        └──► packages/config（环境校验与共享配置，服务端密钥不公开）

可观测：Sentry（W5 接入，服务端凭据不公开；非 packages/core 依赖）
```

> 注：`packages/core` 不直接依赖外部服务；core 仅定义 Provider ports，由 `packages/integrations` 实现并经其间接调用外部服务。

**依赖方向（建议 T101/T005 采用）**
- `packages/config`：最底层环境 schema 与共享配置；区分浏览器可公开变量与服务端 Secret，启动时 fail-fast，绝不输出密钥；不依赖其他 workspace 包。
- `packages/ui`：纯展示组件/tokens，不依赖 db/core/integrations、不直接网络请求、不放业务规则；`apps/web` 与 `apps/admin` 可只读复用。仅 W1 修改。
- `packages/db`：schema、迁移、种子、数据库客户端；不得反向依赖 apps、core 或 integrations（仅可依赖 config）。SQL 细节不泄漏给 UI。
- `packages/core`：领域类型/zod/纯业务规则/服务与状态机；可依赖 db、config，**不得依赖 apps、ui、integrations 或任何支付/邮件 SDK**。与 Provider 的边界以 core 定义 ports（接口）、`packages/integrations` 实现适配表达，避免循环依赖。
- `packages/integrations`：仅服务端，封装 Stripe、Resend、R2、运费税费适配器；依赖 config 与 core 公共契约（类型/ports），只做外部协议映射与调用。它不渲染 UI，也不被 core 反向 import；持久化状态由 core 服务在 app 层编排的事务中完成。Stripe 原始 Webhook payload 的解析/映射在这里，映射后规范事件 DTO 属于 core 公共契约。
- `apps/web` 与 `apps/admin`：两个独立组合层，互不 import；负责鉴权、请求解析、调用 core/integration、组装 DTO；不复制领域规则。`apps/admin` 的 Auth.js、后台页面与 Route Handlers 全部在 `apps/admin/**`；`apps/web` 不承载后台写接口。
- **请求写入方式**：MVP 所有对外与后台业务写统一走 Route Handler（`apps/web/src/app/api/**` 中非 webhook/checkout 归 W2；checkout/webhook 归 W3；`apps/admin/**` 归 W4），不经 Server Actions 承载业务写，避免 W1/T005 的写入范围与实现归属冲突（见 C-01/C-02 与 §5.4）。
- **Client/Server 隔离**：`packages/core` 的公共导出需把可在浏览器使用的纯 types/zod contracts 与仅服务端 services 分开（可用独立导出子路径，包名由 T101 定）。Client Components 只能导入纯契约；`db`、`integrations`、服务层和 Secret 不得进入浏览器 bundle。

**关键链路**
1. **浏览**：W1 页面读取商品/分类；服务端只返回上架商品与可售变体；SEO/metadata 与 UI 分离由 W1/W5 协作。
2. **购物车**：匿名购物车由不可猜测的 cart token/cookie 关联；每次读/改都经 core 用当前价格重算并返回到期时间、折扣、运费进度；刷新不丢。展示币种换算只影响展示字段，不改变 USD 计价金额（见 §5.6.2）。
3. **结账（金额在创建 Session 前冻结）**：`POST /api/checkout/session` → 服务端按 cart token/幂等键定位请求 → core 校验购物车、库存与优惠券，固定商品/折扣/运费及规则版本（`manual` 模式同时计算税额；`stripe_tax` 模式通过 integrations 用已收集地址/配送选择取得 Stripe Tax Calculation 预估并在服务端复核）→ core 计算并校验 `subtotal + shipping + tax - discount = total`、全部 USD → **将待支付订单、行项目、运费/税费/总额、规则版本与税务计算引用一并冻结为不可变快照**，同事务完成库存预留、优惠券占用与幂等记录 → 之后 integrations 才能按该冻结快照金额创建 Stripe Checkout Session（带服务端幂等键）→ 返回跳转 URL，前端不传任何价格。Session 创建失败不得改写已冻结快照；重试按幂等规则复用/重放。**Webhook 不是在创建 Session 时补算税额的环节。**
4. **支付确认**：Stripe Webhook → 验签（原始 body）→ 事务内按 `(provider, eventId)` 事件去重 → 定位订单与支付事实 → 将事件金额/币种（必须 USD）/order_id/支付对象与冻结快照做等值校验 → 按 `(provider, providerObjectId)` 与订单维度单一成功支付约束做跨事件去重 → 校验通过后在事务内更新支付与订单、提交库存、核销优惠券、写邮件 outbox → 200。不同 `event.id` 指向同一笔已入账支付时只记录审计 no-op；金额/币种/订单不一致或迟到支付等不得置 `paid`、不得提交库存/核券/发信、不得改写快照，只记录外部支付事实并写入对账异常表、告警由人工对账与退款（§5.3、§5.6.4）。重复/未知事件安全处理。
5. **履约与退款**：Admin 鉴权/RBAC 后标记发货，记录物流信息并触发发货邮件；退款事件按 `providerRefundId` 幂等落库，按支付/退款状态机累计 USD 退款金额，全额退款进入 `refunded`，邮件 outbox 投递；退款不退回到其他币种。
6. **超时清理**：待支付订单超过 30 分钟由幂等清理任务取消并释放库存/优惠券额度；懒清理 + 调度入口的组合及晚到支付处理见 C-05。已取消订单的迟到成功支付仍只记录异常并人工对账/退款，不恢复已释放库存。

## 4. 目录边界与 W1–W5 写入范围

下表以 `PLAN.md` 2.2 为准，补充笔记只作协作解释；任何新授权都必须由 Codex 在 Issue/PR 中明确。

| 窗口 | 使命 | 独占写入范围 | 明确不碰 / 交接约束 |
|---|---|---|---|
| **W1 商城前台** | 首页、PLP、PDP、购物车、多语言、结账 UI | `apps/web/src/app/[locale]/(storefront)/**`、`apps/web/src/components/**`、`apps/web/src/messages/**`、`packages/ui/**`、`docs/design.md`；C-02 提案授权后含 `apps/web/src/app/layout.tsx`、`apps/web/src/app/[locale]/layout.tsx` 与 `apps/web/src/app/[locale]/checkout/**` | 不碰 `packages/core`、`packages/db`、`packages/integrations`、`apps/web/src/app/api/**`、`apps/admin/**`；业务数据只经 W2/W3 提供的 API/contract；`packages/ui/**` 只归 W1；C-02 未获 Codex 明示授权前不写根 layout 与 checkout 页面 |
| **W2 核心域与数据** | schema、迁移、领域服务、API、种子、统一错误 | `packages/core/**`（含 `order-state/**` 默认独占）、`packages/db/**`、`packages/config/**`、`apps/web/src/app/api/**` 中排除 `checkout/**` 与 `webhooks/**` 后的其余子树、根目录脚手架文件（与 Codex 协同） | 不碰 `apps/web/src/app/[locale]/**`、`packages/integrations/**`、`apps/admin/**`、`api/checkout/**`、`api/webhooks/**`；契约变更由 W2 汇总后交 Codex 冻结 |
| **W3 交易与履约** | Stripe/PayPal、Webhook、外部税适配、邮件、订单状态编排 | `packages/integrations/**`、`apps/web/src/app/api/webhooks/**`、`apps/web/src/app/api/checkout/**`；**提案通过前不写 `packages/core`**，`packages/core/src/order-state/**` 仅在 Codex 明示文件清单与评审人后才可按 C-01 例外写入 | 不碰 `apps/web` 页面 UI、`apps/admin/**`、`packages/db`、`packages/core`（除非 C-01 例外获批）；需要契约/表变更时提 Issue 给 W2/Codex |
| **W4 运营后台** | 登录与 RBAC、商品、订单、优惠券、库存看板、图片上传 | `apps/admin/**`（含 `apps/admin/src/**`） | 不碰 `apps/web/**`、`packages/core`、`packages/db`、`packages/integrations`；只读复用 `packages/ui` 与 W2/W3 导出的服务；缺口见 C-03 |
| **W5 质量·SEO·合规** | SEO、法务页、性能、安全、测试、CI、监控 | `apps/web/src/app/sitemap.ts`、`robots.ts`、`apps/web/src/lib/seo/**`、`apps/web/src/app/[locale]/(legal)/**`、`tests/**`、`.github/workflows/**`、`docs/runbook.md` | 不碰业务页面组件、`packages/core`、`packages/db`、`packages/integrations`；需要业务页/消息改动时提 Issue 给 W1/W2；`/health` 与法务文案见 C-02 |

**协作与冲突规则**
- 同一文件只能有一个写入者；`api/webhooks/**` 与 `api/checkout/**` 只归 W3。若两窗口必须改同一文件，先由 Codex 在 Issue 指定归属并拆成两笔 PR，禁止各自覆盖。
- **API 归属解释（落实 P0-2/C-01 提案）**：`apps/web/src/app/api/checkout/**` 与 `apps/web/src/app/api/webhooks/**` 只归 W3；W2 的 `apps/web/src/app/api/**` 明确排除这两个子树，仅写其余路由（目录/购物车/优惠码/报价/后台调用的服务端 API 契约等由 W2 实际拥有）。`apps/admin/**` 内的后台 Route Handlers 与 Auth.js 路由归 W4，不占 W2 的 `apps/web` API 范围。争议目录在 Codex 裁决前不得由任何窗口先写。
- **`packages/core/**` 默认由 W2 独占（含 `packages/core/src/order-state/**`）**：W3 的订单状态编排只放在 `packages/integrations/**` 与 `apps/web/src/app/api/{checkout,webhooks}/**`，通过 core 导出类型/服务与接口协作；所谓「共享 order-state」只有 Codex 在 Issue/CODEOWNERS 明示例外文件清单与评审人后才生效，批准前 W3 不写 `packages/core` 任何文件（详见 C-01）。
- 建议的分支、PR 规则沿用 PLAN：`wb/w<N>/<任务号>-<slug>` → PR 指向 `main`；单 PR ≤ 400 行有效改动；不得直接 push `main`、不得自合、不得跳过 CI、不得删除已有文件；新依赖说明理由和许可证。Muse 复核后 Codex 终审 Squash merge。
- 每窗口本地验证：`pnpm lint && pnpm typecheck && pnpm test && pnpm build`；PR 提供任务号、改了什么、如何验证、证据、影响面、回滚方式。
- 禁止修改 `config.json`、`.env*`（除 `.env.example`）、任何密钥/凭据文件；禁止把真实密钥、token、客户数据写入代码、测试、日志、提交信息。

**跨窗口交接面（建议先写进各 Issue 的依赖）**

| 提供方 | 消费方 | 必须先稳定的内容 |
|---|---|---|
| W2 | W1 | 商品/购物车/优惠券 DTO、错误码、报价结构（含 USD 结算金额与展示汇率换算 DTO）、分页与缓存约定 |
| W2 | W3 | 订单/支付/退款/库存实体与状态服务、金额不可变快照、运费税费配置读取与版本、请求幂等存储、对账异常模型、事务边界 |
| W3 | W2/W4 | Stripe Webhook 规范事件 DTO 与映射、退款同步、Resend 发信 outbox 适配、R2 上传适配、运费税费求值适配（结果交 W2 服务冻结/落库） |
| W2/W3 | W4 | 后台查询/写服务接口、RBAC 所需管理员仓库、审计日志入口、库存调整与看板聚合 |
| W1 | W5 | 可测的 data-testid/路由、metadata 接入点、法务页消息键与页面骨架 |
| W5 | 全体 | CI 门禁、E2E 夹具约定、安全扫描结果、可观测性接入方式 |

## 5. `packages/core` 类型与 API 契约清单（T005 输入）

> 以下是 T005 的最低交付清单与建议值，**尚未冻结**；类型名、字段名与路由路径可由 T005 在 Codex 评审时调整，但不得删减语义。所有客户端输入先过 zod，服务端再次校验；TypeScript 类型从 schema 推导，禁用 `any`。

### 5.1 通用约定

```ts
export type CurrencyCode = "USD" | "EUR" | "GBP";
export type SettlementCurrency = "USD";
export type ExchangeQuoteCurrency = Exclude<CurrencyCode, "USD">;
export type Locale = "en" | "de" | "fr" | "es";

export type SettlementMoney = { amountMinor: number; currency: SettlementCurrency };
export type DisplayMoney = {
  amountMinor: number;
  currency: CurrencyCode;
  displayOnly: true;
  sourceAmountMinor: number;
  sourceCurrency: "USD";
  rateVersion: string;
};
/** 领域契约中的 Money 一律是 USD 结算金额；展示换算结果必须用 DisplayMoney */
export type Money = SettlementMoney;

export type ApiSuccess<T> = { data: T };
export type ApiError = {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
    fieldErrors?: Record<string, string[]>;
    retryable?: boolean;
  };
};
export type Paginated<T> = { items: T[]; page: number; pageSize: number; total: number };
```

- **金额**：`amountMinor` 为非负安全整数，币种用 ISO 4217 大写；所有价格/折扣/运费/税/总额内部以最小货币单位计算，禁止浮点；百分比入参用整数（建议 basis points），舍入规则只能由 core 的单一函数实现并单测。API 不改写为字符串浮点。
- **时间**：存 UTC（DB `timestamptz`），API 用 ISO-8601 UTC 字符串；过期判断只在服务端。
- **ID**：对外是不透明字符串（建议 UUIDv7；最终由 T005 定），不要向客户端暴露自增主键；订单号可与内部 ID 分离，但仅凭订单号不能读 PII。
- **枚举**：机器可读值稳定、英文 snake/lowercase；展示文案由 W1 按错误码/枚举映射本地化，API 返回默认英文安全文案。
- **隐私**：`OrderAddress`、邮箱、电话仅出现在必要服务端 DTO；列表/日志/分析/错误上报去标识化；支付 DTO 不返回卡数据或完整 provider payload。
- **结算币种不变量**：`Money`/Order/Payment/Refund/Checkout 金额只能为 `currency: "USD"`（zod literal，DB CHECK 同步约束）；`EUR/GBP` 只允许出现在 `DisplayMoney`/展示汇率表，不得传给结账或任何资金写入。展示换算、汇率表契约与舍入见 §5.6.2。
- **请求边界**：JSON UTF-8；未知字段拒绝或显式忽略（T005 统一）；写请求拒绝客户端提供的 `price`、`discount`、`total`、`tax`、`shipping`、`paid`、`currency` 等权威字段；必须带鉴权/CSRF 防护（后台）或安全 cart token（前台）；可疑高频请求有 rate limit；有副作用的写端点必须遵守 §5.6.3 的 `Idempotency-Key` 契约。
- **一致性**：订单创建后是不可变快照（包括每个金额字段、运费/税费规则版本与税务计算引用），购物车后续变化、配置改版、Webhook 或重试都不能回写；任何金额/库存变化必须重新报价或返回 `PRICE_CHANGED`；收到与快照不一致的外部支付事实只能进对账异常，不能修改快照。

### 5.2 领域类型清单

| 领域 | 类型/聚合（建议） | 最低字段与不变量 |
|---|---|---|
| 目录 | `Category`、`Product`、`ProductVariant`、`ProductImage`、`DisplayPrice` | Product：id、slug（唯一）、title、description、categoryId、status（`draft/active/archived`）、SEO 辅助字段、时间戳；Variant：id、productId、sku（唯一）、名称/规格、价格 `Money`（USD）、库存只读摘要、上下架、可选 `DisplayMoney` 视图；Image：id、productId、R2 key/展示 URL、alt、排序。前台只可见 active 且可购买的变体；订单快照不因商品改价/下架而变化 |
| 购物车 | `Cart`、`CartItem`、`CartQuote` | Cart 由不可猜测 token/cookie 定位；CartItem 至少 variantId、quantity；CartQuote：行项目（当前单价、数量、小计）、subtotal、discountTotal、shippingTotal、taxTotal、grandTotal、currency（USD）、运费/免邮阈值进度、过期提示；可附各金额的 `DisplayMoney` 视图，但仅作展示。所有返回金额实时服务端重算，不持久信任客户端金额 |
| 优惠券 | `Coupon`、`CouponRule`、`CouponRedemption` | code（规范化后唯一）、类型 `fixed / percentage / free_shipping`、面值/百分比、`minSubtotalMinor`、有效期、总使用次数上限、已用/预占计数、启用状态；T005 明确每单可用张数、叠加规则、最高折扣、舍入、占用/释放/核销；任何校验与核销必须在事务内 |
| 计价/运费/税费配置 | `PriceQuote`、`ShippingOption`、`TaxQuote`、`PricingConfig`, `PricingRuleVersion`、`ShippingZone`、`ShippingRule`、`FreeShippingThreshold`、`TaxSettings`、`TaxRateRule` | `subtotal + shipping + tax - discount = total`；折扣不得使应付为负；所有金额 USD `Money`，费率用 basis points 整数；`taxMode` 仅有 `manual`/`stripe_tax`，每环境每版本只启用一种权威模式；`ShippingZone`（国家/州/邮编前缀等匹配）、`ShippingRule`（固定运费/区域费/免邮阈值）、`TaxRateRule`（州/区域税率、对商品与运费的应税口径）均带 `version`、生效区间、启停、审计；被报价/订单快照引用的版本不得原地改或物理删；`TaxQuote` 必含 `taxMode`、`taxBaseMinor`、`taxAmountMinor`、`taxRuleId`/`taxRateBp` 或 Stripe `taxCalculationRef`、`configVersion`；报价带唯一版本/时间戳；详细字段与窗口归属见 §5.6.1 |
| 库存 | `InventoryItem`、`InventoryReservation`、`InventoryMovement` | 每 SKU 唯一；`available = onHand - reserved`，任何时刻不为负；建议在创建待支付订单时 `reserve`、支付成功 `commit`、超时/取消 `release`；所有变更原子化并可审计，后台改库存不得低于已预占；超卖时返回 `INSUFFICIENT_STOCK`（语义待 C-05） |
| 订单 | `Order`、`OrderItem`、`OrderAddress`、`OrderPriceSnapshot`、`OrderEvent`（或审计） | id、orderNumber（展示）、状态、联系邮箱、收货地址（按需最少字段）、`currency: "USD"`、商品/折扣分摊/运费/税/总额均为创建 Session 前冻结的不可变快照、`pricingConfigVersion`、`shippingRuleId`/`shippingZoneId`、`taxMode`、`taxRuleId`/`taxCalculationRef`、payment/refund 摘要、`createdAt/paidAt/shippedAt/expiresAt`；OrderItem 快照 variantId/SKU/标题/规格/单价/数量/小计，不能 join 当前商品价。原始金额列、行项目金额、OrderPriceSnapshot 一经写入不得被 Webhook、重试、管理员或配置改版更新；状态迁移见 5.3 |
| 支付 | `Payment`、`PaymentAttempt`、`WebhookEvent` | 内部订单 id、provider（`stripe/paypal`）、`providerPaymentId`（即 §2.4 的 `providerObjectId`；Stripe 用 PaymentIntent id 等跨事件稳定的支付标识）、`providerCheckoutSessionId`、`providerChargeId`（退款事件关联）、金额与 `currency: "USD"`、状态（建议 `pending/paid/failed/partially_refunded/refunded`）、尝试时间、失败原因安全摘要；`(provider, providerPaymentId)` 唯一，另设订单维度约束保证每单至多一条成功支付；WebhookEvent：provider、eventId、type（§2.4 的 4 类白名单）、receivedAt、processedAt、processingStatus、payload digest、去重/重试/失败安全摘要，**`(provider, eventId)` 复合唯一**；原始敏感 payload 不落普通日志，持久化按最小化策略 |
| 多币种展示 | `ExchangeRate`、`DisplayMoney`、`DisplayPrice` | `ExchangeRate`：baseCurrency 固定 `USD`、quoteCurrency `EUR/GBP`、`rate` 为 1 USD 兑目标币的正数十进制字符串（禁止二进制浮点）、source、effectiveFrom/effectiveTo、version、enabled、updatedBy/at；仅 W2 配置维护、服务端读取，W1 不硬编码；`DisplayMoney` 只由服务端按选定汇率版本换算并标注 `displayOnly: true`，不进入订单/支付/退款快照。详细不变量见 §5.6.2 |
| 退款 | `Refund`、`RefundItem`（可选） | id、orderId、paymentId、providerRefundId、amount `Money`（USD，不得超可退金额）、状态（`pending/succeeded/failed/canceled` 的安全映射）、原因、时间戳；`(provider, providerRefundId)` 唯一；与支付/订单累计退款一致；不接受非 USD 或客户端自报退款额；是否支持部分退款、后台是否能发起见 C-06 |
| 履约 | `Shipment` | orderId、承运商、运单号、发货时间、操作人；与 `Order.status=shipped` 同事务；发货后才发 shipped 邮件；不在 MVP 做实时轨迹 |
| 后台与鉴权 | `AdminUser`、`Role`、`AdminSession`（如用 DB session）、`AuditLog` | AdminUser：id、email/登录名（唯一）、密码哈希（不可返回客户端）、角色 `read_only/operator/admin`、enabled、时间戳；AuditLog：actorId、action、entityType、entityId、before/after 安全摘要、requestId、createdAt。无默认密码、无明文/可逆密码、无 token 入日志 |
| 通知 | `EmailOutbox`（建议新增）、`NotificationLog` | 目的模板 `order_confirmation / shipped / refund`、收件人去标识化或引用 order、dedupeKey 唯一、状态与重试次数、providerMessageId、最后错误安全摘要；与业务事务解耦，保证 Webhook 重放不重复发信；T103 需确认是否纳入该表 |
| 幂等 | `IdempotencyRecord`（建议表 `idempotency_keys`） | scopeType、scopeId、method、normalizedRoute、key 复合唯一；requestHash、status、responseStatus、responseBody 安全快照或 resourceId、lockedAt/expiresAt；义务与重放/冲突语义见 §5.6.3 |
| 对账异常 | `PaymentReconciliationCase`、`ReconciliationEvent`（或审计） | id、orderId（可空）、provider、providerEventId、providerPaymentId、mismatchType（`amount_mismatch/currency_mismatch/order_mismatch/late_payment/duplicate_payment/unmatched` 等）、expected 快照摘要（金额/币种/订单/状态）、actual 外部事实、status（`open/reviewing/resolved`）、resolution 摘要、createdAt/resolvedAt；只追加/受控流转，不驱动订单金额修改；用于告警与人工对账/退款，去重见 §5.6.4 |

### 5.3 订单/支付/退款状态机（建议，T005 冻结）

订单状态建议为单一 `Order.status`（`pending_payment | paid | shipped | cancelled | refunded`），支付尝试与退款累计另设字段/实体，避免一个枚举混合所有维度。初始值：

| 当前 | 事件 | 下一状态/结果 | 必须同时发生的副作用 |
|---|---|---|---|
| `pending_payment` | 验签支付成功，金额/币种（USD）/order_id/支付对象与冻结快照等值，且订单仍可支付、该支付首次业务入账 | `paid` | 记录 Payment paid；提交库存预留；核销优惠券额度；写确认邮件 outbox；同一 `event.id` 重放或同支付驱动的后续不同 `event.id` 只记录审计 no-op，不再产生任何副作用 |
| `pending_payment` / `cancelled` / 未知订单 | 支付成功事件但金额/币种/order_id/支付对象与快照不一致，或迟到支付/重复支付/无法匹配 | **不置 `paid`**；订单原状态不变 | 记录外部支付事实与 `PaymentReconciliationCase`（不一致类型、期望 vs 实际）、告警；**不提交库存、不核销优惠券、不发确认/发货邮件、不改写订单金额税额总额与快照**；人工对账后退款/补偿；已取消/已过期晚到支付按 C-05 处理 |
| `pending_payment` | 支付失败事件（`payment_intent.payment_failed`） | 保持 `pending_payment` | 按支付事实幂等记录失败支付尝试；用户可在有效期内重试，不发送确认/发货邮件；不释放预留（直到超时/取消） |
| `pending_payment` | 会话过期事件（`checkout.session.expired`）、超时（建议 30 分钟）或明确取消 | `cancelled` | 幂等释放库存与优惠券占用；关闭未完成支付会话；不发货、不发确认邮件；重复过期/迟到事件 no-op 或按异常处理 |
| `paid` | Admin 登记发货 | `shipped` | 写入 Shipment、操作审计、发货邮件 outbox；非运营/管理员 403 |
| `paid` / `shipped` | 成功退款（按 `providerRefundId` 幂等），累计 USD 退款 < 实付 | 保持原状态，支付标记 `partially_refunded` | 记录 Refund、累计退款额（USD）、写退款邮件/异常策略；不自动回滚支付状态；同一退款重复事件 no-op |
| `paid` / `shipped` | 成功退款，累计 USD 退款 = 实付 | `refunded` | 记录 Refund、支付标记 `refunded`、写退款邮件 outbox；是否自动回补库存由 C-06 定 |
| `paid` / `shipped` / 其他 | 退款事件无法匹配支付、币种非 USD、累计退款超过实付或外部金额与已记录不一致 | 不改已确认状态 | 不追加不可信退款金额/不改写已冻结支付金额；记录并进入 `PaymentReconciliationCase` 对账异常与告警，人工处理 |
| 任意终态 | 重复/乱序事件或非法回退 | 不改已确认状态 | 事件表与支付事实幂等 no-op/审计；异常进入对账告警；绝不把 `paid` 回退为 `pending_payment`，也不凭成功页置 `paid`，更不按事件金额改写已冻结的订单金额 |

补充边界（交给 T005/W3 写测试）：已取消订单收到迟到支付成功时，不得静默丢弃或凭空恢复库存；记录支付事实、进入异常对账/人工退款流程并告警，具体补偿由 Codex 在 C-05 确认。超时清理、支付确认与库存提交必须用条件更新/唯一约束竞争，只有一个能成功。

### 5.4 API 契约清单（T005 定义 schema，各窗口在自己范围内实现路由）

> **归属总则（P0-2）**：所有业务端点的 request/response zod schema、稳定错误码与状态码映射由 **W2/T005 统一定义在 `packages/core/**` 公共契约导出**；W1/W3/W4 只消费，不得在路由里另写一套或放宽字段。路由实现按窗口归属：「契约定义」与「路由写入目录」是两件事，T005 不写 W3/W4/W5 的路由、测试或 fixtures 目录。表中后台路径 `/api/admin/**` 与 Auth.js 路由均位于 `apps/admin/**`，不在 `apps/web`。

| 分组 | 方法/路径（建议） | 契约 schema 归属（W2/T005） | 路由实现窗口与位置（建议） | 契约要点 |
|---|---|---|---|---|
| 健康 | `GET /health` | 非业务最小 schema，由 W5 与 Codex 定（不入 core 业务契约） | W5，建议 `apps/web/src/app/health/route.ts`（路径待 C-02 授权） | 快速返回 200 与最小状态 JSON；不返回版本细节/环境变量/堆栈；T005 不写该文件 |
| 目录 | `GET /api/products`、`GET /api/products/[slug]`、`GET /api/categories` | `packages/core` 目录 schemas | W2，`apps/web/src/app/api/products/**`、`categories/**` | 仅上架商品；`q`、category、排序、分页白名单；稳定排序；返回 USD `Money`、可选 `DisplayMoney`、可售库存；不返回成本/内部字段 |
| 购物车 | `GET /api/cart`、`POST /api/cart/items`、`PATCH /api/cart/items/[variantId]`、`DELETE /api/cart/items/[variantId]` | `packages/core` 购物车 schemas | W2，`apps/web/src/app/api/cart/**` | cart token 经 HttpOnly/SameSite 安全 cookie 或等价机制；写入只接受 variantId、quantity；返回完整重算 USD CartQuote/行（可附展示视图）；非法 qty、下架、库存不足给稳定错误码 |
| 优惠码 | `POST /api/cart/coupon`、`DELETE /api/cart/coupon` | `packages/core` 优惠券 schemas | W2，`apps/web/src/app/api/cart/coupon/**` | 只接受 code；返回重算报价与折扣明细；不存在/过期/门槛/上限/不适用分别有错误码；不暴露其他用户使用情况 |
| 报价 | `POST /api/cart/quote` | `packages/core` 计价/运费/税费/展示 schemas | W2，`apps/web/src/app/api/cart/quote/**` | 可选输入目的地/配送选择；core 按 §5.6.1 读取配置，`manual` 直接用 core 纯规则求值，`stripe_tax` 经 `TaxEstimateProvider` port 调用 W3 外部税适配器预估值后由 core 复核，返回不可由前端改写的 USD PriceQuote（含税模式/配置版本）；Checkout 前必须能重放/重算；纯展示换算由服务端注入汇率；T005 定义 port/校验/舍入，W3/T303 实现外部税适配器，不复制 core 规则 |
| 结账 | `POST /api/checkout/session` | `packages/core` checkout session 请求/响应 schema（W2） | **W3**，`apps/web/src/app/api/checkout/session/route.ts` | 鉴权：cart token；必填 `Idempotency-Key`（§5.6.3）；输入仅联系邮箱、地址、配送选择等必要数据；**创建 Session 前由 core 冻结 USD 金额与规则版本**（`stripe_tax` 预估已在服务端取得并复核），随后按冻结快照创建 Stripe Session，返回 `{orderId, checkoutUrl, expiresAt}`；价格变化/库存不足/非 USD 用稳定错误码拒绝；不接受任何金额、币种或税率字段；Stripe 调用失败不改写已冻结快照 |
| 结账结果 | `GET /api/checkout/result`（建议最终路径；不再保留 W3/W2 双归属） | `packages/core` checkout result schema（W2） | **W3**，`apps/web/src/app/api/checkout/result/route.ts`，只读 | 成功页只读状态/订单号；必须用不可猜测 guest token 或签名 cookie 限制，不能凭可枚举 id 读邮箱/地址；返回最小字段；支付状态只由 Webhook 驱动；游客授权细节、状态枚举与 envelope 在 C-09 冻结 |
| 支付回调 | `POST /api/webhooks/stripe` | 规范事件 DTO/错误码由 `packages/core`（W2）；Stripe 原始 payload 的解析 schema 属 W3 `packages/integrations`，映射到 core DTO | **W3**，`apps/web/src/app/api/webhooks/stripe/route.ts` | 仅 W3；校验原始 body 签名，验签失败 400；`(provider,eventId)` 事件去重 + 跨事件同支付去重（§5.6.4）；4 类事件精确清单见 §2.4（支付成功/支付失败/会话过期/退款结果）；仅等值校验快照，差异阻断履约进对账异常，绝不改写订单金额；未知/重复安全处理；失败可重试；响应符合 Stripe 超时要求 |
| 后台认证 | Auth.js 路由（如 `/api/auth/[...nextauth]`，具体文件由 Auth.js 约定）+ `GET /api/admin/me` | `/api/admin/me` 的业务响应 schema 在 `packages/core`（W2）；Auth.js 框架协议由 W4 按其约定实现 | W4，`apps/admin/src/app/api/auth/**`、`apps/admin/src/app/api/admin/me/route.ts` | Credentials 登录/登出、会话读取；未登录 401/跳转；登录限流；cookie HttpOnly/Secure/SameSite，域名/安全属性由 C-11 定；不返回密码哈希；Auth.js 版本与 session 策略待 C-07 |
| 后台商品 | `GET/POST /api/admin/products`、`GET/PATCH/DELETE`（建议归档而非物理删）`/api/admin/products/[id]` | `packages/core` 后台商品 schemas | W4，`apps/admin/src/app/api/admin/products/**`（调用 W2 服务） | RBAC：写操作 operator/admin；校验 slug/SKU/价格/USD/状态；变更审计；上下架影响前台可见性；不物理删除有订单引用的商品；DTO 与 core schema 一致 |
| 后台商品图片 | `POST /api/admin/uploads/presign` 或服务端上传入口 | `packages/core` 上传请求/授权 DTO | W4，`apps/admin/src/app/api/admin/uploads/**`（消费 W3 R2 适配器） | 仅 operator/admin；限制 mime/大小/key 前缀；短期签名；文件名校验；不把 R2 secret 下发浏览器；与商品保存失败时清理策略明确 |
| 后台库存 | `GET /api/admin/inventory`、`PATCH /api/admin/inventory/[variantId]` | `packages/core` 库存 schemas | W4，`apps/admin/src/app/api/admin/inventory/**`（调用 W2 服务） | 修改 onHand/低库存阈值；不得小于 reserved；记录调整原因/审计；返回值与前台库存一致 |
| 后台订单 | `GET /api/admin/orders`、`GET /api/admin/orders/[id]`、`POST /api/admin/orders/[id]/ship`、`POST /api/admin/orders/[id]/notes`、退款标记/对账异常查询入口 | `packages/core` 订单/发货/备注/对账 schemas | W4，`apps/admin/src/app/api/admin/orders/**`、`reconciliation/**`（调用 W2/W3 服务） | 分页筛选；只读角色可看不可写；发货写 Shipment+状态+outbox；备注/退款标记/对账处置写审计；退款实际资金调用 Stripe 待 C-06；返回订单 PII 仅后台已授权会话；**后台不能改写已冻结的订单金额/税额/总额** |
| 后台优惠券 | `GET/POST /api/admin/coupons`、`PATCH /api/admin/coupons/[id]`、停用入口 | `packages/core` 优惠券 schemas | W4，`apps/admin/src/app/api/admin/coupons/**`（调用 W2 服务） | CRUD/上下线、有效期/上限校验；写操作审计；已有订单的优惠快照不因编辑/停用改变；不物理删除已核销券 |
| 后台运费配置 | `GET/POST/PATCH /api/admin/shipping/zones`、`.../zones/[id]`、`.../rules`、`.../rules/[id]` | `packages/core` 运费配置 schemas（§5.6.1） | W4，`apps/admin/src/app/api/admin/shipping/**`（调用 W2 配置用例） | 仅运营/管理员；维护区域模板、固定运费/免邮阈值、生效区间与启停；金额 USD 最小单位整数；版本化+审计；被快照引用的版本不原地改/不物理删；changes take effect only for future quotes |
| 后台税费配置 | `GET/PATCH /api/admin/tax/settings`、`GET/POST/PATCH /api/admin/tax/rates`、`.../rates/[id]` | `packages/core` 税费配置 schemas（§5.6.1） | W4，`apps/admin/src/app/api/admin/tax/**`（调用 W2 配置用例） | 仅运营/管理员；每环境单一 `taxMode`；`manual` 税率表按区域与税率 basis points、税基口径校验；版本化+审计；`stripe_tax` 模式下 manual 税率不生效；禁止双算 |
| 后台汇率配置 | `GET/POST/PATCH /api/admin/exchange-rates`、`.../exchange-rates/[id]` | `packages/core` 汇率 schemas（§5.6.2） | W4，`apps/admin/src/app/api/admin/exchange-rates/**`（调用 W2 服务） | 仅管理员/授权角色；base 固定 USD、quote 仅 EUR/GBP；正数十进制字符串与生效时间校验；新增/停用版本而非篡改历史；审计；前台只读消费展示 |
| 后台看板 | `GET /api/admin/dashboard` | `packages/core` 看板聚合 DTO | W4，`apps/admin/src/app/api/admin/dashboard/route.ts`（聚合由 W2 提供） | 今日订单数/销售额（按已支付口径、USD）、低库存列表、阈值可配；金额统计只读且明确时区/口径；不暴露全量客户 PII |

> **实现与测试边界**：路径前缀是否加版本（如 `/api/v1`）由 T005/T101 统一，但对外契约与错误码必须唯一且可测试。W2/T005 为全部业务请求/响应提供 zod schema、状态码映射与 co-locate 在 `packages/core` 内的示例 fixtures，并仅对 W2 自有路由写契约测试；W3 为 `api/checkout/**`、`api/webhooks/**` 与 `packages/integrations/**` 写实现测试/适配器映射测试；W4 为 `apps/admin/**` 写后台路由/权限测试；W5 在 `tests/**` 写跨窗口契约与 E2E。MVP 不使用 Server Actions 承载业务写；后台接口不是「Route Handler 或 Server Action 待 T005 定」，而是统一 Route Handler + core 服务。

### 5.5 统一错误码清单（建议，T005 冻结）

错误码为稳定机器标识，前端按码显示本地化文案；不要把数据库/Provider 原始错误或堆栈返回客户端。

| HTTP | 错误码示例 | 场景 |
|---|---|---|
| 400 | `BAD_REQUEST`、`IDEMPOTENCY_KEY_INVALID`、`WEBHOOK_SIGNATURE_INVALID` | 非合法 JSON/参数形状错误、写请求缺少或格式非法的 `Idempotency-Key`、Stripe 验签失败 |
| 422 | `VALIDATION_ERROR` | zod 字段校验失败；返回安全 `fieldErrors` |
| 401 | `UNAUTHENTICATED`、`AUTH_INVALID_CREDENTIALS` | 未登录；管理员登录失败（不区分账号是否存在） |
| 403 | `FORBIDDEN`、`ACCOUNT_DISABLED` | 角色越权/对象无权限；管理员被禁用 |
| 404 | `NOT_FOUND`、`VARIANT_NOT_FOUND`、`COUPON_NOT_FOUND`、`CART_ITEM_NOT_FOUND` | 资源不存在或不应对当前用户可见 |
| 409 | `INSUFFICIENT_STOCK`、`COUPON_USAGE_LIMIT_REACHED`、`IDEMPOTENCY_CONFLICT`、`IDEMPOTENCY_IN_PROGRESS`（`retryable: true`）、`ORDER_STATE_CONFLICT` | 并发竞争、额度用尽、同 key 不同请求哈希、同 key 原请求仍在处理（不得重复执行）、非法状态迁移 |
| 422/409 | `PRODUCT_UNAVAILABLE`、`COUPON_INVALID`、`COUPON_EXPIRED`、`COUPON_MIN_SUBTOTAL_NOT_MET`、`COUPON_NOT_APPLICABLE`、`CURRENCY_UNSUPPORTED`、`SHIPPING_UNAVAILABLE`、`TAX_CONFIG_UNAVAILABLE`、`PRICE_CHANGED`、`ORDER_NOT_PAYABLE`、`ORDER_EXPIRED` | 可售/优惠/报价/结账领域拒绝；`CURRENCY_UNSUPPORTED` 覆盖非 USD 结账/自报币种与非支持的展示币种；无可用运费/税费配置不得静默按 0 处理；具体 HTTP 由 T005 固定，不在实现中各写一套 |
| 429 | `RATE_LIMITED` | 登录、结账、优惠码等高频入口 |
| 5xx | `CHECKOUT_SESSION_FAILED`、`PAYMENT_PROVIDER_UNAVAILABLE`、`INTERNAL_ERROR` | Provider 失败/超时与未知异常；返回 `retryable`，记录 requestId，不泄漏内部信息 |

### 5.6 关键专项契约（T005 必须落成类型/zod/表约束/测试）

#### 5.6.1 运费、税费配置与冻结契约

**职责分界**：W2/T005 在 `packages/core/**` 定义配置/报价/快照类型与 zod、配置校验、确定性运费/手动税纯规则求值与单一舍入函数、冻结与等价校验用例、`TaxEstimateProvider` 外部税估算 port 及稳定错误码，在 `packages/db/**` 建表/迁移/种子与仓库；W4 在 `apps/admin/**` 提供页面与 Route Handlers 调用 W2 配置服务；W3 在 `packages/integrations/**` 实现 Stripe Tax 外部税估算适配器（实现 W2/core 的 port，读取地址/配送与 core 固定的商品/折扣/运费基数），并在 `apps/web/src/app/api/checkout/**`、`webhooks/**` 接入调用 core 校验/冻结；W2 的报价路由（`apps/web/src/app/api/cart/quote`）调用 core 用例，`manual` 使用 core 纯规则，`stripe_tax` 经 port 消费 W3 外部税适配器，不复制税率/运费逻辑或舍入函数。

| 配置对象/表（建议名） | 关键字段 | 约束与默认口径 |
|---|---|---|
| `shipping_zones` / `ShippingZone` | id、name、countries[]（ISO-3166 alpha-2）、subdivisions[]/postalPrefixes[]（可选）、priority、enabled、version、effectiveFrom/To、updatedBy/at | 区域匹配唯一命中，冲突按显式 priority/tie-break；无匹配返回 `SHIPPING_UNAVAILABLE`（不静默 0 运费）；被引用版本不可原地改或物理删 |
| `shipping_rules` / `ShippingRule` | id、zoneId、code/name、fixedRateMinor（非负整数 USD）、freeShippingThresholdMinor（可空，非负整数 USD）、enabled、version、effectiveFrom/To、audit | 金额只用 USD 最小单位；免邮阈值口径由 T005 固定并测试（建议按折扣后商品小计、不含运费与税，达到阈值则该规则运费为 0）；规则调整只影响新报价 |
| `tax_settings` / `TaxSettings` | id、mode：`manual` 或 `stripe_tax`、enabled、version、effectiveFrom、updatedBy/at | 每个有效版本/环境只启用一种模式；模式切换只影响新报价/新快照，不改变已有订单；`manual` 与其税率表生效时 `stripe_tax` 不参与计算，反之亦然 |
| `tax_rate_rules` / `TaxRateRule` | id、country/state（及可选 postalPrefixes）、rateBp（整数 basis points，0–10000，表示 0–100%）、appliesToGoods、appliesToShipping、enabled、version、effectiveFrom/To | 单一权威税率匹配；无匹配返回 `TAX_CONFIG_UNAVAILABLE`，显式 0 税必须由 0 税率配置表达；美国州/地方合并税率可先按单一 rateBp 配置，复杂税域归 M6 |
| `pricing_config_versions` / `PricingConfigVersion` | id、version（单调递增或内容摘要）、引用配置版本集合、createdAt/By | PriceQuote、Checkout 请求与 Order 快照记录所用 `configVersion`、zone/rule/settings 的 id+version；读取配置后必须在同一报价/冻结用例内使用同一版本集合，避免并发改价造成半新半旧 |

**计价与冻结不变量（全部由 core 单一实现与校验）**
- 公式恒为 `subtotal + shipping + tax - discount = total`，且 `total >= 0`、`subtotal >= 0`、`shipping >= 0`、`tax >= 0`、`0 <= discount <= subtotal + shipping + tax`（折扣具体适用对象由 T005/C-06 固定）；所有金额 USD 整数最小单位；税率/折扣率 basis points；舍入只调用 core 单一函数并覆盖边界单测。
- 税基口径：先按 core 规则将优惠分摊/应用（商品折扣降低商品应税基数），`appliesToShipping` 决定运费是否进入税基；`manual` 模式由 core 纯规则计算，税额 = `round(taxBaseMinor × rateBp / 10000)`，舍入只调用 core 单一函数；`stripe_tax` 模式必须由服务端按同一商品/折扣/运费口径取得预估税额后冻结，禁止手工税与 Stripe Tax 同时计入。
- **`stripe_tax` 的权威时点**：在创建待支付订单与 Stripe Checkout Session **之前**，服务端用已收集地址与配送选择经 integrations 的 Stripe Tax 适配器取得 Calculation/预估；校验币种为 USD、结果字段合法、与 core 固定的商品/折扣/运费基数一致后，由 core 写入 `taxAmountMinor`、`taxBaseMinor`、`taxCalculationRef`、`configVersion` 并冻结 OrderPriceSnapshot。随后只能用该冻结金额创建 Session（固定金额/行项目，不启用会在结账中按地址改价回写订单的动态税配置）；如果 Stripe 返回金额变化或无法按冻结金额创建会话，返回 `PRICE_CHANGED`/错误并保持旧快照不可变，下一次报价/重试使用新的幂等请求与新快照，绝不把变化额写回既有订单。
- `manual` 模式同样在创建 Session 前由 core 完成并冻结税额/总额；Webhook 对所有模式都只做等值校验，不重新计税、不补全/改写税额或总额；税额/总额或币种与快照不等时阻断履约并写 `PaymentReconciliationCase`。
- 配置管理 API 建议路径见 §5.4「后台运费配置/后台税费配置/后台汇率配置」；W2/T005 交付这些配置的 zod schema、Admin 用例服务契约及 DB 迁移/种子，W4 交付后台页面/路由；价格/规则版本变更必须有 `AuditLog`。

#### 5.6.2 多币种、汇率表与 USD 结算不变量

- **唯一结算币种**：`SettlementCurrency = "USD"`。Order、OrderItem、OrderPriceSnapshot、Payment、Refund、PriceQuote（报价的可支付字段）、Stripe Checkout Session 的 `currency` 恒为 `"usd"` / `"USD"`；`Money` 即 `SettlementMoney`。`CurrencyCode` 保留 `USD/EUR/GBP` 仅用于展示层 `DisplayMoney`、汇率表 quote 货币与输入校验错误语义。任何 `POST /api/checkout/session` 请求中的 `currency`/展示币种/以其他币种计的金额一律不进入权威计价；非 USD 结算意图返回 `CURRENCY_UNSUPPORTED`，不得降级为「按展示币种直接收款」。
- **不变量落库与测试**：Order/Payment/Refund 的金额列与 currency 列不可为其他值（zod literal + DB CHECK，如 `CHECK (currency = 'USD')`）；Checkout 快照同样固化；Stripe Session/支付/退款参数映射必须显式断言 USD；后台看板统计亦为 USD。若 Webhook 返回的币种不是 USD（或金额与快照不等），不是「补汇差」，而是进入 `PaymentReconciliationCase(currency_mismatch/amount_mismatch)` 并按 §5.3 阻断履约。
- **汇率配置（W2）**：`ExchangeRate` 字段见 §5.2 多币种行，表 `exchange_rates` 由 W2 拥有；来源 `source` 必须可审计（MVP 可 Admin 手工录入或 W2 从配置文件导入种子，不强制接入实时行情 API，也不新增付费服务）；同一时刻每个 `(base=USD, quoteCurrency)` 至多一条生效汇率。生效选择由 core 单一函数决定：`enabled && effectiveFrom <= now && (effectiveTo IS NULL || effectiveTo > now)`，多条时取最新 `effectiveFrom`（并列按 version tie-break）；无生效汇率时展示层回退为 USD 原价，不阻断购物/结账。修改汇率新增版本/停用旧版本，不篡改历史版本；更新后只影响新响应，已渲染页面/已冻结订单不因汇率变化改变 USD 金额。
- **换算与舍入（仅展示）**：core 提供唯一 `convertForDisplay(amountMinorUsd, rate, targetCurrency): DisplayMoney`；`rate` 为 1 USD 兑目标币的正数十进制定点字符串（不含浮点误差，精度/最大绝对值由 T005 固定），用十进制/BigInt 整数运算，再按目标币最小单位做一次舍入（规则选用 half-up 或 half-even 由 T005 固定并测试）；禁止用 JS 二进制浮点直接算展示金额。同一响应内所有 `DisplayMoney` 使用同一个 `rateVersion`，并包含 `sourceAmountMinor`/`sourceCurrency: "USD"`/`displayOnly: true`；展示行/合计各金额独立换算可能存在 1 个最小单位舍入差，以 USD 权威金额为准，UI 标注估算且不得作为结算/退款/对账依据。客户端提交的展示币种只能作为视图选择，不能带入可执行金额；服务端不得信任客户端传入的汇率/换算结果。
- **窗口分工**：W2 定义 `ExchangeRate`/`DisplayMoney` schema、表、CRUD/读取服务与换算函数，T005 契约导出与单测；W4 后台汇率配置页面/路由；W1 前台只消费 W2/W3 服务端返回的展示 DTO 并在切换币种时走服务端重取/服务端换算，不硬编码汇率；W3 Checkout 始终 USD 且不接受展示换算字段。R7（展示币种与结算不一致/汇率过期或误结算）纳入 §6 风险表，T205「汇率表可配置」以 5.6.2 验收。

#### 5.6.3 `Idempotency-Key` 契约（客户端写请求）

| 维度 | 契约 |
|---|---|
| Header 与适用范围 | HTTP 头名精确为 `Idempotency-Key`（大小写不敏感）。`POST /api/checkout/session` **必填**；其他有副作用/可安全重试的写端点（如后台发货、创建/停止会产生资金或状态副作用的接口）由 T005 在各自端点 schema 标记为 required/optional；Webhook 不使用此头，走 §5.6.4 的 provider 事件/支付幂等。缺少或格式非法返回 400 `IDEMPOTENCY_KEY_INVALID`。 |
| Key 生成与语义 | 客户端为一次逻辑写操作生成 UUIDv4/v7 或 16–128 位 `[A-Za-z0-9_-]` 高熵不透明值；**同一请求的重复提交/网络重试必须复用同一个 key 且 payload 完全一致**，新操作或修改后的请求换新 key。服务端不要求 key 全局业务含义，仅用于幂等作用域。 |
| 作用域与存储 | 表 `idempotency_keys`（`IdempotencyRecord`，W2 拥有，位于 `packages/db`）；唯一作用域 `(scopeType, scopeId, method, normalizedRoute, key)`：前台 `scopeType=cart/checkout`，`scopeId` 为服务端解析出的 cart token 哈希（非明文），后台为鉴权后的 adminUserId；不同作用域即使 key 相同互不干扰，也不能跨用户重放响应。字段：id、scopeType/scopeId、method、normalizedRoute、key、requestHash（规范化后的方法+路由+作用域+稳定排序 JSON body 的 SHA-256，不存原始敏感 body）、status（`processing/succeeded/failed`）、responseStatus、responseBody 安全快照或 resourceId、lockedAt、expiresAt、createdAt/updatedAt。 |
| 首次执行与并发 | 请求鉴权/限流后，在业务副作用（建订单/预占库存/调 Stripe）之前原子插入 `processing` 记录；唯一约束只有一个请求获胜。重复并发请求同 key 同请求哈希且仍在 `processing` → 409 `IDEMPOTENCY_IN_PROGRESS`（`retryable: true`，可在短退避/`Retry-After` 后重试），不得进入第二次业务执行。处理中租约/超时恢复由 T005 定义；但不确定的外部调用重试必须复用同一派生 Stripe idempotency key，不能新建第二个 Session。 |
| 重放语义 | 同作用域+同 key+同 `requestHash` 且 `succeeded`：直接重放已存储的状态码/响应快照或由 `resourceId` 重建的同形响应，**不再创建订单、库存预留、优惠券占用、Stripe Session，不再发邮件**；结账返回同一 `{orderId, checkoutUrl, expiresAt}`。`failed`（明确的业务拒绝、未产生副作用）：可按 T005 约定重放同一失败响应或允许修正后使用新 key，绝不产生半成品资源。无法判定是否已产生副作用的 5xx/超时不得记为成功；保持/恢复为 `processing` 直到对账确认。 |
| 冲突 | 同作用域同 key 但 `requestHash` 不同：409 `IDEMPOTENCY_CONFLICT`，不得覆盖/删除原记录，不执行新请求。 |
| TTL 与清理 | 建议成功响应/终态记录保留 **24 小时**（可由 W2 在 core 配置常量并写明）；`processing` 租约建议 60 秒可由后续请求接管恢复（仅当仍同 key 同哈希且通过 provider 幂等核验），不得把仍在租约内的请求并发放行。过期仅由幂等清理任务按 `expiresAt` 物理/归档清理；TTL 内绝不清理。TTL 过期后的重复仍由业务唯一约束兜底（每 cart/order 的待支付订单/成功支付唯一、Stripe 幂等键派生自稳定资源标识），不得出现双支付/双订单副作用。 |
| 响应安全 | 重放只对已通过同一鉴权/同一 cart token 作用域校验的调用方返回；缓存响应只含安全字段（不缓存 Secret/CSRF/完整支付 payload；含 PII 的字段最小化或按 resourceId 重新读取）；不把 `Idempotency-Key` 或 requestHash 入日志明文外泄。 |
| Stripe 侧协同 | 创建 Checkout Session 时向 Stripe 传服务端派生的幂等键（如由持久化的 `idempotencyRecord.id/orderId + operation` 的 HMAC/哈希派生，具体由 W3 定），使本服务在 provider 超时后重试同一逻辑操作不会生成两个 Session；金额冻结与订单幂等仍以本表唯一约束为准，二者不能互相替代。 |

#### 5.6.4 Webhook 两层幂等、4 类事件与差异对账

- **订阅清单（4 类，精确）**：`checkout.session.completed`（支付成功）、`payment_intent.payment_failed`（支付失败）、`checkout.session.expired`（会话过期）、`charge.refunded`（退款结果）。事件名与行为以 T302 联调/Stripe 测试模式实测确认；若实测 `charge.refunded` 的退款对象需额外细化，W3 只能在 T302 增补白名单事件并同步 core 规范 DTO 类型，不在 MVP 静默扩大。`payment_intent.succeeded` 不在 MVP 订阅 4 类中；但跨事件同支付去重必须对其同样成立（若后续批准订阅或误投/重放，同支付仅审计 no-op，不重复入账）。未在白名单/未知事件记录验签结果后安全 no-op，不触发状态变更。
- **第一层：事件幂等**：`webhook_events`/`WebhookEvent` 对 `(provider, eventId)` 建复合唯一约束（不是仅 `eventId`）；验签后先落事件（或事务内 upsert），同 `event.id` 重放若已处理返回 2xx no-op，处理中失败可重试，事件记录保留处理状态/尝试次数/安全错误摘要。原始事件 ID 不单独作跨提供方唯一。
- **第二层：跨事件同支付去重**：定位稳定支付事实 `(provider, providerPaymentId)`（Stripe 用 PaymentIntent id；`checkout.session.completed` 从 session 取出 PaymentIntent，`payment_intent.payment_failed` 直接取该 id，退款通过 Charge/PaymentIntent 关联）；`Payment` 对该复合键唯一，并设置订单维度条件唯一约束（每 `orderId` 至多一条 `status='paid'` 的支付入账记录，或等价成功入账表）。同一支付即使由不同 `event.id`/不同事件类型到达，首个通过等值校验的事件完成入账，后续事件只记录 `WebhookEvent` 审计 no-op；不得二次提交库存、二次核销券、二次发确认邮件。退款按 `(provider, providerRefundId)` 幂等累计，重复/乱序退款不重复累计；`EmailOutbox.dedupeKey`（模板+orderId+事件语义键）为第三道防线。业务落库用单事务/条件更新与唯一约束竞争，失败整体回滚并返回可重试结果。
- **事件顺序**：成功支付后迟到的 `payment_failed`/`expired` 不得把 `paid` 降级或取消；取消/过期后的迟到成功支付按 §5.3 进对账异常、不恢复库存（C-05）；同一 `payment_intent` 的成功与失败事件按状态机及支付事实收敛，任何乱序不得重复副作用。
- **等值校验与差异处理**：事件仅作外部事实，不改变已冻结订单金额。进入 `paid` 前必须逐字段等于 OrderPriceSnapshot：币种 USD、订单号/orderId 关联、应付总额、商品/运费/税/折扣等可得字段、PaymentIntent/amount；任何金额、币种、订单或支付对象不匹配，以及未知订单/已取消订单/重复支付，均不置 `paid`、不提交库存/不核券/不发确认发货邮件、**不执行任何税额/总额补全或 UPDATE 订单金额**；仅记录外部支付事实与 `PaymentReconciliationCase`（`mismatchType`、expectedSnapshot 摘要、actual 外部事实、provider event/payment id、状态 `open`），事务提交后触发告警，由人工对账/退款并从后台处置闭环（W4/W5 告警）。
- **响应**：验签失败 400；处理成功/重复 no-op 返回 2xx 尽快结束；临时失败返回 5xx 让 Stripe 重试（并受事件记录幂等约束）；不向 Stripe 返回敏感内部细节。日志/事件表不存完整敏感 payload，仅保留映射所需最小字段/digest。

### 5.7 T005 必须交付的契约验收项（范围按 W2 写入边界收回）

1. **公共契约完整**：`packages/core` 公共导出完整：通用、目录、购物车、优惠券、计价/运费/税费配置、多币种 `ExchangeRate/DisplayMoney`、库存、订单（含不可变快照）、支付/退款、幂等记录、对账异常、后台/鉴权、审计、通知（outbox）类型与 zod schema；明确哪些仅可在服务端使用；导出错误码与状态码映射。
2. **用例与 port 清单**：至少覆盖目录查询；购物车增删改与 coupon apply/remove；`quoteCart` 与运费/税费配置读取/校验/报价快照冻结/等值校验（T005 在 core 定义确定性运费/手动税纯规则、单一舍入与 `TaxEstimateProvider` 外部税估算 port，外部适配由 W3/T303 实现）；运费区域/规则/免邮阈值、税费 settings/rates、汇率版本 CRUD 与选择；库存 `reserve/commit/release`；订单创建/不可变快照/状态迁移/超时取消；支付事件两层幂等/差异对账、退款事件幂等；请求幂等存储；后台商品/库存/订单/优惠券/看板与审计用例。方法名与依赖注入由 T005 定，但职责、事务边界与 W2/W3 接口必须明确。
3. **端点契约归属（重写 P0-2）**：W2/T005 为 **§5.4 全部业务端点**提供 request/response zod schema、认证方式、Idempotency-Key 要求、限流/错误码/状态码映射与示例 fixtures，但这些契约定义全部位于 W2 可写的 `packages/core/**`；其自写 routes 仅限 `apps/web/src/app/api/**` 中 W2 拥有的非 webhook/checkout 子树，fixtures/单测 co-locate 在 `packages/core/**` 自身包内，不写入 `apps/web/src/app/api/checkout/**`、`api/webhooks/**`、`apps/admin/**` 或 `tests/**`。**W3 实现** `apps/web/src/app/api/checkout/**`、`api/webhooks/**` 与 `packages/integrations/**`，并写自己的集成/映射测试；**W4 实现** `apps/admin/**` 页面与 Route Handlers（含后台配置/汇率/对账入口）；**W5 实现** `tests/**` 跨模块契约/E2E 与 `/health` 等授权路径（C-02）。T005 验收不要求、也不得越权交付其他窗口实现的端点 schema 以外文件。
4. **状态机与幂等测试**：覆盖重复/乱序/并发事件、不同 `event.id` 同支付去重（含 `payment_intent.succeeded` 兼容用例）、取消后迟到支付、金额/币种/order_id 不一致不得置 paid/不改写快照/进入对账、重复 Webhook 不重复扣库存/不重复发邮件、退款按 `providerRefundId` 幂等与累计不超额、优惠券额度竞争、库存不足。
5. **专项不变量验收**：客户端提交 `unitPrice/total/tax/currency` 不生效；同一 `Idempotency-Key` 同请求只生成一个订单/会话（重放返回同结果）、并发返回 `IDEMPOTENCY_IN_PROGRESS`、不同请求哈希返回 `IDEMPOTENCY_CONFLICT`、TTL 与清理后兜底均有测试；`manual`/`stripe_tax` 互斥、税额在 Session 前冻结、Webhook 等值校验差异不改写；运费区域/免邮阈值/税率配置可版本化且被引用版本不可改，舍入边界测试；所有 Order/Payment/Refund/Checkout 金额 USD literal、非 USD 结账 `CURRENCY_UNSUPPORTED`、汇率表可配置且换算仅展示。
6. **契约冻结与越界**：契约 v1 经 Codex 审批后冻结；破坏性变更提升契约版本并经 Codex 批准；W1/W3/W4 不得私自改 `packages/core` 类型或生产实现。W3 若需 core 新增类型/服务，提 Issue 由 W2 修改；W4 通过 core 服务/port 获取能力，不直写 db/core。

## 6. 主要风险与应对

| 风险 | 触发/影响 | 应对 | 主责 |
|---|---|---|---|
| 10 天工期下范围膨胀 | 同时做多语言、多币种、PayPal、复杂 Admin 导致主链路失守 | P0 先打通「浏览→加购→Stripe 测试支付→Webhook→订单→邮件→发货→退款」；PayPal 默认关闭；非 MVP 项进 M6；按契约纵向切片 | Codex/各窗口 |
| 税费/总额口径打架 | 核心手算税 + Stripe Tax 重复计税，或订单金额与 Stripe 不一致导致误发货 | 每环境单一权威模式（§2.4/§5.6.1）；`manual` 由 core 计算，`stripe_tax` 在创建 Checkout Session **前**由服务端取得预估并冻结税额总额；Webhook 只做等值校验，差异写 `PaymentReconciliationCase`、阻断履约、告警/人工对账退款，绝不补全/改写快照 | W2/W3/Codex |
| Webhook 重复/并发/乱序 | 同 `event.id` 重放或不同事件同支付重复扣库存/重复邮件、已取消订单误恢复、超卖、金额差异被误入账 | `(provider,eventId)` 事件唯一 + `(provider,paymentId)` 支付唯一 + 每单至多一条成功支付，事务/条件更新；库存、优惠券额度原子竞争；乱序不降级/迟到支付进对账；幂等/差异测试；邮件 outbox dedupeKey | W3/W2 |
| 运费/税费配置错误或配置变更影响历史订单 | 无匹配区域/税率被静默按 0 计算、手算与自动税双算、改价改规则导致历史订单可重算/争议 | 运费区域/规则/免邮阈值/税率/税模式由 W2 schema+版本表+审计；无匹配显式错误；被快照引用版本不可改/删；Session 前冻结配置版本与计算引用，历史重算只用快照；W3 求值单测与 W4 后台校验 | W2/W3/W4 |
| **R7 多币种展示与结算不一致** | 展示 EUR/GBP 汇率错误、过期或客户端自报币种导致实际 USD 扣款与展示/订单不符、对账失败或误退款 | USD 为唯一结算币种并在类型/DB CHECK/Stripe 参数断言；`ExchangeRate` 版本化配置+生效时间+服务端十进制/整数换算与单一舍入，仅 `DisplayMoney` 展示；非 USD 结账返回 `CURRENCY_UNSUPPORTED`；Webhook 币种不一致进 `currency_mismatch` 对账 | W2/W3/W1 |
| 后台鉴权薄弱或初始化泄露 | 默认密码、仅前端隐藏菜单、越权改价/发货/退款 | Auth.js + 每请求服务端 RBAC；一次性管理员初始化；登录限流；审计；安全用例纳入 T405/CI | W4/W5 |
| 版本兼容与锁文件漂移 | Next 15/React 19/Auth.js/next-intl/Drizzle/shadcn 的 peer 依赖冲突 | T101 最早做安装/build 烟雾测试，锁精确小版本与 lockfile；升级走独立 PR，不在交付中顺手升级 | W2/T307 |
| Serverless 数据库事务/超时 | 连接耗尽、Webhook 超时、库存条件更新未生效 | T103 实测交互式事务/行锁驱动；限制池；Webhook 只做必须同步事务，邮件异步重试 | W2/W3/W5 |
| 环境串用/密钥泄露 | Preview 用 live Stripe/prod Neon、日志泄 PII、令牌入仓 | 环境变量矩阵与独立 Webhook Secret；最小权限；secret scanning；日志脱敏；`.env.example` 仅 key 名 | Codex/用户/全窗口 |
| 多窗口越界/接口漂移 | 改到别人目录、契约被私自修改、同一文件覆盖 | CODEOWNERS、目录隔离、契约测试、交接 Issue；冲突由 Codex 指定单一归属并拆 PR | Muse/Codex |
| 成本超预算 | Vercel Pro/Neon/Cloudflare R2/Resend/Sentry/Plausible 及 Stripe 手续费合计超 $60/月或用量超免费额度 | T003 按 §2.8 核价并开用量/账单告警；开发仅免费层；付费项逐项批准；超出预算时经批准降级/更换，不静默升级或引入新服务 | Codex/用户 |
| 合规/同意口径不一致 | Plausible cookieless 与“拒绝后不加载分析脚本”冲突，或法务文案未复核 | C-12 明确脚本清单/同意记录；法务页上线前用户/法务复核；不提前加载第三方脚本 | W5/Codex/用户 |
| 数据丢失或迁移不可回滚 | 破坏性迁移 + 应用回滚导致故障扩大 | 迁移向后兼容、staging 先验、Neon PITR/备份、发布/回滚演练（T505） | Codex |

## 7. 待 Codex 裁决项清单

| ID | 待裁决问题 | 草案建议 | 影响 |
|---|---|---|---|
| **C-01** | W2 的 `apps/web/src/app/api/**` 与 W3 的 `api/checkout/**` 重叠；`packages/core/src/order-state/**` 在 PLAN 中列为 W2/W3 共享（需评审） | **不越界提案**：`checkout/**` 与 `webhooks/**` 均由 W3 独占，W2 的 web API 范围明确排除这两个子树；`packages/core/**`（含 `order-state/**`）默认仍由 W2 独占，W3 只在 `packages/integrations/**` 与 `apps/web/src/app/api/{checkout,webhooks}/**` 编排。若 Codex 要启用 PLAN 的共享，须在 Issue/CODEOWNERS 明示具体文件清单（例如仅 `transitions.ts`）与评审人；**批准前 W3 不写 `packages/core` 任何文件**，需新增类型/服务时提 Issue 由 W2 修改。争议目录在裁决前任何窗口不写 | T301/T302/T104，避免同文件互踩 |
| **C-02** | 未列明文件归属：next-intl 路由/中间件、`/health`、各窗口单元测试位置、法务页消息键、根 `.env.example`/manifest，以及 `design.md` 已定但 PLAN 未列的 `/checkout`、`/checkout/success`、`/checkout/cancel`、`apps/web/src/app/layout.tsx`、根 `next.config.*` | 单元测试 co-locate 在各自所有权目录；`tests/**` 归 W5 做跨模块/E2E；T005 契约 fixtures 放 `packages/core` 包内。**前台 `[locale]` 路由与页面归 W1**：`apps/web/src/app/layout.tsx`、`apps/web/src/app/[locale]/layout.tsx`、`apps/web/src/middleware.ts`（如有）及建议的 `apps/web/src/app/[locale]/checkout/**`（含 `/checkout`、`/checkout/success`、`/checkout/cancel` 页面 UI）；W3 只提供 `api/checkout/**` 与结果数据，不写页面；T101 只能创建最小占位并交接。**根 manifest/配置归 W2**（含根 `next.config.*`、根 manifest、`.env.example`，与 Codex 协同）；**`apps/web/src/app/manifest.ts` 归 W5**；**`/health` 建议授权 W5** 写 `apps/web/src/app/health/route.ts`（不占 W2 的 `api/**`）；后台路由全部在 `apps/admin/**`（建议 `apps/admin/src/app/api/admin/**`、`apps/admin/src/app/api/auth/**`）归 W4，不存在 `apps/web/src/app/api/admin/**` 归属。**法务页消息键**由 W5 提 key 清单、W1 落入 `apps/web/src/messages/**`；若授权 W5 限定 `legal` 命名空间须 Codex 在 Issue 明示。以上未获 Codex 明示授权前不得越界写入 | W5 T401/T405/T407、W1 T205、W2 T101、W3 T301、边界审计 |
| **C-03** | W4 不能修改 core/db/integrations，但 Admin 需要商品/订单/库存/优惠券 CRUD、管理员仓库与 R2 上传 | W2 提供 Admin 用例服务并冻结接口；W3 提供 R2 上传适配器与退款/邮件适配；W4 只读复用并做后台页面/路由。若许可 W4 直接读 db，须明确只读边界与评审方式 | T307–T311、T308 上传、T309 订单 |
| **C-04** | 税费与总额权威：手算税率表还是 Stripe Tax 自动计税？如何处理运费与折扣、免邮阈值？配置表/API/窗口归属与权威时点未定 | 每环境同一时刻只启用一种模式：`manual` 由 core 确定性纯规则计算全部总额并冻结；`stripe_tax` 在已收集地址/配送选择后、**创建 Checkout Session 前**由服务端用 Stripe Tax Calculation（或等价预估）取得税额，core 复核 USD/公式后把税额/总额/计算引用/配置版本冻结进订单快照，Session 只按冻结金额创建；Webhook 仅等值校验，不等值不得履约、不得改写快照，写对账异常并告警/人工退款。禁止双算、禁止占位税后补。**配置表/字段见 §5.6.1；schema/表/迁移/CRUD 服务与纯规则/舍入归 W2 core，Stripe Tax 外部适配与调用归 W3（`packages/integrations/**`），Admin 页面与 Route Handler 归 W4（`apps/admin/**`）**；入口见 §5.4 后台运费/税费配置。税基、免邮阈值口径与舍入由 T005 单点固定并测试 | T005/T104/T301/T303/T302；上线税务门 |
| **C-05** | 库存占用语义、未支付 30 分钟关闭由谁触发、迟到支付如何补偿 | 采用 `reserve(创建待支付订单) → commit(paid) → release(取消/超时)`；`available=onHand-reserved`；使用幂等懒清理 + 可调度入口；迟到支付记录异常并人工对账/退款，不恢复已释放库存；调度实现方案由 W3/T306 提交 | T103/T104/T301/T302/T306 |
| **C-06** | 优惠券 MVP 规则与退款范围：是否仅每单一张、是否叠加、上限维度、舍入；退款由后台 API 发起还是 Stripe Dashboard 人工发起、是否支持部分退款及退款后回补库存 | 优惠码每单一张、不叠加；固定额不超商品小计，折扣舍入在 core 单点实现；创建时预占、支付核销、失效释放。退款 MVP 建议由运营在 Stripe Dashboard 发起、后台经 Webhook 同步并对账（降低资金操作面）；若要求 Admin API 发起，需限定管理员角色、幂等键与二次确认；部分退款与库存回补需明确 | T310/T309/T305/T302，金额与库存正确性 |
| **C-07** | Auth.js 兼容版本、JWT/DB session、RBAC 三角色权限矩阵、管理员初始化、是否 MFA、限流 | T307 锁定经 Next 15/React 19 验证的稳定版本；管理员表在自有 DB，密码强哈希；按“只读/运营/管理员”列到每个资源的权限表；首个管理员由 Codex/用户一次性初始化且无默认密码；建议至少对生产管理员启用 MFA，若 MVP 不做须有补偿控制 | T307、T405、上线安全门 |
| **C-08** | next-intl 默认英语前缀与 de/fr/es 发布范围；EUR/GBP 展示汇率来源、更新与舍入；结账币种 | `en` 前缀与 `de/fr/es` 首发索引范围由 C-08 裁决（`design.md` 已按全部前台路由带 `[locale]` 定稿仅作现状参考，不在本草案预设结论）；裁决前 W1/W5 不固化 canonical/hreflang 与索引策略。**USD 为唯一结算币种**，EUR/GBP 仅展示：W2 定义并维护 `ExchangeRate` 版本表/生效选择/换算函数（§5.6.2），W4 后台配置入口，W1 只读消费服务端 `DisplayMoney`、不硬编码汇率；来源与更新责任可审计、不接未批准付费 API。非 USD 结账一律 `CURRENCY_UNSUPPORTED`，结算/对账永不用展示换算值 | T205/T207/T403，R7 |
| **C-09** | 结账结果页的游客查询授权、订单状态枚举/部分退款表示、API 是否版本化、统一错误 envelope；以及此前路径/目录归属不清 | 结果只读 API 建议固定 **W3 `GET /api/checkout/result`**（位于 `apps/web/src/app/api/checkout/**`，`packages/core` 由 W2 定义 schema），页面 UI 归 W1；仅凭不可猜测 guest token/签名 cookie 读最小订单字段，不能凭可枚举 id 读 PII；订单主状态与支付尝试/累计退款分字段；T005 冻结状态机/错误码；API 版本前缀按 T005 定但必须统一。不再保留「W3/W2 待 C-09」双归属；路径与目录归属随本提案经 Codex 确认/契约 v1 冻结 | T005/T104/T207/T301/T309 |
| **C-10** | 邮件可靠投递是否落库 outbox（PLAN 的 T103 表清单未列 outbox）及事务/幂等表范围 | 建议 T103 纳入 `email_outbox`/通知记录，`(template, orderId, eventKey)` 或 `dedupeKey` 唯一，由幂等重试入口（调度触发或按需 flush）发送；同时将 `idempotency_keys`、`webhook_events`（含 `(provider,eventId)` 复合唯一）、`PaymentReconciliationCase` 纳入数据模型与事务/约束验证（具体 schema/migration 由 W2/T005 定义）。若不加 outbox，W3 必须给出等价幂等重试与审计方案（不推荐） | T103/T302/T305，Webhook 幂等与重复邮件 |
| **C-11** | 部署与迁移执行政策：Vercel 两项目/Neon 分支映射、后台域名/cookie domain、迁移由谁何时执行、事务驱动选择、区域/超时/预算告警 | 明确 Preview 不连 prod、live 密钥不入 Preview；**建议后台独立子域 `admin.<生产域名>`**（与前台 Cookie 隔离），Auth.js cookie domain/redirect/CORS 仅限该域，由 T003/T501 最终确认并走环境变量；迁移只由 Codex 发布步骤在备份/PITR 后执行；T103 须在 T005 契约冻结后验证事务驱动（见结论），T003/T501 确定预算告警与区域。Docker Compose 仍只作备选不实现 | T101/T103/T307/T501/T502/T504/T505 |
| **C-12** | 分析脚本与 Cookie 同意口径冲突：Plausible cookieless 与 T402“拒绝后无分析脚本、同意记录可查” | 以合规优先：由 W5/Codex 列出第三方脚本清单及加载条件，默认拒绝前不加载；**§2.8.4 已按「默认不加载、用户明确同意后加载」预留**；即使 Plausible cookieless 是否免前置加载仍须合规确认并记录；GA4 不采用（替代对比见 §2.8.4）；本 ADR 不写任何追踪代码 | T402、G4 合规门 |
| **C-13** | 契约 v1 的最终批准与冻结 | T005 按本文 §5（含 §5.6 运费税费配置、多币种汇率/USD 不变量、Idempotency-Key、Webhook 两层幂等/对账专项）在 `packages/core/**` 交付类型/zod/错误码/状态机/API schema/配置服务契约与测试，W2 提交 Codex 终审；T005 不越界写 W3/W4/W5 实现或测试目录（§5.7）；冻结后任何破坏性变更走版本与 Codex 批准；本草案不代替契约评审 | G0、T005 及所有并行窗口 |

---

**草案结论**：建议以 `PLAN.md` 已列技术基线推进；在 Codex 对 C-01 至 C-13 给出结论、T005 冻结契约 v1 前，不开始需要跨边界定案的并行实现。**T103 的事务驱动验证依赖 T005、T307 的 Auth.js 兼容性验证依赖 T101，均不得提前执行或越过依赖门**；任何较早的兼容性探测只能是 Codex 明示授权、只读/隔离且不写入其他窗口目录、不固化契约、不产生业务代码的独立 spike，不得替代 PLAN 任务或作为提前实现依据。T101 的安装/构建兼容性验证由 W2 在自身脚手架范围内完成（不预写 W3/W4 业务代码）。履行门：金额在创建 Checkout Session 前冻结且 Webhook 只校验不改写；T005 交付范围严格符合 W2 写入边界；运费税费配置、多币种汇率/USD 结算与幂等键契约齐备并有测试。

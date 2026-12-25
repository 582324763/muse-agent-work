# Lumora 设计基准（docs/design.md）

> 任务：T004（W1 商城前台 → Codex 审）｜依据：`PLAN.md` 01/02 章、附录 A（D1–D8）｜版本：v1.2（2026-12-24，T004 复审小修 R-01～R-10）
> 范围：家居生活小件 DTC（香薰 / 收纳 / 桌面小物，3 分类 20 个示例 SKU）；首发美国、英语、USD 展示与结算；工作品牌名 **Lumora**，目标域名 `lumora.shop`。
> 技术约束：`apps/web` = Next.js 15 App Router + React 19 + TS strict + Tailwind CSS + shadcn/ui + next-intl；设计 tokens 落地于 `packages/ui`，组件禁止硬编码颜色/间距；法务页内容由 W5 维护，W1 只提供 Header/Footer 与版式。

---

## 1. 品牌定位与视觉基调

- **品牌关键词**：Warm Glow（柔和光感）、Quiet Order（克制的秩序）、Tactile Calm（可触的安定）。Lumora 由 *lumen*（光）与 *aura*（氛围）组合，围绕「让小物件点亮日常」展开。
- **视觉方向**：暖白纸感底色 + 深墨色文字 + 陶土琥珀作为唯一强调色，鼠尾草绿作自然辅助；大量留白、编辑式衬线大标题、轻边框无重阴影；产品摄影以自然侧光、亚麻/石/木材质为背景。
- **语气（en）**：简短、具体、无夸张促销词；价格与政策透明（美国市场展示价不含税并标注 "Excl. tax"，结账时由 Stripe Tax 自动计税，不可用时按美国州税率表手动配置兜底；两种模式单一权威、不重复计税，见 D6）。
- **不可做**：霓虹渐变、大促红黄闪购风、密集弹窗、超过 2 种强调色、无依据的倒计时稀缺感。

---

## 2. Design Tokens（唯一取值源）

落地方式：CSS 自定义属性（`packages/ui/src/tokens.css`）+ Tailwind `theme.extend` 映射（`--color-*`、`--space-*`、`--radius-*`）；组件只引用 token，不写字面色值。

### 2.1 品牌色 / 语义色

| Token | 色值 | 用途与对比度约束 |
|---|---|---|
| `--color-bg` | `#FAF8F5` | 页面主背景（暖白） |
| `--color-surface` | `#FFFFFF` | 卡片、抽屉、弹层、输入框底色 |
| `--color-surface-muted` | `#F1ECE4` | 分区底色、骨架屏、图片占位、标签底 |
| `--color-surface-warm` | `#EAE1D5` | Hero 衬底、温暖区块交替背景 |
| `--color-border` | `#E5DED4` | 默认 1px 装饰描边、分割线（对白 1.33:1，**禁用于控件识别边界**） |
| `--color-border-strong` | `#CFC5B8` | 装饰性悬停描边（对白 1.70:1，**禁用于控件识别边界**） |
| `--color-border-control` | `#857C71` | 交互控件识别边界（Input/Select/Textarea/Chip/Stepper/Accordion 触发边框；对白 4.10:1，对所有浅底 ≥ 3.17:1） |
| `--color-ink` | `#1F1D1A` | 主文字、主标题、深色按钮底 |
| `--color-ink-secondary` | `#5C564F` | 正文次要文字、说明文案（对 `#FAF8F5` 6.83:1） |
| `--color-ink-muted` | `#6B655D` | 元信息、面包屑、占位符（对 `#FFFFFF` 5.76:1；**禁用于 `--color-surface-warm`**） |
| `--color-brand-primary` | `#A85C3A` | 主按钮/角标底色配白字（4.93:1，AA）、价格强调与图形；**浅底上的文字改用 `--color-brand-primary-hover`** |
| `--color-brand-primary-hover` | `#8F4A2C` | 主按钮 hover / active；浅底上的品牌强调文字（对 `#F6E9E1` 5.55:1、对 `#EAE1D5` 5.10:1） |
| `--color-brand-primary-soft` | `#F6E9E1` | 主色浅底（选中态、提示条；文字须用 `--color-brand-primary-hover` 或 `--color-ink`） |
| `--color-accent-sage` | `#6E7F68` | 自然辅助色（仅装饰块/图标，对白 4.29:1 ≥ 3:1；**禁用于文字与白字配对**） |
| `--color-accent-sage-soft` | `#E8EDE5` | 「In stock / Free shipping」等中性正向底（文字须用 `--color-success` 5.30:1） |
| `--color-success` | `#2F6B4F` | 成功提示文字与图标（配白字 6.29:1，对 `--color-accent-sage-soft` 5.30:1） |
| `--color-warning` | `#8A5300` | 低库存、税费说明提示文字（对 `--color-warning-soft` 5.60:1） |
| `--color-warning-soft` | `#FBF0DA` | 提示条背景 |
| `--color-danger` | `#B3261E` | 表单错误、错误码文案与边框（对 `--color-danger-soft` 5.58:1） |
| `--color-danger-soft` | `#FBE9E7` | 错误提示背景 |
| `--color-focus` | `#2E5EAA` | 键盘 focus-visible 环（2px + 2px offset；对白 6.37:1，带 offset 落在页面底色上，不贴 `--color-brand-primary`） |
| `--color-overlay` | `rgba(31, 29, 26, 0.48)` | 抽屉/弹层遮罩 |

对比度门槛：正文 ≥ 4.5:1；大字（WCAG 2.1 AA：≥ 18pt（24px）常规字重，或 ≥ 14pt（约 18.67px）粗体）与 UI 控件边界 ≥ 3:1（对应 T206 / T404）；`disabled` 与纯装饰分割线按 WCAG 例外处理。下表为全部允许搭配的对比度自证，统一按 WCAG 2.1 相对亮度公式计算并四舍五入至两位小数（`round half up`）：sRGB 通道归一化 `c/255` 后 `c ≤ 0.04045 ? c/12.92 : ((c+0.055)/1.055)^2.4`，`L = 0.2126R + 0.7152G + 0.0722B`，对比度 `(L1 + 0.05) / (L2 + 0.05)`（L1 为较亮色）；本表与禁用矩阵由同一脚本全量复算，无人工单点改数：

| 前景 | 背景 | 对比度 | 允许用途 |
|---|---|---|---|
| `--color-ink` | `--color-surface` / `--color-bg` / `--color-surface-muted` / `--color-surface-warm` | 16.81:1 / 15.86:1 / 14.30:1 / 12.99:1 | 正文、标题 |
| `--color-ink-secondary` | `--color-surface` / `--color-bg` / `--color-surface-muted` / `--color-surface-warm` | 7.24:1 / 6.83:1 / 6.16:1 / 5.60:1 | 次要正文、说明 |
| `--color-ink-muted` | `--color-surface` / `--color-bg` / `--color-surface-muted` | 5.76:1 / 5.44:1 / 4.90:1 | 元信息、面包屑、占位符 |
| `--color-brand-primary-hover` | `--color-surface` / `--color-bg` / `--color-surface-muted` / `--color-surface-warm` / `--color-brand-primary-soft` | 6.60:1 / 6.22:1 / 5.61:1 / 5.10:1 / 5.55:1 | 浅底品牌强调文字与链接 |
| `--color-surface` | `--color-brand-primary` / `--color-brand-primary-hover` / `--color-ink` | 4.93:1 / 6.60:1 / 16.81:1 | 主按钮白字、购物车角标、主 CTA |
| `--color-bg` | `--color-ink` | 15.86:1 | 顶部公告条文字 |
| `--color-success` | `--color-surface` / `--color-bg` / `--color-accent-sage-soft` | 6.29:1 / 5.94:1 / 5.30:1 | 成功/库存正向文字与图标 |
| `--color-warning` | `--color-surface` / `--color-bg` / `--color-warning-soft` | 6.33:1 / 5.97:1 / 5.60:1 | 低库存/税费提示文字 |
| `--color-danger` | `--color-surface` / `--color-bg` / `--color-danger-soft` | 6.54:1 / 6.17:1 / 5.58:1 | 错误文字与边框 |
| `--color-border-control` | `--color-surface` / `--color-bg` / `--color-surface-muted` / `--color-surface-warm` | 4.10:1 / 3.87:1 / 3.49:1 / 3.17:1 | 交互控件边界（≥ 3:1） |
| `--color-focus` | `--color-surface` / `--color-bg` / `--color-surface-muted` / `--color-surface-warm` | 6.37:1 / 6.01:1 / 5.42:1 / 4.92:1 | focus-visible 环（≥ 3:1） |
| `--color-accent-sage` | `--color-surface` / `--color-accent-sage-soft` | 4.29:1 / 3.61:1 | 仅装饰块/图标（非文字，≥ 3:1） |

**禁用搭配及替换**（以下组合不满足 AA，组件禁止使用；括号内为实测对比度）：

| 禁用前景 / 背景 | 对比度 | 不达标项 | 强制替换 |
|---|---|---|---|
| `--color-brand-primary` / `--color-brand-primary-soft`（`#A85C3A` / `#F6E9E1`） | 4.15:1 | 正文 < 4.5:1 | 文字改 `--color-brand-primary-hover`（5.55:1） |
| `--color-brand-primary` / `--color-surface-muted`（`#A85C3A` / `#F1ECE4`） | 4.20:1 | 正文 < 4.5:1 | 文字改 `--color-brand-primary-hover`（5.61:1） |
| `--color-brand-primary` / `--color-surface-warm`（`#A85C3A` / `#EAE1D5`） | 3.81:1 | 正文 < 4.5:1 | 文字改 `--color-brand-primary-hover`（5.10:1） |
| `--color-ink-muted` / `--color-surface-warm`（`#6B655D` / `#EAE1D5`） | 4.45:1 | 正文 < 4.5:1 | 文字改 `--color-ink-secondary`（5.60:1） |
| `--color-accent-sage` / `--color-surface`（`#6E7F68` / `#FFFFFF`） | 4.29:1 | 文字 < 4.5:1 | 文字改 `--color-success`（6.29:1）；sage 仅作图标/装饰 |
| `--color-accent-sage` / `--color-accent-sage-soft`（`#6E7F68` / `#E8EDE5`） | 3.61:1 | 文字 < 4.5:1 | 文字改 `--color-success`（5.30:1） |
| `#FFFFFF` / `--color-accent-sage` | 4.29:1 | 白字 < 4.5:1 | 不用白字配 sage；需要白字时用 `--color-success` 底（6.29:1） |
| `--color-border` / `--color-surface`（`#E5DED4` / `#FFFFFF`） | 1.33:1 | 控件边界 < 3:1 | 控件边界改 `--color-border-control`（4.10:1） |
| `--color-border-strong` / `--color-surface`（`#CFC5B8` / `#FFFFFF`） | 1.70:1 | 控件边界 < 3:1 | 控件边界改 `--color-border-control`（4.10:1） |
| `--color-focus` / `--color-brand-primary`（`#2E5EAA` / `#A85C3A`） | 1.29:1 | 焦点环贴底色不可见 | 保持 2px offset，使焦点环落在 `--color-bg` / `--color-surface` 上（≥ 6.01:1） |

### 2.2 字体 Tokens

| Token | 值 | 用途 |
|---|---|---|
| `--font-display` | `"Fraunces", Georgia, "Times New Roman", serif` | H1/H2、Hero 标语、品牌字标（仅 400/500/600） |
| `--font-sans` | `"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` | 正文、导航、按钮、表单、价格（400/500/700） |
| `--text-numeric` | `font-variant-numeric: tabular-nums`（Tailwind 工具类 `tabular-nums`） | 价格、数量、小计/税费/总额对齐 |

加载策略：`next/font/google` 自托管子集，`display: "swap"`、预加载且仅 2 个字体族，避免阻塞 LCP；`--font-display` 仅用于 2–3 处，避免大段衬线正文。

| 级别 | 桌面（≥768px） | 平板/大屏移动（376–767px） | 移动（≤375px） | 字重 | 行高 / 字距 |
|---|---|---|---|---|---|
| `text-display` | 48px / 1.08 | 40px / 1.1 | 32px / 1.12 | `--font-display` 600 | tracking `-0.02em` |
| `text-h1` | 36px / 1.15 | 32px / 1.15 | 28px / 1.2 | `--font-display` **600**（H1 精确字重） | tracking `-0.015em` |
| `text-h2` | 28px / 1.2 | 24px / 1.22 | 22px / 1.25 | `--font-display` **500**（H2 精确字重） | tracking `-0.01em` |
| `text-h3` | 20px / 1.3 | 20px / 1.3 | 18px / 1.35 | `--font-sans` 600 | `0` |
| `text-body-lg` | 17px / 1.6 | 17px / 1.6 | 16px / 1.6 | `--font-sans` 400 | `0` |
| `text-body` | 15px / 1.6 | 15px / 1.6 | 15px / 1.6 | `--font-sans` 400 | `0` |
| `text-sm` | 13px / 1.5 | 13px / 1.5 | 13px / 1.5 | `--font-sans` 400 | `0` |
| `text-caption` | 12px / 1.45 | 12px / 1.45 | 12px / 1.45 | `--font-sans` 400 | tracking `0.02em` |

字阶口径：桌面列自 `≥768px` 生效；`376–767px` 列独立定义（不得直接套用 375px 或桌面值）；`≤375px` 列为 375px 基准。正文口径：`text-body` 15px、`text-body-lg` 16–17px（**正文最小 15px**）；`text-sm` 13px 仅限元信息、标签、角标、**辅助说明与错误提示**（明确许可「辅助说明/错误提示 13px」，含表单 helper/error 文案与免邮进度条说明），`text-caption` 12px 仅限元信息、标签、角标，二者均不作为正文或政策说明；表单输入 16px（防 iOS 聚焦缩放）。标题字重精确口径：`text-display` = `--font-display` 600，`text-h1` = `--font-display` 600，`text-h2` = `--font-display` 500，`text-h3` = `--font-sans` 600，正文 = `--font-sans` 400；`--font-display` 仅使用 400/500/600。`--text-numeric` 为 `font-variant-numeric: tabular-nums` 数字对齐 token（Tailwind `tabular-nums` 工具类），非字体族。

### 2.3 间距 / 布局 Tokens（4px 基准网格）

| Token | 值 | 典型用途 |
|---|---|---|
| `--space-1` | 4px | 图标与文字微距 |
| `--space-2` | 8px | 紧凑间距、移动端卡片 gap |
| `--space-3` | 12px | 表单标签与输入、移动端网格 gap |
| `--space-4` | 16px | 移动端左右安全边距、卡片内边距 |
| `--space-5` | 20px | 卡片内边距（桌面） |
| `--space-6` | 24px | 桌面左右边距下限、区块内间距 |
| `--space-8` | 32px | 组件组间距 |
| `--space-10` | 40px | 区块间过渡 |
| `--space-12` | 48px | 移动端区块上下留白 |
| `--space-16` | 64px | 桌面区块上下留白 |
| `--space-24` | 96px | 首页大型区块留白 |

- 容器：`--container-max: 1200px`；`--container-gutter: 16px`（<768px）/ `24px`（768–1023px）/ `32px`（≥1024px）。
- 断点：`sm 640px` / `md 768px` / `lg 1024px` / `xl 1280px`（移动优先，无 `max-width` 覆盖式 hack）。

### 2.4 圆角 / 边框 / 阴影 / 动效 Tokens

| Token | 值 | 用途 |
|---|---|---|
| `--radius-none` | `0px` | 编辑式通栏图片/色块 |
| `--radius-sm` | `4px` | 缩略图、徽章、提示条 |
| `--radius-md` | `8px` | Button、Input、Select、Chip |
| `--radius-lg` | `12px` | Card、产品图容器、抽屉内卡片 |
| `--radius-xl` | `16px` | 弹层、购物车抽屉外层 |
| `--radius-full` | `9999px` | 圆形角标、状态胶囊 |
| `--border-width` | `1px` | 默认描边（hover 不变粗细） |
| `--shadow-sm` | `0 1px 2px rgba(31,29,26,0.06)` | 卡片静态 |
| `--shadow-md` | `0 6px 20px rgba(31,29,26,0.08)` | 卡片 hover、下拉、抽屉 |
| `--shadow-lg` | `0 16px 40px rgba(31,29,26,0.14)` | 模态框、Toast |
| `--duration-fast` | `150ms` | 颜色/描边 |
| `--duration-base` | `220ms` | 变换、抽屉滑入；`ease-out` |
| `--ease` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | 统一缓动 |

动效禁令：不做视差滚动、不做自动轮播强制播放、所有动效遵循 `prefers-reduced-motion: reduce`（降级为瞬时）。

---

## 3. 组件风格规范（对应 T102，落地于 `packages/ui`）

### 3.1 Button

- 变体：`primary`（`--color-brand-primary` 底 + 白字 4.93:1；hover `--color-brand-primary-hover` 6.60:1）、`secondary`（`--color-ink` 底 + 白字 16.81:1）、`outline`（透明底 + `--color-ink` 字 + `--color-border-control` 描边 4.10:1；hover `--color-surface-muted`）、`ghost`（透明底 + `--color-ink` 字；hover `--color-surface-muted`）、`danger`（`--color-danger` 底 + 白字 6.54:1，仅删除/取消订单）。
- 尺寸：`sm` 高 36px（仅桌面紧凑区）、`md` 高 44px（默认；商品卡 Quick Add 用 `md` 44px `outline`）、`lg` 高 48px（PDP 主 Add to Cart / Checkout 主 CTA），水平 padding 16/20/24px；`--radius-md`，字重 500，字号 14/15px。
- 状态：`:focus-visible` 2px `--color-focus` 环 + 2px offset；`disabled` opacity 0.5 + `cursor-not-allowed`；`loading` 显示内联 spinner 且锁定重复提交（`aria-busy`）。
- 规则：每屏仅 1 个 `primary` 主 CTA；全宽主 CTA 用于移动端 Add to Cart 与 Checkout；图标按钮同样满足 44×44 触控区并带 `aria-label`。

### 3.2 Input（含 Select / Textarea）

- 结构：标签在上（`text-sm` 13px，`--color-ink`，必填以 `*` + `aria-required` 标注）→ 输入 → 辅助文案/错误文案（`text-sm` 13px，属 §2.2 许可的「辅助说明/错误提示 13px」；错误文案用 `--color-danger`）；间距 `--space-2`。
- 外观：高 44px，1px `--color-border-control`（对白 4.10:1，满足控件边界 ≥ 3:1），`--radius-md`，`--color-surface` 底，padding 12px，字号 16px，占位符 `--color-ink-muted`（5.76:1）；hover 描边 `--color-ink-secondary`（7.24:1）；focus 描边 `--color-focus` + 2px focus ring（不用仅靠颜色表达状态）。
- 错误：描边 `--color-danger`（6.54:1），错误文案 13px `text-sm` `--color-danger`（对 `--color-danger-soft` 5.58:1）+ 图标，通过 `aria-describedby` 与 `aria-invalid` 关联。
- 校验边界：客户端即时校验仅覆盖本站自有表单的字段级规则（必填、邮箱格式、长度、美国州枚举、按国家配置的邮编规则、数量等，完整字段清单与规则见 §3.15），最终以服务端 zod 校验为准；**卡号 / CVC / 有效期完全由 Stripe Checkout 托管收银台收集与校验，本站不渲染、不收集、不校验任何卡字段**；金额由服务端计算，前端不提供金额输入或即时金额校验。
- 禁止浮动标签、禁止仅靠 placeholder 当标签；价格展示为只读文本（`--text-numeric` / `tabular-nums`），不作为输入文本。

### 3.3 Card

- 基础：1px `--color-border` 装饰描边、`--radius-lg`、`--color-surface` 底、`--shadow-sm`；hover 仅提升 `--shadow-md` 与图片 `scale(1.03)`（`220ms`），不整卡位移。
- 产品卡：图片 `aspect-[4/5]` + `object-cover` + `next/image`（固定比例防 CLS）；左上角状态徽章（New / Low stock / Sold out，`--radius-sm`，12px，具体前景/背景与对比度见 §3.14）；右上角收藏按钮（MVP 可为视觉占位需明确标注）；图片下 `--space-4` 内边距：分类 caption（用 `--color-ink-secondary`，5.60:1 以上）→ 2 行截断标题（`--font-sans` 15px）→ 价格（`--text-numeric` / `tabular-nums`，含币种 `$XX.XX`，美国不含税价，附 "Excl. tax"）→ **Quick Add 常驻可见（不得仅 hover 显示）**：所有断点（桌面 ≥1024px、768–1023px 触屏、≤375px 移动）均常驻全宽 `outline` Add to Cart 按钮（高 44px，`--color-ink` 字 + `--color-border-control` 描边，非 primary 变体，不违反每屏 1 个 primary CTA）。卡片 `:hover` / `:focus-within` 只提升 `--shadow-md` 或显示焦点环，**不改变按钮可见性/可点性**；键盘主链路可达：Tab 到商品链接 → Tab 到 Quick Add（`:focus-visible` 2px `--color-focus` 环；Enter/Space 触发）→ Toast 反馈 + 购物车角标 `aria-live="polite"` 播报 → Tab 到 Header Cart → Checkout；768–1023px 触屏同样常驻可点（触控区 ≥ 44×44px），无需 hover 探出。
- 信息卡/信任卡：图标 24px `--color-brand-primary` + 标题 `text-h3` + 1–2 行说明，无图片时左对齐。

### 3.4 Header

- 顶部公告条：高 32px，`--color-ink` 底 + `--color-bg` 字（15.86:1），12px 居中，展示免邮阈值与退款承诺（阈值由 W3 规则提供，文案可配置；**「退款承诺」为待 W5/T401 法务确认的占位文案**，法务确认前不得定稿为真实承诺）；不使用 `--color-accent-sage` 作底配白字。
- 主导航：桌面 64px / 移动 56px，sticky `top-0`，`--color-surface` 底 + 底部 1px `--color-border`，滚动后 `--shadow-sm`。
  - 桌面：左侧字标 `Lumora`（`--font-display` 600，24px，letter-spacing `0.02em`）；中部导航 `Shop / Scents / Storage / Desk / Our Story`；右侧 Search（触发搜索抽屉/跳 `/[locale]/search`）、Currency & Locale 切换（**MVP 为禁用占位**，仅显示 `English · USD`，见 §5.1）、Account（预留占位）、Cart 图标 + 数量角标（`--color-brand-primary` 底白字，`--radius-full`）。
  - 移动：左汉堡菜单、居中字标、右搜索 + 购物车；汉堡打开左侧抽屉、搜索打开搜索抽屉、购物车打开右侧抽屉，**所有抽屉宽度唯一为 `min(100vw, 360px)`**（375px 下均为 360px，见 §6.4），菜单抽屉含分类、法务链接与语言/币种入口（同为禁用占位，见 §5.1）。
- 可访问性：`<header>` + `<nav aria-label="Main">`，当前页 `aria-current="page"`，抽屉 `role="dialog"`、焦点锁定与 Esc 关闭；角标变化用 `aria-live="polite"` 播报。

### 3.5 Footer

- 桌面 4 列 + 顶部订阅区：Shop（3 分类 + All products）、Support（FAQ → `/[locale]/legal/faq`、Contact → `/[locale]/legal/contact`）、Company（Our Story / Sustainability 占位）、Legal（Privacy → `/[locale]/legal/privacy`、Terms → `/[locale]/legal/terms`、Refund → `/[locale]/legal/refund`、Shipping → `/[locale]/legal/shipping`、Cookie → `/[locale]/legal/cookie`）；**Support 与 Legal 不重复挂链接**：Shipping / Refund 只挂 Legal 列，FAQ / Contact 只挂 Support 列，两列合计覆盖全部 7 个法务页，文件均为 `apps/web/src/app/[locale]/(legal)/legal/<slug>/page.tsx`（路由组 `(legal)` 不出现在 URL，逐页 URL ↔ 文件映射见 §5 法务页表）。订阅区为**纯 UI 占位**（MVP 仅展示订阅入口与说明，不收集、不存储邮箱、不承诺发送；待 W3/T602 与 D6 隐私同意口径对齐后再启用真实收集，见 T201）。
- 底部条：版权 `© 2026 Lumora`、支付标识（Visa / Mastercard / Amex / Apple Pay / Google Pay，仅展示 Stripe 支持方式）、Locale/Currency 选择器（**MVP 为禁用占位**，仅 `English · USD`，见 §5.1）、`lumora.shop` 域名文案。
- 移动（<768px）：4 列改为 `<details>` 手风琴，默认全部收起；订阅区与底部条垂直堆叠，安全区留白 `env(safe-area-inset-bottom)`。
- 语义：`<footer>` + 各列 `<nav aria-label="...">`；任何带 `target="_blank"` 的外链必须同时带 `rel="noopener noreferrer"`。

### 3.6 Modal（Dialog，对应 T102）

- 用途：确认删除/取消订单、移动端筛选确认等确认类交互；不做促销弹窗、不做自动弹出。
- 外观：`--color-surface` 底、`--radius-xl`、1px `--color-border`、`--shadow-lg`，宽度 `min(calc(100vw - 32px), 480px)`，内边距 `--space-6`，标题 `text-h3`、正文 `text-body`（`--color-ink-secondary` 7.24:1）；底部操作区右对齐（桌面）或全宽纵向堆叠（移动），按钮间距 `--space-2`。
- 状态：`open` 时叠加 `--color-overlay` 遮罩（点击遮罩可关闭）；`loading` / `error` 在内容区内复用 Skeleton 与 `--color-danger` 错误文案，不叠加第二个弹层；`closing` 用 `--duration-base` 退出。
- 可访问性：`role="dialog"`、`aria-modal="true"`、`aria-labelledby`，打开时焦点锁定在弹层内、Esc 关闭、关闭后焦点回到触发元素；375px 下宽 343px、最大高度 `calc(100dvh - 88px)` 内部滚动，不引起页面横向滚动。

### 3.7 Toast（对应 T102）

- 用途：加购成功、优惠码应用/失败、网络异常等轻量反馈；表单字段校验错误留在字段旁 inline 展示，不放入 Toast。
- 外观：`--color-surface` 底、`--radius-md`、1px `--color-border-control`（4.10:1）、`--shadow-md`，左侧 4px 语义色条，图标用对应语义色，文字 `--color-ink`（16.81:1）；不用 `--color-accent-sage` 作文字色。
- 状态：`success`（`--color-success` 6.29:1）、`warning`（`--color-warning` 6.33:1）、`error`（`--color-danger` 6.54:1）、`info`（`--color-ink-secondary` 7.24:1）；默认 4s 自动消失、hover/focus 暂停计时，可手动关闭（关闭按钮 44×44px 含 `aria-label`）；队列最多同时 3 条。
- 可访问性：容器 `role="status"` + `aria-live="polite"`（错误用 `role="alert"` + `aria-live="assertive"`），不强制抢占键盘焦点；375px 下底部浮层宽 `min(343px, calc(100vw - 32px))`、距底 `calc(16px + env(safe-area-inset-bottom))`，不遮挡 Add to Cart / Checkout 主 CTA。

### 3.8 Skeleton（对应 T102）

- 用途：PLP 卡片列表、PDP 图集/价格、购物车行项目与首屏数据未就绪时的占位。
- 外观：`--color-surface-muted` 底，几何尺寸与真实内容 1:1（产品图 `aspect-[4/5]`、标题两行 44px、价格 24px），圆角与对应组件一致（`--radius-lg` 卡片 / `--radius-md` 文字行）；低频柔和脉冲（opacity 0.6–1，`1200ms`），`prefers-reduced-motion: reduce` 时改为静态，禁止高对比度闪烁。
- 状态：仅 `loading` 一态；本身 `aria-hidden="true"`，外层容器 `aria-busy="true"` 并用 `aria-live="polite"` 播报加载；数据就绪后同尺寸替换，保证 CLS ≤ 0.1。

### 3.9 Layout（容器、栅格与区块节奏，对应 T102）

- 容器与语义：`--container-max: 1200px`，左右 `--container-gutter` 16/24/32px；每页唯一 `<main id="main-content">` 与 H1，提供 Skip to content 链接（`:focus-visible` 可见）；landmark 为 header / nav / main / footer。
- 栅格：统一 `grid-template-columns: repeat(n, minmax(0, 1fr))` 防溢出；桌面 ≥ 1024px：首页精选与 PLP 3 列、PDP 相关商品 4 列、PDP 主区 60/40 且右购买栏 `position: sticky; top: 88px`；768–1023px：2 列；375px 见 §6.2。
- 区块节奏：移动上下 `--space-12`（48px）、桌面 `--space-16`（64px）、首页大型区块 `--space-24`（96px）；交替背景仅用 `--color-bg` 与 `--color-surface-warm`，以 1px `--color-border` 或留白分隔，不加装饰阴影。
- 状态：加载/空/错误态在对应内容区块内渲染，页面框架不移位；任何断点均满足 `scrollWidth <= viewport`。

### 3.10 Accordion（PDP 详情 / 移动端 Footer 列）

- 外观：触发行高 ≥ 44px、`--color-ink` 文字（`text-body` 15px）、底部 1px `--color-border-control`（4.10:1，控件识别边界，与 §2.1 的 Accordion 触发边框口径一致；不得用 `--color-border`），右侧 `+/-` 或 chevron 图标 `--color-ink-secondary`（7.24:1）；展开内容 `text-body` 15px、`--color-ink-secondary`、内边距 `--space-4 0`。
- 状态：默认收起（PDP 的「描述 / 材质与尺寸 / 配送与退换」与移动端 Footer 各列均默认收起）、展开（图标 `--duration-base` 旋转）、hover（`--color-surface-muted` 底）、focus-visible（`--color-focus` 环）、disabled（opacity 0.5）。
- 可访问性：`<button aria-expanded aria-controls>` + 内容区 `role="region" aria-labelledby`；Enter / Space 切换；Footer 可使用 `<details>/<summary>` 原生实现。

### 3.11 Quantity Stepper（PDP / Cart 抽屉与页面）

- 外观：`−` / `+` 图标按钮各 44×44px，中间 44px 高数值输入（`tabular-nums`、16px、居中），整体 1px `--color-border-control`（4.10:1）、`--radius-md`、`--color-surface` 底；与外部元素间距 ≥ `--space-2`。
- 状态：默认 / hover（`--color-surface-muted`）/ focus-visible / disabled（数量 = 1 时 `−` 禁用；达到可售库存上限或 99 时 `+` 禁用，opacity 0.5 + `aria-disabled`）/ `loading`（请求中 `aria-busy="true"` 并锁定重复点击）；输入非法值失焦时恢复最近合法值并给出内联提示。
- 可访问性：`−` / `+` 带 `aria-label="Decrease quantity"` / `"Increase quantity"`，数值输入带 `aria-label="Quantity"`、`inputmode="numeric"`；数量变化后金额由服务端重算，前端不自行改价。

### 3.12 Free Shipping Progress Bar（Cart 页与抽屉）

- 外观：轨道高 6px、`--radius-full`、`--color-surface-muted` 底；已达成为 `--color-brand-primary`（对白 4.93:1，图形 ≥ 3:1）；上方文案 `text-sm` 13px `--color-ink-secondary`（属 §2.2 许可的「辅助说明 13px」），差额数字 `--color-ink` + `tabular-nums`。
- 状态：`in-progress`（"You're $X away from free shipping"）、`unlocked`（"Free shipping unlocked"，条满格，文案 `--color-success` 5.94:1 于 `--color-bg` / 6.29:1 于 `--color-surface`）、`not-applicable`（未配置阈值或不可送达时不渲染）；阈值与差额均来自服务端 `CartQuote`，与公告条同源。
- 可访问性：`role="progressbar"`、`aria-valuemin="0"`、`aria-valuenow`、`aria-valuemax` 与 `aria-valuetext`（可读差额），变化用 `aria-live="polite"`；达成状态同时有文字，不只靠颜色表达。

### 3.13 Pagination（PLP / 搜索）

- 外观：每项 44×44px、`--radius-md`、1px `--color-border-control`（4.10:1）；当前页 `--color-ink` 底 + 白字（16.81:1），其余 `--color-surface` 底 + `--color-ink` 字；Previous / Next 文字按钮，间距 ≥ `--space-1`。
- 状态：默认 / hover（`--color-surface-muted`）/ current（`aria-current="page"`、不可重复点击）/ disabled（opacity 0.5、`aria-disabled="true"`）/ focus-visible；省略号 `aria-hidden="true"` 且不可点击。
- 行为与移动端：`<nav aria-label="Pagination">`，切换页码保留筛选与排序并回到列表顶部；375px 下仅显示 `Previous`、`Page X of Y`、`Next`（三项均 ≥ 44×44px 触控区），不出现横向滚动。

### 3.14 Chip / Badge（筛选 Chip、状态徽章、Cart 角标）

- 筛选 Chip：高 36px（外层触控热区 ≥ 44×44px）、`--radius-full`、1px `--color-border-control`（4.10:1）、`--color-surface` 底 + `--color-ink` 字（16.81:1），13px（标签类文案，属 §2.2 许可）；状态：default / selected（`--color-brand-primary-soft` 底 + `--color-brand-primary-hover` 字 5.55:1，边框 `--color-brand-primary-hover` 并带勾号，不只靠颜色）/ hover（`--color-surface-muted`）/ focus-visible / disabled（opacity 0.5）；375px 下筛选行可用独立容器 `overflow-x: auto`，不影响页面 `scrollWidth`。
- 状态徽章（产品卡左上角）：12px `text-caption`、`--radius-sm`、内边距 `4px 8px`；`New` = `--color-brand-primary-soft` 底 + `--color-brand-primary-hover` 字（5.55:1）；`Low stock` = `--color-warning-soft` 底 + `--color-warning` 字（5.60:1）；`Sold out` = `--color-surface-muted` 底 + `--color-ink` 字（14.30:1）；`In stock / Free shipping` = `--color-accent-sage-soft` 底 + `--color-success` 字（5.30:1）。
- Cart 数量角标：`--radius-full`、最小 20×20px（触控目标由父级购物车按钮 44×44px 承担）、`--color-brand-primary` 底 + 白字（4.93:1），数量变化用 `aria-live="polite"` 播报。

### 3.15 Checkout 表单、zod 错误映射与游客重试（T207）

- **范围与托管边界**：本站只收集联系与收货地址、配送方式选择；**卡号 / CVC / 有效期 / 持卡人姓名等卡字段完全由 Stripe Checkout 托管收银台收集与校验**，本站不渲染卡字段、不收集卡数据、不做 Luhn/有效期校验。提交前做客户端即时校验，最终以服务端 zod 校验为准；通过后由服务端（T301）创建 Checkout Session 并 302 跳转 Stripe 托管收银台。
- **游客结账（MVP 唯一模式）**：不要求注册/登录、不创建密码或账户；以匿名 cart cookie 关联购物车与游客订单；`email` 仅用于订单确认邮件与 Stripe `customer_email` 预填；成功页只展示订单号、金额与邮件送达提示，不回显地址等 PII；游客订单查询凭订单号 + email（服务端校验）。
- **字段清单与校验规则**（客户端与 zod 共用同一 schema；字符串先 `trim()`；`country` MVP 仅允许 `US`，邮编规则按国家配置而非硬编码 en-US）：

| 字段 | 控件 / autocomplete | 必填 | 格式与规则（服务端 zod 为准） | 错误码 |
|---|---|---|---|---|
| `email` | `input type=email inputmode=email autocomplete=email` | 是 | `.trim().toLowerCase().email()`，≤ 254 字符 | `REQUIRED` / `INVALID_EMAIL` / `TOO_LONG` |
| `firstName` | `input autocomplete=given-name` | 是 | 1–50 字符，禁止控制字符 | `REQUIRED` / `TOO_LONG` |
| `lastName` | `input autocomplete=family-name` | 是 | 1–50 字符，禁止控制字符 | `REQUIRED` / `TOO_LONG` |
| `address1` | `input autocomplete=address-line1` | 是 | 1–100 字符 | `REQUIRED` / `TOO_LONG` |
| `address2` | `input autocomplete=address-line2` | 否 | 0–100 字符 | `TOO_LONG` |
| `city` | `input autocomplete=address-level2` | 是 | 1–80 字符 | `REQUIRED` / `TOO_LONG` |
| `state` | `select autocomplete=address-level1` | 是 | 美国 50 州 + DC 的 2 位大写码枚举（如 `CA`） | `INVALID_STATE` |
| `postalCode` | `input inputmode=numeric autocomplete=postal-code` | 是 | 按 `country` 配置：US 为 `^\d{5}(-\d{4})?$`（5 位 ZIP 或 ZIP+4；不写死 `maxlength=5`，其他国家由国家配置扩展） | `INVALID_POSTAL_CODE` |
| `phone` | `input type=tel autocomplete=tel` | 否 | 去空格/连字符后 `^\+?[1-9]\d{7,14}$` | `INVALID_PHONE` |
| `shippingMethod` | radio 组（W3 运费接口返回的可选项） | 是 | 枚举自服务端可用配送方式，不可选不可用项 | `SHIPPING_UNAVAILABLE` |

- **zod 错误映射**：服务端 `schema.safeParse()` 失败时把 `error.issues` 逐条映射为 `{ code, field, messageKey }`，`messageKey = "checkout.errors." + code`（不使用 zod 默认英文报错文案），返回字段级错误数组；客户端按 `field` 把 `messageKey` 渲染到对应字段下方（`aria-describedby` + `aria-invalid="true"`，`--color-danger` 描边与 13px 错误文案），并把焦点移到第一个错误字段；无 `field` 的 `FORM_ERROR` / `SESSION_CREATE_FAILED` / `RATE_LIMITED` 渲染为表单顶部 `role="alert"` 横幅。错误码与文案 key 一一对应且全部纳入 `messages/en.json`（缺失即 CI 失败，见 §5.1）：`FORM_ERROR`、`REQUIRED`、`INVALID_EMAIL`、`TOO_LONG`、`INVALID_STATE`、`INVALID_POSTAL_CODE`、`INVALID_PHONE`、`SHIPPING_UNAVAILABLE`、`SESSION_CREATE_FAILED`、`RATE_LIMITED`、`PAYMENT_CANCELLED`、`PAYMENT_FAILED`。
- **失败与重试**：
  - 客户端校验失败：不发起请求，字段旁 inline 提示（不弹 Toast、不进错误页），保留已填值。
  - 创建 Session 失败（网络异常 / 5xx / 超时）：停留在 `/[locale]/checkout`，表单值不清空，顶部 `role="alert"` 横幅给 `Try again` 按钮；重试复用同一 `Idempotency-Key`（随表单会话生成，成功或输入变更后轮换），服务端幂等返回同一 Checkout Session，禁止重复建单/重复扣款；loading 期间按钮 `aria-busy="true"` 且锁定重复提交。
  - Stripe 托管页支付失败、拒付或用户放弃：Stripe 回跳 `/[locale]/checkout/cancel`；购物车保持原样，页面提供 `Try payment again`（回 `/[locale]/checkout` 用保留的游客地址重新创建 Session）与 `Return to cart`；仅显示通用失败/取消提示，不暴露支付失败细节。
  - 成功回跳 `/[locale]/checkout/success`：以服务端订单状态为准显示订单号、金额与邮件送达提示；Webhook 未达时显示「处理中」并提示刷新或稍后查邮件，不重复发起支付。
- **金额与税费（口径不变）**：金额全部来自服务端，前端不可信；税额由 Stripe Tax 自动计算，不可用时按 D6 美国州税率表手动配置兜底，两种模式单一权威、不叠加、不重复计税。

---

## 4. 参考站与借鉴点（3 个，仅借鉴版式与交互，不复用素材/文案）

| # | 参考站 | 借鉴点 | 在 Lumora 的落点 |
|---|---|---|---|
| 1 | **Aesop** (`aesop.com`) | 编辑式留白、暖白与深墨配色、衬线标题 + 无衬线正文的克制对比；以成分/产地叙事替代促销话术；产品页信息密度低但可信 | 全站色彩基调、字体配对、首页 Hero 与品牌故事区、PDP 的「材料与养护」叙事块 |
| 2 | **Fellow** (`fellowproducts.com`) | 桌面小件 DTC 的 PDP 结构：大图集 + 色块/规格变体选择器、规格参数表、吸顶 Add to Cart、一致的产品摄影光感 | PDP 图集与变体切换、库存/价格随变体更新、桌面右侧 sticky 购买栏 |
| 3 | **Brooklinen** (`brooklinen.com`) | PLP 筛选/排序工具条清晰、信任条与免邮进度条前移、购物车抽屉内直接改数量与查看免邮差额 | PLP 筛选与空态、Cart 抽屉免邮进度、Header 公告条与信任区 |

> 合规说明：以上仅作视觉层级与交互模式参考；图片、字体授权、文案与商标均由 Lumora 自制或采购授权素材，不复制参考站内容。

---

## 5. 页面清单与版式约定

所有前台路由统一带 `[locale]` 前缀，首发 `en`（如 `/en`、`/en/collections/scents`、`/en/checkout/success`、`/en/legal/privacy`）；`de/fr/es` 仅保留路由与翻译框架，不首发内容。**法务路由契约（锁定）**：公开 URL 保持 `/[locale]/legal/<slug>`；W5 拥有页面文件 `apps/web/src/app/[locale]/(legal)/legal/<slug>/page.tsx`（`(legal)` 为 Next.js 路由组，不出现在 URL 中），7 页逐一映射见下表「法务页」；W1 仅提供 Header/Footer 链接与长文版式约定，不实现法务页内容或路由。金额格式 `Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })`，展示价不含税并附 "Excl. tax" 说明；结账税由 Stripe Tax 自动计算，不可用时按 D6 美国州税率表手动配置兜底（单一权威模式，不双重计税）。

| 页面 | 路由 | 区块与关键交互 | 归属 |
|---|---|---|---|
| 首页 | `/[locale]` | **T201 v1.2 软上线口径**（默认不含 waitlist/订阅表单）：公告条 → Hero（LCP 元素为服务端渲染的衬线 H1 `data-lcp="hero-heading"` + 1 个 primary CTA + `Checkout · Coming soon` 提示，无外部图片依赖）→ 分类入口（3 卡，数据来自 T104 目录服务，链接指向 `/[locale]/collections/[slug]` 并明示待 T202）→ 精选商品（8 卡，USD 目录展示价 + `stockAvailable` 库存文案，不宣称已核准售价/不含税政策）→ 信任区（仅可核实能力表述，无评价/销量/认证/免邮/退换/支付承诺）→ Footer（`payments` 为空、无订阅表单、不展示未拍板域名） | W1（T201） |
| 商品列表 PLP | `/[locale]/collections/[slug]`、`/[locale]/search` | 面包屑 → 分类标题与描述 → 筛选（分类/价格区间/库存）与排序（Featured / Price low-high / Price high-low / Newest）→ 桌面 3 列 / 移动 2 列网格 → 空态（清筛选引导）与骨架屏 → 分页 | W1（T202） |
| 商品详情 PDP | `/[locale]/products/[slug]` | 面包屑 → 桌面左 60% 图集/右 40% sticky 购买栏（移动上下堆叠）→ 图集缩略切换 → 变体选择（颜色/规格/香型，选中态用边框 + 勾号不只靠颜色）→ 价格与库存状态 → 数量 stepper + Add to Cart（375px 首屏可达，口径见 §6.2）→ Accordion（描述 / 材质与尺寸 / 配送与退换〔政策文案为占位，待 W5/T401 法务确认〕，默认收起）→ 相关商品 4 卡；JSON-LD Product 由 W5 注入 | W1（T203） |
| 购物车 | `/[locale]/cart` + 全局 Cart 抽屉 | 行项目（缩略图、变体、单价、数量、删除）→ 优惠码输入与错误码提示 → 免邮进度条 → 服务端重算小计/运费/折扣/预估税说明（展示价不含税；结账由 Stripe Tax 自动计税，不可用时按 D6 州税率表兜底，以结账为准）→ Proceed to Checkout；空态含「Continue shopping」CTA；抽屉与页面共用同一状态与服务端金额 | W1（T204） |
| 结账 | `/[locale]/checkout`、`/[locale]/checkout/success`、`/[locale]/checkout/cancel` | 游客结账（免注册）：联系与地址表单（email / firstName / lastName / address1 / address2 / city / state / postalCode / phone；必填、格式规则、zod 错误映射、失败重试见 §3.15，邮编按国家配置，US 支持 5 位 ZIP 与 ZIP+4）→ 配送方式 → 订单摘要（金额全部来自服务端，前端不可信）→ 提交由服务端创建 Checkout Session 并跳转 **Stripe Checkout 托管收银台**（T301；卡号/CVC/有效期由 Stripe 收集，本站不渲染、不收集、不校验卡字段；Session 创建失败保留表单可重试，支付失败/取消回 `cancel` 页可重试）→ 成功页显示订单号、金额与邮件送达提示；取消页提供返回购物车/重试；税额由 Stripe Tax 自动计算，不可用时按 D6 美国州税率表兜底（与 Stripe Tax 不叠加）；Cookie 同意横幅由 W5 管理，不与结账 CTA 重叠 | W1 UI（T207）+ W3 交易 |
| 法务页 | `/[locale]/legal/privacy`、`/[locale]/legal/terms`、`/[locale]/legal/refund`、`/[locale]/legal/shipping`、`/[locale]/legal/cookie`、`/[locale]/legal/faq`、`/[locale]/legal/contact` | 对应下方 7 页映射表的页面文件（`apps/web/src/app/[locale]/(legal)/legal/<slug>/page.tsx`，路由组 `(legal)` 不出现在 URL）；统一长文版式：最大行宽 720px、`text-body-lg`、1.6 行高、H2 锚点目录、最后更新日期；Header/Footer 可达，移动端目录折叠 | W5 内容（T401）/ W1 版式与导航 |

> **T203 W1 软上线落点说明**：PDP 图集/主图、标题与描述、T104 契约 `options` 驱动的变体选择、USD 目录展示价、库存与数量选择、面包屑、骨架屏与未知/非法标识页内空态已落地；图片沿用 T201-F1/T202 双 sentinel 同源守卫，种子 CDN 图被拒时回退本地矢量占位。加购按钮在 T204 购物车落地前仅作占位提示（明示未入车，不写购物车、不发订单/支付请求）；Accordion、相关商品、JSON-LD 与真实加购流程按各自归属（T204/T206/T403）后续补齐，未知标识是否改为 HTTP 404 待 T403 裁决。

法务路由 7 页 URL ↔ 文件路径一一对应（W5/T401；路由组 `(legal)` 不出现在 URL；页脚入口与 §3.5 一致，Support 与 Legal 不重复挂链接）：

| # | URL（公开路由） | 页面文件（`apps/web/src/` 下） | 页脚入口 |
|---|---|---|---|
| 1 | `/[locale]/legal/privacy` | `apps/web/src/app/[locale]/(legal)/legal/privacy/page.tsx` | Footer · Legal |
| 2 | `/[locale]/legal/terms` | `apps/web/src/app/[locale]/(legal)/legal/terms/page.tsx` | Footer · Legal |
| 3 | `/[locale]/legal/refund` | `apps/web/src/app/[locale]/(legal)/legal/refund/page.tsx` | Footer · Legal |
| 4 | `/[locale]/legal/shipping` | `apps/web/src/app/[locale]/(legal)/legal/shipping/page.tsx` | Footer · Legal |
| 5 | `/[locale]/legal/cookie` | `apps/web/src/app/[locale]/(legal)/legal/cookie/page.tsx` | Footer · Legal |
| 6 | `/[locale]/legal/faq` | `apps/web/src/app/[locale]/(legal)/legal/faq/page.tsx` | Footer · Support |
| 7 | `/[locale]/legal/contact` | `apps/web/src/app/[locale]/(legal)/legal/contact/page.tsx` | Footer · Support |

页面通用态：加载态用 `--color-surface-muted` 骨架屏且尺寸与实际内容一致（CLS ≤ 0.1）；错误态提供可重试操作与明确文案；空态给下一步 CTA。

### 5.1 i18n 兜底、切换器与汇率表（T205）

- **语言范围**：首发仅 `en` 有完整内容；`de/fr/es` 仅保留路由前缀与 `messages/{de,fr,es}.json` 空框架（不首发翻译内容），但访问这些前缀时页面必须可读（缺失 key 回退 en，见下）。
- **缺失 key 兜底（回退 en、禁止裸 key）**：`next-intl` 请求配置（`apps/web/src/i18n/request.ts`）开启 `onError` 记录，并在 `getMessageFallback({ locale, key, namespace })` 中按同一 key 读取 `messages/en.json`：命中则回退英文渲染；`en` 也缺失时返回预置中性占位 `…`（绝不返回 key 路径本身、不抛 500），同时由 `onError` 上报 Sentry。**任何界面不得出现裸 key（形如 `checkout.errors.REQUIRED`、`nav.shop`）**；`de/fr/es` 缺失 key 属预期（回退 en），`en` 缺失属缺陷。
- **CI 检查**：新增 `pnpm i18n:check`（脚本 `scripts/check-i18n.ts`，归 W1，接入 T105 CI 必跑、红灯阻断）：① 扫描 `apps/web/src/**` 中 `useTranslations` / `getTranslations` 的静态 key，与 `messages/en.json` 对比，en 缺任意 key 即失败；② `messages/{en,de,fr,es}.json` 必须是合法 JSON、无空字符串、无嵌套与扁平 key 混用；③ 单测断言 `getMessageFallback` 对任意缺失 key 返回 en 文案或占位、绝不返回 key 路径；④ `de/fr/es` 未翻译 key 清单仅告警不阻断（因回退 en）。E2E（T406）增加断言：页面可见文本不出现 `namespace.key` 形态的裸 key。
- **语言 / 币种切换器（MVP 写死为禁用占位）**：Header 桌面右侧、Footer 底部条、移动菜单抽屉三处统一渲染 `LocaleCurrencySwitcher`；**MVP 全部为禁用占位**：`aria-disabled="true"`，不可点击、不展开菜单、不写 cookie/URL，仅显示当前值 `English · USD` 并附可读说明 "More languages and currencies coming soon"。`EUR` / `GBP` 与 `de/fr/es` 入口同为禁用占位（对应 D3「展示预留」），不存在隐藏的可交互分支；待 T603 多市场启用时再切换为可交互。MVP 展示币种与结算币种恒为 USD，不存在展示/结算币种不一致。
- **汇率表（T205 要求可配置；MVP 由格式化器读取但 UI 固定 USD）**：来源为可配置表 `packages/core/src/fx/rates.ts`，以 USD 为基准货币，每条含 `currency`、`rate`（1 USD = rate 目标币种）、`asOf`（ISO 日期）、`source`（人工维护的参考来源，如 ECB 参考汇率）；**负责人：W3**（风险登记册 R7 责任人）维护汇率值与更新，W1 只消费并负责 `Intl.NumberFormat` 展示格式化。**更新**：仅随 PR 更新（构建时读取，不在前端运行时抓取第三方汇率），每次更新须在 PR 记录 `asOf` 与 `source`；表缺失某币种时该币种入口保持禁用占位。**舍入**：展示价 = USD 基准价 × rate，由 `Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2, roundingMode: "halfExpand" })` 舍入到 2 位小数；仅用于展示，不参与服务端算价/结算，结算始终以 USD 为准（T301 / PLAN R7）。MVP 仅 `{ USD: 1, asOf: 2026-12-24, source: "USD base" }`；`EUR` / `GBP` 的 `rate`、`asOf`、`source` 由 W3 在 T603 上线前补齐并评审。

### 5.2 SEO 归属（W1 根布局 vs W5）

- **W1 根布局**（`apps/web/src/app/[locale]/layout.tsx`）只负责输出 `<html lang="<locale>">`（`dir` 可保留 `ltr`），**不输出** `hreflang` / `alternates` / `canonical` / `sitemap`。
- **W5（T403）** 统一输出 `hreflang` / `alternates`（`alternates.languages`）、`canonical`、`sitemap.xml`、`robots` 及全站 SEO metadata 与 JSON-LD；页面与 W1 布局**不得重复声明**这些字段，避免 Next.js metadata 合并冲突。

---

## 6. 移动端 375px 规则（G2 硬门槛）

1. **零横向滚动**：375px 视口下 `document.documentElement.scrollWidth <= 375`；根因修复（网格 `minmax(0, 1fr)`、图片 `max-width: 100%`、长词 `overflow-wrap: anywhere`），禁止用 `overflow-x: hidden` 掩盖；筛选 chips 等横向列表使用独立容器 `overflow-x: auto` 且不影响页面宽度。
2. **布局网格与列数唯一口径**：容器左右 `--space-4`（16px），内容宽 343px。375px 下各模块列数固定、无分支降级：
   - 首页分类入口**唯一 1 列**（3 卡纵向堆叠，不提供 2/3 列变体）；
   - 首页精选商品、PLP 商品网格、PDP 相关商品**唯一 2 列**（gap `--space-3` = 12px，单卡宽 `(343-12)/2 = 165.5px`），不设「<360px 降为 1 列」分支（375px 为 G2 最小验收视口）；
   - PDP 单列（图集在上，购买信息在下）；Cart / Checkout 单列堆叠，订单摘要在表单下方（可折叠）。
   - **PDP 首屏口径量化（R-09 修正，含 gap 堆叠核算；原 214px 子预算作废）**：以 375×667px 视口、滚动位置 0、sticky Header 88px（公告条 32 + 主导航 56）为基准，首屏可用区 `y = 88..667`（579px）。移动端主图容器 `aspect-[4/3]`（343×257.25px，核算按 258px 向上取整）、缩略条 48px；**主图与缩略条原始高度之外，gap + 购买信息区合计为含 gap 子预算 ≤ 274px**，本方案实际为 `8 + 12 + 224 = 244px ≤ 274px`。总堆叠：主图 258px + 图集↔缩略条 gap `--space-2` 8px + 缩略条 48px + 缩略条↔购买信息区 gap `--space-3` 12px + 购买信息区 224px = 550px ≤ 579px，余量 29px。购买信息区 224px 明细：H1 标题 2 行 ≤ 68px（28px × 1.2 × 2 = 67.2px）+ gap `--space-2` 8px + 价格行 32px（24px × 1.3 ≈ 31.2px）+ gap `--space-3` 12px + 变体选择单行 ≤ 44px（含标签/选中摘要；多行时须压缩行内间距，总预算仍 ≤ 224px）+ gap `--space-3` 12px + **数量 stepper 与 Add to Cart 同行** 48px = 68 + 8 + 32 + 12 + 44 + 12 + 48 = 224px。同行分配：stepper `−` / 数值输入 / `+` 各 44px 宽共 132px（高 44px，垂直居中于 48px 行），与 CTA 间距 `--space-3` 12px，Add to Cart 为 `lg` 48px 高、宽 `343 − 132 − 12 = 199px` 的 primary 按钮（文案不换行截断）。CTA 底边 = `88 + 258 + 8 + 48 + 12 + 224 = 638px ≤ 667px`，`top ≥ 88`；即 `addToCart.getBoundingClientRect().bottom <= 667` 且 `top >= 88`（Playwright 可用 `toBeInViewport()` 断言）。Accordion 与相关商品位于首屏以下，不强制吸底 CTA。
3. **触控与文字**：所有可点击元素 ≥ 44×44px，间距 ≥ 8px；正文 `text-body` 15px / `text-body-lg` 16px（375px 列；**正文最小 15px**，与 §2.2 tokens 一致；`text-sm` 13px 与 `text-caption` 12px 仅用于元信息/标签/角标/辅助说明/错误提示，其中辅助说明与错误提示 13px 为 §2.2 明确许可）、输入 16px（防 iOS 自动缩放）；按钮文案不换行截断；价格用 `tabular-nums`。
4. **Header / 抽屉 / 弹层**：公告条 32px + 主导航 56px = 88px sticky；**所有抽屉（菜单/搜索/购物车）宽度唯一为 `min(100vw, 360px)`**（375px 下 360px，与 §3.4 一致）；Modal 宽 `min(calc(100vw - 32px), 480px)`（375px 下 343px）；遮罩可点关闭、Esc 关闭、打开时锁定 body 滚动；Cookie 横幅底部全宽、按钮纵向全宽且不遮挡主 CTA。
5. **图片与性能**：`next/image` 必填 `sizes`（如 PLP 卡片 `(max-width: 767px) 50vw, 33vw`、PDP 主图 `(max-width: 767px) 100vw, 60vw`），固定 `aspect-ratio` 防 CLS；Hero 图 `priority` + `fetchPriority="high"`，非首屏图 `loading="lazy"`；目标移动端 Lighthouse 性能 ≥ 85、LCP ≤ 2.5s、CLS ≤ 0.1（T404/G4）。
6. **可访问性**：`:focus-visible` 在触屏与键盘均可见；语义化 landmark（header/nav/main/footer）、每页唯一 H1、标题层级不跳级；表单错误与购物车角标用 `aria-live`；axe 无 critical（T206）。
7. **i18n / 币种**：所有文案走 `next-intl` key，不硬编码英文；缺失 key 回退 en、禁止裸 key、CI 检查（`pnpm i18n:check`）与汇率表来源/更新/舍入/负责人见 §5.1；**MVP 语言/币种切换器为禁用占位**（Header、Footer、移动菜单统一，仅显示 `English · USD`，不可交互），不存在「币种切换仅影响展示」的可交互表述；`<html lang>` 由 W1 根布局按 `[locale]` 输出，`hreflang` / `alternates` / `canonical` / `sitemap` 只由 W5 输出、页面不重复声明（见 §5.2）。

---

## 7. 验收对照（T004 → T102 / G2）

- [x] 品牌色/字体/间距圆角 tokens 含具体值，可 1:1 映射为 CSS 变量与 Tailwind 配置
- [x] Button / Input / Card / Modal / Toast / Skeleton / Layout / Header / Footer 及 Accordion / Stepper / 免邮进度条 / 分页 / Chip 的风格、状态与可访问性明确
- [x] 所有前景/背景搭配逐项给出对比度数值且满足 AA（正文 ≥ 4.5:1、大字按 24px 常规 / 约 18.67px 粗体、UI 边界/图标 ≥ 3:1）；允许/禁用矩阵已用同一 WCAG 2.1 公式脚本全量复算至两位小数并统一，禁用搭配已列明并替换，控件边界（`--color-border-control`）对所有允许浅底 ≥ 3.17:1
- [x] 3 个参考站及具体借鉴点
- [x] 页面清单覆盖首页 / PLP / PDP / 购物车 / 结账 / 法务页，路由均带 `[locale]` 前缀；法务 7 页公开 URL `/[locale]/legal/<slug>` 与 `apps/web/src/app/[locale]/(legal)/legal/<slug>/page.tsx` 一一对应（见 §5 映射表），Support / Legal 页脚不重复挂链接
- [x] 375px 规则消除冲突：正文最小 15px 与 tokens 一致（含 376–767px 字阶与 H1 600 / H2 500 精确字重）、抽屉宽度唯一 `min(100vw, 360px)`、分类列数唯一（分类 1 列 / 商品 2 列）、PDP 首屏 CTA 在 375×667 下含 gap 堆叠核算可量化断言（≤ 550px 内容 + 余量 29px），与 G2 性能/可访问性门槛对齐
- [x] 与 D5 Stripe 托管收银台（无卡字段收集/校验）、T201 订阅占位（不收集邮箱）、D6 州税率表兜底（单一权威计税）一致；T207 结账字段/必填与格式/zod 错误映射/游客结账/失败重试见 §3.15；T205 i18n 兜底/CI/汇率表/切换器禁用占位见 §5.1；W1/W5 SEO 归属见 §5.2；退款承诺与 30 天退换均为待 W5/T401 法务确认的占位文案
- [ ] 后续 T102 预览页逐项核对无硬编码颜色，T206 在 375px 实测无横向滚动与对比度达标

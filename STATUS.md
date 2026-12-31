# STATUS.md · 每日状态快照

> 由 Muse 每日 09:30 更新；Codex 在阶段门复核。唯一事实源仍是 GitHub Issues / PR / `PLAN.md`。

## 2026-12-31 当前快照（基线 main@0f7e0334a1a5dea6977b4e4aa298b8e2341f46f1）

### 当前口径（以 PLAN v1.2 为准）

- 工程主门禁：绿。新 main 4 项检查 completed/success：Lint/typecheck/unit/build、PG16、Security、E2E（4/4）。
- 软上线：尚未放行、尚未上线；G2 未通过。CI 绿不等于 G2 通过或软上线放行。
- 计划：PLAN v1.2，2027-01-08 软上线——公开浏览、无交易、结账仅 `Coming soon`。
- 待决策：P1–P5 待用户拍板、C-11 上线前再定；支付整体暂停（无真实支付主体，不配 Stripe/PayPal 测试或 live 密钥；PR #52 仅休眠 Stripe Tax adapter）。
- 平台：Vercel / Neon / Cloudflare / Resend 仅历史候选，非已批准配置。
- 真实交易版上线日期未定。
- 生产指标：OPEN PR 0 ｜ 待复核 PR 0 ｜ 生产错误率 N/A（未部署，不编造生产指标）。

### 已交付（按 PLAN v1.2 校准范围，不扩张完成声明）

- 基础与契约：T002、T004、T005、T101、T102、T103、T104。
- 前台与测试：T201–T206、T208、T401 框架、T405、T406。
- 工程债与体验：依赖债 #73 收口、T404 / 购物车 CLS。
- 观测：P1-6 A 切片（PR #79）、T407 观测设计（PR #78）、T407-P1 A–G（PR #80–#92，G 终审 pass_with_gaps，不是完全通过）。
- Issue 修复：#60（PR #93）；仅覆盖 ≤767px，不称 768–1023px 已修。
- T000：部分完成，保留 OPEN（main 保护与 CI 已有，PR/Issue 模板与 CODEOWNERS 未全见）。
- T207：暂停，不计完成。

### 关键 PR → main SHA

- #49 967d0a103e32
- #50 d711888dfb90
- #51 ba70e4d5d6b5
- #54 749f0ae61643
- #55 9c92dc531cf3
- #56 bad68795fd36
- #57 6be1936c874f
- #58 795646d810d8
- #59 236865d23afc
- #61 bf6523a4998e
- #62 813cefbc8341
- #63 8333a960edfa
- #65 16ee796b16a5
- #67 400cbff30515
- #68 22c8f4b4d9ba
- #69 3e60c7d4e856
- #70 6011750879bf
- #71 78b4ada077ec
- #72 82fc5bd171e9
- #74 1d27733f9928
- #75 0824d84e57bb
- #76 1a0cf03bc9b3
- #77 32e7b97e8c24
- #78 a90d7dbc6006
- #79 37d0a3ea1559
- #93 0f7e0334a1a5

### 真实挂账（未完成，不得写成已完成）

- P1-6 B：必测 4/9 与两项 P2 后置；G2 不自动判过。
- T407 五项 P2：空 DSN / site 占位归 C-11 与 P5；otel optional-peer；dev console.warn；TRUST_PROXY_HEADERS 未登记；Admin 范围外。
- T404：真实 INP 未验证。
- #73 后 audit：残余 7 项 low/moderate，无 high/critical。

### 冻结项（冻结 / 待定 / 暂停，均非完成）

- 待定：P1–P5（待用户拍板）、C-11（上线前再定）。
- 冻结：支付主体、T402 / T403、T501 / T502 / T504、C-03 / T308。
- 暂停：真实 INP、非 en 前缀路由、T207 及支付 / 订单 / 退款 / 履约链路。
- 软上线四项待定：域名 / 公开范围、价格真实性、法务身份 / 联系邮箱、waitlist / Admin。

### Issue 台账（基线 main@0f7e0334）

- 基线：52 个 Issue、47 OPEN、5 CLOSED（#30 / #33 / #34 / #35 / #73 已关闭）。
- 裁决关闭 16 个：3, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 60, 64, 66。
- 关闭方式：裁决关闭/DSH 待执行（STATUS PR 合并且新 main CI 全绿后经 gh 关闭）；DSH 未执行前不得写成当前已 CLOSED，执行后应为 31 OPEN。
- 保留 31 个：1, 2, 4, 11, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 31, 32, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48。
- #60：仅覆盖 ≤767px，不称 768–1023px 已修。
- 下一专项：T105-EOL（Windows CRLF）。

## 2026-12-23（历史快照：初始化 + 决策定稿 + GitHub 初始化）

> 历史快照（仅存档，不代表当前状态；当前口径以上方 2026-12-31 快照为准）。

- 总体状态：绿（GitHub 已就绪，等外部账号开通）
- 已完成：`PLAN.md` v1.1、`STATUS.md`、`README.md` 已推送 GitHub `main`；33 个标签、7 个里程碑（M0–M6）、48 个任务 Issue（T000–T606）已创建；`main` 分支保护已开启（必须 PR、线性历史、禁止强推/删除、要求解决对话、可要求 CI）；附录 A 八项决策定稿（D1–D8，见 PLAN.md）
- 关键决定：品类=家居生活小件 DTC；首发美国/英语/USD；品牌名 Lumora；Stripe 为主；Vercel+Neon+Cloudflare+Resend；2027-01-08 上线
- 阻塞：外部账号待用户开通：Stripe 商户账号（live 密钥）、Vercel、Neon、Cloudflare、Resend（开发阶段可先用测试密钥与免费层）
- 下一步：T002 技术方案与 ADR-001、T005 数据契约 v1；T000 收尾（分支保护、模板、CODEOWNERS）

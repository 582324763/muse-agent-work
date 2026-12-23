# STATUS.md · 每日状态快照

> 由 Muse 每日 09:30 更新；Codex 在阶段门复核。唯一事实源仍是 GitHub Issues / PR / `PLAN.md`。

## 2026-12-23（初始化 + 决策定稿 + GitHub 初始化）

- 总体状态：绿（GitHub 已就绪，等外部账号开通）
- 已完成：`PLAN.md` v1.1、`STATUS.md`、`README.md` 已推送 GitHub `main`；33 个标签、7 个里程碑（M0–M6）、48 个任务 Issue（T000–T606）已创建；附录 A 八项决策定稿（D1–D8，见 PLAN.md）
- 关键决定：品类=家居生活小件 DTC；首发美国/英语/USD；品牌名 Lumora；Stripe 为主；Vercel+Neon+Cloudflare+Resend；2027-01-08 上线
- 未完成：`main` 分支保护未开启（当前 token 缺 Administration 写权限，需网页手动或补授权）
- 阻塞：外部账号待用户开通：Stripe 商户账号（live 密钥）、Vercel、Neon、Cloudflare、Resend（开发阶段可先用测试密钥与免费层）
- 下一步：T002 技术方案与 ADR-001、T005 数据契约 v1；T000 收尾（分支保护、模板、CODEOWNERS）

## 指标（上线前）

- CI 通过率：— ｜ 打开 PR 数：— ｜ 待复核数：— ｜ 生产错误率：—

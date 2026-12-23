# muse-agent-work · Lumora 跨境电商独立站

> 面向美国市场的家居生活小件 DTC 独立站（工作品牌名 **Lumora**，目标域名 `lumora.shop`）。目标上线日期：**2027-01-08**。

## 先读这两份

- [PLAN.md](PLAN.md) — 执行与监督蓝图：01 任务大纲 / 02 执行窗口 / 03 监工规则 / 04 终审与部署 / 05 GitHub 对齐（含 44 项任务 Backlog）
- [STATUS.md](STATUS.md) — 每日状态快照（Muse 每日 09:30 更新）

## 角色

| 角色 | 职责 |
|---|---|
| **Codex** | 总控、终审、唯一合并 `main`、打 tag、部署上线 |
| **WorkBuddy W1–W5** | 执行窗口：W1 商城前台 / W2 核心域与数据 / W3 交易与履约 / W4 运营后台 / W5 质量·SEO·合规 |
| **Muse** | 监工巡检：每 30 分钟巡检、验收、每日 `STATUS.md`、异常升级 |
| **用户** | 支付/域名/预算/上线时间决策；开通外部账号 |

## 协作规则（摘要）

- GitHub 是唯一事实源：任务状态、验收结论、决策记录只认 Issue / PR / `PLAN.md`。
- 分支：`wb/w<N>/<任务号>-<slug>` → PR → Muse 复核（`status:verified`）→ Codex 终审 Squash merge `main`。
- 执行与复核分离：复核方必须与执行方不同 agent，且 `permission=read_only`。
- 密钥、token、真实客户数据不入库、不入日志。
- 变更：范围/排期/架构变更走 PR 修改 `PLAN.md`，Codex 批准生效。

## 目录结构（规划）

```
apps/web  apps/admin  packages/{core,db,integrations,ui,config}  tests/e2e  docs/
```

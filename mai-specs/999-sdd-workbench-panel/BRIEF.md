# 999: SDD 工作台侧边栏

| 项 | 值 |
|---|---|
| Phase | draft |
| Profile | standard |
| 优先级 | P1 |
| 负责人 | wanglu |
| 目标日期 | 待填 |
| 涉及子系统 | client/experimental/packages |

## 一句话描述

在 DSH Web 客户端侧边栏提供 mai-specs Feature 导航：浏览 Feature 清单与阶段、打开规格文档、新建 Feature、推进阶段并同步 ROADMAP。

## 背景

DSH 项目使用 mai-specs 管理 SDD 规格（BRIEF、PRD、技术设计、测试计划）。当前只能通过文件树和命令行查看 Feature 状态与文档，缺少在工作界面内集中导航的入口，导致切换需求、判断阶段和打开产物成本较高。

## 关键决策

- 产品形态采用 DSH Web 客户端侧边栏主面板，不另做独立页面（2026-11-28）。
- MVP 含浏览、打开文档、新建 Feature、推进阶段与编辑 ROADMAP；Profile 档位在本期只读（2026-11-28）。
- 规格档位 standard；有效需求来源为 [`spec/PRD.md`](spec/PRD.md)（2026-11-28）。
- 阶段与元数据变更固定先写 BRIEF、再写 ROADMAP，中断时以「索引待同步」提示并可重试（PRD BR-05）。
- 技术方案采用单个双端插件包 + 可选 bundle，Host 侧用 `ctx.fs` 版本守卫写文件，列表由单一 `follow` 流驱动（技术方案 D1–D10，2026-11-28）。
- 本期只支持本地 Host 的 Workspace 路径；远程/SSH Workspace 显示读取错误（技术方案 D8、R6）。
- 写入参与 `mai-specs/.feature-init.lock` 与 `my-create-feature` 互斥；部署级 `read-only` 下整体只读（技术方案 D9、D10）。
- 技术设计拆为 T1–T8 八项任务，待方案评审后再安排测试计划与实现（2026-11-28）。
- 设计评审首轮“需要修改”（5 项 P1）已修正，第二轮复评通过；下一步为测试计划与实现（2026-11-28）。
- 测试计划已编写但未执行；两处冲突按“当前 AC 原样实现”决定：Q-01 选定目标后被并发创建返回目录冲突（扫描时已占用仍按 BR-02 跳过），Q-02 未知 Phase 仍可编辑标题/优先级/说明；设计与测试计划已同步（2026-11-28）。
- 进入实现阶段，按 T1–T8 顺序推进；Phase 保持 draft，由编排者决定推进（2026-11-28）。
- 实现已完成并自检：新建改用 `appendRow`（`moveRow` 只接受既有行），快照增加 `specsExist` 区分 C-12/C-13，双端构建与 39 个前端/后端测试通过；偏差与原因见代码设计附录第 9 节（2026-11-28）。

## 上下文索引

- [素材索引](context/_INDEX.md)
- [PRD](spec/PRD.md) — 产品规格，含 FR/BR/AC 与 UI 线框（2026-11-28）
- [技术方案](design/TECH_DESIGN.md) — 架构、模块、风险与任务分解（2026-11-28）
- [代码设计附录](design/CODE_DESIGN.md) — 类型、解析器、写入编排、watcher 与客户端骨架（2026-11-28）
- [设计评审](review/design_review.md) — 首轮需要修改，第二轮复评通过；P2-8 延后、N-1/N-2 实现时注意（2026-11-28）
- [测试计划](test/TEST_PLAN.md) — 27 个 TC，覆盖 17 条 AC、评审新增 5 场景与 P2 场景；未执行（2026-11-28）

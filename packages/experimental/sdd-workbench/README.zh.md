---
description: "在 Web 侧边栏浏览、打开并编辑 mai-specs Feature，支持阶段推进与 ROADMAP 同步。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-sdd-workbench

[English](README.md) | 中文

## 概述

在 Web 侧边栏新增 **my-ai-infra 工作台** 入口，读取当前 Workspace 的 `mai-specs/`。它按 ROADMAP 分区列出 Feature，展示每个 BRIEF 的阶段、Profile 与优先级，以只读方式打开登记的产物；按 `my-create-feature` 的编号与文件契约新建 Feature；推进阶段或编辑元数据时同步 `ROADMAP.md`。该 bundle 默认关闭，出现在「插件 → 更多」中。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

打开 **插件 → 更多**，启用 **my-ai-infra 工作台**。左侧栏出现入口，点击后主列显示工作台。

- 在头部选择 Workspace。默认取包含当前主会话的 Workspace，否则取列表首项。
- 可按编号、标题或说明搜索，并按阶段筛选。
- 打开 Feature 查看元数据与已登记产物；缺失产物显示「未创建」。
- **新建 Feature** 会写入 `NNN-slug/BRIEF.md`、`context/_INDEX.md`，并在 `ROADMAP.md` 的「规划中」追加一行。
- 阶段变更先写 BRIEF，再写 ROADMAP；第二步失败时面板提示「索引待同步」并提供修复。
- 标题、优先级与 ROADMAP 说明可编辑；Profile 只读。

写入会参与 `mai-specs/.feature-init.lock`，因此面板与 `my-create-feature` 不会同时初始化。`DSH_PERMISSION_MODE=read-only` 下所有写入都会被拒绝。

<a id="understand-the-implementation"></a>
## 理解实现

本包是一个双端插件。Host 半注册 `sddWorkbench` Remote：每个 Workspace 一条 `follow` 流、一个文档读取方法和四个写入方法。读取走 `ctx.fs` 并拒绝符号链接；写入显式使用以目标 Workspace 为根的 `workspace-write` 策略，避免回退到 base 组合的 agentless 根目录。每次替换都携带上一帧观察到的 `FsVersion`，外部修改会变成 stale 结果而不是覆盖。

格式层按行处理：BRIEF 的元数据行与 H1 原地替换；ROADMAP 行按表头文字解析（四列或五列），在分区之间移动，并按初始化脚本的转义规则渲染。单行读取失败只标记该行，不影响整个列表。浏览器半注册一个 `sidebar.panellist` 入口与一个 `main` 面板，保留最后一帧完整快照，并在手动刷新或窗口重新获得焦点时重开流。

<a id="further-exploration"></a>
## 进一步探索

- [`mai-specs/_templates`](../../../mai-specs/_templates) — Feature 布局、BRIEF 与 ROADMAP 模板。
- [`my-create-feature`](../../../.claude/skills/my-create-feature) — 本面板复刻的编号、锁与文件契约。
- [`@deepseek-ai/dsh-api-workspace-controller`](../../api/workspace-controller) — Workspace 身份与访问控制。

<a id="model-experience"></a>
## 模型体验

本包不新增工具、提示词段落或模型可见文本。它读写的文件与 Agent 通过 `ctx.fs` 看到的是同一份；Agent 的并发修改会表现为 stale 写入或新帧，不会被静默覆盖。

## 已知限制与后续工作

- 仅支持本地 Host 的 Workspace；远程或 SSH Workspace 路径无法通过本面板读取。
- watcher 覆盖 `mai-specs/`、`ROADMAP.md` 与每个 Feature 目录的直接子项。`spec/`、`design/` 中新增的产物不会触发事件，需要手动刷新。
- Markdown 以纯文本展示，因为客户端包没有可复用的 Markdown 渲染器。
- 中断遗留的 `.feature-init.lock` 不会自动清除，与初始化脚本规则一致；需要人工处理。
- 第二次写入失败时 BRIEF 已更新并返回 `index-out-of-sync`；两个文件之间没有事务。

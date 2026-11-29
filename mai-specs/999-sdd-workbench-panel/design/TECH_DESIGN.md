# SDD 工作台侧边栏 技术方案

> Feature：999 | 有效需求来源：[spec/PRD.md](../spec/PRD.md) | Profile：standard | 模板：`mai-specs/_templates/TECH_DESIGN.tmpl.md` | 代码基线：master@4b399c39a6 | 状态：草案

## 需求依据与验收

需求来源为 [PRD](../spec/PRD.md)（standard 档位），本次设计覆盖其 12 条 FR、10 条 BR、5 条 NFR 与 17 条 AC。设计必须满足的用户路径：

1. 在侧边栏打开 SDD 面板，按当前 Workspace 浏览 Feature 清单与阶段（FR-01～FR-04，AC-01～AC-04）。
2. 打开 PRD/设计/测试计划等产物，只读查看（FR-05，AC-05）。
3. 新建 Feature，编号、目录、BRIEF、ROADMAP 结果与 `my-create-feature` 一致（FR-06，AC-06、AC-07）。
4. 推进/回退阶段并同步 ROADMAP，中断可提示并恢复（FR-07、FR-09，AC-08、AC-09、AC-11）。
5. 编辑标题、优先级、说明，外部修改冲突不覆盖（FR-08、FR-10，AC-10、AC-17）。
6. 空、错误、只读、无 Workspace、未知 Phase 状态（FR-11，AC-12、AC-15、AC-16）。
7. 键鼠可访问、中英文完整（FR-12，AC-14）。

不做范围沿用 PRD 第 7 节：不编辑规格正文、不调用模型生成内容、不执行 git、不支持跨 Workspace 汇总、不支持远程/SSH Workspace（见 D8）。

## 1. 方案概述

### 1.1 设计目标和设计原则

- **目标**：用一个可选 DSH 插件完成上述闭环，面板与 Host 各占一半，不引入新的存储、消息总线或后台常驻服务。
- **复用既有能力**：
  - 侧边栏 `sidebar.panellist` 与主面板 `main` keyed slot（`packages/client/ui-sidebar`、`ui-layout`）。
  - `remote.workspace.follow()` 暴露的 `WorkspaceView.path` 与 Host `ctx.workspaceRegistry.get(id)`。
  - Host `ctx.fs`：`resolve`/`lstat`/`stat`/`readText`/`listDir`/`watch`/`writeText`（含 `replaceIfVersion`）/`deleteFile`。
  - `TypertRemoteService` 的 `@Remote` 与 `@Remote({ mode: 'stream' })`。
  - 现有 locale、`ui-primitives`、Toast、确认对话框与 Markdown 渲染。
- **原则**：先满足当前验收的最小复杂度；文件改写只动目标行，保留人工批注、列形态与行尾；跨文件写入不做假事务，以明确的中间状态和修复动作代替。

### 1.2 整体架构

```mermaid
flowchart LR
    subgraph Browser["Web Client（客户端半）"]
        NAV["sidebar.panellist<br/>SDD 图标"]
        PAGE["main keyed slot<br/>WorkbenchPage"]
        STORE["WorkbenchStore<br/>列表/详情/草稿/版本"]
        NAV --> PAGE --> STORE
    end

    subgraph Host["Host（宿主半）"]
        REMOTE["SddWorkbenchController<br/>TypertRemoteService"]
        QUEUE["WorkspaceWriteQueue<br/>同 Workspace 串行"]
        REPO["FeaturesRepo<br/>解析与渲染"]
        WATCH["WatcherHub<br/>fs.watch + 轮询降级"]
        REMOTE --> QUEUE --> REPO
        REMOTE --> WATCH
    end

    subgraph Disk["Workspace 文件"]
        ROADMAP["mai-specs/ROADMAP.md"]
        LAYOUT["mai-specs/FEATURE_LAYOUT.json"]
        FEAT["mai-specs/NNN-slug/<br/>BRIEF.md、spec/、design/…"]
    end

    STORE -- "remote.sddWorkbench" --> REMOTE
    REPO --> ROADMAP & LAYOUT & FEAT
    WATCH --> ROADMAP & FEAT
    HOSTREG["ctx.workspaceRegistry<br/>ctx.fs"] --> REMOTE
```

新增一个双端包 `packages/experimental/sdd-workbench`（npm 名 `@deepseek-ai/dsh-sdd-workbench`），Host 半提供 Remote 与文件读写，Client 半提供面板。该包同时是一个可选 bundle，默认关闭，在 Plugins 页开启后出现。

### 1.3 关键决策与 Review 索引

| 决策 | 推荐及理由 | 代价与备选 | 待判断事项/确认状态 | 详情 |
| ---- | ---------- | ---------- | ------------------- | ---- |
| D1 单包双端，而非 Host/Client 分包 | 与 `client-ui-cot-translation` 同构；一个 Remote 命名空间、一套类型、一次装配 | 包内目录增多；备选是拆成 `sdd-workbench` + `client-ui-sdd-workbench`，多一个包但边界更硬 | 待评审 | §1、§8 |
| D2 面板按 Workspace，而非按 Session | 无会话也能浏览；天然匹配 `mai-specs/` 的项目级语义 | 需要 `workspaceId` 参数与 Host 解析；备选是按 Session 所属目录隐式定位 | 待评审 | §7、§8 |
| D3 用 `ctx.fs` + `replaceIfVersion`，不自写原子写 | 复用统一错误码、CAS 与未来后端；写入语义集中在一处 | `ctx.fs` 无 `rmdir`，失败回滚会留空目录；备选是 `dsh-atomic-write`，但会绕过后端抽象 | 空目录残留已列为风险 R5 | §4、§5 |
| D4 列表由 Host 单一 `follow` 流 + 文件监听 | 满足 2s 刷新；多标签页共享一次扫描 | 需要 watcher 生命周期与降级轮询；备选是客户端轮询，简单但空转 | 待评审 | §6 |
| D5 按行渲染 + 全文 CAS 写回，不用 patch | 保留批注、4/5 列差异、行尾与既有格式 | 解析器必须覆盖真实格式；备选是 `editText` 单行替换，但跨分区移动需要两次写入 | 待评审 | §2、§3 |
| D6 不新增 Remote 权限策略 | 方法携带 `workspaceId`，沿用 `workspace` 资源；非 owner 默认拒绝，安全默认 | 非 owner 无法使用；需要时再注册策略 | 待评审 | §7 |
| D7 双文件写入不做跨文件事务 | 与阶段契约“先 BRIEF 后 ROADMAP”一致；部分成功是产品可解释状态 | 需要 `index-out-of-sync` 结果与修复动作 | 已按 PRD BR-05 设计 | §4、§5 |
| D8 MVP 仅支持本地 Host 的 Workspace 路径 | 根 `ctx.fs` 是本地文件系统语义的 `fs-sandbox`；与现有 Web/Desktop 默认部署一致 | 远程/SSH Workspace 显示读取错误；触发条件：出现远程工作区需求时改为跟随会话的 fs/provider | 待评审 | 见 R6 |
| D9 写入显式传 `workspace-write` + 目标 Workspace 根，并尊重部署级 `read-only` | base 组合挂载 `fs-sandbox`，省略 policy 时 agentless 回退根是 `process.cwd()`，与 Workspace 路径不一致会被拒；部署默认模式是运维意图，面板不应绕过 | 面板是用户发起的 Host 动作，按目标 Workspace 收窄，但不沿用会话级模型沙箱模式；`ctx.get('sandboxPolicy')?.defaultMode === 'read-only'` 时整体只读；备选是拒绝所有非 `danger-full-access` 部署 | 已按评审 P1-5 修正；会话级只读模式不参与本判断 | §4、§5、§2.3.2 |
| D10 写入参与 `mai-specs/.feature-init.lock` | `my-create-feature` 用该目录锁串行化创建与 ROADMAP 写入；面板不参与时脚本可能用旧快照覆盖面板的行 | 本地 `node:fs` 获取同一锁（D8 已限定本地）；`EEXIST` 返回可恢复的 `locked`；崩溃残留锁沿用脚本规则，不自动移除 | 已按评审 P1-3 修正；锁竞争写入 AC-11 | §2.3.2、§5 |

减法检查：删除 WatcherHub 后改用面板焦点刷新，AC-13 的 2s 目标不成立，保留；删除 `repairIndex` 后 AC-03、AC-11 无法恢复，保留；删除 `readOnly` 预判后 AC-12 的“按钮禁用”不成立，保留（实现为尽力而为的提示，写入仍以 Host 为准）。

## 2. 详细设计方案

### 2.1 核心结构设计

#### 2.1.1 数据结构设计

模块与类型全部放在 [代码设计附录](CODE_DESIGN.md) 第 1 节。主文只固化以下不变量：

- `FeatureId` 是三位数字字符串（`000`–`999`）；目录名固定 `NNN-slug`，slug 为 `^[a-z0-9]([a-z0-9-]*[a-z0-9])?$` 且 ≤64。
- `FeatureRow` 是列表与详情共用的快照：编号、slug、标题、原始 Phase、Profile、优先级、一句话描述、ROADMAP 分区、索引一致性、BRIEF/ROADMAP 版本、产物状态、不可读原因。
- 所有写入请求都携带 `expected.briefVersion` 与 `expected.roadmapVersion`；版本来自上一次快照或写入结果，Host 不信任客户端时间戳。
- `Phase` 枚举为 `draft|ready|dev|review|done`；未知值原样进入 `phase` 字段，`recognized: false`，不参与写入。
- 产物路径来自 `FEATURE_LAYOUT.json` 的 `artifacts`；缺失/坏布局时使用默认五个路径，并在 `diagnostics.layout` 中报告。
- 索引一致性 = BRIEF 的 Phase/Profile/优先级/标题 与 ROADMAP 行的分区/规格/优先级/标题是否一致；以 BRIEF 为准。

#### 2.1.2 数据流设计

**读取链路**：面板解析目标 Workspace → 调用 `follow(workspaceId)` → Host 建立/复用一个 `WatcherHub`，扫描 `ROADMAP.md`、`FEATURE_LAYOUT.json` 与每个 `NNN-slug/BRIEF.md` → 发送 baseline → 文件变化后 150ms 去抖重建完整快照 → 发送 update。客户端不合并增量，始终以最后一帧为准。

**写入链路**：

```mermaid
sequenceDiagram
    participant U as 用户
    participant C as Client Store
    participant R as Remote
    participant Q as WriteQueue
    participant F as ctx.fs
    participant W as WatcherHub

    U->>C: 确认阶段变更
    C->>R: setPhase(workspaceId, id, phase, expected)
    R->>Q: run(workspaceId)
    Q->>F: stat/read BRIEF、ROADMAP
    alt expected 不匹配
        F-->>Q: 版本不同
        Q-->>C: { status: 'stale', file }
    else 一致
        Q->>F: writeText(BRIEF, replaceIfVersion)
        Q->>F: writeText(ROADMAP, replaceIfVersion)
        alt ROADMAP 失败
            Q-->>C: { status: 'index-out-of-sync', feature }
        else 成功
            Q-->>C: { status: 'applied', feature }
        end
    end
    W-->>C: 下一帧（最终一致）
```

失败路径：BRIEF 写失败 → 无变更；ROADMAP 写失败 → BRIEF 已更新，返回 `index-out-of-sync`，客户端显示 C-19 并允许重试 `repairIndex`；新建失败 → 尽力删除已写文件并报告残留目录。

#### 2.1.3 接口设计

Remote 命名空间 `sddWorkbench`，方法签名与错误码见 [代码设计附录](CODE_DESIGN.md) 第 1、7 节。摘要：

| 方法 | 输入 | 成功输出 | 可预期失败 |
| ---- | ---- | -------- | ---------- |
| `follow`（stream） | `workspaceId` | `FeatureListFrame`（baseline/update） | 读取错误写入帧的 `diagnostics`；流不中断 |
| `readDocument` | `workspaceId`、`featureId`、`artifactId` | 路径、文本、版本、字节数 | `not-found`、`too-large`、`invalid-input` |
| `createFeature` | `workspaceId`、标题、slug、优先级、Profile、描述、背景 | `{ status:'created', feature }` | `invalid-input`、`conflict`、`legacy-numbering`、`number-space-exhausted`、`read-only`、`locked`、`io`（含残留目录） |
| `setPhase` | `workspaceId`、`featureId`、目标 Phase、两个版本 | `applied` / `index-out-of-sync` / `stale` | 同上（含 `locked`） |
| `updateMeta` | `workspaceId`、`featureId`、标题/优先级/说明、两个版本 | 同上 | 同上 |
| `repairIndex` | `workspaceId`、`featureId`、`roadmapVersion` | `applied` / `stale` | 同上 |

权限：所有方法都携带 `workspaceId`，API Gateway 按已注册的 `workspace` 资源类型解析并调用 `remoteAccess`。本包不注册策略，因此非 owner 默认拒绝；owner 不受影响。客户端用 `useWorkspaceAccess(workspaceId, 'sddWorkbench/follow')` 决定是否渲染面板内容。

### 2.2 配置变更

无配置变更。使用模块常量而非新增配置项：

| 常量 | 值 | 理由 |
| ---- | -- | ---- |
| `MAX_BRIEF_BYTES` | 256 KiB | 单文件解析上限，读取前检查，超出标记该 Feature 不可读，不中断整个列表 |
| `MAX_ROADMAP_BYTES` | 4 MiB | 索引文件读取上限；超出时按“ROADMAP 不可用”降级为 `unlisted` 并记录诊断 |
| `MAX_DOCUMENT_BYTES` | 1 MiB | 只读预览上限，避免一次把超大文档送进浏览器 |
| `MAX_FEATURES` | 1000 | 与编号空间一致；超过时 `diagnostics` 报告并只展示前 1000 个 |
| `WATCH_DEBOUNCE_MS` | 150 | 合并同一批文件事件 |
| `POLL_INTERVAL_MS` | 2000 | watcher 不可用时的降级轮询，对应 NFR-02 |

### 2.3 分模块详细设计

#### 2.3.1 文件格式层（Host）

文件：`src/host/brief.ts`、`src/host/roadmap.ts`、`src/host/layout.ts`、`src/host/numbering.ts`。

- `parseBrief(text)` 识别 H1 `# NNN: 标题`、首个两列元数据表（`| 项 | 值 |`）与 `## 一句话描述` 后的首段；只读取需要的字段，保留其余原文。
- `renderMeta(text, 'Phase' | '优先级', value)` 与 `renderTitle(text, title)` 通过“定位行号 + 替换该行”实现，保留缩进、列宽、行尾与其他行；目标行不存在时返回 `invalid-brief`，不追加。
- 所有用户输入先经过统一清洗，再进入渲染：`sanitizeInline` 把 CR/LF/连续控制字符折叠为单个空格并 trim，用于标题与元数据值；`escapeCell` 依次转义 `\`、`|`、换行（`<br>`），用于 ROADMAP 单元格；链接文字额外转义 `[`/`]`。与初始化脚本的 `table()` 规则一致，避免两个写入者产生不同格式（评审 P1-4）。
- `parseRoadmap(text)` 按 H2 分区切分，识别 5 列（需求/标题/规格/优先级/说明）与 4 列（需求/标题/优先级/说明）表头；行以 `| NNN | [标题](NNN-slug/BRIEF.md) | … |` 识别，缺少链接的行不视为 Feature。
- `renderRoadmap` 的移动算法：从原分区删除该行；按目标表头形态渲染（5 列直接填；4 列在说明前加 `规格：{profile}；`）；插入目标表最后一行之后；目标分区缺失时以 5 列新建。所有操作基于原始行数组，最后用原文件的 EOL 重新拼接。
- `parseLayout(text)` 读取 `artifacts`；JSON 解析失败或结构不合法时返回默认五个路径并设置 `diagnostics.layout`。
- `nextFeatureId(existing)` 复刻初始化脚本：收集目录名 `^\d{3}-(.+)$`、ROADMAP 的 `| NNN |` 与 `NNN-slug/BRIEF.md` 链接；`lowest` 最小已用编号，`next=(lowest+999)%1000`，循环跳过占用；出现 `Feature-` 旧编号直接拒绝。

审查重点：4/5 列混排、CRLF、分隔行、行内 `|` 转义、重复编号、空分区、目标行不存在。

#### 2.3.2 写入编排（Host）

文件：`src/host/operations.ts`、`src/host/queue.ts`。

- `WorkspaceWriteQueue.run(workspaceId, fn)`：同 Workspace 串行，跨 Workspace 并行；队列项随请求结束释放。
- 所有写操作先做部署只读检查：`ctx.get('sandboxPolicy')?.defaultMode === 'read-only'` 时直接返回 `read-only`，在任何目录或锁创建之前退出，避免只读部署留下空 `mai-specs/`。
- 通过只读检查后获取 `mai-specs/.feature-init.lock`，`finally` 释放；`EEXIST` 返回 `RemoteError('sddWorkbench/locked')`，由客户端显示 C-23。锁用本地 `node:fs.mkdir/rmdir` 实现（D8 已限定本地），与 `my-create-feature` 精确互斥；崩溃残留锁沿用脚本规则，不自动移除。`createFeature` 允许锁创建顺带建立缺失的 `mai-specs/`；其余写操作要求 `mai-specs/` 已存在。
- 所有写操作显式传 `SandboxExecutionPolicy = { mode: 'workspace-write', workspaceRoot: <Workspace.path> }`。base 组合的 `ctx.fs` 是 `fs-sandbox`，省略 policy 时回退到 `process.cwd()` 作可写根，目标 Workspace 常在其外会被 `FS_SANDBOX_DENIED` 拒绝。该策略把面板写入限制在目标 Workspace 内，不沿用会话的模型沙箱模式（面板是用户动作，不是模型工具；Review 点见 D9）。
- `readWorkspaceFiles`：`resolve` → `lstat` 拒绝符号链接 → `stat` 取版本并检查 `size <= MAX_BRIEF_BYTES`（超出直接标记不可读，不 `readText`）→ `readText`。
- 新建的 BRIEF 与初始化脚本结构一致，但负责人固定写 `待填`（Host 不读取 git 配置，避免新增 subprocess 依赖）；用户可在面板外修改。
- `createFeature`（在初始化锁内执行步骤 2–6）：
  1. 校验 workspace 存在、输入合法。
  2. 读 ROADMAP（缺失则用默认模板）与布局，分配编号。
  3. `writeText(BRIEF, { kind:'createIfAbsent' })`；`FS_NOT_OBSERVED` 表示目标目录在编号选定后被并发创建，返回 `conflict` 并提示目录冲突（AC-07），不覆盖、不改用其他编号。扫描阶段已经占用的编号仍按 BR-02 跳过。
  4. `writeText(context/_INDEX.md, { kind:'createIfAbsent' })`。
  5. `writeText(ROADMAP, { kind:'replaceIfVersion' | 'createIfAbsent' })`。
  6. 步骤 3/4 之后失败：按写入结果版本 `deleteFile` 回滚，尽力而为；回滚失败返回 `io` 并在 details 中带残留路径。空目录不参与列表（只有含 BRIEF.md 的目录才是 Feature），但会占用编号，风险 R5。
- `setPhase`/`updateMeta`：读两文件 → 校验 expected → 写 BRIEF → 写 ROADMAP；第二步失败返回 `index-out-of-sync`，不抛异常。BRIEF 写入成功但 ROADMAP 失败时，快照中该 Feature 立即变成“索引待同步”。
- `updateMeta` 在 Phase 未知时仍允许编辑标题/优先级/说明（AC-16）：目标分区取 ROADMAP 现有行所在分区；行不存在时只写 BRIEF、不写 ROADMAP。`repairIndex` 仍拒绝未知 Phase，因为无法推导目标分区。
- `repairIndex`：只读 BRIEF 作为真源，重写 ROADMAP 的目标行（分区/规格/优先级/标题），不动其他行；用于 AC-03 与 AC-11 的恢复。
- 错误映射：`FS_PERMISSION_DENIED`/`FS_SANDBOX_DENIED` → `read-only`；`FS_STALE_VERSION` → `stale`；`FS_NOT_FOUND` → `not-found`；其余 → `io` 并保留原始 code 于 details。

#### 2.3.3 监听与快照（Host）

文件：`src/host/watcher.ts`、`src/host/snapshot.ts`。

- 每个活跃 Workspace 一个 `WorkspaceWatcher`，由 `follow` 的首个订阅者创建，最后一个订阅者离开时关闭（`await close()`）。
- 监听集合：`mai-specs/`（直接子项，缺失时按“观察创建”挂载）、`ROADMAP.md`、每个 `NNN-slug/` 目录（直接子项）。目录 watch 覆盖直接子文件（含 `BRIEF.md`）的原地修改；`spec/` 等更深层产物的新增不触发目录事件，由面板聚焦或手动刷新重开 `follow` 补齐（见 §2.3.5）。
- `buildFrame` 把“`mai-specs/` 不存在”视为正常空帧（`features: []` + 诊断），捕获 `FS_NOT_FOUND`，不拒绝流；ROADMAP 只解析一次，解析失败时传 `undefined` 并让所有行 `section='unlisted'`，不逐行抛错。
- 任一事件触发 150ms 去抖重建：重新扫描 + `stat` 产物 + 检测只读提示，生成完整 `FeatureListFrame`；若没有变化则不发帧（按 `roadmapVersion + 每项 briefVersion + 产物存在性` 生成指纹）。
- 监听集合在每帧重建后 reconcile：新增 Feature 目录补 watch，删除的关闭。
- 任一 `watch` 初始化拒绝 → 标记 `degraded`，改为 2s 轮询；轮询在无订阅者时停止。`follow` 不因单个文件不可读而中断。
- 只读判定：`ctx.get('sandboxPolicy')?.defaultMode === 'read-only'` 或本地 `node:fs.access(W_OK)` 失败（仅本地路径；不可判定时取部署结论）时 `readOnly = true`。前者是权威部署策略，后者是 UI 提示；写入仍以 `ctx.fs` 错误为准。
- 产物修改时间：`ctx.fs` 不暴露 mtime，MVP 仅在本地方路径上用 `node:fs.stat` 补充 `modifiedAt`；不可用时该列省略，存在性与大小仍来自 `ctx.fs`。这是 D8 本地限制的一部分。
- 首次构建以 8–16 的有界并发读取 BRIEF（单文件上限 256 KiB），产物只 `stat` 不读正文；100 个 Feature 的目标为 ≤1s（NFR-01）。

#### 2.3.4 Remote 服务（Host）

文件：`src/host/service.ts`、`src/types.ts`。

- `SddWorkbenchController extends TypertRemoteService`，`static inject = ['typert', 'workspaceRegistry', 'fs']`；`ctx.get('sandboxPolicy')` 为可选依赖，用于读取部署级 `readOnly`。构造时 `super(ctx, 'sddWorkbench', { namespace: 'sddWorkbench' })`。
- 每个方法先 `pathsOf(workspaceId)`（`workspaceRegistry.get` + `fs.contains` 校验），再进入队列与初始化锁。
- `follow` 是 async generator：`acquire` 后 `yield* hub.frames(signal)`，`finally` 中 `release`。
- 错误统一为 `RemoteError`，code 与 details 在 `types.ts` 的 `RemoteErrorDetailsMap` 中声明，客户端可穷举；新增 `sddWorkbench/locked`（details 带 `lockPath`）与 `sddWorkbench/read-only`。
- 不写日志中的文件内容；错误日志只带路径、Feature id 与错误码。

#### 2.3.5 客户端面板

文件：`src/client/index.ts`、`src/client/store.ts`、`src/client/WorkbenchPage.tsx`、`src/client/FeatureList.tsx`、`src/client/FeatureDetail.tsx`、`src/client/DocumentView.tsx`、`src/client/CreateFeatureDialog.tsx`、`src/client/PhaseDialog.tsx`、`src/client/useMainSession.ts`。

- `apply` 中注册两个槽位：`sidebar.panellist`（图标 + 标签，`order: 15`）与 `main`（`key: PANEL_ID`，`store` 按 `StoreDecl` 提供共享 handle 或 `create()` 工厂）。
- Workspace 选择：组件通过 `useWorkspaces` 取得列表；`useMainSession` 订阅 `ctx.uiSession.adapter.current`，读取 `StandardSourceBinding.key`（不是 `sessionId`）得到主会话 id；默认 `workspaceId = 显式选择 ?? 包含主会话的 Workspace ?? 列表首项`。无 Workspace 时不发请求，显示 C-11。
- `WorkbenchStore`：持有 `workspaceId`、`selectedFeatureId`、`query`、`phaseFilter`、`frame`、`status`、`document`、草稿与错误；订阅 `follow` 流，帧到达时保留当前选中项与滚动位置。切换 Workspace 时关闭旧流、清空详情；流失败或结束进入错误态（C-15），不做自动重连，用户点「重试」后重开。
- 刷新：手动刷新按钮与面板重新获得焦点时关闭并重开 `follow`，以新 baseline 补齐深层目录中新增的产物；当前选中项与滚动位置保留。
- 写入：表单保存时发送快照中的两个版本；收到 `stale` 保留草稿并显示 C-18；收到 `index-out-of-sync` 显示 C-19 并提供 `repairIndex`；收到 `locked` 显示 C-23 并允许重试。`readOnly` 为真时禁用写操作。
- 打开文档：调用 `readDocument`，优先复用 `ui-renderer` 的 Markdown 渲染；只读，无保存控件。
- 可访问性：对话框复用 `ui-primitives` 的 Modal（焦点陷阱与返回）；列表使用 `role="listbox"`/`option` 或等价语义，方向键移动、Enter 打开；阶段与索引状态有文本标签。

#### 2.3.6 打包与装配

- 目录 `packages/experimental/sdd-workbench`，npm 名 `@deepseek-ai/dsh-sdd-workbench`，并登记到 `scripts/experimental-package-policy.ts` 的 `EXPERIMENTAL_PACKAGE_NAME_EXCEPTIONS`（新实验包必须无 `experimental-` 前缀）。
- 双端构建：`tsconfig.json` 聚合 `tsconfig.host.json` 与 `tsconfig.client.json`；`package.json` 导出 `.`、`./client`、`./remote`、`./typert`、`./locale/*.json`、`./src/*`。
- `dsh.client.inject` 至少包含：`api-remotes`、`api-session-controller`、`api-workspace-controller`、`client-connection`、`client-locale`、`client-ui-layout`、`client-ui-sidebar`、`client-ui-workspace`、`client-ui-primitives`、`client-ui-renderer`。
- 作为可选 bundle：提供 `cordis.patch.yml`（insert 一个 id 为 `sdd-workbench` 的行）与 `icon.svg`、`locale/en.json`、`locale/zh.json`；登记到 `packages/util/official-bundles/src/bundles.ts` 的 `OPTIONAL_BUNDLES`、`plugin-manager.ts` 的 `EXPERIMENTAL_BUNDLES` 与 `MORE_BUNDLES`；在根 `package.json` 的 `devDependencies` 增加 workspace 依赖。
- 默认关闭，用户在 Plugins → More 中开启；不改变 Web/Desktop 默认组合。

### 2.4 供评审的代码设计（for review check）

完整骨架见 [CODE_DESIGN.md](CODE_DESIGN.md)，覆盖：类型与错误码、编号分配、BRIEF/ROADMAP 行级解析与渲染、CAS 写入、新建回滚、阶段/元数据写入、WatcherHub、Remote 端点、客户端 store 与冲突处理。

主文需要重点 Review 的判断点：

1. 行级渲染是否覆盖真实 `ROADMAP.md` 的 4/5 列混排与 CRLF（`CODE_DESIGN.md` §2–§3）。
2. 新建时编号抢占与回滚的边界，是否可能留下被误认为 Feature 的目录（§4）。
3. 双文件写入的中间状态是否与 PRD BR-05、AC-11 一致，`repairIndex` 是否幂等（§5）。
4. watcher 的订阅生命周期、reconcile 与降级轮询是否无泄漏（§6）。
5. 客户端冲突路径是否保留草稿、是否会把 `readOnly` 提示当成真实权限（§7–§8）。
6. `ctx.uiSession.adapter.current` 作为当前会话来源是否可接受；若不可接受，退化为“列表首项 + 手动选择”（§8）。

## 3. 风险评估

| 风险与触发条件 | 影响 | 缓解措施 | 验证方式 |
| -------------- | ---- | -------- | -------- |
| R1 真实 ROADMAP/BRIEF 格式超出解析器假设（4/5 列混排、行内竖线、CRLF、缺失表头） | 列表漏项或写入破坏原文 | 行级渲染、只改目标行、解析失败只标记不写；用真实仓库文件做夹具 | 单元测试覆盖 4/5 列、CRLF、转义、缺失分区；用本仓库 `README`/现有文件快照回放 |
| R2 两文件写入中断 | BRIEF 与 ROADMAP 不一致 | 固定写入顺序；`index-out-of-sync` 结果 + `repairIndex`；列表以 BRIEF 为准并标记 | 故障注入（第二步用不可写文件）；AC-11 |
| R3 多进程同时新建 | 编号/目录冲突或 ROADMAP 行丢失 | 初始化锁 `.feature-init.lock` 与 `my-create-feature` 互斥；扫描阶段按 BR-02 跳过已占用编号；选定目标后被并发创建则按 AC-07 返回 `conflict`；ROADMAP CAS | 并发 create、面板 + 脚本并发、持锁拒绝三类测试；AC-07、AC-11 |
| R4 watcher 不支持或泄漏 | 列表不刷新/进程资源增长 | 降级 2s 轮询；引用计数关闭；last-subscriber 释放 | 不支持 watch 的 mock 后端；订阅/释放循环测试 |
| R5 新建失败回滚留下空目录（`ctx.fs` 无 rmdir） | 编号被永久占用 | 列表只认含 BRIEF.md 的目录；错误 details 返回残留路径；文档提示用户手工删除 | 回滚测试断言目录不含 BRIEF；风险记录 |
| R6 远程/SSH Workspace | 面板读取失败 | MVP 明确只支持本地路径；读取错误进入 C-15 | 远程路径测试断言错误态而非崩溃 |
| R7 只读判定与实际写入不一致（`access` 误判、部署策略变化） | 按钮状态与实际权限不符 | 部署 `read-only` 为权威；`access` 仅作提示；Host 仍以 `ctx.fs` 错误为准；写失败后更新提示 | AC-12 与权限失败用例；`DSH_PERMISSION_MODE=read-only` 启动用例；Windows `access(W_OK)` 未核验，需在实现时确认 |
| R8 大文件或超多 Feature | 首屏慢/内存高 | BRIEF 256 KiB（读前检查）、文档 1 MiB、1000 项上限、8–16 有界并发；超限标记而非中断 | 边界夹具测试 |
| R9 初始化锁残留（进程异常退出） | 面板写入被持续拒绝 | 沿用脚本规则：不自动移除，错误 details 带锁路径，由用户确认后手工清理 | 持锁 + 异常退出用例；C-23 提示 |

## 4. 兼容性考量

| 端与版本/协议组合 | 是否兼容及依据 | breaking change / 旧端行为 | 是否需配套发版与上线顺序 |
| ----------------- | -------------- | -------------------------- | ------------------------ |
| 现有 Web/Desktop 组合 | 兼容：新包是可选 bundle，默认关闭 | 无 | 同一版本发布即可 |
| `my-create-feature` 初始化脚本 | 兼容：编号、slug、目录、BRIEF 结构与锁契约一致；脚本仍可识别面板创建的结果，双方通过 `.feature-init.lock` 互斥 | 无 | 无需顺序 |
| `dsh-api-workspace-files` | 无改动：其会话级只读语义不变 | 无 | 无 |
| `WorkspaceView.path` | 无协议变更，复用现有字段 | 无 | 无 |
| 远程/SSH Workspace | 不支持（D8） | 面板显示读取错误 | 未来需求触发时单独设计 |
| `DSH_PERMISSION_MODE=read-only` | 兼容：面板继承部署只读，写操作被禁用并拒绝（D9） | 无 | 无 |

## 5. 任务分解

| 任务 | 关联模块/决策 | 变更文件（新增/修改/删除） | 前置依赖 | 交付物与验收条件 |
| ---- | ------------- | -------------------------- | -------- | ---------------- |
| T1 包骨架与装配 | D1、2.3.6 | 新增 `packages/experimental/sdd-workbench/**`（package.json、tsconfig、tsdown、图标、locale、README、cordis.patch.yml）；修改 `scripts/experimental-package-policy.ts`、`packages/util/official-bundles/src/bundles.ts`、`.../plugin-manager.ts`、根 `package.json` | 无 | 项目规定的构建脚本通过；插件页 More 出现 SDD 且默认关闭 |
| T2 格式层 | D5、2.3.1 | 新增 `src/host/brief.ts`、`roadmap.ts`、`layout.ts`、`numbering.ts`、`sanitize.ts` 与 `tests/format.*` | T1 | 4/5 列、CRLF、`\|`/`]`/换行、缺失分区、重复编号、旧 `Feature-` 夹具全部通过；编号与脚本一致 |
| T3 写入编排 | D3、D7、D10、2.3.2 | 新增 `src/host/queue.ts`、`operations.ts`、`lock.ts`、`tests/operations.*` | T2 | 新建成功/回滚、阶段前进/回退、元数据编辑、`repairIndex`、CAS stale、锁竞争/释放全部通过 |
| T4 监听与快照 | D4、2.3.3 | 新增 `src/host/watcher.ts`、`snapshot.ts`、`tests/watcher.*` | T2 | 无 `mai-specs` 的空帧、观察创建、baseline + 变化帧、订阅/释放无泄漏、watch 不可用时降级轮询 |
| T5 Remote 服务 | D2、D6、2.3.4 | 新增 `src/host/service.ts`、`src/types.ts`、`tests/service.*` | T3、T4 | 6 个端点签名与错误码稳定；非 owner 拒绝；`follow` 可取消 |
| T6 客户端面板 | 2.3.5 | 新增 `src/client/**` 与 `tests/client.*` | T5 | 列表/详情/搜索/筛选/文档/新建/阶段/元数据/空错只读、流失败与聚焦刷新、锁占用提示；键盘与读屏 |
| T7 真实组合验证 | packages/CLAUDE.md 的 REAL-composition 要求 | 新增 `tests/composition.*` 与测试用 `cordis.yml` | T5、T6 | 启动 Loader，经 Remote 完成 AC-06、AC-08、AC-11、AC-12、AC-13 的端到端断言（含锁竞争与部署只读） |
| T8 文档与文案 | 2.3.5、PRD §8 | 新增 `README.md`、`README.zh.md`、`README.i18n.yaml`、`locale/en.json`、`locale/zh.json` | T6 | 文案表 C-01～C-23 全部落地；`dsh-doc-writing` 校验通过 |

验收映射：T2/T3 覆盖 AC-03、AC-06、AC-07、AC-08、AC-09、AC-11、AC-17；T4 覆盖 AC-13、AC-15；T5 覆盖权限与错误码；T6 覆盖 AC-01、AC-02、AC-04、AC-05、AC-12、AC-14、AC-15、AC-16；T7 覆盖跨层集成。

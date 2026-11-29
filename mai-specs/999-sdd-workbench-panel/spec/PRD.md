# PRD：SDD 工作台侧边栏

> 状态：draft | 负责人：wanglu

[返回需求简报](../BRIEF.md)

## 1. 背景与目标（Why）

- **背景/痛点**：本项目用 `mai-specs/` 管理 SDD 规格，每个 Feature 的编号、阶段、档位、优先级分散在 `ROADMAP.md` 与 `NNN-slug/BRIEF.md`，产物又分散在 `spec/`、`design/`、`test/`、`review/`。目前只能在文件树里逐个打开确认，或回到命令行重新计算编号；由此产生三个重复成本：切换需求时找不到入口、判断 Feature 走到哪一步要靠人工比对、新建与推进阶段容易让 BRIEF 和 ROADMAP 失去同步。
- **目标**：在 DSH Web 客户端提供一个与当前 Workspace 绑定的「SDD」侧边栏面板，让用户在一个界面内完成 Feature 清单浏览、规格文档查看、新建 Feature、推进阶段与编辑 ROADMAP，并保证 BRIEF 与 ROADMAP 的一致性可被看见、可被恢复。
- **成功指标（可选）**：
  - 从打开面板到打开任一 Feature 的 PRD，交互不超过 3 次（不含首次数据加载），人工验收 5 个 Feature 抽样。
  - 正常权限下，通过面板完成的新建与阶段推进，BRIEF 与 ROADMAP 同值率 100%，人工验收全部操作记录。
  - 外部修改 `mai-specs/` 后，面板在 2 秒内反映变化（本机文件系统、无网络往返），人工计时抽样。

## 2. 用户与场景（Who / When）

| 用户故事 ID | 目标用户 | 触发场景 | 用户故事：作为…我希望…以便… | 关联需求 |
|---|---|---|---|---|
| US-01 | 参与本项目的开发者 | 接到需求、准备开始实现前 | 作为开发者，我希望一眼看到当前 Workspace 有哪些 Feature 及各自阶段，以便决定先做哪一个 | FR-01、FR-02 |
| US-02 | 参与本项目的开发者 | 需要阅读某 Feature 的规格时 | 作为开发者，我希望在面板内直接打开 PRD、技术设计或测试计划，以便不离开工作界面完成阅读 | FR-05 |
| US-03 | 需求负责人 | 提出一个新需求时 | 作为需求负责人，我希望填写少量信息就创建 Feature 并登记到 ROADMAP，以便省去记忆命令和手工编号 | FR-06 |
| US-04 | 需求负责人、开发者 | 需求进入下一环节或需要回退时 | 作为需求负责人，我希望选中新阶段并让 BRIEF 与 ROADMAP 一起更新，以便索引不会落后于实际状态 | FR-07、FR-08 |
| US-05 | 新加入项目的成员 | 第一次了解项目需求全景时 | 作为新成员，我希望按阶段分组浏览全部 Feature 与一句话描述，以便快速建立整体认识 | FR-02、FR-03 |
| US-06 | 维护规格的人 | 发现 BRIEF 与 ROADMAP 可能不一致时 | 作为维护者，我希望面板指出索引待同步的 Feature 并给出恢复动作，以便不靠人工逐行比对 | FR-09 |

## 3. 总体业务流程

### BF-01：浏览并打开 Feature 文档

**参与者与起止**：用户从侧边栏打开 SDD 面板开始，到在面板内读完某个产物或切换走为止。

```mermaid
flowchart LR
    A[点击侧边栏 SDD] --> B{当前 Workspace 存在?}
    B -->|否| E1[提示选择 Workspace]
    B -->|是| C{读取 mai-specs}
    C -->|不存在| E2[空状态：新建第一个 Feature]
    C -->|不可读| E3[错误状态：重试]
    C -->|成功| D[按分区展示 Feature 清单]
    D --> F[搜索或筛选]
    D --> G[选中 Feature]
    G --> H[详情：阶段、元数据、产物]
    H --> I{产物已创建?}
    I -->|是| J[只读渲染文档]
    I -->|否| K[显示“未创建”]
```

**流程说明**：面板以 Workspace 为作用域；无 Workspace 时不下发文件请求。列表读取失败与单个产物缺失区分处理：前者是错误状态，后者是正常状态（引用 BR-06、FR-11）。

### BF-02：新建 Feature

**参与者与起止**：用户点击「新建 Feature」开始，到新 Feature 出现在列表并进入详情，或取消/失败为止。

```mermaid
flowchart LR
    A[点击新建] --> B[填写标题、slug、优先级、Profile、描述]
    B --> C{本地校验}
    C -->|失败| D[字段内联错误，保留输入]
    C -->|通过| E[提交 Host 创建]
    E --> F{编号与目录检查}
    F -->|slug/编号冲突| G[拒绝并说明具体冲突]
    F -->|成功| H[生成 BRIEF、context/_INDEX、ROADMAP 行]
    H --> I[列表刷新并选中新 Feature]
    G --> B
```

**流程说明**：编号分配与目录命名必须与 `my-create-feature` 的初始化脚本完全一致（BR-02）；任一写入失败都不留下半成品目录（BR-05）。

### BF-03：推进或回退阶段

**参与者与起止**：用户在详情中选择新阶段开始，到 BRIEF 与 ROADMAP 都更新、或冲突中断为止。

```mermaid
flowchart LR
    A[选择新阶段] --> B{阶段可识别?}
    B -->|否| C[只读展示，禁止修改]
    B -->|是| D[显示影响说明与目标分区]
    D --> E{确认}
    E -->|取消| F[无变更]
    E -->|确认| G[复读 BRIEF 与 ROADMAP]
    G -->|版本已变| H[冲突：保留草稿并提示重新加载]
    G -->|一致| I[先写 BRIEF Phase]
    I --> J[再移动 ROADMAP 行]
    J -->|失败| K[提示“索引待同步”，保留已写结果]
    J -->|成功| L[刷新详情与列表]
```

**流程说明**：写入顺序固定为先 BRIEF 后 ROADMAP，与阶段契约一致；两步不是原子事务，中断时以「索引待同步」提示，恢复动作可重试（BR-03、BR-05）。

## 4. 功能需求（What）

### 4.1 新增需求

| 需求编号 | 触发条件 | 输入 | 预期行为 | 输出/结果 | 关联需求编号 |
|---|---|---|---|---|---|
| FR-01 | 用户点击侧边栏「SDD」入口 | 无 | 打开主面板；确定作用域 Workspace，并只读取该 Workspace 根下的 `mai-specs/` | 面板显示当前 Workspace 名与路径；切换 Workspace 时重新加载 | BR-01 |
| FR-02 | 面板加载完成或数据刷新后 | `ROADMAP.md`、各 Feature 的 `BRIEF.md` | 合并两份数据，按 ROADMAP 分区顺序展示；分区内保持 ROADMAP 行顺序；无 ROADMAP 行的目录归入「未登记」分组 | 每行显示编号、标题、Phase 文案、Profile、优先级、分区；索引不一致的 Feature 带标记 | BR-01、FR-09 |
| FR-03 | 用户在列表上方输入搜索词或选择阶段筛选 | 搜索词、阶段值 | 搜索匹配编号、标题、说明（忽略大小写）；阶段筛选与搜索叠加；清空后恢复完整列表 | 列表实时过滤；无结果时显示可清除条件的空结果状态 | FR-02 |
| FR-04 | 用户选中某个 Feature | Feature 编号 | 打开详情：元数据、阶段分布、产物清单（是否存在、最近修改时间）、索引一致性状态 | 详情区显示所选 Feature；列表保持选中态 | FR-02、FR-09 |
| FR-05 | 用户在详情中点击某个已存在的产物 | 产物 ID | 按实际路径读取该 Markdown，并在面板内只读渲染；缺失的产物显示「未创建」且不可点击 | 文档内容可见；支持返回详情；不提供编辑 | BR-06 |
| FR-06 | 用户点击「新建 Feature」并提交有效表单 | 标题、slug、优先级、Profile、一句话描述、背景（选填） | 按 `my-create-feature` 规则分配编号、创建 `NNN-slug/` 目录、`BRIEF.md`、`context/_INDEX.md`，并把行追加到 ROADMAP「规划中」 | 返回新 Feature 编号与路径；列表刷新并选中；Phase 为 `draft` | BR-02、BR-05 |
| FR-07 | 用户在详情中选择一个可识别的阶段并确认 | 目标阶段 | 先更新 `BRIEF.md` 的 Phase，再把 ROADMAP 中该 Feature 行移到映射分区；允许前进、回退和跳转 | 两处同值；若第二步失败，显示「索引待同步」并提供重试 | BR-03、BR-05 |
| FR-08 | 用户在详情中编辑标题、优先级或 ROADMAP 说明并保存 | 新标题、优先级（P0–P3）或说明文本 | 复读版本后写入 BRIEF 与 ROADMAP 的对应字段；标题只改文本，不改目录与 slug；Profile 只读 | 保存成功后列表与详情同步；冲突时不覆盖外部修改 | BR-04、BR-05 |
| FR-09 | 列表或详情发现 BRIEF 与 ROADMAP 不一致 | `BRIEF.md` 的 Phase/Profile/优先级、ROADMAP 行 | 以 BRIEF 为真源展示元数据，并在该 Feature 上标记「索引待同步」；提供「修复索引」动作，重写 ROADMAP 行的 Phase 分区与规格/优先级显示 | 标记在一致后消失；修复动作只改 ROADMAP，不改 BRIEF 正文 | BR-01、BR-07 |
| FR-10 | 文件系统变化、用户点击刷新、或面板重新获得焦点 | 文件监听事件或刷新指令 | 静默重新读取；若当前详情的目标文件在外部被修改，保留阅读位置并显示提示条，提供「重新加载」 | 列表与详情反映最新磁盘内容；不覆盖外部编辑 | BR-05 |
| FR-11 | 加载或写入处于空、错误、只读、无 Workspace 状态 | 无 | 分别显示：无 `mai-specs` 的空状态、读取失败的说明与重试、不可写时的禁用与解释、无 Workspace 时的选择提示 | 每种状态都有明确主操作；只读时浏览仍可用 | BR-06、BR-08 |
| FR-12 | 面板在中文或英文界面中渲染 | 当前 locale | 全部用户可见文字来自 locale 资源，不硬编码；阶段、分区、操作均有可访问名称 | 中英文界面无缺失键、无截断；键盘可完成全部操作 | BR-09 |

### 4.2 变更需求

无。本期全部为新增能力，不修改 DSH 现有页面行为。

## 5. UI 视觉与交互（按需）

### UI-01：侧边栏入口与主面板

**设计依据**：无既有设计稿。以下为拟议方案线框（本文内嵌，未渲染检查）；布局复用 DSH Web 现有约定：侧边栏 `sidebar.panellist` 行高 32px（折叠栏 36px），主面板沿用侧栏列表与详情布局、20px 移动端内缩、共享 tooltip 与确认对话框。**覆盖范围**：桌面 Web 主路径；**未核验**：窄屏抽屉、桌面端原生标题栏差异。

```text
侧边栏                         主面板：SDD 工作台
┌──────────────┐  ┌─────────────────────────────────────────────────────────────┐
│ 品牌         │  │ SDD    Workspace: deepseek-harness ▾          ⟳      + 新建  │
│ 新建会话     │  ├─────────────────────────────────────────────────────────────┤
│ 工作区/会话  │  │ [搜索编号、标题或说明________]   [阶段 ▾]  [分区 ▾]         │
│ 自动化       │  ├───────────────────────────────┬─────────────────────────────┤
│ SDD        ● │  │ 规划中                        │ 999  SDD 工作台侧边栏       │
│ 插件         │  │ 999 SDD 工作台侧边栏  P1 草稿 │ 负责人 wanglu · standard    │
│ 设置         │  │ 998 …                         │ 阶段 [草稿 ▾]   索引待同步  │
└──────────────┘  │ 进行中                        │ ─────────────────────────── │
                  │ 997 …                         │ BRIEF   PRD   设计  测试    │
                  │                               │ [打开 PRD]  [推进到就绪]    │
                  └───────────────────────────────┴─────────────────────────────┘
```

| 页面区域/控件 | 新增/变更 | 对照设计的功能与交互说明 | 关联需求 |
|---|---|---|---|
| 侧边栏 SDD 行 | 新增 | 图标 + 文本「SDD」，展开态 32px、折叠态 36px；可被「更多」菜单收纳；选中态与现有面板一致；tooltip 显示完整名称 | FR-01 |
| 面板头部 | 新增 | Workspace 选择器显示标题并悬停显示路径；刷新按钮；「新建 Feature」主按钮；无 Workspace 时隐藏内容并显示选择提示 | FR-01、FR-06、FR-11 |
| 搜索与筛选 | 新增 | 搜索框、阶段下拉、分区下拉；输入即时过滤；Escape 清空搜索；筛选状态在当前面板会话内保留 | FR-03 |
| Feature 列表 | 新增 | 分组标题 + 行；行内编号、标题、Phase 标签、Profile、优先级；索引不一致时显示警示标记；键盘上下移动选中，Enter 打开详情 | FR-02、FR-09 |
| 详情区 | 新增 | 元数据、阶段控件、产物清单、一致性提示；产物以状态点区分已创建/未创建；「打开」进入只读文档视图 | FR-04、FR-05、FR-07、FR-08 |
| 文档视图 | 新增 | 只读 Markdown 渲染，顶部显示路径与「返回详情」；不提供编辑、不显示保存动作 | FR-05 |
| 新建对话框 | 新增 | 字段：标题、slug、优先级、Profile、一句话描述、背景；slug 实时校验；提交中禁用重复提交；失败保留全部输入并显示具体原因 | FR-06 |
| 阶段变更确认 | 新增 | 选择阶段后显示「草稿 → 开发中」与目标分区；确认按钮为主操作；取消不写入；确认中禁用重复提交 | FR-07 |
| 冲突提示条 | 新增 | 详情顶部提示外部修改与冲突，主操作为「重新加载」，次操作为「保留草稿」（仅冲突时） | FR-10、BR-05 |

**状态与反馈**：

- **加载**：列表显示 3 行骨架；详情区显示骨架，不闪烁布局。
- **空（无 `mai-specs`）**：标题「还没有 mai-specs」；说明「新建第一个 Feature 时会自动创建目录。」；主操作「新建 Feature」；不可写时改为说明并禁用。
- **空（有目录无 Feature）**：标题「还没有 Feature」；主操作「新建 Feature」。
- **空结果（搜索/筛选）**：标题「没有匹配的 Feature」；操作「清除筛选」。
- **无 Workspace**：标题「选择一个 Workspace」；说明「SDD 工作台只显示当前 Workspace 下的 mai-specs。」；不显示新建。
- **错误**：标题「无法读取 mai-specs」；说明附具体原因；主操作「重试」；不展示部分解析结果以免误导。
- **只读**：新建、保存、阶段变更按钮禁用，悬停或聚焦显示「当前 Workspace 不可写，只能浏览。」；浏览与打开文档保持可用。
- **成功**：新建成功后列表选中新行并显示轻提示「已创建 998-xxx」；阶段变更成功后详情与列表同步更新，无需 toast 重复播报。
- **冲突**：保存被拒绝时保留草稿，提示「文件已在外部修改，请核对后重试。」；「重新加载」丢弃草稿并展示磁盘值。
- **不可识别 Phase**：阶段控件显示原值并禁用编辑，旁注「未知阶段，仅显示。」

文案契约见「最终文案」表；原型与验收引用同一份文案。

## 6. 业务规则与约束（Rules）

| 规则 ID | 业务规则、状态流转、权限或数据约束 | 关联需求 |
|---|---|---|
| BR-01 | **真源与合并**：`BRIEF.md` 是 Feature 的元数据与核心需求真源；`ROADMAP.md` 是项目级索引。列表合并两者：编号以目录名 `NNN-slug` 为准；Phase、Profile、优先级以 BRIEF 为准；分区以 ROADMAP 所在分区为准。不一致时展示 BRIEF 值并标记「索引待同步」，不自动改写任何文件。 | FR-02、FR-09 |
| BR-02 | **编号与新建**：编号从当前已用最小编号递减（无已用时为 999），跳过目录与索引已占用的编号，000 之后无可用编号则拒绝。目录名固定 `NNN-slug`。slug 为 1–64 位小写字母、数字或连字符，且首尾为字母或数字；重复 slug 拒绝。新建固定生成 `BRIEF.md` 与 `context/_INDEX.md`，Phase 为 `draft`，并追加到 ROADMAP「规划中」。 | FR-06 |
| BR-03 | **阶段集合与映射**：可识别阶段为 `draft`、`ready`、`dev`、`review`、`done`。分区映射：`draft`/`ready` → 规划中；`dev`/`review` → 进行中；`done` → 已完成。允许任意前进、回退与跳转；阶段变更不生成或修改其他阶段产物。未知值只读展示。 | FR-07 |
| BR-04 | **元数据编辑边界**：本期允许修改标题（仅文本，不改目录与 slug）、优先级（P0–P3）、ROADMAP 说明；Profile 只读。面板不改写 BRIEF 的正文段落、人工批注、PRD/设计/测试正文、模板与项目契约。 | FR-08 |
| BR-05 | **写入顺序与并发**：阶段与元数据变更先写 BRIEF、再写 ROADMAP；两步非原子，第二步失败时界面保留已成功结果并提示「索引待同步」，提供重试。每次写入前复读目标文件版本；与打开时快照不同则拒绝写入，保留草稿，交由用户重新加载。同一 Feature 的写入串行执行，不并发提交。 | FR-06、FR-07、FR-08、FR-10 |
| BR-06 | **路径契约与容错**：产物路径优先读取 `<workspace>/mai-specs/FEATURE_LAYOUT.json` 的 `artifacts`；缺少该文件时使用默认路径：`spec/PRD.md`、`design/TECH_DESIGN.md`、`test/TEST_PLAN.md`、`review/design_review.md`、`review/code_review.md`。只扫描 `mai-specs/NNN-slug/`；忽略其他目录与文件。产物缺失是正常状态，不是错误；文件存在不代表阶段完成。 | FR-02、FR-05、FR-11 |
| BR-07 | **索引修复范围**：修复动作只重写 ROADMAP 中该 Feature 行的分区、规格与优先级展示，使其与 BRIEF 一致；不新增/删除 Feature 行，不改其他行，不删除无对应目录的孤儿行，只提示。 | FR-09 |
| BR-08 | **权限与失败恢复**：所有写入都受实际文件系统权限约束。写失败时保留用户在界面中的输入与草稿，说明失败原因（不可写、路径不存在、权限拒绝、未知错误），不重试覆盖。读取失败不展示部分结果。 | FR-11 |
| BR-09 | **国际化与可访问性**：用户可见文字全部经 locale 资源；状态不能只靠颜色表达；所有控件有可访问名称；对话框焦点进入后不逃逸，关闭后返回触发控件；键盘可完成浏览、打开、新建、保存与取消。 | FR-12 |
| BR-10 | **安全边界**：仅接受解析后仍位于当前 Workspace 的 `mai-specs/` 内的路径；拒绝路径穿越与 NUL；不跟随符号链接写入；不执行仓库内脚本或命令，不调用 git，不访问网络。 | FR-01、FR-06、FR-07、FR-08 |

| 非功能 ID | 性能、可靠性、安全或可访问性要求 | 适用条件与验证口径 |
|---|---|---|
| NFR-01 | 首次列表加载 ≤ 1 秒 | 本机磁盘，100 个 Feature，每个 BRIEF ≤ 32 KB；冷启动后首次打开面板，人工计时 3 次取中位数 |
| NFR-02 | 外部变更 ≤ 2 秒反映 | 本机磁盘，单个文件修改或新增目录；无网络往返；人工观察列表更新 |
| NFR-03 | 写入不产生半成品 | 新建任一写入步骤失败后，不得留下被列表识别的 Feature 目录；通过故障注入或只读目录验证 |
| NFR-04 | 无控制台未处理异常 | 空、错、只读、冲突状态各走查一次；浏览器控制台无未捕获错误 |
| NFR-05 | 键盘可达 | 仅用键盘完成：打开面板、选择 Feature、打开 PRD、打开新建对话框、取消；记录焦点轨迹 |

## 7. 范围与边界（Scope）

- **包含**：侧边栏入口与 Workspace 作用域（FR-01）；Feature 清单、搜索、筛选（FR-02、FR-03）；详情与产物只读查看（FR-04、FR-05）；新建 Feature（FR-06）；阶段推进/回退与 ROADMAP 同步（FR-07）；标题、优先级、说明编辑（FR-08）；索引一致性标记与修复（FR-09）；刷新与冲突处理（FR-10）；空/错/只读状态（FR-11）；国际化与可访问性（FR-12）。
- **不包含**：编辑 PRD、技术设计、测试计划正文；调用模型生成或修改规格内容；执行 `my-*` Skill 的阶段流程；git 提交、推送、切分支；多人实时协作与冲突合并；跨 Workspace 汇总视图；ROADMAP 行拖拽排序；移动端专属交互（仅沿用现有响应式行为）；修改 Feature 的 Profile 档位（需走专门流程）。
- **依赖**：
  - DSH Web 客户端侧边栏 `sidebar.panellist` 与主面板 keyed slot 的注册能力；`remote.workspace.follow()` 提供的 Workspace 规范路径。
  - Host 侧新增 `mai-specs` 读写能力。现有 `dsh-api-workspace-files` 按会话寻址且明确不提供写操作，不能直接满足本需求；具体接口形态由技术设计决定。
  - `my-create-feature` 的编号、slug、目录与 ROADMAP 契约，以及 `FEATURE_LAYOUT.json` 的产物路径契约。
  - DSH 现有 locale、Markdown 渲染、确认对话框与 toast 能力。

## 8. 研发资源（按需）

| 资源 ID | 类型 | 实际链接/路径或本文位置 | 用途/关联需求 | 确认与核验状态 |
|---|---|---|---|---|
| R-01 | 设计稿 | 无 | UI-01 | 未提供；本文线框为拟议方案，未经设计评审 |
| R-02 | 线框 | 本文 UI-01 | FR-01～FR-11 | 已内嵌；未渲染检查 |
| R-03 | 契约参考 | `mai-specs/_templates/`、`.claude/skills/my-create-feature/template/FEATURE_LAYOUT.json` | FR-06、BR-02、BR-06 | 已读取核对 |
| R-04 | 现有实现参考 | `packages/client/ui-sidebar/README.md`、`packages/client/ui-schedule/README.md`、`packages/api/workspace-controller/src/types.ts` | UI-01、FR-01 | 已读取代码与文档 |

### 最终文案（按需）

| 文案 ID | 位置/触发状态 | 最终文字 | 变量与格式规则 |
|---|---|---|---|
| C-01 | 侧边栏入口 | SDD | 英文界面同为 `SDD`；折叠态以 tooltip 显示 |
| C-02 | 面板标题 | SDD 工作台 | 英文：`SDD Workbench` |
| C-03 | 搜索占位 | 搜索编号、标题或说明 | 英文：`Search ID, title, or summary` |
| C-04 | 新建按钮 | 新建 Feature | 英文：`New feature` |
| C-05 | 分区标题 | 规划中 / 进行中 / 已完成 / 未登记 | 英文：`Planned` / `In progress` / `Done` / `Unlisted` |
| C-06 | 阶段标签 | 草稿 / 就绪 / 开发中 / 评审中 / 已完成 | 英文：`Draft` / `Ready` / `In development` / `In review` / `Done` |
| C-07 | 索引不一致标记 | 索引待同步 | 英文：`Index out of sync`；tooltip：`BRIEF 与 ROADMAP 不一致，以 BRIEF 为准。` / `BRIEF and ROADMAP disagree; BRIEF wins.` |
| C-08 | 修复动作 | 修复索引 | 英文：`Fix index` |
| C-09 | 产物缺失 | 未创建 | 英文：`Not created` |
| C-10 | 返回详情 | 返回详情 | 英文：`Back to details` |
| C-11 | 无 Workspace | 选择一个 Workspace | 英文：`Select a workspace`；说明：`SDD 工作台只显示当前 Workspace 下的 mai-specs。` / `The SDD Workbench only reads mai-specs in the current workspace.` |
| C-12 | 空目录 | 还没有 mai-specs | 英文：`No mai-specs yet`；说明：`新建第一个 Feature 时会自动创建目录。` / `Creating your first feature will create the directory.` |
| C-13 | 无 Feature | 还没有 Feature | 英文：`No features yet` |
| C-14 | 搜索无结果 | 没有匹配的 Feature | 英文：`No matching features`；操作：`清除筛选` / `Clear filters` |
| C-15 | 读取失败 | 无法读取 mai-specs | 英文：`Couldn't read mai-specs`；说明附 `{reason}`；操作：`重试` / `Retry` |
| C-16 | 只读提示 | 当前 Workspace 不可写，只能浏览。 | 英文：`This workspace is read-only; browsing only.` |
| C-17 | 新建成功 | 已创建 {id}-{slug} | 英文：`Created {id}-{slug}`；`{id}` 为三位数字，`{slug}` 原样 |
| C-18 | 冲突提示 | 文件已在外部修改，请核对后重试。 | 英文：`The file changed outside this panel. Review and try again.`；按钮：`重新加载` / `Reload` |
| C-19 | 索引待同步（写入中断） | 已更新 BRIEF，ROADMAP 未同步。 | 英文：`BRIEF updated; ROADMAP is not in sync yet.`；操作：`重试` / `Retry` |
| C-20 | 未知阶段 | 未知阶段，仅显示。 | 英文：`Unknown phase; display only.` |
| C-21 | 阶段确认 | 将阶段从「{from}」改为「{to}」，并移动到「{section}」。 | 英文：`Change the phase from "{from}" to "{to}" and move it to "{section}".` |
| C-22 | 新建字段错误 | slug 需为 1–64 位小写字母、数字或连字符，且首尾为字母或数字。 | 英文：`Use 1–64 lowercase letters, digits, or hyphens; start and end with a letter or digit.` |
| C-23 | 写入被初始化锁占用 | 另一个 Feature 初始化正在进行，请稍后重试。 | 英文：`Another feature initialization is running. Try again shortly.`；操作：`重试` / `Retry` |

### 业务枚举与预置数据（按需）

| 枚举/字段 | 值 | 显示名/含义 | 默认、排序、停用或空值规则 |
|---|---|---|---|
| Phase | `draft` | 草稿 | 新建默认；映射规划中 |
| Phase | `ready` | 就绪 | 映射规划中 |
| Phase | `dev` | 开发中 | 映射进行中 |
| Phase | `review` | 评审中 | 映射进行中 |
| Phase | `done` | 已完成 | 映射已完成 |
| Phase | 其他字符串 | 原样显示 | 只读，禁止修改 |
| Profile | `simple` | 轻量 | 显示；面板不改 |
| Profile | `standard` | 标准 | 新建默认；显示；面板不改 |
| 优先级 | `P0`–`P3` | P0 最高 | 新建默认 `P1`；按字母序展示，不自动重排 |
| ROADMAP 分区 | 规划中、进行中、已完成 | 索引分区 | 顺序固定；缺失分区由新建动作按五列创建 |
| 产物 | `prd`、`design`、`test-plan`、`design-review`、`code-review` | 规格产物 | 路径由布局契约决定；缺失不报错 |

## 9. 验收标准（Acceptance Criteria）

### AC-01：面板按 Workspace 隔离

**关联**：FR-01、BR-10

- **Given**：Workspace A 的 `mai-specs/` 有 3 个 Feature，Workspace B 有 1 个不同 Feature。
- **When**：在 A 中打开 SDD 面板。
- **Then**：列表只显示 A 的 3 个 Feature，不显示 B 的任何 Feature；头部显示 A 的标题，悬停显示 A 的规范路径。
- **验证方式**：人工步骤；检查网络/接口请求不含其他 Workspace 路径。

### AC-02：清单内容与顺序

**关联**：FR-02、BR-01

- **Given**：ROADMAP 依次包含 999（规划中）、998（进行中）、997（已完成），各自 BRIEF 的 Phase、Profile、优先级与索引一致。
- **When**：打开面板。
- **Then**：按「规划中、进行中、已完成」分组；每组内保持 999、998、997 的顺序；每行显示编号、标题、阶段中文文案、`standard`、优先级。
- **验证方式**：人工比对 3 行；自动测试覆盖合并与排序函数。

### AC-03：索引不一致以 BRIEF 为准

**关联**：FR-09、BR-01、BR-07

- **Given**：999 的 BRIEF Phase 为 `dev`，ROADMAP 仍把它放在「规划中」，且规格列显示 `simple`。
- **When**：打开面板并选中 999。
- **Then**：列表把 999 显示在「进行中」并带「索引待同步」；详情显示「开发中」与 `standard`；文件本身未被自动修改。
- **And**：点击「修复索引」后，ROADMAP 中 999 行移动到「进行中」，规格显示 `standard`，其他行不变；标记消失。
- **验证方式**：人工步骤 + 文件内容 diff；自动测试覆盖修复只改目标行。

### AC-04：搜索与筛选

**关联**：FR-03

- **Given**：列表有标题「SDD 工作台侧边栏」和「终端面板」两个 Feature，阶段分别为 `draft`、`dev`。
- **When**：输入 `工作台`，再选择阶段 `draft`。
- **Then**：只剩「SDD 工作台侧边栏」；清除筛选后恢复两行；搜索 `WORKBENCH` 也匹配标题（忽略大小写，若标题含英文）。
- **验证方式**：人工步骤。

### AC-05：打开产物文档

**关联**：FR-05、BR-06

- **Given**：999 有 `spec/PRD.md`，没有 `design/TECH_DESIGN.md`。
- **When**：在详情中分别点击 PRD 和设计。
- **Then**：PRD 在面板内只读渲染，顶部显示路径，可返回详情；设计显示「未创建」且不可点击；不出现编辑或保存控件。
- **验证方式**：人工步骤；自动测试覆盖缺失产物状态。

### AC-06：新建成功

**关联**：FR-06、BR-02

- **Given**：当前最小已用编号为 999，slug `terminal-panel` 未被占用；Workspace 可写。
- **When**：填写标题「终端面板」、slug `terminal-panel`、优先级 P2、Profile `standard`、一句话描述后提交。
- **Then**：创建 `998-terminal-panel/BRIEF.md` 与 `context/_INDEX.md`；BRIEF 的 Phase 为 `draft`、Profile 为 `standard`、优先级为 P2；ROADMAP「规划中」新增 998 行；列表选中 998 并显示成功提示「已创建 998-terminal-panel」。
- **验证方式**：人工步骤 + 文件内容比对；自动测试覆盖编号分配与 ROADMAP 追加。

### AC-07：新建校验与冲突

**关联**：FR-06、BR-02、BR-08

- **Given**：slug 输入 `Terminal_Panel` 或已存在的 `terminal-panel`。
- **When**：提交。
- **Then**：字段内联显示 slug 规则或冲突原因；不创建任何文件；其他输入保留。
- **And**：当 `998-terminal-panel/` 已被其他进程创建时，提交被拒绝并提示目录冲突，不覆盖现有内容。
- **验证方式**：人工步骤；自动测试覆盖非法与重复 slug。

### AC-08：推进阶段同步

**关联**：FR-07、BR-03、BR-05

- **Given**：999 的 Phase 为 `draft`，ROADMAP 行在「规划中」。
- **When**：在详情中选择「开发中」并确认。
- **Then**：BRIEF Phase 为 `dev`；ROADMAP 行移动到「进行中」且规格/优先级不变；列表与详情同步更新；不生成 PRD/设计等文件。
- **验证方式**：人工步骤 + 文件 diff。

### AC-09：回退阶段同步

**关联**：FR-07、BR-03

- **Given**：998 的 Phase 为 `done`，ROADMAP 行在「已完成」。
- **When**：选择「评审中」并确认。
- **Then**：BRIEF Phase 为 `review`；ROADMAP 行移动到「进行中」；其余字段不变。
- **验证方式**：人工步骤 + 文件 diff。

### AC-10：外部修改冲突

**关联**：FR-10、BR-05

- **Given**：面板已打开 999 详情；外部编辑器把 BRIEF 的优先级从 P1 改为 P0。
- **When**：在面板中把说明改为新文本并保存。
- **Then**：保存被拒绝，提示「文件已在外部修改，请核对后重试。」；草稿保留；点击「重新加载」后显示 P0 与磁盘上的说明，草稿丢弃；磁盘文件未被面板覆盖。
- **验证方式**：人工步骤（双窗口）+ 文件 diff。

### AC-11：索引写入中断

**关联**：FR-07、BR-05、BR-08

- **Given**：确认阶段变更时，ROADMAP 文件被外部设为不可写（或注入写入失败）。
- **When**：确认从 `draft` 改为 `dev`。
- **Then**：BRIEF 已写入 `dev`；界面提示「已更新 BRIEF，ROADMAP 未同步。」并提供重试；列表继续以 BRIEF 为准显示「进行中」和「索引待同步」；恢复可写后重试成功，标记消失。
- **And**：`mai-specs/.feature-init.lock` 已存在（`my-create-feature` 正在初始化）时，面板的新建或保存被拒绝并显示「另一个 Feature 初始化正在进行，请稍后重试。」；锁释放后重试成功，BRIEF 与 ROADMAP 均未被面板写入。
- **验证方式**：故障注入 + 文件 diff（自动化或人工）；锁竞争用人工持有锁目录后操作。

### AC-12：只读 Workspace

**关联**：FR-11、BR-08

- **Given**：当前 Workspace 目录不可写，或部署以 `DSH_PERMISSION_MODE=read-only` 启动。
- **When**：打开面板。
- **Then**：列表与文档可正常浏览；「新建」「保存」「阶段变更」禁用，悬停/聚焦显示「当前 Workspace 不可写，只能浏览。」；不发起写入请求。
- **And**：部署级 `read-only` 时，即使目录本身可写，面板也不得发起写入，并向 Host 返回 `read-only` 错误（若绕过 UI 直接调用）。
- **验证方式**：人工步骤（`chmod` 只读目录、以 `DSH_PERMISSION_MODE=read-only` 启动各一次）。

### AC-13：外部变更刷新

**关联**：FR-10、NFR-02

- **Given**：面板打开且列表为空。
- **When**：外部创建 `997-terminal-panel/` 并向 ROADMAP 添加行。
- **Then**：2 秒内列表出现 997；当前详情未被强制切换；若当前详情文件被外部修改则显示提示条。
- **验证方式**：人工计时 3 次；自动测试可放宽为监听事件触发后读取。

### AC-14：键鼠与读屏

**关联**：FR-12、NFR-05、BR-09

- **Given**：仅使用键盘和屏幕阅读器。
- **When**：Tab 进入侧边栏 SDD，Enter 打开面板，方向键选择 Feature，Enter 打开详情，Tab 到「新建」并打开对话框，Escape 取消。
- **Then**：每一步焦点可见且顺序合理；对话框打开时焦点进入首个字段，关闭后返回「新建」；阶段与索引状态有文本标签，不仅靠颜色；所有图标按钮有可访问名称。
- **验证方式**：人工键盘走查 + 读屏抽查（VoiceOver）。

### AC-15：空状态与无 Workspace

**关联**：FR-11、BR-06

- **Given**：Workspace 根下没有 `mai-specs/`。
- **When**：打开面板。
- **Then**：显示「还没有 mai-specs」与说明；可写时「新建 Feature」可用，创建后目录自动出现；不可写时按钮禁用并说明。
- **And**：没有任何 Workspace 时不发起读取，显示「选择一个 Workspace」。
- **And**：把 `mai-specs/` 设为不可读后重新加载，显示「无法读取 mai-specs」与「重试」；以上状态走查时浏览器控制台无未捕获错误（NFR-04）。
- **验证方式**：人工步骤。

### AC-16：未知阶段只读

**关联**：FR-07、BR-03

- **Given**：BRIEF 的 Phase 为 `archived`（不在枚举内）。
- **When**：打开 999 详情。
- **Then**：阶段控件显示 `archived` 并禁用；旁注「未知阶段，仅显示。」；其他字段仍可编辑；列表分区按 ROADMAP 现状显示并标记索引待同步。
- **验证方式**：人工步骤 + 自动测试覆盖未知值。

### AC-17：编辑标题、优先级与说明

**关联**：FR-08、BR-04、BR-05

- **Given**：999 的标题为「SDD 工作台侧边栏」、优先级 P1，ROADMAP 说明为旧文本；Workspace 可写。
- **When**：把标题改为「SDD 工作台」、优先级改为 P0、说明改为新文本并保存。
- **Then**：BRIEF 的标题与优先级、ROADMAP 行的标题、规格、优先级与说明同步更新；目录名 `999-sdd-workbench-panel` 与 slug 不变；Profile 仍为 `standard` 且不可编辑；列表与详情显示新值。
- **验证方式**：人工步骤 + 文件 diff。

## 待确认事项

| 问题/假设 | 来源 | 影响的编号/范围 | 是否阻塞 | 决策人/状态 |
|---|---|---|---|---|
| 面板默认跟随哪个 Workspace：当前会话所属 → 最近活跃 → 无则提示选择 | 本文假设 | FR-01、AC-01 | 否 | wanglu / 待确认 |
| 是否允许阶段任意跳转与回退（含 `done` → `review`） | 本文假设 | FR-07、BR-03 | 否 | wanglu / 待确认 |
| 新建成功后是否自动打开新 Feature 详情 | 本文假设 | FR-06、AC-06 | 否 | wanglu / 待确认 |
| 是否需要在面板内触发 Agent 生成 PRD/设计（本期不做） | 用户已选 MVP 范围 | 范围 | 否 | wanglu / 已按“不包含”处理 |
| 是否需要跨 Workspace 汇总视图（本期不做） | 用户已选产品形态 | 范围 | 否 | wanglu / 已按“不包含”处理 |
| 标题编辑是否需要同步改目录名/slug（本期不做） | 本文约束 | FR-08、BR-04 | 否 | wanglu / 待确认 |

## 变更记录（维护时）

| 日期 | 变更及依据 | 影响的编号/范围 |
|---|---|---|
| 2026-11-28 | 初稿：基于用户确认的产品形态（DSH Web 侧边栏）、MVP 范围（浏览、打开、新建、推进阶段）与 standard 档位编写 | 全部 |
| 2026-11-28 | 设计评审 P1-3、P1-5：补充初始化锁占用文案与验收、部署级 read-only 验收 | C-23、AC-11、AC-12 |

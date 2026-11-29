# 业务测试计划：SDD 工作台侧边栏

[返回需求简报](../BRIEF.md)

> Feature：999 | 有效需求来源：[spec/PRD.md](../spec/PRD.md) | Profile：standard | 模板：`mai-specs/_templates/TEST_PLAN.tmpl.md` | 代码基线：master@4b399c39a6 | 状态：计划（未执行）

## 范围与依据

本次为业务验收计划编写，不执行测试、不启动服务、不修改实现。实现尚未开始，因此本计划只定义可执行用例、预期与证据口径，并把需要的开发测试入口列为补测项。

依据：

- [spec/PRD.md](../spec/PRD.md)：12 条 FR、10 条 BR、5 条 NFR、17 条 AC、UI-01 与 C-01～C-23 文案。
- [design/TECH_DESIGN.md](../design/TECH_DESIGN.md)：D1～D10、模块划分、写入顺序、监听与只读判定。
- [design/CODE_DESIGN.md](../design/CODE_DESIGN.md)：类型、解析与转义、初始化锁、快照、客户端 Store 与主会话来源。
- [review/design_review.md](../review/design_review.md)：第二轮复评通过；P1-1～P1-5 已闭合，P2 处理状态与 N-1/N-2 注意点。
- 现有 `mai-specs/ROADMAP.md` 为五列形态；四列形态作为回归夹具在 TC-21 中补验。

范围：

- 包含：桌面 Web 主路径；本地 Host 的 Workspace；插件启用后的侧边栏入口、列表、详情、文档只读、新建、阶段推进/回退、元数据编辑、索引修复、刷新、空/错/只读/未知阶段、键盘与读屏。
- 不包含：编辑 PRD/设计/测试正文、调用模型生成规格、执行 `my-*` Skill 流程、git 操作、跨 Workspace 汇总、移动端专属交互、修改 Profile 档位、远程/SSH Workspace（D8、R6，本计划不验证；若后续纳入范围需补 C-15 错误态用例）。
- 验收抽样对应 PRD 成功指标：TC-05 覆盖“打开任一所选 Feature 的 PRD ≤3 次交互”；TC-06/08/09/17/20 覆盖“BRIEF 与 ROADMAP 同值率”；TC-15 覆盖“外部变更 ≤2 秒”。

环境与角色前置：

- DSH Web 客户端本地启动，`@deepseek-ai/dsh-sdd-workbench` 可选 bundle 已在 Plugins → More 中开启。
- 测试使用 Workspace 夹具副本，不直接改写本仓库的 `999-sdd-workbench-panel`；本地 owner 角色；可读写自身夹具目录。
- 具备双窗口/双浏览器上下文、终端文件对比、浏览器 DevTools（Remote/WebSocket 帧、控制台）、录屏或计时、VoiceOver。
- 需要 `chmod`、创建/删除 `.feature-init.lock`、设置 `DSH_PERMISSION_MODE`、重启 Host、按实现阶段提供的故障注入方式制造 ROADMAP 写入失败。
- 当前 `scripts/` 下没有 Web 客户端启停脚本；执行前需按项目规则补齐 Run & Debug 的 `.sh` 与 `logs/` 输出，见 Q-15。

### 测试夹具

| 夹具 | 初始状态 | 用途 |
|---|---|---|
| FX-WS-A | Workspace A 的 `mai-specs/` 含 3 个 Feature（999、998、997） | AC-01 |
| FX-WS-B | Workspace B 的 `mai-specs/` 含 1 个不同 Feature（100-beta） | AC-01 |
| FX-LIST | 999 规划中/`draft`/standard/P1；998 进行中/`dev`/standard/P0；997 已完成/`done`/standard/P2；可选 996 规划中/`draft` 排在 999 之后 | AC-02 |
| FX-MISMATCH | 999 的 BRIEF Phase 为 `dev`、Profile 为 standard；ROADMAP 仍在规划中且规格列写 simple | AC-03 |
| FX-SEARCH | 999 标题「SDD 工作台侧边栏」/`draft`；998 标题「终端面板」/`dev`，一句话描述含 `workbench panel`；可选英文标题夹具 | AC-04 |
| FX-ARTIFACT | 999 有 `spec/PRD.md`，无 `design/TECH_DESIGN.md` | AC-05 |
| FX-CREATE | 当前最小已用编号 999；`terminal-panel` 未被占用；Workspace 可写 | AC-06、AC-07 |
| FX-PHASE | 999 的 Phase 为 `draft`，ROADMAP 行在规划中 | AC-08 |
| FX-PHASE-BACK | 998 的 Phase 为 `done`，ROADMAP 行在已完成 | AC-09 |
| FX-CONFLICT | 面板已打开 999 详情；BRIEF 优先级 P1；外部可改文件 | AC-10 |
| FX-INTERRUPT | 阶段确认前可注入 ROADMAP 写入失败 | AC-11 |
| FX-LOCK | 可提前创建 `mai-specs/.feature-init.lock` 目录并保持 | AC-11、评审新增场景 1 |
| FX-RO-DIR | Workspace 根目录对当前用户不可写但可读；可选再把 `mai-specs/` 设为不可写作为 Host 拒绝补充 | AC-12 |
| FX-RO-DEPLOY | 目录可写，但部署以 `DSH_PERMISSION_MODE=read-only` 启动 | AC-12、评审新增场景 2 |
| FX-EMPTY | Workspace 根下没有 `mai-specs/`，目录可写 | AC-15、评审新增场景 3 |
| FX-EMPTY-MAISPECS | `mai-specs/` 存在但没有 Feature | AC-15 补充、AC-13 |
| FX-NO-WS | 客户端没有任何 Workspace | AC-15 |
| FX-UNREADABLE | `mai-specs/` 存在但不可读 | AC-15 |
| FX-UNKNOWN | 999 的 BRIEF Phase 为 `archived` | AC-16 |
| FX-META | 999 标题「SDD 工作台侧边栏」、优先级 P1、ROADMAP 说明为旧文本；Workspace 可写 | AC-17 |
| FX-ESCAPE | 可写 Workspace，用于输入含 `\|`、`]`、换行、反斜杠的标题与说明 | AC-17、评审新增场景 4 |
| FX-SESSION | Workspace A/B 并存；主会话可切换；无主会话场景可复现 | AC-01、评审新增场景 5 |
| FX-ROADMAP-BROKEN | Feature 目录与 BRIEF 正常，ROADMAP 表头损坏或存在重复 id | 评审 P2-1 |
| FX-LEGACY | ROADMAP 正文含 `Feature-123` 文本；可选存在 `Feature-123/` 目录 | 评审 P2-5 |
| FX-ARTIFACT-ADD | 面板已打开 999 详情，`design/TECH_DESIGN.md` 初始不存在 | 评审 P2-6 |
| FX-STREAM-FAIL | 面板已就绪，可制造 `follow` 流终止并恢复 | 评审 P2-10 |
| FX-SUMMARY-ONLY | 两个面板/窗口同时打开 999，初始版本一致 | 评审 P2-8（观察项） |

### AC 与场景覆盖映射

| 需求 | 主题 | 对应用例 |
|---|---|---|
| AC-01 | 面板按 Workspace 隔离 | TC-01、TC-22 |
| AC-02 | 清单内容与顺序 | TC-02 |
| AC-03 | 索引不一致以 BRIEF 为准并可修复 | TC-03 |
| AC-04 | 搜索与筛选 | TC-04 |
| AC-05 | 打开产物文档 | TC-05 |
| AC-06 | 新建成功 | TC-06 |
| AC-07 | 新建校验与冲突 | TC-07 |
| AC-08 | 推进阶段同步 | TC-08 |
| AC-09 | 回退阶段同步 | TC-09 |
| AC-10 | 外部修改冲突 | TC-10 |
| AC-11 | 索引写入中断与锁竞争 | TC-11、TC-12 |
| AC-12 | 只读 Workspace 与部署级只读 | TC-13、TC-14 |
| AC-13 | 外部变更刷新 | TC-15 |
| AC-14 | 键鼠与读屏 | TC-16 |
| AC-15 | 空状态、无 Workspace、读取失败 | TC-17、TC-18 |
| AC-16 | 未知阶段只读 | TC-19 |
| AC-17 | 编辑标题、优先级与说明 | TC-20、TC-21 |

| 额外场景 | 来源 | 对应用例 |
|---|---|---|
| 初始化锁竞争 | 评审 P1-3、D10、C-23、AC-11 And | TC-12 |
| 部署级 `read-only` | 评审 P1-5、D9、AC-12 And | TC-14 |
| 缺失 `mai-specs` 空状态 | 评审 P1-2、AC-15、FR-11 | TC-17 |
| 标题/说明转义 | 评审 P1-4、TECH_DESIGN §2.3.1 | TC-21 |
| 主会话切换与默认作用域 | 评审 P1-1、D2、StandardSourceBinding.key | TC-22 |
| ROADMAP 解析失败降级 | 评审 P2-1 | TC-23 |
| ROADMAP 正文旧 `Feature-` 编号拒绝新建 | 评审 P2-5、BR-02 | TC-24 |
| 产物新增需聚焦/手动刷新 | 评审 P2-6、TECH_DESIGN §2.3.3/§2.3.5 | TC-25 |
| 流失败显示 C-15 且可重试 | 评审 P2-10 | TC-26 |
| 仅改说明时 BRIEF 版本推进 | 评审 P2-8（已知延后） | TC-27（观察项） |

### 判定口径

- 除 TC-27 为观察项外，其余用例为本次验收必须通过项；Q-01/Q-02 已按“当前 AC 原样实现”决定，TC-07 第 3 步与 TC-19 的对应部分转为必须通过。
- 预期结果只引用 PRD 的 AC/BR/UI 与设计的已确认规则，不用实现现状反推期望。
- 用户可见文案只引用 C-01～C-23；未登记的失败原因文案列入 Q-04/Q-06，不新增文案。
- 文件级证据使用 `diff -u` 或 `sha256sum`/`shasum -a 256`；UI 证据使用截图或录屏；控制台无未捕获错误是 NFR-04 的通过条件。

## 已有测试覆盖

实现尚未开始，仓库中不存在本 Feature 的开发测试或当前有效执行结果。下表只登记计划中的开发测试入口与业务用例的分工，不把单元/接口断言翻译成自然语言用例。

| 业务行为 | 已有测试或入口 | 覆盖范围及结果依据 | 仍需补验的部分 |
|---|---|---|---|
| BRIEF/ROADMAP 解析、编号、转义 | 无，待实现阶段补齐；计划入口 `packages/experimental/sdd-workbench/tests/format.*`（T2） | 无当前有效执行结果 | DT-01；业务侧 TC-02、TC-06、TC-07、TC-19、TC-21、TC-24 |
| 新建、阶段、元数据、修复、CAS、锁、只读 | 无；计划入口 `tests/operations.*`（T3）、`tests/composition.*`（T7） | 无 | DT-02、DT-06、DT-08；业务侧 TC-03、TC-08～TC-12、TC-14、TC-20、TC-27 |
| 监听、快照、空帧、刷新、产物存在性 | 无；计划入口 `tests/watcher.*`（T4） | 无 | DT-03；业务侧 TC-15、TC-17、TC-23、TC-25 |
| Remote 端点、权限、错误码、流失败 | 无；计划入口 `tests/service.*`（T5） | 无 | DT-04；业务侧 TC-01、TC-12、TC-14、TC-26 |
| 客户端列表/详情/对话框/默认作用域/可访问性 | 无；计划入口 `tests/client.*`（T6） | 无 | DT-05；业务侧 TC-01、TC-04、TC-05、TC-14、TC-16～TC-19、TC-22 |
| 跨层真实组合 | 无；计划入口 `tests/composition.*`（T7） | 无 | DT-06；业务侧 TC-06、TC-08、TC-11、TC-12、TC-13、TC-14、TC-15 |

### 开发测试补测项（交实现阶段）

| 编号 | 建议入口 | 需要覆盖的内容 | 关联用例/AC |
|---|---|---|---|
| DT-01 | `tests/format.*`（T2） | BRIEF 解析/行级渲染；ROADMAP 四/五列混排与 CRLF；`\|`、`]`、换行、反斜杠转义；缺失分区；重复 id；旧 `Feature-`；编号与 `my-create-feature` 一致 | TC-02、TC-06、TC-07、TC-19、TC-21、TC-24；AC-02、AC-06、AC-07、AC-16、AC-17 |
| DT-02 | `tests/operations.*`（T3） | 新建成功与回滚；阶段前进/回退；元数据编辑；`repairIndex` 幂等；CAS `stale`；锁竞争与释放；部署只读拒绝；ROADMAP 写失败返回 `index-out-of-sync` | TC-03、TC-06、TC-08～TC-12、TC-14、TC-20；AC-03、AC-06～AC-12、AC-17 |
| DT-03 | `tests/watcher.*`（T4） | 无 `mai-specs` 空帧与观察创建；baseline/update；BRIEF 原地修改；深层产物不触发；订阅释放无泄漏；watch 不可用降级轮询；ROADMAP 解析失败降级 | TC-15、TC-17、TC-23、TC-25；AC-13、AC-15 |
| DT-04 | `tests/service.*`（T5） | 6 个端点签名与错误码；`locked`/`read-only`；非 owner 拒绝；`follow` 可取消 | TC-01、TC-12、TC-14、TC-26；AC-01、AC-11、AC-12 |
| DT-05 | `tests/client.*`（T6） | `StandardSourceBinding.key` 的“无主会话/切换主会话/多 Workspace”；列表/详情/搜索/筛选/文档/新建/阶段/元数据/空错只读；流失败 C-15；聚焦刷新；锁提示；键盘与读屏 | TC-01、TC-04、TC-05、TC-14、TC-16～TC-19、TC-22、TC-26；AC-01、AC-04、AC-05、AC-12、AC-14～AC-17 |
| DT-06 | `tests/composition.*`（T7） | 启动 Loader 经 Remote 端到端完成新建、阶段、锁竞争、部署只读、外部刷新 | TC-06、TC-08、TC-11～TC-15；AC-06、AC-08、AC-11～AC-13 |
| DT-07 | T2 模板比对（N-1） | `renderBriefTemplate` 生成结果与 `my-create-feature` 模板逐项比对，防止两个写入者结构漂移 | TC-06；AC-06、BR-02 |
| DT-08 | T3/T6 锁路径（N-2） | `createFeature` 收到 `locked` 时对话框保留全部输入，锁释放后原样重试成功 | TC-12；AC-11 |
| DT-09 | 专项测试 | NFR-01 首次加载 ≤1 秒（100 个 Feature，BRIEF ≤32 KB，3 次取中位数）；NFR-03 故障注入不产生半成品；NFR-04 各状态控制台无未捕获异常；NFR-05 键盘轨迹 | TC-15、TC-16、TC-17、TC-18、TC-26；NFR-01～NFR-05 |

## 待验业务用例

### TC-01：Workspace 隔离

- 关联需求：AC-01（FR-01、BR-10）
- 前提与数据：FX-WS-A（3 个 Feature）与 FX-WS-B（1 个不同 Feature）；DSH Web 本地启动，SDD 插件已启用；本地 owner 角色；两个 Workspace 均可读。
- 操作步骤：
  1. 在 Workspace A 中点击侧边栏 SDD 入口（C-01），打开面板。
  2. 记录头部显示的 Workspace 名称，悬停查看规范路径。
  3. 观察列表分组与行内容。
  4. 通过 Workspace 选择器切换到 B，观察列表是否重新加载。
  5. 在切换前后记录 Remote/WebSocket 帧中的 `workspaceId` 与路径。
- 预期结果：A 中只显示 A 的 3 个 Feature，B 的 1 个不出现；头部显示 A 的标题，悬停显示 A 的规范路径；切到 B 后只显示 B 的 1 个；任何读取请求都不含另一 Workspace 的路径；无 Workspace 的提示见 TC-18。
- 验证方式与证据：AI 浏览器或人工操作；截图；DevTools 的 WebSocket/Remote 帧或客户端日志；两套夹具的文件树对照。
- 清理：切回 A 并关闭面板；夹具保持不变。

### TC-02：清单内容、分组与顺序

- 关联需求：AC-02（FR-02、BR-01）
- 前提与数据：FX-LIST；999 规划中/草稿/standard/P1，998 进行中/开发中/standard/P0，997 已完成/已完成/standard/P2；可选在规划中增加 996 并排在 999 之后，用于验证组内顺序。
- 操作步骤：
  1. 打开面板，观察分区顺序与分区标题。
  2. 逐行核对编号、标题、Phase 文案、Profile、优先级。
  3. 对照 ROADMAP 的分区与行序，确认组内顺序未被打乱。
  4. 准备一个只有目录、没有 ROADMAP 行的 Feature，确认它归入「未登记」。
- 预期结果：分区按「规划中 → 进行中 → 已完成」展示（C-05）；组内保持 ROADMAP 行序（999 在 996 之前）；每行显示编号、标题、Phase 中文文案（C-06 的草稿/开发中/已完成）、`standard`、优先级；无 ROADMAP 行的目录进入「未登记」（C-05）；不把产物存在与否当作阶段完成。
- 验证方式与证据：人工或 AI 浏览器截图；导出列表文本；与 ROADMAP/BRIEF 原文逐行比对。
- 清理：移除临时的 996 与未登记夹具，恢复 FX-LIST。

### TC-03：索引不一致以 BRIEF 为准并修复

- 关联需求：AC-03（FR-09、BR-01、BR-07）
- 前提与数据：FX-MISMATCH；999 的 BRIEF Phase 为 `dev`、Profile 为 standard；ROADMAP 仍放在规划中且规格列写 simple；准备其他 Feature 行作为“不得改动”的对照。
- 操作步骤：
  1. 打开面板并选中 999，记录列表分区、详情字段与 C-07 标记。
  2. 对 BRIEF 与 ROADMAP 计算哈希，确认打开与展示过程中文件未被自动改写。
  3. 点击「修复索引」（C-08），观察列表、详情与标记变化。
  4. 再次对比 ROADMAP，确认只改了 999 行的分区、规格与优先级展示，其他行逐字节不变；确认 BRIEF 未被修复动作改写。
- 预期结果：列表把 999 显示在「进行中」并带「索引待同步」（C-07）；详情显示「开发中」与 `standard`；打开面板不会自动改写任何文件；修复后 ROADMAP 中 999 行移动到「进行中」、规格显示 `standard`，其他行不变，C-07 消失；修复只写 ROADMAP，不改 BRIEF 正文。
- 验证方式与证据：截图；修复前后 `diff -u` 与 `shasum -a 256`；逐行核对 ROADMAP；确认无额外文件变化。
- 清理：恢复 FX-MISMATCH 的原始 BRIEF 与 ROADMAP。

### TC-04：搜索与筛选

- 关联需求：AC-04（FR-03）
- 前提与数据：FX-SEARCH；999 标题「SDD 工作台侧边栏」/`draft`；998 标题「终端面板」/`dev`，一句话描述含 `workbench panel`；如需验证英文标题的大小写不敏感，可另加一个含英文标题的夹具（列为补测项）。
- 操作步骤：
  1. 在搜索框输入「工作台」，观察列表。
  2. 再选择阶段 `draft`，观察搜索与筛选叠加。
  3. 清空搜索与筛选，观察恢复。
  4. 输入 `WORKBENCH`，观察是否匹配 998 的说明（或英文标题）。
  5. 输入一个不存在的词，观察空结果状态，点击「清除筛选」。
- 预期结果：输入「工作台」后只剩 999；叠加 `draft` 后仍只剩 999；清空后恢复两行；`WORKBENCH` 按 FR-03 忽略大小写匹配说明或英文标题；无匹配时显示 C-14 与「清除筛选」（C-14 的操作文案）；筛选状态在当前面板会话内保留（UI-01）。
- 验证方式与证据：AI 浏览器或人工截图；记录输入与可见行；必要时检查可访问名称。
- 清理：清空搜索与筛选，恢复默认列表。

### TC-05：打开产物文档（只读）

- 关联需求：AC-05（FR-05、BR-06）
- 前提与数据：FX-ARTIFACT；999 有 `spec/PRD.md`，无 `design/TECH_DESIGN.md`；布局为默认路径（项目无 `FEATURE_LAYOUT.json`）。
- 操作步骤：
  1. 选中 999，打开详情，观察产物清单与状态点。
  2. 点击 PRD，观察文档视图、顶部路径与返回动作。
  3. 点击「返回详情」（C-10），确认回到详情。
  4. 点击设计产物，观察是否可点、是否出现「未创建」（C-09）。
  5. 在文档视图中检查是否存在编辑、保存或可写控件。
- 预期结果：PRD 在面板内只读渲染，顶部显示实际路径，可返回详情；设计显示「未创建」且不可点击；详情与文档视图都不出现编辑或保存控件；读取路径来自默认布局或 `FEATURE_LAYOUT.json` 的 `artifacts`，不是客户端任意路径；从打开面板到打开 PRD 的交互不超过 3 次（PRD 成功指标）。
- 验证方式与证据：截图；DOM/可访问树中无保存控件；Remote 的 `readDocument` 请求只携带 `featureId` 与 `artifactId`；路径与磁盘一致。
- 清理：返回详情；不改动文件。

### TC-06：新建 Feature 成功

- 关联需求：AC-06（FR-06、BR-02）
- 前提与数据：FX-CREATE；当前最小已用编号 999，`terminal-panel` 未被占用；Workspace 可写；准备提交前快照。
- 操作步骤：
  1. 点击「新建 Feature」（C-04），打开对话框。
  2. 填写标题「终端面板」、slug `terminal-panel`、优先级 P2、Profile `standard`、一句话描述；背景可留空。
  3. 提交并等待完成，观察列表选中与成功提示。
  4. 检查 `998-terminal-panel/BRIEF.md`、`998-terminal-panel/context/_INDEX.md` 与 `mai-specs/ROADMAP.md`。
- 预期结果：创建 `998-terminal-panel/BRIEF.md` 与 `context/_INDEX.md`；BRIEF 的 Phase 为 `draft`、Profile 为 `standard`、优先级为 P2；ROADMAP「规划中」新增 998 行，列形态与目标分区一致；列表刷新并选中 998，显示「已创建 998-terminal-panel」（C-17）；不生成 PRD/设计/测试等其他产物；不残留 `.feature-init.lock`；是否自动打开新 Feature 详情按 PRD 待确认项处理，本用例只要求选中与提示（Q-08）。
- 验证方式与证据：文件树与 `diff -u`；截图；成功提示文本；`ls -la` 确认无锁残留。
- 清理：删除 998 目录并从 ROADMAP 移除 998 行，恢复提交前快照。

### TC-07：新建校验与冲突

- 关联需求：AC-07（FR-06、BR-02、BR-08）
- 前提与数据：FX-CREATE；Workspace 可写；准备“目录在提交前被其他进程占用”的并发场景。
- 操作步骤：
  1. 在 slug 输入 `Terminal_Panel`，提交，观察字段内联错误与其他输入是否保留。
  2. 在 slug 输入已存在的 `terminal-panel`，提交，观察冲突原因与文件变化。
  3. 在面板已选定编号 `998`、写入 BRIEF 之前，用另一个进程或实现阶段提供的并发故障注入抢先创建 `998-terminal-panel/`；随后让提交继续，观察结果。注意不是“提交前已存在 998”：扫描阶段已存在的编号按 BR-02 跳过。
- 预期结果：
  - 第 1 步：字段内联显示 slug 规则（C-22）；不创建任何文件；其他输入保留。
  - 第 2 步：字段内联显示重复 slug 的冲突原因；不创建任何文件；其他输入保留。
  - 第 3 步：按 AC-07 拒绝提交并提示目录冲突，不覆盖现有 `998-terminal-panel/`，不改用其他编号；BRIEF、`context/_INDEX.md`、ROADMAP 均不写入。扫描阶段已经存在的占用编号按 BR-02 跳过，不属于本步。
- 验证方式与证据：提交前后文件树与哈希；截图；控制台无未捕获错误；并发操作记录。
- 清理：删除测试中预创建的目录与任何残留文件，恢复 FX-CREATE。

### TC-08：推进阶段并同步 ROADMAP

- 关联需求：AC-08（FR-07、BR-03、BR-05）
- 前提与数据：FX-PHASE；999 的 Phase 为 `draft`，ROADMAP 行在规划中；准备文件快照。
- 操作步骤：
  1. 选中 999，在阶段控件选择「开发中」，观察确认文案（C-21）。
  2. 取消一次，确认 BRIEF 与 ROADMAP 均未变化。
  3. 再次选择「开发中」并确认，等待完成。
  4. 对比 BRIEF、ROADMAP 与产物目录，观察列表与详情是否同步。
- 预期结果：确认文案包含「草稿 → 开发中」与目标分区「进行中」（C-21）；取消不写入；确认后 BRIEF Phase 为 `dev`，ROADMAP 行移动到「进行中」且规格/优先级不变；列表与详情同步更新；不生成 PRD/设计等文件；不残留锁。
- 验证方式与证据：`diff -u`、`shasum`；截图；文件列表前后对比。
- 清理：恢复 FX-PHASE 的 BRIEF 与 ROADMAP。

### TC-09：回退阶段并同步 ROADMAP

- 关联需求：AC-09（FR-07、BR-03）
- 前提与数据：FX-PHASE-BACK；998 的 Phase 为 `done`，ROADMAP 行在已完成。
- 操作步骤：
  1. 选中 998，选择「评审中」，观察确认文案。
  2. 确认，等待完成。
  3. 对比 BRIEF 与 ROADMAP，观察列表和详情。
- 预期结果：BRIEF Phase 为 `review`；ROADMAP 行移动到「进行中」；其余字段（标题、规格、优先级、说明）不变；列表与详情显示「评审中」；不生成其他产物。
- 验证方式与证据：`diff -u`；截图；逐字段核对。
- 清理：恢复 FX-PHASE-BACK。

### TC-10：外部修改冲突不覆盖

- 关联需求：AC-10（FR-10、BR-05）
- 前提与数据：FX-CONFLICT；面板已打开 999 详情；外部编辑器可修改 BRIEF；准备两个窗口。
- 操作步骤：
  1. 在面板中确认 999 当前优先级为 P1，记下 BRIEF 哈希。
  2. 在外部编辑器把 BRIEF 优先级改为 P0，保存。
  3. 回到面板，把 ROADMAP 说明改为新文本并保存。
  4. 观察提示、草稿与磁盘内容；点击「重新加载」（C-18 的按钮）。
  5. 再次核对详情字段与磁盘内容。
- 预期结果：保存被拒绝，显示「文件已在外部修改，请核对后重试。」（C-18）；草稿保留；磁盘 BRIEF 仍为 P0 与外部写入的说明，未被面板覆盖；点击「重新加载」后显示 P0 与磁盘上的说明，草稿丢弃；磁盘文件未被面板改写。
- 验证方式与证据：双窗口截图；保存前后 `sha256`/`diff -u`；提示文本与按钮截图。
- 清理：把 BRIEF 恢复为 FX-CONFLICT 初始值。

### TC-11：ROADMAP 写入中断与恢复

- 关联需求：AC-11 前半（FR-07、BR-05、BR-08）
- 前提与数据：FX-INTERRUPT；999 `draft` 在规划中；可注入 ROADMAP 写入失败（优先使用实现阶段的故障注入或测试替身）。若只能使用文件权限，需先核对该后端写入是否通过重命名，单纯的 `chmod 0444` 可能不生效，不能据此伪造通过。
- 操作步骤：
  1. 制造“BRIEF 可写、ROADMAP 写入失败”的条件。
  2. 在详情中确认从「草稿」改为「开发中」。
  3. 观察界面提示、列表分区、C-07 与文件内容。
  4. 恢复 ROADMAP 可写，点击提示中的「重试」。
  5. 再次核对 BRIEF、ROADMAP 与标记。
- 预期结果：BRIEF 已写入 `dev`；界面显示「已更新 BRIEF，ROADMAP 未同步。」（C-19）并提供「重试」；列表以 BRIEF 为准显示「进行中」并带 C-07；ROADMAP 未改变；恢复可写后重试成功，ROADMAP 移动到进行中，C-07 消失，两文件同值。
- 验证方式与证据：故障注入日志；`diff -u`；截图；确认恢复后无锁残留。
- 清理：恢复 ROADMAP 与 BRIEF，清除故障注入。

### TC-12：初始化锁竞争（评审新增场景 1）

- 关联需求：AC-11 And、D10、C-23、评审 P1-3/N-2
- 前提与数据：FX-LOCK；Workspace 可写；准备有效的新建表单与一个可保存的元数据/阶段修改；准备锁目录 `mai-specs/.feature-init.lock`。
- 操作步骤：
  1. 用本地终端创建 `mai-specs/.feature-init.lock` 目录，模拟 `my-create-feature` 正在初始化。
  2. 在面板提交一个有效的新建表单，观察提示、输入保留与磁盘变化。
  3. 在已有 999 详情中执行一次保存（阶段或元数据），观察提示与磁盘变化。
  4. 记录锁目录是否仍在、BRIEF/ROADMAP 哈希是否变化。
  5. 删除锁目录，原样重试新建与保存，观察是否成功。
  6. 可选：保留锁并重启/重开面板，确认仍显示 C-23 且锁不会被自动删除（R9 的残留锁规则）。
- 预期结果：锁被占用时，新建与保存都被拒绝并显示「另一个 Feature 初始化正在进行，请稍后重试。」（C-23）及「重试」；对话框/草稿的全部输入保留；期间不写入 BRIEF、ROADMAP，不创建 Feature 目录，锁目录不被面板删除；锁释放后原样重试成功，新建/保存按 TC-06/TC-08 的结果写入；崩溃残留锁不会被自动移除。
- 验证方式与证据：锁目录 `ls -la`；BRIEF/ROADMAP 前后哈希；截图；Host 日志中的锁路径与错误类别。
- 清理：删除锁目录；恢复新建/保存前的文件快照。

### TC-13：目录不可写的只读浏览

- 关联需求：AC-12 前半（FR-11、BR-08）
- 前提与数据：FX-RO-DIR；Workspace 根目录对当前用户不可写但可读（技术方案的只读提示以 Workspace 根的可写性为准）；准备可浏览的 Feature 与 PRD。
- 操作步骤：
  1. 将 Workspace 根目录设为不可写，打开面板。
  2. 浏览列表、切换 Feature、打开 PRD。
  3. 将鼠标悬停或键盘聚焦「新建」、保存、阶段变更按钮，观察提示与禁用状态。
  4. 记录是否发起写入请求。
- 预期结果：列表与文档正常浏览；「新建」「保存」「阶段变更」禁用，悬停/聚焦显示「当前 Workspace 不可写，只能浏览。」（C-16）；不发起写入请求；控制台无未捕获错误（NFR-04）。
- 验证方式与证据：截图；按钮的可访问状态；Remote/WebSocket 日志；控制台日志。
- 清理：恢复 Workspace 根目录权限；不改动夹具内容。

### TC-14：部署级 `DSH_PERMISSION_MODE=read-only`（评审新增场景 2）

- 关联需求：AC-12 And、D9、评审 P1-5
- 前提与数据：FX-RO-DEPLOY；目录本身可写；以 `DSH_PERMISSION_MODE=read-only` 启动 Host；可选准备一个没有 `mai-specs/` 的 Workspace，用于验证不会留下空目录。
- 操作步骤：
  1. 以只读部署模式启动，打开面板并浏览列表与文档。
  2. 悬停/聚焦「新建」、保存、阶段变更，观察禁用与 C-16。
  3. 绕过 UI，用实现阶段提供的 Remote 调用工具分别调用 `createFeature`、`setPhase`、`updateMeta`、`repairIndex`，携带有效参数。
  4. 检查每个调用的返回类别与磁盘变化，特别检查是否创建了 `mai-specs/`、Feature 目录或 `.feature-init.lock`。
- 预期结果：即使目录可写，面板仍整体只读：浏览可用，写按钮禁用并显示 C-16；绕过 UI 的每次写入都被 Host 拒绝并返回 `read-only` 类别；磁盘不产生任何写入，不留下空 `mai-specs/`、目录或锁；帧的 `readOnly` 为真。会话级只读是否参与判断按 D9 的产品取舍另行确认（Q-07），本用例只验证部署级。
- 验证方式与证据：启动命令与环境变量；截图；Remote 返回记录；文件树与哈希；日志。
- 清理：停止只读实例，恢复正常启动方式；删除测试夹具中的任何残留。

### TC-15：外部变更刷新与提示

- 关联需求：AC-13（FR-10、NFR-02）
- 前提与数据：FX-EMPTY-MAISPECS（无 Feature）与 FX-LIST；可从外部创建目录、写 BRIEF 与 ROADMAP 行；准备计时工具或录屏。
- 操作步骤：
  1. 在无 Feature 的 Workspace 打开面板，记录当前状态。
  2. 外部创建 `997-terminal-panel/` 并写入 BRIEF、向 ROADMAP 添加行，开始计时，观察 997 出现的时间；重复 3 次。
  3. 打开 999 详情，从外部修改 999 的 BRIEF，观察 2 秒内列表与详情提示。
  4. 确认当前详情没有被强制切换、阅读位置保留；点击提示条的「重新加载」。
  5. 使用面板刷新按钮再执行一次刷新，观察是否重开基线并保留选中项。
- 预期结果：997 在 2 秒内出现（3 次计时均满足）；当前详情不被强制切换；999 的详情出现外部修改提示条并提供「重新加载」（具体文案是否复用 C-18 见 Q-06），阅读位置保留；重新加载后显示磁盘内容；手动刷新同样重开基线，选中项与滚动位置保留（P2-6/P2-10 的设计口径）。
- 验证方式与证据：计时录屏或秒表记录 3 次；截图；文件 `diff`；帧的 `revision`/`degraded` 记录。
- 清理：删除 997 目录与 ROADMAP 行；恢复 999 的 BRIEF。

### TC-16：键盘与读屏

- 关联需求：AC-14（FR-12、NFR-05、BR-09）
- 前提与数据：FX-LIST；只使用键盘与 VoiceOver；可访问性检查工具可选。
- 操作步骤：
  1. 仅用 Tab 进入侧边栏 SDD 入口，按 Enter 打开面板。
  2. 用方向键在 Feature 间移动，观察焦点与选中态；按 Enter 打开详情。
  3. Tab 到「新建 Feature」并打开对话框，观察焦点进入首个字段。
  4. 按 Escape 取消，观察焦点是否返回触发控件。
  5. 用 VoiceOver 抽查阶段、索引状态、图标按钮的可访问名称。
- 预期结果：每一步焦点可见且顺序合理；方向键移动选中，Enter 打开详情；对话框打开时焦点进入首个字段并在对话框内不逃逸，关闭后返回「新建」；阶段与索引状态有文本标签，不只靠颜色；所有图标按钮有可访问名称；仅用键盘可完成浏览、打开、新建、保存与取消（NFR-05）。
- 验证方式与证据：仅键盘录屏；VoiceOver 转写；可访问树截图；焦点轨迹记录。
- 清理：关闭对话框与面板。

### TC-17：缺失 `mai-specs` 的空状态与创建（评审新增场景 3）

- 关联需求：AC-15 首条（FR-11、BR-06）、评审 P1-2
- 前提与数据：FX-EMPTY（Workspace 根下没有 `mai-specs/`，目录可写）；可选 FX-EMPTY-MAISPECS（`mai-specs/` 存在但无 Feature）。
- 操作步骤：
  1. 打开面板，观察状态、主操作与控制台。
  2. 点击「新建 Feature」（C-04），填写有效表单并提交。
  3. 观察列表是否自动出现新 Feature；检查 `mai-specs/`、`NNN-slug/BRIEF.md`、`context/_INDEX.md`、`ROADMAP.md`。
  4. 可选：在 `mai-specs/` 存在但无 Feature 的夹具中打开面板，观察「还没有 Feature」（C-13）。
- 预期结果：没有 `mai-specs/` 时显示「还没有 mai-specs」与「新建第一个 Feature 时会自动创建目录。」（C-12），「新建 Feature」可用；不显示 C-15 错误态，不展示部分解析结果；创建后目录自动出现，列表在 2 秒内出现新行并选中，显示 C-17；可选场景显示 C-13；控制台无未捕获错误（NFR-04）；不留下锁。
- 验证方式与证据：截图；文件树；控制台日志；计时；`ls -la` 确认无锁。
- 清理：删除新建的 `mai-specs/` 或 Feature，恢复 FX-EMPTY。

### TC-18：无 Workspace 与读取失败

- 关联需求：AC-15 And（FR-11、BR-06）
- 前提与数据：FX-NO-WS；FX-UNREADABLE（`mai-specs/` 存在但不可读）。
- 操作步骤：
  1. 在没有 Workspace 的客户端打开面板，观察提示与是否发起读取、是否显示新建。
  2. 在有 Workspace 但 `mai-specs/` 不可读时重新加载，观察错误状态与操作。
  3. 恢复可读，点击「重试」，观察列表恢复。
- 预期结果：无 Workspace 时显示「选择一个 Workspace」与说明「SDD 工作台只显示当前 Workspace 下的 mai-specs。」（C-11），不发起读取，不显示新建；`mai-specs/` 不可读时显示「无法读取 mai-specs」（C-15）与具体原因、主操作「重试」，不展示部分解析结果；恢复后重试成功加载；两种状态控制台无未捕获错误（NFR-04）。
- 验证方式与证据：截图；Remote/WebSocket 日志（无 Workspace 时无读取请求）；控制台日志；恢复后的列表截图。
- 清理：恢复 `mai-specs/` 权限；关闭面板。

### TC-19：未知阶段只读

- 关联需求：AC-16（FR-07、BR-03）
- 前提与数据：FX-UNKNOWN；999 的 BRIEF Phase 为 `archived`；ROADMAP 保持其当前分区；准备文件快照。
- 操作步骤：
  1. 打开 999 详情，观察阶段控件、旁注与列表分区。
  2. 尝试修改标题、优先级或说明并保存。
  3. 观察「修复索引」入口是否可用；若可见，尝试执行并记录结果。
- 预期结果：阶段控件显示 `archived` 并禁用，旁注「未知阶段，仅显示。」（C-20）；列表分区按 ROADMAP 现状显示并带 C-07；按 AC-16 与已修正的 `updateMeta`，标题、优先级、说明仍可编辑并保存，ROADMAP 行保持当前分区；「修复索引」不可用或执行被拒绝。
- 验证方式与证据：截图；保存前后 `diff`；代码位置引用；控制台日志。
- 清理：恢复 999 的 BRIEF。

### TC-20：编辑标题、优先级与说明

- 关联需求：AC-17（FR-08、BR-04、BR-05）
- 前提与数据：FX-META；999 标题「SDD 工作台侧边栏」、优先级 P1、ROADMAP 说明为旧文本；Workspace 可写；目录名 `999-sdd-workbench-panel`。
- 操作步骤：
  1. 在详情中把标题改为「SDD 工作台」、优先级改为 P0、说明改为新文本，保存。
  2. 检查 BRIEF、ROADMAP 与目录名。
  3. 观察列表与详情是否显示新值；尝试修改 Profile。
- 预期结果：BRIEF 的标题与优先级更新；ROADMAP 行的标题、规格、优先级与说明同步更新；目录名 `999-sdd-workbench-panel` 与 slug 不变；Profile 仍为 `standard` 且不可编辑；列表与详情显示新值；不修改 BRIEF 的正文段落、人工批注或其他产物。
- 验证方式与证据：`diff -u`；文件树；截图；Profile 控件不可编辑的检查。
- 清理：恢复 FX-META。

### TC-21：标题与说明转义（评审新增场景 4）

- 关联需求：AC-17、BR-02、TECH_DESIGN §2.3.1、评审 P1-4
- 前提与数据：FX-ESCAPE；可写 Workspace；准备含 `|`、`]`、换行、反斜杠的标题（例如 `A|B]C\D`，并通过粘贴包含换行）；说明含 `|`；可选一个四列 ROADMAP 分区与一个 CRLF 行尾的 BRIEF 夹具用于回归。
- 操作步骤：
  1. 新建一个 Feature，标题包含 `|`、`]`、反斜杠和换行，说明包含 `|`，提交。
  2. 重新打开/刷新面板，观察该 Feature 是否仍被识别、标题与说明如何显示、列表行数是否变化。
  3. 检查 BRIEF 的 H1 是否仍为单行、ROADMAP 行是否仍为单行、目标分区列数是否不变；记录转义后的实际文本。
  4. 在详情中把标题与说明改为含上述特殊字符的新值并保存，重复检查。
  5. 可选：在四列分区执行一次说明更新，确认仍为四列并使用 `规格：{profile}；` 前缀；在 CRLF 的 BRIEF 上更新阶段或优先级，确认行尾仍为 CRLF。
- 预期结果：标题中的换行被折叠为单个空格，H1 不被拆成两行（设计 `sanitizeInline`）；ROADMAP 链接文字对 `[`/`]` 转义，单元格对 `\`、`|`、换行转义，行仍被识别为 Feature，物理行数与列数不变；说明中的 `|` 不改变列数；重新加载后 Feature 仍显示、可选中，无解析错误；四列分区保持四列并带 `规格：standard；` 前缀；CRLF 文件写回后仍为 CRLF。
- 验证方式与证据：`diff -u` 展示 BRIEF 与 ROADMAP 的精确行；用列计数脚本或人工核对分隔符数量；重新加载截图；CRLF 用 `file` 或十六进制检查。
- 清理：删除测试 Feature 或恢复 FX-ESCAPE 快照。

### TC-22：主会话切换与默认 Workspace 作用域（评审新增场景 5）

- 关联需求：AC-01、D2、评审 P1-1、`StandardSourceBinding.key`
- 前提与数据：FX-SESSION；Workspace A/B 都可读且各含不同 Feature；可复现“无主会话”；可在 A/B 的会话之间切换主会话；面板未做显式 Workspace 选择。
- 操作步骤：
  1. 在无主会话状态下打开面板，记录默认 Workspace 与列表。
  2. 把 B 中的会话设为主会话，关闭并重新打开面板，记录默认 Workspace。
  3. 不选择 Workspace，直接把主会话切换到 A，观察面板默认作用域是否跟随并重载。
  4. 在面板中显式选择 B，然后把主会话切到 A，观察是否仍停留在 B。
  5. 记录每一步 Remote 请求中的 `workspaceId` 与列表内容。
- 预期结果：无主会话时默认使用 Workspace 列表首项；主会话在 B 时默认 B；没有显式选择时，切换主会话后默认作用域跟随到 A 并只显示 A 的 Feature；显式选择优先于主会话，选中 B 后切换主会话仍停留在 B；任何一步都不混合显示两个 Workspace 的 Feature，请求只携带目标 `workspaceId`。该顺序来自技术方案；PRD Q-01 仍标待确认，见 Q-03。
- 验证方式与证据：截图；Remote/WebSocket 帧中的 `workspaceId`；客户端状态或 DevTools；会话切换操作录屏。
- 清理：恢复主会话与 Workspace 选择；关闭面板。

### TC-23：ROADMAP 解析失败降级为「未登记」

- 关联需求：FR-02、BR-01、评审 P2-1/P2-2
- 前提与数据：FX-ROADMAP-BROKEN；Feature 目录与 BRIEF 正常，ROADMAP 表头损坏或存在重复 id；可选准备超过 4 MiB 的 ROADMAP 验证 `MAX_ROADMAP_BYTES` 降级。
- 操作步骤：
  1. 打开面板，观察列表是否仍展示 Feature、分区是什么。
  2. 检查是否出现整面板 C-15 错误态。
  3. 检查 Host 诊断/日志中的 ROADMAP 解析失败记录。
  4. 对比打开前后的所有文件哈希，确认未写入。
  5. 可选：尝试一次阶段变更，记录是否被拒绝且不产生部分写入（具体提示文案未登记，见 Q-04）。
- 预期结果：Feature 仍可展示，ROADMAP 不可解析时所有行退化为「未登记」（C-05）；不进入 C-15 整面板错误态；解析原因记录在诊断/日志中，不新增用户文案；不自动改写任何文件；写操作在 ROADMAP 无法解析时不产生部分写入。
- 验证方式与证据：截图；Host 日志或帧 `diagnostics`；`shasum` 前后对比；可选写入尝试的日志。
- 清理：恢复 ROADMAP 原文。

### TC-24：ROADMAP 正文旧 `Feature-` 编号拒绝新建

- 关联需求：BR-02、评审 P2-5
- 前提与数据：FX-LEGACY；ROADMAP 正文含 `Feature-123` 文本；可选存在 `Feature-123/` 目录；Workspace 可写；准备提交前快照。
- 操作步骤：
  1. 打开面板，确认旧编号目录不被当作 Feature 列表项。
  2. 打开新建对话框，填写有效表单并提交。
  3. 观察是否创建文件、是否保留输入、是否显示拒绝原因。
- 预期结果：提交被拒绝，不创建任何目录或文件，不写入 BRIEF/ROADMAP；输入保留；旧 `Feature-` 目录不被列表识别为 Feature；拒绝原因的文案未在 PRD §8 登记（Q-04），本用例只判定“拒绝且无写入”，不新增文案。
- 验证方式与证据：提交前后文件树与哈希；截图；Host 日志中的 `legacy-numbering` 类别。
- 清理：恢复 FX-LEGACY。

### TC-25：深层产物新增需聚焦或手动刷新

- 关联需求：FR-04、FR-05、评审 P2-6
- 前提与数据：FX-ARTIFACT-ADD；面板已打开 999 详情，`design/TECH_DESIGN.md` 初始不存在；正常 watcher 模式（非降级轮询）。
- 操作步骤：
  1. 确认详情中设计产物显示「未创建」（C-09）。
  2. 外部创建 `design/TECH_DESIGN.md`，等待超过 2 秒，观察是否自动变化。
  3. 让面板重新获得焦点，或点击刷新按钮，观察状态变化。
  4. 打开该产物，确认可只读渲染。
- 预期结果：正常 watcher 下，深层目录中新增的产物不会触发自动刷新，2 秒后仍显示「未创建」；面板重新获得焦点或手动刷新后显示已创建，可打开并渲染；选中项与滚动位置保留；若处于降级轮询模式，2 秒内自动出现属于可接受行为，需记录 `degraded` 状态，不作为失败。
- 验证方式与证据：计时截图；文件树；帧的 `degraded` 标志；刷新前后截图。
- 清理：删除新增的产物文件。

### TC-26：流失败显示 C-15 并可重试

- 关联需求：FR-11、评审 P2-10、C-15
- 前提与数据：FX-STREAM-FAIL；面板已就绪并显示列表；可制造 `follow` 流终止（停止 Host 服务、断开连接或移除 Workspace）并随后恢复。
- 操作步骤：
  1. 面板就绪后制造流终止，观察界面状态、原因与控制台。
  2. 确认是否自动重连。
  3. 恢复 Host/连接，点击「重试」，观察列表、选中项与滚动位置。
- 预期结果：流失败或结束后进入「无法读取 mai-specs」错误态（C-15），显示具体原因与「重试」，不自动重连；列表不被部分合并或残留旧行；恢复后点击重试重开基线，列表正确，选中项与滚动位置保留；控制台无未捕获错误（NFR-04）。
- 验证方式与证据：时间线截图；网络/Remote 日志；控制台日志；恢复后的列表截图。
- 清理：恢复 Host/连接；关闭面板。

### TC-27：仅改说明时的 BRIEF 版本推进（观察项）

- 关联需求：FR-08、BR-05、评审 P2-8（已知延后）
- 前提与数据：FX-SUMMARY-ONLY；两个面板/窗口 P1、P2 同时打开 999，初始版本一致；Workspace 可写。
- 操作步骤：
  1. 在 P1 中只修改 ROADMAP 说明，标题与优先级不变，保存。
  2. 观察 P1 的列表与详情是否一致。
  3. 记录 BRIEF 的内容哈希、mtime 与版本（如可从帧或调试接口读取）；在 P2 中尝试一次保存，记录是否出现 C-18。
- 预期结果：说明保存成功，列表与详情一致；观察 BRIEF 是否被重写、版本是否推进，以及 P2 是否因此进入 `stale`/C-18。当前设计明确延后跳过未变化的 BRIEF 写入（P2-8），因此版本推进与随之而来的 stale 属于已知行为，本轮只记录、不判失败；若造成明显的误冲突，登记为后续改进（Q-05）。
- 验证方式与证据：BRIEF 哈希/mtime；帧版本；P2 冲突截图；操作日志。
- 清理：恢复说明文本与 999 的 BRIEF。

## 待确认与补齐事项

| 编号 | 事项 | 来源/证据 | 影响用例 | 状态与处理建议 |
|---|---|---|---|---|
| Q-01 | 新建时目标目录被并发占用：AC-07 要求“拒绝并提示目录冲突”；扫描阶段已存在的编号按 BR-02 跳过 | PRD AC-07、BR-02；`CODE_DESIGN §4` | TC-07 第 3 步 | 已按“当前 AC 原样实现”决定：选定目标后被并发创建 → `conflict`；扫描时已占用 → 跳过。设计已同步 |
| Q-02 | 未知阶段时 AC-16 要求“其他字段仍可编辑”；原 `updateMeta` 会拒绝 | PRD AC-16；`CODE_DESIGN §5` | TC-19 第 2 步 | 已按“当前 AC 原样实现”决定：未知 Phase 仍可编辑，ROADMAP 行保持当前分区；设计已同步 |
| Q-03 | 默认 Workspace 顺序：PRD Q-01 仍标待确认；技术方案采用“显式选择 → 含主会话的 Workspace → 列表首项” | PRD 待确认事项；TECH_DESIGN §2.3.5 | TC-22 | 建议按技术方案验收，并回填 PRD Q-01 |
| Q-04 | 部分失败原因没有登记文案：重复 slug 的冲突原因、目录冲突、旧 `Feature-` 编号、编号耗尽、ROADMAP 不可解析时的写拒绝 | PRD §8 文案表；CODE_DESIGN §4～§6 | TC-07、TC-23、TC-24 | 需产品补充文案或明确“只验证拒绝”；不得在用例中新增未登记文案 |
| Q-05 | 仅改说明仍重写 BRIEF 并推进版本，可能让其他面板进入 `stale` | 评审 P2-8；CODE_DESIGN §5 注释 | TC-27 | 已按设计延后；作为观察项，若误冲突明显再排期 |
| Q-06 | 被动外部修改提示条是否复用 C-18 的文案与「重新加载」按钮未明确 | PRD FR-10、UI-01；C-18 | TC-15 第 3～4 步 | 待确认；确认前只验证“提示条 + 重新加载”存在 |
| Q-07 | D9 明确会话级只读不参与面板判断，仅部署级 `read-only` 生效；这是产品取舍 | TECH_DESIGN D9；评审复评 | TC-14 | 待负责人确认；本计划按 D9 验证部署级 |
| Q-08 | 新建成功后是否自动打开新 Feature 详情 | PRD 待确认事项 | TC-06 | 本计划只要求“列表选中 + C-17”，不要求自动进入详情 |
| Q-09 | 是否允许任意阶段跳转与回退（含 `done` → `review`） | PRD 待确认事项；AC-09 | TC-09 | AC-09 已给出回退预期，按 AC 验收；PRD 可回填 |
| Q-10 | 标题编辑是否同步改目录名/slug | PRD 待确认事项；BR-04、AC-17 | TC-20 | 按 AC-17 与 BR-04 验收“不改目录与 slug” |
| Q-11 | `access(W_OK)` 在 Windows 的可靠性未核验 | TECH_DESIGN R7；评审 P2-11 | TC-13 | 本计划在 macOS 执行；Windows 作为补测项 |
| Q-12 | 远程/SSH Workspace 不在本期范围，但读取失败应进入 C-15 而非崩溃 | TECH_DESIGN D8、R6 | 未覆盖 | 如后续纳入范围，补一条远程路径错误态用例 |
| Q-13 | 四/五列混排与 CRLF 保留属于设计约束，不是 PRD 的独立 AC | TECH_DESIGN §2.3.1；R1 | TC-21 补充步骤 | 作为回归补验；失败时应视为文件格式风险而非新增需求 |
| Q-14 | NFR-01 首次加载性能与 NFR-03 无半成品需要专项故障注入/性能测试，业务用例不单独展开 | PRD NFR-01、NFR-03 | DT-09 | 由实现阶段补测并保留证据 |
| Q-15 | `scripts/` 下没有 Web 客户端 Run & Debug 的 `.sh`；按项目规则执行前需补齐，并统一输出到 `logs/` | 项目 CLAUDE.md；`scripts/` 现状 | 全部用例 | 执行前补齐启停脚本与环境说明；本轮未执行 |
| Q-16 | 英文界面文案与截断未在业务用例中逐条展开 | FR-12、C-01～C-23 的英文列 | TC-16 | 建议在实现阶段用 locale 检查与 UI 走查补验；本轮不执行 |

### 未执行与补测说明

- 本计划未执行任何用例，未启动服务，未运行构建或测试，未安装依赖，未联网。
- 已有开发测试为空，DT-01～DT-09 全部待实现阶段补齐；在补齐并通过之前，不能以“计划已写”或“文档存在”声称本 Feature 已验收。
- 需要实现阶段提供的最小执行条件：可启停的 Web 客户端脚本、可选插件开启方式、测试 Workspace 夹具、ROADMAP 写入失败的故障注入、双窗口与读屏环境、Remote 调用入口。
- 执行后应在本文件追加“执行结果”表，记录时间、被测版本与未提交改动、环境、逐项结果与证据；未执行项保持“未执行”，不能用文档检查替代真实链路证据。

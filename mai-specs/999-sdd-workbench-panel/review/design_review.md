# 技术方案评审：SDD 工作台侧边栏

> Feature：999 | 有效需求来源：[spec/PRD.md](../spec/PRD.md) | 评审对象：[design/TECH_DESIGN.md](../design/TECH_DESIGN.md)、[design/CODE_DESIGN.md](../design/CODE_DESIGN.md) | 代码基线：master@4b399c39a6 | 评审日期：2026-11-28
>
> **复评状态：第二轮通过（2026-11-28，见文末）。**

## 总体结论

**需要修改。** 方案的主干成立：单包双端、按 Workspace 作用域、行级渲染 + CAS 写回、Host 单一 `follow` 流、`index-out-of-sync` + `repairIndex`，都能以当前要求的最小复杂度覆盖 PRD 的 12 条 FR 与 17 条 AC，且与仓库既有能力（`ctx.fs`、`workspaceRegistry`、`sidebar.panellist`/`main` 槽位、`TypertRemoteService`）对齐。D9 发现 `fs-sandbox` 省略 policy 时回退到 `process.cwd()` 是本次评审中最有价值的修正，保留。

但存在 5 项 P1，其中 3 项会直接导致验收失败或文件损坏（当前会话来源取错字段、`mai-specs` 不存在时空状态被拒绝、标题/说明未转义）；2 项涉及并发与部署策略（未参与 `my-create-feature` 的锁、覆盖部署级 `read-only`）。P1 修复前不建议进入测试计划或实现。

本次重点：fs-sandbox 写入策略、BRIEF/ROADMAP 行级解析与 4/5 列兼容、`index-out-of-sync` 语义、Watcher 生命周期、单包双端与当前会话来源。未覆盖：客户端视觉细节、真实浏览器渲染、`my-create-feature` 脚本自身的并发缺陷（只评本方案是否受影响）。

## 关键发现

### P1（重要，修复后方可进入下一阶段）

#### P1-1 当前会话来源取了不存在的字段

- **证据**：[CODE_DESIGN.md:745](../design/CODE_DESIGN.md) 使用 `observable.getSnapshot().sessionId`；`StandardSourceBinding` 的公开字段是 `key`（`packages/client/ui-slots/src/renderer.ts:76-89`），`UiSession.publishMain` 也以 `this.current.value.key as SessionId` 读取主会话（`packages/client/ui-session/src/client/index.ts:445-446`）。
- **触发条件**：面板首次打开、需要按“当前会话所属 Workspace”确定默认作用域。
- **影响**：`sessionId` 永远为 `undefined`，默认作用域静默退化为列表首项；PRD 的 Q-01 假设没有真正实现，且在多个 Workspace 下会展示错误项目。
- **动作**：改为读取 `.key`；在 `useMainSession` 的单测中覆盖“无主会话/切换主会话/非 Session 作用域”三种输入。若评审最终不接受依赖 `adapter.current`，则删除该 Hook，改为“列表首项 + 手动选择”，并同步 PRD 的 Q-01。

#### P1-2 `mai-specs` 不存在时快照构建会失败，空状态无法显示

- **证据**：[CODE_DESIGN.md:558-561](../design/CODE_DESIGN.md) 的 `buildFrame` 直接 `fs.listDir(paths.specs)`；`fs-local.listDir` 对缺失目录抛 `FS_NOT_FOUND`（`packages/fs/fs-local/src/index.ts:206-215`）。`resolve` 对缺失的 `mai-specs` 本身是可用的（`packages/fs/fs-local/src/fsio.ts:193-215` 会 realpath 最近祖先并补回缺失段），所以问题只在 `listDir`。
- **触发条件**：Workspace 根下没有 `mai-specs/`（AC-15 的空状态）。
- **影响**：`follow` 在基线构建时抛错，面板进入错误态而不是“还没有 mai-specs”；新建入口不可用，AC-15 首条不通过。
- **动作**：`listFeatureDirectories` 捕获 `FS_NOT_FOUND` 返回空数组；`buildFrame` 把“无 mai-specs”作为正常帧 + 诊断，而不是异常；`attachAll` 对缺失路径使用 `ctx.fs.watch` 的“观察创建”能力；补 AC-15 的集成用例。

#### P1-3 未参与 `my-create-feature` 的跨进程锁，ROADMAP 可能被静默覆盖

- **证据**：初始化脚本在 `mai-specs/.feature-init.lock` 下串行化创建与 ROADMAP 写入，并在锁内重读 ROADMAP（`.claude/skills/my-create-feature/scripts/init-feature.mjs:207-231`）；方案只在进程内用 `WorkspaceWriteQueue` 串行（TECH_DESIGN §2.3.2），未读取或获取该锁。
- **触发条件**：面板打开期间用户或编排者同时运行 `my-create-feature`（或未来其他遵循该锁的工具）。
- **影响**：脚本在持锁后读取 ROADMAP，再无条件 rename 写回；面板在此期间的成功写入可能被脚本的旧快照覆盖，导致新建行丢失。BRIEF 仍在，可用 `repairIndex` 恢复，但不是零成本，且用户不会预期。
- **动作（二选一，推荐前者）**：
  1. 面板在所有写操作（create/setPhase/updateMeta/repairIndex）前用本地 `node:fs` 获取同一锁目录，`EEXIST` 时返回“初始化锁被占用”的可恢复错误，`finally` 释放；与 D8 的本地限制一致。
  2. 至少在所有写操作前 `lstat` 该锁，存在即拒绝并提示；接受检查与写入之间的残余竞态，并在 R 表注明。
- 同时在 T3 增加“面板写入 + 脚本并发”的测试或故障注入用例。

#### P1-4 标题/说明未转义或校验，可破坏 BRIEF/ROADMAP

- **证据**：[CODE_DESIGN.md:168](../design/CODE_DESIGN.md) 的 `renderTitle` 直接拼接 `# NNN: ${title}`；[CODE_DESIGN.md:253](../design/CODE_DESIGN.md) 的 `renderRow` 只对单元格做转义，未对链接文字中的 `[`/`]` 做处理。初始化脚本的 `table()` 会转义 `\`、`|`、换行，并对标题额外转义 `[`/`]`（`init-feature.mjs:115`）。
- **触发条件**：标题包含换行、`]`、`|`、反斜杠；ROADMAP 说明包含 `|` 或换行。
- **影响**：换行把 H1 拆成两行，BRIEF 解析失败；`]` 截断 Markdown 链接，ROADMAP 行不再被识别为 Feature；`|` 改变列数。均可造成文件损坏，且部分场景在下次读取时才暴露。
- **动作**：新增统一的 `sanitizeInline`（拒绝/折叠 `\r\n`）与 `escapeCell`（`\`→`\\`、`|`→`\|`、换行→`<br>`、标题链接文字 `[`/`]`→转义）；对标题、说明、优先级在写入前校验（长度上限与字符集）；补含 `|`、`]`、换行的单测。与初始化脚本保持一致，避免两个写入者产生不同格式。

#### P1-5 D9 覆盖部署级 `read-only`，需要明确策略

- **证据**：base 组合以 `DSH_PERMISSION_MODE ?? 'workspace-write'` 作为部署默认（`packages/bundle/base/cordis.patch.yml:249-253`），本文 D9 固定传 `workspace-write`（TECH_DESIGN:78、:180），未读取 `ctx.sandboxPolicy.defaultMode`。
- **触发条件**：运维把 `DSH_PERMISSION_MODE=read-only` 作为全局只读部署；用户仍可通过面板写入 Workspace。
- **影响**：面板绕过部署的只读意图，属于权限语义冲突；虽然写操作被限制在目标 Workspace、非 owner 也已被 Remote 拒绝，但与运维配置不一致。
- **动作**：注入可选 `sandboxPolicy`；`defaultMode === 'read-only'` 时把帧的 `readOnly` 置真并拒绝写入（返回 `read-only`），否则用 `workspace-write` + 目标 Workspace 根。把这个分支写进 D9 与 AC-12 的验证。若负责人确认“面板动作应无视部署只读”，需在 D9 明确记录该例外、范围和退出条件。

### P2（建议，可延后但应记录）

| 编号 | 发现 | 证据 | 触发条件与影响 | 建议动作 |
| ---- | ---- | ---- | -------------- | -------- |
| P2-1 | `buildFrame` 对 ROADMAP 解析失败的处理与评审说明不一致 | [CODE_DESIGN.md:558-570](../design/CODE_DESIGN.md) 与 TECH_DESIGN:531 的“分区退化为 unlisted” | ROADMAP 表头损坏或重复 id 时，逐行解析会抛错，整个快照可能失败 | 在 `buildFrame` 中解析一次并 `try/catch`；失败时传 `undefined` + 诊断，所有行 `section='unlisted'` |
| P2-2 | 每个 Feature 重复解析同一份 ROADMAP | [CODE_DESIGN.md:566-570](../design/CODE_DESIGN.md) 将 `roadmap` 原始文件传给每行 | 100 个 Feature 时重复解析 100 次，影响 NFR-01 | 解析一次后传 `RoadmapDoc`；`readFeatureRow` 只做查表 |
| P2-3 | BRIEF 读取先 `readText` 后判断大小 | TECH_DESIGN:181 声称有上限，但 `readGuardedFile` 未在读取前检查 `stat.size` | 超大 BRIEF 会先被完整读入 | 在 `readGuardedFile` 中先 `stat.size`，超过 `MAX_BRIEF_BYTES` 直接标记不可读；补边界测试 |
| P2-4 | 1000 个 BRIEF 无并发上限 | [CODE_DESIGN.md:565](../design/CODE_DESIGN.md) 的 `Promise.all` | 极端项目可能触发 FD/内存峰值 | 以 8–16 的有界并发读取；保持结果顺序 |
| P2-5 | `scanUsedNumbers` 未检查 ROADMAP 正文中的 `Feature-` | 脚本检查 `/\bFeature-\d+\b/`（`init-feature.mjs:246-248`） | 旧编号只出现在索引文字里时，面板会继续新建，脚本随后拒绝 | 在 `scanUsedNumbers` 中同时检查 ROADMAP 文本；补夹具 |
| P2-6 | 产物新增（如 `spec/PRD.md`）不在监听范围内 | `fs-local` 的目录 watch 只覆盖直接子项（`packages/fs/fs-local/README.md:59`）；`spec/` 内新增文件不是 Feature 目录的直接子项 | 面板打开时由 Agent 创建 PRD，详情仍显示“未创建”直到下一次刷新 | 明确选择：监听已存在的产物父目录（`spec`/`design`/`test`/`review`），或在 PRD 中把“产物存在性实时更新”降为“聚焦/手动刷新时更新”；不要保留当前“已覆盖”的表述 |
| P2-7 | 目录 watch 覆盖 BRIEF 内容修改的表述前后矛盾 | TECH_DESIGN:198 列的是目录，随后说“通过监听 BRIEF.md 文件本身捕获” | 读者无法判断是否真的有 BRIEF 文件 watch；若目录 watch 覆盖，则第二句应删除 | 改为“Feature 目录的直接子项 watch 覆盖 BRIEF.md 原地修改”，并在 T4 加一条内容修改用例；若不覆盖，则显式增加 BRIEF 文件 watch |
| P2-8 | `updateMeta` 即使只改说明也重写 BRIEF | [CODE_DESIGN.md:437-460](../design/CODE_DESIGN.md) | 无意义的版本推进会让其他打开的面板进入 `stale` | 比较渲染结果；未变化时跳过 BRIEF 写入，并定义此时 ROADMAP 失败的结果语义 |
| P2-9 | `main` 槽位的 `store` 形态未写明 | [CODE_DESIGN.md:710-718](../design/CODE_DESIGN.md) 传入 `createWorkbenchStore(ctx)` | Slot 接受共享 handle 或工厂；形态不符会运行期失败 | 明确实现 `StoreDecl`（含 `create()`）；参照 `ui-plugin-manager` 的 `{ ...handle, create }` 形态 |
| P2-10 | 流失败与重连未定义 | TECH_DESIGN §2.3.5 只描述帧到达 | Workspace 被删除、Host 重启、权限变化时客户端可能停在加载态 | 定义流终止后的错误态与“重试”行为（复用 C-15），并在 `Store` 中关闭旧流 |
| P2-11 | `readOnly` 的 `access(W_OK)` 在 Windows 不可靠 | TECH_DESIGN:202；R7 已列 | 按钮状态与真实权限不一致 | 保持“提示而非授权”的定位即可；写失败后立即把 `readOnly` 置真并提示，测试覆盖 Windows 或注明未核验 |

### 已确认成立、建议保持

- **D9 的根因判断成立**：`fs-sandbox.checkedTarget` 在省略 policy 时调用 `ctx.sandboxPolicy.resolve()`（`packages/fs/fs-sandbox/src/index.ts:156-176`），base 的 fallback 根是 `process.cwd()`，与任意 Workspace 路径都可能不同。显式传目标根是必要修正。
- **行级渲染方向正确**：ROADMAP 的 4/5 列形态与初始化脚本 `roadmapWithRow` 的规则一致（`init-feature.mjs:114-137`），`moveRow` 的先删后插与索引调整在源/目标同分区、目标在前/在后四种情形下推演正确。
- **`index-out-of-sync` 语义与 BR-05 一致**：BRIEF 先写、ROADMAP 后写、第二步失败返回部分结果、`repairIndex` 只写 ROADMAP 且幂等；客户端保留草稿的路径也正确。
- **Watcher 的引用计数、`closed` 幂等、失败先关闭再降级轮询**是必要且足够的 MVP 处理；`ctx.fs.watch` 对缺失路径的“观察创建”能力可支撑空状态。
- **单包双端**有 `client-ui-cot-translation` 先例，且只有一个 Remote 命名空间与一套类型；拆包会增加装配与类型边界成本，当前没有证据要求拆分。
- **`ctx.uiSession.adapter.current`** 是公开类型（`packages/client/ui-slots/src/renderer.ts:98-106`），但属于 renderer-facing；若 P1-1 修复后评审仍不接受，退化为手动选择是可逆的最小方案。

## 待验证事项

| 事项 | 依据/影响 | 验证方式 | 负责人/状态 |
| ---- | --------- | -------- | ----------- |
| 目录 watch 是否真的覆盖直接子文件的内容修改 | P2-7，决定是否需要 BRIEF 文件 watch | 在 fs-local 测试环境写入 BRIEF.md 并观察 `changed` 回调；或读 chokidar `depth: 0` 的实际事件 | 待验证 |
| 面板写入与 `my-create-feature` 并发时的最终一致性 | P1-3 | 故障注入：持锁运行脚本 + 面板保存；断言无行丢失 | 待验证 |
| 部署 `read-only` 下面板的预期行为 | P1-5 | 以 `DSH_PERMISSION_MODE=read-only` 启动，确认写入被拒且 UI 禁用 | 待负责人决定 |
| `StandardSourceBinding.key` 在主会话切换时的更新时机 | P1-1 | 客户端单测：切换主会话后 `useMainSessionId` 返回新 id | 待验证 |

## 本次必须补齐 / 可以删减或延后 / 保持现状

**必须补齐（P1）**

1. `.key` 修正与对应单测（P1-1）。
2. 缺失 `mai-specs` 的空帧与创建观察（P1-2）。
3. 参与或至少检测 `.feature-init.lock`（P1-3）。
4. 标题/说明的转义与校验，及其单测（P1-4）。
5. 部署 `read-only` 的处理分支与验证（P1-5）。

**可以删减或延后**

- `modifiedAt` 展示：本地方路径才有，可先省略该列，减少 `node:fs` 依赖；若保留，按 D8 注明限制（P2）。
- 产物存在性的实时监听：若不在 MVP 承诺内，明确改为聚焦/手动刷新，避免为 5 个产物 × N 个 Feature 增加 watcher（P2-6）。
- `updateMeta` 的 BRIEF 跳过优化可延后，但需先确认 `stale` 语义（P2-8）。

**保持现状**

- 单包双端（D1）、Workspace 作用域（D2）、CAS 写回（D3）、单一 `follow` 流（D4）、行级渲染（D5）、非 owner 默认拒绝（D6）、双文件非事务（D7）。

## 业务测试缺口

- 现有 PRD 的 17 条 AC 已映射到 T2–T7，但没有独立测试计划；其中 AC-11（索引中断恢复）、AC-13（外部刷新）、AC-15（空状态）需要故障注入或文件系统操作，建议在实现前补充 `my-create-test-plan`。
- 新增需覆盖的场景（来自本次评审）：P1-1 的主会话缺失/切换、P1-2 的无 `mai-specs`、P1-3 的并发锁、P1-4 的含 `|`/`]`/换行标题、P1-5 的部署 `read-only`。
- 这是缺口提示，不构成本阶段的阻断；是否安排测试计划由编排者决定。

## 结论与下一步

结论：**需要修改**。修复 5 项 P1 后建议复评；复评通过再安排测试计划与实现。P2 可在实现任务中按需处理，不阻塞。

建议下一步：

```text
修正 mai-specs/999-sdd-workbench-panel 的技术方案：1) useMainSession 改读 StandardSourceBinding.key；2) buildFrame 对缺失 mai-specs 返回空帧并观察创建；3) 写入参与或检测 .feature-init.lock；4) 标题/说明统一转义与校验；5) 尊重部署级 read-only，否则记录例外。随后重新提交 my-review-design 复评。
```

---

## 复评（第二轮，2026-11-28）

### 结论

**通过。** 5 项 P1 均已在方案中闭合，没有发现新的 P0/P1。P2 中 9 项已顺手修正，1 项明确延后，1 项标注未核验。设计可以进入测试计划与实现；D9 的“会话级只读不参与判断”仍是负责人需确认的产品取舍，但已记录、不阻塞。

### P1 复核

| P1 | 修正位置 | 复核依据 | 判断 |
| --- | -------- | -------- | ---- |
| P1-1 当前会话字段 | [CODE_DESIGN.md:925](../design/CODE_DESIGN.md) 改为 `getSnapshot().key`；[TECH_DESIGN.md:228](../design/TECH_DESIGN.md) 同步 | `StandardSourceBinding.key` 是作用域身份（`ui-slots/src/renderer.ts:76-89`），`UiSession.publishMain` 也以 `current.value.key as SessionId` 读取（`ui-session/src/client/index.ts:445`） | 已闭合 |
| P1-2 缺失 `mai-specs` | [CODE_DESIGN.md:675-711](../design/CODE_DESIGN.md) 的 `buildFrame` 捕获 `FS_NOT_FOUND`；[:397-407](../design/CODE_DESIGN.md) 的 `listFeatureDirectories` 返回空数组；[TECH_DESIGN.md:204](../design/TECH_DESIGN.md) 对缺失路径按“观察创建”挂载 | `fs-local.resolve` 对缺失路径解析最近祖先并补回缺失段（`fs-local/src/fsio.ts:193-215`），因此 `pathsOf` 不会先失败；`fs-local.listDir` 对缺失目录抛 `FS_NOT_FOUND` 已被捕获 | 已闭合 |
| P1-3 跨进程锁 | [CODE_DESIGN.md:341-394](../design/CODE_DESIGN.md) 新增 `withInitLock` 并接入 create/setPhase/updateMeta/repairIndex；[TECH_DESIGN.md:184](../design/TECH_DESIGN.md)、D10；PRD [C-23:231](../spec/PRD.md)、[AC-11:350](../spec/PRD.md) | 锁路径与初始化脚本一致（`.feature-init.lock`，`init-feature.mjs:207-227`）；`EEXIST` 在写入前返回 `locked`；`finally` 释放；只读检查先于建目录/建锁 | 已闭合；残留锁只记录警告（R9） |
| P1-4 转义与校验 | [CODE_DESIGN.md:165](../design/CODE_DESIGN.md) 的 `sanitizeInline`；[:275](../design/CODE_DESIGN.md) 的 `escapeLinkText`；`renderTitle`/`renderMeta`/`renderRow` 全部接入；[TECH_DESIGN.md:170](../design/TECH_DESIGN.md) | 与初始化脚本的 `table()` 规则一致（`init-feature.mjs:115`）：`\`、`|`、换行、链接文字 `[`/`]`；标题换行折叠为空格，空标题拒绝 | 已闭合；T2 夹具待实现 |
| P1-5 部署只读 | [CODE_DESIGN.md:413](../design/CODE_DESIGN.md) 的 `writePolicy`；[:347](../design/CODE_DESIGN.md) 在任何目录/锁创建前拒绝；[:796](../design/CODE_DESIGN.md) 的 `deploymentReadOnly`；[TECH_DESIGN.md:78](../design/TECH_DESIGN.md)、[:183](../design/TECH_DESIGN.md)、[:208](../design/TECH_DESIGN.md)；PRD [AC-12:353](../spec/PRD.md) | `ctx.get('sandboxPolicy')?.defaultMode` 为权威；读失败时仍由 `ctx.fs` 拒绝；会话级只读按 D9 明确不参与 | 已闭合；D9 取舍待负责人确认 |

### P2 处理状态

| P2 | 状态 | 位置/说明 |
| --- | ---- | --------- |
| P2-1 ROADMAP 解析失败降级 | 已修正 | [CODE_DESIGN.md:684-690](../design/CODE_DESIGN.md) 只解析一次并记录诊断，行退化为 `unlisted` |
| P2-2 重复解析 ROADMAP | 已修正 | 解析后的 `RoadmapDoc` 传给每行（`buildFrame`） |
| P2-3 读取前大小检查 | 已修正 | `readGuardedFile` 先查 `stat.size`；`MAX_BRIEF_BYTES`/`MAX_ROADMAP_BYTES` 已定义 |
| P2-4 无并发上限 | 已修正 | `mapLimit(..., 16, ...)`；[CODE_DESIGN.md:660-673](../design/CODE_DESIGN.md) |
| P2-5 ROADMAP 正文旧编号 | 已修正 | `scanUsedNumbers` 检查 `\bFeature-\d+\b` |
| P2-6 产物新增监听 | 已按最小方案处理 | 明确不监听深层目录；面板聚焦/手动刷新重开 `follow`；TECH_DESIGN:204、§2.3.5 |
| P2-7 监听表述矛盾 | 已修正 | 明确目录 watch 覆盖直接子文件（含 `BRIEF.md`）的原地修改 |
| P2-8 仅改说明仍重写 BRIEF | 延后 | `updateMeta` 注释记录为有意延后（review P2-8） |
| P2-9 store 形态 | 已修正 | §8 注明按 `StoreDecl` 提供共享 handle 或 `create()` 工厂 |
| P2-10 流失败 | 已修正 | `fail()` 进入 C-15 错误态，不自动重连；`refresh()` 重开 |
| P2-11 Windows `access` | 标注未核验 | R7 已注明需在实现时确认 |

### 复评新增发现

无阻断项。两项 P3（实现时注意，不需要改设计）：

- **N-1**：`renderBriefTemplate` 目前只有规则说明，没有代码片段。它是静态模板，风险低；T2 应把生成结果与 `my-create-feature` 的模板逐项比对，避免两个写入者结构漂移。
- **N-2**：`createFeature` 的 `locked` 处理只在客户端注释中说明，没有对应调用路径片段；T3/T6 需覆盖“新建时锁被占用、对话框保留输入、锁释放后原样重试”。

### 下一步

设计评审通过。建议安排业务测试计划，再进入实现：

```text
/my-create-test-plan 为 mai-specs/999-sdd-workbench-panel 编写测试计划，覆盖 spec/PRD.md 的 17 条 AC，并补上本轮评审新增的锁竞争、部署 read-only、缺失 mai-specs、标题转义、主会话切换场景。
```

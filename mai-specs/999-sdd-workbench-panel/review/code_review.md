# 999 SDD 工作台侧边栏 — 代码评审

- **评审日期**：2026-11-29（第二轮：修复复评）
- **评审对象**：`packages/experimental/sdd-workbench` 及官方 bundle、tsconfig、依赖与锁文件配套变更
- **需求来源**：`spec/PRD.md`（17 条 AC）、`design/TECH_DESIGN.md`、`design/CODE_DESIGN.md`（含第 9 节实现回写）、`test/TEST_PLAN.md`
- **总体结论**：**代码复评通过（代码层）**。首轮全部 2 项 P1 与 4 项 P2 均已修复并有回归测试证据；用户启用实测发现的第三项 P1（客户端 Store 上下文注入错误，见 §0.1）已修复并补整客户端组合测试。合并前剩余条件只有业务验收：`test/TEST_PLAN.md` 的 27 个 TC 未执行、AC-10 双窗口与 AC-14 读屏人工走查未做。本报告不推进 Phase，也不代表业务验收通过。

## 0. 第二轮修复复评结论

首轮报告的发现已逐项复核，关闭依据如下（详细证据见 §3 各条「复评」段）：

| 首轮发现 | 修复位置 | 回归证据 | 状态 |
|---|---|---|---|
| P1-1 非法 Phase 写入 | `src/host/operations.ts:194-195` | `tests/operations.host.spec.ts`（非法 Phase 双文件不变）+ `tests/composition.host.spec.ts`（组合层稳定错误码） | 已解决 |
| P1-2 草稿被外部帧重置 | `src/client/FeatureDetail.tsx:44-59`、`src/client/store.ts`（`resetRevision`/`dismissConflict`） | `tests/detail.client.spec.tsx`（外部帧保留草稿、reload 后重置、保存拒绝保留草稿） | 已解决 |
| P2-1 close 不唤醒等待者 | `src/host/watcher.ts:213-215` | `tests/composition.host.spec.ts`（dispose 后流终止） | 已解决 |
| P2-2 空状态/加载态文案 | `src/client/WorkbenchPage.tsx:112,214-232`、locale 键 | `tests/page.client.spec.tsx`（三分支 + 加载态无只读横幅） | 已解决 |
| P2-3 重复编号静默隐藏 | `src/host/snapshot.ts:83-90,104-122` | `tests/operations.host.spec.ts`（重复目录 diagnostics + problem 行） | 已解决 |
| P2-4 输入长度上限 | `src/limits.ts`、`operations.ts` 校验、两对话框 `maxLength` | 超限 title/summary 测试（创建与元数据路径） | 已解决 |

首轮 §6 建议项：DT-07 模板对齐与 DT-08 锁重试已补测试；AC-14 方向键选择已修复并补组件测试。`saveMeta` 只提交 dirty 字段与运行时请求形状统一校验入口仍未实施，均为非阻断建议（见 §6）。

## 0.1 第三轮补充：用户启用实测发现的 P1 及修复

- **发现**：真实启用后面板报「无法读取 mai-specs」，底层错误 `cannot get property "remote.sddWorkbench" without inject`。
- **根因**：`src/client/index.ts` 把 `WorkbenchStore` 建在只注入 `'remote'` 的根上下文；cordis 属性代理要求访问 `remote.<ns>` 的上下文显式注入该命名空间（与 `remote-access/mount.ts` 的既有模式一致）。
- **修复**：Store 移入 `ctx.inject(['remote.sddWorkbench', ...])` 子上下文（`src/client/index.ts:36-37`，指纹 `8e731e5280a450e1`）。
- **回归测试**：新增整客户端真实组合测试 `tests/panel.client.spec.tsx`（指纹 `6ad294a3e4ee77c8`）——用 `dsh-client-test-runtime` 启动完整 Web roster + sdd-workbench 行，mock workspace 与 `sddWorkbench/follow`，点击侧边栏入口断言列表渲染。已验证回退修复时该测试失败于同一症状，能有效防回归。此项同时补上了此前缺失的「产品可见插件需要真实组合测试」的客户端半（首轮 §2.2 未覆盖该缺口）。
- **配套**：`package.json` 新增 devDependencies `dsh-client-test-runtime`、`dsh-remote-mock`，锁文件同步。
- **验证**：59 用例全部通过；双端 tsc、oxlint、双端构建、聚合 `tsc -b` 退出码 0；`lib/client.js`（19:43）已含修复。

## 1. 范围与基线

### 1.1 比较基线

- 仓库：`deepseek-harness`，分支 `master`，HEAD `4b399c39a6d1479cd84ca591b4b7c88e24d38a96`。
- 实现位于**未提交工作区**：`packages/experimental/sdd-workbench/` 为未跟踪目录；另有 15 个已跟踪文件被修改（bundle 注册、tsconfig、根/CLI 依赖、锁文件、实验包策略、双语 README 等）。
- 本轮以工作区当前文件为评审对象，与首轮报告的指纹逐一比对确认修复落在同一实现上。
- 关键文件内容指纹（SHA-256 前 16 位，第二轮）：
  - `src/host/operations.ts`：`77b148ef288bffae`（首轮 `e0b63ba9f94863e2`，含 P1-1 校验）
  - `src/host/service.ts`：`f8bb61cc19438702`（未变）
  - `src/host/watcher.ts`：`8d0de6aac893236a`（首轮 `b8d09d9acbcb36d3`，含 P2-1 唤醒）
  - `src/host/templates.ts`：`054631e6066a343b`（含 DT-07 对齐）
  - `src/host/snapshot.ts`：`c13a2b7e99e6306d`（含 P2-3 重复诊断）
  - `src/client/store.ts`：`c5feb988509dae75`（首轮 `996688b1e62ecc8f`，含 `resetRevision`）
  - `src/client/FeatureDetail.tsx`：`a5152b387bf22d36`（首轮 `7e4a042863e7a650`，含草稿保护）
  - `src/client/WorkbenchPage.tsx`：`b7cd99baab527d5a`（首轮 `4bb101bd2c0fee13`，含 P2-2 分支）
  - `src/client/FeatureList.tsx`：`060615599c11ddce`（含 AC-14 方向键选择）
  - `tests/operations.host.spec.ts`：见新增非法 Phase、超限、重复编号用例；另新增 `templates/detail/page/list/create-dialog` 等 4 个测试文件与 `tests/fixtures/my-create-feature/` 模板基准。

### 1.2 已检查的配套变更

与首轮一致：`OPTIONAL_BUNDLES`、`MORE_BUNDLES`/`EXPERIMENTAL_BUNDLES`、实验包策略例外、tsconfig、依赖与锁文件、双语 README。未发现偏离已评审设计且未回写的结构性问题。

## 2. 证据与检查限制

### 2.1 已执行（第二轮）

- 全量测试套件：`scripts/check-sdd-workbench.sh test` — **11 个测试文件、59 个用例全部通过**（首轮 39 个；第三轮含整客户端组合测试）。
- `scripts/check-sdd-workbench.sh typecheck`（双端 `tsc -b`）、`lint`（oxlint）、`build`（Host ESM + Client CJS）、仓库聚合 `tsc -b` 全部通过，退出码 0。
- 首轮实际执行过的非法 Phase 探针场景已固化为回归测试并通过：`setPhase` 以 `phase: 'bogus'` 调用返回 `sddWorkbench/invalid-input`，BRIEF 与 ROADMAP 字节不变。
- 组合层（真实 Loader 链路）端点测试通过：非法 Phase 跨服务边界仍为稳定错误码 `sddWorkbench/invalid-input`，两文件不变。
- DT-07 模板比对：`renderBriefTemplate`、`renderIndexTemplate`、`DEFAULT_ROADMAP` 与冻结的 `my-create-feature` 模板（`tests/fixtures/my-create-feature/`）逐字节一致；修复过程中发现并消除了 `_INDEX.md` 的空行级漂移。
- 只读路径校验：`validate-feature.mjs --artifact code-review` 通过（路径检查，不代表内容验收）。

### 2.2 未执行

- `test/TEST_PLAN.md` 的 27 个业务用例（TC-01～TC-27）仍未执行；未启动 Web 客户端做页面走查。
- 未做真实双窗口冲突、VoiceOver/键盘人工验收、多 Workspace 切换实测。
- 未做进程级并发初始化锁实测；现有组合测试只覆盖同进程锁与目录冲突。

因此本报告确认代码层修复与自动证据，不能宣称 17 条 AC 已通过业务验收。

## 3. 关键发现（含复评关闭依据）

### P1-1（已解决）`setPhase` 未校验运行时 Phase

- **首轮结论**：Remote 枚举外 Phase 可写入 BRIEF 并在 ROADMAP 生成 `## undefined` 分区，且 `repairIndex` 拒绝自愈。
- **复评**：`operations.setPhase` 在进入队列/锁之前执行 `if (!isPhase(request.phase)) throw invalid('phase')`（`operations.ts:194-195`），抛出 `sddWorkbench/invalid-input`。回归测试两处：
  - `tests/operations.host.spec.ts`「rejects an unknown phase before writing BRIEF or ROADMAP」：非法 Phase 拒绝且两文件字节不变；
  - `tests/composition.host.spec.ts`「rejects an enum-external phase through the composed Remote with a stable code」：真实 Loader 组合链路下错误码稳定、文件不变。
- **状态**：已解决，阻断解除。

### P1-2（已解决）外部帧刷新静默重置客户端草稿（AC-10）

- **首轮结论**：`useEffect` 依赖帧值任一变化即重置三个本地状态，未保存草稿丢失。
- **复评**：`FeatureDetail` 现在以 `dirty` 区分：草稿只在 `feature.id` 变化或 `resetToken`（显式 reload）时重置（`FeatureDetail.tsx:44-51`）；干净编辑器跟随外部值（`FeatureDetail.tsx:53-59`）。`WorkbenchStore.dismissConflict` 递增 `resetRevision` 并重开流（`store.ts:256-264`），`WorkbenchPage` 将其作为 `resetToken` 传入。
- **AC-10 契约核对**：保存被拒绝（stale）→ 顶部冲突横幅「文件已在外部修改…」+「重新加载」；草稿保留（`dirty` 不清除）；点击重新加载 → `resetRevision` 变化 → 草稿重置为磁盘值；写路径 CAS 保证磁盘未被覆盖。
- **组件测试**（`tests/detail.client.spec.tsx`）：外部帧到达时本地编辑保留；reload token 变化后重置为磁盘值；保存被 `failed` 拒绝后草稿与失败提示并存，且后续外部帧不再吞掉草稿。
- **状态**：已解决，阻断解除。可选改进见 §6（dirty 时对外部变更的主动提示）。

### P2-1（已解决）Watcher `close()` 不唤醒等待中的流消费者

- **复评**：`close()` 统一唤醒 `this.waiters` 中所有挂起等待者并清空（`watcher.ts:213-215`）；`consume` 的循环条件被唤醒后重查 `closed` 终止迭代。组合测试「ends an idle follow stream when the service is disposed」覆盖：取一帧后 dispose 服务，迭代以 `done` 结束而非悬挂到外部 abort。
- **状态**：已解决。

### P2-2（已解决）空状态与加载态提示不准确

- **复评**：`readOnly = frame?.readOnly === true`（`WorkbenchPage.tsx:112`），加载态（frame 未到）不显示只读横幅；未选中详情区分三种情况（`WorkbenchPage.tsx:214-232`）：`!specsExist` → 「还没有 mai-specs」、`features.length === 0` → 「还没有 Feature」、其余 → 新增 locale 键 `selectFeatureHint`「选择一个 Feature 查看详情。」；`noFeatures`/`noFeaturesHint` 已入 locale。
- **组件测试**（`tests/page.client.spec.tsx`）：三分支文案互斥切换；加载态无只读横幅；readOnly 帧到达后横幅出现。
- **状态**：已解决。

### P2-3（已解决）重复编号目录静默隐藏

- **复评**：`buildFrame` 收集 `duplicateIds`，写入 `diagnostics`（如 `Duplicate Feature id 999: 999-other, 999-terminal-panel`），并给可见行附加 `problem`（`snapshot.ts:83-90,104-122`）；`FeatureList`/`FeatureDetail` 均渲染 `problem`。测试（`tests/operations.host.spec.ts`「duplicate Feature ids」）：重复目录产生 1 行 + diagnostics 报告。
- **状态**：已解决（评审建议的「带 problem 的占位行」即当前可见行，已满足最小修复）。

### P2-4（已解决）标题/说明/背景没有长度上限

- **复评**：`limits.ts` 定义 `MAX_TITLE_CHARS`（200）/`MAX_SUMMARY_CHARS`（1000）/`MAX_BACKGROUND_CHARS`（20 000）；`validateCreate`/`validateMeta` 超限返回 `sddWorkbench/invalid-input`（`operations.ts:37-62`）；`CreateFeatureDialog` 与 `FeatureDetail` 输入控件均有 `maxLength` 并在客户端预检。
- **测试**：创建路径超限 title、元数据路径超限 summary，均拒绝且双文件不变。
- **状态**：已解决。background 超限无专门用例，与 title/summary 同一校验函数路径（非阻断）。

### 本轮新增修复（首轮 §6/待验证项）

- **AC-14 方向键选择**：`FeatureList` 方向键现在移动焦点并同时更新选中（`data-feature-id` + `onSelect`，`FeatureList.tsx:50-64`），`aria-selected` 始终跟随焦点行；组件测试（`tests/list.client.spec.tsx`）验证焦点移动、选中回调与 `aria-selected` 更新。键盘/读屏人工走查仍待执行（§5）。
- **DT-07 模板逐项比对**：`tests/templates.host.spec.ts` 以冻结基准（`tests/fixtures/my-create-feature/`，源自 skill 运行时模板，含刷新说明）验证三个模板逐字节一致；`renderIndexTemplate` 修正了空行级漂移。
- **DT-08 锁提示保留输入重试**：`tests/create-dialog.client.spec.tsx` 验证 `locked` 失败后全部字段保留、失败提示出现，锁释放后原样重试成功并关闭对话框。
- **AC-16 组件测试**：`tests/detail.client.spec.tsx` 验证未知阶段显示旁注、禁用阶段按钮、元数据仍可编辑。

## 4. AC 对照与覆盖（第二轮更新）

| AC | 状态与剩余缺口 |
|---|---|
| AC-01 Workspace 隔离 | 代码层已覆盖；多 Workspace 实际切换未测 |
| AC-02 清单内容与顺序 | Host 已覆盖；重复编号已有 diagnostics 测试，UI 分组展示未走查 |
| AC-03 索引不一致以 BRIEF 为准 | Host 已覆盖；修复按钮的组件级渲染测试仍未补（detail spec 仅覆盖其禁用依赖的 `recognized` 状态） |
| AC-04 搜索与筛选 | 过滤逻辑存在；无组件测试、未页面走查 |
| AC-05 打开产物文档 | Host 已覆盖（缺失/超大/symlink）；UI 预览未测 |
| AC-06 新建成功 | 已覆盖（Host + 真实 Loader 链路 + 模板对齐 DT-07） |
| AC-07 新建校验与冲突 | 已覆盖（长度上限、slug、冲突、锁 + DT-08 重试） |
| AC-08 推进阶段同步 | 非法 Phase 校验 + 组合层稳定错误码已补 |
| AC-09 回退阶段同步 | Host 解析层覆盖；UI 回退未测 |
| AC-10 外部修改冲突 | 草稿保留已修复并有组件测试；双窗口业务用例未执行 |
| AC-11 索引写入中断 | Host 逻辑存在；故障注入实测与重试 UI 未测 |
| AC-12 只读 Workspace | Host 已覆盖；加载态误报已修复并有组件测试 |
| AC-13 外部变更刷新 | 组合测试覆盖；≤2 秒时延未实测 |
| AC-14 键鼠与读屏 | 方向键选择已修复并有组件测试；VoiceOver/键盘人工走查未执行 |
| AC-15 空状态与无 Workspace | 三分支组件测试已补；页面人工走查未执行 |
| AC-16 未知阶段只读 | Host + 组件测试已覆盖 |
| AC-17 编辑标题/优先级/说明 | Host + 草稿组件测试已覆盖；输入上限已实现 |

## 5. 待验证事项

1. **业务验收**：执行 `test/TEST_PLAN.md` TC-01～TC-27（重点 TC-10 双窗口、TC-16 键盘/读屏、TC-01/TC-22 多 Workspace）。
2. **AC-11 故障注入**：构造 BRIEF 可写、ROADMAP 写失败，验证「索引待同步」与重试。
3. **组件层残余缺口**：`DocumentView`、`PhaseDialog` 无渲染测试；`FeatureList` 搜索过滤无组件测试。
4. **进程级并发初始化锁**未实测（同进程锁与目录冲突已覆盖）。

以上均为业务验收或非阻断补测项，不再构成代码层合并阻断。

## 6. 其他建议（非阻断）

- `saveMeta` 始终提交 title/priority/summary 三字段；只提交 dirty 字段可缩小外部并发窗口（未实施，收益有限）。
- 运行时请求形状校验未统一到单一入口：`phase` 已校验；`expected` 版本字段与 `featureId` 格式畸形时分别落入 stale 与 not-found 的安全失败路径，无数据风险，可在后续统一为显式 `invalid-input`。
- dirty 草稿存在时，外部帧变更无主动提示；AC-10 字面（保存拒绝时提示+保留）已满足，主动提示属可选 UX 改进。
- background 超限可与 title/summary 合并补一条边界用例。

## 7. 下一步

1. 代码评审流程结束：首轮全部阻断项已关闭，本轮无新增代码层缺陷；自动证据（58 用例、双端构建、类型检查、lint、聚合 `tsc -b`）全部通过。
2. 执行 `test/TEST_PLAN.md` 业务验收（TC-01～TC-27），完成 AC-10 双窗口与 AC-14 人工走查后按项目约定处理 Phase 推进。
3. §5.3、§6 的补测与改进项可随后续迭代收敛，不作为本期交付条件。

# my-ai-infra 工作台 — DSH 插件作业

本仓库是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（`dsh`）的 Fork。**作业分支：`master`**（未另开分支，全部改动在 `master` 上提交）。

交付内容是一个自研双端插件：**my-ai-infra 工作台**（包名 `@deepseek-ai/dsh-sdd-workbench`，源码 `packages/experimental/sdd-workbench`），以及按 SDD 规范组织的完整过程产物（见文末）。

## 插件用途

在 DSH Web 客户端侧边栏提供当前 Workspace `mai-specs/` SDD 文档的工作台：

- **浏览**：按 ROADMAP 分区（规划中 / 进行中 / 已完成）列出 Feature，展示每个 BRIEF 的阶段、Profile、优先级与索引一致性状态；支持按编号/标题/说明搜索与阶段筛选；方向键选择、读屏可访问。
- **读文档**：只读打开已登记产物（PRD、技术方案、测试计划等），缺失显示「未创建」，超大文件提示而不拖垮面板。
- **新建 Feature**：按 `my-create-feature` 初始化器的编号规则与文件契约写入 `NNN-slug/BRIEF.md`、`context/_INDEX.md`，并在 `ROADMAP.md` 的「规划中」追加行；参与目录初始化锁，与命令行初始化互斥。
- **推进阶段 / 编辑元数据**：标题、优先级、说明可编辑；阶段推进与回退先写 BRIEF、再同步 ROADMAP，写入中断时提示「索引待同步」并可一键修复。
- **安全**：外部修改实时刷新（文件监听，降级轮询）；保存冲突时提示「文件已在外部修改」并保留草稿；只读 Workspace 拒绝一切写入；输入长度上限防护。

## 环境依赖

- Node.js `^24.22.3 || >=26.13.1` 与 pnpm
- **无需模型 API Key**：工作台核心功能只读写本地 `mai-specs/` 文件，零配置即可使用（模型对话等其他 DSH 功能按官方 README 的 `.env` 说明另行配置，与本作业无关）

## 启动

```sh
git clone <本仓库地址>
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm dsh web` 在 `http://127.0.0.1:3080` 启动 Web UI（本机启动会自动打开浏览器）。

## 加载插件并使用核心功能

1. Web UI 左侧栏 → **插件 → 更多**（列表靠下位置）→ 启用 **my-ai-infra 工作台**；
2. 左侧栏出现「my-ai-infra 工作台」入口，点击进入主面板；
3. 核心功能操作：
   - 顶部选择 Workspace（默认取主会话所在 Workspace，否则取列表首项）；
   - 搜索框输入或点阶段筛选芯片过滤，方向键或点击选择 Feature，右侧查看详情；
   - 点产物行打开文档预览，返回详情；
   - 点「新建 Feature」填写表单（标题、slug、优先级、Profile、一句话描述、背景），创建后自动选中；
   - 详情页点「阶段」推进/回退（确认框显示目标分区），或编辑标题/优先级/说明后「保存」；
   - 仓库自带的 `mai-specs/999-sdd-workbench-panel` 即可作为现成数据源演示全部功能。

## 验证

```sh
scripts/check-sdd-workbench.sh test
scripts/check-sdd-workbench.sh typecheck
scripts/check-sdd-workbench.sh lint
scripts/check-sdd-workbench.sh build
```

四条命令分别运行：**59 个测试**（单元 / Host 组合 / 整客户端真实组合）、双端 `tsc -b` 类型检查、oxlint、Host+Client 双端构建。测试覆盖非法输入、冲突、锁、只读、外部变更、草稿保留、键盘选择等关键路径。

## SDD 过程文档

全部过程产物位于 [`mai-specs/999-sdd-workbench-panel/`](mai-specs/999-sdd-workbench-panel/)，按 my-ai-infra SDD 工具规范组织，与最终实现一一对应：

| 文档 | 内容 |
|---|---|
| [`BRIEF.md`](mai-specs/999-sdd-workbench-panel/BRIEF.md) | Feature 身份、关键决策、产物索引 |
| [`spec/PRD.md`](mai-specs/999-sdd-workbench-panel/spec/PRD.md) | 产品需求：业务规则 BR、17 条验收标准 AC |
| [`design/TECH_DESIGN.md`](mai-specs/999-sdd-workbench-panel/design/TECH_DESIGN.md) | 技术方案：D1–D10 关键决策、T1–T8 任务拆分 |
| [`design/CODE_DESIGN.md`](mai-specs/999-sdd-workbench-panel/design/CODE_DESIGN.md) | 代码设计契约与实现回写记录 |
| [`design/design_review.md`](mai-specs/999-sdd-workbench-panel/design/design_review.md) | 技术方案评审记录（首轮修改 + 复评通过） |
| [`review/code_review.md`](mai-specs/999-sdd-workbench-panel/review/code_review.md) | 代码评审记录（初审 → 修复复评 → 实测缺陷修复，含 AC 对照与验收结论） |
| [`test/TEST_PLAN.md`](mai-specs/999-sdd-workbench-panel/test/TEST_PLAN.md) | 测试计划：27 个业务用例 TC 与开发测试覆盖映射 |

**当前状态**：代码评审已在代码层通过（详见 `review/code_review.md`）；剩余业务验收项（双窗口冲突实测、读屏人工走查等）在评审报告 §5 中列明。

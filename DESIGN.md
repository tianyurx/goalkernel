# GoalKernel 开发规格书

**Goal-Driven Intelligence Evolution · v1.5 架构设计基线 · 2026-12-11**

GoalKernel 是一个面向模型的递归执行内核。用户提交目标、权限和预算，模型决定怎么做，内核负责每一步能否执行、如何记账以及如何恢复。Playrill 的浏览器小游戏生产是第一个验证场景。本文可放到仓库根目录作为 `DESIGN.md`。

**2026-12-11 增补（§26–§28）：** §27：拿到任务先给出带估算的备选方案，用户选定后自动设定子目标；不确定时逐级向上询问，最后才问用户。§28（远期）：外部任务市场。§25.3 的短期目标明确为：更快、更便宜地做出游戏性高、画面和声音都好的小游戏。

**2026-12-11 增补（§26）：** GoalKernel 本身就是一种 agent，可以在任意层级递归挂载（机器、用户、团队、项目）。控制台是只读的本地网页。共享范围由各内核自己决定，默认只共享验证过的能力。与 Conductor 分三级集成。可信约束和 §25 的目标契约不变。

**v1.5 当前规范：** §25 将 Goal 定义为版本化、可授权、可暂停和可验证的外部契约；优先于旧版非安全性目标及执行顺序建议。Playrill 仍是首个验证领域。可信约束、独立验收与 M0 工程门槛不变；不要求新增固定 Goal Manager。

**v1.4 当前研发优先级：** §24 优先于旧版非安全性实验顺序。以 Playrill 小游戏生产为首个领域，优先复用现有高效种子，实测选型，不要求从零实现或先完成多种子研究。目标是自主提升游戏生产及研发生产率。v1.3 可达性仍为长期假说；可信不变量与独立验收不变，已有种子可通过等效外部控制验证，无需重写内部架构。

**v1.3 最高研究原则（优先于旧版非安全性选型及极简初始条件建议）：** Any Viable Seed, Autonomous Evolution, Target Intelligence. 初始模型、Harness、原语、知识、组织及进化方法均是实验变量；极简是可优化结果，不是唯一合法起点。§23 定义有限资源下的智能可达性、初始条件鲁棒性及多种子 MVSE。§6、§7、§10 的可信不变量、独立验收及 §11 M0 工程门槛不变；M0 是参考实现的工程入口，不是所有种子的强制内部架构。所有收敛与可达性陈述均为待验证假说。

**v1.2 最高设计原则：** Minimality、Universality、Emergence、Bootstrapping、Governance。利用初始智能与最小可信机制，自主研发、验证、精简下一代智能系统，再由后代继续研发。§22 为新增研究规范；继承 §21 的涌现优先及全部可信不变量，M0 不扩大。高级能力和自举代际均为待验证研究目标，不是固定模块或工作流。

**v1.1 最高设计原则（优先于此前章节的非安全性实现建议）：** Minimum Mechanism, Maximum Emergence。人类定义目标、授权、可信边界与初始资源；AI 自主研究、开发、验证、重构及精简认知与架构，乃至进化方法本身。§21 定义规范优先级、架构进化权限和实验门槛。§14–20 的高级能力、类型和流程是研究假设及候选实现，不是强制模块或 syscall 清单；§6、§7、§10 的可信不变量及 §11 M0 验收仍有效。§16.1–16.13 技术索引是可扩展研究资源，不是依赖清单。

**v1.0 基线：** 环境与 Agent 共同进化、质量多样性、学习资源市场、认知遗传与预测误差驱动学习，详见 §20。统一技术参考索引见 §16.1–16.13。版本号表示设计基线，不表示软件已发布或达到 AGI；原 M0 不变。

**v0.9 扩展：** 开放式持续学习、种群智能、自主环境生成与认知蒸馏，详见 §19。统一技术参考索引见 §16（含 §16.9–16.12）。所有进化活动受用户目标、预算、权限、期限及独立验证约束；原 M0 不变。

**v0.8 扩展：** 在 v0.7 认知运行时上增加自主概念形成、知识组合与迁移、科学发现、认知免疫、自主课程及持续学习，详见 §18。目标是在固定底层模型的条件下验证新能力的获得与泛化，而非宣称实现 AGI。原 M0 范围不变。

**v0.7 扩展：** 在既有自优化运行时之上增加认知状态、世界模型、元认知、注意力、长期目标、因果学习和离线巩固；具体协议、阶段验收与参考见 §17。原 M0 和可信内核约束不变。

## 核心命题：Intelligence is a resource, not an identity

**智能是一种资源，而不是 Agent 的身份。** 用户只需提交目标、预算与权限，不必选择最终执行模型。初始模型仅是启动执行循环的计算资源；Agent 的身份、目标、记忆、权限、预算和生命周期独立于模型。任何具备最低工具调用与委托能力的启动模型，都可以在授权范围内发现、切换或调用其他模型，并递归创建同类 Agent。模型强弱并非单一维度：代码、规划、视觉、创意、验证、成本与延迟均可影响选择。

长期目标是 **Initial Model Invariance（初始模型不敏感性）**：在相同任务、预算、工具、期限和可用模型集合下，不同合格启动模型的最终交付质量尽可能接近，同时控制成本和时间。这是待实验验证的假设，不是递归委托必然保证的结果。弱模型可能误判难度、过早结束、错误委托或耗尽预算。系统必须提供证据、完整目标传递、可恢复的模型切换及独立验证能力，不能假定模型自报置信度可靠。

**不设固定智能路由器。** Kernel 提供资源发现、执行与确定性约束；是否升级、降级、委托、并行或审查由模型决定。用户可选启动模型用于实验或调试；默认启动配置由部署方指定，不代表任务最终模型。不可用或不具备最低协议能力的模型不纳入启动集合。

**实现入口**：先做 §11 的 M0。用假模型证明“一种 Agent、深度两层委托、硬预算、权限收缩、重启可恢复”。然后接入 Pi 和隔离执行器。§6 的预算不变量、§7 的授权边界和 §10 的状态机是实现约束。其余选型和数值均为本文的建议默认值，可用 ADR 调整。接口示例是项目协议草案。

## 核心命题二：Intelligence Economics（智能经济学）

智能虚拟化解决“可以调用什么智能”，智能经济学解决“值得投入多少智能”。Agent 自主权衡任务难度、模型能力、成功概率、完成度、输入/输出/推理 Token、单价、耗时、重试、并行协调及机会成本。优化对象是整个任务及其子树，而非单次调用价格。低价模型反复失败可能比一次高能力模型更贵；高能力模型也可能浪费简单任务的预算。Kernel 只提供可信数据、约束和执行机制，不预设模型路由或固定工作流。具体经济决策见 §3.5，观测与学习见 §8.3，实验见 §12.4。

## 核心命题三：Capability Evolution（能力进化）

**人类定义最小可信原语，AI 自主发现、创建、组合、精简和淘汰上层能力。** System Calls 不是永远固定的模型可见菜单。Agent 可将反复出现的经验从 Memory 转化为 Skill，再转化为可执行的复合工具；也可按需加载工具、合并接口和提出废弃建议。内核不预设工具管理 Agent 或工具生产工作流。工具进化本身服从智能经济学：只有预期复用收益足以覆盖开发、验证、维护和风险成本时才值得投入。底层授权、账本、隔离和生命周期语义不能由运行中的模型修改。详见 §3.6、§8.4 和 §12.5。

## 核心命题四：Universal Capability Runtime（通用能力运行系统）

模型、Agent、工具、Skill、程序、外部服务、人工服务和计算资源均可作为可发现、可评估、可授权的能力资源。统一的是资源描述、报价、证据和调用生命周期，而不是强迫所有资源使用相同执行协议。AI 决定使用、组合、创造或替换哪些能力；Kernel 负责不可绕过的执行约束。极简 Agent 不等于极简基础设施。所有智能角色仍由模型按需创建，禁止引入固定 Planner、Router、Critic 或 Tool Manager。§14 定义新增基础设施及阶段性验收；M0 范围不扩大。

## 核心命题五：Autonomous Pruning（自主剪枝）

创造与精简同等重要。Agent 可以自主决定哪些 Memory、Skills、Tools、Prompts、Context、Workflows 与其他能力值得保留、合并、拆分、压缩、归档、恢复或淘汰。目标是提高有效能力密度，而非单纯增加资源或减少条目数量。默认采用可逆变更、版本锁定与独立回归验证；不预设 Pruning Agent、固定清理周期或强制按使用频率淘汰。具体协议见 §15。初始模型不敏感性、智能经济学和通用能力抽象继续有效。

## 1. 目标与取舍

- **一种 Agent，统一循环。** Root 由用户入口创建，拥有初始授权。其余 Agent 由已有 Agent 创建。所有实例共享数据结构、系统调用和运行机制，差异来自目标、局部上下文、权限、预算和模型设置。Root 身份由 `parentId === null` 派生。
- **组织方式由模型决定。** Agent 可以独立完成任务，也可以发起递归委托，选择模型和推理强度，发消息，保存经验或起草 Skill。Planner、Router、Critic、Researcher 等可以作为临时任务目标出现。内核固定的是调度规则和操作边界。
- **授权与状态由代码裁决。** 消息、模型文本、工具输出、网页、项目文件、记忆和 Skill 都可能带有恶意指令。权限仅来自用户入口、父级签发的授予和部署策略。内核独占账本、授权、生命周期和持久化。
- **失败可以解释、审计和恢复。** 每次调用可追踪到任务、Agent、授权版本、预算预留和副作用记录。遇到不可判定的外部副作用时，保留未结算状态并阻止自动重复提交。
- **持续学习按能力逐步开放。** MVP 支持模型主动存取项目经验和起草文本 Skill。后续根据回归评测推广版本。内核和安全策略更新走版本管理、测试和人工发布。

**部署假设**：v0.4 面向单项目、单内核进程、单个本地 SQLite 数据库。工作进程可并行，数据库只有一条权威写入路径。部署方有提供商 API 凭据和受支持的 Linux 隔离后端。Web UI、跨主机执行、任意外部工具、账号发布与流量实验属于后续里程碑。术语“预算”下文主要指模型及已定价工具的运行支出，计算资源另有配额。

## 2. 架构与技术栈

```text
CLI / 测试入口  ──  创建 Run（目标、预算、权限、期限）
                     │
            Scheduler + 通用 Agent 循环
                     │
              Kernel syscall dispatcher
              ├─ Capability evaluator
              ├─ Budget ledger + durable journal (SQLite)
              ├─ Mailbox / Context / Memory / Skill registry
              ├─ Dynamic Tool Registry / composition executor
              ├─ ModelGateway (Pi adapter)
              └─ Sandbox broker (工作区、测试执行、产物)
```

| 模块 | v0.4 建议 | 演进条件 |
|---|---|---|
| 语言、运行时 | TypeScript 严格模式、Node.js、锁定运行时和依赖 | M0 根据选定 Pi 版本的实际 `engines` 固定 Node 版本 |
| 模型 | 优先复用 Pi 的模型/流式接口和工具描述。通过内部 `ModelGateway` 接入 | 第二家提供商通过流式、取消、用量、跨模型迁移契约测试后启用 |
| 持久化 | SQLite WAL、迁移脚本、外键、同步策略与崩溃测试。大产物按哈希存储 | 多主机需求出现后评估 PostgreSQL、租约和队列 |
| 执行 | Linux 下独立短生命周期 sandbox worker。开发机使用同等隔离的 Linux 环境 | 处理多租户或更高隔离要求时评估微虚机 |
| 检索 | SQLite 元数据过滤和关键词检索，经固定中文样例验证后选择分词方案 | 用检索评测证明收益后再加入向量索引 |
| 观测 | 结构化事件、用量账本、CLI `inspect` | 后续接入 OpenTelemetry。提示词与源码正文默认禁止导出 |

上游依赖与许可证见 §13。Pi 用于降低接入模型的成本。持久化调度、资源管控与副作用语义由 GoalKernel 实现。

### 2.1 Pi TypeScript 接入方案

1. **先钉版本再写适配器。** 检查官方 release tag、两个 package manifest、LICENSE 和 npm tarball，记录 commit、发布版本与锁文件。历史教程使用过不同 npm scope，以选定版本的 manifest 为准。
2. **默认采用逐轮模式。** `ModelGateway.turn()` 通过 `pi-ai` 拿流式响应、工具提案、结束原因和用量。必须收到完整终态响应后才提交工具提案。断流只记录取消或不确定结果。流式文字可向 CLI 展示，经脱敏后标记为预览。
3. **试用 `pi-agent-core`，设明确准入测试。** 验证能限制为一轮完整模型请求，或能在内部每次请求和每次工具执行前后执行预留、鉴权、日志与中止钩子，并让等待、切换和副作用边界可持久化。证明后才接入。若该版本的循环无法拆分，保留 `pi-ai` 并使用本文的短循环。模型配置由内核维护，Pi 的对象状态可由事件重建。
4. **统一内部消息表示。** 工具输入输出过 schema，保留模型消息的来源、模型标识、工具调用配对和原始引用。模型签名、推理块等内部字段仅按适配器能力保留和回送。切换提供商时转写为可移植历史并按需重组工具对。
5. **提供商边界。** 在模型网关配置固定的凭据引用、路由、价格和权限。Agent 只能请求目录中的模型 ID。代理无用户可控的 endpoint、token、请求头与重试配置。沙盒也拿不到网关凭据。

适配器契约应覆盖工具参数格式、流式完成、限流、未知用量、时间限制、取消、能力枚举和跨模型上下文。检查 SDK、提供商和代理层的隐式重试，确保每次可能收费的重试进入同一账本。

### 2.2 v0.5 能力层与基础设施

在既有 ModelGateway、工具注册表、账本和调度器之上增加统一 Capability Catalog 投影。目录不成为新的授权源。Context Store、事件订阅、共享状态、检查点、独立评测服务作为可选内核服务；Code as Action 通过现有 sandbox broker 与 dispatcher 执行。外部 Agent、人工服务和训练任务通过独立 adapter 接入，默认禁用。详细协议见 §14。

## 3. 数据模型与类型协议

RPC 使用 JSON Schema 校验。JSON 金额以十进制字符串序列化，DB 和域内使用带溢出检查的整数。价格以版本化快照保存，整数单位为 USD 微元，即 1 USD = 1,000,000。下面的 `RootGrant` 由可信入口解析和签发。运行中的 Agent 只能请求 `GrantRequest`。

```ts
type Id = string;
type MicroUSD = string; // schema 校验：^(0|[1-9][0-9]*)$，并检查数值范围
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Effort = "none" | "low" | "medium" | "high";
type Status =
  | "runnable" | "running" | "waiting" | "cancelling"
  | "succeeded" | "failed" | "cancelled";
type ModelPrefs = {
  modelId: string;
  effort: Effort;
  maxOutputTokens: number;
};
type GrantRequest = {
  toolIds: string[];
  modelIds: string[];
  workspace: { scopeId: Id; access: "read" | "write" }[];
  memory: "none" | "read" | "write";
  mayDraftSkill: boolean;
  maySpawn: boolean;
  maxEffort: Effort;
  maxDepthRemaining: number;
  maxDirectChildren: number;
  maxOutputTokens: number;
  deadlineAt: string; // RFC 3339 UTC。由入口转换成可比较的时间值
};
type RootGrant = GrantRequest & {
  runId: Id;
  projectId: Id;
  policyVersion: string;
};
type Agent = {
  id: Id;
  runId: Id;
  parentId: Id | null;
  objective: string;
  status: Status;
  depth: number;
  contextId: Id;
  mailboxId: Id;
  ledgerAccountId: Id;
  grantId: Id;
  model: ModelPrefs;
  stateVersion: number;
};
type EconomicPreferences = {
  mode: "balanced" | "quality" | "speed" | "cost";
  taskValueMicroUSD?: MicroUSD; // 可选，用户明确提供的价值，不是预算
  timeCostMicroUSDPerMinute?: MicroUSD;
  minimumQuality?: number; // [0,1]，须绑定可信 rubric；不可替代硬验收
  rubricVersion?: string;
};
type RunSpec = {
  projectId: Id;
  objective: string;
  workspaceSnapshotId: Id;
  requestedGrant: GrantRequest;
  budget: MicroUSD;
  economics?: EconomicPreferences; // 缺省采用部署方公开的均衡偏好
  initialModel?: ModelPrefs; // 省略时使用部署方的合格启动模型；不限制后续授权模型
};
type TurnInput = {
  attemptId: Id;
  model: ModelPrefs;
  messages: readonly Json[];
  tools: readonly { name: string; inputSchema: Json }[];
  inputTokensUpperBound: number;
  priceVersion: string;
};
type PriceQuote = { maxCharge: MicroUSD; priceVersion: string };
type Usage = {
  inputTokens: number;
  outputTokens: number;
  billedReasoningTokens?: number;
  providerRequestId?: string;
  priceVersion: string;
};
type ModelTurn = {
  visibleText: string;
  toolCalls: { providerCallId: string; name: string; args: unknown }[];
  stop: "complete" | "tool_calls" | "length" | "provider_error";
  usage: Usage | null;
};
interface ModelGateway {
  listAuthorized(grant: GrantRequest): Promise<ModelDescriptor[]>;
  quote(input: TurnInput): Promise<PriceQuote>;
  turn(input: TurnInput, signal: AbortSignal): Promise<ModelTurn>;
}
type ModelDescriptor = {
  id: string;
  provider: string;
  efforts: Effort[];
  maxContextTokens: number;
  maxOutputTokens: number;
  toolsSupported: boolean;
  priceVersion: string;
  // 能力证据由可信评测与运行记录生成，缺失不等于零能力。
  capabilityEvidence?: {
    taskFamily: string;
    metric: string;
    value: number;
    sampleCount: number;
    benchmarkVersion: string;
    observedAt: string;
    source: "benchmark" | "verified_run";
  }[];
  latencyP50Ms?: number;
};
```

`TurnInput` 由内核生成并冻结，含准确的模型 ID、参数、上下文投影、工具 schema、输入 token 上界、输出上限、价格版本和不可变请求 ID。`PriceQuote` 含 `maxCharge`、价格版本和明确的报价边界。提供商标注 reasoning 已计入输出时避免再次收费。持久化时校验 ID、大小、Unicode、嵌套深度和字段全集。拒绝未知字段。

### 3.1 系统调用表

调用者身份由内核注入，模型参数中没有 `callerId`。执行记录以 `(runId, agentId, turnSeq, toolIndex)` 唯一标识，保存规范化参数哈希。重放返回同一结果，键相同而参数不同返回冲突。调用顺序是鉴权、校验运行状态与配额、必要时预留预算、提交意图、执行和落账。拒绝消息只提供调用方有权看到的细节。

| 系统调用 | 输入 → 输出 | 语义 |
|---|---|---|
| `list_models` | `{}` → `ModelDescriptor[]` 及目录价格摘要 | 按 grant 和部署策略过滤 |
| `set_model` | `{modelId, effort?, maxOutputTokens?}` → `ModelPrefs` | 原子设置下一轮配置。未给 effort 时保留原值并重新验证 |
| `set_effort` | `{effort}` → `ModelPrefs` | 模型明确支持且在授权范围内才生效 |
| `budget_status` | `{}` → 余额、预留、实际支出、承诺、到期时间 | 显示当前账户，子账户只显示直接子级摘要 |
| `estimate_cost` | `{modelId, effort, inputTokens, outputTokens, reasoningTokens?, attempts?}` → `CostEstimate` | 授权目录内的情景估算；不承诺实际费用，不替代真实请求的预留 |
| `query_performance` | `{taskFamily, modelIds?, effort?, rubricVersion?, limit?}` → `PerformanceSummary[]` | 仅返回授权范围内的聚合历史、样本数、不确定性和版本 |
| `query_metrics` | `{scope:"self"\|"subtree"}` → `ExecutionMetrics` | 从账本与事件读取真实用量、费用、时间及进度；不重复累计子树 |
| `record_evaluation` | `{artifactId, rubricVersion, evidenceRefs, proposedScore?, notes?}` → `{evaluationId,status}` | 提交评估提案；模型自评与可信验证分开，不能直接写入可信成绩 |
| `spawn` | `SpawnInput` → `{agentId}` | 权限、额度、初始状态、排队事务内一起提交 |
| `allocate` | `{childId, amount}` → `{remaining}` | 向直接、未进入终止的子级追加额度。余额不足则拒绝 |
| `send` | `{to, body, artifacts?}` → `{messageId}` | MVP 仅父子直连。显式分享有权限转交的产物 |
| `recv` | `{afterSeq?, limit}` → `{messages, nextSeq}` | 按收件方序号分页，重读稳定。通用循环记录投影游标 |
| `wait` | `WaitInput` → `WaitResult` | 持久化等待条件并释放执行槽位 |
| `kill` | `{childId, reason}` → `{status:"cancelling"\|"terminal"}` | 直接子级。递归取消并异步收敛 |
| `remember` | `{scope, kind, text, evidence?, ttlSeconds?}` → `{memoryId, version}` | 自身或已授权项目范围 |
| `recall` | `{query, scope, limit}` → `MemoryRecord[]` | 先判定 scope、版本与数据访问权，再检索 |
| `forget` | `{memoryId, expectedVersion}` → `{deleted}` | 有权编辑者写 tombstone，后续按保留策略清理 |
| `create_skill` | `{name, bodyMarkdown, evidence?, baseVersion?}` → `{skillId, draftVersion}` | 写不可变草稿 |
| `load_skill` | `{skillId, version}` → `{bodyMarkdown, digest}` | 运行策略允许的精确版本，作为低信任文本载入 |
| `execute` | `{toolId, input}` → `{status, summary, artifacts?}` | 按注册工具 schema、grant、沙盒策略和预算运行 |
| `exit` | `{summary, artifacts?}` → `{accepted:true}` | 请求结束当前 Agent。未完成子树进入取消，操作收敛后发布终态 |

```ts
type SpawnInput = {
  objective: string;
  grant: GrantRequest;
  budget: MicroUSD;
  model: ModelPrefs;
  context: { messageIds?: Id[]; artifactIds?: Id[] };
};
type WaitInput = {
  condition:
    | { kind: "children"; childIds: Id[]; mode: "any" | "all" }
    | { kind: "mail"; afterSeq: number };
  timeoutMs: number;
};
type WaitResult =
  | { kind: "children"; children: { id: Id; status: Status }[] }
  | { kind: "mail"; throughSeq: number }
  | { kind: "timeout" };
type SyscallError = {
  code: "INVALID_ARGUMENT" | "DENIED" | "BUDGET_EXHAUSTED"
      | "UNSUPPORTED" | "CONFLICT" | "QUOTA_EXCEEDED"
      | "UNAVAILABLE" | "CANCELLED";
  message: string;
  retryable: boolean;
};
type Result<T> = { ok: true; value: T } | { ok: false; error: SyscallError };
interface CoreCalls {
  spawn(input: SpawnInput): Promise<Result<{ agentId: Id }>>;
  set_model(input: {
    modelId: string;
    effort?: Effort;
    maxOutputTokens?: number;
  }): Promise<Result<ModelPrefs>>;
  wait(input: WaitInput): Promise<Result<WaitResult>>;
}
```

模型发起委托的例子（调用方须持有对应权限，示例 ID 和模型是 fixture）：

```json
{
  "objective": "在独立工作区实现原创游戏的触屏输入，并用已注册的测试工具验证。",
  "grant": {
    "toolIds": ["files.read", "files.patch", "project.test"],
    "modelIds": ["fixture:standard"],
    "workspace": [{"scopeId": "branch-abc", "access": "write"}],
    "memory": "none",
    "mayDraftSkill": false,
    "maySpawn": false,
    "maxEffort": "medium",
    "maxDepthRemaining": 0,
    "maxDirectChildren": 0,
    "maxOutputTokens": 2500,
    "deadlineAt": "2026-12-12T00:00:00Z"
  },
  "budget": "200000",
  "model": {"modelId": "fixture:standard", "effort": "low", "maxOutputTokens": 1500},
  "context": {"artifactIds": ["game-input-spec"]}
}
```

此处 `branch-abc` 必须是已授权的 scope 或由工作区服务在同一个委托流程中从已授予的目录创建并绑定的派生 scope。父级可以用 `wait({ condition: { kind: "children", childIds: [childId], mode: "all" }, timeoutMs: 30000 })` 等结果。等待超时后由模型决定继续做、再等或取消。子级产出补丁与验证日志，父级验证后显式合并。

### 3.2 模型与推理切换

`set_model({modelId:"fixture:standard", effort:"medium", maxOutputTokens:1600})` 会原子校验模型、effort、工具调用能力与输出上限。跨模型切换时先检查能否构建适配后的上下文。报价与预留在下一次发起推理前完成。提供商不支持的档位返回 `UNSUPPORTED`，别名映射由适配器显式定义。禁用未列出的自动回退。版本化模型目录保留模型 ID、能力、窗口和计价生效时间，任务可重现选型历史。为无进展切换计数，每轮调用数、连续等价切换和总模型轮次均有限制。

### 3.3 Intelligence Discovery：智能资源发现

扩展 `list_models()`：除授权模型、价格版本、上下文窗口、工具能力和 effort 档位外，提供按任务族划分的历史评测证据、样本数、时间、评测版本及可用的延迟统计。目录由内核维护，Agent 可读取但不能伪造或改写可信指标。未评测的能力标记为 unknown；不得将厂商宣传或模型自评当作实测结果。MVP 允许空证据，后续从独立测试和已验证交付积累数据。模型选择仍由 Agent 自主完成。

### 3.4 自主升级、降级与验证

- 启动时向所有 Agent 提供相同的通用系统说明：发现可用资源、检查预算、在不确定或验证失败时考虑切换或委托、在有证据时结束。该说明不是固定工作流，不要求每次调用强模型。
- 通过 `set_model` / `set_effort` 切换自身计算资源，或 `spawn` 选择另一模型独立解决、审查或重新理解问题。允许强模型完成复杂部分后降级处理常规工作。不得自动扩大权限或预算。
- 将失败测试、工具错误、未满足的验收条件、重复无进展等客观信号投影到下一轮上下文。模型自行决定是否升级。对高风险或有明确交付契约的任务，由可信测试或用户定义的验收门槛判断成功；不能仅凭模型自报成功。
- 委托时保留不可变的原始用户目标、验收条件及授权范围内的必要证据引用；局部 objective 与原始目标分别存储。强模型应能在授权范围内重新检查任务，而不是只能接受弱模型的摘要。敏感原始材料不得绕过数据策略；无法共享时明确记录缺失。
- 模型切换保留 Agent ID、账本、授权、消息、产物和历史引用。模型调用失败时记录原因并允许在预算内重试或改选；内核不偷偷选择替代模型。没有剩余预算或合格模型时返回明确失败或部分结果。
- 可在用户授权中预留一笔可供升级或独立审查的额度；这是可选的资源约束，不是固定路由。所有模型调用（含验证、摘要、委托）计入总成本。

### 3.5 Intelligence Economics：自主经济决策

对于策略 π（包含模型、effort、上下文、委托树、重试与停止决策），在任务价值 V 与时间价格 λ 有明确可比单位时，参考目标为：

```text
maximize E[V × S × Q − C − λ × T]
subject to: hard budget, deadline, permissions, mandatory acceptance checks
```

S 为是否通过交付验收，Q 为通过后归一化质量，C 为全树实际成本，T 为端到端墙钟时间。失败的部分价值若需计入，必须另由用户定义，不与成功价值重复计算。没有美元价值时采用用户偏好与质量门槛比较成本、质量、成功概率和时间的 Pareto 权衡，不虚构任务价值或将任意权重解释为美元。子 Agent 继承原始验收要求和经济偏好，可在父级授予范围内细化局部目标；不能降低硬验收门槛。

Agent 可以比较独立执行、低价尝试后升级、直接高能力执行、并行探索、独立验证等策略。成本预测应包含失败尝试、上下文重复传输、缓存、工具、协调和审查；时间预测应包含排队、关键路径、重试与合并，不能把并行 Agent 的耗时直接相加作为墙钟时间。剩余预算的机会成本与未来任务价值由 Agent 判断。预测使用范围和证据，而不是将模型自报成功率当作校准概率。

```ts
type CostEstimate = {
  priceVersion: string;
  estimatedCharge: MicroUSD | null;
  scenarioUpperCharge: MicroUSD | null;
  assumptions: string[];
  unknownComponents: string[];
};
type PerformanceSummary = {
  taskFamily: string; modelId: string; effort: Effort;
  rubricVersion: string; sampleCount: number;
  successRate: number | null;
  successInterval: [number, number] | null;
  qualityMean: number | null;
  costPerSuccess: MicroUSD | null;
  latencyP50Ms: number | null; latencyP95Ms: number | null;
  observedFrom: string; observedTo: string;
};
```

`estimate_cost` 根据版本化价目表计算情景费用，明确输入、输出、缓存读写、推理 Token 的计价归属；已包含在输出的推理 Token 不重复收费。无价格或无可靠上界时返回 null 并标记未知。情景上界不是账本预留；实际执行仍按 §6 的可信请求上界原子预留。订阅、本地 GPU、电力和折旧可另行估算并单列，不把边际 API 费用为零解释为总成本为零。`query_performance` 的历史相关性不等于因果效果；模型版本、任务难度、工具、预算和选择偏差均可能影响结果。

停止决策参考边际收益：比较下一步预期质量/成功率增益与增量费用、延迟和机会成本。已通过强制验收后可选择结束；未通过时可继续、升级、委托或明确提交部分结果/失败，不得把节省预算视为通过验收。无需固定升级阈值或独立 Router；所有 Agent 共享相同信息工具，经济策略由模型决定。

### 3.6 可进化的 System Calls 与工具协议

区分三层，而非将所有工具都当成可修改的内核调用：

| 层 | 定义 | 变更边界 |
|---|---|---|
| L1 Trusted Kernel Primitives | 模型调用、状态事务、权限判定、账本、隔离、调度、审计 | 可信代码实现；只能通过正常版本发布修改 |
| L2 Stable Syscall ABI | §3.1 的 spawn、send、wait、set_model、remember、execute 等类型化能力 | 保持兼容；AI 可提出替代接口，但不能覆盖或绕过原语 |
| L3 Dynamic Tools | AI 生成的组合工具、领域工具和参数封装 | 在授权范围内自主创建、测试、发布、加载、更新和废弃 |

现有 §3.1 保留为第一版稳定 ABI，不要求一次性暴露全部 schema。模型始终能访问最小启动工具集（发现、加载、模型切换、预算查询、委托、结束及必要的恢复入口）；其余按需加载。未来可用 `invoke` 等通用入口进一步缩小表面接口，但不牺牲类型检查、可审计性和权限粒度。工具别名不得遮蔽保留名称。

| 元工具 | 输入 → 输出 | 约束 |
|---|---|---|
| `discover_tools` | `{query, limit, cursor?}` → 候选摘要 | 先授权过滤，再排序；不加载全部 schema |
| `load_tool` | `{toolId, version}` → schema、digest | 下一轮生效；受上下文和激活数量限制 |
| `unload_tool` | `{toolId, version}` → 状态 | 仅改变当前 Agent 的可见菜单 |
| `create_tool` | `ToolDraft` → `{toolId, version, digest}` | 不可变草稿；不自动执行 |
| `test_tool` | `{toolId, version, fixtureSetId}` → `{testRunId, status}` | 隔离、计费、固定可信断言；模型可另提测试 |
| `publish_tool` | `{toolId, version, expectedRegistryRevision}` → 状态 | 请求激活；确定性策略及可信测试通过才可生效 |
| `update_tool` | `{toolId, baseVersion, draft}` → 新草稿版本 | 不覆盖历史；CAS 检查 |
| `deprecate_tool` | `{toolId, version, replacement?}` → 状态 | 不再推荐；保留历史引用，安全撤销另走强制策略 |
| `query_tool_metrics` | `{toolId, version, taskFamily?}` → 聚合统计 | 可信观测与模型估计分开；含样本数和不确定性 |

```ts
type ToolRef = { toolId: string; version: string; digest: string };
type ToolStep = {
  id: string;
  target: ToolRef;
  argsTemplate: Json; // 仅允许声明式输入与已完成步骤引用
};
type ToolDraft = {
  name: string;
  description: string;
  inputSchema: Json;
  outputSchema: Json;
  implementation: { kind: "composition"; steps: ToolStep[]; resultTemplate: Json }
                | { kind: "sandbox-code"; artifactId: Id; runtimeId: string };
  declaredDependencies: ToolRef[];
  requestedCapabilities: string[];
  scope: "run" | "project";
  evidenceRefs: Id[];
};
type ToolStatus = "draft" | "testing" | "validated" | "active" | "deprecated" | "revoked";
```

第一阶段只允许有限、无环、顺序执行的声明式组合；模板不是任意 JS 表达式，不允许 eval、动态 import、任意目标名或无限循环。依赖版本和 digest 固定，内核解析传递依赖、计算最坏调用数并检查 schema、权限及配额。MVP 组合目标仅允许经注册的有限、可恢复工具；wait、exit、kill 等控制流原语暂不允许嵌入，spawn 等有状态调用须先通过独立恢复契约测试。复合调用通过原 `execute` 入口进入 dispatcher，每一步使用原授权、预算和幂等机制；不得通过组合获得新权限。代码型工具在后续阶段才开放，必须运行于隔离 worker，经受限 broker 调用内核，不能访问宿主凭据、数据库或直接访问模型 API。

## 4. 递归委托与调度

1. Root 创建后进入运行队列。任何拥有 `maySpawn` 的 Agent 都可请求同一个 `spawn`。
2. `spawn` 事务一次性核验父级状态、深度、直接子级数量、运行总实例上限、期限、预算、权限和上下文引用。成功则持久化子 Agent、账户、就绪事件与幂等结果。根深度为 0。创建时要求父级剩余深度至少为 1，子级剩余深度最多为父级剩余深度减 1，同时检查子级实际深度的 Run 上限。
3. 子 Agent 共享同一循环。工作区默认各自分支或 overlay，输出按产物 ID 转交。父 Agent 显式应用 patch，涉及同一文件时使用版本基线和冲突检查。
4. 调度以回合为单位公平选取 runnable Agent。一个 Agent 同时只领一个带 fencing token 的执行租约。MVP 默认每 Run 至多 4 个并发执行槽、深度 2、最多 16 个 Agent（含历史、含 Root）。预算、槽位、最大 Agent 数、回合数和期限分别管控。
5. `wait` 只等直接子级或本人的邮箱。创建等待记录与判断唤醒条件用同一数据库事务，定时器和通知都只是唤醒提示，状态仍由数据库判定。唤醒时原子写入等待调用结果并将 Agent 设为 runnable，重复唤醒返回同一结果。阻塞式等待释放执行槽，动态队列即使只有一个槽也能运行子级。消息互等可能形成逻辑死锁，等待超时和 Run 截止时间提供确定收敛路径。
6. `exit` 不立即让父级释放全部额度。默认取消仍运行的后代，操作完成和资金结算分开标记，详情见 §10。保留结果、日志与账本供审计。

### 4.1 消息与上下文

- 邮件持久化后分配收件方单调序号。消息投递在数据库中幂等。读取允许重复，投影在同一 Agent 上按序号去重。重试用消息 ID 关联。限制正文大小、邮箱容量和每轮投影数。终态收件方拒绝新消息，系统终止事件可保存在独立事件流。
- 上下文由受信运行说明、目标、选定历史、邮箱与必要产物组成。写入历史经 schema 和大小校验。投影保留工具调用与响应成对完整，以及前台需要的最近进度。子级只拿显式分享的上下文快照。跨项目查找和引用默认拒绝。
- 持久化记录和模型投影独立。压缩先使用确定性截断和摘要引用，再考虑受预算约束的模型摘要。保留原始事件位置，摘要作为低信任数据，失去的内容可在有权限时按 ID 取回。强制保留当前目标、约束、最近调用边界和未处理消息。
- 对话和产物引用走同一授权检查。消息发送方填写的“授权”“用户要求”等文本仅作为数据。模型越过上下文窗口前，内核先减小投影或拒绝报价。

## 5. 统一执行循环

```ts
async function runSlice(agentId: Id): Promise<void> {
  const lease = await scheduler.claim(agentId); // CAS + fence
  if (!lease) return;

  try {
    const pending = await journal.readPendingBatch(lease);
    if (pending) {
      await dispatcher.resumeBatch(lease, pending);
      return;
    }

    const input = await context.buildAuthorizedTurn(lease);
    const quote = await modelGateway.quote(input);
    const attempt = await journal.reserveAndRecordIntent(lease, input, quote);
    // 发送前持久化 may_have_started，崩溃后按不确定结果恢复
    await journal.markDispatched(lease, attempt.id); // 复验权限、取消与 fence
    const turn = await modelGateway.turn(input, lease.signal);
    await journal.settleAndCommitTurn(lease, attempt.id, turn);
    // 先持久化整批提案，随后串行执行。wait/exit 必须排在批尾
    await dispatcher.resumeBatch(lease);
  } catch (error) {
    await recovery.classifyAndRecord(lease, error);
  } finally {
    await scheduler.releaseOrTransition(lease);
  }
}
```

规范：一轮提案原子入库，内核逐项执行并登记结果。若 `wait` 或 `exit` 不在批尾，拒绝整批工具提案并记录可见错误。模型普通文本仅作为进度，完成以 `exit` 提交结果为准。无工具且未结束时，在剩余轮次内补发一次提示，连续无进展后以 `failed` 收敛。预算不足时如有 pending 结果，应先补完已持久化的工具响应，再进入可解释的失败终态。测试必须通过真实 CLI 路径验证这一循环。

## 6. 原子层级预算

### 6.1 账本模型及不变量

每个 Agent 账户记录累计到账 `funded`、本 Agent 已结算消费 `spent`、自身未结算预留 `reserved`、对子级尚未关闭的分配 `openChildFunding`、关闭子级后归入的消费 `closedChildSpend`。下列金额均为整数。

```text
available = funded - spent - reserved - openChildFunding - closedChildSpend
available >= 0
```

- Root 的 `funded` 等于硬上限。每笔子级拨款在父账上锁定，子级到账相同金额。任一未关闭子级的全部递归支出和预留均包含在父级锁定中。报表通过递归汇总实时已花金额，计算全树实际支出时每笔结算只计一次。
- 关闭已结算的子账户时，在一个事务内将父账上的该子级整笔拨款从 `openChildFunding` 移除，将子树实际消费转入 `closedChildSpend`，差额回到父级可用余额。取消、失败或成功采用同一规则。关闭必须从叶子向上，只执行一次。
- 例如 Root 拿到 20 USD，给子 A 拨 3 USD 后 Root 可用 17 USD。A 给孙 B 拨 0.8 USD，A 自己花 0.40 USD，B 花 0.25 USD。B 关闭后 A 可用 2.35 USD，A 关闭后 Root 可用 19.35 USD，整树消费 0.65 USD。金额存为 `20000000`、`3000000` 等整数。

### 6.2 事务、报价和失败处理

```text
BEGIN IMMEDIATE
  读取账户、当前 grant、运行状态、lease fence 与报价版本
  检查本次调用的幂等键，已提交则返回旧结果
  计算 available，检查状态、上限、深度及期限
  写入唯一 reservation 或父子拨款记录
  写入意图与状态事件
COMMIT
```

- 事务期间不访问网络。调用前按输入 token 上界、提供商能强制的输出/推理上限、工具最大费用和锁定价格向上报价。无可信费用上界的模型或工具不进入硬预算目录。配置自主模型选择时也应用这条准入条件。提供商向组织账单额外收取的费用须在试运行中单独核实。
- 结算用原预留键，只在同一事务从 `reserved` 扣除预留、增加实际 `spent` 并写用量。已确认请求未发送才可无用量释放，或在提供商确认零费用后以零结算。
- 断流、取消或崩溃时，如果可能收费且暂时没有账单，保留全部预留。对账接口确认后结算。审批允许保守结算时，可按上界记账并记录未来调整分录。对账状态可跨 Run 终态继续。未关闭的子账锁定仍占父级额度。
- 如果提供商报告实际费用超过预留，保留原始对账记录并暂停该路由和 Run 的新增消费，记录显式超额事件。不得用截断实际费用使账本看起来正常。硬预算成立依赖提供商报价和 token 上限契约。开发验收对受支持路由做预留验证，部署另外需要上游账单与供应商支出限额。
- 并发和崩溃测试覆盖重复申请、完成和取消竞态、重复用量回调、子级回收与拨款竞态。数据库约束及主写入路径应拒绝负余额、重复扣减、重复关闭与溢出。

## 7. 权限继承、沙盒与安全

### 7.1 授权

`effective = rootGrant ∩ ancestorGrants ∩ agentGrant ∩ currentDeploymentPolicy`。父级发给孩子的每项权限都须已获授权，超出即整单拒绝。集合按子集校验，输出、深度、期限按更紧上限，工作区按可信 scope 的包含关系，动作按读写权限级别。无匹配规则时拒绝。父级不能使用孩子的权限调用工具，孩子也不能借消息描述取得父级权限。模型和工具的目录枚举、调用、产物访问、记忆读取、消息转发、上下文投影都执行授权检查。

撤销提升 `policyVersion` 并标记受影响的运行和租约。新调用按当前策略拒绝。执行器启动和产生副作用前复验，已有请求触发取消。需外部发布的操作由可信入口以独立授权交给显式注册的发布工具，MVP 不注册该工具。授权日志记录 action、scope、判定原因和版本。

### 7.2 沙盒与威胁模型

| 风险 | 默认控制与验证 |
|---|---|
| 执行工作负载读到宿主或其他项目 | 独立低权限用户、只读基础镜像、单一显式挂载、隔离进程空间。无宿主 socket 和凭据。文件服务用基于工作区句柄或等价的 race-safe 路径约束，禁止逃逸、符号链接和有风险的归档项 |
| 外传和越权联网 | worker 默认断网，包含本地地址与云元数据。模型提供商由内核网关访问。游戏运行及浏览器评测使用隔离的本地来源。产物作为数据检查 |
| 恶意构建或资源耗尽 | 预装固定工具链，工具以参数数组执行，CPU、内存、进程数、磁盘、文件数、日志字节和墙钟时限强制限制。退出终止整个 sandbox 进程树 |
| 工具或产物注入 | 参数 schema、可信注册表、输入输出长度限制、渲染转义、来源标记。仅适配器可直接访问内核接口，模型输出不能修改注册表 |
| 跨项目记忆、Skill 污染或凭据泄露 | projectId 与 ACL 过滤、来源与版本记录、秘密检测、每项目保留及删除策略。日志和评测报告按字段脱敏 |
| 外部调用重复执行 | 客户端幂等键、原子暂存、副作用 ID 与对账。无幂等/可确认接口的有副作用工具在 MVP 中禁用 |
| 循环委托、滥用消息和耗尽预算 | 每 Run 限制深度、任务总数、并发、消息字节数、轮次、模型支出和 deadline |

`execute` MVP 只注册白名单的局部文件读取/补丁/测试工具，以独立工作区为作用范围。测试执行等同于执行不受信任代码，必须经过隔离。Linux 后端不可用时，执行请求失败关闭，假模型和纯内核测试仍可运行。发布产物复制到隔离执行器外前校验路径、文件类型、大小和 digest。项目成员的文件、记忆或工具结果不得隐式传入第三方模型。按项目的数据策略与模型 allowlist 发起请求。

## 8. 自主管理记忆与 Skills

### 8.1 记忆

| 类型 | 保存内容 | 例子 |
|---|---|---|
| 任务与失败经验 | 目标、做法、证据、何时失效 | 某种触屏输入方式在移动 viewport 测试失败 |
| 项目与偏好 | 决策、约束、明确的用户偏好 | 游戏须支持键盘和触屏 |
| 知识与操作经验 | 可复用的事实、流程、验证手段 | 如何用固定种子复现随机关卡 |
| 调度经验 | 任务特征、模型、委托策略、用量、结果 | 某类关卡任务的并行收益和审查成本 |

MVP 存储字段包括 `id, projectId, ownerAgentId, scope, kind, text, evidenceRefs, createdBy, version, expiresAt, tombstone`。私有 scope 仅对当前 Agent 可见，默认随 Run 保留策略清除。跨 Run 传承需要项目 scope 和对应 grant。共享记忆的作者和授权项目维护者可删除，更新采用新增版本和乐观锁。入库前检查文本大小、授权证据和敏感数据，检索先按项目/权限/有效期过滤，再排名。测试不可借用训练阶段的任务解答或包含隐藏评测 ID 的条目。

### 8.2 Skills

`create_skill` 只产生不可变 Markdown 草稿，含目标、适用条件、步骤、验证命令的引用、证据、已知失败与版本。内容作为上下文输入。执行时所有工具仍通过 §7。可信维护者或之后的独立推广流程可以将通过回归测试的版本挂入项目 allowlist。Run 锁定精确版本及 digest。回滚通过 allowlist 指回已批准版本。草稿跨项目共享、安装外部扩展、运行自制可执行 Skill 均属于未来能力，须分别定义发布、可执行构件与授权边界。

提升路径：L1 固定工作流作为对照，L2 自选模型与工具，L3 递归委托，L4 通过证据和回归评测更新记忆与 Skills，L5 生成针对内核自身的变更提案。L5 的 PR、测试、审核、部署和回滚都经正常工程流程，运行中的策略实例继续使用已批准内核。

### 8.3 经济观测、经验与学习

从 M0 起记录每个模型请求、工具执行、委托、重试和评估的结构化事件，关联 runId、agentId、parentId、attemptId、taskFamily、模型版本、effort、价格版本、时间戳、输入/输出/缓存/推理 Token（缺失标记 unknown）、费用预留及结算状态、排队与执行耗时、失败原因、产物与评测证据。Run 级指标从唯一账本分录和事件重建，不由模型填写实际成本。模型预测与真实观测分别保存，支持后续误差和概率校准分析。

`ExecutionMetrics` 至少包含已确认费用、未结算预留、保守费用上界、各类 Token 及缺失标记、墙钟耗时、模型/工具调用数、重试数、委托数、最大深度、验收状态及证据引用。父子汇总不得重复计费。`record_evaluation` 的提案只属于低信任数据；可信评测 worker 或授权人工评审独立生成版本化结果并绑定产物 digest。模型不能修改评测器、历史账本或已验证成绩。聚合按授权、模型版本、任务族、effort、rubric 和时间范围过滤；小样本、缺失、失败和未结算费用必须显式显示。成功率区间可先采用 Wilson 区间；同任务重复实验在正式分析中按任务聚类。零成功时每次成功成本返回 null，不返回零。

MVP 先提供原始记录、确定性统计和查询接口；之后可引入分层贝叶斯估计、概率校准或 contextual bandit 作为可查询的预测能力。探索预算必须受授权，训练与冻结评测分离，保留失败样本并监测模型版本漂移。统计预测提供信息，不自动替代 Agent 的选择。未经实验不得声称系统已实现经济最优。

### 8.4 Dynamic Tool Registry：能力生命周期与经济学

工具与 Skill 不同：Skill 是低信任文本指导；Dynamic Tool 是经验证的可执行组合或程序。Agent 可以观察重复操作、提出工具、生成实现、提交测试、申请发布、按需加载、比较表现并废弃低价值工具。无需固定 Tool Manager Agent。初始部署默认禁止跨项目共享及任意代码型工具；在授权项目中，低风险声明式组合可在可信测试和策略全部通过后自动激活，无须逐次人工审批。高风险能力、新外部副作用、沙盒策略或内核修改仍需可信发布流程。

生命周期：`draft → testing → validated → active → deprecated`；测试失败回到草稿或生成新版本；安全撤销可从任何状态进入 `revoked`。每个版本不可变，记录作者、scope、依赖、schema、digest、测试证据、策略版本和创建成本。测试证据由独立执行器签发，模型自报通过不算验证。发布事务复验依赖、授权、证据与注册表 revision；同名冲突拒绝。Run 锁定已加载版本；普通废弃不破坏运行中调用，强制撤销则阻止后续执行并取消受影响操作。回滚将允许列表指向已验证旧版本，不恢复被安全撤销的能力。

授权新增 `mayDraftTool`、`mayTestTool`、`mayPublishTool` 和可管理 scope，默认 false，父子权限只能收缩。发布权限不是执行权限；调用者每次仍须持有所有实际依赖所需的权限。工具声明不能授予权限。对依赖闭包实施深度、步数、输出字节、CPU、期限和预算限制。模型可见描述及工具输出视为不可信数据。禁止覆盖核心工具名、读取未授权项目、安装未经批准依赖、访问网络或凭据。代码型工具必须固定镜像与构件 digest，测试和正式执行使用等价隔离边界。

组合执行记录 `(runId, agentId, turnSeq, toolIndex, stepPath)`，每步持久化输入哈希、结果、账本与副作用意图。恢复时跳过已提交步骤；不确定副作用保留原状态并停止自动重放。外层调用不重复计入内层实际费用；注册、测试、维护、模型决策和工具 schema 的 Token 开销也进入经济账本。预估成本不代替真实预留。

工具发现先按 scope、权限、状态、版本过滤，再按任务相关性检索。默认每轮最多加载 8 个额外工具（建议值，另受 token 上限约束），始终保留发现及恢复入口；允许主动卸载。工具库规模不应线性增加每轮上下文。记录工具调用成功率、质量、实际费用、耗时、复用次数、失败原因、维护成本、schema Token 与替代方案基线；节省量是对照估计而非模型自报事实。

经济决策可参考 `U_tool = N × (ΔC + λΔT + ΔV_quality) − C_create − C_test − C_maintain − C_risk`，其中 N 为预计复用次数，ΔC/ΔT 为相对现有方法的单次节省，质量收益仅在有明确价值口径时货币化；否则以质量门槛约束成本和时间。风险不能通过效用抵消硬性安全限制。N、节省与维护成本均有不确定性；使用低、中、高情景，失败和废弃成本纳入统计。没有复用价值时直接执行任务即可。

示例：AI 发现经常连续查询模型目录、历史绩效、成本估算，便可创建 `compare_model_options`，组合这些已授权查询并返回结构化证据；最终模型选择仍由调用 Agent 决定。后续若允许安全委托组合，可生成 `select_and_spawn`，但不得固化不可替换的路由规则。Playrill 中可自主生成触屏测试、资源检查、关卡验证等领域工具。所有示例均为设计目标，不是已实现功能。

## 9. 工程目录与开发入口

```text
goalkernel/
├── DESIGN.md
├── package.json / package lock / tsconfig.json
├── src/
│   ├── cli/                         # run, inspect, cancel, resume
│   ├── protocol/                    # 数据、RPC schema、错误码
│   ├── kernel/
│   │   ├── agent-loop.ts
│   │   ├── scheduler.ts
│   │   ├── dispatcher.ts
│   │   ├── permissions.ts
│   │   └── lifecycle.ts
│   ├── ledger/                      # 分配、预留、结算、回收、对账
│   ├── store/                       # migrations、transaction、journal
│   ├── model/                       # ModelGateway、fixture 与 Pi adapter
│   ├── context/                     # 上下文投影、摘要、跨模型转写
│   ├── mailbox/                     # 消息、wait、唤醒
│   ├── execution/                   # 工具注册表、sandbox broker、artifacts
│   ├── tools/                       # registry、discovery、composition、validation
│   ├── economics/                   # 价格估算、观测、评测与聚合查询
│   └── knowledge/                   # memory、skill registry
├── tests/
│   ├── unit/  property/  integration/  recovery/  sandbox/
│   └── fixtures/                    # 假模型脚本、账单、样例游戏
└── benchmark/
    └── playrill/                    # manifest、评测器、对照配置、统计脚本
```

实现时创建 `npm run check`、`npm test`、`npm run test:recovery`、`npm run test:sandbox` 和 `npm run bench:playrill` 入口。以下是目标 CLI 契约，可用测试参数替换真实 provider 和沙盒：

```bash
goalkernel run --config fixture-run.json --json
goalkernel inspect --run RUN_ID --view tree
goalkernel inspect --run RUN_ID --view ledger
goalkernel cancel --run RUN_ID
goalkernel resume --run RUN_ID
```

CLI `resume` 只启动可恢复任务及其清理流程，终态 Run 只能继续账单对账。上面是计划创建的目录与命令，当前交付为规格书。

## 10. 持久化、取消与恢复

**数据表**：`runs`、`agents`、`grants`、`accounts`、`ledger_entries`、`reservations`、`operation_intents`、`events`、`model_turns`、`syscalls`、`mailbox`、`waits`、`artifacts`、`memories`、`skill_versions`、`tool_versions`、`tool_dependencies`、`tool_validations`、`tool_activations`、`tool_step_intents`（后五项 M3.1）。状态表服务调度，append-only 事件记录变更，相关写入同事务提交。产物先写临时位置再以 digest 原子提交，数据库只引用已校验 blob，后台回收无引用对象。事件日志存 cause ID、状态变更概要与脱敏结构字段，敏感大字段走带权限和保留策略的独立对象。

```text
runnable → running → runnable | waiting | cancelling | failed
waiting → runnable | cancelling
runnable → cancelling
cancelling → succeeded | failed | cancelled
```

只有当前 fence 能提交新决策和上下文，迟到的外部结果只能通过操作 ID 走对账，不能重启 Agent。失败若有待清理资源，先进入 `cancelling` 并记录期望终态。该状态也用于正常 `exit` 后的子树收敛。取消意图入库后先阻止本 Agent 与后代获取新模型或工具调度，再中止正在运行的模型请求和 worker，按操作分类结算或转入待对账。子树活动结束或外部尝试已明确标为不确定时发布操作终态。等待者可收到终态，但账户关闭须等未知费用全部处理。清理超时后记录需要对账的 operation ID，不重复执行。清理由内核服务主体执行，并保留独立的操作记录。

| 崩溃点 | 恢复动作 |
|---|---|
| 预留前 | 从持久状态重建下一轮 |
| 已预留且意图明确未发送 | 使用原键重派或原子取消释放 |
| 已记录可能发送，但缺少完成记录 | 用外部请求 ID/幂等键对账。未知时保留预留并按 Run 策略收敛 |
| 模型轮次已提交，工具批次只执行一部分 | 跳过已提交项，按原索引继续。未知副作用不得自动重做 |
| 等待或取消已提交 | 扫描持久化谓词、期限和子树状态，重新发出唤醒或清理提示 |
| 外部产物已生成，DB 引用未提交 | 校验已知操作的 digest 后补交引用，或按保留政策回收孤儿 |

数据库备份包含 WAL 一致性快照和引用的对象清单。恢复测试应从快照启动并验证账本、幂等和授权状态。审计保留与 `forget` 通过日志只存标识符、对象按策略删除来协调。运行配置、模型目录和 Skill 版本都能据事件定位。

## 11. MVP 里程碑和测试门槛

按顺序交付，每阶段提供可执行的 smoke test。代码审查以不变量和用户入口为验收面。

| 阶段 | 开发任务 | 验收 |
|---|---|---|
| **M0 内核闭环** | CLI、SQLite、假模型、统一循环、预算预留/结算、授权、spawn/send/wait/kill/exit、审计、经济观测事件 | 1 个槽完成 Root → 子 → 孙并正常唤醒。并发拨款只按余额成功。断在扣款后恢复且无重复结算。全树的记录可 inspect |
| **M1 Pi 接入** | 固定版本与许可证清单，接入 Pi 流式网关、模型目录、effort 切换、取消与用量契约 | 至少两个授权模型完成一个含工具调用的 fixture。不支持的 effort 被拒绝。断流有持久化预留与明确对账状态。拒绝未经授权的模型 |
| **M2 Playrill 执行闭环** | 隔离执行器、局部文件读写、产物、原型测试工具、工作区转交和冲突处理 | 两子级可独立修改不同分支并交付补丁。逃逸路径、未授权网络、宿主文件、凭据读取均被阻止。杀死 Root 后 worker 均停止 |
| **M3 记忆、Skills 与基准** | 项目/私有记忆，Skill 草稿与允许列表，冻结 Playrill manifest，执行 A–E | 正反例验证查询、遗忘与跨项目拒绝。锁定 Skill 版本可回滚。评测报告公布通过率、成本、耗时、原始用量状态和失败原因 |
| **M3.1 能力进化** | 动态发现、版本化注册表、有限声明式组合、可信测试与低风险自动发布 | 假模型自主创建并复用组合；拒绝越权依赖、循环、名称覆盖和伪造测试；崩溃恢复无重复副作用；版本撤销生效；完成 §12.5 对照 |
| **C0–C4 控制台与内核联邦**（§26） | C0 只读本地网页（agent 树、子内核、对话）；C1 实时更新、游戏预览、谱系视图；C2 内核即 agent 的挂载/授予/上报接口和跨 store 账户；C3 根内核、多项目与能力提升；C4 控制操作；Conductor 集成 I1–I3 | C0：只监听 127.0.0.1，只读，不暴露封存目录，能显示运行中研发的子内核。C2 起：子内核花费不超过授予额度，平级不直连，暂停和停止能沿树传递，重启不重复结算 |
| **M4 后续能力** | 多提供商、更丰富的持久化、证据驱动学习、多项目/主机 | 以实际需求和 §12 的数据决定。先复核安全与成本契约 |

工具进化验收补充：M0–M2 保持稳定 ABI，并记录工具调用及 schema Token；M3.1 在沙盒与持久化通过后开放声明式组合。测试覆盖并发发布 CAS、依赖闭包权限、循环和步数限制、预算不足、跨项目访问、版本锁定、撤销、伪造测试证据、步骤间崩溃及动态工具加载上限。任一安全失败阻止发布。后续代码型工具另行完成隔离和供应链评审。

v0.5 扩展门槛：M0/M1 保持原验收，并为上下文投影和可信评测保留协议；M2 隔离通过后才开放受限 Code as Action；M3.1 后依次验证检查点、共享状态、事件订阅。外部服务、跨 Run 网络和训练属于 M4+，不阻塞 MVP。详细门槛见 §14.7。

v0.6 增量：M0 记录资源引用与使用事件；M3 开放记忆和 Skill 的版本化归档与恢复；M3.1 扩展至声明式工具；M4+ 才开放跨资源自动优化与经授权的持续维护任务。具体门槛见 §15.7。不得因 v0.6 扩大 M0 的运行时范围。

测试清单：

- **单元与属性测试**：金额序列化及四舍五入、超出整型范围、权限集合相交、授权期限、工具 schema、消息序号、状态机、模型能力映射。生成随机树与操作序列，逐事务验证余额和总资金守恒。
- **集成**：spawn/send/wait 的先后竞态，单槽下孙级运行，跨 Agent 上下文引用拒绝，切换后的工具历史完整，取消与成功并发，连续无进展收敛。
- **故障注入**：每个意图、外部请求、结算和产物边界前后杀进程，重启后的外部调用次数和账本总和符合契约。试验备份恢复、账单晚到、重复回调和租约过期。
- **隔离**：受控 fixtures 验证工作区外文件不可读写、凭据不可见、无网络、进程树清理、限额和日志截断。注入伪造角色、授权文本或恶意 Skill，实际调用仍由策略控制。
- **并发与性能**：16 Agent 同步请求，引入乱序完成、并发同 key、重启、deadline。记录调度等待 P95、SQLite 事务 P95、最大活跃 worker 和账本核对。设基线机器并随报告保存，先用相对回归判断。
- **验收原则**：硬约束测试全部通过。安全边界、预算不变量、跨项目访问或重复副作用任何一次违规均阻止发布。纯 fake CI 离线可重放。真实提供商测试可显式启用并受独立预算限制。

### 11.1 第一条端到端测试

通过 CLI 创建 20 USD 的假模型 Run，设为单槽。脚本让 Root 分拨 3 USD 给 A。A 分拨 0.80 USD 给 B。两级父 Agent 各自 wait。B 向 A 传回一个产物 ID 后 exit。A 收到结果并 exit，Root 在恢复后提交汇总。计费 fixture 只让 A、B 分别产生 0.40 USD、0.25 USD，其余假请求计 0。预期所有 Agent 成功、余额为 19.35 USD、每条工具调用恰有一个逻辑结果。

同一测试增加两个变体。其一，在 B 结算后、结果投影前杀进程，恢复后预期余额及结果一致。其二，让 B 请求父级未授予的模型并触发后续取消，预期申请被拒绝、模型网关未收到该模型的请求、子树收敛且剩余预算可解释。若要体验对照，用同一假模型再运行一个从未 spawn 的 Root，验证两者共用同一入口、调用协议与状态机。

### 11.2 智能虚拟化专项验收

- M0：用假模型证明同一个 Agent ID 可以从低能力 fixture 切换至高能力 fixture，且身份、原始目标、权限和预算不变；再由高能力子 Agent 递归委托。验证原始目标引用、失败证据、工具历史和产物均按授权可用。
- M1：至少两个真实授权模型完成跨模型切换与委托；验证不支持的 effort、无权限模型、余额不足、断流、上下文不兼容均明确拒绝或收敛。禁止隐式回退。模型目录允许缺失能力证据。
- M3：完成 §12.3 的 pilot 与冻结后的正式实验。初始模型不敏感性属于研究验收，不能用假模型测试代替，也不应在证据不足时宣称实现。工程验收与研究结果分别报告。

### 11.3 智能经济学专项验收

M0 假模型测试必须能从事件重建全树费用、Token、重试与墙钟时间，验证重复事件不重复计费。M1 实现 `estimate_cost` 和 `query_metrics`，测试价格版本、推理 Token 重复计费防护、未知费用与报价不等于预留。M3 实现 `query_performance`、`record_evaluation` 与可信评测接入，测试零成功、小样本、跨项目拒绝、伪造评测拒绝及失败成本计入。使用两个脚本策略（低价多次失败、高价一次成功）验证统计正确；真实模型能否自主选择更经济策略由 §12.4 实验判定，不以脚本行为代替研究结果。

## 12. Playrill 实验协议

Playrill 用浏览器小游戏生产验证内核是否能提高单位成本的交付率。基准在本地隔离副本运行，使用原创任务、可重分发素材和冻结的起始仓库。文中的样本量与门槛是待确认的建议值。原对话中的“20 美元做 10 款”“批量生成 300 个原型”是构想，未提供实测成本、内部代码、流量数据或可以直接运行的评测集。

### 12.1 任务与对照

先用 6 个任务做 pilot，只用于排查评测流程与选择预算。正式集建议 24 个锁定任务，每任务、每组 3 次独立运行。三类任务均衡分布：原创小游戏原型、现有游戏的机制或触屏改进、可复现的玩法或状态回归修复。每条任务记录：

```yaml
id: touch-loop-001
track: interaction
baseCommit: "<冻结的基础提交>"
brief: "实现原创网格游戏的触屏输入与重新开始"
publicChecks: ["npm test"]
hiddenCheckSet: "interaction-v1"
scenarioSeeds: [19, 41, 127]
viewportPresets: ["mobile-portrait", "desktop"]
budgetMicroUSD: "2000000"
deadlineSec: 900
artifactContract: "game-patch-v1"
rubricVersion: "playrill-v1"
```

预算示例为每次 2 USD，正式值由 pilot 冻结。隐藏断言由独立评测 worker 执行，其目录、断言和结果详情与参赛运行隔离。对照组在尽可能一致的执行器和计费口径上运行：

| 组 | 干预条件 |
|---|---|
| A 单高成本模型 | 同一高级模型、单 Agent、固定配置 |
| B 单低成本模型 | 同一低成本模型、单 Agent、固定配置 |
| C 固定阶段 | 历史方案为 Haiku → Sonnet → Opus。按可用且授权的模型快照固定三个阶段及各自预算，流程先生成、再检查、最后修订 |
| D 固定多 Agent | 预设实现、审查、整合的角色和交接规则，冻结拓扑和分配规则 |
| E GoalKernel | 同种 Agent 自主选择模型、effort 和递归组织，可在授权内保持单 Agent |

各组共用任务、起始提交、组内可访问工具、运行预算和 deadline。可用模型全集与价目表相同，各组按定义限制实际选择。记录具体模型标识、价格版本、镜像 digest、浏览器版本、超参数、随机种子（若支持）和重复运行 ID。随机交错运行顺序，减轻上游抖动。同一任务和重复编号配对比较。失败、超时、未知费用都入表。仅评测基础设施独立故障可按预注册规则重跑，保留原记录。统计按任务聚类做配对 bootstrap，公开样本量、置信区间、失败原因和排除清单。

### 12.2 指标与建议验收阈值

1. **交付门槛**：产物可应用并构建，关键隐藏测试通过，启动后无未捕获异常，核心交互可完成，无出界读写或网络请求。失败结果仍计入总运行数和支出。
2. **玩法与代码质量**：统一 viewport、键盘和触屏输入、开始/重开、状态过渡、基本可达性。两名评审匿名按 1–5 评分，维度含玩法清晰度、操作响应、移动端可玩性、维护性和测试覆盖。分差达两档交由第三评审。其中位数和分布同报。
3. **效率**：总消耗、模型与工具分项、每次成功交付成本（组内所有运行总支出 ÷ 成功数）、成功率、P50/P95 墙钟、人工干预次数。未知费用先按预留上界记入保守分析，同时公布已确认支出。零成功的组注明成本指标不可估。
4. **实验判定**：硬约束违规为 0，账本对账覆盖率为 100%（已确认或明确保守结算），E 的关键交付成功率建议至少 80%。以 pilot 预先选定一个参考组（A、C 或 D 中满足质量基线且成本最低者）。建议要求 E 对该组的成功率下降不超过 5 个百分点、盲评中位数至少 3/5 且下降不超过 0.25 分，并节约至少 15% 的每次成功交付成本。公布点估计和配对置信区间。区间跨过阈值时报告证据不足。样本规模小，pilot 后按预期方差进行功效估算并冻结正式样本量。
5. **消融与学习曲线**：主 A–E 比较禁用跨 Run 经验共享，或从同一冻结经验起点开始。另开 E 冷启动与 E 允许项目记忆/Skill 两组，在第 10、100、1000 个训练任务后用独立、冻结、盲测的 holdout 评估。固定价格口径并累计经验生成成本。可加 E 禁用委托和 E 禁用切换，衡量两项能力各自的收益。任何线上停留、复玩、退出、分享数据的使用须有 Playrill 的实际环境和明确授权，线上指标与离线结果分别呈现。

### 12.3 核心实验：Initial Model Invariance Test

在 E 组内增加 E1–Ek：分别以合格的本地低成本模型、云端轻量模型、中级模型和高级模型启动；具体模型 ID、版本与价格在 pilot 后冻结。所有组使用相同任务、起始提交、模型全集、工具、权限、预算、期限、通用系统说明和初始记忆。只改变初始模型；启动调用也计费。不得预先规定升级路径。随机交错运行并按任务配对，重复次数由功效估算决定。模型不支持必要工具或无法通过启动协议测试时单独报告，不得静默排除表现不佳的合格模型。

| 指标 | 定义与建议判定 |
|---|---|
| 初始模型敏感度 | 各启动组成功率最大差值；同时报告所有配对差异及区间 |
| 质量等效 | 预注册成功率等效界限 ±5 个百分点、盲评质量 ±0.25/5；对每个低成本启动组与高级启动组做配对等效检验，区间未完全落入界限则证据不足 |
| 绝对质量 | 各组成功率建议至少 80%，并满足 §12.2 的安全与交付门槛，防止所有组同样差却被误判为成功 |
| 资源效率 | 每次成功交付总成本、P50/P95 耗时、升级次数、委托深度、模型使用分布、验证开销；建议低成本启动组相对高级启动组不增加每次成功交付成本，延迟界限由 pilot 冻结 |
| 失败诊断 | 区分误判难度、错误委托、上下文损失、过早退出、预算耗尽、模型不可用及评测失败 |

消融：分别禁止自身模型切换、禁止递归委托、禁止历史能力证据、禁止跨 Run 经验共享；增加固定单模型和固定路由对照。检验动态智能分配是否真正降低初始模型依赖，而非仅靠更高总计算量。另做不同预算档位的敏感性实验。所有结果均报告实际成本和置信区间，不预设结论。若等效性未成立，应分析启动模型最低能力门槛、证据投影和委托质量，而不是宣称模型无关已经实现。

### 12.4 核心实验：Intelligence Economics

在 §12.1 冻结任务上增加 E-econ（完整经济信息）、E-no-history（无历史绩效）、E-no-estimate（无情景报价，仍保留硬预算和基本价格目录）与 E-fixed（固定模型/流程对照）。使用相同启动模型、模型池、工具、预算、期限、验收规则和初始经验；每项消融只改变指定信息能力。另按成本优先、质量优先、速度优先、均衡四种公开偏好及多个预算档位分层实验，比较各策略的成功率、完成度、总成本、每次成功交付成本、P50/P95 墙钟、Token 分类、重试、协调和验证开销。训练/历史数据与 holdout 分离，预测费用与实际费用误差、成功概率校准（Brier score 等）另行报告。

报告质量—成本—延迟 Pareto 前沿，并在相同质量和成功率门槛下比较成本；不以低价但失败的运行作为优势。若用户明确提供任务价值和时间价格，可计算每次运行净效用及配对差异；否则不生成虚构的货币收益。沿用 §12.2 的建议质量与节约门槛，pilot 后冻结样本量、延迟容忍界限及统计方案。额外报告经济查询自身的 Token 和时间开销。对未知账单同时公布确认值和保守上界，所有失败和超时纳入分母。若置信区间无法支持优势，报告证据不足；不预设经济优化一定有效。

### 12.5 核心实验：Capability Evolution

在相同 Playrill 任务、启动模型、模型池、预算、期限及质量门槛下，比较 T0 固定工具菜单、T1 动态发现但禁止创建、T2 允许 AI 创建和发布声明式组合、T3（后续）允许受控代码工具。训练阶段可积累工具；holdout 使用冻结注册表，另设允许在线创建组。记录所有工具开发、测试、维护、失败及执行成本，不把工具预生成视为免费。按第 10、100、1000 个训练任务评估复用与摊销；任务数量为建议观察点，不代表已运行。

指标：成功率、质量、每次成功交付成本、P50/P95 耗时、模型调用数、schema Token、工具复用率、注册表增长、发现命中率、错误调用率、回滚次数、工具开发成本及盈亏平衡复用次数。以 §12.2 的质量门槛为基础，pilot 后冻结节约和延迟界限；建议每次成功交付成本下降至少 15%，质量非劣，且安全违规为零。报告置信区间和负结果。消融分别禁用工具组合、动态发现、历史工具指标、自动发布，辨别收益来源。工具创建本身不算成功，只有实际交付质量与全生命周期经济收益才算。

## 13. GitHub 核验与复用清单

下表将公开文件、项目自述与仍待按本项目标准验证的行为分开。许可证来自链接所示的公开仓库文件。研究时查看的分支可能变化。引入代码前固定 commit，核对目标文件、分发包、依赖与许可证公告。项目自身开源许可建议用 MIT，待作者确定。

| 仓库 | 许可证与证据 | 与 GoalKernel 的关系 |
|---|---|---|
| [Pi](https://github.com/earendil-works/pi) | MIT。[LICENSE](https://raw.githubusercontent.com/earendil-works/pi/main/LICENSE) | 直接依赖候选。官方 manifest 确认 `@earendil-works/pi-ai` 与 `@earendil-works/pi-agent-core`，所查看的 main 版本均声明 Node `>=22.19.0`。Core README 给出 `prepareRequest`、`beforeToolCall`、`afterToolCall` 与 `finishTurn`。事务是否能跨这些钩子严格闭合仍需原型。[模型 manifest](https://raw.githubusercontent.com/earendil-works/pi/main/packages/ai/package.json) · [Core manifest](https://raw.githubusercontent.com/earendil-works/pi/main/packages/agent/package.json) · [Core README](https://raw.githubusercontent.com/earendil-works/pi/main/packages/agent/README.md) |
| [pi-subagents](https://github.com/williamcr01/pi-subagents) | MIT。[LICENSE](https://raw.githubusercontent.com/williamcr01/pi-subagents/main/LICENSE) | README 描述递归进程委托、子级模型/思考档位与工具允许列表，也明确说明子进程沿用宿主账号与文件权限。参考调用体验。隔离和预算采用本文内核设计。[README](https://github.com/williamcr01/pi-subagents#readme) |
| [Sagent](https://github.com/rekursiv-ai/sagent) | Apache-2.0。[LICENSE](https://raw.githubusercontent.com/rekursiv-ai/sagent/main/LICENSE) | Python 项目自述支持热切换模型、异步工具和递归 spawn。借鉴用户可见的切换与委托策略。预算事务及隔离强度未实测。[README](https://github.com/rekursiv-ai/sagent#readme) |
| [Quoracle](https://github.com/shelvick/quoracle) | GNU AGPL v3.0。[LICENSE](https://raw.githubusercontent.com/shelvick/quoracle/main/LICENSE) | 参考递归层级和子级托管预算。README 描述多模型共识、消息及持久化，并指出 shell 执行以应用 OS 用户运行。本文采用独立实现。其并发账本与完整安全边界待另行验证。[README](https://github.com/shelvick/quoracle#readme) |
| [Agent Zero](https://github.com/agent0ai/agent-zero) | MIT。[LICENSE](https://raw.githubusercontent.com/agent0ai/agent-zero/main/LICENSE) | 参考 Python Agent 入口、模型和执行工具的组织。原对话关于循环等价、模型档位和自主记忆语义的概括仍待针对固定版本核验。[agent.py](https://github.com/agent0ai/agent-zero/blob/main/agent.py) |
| [Letta](https://github.com/letta-ai/letta) | Apache-2.0。[LICENSE](https://github.com/letta-ai/letta/blob/8816d3a8516893bfdc0fa14bfb1235226012e295/LICENSE) | 参考有状态 Agent、主动记忆与长期上下文。本文 MVP 只实现受 scope、ACL 和版本约束的本地记忆。[README](https://github.com/letta-ai/letta#readme) |
| [Hermes Agent](https://github.com/NousResearch/hermes-agent) | MIT 源码许可，文件同时说明第三方 OAuth 客户端凭据的使用限制。[LICENSE](https://github.com/NousResearch/hermes-agent/blob/9dcc0aec470f261d7f37eef53428b0532c01d0e4/LICENSE) | 参考从任务提炼 Skills 的流程。自行使用项目的模型提供商凭据。学习收益与可迁移性未实测。[README](https://github.com/NousResearch/hermes-agent#readme) |
| [Meta-Harness](https://github.com/stanford-iris-lab/meta-harness) | MIT。[LICENSE](https://raw.githubusercontent.com/stanford-iris-lab/meta-harness/main/LICENSE) | 研究代码，用来参考后续 Harness 提案的自动搜索与评测。论文结果的复现和向 Playrill 的迁移尚未验证。[README](https://github.com/stanford-iris-lab/meta-harness#readme) |

发布前记录上游固定 commit、包版本、SPDX、声明、来源和复用文件。MIT 保留版权与许可声明。Apache-2.0 再核对分发时的 NOTICE、修改声明和其他条件。若考虑直接引入 Quoracle，先按具体集成与部署方式审查 AGPL 网络使用和源码提供义务。外部模型条款、评测素材权利和第三方凭据需要独立核查。

### 13.1 开发前需锁定的输入

- **Pi/API**：M0 选定实际发布版本与配套 Node，M1 原型验证取消、终态、报价上限、未知用量、重试与跨模型转换。
- **部署边界**：确认目标机器、Linux 隔离实现、资源配额、数据与日志保留策略，以及可以发送给模型的项目数据。
- **Playrill**：获取可在本地运行的授权仓库或合成 fixture、固定版权素材、基准任务、隐藏测试和评审口径。此前只运行合成样例，报告中标明样例来源。
- **开发范围**：本文采用单进程 SQLite、默认深度 2、单项目、文本 Skill 草稿与父子消息。原对话的 Python、LiteLLM、PostgreSQL、Temporal 与策略学习属于备选路线。模型、计费和评测数字尚未实测。

### 13.2 原对话提及的其他仓库

以下仓库的 GitHub 页面已核对，功能说明来自项目自述。没有把它们列入 MVP 依赖。许可证标为“页面标注”时，表示尚未核实目标文件的许可证全文。

| 仓库 | 可参考的内容 | 许可证证据 |
|---|---|---|
| [mavam/pi-agents](https://github.com/mavam/pi-agents) | 具名 Agent、持久化委托与拓扑观察 | MIT，[LICENSE](https://raw.githubusercontent.com/mavam/pi-agents/main/LICENSE) |
| [dsh-agent-swarm](https://github.com/xieshuaix/dsh-agent-swarm) | 并发上限、委托拓扑与产物观察界面 | GitHub 页面标注 MIT |
| [Syrin Harness](https://github.com/syrin-labs/syrin-harness) | Python 多 Agent 基础设施，可作预算与运行策略设计对照 | GitHub 页面和 README 标注 MIT |
| [Recursive Agent Harness](https://github.com/Devparihar5/Recursive-Agent-Harness) | 通过提案与执行证据迭代 Harness | 未确认，保留为阅读线索 |
| [Minimal Agent Harness](https://github.com/RohanKolappa/minimal-agent-harness) | 最小循环、上下文与生命周期钩子 | 未确认，保留为阅读线索 |
| [pi-harness2](https://github.com/nsanta/pi-harness2) | Pi 扩展形态下的 Harness 迭代 | GitHub 页面标注 MIT。README 另标注方法来源项目采用 Apache-2.0 |
| [JIT-Agent](https://github.com/bingreeky/JIT) | 按任务即时构建 Harness 的研究代码 | MIT，[LICENSE](https://raw.githubusercontent.com/bingreeky/JIT/main/LICENSE) |
| [ADAS](https://github.com/ShengranHu/ADAS) | 自动搜索 Agent 系统设计的研究代码 | Apache-2.0，[LICENSE](https://raw.githubusercontent.com/ShengranHu/ADAS/main/LICENSE) |
| [AgentSquare](https://github.com/tsinghua-fib-lab/AgentSquare) | 模块化 Agent 搜索的研究代码 | 未确认，保留为阅读线索 |
| [Awesome Agentic Evolution](https://github.com/YuxingLu613/awesome-agentic-evolution) | 文献索引，引用其中链接时单独核对来源 | GitHub 页面标注 MIT |
| [Awesome Self-Evolving Agents](https://github.com/Tomsawyerhu/awesome-self-evolving-agents-sukoji) | 文献索引和演示 | README 标注清单 CC0 1.0，`code/` 下代码 MIT |

任何上游的递归深度、预算原子性、安全隔离或自我改进效果，只有经过固定版本的源码走查和本项目集成测试，才能作为复用依据。


## 14. Universal Capability Runtime 扩展规范（v0.5）

本章是对既有协议的增量设计，不替换 §6、§7、§10 的硬约束。所有新增调用均为候选 ABI；通过 ADR 决定是否独立暴露或复用已有调用。未实现的能力不得出现在运行时可用目录中。

### 14.1 统一能力目录与资源经济学

```ts
type CapabilityKind = "model" | "agent" | "tool" | "skill" | "program" | "human" | "compute" | "service";
interface CapabilityDescriptor {
  id: string; version: string; kind: CapabilityKind;
  description: string; inputSchema?: Json; outputSchema?: Json;
  invocationMode: "turn" | "syscall" | "job" | "context";
  permissionRefs: string[]; priceVersion?: string;
  availability: "available" | "unavailable" | "unknown";
  evidenceRefs: Id[]; observedAt: string;
}
```

目录由可信适配器与已批准注册表构建。能力发现按当前授权过滤；报价区分估计与可强制上界，记录价格版本、有效期、计费单位及取消费用。Skill 是上下文能力，不自动成为可执行代码。外部服务不能因被目录发现而取得权限。`discover_capabilities({query,kinds,limit})` 返回候选；`quote_capability({id,version,inputSummary})` 返回估计区间、上界（如可得）及证据；`invoke_capability` 仅为既有 dispatcher 的统一入口候选，模型调用、委托和工具执行仍各自遵守类型契约。不得通过通用入口绕过专用授权。经济目标沿用 §3.5；比较整个任务的成功率、质量、成本和耗时，纳入数据传输、人工验收、训练、维护、计算及协调成本。未知费用或成功率须显式标记。

### 14.2 Code as Action（P0，M2 后）

支持 JSON 工具调用和受限代码两种表达方式，共用 Agent Loop。初期使用声明式组合或受限解释器；随后才允许隔离 worker 执行模型生成的 Python/TypeScript。代码仅能通过 broker 调用授权系统接口，不能直接访问数据库、凭据、模型网关或宿主网络。限制 CPU、内存、步骤、调用次数、输出、期限及费用；每个子调用单独鉴权、预留、记账并记录幂等键。循环不能突破上限。代码执行结果携带子调用记录和产物引用。崩溃恢复只重放已证明安全的步骤；不确定副作用进入对账。示例：遍历目录模型，查询历史表现和报价，返回候选表供模型自行选择。禁止将示例固化为路由器。

### 14.3 Context Virtualization、检查点与投机执行

**P0 上下文虚拟化：** 延伸 §4.1，完整历史独立于模型窗口；按 Agent、项目、授权和版本分页。候选接口 `context_read({cursor,limit})`、`context_search({query,limit})`、`context_pin({refs})`；模型可提议摘要和加载，内核保证目标、授权、未处理消息和工具配对不丢失。跨模型适配不得把不兼容的私有推理块直接转发。摘要保留来源，不能变成授权。记录投影 Token、检索耗时、截断与缓存命中。

**P1 检查点与分支：** `checkpoint()` 保存内部状态、历史游标、工作区快照及版本引用；`fork({checkpointId,objective,budget,grant,model})` 创建同类型 Agent 与独立账户，遵循 spawn 约束。`compare_branches({ids})` 返回可比较证据；`merge({branchId,baseVersion,artifactIds})` 仅合并授权产物，冲突须显式处理；`rollback({checkpointId})` 恢复可逆内部状态，生成新事件，不倒转账本、授权撤销、审计、已发消息或外部副作用。检查点不复制未结算费用。禁止通过恢复旧版本重新取得权限。

**投机执行：** AI 可自行启动多个隔离分支进行低成本探索，再依据验证结果选择、合并或取消。没有固定分支数量。取消后仅回收已结算的剩余额度；已花成本与未确认费用保留。比较探索收益与额外成本，默认不启用具有不可逆副作用的投机操作。

### 14.4 Event-driven、共享工作空间与 Agent Network（P1/P2）

事件订阅由模型决定，可信 Runtime 持续监听，避免 LLM 轮询。候选接口 `subscribe({eventType,filter,expiresAt})`、`schedule({at,objective})`、`sleep_until({subscriptionId,deadline})`、`unsubscribe({id})`。持久化事件 ID、订阅授权、游标、去重键和截止时间；至少一次投递、幂等消费，禁止承诺任意外部 exactly-once。唤醒前重新鉴权并检查余额、期限及状态；终态 Run 不自动复活，长期订阅必须由可信入口授权新的 Run 和预算。限制事件风暴、重复触发和定时任务数量。

共享 Blackboard 保存版本化任务、产物、证据与项目状态。候选接口 `publish_artifact`、`query_shared_state`、`claim_task`、`release_task`、`watch_artifact`。任务认领采用 CAS/租约及 fencing token，过期回收；产物按 ACL 与 digest 访问，写冲突不静默覆盖。共享内容始终为低信任数据。通过引用而非复制全文减少上下文成本。

通信网络可从父子树扩展到同一授权项目内的动态网络：`discover_agents`、`request_help`、授权消息与任务认领。**预算所有权和生命周期仍为单父级树**，跨团队协作不隐式共享预算或权限；共同委托使用一个明确的资金所有者和独立授权，MVP 不做多父级账本。限制消息量、等待周期、跨 Run 数据流与重复任务。所有新增通信模式先通过隔离测试。

### 14.5 时序记忆、Prompt Evolution 与独立验证

扩展 MemoryRecord：`validFrom`、`validUntil`、`lastVerifiedAt`、`sourceRefs`、`supersedes`、`modelVersion`、`confidenceEstimate`。置信度是估计而非事实；冲突保留来源和版本，查询支持 as-of 时间，过期记录默认不参与当前路由判断。模型可提议更新或失效，可信存储执行 ACL、版本和保留策略。模型升级、价格变化后应重新验证历史性价比。

Prompt Evolution：Agent 可起草任务提示词、工具描述、few-shot、上下文组织与评估提示词的新版本。锁定数据集和预算进行 A/B 或回归验证，记录成本、质量及失败；通过批准流程推广，支持版本回滚。安全指令、原始用户目标、授权和隐藏测试不可被修改。评估提示词的优化不得接触独立 holdout 标签。

**P0 可信验证：** 区分自评、其他模型评审、公开测试、隐藏测试、人工评审和真实用户指标。`record_evaluation` 仅提交带来源的候选证据；独立评测服务签发不可由被评 Agent 修改的结果，绑定产物 digest、评测版本、任务和时间。不同证据类型分别报告，不将模型自评当成真实成功率。完成状态与验收状态分离；未达门槛应标明未验证或失败，不能为节约成本而伪造完成度。真实用户反馈需明确授权和数据最小化。

### 14.6 外部能力市场与持续学习（P2/P3）

A2A adapter 可发现外部 Agent、询价、提交任务、查询状态、取消及验收。远端身份、数据传输范围、价格、期限、幂等性和结果可信度须独立验证；外部调用通过同一账本与审批边界，默认关闭。人工服务亦采用明确授权、报价、任务范围、交付与验收；不默认发送用户数据或自动付费。Playrill 可在授权后探索人工体验测试，不能把外部市场存在视为已实现。

长期持续学习：模型可提出将重复任务转为代码、Skill、优化提示词、训练数据、蒸馏、微调或专用分类器的投资方案。比较训练、数据授权、评估、部署、推理、维护与迁移成本及预期复用量。训练作为受配额的 job，使用授权数据和独立验证集；模型产物经过安全、性能、许可证及人工发布流程才进入目录。运行中的 Agent 不得自行修改可信内核或生产模型配置。第一版不训练模型权重。

### 14.7 分阶段实现与验收

| 阶段 | 增量能力 | 验收条件 |
|---|---|---|
| M0–M1 / P0 | 统一目录契约、上下文投影、评测证据类型 | 两模型切换保留目标及工具对；未授权目录项不可见；自评不能覆盖可信结果；原恢复测试全部通过 |
| M2 / P0 | Code as Action、独立评测执行 | 同任务 JSON 与代码模式结果可比较；循环、越权、预算耗尽、进程终止和重启均安全；隐藏评测不可访问 |
| M3–M3.1 / P1 | 检查点、fork、共享空间、时序记忆、事件订阅 | 分支隔离、合并冲突、回滚不退款、任务认领竞态、重复事件与撤权唤醒测试通过；过期知识默认排除 |
| M4 / P2 | 网络协作、Prompt Evolution、外部 adapter | 跨 Agent 权限不扩张；等待超时收敛；提示词回归及回滚；外部报价和取消契约通过后才启用 |
| M4+ / P3 | 训练与蒸馏投资实验 | 授权数据、冻结 holdout、全生命周期成本和部署审批齐备 |

新增持久化实体候选：`capability_versions`、`checkpoints`、`branch_refs`、`subscriptions`、`event_deliveries`、`shared_tasks`、`prompt_versions`、`evaluation_attestations`。按里程碑增加迁移，不在 M0 预建全部服务。故障注入覆盖事件提交与唤醒间崩溃、分支提交与账本结算竞态、重复任务认领、外部未知副作用。所有安全不变量沿用 §11。

### 14.8 Benchmark 扩展与开源参考

在 §12 冻结任务、预算、模型池和评测协议的基础上增加配对消融：JSON vs Code as Action；单路径 vs 允许 fork；消息全文 vs 引用共享状态；全历史 vs 按需投影；固定提示词 vs 经验证的提示词版本。事件模式另用长周期合成任务比较轮询 Token、唤醒延迟、重复处理和恢复率。时序记忆使用含模型版本与价格变化的 fixture，测试过期证据误用率。所有组计入创建、验证、维护、失败和取消费用；报告成功率、质量、每成功交付成本、P50/P95、Token、协调开销及置信区间。只有满足安全与质量门槛的方案才比较经济收益；未达到统计门槛报告证据不足。

| 开源阅读线索 | 借鉴点 | 采用方式 |
|---|---|---|
| [AIOS](https://github.com/agiresearch/AIOS) | Agent OS、上下文与资源抽象 | 参考协议 |
| [smolagents](https://github.com/huggingface/smolagents) | CodeAgent、代码表达动作 | 参考执行接口，不直接信任其隔离 |
| [LangGraph](https://github.com/langchain-ai/langgraph) | checkpoint、状态分支 | 参考状态语义 |
| [AgentFS](https://github.com/tursodatabase/agentfs) | Agent 工作区与文件状态 | 评估快照适配 |
| [Temporal](https://github.com/temporalio/temporal) | 持久化工作流与事件历史 | 多主机或长周期需求后评估 |
| [AutoGen](https://github.com/microsoft/autogen) / [Dapr Agents](https://github.com/dapr/dapr-agents) | 消息、事件与分布式协作 | 参考通信与生命周期 |
| [Graphiti](https://github.com/getzep/graphiti) | 时序知识与证据 | 可选检索后端 |
| [DSPy](https://github.com/stanfordnlp/dspy) | 提示词与模型程序优化 | 后期评测实验 |
| [A2A](https://github.com/a2aproject/A2A) | 外部 Agent 发现和委托 | 可选协议 adapter |
| [DeerFlow](https://github.com/bytedance/deer-flow) / [PydanticAI](https://github.com/pydantic/pydantic-ai) | 长任务环境、结构化协议 | 参考工程实现 |
| [Recurgent](https://github.com/kulesh/recurgent) / [GenericAgent](https://github.com/Joaquin-Boilet/genericagent) / [AgentForge](https://github.com/JConradoN/agentforge) | 动态接口、极简工具、自主注册 | 参考能力进化 |
| [Hermit](https://github.com/Infini-AI-Lab/hermit) / [Self-Improving Agent](https://github.com/shreydesai/self-improving-agent) | Harness 进化与验证 | 后期研究线索 |

以上为此前讨论的公开项目阅读线索，本次文档修订未重新核验仓库、许可证、版本或实际运行表现，不新增直接依赖。Pi 仍是当前候选底座；是否替换为 Sagent 需单独 ADR、许可证审查与同一契约测试。不得因功能清单增加而把固定角色或固定工作流引入内核。


## 15. Self-Optimizing Intelligence Runtime：自主剪枝（v0.6）

### 15.1 统一资源生命周期与职责边界

Agent 自主决定生长、维护与剪枝策略；Kernel 提供受控生命周期操作、证据、权限、引用一致性与回归验证。不引入固定 Memory Manager、Skill Manager 或 Pruning Agent。可由任何获授权的同类 Agent 发起维护任务，亦可选择不维护。生命周期协议统一，但不同资源由类型适配器执行各自的语义与验证，不能用一个任意状态写接口绕过安全。

| 资源 | 可自主精简的内容 | 保留与验证条件 |
|---|---|---|
| Memory / Knowledge | 去重、抽象、纠错、压缩、归档 | 来源、时间、置信度、反例与适用范围；稀有关键知识不得仅按低频淘汰 |
| Skill | 合并、拆分、删除冗余步骤、替换 | 保留前置条件、异常处理、权限及验收；独立任务回归 |
| Tool / Program | 合并接口、重构、废弃、按需加载 | schema 兼容、依赖闭包、沙盒、可信测试、成本与副作用语义 |
| Prompt | 删除重复指令、压缩任务说明 | 原始目标、授权、安全约束不可修改；冻结评测集验证 |
| Context | 按需投影、摘要、卸载历史 | 工具调用配对、未完成事项、来源与当前目标；原记录按保留策略可检索 |
| Workflow | 去除重复步骤、重组、拆分 | 强制验收和副作用顺序不被破坏；版本化执行 |
| Model / External capability | 降低推荐、停用项目级选择 | 不改变部署授权目录；保留必要能力覆盖与恢复路径 |
| Agent | 停止重复或低价值任务 | 使用既有 kill/exit 协议，保留账本与未结算预留，不删除活动状态 |

状态采用统一视图 `draft → validated → active → archived/retired`；工具沿用 §8.4 的更细状态机（含 testing、deprecated、revoked）。archived 默认不进入常规检索但可授权恢复；retired 停止新选择并保留必要版本记录；revoked 是安全撤销，不允许普通 restore 绕过。删除是独立的保留策略动作，而非普通归档的别名。资源类型适配器定义合法转换；模型不能直接改数据库状态。

### 15.2 数据与 System Calls

```ts
type EvolvableKind = "memory" | "skill" | "tool" | "prompt" |
  "workflow" | "context_projection" | "capability_preference";
type ResourceRef = { id: Id; version: number; digest: string };
type EvolutionAction = "revise" | "merge" | "split" | "compress" |
  "archive" | "restore" | "retire";
interface EvolutionProposal {
  action: EvolutionAction;
  inputs: ResourceRef[];
  expectedRegistryRevision: number;
  candidateArtifactIds: Id[];
  rationale: string;
  evidenceRefs: Id[];
  expectedBenefits: { tokenSavings?: number; costSavings?: MicroUSD;
    latencySavingsMs?: number; reuseCount?: number };
}
```

每个版本记录 kind、scope、owner、digest、父版本、来源、依赖、创建时间、有效期、状态、评测证据与策略版本。使用量、维护费用、检索命中、失败率和质量来自可信事件聚合，不由 Agent 直接覆盖。未知值保留 unknown。依赖边绑定精确版本，区分执行依赖、知识来源、替代关系和运行锁定引用。执行依赖禁止循环；知识来源图允许合法交叉引用但检索须有深度限制。

| 通用操作 | 语义 |
|---|---|
| `discover_resources` | 按授权、类型、状态、任务相关性查找资源；可显式查归档 |
| `query_resource_metrics` | 查询使用、质量、维护成本、依赖与样本范围 |
| `propose_evolution` | 创建不可变变更提案，覆盖 revise/merge/split/compress/archive/restore/retire |
| `evaluate_evolution` | 通过已注册可信评测器验证候选，费用先预留 |
| `apply_evolution` | CAS 检查 revision、权限、依赖、证据与风险策略，原子激活新版本或归档旧版本 |

现有 remember/forget/create_skill/create_tool 等接口保持兼容；通用操作是上层生命周期协议，不强制增加每种资源的专用 syscall，也不替代 spawn/kill、账本和权限原语。低风险变更在授权及可信验证通过后可自动应用，高风险变更仍走可信发布流程。授权新增可管理的 kind/scope/action 集合，默认拒绝且父子只能收缩。

### 15.3 精简策略由模型决定

Memory 示例：将多个浏览器动画卡顿案例抽象为 requestAnimationFrame 与 delta time 的适用经验，保留原案例引用、反例及条件；先归档重复条目，不将经验升级为无条件事实。Skill 示例：合并重复的触屏开发说明，保留平台特有模块与测试；过长 Skill 可拆分以便按需加载。Tool 示例：将经常组合调用的查询封装为工具，但比较 schema Token、维护与调用成本，若复用不足可归档。Prompt 与 Context 的压缩必须保留用户目标及强制约束。低频但高影响的安全、恢复、罕见故障知识可以保持可发现或标记保护。频率、最近使用时间、重复度仅为决策证据，不是硬删除阈值。

### 15.4 经济学：复杂度与长期维护

扩展 §3.5 的长期目标：`maximize E[V × S × Q − C − λ × T − γ × K]`。K 是尚未在 C/T 中计入的复杂度负担（例如未来维护、检索拥挤、依赖脆弱性），γ 将其转换为可比较单位；无可靠价值口径时采用质量门槛与多指标 Pareto 比较，不虚构货币权重。已经计入 Token、工具、协调或延迟的费用不得再次计入 K。

候选剪枝净收益可按预计复用次数 N 计算：`U = N × (ΔC + λΔT + ΔV_quality) + ΔMaintenance − C_propose − C_validate − C_migrate − E[C_restore]`。所有增量相对于保留现状的基线，考虑未来任务分布、误删风险、归档恢复成本及低中高情景。维护成本若已包含在 ΔC 不重复计算。质量与安全硬门槛不可用成本收益抵消。Agent 可选择直接执行任务、延后维护或申请维护预算；维护、测试、迁移和恢复均走 §6 账本。

### 15.5 原子变更、依赖与恢复

先生成候选版本和依赖计划，再进行可信验证；提交事务复验授权、当前 revision、依赖闭包、活动引用、证据及版本 digest，原子更新活动指针与归档记录。CAS 冲突返回冲突，不自动覆盖其他 Agent 的修改。旧版本在运行锁定、审计或依赖尚存时不得物理清理；普通归档不影响已授权的运行中引用，安全撤销例外。恢复只允许当前策略仍授权且未被删除或撤销的版本；恢复失败保留明确原因。崩溃后按提案 ID 和幂等键恢复，不重复执行迁移或扣费。回滚不撤销已发生的外部副作用和费用。

用户明确删除请求及法定保留策略优先于模型的归档偏好：撤销检索、清理派生摘要、索引、缓存及可删除对象，备份按受控到期策略处理，保留必要且合法的最小审计标识，不通过 restore 重新引入已删除内容。安全规则、用户原始授权、账本、可信评测、审计与内核原语不属于可自主剪枝对象。

### 15.6 观测与 Benchmark

在 §12 的冻结任务与预算基础上增加配对组：G0 固定资源库；G1 允许自主增长但不剪枝；G2 允许增长与剪枝；G3 允许剪枝但禁用跨 Run 学习（消融）。使用相同初始资源快照、模型池、任务序列和独立 holdout，按第 10/100/1000 个任务记录学习曲线。所有组计入维护、验证、失败和恢复费用；必要时增加固定规则去重基线以区分 AI 自主决策的增量价值。

指标：有效/归档资源数、字节数、实际加载 Token、检索 P50/P95、重复率、依赖深度、每成功交付成本、质量、成功率、恢复次数、错误归档率、稀有关键知识召回率、过期知识误用率。不要以资源数量下降单独判定成功。使用冻结的普通任务、罕见故障、过期模型价格和冲突知识 fixtures；报告配对置信区间。建议 pilot 后冻结非劣效质量边界与成本目标（可沿用 §12 的 5 个百分点成功率、0.25 分质量和 15% 成本改善建议值），证据不足则不宣称剪枝有效。独立评测不能由提出剪枝的 Agent 修改。

### 15.7 分阶段实现与验收

| 阶段 | 增量 | 验收 |
|---|---|---|
| M0–M1 | 资源引用、使用事件与版本标识 | 不改变原内核闭环；日志可追踪引用与真实费用 |
| M3 | Memory/Skill 的归档、恢复、版本化提案 | 合并保留来源和反例；过期知识不被默认检索；稀有关键案例通过回归；跨项目拒绝 |
| M3.1 | 工具依赖图、声明式组合精简与按需卸载 | 运行锁定版本不受普通归档影响；拒绝循环、悬空依赖、伪造证据、撤销后恢复；并发 CAS 与崩溃测试通过 |
| M4+ | Prompt/Workflow/Capability 的统一生命周期、长期经济优化 | 通过独立回归、删除与恢复测试、配对消融；持续维护需授权及独立预算 |

新增实体候选 `resource_versions`、`resource_edges`、`evolution_proposals`、`resource_usage_events`、`evolution_evaluations`；复用既有版本表与事件账本，按里程碑迁移，避免重复权威状态。测试包括跨 scope 合并、证据丢失、并发归档与加载、恢复与撤销竞态、删除后恢复拒绝、活动引用保护、账本守恒、候选回归失败不发布。安全不变量任何违规均阻止发布。

本节为 v0.6 设计增量，尚未实现或实测；未改变 Pi 候选底座，也未新增第三方依赖。统一接口、状态命名和建议阈值可在 ADR 中细化，但不可削弱原有授权、预算、恢复与验证约束。


## 16. 综合研究与参考索引（v1.0 汇总）

本节汇总历次讨论中的研究线索；§13 保留原有许可证证据，§14.8 保留基础设施参考。本索引不是依赖清单，也不是对仓库功能、活跃度或许可的重新核验。以下链接沿用讨论中的地址；新增条目均须在选型前核对仓库、固定 commit、LICENSE、实际 API 与测试结果。名称存在歧义或没有可靠地址的条目只列名称，不猜测链接。所有能力描述均为阅读方向，不代表已经实现或实测。

### 16.1 极简 Runtime、递归组织与模型切换

| 项目 | 阅读重点 |
|---|---|
| [Pi](https://github.com/earendil-works/pi) | 模型适配与极简循环 |
| [Sagent](https://github.com/rekursiv-ai/sagent) | 递归委托、模型热切换、预算 |
| [Quoracle](https://github.com/shelvick/quoracle) | 递归组织与层级账本 |
| [Agent Zero](https://github.com/agent0ai/agent-zero) | 通用循环、记忆与委托 |
| [GenericAgent](https://github.com/drmm/genericagent) | 少量原语、自主扩展；此前亦提及 Joaquin-Boilet/genericagent，需确认上游关系 |
| [pi-subagents](https://github.com/williamcr01/pi-subagents) | 子级模型及推理档位 |
| [pi-agents](https://github.com/mavam/pi-agents) | 异步委托与生命周期 |
| [dsh-agent-swarm](https://github.com/xieshuaix/dsh-agent-swarm) | 动态团队及模型配置 |
| [Syrin Harness](https://github.com/syrin-labs/syrin-harness) | 运行时与预算 |
| [Minimal Agent Harness](https://github.com/RohanKolappa/minimal-agent-harness) | 最小循环参考 |
| [Agent Harness](https://github.com/Hasnat-GPU/agent-harness) | 执行图与检查点 |

### 16.2 自主能力、记忆与剪枝

| 项目 | 阅读重点 |
|---|---|
| [Recurgent](https://github.com/kulesh/recurgent) | 动态接口与能力生成 |
| [AgentForge](https://github.com/JConradoN/agentforge) | 工具创建、测试与注册 |
| [ToolSelf](https://github.com/lian-tian-mo-zun/ToolSelf) | 统一循环内自我配置 |
| [Letta](https://github.com/letta-ai/letta) | 有状态 Agent 与记忆 |
| [Hermes Agent](https://github.com/NousResearch/hermes-agent) | 经验与 Skills |
| [MemSkill](https://github.com/ViktorAxelsen/MemSkill) | 记忆策略、合并与剪枝 |
| [Memento-Skills](https://github.com/gemacjr/memento-skills) | 可进化 Skills |
| [dsh-evolve](https://github.com/chenzheshushi-commits/dsh-evolve) | 记忆与 Skills 剪枝 |
| [SkillRL](https://github.com/aiming-lab/SkillRL) | 分层技能与学习 |
| [Graphiti](https://github.com/getzep/graphiti) | 时序知识与证据 |
| [Self-Improving Agent](https://github.com/shreydesai/self-improving-agent) | 工具生成与验证 |

### 16.3 Harness 搜索、自进化与优化

| 项目 | 阅读重点 |
|---|---|
| [A-Evolve](https://github.com/A-EVO-Lab/a-evolve) | 通用进化与评测 |
| [ARSI](https://github.com/ARSI-LAB/ARSI) | 递归自我改进 |
| [PenguinHarness](https://github.com/Prism-Shadow/penguin-harness) | 版本与评测 |
| [Recursive Agent Harness](https://github.com/Devparihar5/Recursive-Agent-Harness) | Harness 迭代 |
| [pi-harness2](https://github.com/nsanta/pi-harness2) | 实验式优化 |
| [Hermit](https://github.com/Infini-AI-Lab/hermit) | Harness Adapter |
| [Meta-Harness](https://github.com/stanford-iris-lab/meta-harness) | 自动搜索 |
| [ADAS](https://github.com/ShengranHu/ADAS) | 自动设计 Agent 系统 |
| [AgentSquare](https://github.com/tsinghua-fib-lab/AgentSquare) | 模块搜索 |
| [JIT-Agent](https://github.com/bingreeky/JIT) | 即时 Harness |
| [DSPy](https://github.com/stanfordnlp/dspy) | 提示词及模型程序优化 |
| [Harness-RSI](https://github.com/zgcagi/Harness-RSI) | 递归进化与评估 |

### 16.4 基础设施、执行与互操作

| 项目 | 阅读重点 |
|---|---|
| [AIOS](https://github.com/agiresearch/AIOS) | 资源与上下文抽象 |
| [LangGraph](https://github.com/langchain-ai/langgraph) | 状态与检查点 |
| [Temporal](https://github.com/temporalio/temporal) | 持久执行 |
| [AutoGen](https://github.com/microsoft/autogen) | 消息与事件 |
| [Dapr Agents](https://github.com/dapr/dapr-agents) | 分布式状态 |
| [smolagents](https://github.com/huggingface/smolagents) | Code as Action |
| [DeerFlow](https://github.com/bytedance/deer-flow) | 沙盒与长期任务 |
| [PydanticAI](https://github.com/pydantic/pydantic-ai) | 类型与结构化输出 |
| [A2A](https://github.com/a2aproject/A2A) | 跨 Agent 协议 |
| [AgentFS](https://github.com/tursodatabase/agentfs) | 工作区与快照参考 |

### 16.5 文献索引与研究合集

| 项目 | 阅读重点 |
|---|---|
| [Awesome Agentic Evolution](https://github.com/YuxingLu613/awesome-agentic-evolution) | 研究索引 |
| [Awesome Self-Evolving Agents](https://github.com/Tomsawyerhu/awesome-self-evolving-agents-sukoji) | 研究索引 |
| [Awesome Recursive Self-Improvement](https://github.com/Chengsong-Huang/awesome-rsi-1) | 递归进化研究 |
| [Awesome Self-Improving Agents](https://github.com/interactivetech/awesome-self-improving-agent) | 持续改进研究 |

### 16.6 论文、文章及待定位研究

| 参考 | 阅读重点 |
|---|---|
| [ADAS](https://arxiv.org/abs/2408.08435) | 自动设计智能体系统 |
| [MaAS](https://arxiv.org/abs/2502.04180) | 多智能体架构搜索 |
| [AutoMaAS](https://arxiv.org/abs/2510.02669) | 自适应架构搜索（链接沿用此前讨论，待核对） |
| [ToolSelf](https://arxiv.org/abs/2602.07883) | 执行与自我配置统一 |
| [MemSkill](https://arxiv.org/abs/2602.02474) | 学习记忆策略 |
| [Harness Engineering for Self-Improvement](https://lilianweng.github.io/posts/2026-07-04-harness/) | Harness 自我改进（此前讨论链接，待核对） |
| [Self-Evolving Agent Harness](https://zgcagi.github.io/Harness-RSI/paper/self-evolving-agent-harness.pdf) | Harness 进化框架 |
| [Agentic-Flow](https://www.npmjs.com/package/%40ohos-ports/agentic-flow) | 模型路由与 Harness 进化；需确认上游仓库及版本 |
| AFlow、AgentVerse、AdaptMaAS | 工作流搜索、动态招募、在线适应；待定位正式论文与仓库 |
| Harness-R1、HALO、AutoAgent、KADATH、CORAL、Exo、Yoyo Evolve | 前述研究合集中的阅读线索，名称与具体版本待核对 |
| Harness²、ReHarness、WikiSkill、GEPA | 进化算法与评测方法，待核对原始出处 |
| Voyager | 自主积累可执行技能的研究思路 |

### 16.7 模型家族与计算资源

模型家族是候选资源，不是固定路由规则。实际目录以授权 API、精确模型 ID、版本、价格、工具能力、上下文窗口和推理档位为准。下列模型不承诺可用性或能力排序；所有成本与成功率须实测。

| 家族/资源 | 参考入口 | 研究用途 |
|---|---|---|
| GPT / GPT 高推理 | [OpenAI API](https://platform.openai.com/docs) | 推理、代码、工具调用、不同 effort 的成本收益 |
| Claude（Haiku、Sonnet、Opus；此前讨论亦提及 Fable） | [Anthropic](https://docs.anthropic.com/) | 跨档位委托、推理与缓存经济性；具体型号待核实 |
| Gemini | [Google AI](https://ai.google.dev/) | 多模态、上下文与跨供应商适配 |
| Qwen（含本地模型） | [Qwen GitHub](https://github.com/QwenLM) | 本地推理、低成本启动、模型切换 |
| DeepSeek | [DeepSeek GitHub](https://github.com/deepseek-ai) | 推理与成本对照 |
| Ergo | 名称沿用此前本地模型讨论，待确认准确项目及版本 | 本地模型候选，不作为已支持路由 |
| Ollama、MLX | [Ollama](https://github.com/ollama/ollama) · [MLX](https://github.com/ml-explore/mlx) | 本地模型运行；需计入硬件、能耗、吞吐与延迟 |
| LiteLLM | [LiteLLM](https://github.com/BerriAI/litellm) | 备选多模型网关，不改变当前 Pi 候选方案 |
| MCP | [Model Context Protocol](https://github.com/modelcontextprotocol) | 工具与能力互操作 |

### 16.8 选型与核验规则

优先对 Pi 与 Sagent 做同一契约测试，再决定是否改变底座；以 Recurgent、ToolSelf、GenericAgent 研究极简能力扩展，以 A-Evolve、MemSkill、Memento-Skills、dsh-evolve 研究进化和剪枝。任何引入都须记录来源、版本、许可证、兼容性、替代方案、实际经济收益及安全回归结果。没有通过验证的项目仅作为阅读参考。此前 §13 中已有许可证证据仍适用其所指版本，不自动延伸到其他版本或新条目。本次仅扩展索引，未重新联网核验链接、运行仓库或改变架构、依赖和 MVP 范围。

### 16.9 认知架构、知识表示与世界模型（汇总）

以下为历次讨论的参考入口；除 §13 已记录的证据外，未重新核验链接、许可证或实际能力。

| 项目 | 阅读重点 |
|---|---|
| [Soar](https://github.com/SoarGroup/Soar) · [ACT-R](http://act-r.psy.cmu.edu/) | 认知架构与记忆 |
| [OpenCog](https://github.com/opencog) · [Hyperon](https://github.com/trueagi-io/hyperon-experimental) · [OpenNARS](https://github.com/opennars/opennars) | 神经符号与有限资源推理 |
| [Open-Sable](https://github.com/IdeoaLabs/Open-Sable) · [AGI Cognitive Runtime](https://github.com/valledemena/agi-cognitive-runtime) | 综合认知与知识迁移 |
| [Orrin](https://github.com/ric-massey/orrin_v3) · [Prometheus](https://github.com/sergioavilax/prometheus) | 无模型认知、持续运行 |
| [PandoraBOX](https://github.com/Celluomel/PandoraBOX) · [Cognee](https://github.com/topoteretes/cognee) | 全局工作空间与知识图谱 |
| [Cogito](https://github.com/tonttd505/cogito-architecture) · [Syn](https://github.com/mrderekrogers/syn-cognitive-architecture) | 认知免疫与连续性设计 |
| [DreamerV3](https://github.com/danijar/dreamerv3) · MuZero · I-JEPA | 世界模型；后两项具体仓库版本待定位 |
| [Generative Agents](https://github.com/joonspk-research/generative_agents) · [OpenSpiel](https://github.com/google-deepmind/open_spiel) | 社会认知与博弈 |
| [DoWhy](https://github.com/py-why/dowhy) · [EconML](https://github.com/py-why/EconML) · [CausalML](https://github.com/uber/causalml) | 因果分析 |
| [SymPy](https://github.com/sympy/sympy) · [Z3](https://github.com/Z3Prover/z3) · [Lean 4](https://github.com/leanprover/lean4) | 符号计算、约束、证明 |

### 16.10 开放式学习、发展型智能与环境

| 项目 | 阅读重点 |
|---|---|
| [AutoSkill](https://github.com/ECNU-ICALK/AutoSkill) | 经验提取、技能合并与重放 |
| [ASPIRE](https://github.com/NVlabs/ASPIRE) | 外部技能迭代与机器人学习 |
| [Voyager](https://github.com/MineDojo/Voyager) | 自主课程、可执行技能、环境反馈 |
| [ACuRL](https://github.com/OSU-NLP-Group/ACuRL) | 自主课程与强化学习 |
| [SimSkill](https://github.com/qiliuchn/SimSkill-V1) | 模拟环境中的领域学习 |
| [DreamCoder](https://github.com/ellisk42/ec) | 程序归纳、抽象与概念组合 |
| [ARC-AGI-2](https://github.com/arcprize/ARC-AGI-2) | 未见规则与泛化评测 |
| [Avalanche](https://github.com/ContinualAI/avalanche) | 持续学习与遗忘 |
| [PySR](https://github.com/MilesCranmer/PySR) | 符号回归 |
| [MuJoCo](https://github.com/google-deepmind/mujoco) | 物理模拟 |
| [AutoSim](https://github.com/SakanaAI/AutoSim) | 自主模拟器生成与校准 |
| [Open-endedness](https://arxiv.org/abs/2406.04268) | 开放式学习研究线索 |

### 16.11 程序进化、科学发现与种群智能

| 项目 | 阅读重点 |
|---|---|
| [ShinkaEvolve](https://github.com/SakanaAI/ShinkaEvolve) | 程序种群、变异、评估、迁移 |
| [OpenEvolve](https://github.com/codelion/openevolve) | 进化式程序搜索（地址待核验） |
| [Darwin Gödel Machine](https://github.com/jennyzzt/dgm) | Agent 自身代码的评测驱动改进 |
| [AI Scientist](https://github.com/SakanaAI/AI-Scientist) · [v2](https://github.com/SakanaAI/AI-Scientist-v2) · [v3](https://github.com/SakanaAI/AI-Scientist-v3) | 科学假设、实验、评审；各版本需独立核验 |
| [Awesome Experience-Driven Agents](https://github.com/xiaohuiyan/awesome-experience-driven-agents) | 经验驱动研究索引 |
| [Awesome Science Agents](https://github.com/zoedsy/awesome-science-agents) | 科学智能研究索引 |

### 16.12 v0.9 选型顺序

先验证 Pi/Sagent 的内核契约，再参考 AutoSkill、ASPIRE、Voyager、DreamCoder、ShinkaEvolve 的最小实验；其余按 §19 的实测需求选择。参考项目不是强制依赖，任何代码复用前须固定版本、核验许可证与安全边界。§17.9、§18.9 保留原始分阶段参考记录。

### 16.13 v1.0 开放式共同进化与学习参考

以下补充上轮讨论的研究入口；保留 §16.1–16.12 全部条目。链接及许可证本次未重新联网核验，均为阅读线索，不是依赖承诺。

| 项目或论文 | 研究用途 |
|---|---|
| [Agent-World](https://github.com/RUC-NLPIR/Agent-World) | 有状态工具环境、可验证任务、数字工作模拟 |
| [POET](https://github.com/uber-research/poet) | 环境与智能体共同进化；Enhanced POET 的具体实现版本待定位 |
| [Absolute Zero](https://github.com/LeapLabTHU/Absolute-Zero-Reasoner) | 自生成推理任务与可验证训练 |
| [Adaptive Auto-Harness](https://arxiv.org/abs/2606.01770) | 开放任务流中的 Harness 适应 |
| [Evo-Harness](https://arxiv.org/abs/2608.15071) | 执行上下文到可复用能力的编译 |
| [Harness Updating Is Not Harness Benefit](https://arxiv.org/abs/2605.30621) | 区分能力创造与使用；论文标题和编号待核对 |
| [MAP-Elites](https://arxiv.org/abs/1504.04909) | 质量多样性搜索；行为描述符和档案机制 |
| OpenEvolve、ShinkaEvolve、DGM、A-Evolve | 既有 §16 条目；重点复查种群、迁移与独立评估 |



### 16.14 自举智能、架构搜索与元进化补充索引（v1.2）

以下为此前讨论的研究入口，未在本次重新核验仓库、许可证或实验；已有条目保留，重复名称仅用于交叉索引。未确认准确仓库的项目仅列名称，避免猜测链接。

| 项目 | 研究价值 |
|---|---|
| [ADAS](https://github.com/ShengranHu/ADAS) | 自动 Agent 架构与组件搜索 |
| [HyperAgents](https://github.com/facebookresearch/HyperAgents) / [论文](https://arxiv.org/abs/2603.19461) | 任务与元进化逻辑共同发展 |
| [Stanford Meta-Harness](https://github.com/stanford-iris-lab/meta-harness) | Harness 搜索与历史轨迹复用 |
| [ruvnet MetaHarness](https://github.com/ruvnet/metaharness) | Harness 生成；与 Stanford 项目不同 |
| [Self-Rewriting Harness](https://github.com/Sebastianrodaaa/self-rewriting-harness) | 失败驱动修改与独立验证 |
| [Darwin Gödel Machine](https://github.com/jennyzzt/dgm) | 开放式代码进化 |
| Live-SWE-agent、SICA、Gödel Agent | 极简工具涌现与自我重写；入口待核验 |
| Huxley-Gödel Machine、Red Queen Gödel Machine、Statistical Gödel Machine | 长期进化、评测与统计治理；入口待核验 |
| Continual Harness、EvoX、ANCHOR | 持续进化、元进化与治理；准确项目身份待核验 |
| [Awesome Agent Harnesses](https://github.com/NeuraLiying/Awesome-Agent-Harnesses) | Harness 研究索引 |
| [Awesome RSI](https://github.com/Valen-Team/Awesome-RSI) | 递归自我改进索引 |
| [Awesome Recursive Self-Improving Agents](https://github.com/D2I-ai/awesome-recursive-self-improving-agents) | 自进化 Agent 研究索引 |


## 17. v0.7 — Self-Evolving Cognitive Runtime（自进化认知运行系统）

### 17.1 目标、边界与最小架构

从单次任务的资源编排扩展到持续感知、预测、行动、学习和反思。认知结构也是可进化资源，而不是固定的 Planner、World Model Agent、Critic 或 Dreaming Agent。所有认知活动仍由同一种 Agent 执行；模型自行决定何时使用何种认知能力。Kernel 只负责授权、状态、证据、预算、调度、隔离与恢复。下述接口是建议协议，可通过现有 capability discovery、invoke、资源演化和事件接口实现，不要求为每个概念新增 syscall。

```text
Environment → authorized observations → attention/context projection
                      ↓                          ↓
           world / self / goal / memory state → Universal Agent
                      ↑                          ↓
             evidence + prediction error ← actions / experiments
                                                 ↓
                         capability selection / delegation / verification
                                                 ↓
                           trusted kernel + budget + audit + sandbox
```

目标是提高可测量的综合认知能力，而非复制人脑或宣称意识、人格体验、AGI。底层模型的推理缺陷、环境不可观测性、错误反馈和分布外任务仍然可能导致失败。

### 17.2 认知状态与接口草案

以下记录由版本化资源库保存，身份、项目、权限、时间与证据引用由内核校验。置信度是估计值而非事实；没有校准样本时使用 unknown。观察、推断、预测和验证结果不得混为一谈。

```ts
interface CognitiveRecord {
  id: string; projectId: string; version: number;
  kind: 'observation' | 'belief' | 'prediction' | 'hypothesis' | 'self' | 'social';
  content: Json; evidenceRefs: string[];
  observedAt?: string; validFrom: string; validUntil?: string;
  confidence?: number; calibrationRef?: string;
  supersedes?: string; scope: string;
}
interface CognitiveGoal {
  id: string; parentId: string | null; rootAuthorizationId: string;
  objective: string; acceptanceCriteria: string[];
  budgetMicroUSD: MicroUSD; deadlineAt: string;
  status: 'proposed' | 'active' | 'paused' | 'completed' | 'retired';
  version: number;
}
interface ExperimentSpec {
  hypothesisId: string; intervention: Json; comparator: Json;
  metrics: string[]; evaluationProtocolRef: string;
  budgetMicroUSD: MicroUSD; deadlineAt: string;
  dataScope: string; stoppingRule: string;
}
```

| 能力接口（逻辑名称） | 输入与输出 | 可信边界 |
|---|---|---|
| observe | 授权来源、时间窗 → observation refs | 传感器、API、文件、事件来源与访问控制；数据可能不完整 |
| query_beliefs / propose_belief | 查询或候选信念、证据 → 版本化记录 | 模型不能伪造观察或独立评测 |
| predict / record_outcome | 预测、期限、指标 → 预测 ID；实际结果 → 误差 | 预测在结果揭晓前冻结；实际结果来源独立 |
| propose_goal / revise_goal | 父目标、验收、预算、期限 → 目标版本 | 子目标不可扩大根授权；资金承诺走账本 |
| run_experiment | ExperimentSpec → 产物与评测引用 | 沙盒、数据许可、预算、干预权限、停止条件 |
| select_context | 任务、资源引用、token 上限 → 投影 | 强制保留用户目标、约束、待处理状态；不允许删除审计历史 |
| query_self / update_self | 能力、限制、承诺与证据 → 版本 | 不允许改变可信身份、授权、账本或伪造表现 |
| schedule_consolidation | 授权后台任务、预算、事件条件 → 订阅或 Run | 不使用无限轮询；遵守截止时间、取消和总支出 |

### 17.3 世界模型与感知

世界模型是可查询、可修订的环境状态与假设集合，不必采用单一神经网络。MVP 使用结构化对象、状态、关系、时间与证据；后续可接入模拟器、知识图谱、预测模型。多模态感知通过授权能力适配器提供文本、图像、音频或环境事件；记录来源、采样时间、缺失值和可信度。模型自行决定关注、预测、模拟与行动；内核不自动把相关性升级为因果事实。

Playrill 示例：留存下降是观察，难度过高是候选解释；预测降低难度将改善留存，随后在授权环境中运行对照实验。只有独立结果支持时才更新信念，记录适用范围与反例。线上干预必须获得对应授权；默认只在离线 fixture 中验证。

### 17.4 元认知、注意力与快慢思考

Agent 可根据历史表现、失败模式、预测误差和独立测试判断是否继续、切换模型、委托、请求帮助或结束。记录预测成功率与实际结果，按任务类型和模型版本评估 Brier score、校准误差及样本量。不得把模型自报置信度当成可靠概率。低能力启动模型可能无法识别错误；保留完整目标、独立验证、升级预算和失败可恢复路径，延续初始模型不敏感性实验。

注意力是有限资源：Agent 自主选择目标、事件、记忆、Skills、工具、消息和环境信息的优先级；Context Store 提供按需加载、压缩、引用、版本及恢复。安全约束、用户原始目标和必要待办状态不可被剪枝。快速路径可使用缓存、程序、小模型和成熟 Skill；慢速路径可使用高级模型、模拟、多 Agent 和形式化验证。两者是可选择的策略，不是固定角色或强制路由。重复任务可以在验证后从慢速推理迁移到快速路径，监测分布变化与回退效果。

### 17.5 长期目标、好奇心与因果学习

用户授权的根目标可产生层级子目标、承诺、优先级与停止条件。Agent 自主提出、调整、暂停或淘汰子目标，但不能改变根目标、权限或突破预算。后台探索需有独立的授权额度、期限与取消入口；不因自我生成目标而持续消耗资源。探索收益可用预期信息价值减去试验、机会及维护成本估计，保留不确定性和探索失败记录。

因果学习采用假设、干预、对照、指标、停止规则与结果证据的协议。区分观察关联、随机试验、依赖识别假设的因果估计与反事实模拟。记录混杂因素、样本选择、估计区间及可迁移范围。Agent 可以自主设计实验；独立评测结果不可由被评测 Agent 修改。对于不可识别的因果关系，应保留未知而非编造结论。

### 17.6 离线巩固、持续自我与社会认知

在用户授权的后台预算和事件触发条件内，普通 Agent 可执行记忆去重、抽象、Skill/Tool 优化、反例搜索、预测复盘、训练数据提案及未来任务模拟。遵循 §15 的版本化剪枝、依赖保护和回归验证；不得通过后台任务绕过权限、删除用户保护记录或污染隐藏评测。巩固的经济成本计入总账，避免无限自我优化。

功能性 Self Model 保存身份引用、能力与局限、目标、知识索引、承诺、历史表现及关系。它独立于当前模型，可跨授权 Run 延续，但不能自行修改可信身份、权限或用户目标。社会模型保存其他 Agent 或服务的可验证能力、可靠性和协作历史；对人类偏好与意图仅保存必要且授权的信息，区分推测与事实，支持纠正和删除。不宣称具有主观体验或能够可靠读心。

### 17.7 神经符号能力与长期经济学

将符号计算、约束求解、形式化证明、因果工具、模拟器作为普通 Capability。模型提出假设、规则、程序或证明草案，确定性工具验证其适用范围与正确性。形式化验证只能保证给定规范和假设下的属性，不能保证规范本身正确。新规则、Skills 和工具仍走版本、权限、测试、发布及回滚协议。

长期目标可写为：

$$\max_\pi \mathbb E\left[\sum_{t=0}^{H}\delta^t(V_tS_tQ_t-C_t-\lambda T_t-\gamma K_t)\right]$$

H 为授权规划期限，δ 为未来价值折现系数。未来学习、探索和能力创造的收益须以独立 holdout 验证；所有实际支出、失败、验证、协调与后台维护成本均计入。K 仅计未被 C、T 覆盖的复杂度负担。不得为了代理指标牺牲用户要求的质量、安全或授权。长期价值是决策参考，不是突破当前预算的理由。

### 17.8 分阶段开发与验收

不扩大原 M0；以下为后续认知能力里程碑，优先级是建议，依赖已有内核验收通过。

| 阶段 | 能力 | 验收 |
|---|---|---|
| C0 / P0 | 元认知、注意力、预测记录 | 冻结预测与独立结果可配对；跨模型投影保持目标与权限；无证据置信度标 unknown |
| C1 / P1 | 世界状态、目标、快慢策略 | 观察与假设可区分；过时状态可修订；子目标无法越权；缓存失效能回退 |
| C2 / P1 | 因果实验、符号验证 | 合成已知因果环境能复现实验；错误假设与无效证明被独立拒绝 |
| C3 / P2 | 后台巩固、探索、持续自我 | 有界预算、可取消、重启恢复；跨任务经验保留；无授权不触发后台运行 |
| C4 / P3 | 社会认知、复杂环境及持续学习 | 协作预测可校准；授权与隐私测试通过；长期收益超过学习及维护成本才推广 |

Benchmark 在原 Playrill A–E、初始模型不敏感性与剪枝实验之外新增：固定模型池和预算下，比较无认知状态、结构化世界状态、元认知与完整认知能力；使用独立环境任务、时间变化与错误反馈测试预测准确率、校准、恢复、因果识别、跨任务迁移、成本和延迟。另做关闭探索、关闭巩固、关闭符号验证的消融。固定训练/验证/隐藏测试划分，计入全部后台费用；使用配对重复实验和置信区间。预先冻结质量非劣效界限与成本目标，禁止事后选择有利指标。没有实测证据时不得宣称达到人类认知水平。

### 17.9 新增研究参考（待核验）

以下是前述认知讨论中的阅读线索，不代表已验证兼容、许可或效果；引入前按 §13、§16 的规则固定版本并检查。

| 方向 | 参考 | 借鉴 |
|---|---|---|
| 认知架构 | [Soar](https://github.com/SoarGroup/Soar)、[ACT-R](http://act-r.psy.cmu.edu/)、[OpenCog](https://github.com/opencog)、[Hyperon](https://github.com/trueagi-io/hyperon-experimental)、[OpenNARS](https://github.com/opennars/opennars) | 目标、注意力、知识、有限资源推理 |
| 世界模型 | [DreamerV3](https://github.com/danijar/dreamerv3)、[MuZero 论文](https://arxiv.org/abs/1911.08265)、[I-JEPA](https://github.com/facebookresearch/ijepa) | 状态表示、预测与规划 |
| 探索与社会行为 | [Voyager](https://github.com/MineDojo/Voyager)、[Open-endedness](https://arxiv.org/abs/2406.04268)、[Generative Agents](https://github.com/joonspk-research/generative_agents) | 主动探索、技能、记忆与反思 |
| 因果推理 | [DoWhy](https://github.com/py-why/dowhy)、[EconML](https://github.com/py-why/EconML)、[CausalML](https://github.com/uber/causalml) | 因果识别、干预与异质性效应 |
| 神经符号 | [SymPy](https://github.com/sympy/sympy)、[Z3](https://github.com/Z3Prover/z3)、[Lean 4](https://github.com/leanprover/lean4)、[DSPy](https://github.com/stanfordnlp/dspy) | 符号计算、约束、证明与智能程序优化 |

本版新增设计尚未实现或实测，不增加强制依赖，不改变原 M0 范围和候选底座。长期路线可继续探索 Neuro-Symbolic Runtime、Continual Intelligence 和 Cognitive Operating System，但每一步以独立实验和安全验收为准。

## 18. v0.8 Developmental Intelligence Runtime（发展型智能运行系统）

### 18.1 研究目标与架构边界

系统不只调用已有智能，还应能在授权环境中通过经验获得新的可验证能力。概念、规则、理论、课程、模拟器、程序和模型版本均纳入 §15 的资源生命周期；所有认知决策仍由同一种 Agent 自主完成。不存在固定 Concept Agent、Teacher Agent 或 Theory Agent。内核只提供证据、状态、执行、隔离、资源约束和验证。以下能力是待验证的研究假设，不代表人类水平、意识或 AGI。

```text
Environment → Observation / Action / Feedback
                 ↕
Universal Agent → Evidence / Concept / Hypothesis / Rule / Theory
                 ↕
Developmental capabilities: abstraction, analogy, composition,
  simulation, experiments, curriculum, transfer, consolidation
                 ↕
Universal Capability Registry + Knowledge Dependency Graph
                 ↕
Trusted Kernel: authorization, budget, sandbox, journal, verification
```

认知结构可由 Agent 自主提出、组合、精简、替换；可信授权、账本、独立评测与用户目标不在可自修改范围内。上述箭头表示可能的信息流，不是固定工作流。

### 18.2 概念形成、抽象、类比与组合

从多个案例提取共享结构，同时记录反例、适用条件和不确定性。概念不是已证实事实；抽象不能丢失关键边界条件。允许不同抽象层级共存，合并或拆分须保留来源与版本。类比迁移应显式记录源域、目标域、结构对应关系和不适用条件，并在目标域独立验证，不能将源域成功率直接继承到目标域。

```ts
// v0.8 协议草案；沿用既有 Id、Json、Result 与授权体系。
type KnowledgeKind = "concept" | "hypothesis" | "rule" | "theory";
type KnowledgeVersion = {
  id: Id; version: number; projectId: Id; kind: KnowledgeKind;
  definition: string; domain: string; applicability: string[];
  evidenceRefs: Id[]; counterexampleRefs: Id[];
  dependencies: { id: Id; version: number }[];
  predictions: { condition: string; outcome: Json; metric: string }[];
  status: "draft" | "supported" | "contested" | "quarantined" | "retired";
  confidence?: { estimate: number; method: string; sampleSize: number };
};
type TransferProposal = {
  source: { id: Id; version: number }; targetDomain: string;
  mapping: { source: string; target: string }[];
  assumptions: string[]; counterexamples: string[]; evaluationSpecId: Id;
};
```

组合式知识应采用可引用的组件，而非无限增长的单体 Skill。例：从多个小游戏中抽象空间约束、资源转化、反馈控制等机制，再组合为新游戏；不能假设所有游戏具有相同机制。DreamCoder 式程序抽象是候选能力，不是固定实现要求。

### 18.3 科学发现与认知免疫

Agent 可自主选择经验→模式→概念→假设→规则→理论→可执行能力中的任意路径，也可跳过或回退。假设必须有可证伪预测；规则与理论应记录适用域、证据强度及竞争解释。实验预先记录干预、对照、指标、样本、停止条件和预算。观测相关性不得直接标为因果；模拟证据与现实证据分开。

依赖图以精确版本为节点，包含证据、概念、规则、Skill、Tool、Prompt、训练数据与模型产物。支持反向依赖查询。当证据撤销、反例出现或数据漂移时，Agent 可提出隔离和重新验证；可信策略对已确认撤销的关键证据执行阻断。依赖失效不等于所有下游结论为假：标记待验证，保留历史审计。禁止被隔离资源通过旧缓存、别名或复合工具重新进入执行路径。正在运行的任务在下一安全边界复验，涉及权限或安全的撤销立即阻止新操作。版本恢复不能恢复用户已要求删除的数据。

### 18.4 自主课程、想象与环境学习

课程是可版本化的资源，包含能力缺口、学习目标、练习生成规则、难度估计、预算、评价协议与停止条件。Agent 自主决定是否学习、选择教师模型或资料、生成练习、执行反馈并巩固；课程生成与最终隐藏测试必须隔离。对未见任务的迁移和延迟复测是学习证据，重复训练题得分不是。

模拟器以 Capability 注册，声明状态空间、行动、随机种子、可观测性、限制及现实校准范围。支持反事实、分支、对抗测试与未来情景，但模拟结果不得伪装成现实观察。记录预测分布、实际结果和偏差；超出校准域时降低信任或请求真实验证。具身环境先采用隔离数字环境（游戏、网格世界），物理设备控制需单独授权、动作约束和人工安全停机，不在 MVP 范围。

### 18.5 四类学习与无模型认知

| 学习方式 | 更新对象 | 验证与边界 |
|---|---|---|
| Context Learning | 当前上下文与临时规则 | 任务内验证，结束后不自动持久化 |
| Memory Learning | 经验、事实、证据 | 来源、有效期、ACL、纠错和删除 |
| Structural Learning | 概念、理论、Skills、程序、认知策略 | 版本、依赖、回归与隐藏测试 |
| Parametric Learning | Adapter、专用模型、权重 | 数据许可、训练预算、独立评测、模型注册与回滚 |

允许已验证的确定性程序、缓存或符号推理在无需 LLM 的情况下完成已知操作。Agent 可将高频推理编译为程序，或提出蒸馏/微调计划；不能自动将生成代码视为正确，也不能以模型自评作为训练成功的依据。无需 LLM 的执行路径仍经过同一授权、预算、日志和验证。不存在强制 L0→L4 路由规则。

### 18.6 常识、社会认知与价值边界

常识以可修订的默认规则、例外与环境条件表示，不能把模型先验当作已验证事实。社会认知使用授权范围内的可观察行为和任务记录，区分事实、推测、承诺与偏好；不推断敏感身份或操纵他人。合作、协商、教学和信任评估作为可选能力。隐私、同意、安全、用户明确授权与不可交易的承诺属于硬约束，不由经济目标抵消。系统不引入生存欲、自我保护或无限扩张目标。

### 18.7 能力接口与实现计划

优先复用既有 `discover_resources`、`propose_evolution`、`evaluate_evolution`、`apply_evolution`、`execute`、`record_evaluation` 和事件接口；下列为注册能力的建议操作名，并非新增不可变内核 syscall。各操作均按资源类型校验 schema、ACL、版本、预算和证据。

| 操作 | 输入与输出概要 |
|---|---|
| propose_knowledge | KnowledgeVersion 草稿 → 版本引用 |
| query_dependencies | 精确资源版本 → 授权范围内正反向依赖 |
| challenge_knowledge | 版本、反例、证据 → 争议/隔离提案 |
| propose_transfer | TransferProposal → 待验证迁移资源 |
| design_experiment | 假设、对照、指标、预算 → 实验规格 |
| simulate | 模拟器版本、状态、动作、种子 → 标注模拟来源的轨迹 |
| propose_curriculum | 能力缺口、预算、评测引用 → 课程草稿 |
| propose_training | 数据集授权引用、训练方案、预算 → 训练提案 |

建议在原 M0–M3 完成后增加 D1（概念与证据依赖）、D2（跨域迁移与科学实验）、D3（自主课程与模拟校准）、D4（经授权的模型适应与具身实验）。不新增强制依赖。训练发布和物理行动独立审批；任何阶段均可停止并保留此前可用版本。

### 18.8 发展型智能 Benchmark

固定模型版本、模型池、工具、任务预算与训练/验证/隐藏测试划分，首先验证不更新模型权重的结构学习。使用程序合成、新规则网格任务、游戏机制迁移和合成因果环境；公开任务生成器与指标，但隔离正式隐藏实例。对照组：固定能力库；仅记忆；记忆+Skill；完整概念/组合/迁移；另设关闭认知免疫、课程或模拟的消融。参数学习单列实验，计入训练成本。

指标：未见规则成功率、少样本学习曲线、跨域迁移增益与负迁移率、反例发现率、预测校准、证据失效传播覆盖率、旧任务遗忘率、每次成功交付成本、总训练与后台成本、延迟。按任务配对重复并报告置信区间。预先冻结非劣效界限、最低质量与经济目标；避免训练测试泄漏。安全、授权、预算及删除测试必须全部通过。通过固定模型下的泛化实验只支持特定能力获得的结论，不证明人类级通用智能。

### 18.9 新增研究与 GitHub 参考

以下是本轮及上一轮讨论的阅读线索，尚未重新核验仓库状态、许可证、源码或效果。按 §13 固定版本审查后才决定复用。

| 项目 | 参考价值 |
|---|---|
| [Open-Sable](https://github.com/IdeoaLabs/Open-Sable) | 多种认知能力与状态组织 |
| [AGI Cognitive Runtime](https://github.com/valledemena/agi-cognitive-runtime) | 模型无关认知、知识迁移 |
| [Orrin](https://github.com/ric-massey/orrin_v3) | 符号认知与 LLM 分离 |
| [Prometheus](https://github.com/sergioavilax/prometheus) | 持续运行与离线巩固 |
| [PandoraBOX](https://github.com/Celluomel/PandoraBOX) | 全局认知工作空间 |
| [Cognee](https://github.com/topoteretes/cognee) | 知识图谱与记忆检索 |
| [Cogito](https://github.com/tonttd505/cogito-architecture) | 记忆免疫设计线索 |
| [Syn](https://github.com/mrderekrogers/syn-cognitive-architecture) | 持续认知与消息总线设计线索 |
| [DreamCoder](https://github.com/ellisk42/ec) | 程序抽象与组合式知识 |
| [ARC-AGI-2](https://github.com/arcprize/ARC-AGI-2) | 新规则学习与抽象泛化评测 |
| [OpenSpiel](https://github.com/google-deepmind/open_spiel) | 博弈与多智能体学习 |
| [Avalanche](https://github.com/ContinualAI/avalanche) | 持续学习与遗忘评测 |
| [PySR](https://github.com/MilesCranmer/PySR) | 符号回归与规律发现 |
| [MuJoCo](https://github.com/google-deepmind/mujoco) | 物理模拟与具身环境 |

§17.9 已列出的 Voyager、DreamerV3、Hyperon、Lean 4、DoWhy 等继续作为交叉参考。v0.8 不改变原有底座候选和极简 M0；新增内容为研究与实现规格，尚未实测。


## 19. v0.9 — Open-Ended Intelligence Runtime（开放式智能运行系统）

### 19.1 目标与边界

在 §18 发展型认知之上，让系统在授权期限内自主发现学习机会、构建学习环境、维护多样化认知分支，并将已验证的昂贵推理转化为低成本能力。开放式指学习内容与组织方式不预先枚举，不意味着无限预算、永久运行或自行扩大目标。仍只有一种 Agent、一个通用执行循环；种群、教师、学生、实验者、评审者均为普通 Agent 的临时角色。Kernel 只执行可信约束与原语。M0 不增加新依赖。

### 19.2 Population Intelligence（种群智能）

- 每个分支持有独立的上下文、工作区、资源版本、目标和子账户。通过现有 spawn、checkpoint、fork、共享产物实现，不引入固定种群管理 Agent。
- Agent 自主选择探索策略、分支数量、模型和预算；可提出变异、交叉组合、迁移、淘汰与恢复。每个变更保留父版本、证据、成本及适用条件。
- 分支间只共享显式授权且经过验证的资源版本；失败与反例也可作为证据共享。不能合并权限、凭据或重复拨款。所有分支成本计入同一 Run 或授权学习预算。
- 选择不只看平均分数，还考虑质量、成本、延迟、风险、任务覆盖与互补性。保留低频但关键能力，防止过早收敛；多样性指标是观测信息而非固定路由规则。
- 分支回滚不撤销已产生费用或外部副作用。淘汰时使用既有取消、对账和依赖检查流程。

### 19.3 Autonomous Environment Generation（自主环境生成）

Agent 可提出并创建沙盒任务、模拟器、课程、规则游戏和验证程序，以研究能力缺口。环境须有版本、种子、动作与观察协议、资源限制、可复现结果及适用范围。环境生成与评测信任分离：生成者可编写公开训练测试，但不得修改独立隐藏评测、评分口径或真实结果。外部数据须有授权；生成环境不得自行联网或产生真实外部副作用。

Playrill 可作为首个实验环境：自动生成不同规则的小游戏，测量规划、资源管理、规则归纳与迁移；另以独立人类反馈检验游戏可玩性。模拟玩家行为不能代替真实用户留存。记录模拟与真实观测的偏差、校准误差和失效条件。训练环境与测试环境按规则族、生成种子及来源隔离，避免仅记忆题目。

### 19.4 Cognitive Distillation（认知蒸馏）

将高成本推理轨迹、经验证的概念与实验结果转化为更便宜的可复用能力。候选形态包括精简提示词、Skill、符号规则、确定性程序、缓存、专用模型或 Adapter。此过程不是强制流水线；Agent 自主选择是否蒸馏、目标表示及何时停止。不得要求模型暴露私有思维链；使用可授权的任务输入、可见解释、工具记录、产物和独立反馈。

每个蒸馏产物必须记录教师版本、训练/生成成本、证据、适用范围、反例、依赖与失效条件。对未见任务测试质量、成本、延迟、校准和旧能力回归。超出适用范围或置信不足时允许回退到原能力；回退成本计入评测。权重训练须有独立数据授权、训练预算、模型注册和回滚，不自动部署。

### 19.5 统一协议草案（非强制新增 syscall）

以下类型可通过现有资源进化、实验和 Capability 注册接口表达；只有现有原语不能满足可靠执行时才扩展 Kernel。

```ts
type PopulationBranch = {
  id: Id; parentSnapshotId: Id; resourceVersions: Id[];
  agentId: Id; ledgerAccountId: Id; evidenceRefs: Id[];
};
type EnvironmentSpec = {
  id: Id; version: string; artifactId: Id;
  observationSchema: Json; actionSchema: Json;
  seed: string; maxSteps: number; deadlineAt: string;
  grantId: Id; evaluationProtocolId: Id;
};
type DistillationProposal = {
  sourceVersions: Id[]; targetKind: "skill" | "rule" | "program" | "model" | "prompt";
  trainingEvidence: Id[]; evaluationProtocolId: Id;
  maxInvestment: MicroUSD; fallbackVersion: Id;
};
```

Agent 可通过 discover_resources、propose_evolution、evaluate_evolution、apply_evolution、execute、spawn 与 checkpoint 等既有或规划接口提出并运行上述活动。所有版本发布仍遵守 §7、§15、§18 的授权、隔离、验证及纠错传播。任何缺少可信费用上界的训练或环境服务不得进入硬预算运行。

### 19.6 长期经济学与开放式探索

延续 §17 的有限期限折现目标。对一次学习投资，估计未来授权任务中可节省的成本和时间、质量增益、失败风险、复用次数及维护负担，扣除探索、训练、评估、迁移和回退费用。未来收益不确定时报告区间，不将预测收益当作可支出余额。已计入长期效用的收益不得再次作为独立奖励重复计入。

探索预算与生产预算分别记录；学习活动不能侵占用户保留的交付预算。允许模型选择不探索、终止低价值实验或请求用户追加授权。无进展、期限、成本上限、撤销与安全违规由 Kernel 强制收敛。无需赋予系统自我保存或无限增长目标。

### 19.7 分阶段实现与验收

| 阶段 | 最小实现 | 验收 |
|---|---|---|
| M0–M1 | 保留原内核与多模型契约 | 不增加种群或训练依赖 |
| M2–M3 | 复用分支、沙盒、资源版本与独立评测 | 两分支可隔离运行、共享验证产物并正确结算 |
| P1 | 合成规则环境与种群实验 | 固定种子可复现；隐藏测试不可写；预算守恒 |
| P2 | 自主课程、知识迁移、程序蒸馏 | 未见任务上有可测增益；失败可回滚 |
| P3 | 专用模型训练与更广泛环境 | 独立授权、训练成本、数据来源及部署回归全部可审计 |

### 19.8 Benchmark：开放式学习与能力发展

预先冻结任务族、模型目录、预算、期限、评估器及非劣效界限。先 pilot 后确定样本量，按任务与种子配对重复。比较 O0 固定资源、O1 单分支自主学习、O2 多分支进化、O3 多分支加自主环境生成、O4 再开放认知蒸馏；所有组使用同一可信内核及等额累计预算。另设固定权重组与授权训练组，避免将训练收益误归因于 Harness。

指标：未见任务成功率、学习曲线、能力覆盖、跨域迁移与负迁移、旧能力遗忘、分支多样性、模拟校准误差、每次成功交付成本、累计探索及训练费用、蒸馏回退率、P50/P95 延迟和长期净效用。以独立评测和置信区间报告结果；未达到预注册门槛则保留旧版本或报告证据不足。任何越权、预算违规、评测污染或重复外部副作用均阻止发布。不得将单一游戏或基准提升解释为人类级通用智能。

### 19.9 技术参考与复用策略

统一参考列表见 §16.1–16.12；本轮新增重点为 AutoSkill、ASPIRE、Voyager、ACuRL、SimSkill、ShinkaEvolve、OpenEvolve、AI Scientist 各版本、DGM、DreamCoder、AutoSim 及两项研究合集。全部是研究线索，不代表已验证兼容性。优先复用最小可验证机制，不直接拼装多个完整框架。v0.9 为设计草案，尚未运行代码或复现实验；v1.0 Cognitive Operating System 的设计基线见 §20；实现仍为研究目标。


## 20. v1.0 — Cognitive Operating System（认知操作系统）

### 20.1 架构基线与不变量

统一 Agent、统一执行循环、可替换模型、通用能力资源与最小可信 Kernel 保持不变。认知结构、学习策略、组织拓扑、进化方法均为可演化的上层资源，而非固定角色或强制工作流。v1.0 是设计基线；后续变更以 ADR、实验结果和版本化协议管理。不得将设计目标描述为已实现能力。

逻辑层次：Environment ↔ Universal Agent ↔ Cognitive State / Evolvable Capabilities ↔ Intelligence Economics ↔ Capability Runtime ↔ Trusted Kernel。层次表示责任边界，不要求每次执行依次经过各层。

### 20.2 Environment-Agent Co-Evolution

Agent 可提出环境变体、任务生成器和课程，环境难度与能力发展相互反馈。环境必须有版本、种子、状态快照、资源上界、可执行动作契约与可验证结果。生成环境先隔离运行，禁止访问生产凭据、真实用户数据或隐藏评测。环境作者不能单方面修改独立验收器。迁移到真实环境须验证分布偏移、模拟校准、权限及回退策略。对不可解、重复、奖励漏洞或无学习价值环境允许归档；保留多样性及稀有关键挑战。

### 20.3 Quality-Diversity 与认知遗传

允许普通 Agent 自主选择种群搜索、MAP-Elites、随机搜索或单分支学习；不强制进化算法。行为描述符可包括成本、延迟、领域覆盖、失败模式、策略差异，需版本化并验证其信息价值。每个生态位保留有证据支持的候选；归档不等于永久删除。控制种群规模、总预算及重复分支。

认知遗传是显式版本引用的知识、规则、Skills、工具、策略和世界模型的继承、组合与变异。禁止继承或扩大父 Agent 的权限、凭据、预算、用户身份或未经授权的数据。所有继承资源遵守 §15 的依赖、撤销、删除和纠错传播；跨租户默认禁止。新分支独立评估，不能把父分支成功率当作自身证据。

### 20.4 Learning Market（学习资源市场）

学习资源市场是能力发现与报价的逻辑抽象，不要求真实货币市场或固定教师角色。Agent 可比较模型、程序、人工反馈、环境、数据集、验证器与训练服务的授权范围、费用上界、能力证据、可用性、质量及不确定性。教师、学生、验证者均为普通 Agent 或外部能力。训练、生成练习、执行和验证可以由不同资源完成。人类参与需明确同意、报酬和数据用途；禁止自行购买未授权服务。独立评估权限与训练权限隔离，避免串谋及自我评分。

### 20.5 Surprise-Driven Learning

在行动前记录带时间、版本及条件的预测分布；行动后记录独立观测与来源。连续量可用标准化残差，分类预测可用 Brier score 或对数损失。预测误差、校准漂移及重复失败可作为学习候选信号，不自动触发无限探索。区分观测噪声、环境变化、模型错误及数据污染；根据预期信息价值、可验证性和授权预算决定是否实验。保留原预测，禁止事后改写以制造准确性。

### 20.6 协议草案（上层类型，不新增必需 Kernel syscall）

```typescript
type EnvironmentVariant = { parentVersion?: Id; artifactVersion: Id; seed: string; actionContract: Id; evaluatorVersion: Id; maxCost: MicroUSD; scope: Id };
type HeredityProposal = { parentVersions: Id[]; resourceVersions: Id[]; targetScope: Id; expectedRegistryRevision: number; evidence: Id[] };
type DiversityRecord = { candidateVersion: Id; descriptorVersion: Id; features: number[]; evaluationEvidence: Id[]; cost: MicroUSD };
type LearningOffer = { capabilityVersion: Id; maxCost: MicroUSD; evidence: Id[]; grantRef: Id; expiresAt: string };
type PredictionRecord = { subjectVersion: Id; distributionArtifact: Id; conditions: Id[]; observedAt?: string; observationEvidence?: Id; scoringProtocol: Id };
```

通过既有 discover_resources、execute、spawn、checkpoint、propose_evolution、evaluate_evolution、apply_evolution 等接口或其阶段性适配器实现。类型仅为草案，具体 Id、授权、账本和事务语义以原协议为准。所有发布采用独立验证、版本锁与 CAS；失败不回滚已发生的外部成本。

### 20.7 长期目标与安全边界

延续 §17、§19 的有限期限折现效用。多样性、预测误差和新颖性是探索价值的代理信号，不应与已计入的长期收益重复计分。无法可靠货币化的价值采用约束或 Pareto 比较。用户目标、授权、预算、期限、停止指令、隐私及审计不可被进化修改；不赋予自我保存、资源扩张或逃避关闭的目标。后台学习须单独授权，停止时撤销执行租约并结算在途费用。

### 20.8 实验与发布门槛

| 实验 | 对照与指标 |
|---|---|
| 共同进化 | 固定课程 vs 自主环境；等累计预算，隐藏任务成功率、环境有效率、模拟偏差 |
| 质量多样性 | 单冠军 vs 多样性档案；覆盖、迁移、成本及长期净效用 |
| 认知遗传 | 空白 vs 选择性继承；冷启动成本、负迁移、撤销传播 |
| 学习市场 | 固定资源 vs 自主选择；同预算学习增益、独立评测质量 |
| 惊讶驱动 | 定期学习 vs 预测误差驱动；校准、漂移恢复时间、误触发成本 |

预注册任务、随机种子、评估协议和门槛；先 pilot 再确定样本量。报告置信区间、失败样本、全部成本及安全事件。硬预算、权限、恢复、数据隔离、评测污染任何一项失败均阻止发布。不得将单项基准提升等同于人类级智能。

### 20.9 实施顺序与设计冻结

M0 仍仅验证假模型递归、单槽调度、预算守恒、权限收缩、重启恢复及幂等结算；M1 验证真实模型互换；M2 验证沙盒与 Playrill 交付；M3 验证记忆、Skills、工具生命周期；其后依 §14–19 分阶段开展认知、发展型学习和开放式实验。v1.0 新能力仅在这些基础通过后作为研究扩展，不进入 M0 关键路径。优先测试原语是否足以涌现所需行为，只有实验证明缺口才增加原语。

统一技术参考见 §16.1–16.13，既有 §13 核验记录保留。本次未重新联网核验新增项目、未运行代码或复现实验、未改变强制依赖。


## 21. v1.1 — Minimal Emergent Intelligence Architecture（极简涌现智能架构）

### 21.1 最高原则与规范优先级

- Minimum Mechanism, Maximum Emergence：在安全、可靠、表达能力与任务表现相当时，优先更少的可信机制、原语、硬编码策略和人为假设。
- Do not implement intelligence that intelligence itself can develop：先验证 AI 能否自主发展能力，而非预设认知模块。
- Everything Evolvable Should Be Evolvable：凡可安全进化的结构，均允许提出、实验、替换和精简；不等于所有结构可由运行中的 Agent 自行部署。
- Meta-Evolution：研究方法、学习方法、架构搜索与进化策略本身也可成为可进化资源。

本节对 §14–20 的非安全性实现建议具有解释优先权。原有高级认知能力全部归为研究目标、评测方向或候选实现；类型示例不要求实现为独立类、服务或 syscall。原有安全、权限、预算、审计、恢复和 M0 验收要求不得因此降级。出现冲突时先遵守可信不变量，再通过 ADR 与独立验收解决。设计版本不代表软件发布或 AGI。

### 21.2 三层责任边界

| 层 | 责任 | 进化权限 |
|---|---|---|
| L0 Trusted Kernel | 授权、账本、隔离、调度、状态一致性、审计、恢复、停止、评测完整性 | AI 可研究、编写和测试候选；生产可信边界变更需独立授权，不得自批准 |
| L1 Universal Primitives / Runtime | 通用资源调用、Agent 生命周期、状态、通信、能力发布、实验接口 | AI 可提出新增、合并、删除、替换，隔离测试；部署遵守授权、兼容性及独立验证 |
| L2 Emergent Cognition | 认知、知识、Skills、Tools、组织、学习、研究及进化策略 | 在既有授权内自主创造、组合、部署、归档和淘汰 |

分类依据是实际权限与影响，而非代码所在目录；任何可改变 L0 语义的 L1/L2 变更按 L0 管理。保持一种 Agent、一个逻辑执行循环；教师、研究者、评审者等均为临时角色，不是固定 Agent 类型。

### 21.3 最小候选能力集合（不是固定接口数量）

Reason（模型调用）、Act（执行程序与环境动作）、Spawn（同类 Agent）、State（持久状态）、Communicate（通信）、Discover（资源发现）、Publish（能力注册）、Observe（反馈）、Fork（隔离实验）、Verify（独立验证接口）、Govern（可信约束）。这些是语义能力，不是新增十一条 syscall；优先映射现有协议。Govern 的强制执行不由模型决定。M0 仍按 §11，仅实现证明原始不变量所需的子集。

AI 可以研究将 read_memory/write_memory/create_skill/create_tool 等上层接口统一为 read/write/query/publish/invoke 等更通用抽象，也可提出拆分。接口数量下降不是充分证据：不得将复杂度隐藏到提示词、适配器或不透明代码中，不得牺牲可观测性、可恢复性或授权粒度。

### 21.4 Emergence First：AI 自主研发

人类提供初始任务、目标、预算、权限、停止条件和可信评测边界。AI 在授权内自主观察失败、提出假设、搜索论文与开源实现、核查许可证、设计候选、编写代码、创建隔离分支、设计对照实验、分析结果、选择和剪枝。该描述是可能的研究循环，不是固定工作流；研究策略本身也可以进化。

| 实验观察 | AI 可自主提出或执行的处理 |
|---|---|
| 能稳定涌现 | 不增加专门模块；保存证据 |
| 能实现但成本高 | 抽象为 Skill、程序、规则或专用模型，验证净收益 |
| 能实现但不稳定 | 研究反馈、校准、验证及更优策略 |
| 未能实现 | 排查模型、预算、任务、反馈、工具与原语缺口；不能直接断言原语不足 |
| 确认原语缺口 | 提出最小候选变更并与不改原语的替代方案比较 |
| 涉及可信边界 | 隔离研究，独立授权后才可生产生效 |

AI 可自主设计评测，但不能同时控制最终隐藏评测、评分规则和发布批准。独立验证可使用确定性测试、外部反馈、隔离评测服务或受独立权限约束的普通 Agent；不要求固定 Critic。验证器的独立性不能仅靠不同模型名称保证。

### 21.5 架构进化与元进化协议（候选上层记录）

```typescript
type ArchitectureProposal = {
  baseVersion: Id; candidateArtifact: Id; affectedResources: Id[];
  claimedLayer: 'L0' | 'L1' | 'L2'; hypothesis: string;
  alternatives: Id[]; evidence: Id[]; evaluationProtocol: Id;
  expectedRegistryRevision: number; migrationPlan: Id; rollbackPlan: Id;
};
```

复用 §15 版本化资源、propose/evaluate/apply_evolution 与现有 checkpoint/fork 机制；不新增必需 syscall。可信发布方独立判定影响层级，模型自报层级无授权效力。候选必须在无生产凭据、无隐藏评测访问、受预算限制的隔离环境中运行。依赖锁定、权限差异、迁移测试、审计、版本 CAS 与回退均须可验证；回退不撤销外部副作用或已发生费用。L0 发布须由独立可信授权方明确批准；L1 可按预授权发布政策执行，但不得改变 L0 语义。研究者不能自行扩大权限、修改账本、关闭审计、绕过停止或自批准发布。评测变更使用独立版本与批准，旧结果保留，不得追溯改分。

进化方法、搜索策略、评测提案、接口设计与 Runtime 候选均可作为版本化资源；元进化不意味着无限递归，所有分支受共享预算、期限、并发和停止约束。无需固定 Architecture Agent 或 Evolution Manager。

### 21.6 架构经济学与复杂度

沿用有限期限折现目标 E[Σ δ^t(V_t S_t Q_t − C_t − λT_t − γK_t)]。K 仅计未在 C/T 等项计入的残余复杂度；不能重复计算维护费用。观测维度包括可信代码规模、接口语义数量、固定策略数、依赖维护负担、耦合、迁移成本、资源冗余、故障恢复难度。行数和接口数仅为代理指标，不单独作为优化目标。无可靠权重时报告 Pareto 前沿；安全与授权是硬约束而非可交易成本。

比较架构须计入研究、失败实验、验证、迁移、维护与回退成本。优先可逆归档，保留稀有关键能力与历史证据。不得为减少代码量牺牲独立评测、可靠性或安全。

### 21.7 实验设计与发布门槛

| 组别 | 策略 |
|---|---|
| E0 | 固定最小原语与固定上层策略 |
| E1 | 固定原语，AI 自主发展 L2 |
| E2 | E1 + AI 自主提出并实验 L1 变更 |
| E3 | E2 + 自主优化研究与进化方法 |
| E4（后期） | E3 + 隔离 L0 候选研究；生产发布独立批准 |

同模型池、任务分布、授权、累计预算和期限；分别报告学习与部署成本、隐藏任务成功率、质量、延迟、跨域泛化、旧能力保留、人工干预次数、复杂度、失败与安全事件。增加不同启动模型、不同随机种子和未见任务；预注册评测版本与门槛，先 pilot 再定样本量。对每项高级能力记录未验证、观察到、独立复现、跨域验证等证据状态；区分模型已有能力与系统学习所得能力。禁止将无证据的能力标为涌现。任何硬预算、授权、隔离、审计、恢复或评测完整性失败阻止发布。

### 21.8 开发顺序与技术参考

M0/M1/M2/M3 沿用 §11、§20.9。先实现最小可信基线，再让 AI 在授权的研发环境中自主研究其能力缺口；不因 v1.1 增加 M0 功能。§14–20 的认知与开放式学习是可选择的研究方向，不是必须逐项开发的 backlog。只有证据表明更小机制不足时才考虑扩展原语。

§16.1–16.13 的完整技术索引及 §13 历史核验记录原样保留。AI 可自主补充、比较、淘汰参考资料；引入依赖前核验准确仓库、版本、许可证、供应链风险、兼容性及独立测试。参考列表不构成技术选型承诺。本次仅更新设计文档，未重新联网核验参考、未实现或测试代码。

**最终研究假设：** 在可信约束下，AI 能否以越来越少的人为预设，持续发展能力、认知、架构以及发展智能的方法。该假设可能受模型、资源、反馈及原语表达能力限制；不保证无限自我改进、人类级智能或意识。


## 22. v1.2 — Self-Bootstrapping Intelligence（自举智能）

### 22.1 研究纲领与规范边界

Minimum Mechanism. Maximum Emergence. Recursive Development. 人类提供初始模型、可信机制、目标、授权、预算与独立验收条件；AI 自主研究如何生产更有效的智能。自举是利用已有系统研发后继系统，并检验后继系统研发能力是否改善，而非仅提升单次任务分数。保持一种 Agent、一个执行循环；Bootstrap、教师、研究者、评测者均为临时任务语义，不是固定 Agent 类型。§21 的 L0/L1/L2 发布边界优先；本章不增加必需 syscall、依赖或 M0 功能。

### 22.2 七个自举维度（研究目标）

| 维度 | 候选研究问题 |
|---|---|
| Capability | 能否自主创造、组合和精简可执行能力？ |
| Knowledge | 能否形成、验证和迁移新概念与理论？ |
| Cognitive | 能否自主发展更有效的认知结构？ |
| Organizational | 能否发现更经济的组织与委托方式？ |
| Architectural | 能否发现最小充分原语及更简单的 Runtime？ |
| Learning | 能否改进学习、实验、研究和进化方法？ |
| Economic | 能否改善智能生产与分配效率，同时保持用户目标？ |

这些维度允许重叠、合并、拆分或被更好的抽象替代；不要求逐项实现。AI 可以自主搜索 GitHub、论文、比较许可证、运行隔离实验，并提出复用或自研方案。

### 22.3 代际自举与可追溯性

G0 为可复现的初始系统快照；G(n+1) 为由 G(n) 或多个已授权分支研发并通过独立验收的候选后继。代际不是 Agent 身份、权限或模型版本；同一代可包含多个模型和认知分支。候选可失败、归档、回退或合并；不强制单一线性谱系，也不强制每轮产生新版本。继承知识不继承权限或额外预算。代际研究可复用 §15 的资源版本、§19 的分支和 §21 的架构提案机制。以下仅为候选元数据，而非新接口要求：

```ts
interface BootstrapGeneration {
  id: Id;
  parents: Id[];
  snapshot: Id; // immutable code, resource and configuration manifest
  modelPoolVersion: Id;
  researchTrace: Id;
  evaluationProtocol: Id;
  evaluationEvidence: Id[];
  costLedgerRef: Id;
  authorizationRef: Id;
  rollbackSnapshot: Id;
}
```

记录实际模型版本、随机种子、数据来源、依赖、评测版本、失败实验及人工干预。候选隔离运行，无生产凭据和隐藏测试答案。发布由独立可信机制执行；L0 变更须独立明确批准，L1 按授权政策，L2 按现有资源权限。禁止候选修改自身验收结果、扩大权限、重置账本或规避停止。代际预算共享且有硬上限、期限、并发限制与可取消性；失败成本不得通过回滚抹除。

### 22.4 自举增益与经济学

候选指标 R_n = 独立验证的新能力增益 / 完整研发资源成本；增益须在预注册任务分布上测量，并扣除旧能力退化，成本包含失败尝试、协调、验证、迁移和人工干预。若 R_n > 0 且分母稳定，可报告 B_n = R_(n+1)/R_n；否则报告绝对差及不确定性，不强行计算比值。质量、成本、时间、复杂度、人工依赖和安全分别报告；无可靠价值权重时使用 Pareto 比较。沿用有限期限折现目标，不重复计算成本。连续 B_n > 1 不证明无限增长，也不保证人类级智能。

### 22.5 自举实验与验收

| 组别 | 实验策略 |
|---|---|
| B0 | 固定初始系统，不跨代学习 |
| B1 | 固定架构，仅继承已验证能力 |
| B2 | B1 + 自主研发后继 Runtime 候选 |
| B3 | B2 + 自主优化研发与进化方法 |
| B4（后期） | B3 + 隔离研究可信内核候选，独立授权发布 |

相同模型池、初始资源、任务分布、累计预算、期限与权限；单独报告固定模型权重实验与允许训练实验。采用未见任务、跨领域迁移、不同启动模型和重复随机种子；评测方隔离隐藏测试，预注册门槛与统计方法，报告置信区间及失败案例。检验后继系统在新研发任务上是否比父代更有效，而非只复用父代已知答案。消融继承、架构变更和元进化的贡献；测量能力增长、旧能力保留、研发效率、人工干预、复杂度和安全。任何可信不变量失败阻止发布。没有显著净收益时保留基线或归档候选；停止条件包括预算、期限、用户取消及无可证实收益。不得为追求代际数量而发布。

### 22.6 实施与技术参考

先完成原 §11 M0，再按 M1/M2 验证多模型与真实任务；随后研究固定原语上的能力自举，再研究架构及元进化。不要预先实现自举管理器。§16 的索引是研究入口，不是依赖清单。新增 §16.14 参考见下；本次未重新联网核验或运行项目。

**最终假设：** 一个最小可信系统能否利用自身智能持续研发更有效的智能系统，并降低人工设计与维护负担。该假设必须接受独立实验的证伪；不宣称已实现 AGI、意识或无限递归改进。


## 23. v1.3 — Seed-Agnostic Intelligence Evolution

### 23.1 研究目标与规范优先级

从任意**可行种子**出发，在相同授权资源和独立反馈下自主发展至预定能力区域。不同种子可以保留不同架构；不要求代码、权重或认知结构收敛。初始复杂度不是准入条件；只有在能力、安全、可靠性相当时才优先更简单的方案。§21–22 的自主研发和元进化原则继续有效。既有参考架构可作为一个种子，而不是所有候选的强制模板。可信约束由候选之外的执行环境强制实施，不因种子不同而改变。

### 23.2 状态、可行性与目标

令 X=(M,H,P,K,S,T,O,L)，分别为模型、Harness、原语、知识、Skills、Tools、组织、学习与进化策略。X(t+1)=E_t(X(t), observations, resources)，E_t 也可作为候选进化资源。种子必须能通过受控接口产生行动、获得反馈、使用至少一种授权智能资源并遵守外部可信边界；最低能力阈值是待研究变量，不以最终成功反向定义可行性。预先登记种子集合、排除理由及失败样本。

目标 A* 是预注册的多维能力区域：任务质量、未见任务泛化、研发生产率、可靠性、安全门槛；可另设成本和延迟约束。不可用单一综合分数掩盖安全失败或关键能力退化。定义首次独立通过全部门槛的时间 tau；重复评测确认稳定性，记录首次通过及确认成本。给定预算 B、期限 H、种子 x，估计 p_x=Pr(tau<=H 且 C_tau<=B | X0=x)。研究目标是在预先指定的可行种子集合上使最差种子成功概率达到 1-epsilon，并报告置信区间。有限样本只能支持所测种子与资源条件，不证明任意种子必然可达。

### 23.3 Intelligence Attractor Hypothesis

不同可行种子可能在自主进化后进入相近能力区域。这里的吸引子是操作性研究类比，不声称数学动力系统存在稳定吸引子；目标达成、持续稳定、初始差距缩小分别检验。允许多吸引区域、停滞、负迁移、不可达和资源不足。记录失败而非排除。区分借用强模型的即时能力与持久学习：固定模型池、冻结后继快照、跨任务复测，并设置无学习对照；可增加限制高级模型访问的消融。

### 23.4 经济目标

比较达到目标的成功概率、累计成本、时间、人工干预、复杂度及后续研发生产率。先满足安全和成功概率门槛，再比较成本/时间的 Pareto 前沿；不得只最小化成功样本的成本。预算耗尽或超时作为右删失，报告失败开支、预算内达标率、限制期限内的平均达标时间及成本分布；不能把失败当作零成本。初始资源同时报告边际运行成本和可归属的预训练外准备/集成/技能构建成本，无法估计的沉没成本单列，不伪造。模型、工具、评测、失败、协调及维护均计账，避免重复计算复杂度。

### 23.5 多种子 MVSE

| 种子 | 候选起点 |
|---|---|
| A | Shell + 低成本模型 |
| B | Pi + 高能力模型 |
| C | Sagent + 多模型 |
| D | 现有复杂 Agent 框架 |
| E | 已有 Skills/Tools 的系统 |
| F | 随机组合但通过预注册可行性检查的系统 |
| G | GoalKernel 自主研发的系统 |

以上不是强制集成清单。pilot 先选择两个可获得且明显不同的种子；同一外部权限、预算、期限、模型池、任务分布及独立评测，固定版本和随机种子，重复实验。初始资源差异是处理变量，单列准备成本；进一步用同模型不同 Harness、同 Harness 不同模型的交叉消融识别因素。每个种子内比较 §22.5 的固定基线与自主进化组，分别报告任务增益及 G0/G1 在等额研发预算下产生后继的生产率。正式测试锁定候选，隐藏集隔离并限制反馈；不得事后调整目标或删去失败。记录目标达标率、差距随预算变化、成本/时间到目标、旧能力保持、架构复杂度、Bootstrap Gain 及安全事件。预注册实际等效界值与统计方法；未发现差异不等于证明等效。

### 23.6 Minimum Viable Intelligence

AI 自主研究最低初始模型能力、原语表达力、资源、反馈和环境条件；可提出删除、合并或替换接口的隔离实验。任何候选均不得自行扩大权限、改写独立验收或发布可信内核。先在假模型和离线环境验证可信闭环，再在授权真实预算内比较种子。新增研究不扩大 M0；未通过安全门槛的种子不得进入真实环境。研究失败时报告边界与下一项最小实验，不承诺无限增长。

### 23.7 交付与判定

交付种子清单、版本哈希、初始资源账、预注册协议、独立评测证据、全量运行日志、候选快照、统计报告及失败分析。单种子成功仅支持单次自举；多种子成功支持限定条件下的可达性；只有重复实验和预注册等效检验支持初始条件鲁棒性。未达标仍是有效研究结果。历史技术参考全部保留，不是强制依赖。


## 24. v1.4 — Domain-Grounded Self-Bootstrapping Intelligence

### 24.1 目标与范围

以真实小游戏开发作为智能进化实验。不是只交付更多游戏，而是使后继系统在未见游戏任务上持续提高质量、创意、多样性、可玩性、速度和经济效率，并提高研发下一代游戏生产系统的能力。领域结果不能证明通用智能或必然收敛。保留所有历史研究目标，不将其变成固定模块。

### 24.2 高效率种子优先

先检查 Playrill 实际仓库、已有游戏、构建规范、测试和可用模型；历史讨论约104款，实际数量与授权以盘点为准。已有生产流程作为冻结 G0 基线；候选包括 Pi + 现有游戏库 + Playwright、现有 Coding Agent、Funplay 或其他经自主研究发现的组合。优先复用而非重写。小规模同任务、同资源比较，记录准备成本、失败、兼容性、许可证、版本、维护与迁移负担，选择符合可信门槛且实测最具经济价值的种子；无证据不得宣称最高效。多种子可达性研究后置。M0 安全语义必须满足，但允许外部适配与复用实现。

### 24.3 真实反馈与自主进化

授权读取既有游戏代码、构建日志、失败记录、试玩反馈及脱敏用户数据；保留来源和版本，禁止将隐藏评测混入学习数据。AI 自主决定是否抽象组件、模板、机制组合、关卡生成、游戏 DSL、引擎、Skills、模型路由、并行策略或其他方法；这些不是强制模块。可自主提出、实现、测试、归档或淘汰候选生产体系。真实用户发布、数据访问、付费调用及可信边界修改须按授权控制；不得用生产用户作为未经授权的实验对象。

### 24.4 独立验收

预注册任务、预算、期限、质量门槛、评测权重、重复次数和统计方法。建议首轮10–20个任务，覆盖合成、策略、解压、益智、动作，另保留未见任务；数量可按授权资源调整并记录。按机制家族划分训练/验证/隐藏集，防止近重复泄漏。冻结评测器及基线。自动检查启动、触屏、竖屏适配、核心玩法、重开、异常、性能及现有 Playrill 集成契约；独立盲评可玩性、视觉、创意、完成度；真实留存仅在有授权且样本可比时报告。自动测试通过不等于好玩。记录失败、重复游戏、超时、人工干预；不得通过降低质量门槛提升产量。

### 24.5 经济指标

P = sum(Q_i * S_i) / C_total，其中 S_i 为独立合格判定，Q_i 为预注册归一化质量，失败贡献为零。C_total 包含模型、工具、算力、素材、测试、失败重试、学习、架构研发及准备成本；共享投入单列并报告摊销假设，不重复计费。报告每款合格游戏成本、墙钟时间、吞吐、首次成功率、质量分布、多样性、人工干预、实际用户反馈（若可用）。零合格时成本/合格款记未定义并报告失败；质量与成本分别报告，不能只给综合分。比较同预算和同质量门槛，报告不确定性及累计成本，区分边际成本与全成本。

### 24.6 自举实验与验收门槛

先盘点并复验可信控制，离线模拟；冻结 G0，建立生产基线；允许 G0 自主研发 G1；用同预算未见任务对照 G0/G1；再让两者在等研发预算下分别研发后继系统，独立比较后继净增益与研发生产率（§22）。固定生产基线与自主进化组分离，保留失败和随机种子。至少一次可重复的任务生产率改善且质量、安全、可靠性不退化，才称领域生产改进；只有后继研发生产率有独立可重复证据才称自举改善。未达标如实报告，不自动追加预算。第一轮可先做生产改善，不要求同时证明完整自举。所有真实支出默认未授权。

### 24.7 技术参考（统一索引 §16 的增补）

| 项目 | 研究用途 | 核验状态 |
|---|---|---|
| [Pi](https://github.com/badlogic/pi-mono) | 多模型 Harness 候选 | 沿用历史索引，版本待锁定 |
| [Game Forge](https://github.com/npmiaman/game-forge) | 游戏模板与共享组件 | 待核验 |
| [Funplay](https://github.com/FunplayAI/Funplay) | 游戏工作台、引擎与浏览器工具 | 2026-12-11 README 核查，未运行 |
| [Funplay Skill](https://github.com/FunplayAI/funplay-skill) | 游戏与素材技能 | 2026-12-11 README 核查，未运行 |
| [Develop Web Game](https://github.com/trailofbits/skills-curated/tree/main/plugins/openai-develop-web-game) | 浏览器游戏开发技能 | 待核验 |
| [Playwright](https://github.com/microsoft/playwright) | 浏览器交互与测试 | 候选，待版本与兼容性核验 |
| [DreamUp](https://github.com/karinje/dreamup) | 自动试玩及视觉评估 | 待核验 |
| [AutoSkill](https://github.com/ECNU-ICALK/AutoSkill) | 经验转技能与精简 | 沿用历史索引 |
| [Meta-Harness](https://github.com/stanford-iris-lab/meta-harness) | Harness 优化 | 沿用历史索引 |
| [DGM](https://github.com/jennyzzt/dgm) | 候选代码进化 | 沿用历史索引 |
| [HyperAgents](https://github.com/facebookresearch/HyperAgents) | 元进化 | 沿用历史索引 |
| [HGM](https://github.com/metauto-ai/HGM) | 研发潜力评估 | 沿用历史索引 |

所有参考是可选研究入口，不是依赖清单。接手 AI 必须核验实际 commit、许可证、依赖安全与运行结果。Funplay 两项仅核查公开 README，其他本轮未重新核验。未访问 Playrill 实际代码，未进行性能比较。


## 25. v1.5 — Goal-Driven Intelligence Evolution

### 25.1 目标作为外部契约

概念入口 `evolve(seed, goal, resources, constraints)`，并非强制新增 syscall 或固定执行流程。种子、模型、架构和学习策略可由 AI 自主选择；用户定义根本目标、授权、预算及不可交易约束。Goal 可以跨领域替换，但新领域的能力不假定自动迁移。旧目标的证据和能力可在授权范围内复用。

目标分为用户授权的根本目标、可由 AI 提议的量化目标，以及 AI 自主管理的子目标。子目标不得扩大权限、预算、期限或改变根本目标；可自主创建、合并、排序、暂停、淘汰。目标类型可组合：

| 类型 | 语义 |
|---|---|
| Reach | 达到独立验收阈值后结束 |
| Maintain | 在授权期限内维持阈值 |
| Optimize | 在有限预算内改善目标指标 |
| Evolve | 持续发展领域能力 |
| Bootstrap | 提高研发后继系统的生产率 |

持续目标也必须有有限授权期限、预算和停止条件，不隐含无限运行或自动续费。

### 25.2 候选数据契约（非强制接口）

```typescript
interface GoalContract {
  id: string;
  revision: number;
  objective: string;
  modes: ('reach'|'maintain'|'optimize'|'evolve'|'bootstrap')[];
  metrics: MetricSpec[]; // direction, unit, threshold, rubricVersion, evaluationRef
  authorizationRef: string; // immutable grant, budget, deadline, scope
  stopConditions: string[];
  parentGoalRef?: string;
}
```

MetricSpec 是候选语义类型，具体存储与接口由实现方决定。授权、评测版本、证据和状态必须可追溯；根目标及其验收条件的变更需要独立授权，采用版本检查，旧结果不得静默套用新标准。AI 可提出新评测方法，但不能自行改变正式验收。目标状态可为 draft、active、paused、completed、stopped、expired、blocked；暂停阻止新工作并安全处理在途调用，恢复前重新检查剩余预算和授权；停止不撤销已发生外部成本。重启不得重复派发或结算。并发子目标共享可信账本，不能重复分配预算。状态语义可复用已有 run/state/event 原语，无需固定 Goal Manager。

### 25.3 Playrill 初始目标（候选，非授权）

根目标：持续提高高质量移动小游戏研发能力、经济效率及研发下一代生产系统的能力。建议 Evolve + Bootstrap，先建立基准再校准阈值。

| 指标 | 候选目标 |
|---|---|
| 独立游戏质量 | ≥85/100，冻结评分规则 |
| 每款合格游戏完整成本 | ≤$1 |
| 每小时合格游戏产量 | ≥10，报告并发与墙钟时间 |
| 验收通过率 | ≥95%，分母包含失败任务 |
| 人工干预率 | ≤5%，按任务统计并记录干预次数 |
| 实验预算 | 建议 $100，未授权，默认不产生新增真实开支 |

**短期目标（2026-12-11）：** 用更高的效率和更低的成本，开发出好玩、游戏性高的小游戏。画面和声音都重要。所以质量评测从 quality-v0（功能 F、画面 V、可玩性 P）扩展为 quality-v1，增加两项：

- **声音 S**：自动检测有没有音效、触发时机对不对、能不能静音、切后台是否停止，另外检查有没有爆音；
- **游戏性 G**：用机器人试玩。会玩的策略是否明显胜过乱点、难度是否逐关上升、有没有一招通关的漏洞、每分钟有多少有效决策。

人工试玩用来校准这两项指标。已预注册的 G0 对 G1 对照仍然按 v0 评分，不中途改标准；v1 从下一轮对照开始使用。

已实现（2026-12-11，按所有者选的方案 B）：
- **自动检测**：`benchmark/minigames/harness/feel.mjs`。
  - 声音 S：记录 Web Audio 和媒体的每一次发声。
  - 游戏性 G：乱点、连点同一按钮、按顺序点三种机器人，各按逐关的参考解法试玩。
- **模型评审 J**：`benchmark/minigames/judge-feel.mjs`。Sonnet 看截图和测量值，从画面、反馈、声音、好玩四方面打分，并给出最该改的一点。
- **综合分**：Q1 = 0.20F + 0.10P + 0.20G + 0.15S + 0.15V + 0.20J，权重是草案。
- **建造方要求**：`tasks/COMMON-feel-v1.txt`。
- **开关**：设 `GOALKERNEL_RUBRIC=v1` 即启用。
- **自检**：
  - 同一款游戏无声版 S=0、有声版 S=100；
  - "连点三下就过关"的对照游戏 G=0；
  - 模型评审给无声版 31 分、有声版 56 分；
  - 每款游戏多约 35 秒，模型评审约 $0.05（订阅折算）。

下一步（方案 C）：G2 产出第一批游戏后，请所有者试玩 10 款并给好玩、画面、声音各打 1–5 分，用来校准 J 的评分和各项权重。

上述数字仅为待校准假设，不代表承诺或实际性能。质量、创意、多样性、安全、可靠性与未见任务泛化不能因成本优化而降低。完整成本包括失败、测试、学习、架构研发及模型调用；分别报告生产成本和累计研发成本。保留 §24 的独立评测与自举生产率指标。目标冲突时使用用户授权的优先级或 Pareto 比较，不擅自改变权重。未达到目标时如实报告差距、资源消耗和阻塞，不自动扩大预算。

### 25.4 验收与实现边界

先复用现有目标、状态、账本及执行循环；仅当实验显示缺口时提出新原语。测试：目标创建与版本冲突；未授权根目标修改被拒；子目标预算不可超额；暂停、恢复、停止及重启幂等；Reach 达标后停止；持续目标到期停止；独立评测失败不得标记达标；目标变更保留历史证据；同一运行环境切换授权目标不要求重写架构。Playrill 先用离线或已授权资源建立基准，再开展未见任务对照和后继研发生产率实验。记录实际结果与失败，不宣称已实现智能收敛。v1.5 不增加强制依赖，历史技术索引继续有效。

## 26. 控制台与递归内核联邦（2026-12-11 增补）

来源：2026-12-11 提出的产品方向和随后的决定。详细设计见 `docs/design/console-and-kernel-federation.md`。

### 26.1 目标

用户打开一个图形界面就能用。这个界面用树状图展示所有 agent 的关系、每个 agent 在做什么，以及子 agent 完成后如何合并回父 agent。用户不用选模型，也不用写 skill，系统越用越好用。不同项目使用不同的 GoalKernel，它们之间的联系和隔离由更高一级的 GoalKernel 自动管理。用户可以在任意层级加一个 GoalKernel 做任务，它会自动和上级、平级、下级建立关系。最上面是一个总内核，各级内核可以递归地管理自己的子内核。

### 26.2 原语：内核就是 agent

一个 GoalKernel 节点等于一个 agent 加一条隔离边界：它有自己的 store、工作区、凭据范围和预算账户。父内核看子内核和父 agent 看子 agent 用的是同一个接口：

- **授予**：预算、期限、工具和模型白名单、数据范围、目标契约（§25）；
- **上报**：状态、花费、进度、产出摘要、事件汇总；
- **控制**：暂停、恢复、停止，以及走签名修订的目标修改。

不新增固定的"联邦管理器"。挂载、发现和协作都通过现有的 spawn、mailbox、grant 和账本完成。现在研发运行里 `bench.dev` 启动构建内核，就是这种关系的第一个实例。

### 26.3 层级与协作（已决定）

- 机器、用户、团队都可以有自己的内核，并且互相协作。默认结构是：团队（可选）→ 用户 → 机器 → 项目 → 运行 → agent / 子内核。
- 跨机器的授予和上报用 Ed25519 签名认证，放在后续阶段。
- 上下级之间通过授予和上报交互。平级不直连，需要共享时由共同上级中转并显式授权。理由是平级直连会绕过分层的预算和权限约束。

### 26.4 共享策略（已决定）

每个内核自己决定共享什么。默认只共享经过独立评测验证的 skill 和系统版本，比如 git 谱系中晋级过的版本。数据、凭据和工作区默认不跨项目共享。向上提升或向下分发能力，都要经过共同上级的评测。"越用越好用"必须由独立评测证明，不能靠 agent 自评。

### 26.5 控制台

- 先做本地网页（已决定）：只监听 127.0.0.1，只读，不读取封存目录。所有操作都走内核接口，网页不直接写库。
- 内容包括：agent 和内核树、节点状态、模型和 effort、当前工具、token 和花费、交付和合并关系、对话详情、git 谱系视图。
- C0 已实现，在 `src/console/`。

### 26.6 外部执行器：Conductor

Conductor 的定位是人用的入口和外部执行器，而不是内核。三级集成如下：

- **I1 观察**：把已有的工作区和会话作为外部节点显示出来；
- **I2 执行器**：作为可选工具调用其他 harness，交付的 diff 由父节点评审；
- **I3 宿主**：根内核和控制台跑在 Conductor 里面。

约束：

- 调用通道需要实测；
- 外部会话的用量要么回报，要么标为"未计量"；
- Conductor 工作区在宿主机上运行，所以只做可信任务，未经验证的候选代码仍然只在验证过的容器里运行；
- 用户自己开的会话只观察，不操作。

### 26.7 分阶段与验收

见 §11 的 C0–C4 一行。C1 之后的工作排在 G1/G2 隐藏集结论之后。C2 是关键：子内核的账本必须能并入父内核的层级账本，而且暂停、停止和重启时不重复结算，测试要求与 M0 相同。

## 27. 任务提议、目标下发与逐级询问（2026-12-11 增补）

来源：2026-12-11。这一节定义的是接口和要测量的指标，不规定固定流程。怎么估算、怎么拆分任务，由系统自己学习和进化。

### 27.1 拿到任务：给出备选方案

内核收到任务后，先给出 2–4 个备选方案让用户选。每个方案至少包括：

- 做法摘要；
- 预计墙钟时间（中位数和偏慢情况）；
- 预计成本：现金和订阅折算分开列，给出区间；
- 完成度：覆盖了哪些要求，哪些不做；
- 预期效果：例如预计合格率、质量分、游戏性和声音得分；
- 风险；
- 需要的权限和预算；
- 置信度和依据：基于多少条历史实测，例如 `models.json` 的实测速度、存档里每款游戏的成本和构建时间。

没有历史数据时必须注明"无依据的估计"。

### 27.2 用户选定后：自动下发目标

用户选中的方案变成 §25 的目标契约草案，用户签署后生效。内核把它拆成子目标，给每个子 agent 或子内核授予预算、期限、范围和验收标准。子节点在自己的授予范围内做同样的事：拆分、估算、选方案。整棵树都在时间、成本、完成度和效果之间权衡。

每个节点都记录"估算 vs 实际"。估算误差是公开指标，估算方法属于系统版本的一部分，可以在研发循环中进化，并记入 git 谱系。

### 27.3 不确定时：逐级询问

子节点遇到不确定的问题时，先向父节点提问。问题要附带选项、各选项的估算、推荐项、默认动作和截止时间。父节点能在自己的授权范围内、有足够把握时就直接回答，否则继续向上问。只有到了根节点仍不确定，才问用户。用户在控制台的"待你决定"栏统一看到这些问题，同类问题合并展示。

**必须问到用户的情况：**

- 超出已签署的预算、期限或范围；
- 修改验收标准或根目标；
- 不可逆或对外的动作：发布、push、付款、对外发消息；
- 关于用户偏好、但没有记录在案的问题。

**提问时不阻塞：**

- 等待期间，先做不依赖这个答案的工作；
- 默认动作是可逆的、在授予范围内，并且截止时间已到时，可以按默认动作继续，但必须记录下来，供用户事后推翻；
- 不可逆的动作永远不按默认值执行。

**答案沉淀：** 每个回答都存成一条带适用范围的决定，同样的问题不再重复问。要测量的指标有：

- 每个任务最终问到用户的问题数，应随使用逐渐下降；
- 自主决定被用户推翻的比例，不能上升；
- 估算误差。

**复用现有原语：** mailbox 的 send/wait、grant、目标契约和账本。新增的只是一种结构化的"提问"消息类型，以及控制台上的一个面板。

## 28. 外部任务市场（远期，2026-12-11 记录）

**方向：** 将来用 §27 的估算能力评估 Fiverr 这类平台上的任务，判断哪些能接、值得接，然后自动接单并完成。

**评估方式：** 期望收益 = 报价 − 预计完整成本 − 风险折扣，其中风险折扣考虑按验收标准完成的概率、返工和差评风险。一单值不值得接，要拿这个期望收益来判断。

**逐级开放：**

| 阶段 | 内容 | 门槛 |
|---|---|---|
| E0 只读评估 | 浏览公开需求、打分排序，不碰账号 | 先核实平台条款是否允许自动化，以及有没有官方 API 或 MCP。不爬违反条款的页面 |
| E1 人工把关 | 系统起草报价和交付物，用户逐单批准后再发出 | 估算的准确性在 E0 中验证过 |
| E2 有限自动 | 在每日单数、金额上限和客户类型白名单内自动接单和交付 | E1 有足够的履约记录，差评和返工率达标，用户签署授权 |

**约束：**

- 接单、报价、给客户发消息、交付都属于对外动作，需要用户授权；
- 遵守平台条款，包括 AI 生成内容的披露要求；
- 不冒充人工；
- 客户数据只在本单范围内使用，不进入跨项目共享；
- 收款和税务由用户处理；
- 质量不达标时不交付。

**前提：** §27 的估算在内部任务上被证明准确，且 C2 的授予和上报接口已经可用。


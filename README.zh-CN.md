<p align="center"><img src="docs/assets/gk-hero.png" alt="GoalKernel：你定签名目标，智能体干活并重新设计自己的系统，封存任务上的独立评测决定是否晋级" width="100%"></p>

**目标驱动的智能演化。** 给系统一个目标、一笔预算和一组权限。AI 智能体随后决定如何完成工作、如何组织自身、使用哪些模型，并重新设计完成这些工作的系统。一个小而可信的内核确保每一步都被允许、已计费、可以恢复，并经过独立检查。

[English](README.md) · [中文](README.zh-CN.md) · [设计规格 v1.5](DESIGN.md) · [进展](docs/STATUS.md)

![license](https://img.shields.io/badge/license-Apache--2.0-blue) ![node](https://img.shields.io/badge/node-%E2%89%A524-339933) ![deps](https://img.shields.io/badge/runtime%20deps-1-lightgrey) ![status](https://img.shields.io/badge/status-research%20preview-orange)

> **第一个领域：[Playrill](https://playrill.app/?utm_source=github&utm_medium=readme&utm_campaign=goalkernel) 的小游戏。**
> GoalKernel 由 Playrill 背后的团队构建。Playrill 是一个由短小、即点即玩的小游戏组成的信息流。更快、更便宜地做出好玩的小游戏，是 GoalKernel 的第一个可衡量目标。它构建的每一款游戏，在有人认定其好之前，都要先在封闭的浏览器沙箱中评分。[玩这些游戏 →](https://playrill.app/?utm_source=github&utm_medium=readme&utm_campaign=goalkernel)

---

## 目前结果（初步）

<p align="center"><img src="docs/assets/gk-results.png" alt="G0 基线对比 AI 设计的 G1：合格 0/14 对 7/8，平均质量 34 对 98，构建时间中位数 129 秒对 67 秒" width="100%"></p>

<details>
<summary><b>数字、前提和原始数据</b></summary>

这些结果来自 2026-12-11 在本仓库小游戏基准上的开发运行。每一行数据都在 [docs/results/2026-12-11-dev.jsonl](docs/results/2026-12-11-dev.jsonl)。

| 系统 | 设计者 | 开发集构建数 | 合格 | 平均 Q（范围） | 构建时间中位数（范围） | 每款游戏模型成本 |
|---|---|---|---|---|---|---|
| G0：一个本地开源模型（35B），一次写完游戏，不自测 | 人工基线 | 14（5 个任务 × 最多 3 个种子） | **0** | 34（9–80） | 129 秒（73 秒 – 17 分钟） | $0（本地） |
| **G1-clean**：Sonnet 低 effort，加自测修复循环，加通用检查清单 | **AI 自己的研发运行**，只看过 G0 及其结果 | 8（8 个任务 × 1 个种子） | **7** | **98**（93–100） | 67 秒（44 秒 – 6 分钟） | 约 $0.16（按标价折算） |

- G1 的设计（`benchmark/minigames/systems/g1-clean.json`）由 GoalKernel 的研发智能体做出，它手里只有 `bench.dev` 和 `bench.trace` 两个测量工具。不是人手写的。
- G0 和 G1 的模型和方法都不同，所以这张表看不出是哪个改动起的作用。因此隐藏集对比里还加了 `g0-sonnet`：方法和 G0 一样，模型换成 G1 用的模型。
- 从本公开仓库全新复现：`g1-clean` 用 2 次模型调用、47 秒做出 *Lantern Haul*，32/32 项检查全部通过，Q = 100，合格。这一行也在上面的文件里。
- **尚未证明：** 在封存隐藏集上的预注册对比（10 个任务 × 3 个种子，文件哈希已提交在 `benchmark/minigames/HIDDEN-MANIFEST.json`），以及 G1 → G2 的自举运行，都还在进行中。出结果后这里会更新为汇总数字。在此之前，上面的数字只是开发阶段的信号，不是结论。

</details>

## 快速开始

需要 Node ≥ 24。运行时只有一个依赖；TypeScript 直接在 Node 上运行，无需构建步骤。

```bash
git clone https://github.com/tianyurx/goalkernel && cd goalkernel
npm install
```

**1. 观看递归智能体树运行**（约 1 分钟，无需 Docker，无需 API 密钥，费用 $0）

```bash
npm run demo        # Root -> A -> B，使用确定性的 fixture 模型，并附分层账本和事件日志
npm run console     # http://127.0.0.1:7311/ ：智能体树、模型、token、工具调用、对话记录（每 5 秒刷新一次）
npm test            # 71 个单元测试、属性测试和集成测试
npm run test:recovery   # 在每个日志边界处发送 SIGKILL，然后恢复运行：余额相同，不会重复扣费
```

**2. 为目标签名，并由独立评估器裁决**（需要 Docker，费用 $0）

```bash
npm run bench:setup   # 拉取固定版本的 Playwright 镜像，然后验证隔离性：无网络、只读、非 root、无宿主机文件
npm run demo:goal     # 已签名的目标 -> 有缺陷的游戏使目标保持进行中 -> 参考游戏使目标完成
```

**3. 让 AI 构建真实游戏并为其打分**（需要 Docker，以及 Claude Code 登录 *或* `ANTHROPIC_API_KEY`；每款游戏约 $0.16 的模型用量）

```bash
# 使用 Claude Code 登录（订阅用量，上限按标价折算）：
GOALKERNEL_SUB_CAP_USD=2 npm run bench -- --system benchmark/minigames/systems/g1-clean.json \
  --tasks benchmark/minigames/tasks --only lantern-haul --seeds 1 --exp my-first-game

# 或使用 API 密钥（硬性现金上限；默认上限为 0，即拒绝所有付费调用）：
GOALKERNEL_PAID_CAP_USD=2 npm run bench -- --system benchmark/minigames/systems/g1-clean-api.json \
  --tasks benchmark/minigames/tasks --only lantern-haul --seeds 1 --exp my-first-game-api

npm run console      # 打开该实验：智能体树、游戏本身、逐项检查结果
```

要与基线对比，只需把 `g0-sonnet.json` 换进来：它使用同一模型，但没有自测循环。视觉评分（V，进而影响 Q）通过 Ollama 使用本地视觉模型。我们用的是 `qwen3.8:27b`，可以用 `GOALKERNEL_VISUAL_MODEL` 更换。如果没有它，功能检查和“合格”判定仍然有效，但 Q 会报告为 null，并且绝不会被推算补全。

## 工作原理

大多数智能体框架会固定架构（规划器、路由器、评审器），再让模型去填空。GoalKernel 则反其道而行之：

- **固定且可信（内核代码）：** 预算、权限、隔离、生命周期、持久化和评估。这些部分是确定性的、经过测试的，任何模型都无法更改。
- **自由且可演化（由 AI 决定）：** 使用哪个模型、以多大的 effort（推理力度）运行、是否委派以及委派给谁、提示词、技能、工具、智能体组织方式，以及演化方法本身。

### 核心原则

| 原则 | 实际含义 |
|---|---|
| **智能是一种资源，而不是身份** | 智能体的身份、目标、记忆、权限和预算都独立于运行它的模型。任何智能体都可以在任务中途调用 `list_models`、`set_model` 和 `set_effort` 来切换、升级或降级。不存在隐藏的路由器。 |
| **智能经济学** | 智能体能看到每个模型经过测量的能力、延迟和价格，并且在整个子树范围内优化成本和时间，而不是逐次调用来优化。一个便宜的模型若失败三次，其总成本反而高于一个强模型一次就成功的情况。 |
| **机制最少，涌现最多** | 内核只提供基础原语：目前有 14 个系统调用，记忆和技能相关的调用已写入规格，待后续实现。规划者、评审者、研究者等角色，以智能体彼此交付的目标的形式出现，而不是模块。 |
| **能力演化与剪枝** | 经验变成技能，技能变成工具。未使用或有害的能力会被合并、归档或删除。每次变更都可撤销，并经过回归测试。 |
| **自我自举（Self-bootstrapping）** | 构建游戏的系统也会设计它自己的继任者：G0 → G1 → G2。每一代都必须在同等资源下，于未见过的任务上击败其父代。 |
| **信任由代码保证，而非由文字承诺** | 消息、模型输出、网页、记忆和技能都可能夹带恶意指令。权限只能来自已签名的授权。候选代码永远不会在宿主机上运行。 |

## v1.5：目标驱动的智能演化

当前规格（[DESIGN.md §25](DESIGN.md)，中文）把整个系统视为一个函数：

```
evolve(seed, goal, resources, constraints)
```

- **种子（seed）：** 任何可行的起点：现成的编程智能体、一个模型、一套运行框架（harness），或一批早先的工作成果。极简是系统可以朝着优化的方向，而不是必须的起点。
- **目标（goal）：** 一份带版本、已签名的外部合约。它不是提示词，也不是模块。
- **资源与约束：** 分层预算、截止时间、模型和工具白名单，以及不可协商的安全规则。

**目标即合约。** 一份目标合约包含：目标本身、带阈值的指标和冻结的评分细则版本、停止条件，以及对一份不可变的已签名授权（Ed25519）的引用。目标类型可以组合，如下：

| 类型 | 结束条件 |
|---|---|
| Reach（达成） | 独立评估器确认达到阈值 |
| Maintain（维持） | 授权期结束，且期间始终保持阈值 |
| Optimize（优化） | 预算用于改进指标，直至耗尽 |
| Evolve（演化） | 截止时间到达，而领域能力仍在持续增长 |
| Bootstrap（自举） | 截止时间到达，而构建继任系统的效率仍在持续提升 |

内核对目标提供的保证（均有测试覆盖）：
- 只有所有者的密钥可以授权或修订根目标。每份授权只能使用一次，并绑定到合约哈希和修订版本。
- 子目标就是普通的子运行。它们不能扩大权限、预算或截止时间。
- 暂停会停止新的模型轮次，进行中的调用正常结算。恢复时会重新检查签名、撤销状态、截止时间和剩余预算。重启绝不会导致重复派发或重复计费。
- **只有针对当前修订版本、由评估器签名的评估结果，才能完成一个目标。** 未签名或过期的评估结果只作为不可信的证据保留，智能体对自身工作的看法永远不计入。

**“系统变得更好”如何衡量。** 开发任务是公开的。封闭的隐藏任务集由独立的智能体编写，开发中的智能体永远无法读取它。比较方案在任何隐藏任务运行之前就已**预先注册**（[docs/rd/preregistration-g0-g1-hidden.md](docs/rd/preregistration-g0-g1-hidden.md)）。只有当新一代在隐藏任务上的平均质量提升，且配对 bootstrap 得出的 95% 置信区间大于零，**并且**合格率不更低，**并且**每构建小时的合格游戏数不更低时，新一代才会被晋升。失败的实验会被保留并报告（[docs/failures/](docs/failures/)）。

## 与其他项目的对比

<p align="center"><img src="docs/assets/gk-compare-zh.png" alt="GenericAgent、Darwin Gödel Machine、HyperAgents、Meta-Harness 与 GoalKernel 的能力对比。GoalKernel 现在：极简初始架构、独立评测、统一智能经济学、签名目标契约、分层预算已实现并有测试；自主修改架构有初步证据；技能进化、元进化、种子无关性、领域持续进化、代际自举仍是设计目标。" width="100%"></p>

大多数自我改进智能体项目关注的是“智能体如何改变自己”。GoalKernel 补上的是外面那一圈：签名的目标、覆盖整棵智能体树的硬预算，以及智能体无法读取或影响的独立评测。对其他项目的标注是我们对其公开 README 和论文的阅读，不是源码级核验；如有错误，欢迎[提 issue](https://github.com/tianyurx/goalkernel/issues)。

## 内容概览

| 模块 | 位置 | 说明 |
|---|---|---|
| 内核循环：报价 → 预留 → 轮次 → 结算 → 提交 | `src/kernel/` | 只有一种智能体；递归深度与扇出上限；带执行槽位的公平调度器 |
| 14 个系统调用 | `src/kernel/dispatcher.ts` | `list_models set_model set_effort budget_status estimate_cost query_metrics spawn allocate send recv wait kill execute exit`。`remember recall forget create_skill load_skill` 已写入规格，目前一律返回 `UNSUPPORTED` |
| 分层账本 | `src/ledger/` | 以 microUSD 整数计，自叶节点向上结算，守恒由 SQLite 约束强制执行 |
| 权限 | `src/kernel/permissions.ts` | 授权只能收窄；策略取交集；审计事件 |
| 目标合约 | `src/goal/` | Ed25519 授权密钥、修订版本、暂停、恢复、停止与过期、由评估器签名的完成 |
| 沙箱 | `src/execution/`, `sandbox/` | Docker：无网络、根文件系统只读、丢弃全部 capabilities、非 root 运行、资源限制、硬性截止时间 |
| 模型网关 | `src/model/` | Anthropic API、Claude Code CLI、Ollama、确定性 fixture；宿主机范围的支出上限 |
| 控制台 C0 | `src/console/` | 只读的本地网页，仅限 127.0.0.1 |
| 小游戏基准测试 | `benchmark/minigames/` | 任务格式、浏览器测试框架、变异体（mutant）校准、质量评分细则（功能、视觉、可玩性、声音、游戏性）、研发运行器 |

## 路线图

<p align="center"><img src="docs/assets/gk-roadmap-zh.png" alt="路线图：v2 检验 AI 能否提高做小游戏的能力（现在：G1 在开发集上超过 G0，隐藏集评测进行中）；v3 检验能否研发更好的生产系统（首次 G2 尝试暂无提升）；v4 检验新系统研发后继是否更快。v5 到 v12 的方向只有在 v4 成立后才有意义。示意图展示三种可能路径：自举成功、常规 AI 辅助研发、自举停滞。" width="100%"></p>

近期工程计划：

- [x] M0 内核、分层账本、崩溃恢复 · M2 沙箱与工作区 · v1.5 目标合约
- [x] 已验证的浏览器沙箱 · 小游戏基准测试 · AI 设计的 G1
- [ ] 封闭隐藏集对比 G0 与 G1（进行中）→ G1 设计 G2（bootstrap 测试）
- [ ] 控制台 C1：实时更新、游戏预览、谱系图
- [ ] **内核联邦：** 内核*本身就是*一个智能体。机器、用户、团队和项目内核可以递归嵌套，并且只通过其父级共享已验证的能力（[设计](docs/design/console-and-kernel-federation.md)）
- [ ] 附估算的可选方案：每个任务提出 2–4 个方案，附时间、成本、完整度和预期效果。不确定的决策逐级上报，只在树顶才交给人类（[DESIGN §27](DESIGN.md)）
- [ ] 小游戏之外的更多领域

## 站在前人肩膀上

我们仔细研读了这些项目，并复用了它们的*思路*。没有导入任何代码，主要是因为内核的隔离和预算保证比研究代码通常需要的更严格。每个项目的笔记见 [docs/rd/related-work.md](docs/rd/related-work.md)。

- [Meta-Harness](https://github.com/stanford-iris-lab/meta-harness)：自动化的 harness 搜索，其中提议者读取早先候选方案的完整轨迹，而不只是它们的分数。
- [Darwin Gödel Machine](https://github.com/jennyzzt/dgm)：保存每个已评分变体的归档，父代从归档中选取。我们把自己的归档保存为 git 谱系，每个变体对应一次提交。
- [Huxley-Gödel Machine](https://github.com/metauto-ai/HGM)：根据变体的后代改进了多少来评判该变体，这与 G1 → G2 的 bootstrap 测试相对应。
- [ADAS / Meta Agent Search](https://github.com/ShengranHu/ADAS)：编写智能体的元智能体。
- [GenericAgent](https://github.com/lsdefine/GenericAgent)：原语少，从已解决的任务中保存技能，上下文小。
- [Pi](https://github.com/earendil-works/pi)：一个极简的智能体内核和模型适配器。
- [HyperAgents](https://github.com/facebookresearch/HyperAgents)：自指的智能体，连“如何改进自己”的方法也一起改进。
- 同样相关：[A-Evolve](https://github.com/A-EVO-Lab/a-evolve)（智能体进化基础设施）、[AutoSkill](https://github.com/ECNU-ICALK/AutoSkill)（从经验中生长技能）。
- 我们持续跟踪的论文清单：[Awesome-RSI](https://github.com/Valen-Team/Awesome-RSI)、[awesome-recursive-self-improving-agents](https://github.com/D2I-ai/awesome-recursive-self-improving-agents)。

设计规格中保留了一份更长的阅读索引，收录 100 多个仓库（DESIGN §13 和 §16），涵盖递归运行时、记忆与技能、harness 搜索、开放式学习和基础设施。

## 参与贡献

GoalKernel 目前是早期的研究预览版，非常欢迎贡献。以下是适合入手的方向：
- **新的基准任务。** 原创小游戏，包含需求简述、验证器、参考解法和变体（mutant）；见 [benchmark/minigames/AUTHORING.md](benchmark/minigames/AUTHORING.md)。每个任务都会自动校准：参考解法必须通过，每个变体都必须失败。
- **新领域。** 任何具备独立、自动评估器的任务类别。
- **模型网关**（OpenAI 兼容接口、Gemini、vLLM）、**控制台**视图，以及**联邦**原语。

请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。内核的不变式（账本、权限、沙箱、生命周期）每次改动都需要测试覆盖。安全问题见 [SECURITY.md](SECURITY.md)。

## 许可证

[Apache-2.0](LICENSE)。`benchmark/minigames/tasks` 中的小游戏任务是原创作品，以相同许可证发布。

// Compiled by vue-tsc, never imported by runtime code.
import type { WorkerRequest, WorkerReply } from "@/workers/optimizerProtocol"
import type { FrozenInventoryPlan } from "@runtime/drive-disc-import-transaction"
import type { cloneWorkerPayload } from "@/utils/optimizerPayload"
import type { useBuildStore } from "@/stores/build"
import type { calculateInCombatPanel } from "@core/calculator-core.js"
import type { BuildSnapshot, CalculationInput, DamageEvent, EffectRule } from "./calculation"

type Request<T extends WorkerRequest> = T
type Reply<T extends WorkerReply> = T
type Frozen<T extends FrozenInventoryPlan> = T
// @ts-expect-error a reply cannot be submitted as a request
type WrongDirection = Request<{ type: "complete"; runId: string; result: object }>
// @ts-expect-error replies must identify their run
type MissingRun = Reply<{ type: "progress"; job: object }>
// @ts-expect-error a new optimization must provide its calculation input
type MissingInput = Request<{ type: "start"; runId: string }>
// @ts-expect-error invalid calculation input
type BadCalculation = Request<{ type: "preview"; runId: string; input: Omit<CalculationInput, "agentId"> & { agentId: number } }>
// @ts-expect-error a raw preview is not a commit plan
type Unfrozen = Frozen<{ ownerId: string; preview: object }>
// Transport must not erase input types or promise to retain callbacks.
type Cloned = ReturnType<typeof cloneWorkerPayload<Omit<CalculationInput, "agentId"> & { agentId: number; notify: () => void }>>
// @ts-expect-error invalid agent IDs must still fail after cloning
type BadClonedInput = Request<{ type: "preview"; runId: string; input: Cloned }>
// @ts-expect-error function-valued fields are removed from plain objects
type RemovedCallback = Cloned["notify"]

type Build = ReturnType<typeof useBuildStore>
type Input = ReturnType<Build["buildInput"]>
type Result = ReturnType<typeof calculateInCombatPanel>
type Assert<T extends true> = T
type Typed<T> = 0 extends (1 & T) ? false : true
type LoadedCatalog = Awaited<ReturnType<typeof import("@runtime/catalog-loader.js").loadCatalog>>
type CheckedCatalog = Assert<Typed<LoadedCatalog["agents"][number]["specialty"]>>
type CheckedInput = Assert<Typed<Input["combatBuffs"]["teammateIds"]>>
type CheckedOutput = Assert<Typed<Result["damage"]["events"][number]["finalDamage"]>>
type SameInput = Assert<Input extends Parameters<typeof calculateInCombatPanel>[1] ? true : false>
type AcceptsInput = Request<{ type: "start"; runId: string; input: Input & { ownerId: string } }>
type AgentLevel<T extends BuildSnapshot["agentLevel"]> = T
type Rule<T extends EffectRule> = T
type Kind<T extends DamageEvent["kind"]> = T
type Events<T extends CalculationInput["damage"]["events"]> = T
type Ranking<T extends import("@/workers/optimizerProtocol").WorkerResultRow> = T
// @ts-expect-error 排名得分不能是已格式化的文本
type InvalidScore = Ranking<{ rank: number; score: string; driveDiscs: [] }>
// @ts-expect-error 仅有角色 ID 无法构成完整的优化输入
type IncompleteInput = Request<{ type: "start"; runId: string; input: { agentId: string } }>
// @ts-expect-error 存档中的等级必须是数值
type InvalidLevel = AgentLevel<"60">
// @ts-expect-error 生效特性不接受元素名
type InvalidRule = Rule<{ requirement: { team: { specialty: "ice"; minimum: 1 } } }>
// @ts-expect-error 技能组是配置引用，进入计算前需要展开
type Unexpanded = Kind<"skillGroup">
// @ts-expect-error 计算事件的次数不能是字符串
type InvalidEvent = Events<[{ id: "x"; kind: "direct"; count: "1" }]>
// @ts-expect-error 优化请求的队友 ID 只能是字符串
type InvalidSlots = Request<{ type: "start"; runId: string; input: Omit<Input, "combatBuffs"> & { combatBuffs: Omit<Input["combatBuffs"], "teammateIds"> & { teammateIds: number[] } } }>
// @ts-expect-error 发送给 Worker 的优先级必须是列表
type InvalidPriorities = Request<{ type: "preview"; runId: string; input: Input & { settings: { optimizationPriorities: string } } }>

// Compiled by vue-tsc, never imported by runtime code.
import type { WorkerRequest, WorkerReply } from "@/workers/optimizerProtocol"
import type { FrozenInventoryPlan } from "@runtime/drive-disc-import-transaction"
import type { cloneWorkerPayload } from "@/utils/optimizerPayload"

type Request<T extends WorkerRequest> = T
type Reply<T extends WorkerReply> = T
type Frozen<T extends FrozenInventoryPlan> = T
// @ts-expect-error a reply cannot be submitted as a request
type WrongDirection = Request<{ type: "complete"; runId: string; result: object }>
// @ts-expect-error replies must identify their run
type MissingRun = Reply<{ type: "progress"; job: object }>
// @ts-expect-error invalid calculation input
type BadCalculation = Request<{ type: "preview"; runId: string; input: { agentId: number } }>
// @ts-expect-error a raw preview is not a commit plan
type Unfrozen = Frozen<{ ownerId: string; preview: object }>
// Transport must not erase input types or promise to retain callbacks.
type Cloned = ReturnType<typeof cloneWorkerPayload<{ agentId: number; notify: () => void }>>
// @ts-expect-error invalid agent IDs must still fail after cloning
type BadClonedInput = Request<{ type: "preview"; runId: string; input: Cloned }>
// @ts-expect-error function-valued fields are removed from plain objects
type RemovedCallback = Cloned["notify"]

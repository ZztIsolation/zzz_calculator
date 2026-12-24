import { expect, it } from "vitest"
import { ref } from "vue"
import { importSelection, previewSelection } from "./importSelection"
import { captureOwnerChoices } from "./game-import-coordination"

it("rechecks the frozen selection and binding against the latest generation", () => {
  let generation = 1
  const selectedIds = ref(["a", "b"])
  const binding = ref({ uid: "old" })
  const state = importSelection({
    loadedUid: ref("new"), uid: ref("new"), loadedOwnerId: ref("owner"), ownerId: ref("owner"),
    loadedIsRebind: ref(true), rebindMode: ref(true), loadedPreviousUid: ref("old"),
    binding, selectedIds, accountStore: { currentOwnerId: "owner" }, generation: () => generation,
  })
  const frozen = previewSelection(state.frozenImportContext([{ agentId: "a" }, { agentId: "b" }]))
  const plan = { uid: "new", kind: "enka-rebind", ownerId: "owner", previousUid: "old" }
  expect(state.planMatchesSnapshot(plan, frozen)).toBe(true)
  selectedIds.value = ["a"]
  expect(state.planMatchesSnapshot(plan, frozen)).toBe(false)
  selectedIds.value = ["a", "b"]
  binding.value.uid = "other"
  expect(state.selectionMatchesSnapshot(frozen)).toBe(false)
  binding.value.uid = "old"
  generation++
  expect(state.selectionMatchesSnapshot(frozen)).toBe(false)
})

it("keeps the frozen capture target separate from the next selection", () => {
  const owners = [{ id: "a", label: "same" }, { id: "b", label: "same" }]
  const choices = captureOwnerChoices(owners, "a", "b", "deleted", "old label")
  expect(choices).toMatchObject({
    configId: "b", willSwitch: true, previewId: "deleted", previewLabel: "old label", previewExists: false,
  })
  expect(choices.options.map(option => option.value)).toEqual(["a", "b"])
})

<script setup lang="ts">
import { computed, ref } from "vue"
import CustomFourPieceTriggerModal from "./CustomFourPieceTriggerModal.vue"
import CustomPanelAnalysisCard from "./CustomPanelAnalysisCard.vue"
import CustomPanelInputCard from "./CustomPanelInputCard.vue"
import { useCustomPanelStore } from "@/stores/custom-panel"

const props = defineProps<{
  catalog: any
  meta: any
  selectedAgent: any
  driveDiscSets: readonly any[]
  canImportFromEquipped: boolean
  luminescenceParametersValid: boolean
}>()

const emit = defineEmits<{
  importEquipped: []
}>()

const customPanelStore = useCustomPanelStore()
const showFourPieceTriggerModal = ref(false)

const selectedFourPieceSet = computed(() => (props.driveDiscSets ?? [])
  .find((set: any) => set.id === customPanelStore.fourPieceSetId) ?? null)

function handleOpenFourPieceModal() {
  customPanelStore.setEditing(true)
  showFourPieceTriggerModal.value = true
}

function handleModalVisibilityChange(visible: boolean) {
  showFourPieceTriggerModal.value = visible
  if (!visible) {
    customPanelStore.setEditing(false)
  }
}

function handleSaveFourPieceRuntime(runtimeInputs: Record<string, any>) {
  customPanelStore.updateFourPieceRuntimeInputs(runtimeInputs)
  customPanelStore.setEditing(false)
}
</script>

<template>
  <div class="custom-panel-center-stack" data-testid="custom-panel-workbench-column">
    <CustomPanelInputCard
      :catalog="catalog"
      :meta="meta"
      :selected-agent="selectedAgent"
      :drive-disc-sets="driveDiscSets"
      :can-import-from-equipped="canImportFromEquipped"
      @open-four-piece-trigger="handleOpenFourPieceModal"
      @import-equipped="emit('importEquipped')"
    />

    <CustomPanelAnalysisCard
      :meta="meta"
      :luminescence-parameters-valid="luminescenceParametersValid"
    />

    <CustomFourPieceTriggerModal
      v-if="showFourPieceTriggerModal"
      :show="showFourPieceTriggerModal"
      :drive-disc-set="selectedFourPieceSet"
      :runtime-inputs="customPanelStore.fourPieceRuntimeInputs"
      @update:show="handleModalVisibilityChange"
      @save="handleSaveFourPieceRuntime"
    />
  </div>
</template>

<style scoped>
.custom-panel-center-stack {
  display: flex;
  flex-direction: column;
  gap: calc(10px + 0.25 * var(--wb-breath, 0px));
  min-width: 0;
}
</style>

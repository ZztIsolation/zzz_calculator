<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NButton, NDropdown, NInput, NModal, NSelect, NTab, NTabs, NTag } from "naive-ui"
import { Lock, Plus, Trash2 } from "lucide-vue-next"
import ConfirmDialog from "@/components/ConfirmDialog.vue"
import CalculationEventsEditor from "./CalculationEventsEditor.vue"
import { defaultCalculationEvent, option } from "./maintenance-options"
import { internalId, textOf } from "./maintenance-model"
import { disorderElapsedStepSeconds, normalizeElapsedSeconds } from "@core/damageEventMultipliers.js"
import { anomalyReleaseProfile, isReleaseSettlement, isVelinaReleaseAgent, normalizeAnomalyReleaseEventForAgent } from "@core/anomalyRelease.js"
import { cleanStoredReactiveEvent } from "@core/anomalySettlement.js"
import { normalizeTurbulenceEditorEvent, turbulenceConfigurationWarning } from "@/utils/turbulence"

const props = withDefaults(defineProps<{
  show: boolean
  config?: any | null
  catalog: any
  agent: any
  skillGroups?: any[]
  disabled?: boolean
}>(), { config: null, skillGroups: () => [] })
const emit = defineEmits<{ "update:show": [value: boolean], apply: [value: any] }>()

const draft = ref<any | null>(null)
const activePotentialKey = ref(0)
const activeLevel = ref(0)
const showDeleteVariantConfirm = ref(false)
const showDeletePotentialConfirm = ref(false)

const calculationModeOptions = computed(() => [
  option("custom", "自定义"),
  props.agent?.specialty === "rupture"
    ? option("sheer", "最大化贯穿伤害")
    : props.agent?.specialty === "armorer"
      ? option("sharp", "最大化锐化伤害")
      : option("single", "最大化单个技能伤害"),
  option("anomaly", "最大化异常伤害"),
])

const potentialEntries = computed<any[]>(() => {
  if (!draft.value) return []
  return [draft.value, ...(draft.value.potentialVariants ?? [])]
})
const activePotentialEntry = computed(() => potentialEntries.value.find(entry => Number(entry.minPotentialLevel ?? 0) === activePotentialKey.value) ?? potentialEntries.value[0] ?? null)
const entries = computed<any[]>(() => {
  const source = activePotentialEntry.value
  if (!source) return []
  return [source, ...(source.variants ?? [])].sort((a, b) => Number(a.cinemaLevel ?? 0) - Number(b.cinemaLevel ?? 0))
})
const activeEntry = computed(() => entries.value.find(entry => Number(entry.cinemaLevel ?? 0) === activeLevel.value) ?? entries.value[0] ?? null)
const usedLevels = computed(() => new Set(entries.value.map(entry => Number(entry.cinemaLevel ?? 0))))
const addLevelOptions = computed(() => [1, 2, 3, 4, 5, 6]
  .filter(level => !usedLevels.value.has(level))
  .map(level => ({ label: `新增 ${level} 影循环`, key: level })))
const activeLevelOptions = computed(() => [1, 2, 3, 4, 5, 6].map(level => ({
  label: `${level} 影`,
  value: level,
  disabled: level !== activeLevel.value && usedLevels.value.has(level),
})))
const totalEventCount = computed(() => potentialEntries.value.reduce((sum, potential) => sum
  + [potential, ...(potential.variants ?? [])].reduce((inner, entry) => inner + (entry.events?.length ?? 0), 0), 0))
const canApply = computed(() => potentialEntries.value.length > 0 && potentialEntries.value.every(potential =>
  [potential, ...(potential.variants ?? [])].every((entry, index) => (entry.events?.length ?? 0) > 0 || (index === 0 && (potential?.skillGroups?.length ?? 0) > 0))) && !turbulenceWarnings.value.length)
const turbulenceWarnings = computed(() => [...new Set<string>(potentialEntries.value
  .flatMap(potential => [potential, ...(potential.variants ?? [])])
  .flatMap(entry => entry.events ?? [])
  .map(event => turbulenceConfigurationWarning(event, props.catalog)).filter(Boolean))])

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

function createBaseConfig() {
  const event = defaultCalculationEvent(props.agent?.specialty === "armorer" ? "sharp" : "direct")
  return {
    cinemaLevel: 0,
    mode: "custom",
    name: { zhCN: "默认方案" },
    selectedEventId: event.id,
    events: [event],
    variants: [],
    potentialVariants: [],
  }
}

function normalizeEntry(entry: any) {
  entry.mode ??= "custom"
  entry.name ??= { zhCN: Number(entry.cinemaLevel ?? 0) ? `${entry.cinemaLevel}影默认方案` : "默认方案" }
  entry.events = Array.isArray(entry.events) ? entry.events : []
  const normalizedEvents: any[] = []
  for (const rawEvent of entry.events) {
    const event = cleanStoredReactiveEvent(rawEvent, props.agent)
    if (!event) continue
    event.id ||= internalId("event")
    if (isReleaseSettlement(event)) {
      if (isVelinaReleaseAgent(props.agent)) {
        const normalized = normalizeAnomalyReleaseEventForAgent(event, props.agent)
        Object.keys(event).forEach(key => delete event[key])
        Object.assign(event, normalized)
      } else {
        const profile = anomalyReleaseProfile(props.agent, event.triggerActorRef?.profileId, "", Number(entry.cinemaLevel ?? 0))
        event.kind = "anomaly"
        event.settlementType = "release"
        event.triggerActorRef = {
          agentId: String(props.agent?.id ?? event.triggerActorRef?.agentId ?? ""),
          profileId: String(profile?.id ?? event.triggerActorRef?.profileId ?? ""),
        }
        event.anomalySource ??= { actorRef: { agentId: event.triggerActorRef.agentId } }
        delete event.anomalyVariant
        delete event.procCount
        delete event.buildupContributors
      }
    }
    if (event.kind === "disorder" || event.settlementType === "disorder") {
      delete event.buildupContributors
      event.elapsedSeconds = normalizeElapsedSeconds(
        event.elapsedSeconds,
        Number.POSITIVE_INFINITY,
        disorderElapsedStepSeconds(event, props.catalog),
      )
    }
    if (event.settlementType === "turbulence") {
      delete event.buildupContributors
      Object.assign(event, normalizeTurbulenceEditorEvent(event, props.agent, props.catalog))
      for (const key of [
        "windSource",
        "anomalySource",
        "secondaryAnomalyEffect",
        "secondAnomalyEffect",
        "secondaryAnomalyRemainingSeconds",
        "turbulenceEffect",
        "turbulenceVariant",
        "turbulenceMultiplierStatus",
      ]) delete event[key]
    }
    normalizedEvents.push(event)
  }
  entry.events = normalizedEvents
  if (props.agent?.attribute === "wind") {
    entry.events = entry.events.filter((event: any) => event?.settlementType !== "turbulence" && event?.settlementType !== "disorder" && event?.kind !== "disorder")
  }
  if (!entry.events.some((event: any) => event.id === entry.selectedEventId)) entry.selectedEventId = entry.events[0]?.id ?? null
}

function prepareDraft(config: any | null | undefined) {
  const next = config ? clone(config) : createBaseConfig()
  function normalizeCinemaProfile(profile: any) {
    profile.cinemaLevel = 0
    normalizeEntry(profile)
    const seen = new Set([0])
    profile.variants = (Array.isArray(profile.variants) ? profile.variants : [])
      .filter((entry: any) => {
        const level = Number(entry?.cinemaLevel)
        if (!entry || !Number.isInteger(level) || level < 1 || level > 6 || seen.has(level)) return false
        seen.add(level)
        return true
      })
      .map((entry: any) => {
        normalizeEntry(entry)
        delete entry.variants
        delete entry.skillGroups
        delete entry.potentialVariants
        return entry
      })
      .sort((a: any, b: any) => Number(a.cinemaLevel) - Number(b.cinemaLevel))
  }
  normalizeCinemaProfile(next)
  const maxPotentialLevel = Number(props.agent?.potentialVision?.maxLevel ?? 0)
  const ranges: Array<{ min: number, max: number }> = []
  next.potentialVariants = (Array.isArray(next.potentialVariants) ? next.potentialVariants : [])
    .filter((entry: any) => {
      const min = Number(entry?.minPotentialLevel)
      const max = Number(entry?.maxPotentialLevel ?? min)
      if (!entry || !Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min || max > maxPotentialLevel) return false
      if (ranges.some(range => min <= range.max && max >= range.min)) return false
      ranges.push({ min, max })
      return true
    })
    .map((entry: any) => {
      delete entry.potentialVariants
      normalizeCinemaProfile(entry)
      return entry
    })
    .sort((a: any, b: any) => Number(a.minPotentialLevel) - Number(b.minPotentialLevel))
  return next
}

watch(() => props.show, value => {
  if (!value) return
  draft.value = prepareDraft(props.config)
  activePotentialKey.value = 0
  activeLevel.value = 0
  showDeleteVariantConfirm.value = false
  showDeletePotentialConfirm.value = false
}, { immediate: true })

function setSelectedEvent(value: string | null) {
  if (activeEntry.value) activeEntry.value.selectedEventId = value
}

function addVariant(levelValue: string | number) {
  const level = Number(levelValue)
  if (!draft.value || !activeEntry.value || usedLevels.value.has(level) || level < 1 || level > 6) return
  const source = activeEntry.value
  const eventIds = new Map<string, string>()
  const events = clone(source.events ?? []).map((event: any) => {
    const oldId = String(event.id ?? "")
    const id = internalId("event")
    if (oldId) eventIds.set(oldId, id)
    return { ...event, id }
  })
  const variant = {
    cinemaLevel: level,
    mode: source.mode ?? "custom",
    name: { zhCN: `${level}影默认方案` },
    selectedEventId: eventIds.get(String(source.selectedEventId ?? "")) ?? events[0]?.id ?? null,
    events,
  }
  activePotentialEntry.value.variants.push(variant)
  activePotentialEntry.value.variants.sort((a: any, b: any) => Number(a.cinemaLevel) - Number(b.cinemaLevel))
  activeLevel.value = level
}

function changeActiveLevel(value: string | number) {
  const level = Number(value)
  if (!activeEntry.value || activeLevel.value === 0 || usedLevels.value.has(level)) return
  activeEntry.value.cinemaLevel = level
  activePotentialEntry.value.variants.sort((a: any, b: any) => Number(a.cinemaLevel) - Number(b.cinemaLevel))
  activeLevel.value = level
}

function removeActiveVariant() {
  if (!draft.value || activeLevel.value === 0) return
  activePotentialEntry.value.variants = activePotentialEntry.value.variants.filter((entry: any) => Number(entry.cinemaLevel) !== activeLevel.value)
  activeLevel.value = 0
  showDeleteVariantConfirm.value = false
}

function changePotentialEntry(value: string | number) {
  activePotentialKey.value = Number(value)
  activeLevel.value = 0
}

function addPotentialVariant() {
  if (!draft.value || !props.agent?.potentialVision || (draft.value.potentialVariants ?? []).length) return
  const maxPotentialLevel = Number(props.agent.potentialVision.maxLevel ?? 6)
  const profile = clone(draft.value)
  delete profile.potentialVariants
  profile.minPotentialLevel = Number(props.agent.potentialVision.mechanicUnlockLevel ?? 1)
  profile.maxPotentialLevel = maxPotentialLevel
  profile.name = { zhCN: `P${profile.minPotentialLevel}+默认方案` }
  draft.value.potentialVariants = [profile]
  activePotentialKey.value = profile.minPotentialLevel
  activeLevel.value = 0
}

function removeActivePotentialVariant() {
  if (!draft.value || activePotentialKey.value === 0) return
  draft.value.potentialVariants = (draft.value.potentialVariants ?? [])
    .filter((entry: any) => Number(entry.minPotentialLevel) !== activePotentialKey.value)
  activePotentialKey.value = 0
  activeLevel.value = 0
  showDeletePotentialConfirm.value = false
}

function close() {
  emit("update:show", false)
}

function apply() {
  if (!draft.value || !canApply.value) return
  const next = prepareDraft(draft.value)
  next.cinemaLevel = 0
  for (const potential of [next, ...(next.potentialVariants ?? [])]) {
    for (const entry of [potential, ...(potential.variants ?? [])]) normalizeEntry(entry)
  }
  emit("apply", next)
  close()
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    title="管理员默认循环"
    class="default-loop-modal"
    :style="{ width: 'min(1120px, calc(100vw - 16px))', maxWidth: '1120px', height: 'min(840px, calc(100vh - 16px))' }"
    :content-style="{ minHeight: '0', overflow: 'hidden' }"
    @update:show="close"
  >
    <div v-if="draft" class="default-loop-modal-content ui-layout-scope" data-layout-surface="default-calculation-config">
    <p v-if="turbulenceWarnings.length" role="alert">{{ turbulenceWarnings.join(" ") }}</p>
    <div class="default-loop-modal-body">
      <div v-if="agent?.potentialVision" class="default-loop-potential-bar">
        <NTabs :value="activePotentialKey" type="segment" class="default-loop-tabs" @update:value="changePotentialEntry">
          <NTab v-for="entry in potentialEntries" :key="entry.minPotentialLevel ?? 0" :name="Number(entry.minPotentialLevel ?? 0)">
            {{ Number(entry.minPotentialLevel ?? 0) === 0 ? "P0" : `P${entry.minPotentialLevel}-P${entry.maxPotentialLevel}` }}
          </NTab>
        </NTabs>
        <NButton v-if="potentialEntries.length === 1" circle secondary :disabled="disabled" title="添加潜能循环" aria-label="添加潜能循环" @click="addPotentialVariant"><template #icon><Plus :size="16" /></template></NButton>
        <NButton v-if="activePotentialKey !== 0" circle quaternary type="error" :disabled="disabled" title="删除当前潜能循环" aria-label="删除当前潜能循环" @click="showDeletePotentialConfirm = true"><template #icon><Trash2 :size="16" /></template></NButton>
      </div>
      <div class="default-loop-variant-bar">
        <NTabs :value="activeLevel" type="segment" class="default-loop-tabs" @update:value="activeLevel = Number($event)">
          <NTab v-for="entry in entries" :key="entry.cinemaLevel" :name="Number(entry.cinemaLevel)">{{ Number(entry.cinemaLevel) }} 影</NTab>
        </NTabs>
        <NDropdown trigger="click" :options="addLevelOptions" :disabled="disabled || !addLevelOptions.length" @select="addVariant">
          <NButton circle secondary :disabled="disabled || !addLevelOptions.length" title="添加影画循环" aria-label="添加影画循环"><template #icon><Plus :size="16" /></template></NButton>
        </NDropdown>
        <NButton v-if="activeLevel !== 0" circle quaternary type="error" :disabled="disabled" title="删除当前影画循环" aria-label="删除当前影画循环" @click="showDeleteVariantConfirm = true"><template #icon><Trash2 :size="16" /></template></NButton>
      </div>

      <CalculationEventsEditor
        v-if="activeEntry"
        :events="activeEntry.events"
        :selected-event-id="activeEntry.selectedEventId"
        :catalog="catalog"
        :agent="agent"
        :skill-groups="skillGroups"
        :potential-level="activePotentialKey"
        :disabled="disabled"
        layout="master-detail"
        @update:selected-event-id="setSelectedEvent"
      >
        <template #sidebar-top>
          <div class="default-loop-config-panel">
            <label class="maintenance-field"><span>方案名称</span><NInput :value="textOf(activeEntry.name)" :disabled="disabled" @update:value="activeEntry.name = { zhCN: String($event) }" /></label>
            <label class="maintenance-field"><span>计算方式</span><NSelect v-model:value="activeEntry.mode" :options="calculationModeOptions" :disabled="disabled" /></label>
            <template v-if="activePotentialKey !== 0">
              <label class="maintenance-field"><span>最低潜能</span><NInput v-model:value="activePotentialEntry.minPotentialLevel" disabled /></label>
              <label class="maintenance-field"><span>最高潜能</span><NInput v-model:value="activePotentialEntry.maxPotentialLevel" disabled /></label>
            </template>
            <label class="maintenance-field"><span>适用影画</span>
              <span v-if="activeLevel === 0" class="default-loop-base-level"><Lock :size="14" />0 影基础</span>
              <NSelect v-else :value="activeLevel" :options="activeLevelOptions" :disabled="disabled" @update:value="changeActiveLevel" />
            </label>
          </div>
        </template>
      </CalculationEventsEditor>
    </div>
    </div>

    <template #footer>
      <div class="default-loop-footer">
        <span>循环 {{ entries.length }} 套 · 事件 {{ totalEventCount }} 项</span>
        <div><NButton @click="close">取消</NButton><NButton type="primary" :disabled="disabled || !canApply" @click="apply">应用</NButton></div>
      </div>
    </template>
  </NModal>

  <ConfirmDialog
    v-model:show="showDeleteVariantConfirm"
    title="删除影画循环"
    :message="`确认删除 ${activeLevel} 影默认循环？此操作将在应用弹窗配置后写入角色草稿。`"
    confirm-text="删除"
    danger
    @confirm="removeActiveVariant"
  />
  <ConfirmDialog
    v-model:show="showDeletePotentialConfirm"
    title="删除潜能循环"
    :message="`确认删除 P${activePotentialEntry?.minPotentialLevel}-P${activePotentialEntry?.maxPotentialLevel} 默认循环？`"
    confirm-text="删除"
    danger
    @confirm="removeActivePotentialVariant"
  />
</template>

<style scoped>
.default-loop-modal-content { height: 100%; min-height: 0; overflow: auto; }
.default-loop-modal-body { display: grid; height: 100%; min-height: 0; grid-template-rows: auto auto minmax(0, 1fr); gap: 14px; }
.default-loop-potential-bar { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 8px; }
.default-loop-variant-bar { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 8px; }
.default-loop-tabs { min-width: 0; }
.default-loop-config-panel { display: grid; gap: 12px; padding: 14px; border: 1px solid var(--app-border); border-radius: var(--app-radius-sm); background: var(--app-panel-muted); }
.default-loop-base-level { display: inline-flex; align-items: center; min-height: 34px; gap: 6px; color: var(--app-muted); font-size: 13px; font-weight: 700; }
.default-loop-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.default-loop-footer > span { color: var(--app-muted); font-size: 12px; }
.default-loop-footer > div { display: flex; gap: 8px; }
@container ui-layout (max-width: 860px) {
  .default-loop-modal-body { height: auto; min-height: 100%; }
}
@container ui-layout (max-width: 600px) {
  .default-loop-variant-bar { align-items: stretch; }
  .default-loop-footer { align-items: stretch; flex-direction: column; }
  .default-loop-footer > div { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>

<script setup lang="ts">
import { computed, h, ref, watch } from "vue"
import { NButton, NSelect, type SelectOption } from "naive-ui"
import { ChevronDown, ChevronUp, Download, RotateCcw, SlidersHorizontal } from "lucide-vue-next"
import { damageElementForAgent } from "@core/shared-combat.js"
import { useCustomPanelStore } from "@/stores/custom-panel"
import { fourPieceBuffEntriesForSet } from "@/utils/fourPieceRuntime"
import { thumbnailForDriveDiscSet } from "@/utils/assets"
import { formatNumber, labelOf, statLabel } from "@/utils/format"

const props = defineProps<{
  catalog: any
  meta: any
  selectedAgent: any
  driveDiscSets: any[]
  canImportFromEquipped: boolean
}>()

const emit = defineEmits<{
  openFourPieceTrigger: []
  importEquipped: []
}>()

const customPanelStore = useCustomPanelStore()

const showExtraStats = ref(false)
const draftTexts = ref<Record<string, string>>({})
const focusedKey = ref("")

const ELEMENT_DMG_META: Record<string, { key: string; label: string }> = {
  physical: { key: "physicalDmg", label: "物理增伤" },
  fire: { key: "fireDmg", label: "火伤加成" },
  ice: { key: "iceDmg", label: "冰伤加成" },
  electric: { key: "electricDmg", label: "电伤加成" },
  ether: { key: "etherDmg", label: "以太增伤" },
  wind: { key: "windDmg", label: "风伤加成" },
}

const activeDamageElement = computed(() => (
  props.selectedAgent ? damageElementForAgent(props.selectedAgent) : ""
))

const primaryDmgField = computed(() => {
  const el = String(activeDamageElement.value ?? "").trim()
  if (el && ELEMENT_DMG_META[el]) {
    return {
      key: ELEMENT_DMG_META[el].key,
      label: ELEMENT_DMG_META[el].label,
      suffix: "%",
      step: 0.1,
    }
  }
  return {
    key: "dmgBonus",
    label: "通用增伤",
    suffix: "%",
    step: 0.1,
  }
})

const importantStatKeys = computed(() => {
  const set = new Set<string>(
    (Array.isArray(props.selectedAgent?.importantPanelStats) ? props.selectedAgent.importantPanelStats : [])
      .filter(Boolean)
      .map(String),
  )
  if (set.has("dmgBonus") && primaryDmgField.value.key !== "dmgBonus") {
    set.add(primaryDmgField.value.key)
  }
  return set
})

const isRupture = computed(() => props.selectedAgent?.specialty === "rupture")
const isArmorer = computed(() => props.selectedAgent?.specialty === "armorer")

type PanelInputField = {
  key: string
  label: string
  suffix?: string
  step?: number
}

const primaryFields = computed<PanelInputField[]>(() => [
  { key: "hp", label: "生命值", step: 1 },
  { key: "atk", label: "攻击力", step: 1 },
  { key: "def", label: "防御力", step: 1 },
  { key: "impact", label: "冲击力", step: 1 },
  { key: "critRate", label: "暴击率", suffix: "%", step: 0.1 },
  { key: "critDmg", label: "暴击伤害", suffix: "%", step: 0.1 },
  { key: "penRatio", label: "穿透率", suffix: "%", step: 0.1 },
  { key: "penFlat", label: "穿透值", step: 1 },
  { key: "anomalyProficiency", label: "异常精通", step: 1 },
  { key: "anomalyMastery", label: "异常掌控", step: 1 },
  { key: "energyRegen", label: "能量回复", step: 0.01 },
  primaryDmgField.value,
])

const extraFields = computed<PanelInputField[]>(() => {
  const list: PanelInputField[] = []
  if (primaryDmgField.value.key !== "dmgBonus") {
    list.push({ key: "dmgBonus", label: "通用增伤", suffix: "%", step: 0.1 })
  }
  if (isRupture.value) {
    list.push({ key: "sheerForceFlat", label: "固定贯穿力", step: 1 })
  }
  for (const [el, meta] of Object.entries(ELEMENT_DMG_META)) {
    if (el === activeDamageElement.value) continue
    list.push({ key: meta.key, label: meta.label, suffix: "%", step: 0.1 })
  }
  return list
})

const extraNonZeroCount = computed(() => extraFields.value.filter(field => {
  const val = Number(customPanelStore.panel?.[field.key] ?? 0)
  return Number.isFinite(val) && Math.abs(val) > 1e-9
}).length)

const derivedSheerForce = computed(() => {
  if (!isRupture.value) return null
  const val = customPanelStore.outOfCombat?.panel?.sheerForce
  return Number.isFinite(Number(val)) ? Number(val) : null
})

const invalidStatSet = computed(() => new Set(
  (customPanelStore.validationErrors ?? []).map(item => item.stat),
))

const warningStatSet = computed(() => new Set(
  (customPanelStore.validationWarnings ?? []).map(item => item.stat),
))

function formatEditableNumber(value: unknown): string {
  const num = Number(value)
  if (!Number.isFinite(num)) return ""
  return String(Number(num.toFixed(4)))
}

function syncDraftsFromStore() {
  const next: Record<string, string> = {}
  for (const field of [...primaryFields.value, ...extraFields.value, { key: "lacerationDmg", label: "锐暴伤害" }]) {
    if (field.key === focusedKey.value && Object.prototype.hasOwnProperty.call(draftTexts.value, field.key)) {
      next[field.key] = draftTexts.value[field.key]
    } else {
      next[field.key] = formatEditableNumber(customPanelStore.panel?.[field.key] ?? 0)
    }
  }
  draftTexts.value = next
}

watch(
  () => [customPanelStore.ownerId, customPanelStore.agentId, customPanelStore.panel, props.selectedAgent?.id],
  () => syncDraftsFromStore(),
  { immediate: true, deep: true },
)

function handleInputFocus(key: string) {
  focusedKey.value = key
  customPanelStore.setEditing(true)
}

function handleInputChange(key: string, event: Event) {
  const raw = (event.target as HTMLInputElement).value
  draftTexts.value = { ...draftTexts.value, [key]: raw }
  const trimmed = raw.trim()
  if (trimmed === "" || trimmed === "-" || trimmed === "." || trimmed === "-.") {
    return
  }
  const num = Number(trimmed)
  if (!Number.isFinite(num)) {
    return
  }
  customPanelStore.updateStatValue(key, num)
}

function handleInputBlur(key: string) {
  if (focusedKey.value === key) {
    focusedKey.value = ""
  }
  const trimmed = String(draftTexts.value[key] ?? "").trim()
  const num = Number(trimmed)
  if (trimmed === "" || !Number.isFinite(num)) {
    // Restore last valid value instead of silently committing 0.
    draftTexts.value = {
      ...draftTexts.value,
      [key]: formatEditableNumber(customPanelStore.panel?.[key] ?? 0),
    }
  } else {
    customPanelStore.updateStatValue(key, num)
    draftTexts.value = {
      ...draftTexts.value,
      [key]: formatEditableNumber(num),
    }
  }
  customPanelStore.setEditing(false)
}

const sortedSets = computed(() => [...(props.driveDiscSets ?? [])]
  .sort((left: any, right: any) => labelOf(left).localeCompare(labelOf(right), "zh-CN")))

const setSelectOptions = computed<SelectOption[]>(() => sortedSets.value.map((set: any) => ({
  label: labelOf(set),
  value: set.id,
  set,
})))

function renderSetOptionLabel(option: SelectOption) {
  const set = (option as any)?.set
  const text = String(option.label ?? "")
  if (!set) return text
  return h("span", { class: "custom-set-option" }, [
    h("img", {
      src: thumbnailForDriveDiscSet(set),
      alt: "",
      class: "custom-set-option-icon",
      loading: "lazy",
      decoding: "async",
    }),
    h("span", { class: "custom-set-option-text" }, text),
  ])
}

const selectedFourPieceSet = computed(() => sortedSets.value
  .find((set: any) => set.id === customPanelStore.fourPieceSetId) ?? null)

const hasFourPieceTriggerRules = computed(() => fourPieceBuffEntriesForSet(selectedFourPieceSet.value).length > 0)

function mainStatOptionsForSlot(slot: "4" | "5" | "6") {
  const pools = props.meta?.statRules?.driveDisc?.mainStatPools ?? {}
  const pool: string[] = Array.isArray(pools[slot]) ? pools[slot] : []
  return pool.map(stat => ({
    label: statLabel(stat, props.meta),
    value: stat,
  }))
}

const slot4Options = computed(() => mainStatOptionsForSlot("4"))
const slot5Options = computed(() => mainStatOptionsForSlot("5"))
const slot6Options = computed(() => mainStatOptionsForSlot("6"))

const statusBanner = computed(() => {
  if (customPanelStore.storageReadError) {
    return { tone: "error", text: customPanelStore.storageReadError }
  }
  if (customPanelStore.persistError) {
    return { tone: "error", text: `保存失败（草稿已保留）：${customPanelStore.persistError}` }
  }
  if (customPanelStore.validationErrors.length) {
    return { tone: "error", text: "存在无效数值（生命值须大于 0，其余属性不可为负），请检查标红项。" }
  }
  if (customPanelStore.equipmentChangedNotice) {
    return { tone: "warn", text: customPanelStore.equipmentChangedNotice }
  }
  if (customPanelStore.validationWarnings.length) {
    const names = customPanelStore.validationWarnings
      .slice(0, 3)
      .map(item => statLabel(item.stat, props.meta))
      .join("、")
    return { tone: "warn", text: `${names} 低于当前角色+音擎裸装值，请核对等级/音擎（仍按手填值计算）。` }
  }
  return null
})
</script>

<template>
  <section class="workbench-card workbench-section custom-panel-input-card" data-testid="custom-panel-input-card">
    <div class="panel-header workbench-section-header custom-input-head">
      <div class="workbench-card-title-group">
        <SlidersHorizontal :size="15" class="workbench-card-title-icon" aria-hidden="true" />
        <h2 class="panel-title">自定义面板</h2>
      </div>
      <div class="custom-input-actions">
        <NButton
          v-if="canImportFromEquipped"
          size="tiny"
          secondary
          data-testid="custom-panel-import-equipped"
          @click="emit('importEquipped')"
        >
          <template #icon><Download :size="13" /></template>
          填入当前配装
        </NButton>
        <NButton
          size="tiny"
          secondary
          data-testid="custom-panel-reset"
          @click="customPanelStore.resetToBaseline()"
        >
          <template #icon><RotateCcw :size="13" /></template>
          重置裸装
        </NButton>
      </div>
    </div>

    <div class="workbench-section-body custom-input-body" data-layout-surface="custom-panel-inputs">
      <div v-if="customPanelStore.externalConflictNotice" class="custom-banner custom-banner--warn" role="status">
        <span>{{ customPanelStore.externalConflictNotice }}</span>
        <span class="custom-banner-actions">
          <NButton size="tiny" secondary @click="customPanelStore.resolveExternalConflict('reload')">加载最新</NButton>
          <NButton size="tiny" type="primary" secondary @click="customPanelStore.resolveExternalConflict('overwrite')">保留当前</NButton>
        </span>
      </div>

      <div v-else-if="statusBanner" class="custom-banner" :class="`custom-banner--${statusBanner.tone}`" role="status">
        <span>{{ statusBanner.text }}</span>
      </div>

      <div class="custom-stat-grid">
        <label
          v-for="field in primaryFields"
          :key="field.key"
          class="custom-stat-field"
          :class="{
            'is-important': importantStatKeys.has(field.key),
            'is-invalid': invalidStatSet.has(field.key),
            'is-warn': !invalidStatSet.has(field.key) && warningStatSet.has(field.key),
          }"
          :data-testid="`custom-stat-${field.key}`"
        >
          <span class="custom-stat-label">{{ field.label }}</span>
          <span class="custom-stat-control">
            <input
              type="text"
              inputmode="decimal"
              class="custom-stat-input num"
              :value="draftTexts[field.key] ?? ''"
              :aria-label="field.label"
              @focus="handleInputFocus(field.key)"
              @input="handleInputChange(field.key, $event)"
              @blur="handleInputBlur(field.key)"
            >
            <span v-if="field.suffix" class="custom-stat-suffix">{{ field.suffix }}</span>
          </span>
        </label>
      </div>

      <div class="custom-specialty-and-extra-row">
        <div v-if="isRupture" class="custom-specialty-chip" data-testid="custom-sheer-force-readonly">
          <span class="custom-specialty-label">局外贯穿力（自动推导）</span>
          <strong class="num">{{ derivedSheerForce !== null ? formatNumber(derivedSheerForce, 0) : "—" }}</strong>
        </div>

        <label
          v-if="isArmorer"
          class="custom-stat-field custom-stat-field--inline is-important"
          :class="{
            'is-invalid': invalidStatSet.has('lacerationDmg'),
            'is-warn': !invalidStatSet.has('lacerationDmg') && warningStatSet.has('lacerationDmg'),
          }"
          data-testid="custom-stat-lacerationDmg"
        >
          <span class="custom-stat-label">锐暴伤害</span>
          <span class="custom-stat-control">
            <input
              type="text"
              inputmode="decimal"
              class="custom-stat-input num"
              :value="draftTexts.lacerationDmg ?? ''"
              aria-label="锐暴伤害"
              @focus="handleInputFocus('lacerationDmg')"
              @input="handleInputChange('lacerationDmg', $event)"
              @blur="handleInputBlur('lacerationDmg')"
            >
            <span class="custom-stat-suffix">%</span>
          </span>
        </label>

        <button
          type="button"
          class="custom-extra-toggle"
          data-testid="custom-panel-extra-toggle"
          :aria-expanded="showExtraStats"
          @click="showExtraStats = !showExtraStats"
        >
          <span>其他属性{{ extraNonZeroCount ? `（已填 ${extraNonZeroCount}）` : "" }}</span>
          <ChevronUp v-if="showExtraStats" :size="13" aria-hidden="true" />
          <ChevronDown v-else :size="13" aria-hidden="true" />
        </button>
      </div>

      <div v-if="showExtraStats" class="custom-stat-grid custom-stat-grid--extra">
        <label
          v-for="field in extraFields"
          :key="field.key"
          class="custom-stat-field"
          :class="{ 'is-invalid': invalidStatSet.has(field.key) }"
          :data-testid="`custom-stat-${field.key}`"
        >
          <span class="custom-stat-label">{{ field.label }}</span>
          <span class="custom-stat-control">
            <input
              type="text"
              inputmode="decimal"
              class="custom-stat-input num"
              :value="draftTexts[field.key] ?? ''"
              :aria-label="field.label"
              @focus="handleInputFocus(field.key)"
              @input="handleInputChange(field.key, $event)"
              @blur="handleInputBlur(field.key)"
            >
            <span v-if="field.suffix" class="custom-stat-suffix">{{ field.suffix }}</span>
          </span>
        </label>
      </div>

      <div class="custom-divider"></div>

      <div class="custom-gear-grid">
        <div class="custom-gear-field">
          <div class="custom-gear-head">
            <span>4 件套</span>
            <NButton
              size="tiny"
              secondary
              data-testid="custom-4pc-trigger-btn"
              :disabled="!hasFourPieceTriggerRules"
              @click="emit('openFourPieceTrigger')"
            >
              触发设置
            </NButton>
          </div>
          <NSelect
            size="small"
            clearable
            filterable
            placeholder="选择 4 件套"
            :value="customPanelStore.fourPieceSetId || null"
            :options="setSelectOptions"
            :render-label="renderSetOptionLabel"
            @update:value="val => customPanelStore.updateSets({ fourPieceSetId: String(val ?? '') })"
          />
        </div>

        <div class="custom-gear-field">
          <div class="custom-gear-head">
            <span>额外 2 件套</span>
            <span class="custom-gear-hint">仅补算战斗效果</span>
          </div>
          <NSelect
            size="small"
            clearable
            filterable
            placeholder="选择 2 件套（选填）"
            :value="customPanelStore.twoPieceSetId || null"
            :options="setSelectOptions"
            :render-label="renderSetOptionLabel"
            @update:value="val => customPanelStore.updateSets({ twoPieceSetId: String(val ?? '') })"
          />
        </div>
      </div>

      <div class="custom-main-stats-block">
        <div class="custom-main-stats-head">
          <span>当前主词条 · 选填</span>
          <span class="custom-main-stats-note">S 级 +15 · 仅作替换对比</span>
        </div>
        <div class="custom-main-stats-grid">
          <div class="custom-main-slot">
            <span class="custom-slot-tag">4</span>
            <NSelect
              size="small"
              clearable
              placeholder="4号位"
              :value="customPanelStore.mainStats['4'] || null"
              :options="slot4Options"
              @update:value="val => customPanelStore.updateMainStat('4', String(val ?? ''))"
            />
          </div>
          <div class="custom-main-slot">
            <span class="custom-slot-tag">5</span>
            <NSelect
              size="small"
              clearable
              placeholder="5号位"
              :value="customPanelStore.mainStats['5'] || null"
              :options="slot5Options"
              @update:value="val => customPanelStore.updateMainStat('5', String(val ?? ''))"
            />
          </div>
          <div class="custom-main-slot">
            <span class="custom-slot-tag">6</span>
            <NSelect
              size="small"
              clearable
              placeholder="6号位"
              :value="customPanelStore.mainStats['6'] || null"
              :options="slot6Options"
              @update:value="val => customPanelStore.updateMainStat('6', String(val ?? ''))"
            />
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.custom-panel-input-card {
  container-type: inline-size;
  container-name: custom-panel-card;
}

.custom-input-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.custom-input-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.custom-input-body {
  display: grid;
  gap: calc(7px + 0.15 * var(--wb-breath, 0px));
}

.custom-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 5px 9px;
  border-radius: 7px;
  font-size: 12px;
  line-height: 1.4;
}

.custom-banner--warn {
  border: 1px solid var(--app-amber-border, rgba(217, 119, 6, 0.35));
  background: var(--app-amber-soft, rgba(217, 119, 6, 0.1));
  color: var(--app-text);
}

.custom-banner--error {
  border: 1px solid var(--app-red-strong, #dc2626);
  background: var(--app-red-soft, rgba(220, 38, 38, 0.1));
  color: var(--app-red-strong, #dc2626);
}

.custom-banner-actions {
  display: inline-flex;
  gap: 6px;
}

.custom-stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: calc(5px + 0.12 * var(--wb-breath, 0px)) 8px;
}

.custom-stat-grid--extra {
  padding: 7px 8px;
  border-radius: 8px;
  background: var(--app-panel-sunken, var(--app-panel-muted));
  border: 1px solid var(--app-border);
}

.custom-stat-field {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.custom-stat-label {
  font-size: 11.5px;
  line-height: 1.3;
  color: var(--app-text-secondary);
  font-weight: 500;
}

.custom-stat-field.is-important .custom-stat-label {
  color: var(--app-highlight);
  font-weight: 700;
}

.custom-stat-control {
  display: flex;
  align-items: center;
  height: calc(27px + 0.12 * var(--wb-breath, 0px));
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid var(--app-border);
  background: var(--app-panel);
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}

.custom-stat-control:focus-within {
  border-color: var(--app-blue-strong);
  box-shadow: 0 0 0 2px var(--app-accent-surface);
}

.custom-stat-field.is-invalid .custom-stat-control {
  border-color: var(--app-red-strong, #dc2626);
}

.custom-stat-field.is-warn .custom-stat-control {
  border-color: var(--app-amber-border, #d97706);
}

.custom-stat-input {
  width: 100%;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--app-text);
  font-family: var(--app-font-num);
  font-size: 12.5px;
  font-weight: 600;
}

.custom-stat-suffix {
  flex: 0 0 auto;
  margin-left: 3px;
  font-size: 11px;
  color: var(--app-muted);
}

.custom-specialty-and-extra-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.custom-specialty-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 3px 9px;
  border-radius: 6px;
  border: 1px solid var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  font-size: 12px;
}

.custom-specialty-label {
  color: var(--app-text-secondary);
}

.custom-stat-field--inline {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.custom-stat-field--inline .custom-stat-control {
  width: 96px;
}

.custom-extra-toggle {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--app-text-secondary);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}

.custom-extra-toggle:hover {
  background: var(--app-panel-muted);
  color: var(--app-text);
}

.custom-divider {
  height: 1px;
  background: var(--app-border);
}

.custom-gear-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.custom-gear-field {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.custom-gear-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 22px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--app-text-secondary);
}

.custom-gear-hint {
  font-size: 11px;
  font-weight: 400;
  color: var(--app-muted);
}

.custom-main-stats-block {
  display: grid;
  gap: 4px;
}

.custom-main-stats-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--app-text-secondary);
}

.custom-main-stats-note {
  font-size: 11px;
  font-weight: 400;
  color: var(--app-muted);
}

.custom-main-stats-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.custom-main-slot {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.custom-main-slot :deep(.n-select) {
  flex: 1 1 auto;
  min-width: 0;
}

.custom-slot-tag {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 5px;
  background: var(--app-panel-muted);
  border: 1px solid var(--app-border);
  font-family: var(--app-font-num);
  font-size: 11px;
  font-weight: 700;
  color: var(--app-text-secondary);
}

:deep(.custom-set-option) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

:deep(.custom-set-option-icon) {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  object-fit: cover;
  flex: 0 0 auto;
}

:deep(.custom-set-option-text) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@container custom-panel-card (max-width: 539px) {
  .custom-stat-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .custom-gear-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@container custom-panel-card (max-width: 399px) {
  .custom-stat-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .custom-main-stats-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

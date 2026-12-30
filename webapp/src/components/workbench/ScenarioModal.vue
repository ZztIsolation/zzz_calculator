<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from "vue"
import { NButton, NModal } from "naive-ui"
import { ChevronRight, Plus, RotateCcw, Users } from "lucide-vue-next"
import { validateCustomPanelValues } from "@core/customPanel-core.js"
import { teammateSourcesFromStore } from "@runtime/enka-teammate-sources"
import { activeBuffIdsForBuild, defaultBuffIdsForBuild } from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { hasScenarioAdjustments, type ScenarioDraft } from "@/stores/scenario"
import { teammateBuffCandidates } from "@/utils/combatBuffs"
import { inferBuffPickerState, selectedTeammateOwnerIds } from "@/utils/teammateBuffPicker"
import { formatNumber, formatStoredStatValue, labelOf, statLabel } from "@/utils/format"
import { thumbnailForDriveDiscSet } from "@/utils/assets"
import WorkbenchSegmentedControl from "./WorkbenchSegmentedControl.vue"
import CustomPanelInputCard from "../custom-panel/CustomPanelInputCard.vue"
import CustomFourPieceTriggerModal from "../custom-panel/CustomFourPieceTriggerModal.vue"
import ScenarioAdjustments from "./ScenarioAdjustments.vue"
import ScenarioDetails from "./ScenarioDetails.vue"
import { useScenarioCommit } from "./useScenarioCommit"
import { useScenarioSession } from "./useScenarioSession"

const ScenarioRankPicker = defineAsyncComponent(() => import("./ScenarioRankPicker.vue"))
const BuffPickerModal = defineAsyncComponent(() => import("../BuffPickerModal.vue"))
const DriveDiscPickerModal = defineAsyncComponent(() => import("../DriveDiscPickerModal.vue"))
const props = defineProps<{ initial: ScenarioDraft; inventoryReady: boolean; equipped: any[]; publish: (update: () => void) => Promise<void> }>()
const emit = defineEmits<{ close: [] }>()
const catalog = useCatalogStore()
const inventory = useInventoryStore()
const { base, candidate, draft, comparison, original, selectSide,
  adjustments, setRoll, setMainStat, markMainStat, resetAdjustments, switchSource, selectDisc, changeTeam, reset }
  = useScenarioSession(props.initial, () => props.equipped)
const { applied, busy, pendingRead, error, canApply, commit } = useScenarioCommit(original, candidate, props)
const confirming = ref(false)
const cross = computed(() => draft.value.source.kind !== props.initial.source.kind)
const editing = computed(() => !busy.value && !applied.value && !pendingRead.value && !confirming.value)
const build = computed(() => draft.value.build)
const source = computed(() => draft.value.source)
const agent = computed(() => catalog.agents.find((a: any) => a.id === build.value.agentId))
const sets = computed(() => new Map<string, any>(catalog.displayDriveDiscSets.map((s: any) => [s.id, s])))
const hasInventory = computed(() => props.inventoryReady && inventory.store?.currentOwnerId === draft.value.ownerId)
const driveBacked = ref(props.initial.source.kind === "driveDisc")
const missingRank = computed(() => !driveBacked.value && props.initial.source.kind === "customPanel"
  && props.initial.build.discMode === "optimized" && props.equipped.length !== 6)
const sources = computed(() => [
  { value: "driveDisc", label: "驱动盘配装", disabled: (!driveBacked.value && !hasInventory.value) || missingRank.value },
  { value: "customPanel", label: "自定义面板" },
])
const slot = ref(0)
const teamOpen = ref(false)
const triggerOpen = ref(false)
const inspecting = ref(false)
const setOpen = ref(false)
const active = ref("adjust")
const scroller = ref<HTMLElement>()
watch(active, () => { if (scroller.value) scroller.value.scrollTop = 0 })
watch([active, () => source.value.kind], () => {
  slot.value = 0
  triggerOpen.value = false
  setOpen.value = false
})
const changedOnly = ref(false)
const tabs = computed(() => [
  { value: "adjust", label: "属性调整" },
  { value: "gear", label: source.value.kind === "driveDisc" ? "驱动盘" : "面板" },
  { value: "team", label: "队友" },
  { value: "details", label: "收益明细" },
])
type Side = "a" | "b"
const sides = ["a", "b"] as const
const ranking = ref<Side>()
const labels = ref({ a: "当前配置", b: "当前副本" })
const externalA = ref(false)
const externalB = ref(false)
const nested = computed(() => inspecting.value || !!slot.value || teamOpen.value || triggerOpen.value || setOpen.value || !!ranking.value)
const theory = computed(() => hasScenarioAdjustments(draft.value))
function choose(side: Side, value: ScenarioDraft, label: string) {
  selectSide(side, value)
  labels.value[side] = label
  if (side === "b") {
    externalB.value = value !== props.initial
    driveBacked.value = value.source.kind === "driveDisc"
    confirming.value = false
    slot.value = 0
    triggerOpen.value = false
    setOpen.value = false
    teamOpen.value = false
  } else {
    externalA.value = value !== props.initial
  }
}
function chooseRank(value: ScenarioDraft, rank?: number) {
  if (ranking.value) choose(ranking.value, value, rank ? "优化排名 #" + rank : "优化排名")
  ranking.value = undefined
}

const selectedIds = computed(() => activeBuffIdsForBuild(build.value, catalog.meta))
const teammates = computed(() => teammateBuffCandidates(catalog.meta))
const legacyTeam = computed(() => !build.value.buffPickerState
  && selectedTeammateOwnerIds(teammates.value, selectedIds.value).size > 2)
const pickerState = computed(() => build.value.buffPickerState ?? inferBuffPickerState(teammates.value, selectedIds.value))
const teamNames = computed(() => pickerState.value.teammateSlots.flatMap(member => {
  if (!member) return []
  const entry = catalog.agents.find((a: any) => a.id === member.teammateId)
    ?? catalog.teammates.find((a: any) => a.id === member.teammateId)
  const buff = teammates.value.find(t => (t.ownerId ?? t.teammateId) === member.teammateId)
  return [labelOf(entry ?? { name: buff?.ownerName }) + " " + member.cinemaLevel + "影"]
}).join("、"))
const teamSources = computed(() => {
  if (!hasInventory.value) return undefined
  try { return teammateSourcesFromStore(inventory.store) } catch { return undefined }
})

const panel = computed(() => source.value.kind === "customPanel" ? source.value.record : null)
const validation = computed(() => panel.value && validateCustomPanelValues(catalog.catalog, build.value, panel.value.panel))
const editor = {
  ownerId: props.initial.ownerId, agentId: props.initial.build.agentId,
  get panel() { return panel.value?.panel ?? {} },
  get fourPieceSetId() { return panel.value?.fourPieceSetId ?? "" },
  get twoPieceSetId() { return panel.value?.twoPieceSetId ?? "" },
  get validationErrors() { return validation.value?.errors ?? [] },
  get validationWarnings() { return validation.value?.warnings ?? [] },
  get outOfCombat() { return candidate.value?.status === "ready" ? candidate.value.result.outOfCombat : null },
  setEditing() {},
  updateStatValue(key: string, value: number) { if (panel.value) panel.value.panel[key] = value },
  updateSets(patch: { fourPieceSetId?: string; twoPieceSetId?: string }) {
    if (panel.value) Object.assign(panel.value, patch)
  },
}
const total = computed(() => comparison.value?.total)
const blocked = computed(() => {
  return [base.value, candidate.value].flatMap((state, index) => {
    if (state?.status !== "blocked") return []
    const reason = {
      invalidAdjustment: (index === 1 && adjustments.value.error) || "属性调整超出可用范围，请检查主副词条",
      incompatibleConditions: "出招或异常来源已失效，请在工作台重新配置",
      missingParameters: "请先补全队伍评分参数",
      invalidPanel: "请检查标红的面板数值",
      invalidEquipment: "驱动盘或套装数据不完整，暂时无法对比",
      calculationFailed: "当前配置无法计算，请检查装备和队伍",
    }[state.reason]
    return [`方案 ${index === 0 ? "A" : "B"}：${reason}`]
  }).join("；")
})
function signed(value: number, digits: number) {
  return (value > 0 ? "+" : "") + formatNumber(value, digits)
}
function reloadPage() { window.location.reload() }
function apply() {
  if ((cross.value || externalB.value) && !confirming.value) {
    confirming.value = true
    return
  }
  confirming.value = false
  void commit()
}
function updateSlot(disc: any) {
  selectDisc(slot.value, disc)
  slot.value = 0
}
</script>

<template>
  <NModal :show="true" preset="card" title="方案对比" class="calculation-modal scenario-modal"
    style="width:min(980px, calc(100vw - 24px));height:min(770px,calc(100dvh - 32px))" :mask-closable="false" :closable="!busy && !pendingRead" :close-on-esc="!nested && !busy && !pendingRead"
    @update:show="visible => { if (!visible && !busy && !pendingRead) emit('close') }">
    <div class="scenario-body" data-layout-surface="scenario" data-testid="scenario">
      <div class="scenario-summary" aria-live="polite">
        <div v-for="side in sides" :key="side" class="side" :class="'side--' + side">
          <div class="side-title" :title="labels[side]">
            <span class="side-badge">{{ side.toUpperCase() }}</span>
            <span class="side-name">{{ applied && !pendingRead && side === 'b' ? '已应用' : labels[side] }}</span>
          </div>
          <strong v-if="side === 'a'" class="side-value" data-testid="scenario-a">{{ base?.status === "ready" ? formatNumber(base.total, 2) : "—" }}</strong>
          <strong v-else class="side-value" data-testid="scenario-b">{{ candidate?.status === "ready" ? formatNumber(candidate.total, 2) : "—" }}</strong>
          <div v-if="editing" class="side-actions">
            <button type="button" :data-testid="'scenario-rank-' + side" :aria-label="'从优化排名选择 ' + side.toUpperCase()"
              @click="ranking = side">排名</button>
            <button v-if="side === 'a' ? externalA : externalB" type="button" class="is-return"
              :data-testid="'scenario-current-' + side" :aria-label="'将 ' + side.toUpperCase() + ' 换回当前配置'"
              @click="choose(side, initial, side === 'a' ? '当前配置' : '当前副本')">当前</button>
          </div>
        </div>
        <div class="side side--delta">
          <span class="side-delta-label">{{ total?.metric === "luminescenceTeamScore" ? "评分变化" : "总伤变化" }}<template v-if="total?.suffix"> {{ total.suffix }}</template></span>
          <div class="side-delta-values">
            <strong class="side-value" data-testid="scenario-gain" :class="{ gain: (total?.delta ?? 0) > 0, loss: (total?.delta ?? 0) < 0 }">
              {{ total?.relativePct != null ? signed(total.relativePct, 2) + "%" : "—" }}
            </strong>
            <small v-if="total?.delta != null" class="side-delta-abs">{{ signed(total.delta, 2) }}</small>
          </div>
        </div>
      </div>
      <div v-if="editing" class="scenario-tabs">
        <button v-for="item in tabs" :key="item.value" type="button" :data-testid="'scenario-tab-' + item.value"
          :aria-pressed="active === item.value" @click="active = item.value">{{ item.label }}</button>
      </div>
      <div ref="scroller" class="calculation-modal-body scenario-scroll">
        <div v-if="blocked" role="alert" class="scenario-banner scenario-banner--error">{{ blocked }}</div>
        <div v-else-if="comparison && !comparison.total" class="scenario-banner scenario-banner--error" role="alert">{{ comparison.reasons.includes("metric") ? "两侧结算指标不同，无法比较" : "当前条件无法比较，请重新选择方案" }}</div>
        <div v-if="applied && !pendingRead" role="status" class="scenario-banner scenario-banner--ok">已应用方案 B。结束对比后将保留 B。</div>
        <div v-if="confirming" role="alert" class="scenario-banner scenario-banner--warn">
          即将用方案 B 覆盖「{{ labelOf(agent) }}」的{{ source.kind === "customPanel" ? "自定义面板" : "驱动盘配装" }}与队友配置{{ cross ? "，并切换工作台模式" : "" }}。
        </div>
        <div class="workspace" :class="{ full: active === 'details' || !editing }">
          <section v-if="editing && active !== 'details'" class="edit-area">
            <ScenarioAdjustments v-if="active === 'adjust'" :draft="draft" :catalog="catalog.catalog" :meta="catalog.meta"
              :summary="adjustments" @roll="setRoll" @mark="markMainStat" @change="setMainStat" @reset="resetAdjustments" />
            <template v-else-if="active === 'gear'">
              <div class="scenario-head">
                <h3>方案 B 来源</h3>
                <WorkbenchSegmentedControl :model-value="source.kind" :options="sources" aria-label="方案 B 来源"
                  @update:model-value="switchSource" />
              </div>
              <small v-if="missingRank && hasInventory" class="scenario-hint">上次优化方案已失效，请先在工作台重新选盘。</small>
              <div v-if="source.kind === 'driveDisc'" class="disc-grid">
                <button v-for="(disc, i) in source.slots" :key="i" type="button" class="choice disc-choice"
                  :disabled="!hasInventory" :data-testid="'scenario-slot-' + (i + 1)" @click="slot = i + 1">
                  <b>{{ i + 1 }}</b>
                  <template v-if="disc">
                    <img v-if="sets.get(disc.setId)" :src="thumbnailForDriveDiscSet(sets.get(disc.setId))" width="32" height="32" alt="">
                    <span>{{ labelOf(sets.get(disc.setId)) }}<small>{{ statLabel(disc.mainStat.stat, catalog.meta) }}
                      {{ formatStoredStatValue(disc.mainStat.stat, disc.mainStat.value) }}</small></span>
                  </template>
                  <template v-else><Plus :size="15" />选择驱动盘</template>
                </button>
              </div>
              <CustomPanelInputCard v-else :draft-editor="editor" :catalog="catalog.catalog" :meta="catalog.meta"
                :selected-agent="agent" :drive-disc-sets="catalog.displayDriveDiscSets" :can-import-from-equipped="false"
                @toggle-set-picker="setOpen = $event" @open-four-piece-trigger="triggerOpen = true" />
            </template>
            <template v-else>
              <button class="team-bar choice" type="button" data-testid="scenario-team" :disabled="legacyTeam" @click="teamOpen = true">
                <Users :size="16" /><b>队友</b>
                <span>{{ legacyTeam ? "请先在工作台整理旧版队伍" : teamNames || "暂无队友" }}</span>
                <b v-if="!legacyTeam">调整</b><ChevronRight :size="15" />
              </button>
            </template>
          </section>
          <ScenarioDetails v-if="!blocked && comparison?.total && base && candidate" :comparison="comparison" :a="base" :b="candidate"
            :events="active === 'details' && editing" :changed-only="changedOnly" @filter="changedOnly = $event" @inspect="inspecting = $event" />
        </div>
      </div>
    </div>
    <template #footer>
      <div v-if="error" class="scenario-banner scenario-banner--error scenario-foot-error" role="alert" data-testid="scenario-error">{{ error }}</div>
      <div class="scenario-foot">
        <span v-if="busy || theory" class="scenario-foot-note">{{ busy ? "核对中…" : "含属性试算，仅可对比" }}</span>
        <NButton v-if="editing" size="small" data-testid="scenario-reset" @click="reset"><template #icon><RotateCcw :size="13" /></template>重置 B</NButton>
        <NButton v-if="confirming" size="small" @click="confirming = false">取消</NButton>
        <NButton v-else-if="pendingRead" size="small" :disabled="busy" @click="reloadPage">刷新核对</NButton>
        <NButton v-else size="small" data-testid="scenario-end" :disabled="busy" @click="emit('close')">结束对比</NButton>
        <NButton v-if="pendingRead" data-testid="scenario-retry-read" size="small" type="primary" :loading="busy" @click="commit()">重试读取</NButton>
        <NButton v-else-if="applied" size="small" type="primary" :loading="busy" data-testid="scenario-restore" @click="commit(true)">恢复原配置</NButton>
        <NButton v-else size="small" type="primary" data-testid="scenario-apply" :disabled="!canApply" :loading="busy"
          @click="apply">{{ confirming ? "确认应用" : "应用 B" }}</NButton>
      </div>
    </template>
  </NModal>

  <ScenarioRankPicker v-if="ranking" :initial="initial" :inventory-ready="inventoryReady" @close="ranking = undefined" @select="chooseRank" />
  <DriveDiscPickerModal v-if="slot && source.kind === 'driveDisc'" :show="true" :slot="slot"
    :discs="hasInventory ? inventory.driveDiscs : []" :selected-id="String(source.slots[slot - 1]?.id ?? '')"
    :drive-disc-sets="catalog.displayDriveDiscSets" :meta="catalog.meta" :agents="catalog.displayAgents"
    :target-agent-id="build.agentId" inventory-in-new-tab surface="scenario-picker"
    @select="updateSlot" @clear="updateSlot(null)" @update:show="slot = 0" />
  <CustomFourPieceTriggerModal v-if="triggerOpen && panel" v-model:show="triggerOpen"
    :drive-disc-set="sets.get(panel.fourPieceSetId)" :runtime-inputs="panel.fourPieceRuntimeInputs"
    @save="value => Object.assign(panel!.fourPieceRuntimeInputs, value)" />
  <BuffPickerModal v-if="teamOpen" v-model:show="teamOpen" scope="team" modal-title="调整方案 B 队友"
    :buffs="catalog.combatBuffs" :meta="catalog.meta" :drive-disc-sets="catalog.displayDriveDiscSets"
    :allowed-categories="['teammate', 'teammateWEngine', 'teammateDriveDisc']"
    :selected-ids="selectedIds" :default-ids="defaultBuffIdsForBuild(build, catalog.meta)"
    :added-buffs="build.addedBuffs" :runtime-inputs="build.runtimeInputs" :buff-picker-state="pickerState"
    :agent-id="build.agentId" :core-skill-level="String(build.coreSkillLevel)" :cinema-level="build.cinemaLevel"
    :potential-level="build.potentialLevel" :w-engine-id="build.wEngineId" :w-engine-modification-level="build.wEngineModificationLevel"
    :in-combat-panel="candidate?.status === 'ready' ? candidate.result.inCombat.panel : null"
    :out-of-combat-panel="editor.outOfCombat?.panel" :teammate-sources="teamSources" @apply="changeTeam" />
</template>

<style scoped>
.scenario-body { display:flex; flex-direction:column; gap:10px; container:scenario / inline-size; min-width:0; min-height:0; flex:1; color:var(--app-text); }
.scenario-summary { flex:0 0 auto; display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); background:var(--app-panel-muted); border:1px solid var(--app-border); border-radius:10px; overflow:hidden; }
.side { min-width:0; display:flex; flex-direction:column; gap:4px; padding:9px 14px; }
.side + .side { border-left:1px solid var(--app-border); }
.side-title { display:flex; align-items:center; gap:5px; min-width:0; font-size:12px; color:var(--app-muted); line-height:1.3; }
.side-badge { flex:0 0 auto; display:inline-grid; place-items:center; min-width:18px; height:17px; padding:0 4px; border-radius:4px; border:1px solid var(--app-border); background:var(--app-panel); color:var(--app-text-secondary); font-family:var(--app-font-num); font-size:11px; font-weight:800; line-height:1; }
.side--b .side-badge { border-color:var(--app-accent-surface-border); background:var(--app-accent-surface); color:var(--app-blue-strong); }
.side-name,.side-delta-label { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.side-name { flex:1 1 auto; }
.side-delta-label { display:block; font-size:12px; color:var(--app-muted); line-height:1.3; }
.side-value { font-family:var(--app-font-num); font-size:clamp(18px, 2.4cqi, 22px); font-weight:800; line-height:1.15; font-variant-numeric:tabular-nums; white-space:nowrap; letter-spacing:-0.01em; }
.side-delta-values { display:flex; align-items:baseline; flex-wrap:wrap; gap:2px 8px; min-width:0; }
.side-delta-abs { font-family:var(--app-font-num); font-size:12.5px; font-variant-numeric:tabular-nums; color:var(--app-text-secondary); white-space:nowrap; }
.side-actions,.scenario-head,.scenario-foot,.choice { display:flex; align-items:center; gap:8px; }
.side-actions,.scenario-head,.scenario-foot { flex-wrap:wrap; }
.side-actions { gap:4px 5px; margin-top:2px; }
.side-actions button { display:inline-flex; align-items:center; justify-content:center; min-height:24px; padding:0 7px; border:1px solid var(--app-border); border-radius:5px; background:var(--app-panel); color:var(--app-text-secondary); font:inherit; font-size:11.5px; font-weight:600; line-height:1; white-space:nowrap; cursor:pointer; transition:border-color .14s ease, color .14s ease, background-color .14s ease; }
.side-actions button:hover,.side-actions button.is-return { border-color:var(--app-accent-surface-border); background:var(--app-accent-surface); color:var(--app-blue-strong); }
.side-actions button:focus-visible,.scenario-tabs button:focus-visible,.choice:focus-visible { outline:2px solid var(--app-blue-strong); outline-offset:-2px; }
.scenario-tabs { flex:0 0 auto; display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); border-bottom:1px solid var(--app-border); }
.scenario-tabs button { background:none; font:inherit; cursor:pointer; border:none; min-height:36px; padding:0 4px; color:var(--app-text-secondary); font-size:13px; font-weight:600; border-bottom:2px solid transparent; transition:color .14s ease, background-color .14s ease, border-color .14s ease; }
.scenario-tabs button:hover,.scenario-tabs button[aria-pressed=true] { color:var(--app-blue-strong); background:var(--app-accent-surface); border-radius:7px 7px 0 0; }
.scenario-tabs button[aria-pressed=true] { border-color:var(--app-blue-strong); }
.scenario-banner { margin-bottom:8px; padding:7px 10px; border-radius:8px; border:1px solid var(--app-border); font-size:12.5px; line-height:1.45; overflow-wrap:anywhere; }
.scenario-banner--error { border-color:var(--app-red-line); background:var(--app-red-soft); color:var(--app-red-strong); }
.scenario-banner--warn { border-color:var(--app-amber-line); background:var(--app-amber-soft); color:var(--app-amber-strong); }
.scenario-banner--ok { border-color:var(--app-accent-surface-border); background:var(--app-accent-surface); color:var(--app-blue-strong); }
.scenario-foot-error { margin-bottom:8px; }
.scenario-hint { display:block; color:var(--app-muted); font-size:12px; }
.scenario-scroll { padding:0 4px 8px 0; font-size:13px; }
.workspace { display:grid; align-items:start; grid-template-columns:minmax(0,1.65fr) minmax(0,1fr); gap:18px; }
.workspace.full { grid-template-columns:minmax(0,1fr); }
.edit-area { display:grid; gap:10px; min-width:0; grid-template-columns:minmax(0,1fr); }
.gain,.team-bar b:last-of-type { color:var(--app-blue-strong); }
.loss { color:var(--app-red-strong); }
.scenario-foot { justify-content:flex-end; }
.scenario-foot-note { margin-right:auto; font-size:12px; color:var(--app-muted); min-width:0; overflow-wrap:anywhere; }
.scenario-head { justify-content:space-between; min-height:26px; }
.scenario-head h3 { margin:0; font-size:14px; }
.disc-grid { display:grid; gap:8px; grid-template-columns:repeat(2,minmax(0,1fr)); }
.choice { background:var(--app-panel); border:1px solid var(--app-border); border-radius:8px; font:inherit; font-size:13px; color:inherit; cursor:pointer; padding:9px 8px; justify-content:center; }
.choice:hover:enabled { background:var(--app-accent-surface); border-color:var(--app-accent-surface-border); color:var(--app-blue-strong); }
.choice:disabled { cursor:default; opacity:.6; }
.disc-choice { text-align:left; min-height:58px; justify-content:flex-start; }
.disc-choice b { color:var(--app-muted); }
.disc-choice img { border-radius:50%; }
.disc-choice span { min-width:0; }
.disc-choice small { display:block; font-size:12px; color:var(--app-muted); white-space:normal; overflow-wrap:anywhere; }
.team-bar { justify-content:flex-start; padding:12px; }
.team-bar span { flex:1; min-width:0; text-align:left; color:var(--app-text-secondary); overflow-wrap:anywhere; }
@container scenario (max-width:810px) {
  .workspace { grid-template-columns:minmax(0,1fr); }
}
@container scenario (max-width:560px) {
  .scenario-body { gap:8px; }
  .scenario-summary { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .side { padding:8px 9px; gap:3px; }
  .side--delta { grid-column:1 / -1; flex-direction:row; align-items:center; justify-content:space-between; gap:4px 10px; padding:7px 9px; border-left:0; border-top:1px solid var(--app-border); background:color-mix(in srgb, var(--app-panel) 45%, var(--app-panel-muted)); }
  .side-value { font-size:clamp(14px, 5cqi, 17px); }
  .side--delta .side-value { font-size:clamp(14px, 4.8cqi, 16px); }
  .side--delta .side-delta-values { justify-content:flex-end; gap:2px 6px; }
  .side-delta-abs { font-size:12px; }
  .side-actions { gap:4px; }
  .side-actions button { min-height:26px; padding:0 6px; font-size:11px; }
  .disc-choice img { display:none; }
  .choice,.scenario-tabs button { font-size:12px; gap:5px; }
  .scenario-tabs button { min-height:34px; }
}
@media (max-width:460px) {
  .scenario-foot { gap:5px; }
  .scenario-foot-note { flex-basis:100%; }
  .scenario-foot :deep(.n-button) { padding:0 7px; font-size:12px; }
}
</style>

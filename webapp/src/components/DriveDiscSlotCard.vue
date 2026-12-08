<script setup lang="ts">
import { computed } from "vue"
import { resolveDriveDiscDisplaySetName } from "@core/inventory-model.js"
import { NButton, NTag } from "naive-ui"
import { Ban, LockKeyhole, Plus } from "lucide-vue-next"
import DriveDiscSourceTags from "@/components/DriveDiscSourceTags.vue"
import { driveDiscUsageStateForAgent } from "@core/inventory-model.js"
import { fallbackIcon, thumbnailForDriveDiscSet } from "@/utils/assets"
import { driveDiscAdditionalRollText } from "@/utils/driveDiscSubstats"
import { contributionLabel, type DriveDiscContribution } from "@/utils/driveDiscContribution"
import { formatStoredStatValue, labelOf, storedStatLabel } from "@/utils/format"

const props = withDefaults(defineProps<{
  slot: number
  disc?: any | null
  driveDiscSets?: any[]
  meta?: any
  agents?: any[]
  targetAgentId?: string
  interactive?: boolean
  statLayout?: "compact" | "vertical"
  missingReference?: boolean
  showSequence?: boolean
  showReservation?: boolean
  reservationAction?: boolean
  reservationBusy?: boolean
  showExclusion?: boolean
  exclusionAction?: boolean
  exclusionBusy?: boolean
  currentReservationPrefix?: string
  emptyHint?: string
  /** 去掉这张盘后目标值的变化，由计算页在后台算出 */
  contribution?: DriveDiscContribution | null
}>(), {
  disc: null,
  driveDiscSets: () => [],
  agents: () => [],
  targetAgentId: "",
  interactive: false,
  statLayout: "compact",
  missingReference: false,
  showSequence: false,
  showReservation: false,
  reservationAction: false,
  reservationBusy: false,
  showExclusion: false,
  exclusionAction: false,
  exclusionBusy: false,
  currentReservationPrefix: "当前角色",
  emptyHint: "可在自选模式选择已有驱动盘",
  contribution: null,
})

const emit = defineEmits<{
  select: [slot: number]
  toggleReservation: [disc: any]
  toggleExclusion: [disc: any]
}>()

const driveDiscSet = computed(() => {
  const byId = props.driveDiscSets.find(set => set.id === props.disc?.setId)
  if (byId) return byId
  const setName = String(props.disc?.setName ?? "").trim()
  const byName = setName
    ? props.driveDiscSets.find(set => labelOf(set) === setName || set?.name?.zhCN === setName || set?.name?.en === setName)
    : null
  return byName ?? {
    id: String(props.disc?.setId ?? ""),
    name: { zhCN: setName || String(props.disc?.setId ?? "未知套装") },
    images: {},
  }
})

const setName = computed(() => resolveDriveDiscDisplaySetName(props.disc, labelOf(driveDiscSet.value)))
const title = computed(() => {
  if (props.disc) return `${props.slot}号位 · ${setName.value}`
  return `${props.slot}号位 · ${props.missingReference ? "驱动盘已缺失" : "未选择"}`
})
const detail = computed(() => {
  if (props.disc) return statText(props.disc.mainStat)
  return props.missingReference ? "此预设引用的驱动盘已不在当前库存" : "空槽位"
})
const secondary = computed(() => {
  if (!props.disc) return props.missingReference ? "请重新选择当前号位" : props.emptyHint
  return (props.disc.subStats ?? []).map((stat: any) => subStatText(stat)).join(" / ") || "无副词条"
})
const verticalSubStats = computed(() => Array.isArray(props.disc?.subStats) ? props.disc.subStats.slice(0, 4) : [])
const importantSubStatKeys = computed(() => {
  const targetId = String(props.targetAgentId ?? "").trim()
  if (!targetId) return new Set<string>()
  const pool = Array.isArray(props.meta?.agents) ? props.meta.agents : props.agents
  const target = (pool ?? []).find((item: any) => item?.id === targetId)
  const values = Array.isArray(target?.importantSubStats) ? target.importantSubStats : []
  return new Set<string>(values.filter(Boolean).map(String))
})
const rarityLevel = computed(() => {
  if (!props.disc) return ""
  const rarity = props.disc.rarity ? String(props.disc.rarity) : "-"
  const level = Number(props.disc.level)
  return `${rarity}${Number.isFinite(level) ? ` +${level}` : ""}`
})
const reservation = computed(() => {
  const ownerId = String(props.disc?.reservedForAgentId ?? "").trim()
  if (!ownerId) return { label: "公共", type: "default" as const, state: "public" }
  const owner = props.agents.find(agent => agent.id === ownerId)
  const ownerName = labelOf(owner)
  if (!owner) return { label: `未知角色（${ownerId}）`, type: "warning" as const, state: "unknown" }
  if (ownerId === props.targetAgentId) {
    return { label: `${props.currentReservationPrefix} · ${ownerName}`, type: "success" as const, state: "current" }
  }
  return { label: `其他角色 · ${ownerName}`, type: "error" as const, state: "other" }
})
const targetAgentName = computed(() => {
  const target = props.agents.find(agent => agent.id === props.targetAgentId)
  return target ? labelOf(target) : props.targetAgentId ? `未知角色（${props.targetAgentId}）` : "当前角色"
})
const reservationActionLabel = computed(() => {
  if (reservation.value.state === "current") return `解除${targetAgentName.value}专属`
  if (reservation.value.state === "public") return `锁定给${targetAgentName.value}`
  return `转移给${targetAgentName.value}`
})
const usage = computed(() => driveDiscUsageStateForAgent(props.disc, props.targetAgentId))
const usageTag = computed(() => {
  if (!props.showExclusion) return reservation.value
  if (usage.value.state === "excluded-explicit") {
    return { label: `${targetAgentName.value}已排除`, type: "error" as const, state: usage.value.state }
  }
  if (usage.value.state === "excluded-by-reservation") {
    return { label: `已排除 · ${reservation.value.label}`, type: "warning" as const, state: usage.value.state }
  }
  return { ...reservation.value, state: usage.value.state }
})
const exclusionActionLabel = computed(() => {
  if (usage.value.state === "excluded-explicit") return `取消${targetAgentName.value}排除`
  if (usage.value.state === "excluded-by-reservation") return `${reservation.value.label}，已自动排除`
  if (usage.value.state === "reserved-current") return `解除锁定并为${targetAgentName.value}排除`
  return `为${targetAgentName.value}排除此盘`
})
const exclusionDisabled = computed(() => props.exclusionBusy || usage.value.state === "excluded-by-reservation")

function statText(stat: any) {
  return `${statLabel(stat)} ${statValue(stat)}`
}

function subStatText(stat: any) {
  const additionalRollText = additionalRollTextFor(stat)
  return `${statLabel(stat)}${additionalRollText ? ` ${additionalRollText}` : ""} ${statValue(stat)}`
}

function statLabel(stat: any) {
  if (!stat?.stat) return "-"
  return storedStatLabel(String(stat.stat), String(stat.mode ?? ""), props.meta)
}

function statValue(stat: any) {
  if (!stat?.stat) return "-"
  return formatStoredStatValue(String(stat.stat), stat.value, String(stat.mode ?? ""))
}

function additionalRollTextFor(stat: any) {
  return driveDiscAdditionalRollText(stat?.stat, stat?.value, props.meta, props.disc?.rarity)
}

function isImportantSubStat(stat: any) {
  const key = String(stat?.stat ?? "").trim()
  return Boolean(key) && importantSubStatKeys.value.has(key)
}

// 角色配置了重要副词条时，其余副词条弱化显示
function isMinorSubStat(stat: any) {
  return importantSubStatKeys.value.size > 0 && !isImportantSubStat(stat)
}

const showAddPlaceholder = computed(() => !props.disc && !props.missingReference && props.interactive)
const contributionBadge = computed(() => (props.disc ? contributionLabel(props.contribution) : null))
function choose() {
  if (props.interactive) emit("select", props.slot)
}

function toggleReservation() {
  if (props.disc && props.reservationAction && props.targetAgentId && !props.reservationBusy) {
    emit("toggleReservation", props.disc)
  }
}

function toggleExclusion() {
  if (props.disc && props.exclusionAction && props.targetAgentId && !exclusionDisabled.value) {
    emit("toggleExclusion", props.disc)
  }
}
</script>

<template>
  <article
    class="disc-slot-card"
    :class="{
      'disc-slot-card-empty': !disc,
      'disc-slot-card-missing': missingReference,
      'disc-slot-card-manual': interactive,
      'disc-slot-card-vertical': statLayout === 'vertical',
      'disc-slot-card-conflict': showReservation && ['other', 'unknown'].includes(reservation.state),
    }"
    :role="interactive ? 'button' : undefined"
    :tabindex="interactive ? 0 : undefined"
    :data-slot="slot"
    :data-reservation-state="showReservation && disc ? reservation.state : undefined"
    :data-usage-state="showExclusion && disc ? usage.state : undefined"
    :data-stat-layout="statLayout"
    @click="choose"
    @keydown.enter.prevent="choose"
    @keydown.space.prevent="choose"
  >
    <span class="disc-slot-card-icon">
      <span v-if="showAddPlaceholder" class="disc-slot-card-add" aria-hidden="true"><Plus :size="22" /></span>
      <img v-else :src="disc ? thumbnailForDriveDiscSet(driveDiscSet) : fallbackIcon" alt="" loading="lazy" decoding="async">
    </span>
    <div class="disc-slot-card-copy">
      <strong>{{ title }}</strong>
      <dl v-if="statLayout === 'vertical' && disc" class="disc-slot-card-stats">
        <div class="disc-slot-card-stat-row disc-slot-card-main-stat">
          <dt>{{ statLabel(disc.mainStat) }}</dt>
          <dd>{{ statValue(disc.mainStat) }}</dd>
        </div>
        <div
          v-for="(stat, index) in verticalSubStats"
          :key="`${String(stat?.stat ?? 'unknown')}-${String(stat?.mode ?? '')}-${index}`"
          class="disc-slot-card-stat-row disc-slot-card-sub-stat"
          :class="{ 'disc-slot-card-sub-stat-important': isImportantSubStat(stat), 'disc-slot-card-sub-stat-minor': isMinorSubStat(stat) }"
        >
          <dt>
            {{ statLabel(stat) }}
            <span
              v-if="additionalRollTextFor(stat)"
              class="disc-slot-card-sub-stat-rolls"
              :class="{ 'disc-slot-card-sub-stat-rolls-important': isImportantSubStat(stat) }"
            >{{ additionalRollTextFor(stat) }}</span>
          </dt>
          <dd>{{ statValue(stat) }}</dd>
        </div>
        <div v-if="verticalSubStats.length === 0" class="disc-slot-card-no-substats">无副词条</div>
      </dl>
      <div v-else-if="statLayout === 'vertical'" class="disc-slot-card-stats disc-slot-card-stats-empty">
        <span>{{ detail }}</span>
        <small>{{ secondary }}</small>
      </div>
      <template v-else>
        <span>{{ detail }}</span>
        <small>{{ secondary }}</small>
      </template>
      <DriveDiscSourceTags v-if="disc" :disc="disc" :show-scanner-sequence="showSequence" />
    </div>
    <div class="disc-slot-card-meta">
      <div v-if="disc && targetAgentId && (reservationAction || exclusionAction)" class="disc-slot-card-actions">
        <NButton
          v-if="reservationAction"
          class="disc-restriction-button disc-reservation-button"
          :class="`disc-reservation-button-${reservation.state}`"
          circle
          secondary
          :type="reservation.state === 'current' ? 'primary' : ['other', 'unknown'].includes(reservation.state) ? 'warning' : 'default'"
          :loading="reservationBusy"
          :disabled="reservationBusy || exclusionBusy"
          :title="reservationActionLabel"
          :aria-label="reservationActionLabel"
          @click.stop="toggleReservation"
          @keydown.stop
        >
          <template #icon><LockKeyhole :size="17" /></template>
        </NButton>
        <NButton
          v-if="showExclusion && exclusionAction"
          class="disc-restriction-button disc-exclusion-button"
          :class="`disc-exclusion-button-${usage.state}`"
          circle
          secondary
          :type="usage.state === 'excluded-explicit' ? 'error' : usage.state === 'excluded-by-reservation' ? 'warning' : 'default'"
          :loading="exclusionBusy"
          :disabled="exclusionDisabled || reservationBusy"
          :title="exclusionActionLabel"
          :aria-label="exclusionActionLabel"
          @click.stop="toggleExclusion"
          @keydown.stop
        >
          <template #icon><Ban :size="17" /></template>
        </NButton>
      </div>
      <span
        v-if="contributionBadge"
        class="disc-slot-card-contribution"
        :class="`is-${contributionBadge.tone}`"
        :title="contributionBadge.title"
        data-testid="disc-contribution"
      >{{ contributionBadge.text }}</span>
      <NTag v-if="disc" round>{{ rarityLevel }}</NTag>
      <NTag v-if="showReservation && disc" :type="usageTag.type" size="small" round>
        {{ usageTag.label }}
      </NTag>
      <NButton v-if="interactive" size="tiny" @click.stop="choose">
        {{ disc ? "更换" : "选择" }}
      </NButton>
    </div>
  </article>
</template>

<style scoped>
.disc-slot-card {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  min-width: 0;
  min-height: 112px;
  padding: 10px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel);
}

.disc-slot-card {
  transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
}

/* 空槽位用虚线框，与已装备的实线卡片区分 */
.disc-slot-card-empty {
  border-style: dashed;
  border-color: var(--app-border-strong);
  background: var(--app-panel-muted);
}

.disc-slot-card-empty .disc-slot-card-copy strong {
  color: var(--app-text-secondary, #334155);
}

.disc-slot-card-add {
  display: grid;
  width: 48px;
  height: 48px;
  place-items: center;
  border: 1px dashed var(--app-border-strong);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
  color: var(--app-muted);
  transition: color 0.15s ease, border-color 0.15s ease, background-color 0.15s ease;
}

.disc-slot-card-manual:hover .disc-slot-card-add,
.disc-slot-card-manual:focus-visible .disc-slot-card-add {
  border-color: var(--app-blue, #2f7df6);
  background: var(--app-blue-soft, #edf4ff);
  color: var(--app-blue-strong, #1d5fd6);
}

.disc-slot-card-sub-stat-minor dt,
.disc-slot-card-sub-stat-minor dd {
  color: var(--app-faint);
}

@media (prefers-reduced-motion: reduce) {
  .disc-slot-card,
  .disc-slot-card-add {
    transition: none;
  }
}

.disc-slot-card-missing,
.disc-slot-card-conflict {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
}

.disc-slot-card-manual {
  cursor: pointer;
}

.disc-slot-card-manual:hover,
.disc-slot-card-manual:focus-visible {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  outline: none;
}

.disc-slot-card-icon {
  position: relative;
  display: block;
  width: 48px;
  height: 48px;
}

.disc-slot-card img {
  width: 48px;
  height: 48px;
  object-fit: contain;
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.disc-slot-card-actions {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 32px;
  gap: 6px;
  min-width: 70px;
  justify-content: end;
}

.disc-restriction-button {
  width: 32px;
  height: 32px;
  min-width: 32px;
  border: 1px solid var(--app-border);
}

.disc-reservation-button-public {
  background: var(--app-panel);
  color: var(--app-blue);
}

.disc-reservation-button-current {
  color: #fff;
}

.disc-reservation-button-other,
.disc-reservation-button-unknown {
  background: var(--app-amber-soft);
}

.disc-exclusion-button-excluded-explicit {
  color: #fff;
  background: #d03050;
}

.disc-exclusion-button-excluded-by-reservation {
  color: var(--app-amber-strong);
  background: var(--app-amber-soft);
}

.disc-slot-card-copy {
  display: grid;
  min-width: 0;
  gap: 3px;
}

.disc-slot-card-copy strong {
  color: var(--app-text);
  font-size: 13px;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.disc-slot-card-copy span,
.disc-slot-card-copy small {
  color: var(--app-muted);
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.disc-slot-card-copy span {
  font-size: 12px;
  font-weight: 700;
}

.disc-slot-card-copy small {
  font-size: 11px;
}

.disc-slot-card-stats {
  display: grid;
  align-content: start;
  gap: 2px;
  min-width: 0;
  min-height: 102px;
  margin: 2px 0 0;
}

.disc-slot-card-stat-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) max-content;
  align-items: start;
  gap: 8px;
  min-width: 0;
  min-height: 18px;
  line-height: 1.35;
}

.disc-slot-card-stat-row dt,
.disc-slot-card-stat-row dd {
  min-width: 0;
  margin: 0;
  font-size: 11px;
}

.disc-slot-card-stat-row dt {
  color: var(--app-muted);
  overflow-wrap: anywhere;
}

.disc-slot-card-stat-row dd {
  color: var(--app-text);
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.disc-slot-card-sub-stat-important dt {
  color: var(--app-highlight);
  font-weight: 700;
}

.disc-slot-card-sub-stat-rolls {
  margin-left: 4px;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}

.disc-slot-card-copy .disc-slot-card-sub-stat-rolls-important {
  color: var(--app-highlight);
}

.disc-slot-card-main-stat {
  padding-bottom: 3px;
  margin-bottom: 1px;
  border-bottom: 1px solid var(--app-border);
}

.disc-slot-card-main-stat dt,
.disc-slot-card-main-stat dd {
  font-size: 12px;
  font-weight: 700;
}

.disc-slot-card-no-substats {
  color: var(--app-muted);
  line-height: 1.35;
}

.disc-slot-card-stats-empty {
  align-content: center;
}

.disc-slot-card-stats-empty span,
.disc-slot-card-stats-empty small {
  overflow-wrap: anywhere;
}

.disc-slot-card-copy :deep(.drive-disc-source-tags) {
  margin-top: 2px;
}

.disc-slot-card-meta {
  display: grid;
  justify-items: end;
  gap: 6px;
  max-width: 170px;
}

.disc-slot-card-meta :deep(.n-tag__content) {
  max-width: 150px;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: right;
}

.disc-slot-card-meta :deep(.n-tag) {
  max-width: 100%;
  height: auto;
  min-height: 24px;
}

@media (max-width: 480px) {
  .disc-slot-card {
    grid-template-columns: 44px minmax(0, 1fr);
  }

  .disc-slot-card img {
    width: 42px;
    height: 42px;
  }

  .disc-slot-card-icon {
    width: 42px;
    height: 42px;
  }

  .disc-slot-card-meta {
    grid-column: 2;
    grid-template-columns: auto auto;
    justify-content: start;
    justify-items: start;
    max-width: 100%;
  }

  .disc-slot-card-actions {
    grid-column: 1 / -1;
    justify-content: start;
  }

  .disc-slot-card-meta :deep(.n-tag__content) {
    text-align: left;
  }

  .disc-slot-card-stat-row {
    gap: 6px;
  }
}
.disc-slot-card-contribution {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  white-space: nowrap;
}

.disc-slot-card-contribution.is-positive {
  background: var(--app-green-soft, #e9f7f1);
  color: var(--app-green-strong, #087a55);
}

.disc-slot-card-contribution.is-negative {
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

</style>

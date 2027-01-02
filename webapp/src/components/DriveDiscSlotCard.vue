<script setup lang="ts">
import { computed } from "vue"
import { resolveDriveDiscDisplaySetName } from "@core/inventory-model.js"
import { NButton, NTag, NTooltip } from "naive-ui"
import { Ban, LockKeyhole, Plus } from "lucide-vue-next"
import DriveDiscSourceTags from "@/components/DriveDiscSourceTags.vue"
import { driveDiscUsageStateForAgent } from "@core/inventory-model.js"
import { fallbackIcon, thumbnailForDriveDiscSet } from "@/utils/assets"
import { driveDiscAdditionalRollText } from "@/utils/driveDiscSubstats"
import { formatStoredStatValue, labelOf, statLabel as discStatLabel } from "@/utils/format"

const props = withDefaults(defineProps<{
  slot: number
  disc?: any | null
  driveDiscSets?: readonly any[]
  meta?: any
  agents?: readonly any[]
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
  differsFromManual?: boolean
  manualDifferenceLabel?: string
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
  differsFromManual: false,
  manualDifferenceLabel: "与当前自选不一致",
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
  return discStatLabel(String(stat.stat), props.meta)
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
const manualDifferenceText = computed(() => String(props.manualDifferenceLabel ?? "").trim() || "与当前自选不一致")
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
    :data-differs-from-manual="disc && differsFromManual ? 'true' : undefined"
    :data-stat-layout="statLayout"
    @click="choose"
    @keydown.enter.prevent="choose"
    @keydown.space.prevent="choose"
  >
    <!-- 工作台黑胶左右分栏卡片（v3.1：左信息+左下操作 / 右 4 条竖排三列对齐，统一 116px 稳高） -->
    <template v-if="statLayout === 'vertical'">
      <div v-if="disc" class="disc-slot-card-copy disc-vinyl-split">
        <div class="disc-vinyl-left">
          <div class="disc-vinyl-head">
            <span class="disc-slot-card-badge disc-vinyl-slot-badge">{{ slot }}<span class="sr-only">号位</span></span>
            <span class="disc-vinyl-set-name" :title="title">{{ setName }}</span>
            <NTooltip v-if="differsFromManual" trigger="hover">
              <template #trigger>
                <button
                  type="button"
                  class="disc-slot-card-diff-indicator"
                  data-testid="disc-manual-diff-indicator"
                  :aria-label="manualDifferenceText"
                  @click.stop
                  @keydown.stop
                >
                  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5" />
                    <path d="M8 2 A6 6 0 0 0 8 14 Z" fill="currentColor" />
                  </svg>
                </button>
              </template>
              {{ manualDifferenceText }}
            </NTooltip>
            <span class="disc-vinyl-level num">{{ rarityLevel }}</span>
          </div>

          <div class="disc-vinyl-main">
            <span class="disc-slot-card-icon disc-vinyl-record">
              <img :src="thumbnailForDriveDiscSet(driveDiscSet)" alt="" loading="lazy" decoding="async">
            </span>
            <dl class="disc-vinyl-main-dl">
              <div class="disc-slot-card-stat-row disc-slot-card-main-stat">
                <dt :title="statLabel(disc.mainStat)">{{ statLabel(disc.mainStat) }}</dt>
                <dd class="num">{{ statValue(disc.mainStat) }}</dd>
              </div>
            </dl>
          </div>

          <div class="disc-vinyl-bottom">
            <div v-if="targetAgentId && (reservationAction || exclusionAction)" class="disc-slot-card-actions">
              <NButton
                v-if="reservationAction"
                class="disc-restriction-button disc-reservation-button"
                :class="[`disc-reservation-button-${reservation.state}`, { 'disc-restriction-button--labeled': !interactive }]"
                :circle="interactive"
                secondary
                :type="reservation.state === 'current' ? 'primary' : ['other', 'unknown'].includes(reservation.state) ? 'warning' : 'default'"
                :loading="reservationBusy"
                :disabled="reservationBusy || exclusionBusy"
                :title="reservationActionLabel"
                :aria-label="reservationActionLabel"
                @click.stop="toggleReservation"
                @keydown.stop
              >
                <template #icon><LockKeyhole :size="12" /></template>
                <span v-if="!interactive" class="disc-restriction-label">{{ reservation.state === 'current' ? '已锁' : '锁定' }}</span>
              </NButton>
              <NButton
                v-if="showExclusion && exclusionAction"
                class="disc-restriction-button disc-exclusion-button"
                :class="[`disc-exclusion-button-${usage.state}`, { 'disc-restriction-button--labeled': !interactive }]"
                :circle="interactive"
                secondary
                :type="usage.state === 'excluded-explicit' ? 'error' : usage.state === 'excluded-by-reservation' ? 'warning' : 'default'"
                :loading="exclusionBusy"
                :disabled="exclusionDisabled || reservationBusy"
                :title="exclusionActionLabel"
                :aria-label="exclusionActionLabel"
                @click.stop="toggleExclusion"
                @keydown.stop
              >
                <template #icon><Ban :size="12" /></template>
                <span v-if="!interactive" class="disc-restriction-label">{{ usage.state === 'excluded-explicit' ? '已排' : '排除' }}</span>
              </NButton>
            </div>
            <NButton v-if="interactive" size="tiny" quaternary class="disc-vinyl-replace-btn" @click.stop="choose">
              更换
            </NButton>
            <NTag
              v-if="showReservation && usageTag.state !== 'public' && usageTag.state !== 'available'"
              :type="usageTag.type"
              size="small"
              round
              class="disc-vinyl-status-tag"
              :title="usageTag.label"
            >
              {{ usageTag.label }}
            </NTag>
          </div>
        </div>

        <dl class="disc-slot-card-stats disc-vinyl-right" aria-label="副词条">
          <div
            v-for="(stat, index) in verticalSubStats"
            :key="`${String(stat?.stat ?? 'unknown')}-${String(stat?.mode ?? '')}-${index}`"
            class="disc-slot-card-stat-row disc-slot-card-sub-stat"
            :class="{ 'disc-slot-card-sub-stat-important': isImportantSubStat(stat), 'disc-slot-card-sub-stat-minor': isMinorSubStat(stat) }"
          >
            <dt :title="statLabel(stat)">{{ statLabel(stat) }}</dt>
            <span
              v-if="additionalRollTextFor(stat)"
              class="disc-slot-card-sub-stat-rolls"
              :class="{ 'disc-slot-card-sub-stat-rolls-important': isImportantSubStat(stat) }"
            >{{ additionalRollTextFor(stat) }}</span>
            <span v-else class="disc-slot-card-sub-stat-rolls-spacer" aria-hidden="true"></span>
            <dd class="num">{{ statValue(stat) }}</dd>
          </div>
          <div v-if="verticalSubStats.length === 0" class="disc-slot-card-no-substats">无副词条</div>
        </dl>
      </div>

      <div v-else class="disc-vinyl-empty-wrap">
        <div class="disc-vinyl-head">
          <span class="disc-slot-card-badge disc-vinyl-slot-badge">{{ slot }}<span class="sr-only">号位</span></span>
          <span class="disc-vinyl-set-name">{{ missingReference ? "驱动盘已缺失" : "空槽位" }}</span>
          <NButton v-if="interactive" size="tiny" quaternary class="disc-vinyl-replace-btn" @click.stop="choose">
            选择
          </NButton>
        </div>
        <div class="disc-slot-card-copy disc-vinyl-empty-body">
          <span class="disc-slot-card-icon disc-vinyl-record">
            <span v-if="showAddPlaceholder" class="disc-slot-card-add" aria-hidden="true"><Plus :size="18" /></span>
            <img v-else :src="fallbackIcon" alt="" loading="lazy" decoding="async">
          </span>
          <div class="disc-slot-card-stats disc-slot-card-stats-empty">
            <strong>{{ detail }}</strong>
            <small>{{ secondary }}</small>
          </div>
        </div>
      </div>
    </template>

    <!-- 仓库/预设紧致单行卡片（compact 模式保持原语义） -->
    <template v-else>
      <span class="disc-slot-card-icon">
        <span class="disc-slot-card-badge" aria-hidden="true">{{ slot }}</span>
        <span v-if="showAddPlaceholder" class="disc-slot-card-add" aria-hidden="true"><Plus :size="22" /></span>
        <img v-else :src="disc ? thumbnailForDriveDiscSet(driveDiscSet) : fallbackIcon" alt="" loading="lazy" decoding="async">
      </span>
      <div class="disc-slot-card-copy">
        <div class="disc-slot-card-heading">
          <strong>{{ title }}</strong>
          <NTooltip v-if="disc && differsFromManual" trigger="hover">
            <template #trigger>
              <button
                type="button"
                class="disc-slot-card-diff-indicator"
                data-testid="disc-manual-diff-indicator"
                :aria-label="manualDifferenceText"
                @click.stop
                @keydown.stop
              >
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5" />
                  <path d="M8 2 A6 6 0 0 0 8 14 Z" fill="currentColor" />
                </svg>
              </button>
            </template>
            {{ manualDifferenceText }}
          </NTooltip>
        </div>
        <span>{{ detail }}</span>
        <small>{{ secondary }}</small>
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
        <NTag v-if="disc" round>{{ rarityLevel }}</NTag>
        <NTag v-if="showReservation && disc" :type="usageTag.type" size="small" round>
          {{ usageTag.label }}
        </NTag>
        <NButton v-if="interactive" size="tiny" @click.stop="choose">
          {{ disc ? "更换" : "选择" }}
        </NButton>
      </div>
    </template>
  </article>
</template>

<style scoped>
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.disc-slot-card {
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  min-width: 0;
  min-height: 104px;
  padding: 10px;
  overflow: hidden;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-disc-bg, var(--app-panel));
  transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
}

/* 黑胶同心圆暗纹：极克制地呼应驱动盘唱片质感 */
.disc-slot-card::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: repeating-radial-gradient(circle at 12% 10%, transparent 0 7px, var(--app-disc-dial, rgba(148, 163, 184, 0.12)) 7px 8px);
  mask-image: linear-gradient(132deg, black, transparent 32%);
  opacity: 0.65;
}

.disc-slot-card-badge {
  position: absolute;
  top: -4px;
  left: -4px;
  z-index: 2;
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 20px;
  border: 1px solid var(--app-slot-border, transparent);
  border-radius: 5px;
  background: var(--app-slot-bg, #1e293b);
  color: var(--app-slot-ink, #ffffff);
  font-family: var(--app-font-num);
  font-size: 12px;
  font-weight: 800;
  line-height: 1;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
}

.disc-slot-card-manual:hover .disc-slot-card-badge,
.disc-slot-card-manual:focus-visible .disc-slot-card-badge {
  background: var(--app-accent, var(--app-blue));
  color: var(--app-accent-on, #ffffff);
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
  border-radius: 50%;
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
  .disc-slot-card-add,
  .disc-slot-card-diff-indicator {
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
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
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
  border-radius: 50%;
  background: transparent;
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
  color: var(--app-accent-on, #fff);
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

.disc-slot-card-heading {
  display: flex;
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
}

.disc-slot-card-copy strong {
  min-width: 0;
  color: var(--app-text);
  font-size: 13px;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.disc-slot-card-diff-indicator {
  display: inline-grid;
  flex: 0 0 auto;
  place-items: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--app-muted);
  cursor: help;
  transition: color 0.15s ease, background-color 0.15s ease;
}

.disc-slot-card-diff-indicator:hover,
.disc-slot-card-diff-indicator:focus-visible {
  color: var(--app-accent, var(--app-blue));
  background: var(--app-panel-muted);
}

.disc-slot-card-diff-indicator:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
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
  font-family: var(--app-font-num);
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

/* =========================================================================
 * 工作台黑胶左右分栏卡片样式（v3.1：左信息+左下操作 / 右 4 条竖排对齐，随视口高度 116~134px 同高）
 * ========================================================================= */
.disc-slot-card-vertical {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: center;
  height: calc(116px + 1.125 * var(--wb-breath, 0px));
  min-height: calc(116px + 1.125 * var(--wb-breath, 0px));
  padding: calc(8px + 0.125 * var(--wb-breath, 0px)) 10px;
  container-type: inline-size;
  container-name: disc-vinyl-card;
}

.disc-vinyl-split {
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.96fr);
  gap: 10px;
  height: 100%;
  min-width: 0;
  position: relative;
  z-index: 1;
}

.disc-vinyl-left {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  height: 100%;
  min-width: 0;
}

.disc-vinyl-head {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  min-width: 0;
}

.disc-vinyl-set-name {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--app-text-secondary);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.disc-vinyl-level {
  flex: 0 0 auto;
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}

.disc-vinyl-main {
  display: grid;
  grid-template-columns: calc(44px + 0.25 * var(--wb-breath, 0px)) minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  height: calc(46px + 0.5 * var(--wb-breath, 0px));
  min-width: 0;
}

.disc-slot-card-vertical .disc-vinyl-record {
  width: calc(44px + 0.25 * var(--wb-breath, 0px));
  height: calc(44px + 0.25 * var(--wb-breath, 0px));
  border-radius: 50%;
}

.disc-slot-card-vertical .disc-vinyl-record img,
.disc-slot-card-vertical .disc-vinyl-record .disc-slot-card-add {
  width: calc(44px + 0.25 * var(--wb-breath, 0px));
  height: calc(44px + 0.25 * var(--wb-breath, 0px));
  border-radius: 50%;
}

.disc-vinyl-main-dl {
  margin: 0;
  min-width: 0;
}

.disc-slot-card-vertical .disc-slot-card-main-stat {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 2px;
  min-height: 0;
  padding-bottom: 0;
  margin-bottom: 0;
  border-bottom: 0;
}

.disc-slot-card-vertical .disc-slot-card-main-stat dt {
  max-width: 100%;
  color: var(--app-text-secondary);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.disc-slot-card-vertical .disc-slot-card-main-stat dd {
  color: var(--app-text);
  font-size: 18px;
  font-weight: 800;
  line-height: 1.05;
}

/* 左下角操作区：锁 / 排 / 更换 + 极简状态标 */
.disc-vinyl-bottom {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  min-width: 0;
}

.disc-vinyl-bottom .disc-slot-card-actions {
  display: inline-flex;
  align-items: center;
  min-width: auto;
  gap: 4px;
  flex: 0 0 auto;
}

.disc-slot-card-vertical .disc-restriction-button {
  width: 24px;
  height: 24px;
  min-width: 24px;
  min-height: 24px;
  padding: 0;
  border-radius: 6px;
}

.disc-slot-card-vertical .disc-restriction-button--labeled {
  width: auto;
  min-width: 24px;
  padding: 0 7px;
  font-size: 11px;
  font-weight: 600;
}

.disc-slot-card-vertical .disc-restriction-button--labeled :deep(.n-button__icon) {
  margin-right: 3px;
}

.disc-slot-card-vertical .disc-restriction-label {
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  color: inherit;
  white-space: nowrap;
}

@container disc-vinyl-card (max-width: 318px) {
  .disc-slot-card-vertical .disc-restriction-button--labeled {
    width: 24px;
    padding: 0;
  }

  .disc-slot-card-vertical .disc-restriction-button--labeled :deep(.n-button__icon) {
    margin-right: 0;
  }

  .disc-slot-card-vertical .disc-restriction-label {
    display: none;
  }
}

.disc-vinyl-replace-btn {
  height: 24px;
  min-height: 24px;
  padding: 0 7px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
  font-size: 11px;
  font-weight: 650;
  color: var(--app-accent);
  white-space: nowrap;
  flex: 0 0 auto;
}

.disc-vinyl-status-tag {
  max-width: 112px;
  height: 20px;
  padding: 0 5px;
  font-size: 10px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 右侧 4 条副词条竖排（名称 / +强化 / 数值三列对齐） */
.disc-slot-card-vertical .disc-vinyl-right {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  height: 100%;
  margin: 0;
  padding-left: 10px;
  border-left: 1px solid var(--app-border);
  min-width: 0;
}

.disc-slot-card-vertical .disc-slot-card-sub-stat {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 24px 40px;
  align-items: baseline;
  column-gap: 5px;
  min-height: calc(22px + 0.25 * var(--wb-breath, 0px));
  height: calc(22px + 0.25 * var(--wb-breath, 0px));
  line-height: calc(22px + 0.25 * var(--wb-breath, 0px));
  min-width: 0;
}

.disc-slot-card-vertical .disc-slot-card-sub-stat dt {
  font-size: 11.5px;
  line-height: calc(22px + 0.25 * var(--wb-breath, 0px));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.disc-slot-card-vertical .disc-slot-card-sub-stat-rolls,
.disc-slot-card-vertical .disc-slot-card-sub-stat-rolls-spacer {
  display: inline-block;
  margin-left: 0;
  font-family: var(--app-font-num);
  font-size: 11px;
  font-weight: 700;
  line-height: calc(22px + 0.25 * var(--wb-breath, 0px));
  text-align: right;
  white-space: nowrap;
}

.disc-slot-card-vertical .disc-slot-card-sub-stat dd {
  font-size: 11.5px;
  line-height: calc(22px + 0.25 * var(--wb-breath, 0px));
  text-align: right;
}

@media (min-height: 860px) {
  .disc-vinyl-set-name {
    font-size: 12px;
  }

  .disc-slot-card-vertical .disc-slot-card-main-stat dt {
    font-size: 12px;
  }

  .disc-slot-card-vertical .disc-slot-card-main-stat dd {
    font-size: 19px;
  }

  .disc-slot-card-vertical .disc-slot-card-sub-stat dt,
  .disc-slot-card-vertical .disc-slot-card-sub-stat dd {
    font-size: 12.5px;
  }

  .disc-slot-card-vertical .disc-slot-card-sub-stat-rolls {
    font-size: 11.5px;
  }
}

.disc-slot-card-vertical .disc-slot-card-no-substats {
  font-size: 11.5px;
  margin: auto 0;
}

/* 空槽位与缺失槽位：同 116px 固定高，切换 0 跳动 */
.disc-vinyl-empty-wrap {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  height: 100%;
  min-width: 0;
  position: relative;
  z-index: 1;
}

.disc-vinyl-empty-body {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  min-width: 0;
}

.disc-slot-card-vertical .disc-slot-card-stats-empty {
  min-height: 0;
  gap: 1px;
  margin: 0;
}

.disc-slot-card-vertical .disc-slot-card-stats-empty strong {
  color: var(--app-text-secondary);
  font-size: 12px;
  font-weight: 700;
}

.disc-slot-card-vertical .disc-slot-card-stats-empty small {
  color: var(--app-muted);
  font-size: 11px;
}

.disc-slot-card-vertical .disc-vinyl-slot-badge,
.disc-slot-card-vertical .disc-slot-card-copy .disc-vinyl-slot-badge {
  position: relative;
  top: auto;
  left: auto;
  isolation: isolate;
  flex: 0 0 auto;
  width: 22px;
  height: 20px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--app-slot-ink, #ffffff);
  box-shadow: none;
  font-size: 12.5px;
  font-weight: 800;
  line-height: 1;
}

.disc-slot-card-vertical .disc-vinyl-slot-badge::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border: 1px solid var(--app-slot-border, transparent);
  border-radius: 5px;
  background: var(--app-slot-bg, #1e293b);
  transform: skewX(-8deg);
}

.disc-slot-card-vertical.disc-slot-card-manual:hover .disc-vinyl-slot-badge,
.disc-slot-card-vertical.disc-slot-card-manual:focus-visible .disc-vinyl-slot-badge,
.disc-slot-card-vertical.disc-slot-card-manual:hover .disc-slot-card-copy .disc-vinyl-slot-badge,
.disc-slot-card-vertical.disc-slot-card-manual:focus-visible .disc-slot-card-copy .disc-vinyl-slot-badge {
  background: transparent;
  color: var(--app-accent-on, #ffffff);
}

.disc-slot-card-vertical.disc-slot-card-manual:hover .disc-vinyl-slot-badge::before,
.disc-slot-card-vertical.disc-slot-card-manual:focus-visible .disc-vinyl-slot-badge::before {
  border-color: transparent;
  background: var(--app-accent, var(--app-blue));
}

.disc-slot-card-vertical .disc-vinyl-record img {
  border-radius: 50%;
  background: transparent;
  filter: drop-shadow(0 2px 5px rgba(15, 23, 42, 0.16));
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}

.disc-slot-card-vertical:hover .disc-vinyl-record img {
  transform: rotate(-6deg) scale(1.05);
}

/* 单卡内宽 <= 285px（外宽 ~305px，手机或 1281 极窄边）自动回退上下排版，保数值与操作完整 */
@container disc-vinyl-card (max-width: 285px) {
  .disc-vinyl-split {
    grid-template-columns: minmax(0, 1fr);
    gap: 5px;
    height: auto;
  }

  .disc-vinyl-left {
    gap: 4px;
    height: auto;
  }

  .disc-vinyl-main {
    height: 36px;
    grid-template-columns: 34px minmax(0, 1fr);
    gap: 6px;
  }

  .disc-slot-card-vertical .disc-vinyl-record,
  .disc-slot-card-vertical .disc-vinyl-record img,
  .disc-slot-card-vertical .disc-vinyl-record .disc-slot-card-add {
    width: 34px;
    height: 34px;
  }

  .disc-slot-card-vertical .disc-slot-card-main-stat {
    flex-direction: row;
    align-items: baseline;
    justify-content: space-between;
  }

  .disc-slot-card-vertical .disc-slot-card-main-stat dd {
    font-size: 15px;
  }

  .disc-slot-card-vertical .disc-vinyl-right {
    border-left: 0;
    border-top: 1px solid var(--app-border);
    padding-left: 0;
    padding-top: 4px;
    height: auto;
    gap: 1px;
  }

  .disc-slot-card-vertical .disc-slot-card-sub-stat {
    height: 17px;
    min-height: 17px;
    line-height: 17px;
    font-size: 11px;
  }

  .disc-slot-card-vertical .disc-slot-card-sub-stat dt,
  .disc-slot-card-vertical .disc-slot-card-sub-stat dd,
  .disc-slot-card-vertical .disc-slot-card-sub-stat-rolls,
  .disc-slot-card-vertical .disc-slot-card-sub-stat-rolls-spacer {
    line-height: 17px;
  }
}

@media (max-width: 760px) {
  .disc-slot-card-vertical {
    height: auto;
    min-height: 150px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .disc-vinyl-record img {
    transition: none;
  }

  .disc-slot-card-vertical:hover .disc-vinyl-record img {
    transform: none;
  }
}

@media (max-width: 480px) {
  .disc-slot-card:not(.disc-slot-card-vertical) {
    grid-template-columns: 44px minmax(0, 1fr);
  }

  .disc-slot-card:not(.disc-slot-card-vertical) img {
    width: 42px;
    height: 42px;
  }

  .disc-slot-card:not(.disc-slot-card-vertical) .disc-slot-card-icon {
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

  .disc-slot-card:not(.disc-slot-card-vertical) .disc-slot-card-actions {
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
</style>

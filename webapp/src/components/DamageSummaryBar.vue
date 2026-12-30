<script setup lang="ts">
import { formatDamageError } from "@/utils/luminescenceParameters"
import { computed, onBeforeUnmount, ref, watch } from "vue"
import { NTag } from "naive-ui"
import { Crosshair } from "lucide-vue-next"
import { formatNumber } from "@/utils/format"

const props = defineProps<{
  result: any
  loading?: boolean
  error?: string
  /** 计算对象标识（如角色 ID）；变化时只重置基准，不显示涨跌 */
  contextKey?: string
  /** 耀变阻塞时是否允许直接从总伤栏打开队伍评分参数弹窗 */
  canConfigureBlocked?: boolean
}>()

const emit = defineEmits<{
  configureBlocked: []
}>()

const displayError = computed(() => formatDamageError(props.error))
const damage = computed(() => props.result?.damage ?? {})
const objectiveKind = computed(() => damage.value?.objectiveKind ?? props.result?.objectiveKind)
const isLuminescenceScore = computed(() => ["luminescenceTeamScore", "luminescenceScore"].includes(String(objectiveKind.value ?? "")) || damage.value?.normalizedObjective === true)
const displayedDamage = computed(() => isLuminescenceScore.value
  ? damage.value?.score ?? damage.value?.finalDamage ?? damage.value?.totalFinalDamage ?? 0
  : damage.value?.totalFinalDamage ?? damage.value?.finalDamage ?? 0)
const scalarBlocked = computed(() => props.result?.damage?.scalarReady === false)
// 还没有任何结果时显示占位条，不把“未计算”显示成 0
const pending = computed(() => !displayError.value && (!props.result || (Boolean(props.loading) && !Number(displayedDamage.value))))
const damageLabel = computed(() => isLuminescenceScore.value ? "当前队伍异常评分" : "当前总伤害")
const displayedValue = computed(() => {
  if (!isLuminescenceScore.value && typeof damage.value?.displayTotalDamage === "number" && Number.isFinite(damage.value.displayTotalDamage)) {
    return formatNumber(damage.value.displayTotalDamage, 0)
  }
  const value = formatNumber(displayedDamage.value, isLuminescenceScore.value ? 3 : 0)
  if (!isLuminescenceScore.value) return value
  return `${value} ${String(damage.value?.scoreSuffix ?? props.result?.scoreSuffix ?? "× k")}`
})
const statusType = computed(() => displayError.value ? "error" : "info")
// 耀变阻塞状态直接承载于右侧数值槽（可选直达填写按钮），避免主值与下方状态标签连续重复两遍“参数待确认”
const statusText = computed(() => displayError.value || (props.loading || pending.value ? "加载中" : ""))

// 数值变化提示：数值稳定后与上一次稳定值比较，显示涨跌幅，几秒后淡出。
// 一次操作可能连续重算多次（例如换盘后 4 件套触发参数下一拍才更新），
// 只比较稳定下来的值，避免中间值让提示来回跳。
const DELTA_SETTLE_MS = 300
const DELTA_VISIBLE_MS = 5000
type Sample = { value: number, kind: boolean, context: string }
const delta = ref<{ text: string, direction: number, id: number } | null>(null)
let baseline: Sample | null = null
let settleTimer: ReturnType<typeof setTimeout> | undefined
let deltaTimer: ReturnType<typeof setTimeout> | undefined
let deltaId = 0

function clearDelta() {
  clearTimeout(deltaTimer)
  delta.value = null
}

function expireDelta() {
  if (!delta.value) return
  delta.value = null
}

function settle(sample: Sample) {
  const previous = baseline
  baseline = sample
  // 首个结果或换了计算对象（角色、驱动盘方案）：只记基准，不显示涨跌
  if (!previous || previous.kind !== sample.kind || previous.context !== sample.context) return
  if (previous.value <= 0 || sample.value === previous.value) return
  const percent = (sample.value - previous.value) / previous.value * 100
  if (Math.abs(percent) < 0.05) return
  clearTimeout(deltaTimer)
  deltaId += 1
  delta.value = {
    text: `${percent > 0 ? "+" : "−"}${Math.abs(percent).toFixed(Math.abs(percent) >= 10 ? 1 : 2)}%`,
    direction: Math.sign(percent),
    id: deltaId,
  }
  deltaTimer = setTimeout(() => { expireDelta() }, DELTA_VISIBLE_MS)
}

watch(
  () => [displayedDamage.value, isLuminescenceScore.value, props.contextKey ?? "", pending.value, scalarBlocked.value, Boolean(displayError.value)] as const,
  ([value, kind, context, isPending, blocked, failed]) => {
    const numeric = Number(value)
    if (isPending || blocked || failed || !Number.isFinite(numeric)) return
    const sample = { value: numeric, kind, context }
    if (baseline && (baseline.kind !== kind || baseline.context !== context)) {
      // 换了计算对象：旧的涨跌立即清掉，不等稳定
      clearDelta()
    }
    clearTimeout(settleTimer)
    if (!baseline) {
      // 首个结果直接作为基准
      baseline = sample
      return
    }
    settleTimer = setTimeout(() => settle(sample), DELTA_SETTLE_MS)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  clearTimeout(settleTimer)
  clearTimeout(deltaTimer)
})
</script>

<template>
  <section class="summary-bar">
    <div class="summary-head-block">
      <div class="summary-head-row">
        <div class="summary-title-row">
          <div class="summary-label muted">
            <Crosshair :size="15" class="summary-label-icon" aria-hidden="true" />
            <span>{{ damageLabel }}</span>
          </div>
          <Transition name="summary-delta">
            <span
              v-if="delta"
              class="summary-delta num"
              :class="delta.direction > 0 ? 'summary-delta--up' : 'summary-delta--down'"
              role="status"
              :aria-label="`较上次${delta.direction > 0 ? '提升' : '下降'} ${delta.text}`"
            >
              {{ delta.direction > 0 ? "▲" : "▼" }} {{ delta.text }}
            </span>
          </Transition>
        </div>
        <div v-if="$slots.action" class="summary-action-slot">
          <slot name="action" />
        </div>
      </div>
      <div class="summary-value-row">
        <div v-if="pending" class="summary-value-skeleton" role="status" aria-label="正在计算"></div>
        <button
          v-else-if="!displayError && scalarBlocked && canConfigureBlocked"
          type="button"
          class="summary-blocked-action"
          data-testid="summary-configure-luminescence"
          @click="emit('configureBlocked')"
        >
          <span>参数待确认 · 去填写 →</span>
        </button>
        <div
          v-else-if="!displayError && scalarBlocked"
          class="summary-blocked-text"
          role="status"
        >
          参数待确认
        </div>
        <div
          v-else
          :key="delta?.id ?? 0"
          class="summary-value num"
          :class="{ 'summary-value--changed': delta }"
        >
          {{ displayError ? "计算异常" : displayedValue }}
        </div>
      </div>
    </div>
    <!-- 仅加载/阻塞/报错态展示状态行；瞬态涨跌并入标题行避免推动右栏跳动 -->
    <div v-if="statusText" class="chip-row summary-chip-row">
      <NTag :type="statusType" round size="small">
        {{ statusText }}
      </NTag>
    </div>
  </section>
</template>

<style scoped>
.summary-bar {
  display: grid;
  gap: 4px;
  grid-template-columns: minmax(0, 1fr);
  container-type: inline-size;
}

.summary-head-block {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 2px;
  min-width: 0;
}

.summary-head-row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 8px;
  min-height: 22px;
  min-width: 0;
}

.summary-title-row {
  display: inline-flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.summary-action-slot {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
}

.summary-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--app-text);
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
}

.summary-label-icon {
  flex: 0 0 auto;
  color: var(--app-blue-strong);
}

.summary-blocked-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--app-amber-line);
  border-radius: 7px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, filter 0.15s ease;
}

.summary-blocked-action:hover {
  border-color: var(--app-amber-strong);
}

.summary-blocked-action:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.summary-blocked-text {
  display: inline-flex;
  align-items: center;
  min-height: 26px;
  padding: 0 9px;
  border: 1px solid var(--app-amber-line);
  border-radius: 7px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
}

.summary-bar > *,
.summary-bar .chip-row {
  min-width: 0;
  max-width: 100%;
}

.summary-bar :deep(.n-tag) {
  max-width: 100%;
  height: auto;
  white-space: normal;
}

.summary-bar :deep(.n-tag__content) {
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}

.summary-chip-row {
  align-items: center;
}

.summary-value-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: flex-start;
  gap: 4px 8px;
  min-width: 0;
}

.summary-value {
  min-width: 0;
  color: var(--app-blue-strong);
  font-family: var(--app-font-num);
  font-size: 25px;
  font-weight: 800;
  line-height: 1.06;
  letter-spacing: -0.4px;
  overflow-wrap: anywhere;
}

@media (min-height: 860px) {
  .summary-value {
    font-size: 27px;
  }
}

.summary-value--changed {
  animation: summary-value-flash 0.6s ease-out;
}

.summary-value-skeleton {
  width: min(220px, 70%);
  height: 28px;
  border-radius: 6px;
  background: linear-gradient(90deg, var(--app-skeleton-a, #e6ebf2) 0%, var(--app-skeleton-b, #f3f6fa) 50%, var(--app-skeleton-a, #e6ebf2) 100%);
  background-size: 200% 100%;
  animation: summary-skeleton 1.2s ease-in-out infinite;
}

.summary-delta {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 800;
  white-space: nowrap;
  flex: 0 0 auto;
}

.summary-delta--up {
  background: var(--app-green-soft, #e9f7f1);
  color: var(--app-green-strong, #087a55);
}

.summary-delta--down {
  background: var(--app-red-soft, #fdecec);
  color: var(--app-red-strong, #b42318);
}

.summary-delta-enter-active,
.summary-delta-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}

.summary-delta-enter-from {
  opacity: 0;
  transform: translateY(4px);
}

.summary-delta-leave-to {
  opacity: 0;
}

@keyframes summary-value-flash {
  0% { opacity: 0.35; transform: translateY(3px); }
  100% { opacity: 1; transform: none; }
}

@keyframes summary-skeleton {
  0% { background-position: 100% 0; }
  100% { background-position: -100% 0; }
}

@container (max-width: 340px) {
  .summary-head-row {
    gap: 4px;
  }

  .summary-title-row {
    gap: 4px;
  }

  .summary-label {
    font-size: 12px;
  }

  .summary-value {
    font-size: 23px;
  }

  .summary-delta {
    padding: 0 5px;
    font-size: 11px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .summary-value--changed,
  .summary-value-skeleton {
    animation: none;
  }

  .summary-delta-enter-active,
  .summary-delta-leave-active {
    transition: none;
  }
}
</style>

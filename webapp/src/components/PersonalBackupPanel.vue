<script setup lang="ts">
import { ref } from "vue"
import { NAlert, NButton, NCheckbox, NModal } from "naive-ui"
import { ArrowRight, Check, Download, Upload } from "lucide-vue-next"
import { useRouter } from "vue-router"
import { createPersonalBackup, downloadData, previewPersonalRestore, restorePersonalBackup } from "@runtime/personal-backup"
import { broadcastAppDataSync } from "@runtime/cross-tab-sync"
import {
  classifyCalculatorJson,
  wrongEntryGuidanceFor,
  type WrongEntryGuidance,
} from "@/utils/calculatorJsonClassifier"

const props = withDefaults(defineProps<{
  embedded?: boolean
  rescueMode?: boolean
}>(), {
  embedded: false,
  rescueMode: false,
})

const router = useRouter()

const busy = ref(false)
const restoreInput = ref<HTMLInputElement | null>(null)
const error = ref("")
const wrongEntry = ref<WrongEntryGuidance | null>(null)
const plan = ref<any>(null)
const backedUp = ref(false)
const confirmed = ref(false)

async function exportBackup() {
  if (busy.value) return
  busy.value = true
  error.value = ""
  wrongEntry.value = null
  try {
    downloadData(await createPersonalBackup(), `绝区零计算器-完整备份-${new Date().toISOString().slice(0, 10)}.json`)
  } catch (failure) {
    error.value = (failure as Error).message
  } finally {
    busy.value = false
  }
}

async function selectFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || busy.value) return
  busy.value = true
  error.value = ""
  wrongEntry.value = null
  plan.value = null
  backedUp.value = false
  confirmed.value = false
  try {
    const rawText = await file.text()
    const classification = classifyCalculatorJson(rawText)
    if (classification.kind === "empty") {
      error.value = "所选文件为空，请重新选择完整备份文件。"
      return
    }
    if (classification.kind === "invalid-json") {
      error.value = "所选文件不是有效的 JSON 格式，请检查后重试。"
      return
    }
    const guidance = wrongEntryGuidanceFor(classification, "personal-backup")
    if (guidance.blocked) {
      wrongEntry.value = guidance
      return
    }
    const parsed = "parsed" in classification ? classification.parsed : JSON.parse(rawText)
    plan.value = await previewPersonalRestore(parsed)
  } catch (failure) {
    error.value = (failure as Error).message
  } finally {
    busy.value = false
    input.value = ""
  }
}

function goWrongEntryTarget() {
  const target = wrongEntry.value?.targetRoute
  if (!target || props.rescueMode) return
  void router?.push?.(target)
}

function downloadBefore() {
  if (!plan.value) return
  downloadData(
    {
      format: plan.value.before.unreadableFallback === undefined
        ? "zzz-calculator-personal-backup"
        : "zzz-calculator-recovery-copy",
      version: 1,
      createdAt: new Date().toISOString(),
      data: plan.value.before,
    },
    "绝区零计算器-恢复前副本.json",
  )
  backedUp.value = true
}

async function restore() {
  if (busy.value || !backedUp.value || !confirmed.value) return
  busy.value = true
  error.value = ""
  try {
    await restorePersonalBackup(plan.value)
    broadcastAppDataSync("personal-restore")
    window.location.reload()
  } catch (failure) {
    error.value = (failure as Error).message
    busy.value = false
  }
}
</script>

<template>
  <component
    :is="props.embedded ? 'div' : 'section'"
    :class="props.embedded ? 'backup-embedded' : 'panel'"
    data-layout-surface="personal-backup"
  >
    <div v-if="!props.embedded" class="panel-header">
      <h2 class="panel-title">完整个人备份</h2>
    </div>
    <div :class="props.embedded ? 'backup-embedded-body' : 'panel-body section-band'">
      <div v-if="props.embedded" class="backup-embedded-head">
        <h3 class="backup-embedded-title">完整个人备份</h3>
        <p class="backup-desc">保存全部账号、驱动盘、套装预设、计算条件和绑定信息，适合换设备迁移或大改前留底。</p>
      </div>
      <p v-else class="backup-desc">保存全部账号、驱动盘、套装预设、计算条件和绑定信息。</p>

      <NAlert
        v-if="wrongEntry && !plan"
        type="warning"
        :title="wrongEntry.title"
        data-testid="backup-wrong-entry-alert"
      >
        <div class="wrong-entry-body">
          <p class="wrong-entry-message">{{ wrongEntry.message }}</p>
          <div v-if="wrongEntry.targetRoute && !props.rescueMode" class="wrong-entry-action">
            <NButton
              size="small"
              secondary
              data-testid="backup-wrong-entry-link"
              @click="goWrongEntryTarget"
            >
              {{ wrongEntry.actionLabel || "前往对应入口" }}
              <ArrowRight :size="14" aria-hidden="true" style="margin-left: 4px" />
            </NButton>
          </div>
        </div>
      </NAlert>

      <NAlert v-if="error && !plan" type="error">{{ error }}</NAlert>

      <div class="toolbar">
        <NButton type="primary" :loading="busy" :disabled="busy" @click="exportBackup">
          <template #icon><Download :size="16" /></template>
          导出完整备份
        </NButton>
        <!-- 用统一样式的按钮代替浏览器原生文件框；文件框保留给读屏和测试，只是视觉上隐藏 -->
        <NButton :disabled="busy" data-testid="choose-backup-file" @click="restoreInput?.click()">
          <template #icon><Upload :size="16" /></template>
          从备份恢复…
        </NButton>
        <input
          ref="restoreInput"
          class="visually-hidden-file"
          type="file"
          accept=".json,application/json"
          :disabled="busy"
          aria-label="选择完整备份恢复"
          tabindex="-1"
          @change="selectFile"
        >
      </div>
    </div>
  </component>

  <NModal
    :show="Boolean(plan)"
    preset="card"
    title="确认完整恢复范围"
    class="calculation-modal"
    style="width: min(680px, calc(100vw - 24px)); max-width: 680px"
    :mask-closable="!busy"
    :closable="!busy"
    :close-on-esc="!busy"
    @update:show="value => { if (!value && !busy) plan = null }"
  >
    <div v-if="plan" class="section-band calculation-modal-body" data-layout-surface="personal-restore">
      <p class="restore-lead">将用备份整份替换当前个人数据。请先关闭其他计算器标签页，下载恢复前副本并确认文件已保存。</p>
      <div class="restore-compare-grid">
        <div class="restore-compare-card">
          <strong>当前：</strong>
          <span class="num">{{ plan.current.accounts }} 个账号、{{ plan.current.discs }} 张盘、{{ plan.current.loadouts }} 个套装、{{ plan.current.documents }} 份设置。</span>
        </div>
        <div class="restore-compare-card is-incoming">
          <strong>恢复后：</strong>
          <span class="num">{{ plan.incoming.accounts }} 个账号、{{ plan.incoming.discs }} 张盘、{{ plan.incoming.loadouts }} 个套装、{{ plan.incoming.documents }} 份设置。</span>
        </div>
      </div>
      <p class="restore-accounts">备份账号：{{ plan.incoming.labels.join("、") }}</p>
      <NAlert v-if="plan.current.unreadable" type="warning">当前库存无法解析，恢复前副本会保留原始内容，供人工修复。</NAlert>
      <NAlert v-if="error" type="error">{{ error }}</NAlert>
      <div class="restore-copy-row">
        <NButton :disabled="busy" @click="downloadBefore">
          <template #icon><Download :size="15" /></template>
          下载恢复前副本
        </NButton>
        <span v-if="backedUp" class="restore-copy-done" data-testid="recovery-copy-downloaded">
          <Check :size="15" aria-hidden="true" />
          已发起副本下载
        </span>
      </div>
      <NCheckbox v-model:checked="confirmed" :disabled="busy">我已保存副本，并确认替换以上全部个人数据</NCheckbox>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="busy" @click="plan = null">取消</NButton>
        <NButton type="warning" :disabled="!backedUp || !confirmed || busy" :loading="busy" @click="restore">确认完整恢复</NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.visually-hidden-file {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.backup-embedded-body {
  display: grid;
  gap: 12px;
}

.backup-embedded-head {
  display: grid;
  gap: 4px;
}

.backup-embedded-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--app-text);
}

.backup-desc {
  margin: 0;
  color: var(--app-muted);
  font-size: 13px;
  line-height: 1.5;
}

.wrong-entry-body {
  display: grid;
  gap: 8px;
}

.wrong-entry-message {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
}

.wrong-entry-action {
  display: flex;
  flex-wrap: wrap;
}

.restore-lead,
.restore-accounts {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: 13px;
  line-height: 1.5;
}

.restore-compare-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.restore-compare-card {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: 9px;
  background: var(--app-panel-muted);
  font-size: 12.5px;
  line-height: 1.45;
}

.restore-compare-card.is-incoming {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
}

.restore-copy-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.restore-copy-done {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--app-green-strong);
  font-size: 13px;
  font-weight: 600;
}

@media (max-width: 560px) {
  .restore-compare-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue"
import { NButton } from "naive-ui"
import { Radar, ScanLine } from "lucide-vue-next"
import { useDriveCaptureStore } from "@/stores/drive-capture"

// 驱动盘导入的统一入口：抓包与扫描二选一，主推抓包；Enka 与 JSON 作为其他方式。
defineProps<{ enkaEnabled?: boolean }>()
const emit = defineEmits<{ capture: [], scan: [], json: [], enka: [] }>()
const capture = useDriveCaptureStore()
const checking = ref(!capture.loaded)
const captureRunning = computed(() => capture.active || capture.autoImportPending)

onMounted(async () => {
  try { await capture.refresh() } catch { capture.available = false }
  finally { checking.value = false }
})
</script>

<template>
  <div class="import-entry ui-layout-scope" data-layout-surface="drive-import-entry">
    <div class="import-entry-cards">
      <article class="import-entry-card import-entry-card--recommended" data-testid="import-entry-capture">
        <header>
          <span class="import-entry-icon" aria-hidden="true"><Radar :size="20" /></span>
          <strong>抓包导入</strong>
          <span class="import-entry-badge">{{ captureRunning ? "进行中" : "推荐" }}</span>
        </header>
        <p class="import-entry-desc">进游戏瞬间秒读全部驱动盘</p>
        <div class="import-entry-chips">
          <span>约 3 秒读完</span>
          <span>全库存自动覆盖</span>
          <span>国服 PC</span>
        </div>
        <span v-if="!checking && !capture.available && !captureRunning" class="import-entry-unavailable" role="note">
          当前环境不可用，需要使用本机版计算器。
        </span>
        <NButton type="primary" block :disabled="(checking || !capture.available) && !captureRunning" :loading="checking" @click="emit('capture')">
          {{ captureRunning ? "查看抓包进度" : "开始抓包" }}
        </NButton>
      </article>
      <article class="import-entry-card" data-testid="import-entry-scan">
        <header>
          <span class="import-entry-icon" aria-hidden="true"><ScanLine :size="20" /></span>
          <strong>扫描助手</strong>
        </header>
        <p class="import-entry-desc">打开背包自动翻页识别</p>
        <div class="import-entry-chips">
          <span>免重登</span>
          <span>云游戏可用</span>
        </div>
        <NButton block @click="emit('scan')">使用扫描助手</NButton>
      </article>
    </div>
    <p class="import-entry-others">
      其他方式：
      <template v-if="enkaEnabled"><button type="button" @click="emit('enka')">Enka 展柜（仅展柜角色）</button> · </template>
      <button type="button" @click="emit('json')">导入 JSON 文件</button>
    </p>
  </div>
</template>

<style scoped>
.import-entry { display: grid; gap: 14px; min-width: 0; }
.import-entry-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
@container (max-width: 520px) { .import-entry-cards { grid-template-columns: minmax(0, 1fr); } }
.import-entry-card {
  display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 20px;
  border: 1px solid var(--app-border); border-radius: var(--app-radius-lg); background: var(--app-panel);
}
.import-entry-card--recommended { border: 2px solid var(--app-blue); background: var(--app-blue-soft); }
.import-entry-card header { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.import-entry-card strong { font-size: 17px; color: var(--app-text); }
.import-entry-icon {
  display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; flex: none;
  border-radius: var(--app-radius); background: var(--app-panel-muted); color: var(--app-text-secondary);
}
.import-entry-card--recommended .import-entry-icon { background: var(--app-blue); color: #fff; }
.import-entry-badge { padding: 2px 9px; border-radius: 999px; background: var(--app-blue); color: #fff; font-size: 12px; font-weight: 700; }
.import-entry-desc { margin: 0; color: var(--app-text); font-size: 15px; font-weight: 600; line-height: 1.45; }
.import-entry-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 4px; }
.import-entry-chips span {
  padding: 3px 9px; border-radius: 999px; background: var(--app-panel-muted); border: 1px solid var(--app-border);
  color: var(--app-text-secondary); font-size: 12px; font-weight: 500;
}
.import-entry-card--recommended .import-entry-chips span { background: var(--app-panel); }
.import-entry-unavailable { color: var(--app-amber-strong); font-size: 13px; line-height: 1.45; }
.import-entry-card :deep(.n-button) { margin-top: auto; min-height: 40px; font-weight: 600; }
.import-entry-others { margin: 0; color: var(--app-muted); font-size: 13px; text-align: center; overflow-wrap: anywhere; }
.import-entry-others button { padding: 0; border: 0; background: none; color: var(--app-blue); font: inherit; cursor: pointer; }
.import-entry-others button:hover { color: var(--app-blue-strong); text-decoration: underline; }
.import-entry-others button:focus-visible { outline: var(--app-focus-ring); border-radius: 2px; }
</style>

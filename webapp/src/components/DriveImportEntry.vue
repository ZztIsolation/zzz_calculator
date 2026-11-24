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
        <p>登录游戏瞬间秒读完整驱动盘库存，成功后自动全量覆盖所选账号。</p>
        <ul>
          <li>未开游戏或在登录页：点开始抓包后进入游戏，一次完成</li>
          <li>已经在游戏内：点开始抓包后按 ESC 返回登录页重新进入即可</li>
        </ul>
        <span class="import-entry-requirement">要求：本机版计算器 · 国服 PC 客户端 · 管理员授权</span>
        <span v-if="!checking && !capture.available && !captureRunning" class="import-entry-unavailable" role="note">
          当前环境不可用，需要使用本机版计算器并安装导出器。
        </span>
        <NButton type="primary" :disabled="(checking || !capture.available) && !captureRunning" :loading="checking" @click="emit('capture')">
          {{ captureRunning ? "查看抓包进度" : "开始抓包" }}
        </NButton>
      </article>
      <article class="import-entry-card" data-testid="import-entry-scan">
        <header>
          <span class="import-entry-icon" aria-hidden="true"><ScanLine :size="20" /></span>
          <strong>扫描助手</strong>
        </header>
        <p>不想退回登录页？保持账号在线，打开游戏驱动盘背包自动翻页识别。</p>
        <span class="import-entry-requirement">适用于不方便重新登录、云游戏、Beta 客户端或抓包暂未适配新版本时。</span>
        <NButton @click="emit('scan')">使用扫描助手</NButton>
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
  display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 18px;
  border: 1px solid var(--app-border); border-radius: var(--app-radius-lg); background: var(--app-panel);
}
.import-entry-card--recommended { border: 2px solid var(--app-blue); background: var(--app-blue-soft); }
.import-entry-card header { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.import-entry-card strong { font-size: 16px; color: var(--app-text); }
.import-entry-icon {
  display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; flex: none;
  border-radius: var(--app-radius); background: var(--app-panel-muted); color: var(--app-text-secondary);
}
.import-entry-card--recommended .import-entry-icon { background: var(--app-blue); color: #fff; }
.import-entry-badge { padding: 1px 8px; border-radius: 999px; background: var(--app-blue); color: #fff; font-size: 12px; font-weight: 600; }
.import-entry-card p, .import-entry-card ul { margin: 0; color: var(--app-text); font-size: 14px; line-height: 1.6; }
.import-entry-card ul { display: grid; gap: 4px; padding-left: 18px; color: var(--app-text-secondary); font-size: 13px; }
.import-entry-requirement { color: var(--app-muted); font-size: 12px; line-height: 1.5; }
.import-entry-unavailable { color: var(--app-amber-strong); font-size: 12px; line-height: 1.5; }
.import-entry-card :deep(.n-button) { align-self: flex-start; margin-top: auto; height: auto; min-height: 36px; white-space: normal; }
.import-entry-others { margin: 0; color: var(--app-muted); font-size: 13px; overflow-wrap: anywhere; }
.import-entry-others button { padding: 0; border: 0; background: none; color: var(--app-blue); font: inherit; cursor: pointer; }
.import-entry-others button:hover { color: var(--app-blue-strong); text-decoration: underline; }
.import-entry-others button:focus-visible { outline: var(--app-focus-ring); border-radius: 2px; }
</style>

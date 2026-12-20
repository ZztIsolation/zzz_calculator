<script setup lang="ts">
import { NInputNumber } from "naive-ui"

const base = defineModel<number | null>({ required: true })
defineProps<{
  source: { level14: number | null, level16: number | null }
  parameter?: string
  disabled?: boolean
}>()
const emit = defineEmits<{ change: [] }>()
</script>

<template>
  <label class="maintenance-field">
    <span>{{ parameter ? parameter + ' · ' : '' }}12 级（0～2 影）</span>
    <NInputNumber v-model:value="base" :disabled="disabled" @update:value="emit('change')" />
  </label>
  <label v-for="level in [14, 16] as const" :key="level" class="maintenance-field">
    <span>{{ parameter ? parameter + ' · ' : '' }}{{ level }} 级（{{ level === 14 ? '3～4' : '5～6' }} 影）</span>
    <NInputNumber v-model:value="source[`level${level}`]" :disabled="disabled" @update:value="emit('change')" />
  </label>
</template>

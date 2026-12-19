<!-- Pick one of the player's saved tables (radio list): for replacing one when the cloud library is full. -->
<template>
  <div class="space-y-1" role="radiogroup" aria-label="Saved table">
    <label
      v-for="e in entries"
      :key="e.id"
      class="flex cursor-pointer items-baseline gap-2 rounded-md px-2 py-1 text-xs hover:bg-slate-50"
      :class="modelValue === e.id ? 'bg-red-50' : ''"
    >
      <input type="radio" class="accent-red-600" :checked="modelValue === e.id" @change="$emit('update:modelValue', e.id)" />
      <span class="font-semibold text-slate-800 truncate">{{ e.name }}</span>
      <span class="ml-auto shrink-0 text-slate-400">TE {{ e.from }}–{{ e.to }} · saved {{ saved(e.savedAt) }}</span>
    </label>
  </div>
</template>

<script setup lang="ts">
import type { CustomTableEntry } from 'lib/cloud/library';

defineProps<{ entries: CustomTableEntry[]; modelValue: string }>();
defineEmits<{ 'update:modelValue': [id: string] }>();

const saved = (ms: number) => new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
</script>

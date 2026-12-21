<template>
  <div
    class="flex items-center justify-between gap-4 p-3 bg-slate-50/50 rounded-xl border border-slate-100 group hover:bg-slate-50 transition-colors"
  >
    <div>
      <div class="text-sm font-bold text-slate-700">Research Instructions</div>
      <div
        class="text-[10px] uppercase font-black text-slate-400 tracking-wider group-hover:text-slate-500 transition-colors"
      >
        {{
          modelValue
            ? 'C1-C3 research as runs to buy after a minute offline, top to bottom'
            : 'C1-C3 research bought the instant each level is affordable'
        }}
      </div>
    </div>
    <button
      type="button"
      class="relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none"
      :class="[modelValue ? 'bg-brand-primary' : 'bg-slate-300']"
      role="switch"
      :aria-checked="modelValue"
      @click="$emit('update:modelValue', !modelValue)"
    >
      <span class="sr-only">Research Instructions</span>
      <span
        aria-hidden="true"
        class="pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out"
        :class="[modelValue ? 'translate-x-5' : 'translate-x-0']"
      />
    </button>
  </div>
</template>

<script setup lang="ts">
/**
 * Auto planner switch for `SimulationContext.researchInstructions`: C1-C3 lay their research out as
 * instructions a player can follow (auto/shifts/helpers/researchInstructions.ts).
 */
defineProps<{ modelValue: boolean }>();

defineEmits<{
  'update:modelValue': [value: boolean];
}>();
</script>

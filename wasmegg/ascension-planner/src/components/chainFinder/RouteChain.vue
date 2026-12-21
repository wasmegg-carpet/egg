<template>
  <span
    ><template v-for="(te, i) in head" :key="`h${i}`"
      ><template v-if="i"> → </template>{{ te }}</template
    ><template v-for="(te, i) in route.chain" :key="i"
      ><span
        v-if="route.legs[i]?.oneDay"
        class="font-black text-violet-600"
        title="One-day build"
        > ⚡→ </span
      ><template v-else> → </template>{{ te }}</template
    ></span
  >
</template>

<script setup lang="ts">
/**
 * A route as its TEs, `head` first (where it starts), each ascension's arrow marked ⚡ when it is a
 * one-day build (routeFinder.ts `isOneDayBuild`).
 */
import type { Route } from '@/lib/chainFinder/routeFinder';

defineProps<{ head: number[]; route: Route }>();

</script>

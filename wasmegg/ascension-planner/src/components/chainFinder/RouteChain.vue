<template>
  <span
    ><template v-for="(te, i) in head" :key="`h${i}`"
      ><template v-if="i"> → </template>{{ te }}</template
    ><template v-for="(te, i) in route.chain" :key="i"
      ><span
        v-if="route.legs[i]?.oneDay"
        class="font-black text-violet-600"
        :title="`${legFrom(i)} → ${te} is a one-day build: the whole build is bought inside one Research Sale, at full delivery rate from the next day`"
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

const props = defineProps<{ head: number[]; route: Route }>();

/** The TE the ascension to stop `i` starts from, as written: the stop before, or the head's end. */
const legFrom = (i: number) => (i ? props.route.chain[i - 1] : props.head[props.head.length - 1]);
</script>

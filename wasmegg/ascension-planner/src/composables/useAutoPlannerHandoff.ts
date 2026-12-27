/**
 * "Open in AAP" from Chain Finder: the shared schedule is set to what the route was found with (the table's
 * week and the player's dates, `handoffSchedule`), then the route opens in a new Auto planner tab. The shared
 * schedule lives in localStorage, so the new tab reads it as it loads.
 */
import { nextTick } from 'vue';
import type { Route } from '@/lib/chainFinder/routeFinder';
import type { InstantAnswer } from '@/stores/chainFinder';
import { handoffSchedule, handoffUrl, routeToHandoff } from '@/lib/chainFinder/autoPlannerHandoff';
import { useAvailabilityStore } from '@/stores/availability';

export function useAutoPlannerHandoff() {
  const availability = useAvailabilityStore();
  return async function openInAutoPlanner(answer: InstantAnswer, route: Route): Promise<void> {
    const { schedule, enabled } = handoffSchedule(answer, availability.schedule);
    if (JSON.stringify(schedule) !== JSON.stringify(availability.schedule)) {
      availability.schedule = schedule;
      // The store turns itself on when its schedule changes to a restricting one; let that run first, so
      // `enabled` is the answer's (dates the search didn't apply stay off).
      await nextTick();
    }
    availability.enabled = enabled;
    // Saved to localStorage by the store's watcher before the new tab reads it.
    await nextTick();
    window.open(handoffUrl(routeToHandoff(answer, route)), '_blank', 'noopener');
  };
}

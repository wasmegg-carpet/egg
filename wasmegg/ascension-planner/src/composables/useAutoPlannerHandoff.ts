/**
 * "Open in AAP" from Chain Finder: the shared schedule is set to what the route was found with (the table's
 * week and the player's dates, `handoffSchedule`), then the route opens in a new Auto planner tab. The shared
 * schedule lives in localStorage, so the new tab reads it as it loads.
 */
import type { Route } from '@/lib/chainFinder/routeFinder';
import type { InstantAnswer } from '@/stores/chainFinder';
import { handoffSchedule, handoffUrl, routeToHandoff } from '@/lib/chainFinder/autoPlannerHandoff';
import { useAvailabilityStore } from '@/stores/availability';

export function useAutoPlannerHandoff() {
  const availability = useAvailabilityStore();
  return function openInAutoPlanner(answer: InstantAnswer, route: Route): void {
    const { schedule, enabled } = handoffSchedule(answer, availability.schedule);
    availability.schedule = schedule;
    availability.enabled = enabled;
    window.open(handoffUrl(routeToHandoff(answer, route)), '_blank', 'noopener');
  };
}

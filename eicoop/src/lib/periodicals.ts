import { ei, requestPeriodicals } from 'lib';

import type { GameEvent } from './events';

export interface LivePeriodicals {
  contracts: ei.IContract[];
  events: GameEvent[];
}

function toGameEvent(event: ei.IEggIncEvent): GameEvent {
  const startTimestamp = event.startTime ?? 0;
  return {
    id: event.identifier ?? '',
    type: event.type ?? '',
    multiplier: event.multiplier ?? 0,
    message: event.subtitle ?? '',
    startTimestamp,
    endTimestamp: startTimestamp + (event.duration ?? 0),
    ultra: event.ccOnly ?? false,
  };
}

/**
 * Fetches the live periodicals (current events and contracts) from the game API. Returns null if the
 * request fails, in which case callers should fall back to the bundled JSON data.
 */
export async function requestLivePeriodicals(): Promise<LivePeriodicals | null> {
  try {
    const periodicals = await requestPeriodicals();
    const contracts = (periodicals.contracts?.contracts ?? []).filter(
      contract => contract.identifier !== 'first-contract'
    );
    return {
      contracts,
      events: (periodicals.events?.events ?? []).map(toGameEvent),
    };
  } catch (error) {
    console.warn('Failed to fetch live periodicals; falling back to bundled data.', error);
    return null;
  }
}

const TWO_DAYS_SECONDS = 2 * 24 * 60 * 60;

/**
 * Merges live events into the bundled history, replacing entries that describe the same event.
 */
export function mergeEvents(bundledEvents: GameEvent[], liveEvents: GameEvent[]): GameEvent[] {
  const merged = [...bundledEvents];
  for (const liveEvent of liveEvents) {
    const index = merged.findIndex(
      event => event.id === liveEvent.id && Math.abs(event.startTimestamp - liveEvent.startTimestamp) < TWO_DAYS_SECONDS
    );
    if (index >= 0) {
      merged[index] = liveEvent;
    } else {
      merged.push(liveEvent);
    }
  }
  return merged.sort((a, b) => a.startTimestamp - b.startTimestamp);
}

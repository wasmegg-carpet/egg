/**
 * Wait for Time Action Executor
 *
 * Account for a fixed amount of time spent waiting.
 * Cost is 0.
 */

import type { PayloadExecutor, BaseExecutorContext } from '../executorTypes';
import type { WaitForTimePayload } from '../../types/actions/wait';
import { formatDuration } from '../../format';

export const waitForTimeExecutor: PayloadExecutor<WaitForTimePayload> = {
  execute(_payload: WaitForTimePayload, _context: BaseExecutorContext): number {
    // Waiting for time is free
    return 0;
  },

  getDisplayName(payload: WaitForTimePayload): string {
    return payload.availability ? 'Wait for Availability' : 'Wait for Time';
  },

  getEffectDescription(payload: WaitForTimePayload): string {
    const hold = payload.availability;
    if (hold) {
      const why = hold.date ? `blackout date ${hold.date}` : hold.need === 'all' ? 'outside your available hours' : 'during your unavailable hours';
      return `Held ${formatDuration(payload.totalTimeSeconds)} — ${why}`;
    }
    return `Wait period — ${formatDuration(payload.totalTimeSeconds)}`;
  },
};

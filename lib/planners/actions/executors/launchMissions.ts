/**
 * Launch Missions Action Executor
 *
 * Records mission launches. Fuel deduction is handled by the component
 * (normal flow) and by replay.ts (replay flow).
 */

import { getTargetName } from '../../../artifacts/data';

import { PROFILE } from '@planner/lib/profile';
import type { PayloadExecutor } from '../executorTypes';
import type { LaunchMissionEntry, LaunchMissionsPayload } from '@planner/types';
import { SHIP_INFO, DURATION_NAMES, type Spaceship, type DurationType } from '@planner/lib/missions';
import { formatDuration } from '@planner/lib/format';

// Only the mission optimizer aims a launch at anything; one built by hand in the mission grid carries no
// target and makes no claim about one, so it says nothing rather than "untargeted".
function targetLabel(entry: LaunchMissionEntry): string {
  if (entry.targetAfxId === undefined) return '';
  return ` → ${getTargetName(entry.targetAfxId)}`;
}

export const launchMissionsExecutor: PayloadExecutor<LaunchMissionsPayload> = {
  execute(_payload: LaunchMissionsPayload): number {
    // Fuel deduction is handled directly by the component and replay
    return 0;
  },

  getDisplayName(payload: LaunchMissionsPayload): string {
    const total = payload.totalMissions;
    return `Launch ${total} mission${total !== 1 ? 's' : ''}`;
  },

  getEffectDescription(payload: LaunchMissionsPayload): string {
    const parts: string[] = [];
    for (const m of payload.missions) {
      const shipName = SHIP_INFO[m.ship as Spaceship]?.displayName ?? 'Unknown';
      const durName = DURATION_NAMES[m.duration as DurationType] ?? 'Unknown';
      parts.push(`${m.count}× ${durName} ${shipName}${targetLabel(m)}${m.doubled ? ' at 2× capacity' : ''}`);
    }
    const summary = parts.join(', ');
    const timeStr = payload.totalTimeSeconds === 0 ? (PROFILE.hasShifts ? '0s (Pre-shift)' : '0s') : formatDuration(payload.totalTimeSeconds);
    return `${summary} (${timeStr})`;
  },
};

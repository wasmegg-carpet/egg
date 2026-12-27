import type { VirtueEgg } from './virtue';
import type { LaunchMissionEntry } from 'lib/planners/types/actions/missions';
export type {
  ActiveMissionInfo,
  LaunchMissionEntry,
  WaitForMissionsPayload,
} from 'lib/planners/types/actions/missions';

/**
 * Payload for launching rocket missions.
 */
export interface LaunchMissionsPayload {
  missions: LaunchMissionEntry[];
  totalTimeSeconds: number;
  totalMissions: number;
  fuelConsumed: Record<VirtueEgg, number>;
  isZeroTime?: boolean;
  /**
   * The gems are earned while the ships fly, rather than all before the first one goes, so the launch takes the
   * longer of the two and not their sum. Set on the launches the mission optimizer stages: its plan spreads them over
   * the visit, and its gem budget is what the visit earns over that same time.
   */
  savesInFlight?: true;
}

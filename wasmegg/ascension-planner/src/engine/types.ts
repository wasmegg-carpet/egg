import type { CalculationsSnapshot, VehicleSlot, ResearchLevels, ArtifactSlotPayload, VirtueEgg } from '@/types';
import type { Modifiers as ColleggtibleModifiers } from 'lib/collegtibles';

/**
 * The minimal mutable state required to compute the next state.
 * This corresponds to the "input" fields of CalculationsSnapshot.
 */
export interface EngineState {
  // Virtue State
  currentEgg: VirtueEgg;
  shiftCount: number;
  te: number;
  soulEggs: number;
  bankValue: number;

  // Farm State
  habIds: (number | null)[];
  vehicles: VehicleSlot[];
  researchLevels: ResearchLevels;
  siloCount: number;
  tankLevel: number;
  /** false = Standard permit (offline earnings halved, 2 silos, 2 artifacts). undefined = Pro. */
  proPermit?: boolean;

  // Artifacts
  artifactLoadout: ArtifactSlotPayload[];
  activeArtifactSet: import('@/types').ArtifactSetName | null;
  artifactSets: Record<import('@/types').ArtifactSetName, ArtifactSlotPayload[] | null>;

  // Progress State
  fuelTankAmounts: Record<VirtueEgg, number>;
  eggsDelivered: Record<VirtueEgg, number>;
  teEarned: Record<VirtueEgg, number>;

  population: number;
  lastStepTime: number;

  activeSales: {
    research: boolean;
    hab: boolean;
    vehicle: boolean;
  };
  earningsBoost: {
    active: boolean;
    multiplier: number;
  };
  maxELR?: number;
}

/**
 * Context that remains constant during a simulation run.
 */
export interface SimulationContext {
  epicResearchLevels: ResearchLevels;
  colleggtibleModifiers: ColleggtibleModifiers;
  ascensionStartTime: number; // Unix timestamp in seconds
  planStartOffset: number; // Seconds since ascension start at which planning begins
  assumeDoubleEarnings: boolean;
  /** Enlightenment only; ascension always uses the equipped set's cube. */
  researchCubeMultiplier?: number | null;
  rawBackup?: any; // ei.IBackup
  /**
   * Auto planner only: the artifact/stone inputs this ascension runs with. When set, C1/C3/H1 read
   * the earnings set, delivery candidates and stones from here instead of from `rawBackup`.
   */
  loadoutInputs?: import('@/auto/loadout/types').AutoLoadoutInputs;
  deferForEarningsMode: boolean;
  /**
   * Auto planner only: habs start empty after each shift and fill at the hatchery rate, worked out at
   * `te`, the TE claimed when the ascension started (auto/habGrowth.ts). Absent means habs count as
   * always full, so tables and other callers are unchanged.
   */
  habGrowth?: { te: number };
  /**
   * Auto planner only: the player's availability schedule, compiled (lib/availability). Absent means
   * always available, and every availability code path is skipped, so plans are unchanged.
   */
  availability?: import('@/lib/availability/schedule').CompiledAvailability;
  /**
   * A shift-saving route: AAP's alternative builds (auto/alternatives.ts) and
   * scripts/rotationExperiment.ts. Absent means the normal rotation, so plans are unchanged.
   */
  shiftSaving?: ShiftSavingOptions;
  /**
   * Auto planner only: C1, C2 and C3 lay out their research as instructions a player can follow (buy runs,
   * grouped per research, sorted down the research list, at least a minute offline between them;
   * see auto/shifts/helpers/researchInstructions.ts) instead of each level the instant it's
   * affordable. Absent means the continuous plan, so tables and other callers are unchanged.
   */
  researchInstructions?: boolean;
  // TODO: Add any other global context needed (e.g. events?)
}

/**
 * Result of a simulation step.
 * Using existing types to minimize friction.
 */
export type SimulationResult = CalculationsSnapshot;

/** See `SimulationContext.shiftSaving`. */
export interface ShiftSavingOptions {
  /** Skip C2 and K2: the build goes C1 K1 I1 R1 C3 H1 K3 (C3 and K3 pick up their buying). */
  skipC2K2?: boolean;
  /** C1 maxes every fleet research with no time cap, standing in for C2. Graviton coupling and the
   *  ROI sweep get whatever is left of its usual budget. */
  c1MaxFleet?: boolean;
  /** C1 equips this set verbatim (stones included) in place of the socketed earnings set. */
  earningsSetOverride?: import('lib/planners/artifacts/types').EquippedArtifact[];
  /** Skip H1: the set C1 equipped is worn to the end (K3 follows C3). */
  skipH1?: boolean;
}

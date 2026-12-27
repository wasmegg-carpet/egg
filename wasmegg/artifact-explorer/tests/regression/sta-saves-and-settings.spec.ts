// How a save and the stored settings are read: STA-14, 17, 18, 19, 20, 22, 24, 28 and 29. Where the game's own rule is
// not known, the spec records what the code does.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ei, fuelTankSizes, MissionType, shipLevelLaunchPointThresholds } from 'lib';

import { normalizeProblem } from 'lib/mission-optimizer/solver/types';
import { finalizeSolutions } from 'lib/mission-optimizer';
import { makeSolution } from '../unit/spec-helpers';

const Spaceship = ei.MissionInfo.Spaceship;
const DurationType = ei.MissionInfo.DurationType;
const Status = ei.MissionInfo.Status;

let store: typeof import('@/store');
let ls: Record<string, string>;

beforeEach(async () => {
  vi.resetModules();
  ls = {};
  vi.stubGlobal('window', { location: { pathname: '/artifact-explorer/' } });
  vi.stubGlobal('localStorage', ls);
  store = await import('@/store');
  store.clearPlayerData();
  store.setOverrideTankLevel(false);
});

function backupWith(opts: {
  ftl?: number;
  missions?: Array<{ ship: number; status?: number; durationType?: number }>;
  tankLevel?: number;
  craftingXp?: number;
  tankFuels?: number[];
  artifactStatus?: ei.ArtifactsDB.ICraftableArtifact[];
  virtueArtifactStatus?: ei.ArtifactsDB.ICraftableArtifact[];
  virtueAfx?: Partial<ei.Backup.IArtifacts>;
}): ei.IBackup {
  return {
    game: {
      epicResearch: opts.ftl === undefined ? [] : [{ id: 'afx_mission_time', level: opts.ftl }],
    },
    artifacts: { tankLevel: opts.tankLevel ?? 7, craftingXp: opts.craftingXp ?? 0 },
    virtue: { afx: { tankFuels: opts.tankFuels, ...(opts.virtueAfx ?? {}) } },
    artifactsDb: {
      missionArchive: opts.missions ?? [],
      artifactStatus: opts.artifactStatus ?? [],
      virtueAfxDb: { artifactStatus: opts.virtueArtifactStatus ?? [] },
    },
  } as unknown as ei.IBackup;
}

describe('STA-17 launch-point rounding', () => {
  it('25 LONG Millennium Chicken missions reach level 2 (threshold 35)', () => {
    expect(shipLevelLaunchPointThresholds(Spaceship.MILLENIUM_CHICKEN)[2]).toBe(35);
    const missions = Array.from({ length: 25 }, () => ({
      ship: Spaceship.MILLENIUM_CHICKEN,
      status: Status.COMPLETE,
      durationType: DurationType.LONG,
    }));
    store.setPlayerData(backupWith({ missions }));
    expect(store.playerShipsConfig.value!.shipLevels[Spaceship.MILLENIUM_CHICKEN]).toBe(2);
  });
  it('25 EPIC Chicken Heavy missions reach level 3 (threshold 45)', () => {
    expect(shipLevelLaunchPointThresholds(Spaceship.CHICKEN_HEAVY)[3]).toBe(45);
    const missions = Array.from({ length: 25 }, () => ({
      ship: Spaceship.CHICKEN_HEAVY,
      status: Status.COMPLETE,
      durationType: DurationType.EPIC,
    }));
    store.setPlayerData(backupWith({ missions }));
    expect(store.playerShipsConfig.value!.shipLevels[Spaceship.CHICKEN_HEAVY]).toBe(3);
  });
});

describe('STA-14 tank level out of range', () => {
  it('a stored extras.tankLevel of 9 or -1 is not accepted as-is', async () => {
    for (const bad of [9, -1]) {
      ls['/artifact-explorer/_extras'] = JSON.stringify({ craftingLevel: 30, previousCrafts: 0, tankLevel: bad });
      const loaded = store.loadExtras();
      expect(fuelTankSizes[loaded.tankLevel]).toBeDefined();
    }
  });
  it('a save tankLevel above 7 reads as the largest tank', () => {
    store.setPlayerData(backupWith({ tankLevel: 9 }));
    expect(store.effectiveFuelTankCapacity.value).toBe(fuelTankSizes[7]);
  });
});

describe('STA-18 aborted missions', () => {
  it('counts a ship whose only mission was aborted as launched', () => {
    const missions = [{ ship: Spaceship.HENERPRISE, status: Status.ABORTED, durationType: DurationType.SHORT }];
    store.setPlayerData(backupWith({ missions }));
    expect(store.playerShipsConfig.value!.shipVisibility[Spaceship.HENERPRISE]).toBe(true);
  });
});

describe('STA-19 virtue crafted counts', () => {
  const spec = { name: ei.ArtifactSpec.Name.PUZZLE_CUBE, level: ei.ArtifactSpec.Level.INFERIOR };
  it('sums the standard and virtue counts', () => {
    store.setPlayerData(
      backupWith({
        artifactStatus: [{ spec, count: 3 }],
        virtueArtifactStatus: [{ spec, count: 4 }],
      })
    );
    const crafted = store.playerInventory.value!.getItem(spec).crafted;
    expect(crafted).toBe(7);
  });
});

describe('STA-20 tank level and crafting xp source', () => {
  it('reads both off the standard artifacts data, not virtue.afx', () => {
    store.setPlayerData(
      backupWith({
        tankLevel: 7,
        craftingXp: 1000,
        virtueAfx: { tankLevel: 2, craftingXp: 5 },
      })
    );
    expect(store.playerTankLevel.value).toBe(7);
    expect(store.playerTotalCraftingXp.value).toBe(1000);
  });
});

describe('STA-22 short virtue tank arrays', () => {
  it('falls back to the pooled tank on an array too short to hold the virtue eggs', () => {
    for (const len of [5, 24]) {
      store.setPlayerData(backupWith({ tankFuels: new Array(len).fill(1e9) }));
      expect(store.playerTankFuels.value).toBeNull();
    }
    store.setPlayerData(backupWith({ tankFuels: new Array(25).fill(1e9) }));
    expect(store.playerTankFuels.value).not.toBeNull();
    store.setFuelFromTankContents(true);
    store.setPlayerData(backupWith({ tankFuels: new Array(24).fill(1e9) }));
    expect(store.effectiveFuelByEggCapacity.value).toBeNull();
  });
});

describe('STA-24 fuelByEgg total summation order', () => {
  it('finalizeSolutions total equals the core order accumulation bit for bit', () => {
    const data = [
      { s: Spaceship.VOYEGGER, rate: 131457.38571428572, k: 7 },
      { s: Spaceship.BCR, rate: 55843.24285714285, k: 9 },
      { s: Spaceship.ATREGGIES, rate: 46546.24285714285, k: 7 },
      { s: Spaceship.CORELLIHEN_CORVETTE, rate: 19136.52857142857, k: 4 },
    ];
    // As `optimizeFull` accumulates it: count times rate, in allocation order.
    let core = 0;
    for (const c of data) core += c.k * c.rate;
    const choiceHistory = data.map(c => ({
      ship: new MissionType(c.s, DurationType.EPIC),
      actualFuel: c.rate,
      actualFuelByEgg: new Map([[ei.Egg.CURIOSITY, c.rate]]),
      actualTime: 1,
      target: '',
      targetAfxId: ei.ArtifactSpec.Name.PUZZLE_CUBE,
      numShipsLaunched: c.k,
      supplyVector: new Map(),
      legendarySupplyVector: new Map(),
    }));
    const [sol] = finalizeSolutions([makeSolution({ choiceHistory })], new Map());
    const finalized = sol.fuelByEgg.get(ei.Egg.CURIOSITY)!;
    expect(finalized).toBe(core);
  });
});

describe('STA-28 craft budget capacities', () => {
  it('rejects a NaN, negative or infinite capacity rather than reading it as no cap', () => {
    for (const capacity of [NaN, -1, Infinity]) {
      expect(() =>
        normalizeProblem({ craftBudget: { capacity, unitPrices: new Map() }, fuelCapacity: 1 } as never)
      ).toThrow();
    }
  });
});

describe('STA-29 stored gem budget', () => {
  const stored = (filters: object) => {
    ls['/artifact-explorer/_mission_filters'] = JSON.stringify(filters);
    store.missionFilters.value = store.loadMissionFilters();
  };
  it('an enabled budget stored without its amount does not become a budget of nothing', () => {
    stored({ gemBudgetEnabled: true });
    expect(store.effectiveGemBudget.value).toBeGreaterThan(0);
  });
  it('a price limit per ship saved by an older version is not read as a budget for the whole plan', () => {
    stored({ maxGemCostEnabled: true, maxGemCost: 1e24, waitTimeDays: '12d' });
    expect(store.gemCostMode.value).toBe('unlimited');
    expect(store.effectiveGemBudget.value).toBeUndefined();
    expect(store.missionFilters.value).not.toHaveProperty('maxGemCost');
    // The rest of that record is kept.
    expect(store.missionFilters.value.waitTimeDays).toBe('12d');
  });
});

// `decodeMessage` returns `toObject(decoded)`, which omits unset fields, so an epic research entry the
// save stores without a level arrives with `level: undefined` rather than protobuf's default of 0.
describe('epic research entry with no level', () => {
  function backupWithLevellessResearch(eiUserId?: string): ei.IBackup {
    const b = backupWith({});
    b.game!.epicResearch = [{ id: 'afx_mission_time' }, { id: 'afx_mission_capacity' }];
    if (eiUserId) b.eiUserId = eiUserId;
    return b;
  }

  it('reads as level 0 in the effective config, not undefined', () => {
    store.setPlayerData(backupWithLevellessResearch());
    expect(store.effectiveConfig.value.epicResearchFTLLevel).toBe(0);
    expect(store.effectiveConfig.value.epicResearchZerogLevel).toBe(0);
  });

  it('seeds level 0 into the manual config on a first load', () => {
    store.setPlayerData(backupWithLevellessResearch('EI1111111111111111'));
    expect(store.config.value.epicResearchFTLLevel).toBe(0);
    expect(store.config.value.epicResearchZerogLevel).toBe(0);
  });
});

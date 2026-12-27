// What the page solves with while a save is on its way, when it cannot be had, and when another one is asked for:
// STA-01, STA-03 and STA-21. The solve itself is a stand-in that records what it was asked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Component } from 'vue';
import { ei } from 'lib';
import type { OptimizerRequestInput } from 'lib/mission-optimizer/optimizer-client';
import { makeSolution } from '../unit/spec-helpers';
import { memoryStorage, mountPage, settle, sleep, unmountAll } from './page-harness';

const net = vi.hoisted(() => ({ fetch: (_id: string): Promise<unknown> => Promise.resolve({}) }));
const asked: OptimizerRequestInput[] = [];

vi.mock('lib', async importOriginal => ({
  ...(await importOriginal<typeof import('lib')>()),
  requestFirstContact: (id: string) => net.fetch(id),
  getSavedPlayerID: () => undefined,
  savePlayerID: () => {},
}));
vi.mock('@/components/optimizer/OptimizerSidebar.vue', async () => (await import('./page-harness')).stub());
vi.mock('@/components/optimizer/OptimizerInventoryPanel.vue', async () => (await import('./page-harness')).stub());
vi.mock('ui/components/mission-optimizer/OptimizerSolutionCard.vue', async () =>
  (await import('./page-harness')).stub()
);
vi.mock('lib/mission-optimizer/optimizer-client', () => ({
  createOptimizerClient: () => ({
    run: async (input: OptimizerRequestInput) => {
      asked.push(input);
      return [makeSolution({})];
    },
    terminate() {},
  }),
}));

const TARGET = 'lunar-totem-4';
let store: typeof import('@/store');
let page: Component;

beforeEach(async () => {
  asked.length = 0;
  net.fetch = () => Promise.resolve({});
  vi.resetModules();
  vi.stubGlobal('window', { location: { pathname: '/artifact-explorer/', search: '' } });
  vi.stubGlobal('localStorage', memoryStorage());
  store = await import('@/store');
  store.clearPlayerData();
  page = (await import('@/components/ArtifactMissionOptimizer.vue')).default;
});
afterEach(unmountAll);

// The least the store takes for a save.
const save = (eiUserId: string, tankLevel = 0): { backup: ei.IBackup } => ({
  backup: {
    eiUserId,
    game: { epicResearch: [], goldenEggsEarned: 1000, goldenEggsSpent: 0 },
    artifactsDb: {},
    artifacts: { craftingXp: 0, tankLevel },
  } as unknown as ei.IBackup,
});

// A response the spec hands over when it wants to.
function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>(r => (resolve = r));
  return { promise, resolve };
}

describe('loading a save', () => {
  it('reports a failed fetch on the page and plans with the manual settings', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => void unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      window.location.search = '?playerId=EI1111111111111111';
      net.fetch = () => Promise.reject(new Error('network down'));
      const { state } = mountPage(page, [TARGET]);
      await settle(state);
      expect(state.playerLoadError).toContain('EI1111111111111111: network down');
      expect(asked).toHaveLength(1);
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it("does not keep one player's data under the id of another whose save is missing or incomplete", async () => {
    for (const response of [{}, { backup: { eiUserId: 'EI2222222222222222', game: { epicResearch: [] } } }]) {
      store.setPlayerData(save('EI1111111111111111').backup);
      expect(store.playerInventory.value).not.toBeNull();
      const { state, unmount } = mountPage(page, [TARGET]);
      net.fetch = () => Promise.resolve(response);
      await state.submitPlayerId('EI2222222222222222');
      expect(state.playerId).toBe('EI2222222222222222');
      expect(state.playerLoadError).toContain('EI2222222222222222');
      expect(store.playerInventory.value).toBeNull();
      expect(store.playerGoldenEggs.value).toBeNull();
      unmount();
    }
  });

  it('solves nothing until the save is in, then once, with it', async () => {
    window.location.search = '?playerId=EI1111111111111111';
    const response = deferred();
    net.fetch = () => response.promise;
    const { state } = mountPage(page, [TARGET]);
    await sleep(400);
    expect(state.loadingPlayer).toBe(true);
    expect(asked).toEqual([]);
    response.resolve(save('EI1111111111111111', 3));
    await vi.waitFor(() => expect(state.loadingPlayer).toBe(false));
    await settle(state);
    expect(asked).toHaveLength(1);
    expect(asked[0].fuelCapacity).toBe(store.effectiveFuelTankCapacity.value);
    expect(store.effectiveTankLevel.value).toBe(3);
  });

  it('applies the last player asked for, whichever response comes back last', async () => {
    const first = deferred();
    const second = deferred();
    const { state } = mountPage(page, [TARGET]);
    net.fetch = id => (id === 'EI1111111111111111' ? first.promise : second.promise);
    const a = state.submitPlayerId('EI1111111111111111');
    const b = state.submitPlayerId('EI2222222222222222');
    second.resolve(save('EI2222222222222222', 5));
    await b;
    first.resolve(save('EI1111111111111111', 1));
    await a;
    expect(store.playerTankLevel.value).toBe(5);
    expect(state.loadingPlayer).toBe(false);
  });
});

describe('the gem budget the page sends', () => {
  it('is a total for the plan, and absent while unlimited', async () => {
    const { state } = mountPage(page, [TARGET]);
    await settle(state);
    expect(asked[0].gemBudget).toBeUndefined();
    store.setGemCostMode('custom');
    store.setGemCostInput('10S');
    await settle(state);
    expect(asked).toHaveLength(2);
    expect(asked[1].gemBudget).toBe(store.effectiveGemBudget.value);
    expect(asked[1].gemBudget! / 10e24).toBeCloseTo(1, 12);
    expect(asked[1]).not.toHaveProperty('maximumCost');
  });
});

// STA-13: a solver that throws used to read as an answer that launches nothing. Runs the real page and the real
// `optimizeFull` on a HiGHS that fails every call.
import { afterEach, expect, it, vi } from 'vitest';
import type { OptimizerRequestInput } from 'lib/mission-optimizer/optimizer-client';
import { memoryStorage, mountPage, settle, unmountAll } from './page-harness';

vi.mock('lib', async importOriginal => ({
  ...(await importOriginal<typeof import('lib')>()),
  getSavedPlayerID: () => undefined,
}));
vi.mock('@/components/optimizer/OptimizerSidebar.vue', async () => (await import('./page-harness')).stub());
vi.mock('@/components/optimizer/OptimizerInventoryPanel.vue', async () => (await import('./page-harness')).stub());
vi.mock('ui/components/mission-optimizer/OptimizerSolutionCard.vue', async () =>
  (await import('./page-harness')).stub()
);
// By path: the package is a dependency of `lib`, so its bare name does not resolve from here.
vi.mock('../../../../lib/node_modules/highs', () => ({
  default: async () => ({
    solve: () => {
      throw new Error('HiGHS error -1');
    },
  }),
}));
vi.mock('lib/mission-optimizer/optimizer-client', async () => {
  const { optimizeFull } = await import('lib/mission-optimizer/optimizer-core');
  return {
    createOptimizerClient: () => ({
      run: async (input: OptimizerRequestInput) => [await optimizeFull(input)],
      terminate() {},
    }),
  };
});

afterEach(unmountAll);

it('shows a solver failure as an error, not as a plan that launches nothing', async () => {
  vi.stubGlobal('window', { location: { pathname: '/artifact-explorer/', search: '' } });
  vi.stubGlobal('localStorage', memoryStorage());
  const store = await import('@/store');
  const page = (await import('@/components/ArtifactMissionOptimizer.vue')).default;
  store.setWaitTimeDays('2d');
  const { state } = mountPage(page, ['lunar-totem-4']);
  await settle(state);
  expect(state.computeError).toContain('HiGHS failed: HiGHS error -1');
  expect(state.noAnswerMessage).toBe('');
  expect(state.solutionViews).toEqual([]);
}, 120_000);

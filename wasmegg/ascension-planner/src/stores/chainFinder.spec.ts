import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';

vi.mock('@/lib/chainFinder/oneDayBuilds', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/chainFinder/oneDayBuilds')>()),
  fetchOneDayBuilds: () => Promise.resolve(null),
}));

import { useChainFinderStore } from './chainFinder';
import { useInitialStateStore } from './initialState';

/** A shown answer and an open comparison, as a finished search leaves them. */
function showAnswer(store: ReturnType<typeof useChainFinderStore>) {
  store.answer = { startTE: 100 } as unknown as typeof store.answer;
  store.comparison = { status: 'ready' } as unknown as typeof store.comparison;
  store.answerCollapsed = true;
  store.status = 'done';
  store.error = 'a message about the last account';
}

describe('Chain Finder on another account', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("clears the last account's answer when another account loads", async () => {
    const initialState = useInitialStateStore();
    initialState.playerId = 'EI1111111111111111';
    const store = useChainFinderStore();
    store.targetTE = 200;
    showAnswer(store);

    initialState.playerId = 'EI2222222222222222';
    await nextTick();

    expect(store.answer).toBeNull();
    expect(store.comparison).toBeNull();
    expect(store.answerCollapsed).toBe(false);
    expect(store.status).toBe('idle');
    expect(store.error).toBe('');
    // Inputs that aren't the account's stay.
    expect(store.targetTE).toBe(200);
  });

  it('keeps the answer when the same account loads again', async () => {
    const initialState = useInitialStateStore();
    initialState.playerId = 'EI1111111111111111';
    const store = useChainFinderStore();
    showAnswer(store);

    initialState.playerId = 'EI1111111111111111';
    await nextTick();

    expect(store.answer).not.toBeNull();
    expect(store.status).toBe('done');
  });
});

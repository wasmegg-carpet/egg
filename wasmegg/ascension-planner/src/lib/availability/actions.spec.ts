import { describe, expect, it } from 'vitest';
import { createSimAction } from '@/types/actions/meta';
import { ACTION_CLASS, classOf, countAvailabilityHolds, isPlayerAction, levelFor } from './actions';

describe('action classes', () => {
  it('gates purchases and prestiges at all, TE-phase shifts at shift, and nothing else', () => {
    expect(levelFor(classOf('buy_research'))).toBe('all');
    expect(levelFor(classOf('start_ascension'))).toBe('all');
    expect(levelFor(classOf('start_ascension'), { lastPrestige: true })).toBe('none');
    expect(levelFor(classOf('shift'))).toBe('shift');
    expect(levelFor(classOf('shift', { buildPhase: true }))).toBe('all');
    for (const t of ['toggle_sale', 'wait_for_te', 'modify_bank', 'notification', 'wait_for_research_sale'] as const) {
      expect(levelFor(classOf(t))).toBe('none');
    }
  });

  it('knows player actions', () => {
    const players = Object.keys(ACTION_CLASS).filter(t => isPlayerAction(t as keyof typeof ACTION_CLASS));
    expect(players.sort()).toEqual(
      [
        'buy_hab', 'buy_research', 'buy_silo', 'buy_train_car', 'buy_vehicle', 'change_artifacts',
        'equip_artifact_set', 'launch_missions', 'remove_fuel', 'shift', 'start_ascension', 'store_fuel',
        'update_artifact_set',
      ].sort()
    );
  });

  it('counts holds, not plain waits, and a split hold once', () => {
    const hold = (from: number) =>
      createSimAction('wait_for_time', { totalTimeSeconds: 60, availability: { need: 'all', held: 'build', from, to: from + 60 } });
    const plain = createSimAction('wait_for_time', { totalTimeSeconds: 60 });
    const toggle = createSimAction('toggle_sale', { saleType: 'research', active: true, multiplier: 0.3 });
    // One hold split by a sale toggle, a plain wait, a second hold.
    expect(countAvailabilityHolds([hold(0), toggle, hold(0), plain, hold(500)])).toBe(2);
  });
});

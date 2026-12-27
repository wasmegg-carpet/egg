// The sidebar's budgets as the solve sees them: the fuel tank, the total gem budget and the crafting cost cap.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fuelTankSizes } from 'lib';
import { normalizeBudgetInput, parseBudgetInput } from '@/store/budget-input';

let store: typeof import('@/store');
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('window', { location: { pathname: '/artifact-explorer/' } });
  vi.stubGlobal('localStorage', {});
  store = await import('@/store');
});

describe('optimizer budgets', () => {
  it('uses the manual tank level without a save, and the save level over it unless overridden', () => {
    for (const level of [0, 2, 7]) {
      store.setTankLevel(level);
      expect(store.effectiveFuelTankCapacity.value).toBe(fuelTankSizes[level]);
    }
    store.playerTankLevel.value = 3;
    expect(store.effectiveTankLevel.value).toBe(3);
    store.setOverrideTankLevel(true);
    store.setTankLevel(1);
    expect(store.effectiveTankLevel.value).toBe(1);
  });

  it('sends no gem budget while unlimited, and keeps the typed one for when it is switched back on', () => {
    expect(store.gemCostMode.value).toBe('unlimited');
    expect(store.effectiveGemBudget.value).toBeUndefined();
    store.setGemCostMode('custom');
    store.setGemCostInput('10S');
    expect(store.effectiveGemBudget.value).toBe(parseBudgetInput('10S'));
    store.setGemCostMode('unlimited');
    expect(store.effectiveGemBudget.value).toBeUndefined();
    store.setGemCostMode('custom');
    expect(store.effectiveGemBudget.value).toBe(parseBudgetInput('10S'));
  });

  it('blocks the solve on an invalid draft rather than reusing the last number that parsed', () => {
    store.setGemCostMode('custom');
    store.setGemCostInput('10M');
    store.setMaxGoldenEggCostEnabled(true);
    store.setCraftingCostInput('2M');
    for (const raw of ['', 'oops', '-1', 'Infinity', '1e999']) {
      store.setGemCostInput(raw);
      store.setCraftingCostInput(raw);
      expect(store.effectiveGemBudget.value).toBeNaN();
      expect(store.effectiveCraftingBudget.value).toBeNaN();
      expect(store.costBudgetsValid.value).toBe(false);
      expect(store.gemCostInput.value).toBe(raw);
    }
    store.setGemCostMode('unlimited');
    store.setMaxGoldenEggCostEnabled(false);
    expect(store.costBudgetsValid.value).toBe(true);
    store.setGemCostMode('custom');
    store.setGemCostInput('0');
    expect(store.effectiveGemBudget.value).toBe(0);
  });

  it('shows a stored cap in OoM units while still enforcing it to the digit', () => {
    store.setMaxGoldenEggCostEnabled(true);
    store.setMaxGoldenEggCost(1234567);
    expect(store.craftingCostInput.value).toBe('1.235M');
    expect(store.effectiveCraftingBudget.value).toBe(1234567);
    // Leaving the field untouched does not round the cap to what is shown.
    store.normalizeCraftingCostDraft();
    expect(store.effectiveCraftingBudget.value).toBe(1234567);
    store.setCraftingCostInput('1.235M');
    expect(store.effectiveCraftingBudget.value).toBe(1235000);
  });

  it('re-spells a typed budget on leaving the field without changing it, and leaves an invalid one as typed', () => {
    store.setGemCostMode('custom');
    store.setGemCostInput('10000000');
    store.normalizeGemCostDraft();
    expect(store.gemCostInput.value).toBe('10M');
    expect(store.effectiveGemBudget.value).toBe(10e6);
    store.setGemCostInput('bad');
    store.normalizeGemCostDraft();
    expect(store.gemCostInput.value).toBe('bad');
    expect(store.costBudgetsValid.value).toBe(false);
  });

  it('drops a crafting cost draft with the cap it was typed for', () => {
    store.setMaxGoldenEggCostEnabled(true);
    store.setCraftingCostInput('oops');
    store.setMaxGoldenEggCostEnabled(false);
    store.setMaxGoldenEggCostEnabled(true);
    expect(store.costBudgetsValid.value).toBe(true);
    store.setCraftingCostInput('oops');
    store.setMaxGoldenEggCost(5e6);
    expect(store.effectiveCraftingBudget.value).toBe(5e6);
    expect(store.craftingCostInput.value).toBe('5M');
  });
});

describe('cost input normalization', () => {
  it('normalizes only valid values without rounding their numeric meaning', () => {
    for (const raw of ['1000000', ' 2M ', '0', '123456789.12345', '10S']) {
      expect(parseBudgetInput(normalizeBudgetInput(raw))).toBe(parseBudgetInput(raw));
    }
    expect(normalizeBudgetInput('1000000')).toBe('1M');
    expect(normalizeBudgetInput('invalid')).toBe('invalid');
  });
});

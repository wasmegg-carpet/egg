import { describe, expect, it } from 'vitest';
import type { CustomTableEntry } from 'lib/cloud/library';
import { chosenTable } from './useCustomTable';

const entry = (id: string, savedAt: number): CustomTableEntry => ({ id, name: id, from: 120, to: 489, delivery: [], silo: false, size: 1, savedAt });

describe('chosenTable', () => {
  const tables = [entry('a', 10), entry('b', 30), entry('c', 20)];

  it('is the default table when that was chosen', () => {
    expect(chosenTable('default', tables)).toBeNull();
  });

  it('is the table chosen by id', () => {
    expect(chosenTable('c', tables)?.id).toBe('c');
  });

  it('falls back to the newest table when nothing (or a removed table) was chosen', () => {
    expect(chosenTable('', tables)?.id).toBe('b');
    expect(chosenTable('gone', tables)?.id).toBe('b');
  });

  it('is the default table when there are none', () => {
    expect(chosenTable('', [])).toBeNull();
    expect(chosenTable('a', [])).toBeNull();
  });
});

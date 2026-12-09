// Reads the account values the solver needs from a player backup.

import { Artifact, ArtifactSet, ei, getNumProphecyEggs, getNumSoulEggs, getNumTruthEggs, newItem } from 'lib';
import { Account } from './model';

export interface EquippedSet {
  label: string;
  hosts: string; // e.g. "Demeters necklace, Tungsten ankh"
  eggValue: number;
  soulBonus: number;
  prophecyBonus: number;
  total: number; // soul + prophecy bonus, used to rank sets with equal egg value
  cubeDiscount: number | null; // Puzzle Cube research discount if one is in this set
}

const Name = ei.ArtifactSpec.Name;

/** Research discount (0..1) of a puzzle cube; the game stores it as a negative effect. */
function cubeDiscountOf(artifact: Artifact): number {
  return Math.abs(artifact.effectDelta);
}

/** Best Puzzle Cube anywhere in the inventory as a research discount, or null if none is owned. */
export function bestCubeDiscount(backup: ei.IBackup): number | null {
  let best: number | null = null;
  for (const item of backup.artifactsDb?.inventoryItems ?? []) {
    const spec = item.artifact?.spec;
    if (!spec || spec.name !== Name.PUZZLE_CUBE) continue;
    const d = cubeDiscountOf(new Artifact(newItem(spec), []));
    if (best === null || d > best) best = d;
  }
  return best;
}

/** Hab space multiplier of the best Ornate Gusset in the inventory (1 if none is owned). */
export function bestGussetMultiplier(backup: ei.IBackup): number {
  let best = 1;
  for (const item of backup.artifactsDb?.inventoryItems ?? []) {
    const spec = item.artifact?.spec;
    if (!spec || spec.name !== Name.ORNATE_GUSSET) continue;
    const m = new ArtifactSet([new Artifact(newItem(spec), [])], false).habSpaceMultiplier;
    if (m > best) best = m;
  }
  return best;
}

function epicLevel(backup: ei.IBackup, id: string): number {
  return backup.game?.epicResearch?.find(r => r.id === id)?.level ?? 0;
}

export function accountFromBackup(backup: ei.IBackup): Account {
  return {
    soulEggs: getNumSoulEggs(backup),
    prophecyEggs: getNumProphecyEggs(backup),
    soulFood: epicLevel(backup, 'soul_eggs'),
    prophecyBonus: epicLevel(backup, 'prophecy_bonus'),
    epicIhr: epicLevel(backup, 'epic_internal_incubators'),
    epicLaying: epicLevel(backup, 'epic_egg_laying'),
    epicRcb: epicLevel(backup, 'epic_multiplier'),
    labUpgrade: epicLevel(backup, 'cheaper_research'),
    eggsOfTruth: getNumTruthEggs(backup),
    artSoulBonus: 0,
    artProphBonus: 0,
  };
}

/** Every artifact set the player has equipped across their farms, decoded into farm multipliers. */
export function equippedSets(backup: ei.IBackup): EquippedSet[] {
  const db = backup.artifactsDb;
  if (!db?.inventoryItems || !db.activeArtifactSets) return [];
  const byId = new Map(db.inventoryItems.map(item => [item.itemId!, item.artifact!]));
  const sets: EquippedSet[] = [];
  db.activeArtifactSets.forEach((set, index) => {
    const artifacts: Artifact[] = [];
    for (const slot of set.slots ?? []) {
      if (!slot.occupied) continue;
      const complete = byId.get(slot.itemId!);
      if (!complete) continue;
      artifacts.push(
        new Artifact(
          newItem(complete.spec!),
          (complete.stones ?? []).map(spec => newItem(spec))
        )
      );
    }
    if (artifacts.length === 0) return;
    const aset = new ArtifactSet(artifacts, false);
    const cube = artifacts.find(a => a.afxId === Name.PUZZLE_CUBE);
    sets.push({
      cubeDiscount: cube ? cubeDiscountOf(cube) : null,
      label: `Set ${index + 1}`,
      hosts: artifacts.map(a => a.name).join(', '),
      eggValue: aset.eggValueMultiplier,
      soulBonus: aset.soulEggBonus,
      prophecyBonus: aset.prophecyEggBonus,
      total: aset.soulEggBonus + aset.prophecyEggBonus,
    });
  });
  return sets;
}

/** The strongest earning set: highest egg value, then highest EB stone bonus. */
export function bestSetIndex(sets: EquippedSet[]): number {
  let best = -1;
  sets.forEach((s, i) => {
    if (
      best < 0 ||
      s.eggValue > sets[best].eggValue + 1e-9 ||
      (Math.abs(s.eggValue - sets[best].eggValue) <= 1e-9 && s.total > sets[best].total)
    ) {
      best = i;
    }
  });
  return best;
}

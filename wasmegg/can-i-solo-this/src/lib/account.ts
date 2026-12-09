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
    sets.push({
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

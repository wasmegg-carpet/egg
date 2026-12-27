import { boostName, contractSeasons, ei, eggName, formatEIValue, rewardName } from 'lib';

import { Contract } from './contractList';
import { GameEvent } from './events';

// Custom emoji IDs as used on the Egg, Inc. Discord server.
const GRADE_EMOJI_IDS: { [grade: string]: string } = {
  c: '1116157383895437312',
  b: '1116157427751071805',
  a: '1116157466611298414',
  aa: '1116157492917960836',
  aaa: '1116157518138322964',
};

const BOOST_DISPLAY_NAMES: { [boostId: string]: string } = {
  jimbos_blue: "Jimbo's Bird Feed (2x earnings for 1 hr)",
  jimbos_blue_v2: "Jimbo's Bird Feed (3x earnings for 20 mins)",
  jimbos_blue_big: "Jimbo's Bird Feed (3x earnings for 4 hrs)",
  jimbos_purple: "Jimbo's Bird Feed (10x earnings for 30 mins)",
  jimbos_purple_v2: "Jimbo's Bird Feed (10x earnings for 15 mins)",
  jimbos_purple_big: "Jimbo's Bird Feed (10x earnings for 3 hrs)",
  jimbos_orange: "Jimbo's Bird Feed (50x earnings for 10 mins)",
  jimbos_orange_big: "Jimbo's Bird Feed (50x earnings for 2 hrs)",
  tachyon_prism_blue: 'Tachyon Prism (10x IHR for 30 mins)',
  tachyon_prism_blue_v2: 'Tachyon Prism (10x IHR for 10 mins)',
  tachyon_prism_blue_big: 'Tachyon Prism (10x IHR for 4 hrs)',
  tachyon_prism_purple: 'Tachyon Prism (100x IHR for 20 mins)',
  tachyon_prism_purple_v2: 'Tachyon Prism (100x IHR for 10 mins)',
  tachyon_prism_purple_big: 'Tachyon Prism (100x IHR for 2 hrs)',
  tachyon_prism_orange: 'Tachyon Prism (1000x IHR for 10 mins)',
  tachyon_prism_orange_big: 'Tachyon Prism (1000x IHR for 1 hr)',
  soul_beacon_blue: 'Soul Beacon (5x SE for 1 hr)',
  soul_beacon_blue_v2: 'Soul Beacon (5x SE for 30 mins)',
  soul_beacon_purple: 'Soul Beacon (50x SE for 30 mins)',
  soul_beacon_purple_v2: 'Soul Beacon (50x SE for 20 mins)',
  soul_beacon_orange: 'Soul Beacon (500x SE for 10 mins)',
  boost_beacon_blue: 'Boost Beacon (2x boosts for 30 mins)',
  boost_beacon_purple: 'Boost Beacon (10x boosts for 10 mins)',
  boost_beacon_blue_big: 'Boost Beacon (5x boosts for 1 hr)',
  boost_beacon_orange: 'Boost Beacon (50x boosts for 10 mins)',
  soul_mirror_blue: 'Soul Mirror (10 mins)',
  soul_mirror_purple: 'Soul Mirror (1 hr)',
  soul_mirror_orange: 'Soul Mirror (1 day)',
  quantum_bulb: 'Quantum Warming Bulb',
  dilithium_bulb: 'Dilithium Bulb',
};

// PE maxima as of the Fall 2026 season; each subsequent season adds one seasonal PE.
const PE_BASELINE_SEASON_ID = 'fall_2026';
const PE_FROM_CONTRACTS_BASELINE = 171;
const MAX_PE_BASELINE = 235;

const LEGGACY_HEADER =
  '**LEGGACY CONTRACT** - If you already played and completed this contract, your only reward will be Contract Score points. Leggacies do not give Seasonal Score.';
const LEGGACY_ULTRA_HEADER =
  '**LEGGACY ULTRA CONTRACT** - Egg, Inc. Ultra subscribers only - If you already played and completed this contract, your only reward will be Contract Score points. CS points for Leggacies do not apply to the current season rewards.';

const CONTRACTS_ROLE_ID = '477271773780639754';
const COLLEGGTIBLES_ROLE_ID = '1293951553006469231';
const COLLEGGTIBLES_CHANNEL_ID = '877532667338432533';

function roleMention(roleId: string, noPing: boolean): string {
  const mention = `<@&${roleId}>`;
  return noPing ? `\`${mention}\`` : mention;
}

function colleggtiblesOptOutNote(noPing: boolean): string {
  return `This is a ${roleMention(COLLEGGTIBLES_ROLE_ID, noPing)} - to remove future pings for Colleggtibles, see <#${COLLEGGTIBLES_CHANNEL_ID}>`;
}

function seasonsSincePeBaseline(now = Date.now() / 1000): number {
  const baselineStartTime = contractSeasons.get(PE_BASELINE_SEASON_ID)?.startTime ?? 0;
  if (!baselineStartTime) {
    return 0;
  }
  let count = 0;
  for (const season of contractSeasons.values()) {
    const startTime = season.startTime ?? 0;
    if (startTime > baselineStartTime && startTime <= now) {
      count++;
    }
  }
  return count;
}

function maxPeNote(): string {
  const extraSeasons = seasonsSincePeBaseline();
  return `Max PE from contracts after completion, including seasonal rewards: ${
    PE_FROM_CONTRACTS_BASELINE + extraSeasons
  }. Max PE after completion: ${MAX_PE_BASELINE + extraSeasons}`;
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return '0';
  }
  // The game (and the Discord server) spells the thousands suffix in lowercase.
  return formatEIValue(value, { precision: 3, trim: true }).replace(/K$/, 'k');
}

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function gradeKey(grade: ei.Contract.PlayerGrade | null | undefined): string | null {
  switch (grade) {
    case ei.Contract.PlayerGrade.GRADE_C:
      return 'c';
    case ei.Contract.PlayerGrade.GRADE_B:
      return 'b';
    case ei.Contract.PlayerGrade.GRADE_A:
      return 'a';
    case ei.Contract.PlayerGrade.GRADE_AA:
      return 'aa';
    case ei.Contract.PlayerGrade.GRADE_AAA:
      return 'aaa';
    default:
      return null;
  }
}

function gradeLabel(grade: ei.Contract.PlayerGrade | null | undefined): string {
  return gradeKey(grade)?.toUpperCase() ?? '';
}

function gradeEmoji(grade: ei.Contract.PlayerGrade | null | undefined): string {
  const key = gradeKey(grade);
  const id = key ? GRADE_EMOJI_IDS[key] : undefined;
  return id ? `<:grade_${key}:${id}>` : '';
}

function eggDisplay(contract: Contract): string {
  if (contract.egg == null) {
    return '';
  }
  const name = eggName(contract.egg, contract.customEggId);
  // Discord resolves :emoji_name: to the server's emoji on send. Egg emojis are named egg_<egg name>,
  // lowercased with spaces removed; custom eggs use their identifier.
  const key =
    contract.egg === ei.Egg.CUSTOM_EGG && contract.customEggId
      ? contract.customEggId
      : name.toLowerCase().replace(/\s+/g, '');
  return `${name} :egg_${key}:`;
}

function boostDisplayName(id: string): string {
  return BOOST_DISPLAY_NAMES[id] ?? boostName(id);
}

function rewardText(goal: ei.Contract.IGoal): string {
  const amount = goal.rewardAmount ?? 0;
  switch (goal.rewardType) {
    case ei.RewardType.GOLD:
      return `+${formatNumber(amount)} GE`;
    case ei.RewardType.PIGGY_FILL:
      return `+${formatNumber(amount)} GE to the Piggy Bank`;
    case ei.RewardType.SOUL_EGGS:
      return `+${formatNumber(amount)} Soul Eggs`;
    case ei.RewardType.EGGS_OF_PROPHECY:
      return `+${pluralize(amount, 'Prophecy Egg')}`;
    case ei.RewardType.EPIC_RESEARCH_ITEM:
      return `+${amount} ${rewardName(goal)}`;
    case ei.RewardType.PIGGY_MULTIPLIER:
      return `\u00d7${formatNumber(amount)} Piggy Multiplier`;
    case ei.RewardType.PIGGY_LEVEL_BUMP:
      return `+${pluralize(amount, 'Piggy Level')}`;
    case ei.RewardType.BOOST:
      return `+${amount} ${boostDisplayName(goal.rewardSubType ?? '')}`;
    case ei.RewardType.ARTIFACT_CASE:
      return `+${pluralize(amount, 'Randomish Artifact')}`;
    case ei.RewardType.ARTIFACT:
      return `+${pluralize(amount, 'Artifact')}`;
    case ei.RewardType.SHELL_SCRIPT:
      return `+${pluralize(amount, 'Ticket')}`;
    case ei.RewardType.VIRTUE_GEM:
      return `+${pluralize(amount, 'Virtue Gem')}`;
    case ei.RewardType.CHICKEN:
      return `+${pluralize(amount, 'Chicken')}`;
    case ei.RewardType.BOOST_TOKEN:
      return `+${pluralize(amount, 'Boost Token')}`;
    case ei.RewardType.CASH:
      return `+${formatNumber(amount)} Cash`;
    default:
      return `+${amount} ${rewardName(goal)}`;
  }
}

function goalLines(goals: ei.Contract.IGoal[], lengthSeconds: number): string[] {
  const lines = goals.map(
    (goal, index) => `  Tier ${index + 1}; ${formatNumber(goal.targetAmount ?? 0)}: ${rewardText(goal)}`
  );
  if (lengthSeconds > 0) {
    const days = Math.round(lengthSeconds / 86400);
    lines.push(`Time to complete: ${days} ${days === 1 ? 'day' : 'days'}`);
  }
  const finalTarget = goals.at(-1)?.targetAmount ?? 0;
  if (finalTarget > 0 && lengthSeconds > 0) {
    const perHour = finalTarget / (lengthSeconds / 3600);
    const perSecond = finalTarget / lengthSeconds;
    lines.push(`Avg needed: ${formatNumber(perHour)}/hr or ${formatNumber(perSecond)}/s`);
  }
  return lines;
}

export interface DiscordFormatOptions {
  noPing?: boolean;
}

export function formatContractForDiscord(contract: Contract, options: DiscordFormatOptions = {}): string {
  const noPing = options.noPing ?? false;
  const lines: string[] = [];

  if (contract.type === 'Leggacy') {
    lines.push(contract.ccOnly ? LEGGACY_ULTRA_HEADER : LEGGACY_HEADER);
  } else {
    lines.push(contract.season ? `**NEW CONTRACT (${contract.season})**` : '**NEW CONTRACT**');
  }
  lines.push('');
  lines.push(`***${contract.name}*** (ID: \`${contract.id}\`)`);
  const egg = eggDisplay(contract);
  if (egg) {
    lines.push(egg);
  }
  lines.push('');

  if (contract.gradeSpecs?.length) {
    for (const spec of contract.gradeSpecs) {
      const emoji = gradeEmoji(spec.grade);
      lines.push(`Grade ${gradeLabel(spec.grade)}${emoji ? ` ${emoji}` : ''}`.trimEnd());
      lines.push(...goalLines(spec.goals ?? [], spec.lengthSeconds ?? 0));
      lines.push('');
    }
  } else if (contract.goalSets?.length) {
    const labels = ['Elite', 'Standard'];
    const goalSets = contract.goalSets;
    goalSets.forEach((goalSet, index) => {
      lines.push(labels[index] ?? `Goals ${index + 1}`);
      lines.push(...goalLines(goalSet.goals ?? [], contract.lengthSeconds ?? 0));
      lines.push('');
    });
  } else if (contract.goals?.length) {
    lines.push('Goals');
    lines.push(...goalLines(contract.goals, contract.lengthSeconds ?? 0));
    lines.push('');
  }

  if (contract.minutesPerToken) {
    lines.push(`Boost Token Interval: ${contract.minutesPerToken} minutes`);
  }
  if (contract.maxCoopSize) {
    lines.push(`Max coop size: **${contract.maxCoopSize}**`);
  }
  if (contract.expirationTime) {
    lines.push(`Valid until: <t:${Math.floor(contract.expirationTime)}:F>`);
  }

  lines.push('');
  lines.push(maxPeNote());
  lines.push('');
  lines.push(roleMention(CONTRACTS_ROLE_ID, noPing));
  lines.push('React for future pings from contracts, unreact for the opposite');
  if (contract.egg === ei.Egg.CUSTOM_EGG) {
    lines.push('');
    lines.push(colleggtiblesOptOutNote(noPing));
  }

  return lines.join('\n').trimEnd();
}

const EVENTS_ROLE_ID = '702216759696031795';
const ULTRA_EVENTS_ROLE_ID = '1135574422682603684';
const EVENT_PING_TOGGLE_CHANNEL_ID = '877532667338432533';

interface EventRolePair {
  base: string;
  ultra: string;
}

const EVENT_ROLE_PAIRS: { [type: string]: EventRolePair } = {
  'mission-capacity': { base: '1170832125201756270', ultra: '1170832001729843240' },
  'piggy-cap-boost': { base: '1170832254478602310', ultra: '1170832179123728476' },
  'boost-sale': { base: '1170832612651192411', ultra: '1170832547182301194' },
  'mission-duration': { base: '1238875623921815692', ultra: '1239280678764281978' },
  'gift-boost': { base: '1377626302462296225', ultra: '1377626194891116584' },
};

const PRESTIGE_DOUBLE_ROLE_PAIR: EventRolePair = {
  base: '1170832381914124429',
  ultra: '1170832314650083439',
};
const PRESTIGE_TRIPLE_ROLE_PAIR: EventRolePair = {
  base: '1170832496015982712',
  ultra: '1170832435034996786',
};

interface EventTypeMeta {
  name: string;
  description: string;
}

const EVENT_TYPE_META: { [type: string]: EventTypeMeta } = {
  'hab-sale': { name: 'Hen House Sale', description: 'Applies to all hen houses.' },
  'vehicle-sale': { name: 'Vehicle Sale', description: 'Applies to all vehicles.' },
  'research-sale': { name: 'Research Sale', description: 'Only applies to Common Research.' },
  'epic-research-sale': { name: 'Epic Research Sale', description: 'Only applies to Epic Research.' },
  'boost-sale': { name: 'Boost Sale', description: 'Boost prices are reduced!' },
  'crafting-sale': { name: 'Crafting Sale', description: 'Artifact crafting prices are reduced!' },
  'shell-sale': { name: 'Shell Sale', description: 'Shell prices are reduced!' },
  'piggy-boost': { name: 'Piggy Boost', description: 'Rate piggy fills is increased.' },
  'piggy-cap-boost': { name: 'Unlimited Piggy', description: 'The piggy bank has no capacity limit.' },
  'prestige-boost': {
    name: 'Prestige Boost',
    description: 'Collect more soul eggs on prestige, you must prestige to take advantage of this event.',
  },
  'earnings-boost': { name: 'Cash Boost', description: 'Regular earnings are increased.' },
  'drone-boost': { name: 'Generous Drones', description: 'Drones will produce larger rewards.' },
  'gift-boost': { name: 'Generous Gifts', description: 'Boost applies to random gifts and video gifts.' },
  'mission-fuel': { name: 'Mission Fuel Boost', description: 'Artifact ships fuel faster' },
  'mission-capacity': {
    name: 'Mission Capacity Boost',
    description: 'Artifact ships launched have bigger capacity.',
  },
  'mission-duration': { name: 'Mission Speed Boost', description: 'Artifact ships return faster.' },
  'boost-duration': {
    name: 'Boost Time+',
    description: 'Boosts last longer, you must start a boost during the event.',
  },
};

function eventRolePairs(event: GameEvent): EventRolePair[] {
  if (event.type === 'prestige-boost') {
    const multiplier = Math.round(event.multiplier);
    const pairs: EventRolePair[] = [];
    // Double Prestige is pinged for every prestige event; Triple Prestige joins in at 3x and above.
    if (multiplier >= 2) {
      pairs.push(PRESTIGE_DOUBLE_ROLE_PAIR);
    }
    if (multiplier >= 3) {
      pairs.push(PRESTIGE_TRIPLE_ROLE_PAIR);
    }
    return pairs;
  }
  const pair = EVENT_ROLE_PAIRS[event.type];
  return pair ? [pair] : [];
}

function eventTypeMeta(type: string): EventTypeMeta {
  const meta = EVENT_TYPE_META[type];
  if (meta) {
    return meta;
  }
  const name = type.replace(/-/g, ' ');
  return { name: name.charAt(0).toUpperCase() + name.slice(1), description: '' };
}

function titleCaseEventMessage(message: string): string {
  return message
    .toLowerCase()
    .split(' ')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
    .replace(/(\d)x/g, '$1X');
}

export function formatEventsForDiscord(dayEvents: GameEvent[], options: DiscordFormatOptions = {}): string {
  const noPing = options.noPing ?? false;
  const lines: string[] = [];
  lines.push(dayEvents.length === 1 ? '**SPECIAL EVENT**' : '**SPECIAL EVENTS**');
  lines.push('');
  for (const event of dayEvents) {
    if (event.ultra) {
      lines.push('Ultra Event - Egg, Inc. Ultra subscribers only');
    }
    const meta = eventTypeMeta(event.type);
    lines.push(`**${meta.name}**`);
    if (meta.description) {
      lines.push(meta.description);
    }
    lines.push(`**${titleCaseEventMessage(event.message)}**`);
    lines.push(`Events ends at: <t:${Math.floor(event.endTimestamp)}:F>`);
    lines.push('');
  }

  // Role pings follow the convention of the official posts: all base roles first (in event order),
  // then the Ultra-specific roles, and Ultra Events last. Ultra events ping only Ultra roles; normal
  // events ping their base role and the matching Ultra role, since Ultra subscribers get both.
  const baseRoleIds: string[] = [];
  const ultraRoleIds: string[] = [];
  const addRole = (roles: string[], roleId: string | undefined) => {
    if (roleId && !roles.includes(roleId)) {
      roles.push(roleId);
    }
  };
  let hasUltraEvent = false;
  for (const event of dayEvents) {
    if (event.ultra) {
      hasUltraEvent = true;
    }
    for (const pair of eventRolePairs(event)) {
      if (event.ultra) {
        addRole(ultraRoleIds, pair.ultra);
      } else {
        addRole(baseRoleIds, pair.base);
        addRole(ultraRoleIds, pair.ultra);
      }
    }
  }
  const roleIds = [...baseRoleIds, ...ultraRoleIds];
  if (hasUltraEvent) {
    addRole(roleIds, ULTRA_EVENTS_ROLE_ID);
  }
  if (roleIds.length > 0) {
    lines.push(...roleIds.map(roleId => roleMention(roleId, noPing)));
    lines.push(`Ping toggling happens here: <#${EVENT_PING_TOGGLE_CHANNEL_ID}>`);
    lines.push('');
  }

  lines.push(roleMention(EVENTS_ROLE_ID, noPing));
  lines.push(
    'React to this for future pings from events, unreact for the opposite. No need to react if you got a ping from that^ and want more.'
  );

  return lines.join('\n').trimEnd();
}

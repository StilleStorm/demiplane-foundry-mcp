/** The sf2e system's skills (CONFIG.PF2E.skills keys); lores are separate. */
export const SF2E_SKILLS = [
  'acrobatics',
  'arcana',
  'athletics',
  'computers',
  'crafting',
  'deception',
  'diplomacy',
  'intimidation',
  'medicine',
  'nature',
  'occultism',
  'performance',
  'piloting',
  'religion',
  'society',
  'stealth',
  'survival',
  'thievery',
];

export const ATTRIBUTES: Record<string, 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha'> = {
  strength: 'str',
  dexterity: 'dex',
  constitution: 'con',
  intelligence: 'int',
  wisdom: 'wis',
  charisma: 'cha',
};

/** The level a rank needs: expert any, master 7, legendary 15. */
export function minLevelForRank(rank: number): number {
  return rank >= 4 ? 15 : rank === 3 ? 7 : 1;
}

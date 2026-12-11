/** Shared Demiplane character-sheet links. */

const SHEET =
  /^https:\/\/app\.demiplane\.com\/nexus\/([a-z0-9-]+)\/character-sheet\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?(?:[?#].*)?$/i;

export interface SheetLink {
  /** The normalised link: https://app.demiplane.com/nexus/starfinder2e/character-sheet/<id>. */
  url: string;
  characterId: string;
  nexus: string;
}

/** Validate a Starfinder 2e sheet link; anything else is refused before any request. */
export function parseSheetUrl(input: string): SheetLink {
  const m = SHEET.exec(input.trim());
  if (!m) {
    throw new Error(
      'Not a Demiplane character-sheet link. Expected ' +
        'https://app.demiplane.com/nexus/starfinder2e/character-sheet/<id> (the link of a ' +
        'sheet shared publicly).'
    );
  }
  const nexus = m[1].toLowerCase();
  const characterId = m[2].toLowerCase();
  if (nexus !== 'starfinder2e') {
    throw new Error(`This reader only knows Starfinder 2e sheets, not "${nexus}"`);
  }
  return {
    nexus,
    characterId,
    url: `https://app.demiplane.com/nexus/${nexus}/character-sheet/${characterId}`,
  };
}

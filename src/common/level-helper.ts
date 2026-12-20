import {GameVersion} from './game-version';

export type LevelDef = {
  title: string;
  minLv: number;
  maxLv: number;
};

export const MAX_LEVEL = 15;

export const MIN_LEVEL = 1;

export function getMaxMinorBeforePlus(gameVer: GameVersion): number {
  return gameVer > GameVersion.BUDDiES ? 0.5 : 0.6;
}

export function getMinMinorOfPlus(gameVer: GameVersion): number {
  return gameVer > GameVersion.BUDDiES ? 0.6 : 0.7;
}

export function getOfficialLevel(gameVer: GameVersion, level: number): string {
  const absLevel = Math.abs(level);
  const baseLevel = Math.floor(absLevel);
  const minorTenths = Math.round((absLevel - baseLevel) * 10);
  const maxMinorTenths = Math.round(getMaxMinorBeforePlus(gameVer) * 10);
  return minorTenths > maxMinorTenths ? baseLevel + '+' : baseLevel.toString();
}

/**
 * Compute the default level based on the official level.
 * Since BUDDiES PLUS, + starts from x.6. For example,
 *   "10" contains 10.0 - 10.5, and "10+" contains 10.6 - 10.9
 * In BUDDiES or older versions, + starts from x.7.
 */
export function getMinConstant(gameVer: GameVersion, officialLevel: string): number {
  if (!officialLevel) {
    return MIN_LEVEL;
  } else if (officialLevel.endsWith('?')) {
    return getMinConstant(gameVer, officialLevel.substring(0, officialLevel.length - 1));
  }
  const baseLevel = parseInt(officialLevel);
  if (isNaN(baseLevel)) {
    return MIN_LEVEL;
  }
  return officialLevel.endsWith('+') ? baseLevel + getMinMinorOfPlus(gameVer) : baseLevel;
}

export function getMaxConstant(gameVer: GameVersion, officialLevel: string): number {
  if (!officialLevel) {
    return MIN_LEVEL;
  } else if (officialLevel.endsWith('?')) {
    return getMaxConstant(gameVer, officialLevel.substring(0, officialLevel.length - 1));
  }
  const baseLevel = parseInt(officialLevel);
  if (isNaN(baseLevel)) {
    return MIN_LEVEL;
  }
  if (baseLevel >= MAX_LEVEL) {
    return MAX_LEVEL;
  }
  return officialLevel.endsWith('+') ? baseLevel + 0.9 : baseLevel + getMaxMinorBeforePlus(gameVer);
}

export function getDisplayLv(internalLv: number, isUtage: boolean): string {
  const absLv = Math.abs(internalLv);
  if (!Number.isFinite(absLv) || absLv === 0) {
    return '?';
  }
  if (isUtage) {
    return getOfficialLevel(GameVersion.BUDDiES_PLUS, absLv) + '?';
  }
  const lvIsPrecise = internalLv > 0;
  if (lvIsPrecise) {
    return absLv.toFixed(1);
  }
  return absLv.toFixed(1) + '~';
}

export function compareLevels(lv1: number, lv2: number): number {
  if (lv1 === lv2) {
    return 0;
  }
  const absLv1 = Math.abs(lv1);
  const absLv2 = Math.abs(lv2);
  if (absLv1 === absLv2) {
    return lv1 < 0 ? -1 : lv2 < 0 ? 1 : 0;
  }
  return absLv1 < absLv2 ? -1 : absLv2 < absLv1 ? 1 : 0;
}

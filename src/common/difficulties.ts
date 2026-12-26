export const enum Difficulty {
  BASIC = 0,
  ADVANCED = 1,
  EXPERT = 2,
  MASTER = 3,
  ReMASTER = 4,
  UTAGE = 5, // on maimai NET it is 10, but here I use 5 for simplicity
}

export const DIFFICULTIES = [
  Difficulty.BASIC,
  Difficulty.ADVANCED,
  Difficulty.EXPERT,
  Difficulty.MASTER,
  Difficulty.ReMASTER,
];
const DIFFICULTY_TEXT = ['BASIC', 'ADVANCED', 'EXPERT', 'MASTER', 'Re:MASTER', 'UTAGE'];
const DIFFICULTY_SHORT_TEXT = ['BAS', 'ADV', 'EXP', 'MAS', 'ReM', 'UTG'];

export function getDifficultyName(diff: Difficulty): string {
  return DIFFICULTY_TEXT[diff] ?? '';
}

export function getDifficultyNameForDxRatingNet(d: Difficulty): string {
  switch (d) {
    case Difficulty.BASIC:
      return 'basic';
    case Difficulty.ADVANCED:
      return 'advanced';
    case Difficulty.EXPERT:
      return 'expert';
    case Difficulty.MASTER:
      return 'master';
    case Difficulty.ReMASTER:
      return 'remaster';
    case Difficulty.UTAGE:
      return 'utage';
    default:
      return 'unknown';
  }
}

export function getDifficultyFromShortName(diff: string): Difficulty {
  return DIFFICULTY_SHORT_TEXT.findIndex((d) => d.toLowerCase() === diff.toLowerCase());
}

export function getDifficultyShortName(diff: Difficulty): string {
  return DIFFICULTY_SHORT_TEXT[diff];
}

export function getDifficultyByName(cn: string): Difficulty | null {
  const normalized = cn.toUpperCase();
  const diff = DIFFICULTY_TEXT.findIndex((name) => name.toUpperCase() === normalized);
  if (diff >= 0) {
    return diff;
  }
  return normalized === 'REMASTER' ? Difficulty.ReMASTER : null;
}

export function getDifficultyForRecord(row: HTMLElement): Difficulty | null {
  const diffImg = row.querySelector(
    '.playlog_top_container img.playlog_diff'
  ) as HTMLImageElement | null;
  if (!diffImg || !diffImg.src) {
    return null;
  }
  const cleanSrc = diffImg.src.replace(/[?#].*$/, '');
  const lastSlashIdx = cleanSrc.lastIndexOf('/');
  const filename = lastSlashIdx >= 0 ? cleanSrc.substring(lastSlashIdx + 1) : cleanSrc;
  const lastUnderscoreIdx = filename.lastIndexOf('_');
  const lastDotIdx = filename.lastIndexOf('.');
  if (lastUnderscoreIdx < 0 || lastDotIdx <= lastUnderscoreIdx) {
    return null;
  }
  return getDifficultyByName(filename.substring(lastUnderscoreIdx + 1, lastDotIdx));
}

/** @return class name to be applied on HTML elements */
export function getDifficultyClassName(diff: Difficulty): string {
  return ['basic', 'advanced', 'expert', 'master', 'remaster', 'utage'][diff] || '';
}

export function getDifficultyTextColor(diff: Difficulty): string {
  return (
    [
      '#45c124', // basic
      '#ffba01', // advanced
      '#ff7b7b', // expert
      '#9f51dc', // master
      '#dbaaff', // remaster
      '#f540f3', // utage
    ][diff] || 'black'
  );
}

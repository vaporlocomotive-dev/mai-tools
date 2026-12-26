import {getDifficultyByName} from './difficulties';
import {normalizeSongName} from './song-name-helper';

export function getSongName(row: HTMLElement) {
  const playRecordSongNameElem = row.querySelector('.basic_block.break');
  if (playRecordSongNameElem) {
    // There can be a "CLEAR!" image before the song name and/or a level div added by
    // addLvToSongTitle after it, so retrieve the song name from the text node rather than
    // blindly reading the last childNode.
    const textNodes = Array.from(playRecordSongNameElem.childNodes).filter(
      (node) => node.nodeType === 3
    );
    const nonEmptyTextNodes = textNodes.filter((node) => node.nodeValue.trim().length > 0);
    const textNode =
      nonEmptyTextNodes[nonEmptyTextNodes.length - 1] || textNodes[textNodes.length - 1];
    if (textNode) {
      return normalizeSongName(textNode.nodeValue);
    }
    return '';
  }
  return normalizeSongName(row.querySelector<HTMLElement>('.music_name_block')?.innerText ?? '');
}

export function getChartLevel(row: HTMLElement) {
  return row.querySelector<HTMLElement>('.music_lv_block')?.innerText ?? '';
}

export function getChartDifficulty(row: HTMLElement) {
  if (!row.classList.contains('pointer')) {
    const actualRow = row.querySelector<HTMLElement>('.pointer');
    row = actualRow || row;
  }
  const match = row.className.match(/music_([a-z]+)_score_back/);
  return match ? getDifficultyByName(match[1]) : null;
}

export function getPlayerName(n: HTMLElement) {
  if (n.className.includes('friend_vs_friend_block')) {
    return n.querySelector<HTMLElement>('.t_l')?.innerText;
  }
  return n.querySelector<HTMLElement>('.name_block')?.innerText;
}

export function getPlayerGrade(n: Document | HTMLElement) {
  const gradeImg = n.querySelector('.user_data_block_line ~ img.h_25[src*="grade_"]');
  if (gradeImg instanceof HTMLImageElement) {
    const gradeIdx = gradeImg.src.lastIndexOf('grade_');
    if (gradeIdx < 0) {
      return null;
    }
    return gradeImg.src.substring(gradeIdx + 6, gradeIdx + 8);
  }
  return null;
}

export function getAchievement(row: HTMLElement, isFriendScore = false): number {
  const elem = isFriendScore
    ? row.querySelector('tr:first-child td:last-child')
    : row.querySelectorAll('.music_score_block')[0];
  return elem instanceof HTMLElement ? parseFloat(elem.innerText) : 0;
}

export function extractImageToken(src: string, delimiter: '_' | '/' = '_'): string | null {
  if (!src) {
    return null;
  }
  const cleanSrc = src.replace(/[?#].*$/, '');
  const lastSlashIdx = cleanSrc.lastIndexOf('/');
  const filename = lastSlashIdx >= 0 ? cleanSrc.substring(lastSlashIdx + 1) : cleanSrc;
  const lastDotIdx = filename.lastIndexOf('.');
  if (delimiter === '/') {
    return lastDotIdx > 0 ? filename.substring(0, lastDotIdx) : null;
  }
  const lastUnderscoreIdx = filename.lastIndexOf('_');
  if (lastUnderscoreIdx < 0 || lastDotIdx <= lastUnderscoreIdx) {
    return null;
  }
  return filename.substring(lastUnderscoreIdx + 1, lastDotIdx);
}

function extractStatusToken(src: string): string | null {
  return extractImageToken(src, '_');
}

export function getApFcStatus(row: HTMLElement, isFriendScore = false) {
  const img = isFriendScore
    ? row.querySelector('tr:last-child td:last-child img:nth-child(2)')
    : row.children[0]?.querySelector('img.f_r:nth-last-of-type(2)');
  if (!(img instanceof HTMLImageElement)) {
    return null;
  }
  const lowercaseStatus = extractStatusToken(img.src);
  if (!lowercaseStatus || lowercaseStatus === 'back') {
    return null;
  }
  return lowercaseStatus.replace('ap', 'AP').replace('p', '+').toUpperCase();
}

export function getSyncStatus(row: HTMLElement, isFriendScore = false) {
  const img = isFriendScore
    ? row.querySelector('tr:last-child td:last-child img:first-child')
    : row.children[0]?.querySelector('img.f_r:nth-last-of-type(3)');
  if (!(img instanceof HTMLImageElement)) {
    return null;
  }
  const lowercaseStatus = extractStatusToken(img.src);
  if (!lowercaseStatus || lowercaseStatus === 'back') {
    return null;
  }
  // FSD was renamed back to FDX in maimai BUDDiES.
  // To keep terminology consistent, we choose to say FSD and FSD+.
  return lowercaseStatus.toUpperCase().replace('P', '+').replace('FDX', 'FSD');
}

/**
 * Get DX Star on Friend VS page (DX score VS)
 */
export function getFriendDxStar(row: HTMLElement): number {
  const img = row.querySelector('tr:first-child td:last-child img') as HTMLImageElement;
  if (!img || !img.src) {
    return 0;
  }
  let dxStar = '';
  try {
    const baseUrl = typeof document !== 'undefined' ? document.location?.href : undefined;
    const imgPath =
      baseUrl && baseUrl !== 'about:blank'
        ? new URL(img.src, baseUrl).pathname
        : new URL(img.src).pathname;
    const token = extractImageToken(imgPath, '_');
    if (!token) {
      console.warn('invalid dx star ' + img.src);
      return 0;
    }
    dxStar = token;
    const dxStarInt = parseInt(dxStar);
    if (isNaN(dxStarInt) || dxStarInt < 0) {
      console.warn('invalid dx star ' + dxStar);
      return 0;
    }
    return dxStarInt;
  } catch {
    console.warn('invalid dx star ' + (dxStar || img.src));
  }
  return 0;
}

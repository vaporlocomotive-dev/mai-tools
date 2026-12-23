import {ChartRecord} from './chart-record';
import {getChartType} from './chart-type';
import {fixTimezone} from './date-util';
import {Difficulty, getDifficultyByName} from './difficulties';
import {calculateDetailedDxStar, getDxStarText} from './dx-star';
import {getSongGenreFromImg, normalizeSongName} from './song-name-helper';
import {SongDatabase} from './song-props';

export const PLAY_HISTORY_PATH = '/maimai-mobile/record/';

export interface PlayRecord extends ChartRecord {
  date: Date;
  songImgSrc: string;
  rank: string;
  marks: string;
  isNewRecord: boolean;
}

// Only include tab and new line, but not space.
const FRONT_WHITESPACE_REGEX = /^[\n\t]+/g;
const END_WHITESPACE_REGEX = /[\n\t]+$/g;

const AP_FC_IMG_NAME_TO_TEXT = new Map([
  ['fc', 'FC'],
  ['fcplus', 'FC+'],
  ['ap', 'AP'],
  ['applus', 'AP+'],
]);

const SYNC_IMG_NAME_TO_TEXT = new Map([
  ['fs', 'FS'],
  ['fsplus', 'FS+'],
  ['fsd', 'FSD'],
  ['fsdplus', 'FSD+'],
  ['fdx', 'FSD'],
  ['fdxplus', 'FSD+'],
]);

function getPlayDate(row: HTMLElement) {
  const subTitle = row.querySelector('.sub_title');
  const dtElem = subTitle?.children[1] as HTMLElement | undefined;
  if (!dtElem) {
    return new Date(NaN);
  }
  const playDateText = dtElem.innerText;
  const m = playDateText.match(/(\d+)\/(\d+)\/(\d+) (\d+):(\d+)/);
  if (!m) {
    return new Date(NaN);
  }
  const japanDt = new Date(
    parseInt(m[1]),
    parseInt(m[2]) - 1,
    parseInt(m[3]),
    parseInt(m[4]),
    parseInt(m[5])
  );
  return fixTimezone(japanDt);
}

function getSongName(row: HTMLElement) {
  try {
    const titleElem = row.querySelector('.m_5.p_5.f_13') as HTMLElement | null;
    if (!titleElem) {
      return '';
    }
    const textNodes = Array.from(titleElem.childNodes)
      .reverse()
      .filter((node) => node.nodeType === 3);
    const chosen =
      textNodes.find((node) => (node.nodeValue ?? node.textContent ?? '').trim().length > 0) ??
      textNodes[0];
    if (!chosen) {
      return '';
    }
    return normalizeSongName(
      (chosen.nodeValue ?? chosen.textContent ?? '')
        .replace(FRONT_WHITESPACE_REGEX, '')
        .replace(END_WHITESPACE_REGEX, ''),
    );
  } catch (e) {
    console.warn('Failed to parse song name', e);
    return '';
  }
}

function getSongImgSrc(row: HTMLElement): string {
  const img = row.querySelector('.music_img') as HTMLImageElement;
  return img ? img.src : '';
}

function getDifficulty(row: HTMLElement) {
  const recordBody = row.children[1];
  if (!recordBody) {
    return null;
  }
  const cn = recordBody.className || '';
  const m = cn.match(/playlog_([a-z]+)_container/i);
  if (m) {
    return getDifficultyByName(m[1]);
  }
  const firstUnderscore = cn.indexOf('_');
  const lastUnderscore = cn.lastIndexOf('_');
  if (firstUnderscore < 0 || lastUnderscore <= firstUnderscore) {
    return null;
  }
  return getDifficultyByName(cn.substring(firstUnderscore + 1, lastUnderscore));
}

function getAchievement(row: HTMLElement) {
  const achvElem = row.querySelector('.playlog_achievement_txt') as HTMLElement | null;
  if (!achvElem) {
    return 0;
  }
  const value = parseFloat(achvElem.innerText);
  return Number.isFinite(value) ? value : 0;
}

function getDxStar(row: HTMLElement): string {
  const dxStarIndex = calculateDetailedDxStar(row);
  return getDxStarText(dxStarIndex);
}

function getRank(row: HTMLElement): string {
  const img = row.querySelector('img.playlog_scorerank') as HTMLImageElement | null;
  if (!img || !img.src) {
    return '';
  }
  const rankImgSrc = img.src.replace(/\?ver=.*$/, '');
  return rankImgSrc
    .substring(rankImgSrc.lastIndexOf('/') + 1, rankImgSrc.lastIndexOf('.'))
    .replace('plus', '+')
    .toUpperCase();
}

function getApFcStatus(row: HTMLElement): string | undefined {
  const stampImgs = row.querySelectorAll(
    '.playlog_result_innerblock > img'
  ) as NodeListOf<HTMLImageElement>;
  const fcapSrc = stampImgs[0]?.src?.replace(/\?ver=.*$/, '');
  if (!fcapSrc) {
    return undefined;
  }
  const fcapImgName = fcapSrc.substring(fcapSrc.lastIndexOf('/') + 1, fcapSrc.lastIndexOf('.'));
  return AP_FC_IMG_NAME_TO_TEXT.get(fcapImgName);
}

function getMarks(row: HTMLElement): string {
  const results = [];
  // FC/AP
  const fcap = getApFcStatus(row);
  if (fcap) {
    results.push(fcap);
  }

  // SYNC
  const stampImgs = row.querySelectorAll(
    '.playlog_result_innerblock > img'
  ) as NodeListOf<HTMLImageElement>;
  const fullSyncSrc = stampImgs[1]?.src?.replace(/\?ver=.*$/, '');
  if (fullSyncSrc) {
    const fullSyncImgName = fullSyncSrc.substring(
      fullSyncSrc.lastIndexOf('/') + 1,
      fullSyncSrc.lastIndexOf('.')
    );
    if (SYNC_IMG_NAME_TO_TEXT.has(fullSyncImgName)) {
      results.push(SYNC_IMG_NAME_TO_TEXT.get(fullSyncImgName));
    }
  }

  // DX Star
  const dxStar = getDxStar(row);
  if (dxStar) {
    results.push(dxStar);
  }
  return results.join(' ');
}

export function getIsNewRecord(row: HTMLElement): boolean {
  return !!row.querySelector(
    '.playlog_achievement_label_block + img.playlog_achievement_newrecord'
  );
}

export function getChartRecordFromPlayRecordRow(
  row: HTMLElement,
  songDb: SongDatabase
): ChartRecord {
  const songName = getSongName(row);
  const chartType = getChartType(row);
  const songImgSrc = getSongImgSrc(row);
  const genre = getSongGenreFromImg(songName, songImgSrc);
  const difficulty = getDifficulty(row);
  const props = songDb.getSongProperties(songName, genre, chartType);
  const level =
    (difficulty != null && difficulty !== Difficulty.UTAGE && props ? props.lv[difficulty] : 0) ||
    0;

  return {
    songName,
    genre,
    chartType,
    difficulty,
    achievement: getAchievement(row),
    level,
    fcap: getApFcStatus(row),
  };
}

export function getPlayRecordFromRow(row: HTMLElement, songDb: SongDatabase): PlayRecord {
  const baseRecord = getChartRecordFromPlayRecordRow(row, songDb);

  return {
    ...baseRecord,
    date: getPlayDate(row),
    songImgSrc: getSongImgSrc(row),
    rank: getRank(row),
    marks: getMarks(row),
    isNewRecord: getIsNewRecord(row),
  };
}

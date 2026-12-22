import {fixTimezone} from './date-util';
import {Difficulty, getDifficultyTextColor} from './difficulties';

import {GameVersion, LATEST_VERSION} from './game-version';

const CACHE_DURATION = 1000 * 60 * 60 * 24; // 1 day
const CACHE_KEY = 'MaiToolsGameVer';
const EXPIRATION_KEY = 'MaiToolsGameVerExpire';

// 1x1 PNG with transparent background
const TRANSPARENT_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==';

export async function fetchPage(url: string) {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) {
    throw new Error('fetchPage only accepts relative same-origin paths');
  }
  const response = await fetch(url, {redirect: 'error'});
  if (response.ok === false) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`);
  }
  const html = await response.text();
  const parser = new DOMParser();
  return parser.parseFromString(html, 'text/html');
}

export async function fetchGameVersion(
  dom: Document | HTMLElement,
  allowFetch = true
): Promise<GameVersion> {
  try {
    const cacheExpiration = parseInt(window.localStorage.getItem(EXPIRATION_KEY));
    if (!isNaN(cacheExpiration) && cacheExpiration >= Date.now()) {
      const cachedGameVer = parseInt(window.localStorage.getItem(CACHE_KEY));
      if (!isNaN(cachedGameVer)) {
        return cachedGameVer;
      }
    }
  } catch (err) {
    console.warn('Failed to read cached game version', err);
  }
  const gameVerOption = dom.querySelector('select[name=version] option:last-of-type');
  if (gameVerOption instanceof HTMLOptionElement) {
    const gameVer = parseInt(gameVerOption.value) as GameVersion;
    if (!isNaN(gameVer)) {
      try {
        window.localStorage.setItem(CACHE_KEY, String(gameVer));
        window.localStorage.setItem(EXPIRATION_KEY, String(Date.now() + CACHE_DURATION));
      } catch (err) {
        console.warn('Failed to cache game version', err);
      }
      return gameVer;
    }
  }
  if (!allowFetch) {
    console.warn('Could not find game version option; falling back to LATEST_VERSION');
    return LATEST_VERSION;
  }
  dom = await fetchPage('/maimai-mobile/record/musicVersion/');
  return fetchGameVersion(dom, false);
}

export function getEpochTimeFromText(datetimeStr: string): number {
  const m = datetimeStr.match(/(\d+)\/(\d+)\/(\d+) (\d+):(\d+)/);
  if (!m) {
    return NaN;
  }
  const date = new Date(
    parseInt(m[1]),
    parseInt(m[2]) - 1,
    parseInt(m[3]),
    parseInt(m[4]),
    parseInt(m[5])
  );
  return fixTimezone(date).getTime();
}

export function removeScrollControl(dom: Document) {
  for (const btnSelector of ['#page-top', '#page-bottom']) {
    const button = dom.querySelector(btnSelector);
    if (button instanceof HTMLImageElement) {
      button.src = TRANSPARENT_PNG_DATA_URL;
      button.style.pointerEvents = 'none';
    }
  }

  const menuToggle = dom.querySelector('.spmenu_toggle');
  if (menuToggle instanceof HTMLElement) {
    menuToggle.style.backgroundImage = `url(${TRANSPARENT_PNG_DATA_URL})`;
  }
}

/**
 * Add level information to play record. This would be displayed at where the "CLEAR!"
 * image is. Only supported on play record list page and single play record page.
 */
export async function addLvToSongTitle(row: HTMLElement, diff: Difficulty, chartLv: string) {
  const songTitleDiv = row.querySelector('.basic_block.break') as HTMLElement | null;
  if (!songTitleDiv) {
    return;
  }
  const clearImg = songTitleDiv.querySelector('img');
  if (clearImg) {
    clearImg.remove();
  }
  const existingLvElem = songTitleDiv.querySelector('.mai-tools-lv');
  if (existingLvElem) {
    existingLvElem.remove();
  }
  const lvElem = document.createElement('div');
  lvElem.className = 'f_r mai-tools-lv'; // float: right
  lvElem.append('Lv ' + chartLv);
  lvElem.style.color = getDifficultyTextColor(diff);
  songTitleDiv.append(lvElem);
}

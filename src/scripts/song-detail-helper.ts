import {getChartType} from '../common/chart-type';
import {determineDxStar, getDxStarText} from '../common/dx-star';
import {getGameRegionFromOrigin} from '../common/game-region';
import {GameVersion} from '../common/game-version';
import {getDisplayLv, getMinConstant} from '../common/level-helper';
import {fetchGameVersion} from '../common/net-helpers';
import {normalizeSongName} from '../common/song-name-helper';
import {loadSongDatabase, SongProperties} from '../common/song-props';

type Cache = {
  songProp?: SongProperties;
};

(function (d) {
  const cache: Cache = {};
  const isUtage = d.querySelectorAll('.music_utage_btn').length > 0;

  function addDxStarDetail(row: HTMLElement) {
    const label = row.querySelector('img.f_l');
    if (!label) {
      // do not run this function twice
      return;
    }
    const scoreText = Array.from(row.childNodes)
      .filter((n) => n !== label)
      .map((n) => n.textContent)
      .join('');
    const scoreSegments = scoreText
      .split('/')
      .map((t) => parseInt(t.replace(/,/g, '').trim(), 10));
    if (scoreSegments.length !== 2) {
      return;
    }
    const [playerDxScore, maxDxScore] = scoreSegments;
    if (isNaN(playerDxScore) || isNaN(maxDxScore) || maxDxScore <= 0) {
      return;
    }
    label.remove();

    const dxScoreRatio = playerDxScore / maxDxScore;
    const dxPct = (Math.floor((playerDxScore * 1000) / maxDxScore) / 10).toFixed(1);
    const dxStar = getDxStarText(determineDxStar(dxScoreRatio), true) + ` (${dxPct}%)`;
    const dxStarBlock = d.createElement('div');
    dxStarBlock.className = 'f_l';
    dxStarBlock.append(dxStar);
    row.prepend(dxStarBlock);
  }

  async function fetchAndAddInternalLv() {
    if (isUtage) {
      return;
    }
    const gameVer = await fetchGameVersion(d.body);
    const gameRegion = getGameRegionFromOrigin(d.location.origin);
    const songDb = await loadSongDatabase(gameVer, gameRegion);

    const song = getSongName();
    const genre = getSongGenre();
    const chartType = getChartType(d.body);

    const props = songDb.getSongProperties(song, genre, chartType);
    cache.songProp = props;

    // replace table song level
    Array.from(getLevelTable(), (row, idx) => {
      const levelElement = getLevelElement(row as HTMLElement);
      if (!levelElement) {
        return;
      }
      saveInLv(levelElement, coalesceInLv(gameVer, levelElement, idx, props));
    });

    // replace play history's level
    ['basic', 'advanced', 'expert', 'master', 'remaster'].forEach((rowId, idx) => {
      const row = d.querySelector(`#${rowId}`);
      if (!row) {
        return;
      }
      const levelElement = getLevelElement(row as HTMLElement);
      if (!levelElement) {
        return;
      }
      saveInLv(levelElement, coalesceInLv(gameVer, levelElement, idx, props));
    });
  }

  function saveInLv(levelElement: HTMLElement, lv: number) {
    if (!lv) {
      return;
    }
    if (!levelElement.dataset['inlv']) {
      levelElement.dataset['inlv'] = lv.toFixed(1);
      levelElement.innerText = getDisplayLv(lv, isUtage);
    }
  }

  function coalesceInLv(
    gameVer: GameVersion,
    levelElement: HTMLElement,
    lvIndex: number,
    props?: SongProperties | null
  ) {
    const lv = props ? props.lv[lvIndex] : 0;
    if (lv) {
      return lv;
    }
    const rawLv = levelElement.innerText;
    if (!rawLv || !/\d/.test(rawLv)) {
      return 0;
    }
    return -getMinConstant(gameVer, rawLv);
  }

  function getSongName(): string {
    return normalizeSongName(document.querySelector('.m_5.f_15.break')?.textContent ?? '');
  }

  function getSongGenre(): string {
    const elem = document.querySelector('.t_r.blue');
    return elem != null ? elem.textContent.trim() : '';
  }

  function getLevelTable(): NodeList {
    return d.querySelectorAll('.music_detail_table tr');
  }

  function getLevelElement(row: HTMLElement): HTMLDivElement {
    return row.querySelector('.music_lv_back');
  }

  const rows = d.querySelectorAll('.music_score_block.w_310') as NodeListOf<HTMLElement>;
  rows.forEach(addDxStarDetail);
  if (!isUtage) {
    fetchAndAddInternalLv().catch((err) => console.warn(err));
  }
})(document);

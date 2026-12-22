import {GameRegion} from '../game-region';
import {GameVersion} from '../game-version';
import {getGenreFromNickname} from '../song-name-helper';
import {SongProperties} from '../song-props';

export class MaiToolsApi {
  constructor(private readonly maiToolsBaseUrl: string) {}

  async fetchChartLevelOverrides(gameVer: GameVersion): Promise<SongProperties[]> {
    const data = await fetchJson(
      `${this.maiToolsBaseUrl}/data/chart-levels/version${gameVer}.json`,
    );
    const output: SongProperties[] = [];
    ['standard', 'dx'].forEach((chartType, index) => {
      const chartLevels = data[chartType];
      if (
        !chartLevels ||
        typeof chartLevels !== 'object' ||
        Array.isArray(chartLevels)
      ) {
        return;
      }
      for (const name of Object.keys(chartLevels)) {
        if (!Array.isArray(chartLevels[name])) {
          continue;
        }
        output.push({
          name,
          genre: getGenreFromNickname(name),
          dx: index,
          debut: gameVer,
          lv: chartLevels[name],
        });
      }
    });
    return output;
  }

  async fetchRegionOverrides(
    region: GameRegion,
  ): Promise<Pick<SongProperties, 'name' | 'dx' | 'debut' | 'ico'>[]> {
    const data = await fetchJson(`${this.maiToolsBaseUrl}/data/song-info/${region}.json`);
    return ['standard', 'dx'].flatMap((chartType, index) => {
      const songsByVer: Record<string, string[]> = data[chartType];
      if (!songsByVer || typeof songsByVer !== 'object' || Array.isArray(songsByVer)) {
        return [];
      }
      const icosByVer: Record<string, string[]> = data[chartType + 'Ico'] || {};
      return Object.keys(songsByVer).flatMap((version) => {
        const songList = songsByVer[version];
        if (!Array.isArray(songList)) {
          return [];
        }
        const icoList = Array.isArray(icosByVer[version]) ? icosByVer[version] : [];
        const versionInt = parseInt(version);
        return songList.map((name, i) => {
          const song: Pick<SongProperties, 'name' | 'dx' | 'debut' | 'ico'> = {
            name,
            dx: index,
            debut: versionInt,
          };
          if (icoList[i]) {
            song.ico = icoList[i];
          }
          return song;
        });
      });
    });
  }
}

async function fetchJson(url: string) {
  let body = '';
  try {
    const response = await fetch(url);
    if (!response.ok) {
      return {};
    }
    body = await response.text();
    const parsed = JSON.parse(body);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    // Can be network error or parse error
    console.warn(e);
    console.warn('Failed to parse JSON: ' + body);
  }
  return {};
}

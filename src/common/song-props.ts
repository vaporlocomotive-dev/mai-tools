import {ChartType} from './chart-type';
import {GameRegion} from './game-region';
import {GameVersion} from './game-version';
import {MagicApi} from './infra/magic-api';
import {MaiToolsApi} from './infra/mai-tools-api';
import {SongDatabaseFactory} from './infra/song-database-factory';
import {getMaiToolsBaseUrl} from './script-host';
import {getSongNickname} from './song-name-helper';

export interface BasicSongProps {
  dx: ChartType;
  name: string;
  genre: string;
  ico?: string;
}

export interface RegionOverride {
  debut: number;
  lv: number[];
}

export interface SongProperties extends BasicSongProps {
  debut: number; // from 0 to latest version number
  lv: ReadonlyArray<number>;
  regionOverrides?: Record<string, RegionOverride>;
}

function mergeLevels(
  existingLv: ReadonlyArray<number>,
  updateLv: ReadonlyArray<number>,
): number[] {
  const levels = existingLv.map((oldLevel, i) => {
    const newLevel = updateLv[i];
    // NaN > 0 will evaluate to false
    return typeof newLevel === 'number' && newLevel > 0 ? newLevel : oldLevel;
  });
  for (let i = existingLv.length; i < updateLv.length; i++) {
    const newLevel = updateLv[i];
    if (typeof newLevel === 'number' && newLevel > 0) {
      while (levels.length < i) {
        levels.push(0);
      }
      levels.push(newLevel);
    }
  }
  return levels;
}

export class SongDatabase {
  constructor(
    readonly gameVer: GameVersion = null,
    readonly region: GameRegion = null,
    private readonly verbose = true,
    private dxMap: Map<string, SongProperties> = new Map(),
    private standardMap: Map<string, SongProperties> = new Map(),
    private nameByIco: Map<string, string> = new Map()
  ) {}

  clone(): SongDatabase {
    return new SongDatabase(
      this.gameVer,
      this.region,
      this.verbose,
      new Map(this.dxMap),
      new Map(this.standardMap),
      new Map(this.nameByIco),
    );
  }

  insertOrUpdateSong(song: SongProperties) {
    if (song.dx === ChartType.UTAGE) {
      return;
    }
    if (this.updateSong(song)) {
      return;
    }
    const map = song.dx === ChartType.DX ? this.dxMap : this.standardMap;
    const key = getSongNickname(song.name, song.genre);
    if (song.ico) {
      this.nameByIco.set(song.ico, key);
    }
    if (map.has(key)) {
      console.warn(
        `Found existing song properties for ${key} ${song.dx}: ${JSON.stringify(map.get(key))}`
      );
      console.warn(`Will ignore ${JSON.stringify(song)}`);
      return;
    }
    let storedSong = song;
    if (
      song.regionOverrides &&
      this.region &&
      Object.prototype.hasOwnProperty.call(song.regionOverrides, this.region)
    ) {
      const regionOverride = song.regionOverrides[this.region];
      if (regionOverride && typeof regionOverride === 'object') {
        storedSong = {...song};
        if (regionOverride.debut >= 0) {
          storedSong.debut = regionOverride.debut;
        }
        if (Array.isArray(regionOverride.lv)) {
          storedSong.lv = mergeLevels(storedSong.lv, regionOverride.lv);
        }
      }
    }
    map.set(key, storedSong);
  }

  /**
   * @return true if song prop is successfully updated.
   */
  updateSong(update: Partial<SongProperties>): boolean {
    if (!update || update.dx === ChartType.UTAGE) {
      return false;
    }
    const map = update.dx === ChartType.DX ? this.dxMap : this.standardMap;
    const key = map.has(update.name) ? update.name : getSongNickname(update.name, update.genre);
    const existing = map.get(key);
    if (!existing) {
      return false;
    }

    let levels = existing.lv;
    if (update.lv instanceof Array) {
      levels = mergeLevels(existing.lv, update.lv);
    }
    if (update.ico) {
      this.nameByIco.set(update.ico, key);
    }
    const definedUpdate: Partial<SongProperties> = {};
    for (const [prop, val] of Object.entries(update)) {
      if (val !== undefined) {
        (definedUpdate as Record<string, unknown>)[prop] = val;
      }
    }
    if (
      'debut' in definedUpdate &&
      (typeof definedUpdate.debut !== 'number' ||
        !Number.isInteger(definedUpdate.debut) ||
        definedUpdate.debut < 0)
    ) {
      delete definedUpdate.debut;
    }
    map.set(key, {
      ...existing,
      ...definedUpdate,
      name: existing.name,
      genre: update.genre || existing.genre,
      ico: update.ico || existing.ico,
      lv: levels,
    });
    return true;
  }

  deleteSong(name: string) {
    this.dxMap.delete(name);
    this.standardMap.delete(name);
  }

  hasDualCharts(songName: string): boolean {
    if (songName === 'Link') return true;
    return this.dxMap.has(songName) && this.standardMap.has(songName);
  }

  getSongPropsByIco(ico: string, chartType: ChartType) {
    const name = this.nameByIco.get(ico);
    return this.getSongProperties(name, '', chartType);
  }

  getSongProperties(
    songName: string,
    genre: string,
    chartType: ChartType = ChartType.STANDARD
  ): SongProperties | undefined {
    if (songName == null || chartType === ChartType.UTAGE) {
      return;
    }
    const map = chartType === ChartType.DX ? this.dxMap : this.standardMap;
    let songProps = map.get(songName);
    if (songProps) {
      return songProps;
    }
    const nickname = getSongNickname(songName, genre);
    songProps = map.get(nickname);
    if (songProps) {
      return songProps;
    }
    if (this.verbose) {
      console.warn(`Could not find song properties for ${songName} ${chartType}`);
    }
  }

  getAllProps(): SongProperties[] {
    return Array.from(this.dxMap.values()).concat(Array.from(this.standardMap.values()));
  }

  getPropsForSongs(songs: ReadonlyArray<BasicSongProps>): SongProperties[] {
    return songs
      .map((s) => {
        const props = this.getSongProperties(s.name, s.genre, s.dx);
        if (!props) {
          console.warn('Could not find song properties for', s);
        }
        return props;
      })
      .filter((props) => !!props);
  }

  toString(): string {
    return `SongDatabase(gameVer=${this.gameVer}, region=${this.region}, dx=${this.dxMap.size}, std=${this.standardMap.size})`;
  }
}

export async function loadSongDatabase(
  gameVer: GameVersion,
  gameRegion: GameRegion
): Promise<SongDatabase> {
  const factory = new SongDatabaseFactory(new MaiToolsApi(getMaiToolsBaseUrl()), new MagicApi());

  return factory.create(gameVer, gameRegion);
}

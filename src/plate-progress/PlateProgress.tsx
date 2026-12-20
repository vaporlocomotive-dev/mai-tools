import {useEffect, useState} from 'react';

import {FullChartRecord} from '../common/chart-record';
import {GameRegion} from '../common/game-region';
import {GameVersion} from '../common/game-version';
import {Language} from '../common/lang';
import {useLanguage} from '../common/lang-react';
import {getRemovedSongs} from '../common/removed-songs';
import {VersionInfo} from './plate_info';
import {PlateProgressDetail} from './PlateProgressDetail';

const BASE_URL = 'https://myjian.github.io/Taiwan-independence/external/plate-info';

const ErrorMessagesByLang = {
  [Language.en_US]: {
    invalidRegionOrVersion: 'Invalid region or version',
    invalidPlateData: 'Invalid plate data',
    failedToLoad: 'Failed to load plate data',
  },
  [Language.zh_TW]: {
    invalidRegionOrVersion: '無效的區域或版本',
    invalidPlateData: '無效的名牌板資料',
    failedToLoad: '載入名牌板資料失敗',
  },
  [Language.ko_KR]: {
    invalidRegionOrVersion: '유효하지 않은 지역 또는 버전',
    invalidPlateData: '유효하지 않은 플레이트 데이터',
    failedToLoad: '플레이트 데이터를 불러오지 못했습니다',
  },
};

type PlateError =
  | {key: keyof (typeof ErrorMessagesByLang)[Language.en_US]}
  | {text: string}
  | null;

interface Props {
  region: GameRegion;
  latestVersion: GameVersion;
  selectedVersion: string;
  playerScores: FullChartRecord[];
}

export function PlateProgress(props: Props) {
  const lang = useLanguage();
  const {region, selectedVersion, latestVersion} = props;
  const [versionInfo, setVersionInfo] = useState<VersionInfo | null>(null);
  const [error, setError] = useState<PlateError>(null);

  useEffect(() => {
    const isValidRegion = region === GameRegion.Jp || region === GameRegion.Intl;
    const isValidVersion = /^\d+(?:-\d+)?$/.test(selectedVersion);
    if (!isValidRegion || !isValidVersion) {
      setVersionInfo(null);
      setError({key: 'invalidRegionOrVersion'});
      return;
    }

    let cancelled = false;
    fetch(`${BASE_URL}/${region}${selectedVersion}.json`)
      .then(async (res) => {
        if (cancelled) {
          return;
        }
        if (res.ok) {
          const info = await res.json();
          console.log(info);
          const sanitized = sanitizeVersionInfo(info, region, latestVersion);
          if (sanitized) {
            setVersionInfo(sanitized);
            setError(null);
          } else {
            setVersionInfo(null);
            setError({key: 'invalidPlateData'});
          }
        } else {
          setVersionInfo(null);
          setError({text: res.statusText});
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVersionInfo(null);
          setError({key: 'failedToLoad'});
        }
      });

    return () => {
      cancelled = true;
    };
  }, [region, selectedVersion, latestVersion]);

  const errorMessage = error
    ? 'key' in error
      ? ErrorMessagesByLang[lang][error.key]
      : error.text
    : '';

  return (
    <div>
      <div className="error">{errorMessage}</div>
      {versionInfo && (
        <PlateProgressDetail versionInfo={versionInfo} playerScores={props.playerScores} />
      )}
    </div>
  );
}

function sanitizeSongList(songs: unknown): string[] {
  if (!Array.isArray(songs)) {
    return [];
  }
  return songs.filter((song): song is string => typeof song === 'string');
}

function sanitizeVersionInfo(
  raw: unknown,
  region: GameRegion,
  currentVersion: GameVersion,
): VersionInfo | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const info = raw as Partial<VersionInfo>;
  if (
    typeof info.version_name !== 'string' ||
    info.plate_name === null ||
    typeof info.plate_name !== 'object' ||
    Array.isArray(info.plate_name)
  ) {
    return null;
  }
  const removedSongs = new Set(getRemovedSongs(region, currentVersion));
  return {
    version_name: info.version_name,
    plate_name: info.plate_name,
    dx_songs: sanitizeSongList(info.dx_songs).filter((s) => !removedSongs.has(s)),
    std_songs: sanitizeSongList(info.std_songs).filter((s) => !removedSongs.has(s)),
    dx_remaster_songs: sanitizeSongList(info.dx_remaster_songs).filter(
      (s) => !removedSongs.has(s),
    ),
    std_remaster_songs: sanitizeSongList(info.std_remaster_songs).filter(
      (s) => !removedSongs.has(s),
    ),
  };
}

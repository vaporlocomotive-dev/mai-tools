import {SyntheticEvent, useCallback, useMemo, useState} from 'react';

import {GameVersion} from '../../common/game-version';
import {useLanguage} from '../../common/lang-react';
import {getMaxMinorBeforePlus, getMinMinorOfPlus, LevelDef} from '../../common/level-helper';
import {RANK_SSS_PLUS} from '../../common/rank-functions';
import {SongDatabase, SongProperties} from '../../common/song-props';
import {loadUserPreference, saveUserPreference, UserPreference} from '../../common/user-preference';
import {getCandidateCharts, getNotPlayedCharts} from '../candidate-songs';
import {CommonMessages} from '../common-messages';
import {
  compareSongsByAchv,
  compareSongsByChartType,
  compareSongsByLevel,
  compareSongsByName,
  compareSongsByNextRating,
  compareSongsByVersion,
} from '../record-comparator';
import {ChartRecordWithRating, ColumnType, RatingData} from '../types';
import {CandidatesPlayedToggle} from './CandidatesPlayedToggle';
import {ChartRecordsTable} from './ChartRecordsTable';
import {CollapsibleContainer} from './CollapsibleContainer';

const CANDIDATE_SONGS_LIMIT = 20;

const NEW_CANDIDATE_SONGS_POOL_SIZE = 100;
const OLD_CANDIDATE_SONGS_POOL_SIZE = 250;

const COLUMNS: ReadonlyArray<ColumnType> = [
  ColumnType.NO,
  ColumnType.SONG_TITLE,
  ColumnType.VERSION,
  ColumnType.CHART_TYPE,
  ColumnType.LEVEL,
  ColumnType.ACHIEVEMENT,
  ColumnType.TARGET,
];

const COMPARATOR: Map<ColumnType, (x: ChartRecordWithRating, y: ChartRecordWithRating) => number> =
  new Map([
    [ColumnType.SONG_TITLE, compareSongsByName],
    [ColumnType.VERSION, compareSongsByVersion],
    [ColumnType.CHART_TYPE, compareSongsByChartType],
    [ColumnType.LEVEL, compareSongsByLevel],
    [ColumnType.ACHIEVEMENT, compareSongsByAchv],
    [ColumnType.TARGET, compareSongsByNextRating],
  ]);

interface Props {
  songDatabase: SongDatabase;
  ratingData: RatingData;
  isCurrentVersion?: boolean;
  songList?: ReadonlyArray<SongProperties>;
  hidden?: boolean;
  includeAp?: boolean;
  onToggleIncludeAp?: (includeAp: boolean) => void;
}

export const CandidateChartRecords = ({
  hidden,
  songDatabase,
  ratingData,
  isCurrentVersion,
  songList,
  includeAp: includeApProp,
  onToggleIncludeAp,
}: Props) => {
  const [showPlayed, setShowPlayed] = useState<boolean>(true);
  const [showAll, setShowAll] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<ColumnType | undefined>();
  const [reverse, setReverse] = useState<boolean | undefined>();
  const [levelToShow, setLevelToShow] = useState<LevelDef>();
  const [minorLvToShow, setMinorLvToShow] = useState<number>();

  const name = isCurrentVersion ? 'new' : 'old';
  const records = isCurrentVersion ? ratingData.newChartRecords : ratingData.oldChartRecords;
  const topCount = isCurrentVersion ? ratingData.newTopChartsCount : ratingData.oldTopChartsCount;
  const minRating = topCount > 0 ? Math.floor(records[topCount - 1].rating) : 0;
  // If we have no topCount (likely meaning the latest version has not been played), estimate
  // minRating by using 0.9 * lowest rating in old records.
  const minRatingForLevels =
    minRating ||
    (ratingData.oldTopChartsCount
      ? Math.floor(0.9 * ratingData.oldChartRecords[ratingData.oldTopChartsCount - 1].rating)
      : 0);
  const levels = useMemo(
    () => generateLevels(songDatabase.gameVer, minRatingForLevels),
    [songDatabase.gameVer, minRatingForLevels],
  );
  const resolvedLevelToShow = levelToShow
    ? levels.find((lv) => lv.title === levelToShow.title)
    : undefined;
  const resolvedMinorLvToShow =
    resolvedLevelToShow &&
    minorLvToShow != null &&
    minorLvToShow >= resolvedLevelToShow.minLv &&
    minorLvToShow <= resolvedLevelToShow.maxLv
      ? minorLvToShow
      : undefined;

  // Since CiRCLE, All Perfect adds one bonus point.
  const hasAllPerfectBonus = songDatabase.gameVer >= GameVersion.CiRCLE;
  const [localIncludeAp, setLocalIncludeAp] = useState(
    () => loadUserPreference(UserPreference.IncludeAllPerfect) === 'true',
  );
  const includeAp = includeApProp ?? localIncludeAp;
  const toggleIncludeAp = useCallback(
    (evt: SyntheticEvent<HTMLInputElement>) => {
      const nextIncludeAp = evt.currentTarget.checked;
      if (onToggleIncludeAp) {
        onToggleIncludeAp(nextIncludeAp);
      } else {
        saveUserPreference(UserPreference.IncludeAllPerfect, String(nextIncludeAp));
        setLocalIncludeAp(nextIncludeAp);
      }
    },
    [onToggleIncludeAp],
  );

  const candidates = useMemo(() => {
    const poolSize = isCurrentVersion
      ? NEW_CANDIDATE_SONGS_POOL_SIZE
      : OLD_CANDIDATE_SONGS_POOL_SIZE;
    const lvFilter =
      resolvedLevelToShow && resolvedMinorLvToShow != null
        ? {
            title: resolvedLevelToShow.title,
            minLv: resolvedMinorLvToShow,
            maxLv: resolvedMinorLvToShow,
          }
        : resolvedLevelToShow;
    const includeAllPerfect = hasAllPerfectBonus && includeAp;
    return showPlayed
      ? getCandidateCharts(includeAllPerfect, records, topCount, poolSize, lvFilter)
      : songList
        ? getNotPlayedCharts(includeAllPerfect, songList, records, minRating, poolSize, lvFilter)
        : [];
  }, [
    isCurrentVersion,
    songDatabase,
    songList,
    records,
    topCount,
    minRating,
    showPlayed,
    resolvedLevelToShow,
    resolvedMinorLvToShow,
    hasAllPerfectBonus,
    includeAp,
  ]);

  const toggleShowMore = useCallback(
    (evt: SyntheticEvent<HTMLAnchorElement>) => {
      evt.preventDefault();
      setShowAll(!showAll);
    },
    [showAll],
  );

  const toggleShowPlayed = useCallback((showPlayed: boolean) => {
    setShowPlayed(showPlayed);
  }, []);

  const selectLv = useCallback(
    (evt: SyntheticEvent<HTMLSelectElement>) => {
      const majorLv = levels.find((lv) => evt.currentTarget.value === lv.title);
      if (!majorLv || resolvedLevelToShow !== majorLv) {
        setMinorLvToShow(null);
      }
      setLevelToShow(majorLv);
    },
    [levels, resolvedLevelToShow],
  );
  const selectMinorLv = useCallback(
    (evt: SyntheticEvent<HTMLSelectElement>) => {
      const minorLv = parseFloat(evt.currentTarget.value);
      setMinorLvToShow(isNaN(minorLv) ? null : minorLv);
    },
    [setMinorLvToShow],
  );

  const handleSortBy = useCallback(
    (col: ColumnType) => {
      if (!COMPARATOR.has(col)) {
        setSortBy(undefined);
      } else if (col === sortBy) {
        setReverse(!reverse);
      } else {
        setSortBy(col);
        setReverse(false);
      }
    },
    [sortBy, reverse],
  );

  const endIndex = showAll ? candidates.length : Math.min(candidates.length, CANDIDATE_SONGS_LIMIT);
  // make a copy
  const candidatesToShow = candidates.slice(0, endIndex).map((r, i) => ({
    ...r,
    order: i + 1,
  }));
  if (sortBy) {
    candidatesToShow.sort(COMPARATOR.get(sortBy));
    if (reverse) {
      candidatesToShow.reverse();
    }
  }
  const hasMore = candidates.length > CANDIDATE_SONGS_LIMIT;
  const minorLvs = resolvedLevelToShow ? getMinorLevels(resolvedLevelToShow) : [];

  const messages = CommonMessages[useLanguage()];
  return (
    <CollapsibleContainer className="songRecordTableContainer" hidden={hidden}>
      {songList && (
        <CandidatesPlayedToggle
          name={name}
          showPlayed={showPlayed}
          toggleShowPlayed={toggleShowPlayed}
        />
      )}
      {hasAllPerfectBonus && (
        <div>
          <label>
            <input type="checkbox" checked={includeAp} onChange={toggleIncludeAp} />{' '}
            {messages.includeAllPerfect}
          </label>
        </div>
      )}
      <div>
        <select
          className="candidateLvSelect"
          aria-label={messages.level}
          value={resolvedLevelToShow?.title || '--'}
          onChange={selectLv}
        >
          <option value="--">
            {messages.level} - {messages.all}
          </option>
          {levels.map((lv) => (
            <option key={lv.title} value={lv.title}>
              {lv.title}
            </option>
          ))}
        </select>
        {minorLvs.length ? (
          <select
            className="candidateMinorLvSelect"
            aria-label={`${messages.level} (${resolvedLevelToShow.title})`}
            value={resolvedMinorLvToShow == null ? '--' : resolvedMinorLvToShow.toFixed(1)}
            onChange={selectMinorLv}
          >
            <option value="--">
              {messages.all} {resolvedLevelToShow.title}
            </option>
            {minorLvs.map((lv) => (
              <option key={lv.toFixed(1)} value={lv.toFixed(1)}>
                {lv.toFixed(1)}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <ChartRecordsTable
        tableClassname="candidateTable"
        records={candidatesToShow}
        sortBy={handleSortBy}
        sortedColumn={sortBy}
        sortReverse={reverse}
        columns={COLUMNS}
        isCandidate
      />
      {hasMore && (
        <a className="showMore" href="#" onClick={toggleShowMore}>
          {showAll ? messages.showLess : messages.showMore}
        </a>
      )}
      <div className="marginBottom30"></div>
    </CollapsibleContainer>
  );
};

export function getMinorLevels(levelDef: LevelDef): number[] {
  const minorLvs: number[] = [];
  const minTenths = Math.round(levelDef.minLv * 10);
  const maxTenths = Math.round(levelDef.maxLv * 10);
  for (let i = minTenths; i <= maxTenths; i++) {
    minorLvs.push(i / 10);
  }
  return minorLvs;
}

function generateLevels(gameVer: GameVersion, minRating: number): LevelDef[] {
  const easiestLv = Math.max(1, minRating / (RANK_SSS_PLUS.factor * RANK_SSS_PLUS.minAchv));
  let baseLv = Math.floor(easiestLv);
  const maxMinorBeforePlus = getMaxMinorBeforePlus(gameVer);
  const minMinorOfPlus = getMinMinorOfPlus(gameVer);
  const isPlus = easiestLv - baseLv > maxMinorBeforePlus;
  const levels: LevelDef[] = [];
  if (easiestLv <= 14.9) {
    if (!isPlus) {
      levels.push({title: String(baseLv), minLv: baseLv, maxLv: baseLv + maxMinorBeforePlus});
    }
    levels.push({title: baseLv + '+', minLv: baseLv + minMinorOfPlus, maxLv: baseLv + 0.9});
    baseLv += 1;
    while (baseLv < 15) {
      levels.push({title: String(baseLv), minLv: baseLv, maxLv: baseLv + maxMinorBeforePlus});
      levels.push({title: baseLv + '+', minLv: baseLv + minMinorOfPlus, maxLv: baseLv + 0.9});
      baseLv += 1;
    }
  }
  levels.push({title: '15', minLv: 15.0, maxLv: 15.0});
  return levels;
}

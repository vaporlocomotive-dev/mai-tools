import '../css/song-record-styles.css';

import {useCallback, useState} from 'react';

import {SongDatabase} from '../../common/song-props';
import {
  compareSongsByAchv,
  compareSongsByChartType,
  compareSongsByLevel,
  compareSongsByName,
  compareSongsByRank,
  compareSongsByRating,
  compareSongsByVersion,
} from '../record-comparator';
import {ChartRecordWithRating, ColumnType} from '../types';
import {ChartRecordsTable} from './ChartRecordsTable';
import {CollapsibleContainer} from './CollapsibleContainer';
import {DifficultyDistribution} from './DifficultyDistribution';
import {LevelRankDistribution} from './LevelRankDistribution';

const COLUMNS: ReadonlyArray<ColumnType> = [
  ColumnType.NO,
  ColumnType.SONG_TITLE,
  ColumnType.VERSION,
  ColumnType.CHART_TYPE,
  ColumnType.LEVEL,
  ColumnType.ACHIEVEMENT,
  ColumnType.RATING,
];

const COMPARATOR: Map<ColumnType, (x: ChartRecordWithRating, y: ChartRecordWithRating) => number> =
  new Map([
    [ColumnType.SONG_TITLE, compareSongsByName],
    [ColumnType.VERSION, compareSongsByVersion],
    [ColumnType.CHART_TYPE, compareSongsByChartType],
    [ColumnType.LEVEL, compareSongsByLevel],
    [ColumnType.ACHIEVEMENT, compareSongsByAchv],
    [ColumnType.RANK, compareSongsByRank],
    [ColumnType.RATING, compareSongsByRating],
  ]);

interface Props {
  songDatabase: SongDatabase;
  records: ReadonlyArray<ChartRecordWithRating>;
  limit: number;
  hidden?: boolean;
  compactMode: boolean;
}

export const TopChartRecords = (props: Props) => {
  const {compactMode, limit, songDatabase} = props;
  // Force visible if compact mode is enabled
  const hidden = compactMode ? false : props.hidden;
  const [sortBy, setSortBy] = useState<ColumnType>(ColumnType.RATING);
  const [reverse, setReverse] = useState(false);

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

  const records = props.records.slice(0, limit).map((r, i) => ({...r, order: i + 1}));
  if (sortBy) {
    records.sort(COMPARATOR.get(sortBy));
    if (reverse) {
      records.reverse();
    }
  }

  return (
    <CollapsibleContainer
      className={
        'songRecordTableContainer ' + (compactMode ? 'songRecordCompactTableContainer' : '')
      }
      hidden={hidden}
    >
      {!compactMode && (
        <div>
          <div className="inlineBlock">
            <LevelRankDistribution
              gameVer={songDatabase.gameVer}
              chartRecords={records}
              topChartsCount={limit}
            />
          </div>
          <div className="inlineBlock">
            <DifficultyDistribution chartRecords={records} topChartsCount={limit} />
          </div>
        </div>
      )}
      <ChartRecordsTable
        columns={COLUMNS}
        tableClassname="topRecordTable"
        records={records}
        sortBy={handleSortBy}
        sortedColumn={sortBy}
        sortReverse={reverse}
      />
      {!compactMode && <div className="marginBottom30"></div>}
    </CollapsibleContainer>
  );
};

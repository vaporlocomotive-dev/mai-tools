import {ChartRecord} from '../common/chart-record';
import {ChartRecordWithRating} from './types';

type RecordNumberProp = 'rating' | 'level' | 'achievement' | 'version';
type RecordStringProp = 'songName';

function compareNumbers(x: number, y: number) {
  return x > y ? -1 : Number(x < y);
}

function compareSongsByStrAttr(a: ChartRecord, b: ChartRecord, f: RecordStringProp) {
  return a[f].localeCompare(b[f]);
}

function compareSongsByNumAttr(
  a: ChartRecordWithRating,
  b: ChartRecordWithRating,
  f: RecordNumberProp,
) {
  if (f === 'level') {
    return compareNumbers(Math.abs(a.level), Math.abs(b.level));
  }
  return compareNumbers(a[f], b[f]);
}

export function compareSongsByRating(
  record1: ChartRecordWithRating,
  record2: ChartRecordWithRating,
) {
  return (
    compareSongsByNumAttr(record1, record2, 'rating') ||
    compareSongsByNumAttr(record1, record2, 'level') ||
    compareSongsByNumAttr(record1, record2, 'achievement')
  );
}

export function compareCandidate(
  record1: ChartRecordWithRating,
  record2: ChartRecordWithRating,
): number {
  const nextRating1 = record1.target;
  const nextRating2 = record2.target;
  if (!nextRating1 && !nextRating2) {
    return 0;
  } else if (!nextRating1) {
    // Put record2 first
    return 1;
  } else if (!nextRating2) {
    // Put record1 first
    return -1;
  }
  const costPerformance1 = nextRating1.delta / nextRating1.cost;
  const costPerformance2 = nextRating2.delta / nextRating2.cost;
  return (
    compareNumbers(costPerformance1, costPerformance2) ||
    compareNumbers(nextRating1.delta, nextRating2.delta) ||
    compareSongsByNumAttr(record1, record2, 'level')
  );
}

export function compareSongsByNextRating(
  record1: ChartRecordWithRating,
  record2: ChartRecordWithRating,
) {
  const nextRating1 = record1.target;
  const nextRating2 = record2.target;
  if (!nextRating1 && !nextRating2) {
    return 0;
  } else if (!nextRating1) {
    return 1;
  } else if (!nextRating2) {
    return -1;
  }
  return (
    compareNumbers(nextRating1.delta, nextRating2.delta) ||
    compareSongsByNumAttr(record1, record2, 'level')
  );
}

export function compareSongsByLevel(
  record1: ChartRecordWithRating,
  record2: ChartRecordWithRating,
) {
  // smaller first
  return compareSongsByNumAttr(record2, record1, 'level');
}

export function compareSongsByVersion(
  record1: ChartRecordWithRating,
  record2: ChartRecordWithRating,
) {
  // for charts in the same version, sort by chart type
  return (
    compareSongsByNumAttr(record2, record1, 'version') || compareSongsByChartType(record2, record1)
  );
}

export function compareSongsByAchv(record1: ChartRecordWithRating, record2: ChartRecordWithRating) {
  return compareSongsByNumAttr(record1, record2, 'achievement');
}

export function compareSongsByName(record1: ChartRecord, record2: ChartRecord) {
  return compareSongsByStrAttr(record1, record2, 'songName');
}

export function compareSongsByRank(record1: ChartRecordWithRating, record2: ChartRecordWithRating) {
  if (record1.rankTitle.includes('AP') && record2.rankTitle.includes('AP')) {
    return compareSongsByAchv(record1, record2);
  } else if (record1.rankTitle.includes('AP')) {
    return -1;
  } else if (record2.rankTitle.includes('AP')) {
    return 1;
  } else {
    return (
      compareSongsByNumAttr(record1, record2, 'achievement') ||
      compareSongsByNumAttr(record1, record2, 'level')
    );
  }
}

export function compareSongsByChartType(
  record1: ChartRecordWithRating,
  record2: ChartRecordWithRating,
) {
  const type1 = record1.chartType;
  const type2 = record2.chartType;
  return compareNumbers(type1, type2);
}

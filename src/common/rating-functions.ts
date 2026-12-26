import {GameVersion} from './game-version';
import {compareNumber} from './number-helper';
import {getRankByAchievement, getRankDefinitions, RANK_SSS_PLUS, RankDef} from './rank-functions';
import {SongProperties} from './song-props';

export function calculateRatingRange(lv: number, rank: RankDef) {
  const positiveLv = Math.abs(lv);
  const rankDefs = getRankDefinitions();
  const idx = rankDefs.indexOf(rank);
  const minRating = Math.floor(positiveLv * rank.minAchv * rank.factor);
  if (rank.maxAchv && rank.maxFactor) {
    return [minRating, Math.floor(positiveLv * rank.maxAchv * rank.maxFactor)];
  }
  const maxAchv = idx >= 1 ? rankDefs[idx - 1].minAchv - 0.0001 : rank.minAchv;
  return [minRating, Math.floor(positiveLv * maxAchv * rank.factor)];
}

export function calculateFullRating(
  gameVer: GameVersion,
  songs: ReadonlyArray<SongProperties>,
  count: number,
) {
  let allLvs: number[] = [];
  for (const song of songs) {
    allLvs = allLvs.concat(
      song.lv
        .filter((lv) => typeof lv === 'number' && Number.isFinite(lv) && lv !== 0)
        .map((lv) => Math.abs(lv)),
    );
  }
  allLvs.sort(compareNumber);
  const topLvs = allLvs.slice(Math.max(0, allLvs.length - count));
  let totalRating = 0;
  for (const lv of topLvs) {
    totalRating += Math.floor(lv * RANK_SSS_PLUS.minAchv * RANK_SSS_PLUS.factor);
  }
  // Since CiRCLE, All Perfect adds 1 point.
  return gameVer >= GameVersion.CiRCLE ? totalRating + topLvs.length : totalRating;
}

export function getAvg(sum: number, count: number) {
  return count ? (sum / count).toFixed(0) : 0;
}

/** CAUTION: Bonus point by All Perfect is only included when gameVer is provided and is CiRCLE or newer. */
export function getRating(level: number, achv: number, gameVer?: GameVersion) {
  const achievement = Math.min(achv, RANK_SSS_PLUS.minAchv);
  const rank = getRankByAchievement(achievement);
  if (!rank) {
    console.warn(`Could not find rank for achievement ${achievement.toFixed(4)}%`);
    return 0;
  }
  const positiveLv = Math.abs(level);
  if (rank.maxAchv && rank.maxFactor && rank.maxAchv == achv) {
    return positiveLv * rank.maxAchv * rank.maxFactor;
  }
  const baseRating = positiveLv * achievement * rank.factor;
  const apBonus =
    positiveLv > 0 &&
    gameVer != null &&
    gameVer >= GameVersion.CiRCLE &&
    achievement >= RANK_SSS_PLUS.minAchv
      ? 1
      : 0;
  return baseRating + apBonus;
}

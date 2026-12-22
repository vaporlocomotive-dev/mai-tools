import {BREAK_BASE_SCORE_MULTIPLIER, BREAK_BONUS_MULTIPLIER} from '../classic-layout/constants';
import {BreakScore, BreakScoreMap} from '../classic-layout/types';

const MAX_TOTAL_BREAK_COUNT = 200;

function backtrace(
  judgements: ReadonlyArray<number>,
  score: number,
  dist: BreakScoreMap,
  validDists: BreakScoreMap[]
): boolean {
  if (score < 0) return false;
  let possibleValues: BreakScore[] = [];
  switch (judgements.length) {
    case 0:
      if (score === 0) {
        validDists.push(new Map(dist));
        return true;
      }
      return false;
    case 1: // perfect
      possibleValues = [2600, 2550, 2500];
      break;
    case 2: // great
      // NOTE: The distribution of great break notes will affect DX achievement. This is where we get different results.
      possibleValues = [2000, 1500, 1250];
      break;
    case 3: // good
      possibleValues = [1000];
      break;
    default:
      // miss
      possibleValues = [0];
      break;
  }
  const isPerfect = judgements.length === 1;
  const noteCount = judgements[judgements.length - 1];
  if (isPerfect) {
    for (let i = noteCount; i >= 0; i--) {
      const remainingScore = score - possibleValues[0] * i;
      if (remainingScore < 0) {
        continue;
      }
      const remNotes = noteCount - i;
      const diff = remainingScore - possibleValues[2] * remNotes;
      const step = possibleValues[1] - possibleValues[2];
      if (diff < 0 || diff % step !== 0) {
        continue;
      }
      const j = diff / step;
      if (j > remNotes) {
        continue;
      }
      const k = remNotes - j;
      dist.set(possibleValues[0], i);
      dist.set(possibleValues[1], j);
      dist.set(possibleValues[2], k);
      const success = backtrace(
        judgements.slice(0, judgements.length - 1),
        0,
        dist,
        validDists
      );
      if (success) {
        // We only need one distribution for perfect judgement.
        // The distributions of 2600-2550-2500 will not affect the percentage.
        // For example, 1-0-1 -> bonus * 1.0 + bonus * 0.5 = bonus * 1.5
        //              0-2-0 -> bonus * 0.75 * 2 = bonus * 1.5
        return true;
      }
    }
    return false;
  }
  if (possibleValues.length === 3) {
    for (let i = noteCount; i >= 0; i--) {
      dist.set(possibleValues[0], i);
      const remainingScore = score - possibleValues[0] * i;
      if (remainingScore < 0) {
        continue;
      }
      for (let j = noteCount - i; j >= 0; j--) {
        const k = noteCount - i - j;
        dist.set(possibleValues[1], j);
        dist.set(possibleValues[2], k);
        backtrace(
          judgements.slice(0, judgements.length - 1),
          remainingScore - possibleValues[1] * j - possibleValues[2] * k,
          dist,
          validDists
        );
      }
    }
  } else if (possibleValues.length === 1) {
    dist.set(possibleValues[0], noteCount);
    backtrace(
      judgements.slice(0, judgements.length - 1),
      score - possibleValues[0] * noteCount,
      dist,
      validDists
    );
  } else {
    console.error('Unreachable');
  }
  return false;
}

export function calculateDxAchvFromFinaleResult(
  achv: number,
  totalScore: number,
  breakScore: number,
  breakJudgements: ReadonlyArray<number>
): Map<string, BreakScoreMap> {
  const totalBreakCount = breakJudgements.reduce((a, b) => a + b, 0);
  if (
    !Number.isFinite(achv) ||
    !Number.isFinite(totalScore) ||
    !Number.isFinite(breakScore) ||
    !breakJudgements.every((c) => Number.isInteger(c) && c >= 0) ||
    achv <= 0 ||
    totalScore <= 0 ||
    breakScore < 0 ||
    breakScore > totalScore ||
    totalBreakCount <= 0 ||
    totalBreakCount > MAX_TOTAL_BREAK_COUNT
  ) {
    return new Map();
  }
  const hundredAchvScore = Math.floor((totalScore * 100) / achv / 500 + 1e-9) * 500;
  if (hundredAchvScore <= 0) {
    return new Map();
  }
  const breakDistributions: BreakScoreMap[] = [];
  backtrace(breakJudgements, breakScore, new Map(), breakDistributions);
  if (!breakDistributions.length) {
    console.warn(
      `Could not find break distribution for achv=${achv}, totalScore=${totalScore}, breakScore=${breakScore}, breakJudgements=${breakJudgements.join(
        '-'
      )}`
    );
    return new Map();
  }

  const achvWithoutBreak = (100 * (totalScore - breakScore)) / hundredAchvScore;
  const baseAchvPerBreak = (100 * 2500) / hundredAchvScore;
  const bonusAchvPerBreak = 1 / totalBreakCount;
  const possibleDxAchvs = new Map<string, BreakScoreMap>();
  for (const dist of breakDistributions) {
    let achv = achvWithoutBreak;
    dist.forEach((count, score) => {
      achv += count * BREAK_BASE_SCORE_MULTIPLIER.get(score) * baseAchvPerBreak;
      achv += count * BREAK_BONUS_MULTIPLIER.get(score) * bonusAchvPerBreak;
    });
    const achvText = (Math.floor(achv * 10000 + 1e-9) / 10000).toFixed(4);
    possibleDxAchvs.set(achvText, dist);
  }
  return possibleDxAchvs;
}

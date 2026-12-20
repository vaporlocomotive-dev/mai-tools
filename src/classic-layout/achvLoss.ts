import {sum} from '../common/number-helper';
import {
  BASE_SCORE_PER_TYPE,
  BREAK_BASE_SCORE_MULTIPLIER,
  BREAK_BONUS_MULTIPLIER,
  EMPTY_JUDGEMENT_OBJ,
  REGULAR_BASE_SCORE_MULTIPLIER,
} from './constants';
import {FullNoteType, Judgement, NoteJudgementCounts, NoteType} from './types';

type MapKey = Judgement | 'total';

function createEmptyJudgementMap(): Record<Judgement | 'total', number> {
  return Object.assign({total: 0}, EMPTY_JUDGEMENT_OBJ);
}

export function calculateAchvLoss(
  judgementsPerType: Map<NoteType, NoteJudgementCounts>,
  breakDistribution: Map<number, number>,
  scorePerPercentage: number
): {
  dx: Map<FullNoteType, Record<Judgement | 'total', number>>;
  finale: Map<FullNoteType, Record<Judgement | 'total', number>>;
} {
  const dxTotalLoss = createEmptyJudgementMap();
  const finaleTotalLoss = createEmptyJudgementMap();
  const achievementLossPerType = {dx: new Map(), finale: new Map()};
  const totalBreakCount = sum(Object.values(judgementsPerType.get('break')));
  judgementsPerType.forEach((judgements, noteType) => {
    const baseScore = BASE_SCORE_PER_TYPE[noteType];
    const finaleNoteLoss = createEmptyJudgementMap();
    const dxNoteLoss = createEmptyJudgementMap();
    if (noteType === 'break') {
      finaleNoteLoss.perfect = breakDistribution.get(2550) * 50 + breakDistribution.get(2500) * 100;
      finaleNoteLoss.great =
        breakDistribution.get(2000) * 600 +
        breakDistribution.get(1500) * 1100 +
        breakDistribution.get(1250) * 1350;
      finaleNoteLoss.good = breakDistribution.get(1000) * 1600;
      finaleNoteLoss.miss = breakDistribution.get(0) * 2600;
      finaleNoteLoss.total = Object.values(finaleNoteLoss).reduce((a, b) => a + b, 0);

      if (totalBreakCount > 0) {
        dxNoteLoss.perfect =
          (breakDistribution.get(2550) * (1 - BREAK_BONUS_MULTIPLIER.get(2550)) +
            breakDistribution.get(2500) * (1 - BREAK_BONUS_MULTIPLIER.get(2500))) /
          totalBreakCount;
        dxNoteLoss.great =
          (scorePerPercentage > 0
            ? ((breakDistribution.get(2000) * (1 - BREAK_BASE_SCORE_MULTIPLIER.get(2000)) +
                breakDistribution.get(1500) * (1 - BREAK_BASE_SCORE_MULTIPLIER.get(1500)) +
                breakDistribution.get(1250) * (1 - BREAK_BASE_SCORE_MULTIPLIER.get(1250))) *
                baseScore) /
              scorePerPercentage
            : 0) +
          (breakDistribution.get(2000) * (1 - BREAK_BONUS_MULTIPLIER.get(2000)) +
            breakDistribution.get(1500) * (1 - BREAK_BONUS_MULTIPLIER.get(1500)) +
            breakDistribution.get(1250) * (1 - BREAK_BONUS_MULTIPLIER.get(1250))) /
            totalBreakCount;
        dxNoteLoss.good =
          (scorePerPercentage > 0
            ? (breakDistribution.get(1000) * (1 - BREAK_BASE_SCORE_MULTIPLIER.get(1000)) * baseScore) /
              scorePerPercentage
            : 0) +
          (breakDistribution.get(1000) * (1 - BREAK_BONUS_MULTIPLIER.get(1000))) / totalBreakCount;
        dxNoteLoss.miss =
          (scorePerPercentage > 0
            ? (breakDistribution.get(0) * baseScore) / scorePerPercentage
            : 0) +
          breakDistribution.get(0) / totalBreakCount;
        dxNoteLoss.total = Object.values(dxNoteLoss).reduce((a, b) => a + b, 0);
      }
    } else {
      finaleNoteLoss.perfect = 0;
      finaleNoteLoss.great = Math.round(
        judgements.great * baseScore * (1 - REGULAR_BASE_SCORE_MULTIPLIER.great)
      );
      finaleNoteLoss.good = Math.round(
        judgements.good * baseScore * (1 - REGULAR_BASE_SCORE_MULTIPLIER.good)
      );
      finaleNoteLoss.miss = judgements.miss * baseScore;
      finaleNoteLoss.total = Object.values(finaleNoteLoss).reduce((a, b) => a + b, 0);
      for (const [j, loss] of Object.entries(finaleNoteLoss)) {
        dxNoteLoss[j as MapKey] = scorePerPercentage > 0 ? loss / scorePerPercentage : 0;
      }
    }
    for (const [j, loss] of Object.entries(finaleNoteLoss)) {
      finaleTotalLoss[j as MapKey] += loss;
    }
    for (const [j, loss] of Object.entries(dxNoteLoss)) {
      dxTotalLoss[j as MapKey] += loss;
    }
    achievementLossPerType.finale.set(noteType, finaleNoteLoss);
    achievementLossPerType.dx.set(noteType, dxNoteLoss);
  });
  achievementLossPerType.finale.set('total', finaleTotalLoss);
  achievementLossPerType.dx.set('total', dxTotalLoss);
  return achievementLossPerType;
}

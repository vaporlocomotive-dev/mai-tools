import {EMPTY_JUDGEMENT_OBJ} from './constants';
import {FullNoteType, Judgement, NoteJudgementCounts, NoteType, StrictJudgement} from './types';

export function calculateJudgementDisplayMap(
  noteJudgements: Map<NoteType, NoteJudgementCounts>,
): Map<FullNoteType, Record<Judgement, number>> {
  const res: Map<FullNoteType, Record<Judgement, number>> = new Map();
  const totalCount = {...EMPTY_JUDGEMENT_OBJ};
  noteJudgements.forEach((noteJ, noteType) => {
    res.set(noteType, {
      perfect: (noteJ.cp || 0) + noteJ.perfect,
      great: noteJ.great,
      good: noteJ.good,
      miss: noteJ.miss,
    });
    // Update total judgement count
    Object.keys(noteJ).forEach((rawJ) => {
      const j = rawJ as StrictJudgement;
      totalCount[j === 'cp' ? 'perfect' : j] += noteJ[j] || 0;
    });
  });
  res.set('total', totalCount);
  return res;
}

export function hasAllCriticalPerfect(
  noteJudgements: Map<NoteType, NoteJudgementCounts>,
): boolean {
  for (const noteJ of noteJudgements.values()) {
    if ((noteJ.great || 0) > 0 || (noteJ.good || 0) > 0 || (noteJ.miss || 0) > 0) {
      return false;
    }
    if (typeof noteJ.cp === 'number' && (noteJ.perfect || 0) > 0) {
      return false;
    }
  }
  return true;
}

export function convertJudgementsToArray(jarr: NoteJudgementCounts): number[] {
  if (typeof jarr.cp === 'number') {
    return [jarr.cp, jarr.perfect, jarr.great, jarr.good, jarr.miss];
  }
  return [jarr.perfect, jarr.great, jarr.good, jarr.miss];
}

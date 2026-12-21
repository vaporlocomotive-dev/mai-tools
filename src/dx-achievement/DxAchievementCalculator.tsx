import {SyntheticEvent, useCallback, useEffect, useMemo, useState} from 'react';

import {LangSwitcher} from '../common/components/LangSwitcher';
import {getInitialLanguage, Language} from '../common/lang';
import {LangContext} from '../common/lang-react';
import {QueryParam} from '../common/query-params';
import {DxAchvDetails} from './DxAchvDetails';
import {calculateDxAchvFromFinaleResult} from './finaleBacktracing';

const MessagesByLang = {
  [Language.en_US]: {
    title: 'Convert maimai FiNALE achievement to DX achievement',
    fillExample: 'Fill example data',
    reset: 'Reset',
    finaleAchievement: 'Finale Achievement:',
    totalScore: 'Total Score:',
    breakScore: 'Break Score:',
    breakJudgements: 'Break Judgements:',
    linkToResult: 'Link to this result',
    dxAchievement: 'DX Achievement',
    dxAchievementRange: 'DX Achievement Range',
  },
  [Language.zh_TW]: {
    title: 'maimai 舊框達成率轉換 DX 達成率',
    fillExample: '填入範例資料',
    reset: '重設',
    finaleAchievement: '舊框達成率：',
    totalScore: '總分：',
    breakScore: 'Break 分數：',
    breakJudgements: 'Break 判定數：',
    linkToResult: '此結果的連結',
    dxAchievement: 'DX 達成率',
    dxAchievementRange: 'DX 達成率範圍',
  },
  [Language.ko_KR]: {
    title: 'maimai FiNALE 정확도 → DX 정확도 변환기',
    fillExample: '예시 데이터 채우기',
    reset: '초기화',
    finaleAchievement: 'FiNALE 정확도:',
    totalScore: '총점:',
    breakScore: 'Break 점수:',
    breakJudgements: 'Break 판정 수:',
    linkToResult: '이 결과 링크',
    dxAchievement: 'DX 정확도',
    dxAchievementRange: 'DX 정확도 범위',
  },
};

type Messages = (typeof MessagesByLang)[Language.en_US];

interface InitialState {
  initialFinaleAchvInput: string;
  finaleAchv: number;
  initialTotalScoreInput: string;
  totalScore: number;
  initialBreakScoreInput: string;
  breakScore: number;
  initialBreakJudgementsInput: ReadonlyArray<string>;
  breakJudgements: ReadonlyArray<number>;
}

export const DxAchievementCalculator = () => {
  const lang = getInitialLanguage();
  const messages = MessagesByLang[lang];

  useEffect(() => {
    document.title = messages.title;
  }, [messages.title]);

  const initialState = useMemo(
    () => getInitialStateFromQueryParams(new URLSearchParams(location.search)),
    [location.search],
  );

  const {
    initialFinaleAchvInput,
    initialTotalScoreInput,
    initialBreakScoreInput,
    initialBreakJudgementsInput,
  } = initialState;
  const [finaleAchv, setFinaleAchv] = useState(initialState.finaleAchv);
  const [totalScore, setTotalScore] = useState(initialState.totalScore);
  const [breakScore, setBreakScore] = useState(initialState.breakScore);
  const [breakJudgements, setBreakJudgements] = useState(initialState.breakJudgements);

  const distByAchv = useMemo(
    () => calculateDxAchvFromFinaleResult(finaleAchv, totalScore, breakScore, breakJudgements),
    [finaleAchv, totalScore, breakScore, breakJudgements],
  );

  const getUrlForCurrentInput = useCallback(() => {
    const params = new URLSearchParams({
      [QueryParam.Achievement]: finaleAchv.toFixed(2),
      [QueryParam.BreakScore]: breakScore.toString(),
      [QueryParam.TotalScore]: totalScore.toString(),
      [QueryParam.BreakJudgement]: breakJudgements.join('-'),
    });
    appendCurrentLangParam(params);
    return '?' + params.toString();
  }, [finaleAchv, totalScore, breakScore, breakJudgements]);

  const handleChangeFinaleAchv = useCallback(
    (evt: SyntheticEvent<HTMLInputElement>) => {
      const achv = parseFloat(evt.currentTarget.value);
      if (achv > 0) {
        setFinaleAchv(achv);
      }
    },
    [setFinaleAchv],
  );

  const handleChangeTotalScore = useCallback(
    (evt: SyntheticEvent<HTMLInputElement>) => {
      const value = parseInt(evt.currentTarget.value);
      if (evt.currentTarget.name === 'totalScore' && value > 0) {
        setTotalScore(value);
      } else if (evt.currentTarget.name === 'breakScore' && value >= 0) {
        setBreakScore(value);
      }
    },
    [setTotalScore, setBreakScore],
  );

  const handleChangeBreakJudgement = useCallback(
    (evt: SyntheticEvent<HTMLInputElement>) => {
      const count = parseInt(evt.currentTarget.value);
      if (count >= 0) {
        const index = parseInt(evt.currentTarget.name.substring(6));
        setBreakJudgements((prev) => prev.map((v, idx) => (idx === index ? count : v)));
      }
    },
    [setBreakJudgements],
  );

  return (
    <LangContext.Provider value={lang}>
      <form onSubmit={(evt) => evt.preventDefault()}>
        <div>
          <button type="button" onClick={handleFillExample}>
            {messages.fillExample}
          </button>
          <button type="button" onClick={handleReset}>
            {messages.reset}
          </button>
        </div>
        <div>
          <strong>{messages.finaleAchievement}</strong>
          <br />
          <input onChange={handleChangeFinaleAchv} defaultValue={initialFinaleAchvInput}></input>%
        </div>
        <div>
          <strong>{messages.totalScore}</strong>
          <br />
          <input
            name="totalScore"
            onChange={handleChangeTotalScore}
            defaultValue={initialTotalScoreInput}
          ></input>
        </div>
        <div>
          <strong>{messages.breakScore}</strong>
          <br />
          <input
            name="breakScore"
            defaultValue={initialBreakScoreInput}
            onChange={handleChangeTotalScore}
          ></input>
        </div>
        <div>
          <strong>{messages.breakJudgements}</strong>
          <br />
          <div className="judgementInputRow">
            <div className="judgementInputCol perfectJudgement">
              Perfect
              <br />
              <input
                className="noteCount"
                name="break_0"
                defaultValue={initialBreakJudgementsInput[0]}
                onChange={handleChangeBreakJudgement}
              ></input>
            </div>
            <div className="judgementInputCol greatJudgement">
              Great
              <br />
              <input
                className="noteCount"
                name="break_1"
                defaultValue={initialBreakJudgementsInput[1]}
                onChange={handleChangeBreakJudgement}
              ></input>
            </div>
            <div className="judgementInputCol goodJudgement">
              Good
              <br />
              <input
                className="noteCount"
                defaultValue={initialBreakJudgementsInput[2]}
                name="break_2"
                onChange={handleChangeBreakJudgement}
              ></input>
            </div>
            <div className="judgementInputCol missJudgement">
              Miss
              <br />
              <input
                className="noteCount"
                name="break_3"
                defaultValue={initialBreakJudgementsInput[3]}
                onChange={handleChangeBreakJudgement}
              ></input>
            </div>
          </div>
        </div>
      </form>
      <div className="resultHeading">
        <h3>{getDxAchvRange(distByAchv, messages)}</h3>
        <a href={getUrlForCurrentInput()}>{messages.linkToResult}</a>
      </div>
      {Array.from(distByAchv.entries()).map(([dxAchv, dist], index) => (
        <DxAchvDetails key={index} dxAchv={dxAchv} breakDist={dist} />
      ))}
      <footer className="footer">
        <hr />
        <LangSwitcher />
      </footer>
    </LangContext.Provider>
  );
};

function appendCurrentLangParam(params: URLSearchParams): URLSearchParams {
  const hl = new URLSearchParams(location.search).get(QueryParam.HostLanguage);
  if (hl) {
    params.set(QueryParam.HostLanguage, hl);
  }
  return params;
}

function getDxAchvRange(distsByAchv: Map<string, unknown>, messages: Messages) {
  if (!distsByAchv.size) {
    return `${messages.dxAchievement}: ?`;
  }
  let min: string | undefined;
  let max: string | undefined;
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (const key of distsByAchv.keys()) {
    const val = parseFloat(key);
    if (val < minVal) {
      minVal = val;
      min = key;
    }
    if (val > maxVal) {
      maxVal = val;
      max = key;
    }
  }
  if (min === max) return `${messages.dxAchievement}: ${min}%`;
  return `${messages.dxAchievementRange}: ${min}% - ${max}%`;
}

function handleFillExample(evt: SyntheticEvent) {
  evt.preventDefault();
  const params =
    Math.random() > 0.5
      ? // 全人類ノ非想天則 EXPERT
        new URLSearchParams('achv=100.46&bs=170850&ts=385300&bj=65-2-0-0')
      : // Shake it! MASTER
        new URLSearchParams('achv=99.96&bs=64050&ts=380850&bj=24-1-0-0');
  appendCurrentLangParam(params);
  location.assign('?' + params.toString());
}

function handleReset(evt: SyntheticEvent) {
  evt.preventDefault();
  const params = appendCurrentLangParam(new URLSearchParams());
  location.assign('?' + params.toString());
}

function parsePositiveInt(text: string | null): number {
  if (!text) {
    return 0;
  }
  const val = parseInt(text);
  return isNaN(val) || val <= 0 ? 0 : val;
}

function parsePositiveFloat(text: string | null): number {
  if (!text) {
    return 0;
  }
  const val = parseFloat(text);
  return isNaN(val) || val <= 0 ? 0 : val;
}

function getInitialStateFromQueryParams(queryParams: URLSearchParams): InitialState {
  const rawAchv =
    queryParams.get(QueryParam.Achievement) || queryParams.get(QueryParam.AchievementOld) || '';
  const rawTotalScore = queryParams.get(QueryParam.TotalScore) || '';
  const rawBreakScore = queryParams.get(QueryParam.BreakScore) || '';
  const rawBreakJudgements = queryParams.get(QueryParam.BreakJudgement) || '';
  const breakJudgementTexts = rawBreakJudgements.split('-');
  // Fill missing judgements with '0' and trim extra judgements to ensure there are exactly 4 judgements.
  while (breakJudgementTexts.length < 4) {
    breakJudgementTexts.push('0');
  }
  while (breakJudgementTexts.length > 4) {
    breakJudgementTexts.pop();
  }
  const breakJudgementNums = breakJudgementTexts.map((j) => parsePositiveInt(j));
  return {
    initialFinaleAchvInput: rawAchv,
    finaleAchv: parsePositiveFloat(rawAchv),
    initialTotalScoreInput: rawTotalScore,
    totalScore: parsePositiveInt(rawTotalScore),
    initialBreakScoreInput: rawBreakScore,
    breakScore: parsePositiveInt(rawBreakScore),
    initialBreakJudgementsInput: breakJudgementTexts,
    breakJudgements: breakJudgementNums,
  };
}

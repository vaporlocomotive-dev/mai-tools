import {SyntheticEvent, useCallback, useState} from 'react';

import {Language} from '../common/lang';
import {useLanguage} from '../common/lang-react';
import {LATEST_VERSION, GameVersion} from '../common/game-version';
import {getRankDefinitions} from '../common/rank-functions';
import {getRating} from '../common/rating-functions';
import {CommonMessages} from '../rating-calculator/common-messages';

const MIN_RANK_OPTION = 'A';
const RANK_FACTOR_CELL_BASE_CLASSNAME = 'qlRankFactorCell';
const RANK_FACTOR_CELL_CLASSNAMES = ['qlRankTitleCell', 'qlThresholdCell'];

const MessagesByLang = {
  [Language.en_US]: {
    calculator: 'Calculator',
    rank: 'Rank',
    achievement: 'Achievement',
    factor: 'Factor',
  },
  [Language.zh_TW]: {
    calculator: '計算機',
    rank: '評價',
    achievement: '達成率',
    factor: '係數',
  },
  [Language.ko_KR]: {
    calculator: '계산기',
    rank: '등급',
    achievement: '정확도',
    factor: '배수',
  },
};

interface RankFactorRowProps {
  values: ReadonlyArray<string | number>;
  isHeading?: boolean;
}
const RankFactorRow = (props: RankFactorRowProps) => {
  const {isHeading} = props;
  return (
    <tr>
      {props.values.map((v, index) => {
        const useTh = isHeading || index === 0;
        let className = RANK_FACTOR_CELL_BASE_CLASSNAME;
        if (index < RANK_FACTOR_CELL_CLASSNAMES.length) {
          className += ' ' + RANK_FACTOR_CELL_CLASSNAMES[index];
        }
        return useTh ? (
          <th key={index} className={className}>
            {v}
          </th>
        ) : (
          <td key={index} className={className}>
            {v}
          </td>
        );
      })}
    </tr>
  );
};

export const MultiplierTable = ({gameVer = LATEST_VERSION}: {gameVer?: GameVersion}) => {
  const rankDefs = getRankDefinitions();
  const stopIndex = rankDefs.findIndex((r) => r.title === MIN_RANK_OPTION) + 1;
  const lang = useLanguage();
  const messages = MessagesByLang[lang];
  const commonMessages = CommonMessages[lang];

  const [levelInput, setLevelInput] = useState('13');
  const [achvInput, setAchvInput] = useState('100');
  const parsePositive = (raw: string) => {
    const trimmed = raw.trim();
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) {
      return 0;
    }
    const value = Number(trimmed);
    return Number.isFinite(value) && value > 0 ? value : 0;
  };
  const level = parsePositive(levelInput);
  const achv = parsePositive(achvInput);
  const handleLevelChange = useCallback((evt: SyntheticEvent<HTMLInputElement>) => {
    setLevelInput(evt.currentTarget.value);
  }, []);
  const handleAchvChange = useCallback((evt: SyntheticEvent<HTMLInputElement>) => {
    setAchvInput(evt.currentTarget.value);
  }, []);
  const rating = getRating(level, achv, gameVer);

  return (
    <div className="quickLookup">
      <h2 className="quickLookupHeading">{messages.calculator}</h2>
      <table className="calculatorTable">
        <thead>
          <tr>
            <th>{commonMessages.level}</th>
            <th>{messages.achievement}</th>
            <th>{commonMessages.rating}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <input
                name="level"
                inputMode="decimal"
                aria-label={commonMessages.level}
                onChange={handleLevelChange}
                value={levelInput}
              ></input>
            </td>
            <td>
              <input
                name="achv"
                inputMode="decimal"
                aria-label={messages.achievement}
                onChange={handleAchvChange}
                value={achvInput}
              ></input>
            </td>
            <td>{Math.floor(rating)}</td>
          </tr>
        </tbody>
      </table>
      <table className="lookupTable">
        <thead className="lookupTableHead">
          <RankFactorRow
            values={[
              messages.rank,
              messages.achievement,
              messages.factor,
              `${commonMessages.rating} - ${level}`,
            ]}
            isHeading
          />
        </thead>
        <tbody>
          {rankDefs.slice(0, stopIndex).map((r, idx) => (
            <RankFactorRow
              key={idx}
              values={[r.title, r.minAchv, r.factor, Math.floor(getRating(level, r.minAchv, gameVer))]}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
};

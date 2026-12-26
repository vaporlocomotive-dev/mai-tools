import {memo, useCallback, useEffect, useMemo, useRef, useState} from 'react';

import {LangSwitcher} from '../common/components/LangSwitcher';
import {GameVersion, validateGameVersion} from '../common/game-version';
import {applyDocumentLanguage, getInitialLanguage, Language} from '../common/lang';
import {LangContext} from '../common/lang-react';
import {
  getMaxConstant,
  getMinConstant,
  getMinMinorOfPlus,
  getOfficialLevel,
  LevelDef,
  MAX_LEVEL,
} from '../common/level-helper';
import {getRankDefinitions} from '../common/rank-functions';
import {QueryParam} from '../common/query-params';
import {loadUserPreference, saveUserPreference, UserPreference} from '../common/user-preference';
import {MultiplierTable} from './MultiplierTable';
import {LEVELS, OptionsInput} from './OptionsInput';
import {DisplayValue, RatingTable} from './RatingTable';
import {RatingVisualizer} from './RatingVisualizer';
import {RecommendedLevels} from './RecommendedLevels';

export const RootComponent = memo(() => {
  const lang = getInitialLanguage();
  const allRanks = getRankDefinitions();
  const [minLv, setMinLv] = useState(() => {
    const saved = loadUserPreference(UserPreference.MinLv);
    return saved && LEVELS.includes(saved) ? saved : '10';
  });
  const [minRank, setMinRank] = useState(() => {
    const saved = loadUserPreference(UserPreference.MinRank);
    return saved && ['AAA', 'S', 'SS', 'SSS'].includes(saved) ? saved : 'SS';
  });
  const [maxLv, setMaxLv] = useState(() => {
    const saved = loadUserPreference(UserPreference.MaxLv);
    return saved && LEVELS.includes(saved) ? saved : '14+';
  });
  const [heightUnit, setHeightUnit] = useState(() => {
    const savedHeightUnit = parseInt(loadUserPreference(UserPreference.HeightUnit), 10);
    // Hide visualizer by default
    return [0, 3, 4, 5, 8, 12].includes(savedHeightUnit) ? savedHeightUnit : 0;
  });
  const [tableDisplay, setTableDisplay] = useState<DisplayValue>(() => {
    const saved = loadUserPreference(UserPreference.TableDisplay);
    return saved === DisplayValue.MIN || saved === DisplayValue.MAX || saved === DisplayValue.RANGE
      ? (saved as DisplayValue)
      : DisplayValue.RANGE;
  });
  const topPadding = heightUnit * 2 + 50;
  const axisLabelStep = 5;
  const gameVer = useMemo(() => {
    const qp = new URLSearchParams(location.search);
    return validateGameVersion(
      qp.get(QueryParam.GameVersion) || qp.get('gameVer'),
      GameVersion.DX,
    );
  }, [location.search]);
  const levels = useMemo(
    () => getLevelsInRange(minLv, maxLv, gameVer),
    [minLv, maxLv, gameVer],
  );
  const maxRating = calculateMaxRating(levels[levels.length - 1].maxLv, gameVer);
  const canZoomIn = Math.round((levels[levels.length - 1].maxLv - levels[0].minLv) * 10) >= 10;
  const foundRankIdx = allRanks.findIndex((rank) => rank.title == minRank);
  const ranksEndIndex = foundRankIdx >= 0 ? foundRankIdx : allRanks.findIndex((r) => r.title === 'SS');
  const ranks = allRanks.slice(0, ranksEndIndex + 1);

  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    updateDocumentTitle(lang);
  }, [lang]);

  useEffect(() => {
    const root = rootRef.current;
    const optionsEl = root?.querySelector('.optionsContainer') as HTMLElement | null;
    if (!root || !optionsEl) {
      return;
    }
    const syncOptionsHeight = () => {
      const h = Math.ceil(optionsEl.getBoundingClientRect().height);
      if (h > 0) {
        root.style.setProperty('--options-height', `${h}px`);
      }
    };
    syncOptionsHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(syncOptionsHeight);
      observer.observe(optionsEl);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', syncOptionsHeight);
    return () => window.removeEventListener('resize', syncOptionsHeight);
  }, [lang, heightUnit, minLv, maxLv, minRank, tableDisplay]);

  const handleChangeHeightUnit = useCallback(
    (unit: number) => {
      saveUserPreference(UserPreference.HeightUnit, unit.toFixed(0));
      setHeightUnit(unit);
    },
    [setHeightUnit],
  );

  const handleSetRange = useCallback(
    (newMinLv: string, newMaxLv: string) => {
      saveUserPreference(UserPreference.MinLv, newMinLv);
      saveUserPreference(UserPreference.MaxLv, newMaxLv);
      setMinLv(newMinLv);
      setMaxLv(newMaxLv);
    },
    [setMinLv, setMaxLv],
  );

  const handleSetMinRank = useCallback(
    (newMinRank: string) => {
      saveUserPreference(UserPreference.MinRank, newMinRank);
      setMinRank(newMinRank);
    },
    [setMinRank],
  );

  const handleSetTableDisplay = useCallback(
    (newTableDisplay: DisplayValue) => {
      saveUserPreference(UserPreference.TableDisplay, newTableDisplay);
      setTableDisplay(newTableDisplay);
    },
    [setTableDisplay],
  );

  return (
    <LangContext.Provider value={lang}>
      <div className="ratingVisualizer" ref={rootRef}>
        <OptionsInput
          heightUnit={heightUnit}
          maxLv={maxLv}
          minLv={minLv}
          minRank={minRank}
          tableDisplay={tableDisplay}
          onChangeUnit={handleChangeHeightUnit}
          onSetMinRank={handleSetMinRank}
          onSetRange={handleSetRange}
          onSetTableDisplay={handleSetTableDisplay}
        />
        <RatingVisualizer
          canZoomIn={canZoomIn}
          gameVer={gameVer}
          heightUnit={heightUnit}
          maxRating={maxRating}
          levels={levels}
          topPadding={topPadding}
          axisLabelStep={axisLabelStep}
          ranks={ranks}
          onSetRange={handleSetRange}
        />
        <div className="container">
          <RatingTable ranks={ranks} levels={levels} displayValue={tableDisplay} gameVer={gameVer} />
          <RecommendedLevels gameVer={gameVer} />
          <hr className="sectionSep" />
          <MultiplierTable gameVer={gameVer} />
          <footer className="footer">
            <hr className="sectionSep" />
            <LangSwitcher />
            <br />
            <span>Made by </span>
            <a className="authorLink" href="https://github.com/myjian" target="_blank" rel="noopener noreferrer">
              myjian
            </a>
            <span>.</span>
          </footer>
        </div>
      </div>
    </LangContext.Provider>
  );
});

function getLevelsInRange(minLv: string, maxLv: string, gameVer: GameVersion): LevelDef[] {
  let startLv = getMinConstant(gameVer, minLv);
  let endLv = getMaxConstant(gameVer, maxLv);
  if (startLv > endLv) {
    startLv = getMinConstant(gameVer, maxLv);
    endLv = getMaxConstant(gameVer, minLv);
  }
  const startTenths = Math.round(startLv * 10);
  const endTenths = Math.round(endLv * 10);
  const minMinorTenths = Math.round(getMinMinorOfPlus(gameVer) * 10);
  const maxLevelTenths = MAX_LEVEL * 10;
  const lvs: LevelDef[] = [];
  let currentTenths = startTenths;
  const showEachConstant = endTenths - startTenths < 10;
  while (currentTenths <= endTenths) {
    const nextTenths =
      showEachConstant || currentTenths === maxLevelTenths
        ? currentTenths + 1
        : currentTenths % 10 === 0
          ? currentTenths + minMinorTenths
          : currentTenths + 10 - minMinorTenths;
    lvs.push({
      title: showEachConstant
        ? (currentTenths / 10).toFixed(1)
        : getOfficialLevel(gameVer, currentTenths / 10),
      minLv: currentTenths / 10,
      maxLv: (nextTenths - 1) / 10,
    });
    currentTenths = nextTenths;
  }
  return lvs;
}

function calculateMaxRating(maxLv: number, gameVer: GameVersion) {
  const maxRank = getRankDefinitions()[0];
  const base = Math.floor(maxRank.minAchv * maxRank.factor * maxLv);
  return base + (gameVer >= GameVersion.CiRCLE ? 1 : 0);
}

function updateDocumentTitle(lang: Language) {
  applyDocumentLanguage(lang);
  switch (lang) {
    case Language.en_US:
      document.title = 'maimai DX Rating Lookup Table & Visualization';
      break;
    case Language.zh_TW:
      document.title = 'maimai DX R值圖表';
      break;
    case Language.ko_KR:
      document.title = 'maimai DX 레이팅 상수 표 & 시각화';
      break;
  }
}

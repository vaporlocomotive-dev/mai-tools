import {SyntheticEvent, useCallback, useEffect, useMemo, useRef, useState} from 'react';

import {ChartRecord} from '../../common/chart-record';
import {ChartType} from '../../common/chart-type';
import {Difficulty} from '../../common/difficulties';
import {
  GameRegion,
  getGameRegionFromOrigin,
  getGameRegionFromShortString,
} from '../../common/game-region';
import {GameVersion, validateGameVersion} from '../../common/game-version';
import {RATING_CALCULATOR_SUPPORTED_VERSIONS} from '../../common/infra/magic-api';
import {applyDocumentLanguage, getInitialLanguage, Language, saveLanguage} from '../../common/lang';
import {LangContext} from '../../common/lang-react';
import {QueryParam} from '../../common/query-params';
import {
  getTrustedMaimaiNetOrigin,
  isMessageFromMaimaiOpener,
  postMessageToMaimaiOpener,
  sanitizeBasicSongProps,
  sanitizeChartRecords,
} from '../../common/security';
import {
  BasicSongProps,
  loadSongDatabase,
  SongDatabase,
  SongProperties,
} from '../../common/song-props';
import {loadUserPreference, saveUserPreference, UserPreference} from '../../common/user-preference';
import {getGradeByIndex} from '../grade';
import {analyzePlayerRating} from '../rating-analyzer';
import {RatingData} from '../types';
import {DebugActions} from './DebugActions';
import {InternalLvInput, parseInternalLvInput} from './InternalLvInput';
import {LanguageChooser} from './LanguageChooser';
import {OtherTools} from './OtherTools';
import {PageFooter} from './PageFooter';
import {RatingOutput} from './RatingOutput';
import {RegionSelect} from './RegionSelect';
import {ScoreInput} from './ScoreInput';
import {VersionSelect} from './VersionSelect';

const MessagesByLang = {
  [Language.en_US]: {
    computeRating: 'Calculate Rating',
  },
  [Language.zh_TW]: {
    computeRating: '計算 Rating 值',
  },
  [Language.ko_KR]: {
    computeRating: '레이팅 계산하기',
  },
};

export const RootComponent = () => {
  const referrerRef = useRef<string | null>(getTrustedMaimaiNetOrigin(document.referrer));
  const readySentRef = useRef(false);
  const hadRatingDataRef = useRef(false);

  const queryParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const gameVerParam = queryParams.get(QueryParam.GameVersion);
  const latestGameVer = validateGameVersion(
    gameVerParam,
    RATING_CALCULATOR_SUPPORTED_VERSIONS[0],
    RATING_CALCULATOR_SUPPORTED_VERSIONS[RATING_CALCULATOR_SUPPORTED_VERSIONS.length - 1],
  );
  const [region, setRegion] = useState(() =>
    getGameRegionFromShortString(queryParams.get(QueryParam.GameRegion)),
  );
  const friendIdx = queryParams.get(QueryParam.FriendIdx);
  const playerName = queryParams.get(QueryParam.PlayerName);
  const date = useMemo(() => {
    const rawTimestamp = queryParams.get(QueryParam.Date);
    if (!rawTimestamp || !/^\d+$/.test(rawTimestamp)) {
      return new Date();
    }
    const timestamp = Number(rawTimestamp);
    if (!Number.isSafeInteger(timestamp) || timestamp <= 0) {
      return new Date();
    }
    const parsed = new Date(timestamp);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }, [queryParams]);

  const [lang, setLang] = useState(getInitialLanguage());
  const [playerScores, setPlayerScores] = useState<ChartRecord[]>([]);
  const [playerGradeIndex, setPlayerGradeIndex] = useState(0);
  const [songDatabase, setSongDatabase] = useState<SongDatabase | undefined>(undefined);
  const [lvOverrides, setLvOverrides] = useState(() => loadLvOverrides());
  const [progress, setProgress] = useState('');
  const [gameVer, setGameVer] = useState(latestGameVer);
  const [allSongs, setAllSongs] = useState<ReadonlyArray<BasicSongProps> | undefined>(undefined);
  const effectiveSongDatabase = useMemo(() => {
    if (!songDatabase || songDatabase.gameVer !== gameVer || songDatabase.region !== region) {
      return undefined;
    }
    const db = songDatabase.clone();
    lvOverrides.forEach((override) => db.updateSong(override));
    return db;
  }, [songDatabase, gameVer, region, lvOverrides]);
  const ratingData = useMemo<RatingData>(
    () =>
      createRatingData(
        date,
        playerName,
        latestGameVer,
        gameVer,
        region,
        effectiveSongDatabase,
        playerScores,
      ),
    [date, playerName, latestGameVer, gameVer, region, effectiveSongDatabase, playerScores],
  );

  useEffect(() => {
    updateDocumentTitle(lang);
  }, [lang]);

  useEffect(() => {
    let cancelled = false;
    loadSongDatabase(gameVer, region)
      .then((songDb) => {
        if (cancelled) {
          return;
        }
        setSongDatabase(songDb);
        console.log('Song database:', songDb);
        const scoresFromQueryParams = readPlayerScoresFromQueryParams(queryParams, songDb);
        if (scoresFromQueryParams.length > 0) {
          setPlayerScores((prev) => (prev.length === 0 ? scoresFromQueryParams : prev));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn('Failed to load song database', err);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [gameVer, region, queryParams, setSongDatabase, setPlayerScores]);

  const postMessageToOpener = useCallback((data: {action: string; payload?: unknown}) => {
    postMessageToMaimaiOpener(window.opener, referrerRef.current, data);
  }, []);

  const handleWindowMessage = useCallback((evt: MessageEvent) => {
    if (!isMessageFromMaimaiOpener(evt)) {
      return;
    }
    referrerRef.current = evt.origin;
    console.log(evt.origin, evt.data);
    switch (evt.data.action) {
      case 'gameVersion':
        if (typeof evt.data.payload === 'number' || typeof evt.data.payload === 'string') {
          setRegion(getGameRegionFromOrigin(evt.origin));
          setGameVer(
            validateGameVersion(
              evt.data.payload,
              RATING_CALCULATOR_SUPPORTED_VERSIONS[0],
              RATING_CALCULATOR_SUPPORTED_VERSIONS[
                RATING_CALCULATOR_SUPPORTED_VERSIONS.length - 1
              ],
            ),
          );
        }
        break;
      case 'playerGrade':
        if (typeof evt.data.payload === 'number' || typeof evt.data.payload === 'string') {
          const gradeIndex = parseInt(String(evt.data.payload), 10);
          if (gradeIndex >= 0 && getGradeByIndex(gradeIndex)) {
            setPlayerGradeIndex(gradeIndex);
          }
        }
        break;
      case 'showProgress':
        if (typeof evt.data.payload === 'string') {
          setProgress(evt.data.payload);
        }
        break;
      case 'setPlayerScore': {
        const records = sanitizeChartRecords(evt.data.payload);
        if (records) {
          setPlayerScores(records);
        }
        break;
      }
      case 'allSongs': {
        const songs = sanitizeBasicSongProps(evt.data.payload);
        if (songs) {
          setAllSongs(songs);
        }
        break;
      }
    }
  }, []);

  useEffect(() => {
    window.addEventListener('message', handleWindowMessage);
    return () => {
      window.removeEventListener('message', handleWindowMessage);
    };
  }, [handleWindowMessage]);

  useEffect(() => {
    // Avoid sending 'getFriendRecords' or 'ready' multiple times. It is expensive.
    if (readySentRef.current) {
      return;
    }
    if (friendIdx) {
      postMessageToOpener({action: 'getFriendRecords', payload: friendIdx});
    } else {
      postMessageToOpener({action: 'ready', payload: lang});
    }
    readySentRef.current = true;
  }, [friendIdx, lang, postMessageToOpener]);

  useEffect(() => {
    if (ratingData && !hadRatingDataRef.current) {
      hadRatingDataRef.current = true;
      const timer = setTimeout(() => {
        const el = document.getElementById('ratingOutput');
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView();
        }
      }, 0);
      return () => clearTimeout(timer);
    }
    if (!ratingData) {
      hadRatingDataRef.current = false;
    }
  }, [ratingData]);

  const changeLanguage = useCallback(
    (newLang: Language) => {
      setLang(newLang);
      saveLanguage(newLang);
      postMessageToOpener({action: 'saveLanguage', payload: newLang});
    },
    [postMessageToOpener],
  );

  const handleClickAnalyzeRating = useCallback((evt: SyntheticEvent) => {
    evt.preventDefault();
    const manualCheckbox = document.querySelector(
      'input[name="showLvInput"]',
    ) as HTMLInputElement | null;
    if (manualCheckbox && !manualCheckbox.checked) {
      setLvOverrides([]);
      return;
    }
    const lvInputTextarea = document.querySelector('#lvInput');
    if (lvInputTextarea instanceof HTMLTextAreaElement) {
      saveUserPreference(UserPreference.InternalLvOverride, lvInputTextarea.value);
      const overrides = parseInternalLvInput(lvInputTextarea.value);
      console.log('level overrides:', overrides);
      setLvOverrides(overrides);
    }
  }, []);

  const messages = MessagesByLang[lang];
  return (
    <LangContext.Provider value={lang}>
      <table className="inputSelectTable">
        <tbody>
          <LanguageChooser activeLanguage={lang} changeLanguage={changeLanguage} />
          <RegionSelect gameRegion={region} handleRegionSelect={setRegion} />
          <VersionSelect gameVer={gameVer} handleVersionSelect={setGameVer} />
        </tbody>
      </table>
      <ScoreInput setPlayerScores={setPlayerScores} />
      <InternalLvInput />
      <div className="actionArea">
        <button className="analyzeRatingBtn" onClick={handleClickAnalyzeRating}>
          {messages.computeRating}
        </button>
      </div>
      {progress ? <p>{progress}</p> : null}
      {ratingData && effectiveSongDatabase && (
        <RatingOutput
          gameRegion={region}
          gameVer={gameVer}
          songDatabase={effectiveSongDatabase}
          ratingData={ratingData}
          playerGradeIndex={playerGradeIndex}
          allSongs={allSongs}
        />
      )}
      <hr className="sectionSep" />
      <DebugActions />
      <hr className="sectionSep" />
      <PageFooter />
      <OtherTools gameVer={gameVer} />
    </LangContext.Provider>
  );
};

function createRatingData(
  date: Date,
  playerName: string | null,
  latestGameVer: GameVersion,
  targetGameVer: GameVersion,
  targetRegion: GameRegion,
  songDb: SongDatabase | undefined,
  records: ChartRecord[],
): RatingData | null {
  if (!songDb || songDb.gameVer !== targetGameVer || songDb.region !== targetRegion) {
    // song database for the target version/region is still loading
    return null;
  }

  if (records.length === 0) {
    // no scores
    return null;
  }

  console.log('Song database with overrides:', songDb);
  console.log('Player scores:', records);
  const ratingData = analyzePlayerRating(
    songDb,
    date,
    playerName,
    records,
    targetRegion,
    targetGameVer,
    targetGameVer < latestGameVer,
  );
  console.log('Rating Data:', ratingData);
  return ratingData;
}

function updateDocumentTitle(lang: Language) {
  applyDocumentLanguage(lang);
  switch (lang) {
    case Language.en_US:
      document.title = 'maimai DX Rating Analyzer';
      break;
    case Language.zh_TW:
      document.title = 'maimai DX R 値分析工具';
      break;
    case Language.ko_KR:
      document.title = 'maimai DX 레이팅 분석기';
      break;
  }
}

function loadLvOverrides(): Partial<SongProperties>[] {
  let rawOverrides = loadUserPreference(UserPreference.InternalLvOverride) || '';
  const lvInputTextarea = document.querySelector('#lvInput');
  if (lvInputTextarea instanceof HTMLTextAreaElement) {
    // When textarea exists, its value takes precedence.
    rawOverrides = lvInputTextarea.value;
  }
  const overrides = parseInternalLvInput(rawOverrides);
  console.log('level overrides:', overrides);
  return overrides;
}

function readPlayerScoresFromQueryParams(qp: URLSearchParams, songDb: SongDatabase): ChartRecord[] {
  // Query params must exist
  const rawImages = qp.get(QueryParam.SongImage);
  const rawChartTypes = qp.get(QueryParam.ChartType);
  const rawDifficulties = qp.get(QueryParam.Difficulty);
  const rawAchievements = qp.get(QueryParam.Achievement);
  if (!rawImages || !rawChartTypes || !rawDifficulties || !rawAchievements) {
    return [];
  }

  // Query params must have valid values
  const images = rawImages.split('_');
  const chartTypeTokens = Array.from(rawChartTypes);
  if (chartTypeTokens.some((ct) => !/^[0145]$/.test(ct))) {
    return [];
  }
  const chartTypeAndAps = chartTypeTokens.map((ct) => Number(ct));
  const difficultyTokens = Array.from(rawDifficulties);
  if (difficultyTokens.some((df) => !/^[0-4]$/.test(df))) {
    return [];
  }
  const difficulties = difficultyTokens.map((df) => Number(df));
  const achievementTokens = rawAchievements.split('_');
  const achievements = achievementTokens.map((ac) => {
    const trimmed = ac.trim();
    return trimmed !== '' ? Number(trimmed) : NaN;
  });
  if (
    images.length !== chartTypeAndAps.length ||
    images.length !== difficulties.length ||
    images.length !== achievements.length ||
    achievements.some((ac) => !Number.isFinite(ac))
  ) {
    return [];
  }

  // All records must exist in SongDatabase
  let failed = false;
  const records = images.map<ChartRecord>((ico, i) => {
    const chartType = chartTypeAndAps[i] & 3; // Lower 2 bits for chart type
    const isAp = (chartTypeAndAps[i] & 4) !== 0; // 3rd bit for AP status
    const difficulty = difficulties[i];
    const achievement = achievements[i];
    if (
      (chartType !== ChartType.STANDARD && chartType !== ChartType.DX) ||
      !Number.isInteger(difficulty) ||
      difficulty < Difficulty.BASIC ||
      difficulty > Difficulty.ReMASTER ||
      !Number.isFinite(achievement) ||
      achievement < 0 ||
      achievement > 101
    ) {
      console.warn('Invalid score query param for', ico, chartType, difficulty, achievement);
      failed = true;
      return;
    }
    const props = songDb.getSongPropsByIco(ico, chartType);
    if (!props) {
      console.warn('Could not find song for', ico, chartType, difficulty, achievement);
      failed = true;
      return;
    }
    const lv = props.lv[difficulty];
    if (typeof lv !== 'number' || !Number.isFinite(lv) || lv === 0) {
      console.warn('Invalid level for', ico, chartType, difficulty, lv);
      failed = true;
      return;
    }
    const r: ChartRecord = {
      songName: props.name,
      genre: props.genre,
      difficulty,
      chartType,
      level: lv,
      achievement,
      fcap: achievement >= 101 ? 'AP+' : isAp ? 'AP' : null,
    };
    return r;
  });
  return failed ? [] : records;
}

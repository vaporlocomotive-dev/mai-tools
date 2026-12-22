import {SyntheticEvent, useCallback, useEffect, useRef, useState} from 'react';

import {FullChartRecord} from '../common/chart-record';
import {
  GameRegion,
  getGameRegionFromOrigin,
  getGameRegionFromShortString,
} from '../common/game-region';
import {GameVersion, validateGameVersion} from '../common/game-version';
import {
  applyDocumentLanguage,
  getInitialLanguage,
  isSupportedLanguage,
  Language,
  saveLanguage,
  SUPPORTED_LANGUAGES,
} from '../common/lang';
import {LangContext} from '../common/lang-react';
import {QueryParam} from '../common/query-params';
import {
  getTrustedMaimaiNetOrigin,
  isMessageFromMaimaiOpener,
  postMessageToMaimaiOpener,
  sanitizeFullChartRecords,
} from '../common/security';
import {PlateProgress} from './PlateProgress';
import {VersionSelect} from './VersionSelect';

const LangText = {
  [Language.en_US]: 'English',
  [Language.zh_TW]: '繁體中文',
  [Language.ko_KR]: '한국어',
};

const MessagesByLang = {
  [Language.en_US]: {
    title: 'maimai Plate Progress',
    regionPlaceholder: '== Game Region ==',
    japan: 'Japan',
    international: 'International',
    player: 'Player:',
    languageLabel: '🌐 Language:',
  },
  [Language.zh_TW]: {
    title: 'maimai 名牌板進度分析',
    regionPlaceholder: '== 遊戲區域 ==',
    japan: '日本',
    international: '國際',
    player: '玩家：',
    languageLabel: '🌐 介面語言：',
  },
  [Language.ko_KR]: {
    title: 'maimai 플레이트 진행도',
    regionPlaceholder: '== 게임 지역 ==',
    japan: '일본',
    international: '국제',
    player: '플레이어:',
    languageLabel: '🌐 언어:',
  },
};

export const RootComponent = () => {
  const referrerRef = useRef<string | null>(getTrustedMaimaiNetOrigin(document.referrer));
  const fetchSentRef = useRef(false);

  const queryParams = new URLSearchParams(location.search);
  const friendIdx = queryParams.get(QueryParam.FriendIdx);
  const playerName = queryParams.get(QueryParam.PlayerName);
  const gameVerParam = queryParams.get(QueryParam.GameVersion);
  const latestVer = validateGameVersion(gameVerParam, GameVersion.DX);

  const [lang, setLang] = useState(getInitialLanguage);
  const [region, setRegion] = useState(() =>
    getGameRegionFromShortString(queryParams.get(QueryParam.GameRegion)),
  );
  const [version, setVersion] = useState((latestVer - 1).toString());
  const [progress, setProgress] = useState('');
  const [playerScores, setPlayerScores] = useState<FullChartRecord[]>([]);

  useEffect(() => {
    updateDocumentTitle(lang);
  }, [lang]);

  const postMessageToOpener = useCallback((data: {action: string; payload?: string | number}) => {
    postMessageToMaimaiOpener(window.opener, referrerRef.current, data);
  }, []);

  const handleWindowMessage = useCallback(
    (evt: MessageEvent) => {
      if (!isMessageFromMaimaiOpener(evt)) {
        return;
      }
      referrerRef.current = evt.origin;
      switch (evt.data.action) {
        case 'showProgress':
          if (typeof evt.data.payload === 'string') {
            setProgress(evt.data.payload);
          }
          break;
        case 'setPlayerScore': {
          const records = sanitizeFullChartRecords(evt.data.payload);
          if (records) {
            setPlayerScores(records);
            setRegion(getGameRegionFromOrigin(evt.origin));
          }
          break;
        }
      }
    },
    [setProgress, setPlayerScores, setRegion],
  );

  useEffect(() => {
    if (window.opener) {
      window.addEventListener('message', handleWindowMessage);
      return () => {
        window.removeEventListener('message', handleWindowMessage);
      };
    }
  }, [handleWindowMessage]);

  useEffect(() => {
    if (window.opener && !fetchSentRef.current) {
      fetchSentRef.current = true;
      if (friendIdx) {
        postMessageToOpener({action: 'fetchFriendScoresFull', payload: friendIdx});
      } else {
        postMessageToOpener({action: 'fetchScoresFull', payload: lang});
      }
    }
  }, [friendIdx, lang, postMessageToOpener]);

  const handleChangeLanguage = useCallback(
    (evt: SyntheticEvent<HTMLSelectElement>) => {
      const nextLang = evt.currentTarget.value as Language;
      if (!isSupportedLanguage(nextLang)) {
        return;
      }
      setLang(nextLang);
      saveLanguage(nextLang);
      applyDocumentLanguage(nextLang);
      try {
        if (typeof history !== 'undefined' && typeof history.replaceState === 'function') {
          const url = new URL(location.href);
          url.searchParams.set(QueryParam.HostLanguage, nextLang);
          history.replaceState(null, '', url);
        }
      } catch {
        // Ignore URL update failures in restricted environments.
      }
      postMessageToOpener({action: 'saveLanguage', payload: nextLang});
    },
    [postMessageToOpener],
  );

  const handleSelectRegion = useCallback(
    (evt: SyntheticEvent<HTMLSelectElement>) => {
      setRegion(evt.currentTarget.value as GameRegion);
    },
    [setRegion],
  );

  const handleSelectVersion = useCallback(
    (evt: SyntheticEvent<HTMLSelectElement>) => {
      setVersion(evt.currentTarget.value);
    },
    [setVersion],
  );

  const messages = MessagesByLang[lang] ?? MessagesByLang[Language.en_US];

  return (
    <LangContext.Provider value={lang}>
      <div>
        <label>
          {messages.languageLabel}{' '}
          <select name="language" onChange={handleChangeLanguage} value={lang}>
            {SUPPORTED_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {LangText[l]}
              </option>
            ))}
          </select>
        </label>
        <br />
        <select
          name="region"
          aria-label={messages.regionPlaceholder}
          onChange={handleSelectRegion}
          value={region}
        >
          <option value="" disabled>
            {messages.regionPlaceholder}
          </option>
          <option value={GameRegion.Jp}>{messages.japan}</option>
          <option value={GameRegion.Intl}>{messages.international}</option>
        </select>
        <br />
        <VersionSelect version={version} onChange={handleSelectVersion} />
        <br />
        <h2>
          {messages.player} {playerName}
        </h2>
        {progress ? <div>{progress}</div> : null}
        <PlateProgress
          region={region}
          latestVersion={latestVer}
          selectedVersion={version}
          playerScores={playerScores}
        />
      </div>
    </LangContext.Provider>
  );
};

function updateDocumentTitle(lang: Language) {
  applyDocumentLanguage(lang);
  document.title = (MessagesByLang[lang] ?? MessagesByLang[Language.en_US]).title;
}

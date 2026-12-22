import {useCallback, useEffect, useMemo, useRef, useState} from 'react';

import {formatDate} from '../../common/date-util';
import {Difficulty, getDifficultyName} from '../../common/difficulties';
import {QueryParam} from '../../common/query-params';
import {
  createSafeImageObjectUrl,
  getTrustedMaimaiNetOrigin,
  isMessageFromMaimaiOpener,
  postMessageToMaimaiOpener,
  sanitizeImageDataUrl,
} from '../../common/security';
import {parseJudgements} from '../parser';
import {NoteJudgementCounts, NoteType} from '../types';
import {CreditInfo} from './CreditInfo';
import {PageFooter} from './PageFooter';
import {PageTitle} from './PageTitle';
import {ScorePage} from './ScorePage';
import {SectionSep} from './SectionSeparator';

const defaultPlayRecord = {
  date: String(Date.now()),
  track: 'TRACK ' + (Math.floor(Math.random() * 3) + 1),
  // difficulty: 3,
  songTitle: '分からない',
  achievement: '95.3035%', // finale: "94.87%",
  highScore: Math.random() > 0.9 ? '1' : '0',
  // combo: "234/953",
  noteDetails: '654-96-31-28\n25-0-0-0\n78-0-0-1\n\n37-2-1-0',
};

type MessageType = {
  action: string;
  payload?: string;
  img?: Blob;
  imgSrc?: string;
};

function getQueryParam(qp: URLSearchParams, key: string, fallback?: string) {
  const value = qp.get(key);
  if (!value) {
    console.warn('URL does not contain "' + key + '", using default value "' + fallback + '"');
    return fallback;
  }
  return value;
}

function parseQueryParams(qp: URLSearchParams, dft = defaultPlayRecord): PlayRecord {
  const date = getQueryParam(qp, QueryParam.Date, dft.date);
  const place = getQueryParam(qp, QueryParam.Place, 'DX');
  const track = getQueryParam(qp, QueryParam.Track, dft.track);
  const rawDifficulty = getQueryParam(qp, QueryParam.Difficulty);
  const songTitle = getQueryParam(qp, QueryParam.SongTitle, dft.songTitle);
  const achievement = getQueryParam(qp, QueryParam.Achievement, dft.achievement);
  const highScore = getQueryParam(qp, QueryParam.HighScore, dft.highScore);
  const combo = getQueryParam(qp, QueryParam.Combo);
  const noteDetails = getQueryParam(qp, QueryParam.NoteDetails, dft.noteDetails);
  const syncStatus = getQueryParam(qp, QueryParam.SyncStatus);
  // TODO: handling NaN for parseInt
  const parsedDifficulty = rawDifficulty != null ? parseInt(rawDifficulty, 10) : NaN;
  const difficulty = Number.isInteger(parsedDifficulty)
    ? getDifficultyName(parsedDifficulty as Difficulty) || undefined
    : undefined;
  const parsedDate = parseInt(date, 10);
  const validDate =
    Number.isFinite(parsedDate) && !isNaN(new Date(parsedDate).getTime())
      ? parsedDate
      : parseInt(dft.date, 10);
  const parsedAchievement = parseFloat(achievement);
  if (!Number.isFinite(parsedAchievement)) {
    throw new Error('Invalid achievement');
  }
  return {
    date: formatDate(new Date(validDate)),
    place,
    track,
    songTitle,
    difficulty,
    syncStatus,
    noteJudgements: parseJudgements(noteDetails),
    combo: combo && combo.replace('/', ' / '),
    highScore: highScore === '1',
    achievement: parsedAchievement,
  };
}

interface PlayRecord {
  songTitle: string;
  achievement: number;
  noteJudgements: Map<NoteType, NoteJudgementCounts>;
  difficulty: string | undefined;
  track: string;
  date: string;
  place: string;
  highScore: boolean;
  combo: string;
  syncStatus: string;
}

export const RootComponent = () => {
  const referrerRef = useRef<string | null>(getTrustedMaimaiNetOrigin(document.referrer));
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const [rankImg, setRankImg] = useState(new Map<string, string>());
  const [songImg, setSongImg] = useState<string>();
  const [apFcImg, setApFcImg] = useState<string>();
  const [syncImg, setSyncImg] = useState<string>();

  const {playRecord, showError} = useMemo<{playRecord: PlayRecord; showError: boolean}>(() => {
    const qp = new URLSearchParams(location.search);
    try {
      return {playRecord: parseQueryParams(qp), showError: false};
    } catch (e) {
      if (e instanceof Error) {
        console.error(e.message);
        console.error(e.stack);
      } else {
        console.error(e);
      }
      return {playRecord: parseQueryParams(new URLSearchParams()), showError: true};
    }
  }, [location.search]);

  useEffect(() => {
    return () => {
      objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrlsRef.current.clear();
    };
  }, []);

  useEffect(() => {
    document.title = playRecord.songTitle + ' - maimai classic score layout';
  }, [playRecord.songTitle]);

  const sendMessageToOpener = useCallback((data: MessageType) => {
    if (window.opener) {
      console.log('sending message to opener', data);
      postMessageToMaimaiOpener(window.opener, referrerRef.current, data);
    }
  }, []);

  const fetchRankImage = useCallback(
    (title: string) => {
      console.log('fetchRankImage ' + title);
      setRankImg(prev => new Map(prev).set(title, null));
      sendMessageToOpener({action: 'getRankImage', payload: title});
    },
    [sendMessageToOpener],
  );

  const handleWindowMessage = useCallback((evt: MessageEvent) => {
    if (!isMessageFromMaimaiOpener(evt)) {
      return;
    }
    referrerRef.current = evt.origin;
    switch (evt.data.action) {
      case 'songImage': {
        const safeSrc = sanitizeImageDataUrl(evt.data.imgSrc);
        if (safeSrc) {
          setSongImg(safeSrc);
        }
        break;
      }
      case 'apFcImage': {
        const url = createSafeImageObjectUrl(evt.data.img);
        if (url) {
          objectUrlsRef.current.add(url);
          setApFcImg((prev) => {
            if (prev) {
              URL.revokeObjectURL(prev);
              objectUrlsRef.current.delete(prev);
            }
            return url;
          });
        }
        break;
      }
      case 'syncImage': {
        const url = createSafeImageObjectUrl(evt.data.img);
        if (url) {
          objectUrlsRef.current.add(url);
          setSyncImg((prev) => {
            if (prev) {
              URL.revokeObjectURL(prev);
              objectUrlsRef.current.delete(prev);
            }
            return url;
          });
        }
        break;
      }
      case 'rankImage':
        if (typeof evt.data.title === 'string' && evt.data.title.length > 0) {
          const title = evt.data.title;
          const url = createSafeImageObjectUrl(evt.data.img);
          if (url) {
            objectUrlsRef.current.add(url);
            setRankImg((prev) => {
              const existingUrl = prev.get(title);
              if (existingUrl) {
                URL.revokeObjectURL(existingUrl);
                objectUrlsRef.current.delete(existingUrl);
              }
              const map = new Map(prev);
              map.set(title, url);
              return map;
            });
          }
        }
        break;
      default:
        console.log(evt.data);
        break;
    }
  }, []);

  useEffect(() => {
    window.addEventListener('message', handleWindowMessage);
    sendMessageToOpener({action: 'ready'});
    return () => {
      window.removeEventListener('message', handleWindowMessage);
    };
  }, [handleWindowMessage, sendMessageToOpener]);

  const {
    achievement,
    combo,
    date,
    place,
    difficulty,
    highScore,
    noteJudgements,
    songTitle,
    track,
    syncStatus,
  } = playRecord;

  return (
    <>
      <div className="widthLimit">
        <div className="container">
          <PageTitle />
          <SectionSep />
          {showError ? (
            <div className="error">Failed to parse input. Please contact the developer!</div>
          ) : (
            <ScorePage
              achievement={achievement}
              combo={combo}
              date={date}
              place={place}
              difficulty={difficulty}
              highScore={highScore}
              noteJudgements={noteJudgements}
              songTitle={songTitle}
              track={track}
              syncStatus={syncStatus}
              songImgSrc={songImg}
              apFcImg={apFcImg}
              rankImg={rankImg}
              syncImg={syncImg}
              fetchRankImage={fetchRankImage}
            />
          )}
          <SectionSep />
          <PageFooter />
        </div>
      </div>
      <CreditInfo />
    </>
  );
};

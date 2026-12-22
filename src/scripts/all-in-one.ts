import {isMaimaiNetOrigin} from '../common/game-region';
import {getInitialLanguage, Language} from '../common/lang';
import {removeScrollControl} from '../common/net-helpers';
import {PLAY_HISTORY_PATH} from '../common/play-history';
import {handleError} from '../common/util';

(function (d) {
  const LANG = getInitialLanguage();
  const UIString = {
    [Language.zh_TW]: {
      pleaseLogIn: '請登入 maimai DX NET',
    },
    [Language.en_US]: {
      pleaseLogIn: 'Please log in to maimai DX NET.',
    },
    [Language.ko_KR]: {
      pleaseLogIn: 'maimai DX NET에 로그인 해 주세요.',
    },
  }[LANG];

  if (!isMaimaiNetOrigin(d.location.origin)) {
    handleError(UIString.pleaseLogIn);
    return;
  }

  // Enable right click
  d.body.oncontextmenu = null;

  const loadScript = (name: string, loader: () => Promise<unknown>) => {
    loader().catch((err) => console.warn(`Failed to load ${name}`, err));
  };
  const path = d.location.pathname;
  if (path === PLAY_HISTORY_PATH) {
    loadScript('recent-play-downloader', () => import('./recent-play-downloader'));
  } else if (path.startsWith('/maimai-mobile/record/playlogDetail/')) {
    loadScript('score-converter', () => import('./score-converter'));
    loadScript('play-record-helper', () => import('./play-record-helper'));
  } else if (path.startsWith('/maimai-mobile/record/musicDetail/')) {
    removeScrollControl(d);
    loadScript('song-detail-helper', () => import('./song-detail-helper'));
  } else if (path.startsWith('/maimai-mobile/record/music')) {
    loadScript('score-sort', () => import('./score-sort'));
  } else if (path.startsWith('/maimai-mobile/friend/')) {
    loadScript('analyze-friend-rating-in-new-tab', () =>
      import('./analyze-friend-rating-in-new-tab'),
    );
    if (path.startsWith('/maimai-mobile/friend/friendDetail/')) {
      loadScript('score-download', () => import('./score-download'));
    }
    if (
      path.startsWith('/maimai-mobile/friend/friendGenreVs/battleStart/') ||
      path.startsWith('/maimai-mobile/friend/friendLevelVs/battleStart/')
    ) {
      loadScript('score-sort', () => import('./score-sort'));
    }
  } else if (
    path === '/maimai-mobile/home/' ||
    path === '/maimai-mobile/home/ratingTargetMusic/' ||
    path === '/maimai-mobile/playerData/'
  ) {
    removeScrollControl(d);
    loadScript('score-download', () => import('./score-download'));
    loadScript('analyze-rating-in-newtab', () => import('./analyze-rating-in-newtab'));
  } else if (
    path.startsWith('/maimai-mobile/photo/') ||
    path.startsWith('/maimai-mobile/playerData/photo/')
  ) {
    loadScript('album-download-helper', () => import('./album-download-helper'));
  }
})(document);

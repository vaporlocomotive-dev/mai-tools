/**
 * Use it on a play record page to
 * 1) analyze DX score ratio
 * 2) convert to FiNALE achievement scale
 * 3) analyze break note judgements
 */
import {getDifficultyForRecord} from '../common/difficulties';
import {calculateDetailedDxStar} from '../common/dx-star';
import {getSongName} from '../common/fetch-score-util';
import {isMaimaiNetOrigin} from '../common/game-region';
import {getInitialLanguage, Language} from '../common/lang';
import {getEpochTimeFromText, removeScrollControl} from '../common/net-helpers';
import {QueryParam} from '../common/query-params';
import {getScriptHost} from '../common/script-host';
import {isAllowedIncomingMessage} from '../common/security';

declare global {
  interface Window {
    scoreConverterMsgListener?: (evt: MessageEvent) => void;
  }
}

(function (d) {
  const UIString = {
    [Language.en_US]: {
      analyzeScore: 'Analyze Score ↗',
    },
    [Language.zh_TW]: {
      analyzeScore: '分析分數 ↗',
    },
    [Language.ko_KR]: {
      analyzeScore: '정확도 분석하기 ↗',
    },
  }[getInitialLanguage()];
  const BASE_NEWTAB_URL = getScriptHost('score-converter') + '/classic-layout/';
  const FINALE_RANK_IMG = new Map([
    ['S', '/maimai-mobile/maimai-img/icon_s.png'],
    ['S+', '/maimai-mobile/maimai-img/icon_s_plus.png'],
    ['SS', '/maimai-mobile/maimai-img/icon_ss.png'],
    ['SS+', '/maimai-mobile/maimai-img/icon_ss_plus.png'],
    ['SSS', '/maimai-mobile/maimai-img/icon_sss.png'],
    ['SSS+', '/maimai-mobile/maimai-img/icon_sss_plus.png'],
  ]);
  const DX_RANK_IMG = new Map([
    ['AAA', '/maimai-mobile/img/music_icon_aaa.png'],
    ['AA', '/maimai-mobile/img/music_icon_aa.png'],
    ['A', '/maimai-mobile/img/music_icon_a.png'],
    ['BBB', '/maimai-mobile/img/music_icon_bbb.png'],
    ['BB', '/maimai-mobile/img/music_icon_bb.png'],
    ['B', '/maimai-mobile/img/music_icon_b.png'],
    ['C', '/maimai-mobile/img/music_icon_c.png'],
    ['D', '/maimai-mobile/img/music_icon_d.png'],
  ]);
  const SAFE_IMAGE_MIME_TYPES = new Set([
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
  ]);
  const FINALE_APFC_IMG = new Map([
    ['fc', '/maimai-mobile/maimai-img/icon_fc_silver.png'],
    ['fcplus', '/maimai-mobile/maimai-img/icon_fc_gold.png'],
    ['ap', '/maimai-mobile/maimai-img/icon_ap.png'],
  ]);
  const DX_APFC_IMG = new Map([['applus', '/maimai-mobile/img/music_icon_app.png']]);
  const FINALE_SYNC_IMG = new Map([
    ['FS', '/maimai-mobile/maimai-img/icon_maxfever_silver.png'],
    ['FS+', '/maimai-mobile/maimai-img/icon_maxfever_gold.png'],
  ]);
  const DX_SYNC_IMG = new Map([
    ['FSD', '/maimai-mobile/img/music_icon_fsd.png'],
    ['FSD+', '/maimai-mobile/img/music_icon_fsdp.png'],
  ]);

  function fetchAndCacheImg(map: Map<string, Blob | string>, title: string) {
    let img = map.get(title);
    if (img instanceof Blob) {
      return Promise.resolve(img);
    } else if (img) {
      return fetch(img)
        .then((res) => {
          if (res.ok === false) {
            throw new Error(`Failed to load image ${title}: HTTP ${res.status}`);
          }
          return res.blob();
        })
        .then((b) => {
          const mime = (b.type || '').toLowerCase().split(';')[0].trim();
          if (mime && !SAFE_IMAGE_MIME_TYPES.has(mime)) {
            throw new Error(`Invalid image type for ${title}: ${mime}`);
          }
          map.set(title, b);
          return b;
        });
    }
  }

  function getAchv(e: HTMLElement) {
    const achvElem = e.querySelector('.playlog_achievement_txt') as HTMLElement | null;
    if (!achvElem) {
      return '';
    }
    const achv = achvElem.innerText;
    return achv.endsWith('%') ? achv.substring(0, achv.length - 1) : achv; // remove "%"
  }

  function getNoteDetails(e: HTMLElement) {
    const notesElem = e.querySelector('.playlog_notes_detail') as HTMLElement | null;
    if (!notesElem) {
      return '';
    }
    return notesElem.innerText
      .split('\n')
      .map((s) => s.trim())
      .map((s) => s.replace(/\t/g, '-'))
      .join('_')
      .replace(/^_+|_+$/g, ''); // remove first & last underscores
  }

  function getTrack(e: HTMLElement) {
    const trackElem = e.querySelector(
      '.playlog_top_container .sub_title .f_b'
    ) as HTMLElement | null;
    if (!trackElem) {
      return '';
    }
    return trackElem.innerText.replace(/\b0(\d)/, '$1');
  }

  function getPlayDate(e: HTMLElement) {
    const dtElem = e.querySelector(
      '.playlog_top_container .sub_title span:last-child'
    ) as HTMLElement | null;
    if (!dtElem) {
      return NaN;
    }
    return getEpochTimeFromText(dtElem.innerText);
  }

  function getIsHighScore(e: HTMLElement) {
    return e.querySelector('.playlog_achievement_newrecord') ? 1 : 0;
  }

  function getCombo(e: HTMLElement) {
    const comboElem = e.querySelector('.col2 .playlog_score_block .white') as HTMLElement | null;
    return comboElem ? comboElem.innerText : '';
    //return e.querySelector(".col2 .playlog_score_block .white").innerText.replace("/", " / ");
  }

  function getSongImage(e: HTMLElement): string | null {
    const img = e.querySelector('img.music_img') as HTMLImageElement | null;
    const width = img ? img.naturalWidth || img.width : 0;
    const height = img ? img.naturalHeight || img.height : 0;
    if (!img || width <= 0 || height <= 0) {
      return null;
    }
    const canvas = d.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) {
      return null;
    }
    try {
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL();
    } catch (err) {
      console.warn('Failed to capture song image', err);
      return null;
    }
  }

  function getRankTitle(e: HTMLElement) {
    const img = e.querySelector('.playlog_scorerank') as HTMLImageElement | null;
    if (!img || !img.src) {
      return '';
    }
    const src = img.src.replace(/\?ver=.*$/, '');
    const title = src.substring(src.lastIndexOf('/') + 1, src.lastIndexOf('.'));
    return title.toUpperCase().replace('PLUS', '+');
  }

  function getRankImage(title: string) {
    return (
      fetchAndCacheImg(FINALE_RANK_IMG, title) ||
      fetchAndCacheImg(DX_RANK_IMG, title) ||
      Promise.reject('invalid title "' + title + '"')
    );
  }

  function getApFcImage(e: HTMLElement) {
    const img = e.querySelector(
      '.playlog_result_innerblock > img:nth-child(2)'
    ) as HTMLImageElement | null;
    if (!img || !img.src) {
      return Promise.resolve(null);
    }
    const src = img.src.replace(/\?ver=.*$/, '');
    const title = src.substring(src.lastIndexOf('/') + 1, src.lastIndexOf('.'));
    if (title === 'fc_dummy') {
      return Promise.resolve(null);
    }
    return (
      fetchAndCacheImg(FINALE_APFC_IMG, title) ||
      fetchAndCacheImg(DX_APFC_IMG, title) ||
      Promise.reject('invalid title "' + title + '"')
    );
  }

  function getSyncResult(e: HTMLElement) {
    const img = e.querySelector(
      '.playlog_result_innerblock > img:nth-child(3)'
    ) as HTMLImageElement | null;
    if (!img || !img.src) {
      return null;
    }
    const src = img.src.replace(/\?ver=.*$/, '');
    const title = src.substring(src.lastIndexOf('/') + 1, src.lastIndexOf('.'));
    switch (title) {
      case 'fs':
        return 'FS';
      case 'fsplus':
        return 'FS+';
      case 'fsd':
      case 'fdx':
        return 'FSD';
      case 'fsdplus':
      case 'fdxplus':
        return 'FSD+';
    }
    return null;
  }

  function getSyncImage(syncResult: string) {
    if (syncResult) {
      return (
        fetchAndCacheImg(FINALE_SYNC_IMG, syncResult) ||
        fetchAndCacheImg(DX_SYNC_IMG, syncResult) ||
        Promise.reject('invalid title "' + syncResult + '"')
      );
    }
    return Promise.resolve(null);
  }

  function addAnalyzeLink(link: string) {
    let ratingBlock = d.querySelector('.playlog_rating_detail_block');
    if (!ratingBlock) {
      return;
    }
    const existingLink = d.getElementById('openClassicLayout');
    if (existingLink) {
      existingLink.remove();
    }
    const linkElem = d.createElement('a');
    linkElem.id = 'openClassicLayout';
    linkElem.target = 'classic_layout';
    linkElem.className = 'blue d_ib f_12 m_10';
    linkElem.href = link;
    linkElem.append(UIString.analyzeScore);
    ratingBlock.append(linkElem);
  }

  function addScoreConverterLink() {
    removeScrollControl(d);
    const playDate = getPlayDate(d.body);
    const diff = getDifficultyForRecord(d.body);
    const queryParams = new URLSearchParams({
      [QueryParam.Date]: Number.isFinite(playDate) ? playDate.toString() : '',
      [QueryParam.Track]: getTrack(d.body),
      [QueryParam.SongTitle]: getSongName(d.body),
      [QueryParam.Difficulty]: diff != null ? diff.toString() : '',
      [QueryParam.Achievement]: getAchv(d.body),
      [QueryParam.HighScore]: getIsHighScore(d.body).toString(),
      [QueryParam.NoteDetails]: getNoteDetails(d.body),
      [QueryParam.Combo]: getCombo(d.body),
    });
    const syncStatus = getSyncResult(d.body);
    if (syncStatus) {
      queryParams.set(QueryParam.SyncStatus, syncStatus);
    }
    const place = d.getElementById('placeName');
    if (place) {
      queryParams.set(QueryParam.Place, place.innerText);
    }
    const url = BASE_NEWTAB_URL + '?' + queryParams.toString();
    addAnalyzeLink(url);
    if (window.scoreConverterMsgListener) {
      window.removeEventListener('message', window.scoreConverterMsgListener);
    }
    window.scoreConverterMsgListener = (evt: MessageEvent) => {
      if (!isAllowedIncomingMessage(evt)) {
        return;
      }
      const data = evt.data;
      const source = evt.source as WindowProxy;
      let rankTitle = '';
      switch (data.action) {
        case 'ready': {
          const imgSrc = getSongImage(d.body);
          if (imgSrc) {
            source.postMessage({action: 'songImage', imgSrc}, evt.origin);
          }
          getApFcImage(d.body)
            .then((img) => {
              if (img) {
                source.postMessage({action: 'apFcImage', img}, evt.origin);
              }
            })
            .catch((err) => console.warn(err));
          getSyncImage(getSyncResult(d.body))
            .then((img: Blob | null) => {
              if (img) {
                source.postMessage({action: 'syncImage', img}, evt.origin);
              }
            })
            .catch((err) => console.warn(err));
          rankTitle = getRankTitle(d.body);
          if (rankTitle) {
            getRankImage(rankTitle)
              .then((img) => {
                source.postMessage({action: 'rankImage', title: rankTitle, img}, evt.origin);
              })
              .catch((err) => console.warn(err));
          }
          break;
        }
        case 'getRankImage':
          if (typeof data.payload === 'string') {
            rankTitle = data.payload;
            getRankImage(rankTitle)
              .then((img) => {
                source.postMessage({action: 'rankImage', title: rankTitle, img}, evt.origin);
              })
              .catch((err) => console.warn(err));
          }
          break;
      }
    };
    window.addEventListener('message', window.scoreConverterMsgListener);
  }

  if (
    isMaimaiNetOrigin(d.location.origin) &&
    d.location.pathname.includes('/maimai-mobile/record/playlogDetail/')
  ) {
    addScoreConverterLink();
    calculateDetailedDxStar(d.body);
  }
})(document);

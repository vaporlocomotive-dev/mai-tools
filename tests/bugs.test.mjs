import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

import {
  createMockDocument,
  createMockStorage,
  loadModule,
  MockElement,
  MockImageElement,
  MockText,
  withDomGlobals,
} from './helpers/dom-env.mjs';

test('Bug 1: getScriptHost falls back to hosted URL for browser extension, non-/scripts, and untrusted URLs', () => {
  const {getScriptHost, FALLBACK_MAI_TOOLS_BASE_URL} = loadModule('common/script-host.js');

  for (const untrustedOrInvalidUrl of [
    'chrome-extension://abcdefghijklmnop/all-in-one.js',
    'moz-extension://12345678-1234-1234-1234-123456789abc/all-in-one.js',
    'https://cdn.example.com/all-in-one.js',
    'https://vaporlocomotive-dev.github.io/mai-tools/all-in-one.js',
    'http://localhost:8080/scripts/all-in-one.js?t=12345',
  ]) {
    const script = new MockElement('script', {src: untrustedOrInvalidUrl});
    withDomGlobals({document: createMockDocument([script])}, () => {
      assert.equal(
        getScriptHost('analyze-rating-in-newtab'),
        FALLBACK_MAI_TOOLS_BASE_URL,
        `Expected fallback base URL for ${untrustedOrInvalidUrl}`,
      );
    });
  }

  const hostedScript = new MockElement('script', {
    src: 'https://vaporlocomotive-dev.github.io/mai-tools/scripts/all-in-one.js?t=12345',
  });
  withDomGlobals({document: createMockDocument([hostedScript])}, () => {
    assert.equal(
      getScriptHost('analyze-rating-in-newtab'),
      'https://vaporlocomotive-dev.github.io/mai-tools',
    );
  });

  const devScript = new MockElement('script', {
    src: 'http://localhost:8080/scripts/all-in-one.js?t=12345',
  });
  const origNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';
  try {
    withDomGlobals({document: createMockDocument([devScript])}, () => {
      assert.equal(getScriptHost('analyze-rating-in-newtab'), 'http://localhost:8080');
    });
  } finally {
    if (origNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = origNodeEnv;
    }
  }
});

test('Bug 2: getVersionName and ChartRecordDataRow handle unknown version (-1) without crashing', () => {
  const {ChartRecordDataRow} = loadModule('rating-calculator/components/ChartRecordDataRow.js');
  const {getVersionName} = loadModule('common/game-version.js');

  assert.equal(getVersionName(-1), '');
  assert.doesNotThrow(() => {
    const html = renderToStaticMarkup(
      React.createElement(ChartRecordDataRow, {
        index: 1,
        columns: ['no', 'songTitle', 'version', 'chartType', 'level', 'achievement', 'rating'],
        record: {
          songName: 'Brand New Song',
          genre: '',
          chartType: 1,
          difficulty: 3,
          level: -13.6,
          achievement: 100.5,
          fcap: null,
          version: -1,
          rankTitle: 'SSS+',
          rating: 306,
        },
      }),
    );
    assert.ok(html.includes('Brand New Song'));
  });
});

test('Bug 3a: CandidatesChartRecords respects persisted includeAllPerfect="false"', () => {
  const storage = createMockStorage({includeAllPerfect: 'false'});
  withDomGlobals({localStorage: storage}, () => {
    const {CandidateChartRecords} = loadModule(
      'rating-calculator/components/CandidatesChartRecords.js',
    );
    const {SongDatabase} = loadModule('common/song-props.js');
    const {LangContext} = loadModule('common/lang-react.js');

    const db = new SongDatabase(25, 'jp', false);
    const html = renderToStaticMarkup(
      React.createElement(
        LangContext.Provider,
        {value: 'en-US'},
        React.createElement(CandidateChartRecords, {
          songDatabase: db,
          isCurrentVersion: true,
          ratingData: {
            date: new Date(),
            newChartRecords: [
              {
                songName: 'Song A',
                genre: '',
                chartType: 1,
                difficulty: 3,
                level: 13.5,
                achievement: 100.6,
                fcap: null,
                version: 25,
                rankTitle: 'SSS+',
                rating: 303,
              },
            ],
            newChartsRating: 303,
            newTopChartsCount: 1,
            oldChartRecords: [],
            oldChartsRating: 0,
            oldTopChartsCount: 0,
          },
        }),
      ),
    );
    assert.ok(
      !/<input[^>]*type="checkbox"[^>]*checked/.test(html),
      `Checkbox was unexpectedly checked when localStorage has "false": ${html}`,
    );
  });
});

test('Bug 3b: CandidatesChartRecords getMinorLevels includes upper bound without float drift', () => {
  withDomGlobals({}, () => {
    const {getMinorLevels} = loadModule('rating-calculator/components/CandidatesChartRecords.js');
    assert.deepEqual(
      getMinorLevels({title: '1', minLv: 1.0, maxLv: 1.5}).map((v) => v.toFixed(1)),
      ['1.0', '1.1', '1.2', '1.3', '1.4', '1.5'],
    );
    assert.deepEqual(
      getMinorLevels({title: '1+', minLv: 1.6, maxLv: 1.9}).map((v) => v.toFixed(1)),
      ['1.6', '1.7', '1.8', '1.9'],
    );
    assert.deepEqual(
      getMinorLevels({title: '13+', minLv: 13.6, maxLv: 13.9}).map((v) => v.toFixed(1)),
      ['13.6', '13.7', '13.8', '13.9'],
    );
  });
});

test('Bug 7: SongDatabase.clone isolates lvOverrides so removing an override restores original constant', () => {
  const {SongDatabase} = loadModule('common/song-props.js');
  const baseDb = new SongDatabase(25, 'jp', false);
  baseDb.insertOrUpdateSong({
    name: 'Test Song',
    genre: 'maimai',
    dx: 1,
    debut: 25,
    lv: [4, 7, 10.5, 13.4],
  });

  const overriddenDb = baseDb.clone();
  overriddenDb.updateSong({name: 'Test Song', dx: 1, lv: [NaN, NaN, NaN, 14.0, NaN]});
  assert.equal(overriddenDb.getSongProperties('Test Song', 'maimai', 1).lv[3], 14.0);
  assert.equal(baseDb.getSongProperties('Test Song', 'maimai', 1).lv[3], 13.4);
});

test('Bug 4a: analyze-rating-in-newtab preserves song-list fcap/sync/level over recent play new-record', async () => {
  const makePlaylogRow = ({songName, diff, achv, fcapImg, syncImg, isNewRecord}) => {
    const titleBlock = new MockElement('div', {className: 'm_5 p_5 f_13'}, [
      new MockText(songName),
    ]);
    const diffBody = new MockElement('div', {className: `playlog_${diff}_container`}, [
      titleBlock,
      new MockElement('div', {className: 'playlog_achievement_txt'}, [new MockText(achv)]),
      ...(isNewRecord
        ? [
            new MockElement('div', {className: 'playlog_achievement_label_block'}),
            new MockImageElement({className: 'playlog_achievement_newrecord'}),
          ]
        : []),
      new MockImageElement({
        className: 'playlog_music_kind_icon',
        src: 'https://maimaidx.jp/maimai-mobile/img/music_standard.png',
      }),
      new MockImageElement({className: 'music_img', src: 'https://maimaidx.jp/img/song.png'}),
      new MockElement('div', {className: 'playlog_result_innerblock'}, [
        new MockImageElement({src: `https://maimaidx.jp/maimai-mobile/img/playlog/${fcapImg}.png`}),
        new MockImageElement({src: `https://maimaidx.jp/maimai-mobile/img/playlog/${syncImg}.png`}),
      ]),
    ]);
    return new MockElement('div', {className: 'p_10 t_l f_0 v_b'}, [
      new MockElement('div', {className: 'playlog_top_container'}),
      diffBody,
    ]);
  };

  const makeScoreListRow = ({songName, lv, achv, fcapIcon, syncIcon, chartType}) => {
    const inner = new MockElement('div', {}, [
      new MockElement('div', {className: 'music_lv_block'}, [new MockText(lv)]),
      new MockElement('div', {className: 'music_name_block'}, [new MockText(songName)]),
      new MockElement('div', {className: 'music_score_block'}, [new MockText(achv)]),
      new MockElement('div', {className: 'music_score_block'}, [new MockText('2,100 / 2,200')]),
      new MockImageElement({
        className: 'music_kind_icon',
        src: `https://maimaidx.jp/maimai-mobile/img/music_${chartType}.png`,
      }),
      new MockImageElement({
        className: 'f_r',
        src: `https://maimaidx.jp/maimai-mobile/img/music_icon_${syncIcon}.png`,
      }),
      new MockImageElement({
        className: 'f_r',
        src: `https://maimaidx.jp/maimai-mobile/img/music_icon_${fcapIcon}.png`,
      }),
      new MockImageElement({
        className: 'f_r',
        src: 'https://maimaidx.jp/maimai-mobile/img/music_icon_sssp.png',
      }),
    ]);
    return new MockElement('div', {className: 'w_450 m_15 p_r f_0'}, [inner]);
  };

  const playHistoryDoc = createMockDocument([
    new MockElement('div', {className: 'main_wrapper'}, [
      makePlaylogRow({
        songName: 'VERTeX',
        diff: 'master',
        achv: '100.2000%',
        fcapImg: 'fc_dummy',
        syncImg: 'fs_dummy',
        isNewRecord: true,
      }),
      makePlaylogRow({
        songName: 'Locked Song',
        diff: 'master',
        achv: '99.5000%',
        fcapImg: 'fc',
        syncImg: 'fs_dummy',
        isNewRecord: true,
      }),
    ]),
  ]);

  const masterScoreDoc = createMockDocument([
    new MockElement('div', {className: 'main_wrapper t_c'}, [
      new MockElement('div', {className: 'screw_block m_15'}, [new MockText('maimai')]),
      makeScoreListRow({
        songName: 'VERTeX',
        lv: '13+',
        achv: '100.2000%',
        fcapIcon: 'fc',
        syncIcon: 'fdx',
        chartType: 'standard',
      }),
    ]),
  ]);
  const emptyDoc = createMockDocument([new MockElement('div', {className: 'main_wrapper t_c'})]);

  const homeDoc = createMockDocument(
    [
      new MockElement('div', {className: 'basic_block p_10 f_0'}, [
        new MockElement('div', {}, [
          new MockElement('div', {className: 'name_block'}, [new MockText('Player1')]),
        ]),
      ]),
      new MockElement('div', {className: 'comment_block f_l f_12'}),
    ],
    {origin: 'https://maimaidx.jp', pathname: '/maimai-mobile/home/'},
  );

  const storage = createMockStorage({
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
  });

  const listeners = [];
  const win = {
    location: homeDoc.location,
    localStorage: storage,
    origin: homeDoc.location.origin,
    addEventListener(type, fn) {
      if (type === 'message') listeners.push(fn);
    },
    removeEventListener(type, fn) {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    },
  };

  const pageByUrl = new Map([
    ['/maimai-mobile/record/', playHistoryDoc],
    ['/maimai-mobile/record/musicGenre/search/?genre=99&diff=3', masterScoreDoc],
    ['/maimai-mobile/home/ratingTargetMusic/', emptyDoc],
  ]);

  await withDomGlobals(
    {
      document: homeDoc,
      window: win,
      localStorage: storage,
      fetch: async (url) => ({ok: true, text: async () => url}),
      DOMParser: class {
        parseFromString(url) {
          return pageByUrl.get(url) || emptyDoc;
        }
      },
    },
    async () => {
      loadModule('scripts/analyze-rating-in-newtab.js', {fresh: true});
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(listeners.length, 1);

      const scores = await new Promise((resolve) => {
        const source = {
          postMessage(msg) {
            if (msg.action === 'setPlayerScore') resolve(msg.payload);
          },
        };
        listeners[0]({
          origin: 'https://vaporlocomotive-dev.github.io',
          source,
          data: {action: 'fetchScoresFull', payload: 'en-US'},
        });
      });

      const vertex = scores.find((s) => s.songName === 'VERTeX');
      const locked = scores.find((s) => s.songName === 'Locked Song');

      assert.ok(vertex, 'VERTeX must be present');
      assert.equal(vertex.fcap, 'FC', 'Authoritative FC status from song list must be preserved');
      assert.equal(vertex.sync, 'FSD', 'Authoritative FSD status from song list must be preserved');
      assert.equal(vertex.level, -13.6, 'Official level fallback from song list must be preserved');
      assert.ok(locked, 'Locked song from recent plays must still be included');
      assert.equal(locked.fcap, 'FC');
    },
  );
});

test('Bug 4b: play-history normalizes song names and parses fdx/fdxplus sync icons', () => {
  const {getPlayRecordFromRow} = loadModule('common/play-history.js');
  const {SongDatabase} = loadModule('common/song-props.js');

  const row = new MockElement('div', {className: 'p_10 t_l f_0 v_b'}, [
    new MockElement('div', {className: 'playlog_top_container'}, [
      new MockElement('div', {className: 'sub_title'}, [
        new MockElement('span', {}, [new MockText('TRACK 01')]),
        new MockElement('span', {}, [new MockText('2026/04/19 12:00')]),
      ]),
    ]),
    new MockElement('div', {className: 'playlog_master_container'}, [
      new MockElement('div', {className: 'm_5 p_5 f_13'}, [
        new MockText('D✪N’T  ST✪P  R✪CKIN’'),
      ]),
      new MockElement('div', {className: 'playlog_achievement_txt'}, [new MockText('100.5000%')]),
      new MockImageElement({
        className: 'playlog_music_kind_icon',
        src: 'https://maimaidx.jp/maimai-mobile/img/music_standard.png',
      }),
      new MockImageElement({className: 'music_img', src: 'https://maimaidx.jp/img/song.png'}),
      new MockImageElement({
        className: 'playlog_scorerank',
        src: 'https://maimaidx.jp/maimai-mobile/img/playlog/sssplus.png?ver=1.40',
      }),
      new MockElement('div', {className: 'playlog_result_innerblock'}, [
        new MockImageElement({
          src: 'https://maimaidx.jp/maimai-mobile/img/playlog/ap.png?ver=1.40',
        }),
        new MockImageElement({
          src: 'https://maimaidx.jp/maimai-mobile/img/playlog/fdxplus.png?ver=1.40',
        }),
      ]),
    ]),
  ]);

  withDomGlobals({}, () => {
    const db = new SongDatabase(25, 'jp', false);
    const rec = getPlayRecordFromRow(row, db);
    assert.equal(rec.songName, 'D✪N’T ST✪P R✪CKIN’');
    assert.ok(rec.marks.includes('FSD+'), `Expected FSD+ in marks, got "${rec.marks}"`);
  });
});

test('Bug 5a: fetchRegionOverrides returns [] (not [undefined, undefined]) on missing data', async () => {
  const {MaiToolsApi} = loadModule('common/infra/mai-tools-api.js');
  const {SongDatabaseFactory} = loadModule('common/infra/song-database-factory.js');

  await withDomGlobals(
    {
      fetch: async () => ({ok: false, text: async () => ''}),
    },
    async () => {
      const api = new MaiToolsApi('https://vaporlocomotive-dev.github.io/mai-tools');
      const overrides = await api.fetchRegionOverrides('jp');
      assert.deepEqual(overrides, []);

      const fakeMagic = {
        loadMagic: async () => [
          {name: 'Test', genre: 'maimai', dx: 1, debut: 25, lv: [3, 6, 10, 13.5]},
        ],
      };
      const factory = new SongDatabaseFactory(api, fakeMagic);
      const db = await factory.create(25, 'jp');
      assert.ok(db.getSongProperties('Test', 'maimai', 1));
    },
  );
});

test('Bug 5b: SongDatabase.updateSong preserves ico/genre, extends Re:MASTER lv, and handles Link without genre', () => {
  const {SongDatabase} = loadModule('common/song-props.js');
  const db = new SongDatabase(25, 'jp', false);

  db.insertOrUpdateSong({
    name: 'ジングルベル',
    genre: 'maimai',
    dx: 0,
    debut: 1,
    ico: 'abc123ico',
    lv: [4, 7, 10.5, 13.4],
  });

  db.updateSong({name: 'ジングルベル', dx: 0, debut: 0, ico: undefined});
  const jingle = db.getSongProperties('ジングルベル', 'maimai', 0);
  assert.equal(jingle.ico, 'abc123ico', 'updateSong must not overwrite existing ico with undefined');
  assert.equal(jingle.debut, 0);

  db.updateSong({name: 'ジングルベル', dx: 0, lv: [NaN, NaN, NaN, NaN, 14.2]});
  assert.deepEqual(
    db.getSongProperties('ジングルベル', 'maimai', 0).lv,
    [4, 7, 10.5, 13.4, 14.2],
    'updateSong must add Re:MASTER level when existing.lv only has 4 entries',
  );

  // Non-Re:MASTER override must not append undefined/0 to a 4-level song
  db.insertOrUpdateSong({
    name: 'FourDiffSong',
    genre: 'maimai',
    dx: 1,
    debut: 25,
    lv: [3, 6, 10, 13.0],
  });
  db.updateSong({name: 'FourDiffSong', dx: 1, lv: [NaN, NaN, NaN, 13.5, NaN]});
  assert.deepEqual(db.getSongProperties('FourDiffSong', 'maimai', 1).lv, [3, 6, 10, 13.5]);

  assert.doesNotThrow(() => {
    db.updateSong({name: 'Link', dx: 0, lv: [NaN, NaN, NaN, 12.5, NaN]});
  });
});

test('Bug 6a: calculateRatingRange and getNotPlayedCharts handle negative estimated levels', () => {
  const {calculateRatingRange} = loadModule('common/rating-functions.js');
  const {RANK_SSS_PLUS} = loadModule('common/rank-functions.js');
  const {getNotPlayedCharts} = loadModule('rating-calculator/candidate-songs.js');

  const [minRt] = calculateRatingRange(-13.6, RANK_SSS_PLUS);
  assert.ok(minRt > 0, `Expected positive rating for -13.6, got ${minRt}`);

  const notPlayed = getNotPlayedCharts(
    false,
    [{name: 'Link', genre: 'niconico', dx: 0, debut: 25, lv: [-4, -7, -11, -13.8]}],
    [],
    280,
    10,
  );
  assert.ok(notPlayed.length > 0, 'Unplayed chart with estimated level (-13.8) must be included');
  assert.equal(notPlayed[0].genre, 'niconico');
});

test('Bug 6b: analyzePlayerRating ignores 0-placeholder lv and does not mutate input records', () => {
  const {analyzePlayerRating} = loadModule('rating-calculator/rating-analyzer.js');
  const {SongDatabase} = loadModule('common/song-props.js');

  const db = new SongDatabase(25, 'jp', false);
  db.insertOrUpdateSong({
    name: 'Λzure Vixen',
    genre: 'maimai',
    dx: 1,
    debut: 21,
    lv: [-6, 8.0, 13.2, 14.7, 0],
  });
  const inputRecord = {
    songName: 'Λzure Vixen',
    genre: 'maimai',
    chartType: 1,
    difficulty: 4,
    level: -14.6,
    achievement: 100.5,
    fcap: null,
  };
  const analyzed = analyzePlayerRating(db, new Date(), 'P', [inputRecord], 'jp', 25, false);
  assert.equal(inputRecord.level, -14.6, 'analyzePlayerRating must not mutate input record');
  assert.ok(
    analyzed.oldChartRecords[0].rating > 300,
    `Expected fallback rating > 300 when songProps.lv[4] is 0, got ${analyzed.oldChartRecords[0].rating}`,
  );
});

test('Bug 6c: compareSongsByLevel and LevelRankDistribution handle negative estimated levels', () => {
  const {compareSongsByLevel} = loadModule('rating-calculator/record-comparator.js');
  const {LevelRankDistribution} = loadModule(
    'rating-calculator/components/LevelRankDistribution.js',
  );

  assert.ok(compareSongsByLevel({level: 7.0}, {level: -13.6}) < 0);

  const html = renderToStaticMarkup(
    React.createElement(LevelRankDistribution, {
      gameVer: 25,
      topChartsCount: 1,
      chartRecords: [
        {
          songName: 'Unknown New',
          genre: '',
          chartType: 1,
          difficulty: 3,
          level: -13.6,
          achievement: 100.5,
          fcap: null,
        },
      ],
    }),
  );
  assert.ok(html.includes('13+'), `Expected "13+" in LevelRankDistribution, got: ${html}`);
  assert.ok(!html.includes('-14'), `Unexpected "-14" in LevelRankDistribution: ${html}`);
});

test('Bug 8a: classic-layout parseJudgements parses 4-line standard chart judgements', () => {
  const {parseJudgements} = loadModule('classic-layout/parser.js');
  const parsed4 = parseJudgements('100-0-0-0\n10-0-0-0\n5-0-0-0\n2-0-0-0');
  assert.equal(parsed4.get('tap').perfect, 100);
  assert.equal(parsed4.get('hold').perfect, 10);
  assert.equal(parsed4.get('slide').perfect, 5);
  assert.equal(parsed4.get('break').perfect, 2);
  assert.equal(parsed4.has('touch'), false);
});

test('Bug 8b: classic-layout calculateScoreInfo handles 0-break charts without NaN/Infinity', () => {
  const {calculateScoreInfo} = loadModule('classic-layout/scoreCalc.js');
  const zeroBreakJudgements = new Map([
    ['tap', {cp: 100, perfect: 0, great: 0, good: 0, miss: 0}],
    ['hold', {cp: 0, perfect: 0, great: 0, good: 0, miss: 0}],
    ['slide', {cp: 0, perfect: 0, great: 0, good: 0, miss: 0}],
    ['break', {cp: 0, perfect: 0, great: 0, good: 0, miss: 0}],
  ]);
  const info = calculateScoreInfo(zeroBreakJudgements, 100.0);
  assert.equal(Number.isNaN(info.achvLossDetail.dx.get('total').total), false);
  assert.equal(Number.isFinite(info.pctPerNoteType.get('breakDx')), true);
});

test('Bug 8c: classic-layout ScorePage displays AP+ and SSS+ (FiNALE mode) for 101.0000% score', () => {
  const {ScorePage} = loadModule('classic-layout/components/ScorePage.js');
  const apPlusJudgements = new Map([
    ['tap', {cp: 100, perfect: 0, great: 0, good: 0, miss: 0}],
    ['hold', {cp: 10, perfect: 0, great: 0, good: 0, miss: 0}],
    ['slide', {cp: 10, perfect: 0, great: 0, good: 0, miss: 0}],
    ['break', {cp: 5, perfect: 0, great: 0, good: 0, miss: 0}],
  ]);
  const doc = createMockDocument([], {search: '?gameVersion=10'});
  withDomGlobals({document: doc}, () => {
    const html = renderToStaticMarkup(
      React.createElement(ScorePage, {
        songTitle: 'Test Song',
        achievement: 101.0,
        noteJudgements: apPlusJudgements,
        difficulty: 'MASTER',
        track: 'TRACK 1',
        date: '2026-04-19 12:00',
        place: 'DX',
        rankImg: new Map(),
        fetchRankImage: () => {},
      }),
    );
    assert.ok(html.includes('>AP+<'), `Expected AP+ in ScorePage, got: ${html}`);
    assert.ok(html.includes('>SSS+<'), `Expected SSS+ in ScorePage FiNALE mode, got: ${html}`);
  });
});

test('Bug 9: dx-achievement finaleBacktracing finds solutions when >50% of Perfect breaks are 2500', () => {
  const {calculateDxAchvFromFinaleResult} = loadModule('dx-achievement/finaleBacktracing.js');

  const single2500 = calculateDxAchvFromFinaleResult(100.0, 52500, 2500, [1, 0, 0, 0]);
  assert.equal(single2500.size, 1, 'Expected valid distribution for 1x 2500 break');
  assert.ok(single2500.has('100.5000'), `Expected 100.5000%, got ${[...single2500.keys()]}`);

  const lowPerfects = calculateDxAchvFromFinaleResult(100.08, 60050, 10050, [4, 0, 0, 0]);
  assert.equal(lowPerfects.size, 1, 'Expected valid distribution for 0-1-3 perfect breaks');

  const example = calculateDxAchvFromFinaleResult(99.96, 380850, 64050, [24, 1, 0, 0]);
  assert.ok(example.size > 0);
});

test('Bug 10: album-download-helper sanitizes illegal filename characters', async () => {
  const blockInfo = new MockElement('div', {className: 'block_info'}, [
    new MockText('2026/04/19 12:00'),
  ]);
  const blackBlock = new MockElement('div', {className: 'black_block'}, [
    new MockText('City Escape: Act1 / Test?'),
  ]);
  const photoImg = new MockImageElement({
    className: 'w_430',
    src: 'https://maimaidx.jp/photo.jpg',
  });
  const row = new MockElement('div', {className: 'music_master_score_back'}, [
    blockInfo,
    blackBlock,
    photoImg,
  ]);
  const doc = createMockDocument([row]);
  const fakeURL = Object.assign(URL, {createObjectURL: () => 'blob:fake'});

  await withDomGlobals(
    {
      document: doc,
      fetch: async () => ({ok: true, blob: async () => new Blob(['img'], {type: 'image/jpeg'})}),
      URL: fakeURL,
    },
    async () => {
      loadModule('scripts/album-download-helper.js', {fresh: true});
      await new Promise((r) => setTimeout(r, 20));
      const link = blackBlock.getElementsByTagName('a')[0];
      assert.ok(link, 'Download link must be created');
      assert.ok(
        !/[<>:"/\\|?*]/.test(link.download),
        `Filename still contains illegal characters: "${link.download}"`,
      );
    },
  );
});

test('Bug 11: compareLevels satisfies reflexivity and getOfficialLevel avoids float precision bugs', () => {
  const {compareLevels, getOfficialLevel} = loadModule('common/level-helper.js');

  assert.equal(compareLevels(-13, -13), 0);
  assert.equal(compareLevels(-13, 13), -1);
  assert.equal(compareLevels(13, -13), 1);
  assert.equal(compareLevels(13, 13), 0);

  assert.equal(getOfficialLevel(21, 1.6), '1');
  assert.equal(getOfficialLevel(21, 2.6), '2');
  assert.equal(getOfficialLevel(21, 3.6), '3');
  assert.equal(getOfficialLevel(21, 13.6), '13');
  assert.equal(getOfficialLevel(21, 13.7), '13+');
  assert.equal(getOfficialLevel(22, 13.5), '13');
  assert.equal(getOfficialLevel(22, 13.6), '13+');
});

test('Bug 12a: getSongName survives addLvToSongTitle and normalizes song name', () => {
  const {getSongName} = loadModule('common/fetch-score-util.js');
  const {addLvToSongTitle} = loadModule('common/net-helpers.js');

  const songTitleDiv = new MockElement('div', {className: 'basic_block break'}, [
    new MockImageElement({src: 'clear.png'}),
    new MockText('D✪N’T  ST✪P  R✪CKIN’'),
  ]);
  const playRow = new MockElement('div', {}, [songTitleDiv]);
  withDomGlobals({document: createMockDocument([playRow])}, () => {
    addLvToSongTitle(playRow, 3, '13.5');
    assert.equal(getSongName(playRow), 'D✪N’T ST✪P R✪CKIN’');
  });
});

test('Bug 12b: getDifficultyForRecord and score-converter strip ?ver= and parse fdx/fdxplus', () => {
  const {getDifficultyForRecord} = loadModule('common/difficulties.js');

  const diffRow = new MockElement('div', {}, [
    new MockElement('div', {className: 'playlog_top_container'}, [
      new MockImageElement({
        className: 'playlog_diff',
        src: 'https://maimaidx.jp/maimai-mobile/img/diff_master.png?ver=1.40',
      }),
    ]),
  ]);
  assert.equal(getDifficultyForRecord(diffRow), 3);

  const playlogDetailBody = [
    new MockElement('div', {className: 'playlog_top_container'}, [
      new MockElement('div', {className: 'sub_title'}, [
        new MockElement('span', {className: 'f_b'}, [new MockText('TRACK 01')]),
        new MockElement('span', {}, [new MockText('2026/04/19 12:00')]),
      ]),
      new MockImageElement({
        className: 'playlog_diff',
        src: 'https://maimaidx.jp/maimai-mobile/img/diff_master.png?ver=1.40',
      }),
    ]),
    new MockElement('div', {className: 'basic_block break'}, [new MockText('Test Song')]),
    new MockElement('div', {className: 'playlog_achievement_txt'}, [new MockText('100.5000%')]),
    new MockElement('div', {className: 'playlog_notes_detail'}, [
      new MockText('100\t0\t0\t0\n10\t0\t0\t0\n5\t0\t0\t0\n\n2\t0\t0\t0'),
    ]),
    new MockElement('div', {className: 'col2'}, [
      new MockElement('div', {className: 'playlog_score_block'}, [
        new MockElement('div', {className: 'white'}, [new MockText('117/117')]),
      ]),
    ]),
    new MockElement('div', {className: 'playlog_result_innerblock'}, [
      new MockElement('div', {className: 'playlog_score_block'}),
      new MockImageElement({
        src: 'https://maimaidx.jp/maimai-mobile/img/playlog/ap.png?ver=1.40',
      }),
      new MockImageElement({
        src: 'https://maimaidx.jp/maimai-mobile/img/playlog/fdxplus.png?ver=1.40',
      }),
    ]),
    new MockElement('div', {className: 'playlog_rating_detail_block'}),
  ];
  const detailDoc = createMockDocument(playlogDetailBody, {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/record/playlogDetail/',
  });
  withDomGlobals({document: detailDoc}, () => {
    loadModule('scripts/score-converter.js', {fresh: true});
    const link = detailDoc.getElementById('openClassicLayout');
    assert.ok(link);
    const parsedUrl = new URL(link.href);
    assert.equal(parsedUrl.searchParams.get('sc'), 'FSD+');
    assert.equal(parsedUrl.searchParams.get('df'), '3');
  });
});

test('Bug 12c: fetchGameVersion does not infinitely recurse when musicVersion page lacks version select', async () => {
  const {fetchGameVersion} = loadModule('common/net-helpers.js');

  let fetchCount = 0;
  const emptyDoc = createMockDocument();
  await withDomGlobals(
    {
      document: emptyDoc,
      fetch: async () => {
        fetchCount += 1;
        if (fetchCount > 3) {
          throw new Error('Infinite recursion detected in fetchGameVersion');
        }
        return {ok: true, text: async () => '<html></html>'};
      },
      DOMParser: class {
        parseFromString() {
          return emptyDoc;
        }
      },
    },
    async () => {
      const ver = await fetchGameVersion(emptyDoc.body);
      assert.equal(fetchCount, 1);
      assert.ok(typeof ver === 'number' && !Number.isNaN(ver));
    },
  );
});

test('Bug 13: score-download resets cache on fetch error so retry works and tolerates null dxscore', async () => {
  const seeThrough = new MockElement('div', {className: 'see_through_block'});
  const doc = createMockDocument([seeThrough], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/home/',
  });
  const storage = createMockStorage({
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
  });

  let shouldFailScoreFetch = true;
  const fakeFetch = async (url) => {
    if (String(url).includes('/maimai-mobile/record/musicGenre/')) {
      if (shouldFailScoreFetch) {
        throw new Error('Network error');
      }
      return {ok: true, text: async () => url};
    }
    if (String(url).includes('/data/song-info/')) {
      return {ok: true, text: async () => '{"standard":{},"dx":{}}'};
    }
    return {ok: true, text: async () => '{}', json: async () => []};
  };

  // Note: only 1 .music_score_block (missing DX score block -> dxscore is null!)
  const scoreDoc = createMockDocument([
    new MockElement('div', {className: 'main_wrapper t_c'}, [
      new MockElement('div', {className: 'screw_block m_15'}, [new MockText('maimai')]),
      new MockElement('div', {className: 'w_450 m_15 p_r f_0'}, [
        new MockElement('div', {}, [
          new MockElement('div', {className: 'music_lv_block'}, [new MockText('13+')]),
          new MockElement('div', {className: 'music_name_block'}, [new MockText('Retry Song')]),
          new MockElement('div', {className: 'music_score_block'}, [new MockText('100.5000%')]),
          new MockImageElement({
            className: 'music_kind_icon',
            src: 'https://maimaidx.jp/maimai-mobile/img/music_dx.png',
          }),
        ]),
      ]),
    ]),
  ]);

  await withDomGlobals(
    {
      document: doc,
      localStorage: storage,
      fetch: fakeFetch,
      DOMParser: class {
        parseFromString(url) {
          return url.includes('diff=3') ? scoreDoc : createMockDocument();
        }
      },
    },
    async () => {
      loadModule('scripts/score-download.js', {fresh: true});
      const fetchBtn = doc.getElementsByTagName('button')[0];
      const textarea = doc.getElementById('outputText');

      fetchBtn.dispatchEvent({type: 'click', preventDefault() {}});
      await new Promise((r) => setTimeout(r, 30));
      assert.ok(textarea.value.includes('Network error'));

      shouldFailScoreFetch = false;
      fetchBtn.dispatchEvent({type: 'click', preventDefault() {}});
      await new Promise((r) => setTimeout(r, 30));
      assert.ok(
        textarea.value.includes('Retry Song'),
        `Expected Retry Song after retry, got:\n${textarea.value}`,
      );
    },
  );
});

test('Bug 14a: score-sort handles UTAGE level "?" without crashing when sorting by Level', async () => {
  const screwBlock = new MockElement('div', {className: 'screw_block m_15'}, [
    new MockText('UTAGE'),
  ]);
  const utageRow = new MockElement('div', {className: 'w_450 m_15 f_0 music_utage_score_back pointer'}, [
    new MockElement('div', {className: 'music_lv_block'}, [new MockText('14?')]),
    new MockElement('div', {className: 'music_name_block'}, [new MockText('Utage Song')]),
  ]);
  const wrapper = new MockElement('div', {className: 'main_wrapper t_c'}, [screwBlock, utageRow]);
  const doc = createMockDocument([wrapper], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/record/musicGenre/search/',
    search: '?genre=99&diff=10',
  });
  const storage = createMockStorage({
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
  });

  await withDomGlobals(
    {
      document: doc,
      localStorage: storage,
      fetch: async (url) => {
        if (String(url).includes('/data/song-info/')) {
          return {ok: true, text: async () => '{"standard":{},"dx":{}}'};
        }
        return {ok: false, text: async () => '{}', json: async () => []};
      },
    },
    async () => {
      loadModule('scripts/score-sort.js', {fresh: true});
      await new Promise((r) => setTimeout(r, 30));
      const select = doc.getElementById('scoreSortContainer').getElementsByTagName('select')[0];
      assert.doesNotThrow(() => {
        select.dispatchEvent({type: 'change', target: {value: 'LvAsc'}});
      });
    },
  );
});

test('Bug 14b: score-sort orders played friend records ahead of unplayed ("― %") records', async () => {
  const makeFriendRow = (songName, achvText) => {
    const tr1 = new MockElement('tr', {}, [
      new MockElement('td', {}, [new MockText('100.0000%')]),
      new MockElement('td'),
      new MockElement('td', {}, [new MockText(achvText)]),
    ]);
    const tr2 = new MockElement('tr', {}, [
      new MockElement('td'),
      new MockElement('td', {}, [
        new MockImageElement({src: 'https://maimaidx.jp/img/music_icon_back.png'}),
        new MockImageElement({src: 'https://maimaidx.jp/img/music_icon_back.png'}),
        new MockImageElement({src: 'https://maimaidx.jp/img/music_icon_back.png'}),
      ]),
    ]);
    return new MockElement('div', {className: 'w_450 m_15 f_0 music_master_score_back pointer'}, [
      new MockElement('div', {className: 'music_lv_block'}, [new MockText('13')]),
      new MockElement('div', {className: 'music_name_block'}, [new MockText(songName)]),
      new MockElement('table', {}, [tr1, tr2]),
    ]);
  };

  const screwBlock = new MockElement('div', {className: 'screw_block m_15'}, [new MockText('ALL')]);
  const rUnplayed = makeFriendRow('UnplayedSong', '― %');
  const rPlayedLow = makeFriendRow('LowSong', '40.0000%');
  const rPlayedHigh = makeFriendRow('HighSong', '45.0000%');
  const wrapper = new MockElement('div', {className: 'main_wrapper t_c'}, [
    screwBlock,
    rUnplayed,
    rPlayedLow,
    rPlayedHigh,
  ]);
  const doc = createMockDocument([wrapper], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/friend/friendGenreVs/battleStart/',
    search: '?scoreType=2&genre=99&diff=3&idx=1',
  });
  const storage = createMockStorage({
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
  });

  await withDomGlobals(
    {
      document: doc,
      localStorage: storage,
      fetch: async (url) => {
        if (String(url).includes('/data/song-info/')) {
          return {ok: true, text: async () => '{"standard":{},"dx":{}}'};
        }
        return {ok: false, text: async () => '{}', json: async () => []};
      },
      DOMParser: class {
        parseFromString() {
          return createMockDocument();
        }
      },
    },
    async () => {
      loadModule('scripts/score-sort.js', {fresh: true});
      await new Promise((r) => setTimeout(r, 30));
      const select = doc.getElementById('scoreSortContainer').getElementsByTagName('select')[0];
      select.dispatchEvent({type: 'change', target: {value: 'RankDes'}});
      const orderedNames = wrapper.querySelectorAll('.music_name_block').map((e) => e.innerText);
      assert.deepEqual(orderedNames, ['HighSong', 'LowSong', 'UnplayedSong']);
    },
  );
});

test('Bug 15a: RecommendedLevelRow defaults to latest plus rules (13.6 -> 13+)', () => {
  const {RecommendedLevelRow} = loadModule('common/components/RecommendedLevelRow.js');
  const html = renderToStaticMarkup(
    React.createElement(
      'table',
      null,
      React.createElement(
        'tbody',
        null,
        React.createElement(RecommendedLevelRow, {
          rankTitle: 'SSS+',
          recLv: {lv: 13.6, minAchv: 100.5, rating: 306},
        }),
      ),
    ),
  );
  assert.ok(html.includes('>13+<'), `Expected 13+ for 13.6 in RecommendedLevelRow, got: ${html}`);
});

test('Bug 15b: rating-calculator RecommendedLevels uses current gameVer plus rules and CiRCLE version boundaries', () => {
  withDomGlobals({}, () => {
    const {RecommendedLevels} = loadModule('rating-calculator/components/RecommendedLevels.js');
    const {LangContext} = loadModule('common/lang-react.js');
    const recHtml = renderToStaticMarkup(
      React.createElement(
        LangContext.Provider,
        {value: 'en-US'},
        React.createElement(RecommendedLevels, {
          gameRegion: 'jp',
          gameVer: 22, // BUDDiES PLUS (13.6 is 13+, arcade-songs link must use 13.6 not 13.7)
          lowestNewChartRating: 0,
          lowestOldChartRating: 305,
        }),
      ),
    );
    assert.match(
      recHtml,
      /maxLevelValue=13\.6&amp;minLevelValue=13\.6&amp;region=jp[^>]*>13\+<\/a>/,
      `Expected 13+ link with minLevelValue=13.6 in BUDDiES PLUS Old Charts, got: ${recHtml}`,
    );

    const circleHtml = renderToStaticMarkup(
      React.createElement(
        LangContext.Provider,
        {value: 'en-US'},
        React.createElement(RecommendedLevels, {
          gameRegion: 'jp',
          gameVer: 25, // CiRCLE (PRiSM PLUS is a New Chart, not Old Chart)
          lowestNewChartRating: 305,
          lowestOldChartRating: 305,
        }),
      ),
    );
    // New Charts section must include PRiSM+CiRCLE (versions=PRiSM+PLUS%7CCiRCLE)
    assert.ok(
      circleHtml.includes('versions=PRiSM+PLUS%7CCiRCLE'),
      `Expected New Charts in CiRCLE to include PRiSM PLUS|CiRCLE, got: ${circleHtml}`,
    );
  });
});

test('Bug 15c: calcRecommendedLevels does not skip MAX_LEVEL ranks achievable above minAchv', () => {
  const {calcRecommendedLevels, getRankDefinitions} = loadModule('common/rank-functions.js');
  const ranks = getRankDefinitions().slice(0, 6);
  const recs = calcRecommendedLevels(325, ranks);
  assert.ok(
    recs['SSS'].some((r) => r.lv === 15),
    `Expected level 15.0 in SSS recommendations for rating 325, got: ${JSON.stringify(recs['SSS'])}`,
  );
  // Zero rating should return empty recommendations instead of NaN
  const zeroRecs = calcRecommendedLevels(0, ranks);
  for (const r of ranks) {
    assert.deepEqual(zeroRecs[r.title], []);
  }
});

test('Bug 16: plate-progress honors gameVersion query parameter instead of clamping to LATEST_VERSION', () => {
  const doc = createMockDocument([], {
    origin: 'https://vaporlocomotive-dev.github.io',
    pathname: '/mai-tools/plate-progress/',
    search: '?gameVersion=25&region=intl',
  });
  withDomGlobals({document: doc}, () => {
    const {RootComponent} = loadModule('plate-progress/RootComponent.js');
    const html = renderToStaticMarkup(React.createElement(RootComponent));
    assert.ok(
      html.includes('<option value="24" selected="">PRiSM PLUS</option>'),
      `Expected PRiSM PLUS (24) selected for gameVersion=25, got: ${html}`,
    );
  });
});

test('Bug 17: validateGameVersion accepts numeric 0 when minVer is 0', () => {
  const {validateGameVersion} = loadModule('common/game-version.js');
  assert.equal(validateGameVersion(0, 0), 0);
  assert.equal(validateGameVersion('0', 0), 0);
});

test('Bug 18: rating-visualizer avoids float drift for 12.5 SSS and handles inverted min/max levels', () => {
  const {RootComponent} = loadModule('rating-visualizer/RootComponent.js');

  const driftDoc = createMockDocument([], {
    origin: 'https://vaporlocomotive-dev.github.io',
    pathname: '/mai-tools/rating-visualizer/',
  });
  const driftStorage = createMockStorage({
    visualizerMinLv: '12',
    visualizerMaxLv: '12',
    visualizerMinRank: 'SSS',
    visualizerTableDisplay: 'MIN',
  });
  withDomGlobals({document: driftDoc, localStorage: driftStorage}, () => {
    const html = renderToStaticMarkup(React.createElement(RootComponent));
    assert.ok(
      html.includes('<tr><th>12.5</th><td>281</td><td>270</td></tr>'),
      `Expected 12.5 SSS rating to be 270 without float drift, got: ${html}`,
    );
  });

  const invertedDoc = createMockDocument([], {
    origin: 'https://vaporlocomotive-dev.github.io',
    pathname: '/mai-tools/rating-visualizer/',
  });
  const invertedStorage = createMockStorage({
    visualizerMinLv: '14+',
    visualizerMaxLv: '10',
  });
  withDomGlobals({document: invertedDoc, localStorage: invertedStorage}, () => {
    assert.doesNotThrow(() => {
      const html = renderToStaticMarkup(React.createElement(RootComponent));
      assert.ok(html.includes('<th>10</th>'), `Expected level 10 in inverted range, got: ${html}`);
      assert.ok(html.includes('<th>14+</th>'), `Expected level 14+ in inverted range, got: ${html}`);
    });
  });
});

test('Bug 19: chart-info handles 4-line standard charts and 0-break charts without crashing or Infinity', () => {
  const createChartInfoDoc = (search) => {
    const touchRow = new MockElement('tr', {className: 'touchRow'}, [
      new MockElement('th', {className: 'touch touchCell'}, [new MockText('TOUCH')]),
      new MockElement('td', {id: 'touchCount'}),
      new MockElement('td', {id: 'pctPerTouch'}),
    ]);
    return createMockDocument(
      [
        new MockElement('div', {id: 'inputContainer'}, [
          new MockElement('textarea', {className: 'input'}),
          new MockElement('button', {id: 'analyze'}, [new MockText('Analyze')]),
          new MockElement('button', {id: 'convert'}, [new MockText('Convert')]),
          new MockElement('a', {id: 'sampleInputs'}, [new MockText('Sample inputs')]),
        ]),
        new MockElement('div', {className: 'output'}, [
          new MockElement('span', {id: 'chartInfoHeading'}, [new MockText('Chart info')]),
          new MockElement('a', {id: 'songTitle'}),
          new MockElement('table', {className: 'infoTable'}, [
            new MockElement('tbody', {}, [
              new MockElement('tr', {}, [
                new MockElement('td', {id: 'tapCount'}),
                new MockElement('td', {id: 'pctPerTap'}),
              ]),
              new MockElement('tr', {}, [
                new MockElement('td', {id: 'holdCount'}),
                new MockElement('td', {id: 'pctPerHold'}),
              ]),
              new MockElement('tr', {}, [
                new MockElement('td', {id: 'slideCount'}),
                new MockElement('td', {id: 'pctPerSlide'}),
              ]),
              touchRow,
              new MockElement('tr', {}, [
                new MockElement('td', {id: 'breakCount'}),
              ]),
              new MockElement('tr', {}, [
                new MockElement('td', {id: 'finalePctPerBreak'}),
                new MockElement('td', {id: 'dxPctPerBreak'}),
              ]),
              new MockElement('tr', {className: 'totalRow'}, [
                new MockElement('th', {className: 'totalNoteCount'}, [new MockText('TOTAL')]),
                new MockElement('td', {id: 'totalNoteCount'}),
              ]),
              new MockElement('tr', {className: 'totalRow'}, [
                new MockElement('td', {id: 'finaleMaxAchv'}),
              ]),
            ]),
          ]),
          new MockElement('a', {id: 'resetLink', className: 'hidden'}, [new MockText('Reset')]),
        ]),
        new MockElement('div', {className: 'howto'}, [
          new MockElement('h3', {id: 'howtoHeading'}, [new MockText('How to use')]),
          new MockElement('div', {id: 'description'}),
          new MockElement('a', {id: 'bookmarklet'}),
        ]),
      ],
      {
        origin: 'https://vaporlocomotive-dev.github.io',
        pathname: '/mai-tools/chart-info/',
        search,
      },
    );
  };

  const stdDoc = createChartInfoDoc('?st=StdSong&nd=100-0-0-0_10-0-0-0_5-0-0-0_2-0-0-0');
  withDomGlobals({document: stdDoc}, () => {
    assert.doesNotThrow(() => {
      loadModule('chart-info/main.js', {fresh: true});
    });
    assert.equal(stdDoc.getElementById('tapCount').innerText, '100');
    assert.equal(stdDoc.getElementById('holdCount').innerText, '10');
    assert.equal(stdDoc.getElementById('slideCount').innerText, '5');
    assert.equal(stdDoc.getElementById('touchCount').innerText, '0');
    assert.equal(stdDoc.getElementById('breakCount').innerText, '2');
    assert.equal(stdDoc.getElementById('totalNoteCount').innerText, '117');
    assert.equal(stdDoc.querySelector('.touchRow').classList.contains('hidden'), true);
  });

  const zeroBreakDoc = createChartInfoDoc('?st=NoBreak&nd=100-0-0-0_0-0-0-0_0-0-0-0__0-0-0-0');
  withDomGlobals({document: zeroBreakDoc}, () => {
    assert.doesNotThrow(() => {
      loadModule('chart-info/main.js', {fresh: true});
    });
    const dxPct = zeroBreakDoc.getElementById('dxPctPerBreak').innerText;
    assert.ok(!dxPct.includes('Infinity'), `Unexpected Infinity in dxPctPerBreak: "${dxPct}"`);
    assert.ok(!dxPct.includes('NaN'), `Unexpected NaN in dxPctPerBreak: "${dxPct}"`);
  });
});

test('Bug 20: classic-layout formats integer DX next-rank diff as percentage, guards >101%/NaN, and shows parse error', () => {
  const {ScorePage} = loadModule('classic-layout/components/ScorePage.js');
  const {RootComponent} = loadModule('classic-layout/components/RootComponent.js');

  const judgements = new Map([
    ['tap', {cp: 90, perfect: 8, great: 2, good: 0, miss: 0}],
    ['hold', {cp: 10, perfect: 0, great: 0, good: 0, miss: 0}],
    ['slide', {cp: 10, perfect: 0, great: 0, good: 0, miss: 0}],
    ['break', {cp: 5, perfect: 0, great: 0, good: 0, miss: 0}],
  ]);

  const dxDoc = createMockDocument([], {search: '?gameVersion=25'});
  withDomGlobals({document: dxDoc}, () => {
    const html = renderToStaticMarkup(
      React.createElement(ScorePage, {
        songTitle: 'Test Song',
        achievement: 98.0,
        noteJudgements: judgements,
        difficulty: 'MASTER',
        track: 'TRACK 1',
        date: '2026-04-19 12:00',
        place: 'DX',
        rankImg: new Map(),
        fetchRankImage: () => {},
      }),
    );
    assert.ok(
      html.includes('<span class="nextRankDiff">1.0000%</span>'),
      `Expected integer DX next-rank diff 1.0000%, got: ${html}`,
    );

    for (const achv of [150.0, NaN]) {
      assert.doesNotThrow(() => {
        const edgeHtml = renderToStaticMarkup(
          React.createElement(ScorePage, {
            songTitle: 'Edge Song',
            achievement: achv,
            noteJudgements: judgements,
            difficulty: 'UTAGE',
            track: 'TRACK 1',
            date: '2026-04-19 12:00',
            place: 'DX',
            rankImg: new Map(),
            fetchRankImage: () => {},
          }),
        );
        assert.ok(
          edgeHtml.includes('<span class="nextRankDiff">—————</span>'),
          `Expected "—————" for achievement=${achv}, got: ${edgeHtml}`,
        );
        assert.ok(
          !edgeHtml.includes('-49'),
          `Unexpected negative nextRankDiff for achievement=${achv}: ${edgeHtml}`,
        );
      });
    }
  });

  const invalidDoc = createMockDocument([], {search: '?nd=invalid'});
  withDomGlobals({document: invalidDoc}, () => {
    const errHtml = renderToStaticMarkup(React.createElement(RootComponent));
    assert.ok(
      errHtml.includes('Failed to parse input'),
      `Expected parse error message for ?nd=invalid, got: ${errHtml}`,
    );
  });
});

test('Bug 21: SongDatabaseFactory preserves original debut version when applying chartLevelOverrides', async () => {
  const {SongDatabaseFactory} = loadModule('common/infra/song-database-factory.js');

  const fakeApi = {
    fetchChartLevelOverrides: async () => [
      {name: '共感覚おばけ', genre: '', dx: 0, debut: 20, lv: [-5, -7, -10.7, 13.2]},
      {name: 'Brand New DX', genre: '', dx: 1, debut: 20, lv: [4, 7, 11, 13.8]},
    ],
    fetchRegionOverrides: async () => [],
  };
  const fakeMagic = {
    loadMagic: async () => [
      {name: '共感覚おばけ', genre: 'maimai', dx: 0, debut: 12, lv: [-5, -7, -10.7, 13.0]},
    ],
  };

  const factory = new SongDatabaseFactory(fakeApi, fakeMagic);
  const db = await factory.create(20, 'jp');
  const existing = db.getSongProperties('共感覚おばけ', 'maimai', 0);
  const added = db.getSongProperties('Brand New DX', '', 1);

  assert.equal(existing.debut, 12, 'chartLevelOverrides must not overwrite existing debut version');
  assert.equal(existing.lv[3], 13.2, 'chartLevelOverrides must still update chart level');
  assert.equal(added.debut, 20, 'brand new songs added via chartLevelOverrides must keep debut=gameVer');
});

test('Bug 22: CandidatesChartRecords does not generate level options "0" or "0+" when records are empty', () => {
  const storage = createMockStorage();
  withDomGlobals({localStorage: storage}, () => {
    const {CandidateChartRecords} = loadModule(
      'rating-calculator/components/CandidatesChartRecords.js',
    );
    const {SongDatabase} = loadModule('common/song-props.js');
    const {LangContext} = loadModule('common/lang-react.js');

    const db = new SongDatabase(25, 'jp', false);
    const html = renderToStaticMarkup(
      React.createElement(
        LangContext.Provider,
        {value: 'en-US'},
        React.createElement(CandidateChartRecords, {
          songDatabase: db,
          isCurrentVersion: true,
          ratingData: {
            date: new Date(),
            newChartRecords: [],
            newChartsRating: 0,
            newTopChartsCount: 0,
            oldChartRecords: [],
            oldChartsRating: 0,
            oldTopChartsCount: 0,
          },
        }),
      ),
    );
    assert.ok(!html.includes('<option value="0">'), `Unexpected level "0" option: ${html}`);
    assert.ok(!html.includes('<option value="0+">'), `Unexpected level "0+" option: ${html}`);
    assert.ok(html.includes('<option value="1">1</option>'), `Expected level "1" option: ${html}`);
  });
});

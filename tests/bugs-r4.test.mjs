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
  MockInputElement,
  MockOptionElement,
  MockSelectElement,
  MockText,
  withDomGlobals,
} from './helpers/dom-env.mjs';

function suppressConsole(methods, fn) {
  const saved = new Map();
  for (const m of methods) {
    saved.set(m, console[m]);
    console[m] = () => {};
  }
  const restore = () => {
    for (const [m, orig] of saved.entries()) {
      console[m] = orig;
    }
  };
  try {
    const res = fn();
    if (res && typeof res.then === 'function') {
      return res.finally(restore);
    }
    restore();
    return res;
  } catch (err) {
    restore();
    throw err;
  }
}

function createFakeURL(createObjectURLImpl, revokeObjectURLImpl = () => {}) {
  return class FakeURL extends URL {
    static createObjectURL = createObjectURLImpl;
    static revokeObjectURL = revokeObjectURLImpl;
  };
}

function depsChanged(prev, next) {
  if (!prev || !next || prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i++) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

function createComponentHarness(Component, contextValues = new Map()) {
  const hooks = [];
  const effects = [];
  let cursor = 0;
  let lastTree = null;

  const dispatcher = {
    useState(initial) {
      const idx = cursor++;
      if (idx >= hooks.length) {
        const entry = {
          value: typeof initial === 'function' ? initial() : initial,
          setState(next) {
            entry.value = typeof next === 'function' ? next(entry.value) : next;
          },
        };
        hooks.push(entry);
      }
      return [hooks[idx].value, hooks[idx].setState];
    },
    useMemo(factory, deps) {
      const idx = cursor++;
      if (idx >= hooks.length || depsChanged(hooks[idx].deps, deps)) {
        hooks[idx] = {value: factory(), deps};
      }
      return hooks[idx].value;
    },
    useCallback(fn, deps) {
      const idx = cursor++;
      if (idx >= hooks.length || depsChanged(hooks[idx].deps, deps)) {
        hooks[idx] = {value: fn, deps};
      }
      return hooks[idx].value;
    },
    useRef(initial) {
      const idx = cursor++;
      if (idx >= hooks.length) {
        hooks.push({current: initial});
      }
      return hooks[idx];
    },
    useEffect(create, deps) {
      const idx = cursor++;
      const prev = hooks[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        hooks[idx] = {create, deps, cleanup: prev?.cleanup, pending: true};
        effects.push(idx);
      }
    },
    useContext(ctx) {
      if (contextValues.has(ctx)) {
        return contextValues.get(ctx);
      }
      return ctx._currentValue;
    },
  };

  function render(props = {}) {
    cursor = 0;
    effects.length = 0;
    const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
    const prevDispatcher = internals.H;
    internals.H = dispatcher;
    try {
      lastTree = Component(props);
    } finally {
      internals.H = prevDispatcher;
    }
    for (const idx of effects) {
      const entry = hooks[idx];
      if (entry.pending) {
        entry.pending = false;
        if (typeof entry.cleanup === 'function') {
          entry.cleanup();
        }
        entry.cleanup = entry.create();
      }
    }
    return lastTree;
  }

  function unmount() {
    for (const entry of hooks) {
      if (entry && typeof entry.cleanup === 'function') {
        entry.cleanup();
        entry.cleanup = undefined;
      }
    }
  }

  return {render, unmount, getTree: () => lastTree};
}

function findElements(node, predicate, out = []) {
  if (node == null || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) findElements(item, predicate, out);
    return out;
  }
  if (predicate(node)) {
    out.push(node);
  }
  if (node.props && 'children' in node.props) {
    findElements(node.props.children, predicate, out);
  }
  return out;
}

// ============================================================================
// 1. Salvaged June 5 cache.ts tests
// ============================================================================
test('R4-0a: cache.ts handles valid cache, malformed JSON with explicit now, expired value, expireCache, corrupt entries, and throwing localStorage', async () => {
  const {cached, addToCache, expireCache} = loadModule('common/cache.js');

  // 1) Valid non-expired cached value returned without calling onCacheExpired or onCacheMiss
  await withDomGlobals({}, async ({localStorage}) => {
    addToCache('k1', {ok: true}, 5000, 1000);
    let expiredCalled = false;
    let missCalled = false;
    const res = await cached(
      'k1',
      5000,
      async () => {
        expiredCalled = true;
        return {ok: false};
      },
      async () => {
        missCalled = true;
        return {ok: false};
      },
      2000,
    );
    assert.deepEqual(res, {ok: true});
    assert.equal(expiredCalled, false);
    assert.equal(missCalled, false);
    assert.ok(localStorage.getItem('k1'));
  });

  // 2) Malformed JSON recovers using explicit now and stores expiration === now + durationMs
  await withDomGlobals({localStorage: createMockStorage({k2: '{not-valid-json'})}, async ({localStorage}) => {
    let missCalls = 0;
    const now = 10000;
    const duration = 2500;
    const res = await cached(
      'k2',
      duration,
      async () => assert.fail('onCacheExpired must not be called for malformed JSON'),
      async () => {
        missCalls += 1;
        return 'fresh';
      },
      now,
    );
    assert.equal(res, 'fresh');
    assert.equal(missCalls, 1);
    assert.deepEqual(JSON.parse(localStorage.getItem('k2')), {
      value: 'fresh',
      expiration: now + duration,
    });
  });

  // 3) Expired value is passed to onCacheExpired(expiredValue)
  await withDomGlobals({}, async () => {
    addToCache('k3', ['stale-item'], 1000, 5000);
    let receivedExpired = null;
    const res = await cached(
      'k3',
      1000,
      async (expiredVal) => {
        receivedExpired = expiredVal;
        return ['refreshed'];
      },
      async () => assert.fail('onCacheMiss must not be called for expired cache'),
      6000,
    );
    assert.deepEqual(receivedExpired, ['stale-item']);
    assert.deepEqual(res, ['refreshed']);
  });

  // 4) expireCache removes stored value without throwing
  await withDomGlobals({}, ({localStorage}) => {
    addToCache('k4', 42, 1000, 100);
    assert.ok(localStorage.getItem('k4') !== null);
    assert.doesNotThrow(() => expireCache('k4'));
    assert.equal(localStorage.getItem('k4'), null);
  });

  // 5) Throwing localStorage.getItem / setItem / removeItem handled gracefully
  const throwingStorage = {
    getItem() {
      throw new Error('QuotaExceededError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
    removeItem() {
      throw new Error('SecurityError');
    },
  };
  await suppressConsole(['warn'], async () => {
    await withDomGlobals({localStorage: throwingStorage}, async () => {
      assert.doesNotThrow(() => addToCache('k5', 'val', 1000, 100));
      assert.doesNotThrow(() => expireCache('k5'));
      const res = await cached(
        'k5',
        1000,
        async () => 'expired',
        async () => 'from-miss',
        100,
      );
      assert.equal(res, 'from-miss');
    });
  });

  // 6) Corrupt cache shapes (missing value key, non-finite/non-numeric/absent expiration) refresh via onCacheMiss
  for (const raw of [
    '{"expiration": 9999999999999}',
    '{"value": "v", "expiration": null}',
    '{"value": "v", "expiration": "abc"}',
    '{"value": "v"}',
    '[]',
  ]) {
    await withDomGlobals({localStorage: createMockStorage({corrupt: raw})}, async ({localStorage}) => {
      let missCalled = false;
      const res = await cached(
        'corrupt',
        500,
        async () => assert.fail(`onCacheExpired should not run for corrupt entry ${raw}`),
        async () => {
          missCalled = true;
          return 'recovered';
        },
        1000,
      );
      assert.equal(missCalled, true, `Expected onCacheMiss for ${raw}`);
      assert.equal(res, 'recovered');
      assert.deepEqual(JSON.parse(localStorage.getItem('corrupt')), {
        value: 'recovered',
        expiration: 1500,
      });
    });
  }
});

// ============================================================================
// 2. Salvaged June 5 rating-analyzer.ts tests + R4-12
// ============================================================================
test('R4-0b & R4-12: rating-analyzer handles CiRCLE new/old split, AP +1 bonus, excludeSongsWithNoProps, and preserves negative estimated constants', () => {
  const {analyzePlayerRating} = loadModule('rating-calculator/rating-analyzer.js');
  const {getRating} = loadModule('common/rating-functions.js');
  const {SongDatabase} = loadModule('common/song-props.js');

  withDomGlobals({}, () => {
    const db = new SongDatabase(25, 'jp', false);
    db.insertOrUpdateSong({
      name: 'PrismPlusSong',
      genre: 'maimai',
      dx: 1,
      debut: 24, // PRiSM_PLUS
      lv: [3, 6, 10, 13.5],
    });
    db.insertOrUpdateSong({
      name: 'PrismSong',
      genre: 'maimai',
      dx: 1,
      debut: 23, // PRiSM
      lv: [3, 6, 10, 13.0],
    });
    db.insertOrUpdateSong({
      name: 'EstimatedSong',
      genre: 'maimai',
      dx: 1,
      debut: 25, // CiRCLE
      lv: [3, 6, -10.6, 13.2],
    });

    const analyzed = analyzePlayerRating(
      db,
      new Date('2026-04-19T00:00:00Z'),
      'Tester',
      [
        {
          songName: 'PrismPlusSong',
          genre: 'maimai',
          chartType: 1,
          difficulty: 3,
          level: 13.0, // overridden by SongDatabase -> 13.5
          achievement: 100.5,
          fcap: 'AP',
        },
        {
          songName: 'PrismSong',
          genre: 'maimai',
          chartType: 1,
          difficulty: 3,
          level: 12.0,
          achievement: 100.5,
          fcap: null,
        },
        {
          songName: 'EstimatedSong',
          genre: 'maimai',
          chartType: 1,
          difficulty: 2,
          level: 10.0,
          achievement: 100.5,
          fcap: null,
        },
      ],
      'jp',
      25, // CiRCLE
      false,
    );

    const newNames = analyzed.newChartRecords.map((r) => r.songName);
    const oldNames = analyzed.oldChartRecords.map((r) => r.songName);
    assert.ok(newNames.includes('PrismPlusSong'), 'PRiSM_PLUS debut must be new chart in CiRCLE');
    assert.ok(oldNames.includes('PrismSong'), 'PRiSM debut must be old chart in CiRCLE');

    const pp = analyzed.newChartRecords.find((r) => r.songName === 'PrismPlusSong');
    assert.equal(pp.level, 13.5);
    assert.equal(pp.rankTitle, 'AP');
    assert.equal(Math.floor(pp.rating), Math.floor(getRating(13.5, 100.5) + 1));

    // R4-12: negative estimated constant preserved on analyzed ChartRecordWithRating.level
    const est = analyzed.newChartRecords.find((r) => r.songName === 'EstimatedSong');
    assert.equal(est.level, -10.6, 'Negative estimated constant must be preserved');
    assert.equal(Math.floor(est.rating), Math.floor(getRating(10.6, 100.5)));

    // excludeSongsWithNoProps = true excludes unknown songs
    const excluded = analyzePlayerRating(
      db,
      new Date(),
      'Tester',
      [
        {
          songName: 'UnknownFutureSong',
          genre: 'maimai',
          chartType: 1,
          difficulty: 3,
          level: 14.0,
          achievement: 100.5,
          fcap: null,
        },
      ],
      'jp',
      25,
      true,
    );
    assert.equal(excluded.newTopChartsCount, 0);
    assert.equal(excluded.oldTopChartsCount, 0);
  });
});

// ============================================================================
// 3. R4-1 (dx-achievement)
// ============================================================================
test('R4-1: dx-achievement avoids float floor underflow and computes true numeric min-max range', () => {
  const {calculateDxAchvFromFinaleResult} = loadModule('dx-achievement/finaleBacktracing.js');
  const {DxAchievementCalculator} = loadModule('dx-achievement/DxAchievementCalculator.js');

  suppressConsole(['log'], () => {
    const res1 = calculateDxAchvFromFinaleResult(98.16, 294500, 17000, [3, 6, 0, 0]);
    assert.equal(res1.has('98.5999'), false, `Unexpected 98.5999 underflow: ${[...res1.keys()]}`);
    assert.equal(res1.has('98.6000'), true, `Expected 98.6000 in ${[...res1.keys()]}`);
    assert.equal(res1.has('98.6555'), true, `Expected 98.6555 in ${[...res1.keys()]}`);

    const res2 = calculateDxAchvFromFinaleResult(98.26, 294800, 19800, [5, 5, 0, 0]);
    assert.equal(res2.has('98.7249'), false, `Unexpected 98.7249 underflow: ${[...res2.keys()]}`);
    assert.equal(res2.has('98.7250'), true, `Expected 98.7250 in ${[...res2.keys()]}`);
    assert.equal(res2.has('98.7666'), true, `Expected 98.7666 in ${[...res2.keys()]}`);

    // DxAchievementCalculator renders true numeric range including 98.6555% even when map keys are non-monotonic
    const doc = createMockDocument([], {
      origin: 'https://vaporlocomotive-dev.github.io',
      pathname: '/mai-tools/dx-achievement/',
      search: '?ac=98.16&ts=294500&bs=17000&bj=3-6-0-0',
    });
    withDomGlobals({document: doc}, () => {
      const html = renderToStaticMarkup(React.createElement(DxAchievementCalculator));
      assert.ok(
        html.includes('DX Achievement Range: 98.6000% - 98.6555%'),
        `Expected true numeric range 98.6000% - 98.6555%, got: ${html}`,
      );
      assert.equal(html.includes('98.5999%'), false);
    });
  });
});

// ============================================================================
// 4. R4-2 (rating-calculator/candidate-songs.ts)
// ============================================================================
test('R4-2: candidate-songs emits AP targets for sub-100.5% played and unplayed charts and skips already-AP charts', () => {
  const {getCandidateCharts, getNotPlayedCharts} = loadModule('rating-calculator/candidate-songs.js');

  const topFloorRecord = {
    songName: 'TopFloor',
    genre: 'maimai',
    chartType: 1,
    difficulty: 3,
    level: 14.9,
    achievement: 100.5,
    fcap: 'AP',
    version: 25,
    rankTitle: 'AP',
    rating: 335, // sets minRating = 335
  };
  const subSsspRecord = {
    songName: 'NearSssp',
    genre: 'maimai',
    chartType: 1,
    difficulty: 3,
    level: 14.9,
    achievement: 100.4,
    fcap: null,
    version: 25,
    rankTitle: 'SSS',
    rating: 321,
  };
  const alreadyApRecord = {
    songName: 'AlreadyAp',
    genre: 'maimai',
    chartType: 1,
    difficulty: 3,
    level: 14.9,
    achievement: 100.4,
    fcap: 'AP',
    version: 25,
    rankTitle: 'AP',
    rating: 322,
  };

  const withAp = getCandidateCharts(true, [topFloorRecord, subSsspRecord, alreadyApRecord], 1, 10);
  const subTarget = withAp.find((r) => r.songName === 'NearSssp')?.target;
  assert.ok(subTarget, 'Expected AP target for 14.9 chart at 100.4% when minRating=335');
  assert.equal(subTarget.name, 'AP');
  assert.equal(subTarget.rating, 336);
  assert.equal(subTarget.delta, 1);
  assert.ok(
    Math.abs(subTarget.cost - 0.35) < 1e-9,
    `Expected continuous AP cost 0.35 (0.1 + 0.25), got ${subTarget.cost}`,
  );
  assert.ok(subTarget.cost > 0.1, 'AP cost must be strictly greater than SSS+ cost 0.1');

  assert.equal(
    withAp.some((r) => r.songName === 'AlreadyAp'),
    false,
    'Already-AP chart must not receive an AP target',
  );
  assert.equal(
    withAp.some((r) => r.songName === 'TopFloor'),
    false,
    'Already-AP top chart must not receive an AP target',
  );

  // Without includeAllPerfect, SSS+ (rating 335) does not beat minRating 335
  const withoutAp = getCandidateCharts(false, [topFloorRecord, subSsspRecord], 1, 10);
  assert.equal(withoutAp.length, 0);

  // getNotPlayedCharts with minRating = 335 and unplayed Lv 14.9 chart
  const songList = [{name: 'Unplayed149', genre: 'maimai', dx: 1, debut: 25, lv: [4, 7, 11, 14.9]}];
  const notPlayedWithAp = getNotPlayedCharts(true, songList, [topFloorRecord], 335, 10);
  assert.equal(notPlayedWithAp.length, 1);
  assert.equal(notPlayedWithAp[0].target.name, 'AP');
  assert.equal(notPlayedWithAp[0].target.rating, 336);
  assert.equal(notPlayedWithAp[0].target.delta, 1);

  const notPlayedWithoutAp = getNotPlayedCharts(false, songList, [topFloorRecord], 335, 10);
  assert.deepEqual(notPlayedWithoutAp, []);
});

// ============================================================================
// 5. R4-3 (src/scripts/analyze-rating-in-newtab.ts)
// ============================================================================
test('R4-3: analyze-rating-in-newtab deduplicates locked songs played on multiple difficulties in allSongs', async () => {
  const makePlaylogRow = ({songName, diff, achv}) =>
    new MockElement('div', {className: 'p_10 t_l f_0 v_b'}, [
      new MockElement('div', {className: 'playlog_top_container'}),
      new MockElement('div', {className: `playlog_${diff}_container`}, [
        new MockElement('div', {className: 'm_5 p_5 f_13'}, [new MockText(songName)]),
        new MockElement('div', {className: 'playlog_achievement_txt'}, [new MockText(achv)]),
        new MockElement('div', {className: 'playlog_achievement_label_block'}),
        new MockImageElement({className: 'playlog_achievement_newrecord'}),
        new MockImageElement({
          className: 'playlog_music_kind_icon',
          src: 'https://maimaidx.jp/maimai-mobile/img/music_dx.png',
        }),
        new MockImageElement({className: 'music_img', src: 'https://maimaidx.jp/img/song.png'}),
        new MockElement('div', {className: 'playlog_result_innerblock'}, [
          new MockImageElement({src: 'https://maimaidx.jp/maimai-mobile/img/playlog/fc_dummy.png'}),
          new MockImageElement({src: 'https://maimaidx.jp/maimai-mobile/img/playlog/fs_dummy.png'}),
        ]),
      ]),
    ]);

  const playHistoryDoc = createMockDocument([
    new MockElement('div', {className: 'main_wrapper'}, [
      makePlaylogRow({songName: 'LockedMultiDiff', diff: 'expert', achv: '99.5000%'}),
      makePlaylogRow({songName: 'LockedMultiDiff', diff: 'master', achv: '100.1000%'}),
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
    magicVer25: JSON.stringify({value: [], expiration: Date.now() + 60000}),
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

  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: homeDoc,
        window: win,
        localStorage: storage,
        fetch: async (url) => ({ok: true, text: async () => url}),
        DOMParser: class {
          parseFromString(url) {
            return String(url) === '/maimai-mobile/record/' ? playHistoryDoc : emptyDoc;
          }
        },
      },
      async () => {
        loadModule('scripts/analyze-rating-in-newtab.js', {fresh: true});
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(listeners.length, 1);

        const allSongs = await new Promise((resolve) => {
          const source = {
            postMessage(msg) {
              if (msg.action === 'allSongs') resolve(msg.payload);
            },
          };
          listeners[0]({
            origin: 'https://vaporlocomotive-dev.github.io',
            source,
            data: {action: 'ready', payload: 'en-US'},
          });
        });

        const matching = allSongs.filter((s) => s.name === 'LockedMultiDiff');
        assert.equal(
          matching.length,
          1,
          `Locked song played on 2 difficulties must appear once in allSongs, got ${matching.length}`,
        );
      },
    );
  });
});

// ============================================================================
// 6. R4-4 (src/rating-calculator/components/CandidatesChartRecords.tsx)
// ============================================================================
test('R4-4: CandidateChartRecords resolves stale levelToShow and minorLvToShow across version and minRating changes', () => {
  withDomGlobals({localStorage: createMockStorage({includeAllPerfect: 'false'})}, () => {
    const {CandidateChartRecords} = loadModule(
      'rating-calculator/components/CandidatesChartRecords.js',
    );
    const {ChartRecordsTable} = loadModule('rating-calculator/components/ChartRecordsTable.js');
    const {SongDatabase} = loadModule('common/song-props.js');
    const {LangContext} = loadModule('common/lang-react.js');
    const buddiesDb = new SongDatabase(21, 'jp', false); // BUDDiES: 13+ is 13.7-13.9
    const circleDb = new SongDatabase(25, 'jp', false); // CiRCLE: 13+ is 13.6-13.9

    const makeRecord = (songName, level, achievement, rating) => ({
      songName,
      genre: 'maimai',
      chartType: 1,
      difficulty: 3,
      level,
      achievement,
      fcap: null,
      version: 21,
      rankTitle: 'S',
      rating,
    });

    const lowFloorRatingData = {
      date: new Date(),
      newChartRecords: [
        makeRecord('Top1', 13.8, 99.0, 280),
        makeRecord('Lv136', 13.6, 98.0, 270),
        makeRecord('Lv137', 13.7, 98.0, 272),
        makeRecord('Lv110', 11.0, 95.0, 180),
      ],
      newChartsRating: 280,
      newTopChartsCount: 1,
      oldChartRecords: [],
      oldChartsRating: 0,
      oldTopChartsCount: 0,
    };

    const harness = createComponentHarness(
      CandidateChartRecords,
      new Map([[LangContext, 'en-US']]),
    );

    // 1) Select 13+ in BUDDiES (minLv 13.7, maxLv 13.9)
    let tree = harness.render({
      songDatabase: buddiesDb,
      ratingData: lowFloorRatingData,
      isCurrentVersion: true,
    });
    let lvSelect = findElements(tree, (n) => n.props?.className === 'candidateLvSelect')[0];
    lvSelect.props.onChange({currentTarget: {value: '13+'}});

    tree = harness.render({
      songDatabase: buddiesDb,
      ratingData: lowFloorRatingData,
      isCurrentVersion: true,
    });
    let minorSelect = findElements(tree, (n) => n.props?.className === 'candidateMinorLvSelect')[0];
    let minorOptions = findElements(minorSelect, (n) => n.type === 'option').map(
      (o) => o.props.value,
    );
    assert.deepEqual(minorOptions, ['--', '13.7', '13.8', '13.9']);

    // 2) Switch to CiRCLE while 13+ is selected -> resolvedLevelToShow must include 13.6
    tree = harness.render({
      songDatabase: circleDb,
      ratingData: lowFloorRatingData,
      isCurrentVersion: true,
    });
    minorSelect = findElements(tree, (n) => n.props?.className === 'candidateMinorLvSelect')[0];
    minorOptions = findElements(minorSelect, (n) => n.type === 'option').map((o) => o.props.value);
    assert.deepEqual(minorOptions, ['--', '13.6', '13.7', '13.8', '13.9']);
    let table = findElements(tree, (n) => n.type === ChartRecordsTable)[0];
    assert.ok(
      table.props.records.some((r) => r.songName === 'Lv136'),
      'Switching BUDDiES 13+ -> CiRCLE 13+ must include 13.6 charts',
    );

    // 3) Select minorLvToShow = 13.6 in CiRCLE, then switch back to BUDDiES -> resolvedMinorLvToShow resets to '--'
    minorSelect.props.onChange({currentTarget: {value: '13.6'}});
    tree = harness.render({
      songDatabase: circleDb,
      ratingData: lowFloorRatingData,
      isCurrentVersion: true,
    });
    minorSelect = findElements(tree, (n) => n.props?.className === 'candidateMinorLvSelect')[0];
    assert.equal(minorSelect.props.value, '13.6');

    tree = harness.render({
      songDatabase: buddiesDb,
      ratingData: lowFloorRatingData,
      isCurrentVersion: true,
    });
    minorSelect = findElements(tree, (n) => n.props?.className === 'candidateMinorLvSelect')[0];
    assert.equal(minorSelect.props.value, '--', 'Stale 13.6 minor level must clear in BUDDiES 13+');
    table = findElements(tree, (n) => n.type === ChartRecordsTable)[0];
    assert.ok(
      table.props.records.some((r) => r.songName === 'Lv137'),
      'Cleared stale minor level must show 13.7+ candidates in BUDDiES 13+',
    );

    // 4) Select low level '11' when minRating is low, then raise minRating so '11' vanishes from levels
    const veryLowRatingData = {
      ...lowFloorRatingData,
      newChartRecords: [
        makeRecord('TopLow', 11.0, 95.0, 180),
        makeRecord('Lv140', 14.0, 99.0, 290),
      ],
      newTopChartsCount: 1,
    };
    tree = harness.render({
      songDatabase: circleDb,
      ratingData: veryLowRatingData,
      isCurrentVersion: true,
    });
    lvSelect = findElements(tree, (n) => n.props?.className === 'candidateLvSelect')[0];
    lvSelect.props.onChange({currentTarget: {value: '11'}});

    tree = harness.render({
      songDatabase: circleDb,
      ratingData: veryLowRatingData,
      isCurrentVersion: true,
    });
    lvSelect = findElements(tree, (n) => n.props?.className === 'candidateLvSelect')[0];
    assert.equal(lvSelect.props.value, '11');

    const highRatingData = {
      ...lowFloorRatingData,
      newChartRecords: [
        makeRecord('TopHigh', 14.0, 100.5, 315),
        makeRecord('Lv145', 14.5, 99.0, 300),
      ],
      newTopChartsCount: 1,
    };
    tree = harness.render({
      songDatabase: circleDb,
      ratingData: highRatingData,
      isCurrentVersion: true,
    });
    lvSelect = findElements(tree, (n) => n.props?.className === 'candidateLvSelect')[0];
    assert.equal(lvSelect.props.value, '--', 'Vanished level 11 must fall back to "--"');
    assert.equal(
      findElements(tree, (n) => n.props?.className === 'candidateMinorLvSelect').length,
      0,
    );
    table = findElements(tree, (n) => n.type === ChartRecordsTable)[0];
    assert.ok(
      table.props.records.some((r) => r.songName === 'Lv145'),
      'After vanished level falls back, higher candidates must be shown',
    );
    harness.unmount();
  });
});

// ============================================================================
// 7. R4-5 (src/rating-calculator/components/RootComponent.tsx)
// ============================================================================
test('R4-5: rating-calculator RootComponent rejects malformed share query params without producing NaN rating', async () => {
  const songProps = [
    {
      name: 'FourDiffSong',
      genre: 'maimai',
      dx: 1,
      debut: 25,
      ico: 'abcd',
      lv: [4, 7, 10, 13.5], // 4 difficulties only (index 4 missing)
    },
    {
      name: 'ZeroLvSong',
      genre: 'maimai',
      dx: 1,
      debut: 25,
      ico: 'zero',
      lv: [4, 7, 10, 0], // lv[3] === 0
    },
  ];

  async function mountWithSearch(search) {
    const doc = createMockDocument([], {
      origin: 'https://vaporlocomotive-dev.github.io',
      pathname: '/mai-tools/rating-calculator/',
      search,
    });
    const storage = createMockStorage({
      magicVer25: JSON.stringify({value: songProps, expiration: Date.now() + 60000}),
    });

    let ratingOutputNode = null;
    await suppressConsole(['log', 'warn'], async () => {
      await withDomGlobals(
        {
          document: doc,
          localStorage: storage,
          fetch: async () => ({ok: false, status: 404, json: async () => ({}), text: async () => ''}),
        },
        async () => {
          const {RootComponent} = loadModule('rating-calculator/components/RootComponent.js');
          const {RatingOutput} = loadModule('rating-calculator/components/RatingOutput.js');
          const harness = createComponentHarness(RootComponent);
          harness.render();
          await new Promise((r) => setTimeout(r, 20));
          const tree = harness.render();
          ratingOutputNode = findElements(tree, (n) => n.type === RatingOutput)[0] ?? null;
          harness.unmount();
        },
      );
    });
    return ratingOutputNode;
  }

  // Sanity check: valid query params render RatingOutput with finite rating
  const validOut = await mountWithSearch('?gameVersion=25&si=abcd&ct=1&df=3&ac=100.5');
  assert.ok(validOut, 'Valid query params must produce RatingOutput');
  assert.equal(Number.isFinite(validOut.props.ratingData.newChartsRating), true);
  assert.ok(validOut.props.ratingData.newChartsRating > 0);

  // Malformed query params must all be rejected cleanly
  for (const [label, search] of [
    ['difficulty=4 on 4-diff song (missing props.lv[4])', '?gameVersion=25&si=abcd&ct=1&df=4&ac=100.5'],
    ['difficulty=9 out of range', '?gameVersion=25&si=abcd&ct=1&df=9&ac=100.5'],
    ['invalid chartType=2 (UTAGE)', '?gameVersion=25&si=abcd&ct=2&df=3&ac=100.5'],
    ['achievement > 101', '?gameVersion=25&si=abcd&ct=1&df=3&ac=105'],
    ['achievement < 0', '?gameVersion=25&si=abcd&ct=1&df=3&ac=-1'],
    ['achievement NaN', '?gameVersion=25&si=abcd&ct=1&df=3&ac=abc'],
    ['props.lv[difficulty] === 0', '?gameVersion=25&si=zero&ct=1&df=3&ac=100.5'],
  ]) {
    const out = await mountWithSearch(search);
    assert.equal(out, null, `Expected malformed share params to be rejected: ${label}`);
  }
});

// ============================================================================
// 8. R4-6 (src/common/rank-functions.ts + src/common/level-helper.ts)
// ============================================================================
test('R4-6: MIN_LEVEL === 1 is exported and calcRecommendedLevels never emits lv < 1', () => {
  const {MIN_LEVEL} = loadModule('common/level-helper.js');
  const {calcRecommendedLevels, getRankDefinitions} = loadModule('common/rank-functions.js');

  assert.equal(MIN_LEVEL, 1);
  const ranks = getRankDefinitions();
  for (const rating of [1, 10, 20]) {
    const recsByRank = calcRecommendedLevels(rating, ranks);
    for (const [rankTitle, recs] of Object.entries(recsByRank)) {
      for (const rec of recs) {
        assert.ok(
          rec.lv >= MIN_LEVEL,
          `Expected lv >= ${MIN_LEVEL} for rating=${rating}, rank=${rankTitle}, got lv=${rec.lv}`,
        );
      }
    }
  }
});

// ============================================================================
// 9. R4-7 (src/common/infra/magic-api.ts)
// ============================================================================
test('R4-7: MagicApi.loadMagic preserves expiredValue and does not overwrite cache on invalid/non-array/empty HTTP 200', async () => {
  const {MagicApi} = loadModule('common/infra/magic-api.js');

  const expiredSongs = [
    {name: 'CachedSong', genre: 'maimai', dx: 1, debut: 25, lv: [4, 7, 10, 13.5]},
  ];
  const expiredEntry = JSON.stringify({value: expiredSongs, expiration: Date.now() - 1000});

  const badResponses = [
    {
      label: 'HTTP 200 HTML error page (invalid JSON)',
      res: {
        ok: true,
        async json() {
          throw new SyntaxError('Unexpected token < in JSON');
        },
      },
    },
    {
      label: 'HTTP 200 non-array JSON {}',
      res: {
        ok: true,
        async json() {
          return {};
        },
      },
    },
    {
      label: 'HTTP 200 empty array []',
      res: {
        ok: true,
        async json() {
          return [];
        },
      },
    },
  ];

  await suppressConsole(['warn'], async () => {
    for (const {label, res} of badResponses) {
      const storage = createMockStorage({magicVer25: expiredEntry});
      await withDomGlobals(
        {
          localStorage: storage,
          fetch: async () => res,
        },
        async () => {
          const api = new MagicApi();
          const songs = await api.loadMagic(25);
          assert.deepEqual(songs, expiredSongs, `Expected expiredValue preserved for ${label}`);
          const stored = JSON.parse(storage.getItem('magicVer25'));
          assert.deepEqual(
            stored.value,
            expiredSongs,
            `Cache must not be overwritten with [] for ${label}`,
          );
        },
      );
    }
  });
});

// ============================================================================
// 10. R4-8 (src/plate-progress/PlateProgressDetail.tsx)
// ============================================================================
test('R4-8: PlateProgressDetail clears stale Re:MASTER and stale plateType selections on version switch', () => {
  const {PlateProgressDetail} = loadModule('plate-progress/PlateProgressDetail.js');
  const {PlateProgressTable} = loadModule('plate-progress/PlateProgressTable.js');
  const {ChartRecordTable} = loadModule('plate-progress/ChartRecordTable.js');

  const versionWithRemasterAndClear = {
    version_name: 'VER_A',
    dx_songs: ['SongA'],
    std_songs: [],
    dx_remaster_songs: ['SongA'],
    std_remaster_songs: [],
    plate_name: {CLEAR: '覇者', FC: '極', SSS: '将', AP: '神', FSD: '舞舞'},
  };
  const versionWithoutRemaster = {
    version_name: 'VER_B',
    dx_songs: ['SongB'],
    std_songs: [],
    dx_remaster_songs: [],
    std_remaster_songs: [],
    plate_name: {CLEAR: '覇者', FC: '極', SSS: '将', AP: '神', FSD: '舞舞'},
  };
  const versionWithoutClearPlate = {
    version_name: 'VER_C',
    dx_songs: ['SongC'],
    std_songs: [],
    dx_remaster_songs: ['SongC'],
    std_remaster_songs: [],
    plate_name: {FC: '極', SSS: '将', AP: '神', FSD: '舞舞'},
  };
  const playerScores = [
    {
      songName: 'SongA',
      genre: 'maimai',
      chartType: 1,
      difficulty: 4, // Re:MASTER
      level: 14.0,
      achievement: 100.5,
      fcap: 'FC',
      sync: null,
      version: 25,
      dxscore: null,
    },
  ];

  const harness = createComponentHarness(PlateProgressDetail);

  // Select CLEAR + Re:MASTER on VER_A
  let tree = harness.render({versionInfo: versionWithRemasterAndClear, playerScores});
  const progressTable = findElements(tree, (n) => n.type === PlateProgressTable)[0];
  progressTable.props.selectPlateAndDifficulty('CLEAR', 4);

  tree = harness.render({versionInfo: versionWithRemasterAndClear, playerScores});
  let recordTable = findElements(tree, (n) => n.type === ChartRecordTable)[0];
  assert.equal(recordTable.props.d, 4);
  assert.equal(recordTable.props.plateType, 'CLEAR');
  assert.ok(
    renderToStaticMarkup(recordTable).includes('Re:MASTER</span> scores for'),
    'Expected Re:MASTER table on version with Re:MASTER songs',
  );

  // Switch to VER_B (0 Re:MASTER songs): must NOT render empty "Re:MASTER scores for ..." table
  tree = harness.render({versionInfo: versionWithoutRemaster, playerScores});
  recordTable = findElements(tree, (n) => n.type === ChartRecordTable)[0];
  assert.equal(recordTable.props.d, null);
  const htmlB = renderToStaticMarkup(recordTable);
  assert.equal(htmlB.includes('Re:MASTER'), false);
  assert.equal(htmlB.includes('scores for'), false);
  assert.equal(htmlB, '');

  // Switch to VER_C (has Re:MASTER songs, but lacks CLEAR in plate_name): must NOT render table
  tree = harness.render({versionInfo: versionWithoutClearPlate, playerScores});
  recordTable = findElements(tree, (n) => n.type === ChartRecordTable)[0];
  assert.equal(recordTable.props.plateType, null);
  assert.equal(renderToStaticMarkup(recordTable), '');
  harness.unmount();
});

// ============================================================================
// 11. R4-9 (src/common/fetch-friend-score.ts & src/common/fetch-score-util.ts)
// ============================================================================
test('R4-9: fetchFriendScores/Full return [] on UTAGE; getPlayerGrade skips non-grade icons; getFriendDxStar handles empty/invalid src', async () => {
  const {fetchFriendScores, fetchFriendScoresFull} = loadModule('common/fetch-friend-score.js');
  const {getPlayerGrade, getFriendDxStar} = loadModule('common/fetch-score-util.js');
  const {SongDatabase} = loadModule('common/song-props.js');

  await withDomGlobals({}, async () => {
    const db = new SongDatabase(25, 'jp', false);
    assert.deepEqual(await fetchFriendScores('f1', 5, db), []);
    assert.deepEqual(await fetchFriendScoresFull('f1', 5, db, true), []);
  });

  // Helper supporting CSS [src*="grade_"] sibling selector accurately on a container
  const makeProfileContainer = (imgs) => {
    const container = new MockElement('div', {}, [
      new MockElement('div', {className: 'user_data_block_line'}),
      ...imgs,
    ]);
    const origQuerySelector = container.querySelector.bind(container);
    container.querySelector = (sel) => {
      if (sel === '.user_data_block_line ~ img.h_25[src*="grade_"]') {
        const siblings = container.children;
        const lineIdx = siblings.findIndex((c) => c.classList.contains('user_data_block_line'));
        if (lineIdx < 0) return null;
        return (
          siblings
            .slice(lineIdx + 1)
            .find(
              (c) =>
                c.tagName === 'IMG' &&
                c.classList.contains('h_25') &&
                typeof c.src === 'string' &&
                c.src.includes('grade_'),
            ) ?? null
        );
      }
      return origQuerySelector(sel);
    };
    return container;
  };

  withDomGlobals({}, () => {
    const nonGradeOnly = makeProfileContainer([
      new MockImageElement({
        className: 'h_25',
        src: 'https://maimaidx.jp/maimai-mobile/img/course_rank_01.png',
      }),
    ]);
    assert.equal(getPlayerGrade(nonGradeOnly), null);

    // Guard check even if selector somehow returned a non-grade image
    const fallbackContainer = {
      querySelector: () =>
        new MockImageElement({
          className: 'h_25',
          src: 'https://maimaidx.jp/maimai-mobile/img/course_rank_01.png',
        }),
    };
    assert.equal(getPlayerGrade(fallbackContainer), null);

    const withGrade = makeProfileContainer([
      new MockImageElement({
        className: 'h_25',
        src: 'https://maimaidx.jp/maimai-mobile/img/course_rank_01.png',
      }),
      new MockImageElement({
        className: 'h_25',
        src: 'https://maimaidx.jp/maimai-mobile/img/grade_05.png',
      }),
    ]);
    assert.equal(getPlayerGrade(withGrade), '05');
  });

  // getFriendDxStar returns 0 for empty or invalid img.src instead of throwing TypeError
  const makeDxRow = (src) =>
    new MockElement('div', {}, [
      new MockElement('table', {}, [
        new MockElement('tr', {}, [
          new MockElement('td', {}, [new MockImageElement({src})]),
        ]),
      ]),
    ]);

  suppressConsole(['warn'], () => {
    const blankDoc = createMockDocument([], {origin: 'https://maimaidx.jp'});
    blankDoc.location.href = 'about:blank';
    withDomGlobals({document: blankDoc}, () => {
      assert.equal(getFriendDxStar(makeDxRow('')), 0);
      assert.equal(getFriendDxStar(makeDxRow('not a valid url://[')), 0);
      assert.equal(getFriendDxStar(makeDxRow('https://maimaidx.jp/img/icon_dxstar_4.png')), 4);
    });
  });
});

// ============================================================================
// 12. R4-10 (src/scripts/score-converter.ts & src/chart-info/main.ts)
// ============================================================================
test('R4-10: score-converter preserves TRACK 10/20 and strips leading zero; chart-info parses TRACK 10 and avoids finaleMaxAchv float underflow', () => {
  const makePlaylogDetailDoc = (trackText) =>
    createMockDocument(
      [
        new MockElement('div', {className: 'playlog_top_container'}, [
          new MockImageElement({
            className: 'playlog_diff',
            src: 'https://maimaidx.jp/maimai-mobile/img/diff_master.png',
          }),
          new MockElement('div', {className: 'sub_title'}, [
            new MockElement('span', {className: 'f_b'}, [new MockText(trackText)]),
            new MockElement('span', {}, [new MockText('2026/04/19 12:34')]),
          ]),
        ]),
        new MockElement('div', {className: 'basic_block break'}, [new MockText('TrackSong')]),
        new MockElement('div', {className: 'playlog_achievement_txt'}, [new MockText('100.5000%')]),
        new MockElement('div', {className: 'playlog_notes_detail'}, [
          new MockText('100\t0\t0\t0\n10\t0\t0\t0\n5\t0\t0\t0\n2\t0\t0\t0'),
        ]),
        new MockElement('div', {className: 'col2'}, [
          new MockElement('div', {className: 'playlog_score_block'}, [
            new MockElement('div', {className: 'white'}, [new MockText('117/117')]),
          ]),
        ]),
        new MockElement('div', {className: 'playlog_result_innerblock'}, [
          new MockElement('div', {className: 'playlog_score_block'}, [
            new MockElement('div', {className: 'w_80'}, [new MockText('DX SCORE')]),
            new MockText('300 / 351'),
          ]),
          new MockImageElement({src: 'https://maimaidx.jp/maimai-mobile/img/playlog/fc_dummy.png'}),
          new MockImageElement({src: 'https://maimaidx.jp/maimai-mobile/img/playlog/fs_dummy.png'}),
        ]),
        new MockElement('div', {className: 'playlog_rating_detail_block'}),
      ],
      {origin: 'https://maimaidx.jp', pathname: '/maimai-mobile/record/playlogDetail/'},
    );

  for (const [inputTrack, expectedTrack] of [
    ['TRACK 10', 'TRACK 10'],
    ['TRACK 20', 'TRACK 20'],
    ['TRACK 01', 'TRACK 1'],
  ]) {
    const doc = makePlaylogDetailDoc(inputTrack);
    withDomGlobals({document: doc}, () => {
      loadModule('scripts/score-converter.js', {fresh: true});
      const link = doc.getElementById('openClassicLayout');
      assert.ok(link, `Expected #openClassicLayout link for ${inputTrack}`);
      const qp = new URL(link.href).searchParams;
      assert.equal(qp.get('tk'), expectedTrack);
    });
  }

  // chart-info helper
  const makeChartInfoDoc = ({inputText = '', search = ''} = {}) =>
    createMockDocument(
      [
        new MockElement('div', {id: 'inputContainer'}, [
          new MockElement('textarea', {className: 'input', value: inputText}),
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
              new MockElement('tr', {className: 'touchRow'}, [
                new MockElement('th', {className: 'touch touchCell'}, [new MockText('TOUCH')]),
                new MockElement('td', {id: 'touchCount'}),
                new MockElement('td', {id: 'pctPerTouch'}),
              ]),
              new MockElement('tr', {}, [new MockElement('td', {id: 'breakCount'})]),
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
      {origin: 'https://vaporlocomotive-dev.github.io', pathname: '/mai-tools/chart-info/', search},
    );

  // chart-info parses TRACK 10 and date into query params
  const track10Input = [
    'TRACK 10  2026/04/19 12:34',
    'TenTrackSong',
    '100.5000%',
    '85 0 0 0 0',
    '0 0 0 0 0',
    '0 0 0 0 0',
    '0 0 0 0 0',
    '23 0 0 0 0',
  ].join('\n');
  const parseDoc = makeChartInfoDoc({inputText: track10Input});
  const assignedUrls = [];
  parseDoc.location.assign = (url) => assignedUrls.push(url);
  suppressConsole(['log'], () => {
    withDomGlobals({document: parseDoc}, () => {
      loadModule('chart-info/main.js', {fresh: true});
      parseDoc.getElementById('analyze').dispatchEvent({type: 'click', preventDefault() {}});
    });
  });
  assert.equal(assignedUrls.length, 1);
  const parsedQp = new URL(assignedUrls[0]).searchParams;
  assert.equal(parsedQp.get('tk'), 'TRACK 10');
  assert.ok(parsedQp.get('dt') && !isNaN(parseInt(parsedQp.get('dt'), 10)));

  // chart-info computes exact finaleMaxAchv without IEEE-754 floor underflow:
  // tap=85 (42500) + break=23 (57500) => totalBaseScore=100000 => 100 + 2.30 = 102.30%
  // (old formula computed Math.floor((100*100*23/100000)*100)/100 = 2.29 => 102.29%)
  const mathDoc = makeChartInfoDoc({
    search: '?st=ExactBreak&nd=85-0-0-0_0-0-0-0_0-0-0-0_23-0-0-0',
  });
  withDomGlobals({document: mathDoc}, () => {
    loadModule('chart-info/main.js', {fresh: true});
    assert.equal(mathDoc.getElementById('finaleMaxAchv').innerText, '102.30%');
  });
});

// ============================================================================
// 13. R4-11 (src/scripts/song-detail-helper.ts & src/scripts/score-sort.ts)
// ============================================================================
test('R4-11: song-detail-helper & score-sort preserve UTAGE "?" level and re-running score-sort on dual-chart rows does not throw', async () => {
  // 1) song-detail-helper on UTAGE page
  const utageLvCell = new MockElement('td', {className: 'music_lv_back'}, [new MockText('?')]);
  const detailDoc = createMockDocument(
    [
      new MockElement('div', {className: 'music_utage_btn'}),
      new MockElement('div', {className: 'm_5 f_15 break'}, [new MockText('Utage Song')]),
      new MockElement('table', {className: 'music_detail_table'}, [
        new MockElement('tr', {}, [utageLvCell]),
      ]),
    ],
    {origin: 'https://maimaidx.jp', pathname: '/maimai-mobile/record/musicDetail/'},
  );
  let detailFetched = false;
  await withDomGlobals(
    {
      document: detailDoc,
      fetch: async () => {
        detailFetched = true;
        return {ok: false, text: async () => '{}'};
      },
    },
    async () => {
      loadModule('scripts/song-detail-helper.js', {fresh: true});
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(utageLvCell.innerText, '?', 'UTAGE "?" level must not be overwritten with "1?"');
      assert.equal(utageLvCell.dataset.inlv, undefined);
      assert.equal(detailFetched, false, 'UTAGE song-detail-helper must skip internal level fetch');
    },
  );

  // 2) score-sort on UTAGE page (?diff=10)
  const utageLvBlock = new MockElement('div', {className: 'music_lv_block'}, [new MockText('?')]);
  const utageScoreDoc = createMockDocument(
    [
      new MockElement('div', {className: 'main_wrapper t_c'}, [
        new MockElement('div', {className: 'screw_block m_15'}, [new MockText('UTAGE')]),
        new MockElement('div', {className: 'w_450 m_15 p_r f_0'}, [
          new MockElement('div', {className: 'pointer music_utage_score_back'}, [
            utageLvBlock,
            new MockElement('div', {className: 'music_name_block'}, [new MockText('Utage Song')]),
            new MockElement('div', {className: 'music_score_block'}, [new MockText('100.0000%')]),
          ]),
        ]),
      ]),
    ],
    {origin: 'https://maimaidx.jp', pathname: '/maimai-mobile/record/musicGenre/search/', search: '?diff=10'},
  );
  let sortFetched = false;
  await withDomGlobals(
    {
      document: utageScoreDoc,
      fetch: async () => {
        sortFetched = true;
        return {ok: false, text: async () => '{}'};
      },
    },
    async () => {
      loadModule('scripts/score-sort.js', {fresh: true});
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(utageLvBlock.innerText, '?', 'UTAGE score-sort must not overwrite "?" with "1?"');
      assert.equal(sortFetched, false, 'UTAGE score-sort must skip internal level lookup');
      const inLvAsc = utageScoreDoc.getElementsByClassName('option_InLvAsc')[0];
      assert.ok(inLvAsc.classList.contains('d_n'), 'Internal level sort option must stay hidden on UTAGE');
    },
  );

  // 3) Re-running score-sort on dual-chart rows after one icon has been removed must not throw
  const stdIcon = new MockImageElement({
    className: 'music_kind_icon_standard',
    src: 'https://maimaidx.jp/img/music_standard.png',
  });
  stdIcon.onclick = () => {};
  const dxIcon = new MockImageElement({
    className: 'music_kind_icon_dx',
    src: 'https://maimaidx.jp/img/music_dx.png',
  });
  const dualRow = new MockElement('div', {className: 'w_450 m_15 p_r f_0', id: 'sta_123'}, [
    new MockElement('div', {className: 'pointer music_master_score_back'}, [
      new MockElement('div', {className: 'music_lv_block'}, [new MockText('13')]),
      new MockElement('div', {className: 'music_name_block'}, [new MockText('Dual Song')]),
      new MockElement('div', {className: 'music_score_block'}, [new MockText('100.0000%')]),
    ]),
    stdIcon,
    dxIcon,
  ]);
  // Support comma-separated selector on dualRow to verify surviving icon normalization on both runs
  const origDualQuery = dualRow.querySelector.bind(dualRow);
  dualRow.querySelector = (sel) => {
    if (sel.includes(',')) {
      for (const part of sel.split(',')) {
        const hit = origDualQuery(part.trim());
        if (hit) return hit;
      }
      return null;
    }
    return origDualQuery(sel);
  };
  const dualDoc = createMockDocument(
    [
      new MockElement('div', {className: 'main_wrapper t_c'}, [
        new MockElement('div', {className: 'screw_block m_15'}, [new MockText('maimai')]),
        dualRow,
      ]),
    ],
    {origin: 'https://maimaidx.jp', pathname: '/maimai-mobile/record/musicGenre/search/', search: '?diff=3'},
  );
  const storage = createMockStorage({
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
    magicVer25: JSON.stringify({value: [], expiration: Date.now() + 60000}),
  });

  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: dualDoc,
        localStorage: storage,
        fetch: async () => ({ok: false, status: 404, json: async () => ({}), text: async () => ''}),
      },
      async () => {
        assert.doesNotThrow(() => loadModule('scripts/score-sort.js', {fresh: true}));
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(dualRow.querySelector('.music_kind_icon_dx'), null);
        assert.equal(stdIcon.className, 'music_kind_icon');
        assert.equal(stdIcon.onclick, null);

        // Second run after dxIcon is already removed must not throw
        assert.doesNotThrow(() => loadModule('scripts/score-sort.js', {fresh: true}));
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(stdIcon.className, 'music_kind_icon');
      },
    );
  });
});

// ============================================================================
// 14. R4-13 (src/rating-visualizer/RecommendedLevels.tsx)
// ============================================================================
test('R4-13: RecommendedLevels rejects negative targetRating and allows clearing controlled input', () => {
  // Negative query param and negative localStorage pref fall back to DEFAULT_TARGET_RATING (12000)
  const negDoc = createMockDocument([], {
    origin: 'https://vaporlocomotive-dev.github.io',
    pathname: '/mai-tools/rating-visualizer/',
    search: '?targetRating=-500',
  });
  const negStorage = createMockStorage({targetRating: '-250'});
  withDomGlobals({document: negDoc, localStorage: negStorage}, () => {
    const {RecommendedLevels} = loadModule('rating-visualizer/RecommendedLevels.js');
    const {LangContext} = loadModule('common/lang-react.js');
    const html = renderToStaticMarkup(
      React.createElement(
        LangContext.Provider,
        {value: 'en-US'},
        React.createElement(RecommendedLevels),
      ),
    );
    assert.ok(
      html.includes('value="12000"'),
      `Expected fallback to DEFAULT_TARGET_RATING 12000, got: ${html}`,
    );
  });

  // Clearing the controlled input is allowed without snapping back, and valid positive input updates targetRating & localStorage
  const cleanDoc = createMockDocument([], {
    origin: 'https://vaporlocomotive-dev.github.io',
    pathname: '/mai-tools/rating-visualizer/',
    search: '',
  });
  const storage = createMockStorage();
  withDomGlobals({document: cleanDoc, localStorage: storage}, () => {
    const {RecommendedLevels} = loadModule('rating-visualizer/RecommendedLevels.js');
    const {LangContext} = loadModule('common/lang-react.js');
    const harness = createComponentHarness(
      RecommendedLevels,
      new Map([[LangContext, 'en-US']]),
    );
    let tree = harness.render();
    let input = findElements(tree, (n) => n.type === 'input')[0];
    assert.equal(input.props.value, '12000');

    // Clear input -> must stay "" and must not write invalid value to localStorage
    input.props.onChange({currentTarget: {value: ''}});
    tree = harness.render();
    input = findElements(tree, (n) => n.type === 'input')[0];
    assert.equal(input.props.value, '', 'Clearing input must remain empty instead of snapping back');
    assert.equal(storage.getItem('targetRating'), null);

    // Valid positive input -> updates input value and localStorage
    input.props.onChange({currentTarget: {value: '15000'}});
    tree = harness.render();
    input = findElements(tree, (n) => n.type === 'input')[0];
    assert.equal(input.props.value, '15000');
    assert.equal(storage.getItem('targetRating'), '15000');
    harness.unmount();
  });
});

// ============================================================================
// 15. R4-14 (src/scripts/album-download-helper.ts)
// ============================================================================
test('R4-14: album-download-helper rejects non-OK HTTP and text/html responses cleanly and links valid image/jpeg blobs', async () => {
  const makePhotoRow = (title, src) => {
    const blackBlock = new MockElement('div', {className: 'black_block'}, [new MockText(title)]);
    const row = new MockElement('div', {className: 'music_master_score_back'}, [
      new MockElement('div', {className: 'block_info'}, [new MockText('2026/04/19 12:00')]),
      blackBlock,
      new MockImageElement({className: 'w_430', src}),
    ]);
    return {row, blackBlock};
  };

  const rejections = [];
  const onRejection = (err) => rejections.push(err);
  process.on('unhandledRejection', onRejection);

  try {
    await suppressConsole(['warn'], async () => {
      // 1) Non-OK HTTP response (404) -> no link created, no unhandledRejection
      const notFound = makePhotoRow('Missing Photo', 'https://maimaidx.jp/missing.jpg');
      let objectUrlCalls = 0;
      await withDomGlobals(
        {
          document: createMockDocument([notFound.row]),
          fetch: async () => ({
            ok: false,
            status: 404,
            blob: async () => new Blob(['not found'], {type: 'image/jpeg'}),
          }),
          URL: createFakeURL(() => {
            objectUrlCalls += 1;
            return 'blob:should-not-create';
          }),
        },
        async () => {
          loadModule('scripts/album-download-helper.js', {fresh: true});
          await new Promise((r) => setTimeout(r, 30));
          assert.equal(notFound.blackBlock.getElementsByTagName('a').length, 0);
          assert.equal(objectUrlCalls, 0);
        },
      );

      // 2) HTTP 200 text/html blob -> no link created, no unhandledRejection
      const htmlBlob = makePhotoRow('Html Error Photo', 'https://maimaidx.jp/error.jpg');
      await withDomGlobals(
        {
          document: createMockDocument([htmlBlob.row]),
          fetch: async () => ({
            ok: true,
            status: 200,
            blob: async () => new Blob(['<html>login</html>'], {type: 'text/html'}),
          }),
          URL: createFakeURL(() => {
            objectUrlCalls += 1;
            return 'blob:should-not-create';
          }),
        },
        async () => {
          loadModule('scripts/album-download-helper.js', {fresh: true});
          await new Promise((r) => setTimeout(r, 30));
          assert.equal(htmlBlob.blackBlock.getElementsByTagName('a').length, 0);
          assert.equal(objectUrlCalls, 0);
        },
      );

      // 3) Valid ok: true image/jpeg blob -> creates download link with blob: href
      const valid = makePhotoRow('Valid Photo', 'https://maimaidx.jp/valid.jpg');
      await withDomGlobals(
        {
          document: createMockDocument([valid.row]),
          fetch: async () => ({
            ok: true,
            status: 200,
            blob: async () => new Blob(['jpeg-bytes'], {type: 'image/jpeg'}),
          }),
          URL: createFakeURL(() => {
            objectUrlCalls += 1;
            return 'blob:valid-jpeg';
          }),
        },
        async () => {
          loadModule('scripts/album-download-helper.js', {fresh: true});
          await new Promise((r) => setTimeout(r, 30));
          const links = valid.blackBlock.getElementsByTagName('a');
          assert.equal(links.length, 1);
          assert.equal(links[0].href, 'blob:valid-jpeg');
          assert.equal(objectUrlCalls, 1);
        },
      );
    });
  } finally {
    process.off('unhandledRejection', onRejection);
  }
  assert.equal(rejections.length, 0, `Unexpected unhandledRejection: ${rejections[0]}`);
});

// ============================================================================
// 16. R4-15 (src/classic-layout/)
// ============================================================================
test('R4-15: classic-layout guards all-zero notes, invalid ?dt/?ac params, and empty rankImage title', () => {
  const {parseJudgements} = loadModule('classic-layout/parser.js');
  const {calculateScoreInfo} = loadModule('classic-layout/scoreCalc.js');
  const {RootComponent} = loadModule('classic-layout/components/RootComponent.js');
  const {ScorePage} = loadModule('classic-layout/components/ScorePage.js');

  function assertAllFinite(val, pathLabel) {
    if (typeof val === 'number') {
      assert.equal(Number.isFinite(val), true, `Expected finite number at ${pathLabel}, got ${val}`);
    } else if (val instanceof Map) {
      for (const [k, v] of val.entries()) {
        assertAllFinite(v, `${pathLabel}.get(${String(k)})`);
      }
    } else if (val && typeof val === 'object') {
      for (const [k, v] of Object.entries(val)) {
        assertAllFinite(v, `${pathLabel}.${k}`);
      }
    }
  }

  suppressConsole(['log', 'warn'], () => {
    for (const raw of [
      '0-0-0-0_0-0-0-0_0-0-0-0_0-0-0-0',
      '0-0-0-0-0_0-0-0-0-0_0-0-0-0-0_0-0-0-0-0_0-0-0-0-0',
    ]) {
      const info = calculateScoreInfo(parseJudgements(raw), 0);
      assertAllFinite(info.finaleAchievement, 'finaleAchievement');
      assertAllFinite(info.maxFinaleScore, 'maxFinaleScore');
      assertAllFinite(info.dxAchvPerType, 'dxAchvPerType');
      assertAllFinite(info.achvLossDetail, 'achvLossDetail');
      assertAllFinite(info.pctPerNoteType, 'pctPerNoteType');
    }
  });

  // ?dt=abc and out-of-range numeric ?dt fall back cleanly without NaN-NaN-NaN
  suppressConsole(['log', 'warn'], () => {
    for (const dt of ['abc', '99999999999999999']) {
      const dtDoc = createMockDocument([], {
        origin: 'https://vaporlocomotive-dev.github.io',
        pathname: '/mai-tools/classic-layout/',
        search: `?dt=${dt}&ac=100.0`,
      });
      withDomGlobals({document: dtDoc}, () => {
        const html = renderToStaticMarkup(React.createElement(RootComponent));
        assert.equal(html.includes('NaN-NaN-NaN'), false, `Unexpected NaN date for dt=${dt}: ${html}`);
        assert.equal(html.includes('Failed to parse input'), false);
      });
    }
  });

  // ?ac=abc renders error without NaN％
  suppressConsole(['log', 'warn', 'error'], () => {
    const acDoc = createMockDocument([], {
      origin: 'https://vaporlocomotive-dev.github.io',
      pathname: '/mai-tools/classic-layout/',
      search: '?ac=abc',
    });
    withDomGlobals({document: acDoc}, () => {
      const html = renderToStaticMarkup(React.createElement(RootComponent));
      assert.ok(html.includes('Failed to parse input'), `Expected error message, got: ${html}`);
      assert.equal(html.includes('NaN'), false, `Unexpected NaN in error output: ${html}`);
    });
  });

  // rankImage postMessage with title: '' is ignored, while non-empty title is accepted
  suppressConsole(['log', 'warn'], () => {
    const opener = {postMessage() {}};
    const listeners = [];
    const doc = createMockDocument([], {
      origin: 'https://vaporlocomotive-dev.github.io',
      pathname: '/mai-tools/classic-layout/',
      search: '?ac=100.5',
    });
    const win = {
      location: doc.location,
      localStorage: createMockStorage(),
      origin: doc.location.origin,
      opener,
      addEventListener(type, fn) {
        if (type === 'message') listeners.push(fn);
      },
      removeEventListener(type, fn) {
        const i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      },
    };
    let createdCount = 0;
    withDomGlobals(
      {
        document: doc,
        window: win,
        URL: createFakeURL(() => `blob:rank-${++createdCount}`),
      },
      () => {
        const harness = createComponentHarness(RootComponent);
        harness.render();
        assert.equal(listeners.length, 1);

        // Empty title must be ignored
        listeners[0]({
          origin: 'https://maimaidx.jp',
          source: opener,
          data: {action: 'rankImage', title: '', img: new Blob(['png'], {type: 'image/png'})},
        });
        let tree = harness.render();
        let scorePage = findElements(tree, (n) => n.type === ScorePage)[0];
        assert.equal(createdCount, 0, 'Empty rankImage title must not create object URL');
        assert.equal(scorePage.props.rankImg.has(''), false);

        // Non-empty title is accepted
        listeners[0]({
          origin: 'https://maimaidx.jp',
          source: opener,
          data: {action: 'rankImage', title: 'SSS+', img: new Blob(['png'], {type: 'image/png'})},
        });
        tree = harness.render();
        scorePage = findElements(tree, (n) => n.type === ScorePage)[0];
        assert.equal(createdCount, 1);
        assert.equal(scorePage.props.rankImg.get('SSS+'), 'blob:rank-1');
        harness.unmount();
      },
    );
  });
});

// ============================================================================
// 17. R4-16 (src/common/net-helpers.ts, src/common/util.ts, src/common/song-name-helper.ts)
// ============================================================================
test('R4-16: fetchGameVersion ignores non-numeric option & throwing storage; parseSongList/fetchSongGenre handle missing idx and elements', async () => {
  const {fetchGameVersion} = loadModule('common/net-helpers.js');
  const {LATEST_VERSION} = loadModule('common/game-version.js');
  const {fetchAllSongs} = loadModule('common/util.js');
  const {fetchSongGenre, getCachedSongGenre} = loadModule('common/song-name-helper.js');

  await suppressConsole(['log', 'warn'], async () => {
    // 1) fetchGameVersion ignores <option value="all">, does NOT cache "NaN", and falls back to LATEST_VERSION
    const allOptionDoc = createMockDocument([
      new MockSelectElement({name: 'version'}, [
        new MockOptionElement({value: 'all'}, [new MockText('ALL')]),
      ]),
    ]);
    const storage = createMockStorage();
    await withDomGlobals({document: allOptionDoc, localStorage: storage}, async () => {
      const ver = await fetchGameVersion(allOptionDoc, false);
      assert.equal(ver, LATEST_VERSION);
      assert.equal(storage.getItem('MaiToolsGameVer'), null, 'Must not cache "NaN"');
      assert.equal(storage.getItem('MaiToolsGameVerExpire'), null);
    });

    // 2) fetchGameVersion handles throwing localStorage without crashing
    const validOptionDoc = createMockDocument([
      new MockSelectElement({name: 'version'}, [
        new MockOptionElement({value: '25'}, [new MockText('CiRCLE')]),
      ]),
    ]);
    const throwingStorage = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
      removeItem() {
        throw new Error('SecurityError');
      },
    };
    await withDomGlobals({document: validOptionDoc, localStorage: throwingStorage}, async () => {
      const ver = await fetchGameVersion(validOptionDoc, false);
      assert.equal(ver, 25);
    });

    // 3) parseSongList (via fetchAllSongs) skips fetchSongGenre for 'Link' when idx === null
    const linkRowWithoutForm = new MockElement('div', {className: 'w_450 m_15 f_0'}, [
      new MockElement('div', {className: 'music_name_block'}, [new MockText('Link')]),
      new MockImageElement({
        className: 'music_kind_icon',
        src: 'https://maimaidx.jp/maimai-mobile/img/music_standard.png',
      }),
    ]);
    const listDoc = createMockDocument([linkRowWithoutForm]);
    let genreFetchCount = 0;
    await withDomGlobals(
      {
        document: listDoc,
        fetch: async () => {
          genreFetchCount += 1;
          return {ok: true, text: async () => ''};
        },
      },
      async () => {
        const songs = await fetchAllSongs(listDoc);
        assert.equal(genreFetchCount, 0, 'Must skip fetchSongGenre when idx is null');
        assert.deepEqual(songs, [{dx: 0, name: 'Link', genre: ''}]);
      },
    );

    // 4) fetchSongGenre returns '' safely on empty idx and missing elements without caching ''
    let detailCalls = 0;
    const missingDom = createMockDocument([]);
    const validDom = createMockDocument([
      new MockElement('div', {className: 'm_5 f_15 break'}, [new MockText('Link')]),
      new MockElement('div', {className: 't_r blue'}, [new MockText('niconico')]),
    ]);
    await withDomGlobals(
      {
        fetch: async () => {
          detailCalls += 1;
          return {ok: true, text: async () => String(detailCalls)};
        },
        DOMParser: class {
          parseFromString(callNum) {
            return callNum === '1' ? missingDom : validDom;
          }
        },
      },
      async () => {
        // Empty idx -> returns '' without fetching
        assert.equal(await fetchSongGenre(''), '');
        assert.equal(detailCalls, 0);

        // Missing .m_5.f_15.break / .t_r.blue -> returns '' and does NOT cache ''
        const idx = 'r4-test-idx-missing';
        assert.equal(await fetchSongGenre(idx), '');
        assert.equal(detailCalls, 1);
        assert.equal(getCachedSongGenre(idx), undefined, 'Empty genre must not be cached');

        // Subsequent call with valid DOM fetches and caches properly
        assert.equal(await fetchSongGenre(idx), 'niconico');
        assert.equal(detailCalls, 2);
        assert.equal(getCachedSongGenre(idx), 'niconico');
      },
    );
  });
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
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

const repoRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '..',
);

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

function depsChanged(prev, next) {
  if (!prev || !next || prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i++) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

function createComponentHarness(Component, contextValues = new Map()) {
  const fn = typeof Component === 'function' ? Component : Component.type;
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
    useCallback(fnCb, deps) {
      const idx = cursor++;
      if (idx >= hooks.length || depsChanged(hooks[idx].deps, deps)) {
        hooks[idx] = {value: fnCb, deps};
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
      lastTree = fn(props);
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
// 1. Bookmarklet URL and input validation hardening
// ============================================================================

test('R7-01: sanitizeBookmarkletScriptUrl rejects traversal/query/hash and buildBookmarkletHref uses & for existing query', () => {
  const {sanitizeBookmarkletScriptUrl, buildBookmarkletHref} = loadModule('common/security.js');
  const base = 'https://vaporlocomotive-dev.github.io/mai-tools/';
  assert.equal(
    sanitizeBookmarkletScriptUrl(base, '/scripts/all-in-one.js'),
    'https://vaporlocomotive-dev.github.io/mai-tools/scripts/all-in-one.js',
  );
  for (const bad of [
    '/scripts/%2e%2e/%2e%2e/evil.js',
    '/scripts/%2E%2E/evil.js',
    '/scripts/..%2f..%2fevil.js',
    '/scripts\\..\\evil.js',
    '/scripts/all-in-one.js?x=1',
    '/scripts/all-in-one.js#frag',
    '/../evil.js',
    '/other/all-in-one.js',
  ]) {
    assert.throws(
      () => sanitizeBookmarkletScriptUrl(base, bad),
      /Invalid bookmarklet script path/,
      `Expected rejection for ${bad}`,
    );
  }
  const href = buildBookmarkletHref('https://vaporlocomotive-dev.github.io/mai-tools/scripts/all-in-one.js?x=1');
  assert.ok(href.includes('all-in-one.js?x=1&t='), href);
});

test('R7-02: validateGameVersion rejects non-integers while difficulty mapping rejects unknown names', () => {
  const {validateGameVersion} = loadModule('common/game-version.js');
  assert.equal(validateGameVersion(25.9, 18), 26);
  assert.equal(validateGameVersion('25.9', 18), 25);
  assert.equal(validateGameVersion(25, 18), 25);
  assert.equal(validateGameVersion('0', 0), 0);

  const {getDifficultyByName, getDifficultyForRecord} = loadModule('common/difficulties.js');
  assert.equal(getDifficultyByName('BASIC'), 0);
  assert.equal(getDifficultyByName('Re:MASTER'), 4);
  assert.equal(getDifficultyByName('remaster'), 4);
  assert.equal(getDifficultyByName('unknown'), null);
  const row = new MockElement('div', {}, [
    new MockImageElement({className: 'playlog_diff', src: 'https://maimaidx.jp/img/icon_diff_weird.png'}),
  ]);
  assert.equal(getDifficultyForRecord(row), null);

  const {getSongGenreFromImg} = loadModule('common/song-name-helper.js');
  assert.equal(getSongGenreFromImg('Link', ''), '');
  assert.equal(getSongGenreFromImg('Link', 'https://x/e90f79d9dcff84df.png'), 'niconico');
  assert.equal(getSongGenreFromImg('Other', 'https://x/e90f79d9dcff84df.png'), '');
});

// ============================================================================
// 2. Robust DOM/cache parsing
// ============================================================================

test('R7-03: DX score parser tolerates trailing whitespace text nodes and net-helpers guards missing containers', () => {
  const {getMyDxScoreInfo} = loadModule('common/fetch-self-score.js');
  withDomGlobals({}, () => {
    const t1 = new MockText('9,696 / 10,000');
    const t2 = new MockText('   ');
    // Spec-accurate DOM Text.wholeText spans all logically adjacent Text nodes
    t1.wholeText = '9,696 / 10,000   ';
    t2.wholeText = '9,696 / 10,000   ';
    const row = new MockElement('div', {}, [
      new MockElement('div', {className: 'music_score_block'}, [new MockText('100.0000%')]),
      new MockElement('div', {className: 'music_score_block'}, [t1, t2]),
    ]);
    const info = getMyDxScoreInfo(row);
    assert.equal(info.player, 9696);
    assert.equal(info.max, 10000);
    assert.equal(info.star, 4);
  });

  const {addLvToSongTitle} = loadModule('common/net-helpers.js');
  const emptyRow = new MockElement('div');
  withDomGlobals({document: createMockDocument()}, () => {
    assert.doesNotThrow(() => addLvToSongTitle(emptyRow, 3, '13.5'));
  });

  const row = new MockElement('div', {}, [
    new MockElement('div', {className: 'basic_block break'}, [
      new MockText('Song'),
      new MockImageElement({src: 'clear.png'}),
    ]),
  ]);
  withDomGlobals({document: createMockDocument()}, () => {
    addLvToSongTitle(row, 3, '13.5');
  });
  const block = row.querySelector('.basic_block.break');
  assert.ok(block.querySelector('.mai-tools-lv'));
  assert.equal(block.querySelector('img'), null);
});

test('R7-04: MagicApi rejects corrupt non-array cached values without throwing', async () => {
  const {MagicApi} = loadModule('common/infra/magic-api.js');
  const storage = createMockStorage({
    magicVer25: JSON.stringify({value: {corrupt: true}, expiration: Date.now() + 60000}),
  });
  await suppressConsole(['warn'], async () => {
    await withDomGlobals({localStorage: storage}, async () => {
      const songs = await new MagicApi().loadMagic(25);
      assert.deepEqual(songs, []);
      assert.equal(storage.getItem('magicVer25'), null);
    });
  });
});

// ============================================================================
// 3. Network/cache resilience
// ============================================================================

test('R7-05: score-converter does not cache failed or non-image icon responses and supports low rank icons', async () => {
  const src = fs.readFileSync(path.join(repoRoot, 'src', 'scripts', 'score-converter.ts'), 'utf8');
  assert.ok(src.includes("['BBB', '/maimai-mobile/img/music_icon_bbb.png']"));

  const makeDoc = () =>
    createMockDocument(
      [
        new MockElement('div', {className: 'playlog_rating_detail_block'}),
        new MockImageElement({
          className: 'playlog_scorerank',
          src: 'https://maimaidx.jp/maimai-mobile/img/playlog/bbb.png',
        }),
      ],
      {origin: 'https://maimaidx.jp', pathname: '/maimai-mobile/record/playlogDetail/'},
    );

  for (const mode of ['http-error', 'non-image']) {
    const doc = makeDoc();
    const listeners = [];
    let bbbFetches = 0;
    const win = {
      location: doc.location,
      localStorage: createMockStorage(),
      origin: doc.location.origin,
      addEventListener(type, fn) {
        if (type === 'message') listeners.push(fn);
      },
      removeEventListener() {},
    };
    const posted = [];
    const source = {postMessage: (data) => posted.push(data)};
    await suppressConsole(['log', 'warn', 'error'], async () => {
      await withDomGlobals(
        {
          document: doc,
          window: win,
          fetch: async (url) => {
            if (String(url).includes('music_icon_bbb')) bbbFetches++;
            if (mode === 'http-error') {
              return {ok: false, status: 404, blob: async () => new Blob(['x'], {type: 'text/html'})};
            }
            return {ok: true, status: 200, blob: async () => new Blob(['<html>'], {type: 'text/html'})};
          },
        },
        async () => {
          loadModule('scripts/score-converter.js', {fresh: true});
          listeners[0]({
            origin: 'https://vaporlocomotive-dev.github.io',
            source,
            data: {action: 'ready'},
          });
          await new Promise((r) => setTimeout(r, 15));
          listeners[0]({
            origin: 'https://vaporlocomotive-dev.github.io',
            source,
            data: {action: 'ready'},
          });
          await new Promise((r) => setTimeout(r, 15));
        },
      );
    });
    assert.ok(bbbFetches >= 2, `${mode}: failed icon response must not be cached (fetches=${bbbFetches})`);
    assert.equal(posted.some((m) => m.action === 'rankImage'), false);
  }
});

test('R7-06: fetchFriendScoresFull isolates DX-star fetch failures and matches records by key', async () => {
  const {fetchFriendScoresFull} = loadModule('common/fetch-friend-score.js');
  const {SongDatabase} = loadModule('common/song-props.js');

  const makeFriendRow = (songName, dxImg) =>
    new MockElement('div', {className: 'w_450 m_15 p_3 f_0'}, [
      new MockElement('div', {className: 'music_lv_block'}, [new MockText('13')]),
      new MockElement('div', {className: 'music_name_block'}, [new MockText(songName)]),
      new MockElement('table', {}, [
        new MockElement('tr', {}, [
          new MockElement('td'),
          new MockElement('td'),
          new MockElement('td', {className: 'w_120 f_b'}, [
            new MockText('100.0000%'),
            ...(dxImg ? [new MockImageElement({src: dxImg})] : []),
          ]),
        ]),
        new MockElement('tr', {}, [
          new MockElement('td'),
          new MockElement('td', {}, [
            new MockImageElement({src: 'https://maimaidx.jp/img/music_icon_back.png'}),
            new MockImageElement({src: 'https://maimaidx.jp/img/music_icon_back.png'}),
          ]),
        ]),
      ]),
    ]);

  const achvDoc = createMockDocument([
    new MockElement('div', {className: 'main_wrapper t_c'}, [
      makeFriendRow('SongA'),
      makeFriendRow('SongB'),
    ]),
  ]);
  const dxDoc = createMockDocument([
    new MockElement('div', {className: 'main_wrapper t_c'}, [
      makeFriendRow('ExtraHeaderSong', 'https://maimaidx.jp/img/icon_dxstar_7.png'),
      makeFriendRow('SongA', 'https://maimaidx.jp/img/icon_dxstar_5.png'),
      makeFriendRow('SongB', 'https://maimaidx.jp/img/icon_dxstar_3.png'),
    ]),
  ]);

  let rejectDx = true;
  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        fetch: async (url) => ({ok: true, text: async () => String(url)}),
        DOMParser: class {
          parseFromString(url) {
            if (String(url).includes('scoreType=1')) {
              if (rejectDx) {
                throw new Error('dx page unavailable');
              }
              return dxDoc;
            }
            return achvDoc;
          }
        },
      },
      async () => {
        const db = new SongDatabase(25, 'jp', false);
        const partial = await fetchFriendScoresFull('f1', 3, db, true);
        assert.equal(partial.length, 2, 'Achievement records must survive DX-star fetch failure');
        assert.ok(partial.every((r) => r.dxscore.star === 0));

        rejectDx = false;
        const full = await fetchFriendScoresFull('f1', 3, db, true);
        const byName = new Map(full.map((r) => [r.songName, r]));
        assert.equal(byName.get('SongA').dxscore.star, 5);
        assert.equal(byName.get('SongB').dxscore.star, 3);
      },
    );
  });
});

// ============================================================================
// 4. Rating calculator / visualizer correctness
// ============================================================================

test('R7-07: rating calculator rejects malformed share query params and ShareRating builds fresh links synchronously', async () => {
  const {ShareRating} = loadModule('rating-calculator/components/ShareRating.js');
  const {LangContext} = loadModule('common/lang-react.js');
  const {RatingTable} = loadModule('rating-visualizer/RatingTable.js');
  const {OptionsInput} = loadModule('rating-visualizer/OptionsInput.js');
  const {RootComponent: VisualizerRoot} = loadModule('rating-visualizer/RootComponent.js');

  const makeProps = (songName, ico) => ({
    gameRegion: 'intl',
    gameVer: 25,
    songDb: {getSongProperties: () => ({ico})},
    ratingData: {
      date: new Date('2026-01-01T00:00:00Z'),
      playerName: 'P',
      newChartRecords: [
        {
          songName,
          genre: 'maimai',
          difficulty: 3,
          level: 13.5,
          chartType: 1,
          achievement: 100.5,
          fcap: 'AP',
        },
      ],
      oldChartRecords: [],
      newTopChartsCount: 1,
      oldTopChartsCount: 0,
    },
  });
  const htmlA = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'en-US'},
      React.createElement(ShareRating, makeProps('SongA', 'icoA')),
    ),
  );
  const htmlB = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'en-US'},
      React.createElement(ShareRating, makeProps('SongB', 'icoB')),
    ),
  );
  assert.ok(htmlA.includes('si=icoA'), htmlA);
  assert.ok(htmlB.includes('si=icoB'), htmlB);
  assert.ok(htmlB.includes('ct=5'), htmlB);

  // RANGE table uses min - max order
  const tableHtml = renderToStaticMarkup(
    React.createElement(RatingTable, {
      displayValue: 'RANGE',
      levels: [{title: '13+', minLv: 13.7, maxLv: 13.9}],
      ranks: [{title: 'SSS+', minAchv: 100.5, factor: 0.224}],
    }),
  );
  const match = tableHtml.match(/>(\d+) - (\d+)</);
  assert.ok(match, tableHtml);
  assert.ok(Number(match[1]) <= Number(match[2]), `Expected min - max, got ${match[0]}`);

  // Visualizer preference whitelist
  const storage = createMockStorage({
    heightUnit: '2',
    tableDisplay: 'BOGUS',
    minRank: 'AA',
  });
  withDomGlobals(
    {document: createMockDocument([], {search: ''}), localStorage: storage},
    () => {
      const harness = createComponentHarness(VisualizerRoot);
      const tree = harness.render();
      const options = findElements(tree, (n) => n.type === OptionsInput)[0];
      assert.equal(options.props.heightUnit, 0);
      assert.equal(options.props.tableDisplay, 'RANGE');
      assert.equal(options.props.minRank, 'SS');
      harness.unmount();
    },
  );

  // RootComponent rejects malformed share params (ct=-1, ct=8, partial ac, invalid dt)
  const songProps = [
    {name: 'ShareSong', genre: 'maimai', dx: 1, debut: 25, ico: 'abcd', lv: [4, 7, 10, 13.5]},
  ];
  async function mountWithSearch(search) {
    const doc = createMockDocument([], {
      origin: 'https://vaporlocomotive-dev.github.io',
      pathname: '/mai-tools/rating-calculator/',
      search,
    });
    const mockStorage = createMockStorage({
      magicVer25: JSON.stringify({value: songProps, expiration: Date.now() + 60000}),
    });
    let output = null;
    await suppressConsole(['log', 'warn'], async () => {
      await withDomGlobals(
        {
          document: doc,
          localStorage: mockStorage,
          fetch: async () => ({ok: false, status: 404, json: async () => ({}), text: async () => ''}),
        },
        async () => {
          const {RootComponent} = loadModule('rating-calculator/components/RootComponent.js');
          const {RatingOutput} = loadModule('rating-calculator/components/RatingOutput.js');
          const harness = createComponentHarness(RootComponent);
          harness.render();
          await new Promise((r) => setTimeout(r, 20));
          output = findElements(harness.render(), (n) => n.type === RatingOutput)[0] ?? null;
          harness.unmount();
        },
      );
    });
    return output;
  }
  const validOut = await mountWithSearch('?gameVersion=25&si=abcd&ct=1&df=3&ac=100.5&dt=1700000000000');
  assert.ok(validOut, 'Valid query params should render rating output');
  assert.equal(validOut.props.ratingData.date.getTime(), 1700000000000);
  const sciDtOut = await mountWithSearch('?gameVersion=25&si=abcd&ct=1&df=3&ac=100.5&dt=1e12');
  assert.ok(sciDtOut, 'Scientific-notation dt should fall back gracefully');
  assert.equal(Number.isNaN(sciDtOut.props.ratingData.date.getTime()), false);
  assert.notEqual(sciDtOut.props.ratingData.date.getTime(), 1e12);
  for (const bad of [
    '?gameVersion=25&si=abcd&ct=-1&df=3&ac=100.5',
    '?gameVersion=25&si=abcd&ct=8&df=3&ac=100.5',
    '?gameVersion=25&si=abcd&ct=1&df=3&ac=100.5_abc',
  ]) {
    const out = await mountWithSearch(bad);
    assert.equal(out, null, `Expected malformed share query to be rejected: ${bad}`);
  }
});

test('R7-08: InternalLvInput rejects unknown chart types and keeps textarea mounted', () => {
  const {parseInternalLvInput, InternalLvInput} = loadModule(
    'rating-calculator/components/InternalLvInput.js',
  );
  suppressConsole(['warn'], () => {
    const overrides = parseInternalLvInput(
      'SongA##std##mas##13.5\nSongB##dx##exp##12.9\nSongC##typo##mas##13.0',
    );
    assert.equal(overrides.length, 2);
    assert.equal(overrides[0].dx, 0);
    assert.equal(overrides[1].dx, 1);
    assert.equal(parseInternalLvInput('SongD##foo##mas##13.0').length, 0);
  });

  withDomGlobals(
    {document: createMockDocument(), localStorage: createMockStorage({internalLvOverride: 'Saved##dx##mas##13.2'})},
    () => {
      const harness = createComponentHarness(InternalLvInput);
      let tree = harness.render();
      const checkbox = findElements(tree, (n) => n.type === 'input' && n.props.type === 'checkbox')[0];
      assert.equal(checkbox.props.checked, true);
      checkbox.props.onChange({currentTarget: {checked: false}});
      tree = harness.render();
      const textarea = findElements(tree, (n) => n.type === 'textarea')[0];
      assert.ok(textarea, 'Textarea must remain mounted to preserve draft edits');
      const hiddenDiv = findElements(tree, (n) => n.type === 'div' && 'hidden' in n.props)[0];
      assert.equal(hiddenDiv.props.hidden, true);
      harness.unmount();
    },
  );
});

// ============================================================================
// 5. Classic layout / DX achievement
// ============================================================================

test('R7-09: scoreCalc floor is exact for 80.85% and ScorePage requires critical perfects for AP+', () => {
  const {calculateScoreInfo} = loadModule('classic-layout/scoreCalc.js');
  const {ScorePage} = loadModule('classic-layout/components/ScorePage.js');

  const judgements = new Map([
    ['tap', {perfect: 100, great: 74, good: 5, miss: 21}],
    ['hold', {perfect: 0, great: 0, good: 0, miss: 0}],
    ['slide', {perfect: 0, great: 0, good: 0, miss: 0}],
    ['break', {perfect: 0, great: 0, good: 0, miss: 0}],
  ]);
  suppressConsole(['log', 'warn'], () => {
    const info = calculateScoreInfo(judgements, 80.85);
    assert.equal(info.finaleAchievement, 80.85);

    const renderPage = (tapCounts) => {
      const map = new Map([
        ['tap', tapCounts],
        ['hold', {cp: 0, perfect: 0, great: 0, good: 0, miss: 0}],
        ['slide', {cp: 0, perfect: 0, great: 0, good: 0, miss: 0}],
        ['break', {cp: 4, perfect: 0, great: 0, good: 0, miss: 0}],
      ]);
      const doc = createMockDocument();
      doc.location.search = '?gameVersion=25';
      return withDomGlobals({document: doc, window: {location: doc.location}}, () =>
        renderToStaticMarkup(
          React.createElement(ScorePage, {
            songTitle: 'Test',
            achievement: 101,
            noteJudgements: map,
            track: '1',
            date: '2026/01/01 12:00',
            place: 'Test',
            rankImg: new Map(),
            fetchRankImage: () => {},
            toggleDisplayMode: () => {},
          }),
        ),
      );
    };
    const nonCriticalHtml = renderPage({cp: 0, perfect: 10, great: 0, good: 0, miss: 0});
    assert.equal(nonCriticalHtml.includes('<div class="apfc ap">AP+</div>'), false);
    assert.ok(nonCriticalHtml.includes('AP'), nonCriticalHtml);
    const criticalHtml = renderPage({cp: 10, perfect: 0, great: 0, good: 0, miss: 0});
    assert.ok(criticalHtml.includes('apfc ap'), criticalHtml);
    assert.ok(criticalHtml.includes('AP+'), criticalHtml);
  });
});

// ============================================================================
// 6. Pages / async state / i18n / mobile
// ============================================================================

test('R7-10: PlateProgress ignores stale async responses and language selection updates URL and html lang', async () => {
  const {PlateProgress} = loadModule('plate-progress/PlateProgress.js');
  const {PlateProgressDetail} = loadModule('plate-progress/PlateProgressDetail.js');
  const {RootComponent} = loadModule('plate-progress/RootComponent.js');
  const {LangContext} = loadModule('common/lang-react.js');

  const makeInfo = (versionName, dxSong) => ({
    version_name: versionName,
    dx_songs: [dxSong],
    std_songs: [],
    dx_remaster_songs: [],
    std_remaster_songs: [],
    plate_name: {CLEAR: 'Clear', FC: 'FC', SSS: 'SSS', AP: 'AP', FSD: 'FSD'},
  });
  const pending = new Map();
  const fetchMock = (url) =>
    new Promise((resolve) => {
      pending.set(String(url), resolve);
    });

  await withDomGlobals({fetch: fetchMock}, async () => {
    const harness = createComponentHarness(PlateProgress, new Map([[LangContext, 'en-US']]));
    const props1 = {region: 'intl', latestVersion: 25, selectedVersion: '21', playerScores: []};
    const props2 = {region: 'intl', latestVersion: 25, selectedVersion: '22', playerScores: []};
    harness.render(props1);
    harness.render(props2);

    const [url1Key, url2Key] = Array.from(pending.keys());
    assert.ok(url1Key && url2Key && url1Key !== url2Key);
    pending.get(url2Key)({ok: true, status: 200, json: async () => makeInfo('VER_NEW', 'NewSong')});
    await new Promise((r) => setTimeout(r, 10));
    pending.get(url1Key)({ok: true, status: 200, json: async () => makeInfo('VER_OLD', 'OldSong')});
    await new Promise((r) => setTimeout(r, 10));

    const tree = harness.render(props2);
    const detail = findElements(tree, (n) => n.type === PlateProgressDetail)[0];
    assert.equal(detail.props.versionInfo.version_name, 'VER_NEW');
    harness.unmount();
  });

  const replaced = [];
  const doc = createMockDocument([], {
    origin: 'https://vaporlocomotive-dev.github.io',
    pathname: '/mai-tools/plate-progress/',
  });
  const win = {
    location: doc.location,
    origin: doc.location.origin,
    localStorage: createMockStorage(),
    opener: null,
    addEventListener() {},
    removeEventListener() {},
  };
  withDomGlobals(
    {
      document: doc,
      window: win,
      localStorage: win.localStorage,
      location: doc.location,
      history: {replaceState: (_s, _t, url) => replaced.push(String(url))},
    },
    () => {
      const harness = createComponentHarness(RootComponent, new Map([[LangContext, 'en-US']]));
      const tree = harness.render();
      const select = findElements(
        tree,
        (n) => n.type === 'select' && n.props.name === 'language',
      )[0];
      assert.ok(select);
      select.props.onChange({currentTarget: {value: 'zh-TW'}});
      harness.render();
      assert.equal(doc.documentElement.lang, 'zh-TW');
      assert.ok(replaced.length >= 1, 'Expected history.replaceState');
      assert.ok(replaced[0].includes('hl=zh-TW'), replaced[0]);
      harness.unmount();
    },
  );
});

test('R7-11: chart-info supports ko/zh language selection and MobileCreateManual labels bookmarklet input', () => {
  const {performLocalization} = loadModule('chart-info/localizePage.js');
  const doc = createMockDocument(
    [
      new MockElement('div', {id: 'inputContainer'}, [
        new MockElement('textarea', {className: 'input'}),
        new MockElement('button', {id: 'analyze'}),
        new MockElement('button', {id: 'convert'}),
        new MockElement('a', {id: 'sampleInputs'}),
      ]),
      new MockElement('span', {id: 'chartInfoHeading'}),
      new MockElement('h3', {id: 'howtoHeading'}),
      new MockElement('div', {id: 'description'}),
      new MockElement('a', {id: 'bookmarklet'}),
      new MockElement('th', {className: 'totalNoteCount'}),
      new MockElement('a', {id: 'resetLink'}),
    ],
    {origin: 'https://vaporlocomotive-dev.github.io', pathname: '/mai-tools/chart-info/', search: '?hl=ko-KR'},
  );
  withDomGlobals({document: doc, localStorage: createMockStorage(), navigator: {language: 'ko-KR'}}, () => {
    performLocalization();
    assert.equal(doc.title, '채보 정보');
    assert.equal(doc.documentElement.lang, 'ko-KR');
    assert.equal(doc.getElementById('howtoHeading').textContent, '사용 방법');
    assert.ok(doc.getElementById('description').textContent.includes('방법 1'));

    const {MobileCreateManual} = loadModule('index-page/MobileCreateManual.js');
    const {LangContext} = loadModule('common/lang-react.js');
    const html = renderToStaticMarkup(
      React.createElement(
        LangContext.Provider,
        {value: 'en-US'},
        React.createElement(MobileCreateManual),
      ),
    );
    assert.match(html, /<input[^>]*aria-label="Copy the bookmarklet link \(click me!\)"/, html);
  });
});

// ============================================================================
// 7. Scripts hardening
// ============================================================================

test('R7-12: score-download ignores friendDetail without idx and recent-play-downloader attaches missing-footer errors to body', async () => {
  const doc = createMockDocument([new MockElement('div', {className: 'see_through_block'})], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/friend/friendDetail/',
  });
  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals({document: doc}, async () => {
      loadModule('scripts/score-download.js', {fresh: true});
      assert.equal(doc.getElementById('outputArea'), null);
    });
  });

  const titleImg = new MockImageElement({className: 'title'});
  const wrapper = new MockElement('div', {className: 'main_wrapper'}, [titleImg]);
  const recentDoc = createMockDocument([wrapper], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/record/',
  });
  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: recentDoc,
        localStorage: createMockStorage(),
        fetch: async () => {
          throw new Error('boom');
        },
      },
      async () => {
        loadModule('scripts/recent-play-downloader.js', {fresh: true});
        await new Promise((r) => setTimeout(r, 20));
      },
    );
  });
  assert.ok(recentDoc.body.querySelector('textarea'), 'Error textarea should attach to body when footer is missing');

  const allInOne = fs.readFileSync(path.join(repoRoot, 'src', 'scripts', 'all-in-one.ts'), 'utf8');
  assert.ok(allInOne.includes('loadScript('), 'Dynamic imports should be wrapped with rejection handling');
});

test('R7-13: score-sort keeps unknown sync/VS rows and tolerates Link genre fetch failure', () => {
  const {getSyncStatus} = loadModule('common/fetch-score-util.js');
  const row = new MockElement('div', {}, [
    new MockElement('table', {}, [
      new MockElement('tr'),
      new MockElement('tr', {}, [
        new MockElement('td'),
        new MockElement('td', {}, [
          new MockImageElement({src: 'https://maimaidx.jp/img/music_icon_weird.png'}),
        ]),
      ]),
    ]),
  ]);
  withDomGlobals({}, () => {
    assert.equal(getSyncStatus(row, true), 'WEIRD');
  });

  const src = fs.readFileSync(path.join(repoRoot, 'src', 'scripts', 'score-sort.ts'), 'utf8');
  assert.ok(src.includes("const VS_RESULTS = ['WIN', 'DRAW', 'LOSE', null];"));
  assert.ok(src.includes('(map.get(sync) ?? map.get(null))?.push(row)'));
  assert.ok(src.includes('(map.get(res) ?? map.get(null))?.push(row)'));
  assert.ok(src.includes('Failed to load genre for song idx'));
  assert.ok(src.includes('cache.songDb = songDb;'));
});

test('R7-14: adjustViewport uses physical screen width on iOS and updates correctly across orientation', () => {
  for (const {app, cw, baseW} of [
    {app: 'plate-progress', cw: 550, baseW: 700},
    {app: 'rating-calculator', cw: 550, baseW: 700},
    {app: 'classic-layout', cw: 480, baseW: 700},
  ]) {
    const code = fs.readFileSync(path.join(repoRoot, 'public', app, 'adjustViewport.js'), 'utf8');
    const attrs = [];
    const listeners = new Map();
    const meta = {
      setAttribute(k, v) {
        attrs.push([k, v]);
      },
    };
    const doc = {
      querySelector(sel) {
        return sel.includes('viewport') ? meta : null;
      },
      documentElement: {clientWidth: 390},
    };
    const win = {
      screen: {width: 390, height: 844},
      innerWidth: 390,
      innerHeight: 844,
      outerWidth: 390,
      matchMedia: () => ({matches: false}),
      addEventListener(type, fn) {
        listeners.set(type, fn);
      },
    };
    const nav = {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    };
    vm.runInNewContext(code, {window: win, document: doc, navigator: nav, screen: win.screen});
    assert.equal(attrs.length, 1);
    const portrait = attrs[0][1];
    assert.ok(portrait.includes(`width=${cw},initial-scale=${390 / cw}`), portrait);

    // Simulate layout viewport mutating after the meta viewport override; resize must not read it as physical width.
    doc.documentElement.clientWidth = cw;
    listeners.get('resize')();
    assert.equal(attrs.length, 2);
    assert.equal(attrs[1][1], portrait, 'Portrait resize must keep using physical screen width');

    // Landscape physical width >= base: switch to device-width scale 1.
    win.screen = {width: 844, height: 390};
    win.innerWidth = 844;
    win.innerHeight = 390;
    win.matchMedia = (q) => ({matches: q.includes('landscape')});
    listeners.get('orientationchange')();
    assert.equal(attrs.length, 3);
    assert.ok(
      attrs[2][1].startsWith('width=device-width,initial-scale=1.0'),
      `${app}: expected landscape device-width, got ${attrs[2][1]}`,
    );
    assert.ok(baseW > 0);
  }
});

test('R7-15: CiRCLE AP bonus applies to visualizer rating, table, segments, recommended levels, and multiplier table', () => {
  const {getRating} = loadModule('common/rating-functions.js');
  const {calcRecommendedLevels, getRankDefinitions} = loadModule('common/rank-functions.js');
  const {RatingTable} = loadModule('rating-visualizer/RatingTable.js');
  const {LvRankRatingSegment} = loadModule('rating-visualizer/LvRankRatingSegment.js');
  const {MultiplierTable} = loadModule('rating-visualizer/MultiplierTable.js');
  const {LangContext} = loadModule('common/lang-react.js');

  assert.equal(Math.floor(getRating(14.9, 100.5, 24)), 335);
  assert.equal(Math.floor(getRating(14.9, 100.5, 25)), 336);
  assert.equal(Math.floor(getRating(14.9, 100.5)), 335);

  const ranks = getRankDefinitions();
  const recsCircle = calcRecommendedLevels(336, ranks, 25);
  assert.ok(
    recsCircle['SSS+'].some((r) => r.lv === 14.9 && r.minAchv === 100.5 && r.rating === 336),
    JSON.stringify(recsCircle['SSS+']),
  );
  const recsOld = calcRecommendedLevels(336, ranks, 24);
  assert.equal(recsOld['SSS+'].some((r) => r.lv === 14.9), false);

  const tableOld = renderToStaticMarkup(
    React.createElement(RatingTable, {
      displayValue: 'MAX',
      levels: [{title: '14.9', minLv: 14.9, maxLv: 14.9}],
      ranks: [{title: 'SSS+', minAchv: 100.5, factor: 0.224}],
      gameVer: 24,
    }),
  );
  const tableCircle = renderToStaticMarkup(
    React.createElement(RatingTable, {
      displayValue: 'MAX',
      levels: [{title: '14.9', minLv: 14.9, maxLv: 14.9}],
      ranks: [{title: 'SSS+', minAchv: 100.5, factor: 0.224}],
      gameVer: 25,
    }),
  );
  assert.ok(tableOld.includes('>335<'), tableOld);
  assert.ok(tableCircle.includes('>336<'), tableCircle);

  const segHarness = createComponentHarness(LvRankRatingSegment);
  const segOld = segHarness.render({
    gameVer: 24,
    minAchv: 100.5,
    maxAchv: 100.5,
    minLv: 14.9,
    maxLv: 14.9,
    minFactor: 0.224,
    maxFactor: 0.224,
    heightUnit: 2,
    title: 'SSS+',
    highlightInterval: () => {},
  });
  assert.equal(segOld.props.title, '335');
  const segCircle = segHarness.render({
    gameVer: 25,
    minAchv: 100.5,
    maxAchv: 100.5,
    minLv: 14.9,
    maxLv: 14.9,
    minFactor: 0.224,
    maxFactor: 0.224,
    heightUnit: 2,
    title: 'SSS+',
    highlightInterval: () => {},
  });
  assert.equal(segCircle.props.title, '335 - 336');
  segHarness.unmount();

  const multHarness = createComponentHarness(MultiplierTable, new Map([[LangContext, 'en-US']]));
  let tree = multHarness.render({gameVer: 25});
  let levelInput = findElements(tree, (n) => n.type === 'input' && n.props.name === 'level')[0];
  let achvInput = findElements(tree, (n) => n.type === 'input' && n.props.name === 'achv')[0];
  assert.equal(levelInput.props.value, '13');
  assert.equal(achvInput.props.value, '100');
  levelInput.props.onChange({currentTarget: {value: '13'}});
  achvInput.props.onChange({currentTarget: {value: '100.5'}});
  tree = multHarness.render({gameVer: 25});
  levelInput = findElements(tree, (n) => n.type === 'input' && n.props.name === 'level')[0];
  achvInput = findElements(tree, (n) => n.type === 'input' && n.props.name === 'achv')[0];
  const calcTable = findElements(tree, (n) => n.type === 'table' && n.props.className === 'calculatorTable')[0];
  const ratingCell = findElements(calcTable, (n) => n.type === 'td')[2].props.children;
  assert.equal(ratingCell, 293);
  levelInput.props.onChange({currentTarget: {value: '12abc'}});
  tree = multHarness.render({gameVer: 25});
  levelInput = findElements(tree, (n) => n.type === 'input' && n.props.name === 'level')[0];
  assert.equal(levelInput.props.value, '12abc');
  const calcTable2 = findElements(tree, (n) => n.type === 'table' && n.props.className === 'calculatorTable')[0];
  assert.equal(findElements(calcTable2, (n) => n.type === 'td')[2].props.children, 0);
  multHarness.unmount();
});

test('R7-16: hidden collapsible content and chart axis/lines keyboard controls are accessible', () => {
  const {CollapsibleContainer} = loadModule('rating-calculator/components/CollapsibleContainer.js');
  const {RatingAxis} = loadModule('rating-visualizer/RatingAxis.js');
  const {IntervalLines} = loadModule('rating-visualizer/IntervalLines.js');
  const {rootComponentSource} = {
    rootComponentSource: fs.readFileSync(
      path.join(repoRoot, 'src', 'rating-calculator', 'components', 'RootComponent.tsx'),
      'utf8',
    ),
  };
  assert.ok(rootComponentSource.includes('input[name="showLvInput"]'));
  assert.ok(rootComponentSource.includes('setLvOverrides([])'));

  const hiddenHtml = renderToStaticMarkup(
    React.createElement(CollapsibleContainer, {hidden: true}, 'content'),
  );
  assert.match(hiddenHtml, /\bhidden=""/, hiddenHtml);
  const shownHtml = renderToStaticMarkup(
    React.createElement(CollapsibleContainer, {hidden: false}, 'content'),
  );
  assert.equal(/\bhidden=""/.test(shownHtml), false, shownHtml);

  for (const Component of [RatingAxis, IntervalLines]) {
    const harness = createComponentHarness(Component);
    let clicks = 0;
    const props =
      Component === RatingAxis
        ? {maxRating: 300, containerHeight: 300, heightUnit: 2, step: 5, onClick: () => clicks++}
        : {interval: [280, 290], heightUnit: 2, onClick: () => clicks++};
    const tree = harness.render(props);
    assert.equal(tree.props.role, 'button');
    assert.equal(tree.props.tabIndex, 0);
    assert.equal(typeof tree.props.onKeyDown, 'function');
    for (const mod of [{ctrlKey: true}, {altKey: true}, {metaKey: true}, {shiftKey: true}]) {
      tree.props.onKeyDown({key: 'Enter', ...mod, preventDefault() {}});
      tree.props.onKeyDown({key: ' ', ...mod, preventDefault() {}});
    }
    assert.equal(clicks, 0);
    tree.props.onKeyDown({key: 'Enter', preventDefault() {}});
    tree.props.onKeyDown({key: ' ', preventDefault() {}});
    assert.equal(clicks, 2);
    harness.unmount();
  }
});

test('R7-17: sortable rating table headers expose aria-sort matching comparator direction and stale debug console logs are removed', () => {
  const {ChartRecordHeadRow} = loadModule('rating-calculator/components/ChartRecordHeadRow.js');
  const {LangContext} = loadModule('common/lang-react.js');

  // Descending-default column (achievement): sortReverse=false -> descending, sortReverse=true -> ascending
  // Non-sortable column (no) must omit aria-sort
  const descHtml = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'en-US'},
      React.createElement(ChartRecordHeadRow, {
        columns: ['no', 'songTitle', 'achievement', 'rating'],
        sortBy: () => {},
        sortedColumn: 'achievement',
        sortReverse: false,
      }),
    ),
  );
  assert.ok(descHtml.includes('<th class="scoreRecordCell achievementCell" aria-sort="descending"'), descHtml);
  assert.ok(descHtml.includes('<th class="scoreRecordCell ratingCell" aria-sort="none"'), descHtml);
  assert.equal(descHtml.includes('orderCell" aria-sort='), false, descHtml);
  assert.equal(descHtml.includes('aria-sort="ascending"'), false, descHtml);

  const reversedNumericHtml = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'en-US'},
      React.createElement(ChartRecordHeadRow, {
        columns: ['rating'],
        sortBy: () => {},
        sortedColumn: 'rating',
        sortReverse: true,
      }),
    ),
  );
  assert.ok(reversedNumericHtml.includes('aria-sort="ascending"'), reversedNumericHtml);

  // Ascending-default column (songTitle): sortReverse=false -> ascending, sortReverse=true -> descending
  const ascDefaultHtml = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'en-US'},
      React.createElement(ChartRecordHeadRow, {
        columns: ['songTitle', 'level'],
        sortBy: () => {},
        sortedColumn: 'songTitle',
        sortReverse: false,
      }),
    ),
  );
  assert.ok(ascDefaultHtml.includes('<th class="scoreRecordCell songTitleCell" aria-sort="ascending"'), ascDefaultHtml);
  assert.ok(ascDefaultHtml.includes('<th class="scoreRecordCell levelCell" aria-sort="none"'), ascDefaultHtml);

  const reversedAscDefaultHtml = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'en-US'},
      React.createElement(ChartRecordHeadRow, {
        columns: ['level'],
        sortBy: () => {},
        sortedColumn: 'level',
        sortReverse: true,
      }),
    ),
  );
  assert.ok(reversedAscDefaultHtml.includes('aria-sort="descending"'), reversedAscDefaultHtml);

  for (const file of [
    'src/common/infra/magic-api.ts',
    'src/common/play-history.ts',
    'src/common/song-name-helper.ts',
    'src/rating-calculator/components/RootComponent.tsx',
    'src/scripts/score-sort.ts',
    'src/scripts/analyze-friend-rating-in-new-tab.ts',
    'src/scripts/analyze-rating-in-newtab.ts',
    'src/scripts/recent-play-downloader.ts',
    'src/classic-layout/components/RootComponent.tsx',
    'src/classic-layout/scoreCalc.ts',
    'src/chart-info/main.ts',
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    assert.equal(src.includes('console.log('), false, `${file} should not contain debug console.log`);
  }
});

test('R7-18: album-download-helper tolerates missing date/block metadata and still links trusted photos', async () => {
  const songBlock = new MockElement('div', {className: 'black_block'}, [new MockText('Fallback Song')]);
  const row = new MockElement('div', {className: 'p_10 music_master_score_back'}, [
    songBlock,
    new MockImageElement({className: 'w_430', src: 'https://maimaidx.jp/photo.jpg'}),
  ]);
  const doc = createMockDocument([row], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/photo/',
  });
  const FakeURL = class extends URL {
    static createObjectURL = () => 'blob:fake-photo';
    static revokeObjectURL = () => {};
  };
  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: doc,
        URL: FakeURL,
        fetch: async () => ({ok: true, blob: async () => new Blob(['img'], {type: 'image/png'})}),
      },
      async () => {
        loadModule('scripts/album-download-helper.js', {fresh: true});
        await new Promise((r) => setTimeout(r, 20));
      },
    );
  });
  const link = songBlock.getElementsByTagName('a')[0];
  assert.ok(link, 'Expected fallback download link');
  assert.equal(link.download, 'unknown-date Fallback Song MASTER.jpg');
  assert.equal(link.href, 'blob:fake-photo');
});

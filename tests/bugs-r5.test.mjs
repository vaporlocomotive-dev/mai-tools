import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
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
  MockInputElement,
  MockText,
  withDomGlobals,
} from './helpers/dom-env.mjs';

const require = createRequire(import.meta.url);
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

function createFakeURL(createObjectURLImpl, revokeObjectURLImpl = () => {}) {
  return class FakeURL extends URL {
    static createObjectURL = createObjectURLImpl;
    static revokeObjectURL = revokeObjectURLImpl;
  };
}

// ============================================================================
// 1. P0 webpack React 19 minifier regression test
// ============================================================================

test('R5-01: webpack.config.js uses MinimizerPlugin.terserMinify and build bundles keep React 19 processUpdateQueue intact', () => {
  const webpackConfigFactory = require(path.join(repoRoot, 'webpack.config.js'));
  const MinimizerPlugin = require(
    require.resolve('minimizer-webpack-plugin', {
      paths: [repoRoot, path.dirname(require.resolve('webpack'))],
    }),
  );
  const cfg = webpackConfigFactory({});
  assert.ok(Array.isArray(cfg.optimization?.minimizer), 'Expected optimization.minimizer array');
  assert.ok(cfg.optimization.minimizer.length >= 1, 'Expected at least one minimizer plugin');
  const plugin = cfg.optimization.minimizer[0];
  assert.ok(plugin instanceof MinimizerPlugin, 'Expected MinimizerPlugin instance');
  assert.equal(
    plugin.options.minimizer.implementation,
    MinimizerPlugin.terserMinify,
    'Must use MinimizerPlugin.terserMinify instead of webpack built-in jsMinify',
  );

  const requireBuild = process.env.MAI_TOOLS_REQUIRE_BUILD === '1';
  const apps = [
    'index-page',
    'dx-achievement',
    'plate-progress',
    'rating-calculator',
    'rating-visualizer',
    'classic-layout',
  ];
  for (const app of apps) {
    const bundlePath = path.join(repoRoot, 'build', app, 'main.bundle.js');
    if (!fs.existsSync(bundlePath)) {
      if (requireBuild) {
        assert.ok(fs.existsSync(bundlePath), `Missing required build bundle: ${bundlePath}`);
      }
      continue;
    }
    const bundle = fs.readFileSync(bundlePath, 'utf8');
    const match = bundle.match(/case 3:[^}]*?case 0:([\s\S]{0,220}?)case 2:/);
    assert.ok(match, `Bundle ${app}/main.bundle.js missing React 19 processUpdateQueue switch`);
    assert.ok(
      match[1].includes('.payload'),
      `Bundle ${app}/main.bundle.js case 0: block is missing .payload (miscompiled no-op?): ${match[0]}`,
    );
  }

  for (const file of ['install-mai-tools.user.js', 'install-mai-tools.meta.js']) {
    const builtPath = path.join(repoRoot, 'build', file);
    const rootPath = path.join(repoRoot, file);
    if (!fs.existsSync(builtPath)) {
      if (requireBuild) {
        assert.ok(fs.existsSync(builtPath), `Missing required build artifact: ${builtPath}`);
      }
      continue;
    }
    assert.equal(
      fs.readFileSync(builtPath, 'utf8'),
      fs.readFileSync(rootPath, 'utf8'),
      `build/${file} must match root ${file} verbatim`,
    );
  }
});

// ============================================================================
// 2. fetch-score-util.ts null guards
// ============================================================================

test('R5-02: fetch-score-util null guards return safe defaults on incomplete rows', () => {
  const {getSongName, getChartLevel, getChartDifficulty} = loadModule('common/fetch-score-util.js');
  const emptyRow = new MockElement('div', {className: 'w_450'});
  assert.equal(getSongName(emptyRow), '');
  assert.equal(getChartLevel(emptyRow), '');
  assert.equal(getChartDifficulty(emptyRow), null);

  const rowWithPointer = new MockElement('div', {className: 'w_450'}, [
    new MockElement('div', {className: 'pointer other_class'}),
  ]);
  assert.equal(getChartDifficulty(rowWithPointer), null);
});

// ============================================================================
// 3. Viewport scripts
// ============================================================================

test('R5-03: adjustViewport.js scripts exist, are referenced by plate-progress, avoid console.log, and handle edge widths', () => {
  const plateHtml = fs.readFileSync(
    path.join(repoRoot, 'public', 'plate-progress', 'index.html'),
    'utf8',
  );
  assert.ok(
    plateHtml.includes('./adjustViewport.js'),
    'plate-progress/index.html must reference ./adjustViewport.js',
  );

  const targets = [
    {app: 'plate-progress', cw: 550},
    {app: 'rating-calculator', cw: 550},
    {app: 'classic-layout', cw: 480},
  ];
  for (const {app, cw} of targets) {
    const scriptPath = path.join(repoRoot, 'public', app, 'adjustViewport.js');
    assert.ok(fs.existsSync(scriptPath), `Missing ${scriptPath}`);
    const code = fs.readFileSync(scriptPath, 'utf8');
    assert.equal(code.includes('console.log'), false, `${app}/adjustViewport.js must not console.log`);

    const run = ({hasMeta = true, outerWidth = 0, clientWidth = 0, ua = 'Mozilla/5.0 Android'}) => {
      const attrs = [];
      const meta = {
        setAttribute(k, v) {
          attrs.push([k, v]);
        },
      };
      const win = {
        outerWidth,
        addEventListener() {},
      };
      const doc = {
        querySelector(sel) {
          return hasMeta && sel.includes('viewport') ? meta : null;
        },
        documentElement: {clientWidth},
      };
      const nav = {userAgent: ua};
      vm.runInNewContext(code, {window: win, document: doc, navigator: nav});
      return attrs;
    };

    // Missing meta tag does not throw
    assert.doesNotThrow(() => run({hasMeta: false, outerWidth: 390, clientWidth: 390}));

    // outerWidth === 0 && clientWidth === 0 does not set initial-scale=0
    const zeroAttrs = run({outerWidth: 0, clientWidth: 0});
    assert.equal(zeroAttrs.length, 0, `${app}: must not update viewport when both widths are 0`);

    // outerWidth === 0 && clientWidth === 390 falls back to clientWidth
    const fallbackAttrs = run({outerWidth: 0, clientWidth: 390});
    assert.equal(fallbackAttrs.length, 1);
    const fallbackContent = fallbackAttrs[0][1];
    assert.ok(fallbackContent.includes(`width=${cw},initial-scale=${390 / cw}`), fallbackContent);
    const scaleMatch = fallbackContent.match(/initial-scale=([^,]+)/);
    assert.ok(scaleMatch);
    const scale = Number(scaleMatch[1]);
    assert.ok(Number.isFinite(scale) && scale > 0, `${app}: invalid scale ${scale}`);

    // width >= 700 uses device-width,initial-scale=1.0
    const desktopAttrs = run({outerWidth: 1024, clientWidth: 1024});
    assert.equal(desktopAttrs.length, 1);
    assert.ok(
      desktopAttrs[0][1].startsWith('width=device-width,initial-scale=1.0'),
      desktopAttrs[0][1],
    );
  }
});

// ============================================================================
// 4. user-preference.ts throwing localStorage
// ============================================================================

test('R5-04: loadUserPreference/getInitialLanguage and saveLanguage handle throwing localStorage gracefully', () => {
  const {loadUserPreference, saveUserPreference} = loadModule('common/user-preference.js');
  const {getInitialLanguage, saveLanguage} = loadModule('common/lang.js');

  const throwingStorage = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
    removeItem() {},
    clear() {},
  };
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    withDomGlobals(
      {
        localStorage: throwingStorage,
        document: createMockDocument([], {search: ''}),
        navigator: {language: 'en-US'},
      },
      () => {
        assert.equal(loadUserPreference('MaiToolsLang'), null);
        assert.equal(getInitialLanguage(), 'en-US');
        assert.doesNotThrow(() => saveLanguage('zh-TW'));
        assert.doesNotThrow(() => saveUserPreference('MaiToolsLang', 'ko-KR'));
      },
    );
  } finally {
    console.warn = origWarn;
  }
  assert.ok(warnings.length >= 2, 'Expected console.warn on failing setItem');
});

// ============================================================================
// 5. plate-progress (PlateProgress, RootComponent, ChartRecordTable)
// ============================================================================

test('R5-05a: PlateProgress strips unknown/empty plate_name keys, rejects zero valid keys, and formats empty statusText as HTTP 404', async () => {
  const {LangContext} = loadModule('common/lang-react.js');
  const {PlateProgress} = loadModule('plate-progress/PlateProgress.js');
  const ctxMap = new Map([[LangContext, 'en-US']]);

  // Unknown key + empty value stripped; valid FC retained without crashing
  await withDomGlobals(
    {
      fetch: async () => ({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          version_name: 'UNiVERSE',
          plate_name: {
            UNKNOWN_PLATE: 'bad',
            SSS: '',
            FC: '星極',
          },
          dx_songs: ['Song A'],
          std_songs: [],
          dx_remaster_songs: [],
          std_remaster_songs: [],
        }),
      }),
    },
    async () => {
      const harness = createComponentHarness(PlateProgress, ctxMap);
      const props = {
        region: 'intl',
        latestVersion: 22,
        selectedVersion: '21',
        playerScores: [
          {
            songName: 'Song A',
            genre: 'maimai',
            difficulty: 3,
            level: 13,
            chartType: 1,
            achievement: 100.5,
            fcap: 'FC',
            sync: null,
            version: 21,
            dxscore: null,
          },
        ],
      };
      harness.render(props);
      await new Promise((r) => setTimeout(r, 15));
      const tree = harness.render(props);
      const html = renderToStaticMarkup(React.createElement(LangContext.Provider, {value: 'en-US'}, tree));
      assert.ok(html.includes('星極'), html);
      assert.equal(html.includes('UNKNOWN_PLATE'), false, html);
      assert.equal(html.includes('Invalid plate data'), false, html);
      harness.unmount();
    },
  );

  // Zero valid keys => Invalid plate data
  await withDomGlobals(
    {
      fetch: async () => ({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          version_name: 'UNiVERSE',
          plate_name: {UNKNOWN_PLATE: 'bad', FC: ''},
          dx_songs: ['Song A'],
          std_songs: [],
          dx_remaster_songs: [],
          std_remaster_songs: [],
        }),
      }),
    },
    async () => {
      const harness = createComponentHarness(PlateProgress, ctxMap);
      const props = {region: 'intl', latestVersion: 22, selectedVersion: '21', playerScores: []};
      harness.render(props);
      await new Promise((r) => setTimeout(r, 15));
      const tree = harness.render(props);
      const html = renderToStaticMarkup(React.createElement(LangContext.Provider, {value: 'en-US'}, tree));
      assert.ok(html.includes('<div class="error">Invalid plate data</div>'), html);
      harness.unmount();
    },
  );

  // Empty HTTP/2 statusText => HTTP 404
  await withDomGlobals(
    {
      fetch: async () => ({
        ok: false,
        status: 404,
        statusText: '',
      }),
    },
    async () => {
      const harness = createComponentHarness(PlateProgress, ctxMap);
      const props = {region: 'intl', latestVersion: 22, selectedVersion: '21', playerScores: []};
      harness.render(props);
      await new Promise((r) => setTimeout(r, 15));
      const tree = harness.render(props);
      const html = renderToStaticMarkup(React.createElement(LangContext.Provider, {value: 'en-US'}, tree));
      assert.ok(html.includes('<div class="error">HTTP 404</div>'), html);
      harness.unmount();
    },
  );
});

test('R5-05b: plate-progress RootComponent ignores unsupported language values', () => {
  const {RootComponent} = loadModule('plate-progress/RootComponent.js');
  const posted = [];
  let setItemCalls = 0;
  const storage = createMockStorage();
  const origSetItem = storage.setItem.bind(storage);
  storage.setItem = (k, v) => {
    setItemCalls += 1;
    origSetItem(k, v);
  };
  const doc = createMockDocument([], {
    origin: 'https://myjian.github.io',
    pathname: '/mai-tools/plate-progress/',
    search: '?hl=en-US&playerName=Tester&region=intl&gameVersion=22',
  });
  doc.referrer = 'https://maimaidx-eng.com/maimai-mobile/';
  const win = {
    location: doc.location,
    localStorage: storage,
    origin: doc.location.origin,
    opener: {postMessage: (data, origin) => posted.push({data, origin})},
    addEventListener() {},
    removeEventListener() {},
  };

  suppressConsole(['log'], () => {
    withDomGlobals({document: doc, window: win, localStorage: storage}, () => {
      const harness = createComponentHarness(RootComponent);
      const tree = harness.render();
      const langSelect = findElements(
        tree,
        (n) => n.type === 'select' && n.props.name === 'language',
      )[0];
      assert.ok(langSelect, 'Expected <select name="language">');
      langSelect.props.onChange({currentTarget: {value: 'fr-FR'}});
      assert.equal(setItemCalls, 0, 'Must not call saveLanguage for unsupported locale');
      assert.equal(
        posted.filter((m) => m.data.action === 'saveLanguage').length,
        0,
        'Must not postMessage saveLanguage for unsupported locale',
      );
      harness.unmount();
    });
  });
});

test('R5-05c: ChartRecordTable tie-break comparator returns 0 on equal achievements and runs hook-free', () => {
  const {ChartRecordTable} = loadModule('plate-progress/ChartRecordTable.js');
  const versionInfo = {
    version_name: 'UNiVERSE',
    plate_name: {SSS: '星將'},
    dx_songs: ['A', 'B'],
    std_songs: [],
    dx_remaster_songs: [],
    std_remaster_songs: [],
  };
  const records = [
    {songName: 'A', genre: 'maimai', difficulty: 3, level: 13, chartType: 1, achievement: 100.5, fcap: 'FC', sync: null, version: 21, dxscore: null},
    {songName: 'B', genre: 'maimai', difficulty: 3, level: 13, chartType: 1, achievement: 100.5, fcap: 'FC', sync: null, version: 21, dxscore: null},
  ];
  const capturedComparators = [];
  const origSort = Array.prototype.sort;
  Array.prototype.sort = function (cmp) {
    if (typeof cmp === 'function') capturedComparators.push(cmp);
    return origSort.call(this, cmp);
  };
  let tree;
  try {
    tree = ChartRecordTable({
      d: 3,
      versionInfo,
      plateType: 'SSS',
      progressByPlate: {SSS: {3: {0: records, 1: records}}},
    });
  } finally {
    Array.prototype.sort = origSort;
  }
  assert.ok(tree);
  assert.ok(capturedComparators.length >= 2);
  for (const cmp of capturedComparators) {
    assert.equal(cmp({achievement: 100.5}, {achievement: 100.5}), 0);
  }
});

// ============================================================================
// 6. rating-calculator
// ============================================================================

test('R5-06a: ShareRating encodes AP+ bit 4, strips colons from export filenames, and defers URL.revokeObjectURL', () => {
  const {ShareRating} = loadModule('rating-calculator/components/ShareRating.js');
  const {LangContext} = loadModule('common/lang-react.js');

  const topRecord = {
    songName: 'Test Song',
    genre: 'maimai',
    difficulty: 3,
    level: 13.5,
    chartType: 1,
    achievement: 100.9,
    fcap: 'AP+',
    sync: null,
    rating: 290,
  };
  const ratingData = {
    date: new Date('2026-01-02T03:04:05.000Z'),
    playerName: 'Player',
    newChartRecords: [topRecord],
    oldChartRecords: [],
    newTopChartsCount: 1,
    oldTopChartsCount: 0,
  };
  const songDb = {
    getSongProperties: () => ({ico: 'abc123'}),
  };

  const clickedAnchors = [];
  const revokedUrls = [];
  const timeouts = [];
  const doc = createMockDocument();
  const origCreateElement = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = origCreateElement(tag);
    if (tag.toLowerCase() === 'a') {
      el.click = () => clickedAnchors.push(el);
    }
    return el;
  };
  const origSetTimeout = globalThis.setTimeout;
  const FakeURL = createFakeURL(
    () => 'blob:https://example.com/fake-url',
    (url) => revokedUrls.push(url),
  );

  globalThis.setTimeout = (cb, delay) => {
    timeouts.push({cb, delay});
    return timeouts.length;
  };
  try {
    withDomGlobals(
      {document: doc, URL: FakeURL},
      () => {
        const harness = createComponentHarness(ShareRating, new Map([[LangContext, 'en-US']]));
        const props = {gameRegion: 'intl', gameVer: 22, ratingData, songDb};
        harness.render(props);
        const tree = harness.render(props);
        const html = renderToStaticMarkup(tree);
        // chartType (1) | AP bit (4) === 5
        assert.ok(html.includes('ct=5'), `Expected AP+ chartType bit 4 encoded (ct=5), got: ${html}`);

        const links = findElements(tree, (n) => n.type === 'a' && typeof n.props.onClick === 'function');
        assert.ok(links.length >= 2, 'Expected export links');
        for (const link of links) {
          link.props.onClick({preventDefault() {}});
        }
        assert.ok(clickedAnchors.length >= 2);
        for (const a of clickedAnchors) {
          assert.equal(a.download.includes(':'), false, `Filename must not contain ":": ${a.download}`);
        }
        assert.equal(revokedUrls.length, 0, 'URL.revokeObjectURL must be deferred, not synchronous');
        for (const t of timeouts) t.cb();
        assert.equal(revokedUrls.length, clickedAnchors.length);
        harness.unmount();
      },
    );
  } finally {
    globalThis.setTimeout = origSetTimeout;
  }
});

test('R5-06b: OtherTools uses ?gameVersion=, rating-calculator RootComponent sets ko-KR title and catches loadSongDatabase rejection', async () => {
  const {OtherTools} = loadModule('rating-calculator/components/OtherTools.js');
  const {RootComponent} = loadModule('rating-calculator/components/RootComponent.js');
  const {LangContext} = loadModule('common/lang-react.js');

  const otherHtml = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'en-US'},
      React.createElement(OtherTools, {gameVer: 21}),
    ),
  );
  assert.ok(otherHtml.includes('../rating-visualizer/?gameVersion=21'), otherHtml);
  assert.equal(otherHtml.includes('?gameVer='), false, otherHtml);

  const koDoc = createMockDocument([], {
    origin: 'https://myjian.github.io',
    pathname: '/mai-tools/rating-calculator/',
    search: '?hl=ko-KR&gameVersion=22&region=intl',
  });
  let unhandled = false;
  const onUnhandled = () => {
    unhandled = true;
  };
  process.on('unhandledRejection', onUnhandled);
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    await withDomGlobals(
      {
        document: koDoc,
        fetch: async () => {
          throw new Error('DB down');
        },
        navigator: {language: 'ko-KR'},
      },
      async () => {
        const harness = createComponentHarness(RootComponent);
        harness.render();
        assert.equal(koDoc.title, 'maimai DX 레이팅 분석기');
        await new Promise((r) => setTimeout(r, 25));
        harness.unmount();
      },
    );
  } finally {
    console.warn = origWarn;
    process.off('unhandledRejection', onUnhandled);
  }
  assert.equal(unhandled, false, 'loadSongDatabase rejection must be caught');
});

test('R5-06c: rating-calculator RecommendedLevels uses hyphenated keys; CandidatesChartRecords & TopChartRecords do not mutate .order', () => {
  const {RecommendedLevels} = loadModule('rating-calculator/components/RecommendedLevels.js');
  const {RecommendedLevelRow} = loadModule('common/components/RecommendedLevelRow.js');
  const {CandidateChartRecords} = loadModule('rating-calculator/components/CandidatesChartRecords.js');
  const {TopChartRecords} = loadModule('rating-calculator/components/TopChartRecords.js');
  const {LangContext} = loadModule('common/lang-react.js');

  const recHarness = createComponentHarness(RecommendedLevels, new Map([[LangContext, 'en-US']]));
  const recTree = recHarness.render({
    gameRegion: 'intl',
    gameVer: 22,
    lowestNewChartRating: 250,
    lowestOldChartRating: 250,
  });
  const rows = findElements(recTree, (n) => n.type === RecommendedLevelRow);
  assert.ok(rows.length > 0);
  for (const row of rows) {
    assert.match(String(row.key), /^\d+-\d+$/, `Expected hyphenated key, got ${row.key}`);
  }
  recHarness.unmount();

  const makeRec = (i, rating) => ({
    songName: `Song ${i}`,
    genre: 'maimai',
    difficulty: 3,
    level: 13.5,
    levelIsEstimate: false,
    chartType: 1,
    achievement: 100.5,
    fcap: 'FC',
    sync: null,
    rating,
    order: 99,
  });
  const rec1 = makeRec(1, 290);
  const rec2 = makeRec(2, 280);
  const songDb = {
    gameVer: 22,
    region: 'intl',
    getSongProperties: () => ({dx: 1, name: 'Song 1', genre: 'maimai', debut: 22, lv: [0, 0, 0, 13.5]}),
  };
  const ratingData = {
    date: new Date('2026-01-01T00:00:00Z'),
    playerName: 'Tester',
    newChartRecords: [rec1, rec2],
    oldChartRecords: [rec1, rec2],
    newTopChartsCount: 1,
    oldTopChartsCount: 1,
  };

  withDomGlobals({}, () => {
    const topHarness = createComponentHarness(TopChartRecords, new Map([[LangContext, 'en-US']]));
    topHarness.render({songDatabase: songDb, records: [rec1, rec2], limit: 2, compactMode: true});
    assert.equal(rec1.order, 99, 'TopChartRecords must not mutate input record .order');
    assert.equal(rec2.order, 99, 'TopChartRecords must not mutate input record .order');
    topHarness.unmount();

    const candHarness = createComponentHarness(CandidateChartRecords, new Map([[LangContext, 'en-US']]));
    candHarness.render({songDatabase: songDb, ratingData, isCurrentVersion: true, songList: []});
    assert.equal(rec1.order, 99, 'CandidateChartRecords must not mutate input record .order');
    assert.equal(rec2.order, 99, 'CandidateChartRecords must not mutate input record .order');
    candHarness.unmount();
  });
});

// ============================================================================
// 7. rating-visualizer
// ============================================================================

test('R5-07a: rating-visualizer RootComponent honors ?gameVersion=21 and legacy ?gameVer=21', () => {
  const {RootComponent} = loadModule('rating-visualizer/RootComponent.js');
  const {RatingTable} = loadModule('rating-visualizer/RatingTable.js');
  const {RecommendedLevels} = loadModule('rating-visualizer/RecommendedLevels.js');

  for (const param of ['?gameVersion=21', '?gameVer=21']) {
    const doc = createMockDocument([], {
      origin: 'https://myjian.github.io',
      pathname: '/mai-tools/rating-visualizer/',
      search: param,
    });
    withDomGlobals({document: doc, localStorage: createMockStorage()}, () => {
      const harness = createComponentHarness(RootComponent);
      const tree = harness.render();
      const ratingTable = findElements(tree, (n) => n.type === RatingTable)[0];
      assert.ok(ratingTable);
      const lv13 = ratingTable.props.levels.find((l) => l.title === '13');
      const lv13p = ratingTable.props.levels.find((l) => l.title === '13+');
      assert.ok(lv13 && lv13p, `Expected 13 and 13+ levels for ${param}`);
      // BUDDiES (21): 13.6 is in 13, 13.7 is in 13+
      assert.equal(lv13.maxLv, 13.6, `${param}: 13.6 must belong to 13 in BUDDiES`);
      assert.equal(lv13p.minLv, 13.7, `${param}: 13.7 must start 13+ in BUDDiES`);

      const recLevels = findElements(tree, (n) => n.type === RecommendedLevels)[0];
      assert.ok(recLevels);
      assert.equal(recLevels.props.gameVer, 21);
      harness.unmount();
    });
  }
});

test('R5-07b: rating-visualizer RecommendedLevels passes gameVer, renders Korean 목표, and emits distinct keys', () => {
  const {RecommendedLevels} = loadModule('rating-visualizer/RecommendedLevels.js');
  const {RecommendedLevelRow} = loadModule('common/components/RecommendedLevelRow.js');
  const {LangContext} = loadModule('common/lang-react.js');

  withDomGlobals({document: createMockDocument([], {search: ''}), localStorage: createMockStorage()}, () => {
    const harness = createComponentHarness(RecommendedLevels, new Map([[LangContext, 'ko-KR']]));
    const tree = harness.render({gameVer: 21});
    const html = renderToStaticMarkup(React.createElement(LangContext.Provider, {value: 'ko-KR'}, tree));
    assert.ok(html.includes('목표'), html);
    assert.equal(html.includes('과녁'), false, html);

    const rows = findElements(tree, (n) => n.type === RecommendedLevelRow);
    assert.ok(rows.length > 0);
    const seen = new Set();
    for (const row of rows) {
      assert.equal(row.props.gameVer, 21);
      assert.match(String(row.key), /^.+-\d+$/);
      assert.equal(seen.has(row.key), false, `Duplicate key: ${row.key}`);
      seen.add(row.key);
    }
    harness.unmount();
  });
});

test('R5-07c: RatingVisualizer clears pending timeout on unmount and LvRankRatingSegment handles Enter/Space', () => {
  const {RatingVisualizer} = loadModule('rating-visualizer/RatingVisualizer.js');
  const {LvRankRatingSegment} = loadModule('rating-visualizer/LvRankRatingSegment.js');
  const {LvRatingContainer} = loadModule('rating-visualizer/LvRatingContainer.js');

  const cleared = [];
  const win = {
    setTimeout: () => 4242,
    location: {origin: 'https://myjian.github.io', pathname: '/', search: ''},
    addEventListener() {},
    removeEventListener() {},
  };
  const origClearTimeout = globalThis.clearTimeout;
  globalThis.clearTimeout = (id) => cleared.push(id);
  try {
    withDomGlobals({window: win}, () => {
      const harness = createComponentHarness(RatingVisualizer);
      const baseProps = {
        heightUnit: 2,
        maxRating: 300,
        levels: [{title: '13', minLv: 13.0, maxLv: 13.6}],
        canZoomIn: false,
        topPadding: 54,
        ranks: [{title: 'SSS+', minAchv: 100.5, maxAchv: 101.0, factor: 22.4}],
        onSetRange: () => {},
        axisLabelStep: 5,
      };
      let tree = harness.render(baseProps);
      let container = findElements(tree, (n) => n.type === LvRatingContainer)[0];
      assert.ok(container);
      // First call sets highlightInterval; second call on same interval schedules timeout
      container.props.onHighlightInterval(280, 290);
      tree = harness.render(baseProps);
      container = findElements(tree, (n) => n.type === LvRatingContainer)[0];
      container.props.onHighlightInterval(280, 290);
      harness.unmount();
    });
  } finally {
    globalThis.clearTimeout = origClearTimeout;
  }
  assert.ok(cleared.includes(4242), `Expected timeout 4242 cleared on unmount, got: ${cleared}`);

  const calls = [];
  const segHarness = createComponentHarness(LvRankRatingSegment);
  const segTree = segHarness.render({
    minAchv: 100.5,
    minLv: 13.5,
    minFactor: 0.224,
    maxAchv: 101.0,
    maxLv: 13.5,
    maxFactor: 0.224,
    heightUnit: 2,
    title: 'SSS+',
    highlightInterval: (a, b) => calls.push([a, b]),
  });
  const expectedMinRt = Math.floor(13.5 * 100.5 * 0.224);
  const expectedMaxRt = Math.floor(13.5 * 101.0 * 0.224);
  assert.equal(segTree.props.role, 'button');
  let prevented = 0;
  segTree.props.onKeyDown({key: 'Enter', preventDefault: () => prevented++});
  segTree.props.onKeyDown({key: ' ', preventDefault: () => prevented++});
  segTree.props.onKeyDown({key: 'Escape', preventDefault: () => prevented++});
  assert.equal(prevented, 2);
  assert.deepEqual(calls, [
    [expectedMinRt, expectedMaxRt],
    [expectedMinRt, expectedMaxRt],
  ]);
  segHarness.unmount();
});

// ============================================================================
// 8. chart-info/main.ts
// ============================================================================

test('R5-08: chart-info preserves song title & achievement on 4-line standard paste and avoids finalePctPerBreak concatenation', () => {
  const input = new MockElement('textarea', {className: 'input'});
  const analyzeBtn = new MockElement('button', {id: 'analyze'});
  const convertBtn = new MockElement('button', {id: 'convert'});
  const touchRow = new MockElement('tr', {className: 'touchRow'});
  const totalNoteCountLabel = new MockElement('td', {className: 'totalNoteCount'});
  const ids = [
    'resetLink',
    'chartInfoHeading',
    'howtoHeading',
    'description',
    'bookmarklet',
    'sampleInputs',
    'inputContainer',
    'songTitle',
    'tapCount',
    'holdCount',
    'slideCount',
    'touchCount',
    'breakCount',
    'totalNoteCount',
    'pctPerTap',
    'pctPerHold',
    'pctPerSlide',
    'pctPerTouch',
    'finalePctPerBreak',
    'dxPctPerBreak',
    'finaleMaxAchv',
  ];
  const elems = [
    input,
    analyzeBtn,
    convertBtn,
    touchRow,
    totalNoteCountLabel,
    ...ids.map((id) => new MockElement('span', {id})),
  ];
  const assigned = [];
  const doc = createMockDocument(elems, {
    origin: 'https://myjian.github.io',
    pathname: '/mai-tools/chart-info/',
    search: '?st=TestSong&nd=100-0-0-0-0_10-0-0-0-0_5-0-0-0-0_2-0-0-0-0',
  });
  doc.location.assign = (url) => assigned.push(url);
  const win = {
    location: doc.location,
    localStorage: createMockStorage(),
    origin: doc.location.origin,
    addEventListener() {},
    removeEventListener() {},
  };

  suppressConsole(['log'], () => {
    withDomGlobals({document: doc, window: win}, () => {
      loadModule('chart-info/main.js', {fresh: true});
      const firstBreakText = doc.getElementById('finalePctPerBreak').innerText;
      assert.match(firstBreakText, /^\d+\.\d{2}%$/, `Unexpected finalePctPerBreak: ${firstBreakText}`);

      // Repeat run on same DOM must replace text, not concatenate
      loadModule('chart-info/main.js', {fresh: true});
      const secondBreakText = doc.getElementById('finalePctPerBreak').innerText;
      assert.equal(secondBreakText, firstBreakText, `finalePctPerBreak concatenated: ${secondBreakText}`);

      // 4-line standard chart manual paste (6 lines total)
      // Note: loadModule ran twice on the same analyzeBtn so two listeners are attached.
      input.value = [
        'Standard Song',
        '100.5000%',
        '100 0 0 0 0',
        '10 0 0 0 0',
        '5 0 0 0 0',
        '2 0 0 0 0',
      ].join('\n');
      analyzeBtn.dispatchEvent({type: 'click'});
      assert.ok(assigned.length >= 1);
      const parsed = new URL(assigned[assigned.length - 1]);
      assert.equal(parsed.searchParams.get('st'), 'Standard Song');
      assert.equal(parsed.searchParams.get('ac'), '100.5000');
      assert.equal(parsed.searchParams.get('nd'), '100-0-0-0-0_10-0-0-0-0_5-0-0-0-0_2-0-0-0-0');
    });
  });
});

// ============================================================================
// 9. dx-achievement/DxAchievementCalculator.tsx
// ============================================================================

test('R5-09: DxAchievementCalculator buttons have type="button" and form onSubmit calls preventDefault', () => {
  const {DxAchievementCalculator} = loadModule('dx-achievement/DxAchievementCalculator.js');
  const doc = createMockDocument([], {
    origin: 'https://myjian.github.io',
    pathname: '/mai-tools/dx-achievement/',
    search: '',
  });
  withDomGlobals({document: doc}, () => {
    const harness = createComponentHarness(DxAchievementCalculator);
    const tree = harness.render();
    const form = findElements(tree, (n) => n.type === 'form')[0];
    assert.ok(form, 'Expected <form>');
    assert.equal(typeof form.props.onSubmit, 'function');
    let prevented = false;
    form.props.onSubmit({preventDefault: () => (prevented = true)});
    assert.equal(prevented, true);

    const buttons = findElements(tree, (n) => n.type === 'button');
    assert.equal(buttons.length, 2);
    for (const btn of buttons) {
      assert.equal(btn.props.type, 'button');
    }
    harness.unmount();
  });
});

// ============================================================================
// 10. index-page/MobileCreateManual.tsx
// ============================================================================

test('R5-10: MobileCreateManual fixes Korean typo, updates document.title per lang, and uses clipboard API with fallback', async () => {
  const {LangContext} = loadModule('common/lang-react.js');

  withDomGlobals({document: createMockDocument()}, () => {
    const {MobileCreateManual} = loadModule('index-page/MobileCreateManual.js');
    const koHtml = renderToStaticMarkup(
      React.createElement(LangContext.Provider, {value: 'ko-KR'}, React.createElement(MobileCreateManual)),
    );
    assert.ok(koHtml.includes('현재'), koHtml);
    assert.equal(koHtml.includes('현제'), false, koHtml);
  });

  // 1) clipboard.writeText present and resolves
  const doc1 = createMockDocument();
  let execCalls = 0;
  doc1.execCommand = () => {
    execCalls += 1;
    return true;
  };
  const written = [];
  withDomGlobals(
    {
      document: doc1,
      navigator: {
        language: 'ko-KR',
        clipboard: {
          writeText: async (txt) => written.push(txt),
        },
      },
    },
    () => {
      const {MobileCreateManual} = loadModule('index-page/MobileCreateManual.js');
      const harness = createComponentHarness(MobileCreateManual, new Map([[LangContext, 'ko-KR']]));
      const tree = harness.render();
      const inputEl = findElements(tree, (n) => n.type === 'input')[0];
      inputEl.ref.current = {select() {}};
      const link = findElements(tree, (n) => n.type === 'a')[0];
      link.props.onClick({preventDefault() {}});
      assert.equal(doc1.title, 'maimai 북마크 (MMBL)');
      assert.equal(written.length, 1);
      assert.equal(execCalls, 0);
      harness.unmount();
    },
  );

  // 2) clipboard absent -> execCommand fallback
  const doc2 = createMockDocument();
  let fallback2 = 0;
  doc2.execCommand = () => {
    fallback2 += 1;
    return true;
  };
  withDomGlobals({document: doc2, navigator: {language: 'zh-TW'}}, () => {
    const {MobileCreateManual} = loadModule('index-page/MobileCreateManual.js');
    const harness = createComponentHarness(MobileCreateManual, new Map([[LangContext, 'zh-TW']]));
    const tree = harness.render();
    const inputEl = findElements(tree, (n) => n.type === 'input')[0];
    inputEl.ref.current = {select() {}};
    const link = findElements(tree, (n) => n.type === 'a')[0];
    link.props.onClick({preventDefault() {}});
    assert.equal(doc2.title, 'maimai 書籤小工具合集 (MMBL)');
    assert.equal(fallback2, 1);
    harness.unmount();
  });

  // 3) clipboard.writeText rejects -> execCommand fallback
  const doc3 = createMockDocument();
  let fallback3 = 0;
  doc3.execCommand = () => {
    fallback3 += 1;
    return true;
  };
  await withDomGlobals(
    {
      document: doc3,
      navigator: {
        language: 'en-US',
        clipboard: {
          writeText: async () => {
            throw new Error('denied');
          },
        },
      },
    },
    async () => {
      const {MobileCreateManual} = loadModule('index-page/MobileCreateManual.js');
      const harness = createComponentHarness(MobileCreateManual, new Map([[LangContext, 'en-US']]));
      const tree = harness.render();
      const inputEl = findElements(tree, (n) => n.type === 'input')[0];
      inputEl.ref.current = {select() {}};
      const link = findElements(tree, (n) => n.type === 'a')[0];
      link.props.onClick({preventDefault() {}});
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(doc3.title, 'maimai bookmarklets (MMBL)');
      assert.equal(fallback3, 1);
      harness.unmount();
    },
  );
});

// ============================================================================
// 11. net-helpers.ts fetchPage
// ============================================================================

test('R5-11: fetchPage rejects response.ok === false and accepts minimal mocks omitting ok', async () => {
  const {fetchPage} = loadModule('common/net-helpers.js');

  await withDomGlobals(
    {
      document: createMockDocument([], {origin: 'https://maimaidx.jp'}),
      fetch: async () => ({ok: false, status: 503, text: async () => 'err'}),
      DOMParser: class {
        parseFromString(html) {
          return {html};
        }
      },
    },
    async () => {
      await assert.rejects(() => fetchPage('/maimai-mobile/home/'), /503/);
    },
  );

  await withDomGlobals(
    {
      document: createMockDocument([], {origin: 'https://maimaidx.jp'}),
      fetch: async () => ({text: async () => '<div>ok</div>'}),
      DOMParser: class {
        parseFromString(html) {
          return {html};
        }
      },
    },
    async () => {
      const res = await fetchPage('/maimai-mobile/home/');
      assert.equal(res.html, '<div>ok</div>');
    },
  );
});

// ============================================================================
// 12. fetchScoresFull & analyze-rating-in-newtab.ts
// ============================================================================

test('R5-12a: fetchScoresFull returns [] when fetchPage fails', async () => {
  const {fetchScoresFull} = loadModule('common/fetch-self-score.js');
  const {SongDatabase} = loadModule('common/song-props.js');
  await suppressConsole(['warn'], async () => {
    await withDomGlobals(
      {
        document: createMockDocument([], {origin: 'https://maimaidx.jp'}),
        fetch: async () => ({ok: false, status: 500, text: async () => ''}),
      },
      async () => {
        const res = await fetchScoresFull(3, new Map(), new SongDatabase(22, 'jp', false));
        assert.deepEqual(res, []);
      },
    );
  });
});

test('R5-12b: analyze-rating-in-newtab sends partial scores on failed fetchRecentPlays and guards missing DOM nodes', async () => {
  const makeEnv = (pathname, bodyChildren) => {
    const listeners = [];
    const doc = createMockDocument(bodyChildren, {
      origin: 'https://maimaidx.jp',
      pathname,
    });
    const win = {
      location: doc.location,
      localStorage: createMockStorage({
        MaiToolsGameVer: '22',
        MaiToolsGameVerExpire: String(Date.now() + 60000),
        magicVer22: JSON.stringify({value: [], expiration: Date.now() + 60000}),
      }),
      origin: doc.location.origin,
      addEventListener(type, fn) {
        if (type === 'message') listeners.push(fn);
      },
      removeEventListener() {},
    };
    return {doc, win, listeners};
  };

  // Missing playCountDiv on /playerData/
  const env1 = makeEnv('/maimai-mobile/playerData/', [
    new MockElement('div', {className: 'basic_block p_10 f_0'}, [
      new MockElement('div', {className: 'name_block'}, [new MockText('Player')]),
    ]),
  ]);
  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {document: env1.doc, window: env1.win, localStorage: env1.win.localStorage, fetch: async () => ({ok: false, status: 500, text: async () => ''})},
      async () => {
        assert.doesNotThrow(() => loadModule('scripts/analyze-rating-in-newtab.js', {fresh: true}));
        await new Promise((r) => setTimeout(r, 15));
      },
    );
  });

  // Missing .name_block on /home/ without .comment_block.f_l.f_12 + failed fetchRecentPlays
  const env2 = makeEnv('/maimai-mobile/home/', [new MockElement('div', {className: 'basic_block p_10 f_0'})]);
  const sent = [];
  const mockSource = {postMessage: (data) => sent.push(data)};
  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: env2.doc,
        window: env2.win,
        localStorage: env2.win.localStorage,
        fetch: async (url) => {
          if (String(url).includes('/record/')) {
            return {ok: false, status: 502, text: async () => ''};
          }
          return {ok: true, status: 200, text: async () => '<html><body></body></html>'};
        },
        DOMParser: class {
          parseFromString() {
            return createMockDocument();
          }
        },
      },
      async () => {
        loadModule('scripts/analyze-rating-in-newtab.js', {fresh: true});
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(env2.listeners.length, 1);
        await env2.listeners[0]({
          origin: 'https://vaporlocomotive-dev.github.io',
          source: mockSource,
          data: {action: 'fetchScoresFull', payload: 'ko-KR'},
        });
        assert.ok(sent.some((m) => m.action === 'setPlayerScore'), `Expected setPlayerScore, got: ${JSON.stringify(sent)}`);
        assert.ok(sent.some((m) => m.action === 'showProgress' && m.payload === ''), 'Expected progress cleared');
      },
    );
  });
});

// ============================================================================
// 13. analyze-friend-rating-in-new-tab.ts
// ============================================================================

test('R5-13: analyze-friend-rating-in-new-tab guards missing [name=idx]/comment blocks and localizes Korean strings', async () => {
  const src = fs.readFileSync(
    path.join(repoRoot, 'src', 'scripts', 'analyze-friend-rating-in-new-tab.ts'),
    'utf8',
  );
  assert.ok(src.includes("plateProgress: '플레이트'"));
  assert.equal(src.includes('TODO: translation'), false);

  const favParent = new MockElement('div', {className: 'friend_block'}, [
    new MockImageElement({className: 'friend_favorite_icon'}),
    new MockElement('div', {className: 'name_block'}, [new MockText('Friend')]),
  ]);
  const doc = createMockDocument([favParent], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/friend/',
  });
  const win = {
    location: doc.location,
    localStorage: createMockStorage({
      MaiToolsGameVer: '22',
      MaiToolsGameVerExpire: String(Date.now() + 60000),
    }),
    origin: doc.location.origin,
    addEventListener() {},
    removeEventListener() {},
  };
  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals({document: doc, window: win, localStorage: win.localStorage}, async () => {
      assert.doesNotThrow(() =>
        loadModule('scripts/analyze-friend-rating-in-new-tab.js', {fresh: true}),
      );
      await new Promise((r) => setTimeout(r, 15));
    });
  });
});

// ============================================================================
// 14. score-sort.ts
// ============================================================================

test('R5-14: score-sort guards malformed rank URLs, unknown apfc/vs/dxStar values, and addSummaryBlock failures', async () => {
  const makeRow = (name, rankSrc, apfcSrc, dxStarVal) => {
    const inner = new MockElement('div', {className: 'pointer music_master_score_back'}, [
      new MockElement('div', {className: 'music_lv_block'}, [new MockText('13')]),
      new MockElement('div', {className: 'music_name_block'}, [new MockText(name)]),
      new MockElement('div', {className: 'music_score_block'}, [new MockText('100.0000%')]),
      new MockImageElement({className: 'f_r', src: apfcSrc}),
      new MockImageElement({className: 'f_r', src: rankSrc}),
    ]);
    return new MockElement('div', {className: 'w_450 m_15 p_r f_0', dataset: {dxStar: dxStarVal}}, [
      inner,
    ]);
  };
  const wrapper = new MockElement('div', {className: 'main_wrapper t_c'}, [
    new MockElement('div', {className: 'screw_block m_15'}, [new MockText('maimai')]),
    makeRow(
      'Bad Row',
      'not-a-valid-url',
      'https://maimaidx.jp/maimai-mobile/img/music_icon_unknownap.png',
      'unknown-star',
    ),
  ]);
  const doc = createMockDocument([wrapper], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/record/musicGenre/search/',
    search: '?diff=3',
  });
  const storage = createMockStorage({
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
    magicVer25: JSON.stringify({value: [], expiration: Date.now() + 60000}),
  });

  await suppressConsole(['log', 'warn', 'error'], async () => {
    await withDomGlobals(
      {
        document: doc,
        localStorage: storage,
        fetch: async () => ({ok: false, status: 500, text: async () => ''}),
        DOMParser: class {
          parseFromString() {
            return createMockDocument();
          }
        },
      },
      async () => {
        loadModule('scripts/score-sort.js', {fresh: true});
        await new Promise((r) => setTimeout(r, 20));
        const select = doc.querySelector('#scoreSortContainer select');
        assert.ok(select);
        for (const sortVal of ['RankDes', 'ApFcDes', 'DxStarDes']) {
          assert.doesNotThrow(() => select.dispatchEvent({type: 'change', target: {value: sortVal}}));
        }
      },
    );
  });

  // Friend VS page: failing addSummaryBlock fetch + missing vsResultBlock / short columns
  const vsRow = new MockElement('div', {className: 'w_450 m_15 f_0'}, [
    new MockElement('table', {}, [
      new MockElement('tr', {}, [
        new MockElement('td'),
        new MockElement('td', {}, [new MockImageElement({src: ''})]),
      ]),
    ]),
  ]);
  const vsWrapper = new MockElement('div', {className: 'main_wrapper t_c'}, [
    new MockElement('div', {className: 'screw_block m_15'}, [new MockText('VS')]),
    vsRow,
  ]);
  const vsDoc = createMockDocument([vsWrapper], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/friend/friendGenreVs/battleStart/',
    search: '?genre=99&diff=3&scoreType=1',
  });
  await suppressConsole(['log', 'warn', 'error'], async () => {
    await withDomGlobals(
      {
        document: vsDoc,
        localStorage: storage,
        fetch: async () => ({ok: false, status: 503, text: async () => ''}),
        DOMParser: class {
          parseFromString() {
            return createMockDocument();
          }
        },
      },
      async () => {
        assert.doesNotThrow(() => loadModule('scripts/score-sort.js', {fresh: true}));
        await new Promise((r) => setTimeout(r, 20));
        const select = vsDoc.querySelector('#scoreSortContainer select');
        if (select) {
          assert.doesNotThrow(() =>
            select.dispatchEvent({type: 'change', target: {value: 'VsResultAsc'}}),
          );
        }
      },
    );
  });

  // Short summary table columns don't throw
  const src = fs.readFileSync(path.join(repoRoot, 'src', 'scripts', 'score-sort.ts'), 'utf8');
  assert.ok(src.includes('if (columns.length < 7)'), 'Expected rank summary columns guard');
  assert.ok(src.includes('if (columns.length < 4)'), 'Expected apfc summary columns guard');
  assert.ok(src.includes('if (columns.length < 5)'), 'Expected sync/dxStar summary columns guard');
});

// ============================================================================
// 15. score-download.ts
// ============================================================================

test('R5-15: score-download guards missing container, disables button while fetching, handles failing loadSongDatabase, and localizes ko-KR', async () => {
  const src = fs.readFileSync(path.join(repoRoot, 'src', 'scripts', 'score-download.ts'), 'utf8');
  assert.ok(src.includes("pleaseFavoriteFriend: '점수를 불러오지 못했습니다. 친구를 즐겨찾기에 추가해 주세요.'"));

  // Missing .see_through_block does not throw
  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: createMockDocument([], {origin: 'https://maimaidx.jp', pathname: '/maimai-mobile/'}),
      },
      async () => {
        assert.doesNotThrow(() => loadModule('scripts/score-download.js', {fresh: true}));
      },
    );
  });

  // Failing loadSongDatabase disables button during flight, shows error, and re-enables button
  class MockButtonElement extends MockElement {
    constructor(attrs = {}, children = []) {
      super('button', attrs, children);
      this.disabled = false;
    }
  }
  const container = new MockElement('div', {className: 'see_through_block'});
  const doc = createMockDocument([container], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/record/',
  });
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag) => (tag.toLowerCase() === 'button' ? new MockButtonElement() : origCreate(tag));
  const storage = createMockStorage();
  let rejectFetch;
  const fetchPromise = new Promise((_, rej) => {
    rejectFetch = rej;
  });
  const origHTMLButton = globalThis.HTMLButtonElement;
  globalThis.HTMLButtonElement = MockButtonElement;
  try {
    await suppressConsole(['log', 'warn'], async () => {
      await withDomGlobals(
        {
          document: doc,
          localStorage: storage,
          fetch: () => fetchPromise,
        },
        async () => {
          loadModule('scripts/score-download.js', {fresh: true});
          const buttons = doc.querySelectorAll('button');
          const fetchBtn = buttons[0];
          assert.ok(fetchBtn);
          assert.equal(fetchBtn.disabled, false);
          fetchBtn.dispatchEvent({type: 'click', currentTarget: fetchBtn, preventDefault() {}});
          await new Promise((r) => setTimeout(r, 5));
          assert.equal(fetchBtn.disabled, true, 'Fetch button must be disabled while fetching');
          rejectFetch(new Error('SongDB failed'));
          await new Promise((r) => setTimeout(r, 20));
          assert.equal(fetchBtn.disabled, false, 'Fetch button must be re-enabled after error');
          const textarea = doc.getElementById('outputText');
          assert.ok(textarea.value.includes('SongDB failed'), textarea.value);
        },
      );
    });
  } finally {
    if (origHTMLButton === undefined) delete globalThis.HTMLButtonElement;
    else globalThis.HTMLButtonElement = origHTMLButton;
  }
});

// ============================================================================
// 16. score-converter.ts
// ============================================================================

test('R5-16: score-converter omits U+FE0F, guards missing DOM nodes, and sends apFc/sync/rank images even when music_img is missing', async () => {
  const src = fs.readFileSync(path.join(repoRoot, 'src', 'scripts', 'score-converter.ts'), 'utf8');
  assert.equal(src.includes('\uFE0F分析分數'), false, 'Must not contain U+FE0F before 分析分數');
  assert.ok(src.includes("analyzeScore: '分析分數 ↗'"));

  const resultBlock = new MockElement('div', {className: 'playlog_result_innerblock'}, [
    new MockImageElement({src: 'https://maimaidx.jp/maimai-mobile/img/dummy.png'}),
    new MockImageElement({src: 'https://maimaidx.jp/maimai-mobile/img/fc.png'}),
    new MockImageElement({src: 'https://maimaidx.jp/maimai-mobile/img/fs.png'}),
  ]);
  const rankImg = new MockImageElement({
    className: 'playlog_scorerank',
    src: 'https://maimaidx.jp/maimai-mobile/img/sss.png',
  });
  const doc = createMockDocument([resultBlock, rankImg], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/record/playlogDetail/',
  });
  const listeners = [];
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
  const mockSource = {postMessage: (data) => posted.push(data)};
  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: doc,
        window: win,
        fetch: async () => ({ok: true, blob: async () => new Blob(['img'], {type: 'image/png'})}),
      },
      async () => {
        assert.doesNotThrow(() => loadModule('scripts/score-converter.js', {fresh: true}));
        assert.equal(listeners.length, 1);
        listeners[0]({
          origin: 'https://vaporlocomotive-dev.github.io',
          source: mockSource,
          data: {action: 'ready'},
        });
        await new Promise((r) => setTimeout(r, 20));
        const actions = posted.map((m) => m.action);
        assert.ok(actions.includes('apFcImage'), `Expected apFcImage, got ${actions}`);
        assert.ok(actions.includes('syncImage'), `Expected syncImage, got ${actions}`);
        assert.ok(actions.includes('rankImage'), `Expected rankImage, got ${actions}`);
        assert.equal(actions.includes('songImage'), false);
      },
    );
  });
});

// ============================================================================
// 17. recent-play-downloader.ts & album-download-helper.ts
// ============================================================================

test('R5-17a: recent-play-downloader guards missing footer, missing .playRecordContainer, and rejected domtoimage.toPng', () => {
  const src = fs.readFileSync(
    path.join(repoRoot, 'src', 'scripts', 'recent-play-downloader.ts'),
    'utf8',
  );
  assert.ok(src.includes('if (!elem) {'), 'Expected guard for missing .playRecordContainer');
  assert.ok(src.includes('.catch('), 'Expected .catch() on domtoimage.toPng');
  assert.ok(src.includes('footer?.append('), 'Expected optional chaining on footer');

  // Trigger error path with no <footer>
  const titleImg = new MockImageElement({className: 'title'});
  const wrapper = new MockElement('div', {className: 'main_wrapper'}, [titleImg]);
  const doc = createMockDocument([wrapper], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/record/',
  });
  return suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: doc,
        localStorage: createMockStorage(),
        fetch: async () => {
          throw new Error('boom');
        },
      },
      async () => {
        assert.doesNotThrow(() => loadModule('scripts/recent-play-downloader.js', {fresh: true}));
        await new Promise((r) => setTimeout(r, 20));
      },
    );
  });
});

test('R5-17b: album-download-helper does not append literal "undefined" when songnameBlock.childNodes is empty', async () => {
  const songnameBlock = new MockElement('div', {className: 'black_block'});
  const img = new MockImageElement({
    className: 'w_430',
    src: 'https://maimaidx.jp/maimai-mobile/img/photo.jpg',
  });
  const row = new MockElement('div', {className: 'album_row'}, [
    songnameBlock,
    new MockElement('div', {className: 'block_info'}, [new MockText('2026/01/01 12:00')]),
    img,
  ]);
  const doc = createMockDocument([row], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/record/musicGenre/',
  });
  const FakeURL = createFakeURL(() => 'blob:https://maimaidx.jp/photo');
  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: doc,
        URL: FakeURL,
        fetch: async () => ({
          ok: true,
          status: 200,
          blob: async () => new Blob(['img'], {type: 'image/jpeg'}),
        }),
      },
      async () => {
        loadModule('scripts/album-download-helper.js', {fresh: true});
        await new Promise((r) => setTimeout(r, 20));
        const link = songnameBlock.querySelector('a');
        assert.ok(link, 'Expected download link appended');
        assert.equal(link.textContent.includes('undefined'), false, link.textContent);
      },
    );
  });
});

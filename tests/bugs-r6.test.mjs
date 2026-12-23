import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

import {
  createMockDocument,
  createMockStorage,
  getCompiledDir,
  loadModule,
  MockElement,
  MockImageElement,
  MockInputElement,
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

function createFakeURL(createObjectURLImpl, revokeObjectURLImpl = () => {}) {
  return class FakeURL extends URL {
    static createObjectURL = createObjectURLImpl;
    static revokeObjectURL = revokeObjectURLImpl;
  };
}

function getAllHtmlFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      getAllHtmlFiles(fullPath, out);
    } else if (entry.name.endsWith('.html')) {
      out.push(fullPath);
    }
  }
  return out.sort();
}

// ============================================================================
// 1. finaleBacktracing.ts
// ============================================================================

test('R6-01: finaleBacktracing enforces >200 break guard, rejects invalid inputs, emits no console.log, and computes exact results', () => {
  const {calculateDxAchvFromFinaleResult} = loadModule('dx-achievement/finaleBacktracing.js');
  const logs = [];
  const origLog = console.log;
  console.log = (...args) => logs.push(args);
  try {
    suppressConsole(['warn'], () => {
      // > 200 break count DoS guard
      assert.equal(
        calculateDxAchvFromFinaleResult(100, 520000, 520000, [201, 0, 0, 0]).size,
        0,
      );
      assert.equal(
        calculateDxAchvFromFinaleResult(100, 520000, 400000, [100, 101, 0, 0]).size,
        0,
      );

      // Rejects non-integer, negative, and non-finite inputs
      assert.equal(calculateDxAchvFromFinaleResult(100, 10000, 2600, [1.5, 0, 0, 0]).size, 0);
      assert.equal(calculateDxAchvFromFinaleResult(100, 10000, 2600, [-1, 2, 0, 0]).size, 0);
      assert.equal(calculateDxAchvFromFinaleResult(100, 10000, 2600, [Infinity, 0, 0, 0]).size, 0);
      assert.equal(calculateDxAchvFromFinaleResult(NaN, 10000, 2600, [1, 0, 0, 0]).size, 0);
      assert.equal(calculateDxAchvFromFinaleResult(Infinity, 10000, 2600, [1, 0, 0, 0]).size, 0);
      assert.equal(calculateDxAchvFromFinaleResult(100, NaN, 2600, [1, 0, 0, 0]).size, 0);
      assert.equal(calculateDxAchvFromFinaleResult(100, Infinity, 2600, [1, 0, 0, 0]).size, 0);
      assert.equal(calculateDxAchvFromFinaleResult(100, 10000, NaN, [1, 0, 0, 0]).size, 0);
      assert.equal(calculateDxAchvFromFinaleResult(100, 10000, -100, [1, 0, 0, 0]).size, 0);
      assert.equal(calculateDxAchvFromFinaleResult(100, 10000, 20000, [1, 0, 0, 0]).size, 0);
      assert.equal(calculateDxAchvFromFinaleResult(100, 10000, 0, [0, 0, 0, 0]).size, 0);

      // Exact single break result: 1x 2600 -> 100% base + 1% bonus = 101.0000%
      const single = calculateDxAchvFromFinaleResult(104, 2600, 2600, [1, 0, 0, 0]);
      assert.deepEqual(Array.from(single.keys()), ['101.0000']);
      assert.equal(single.get('101.0000').get(2600), 1);

      // Case with both 2000 and 1250 great breaks (used to spam console.log)
      const twoGreats = calculateDxAchvFromFinaleResult(65, 3250, 3250, [0, 2, 0, 0]);
      assert.equal(twoGreats.size, 1);
      assert.deepEqual(Array.from(twoGreats.keys()), ['65.4000']);
      const greatDist = twoGreats.get('65.4000');
      assert.equal(greatDist.get(2000), 1);
      assert.equal(greatDist.get(1500), 0);
      assert.equal(greatDist.get(1250), 1);

      // Known example song (全人類ノ非想天則 EXPERT)
      const example = calculateDxAchvFromFinaleResult(100.46, 385300, 170850, [65, 2, 0, 0]);
      assert.ok(example.size >= 1, 'Expected valid distribution for example input');
      for (const key of example.keys()) {
        assert.match(key, /^\d+\.\d{4}$/);
      }
    });
  } finally {
    console.log = origLog;
  }
  assert.equal(logs.length, 0, `Expected zero console.log calls, got: ${JSON.stringify(logs)}`);
});

// ============================================================================
// 2. DxAchievementCalculator.tsx
// ============================================================================

test('R6-02: DxAchievementCalculator resets stale results when inputs are cleared, labels all 7 inputs, and avoids negative bs=-1 in share URL', () => {
  const {DxAchievementCalculator} = loadModule('dx-achievement/DxAchievementCalculator.js');

  const baseSearch = '?achv=100.46&bs=170850&ts=385300&bj=65-2-0-0';

  // Verify all 7 inputs have matching <label htmlFor> and clearing each resets result
  const clearCases = [
    {label: 'finaleAchv', predicate: (n) => n.type === 'input' && n.props.id === 'finaleAchv', name: undefined},
    {label: 'totalScore', predicate: (n) => n.type === 'input' && n.props.name === 'totalScore', name: 'totalScore'},
    {label: 'breakScore', predicate: (n) => n.type === 'input' && n.props.name === 'breakScore', name: 'breakScore'},
    {label: 'break_0', predicate: (n) => n.type === 'input' && n.props.name === 'break_0', name: 'break_0'},
  ];

  for (const c of clearCases) {
    const doc = createMockDocument([], {
      origin: 'https://vaporlocomotive-dev.github.io',
      pathname: '/mai-tools/dx-achievement/',
      search: baseSearch,
    });
    suppressConsole(['warn'], () => {
      withDomGlobals({document: doc}, () => {
        const harness = createComponentHarness(DxAchievementCalculator);
        let tree = harness.render();

        const h3Before = findElements(tree, (n) => n.type === 'h3')[0];
        assert.ok(h3Before);
        assert.equal(
          h3Before.props.children.includes('?'),
          false,
          `Expected computed DX achievement before clearing ${c.label}, got: ${h3Before.props.children}`,
        );

        // Check all 7 inputs have matching <label htmlFor> on the first pass
        if (c.label === 'finaleAchv') {
          const inputs = findElements(tree, (n) => n.type === 'input');
          const labels = findElements(tree, (n) => n.type === 'label');
          assert.equal(inputs.length, 7, 'Expected 7 inputs');
          const labelTargets = new Set(labels.map((l) => l.props.htmlFor));
          for (const inp of inputs) {
            assert.ok(inp.props.id, `Input ${inp.props.name || ''} must have an id`);
            assert.ok(
              labelTargets.has(inp.props.id),
              `Input id="${inp.props.id}" must have an associated <label htmlFor="${inp.props.id}">`,
            );
          }
        }

        const input = findElements(tree, c.predicate)[0];
        assert.ok(input, `Missing input for ${c.label}`);
        input.props.onChange({currentTarget: {name: c.name, value: ''}});

        tree = harness.render();
        const h3After = findElements(tree, (n) => n.type === 'h3')[0];
        assert.equal(
          h3After.props.children,
          'DX Achievement: ?',
          `Clearing ${c.label} must reset result to "DX Achievement: ?"`,
        );

        const shareLink = findElements(tree, (n) => n.type === 'a')[0];
        assert.ok(shareLink);
        const parsed = new URL('https://example.com/' + shareLink.props.href);
        const bsParam = parsed.searchParams.get('bs');
        assert.notEqual(bsParam, '-1', `Share URL must never emit bs=-1: ${shareLink.props.href}`);
        if (c.label === 'breakScore') {
          assert.equal(
            bsParam,
            null,
            `Share URL must omit bs when breakScore is cleared: ${shareLink.props.href}`,
          );
          const roundTripDoc = createMockDocument([], {
            origin: 'https://vaporlocomotive-dev.github.io',
            pathname: '/mai-tools/dx-achievement/',
            search: shareLink.props.href,
          });
          withDomGlobals({document: roundTripDoc}, () => {
            const rtHarness = createComponentHarness(DxAchievementCalculator);
            const rtTree = rtHarness.render();
            const rtH3 = findElements(rtTree, (n) => n.type === 'h3')[0];
            assert.equal(
              rtH3.props.children,
              'DX Achievement: ?',
              `Re-mounting cleared breakScore share link must still render "?": ${shareLink.props.href}`,
            );
            rtHarness.unmount();
          });
        } else {
          assert.ok(Number(bsParam) >= 0, `Share URL bs must be >= 0: ${shareLink.props.href}`);
        }

        harness.unmount();
      });
    });
  }

  // Fresh load (no query params) and omitted bs must render '?'
  for (const search of ['', '?ts=10000&achv=90&bj=0-0-0-4']) {
    const doc = createMockDocument([], {
      origin: 'https://vaporlocomotive-dev.github.io',
      pathname: '/mai-tools/dx-achievement/',
      search,
    });
    withDomGlobals({document: doc}, () => {
      const harness = createComponentHarness(DxAchievementCalculator);
      const tree = harness.render();
      const h3 = findElements(tree, (n) => n.type === 'h3')[0];
      assert.equal(h3.props.children, 'DX Achievement: ?', `Expected "?" for ${search || '(empty)'}`);
      harness.unmount();
    });
  }

  // Explicit bs=0 with 4 break misses (bj=0-0-0-4) must compute a valid DX achievement
  {
    const doc = createMockDocument([], {
      origin: 'https://vaporlocomotive-dev.github.io',
      pathname: '/mai-tools/dx-achievement/',
      search: '?ts=10000&achv=90&bs=0&bj=0-0-0-4',
    });
    withDomGlobals({document: doc}, () => {
      const harness = createComponentHarness(DxAchievementCalculator);
      const tree = harness.render();
      const h3 = findElements(tree, (n) => n.type === 'h3')[0];
      assert.ok(h3);
      assert.equal(
        h3.props.children.includes('?'),
        false,
        `Expected valid DX achievement for explicit bs=0 with bj=0-0-0-4, got: ${h3.props.children}`,
      );
      const shareLink = findElements(tree, (n) => n.type === 'a')[0];
      const parsed = new URL('https://example.com/' + shareLink.props.href);
      assert.equal(parsed.searchParams.get('bs'), '0');
      harness.unmount();
    });
  }

  // Verify clearing in zh-TW & ko-KR produces localized reset string
  const localized = [
    {hl: 'zh-TW', expected: 'DX 達成率: ?'},
    {hl: 'ko-KR', expected: 'DX 정확도: ?'},
  ];
  for (const {hl, expected} of localized) {
    const doc = createMockDocument([], {
      origin: 'https://vaporlocomotive-dev.github.io',
      pathname: '/mai-tools/dx-achievement/',
      search: `${baseSearch}&hl=${hl}`,
    });
    withDomGlobals({document: doc}, () => {
      const harness = createComponentHarness(DxAchievementCalculator);
      let tree = harness.render();
      const achvInput = findElements(tree, (n) => n.type === 'input' && n.props.id === 'finaleAchv')[0];
      achvInput.props.onChange({currentTarget: {value: ''}});
      tree = harness.render();
      const h3 = findElements(tree, (n) => n.type === 'h3')[0];
      assert.equal(h3.props.children, expected);
      harness.unmount();
    });
  }
});

// ============================================================================
// 3. MultiplierTable.tsx
// ============================================================================

test('R6-03: MultiplierTable resets rating to 0 when level or achv is cleared and sets localized aria-labels', () => {
  const {MultiplierTable} = loadModule('rating-visualizer/MultiplierTable.js');
  const {LangContext} = loadModule('common/lang-react.js');

  const locales = [
    {lang: 'en-US', levelLabel: 'Level', achvLabel: 'Achievement'},
    {lang: 'zh-TW', levelLabel: '等級', achvLabel: '達成率'},
    {lang: 'ko-KR', levelLabel: '레벨', achvLabel: '정확도'},
  ];

  for (const {lang, levelLabel, achvLabel} of locales) {
    const harness = createComponentHarness(MultiplierTable, new Map([[LangContext, lang]]));
    let tree = harness.render();

    const levelInput = findElements(tree, (n) => n.type === 'input' && n.props.name === 'level')[0];
    const achvInput = findElements(tree, (n) => n.type === 'input' && n.props.name === 'achv')[0];
    assert.ok(levelInput && achvInput);
    assert.equal(levelInput.props['aria-label'], levelLabel);
    assert.equal(achvInput.props['aria-label'], achvLabel);

    const calcTable = findElements(tree, (n) => n.type === 'table' && n.props.className === 'calculatorTable')[0];
    const getRatingCell = (root) => {
      const tbl = findElements(root, (n) => n.type === 'table' && n.props.className === 'calculatorTable')[0];
      const tds = findElements(tbl, (n) => n.type === 'td');
      return tds[2].props.children;
    };
    assert.ok(calcTable);
    assert.ok(getRatingCell(tree) > 0, 'Initial rating should be > 0');

    // Clear level
    levelInput.props.onChange({currentTarget: {value: ''}});
    tree = harness.render();
    assert.equal(getRatingCell(tree), 0, 'Clearing level must reset rating to 0');

    // Restore level, clear achv
    const lvAfter = findElements(tree, (n) => n.type === 'input' && n.props.name === 'level')[0];
    lvAfter.props.onChange({currentTarget: {value: '13'}});
    tree = harness.render();
    assert.ok(getRatingCell(tree) > 0);

    const achvAfter = findElements(tree, (n) => n.type === 'input' && n.props.name === 'achv')[0];
    achvAfter.props.onChange({currentTarget: {value: ''}});
    tree = harness.render();
    assert.equal(getRatingCell(tree), 0, 'Clearing achv must reset rating to 0');

    harness.unmount();
  }
});

// ============================================================================
// 4. analyze-friend-rating-in-new-tab.ts
// ============================================================================

test('R6-04: analyze-friend-rating-in-new-tab omits .analyzeSpan when [name=idx] missing/empty and inserts Korean 플레이트 link for valid idx', async () => {
  const makeFriendBlock = (idxValue) => {
    const children = [
      new MockImageElement({className: 'friend_favorite_icon'}),
      new MockElement('div', {className: 'name_block'}, [new MockText('Friend')]),
      new MockElement('div', {className: 'friend_comment_block'}),
    ];
    if (idxValue !== null) {
      children.push(new MockInputElement({name: 'idx', value: idxValue}));
    }
    return new MockElement('div', {className: 'friend_block'}, children);
  };

  const missingIdxBlock = makeFriendBlock(null);
  const emptyIdxBlock = makeFriendBlock('');
  const validIdxBlock = makeFriendBlock('98765');

  const doc = createMockDocument([missingIdxBlock, emptyIdxBlock, validIdxBlock], {
    origin: 'https://maimaidx-eng.com',
    pathname: '/maimai-mobile/friend/',
  });
  const storage = createMockStorage({
    MaiToolsLang: 'ko-KR',
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
  });
  const win = {
    location: doc.location,
    localStorage: storage,
    origin: doc.location.origin,
    addEventListener() {},
    removeEventListener() {},
  };

  const makeFriendScoreDoc = (songName) =>
    createMockDocument([
      new MockElement('div', {className: 'main_wrapper t_c'}, [
        new MockElement('div', {className: 'w_450 m_15 p_3 f_0'}, [
          new MockElement('div', {className: 'music_lv_block'}, [new MockText('13')]),
          new MockElement('div', {className: 'music_name_block'}, [new MockText(songName)]),
          new MockElement('table', {}, [
            new MockElement('tr', {}, [
              new MockElement('td'),
              new MockElement('td'),
              new MockElement('td', {className: 'w_120 f_b'}, [new MockText('100.0000%')]),
            ]),
            new MockElement('tr', {}, [
              new MockElement('td'),
              new MockElement('td', {}, [
                new MockImageElement({src: 'https://maimaidx.jp/img/music_icon_back.png'}),
                new MockImageElement({src: 'https://maimaidx.jp/img/music_icon_back.png'}),
              ]),
            ]),
          ]),
        ]),
      ]),
    ]);

  const masterDoc = makeFriendScoreDoc('PartialSong');
  const emptyDoc = createMockDocument([new MockElement('div', {className: 'main_wrapper t_c'})]);
  const posted = [];
  const alerts = [];
  const mockSource = {postMessage: (msg) => posted.push(msg)};

  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: doc,
        window: win,
        localStorage: storage,
        navigator: {language: 'ko-KR'},
        alert: (msg) => alerts.push(msg),
        fetch: async (url) => {
          const urlStr = String(url);
          if (urlStr.includes('diff=4')) {
            throw new Error('ReMASTER unavailable');
          }
          return {ok: true, status: 200, text: async () => urlStr};
        },
        DOMParser: class {
          parseFromString(url) {
            return String(url).includes('diff=3') ? masterDoc : emptyDoc;
          }
        },
      },
      async () => {
        loadModule('scripts/analyze-friend-rating-in-new-tab.js', {fresh: true});
        await new Promise((r) => setTimeout(r, 20));

        assert.equal(missingIdxBlock.querySelector('.analyzeSpan'), null);
        assert.equal(emptyIdxBlock.querySelector('.analyzeSpan'), null);

        const span = validIdxBlock.querySelector('.analyzeSpan');
        assert.ok(span, 'Expected .analyzeSpan inserted for valid friend idx');
        const links = span.querySelectorAll('a');
        assert.equal(links.length, 2);
        assert.equal(links[1].textContent, '플레이트');
        assert.ok(links[1].href.includes('friendIdx=98765'), links[1].href);

        // Exercise fetchFriendRecords partial failure (diff=4 rejects, diff=3 resolves)
        assert.equal(typeof win.friendRatingCalcMsgListener, 'function');
        win.friendRatingCalcMsgListener({
          origin: 'https://vaporlocomotive-dev.github.io',
          source: mockSource,
          data: {action: 'getFriendRecords', payload: '98765'},
        });
        await new Promise((r) => setTimeout(r, 40));

        const scoreMsg = posted.find((m) => m.action === 'setPlayerScore');
        assert.ok(scoreMsg, 'Expected partial setPlayerScore message when one difficulty fails');
        assert.equal(scoreMsg.payload.length, 1);
        assert.equal(scoreMsg.payload[0].songName, 'PartialSong');
        assert.equal(alerts.length, 1, 'Expected alert error when a difficulty fails');
        assert.equal(
          alerts[0],
          '점수를 불러오지 못했습니다. 친구를 즐겨찾기에 추가해 주세요.',
        );
      },
    );
  });
});

// ============================================================================
// 5. score-converter.ts
// ============================================================================

test('R6-05: score-converter getSongImage uses naturalWidth/naturalHeight when width/height are 0 or scaled', async () => {
  const cases = [
    {label: 'zero display size', width: 0, height: 0, naturalWidth: 160, naturalHeight: 160},
    {label: 'scaled display size', width: 50, height: 40, naturalWidth: 200, naturalHeight: 180},
  ];

  for (const c of cases) {
    const img = new MockImageElement({className: 'music_img'});
    img.width = c.width;
    img.height = c.height;
    img.naturalWidth = c.naturalWidth;
    img.naturalHeight = c.naturalHeight;

    const doc = createMockDocument([img], {
      origin: 'https://maimaidx.jp',
      pathname: '/maimai-mobile/record/playlogDetail/',
    });

    const canvases = [];
    const drawCalls = [];
    const origCreateElement = doc.createElement.bind(doc);
    doc.createElement = (tag) => {
      if (tag.toLowerCase() === 'canvas') {
        const canvas = {
          width: 0,
          height: 0,
          getContext(type) {
            if (type !== '2d') return null;
            return {
              drawImage(...args) {
                drawCalls.push({args, w: canvas.width, h: canvas.height});
              },
            };
          },
          toDataURL() {
            return `data:image/png;base64,TEST_${canvas.width}x${canvas.height}`;
          },
        };
        canvases.push(canvas);
        return canvas;
      }
      return origCreateElement(tag);
    };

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
      await withDomGlobals({document: doc, window: win}, async () => {
        loadModule('scripts/score-converter.js', {fresh: true});
        assert.equal(listeners.length, 1);
        listeners[0]({
          origin: 'https://vaporlocomotive-dev.github.io',
          source: mockSource,
          data: {action: 'ready'},
        });
        await new Promise((r) => setTimeout(r, 10));
      });
    });

    assert.equal(canvases.length, 1, c.label);
    assert.equal(canvases[0].width, c.naturalWidth, `${c.label}: canvas.width`);
    assert.equal(canvases[0].height, c.naturalHeight, `${c.label}: canvas.height`);
    assert.equal(drawCalls.length, 1, c.label);
    assert.deepEqual(drawCalls[0].args, [img, 0, 0, c.naturalWidth, c.naturalHeight]);
    const msg = posted.find((m) => m.action === 'songImage');
    assert.ok(msg, `${c.label}: expected songImage postMessage`);
    assert.equal(msg.imgSrc, `data:image/png;base64,TEST_${c.naturalWidth}x${c.naturalHeight}`);
  }
});

// ============================================================================
// 6. classic-layout/components/RootComponent.tsx
// ============================================================================

test('R6-06: classic-layout RootComponent revokes apFcImg/syncImg/rankImg object URLs on replace/unmount and handles missing/NaN df', () => {
  const {RootComponent} = loadModule('classic-layout/components/RootComponent.js');
  const {ScorePage} = loadModule('classic-layout/components/ScorePage.js');

  let seq = 0;
  const createdUrls = [];
  const revokedUrls = [];
  const FakeURL = createFakeURL(
    () => {
      const u = `blob:https://vaporlocomotive-dev.github.io/obj-${++seq}`;
      createdUrls.push(u);
      return u;
    },
    (u) => revokedUrls.push(u),
  );

  for (const search of ['?st=NoDf', '?st=NanDf&df=abc', '?st=BadDf&df=99']) {
    createdUrls.length = 0;
    revokedUrls.length = 0;
    const listeners = [];
    const doc = createMockDocument([], {
      origin: 'https://vaporlocomotive-dev.github.io',
      pathname: '/mai-tools/classic-layout/',
      search,
    });
    const opener = {postMessage() {}};
    const win = {
      location: doc.location,
      origin: doc.location.origin,
      opener,
      addEventListener(type, fn) {
        if (type === 'message') listeners.push(fn);
      },
      removeEventListener() {},
    };

    suppressConsole(['log', 'warn'], () => {
      withDomGlobals({document: doc, window: win, URL: FakeURL}, () => {
        const harness = createComponentHarness(RootComponent);
        const tree = harness.render();
        const scorePage = findElements(tree, (n) => n.type === ScorePage)[0];
        assert.ok(scorePage, `Expected ScorePage for ${search}`);
        assert.equal(scorePage.props.difficulty, undefined, `Expected undefined difficulty for ${search}`);
        assert.equal(findElements(tree, (n) => n.props && n.props.className === 'error').length, 0);

        if (search === '?st=NoDf') {
          const fakeBlob = new Blob(['png'], {type: 'image/png'});
          const msgListener = listeners[0];
          assert.ok(msgListener);
          const baseEvt = {
            origin: 'https://maimaidx.jp',
            source: opener,
          };
          // Send apFcImage, syncImage, rankImage, and then replace apFcImage
          msgListener({...baseEvt, data: {action: 'apFcImage', img: fakeBlob}});
          msgListener({...baseEvt, data: {action: 'syncImage', img: fakeBlob}});
          msgListener({...baseEvt, data: {action: 'rankImage', title: 'SSS', img: fakeBlob}});
          harness.render();
          assert.equal(createdUrls.length, 3);
          assert.equal(revokedUrls.length, 0);

          msgListener({...baseEvt, data: {action: 'apFcImage', img: fakeBlob}});
          harness.render();
          assert.equal(createdUrls.length, 4);
          assert.deepEqual(revokedUrls, [createdUrls[0]]);

          harness.unmount();
          assert.deepEqual(
            new Set(revokedUrls),
            new Set(createdUrls),
            'All created object URLs must be revoked on unmount',
          );
        } else {
          harness.unmount();
        }
      });
    });
  }
});

// ============================================================================
// 7. difficulties.ts & wiki-link.ts
// ============================================================================

test('R6-07: getDifficultyName returns empty string for invalid values and getArcadeSongLink omits invalid difficulties param', () => {
  const {getDifficultyName} = loadModule('common/difficulties.js');
  const {getArcadeSongLink} = loadModule('common/wiki-link.js');

  assert.equal(getDifficultyName(NaN), '');
  assert.equal(getDifficultyName(99), '');
  assert.equal(getDifficultyName(-1), '');
  assert.equal(getDifficultyName(3), 'MASTER');
  assert.equal(getDifficultyName(4), 'Re:MASTER');

  const invalidLink = new URL(getArcadeSongLink('Song', 1, 99));
  assert.equal(invalidLink.searchParams.get('title'), 'Song');
  assert.equal(invalidLink.searchParams.get('types'), 'dx');
  assert.equal(invalidLink.searchParams.has('difficulties'), false);

  const nanLink = new URL(getArcadeSongLink('Song', 0, NaN));
  assert.equal(nanLink.searchParams.get('types'), 'std');
  assert.equal(nanLink.searchParams.has('difficulties'), false);

  const validLink = new URL(getArcadeSongLink('Song', 1, 4));
  assert.equal(validLink.searchParams.get('difficulties'), 'remaster');
});

// ============================================================================
// 8. date-util.ts
// ============================================================================

test('R6-08: fixTimezone converts Japan wall-clock summer and winter dates accurately to UTC Date', () => {
  const {fixTimezone} = loadModule('common/date-util.js');

  const summer = fixTimezone(new Date(2026, 6, 1, 15, 0));
  assert.ok(summer instanceof Date);
  assert.equal(summer.getTime(), Date.UTC(2026, 6, 1, 6, 0));

  const winter = fixTimezone(new Date(2026, 0, 15, 0, 30));
  assert.ok(winter instanceof Date);
  assert.equal(winter.getTime(), Date.UTC(2026, 0, 14, 15, 30));

  // Verify across DST boundary in a fresh process with TZ=America/New_York
  const dateUtilPath = path.join(getCompiledDir(), 'common', 'date-util.js');
  const script = `
    const assert = require('node:assert/strict');
    const {fixTimezone} = require(${JSON.stringify(dateUtilPath)});
    const summer = new Date(2026, 6, 1, 15, 0);
    const winter = new Date(2026, 0, 15, 0, 30);
    assert.notEqual(summer.getTimezoneOffset(), winter.getTimezoneOffset(), 'Expected DST offset change in America/New_York');
    assert.equal(fixTimezone(summer).getTime(), Date.UTC(2026, 6, 1, 6, 0));
    assert.equal(fixTimezone(winter).getTime(), Date.UTC(2026, 0, 14, 15, 30));
  `;
  execFileSync(process.execPath, ['-e', script], {
    env: {...process.env, TZ: 'America/New_York'},
    encoding: 'utf8',
  });
});

// ============================================================================
// 9. play-history.ts, song-name-helper.ts, song-props.ts, mai-tools-api.ts
// ============================================================================

test('R6-09: play-history, song-name-helper, SongDatabase.toString, and MaiToolsApi handle malformed/incomplete inputs safely', async () => {
  const {getPlayRecordFromRow} = loadModule('common/play-history.js');
  const {getSongIdx} = loadModule('common/song-name-helper.js');
  const {SongDatabase} = loadModule('common/song-props.js');
  const {MaiToolsApi} = loadModule('common/infra/mai-tools-api.js');

  // play-history incomplete row
  const db = new SongDatabase(25, 'intl', false);
  const emptyRow = new MockElement('div');
  suppressConsole(['log', 'warn'], () => {
    withDomGlobals({}, () => {
      const rec = getPlayRecordFromRow(emptyRow, db);
      assert.ok(Number.isNaN(rec.date.getTime()));
      assert.equal(rec.achievement, 0);
      assert.equal(rec.rank, '');
      assert.equal(rec.fcap, undefined);
      assert.equal(rec.difficulty, null);
    });
  });

  // song-name-helper getSongIdx
  const noFormRow = {getElementsByTagName: () => []};
  assert.equal(getSongIdx(noFormRow), null);
  const missingIdxRow = {getElementsByTagName: () => [{elements: {namedItem: () => null}}]};
  assert.equal(getSongIdx(missingIdxRow), null);
  const validIdxRow = {getElementsByTagName: () => [{elements: {namedItem: (k) => (k === 'idx' ? {value: '42'} : null)}}]};
  assert.equal(getSongIdx(validIdxRow), '42');

  // SongDatabase.toString()
  assert.equal(db.toString(), 'SongDatabase(gameVer=25, region=intl, dx=0, std=0)');
  assert.equal(db.toString().includes('[object Object]'), false);

  // MaiToolsApi guards
  const api = new MaiToolsApi('https://example.com');
  const payloadResponses = [
    '[]',
    'null',
    '"hello"',
    JSON.stringify({standard: ['bad'], dx: 'bad'}),
    JSON.stringify({standard: {Valid: [1, 2, 3, 13.5], Bad: 'not-an-array'}, dx: null}),
  ];
  for (let i = 0; i < payloadResponses.length; i++) {
    const body = payloadResponses[i];
    await withDomGlobals(
      {fetch: async () => ({ok: true, text: async () => body})},
      async () => {
        const overrides = await api.fetchChartLevelOverrides(25);
        if (i < 4) {
          assert.deepEqual(overrides, []);
        } else {
          assert.equal(overrides.length, 1);
          assert.equal(overrides[0].name, 'Valid');
        }
      },
    );
  }

  const regionResponses = [
    '[]',
    JSON.stringify({standard: ['not-object'], dx: 42}),
    JSON.stringify({standard: {'25': 'not-array'}, dx: {'25': ['SongA']}, dxIco: 'bad'}),
  ];
  for (let i = 0; i < regionResponses.length; i++) {
    const body = regionResponses[i];
    await withDomGlobals(
      {fetch: async () => ({ok: true, text: async () => body})},
      async () => {
        const res = await api.fetchRegionOverrides('intl');
        if (i < 2) {
          assert.deepEqual(res, []);
        } else {
          assert.equal(res.length, 1);
          assert.equal(res[0].name, 'SongA');
          assert.equal(res[0].ico, undefined);
        }
      },
    );
  }
});

// ============================================================================
// 10. RatingOutput.tsx + RatingCandidates.tsx + CandidatesChartRecords.tsx
// ============================================================================

test('R6-10: toggling Include All Perfect in New Charts syncs Old Charts immediately and persists to localStorage', () => {
  const {RatingOutput} = loadModule('rating-calculator/components/RatingOutput.js');
  const {RatingCandidates} = loadModule('rating-calculator/components/RatingCandidates.js');
  const {CandidateChartRecords} = loadModule('rating-calculator/components/CandidatesChartRecords.js');
  const {SongDatabase} = loadModule('common/song-props.js');
  const {LangContext} = loadModule('common/lang-react.js');

  const CIRCLE_VERSION = 25;
  const INCLUDE_AP_KEY = 'includeAllPerfect';
  const storage = createMockStorage();
  const songDb = new SongDatabase(CIRCLE_VERSION, 'intl', false);
  const ratingData = {
    date: new Date('2026-01-01T00:00:00Z'),
    playerName: 'Tester',
    newChartRecords: [],
    oldChartRecords: [],
    newChartsRating: 0,
    oldChartsRating: 0,
    newTopChartsCount: 0,
    oldTopChartsCount: 0,
  };

  withDomGlobals({localStorage: storage}, () => {
    const outputHarness = createComponentHarness(RatingOutput, new Map([[LangContext, 'en-US']]));
    const outputProps = {
      gameRegion: 'intl',
      gameVer: CIRCLE_VERSION,
      songDatabase: songDb,
      ratingData,
      playerGradeIndex: 0,
    };

    let outputTree = outputHarness.render(outputProps);
    let candGroups = findElements(outputTree, (n) => n.type === RatingCandidates);
    assert.equal(candGroups.length, 2);
    assert.equal(candGroups[0].props.isCurrentVersion, true);
    assert.equal(candGroups[0].props.includeAp, false);
    assert.equal(candGroups[1].props.includeAp, false);

    // Render RatingCandidates via harness to verify it forwards includeAp and onToggleIncludeAp
    const newCandHarness = createComponentHarness(
      RatingCandidates,
      new Map([[LangContext, 'en-US']]),
    );
    const oldCandHarness = createComponentHarness(
      RatingCandidates,
      new Map([[LangContext, 'en-US']]),
    );
    const newRecordsHarness = createComponentHarness(
      CandidateChartRecords,
      new Map([[LangContext, 'en-US']]),
    );
    const oldRecordsHarness = createComponentHarness(
      CandidateChartRecords,
      new Map([[LangContext, 'en-US']]),
    );

    const newCandTree = newCandHarness.render(candGroups[0].props);
    const newRecordsEl = findElements(newCandTree, (n) => n.type === CandidateChartRecords)[0];
    assert.ok(newRecordsEl);
    assert.equal(newRecordsEl.props.includeAp, false);
    assert.equal(newRecordsEl.props.onToggleIncludeAp, candGroups[0].props.onToggleIncludeAp);

    const newTree = newRecordsHarness.render(newRecordsEl.props);
    const checkbox = findElements(newTree, (n) => n.type === 'input' && n.props.type === 'checkbox')[0];
    assert.ok(checkbox, 'Expected Include All Perfect checkbox for CiRCLE');
    assert.equal(checkbox.props.checked, false);

    // Toggle ON in New Charts
    checkbox.props.onChange({currentTarget: {checked: true}});
    assert.equal(storage.getItem(INCLUDE_AP_KEY), 'true');

    // Re-render RatingOutput, RatingCandidates & Old Charts
    outputTree = outputHarness.render(outputProps);
    candGroups = findElements(outputTree, (n) => n.type === RatingCandidates);
    assert.equal(candGroups[0].props.includeAp, true);
    assert.equal(candGroups[1].props.includeAp, true);

    const oldCandTree = oldCandHarness.render(candGroups[1].props);
    const oldRecordsEl = findElements(oldCandTree, (n) => n.type === CandidateChartRecords)[0];
    assert.ok(oldRecordsEl);
    assert.equal(oldRecordsEl.props.includeAp, true);
    assert.equal(oldRecordsEl.props.onToggleIncludeAp, candGroups[1].props.onToggleIncludeAp);

    const oldTree = oldRecordsHarness.render(oldRecordsEl.props);
    const oldCheckbox = findElements(oldTree, (n) => n.type === 'input' && n.props.type === 'checkbox')[0];
    assert.equal(oldCheckbox.props.checked, true);

    // Toggle OFF from Old Charts and verify New Charts receives false immediately
    oldCheckbox.props.onChange({currentTarget: {checked: false}});
    assert.equal(storage.getItem(INCLUDE_AP_KEY), 'false');
    outputTree = outputHarness.render(outputProps);
    candGroups = findElements(outputTree, (n) => n.type === RatingCandidates);
    assert.equal(candGroups[0].props.includeAp, false);
    assert.equal(candGroups[1].props.includeAp, false);

    newRecordsHarness.unmount();
    oldRecordsHarness.unmount();
    newCandHarness.unmount();
    oldCandHarness.unmount();
    outputHarness.unmount();
  });
});

// ============================================================================
// 11. ScoreInput.tsx
// ============================================================================

test('R6-11: ScoreInput shows localized role=alert errors for invalid JSON, non-array JSON, and reader.onerror, and clears on valid JSON', () => {
  const {ScoreInput} = loadModule('rating-calculator/components/ScoreInput.js');
  const {LangContext} = loadModule('common/lang-react.js');

  const locales = [
    {
      lang: 'en-US',
      invalidJson: 'Invalid JSON file. Please select a valid JSON file.',
      invalidFormat: 'Invalid score data format. Expected a JSON array of records.',
      readErr: 'Failed to read the selected file.',
    },
    {
      lang: 'zh-TW',
      invalidJson: 'JSON 檔案格式不正確，請選擇有效的 JSON 檔案。',
      invalidFormat: '成績資料格式不正確，應為紀錄陣列。',
      readErr: '讀取檔案失敗。',
    },
    {
      lang: 'ko-KR',
      invalidJson: 'JSON 파일이 올바르지 않습니다. 올바른 JSON 파일을 선택해 주세요.',
      invalidFormat: '점수 데이터 형식이 올바르지 않습니다. 레코드 배열이어야 합니다.',
      readErr: '파일을 읽지 못했습니다.',
    },
  ];

  const origFileReader = globalThis.FileReader;
  try {
    for (const loc of locales) {
      let lastReader = null;
      globalThis.FileReader = class MockFileReader {
        constructor() {
          this.onload = null;
          this.onerror = null;
          lastReader = this;
        }
        readAsText() {}
      };

      const doc = createMockDocument();
      let fileInput = null;
      const origCreate = doc.createElement.bind(doc);
      doc.createElement = (tag) => {
        const el = origCreate(tag);
        if (tag.toLowerCase() === 'input') {
          fileInput = el;
          el.files = [{name: 'scores.json'}];
          el.click = () => {
            if (el.onchange) el.onchange({target: el});
          };
        }
        return el;
      };

      const received = [];
      const setPlayerScores = (records) => received.push(records);

      suppressConsole(['error'], () => {
        withDomGlobals({document: doc}, () => {
          const harness = createComponentHarness(ScoreInput, new Map([[LangContext, loc.lang]]));
          const triggerUpload = () => {
            const tree = harness.render({setPlayerScores});
            const btn = findElements(tree, (n) => n.type === 'button' && n.props.className === 'selectFileBtn')[0];
            assert.ok(btn);
            assert.equal(btn.props.type, 'button', '.selectFileBtn must have type="button"');
            btn.props.onClick();
            assert.ok(fileInput && lastReader);
            return lastReader;
          };

          // Empty / whitespace file
          for (const emptyContent of ['', '   \n\t ']) {
            const r = triggerUpload();
            r.onload({target: {result: emptyContent}});
            const t = harness.render({setPlayerScores});
            const a = findElements(t, (n) => n.props && n.props.role === 'alert')[0];
            assert.ok(a, `${loc.lang}: empty/whitespace file must trigger alert`);
            assert.equal(a.props.children, loc.invalidJson);
            assert.equal(received.length, 0);
          }

          // Invalid JSON
          let reader = triggerUpload();
          reader.onload({target: {result: '{bad json'}});
          let tree = harness.render({setPlayerScores});
          let alertEl = findElements(tree, (n) => n.props && n.props.role === 'alert')[0];
          assert.ok(alertEl);
          assert.equal(alertEl.props.children, loc.invalidJson);
          assert.equal(received.length, 0);

          // Non-array JSON
          reader = triggerUpload();
          reader.onload({target: {result: '{"not":"array"}'}});
          tree = harness.render({setPlayerScores});
          alertEl = findElements(tree, (n) => n.props && n.props.role === 'alert')[0];
          assert.ok(alertEl);
          assert.equal(alertEl.props.children, loc.invalidFormat);
          assert.equal(received.length, 0);

          // Malformed non-empty arrays [1, 2] and [{}]
          for (const badArray of ['[1, 2]', '[{}]']) {
            reader = triggerUpload();
            reader.onload({target: {result: badArray}});
            tree = harness.render({setPlayerScores});
            alertEl = findElements(tree, (n) => n.props && n.props.role === 'alert')[0];
            assert.ok(alertEl, `${loc.lang}: ${badArray} must trigger invalidScoreFormat alert`);
            assert.equal(alertEl.props.children, loc.invalidFormat);
            assert.equal(received.length, 0);
          }

          // reader.onerror
          reader = triggerUpload();
          reader.onerror();
          tree = harness.render({setPlayerScores});
          alertEl = findElements(tree, (n) => n.props && n.props.role === 'alert')[0];
          assert.ok(alertEl);
          assert.equal(alertEl.props.children, loc.readErr);
          assert.equal(received.length, 0);

          // Valid JSON clears alert & sets scores
          reader = triggerUpload();
          reader.onload({target: {result: JSON.stringify([])}});
          tree = harness.render({setPlayerScores});
          alertEl = findElements(tree, (n) => n.props && n.props.role === 'alert')[0];
          assert.equal(alertEl, undefined, `${loc.lang}: valid JSON must clear error alert`);
          assert.equal(received.length, 1);
          assert.deepEqual(received[0], []);

          harness.unmount();
        });
      });
    }
  } finally {
    if (origFileReader === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = origFileReader;
  }
});

// ============================================================================
// 12. LevelRankDistribution, ChartRecordHeadRow, InternalLvInput
// ============================================================================

test('R6-12: LevelRankDistribution button a11y, ChartRecordHeadRow forwards exact sortBy reference, InternalLvInput reads localStorage once', () => {
  const {LevelRankDistribution} = loadModule('rating-calculator/components/LevelRankDistribution.js');
  const {ChartRecordHeadRow} = loadModule('rating-calculator/components/ChartRecordHeadRow.js');
  const {ChartRecordRow} = loadModule('rating-calculator/components/ChartRecordRow.js');
  const {InternalLvInput} = loadModule('rating-calculator/components/InternalLvInput.js');
  const {LangContext} = loadModule('common/lang-react.js');

  // LevelRankDistribution
  const locales = [
    {lang: 'en-US', show: 'Show detailed levels', hide: 'Hide detailed levels'},
    {lang: 'zh-TW', show: '顯示詳細定數', hide: '隱藏詳細定數'},
    {lang: 'ko-KR', show: '상세 상수 표시', hide: '상세 상수 숨기기'},
  ];
  for (const loc of locales) {
    const harness = createComponentHarness(LevelRankDistribution, new Map([[LangContext, loc.lang]]));
    let tree = harness.render({gameVer: 25, chartRecords: [], topChartsCount: 0});
    const getExpandBtn = (root) => {
      const headRow = findElements(root, (n) => n.props && 'firstCell' in n.props)[0];
      return headRow ? headRow.props.firstCell : null;
    };
    let btn = getExpandBtn(tree);
    assert.ok(btn);
    assert.equal(btn.type, 'button');
    assert.equal(btn.props.type, 'button');
    assert.equal(btn.props['aria-expanded'], false);
    assert.equal(btn.props['aria-label'], loc.show);
    btn.props.onClick({preventDefault() {}});
    tree = harness.render({gameVer: 25, chartRecords: [], topChartsCount: 0});
    btn = getExpandBtn(tree);
    assert.equal(btn.props['aria-expanded'], true);
    assert.equal(btn.props['aria-label'], loc.hide);
    harness.unmount();
  }

  // ChartRecordHeadRow forwards exact sortBy reference
  const sortBy = () => {};
  const headHarness = createComponentHarness(ChartRecordHeadRow, new Map([[LangContext, 'en-US']]));
  const headTree = headHarness.render({columns: [0, 1], sortBy});
  assert.equal(headTree.type, ChartRecordRow);
  assert.equal(headTree.props.onClickCell, sortBy);
  headHarness.unmount();

  // InternalLvInput reads localStorage only once across re-renders
  let getItemCalls = 0;
  const storage = {
    getItem(key) {
      getItemCalls++;
      return key === 'internalLvOverride' ? 'Song##dx##mas##13.5' : null;
    },
    setItem() {},
    removeItem() {},
    clear() {},
  };
  withDomGlobals({localStorage: storage}, () => {
    const lvHarness = createComponentHarness(InternalLvInput, new Map([[LangContext, 'en-US']]));
    lvHarness.render();
    lvHarness.render();
    lvHarness.render();
    lvHarness.unmount();
  });
  assert.equal(getItemCalls, 1, `Expected InternalLvInput to read localStorage once, got ${getItemCalls}`);
});

// ============================================================================
// 13. A11y / i18n / modifier-key guards
// ============================================================================

test('R6-13: OptionsInput, LanguageChooser, VersionSelect, PlateProgressTableCell, CollapsibleSectionTitle, ChartRecordCell, RatingOverview satisfy i18n, a11y, and modifier guards', () => {
  const {OptionsInput} = loadModule('rating-visualizer/OptionsInput.js');
  const {LanguageChooser} = loadModule('rating-calculator/components/LanguageChooser.js');
  const {VersionSelect} = loadModule('plate-progress/VersionSelect.js');
  const {PlateProgressTableCell} = loadModule('plate-progress/PlateProgressTableCell.js');
  const {CollapsibleSectionTitle} = loadModule('rating-calculator/components/CollapsibleSectionTitle.js');
  const {ChartRecordCell} = loadModule('rating-calculator/components/ChartRecordCell.js');
  const {RatingOverview} = loadModule('rating-calculator/components/RatingOverview.js');
  const {LangContext} = loadModule('common/lang-react.js');

  // OptionsInput + LanguageChooser + VersionSelect + RatingOverview across locales
  const locales = [
    {
      lang: 'en-US',
      optionsNeedles: ['Min\u00a0Lv:', 'Max\u00a0Lv:', 'Min Rank:', 'Graph:', 'Table values:', 'Hide', 'MIN', 'MAX', 'RANGE'],
      chooserLabel: '🌐 Language:',
      versionAria: 'Game Version',
      overviewShow: 'Show details',
      overviewHide: 'Hide details',
    },
    {
      lang: 'zh-TW',
      optionsNeedles: ['最低等級：', '最高等級：', '最低評價：', '圖表：', '表格數值：', '隱藏', '最小值', '最大值', '範圍'],
      chooserLabel: '🌐 介面語言：',
      versionAria: '遊戲版本',
      overviewShow: '顯示詳細資訊',
      overviewHide: '隱藏詳細資訊',
    },
    {
      lang: 'ko-KR',
      optionsNeedles: ['최소 레벨:', '최대 레벨:', '최소 랭크:', '그래프:', '표 값:', '숨기기', '최소', '최대', '범위'],
      chooserLabel: '🌐 언어:',
      versionAria: '게임 버전',
      overviewShow: '상세 정보 표시',
      overviewHide: '상세 정보 숨기기',
    },
  ];

  const noop = () => {};
  const emptyRatingData = {
    date: new Date('2026-01-01T00:00:00Z'),
    playerName: 'Tester',
    newChartsRating: 0,
    oldChartsRating: 0,
    newTopChartsCount: 0,
    oldTopChartsCount: 0,
    newChartRecords: [],
    oldChartRecords: [],
  };

  for (const loc of locales) {
    const optHtml = renderToStaticMarkup(
      React.createElement(
        LangContext.Provider,
        {value: loc.lang},
        React.createElement(OptionsInput, {
          minLv: '13',
          maxLv: '14',
          minRank: 'S',
          heightUnit: 4,
          tableDisplay: 'MIN',
          onSetRange: noop,
          onSetHeightUnit: noop,
          onSetMinRank: noop,
          onSetTableDisplay: noop,
        }),
      ),
    );
    for (const needle of loc.optionsNeedles) {
      assert.ok(optHtml.includes(needle), `${loc.lang} OptionsInput missing "${needle}"`);
    }

    const chooserHtml = renderToStaticMarkup(
      React.createElement(LanguageChooser, {activeLanguage: loc.lang, changeLanguage: noop}),
    );
    assert.ok(chooserHtml.includes(loc.chooserLabel), `${loc.lang} LanguageChooser missing "${loc.chooserLabel}"`);

    const verHarness = createComponentHarness(VersionSelect, new Map([[LangContext, loc.lang]]));
    const verTree = verHarness.render({version: '25', onChange: noop});
    assert.equal(verTree.props.name, 'version');
    assert.equal(verTree.props['aria-label'], loc.versionAria);
    verHarness.unmount();

    const ovHarness = createComponentHarness(RatingOverview, new Map([[LangContext, loc.lang]]));
    let ovTree = ovHarness.render({
      ratingData: emptyRatingData,
      totalRating: 0,
      playerGradeIndex: 0,
    });
    let ovBtn = findElements(ovTree, (n) => n.type === 'button')[0];
    assert.ok(ovBtn);
    assert.equal(ovBtn.props.type, 'button');
    assert.equal(ovBtn.props['aria-expanded'], false);
    assert.equal(ovBtn.props['aria-label'], loc.overviewShow);
    ovBtn.props.onClick({preventDefault() {}});
    ovTree = ovHarness.render({
      ratingData: emptyRatingData,
      totalRating: 0,
      playerGradeIndex: 0,
    });
    ovBtn = findElements(ovTree, (n) => n.type === 'button')[0];
    assert.equal(ovBtn.props['aria-expanded'], true);
    assert.equal(ovBtn.props['aria-label'], loc.overviewHide);
    ovHarness.unmount();
  }

  // Modifier-key guards helper
  const modifiers = [{ctrlKey: true}, {altKey: true}, {metaKey: true}, {shiftKey: true}];

  // PlateProgressTableCell
  let plateClicks = 0;
  const plateHarness = createComponentHarness(PlateProgressTableCell);
  const plateTree = plateHarness.render({
    d: 3,
    plateType: 'SSS',
    selected: true,
    value: '1/2',
    onClick: () => plateClicks++,
  });
  assert.equal(plateTree.props.role, 'button');
  assert.equal(plateTree.props['aria-pressed'], true);
  for (const mod of modifiers) {
    plateTree.props.onKeyDown({key: 'Enter', ...mod, preventDefault: noop});
    plateTree.props.onKeyDown({key: ' ', ...mod, preventDefault: noop});
  }
  assert.equal(plateClicks, 0, 'PlateProgressTableCell must ignore modified keydown');
  plateTree.props.onKeyDown({key: 'Enter', preventDefault: noop});
  plateTree.props.onKeyDown({key: ' ', preventDefault: noop});
  assert.equal(plateClicks, 2);

  const nonClickablePlate = plateHarness.render({d: 3, value: 'x'});
  assert.equal(nonClickablePlate.props.role, undefined);
  assert.equal(nonClickablePlate.props.tabIndex, undefined);
  plateHarness.unmount();

  // CollapsibleSectionTitle
  let collapseClicks = 0;
  const colHarness = createComponentHarness(CollapsibleSectionTitle);
  const colHiddenTree = colHarness.render({
    contentHidden: true,
    title: 'Section',
    onClick: () => collapseClicks++,
  });
  const colSpanHidden = findElements(colHiddenTree, (n) => n.type === 'span' && n.props.role === 'button')[0];
  assert.ok(colSpanHidden);
  assert.equal(colSpanHidden.props['aria-expanded'], false);
  for (const mod of modifiers) {
    colSpanHidden.props.onKeyDown({key: 'Enter', ...mod, preventDefault: noop});
    colSpanHidden.props.onKeyDown({key: ' ', ...mod, preventDefault: noop});
  }
  assert.equal(collapseClicks, 0, 'CollapsibleSectionTitle must ignore modified keydown');
  colSpanHidden.props.onKeyDown({key: 'Enter', preventDefault: noop});
  assert.equal(collapseClicks, 1);

  withDomGlobals(
    {
      window: {
        setTimeout: () => 1,
        location: {origin: 'https://example.com', pathname: '/', search: ''},
        addEventListener() {},
        removeEventListener() {},
      },
    },
    () => {
      const colOpenTree = colHarness.render({
        contentHidden: false,
        title: 'Section',
        onClick: () => collapseClicks++,
      });
      const colSpanOpen = findElements(colOpenTree, (n) => n.type === 'span' && n.props.role === 'button')[0];
      assert.equal(colSpanOpen.props['aria-expanded'], true);
      colHarness.unmount();
    },
  );

  // ChartRecordCell
  let cellClicks = 0;
  const cellHarness = createComponentHarness(ChartRecordCell);
  const cellTree = cellHarness.render({
    column: 1,
    isHeading: true,
    onClickCell: () => cellClicks++,
    children: 'Song',
  });
  assert.equal(cellTree.props.role, 'button');
  for (const mod of modifiers) {
    cellTree.props.onKeyDown({key: 'Enter', ...mod, preventDefault: noop});
    cellTree.props.onKeyDown({key: ' ', ...mod, preventDefault: noop});
  }
  assert.equal(cellClicks, 0, 'ChartRecordCell must ignore modified keydown');
  cellTree.props.onKeyDown({key: 'Enter', preventDefault: noop});
  cellTree.props.onKeyDown({key: ' ', preventDefault: noop});
  assert.equal(cellClicks, 2);
  cellHarness.unmount();
});

// ============================================================================
// 14. public/*.html
// ============================================================================

test('R6-14: all public HTML files set <html lang>, avoid module main.bundle.js scripts, and label chart-info textarea', () => {
  const htmlFiles = getAllHtmlFiles(path.join(repoRoot, 'public'));
  assert.ok(htmlFiles.length >= 7, `Expected at least 7 HTML files, found ${htmlFiles.length}`);

  for (const file of htmlFiles) {
    const rel = path.relative(repoRoot, file);
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html, /<html\s+[^>]*lang="[^"]+"/i, `${rel} must declare <html lang="...">`);
    assert.equal(
      /<script\s+[^>]*type="module"[^>]*src="\.\/main\.bundle\.js"/i.test(html),
      false,
      `${rel} must not load ./main.bundle.js with type="module"`,
    );
  }

  const chartInfoHtml = fs.readFileSync(path.join(repoRoot, 'public', 'chart-info', 'index.html'), 'utf8');
  assert.match(
    chartInfoHtml,
    /<textarea\s+[^>]*aria-label="[^"]+"/i,
    'public/chart-info/index.html textarea must have a non-empty aria-label',
  );
});

// ============================================================================
// 15. chart-info styles & localized aria-label
// ============================================================================

test('R6-15: chart-info preserves line breaks on #description and localizes .input aria-label for all 3 locales', () => {
  const css = fs.readFileSync(path.join(repoRoot, 'src', 'chart-info', 'styles.css'), 'utf8');
  assert.match(
    css,
    /#description\s*\{[^}]*white-space\s*:\s*pre-line\s*;?/s,
    'src/chart-info/styles.css must set white-space: pre-line on #description',
  );

  const {performLocalization} = loadModule('chart-info/localizePage.js');
  const locales = [
    {hl: 'en-US', expected: 'Chart score input'},
    {hl: 'zh-TW', expected: '譜面成績輸入'},
    {hl: 'ko-KR', expected: '채보 점수 입력'},
  ];
  for (const {hl, expected} of locales) {
    const textarea = new MockElement('textarea', {className: 'input'});
    const attrs = new Map();
    textarea.setAttribute = (k, v) => attrs.set(k, v);
    const doc = createMockDocument(
      [
        new MockElement('div', {id: 'inputContainer'}, [
          textarea,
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
      {
        origin: 'https://vaporlocomotive-dev.github.io',
        pathname: '/mai-tools/chart-info/',
        search: `?hl=${hl}`,
      },
    );
    withDomGlobals(
      {document: doc, localStorage: createMockStorage(), navigator: {language: hl}},
      () => {
        performLocalization();
      },
    );
    assert.equal(attrs.get('aria-label'), expected, `${hl}: expected localized aria-label`);
  }
});

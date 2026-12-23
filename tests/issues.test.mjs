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
// Issue #21: common/lang-react.ts & dx-achievement/DxAchievementCalculator.tsx
// ============================================================================

test('Issue #21: loading common/lang-react.js outside DOM globals does not throw and defaults to en-US', () => {
  assert.equal(typeof location, 'undefined');
  assert.equal(typeof window, 'undefined');
  let mod;
  assert.doesNotThrow(() => {
    mod = loadModule('common/lang-react.js', {fresh: true});
  });
  assert.equal(mod.LangContext._currentValue, 'en-US');
});

test('Issue #21: DxAchievementCalculator renders zh-TW labels, LangSwitcher, preserved hl link, and document.title', () => {
  const {DxAchievementCalculator} = loadModule('dx-achievement/DxAchievementCalculator.js');
  const doc = createMockDocument([], {
    origin: 'https://myjian.github.io',
    pathname: '/mai-tools/dx-achievement/',
    search: '?hl=zh-TW&ac=98.16&ts=294500&bs=17000&bj=3-6-0-0',
  });

  suppressConsole(['log'], () => {
    withDomGlobals({document: doc}, () => {
      const html = renderToStaticMarkup(React.createElement(DxAchievementCalculator));

      // Localized Traditional Chinese labels and numeric range
      assert.ok(html.includes('填入範例資料'), `Missing fillExample in: ${html}`);
      assert.ok(html.includes('重設'), `Missing reset in: ${html}`);
      assert.ok(html.includes('舊框達成率：'), `Missing finaleAchievement in: ${html}`);
      assert.ok(html.includes('總分：'), `Missing totalScore in: ${html}`);
      assert.ok(html.includes('Break 分數：'), `Missing breakScore in: ${html}`);
      assert.ok(html.includes('Break 判定數：'), `Missing breakJudgements in: ${html}`);
      assert.ok(html.includes('DX 達成率範圍: 98.6000% - 98.6555%'), `Missing range heading in: ${html}`);
      assert.ok(html.includes('此結果的連結'), `Missing linkToResult in: ${html}`);

      // Share link preserves hl=zh-TW
      const shareHrefMatch = html.match(/<a href="([^"]+)">此結果的連結<\/a>/);
      assert.ok(shareHrefMatch, `Expected share anchor in: ${html}`);
      const shareHref = shareHrefMatch[1].replace(/&amp;/g, '&');
      const shareParams = new URLSearchParams(shareHref.slice(1));
      assert.equal(shareParams.get('hl'), 'zh-TW');
      assert.equal(shareParams.get('ac'), '98.16');
      assert.equal(shareParams.get('ts'), '294500');
      assert.equal(shareParams.get('bs'), '17000');
      assert.equal(shareParams.get('bj'), '3-6-0-0');

      // LangSwitcher: active zh-TW as plain text, en-US and ko-KR as links
      assert.ok(html.includes('語言 (Language)：'), `Missing LangSwitcher label in: ${html}`);
      assert.ok(html.includes('data-lang="en-US">English</a>'), `Missing en-US link in: ${html}`);
      assert.ok(html.includes('data-lang="ko-KR">한국어</a>'), `Missing ko-KR link in: ${html}`);
      assert.ok(html.includes('繁體中文'), `Missing active zh-TW text in: ${html}`);
      assert.equal(
        html.includes('data-lang="zh-TW"'),
        false,
        `Active language zh-TW must be plain text, not a link: ${html}`,
      );

      // Verify document.title updated via useEffect
      const harness = createComponentHarness(DxAchievementCalculator);
      harness.render();
      assert.equal(doc.title, 'maimai 舊框達成率轉換 DX 達成率');
      harness.unmount();
    });
  });
});

test('Issue #21: DxAchievementCalculator renders single-value and empty-query zh-TW results', () => {
  const {DxAchievementCalculator} = loadModule('dx-achievement/DxAchievementCalculator.js');

  suppressConsole(['log'], () => {
    const singleDoc = createMockDocument([], {
      origin: 'https://myjian.github.io',
      pathname: '/mai-tools/dx-achievement/',
      search: '?hl=zh-TW&ac=100.00&ts=52500&bs=2500&bj=1-0-0-0',
    });
    withDomGlobals({document: singleDoc}, () => {
      const html = renderToStaticMarkup(React.createElement(DxAchievementCalculator));
      assert.ok(html.includes('DX 達成率: 100.5000%'), `Expected single-value heading, got: ${html}`);
    });

    const emptyDoc = createMockDocument([], {
      origin: 'https://myjian.github.io',
      pathname: '/mai-tools/dx-achievement/',
      search: '?hl=zh-TW',
    });
    withDomGlobals({document: emptyDoc}, () => {
      const html = renderToStaticMarkup(React.createElement(DxAchievementCalculator));
      assert.ok(html.includes('DX 達成率: ?'), `Expected empty-query heading, got: ${html}`);
    });
  });
});

test('Issue #21: DxAchievementCalculator renders en-US and ko-KR UI strings and document.title', () => {
  const {DxAchievementCalculator} = loadModule('dx-achievement/DxAchievementCalculator.js');

  const enDoc = createMockDocument([], {
    origin: 'https://myjian.github.io',
    pathname: '/mai-tools/dx-achievement/',
    search: '?hl=en-US',
  });
  withDomGlobals({document: enDoc}, () => {
    const html = renderToStaticMarkup(React.createElement(DxAchievementCalculator));
    assert.ok(html.includes('Fill example data'));
    assert.ok(html.includes('Reset'));
    assert.ok(html.includes('Finale Achievement:'));
    assert.ok(html.includes('Total Score:'));
    assert.ok(html.includes('Break Score:'));
    assert.ok(html.includes('Break Judgements:'));
    assert.ok(html.includes('Link to this result'));
    assert.ok(html.includes('DX Achievement: ?'));
    assert.equal(html.includes('data-lang="en-US"'), false);
    assert.ok(html.includes('data-lang="zh-TW">繁體中文</a>'));
    assert.ok(html.includes('data-lang="ko-KR">한국어</a>'));

    const harness = createComponentHarness(DxAchievementCalculator);
    harness.render();
    assert.equal(enDoc.title, 'Convert maimai FiNALE achievement to DX achievement');
    harness.unmount();
  });

  const koDoc = createMockDocument([], {
    origin: 'https://myjian.github.io',
    pathname: '/mai-tools/dx-achievement/',
    search: '?hl=ko-KR',
  });
  withDomGlobals({document: koDoc}, () => {
    const html = renderToStaticMarkup(React.createElement(DxAchievementCalculator));
    assert.ok(html.includes('예시 데이터 채우기'));
    assert.ok(html.includes('초기화'));
    assert.ok(html.includes('FiNALE 정확도:'));
    assert.ok(html.includes('총점:'));
    assert.ok(html.includes('Break 점수:'));
    assert.ok(html.includes('Break 판정 수:'));
    assert.ok(html.includes('이 결과 링크'));
    assert.ok(html.includes('DX 정확도: ?'));
    assert.equal(html.includes('data-lang="ko-KR"'), false);
    assert.ok(html.includes('data-lang="en-US">English</a>'));
    assert.ok(html.includes('data-lang="zh-TW">繁體中文</a>'));

    const harness = createComponentHarness(DxAchievementCalculator);
    harness.render();
    assert.equal(koDoc.title, 'maimai FiNALE 정확도 → DX 정확도 변환기');
    harness.unmount();
  });
});

test('Issue #21: DxAchievementCalculator Fill example and Reset buttons preserve hl param via location.assign', () => {
  const {DxAchievementCalculator} = loadModule('dx-achievement/DxAchievementCalculator.js');

  // With hl=zh-TW
  const assignedWithHl = [];
  const docWithHl = createMockDocument([], {
    origin: 'https://myjian.github.io',
    pathname: '/mai-tools/dx-achievement/',
    search: '?hl=zh-TW&ac=99.00',
  });
  docWithHl.location.assign = (url) => assignedWithHl.push(url);

  withDomGlobals({document: docWithHl}, () => {
    const harness = createComponentHarness(DxAchievementCalculator);
    const tree = harness.render();
    const buttons = findElements(tree, (n) => n.type === 'button');
    assert.equal(buttons.length, 2);

    let fillPrevented = false;
    buttons[0].props.onClick({
      preventDefault() {
        fillPrevented = true;
      },
    });
    assert.equal(fillPrevented, true);
    assert.equal(assignedWithHl.length, 1);
    assert.ok(assignedWithHl[0].startsWith('?'));
    const fillParams = new URLSearchParams(assignedWithHl[0].slice(1));
    assert.equal(fillParams.get('hl'), 'zh-TW');
    assert.ok(fillParams.get('achv'));
    assert.ok(fillParams.get('ts'));
    assert.ok(fillParams.get('bs'));
    assert.ok(fillParams.get('bj'));

    let resetPrevented = false;
    buttons[1].props.onClick({
      preventDefault() {
        resetPrevented = true;
      },
    });
    assert.equal(resetPrevented, true);
    assert.equal(assignedWithHl.length, 2);
    assert.equal(assignedWithHl[1], '?hl=zh-TW');
    harness.unmount();
  });

  // Without hl param: Reset navigates to '?'
  const assignedNoHl = [];
  const docNoHl = createMockDocument([], {
    origin: 'https://myjian.github.io',
    pathname: '/mai-tools/dx-achievement/',
    search: '?ac=100.00&ts=52500&bs=2500&bj=1-0-0-0',
  });
  docNoHl.location.assign = (url) => assignedNoHl.push(url);

  suppressConsole(['log'], () => {
    withDomGlobals({document: docNoHl}, () => {
      const harness = createComponentHarness(DxAchievementCalculator);
      const tree = harness.render();
      const buttons = findElements(tree, (n) => n.type === 'button');
      buttons[1].props.onClick({preventDefault() {}});
      assert.deepEqual(assignedNoHl, ['?']);
      harness.unmount();
    });
  });
});

// ============================================================================
// Issue #74: plate-progress localization and language selector
// ============================================================================

test('Issue #74: plate-progress RootComponent renders localized UI and sets document.title for zh-TW and ko-KR', () => {
  const {RootComponent} = loadModule('plate-progress/RootComponent.js');

  const zhDoc = createMockDocument([], {
    origin: 'https://myjian.github.io',
    pathname: '/mai-tools/plate-progress/',
    search: '?hl=zh-TW&playerName=Test&region=intl&gameVersion=22',
  });
  withDomGlobals({document: zhDoc}, () => {
    const html = renderToStaticMarkup(React.createElement(RootComponent));
    assert.ok(html.includes('🌐 介面語言：'), `Missing zh-TW language label: ${html}`);
    assert.ok(html.includes('== 遊戲區域 =='), `Missing zh-TW region placeholder: ${html}`);
    assert.ok(html.includes('<option value="jp">日本</option>'), `Missing zh-TW Japan option: ${html}`);
    assert.ok(html.includes('<option value="intl" selected="">國際</option>'), `Missing zh-TW Intl option: ${html}`);
    assert.ok(html.includes('<h2>玩家： Test</h2>'), `Missing zh-TW player heading: ${html}`);
    assert.ok(html.includes('name="language"'), `Missing Language select name="language": ${html}`);
    assert.ok(html.includes('<option value="en-US">English</option>'));
    assert.ok(html.includes('<option value="zh-TW" selected="">繁體中文</option>'));
    assert.ok(html.includes('<option value="ko-KR">한국어</option>'));

    const harness = createComponentHarness(RootComponent);
    harness.render();
    assert.equal(zhDoc.title, 'maimai 名牌板進度分析');
    harness.unmount();
  });

  const koDoc = createMockDocument([], {
    origin: 'https://myjian.github.io',
    pathname: '/mai-tools/plate-progress/',
    search: '?hl=ko-KR&playerName=Test&region=intl&gameVersion=22',
  });
  withDomGlobals({document: koDoc}, () => {
    const html = renderToStaticMarkup(React.createElement(RootComponent));
    assert.ok(html.includes('🌐 언어:'), `Missing ko-KR language label: ${html}`);
    assert.ok(html.includes('== 게임 지역 =='), `Missing ko-KR region placeholder: ${html}`);
    assert.ok(html.includes('<option value="jp">일본</option>'), `Missing ko-KR Japan option: ${html}`);
    assert.ok(html.includes('<option value="intl" selected="">국제</option>'), `Missing ko-KR Intl option: ${html}`);
    assert.ok(html.includes('<h2>플레이어: Test</h2>'), `Missing ko-KR player heading: ${html}`);
    assert.ok(html.includes('<option value="ko-KR" selected="">한국어</option>'));

    const harness = createComponentHarness(RootComponent);
    harness.render();
    assert.equal(koDoc.title, 'maimai 플레이트 진행도');
    harness.unmount();
  });
});

test('Issue #74: plate-progress RootComponent switches language statefully without re-fetching scores or losing playerScores', () => {
  const {RootComponent} = loadModule('plate-progress/RootComponent.js');
  const {PlateProgress} = loadModule('plate-progress/PlateProgress.js');

  const postedMessages = [];
  const mockOpener = {
    postMessage(data, origin) {
      postedMessages.push({data, origin});
    },
  };
  const messageListeners = [];
  const storage = createMockStorage();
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
    opener: mockOpener,
    addEventListener(type, fn) {
      if (type === 'message') messageListeners.push(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'message') {
        const idx = messageListeners.indexOf(fn);
        if (idx >= 0) messageListeners.splice(idx, 1);
      }
    },
  };

  suppressConsole(['log'], () => {
    withDomGlobals({document: doc, window: win, localStorage: storage}, () => {
      const harness = createComponentHarness(RootComponent);
      let tree = harness.render();

      // Mount posts fetchScoresFull once with en-US
      assert.equal(doc.title, 'maimai Plate Progress');
      assert.equal(messageListeners.length, 1);
      const fetchMsgsBefore = postedMessages.filter((m) => m.data.action === 'fetchScoresFull');
      assert.equal(fetchMsgsBefore.length, 1);
      assert.deepEqual(fetchMsgsBefore[0], {
        data: {action: 'fetchScoresFull', payload: 'en-US'},
        origin: 'https://maimaidx-eng.com',
      });

      // Deliver trusted setPlayerScore message from maimaidx-eng.com
      const sampleScores = [
        {
          songName: 'Test Song',
          genre: 'maimai',
          difficulty: 3,
          level: 13.5,
          chartType: 1,
          achievement: 100.5,
          fcap: 'FC',
          sync: 'FS',
          version: 21,
          dxscore: {max: 2000, player: 1900, ratio: 0.95, star: 4},
        },
      ];
      messageListeners[0]({
        origin: 'https://maimaidx-eng.com',
        source: mockOpener,
        data: {action: 'setPlayerScore', payload: sampleScores},
      });

      tree = harness.render();
      let plateProgressEl = findElements(tree, (n) => n.type === PlateProgress)[0];
      assert.ok(plateProgressEl);
      assert.equal(plateProgressEl.props.playerScores.length, 1);
      assert.equal(plateProgressEl.props.playerScores[0].songName, 'Test Song');

      // Switch language via <select name="language"> to zh-TW
      const langSelect = findElements(
        tree,
        (n) => n.type === 'select' && n.props.name === 'language',
      )[0];
      assert.ok(langSelect, 'Expected <select name="language">');
      langSelect.props.onChange({currentTarget: {value: 'zh-TW'}});

      tree = harness.render();

      // Verify updated UI text (render tree excluding PlateProgress effect concerns via labels/headings)
      assert.equal(tree.props.value, 'zh-TW');
      const labels = findElements(tree, (n) => n.type === 'label');
      assert.ok(renderToStaticMarkup(labels[0]).includes('🌐 介面語言：'));
      const h2s = findElements(tree, (n) => n.type === 'h2');
      assert.equal(renderToStaticMarkup(h2s[0]), '<h2>玩家： Tester</h2>');
      const regionSelects = findElements(
        tree,
        (n) => n.type === 'select' && n.props.name !== 'language',
      );
      const regionHtml = renderToStaticMarkup(regionSelects[0]);
      assert.ok(regionHtml.includes('== 遊戲區域 =='));
      assert.ok(regionHtml.includes('日本'));
      assert.ok(regionHtml.includes('國際'));

      // Verify title, localStorage, saveLanguage postMessage, no second fetchScoresFull, preserved playerScores
      assert.equal(doc.title, 'maimai 名牌板進度分析');
      assert.equal(storage.getItem('MaiToolsLang'), 'zh-TW');
      const saveLangMsgs = postedMessages.filter((m) => m.data.action === 'saveLanguage');
      assert.equal(saveLangMsgs.length, 1);
      assert.deepEqual(saveLangMsgs[0], {
        data: {action: 'saveLanguage', payload: 'zh-TW'},
        origin: 'https://maimaidx-eng.com',
      });
      const fetchMsgsAfter = postedMessages.filter((m) => m.data.action === 'fetchScoresFull');
      assert.equal(fetchMsgsAfter.length, 1, 'Changing language must NOT re-send fetchScoresFull');

      plateProgressEl = findElements(tree, (n) => n.type === PlateProgress)[0];
      assert.equal(plateProgressEl.props.playerScores.length, 1);
      assert.equal(plateProgressEl.props.playerScores[0].songName, 'Test Song');

      harness.unmount();
      assert.equal(messageListeners.length, 0);
    });
  });
});

test('Issue #74: PlateProgress localizes error messages across zh-TW, en-US, ko-KR and passes through HTTP statusText', async () => {
  const {LangContext} = loadModule('common/lang-react.js');
  const {PlateProgress} = loadModule('plate-progress/PlateProgress.js');

  const expectedErrors = {
    'zh-TW': {
      invalidRegionOrVersion: '無效的區域或版本',
      invalidPlateData: '無效的名牌板資料',
      failedToLoad: '載入名牌板資料失敗',
    },
    'en-US': {
      invalidRegionOrVersion: 'Invalid region or version',
      invalidPlateData: 'Invalid plate data',
      failedToLoad: 'Failed to load plate data',
    },
    'ko-KR': {
      invalidRegionOrVersion: '유효하지 않은 지역 또는 버전',
      invalidPlateData: '유효하지 않은 플레이트 데이터',
      failedToLoad: '플레이트 데이터를 불러오지 못했습니다',
    },
  };

  for (const [lang, expected] of Object.entries(expectedErrors)) {
    const ctxMap = new Map([[LangContext, lang]]);

    // 1) invalidRegionOrVersion
    await withDomGlobals({}, async () => {
      const harness = createComponentHarness(PlateProgress, ctxMap);
      harness.render({region: '', latestVersion: 22, selectedVersion: '21', playerScores: []});
      const tree = harness.render({region: '', latestVersion: 22, selectedVersion: '21', playerScores: []});
      const html = renderToStaticMarkup(React.createElement(LangContext.Provider, {value: lang}, tree));
      assert.ok(
        html.includes(`<div class="error">${expected.invalidRegionOrVersion}</div>`),
        `[${lang}] Expected invalidRegionOrVersion, got: ${html}`,
      );
      harness.unmount();
    });

    // 2) invalidPlateData (JSON fails sanitization)
    await suppressConsole(['log'], async () => {
      await withDomGlobals(
        {
          fetch: async () => ({
            ok: true,
            statusText: 'OK',
            json: async () => ({invalid: true}),
          }),
        },
        async () => {
          const harness = createComponentHarness(PlateProgress, ctxMap);
          const props = {region: 'intl', latestVersion: 22, selectedVersion: '21', playerScores: []};
          harness.render(props);
          await new Promise((r) => setTimeout(r, 15));
          const tree = harness.render(props);
          const html = renderToStaticMarkup(React.createElement(LangContext.Provider, {value: lang}, tree));
          assert.ok(
            html.includes(`<div class="error">${expected.invalidPlateData}</div>`),
            `[${lang}] Expected invalidPlateData, got: ${html}`,
          );
          harness.unmount();
        },
      );
    });

    // 3) failedToLoad (fetch rejects)
    await withDomGlobals(
      {
        fetch: async () => {
          throw new Error('Network error');
        },
      },
      async () => {
        const harness = createComponentHarness(PlateProgress, ctxMap);
        const props = {region: 'intl', latestVersion: 22, selectedVersion: '21', playerScores: []};
        harness.render(props);
        await new Promise((r) => setTimeout(r, 15));
        const tree = harness.render(props);
        const html = renderToStaticMarkup(React.createElement(LangContext.Provider, {value: lang}, tree));
        assert.ok(
          html.includes(`<div class="error">${expected.failedToLoad}</div>`),
          `[${lang}] Expected failedToLoad, got: ${html}`,
        );
        harness.unmount();
      },
    );

    // 4) !res.ok passes through raw res.statusText
    await withDomGlobals(
      {
        fetch: async () => ({
          ok: false,
          statusText: 'Not Found',
        }),
      },
      async () => {
        const harness = createComponentHarness(PlateProgress, ctxMap);
        const props = {region: 'intl', latestVersion: 22, selectedVersion: '21', playerScores: []};
        harness.render(props);
        await new Promise((r) => setTimeout(r, 15));
        const tree = harness.render(props);
        const html = renderToStaticMarkup(React.createElement(LangContext.Provider, {value: lang}, tree));
        assert.ok(
          html.includes('<div class="error">Not Found</div>'),
          `[${lang}] Expected raw statusText "Not Found", got: ${html}`,
        );
        harness.unmount();
      },
    );
  }
});

test('Issue #74: PlateProgressDetail, PlateProgressTable, and ChartRecordTable localize headings, total row, and table headers', () => {
  const {LangContext} = loadModule('common/lang-react.js');
  const {PlateProgressDetail} = loadModule('plate-progress/PlateProgressDetail.js');
  const {PlateProgressTable} = loadModule('plate-progress/PlateProgressTable.js');
  const {ChartRecordTable} = loadModule('plate-progress/ChartRecordTable.js');

  const versionInfo = {
    version_name: 'UNiVERSE',
    plate_name: {
      CLEAR: '星極',
      FC: '星極',
      SSS: '星將',
      AP: '星神',
      FSD: '星舞舞',
    },
    dx_songs: ['Test Song'],
    std_songs: [],
    dx_remaster_songs: [],
    std_remaster_songs: [],
  };

  const playerScores = [
    {
      songName: 'Test Song',
      genre: 'maimai',
      difficulty: 3,
      level: 13.5,
      chartType: 1,
      achievement: 100.5,
      fcap: 'FC',
      sync: 'FS',
      version: 21,
      dxscore: null,
    },
  ];

  // PlateProgressDetail rendered inside LangContext.Provider
  const zhDetailHtml = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'zh-TW'},
      React.createElement(PlateProgressDetail, {versionInfo, playerScores}),
    ),
  );
  assert.ok(zhDetailHtml.includes('<h3>UNiVERSE 完成進度</h3>'), `zh-TW heading: ${zhDetailHtml}`);
  assert.ok(zhDetailHtml.includes('<th scope="row">總計</th>'), `zh-TW total row: ${zhDetailHtml}`);

  const enDetailHtml = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'en-US'},
      React.createElement(PlateProgressDetail, {versionInfo, playerScores}),
    ),
  );
  assert.ok(enDetailHtml.includes('<h3>Completion status of UNiVERSE</h3>'), `en-US heading: ${enDetailHtml}`);
  assert.ok(enDetailHtml.includes('<th scope="row">Total</th>'), `en-US total row: ${enDetailHtml}`);

  const koDetailHtml = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'ko-KR'},
      React.createElement(PlateProgressDetail, {versionInfo, playerScores}),
    ),
  );
  assert.ok(koDetailHtml.includes('<h3>UNiVERSE 달성 현황</h3>'), `ko-KR heading: ${koDetailHtml}`);
  assert.ok(koDetailHtml.includes('<th scope="row">합계</th>'), `ko-KR total row: ${koDetailHtml}`);

  // PlateProgressTable directly with lang prop
  const emptyProgressByPlate = {
    SSS: {
      0: {0: [], 1: []},
      1: {0: [], 1: []},
      2: {0: [], 1: []},
      3: {0: [], 1: playerScores},
      4: {0: [], 1: []},
      5: {0: [], 1: []},
    },
    FC: {
      0: {0: [], 1: []},
      1: {0: [], 1: []},
      2: {0: [], 1: []},
      3: {0: [], 1: playerScores},
      4: {0: [], 1: []},
      5: {0: [], 1: []},
    },
  };
  for (const [lang, expectedTotal] of [
    ['zh-TW', '總計'],
    ['en-US', 'Total'],
    ['ko-KR', '합계'],
  ]) {
    const tableHtml = renderToStaticMarkup(
      React.createElement(PlateProgressTable, {
        activeDifficulties: [3],
        songCount: {0: 1, 1: 1, 2: 1, 3: 1, 4: 0, 5: 0},
        progressByPlate: emptyProgressByPlate,
        plateNames: versionInfo.plate_name,
        selectedDifficulty: 3,
        selectedPlateType: 'SSS',
        selectPlateAndDifficulty: () => {},
        lang,
      }),
    );
    assert.ok(tableHtml.includes(`<th scope="row">${expectedTotal}</th>`), `[${lang}] Expected total cell: ${tableHtml}`);
  }

  // ChartRecordTable localized headings, headers, and active sort arrow
  const zhSssHtml = renderToStaticMarkup(
    React.createElement(ChartRecordTable, {
      d: 3,
      versionInfo,
      plateType: 'SSS',
      progressByPlate: emptyProgressByPlate,
      lang: 'zh-TW',
    }),
  );
  assert.ok(
    zhSssHtml.includes('<h3>星將 的 <span class="master">MASTER</span> 成績</h3>'),
    `zh-TW ChartRecordTable heading: ${zhSssHtml}`,
  );
  assert.ok(zhSssHtml.includes('<th>樂曲</th>'));
  assert.ok(zhSssHtml.includes('<th>譜面</th>'));
  assert.ok(zhSssHtml.includes('<th>▸ 達成率</th>'));
  assert.ok(zhSssHtml.includes('<th>FC</th>'));

  const zhFcHtml = renderToStaticMarkup(
    React.createElement(ChartRecordTable, {
      d: 3,
      versionInfo,
      plateType: 'FC',
      progressByPlate: emptyProgressByPlate,
      lang: 'zh-TW',
    }),
  );
  assert.ok(zhFcHtml.includes('<th>達成率</th>'));
  assert.ok(zhFcHtml.includes('<th>▸ FC</th>'));

  const enSssHtml = renderToStaticMarkup(
    React.createElement(ChartRecordTable, {
      d: 3,
      versionInfo,
      plateType: 'SSS',
      progressByPlate: emptyProgressByPlate,
      lang: 'en-US',
    }),
  );
  assert.ok(
    enSssHtml.includes('<h3><span class="master">MASTER</span> scores for 星將</h3>'),
    `en-US ChartRecordTable heading: ${enSssHtml}`,
  );
  assert.ok(enSssHtml.includes('<th>Song</th>'));
  assert.ok(enSssHtml.includes('<th>Chart</th>'));
  assert.ok(enSssHtml.includes('<th>▸ Achv</th>'));

  const koSssHtml = renderToStaticMarkup(
    React.createElement(ChartRecordTable, {
      d: 3,
      versionInfo,
      plateType: 'SSS',
      progressByPlate: emptyProgressByPlate,
      lang: 'ko-KR',
    }),
  );
  assert.ok(
    koSssHtml.includes('<h3>星將 <span class="master">MASTER</span> 기록</h3>'),
    `ko-KR ChartRecordTable heading: ${koSssHtml}`,
  );
  assert.ok(koSssHtml.includes('<th>곡명</th>'));
  assert.ok(koSssHtml.includes('<th>유형</th>'));
  assert.ok(koSssHtml.includes('<th>▸ 정확도</th>'));
});

test('Issue #74: calling ChartRecordTable directly as a plain JS function without lang succeeds with English defaults', () => {
  const {ChartRecordTable} = loadModule('plate-progress/ChartRecordTable.js');

  const versionInfo = {
    version_name: 'UNiVERSE',
    plate_name: {FC: '星極'},
    dx_songs: ['Direct Song'],
    std_songs: [],
    dx_remaster_songs: [],
    std_remaster_songs: [],
  };
  const progressByPlate = {
    FC: {
      3: {0: [], 1: []},
    },
  };

  let tree;
  assert.doesNotThrow(() => {
    tree = ChartRecordTable({
      d: 3,
      versionInfo,
      plateType: 'FC',
      progressByPlate,
    });
  });
  assert.equal(tree.type, React.Fragment);
  assert.equal(tree.props.children.length, 2);
  assert.equal(tree.props.children[0].type, 'h3');
  assert.equal(tree.props.children[1].type, 'table');

  const html = renderToStaticMarkup(tree);
  assert.ok(html.includes('<h3><span class="master">MASTER</span> scores for 星極</h3>'), html);
  assert.ok(html.includes('<th>Song</th>'), html);
  assert.ok(html.includes('<th>Chart</th>'), html);
  assert.ok(html.includes('<th>Achv</th>'), html);
  assert.ok(html.includes('<th>▸ FC</th>'), html);
});

// ============================================================================
// Issue #37: scripts/score-sort.ts DX score star & percentage details
// ============================================================================

function createScoreRow({
  songName,
  achievement = '100.0000%',
  dxScoreText = null,
  includeDxImg = true,
  scoreBlockCount = 2,
}) {
  const innerChildren = [
    new MockElement('div', {className: 'music_lv_block'}, [new MockText('13')]),
    new MockElement('div', {className: 'music_name_block'}, [new MockText(songName)]),
  ];
  let dxScoreBlock = null;
  let dxImg = null;
  if (scoreBlockCount >= 1) {
    innerChildren.push(
      new MockElement('div', {className: 'music_score_block'}, [new MockText(achievement)]),
    );
  }
  if (scoreBlockCount >= 2) {
    const dxChildren = [];
    if (includeDxImg) {
      dxImg = new MockImageElement({
        className: 'v_b f_l',
        src: 'https://maimaidx.jp/maimai-mobile/img/music_icon_dx.png',
      });
      dxChildren.push(dxImg);
    }
    if (dxScoreText !== null) {
      dxChildren.push(new MockText(dxScoreText));
    }
    dxScoreBlock = new MockElement('div', {className: 'music_score_block'}, dxChildren);
    innerChildren.push(dxScoreBlock);
  }
  const row = new MockElement('div', {className: 'w_450 m_15 p_r f_0'}, [
    new MockElement('div', {className: 'pointer music_master_score_back'}, innerChildren),
  ]);
  return {row, dxScoreBlock, dxImg};
}

function createScoreSortEnv(rows, {pathname = '/maimai-mobile/record/musicGenre/search/', search = '?diff=3'} = {}) {
  const wrapper = new MockElement('div', {className: 'main_wrapper t_c'}, [
    new MockElement('div', {className: 'screw_block m_15'}, [new MockText('maimai')]),
    ...rows,
  ]);
  const doc = createMockDocument([wrapper], {
    origin: 'https://maimaidx.jp',
    pathname,
    search,
  });
  const storage = createMockStorage({
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
    magicVer25: JSON.stringify({value: [], expiration: Date.now() + 60000}),
  });
  return {
    doc,
    wrapper,
    storage,
    fetch: async () => ({ok: false, status: 404, json: async () => ({}), text: async () => ''}),
    DOMParser: class {
      parseFromString() {
        return createMockDocument();
      }
    },
  };
}

test('Issue #37: score-sort replaces DX icon with star + percentage, keeps trailing MockText, and supports DX Star sorting', async () => {
  const {getMyDxScoreInfo} = loadModule('common/fetch-self-score.js');

  const rowMain = createScoreRow({songName: 'Song A', dxScoreText: ' 2,447 / 2,616'});
  const rowLow = createScoreRow({songName: 'Song Low', dxScoreText: ' 800 / 1,000'});
  const rowFull = createScoreRow({songName: 'Song Full', dxScoreText: ' 2,000 / 2,000'});

  const env = createScoreSortEnv([rowMain.row, rowLow.row, rowFull.row]);

  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: env.doc,
        localStorage: env.storage,
        fetch: env.fetch,
        Text: MockText,
      },
      async () => {
        loadModule('scripts/score-sort.js', {fresh: true});
        await new Promise((r) => setTimeout(r, 20));

        // 2,447 / 2,616 -> star 3, 93.5%
        assert.equal(rowMain.dxScoreBlock.querySelector('img'), null, 'DX <img> should be removed');
        const mainStarDiv = rowMain.dxScoreBlock.childNodes[0];
        assert.ok(mainStarDiv instanceof MockElement);
        assert.equal(mainStarDiv.tagName, 'DIV');
        assert.equal(mainStarDiv.className, 'f_l');
        assert.equal(mainStarDiv.textContent, '✦3 (93.5%)');
        const mainTrailingText = rowMain.dxScoreBlock.childNodes[rowMain.dxScoreBlock.childNodes.length - 1];
        assert.ok(mainTrailingText instanceof MockText, 'Trailing MockText must remain intact');
        assert.equal(mainTrailingText.wholeText, ' 2,447 / 2,616');
        assert.equal(rowMain.row.dataset.dxStar, '✦✦✦ - 93%');

        const parsedInfo = getMyDxScoreInfo(rowMain.row);
        assert.equal(parsedInfo.player, 2447);
        assert.equal(parsedInfo.max, 2616);
        assert.equal(parsedInfo.star, 3);

        // <85% (800 / 1000) -> ✦0 (80.0%)
        assert.equal(rowLow.dxScoreBlock.querySelector('img'), null);
        assert.equal(rowLow.dxScoreBlock.childNodes[0].textContent, '✦0 (80.0%)');
        assert.equal(rowLow.row.dataset.dxStar, null);

        // 100% (2000 / 2000) -> ✦7 (100.0%)
        assert.equal(rowFull.dxScoreBlock.querySelector('img'), null);
        assert.equal(rowFull.dxScoreBlock.childNodes[0].textContent, '✦7 (100.0%)');
        assert.equal(rowFull.row.dataset.dxStar, '✦7 - 100%');

        // Trigger DX Star descending sort via the created <select>
        const select = env.doc.querySelector('#scoreSortContainer select');
        assert.ok(select, 'Expected #scoreSortContainer select');
        assert.doesNotThrow(() => {
          select.dispatchEvent({type: 'change', target: {value: 'DxStarDes'}});
        });

        // Verify sorted order: Full (✦7), Main (✦3), Low (null bucket)
        const sortedRows = env.doc.body.querySelectorAll('.main_wrapper.t_c .w_450.m_15.f_0');
        assert.deepEqual(
          sortedRows.map((r) => r.querySelector('.music_name_block').textContent),
          ['Song Full', 'Song A', 'Song Low'],
        );
        const headings = env.doc.body
          .querySelectorAll('.main_wrapper.t_c .screw_block')
          .map((el) => el.textContent);
        assert.ok(headings[0].includes('✦7 - 100%'), `Expected ✦7 heading first: ${headings}`);
        assert.ok(headings[1].includes('✦✦✦ - 93%'), `Expected ✦3 heading second: ${headings}`);
        assert.ok(headings[2].includes(' ― '), `Expected null bucket heading third: ${headings}`);
      },
    );
  });
});

test('Issue #37: score-sort handles float-drift fractions, malformed/0-max rows, and unplayed rows safely', async () => {
  const row93 = createScoreRow({songName: 'Drift 93', dxScoreText: ' 93 / 100'});
  const row29 = createScoreRow({songName: 'Drift 29', dxScoreText: ' 29 / 100'});
  const rowZero = createScoreRow({songName: 'Zero Max', dxScoreText: ' 0 / 0'});
  const rowMalformed = createScoreRow({songName: 'Bad Text', dxScoreText: ' not-valid'});
  const rowOneBlock = createScoreRow({songName: 'Unplayed 1', scoreBlockCount: 1});
  const rowZeroBlocks = createScoreRow({songName: 'Unplayed 0', scoreBlockCount: 0});

  const env = createScoreSortEnv([
    row93.row,
    row29.row,
    rowZero.row,
    rowMalformed.row,
    rowOneBlock.row,
    rowZeroBlocks.row,
  ]);

  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: env.doc,
        localStorage: env.storage,
        fetch: env.fetch,
        Text: MockText,
      },
      async () => {
        assert.doesNotThrow(() => loadModule('scripts/score-sort.js', {fresh: true}));
        await new Promise((r) => setTimeout(r, 20));

        // Float-drift fractions
        assert.equal(row93.dxScoreBlock.childNodes[0].textContent, '✦3 (93.0%)');
        assert.equal(row93.row.dataset.dxStar, '✦✦✦ - 93%');
        assert.equal(row29.dxScoreBlock.childNodes[0].textContent, '✦0 (29.0%)');

        // 0 / 0 row leaves <img> untouched, no NaN%
        assert.equal(rowZero.dxScoreBlock.querySelector('img'), rowZero.dxImg);
        assert.equal(rowZero.dxScoreBlock.querySelector('div.f_l'), null);
        assert.equal(rowZero.dxScoreBlock.textContent.includes('NaN'), false);
        assert.equal(rowZero.row.dataset.dxStar, undefined);

        // Malformed row leaves <img> untouched, no NaN%
        assert.equal(rowMalformed.dxScoreBlock.querySelector('img'), rowMalformed.dxImg);
        assert.equal(rowMalformed.dxScoreBlock.querySelector('div.f_l'), null);
        assert.equal(rowMalformed.dxScoreBlock.textContent.includes('NaN'), false);

        // Unplayed rows skipped without error
        assert.equal(rowOneBlock.row.querySelector('div.f_l'), null);
        assert.equal(rowZeroBlocks.row.querySelector('div.f_l'), null);
      },
    );
  });
});

test('Issue #37: score-sort skips addDxScoreDetails on Friend VS pages (battleStart)', async () => {
  const rowVs = createScoreRow({songName: 'VS Song', dxScoreText: ' 2,447 / 2,616'});
  const env = createScoreSortEnv([rowVs.row], {
    pathname: '/maimai-mobile/friend/friendGenreVs/battleStart/',
    search: '?genre=99&diff=3&scoreType=1',
  });

  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: env.doc,
        localStorage: env.storage,
        fetch: env.fetch,
        DOMParser: env.DOMParser,
        Text: MockText,
      },
      async () => {
        loadModule('scripts/score-sort.js', {fresh: true});
        await new Promise((r) => setTimeout(r, 20));

        assert.equal(
          rowVs.dxScoreBlock.querySelector('img'),
          rowVs.dxImg,
          'Friend VS page must not remove .music_score_block <img>',
        );
        assert.equal(rowVs.dxScoreBlock.querySelector('div.f_l'), null);
        assert.equal(rowVs.row.dataset.dxStar, undefined);
      },
    );
  });
});

test('Issue #37: re-running score-sort on the same DOM is idempotent and does not duplicate star divs', async () => {
  const {getMyDxScoreInfo} = loadModule('common/fetch-self-score.js');
  const row = createScoreRow({songName: 'Idempotent Song', dxScoreText: ' 2,447 / 2,616'});
  const env = createScoreSortEnv([row.row]);

  await suppressConsole(['log', 'warn'], async () => {
    await withDomGlobals(
      {
        document: env.doc,
        localStorage: env.storage,
        fetch: env.fetch,
        Text: MockText,
      },
      async () => {
        loadModule('scripts/score-sort.js', {fresh: true});
        await new Promise((r) => setTimeout(r, 20));

        // Second run on the same DOM
        loadModule('scripts/score-sort.js', {fresh: true});
        await new Promise((r) => setTimeout(r, 20));

        const starDivs = row.dxScoreBlock.querySelectorAll('div.f_l');
        assert.equal(starDivs.length, 1, 'Re-running score-sort must not duplicate <div class="f_l">');
        assert.equal(starDivs[0].textContent, '✦3 (93.5%)');
        assert.equal(row.dxScoreBlock.querySelector('img'), null);

        const info = getMyDxScoreInfo(row.row);
        assert.equal(info.player, 2447);
        assert.equal(info.max, 2616);
        assert.equal(info.star, 3);
      },
    );
  });
});

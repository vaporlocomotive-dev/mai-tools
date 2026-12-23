import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

import {
  createMockDocument,
  loadModule,
  MockElement,
  MockText,
  withDomGlobals,
} from './helpers/dom-env.mjs';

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
  let cursor = 0;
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
    useCallback(fnCb, deps) {
      const idx = cursor++;
      if (idx >= hooks.length || depsChanged(hooks[idx].deps, deps)) {
        hooks[idx] = {value: fnCb, deps};
      }
      return hooks[idx].value;
    },
    useContext(ctx) {
      return contextValues.has(ctx) ? contextValues.get(ctx) : ctx._currentValue;
    },
  };
  return {
    render(props = {}) {
      cursor = 0;
      const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
      const prevDispatcher = internals.H;
      internals.H = dispatcher;
      try {
        return fn(props);
      } finally {
        internals.H = prevDispatcher;
      }
    },
    unmount() {},
  };
}

function findElements(node, predicate, out = []) {
  if (node == null || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) findElements(item, predicate, out);
    return out;
  }
  if (predicate(node)) out.push(node);
  if (node.props && 'children' in node.props) {
    findElements(node.props.children, predicate, out);
  }
  return out;
}

const repoRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '..',
);

test('R9-01: rating-visualizer syncs --options-height dynamically so sticky .lvLabel never hides behind .optionsContainer', () => {
  const css = fs.readFileSync(
    path.join(repoRoot, 'src', 'rating-visualizer', 'styles.css'),
    'utf8',
  );
  const rootSrc = fs.readFileSync(
    path.join(repoRoot, 'src', 'rating-visualizer', 'RootComponent.tsx'),
    'utf8',
  );
  assert.match(css, /\.lvLabel\s*\{[^}]*top:\s*var\(--options-height,\s*70px\);/s);
  assert.match(css, /@media only screen and \(max-width:\s*500px\)[\s\S]*\.lvLabel\s*\{[^}]*top:\s*var\(--options-height,\s*114px\);/s);
  assert.ok(rootSrc.includes("root.style.setProperty('--options-height'"));
  assert.ok(rootSrc.includes('ResizeObserver'));
});

test('R9-02: mobile CSS prevents overflow in dx-achievement, plate-progress, and rating-calculator', () => {
  const dxCss = fs.readFileSync(path.join(repoRoot, 'src', 'dx-achievement', 'styles.css'), 'utf8');
  assert.match(dxCss, /input\s*\{[^}]*max-width:\s*100%;[^}]*box-sizing:\s*border-box;/s);
  assert.match(dxCss, /@media only screen and \(max-width:\s*430px\)/);

  const plateCss = fs.readFileSync(path.join(repoRoot, 'src', 'plate-progress', 'styles.css'), 'utf8');
  assert.match(plateCss, /select\s*\{[^}]*max-width:\s*calc\(100% - 10px\);[^}]*box-sizing:\s*border-box;/s);

  const outputCss = fs.readFileSync(
    path.join(repoRoot, 'src', 'rating-calculator', 'css', 'rating-output.css'),
    'utf8',
  );
  assert.match(outputCss, /\.compactRatingRow\s*\{[^}]*flex-wrap:\s*wrap;/s);

  const recordCss = fs.readFileSync(
    path.join(repoRoot, 'src', 'rating-calculator', 'css', 'song-record-styles.css'),
    'utf8',
  );
  assert.match(recordCss, /\.songRecordTableContainer\s*\{[^}]*overflow-x:\s*auto;[^}]*max-width:\s*100%;/s);
});

test('R9-03: parseInternalLvInput trims whitespace around difficulty short names', () => {
  const {parseInternalLvInput} = loadModule('rating-calculator/components/InternalLvInput.js');
  const parsed = parseInternalLvInput('INTERNET OVERDOSE ## dx ## mas ## 13.5\nTest Song ## std ## exp ## 12.2');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].name, 'INTERNET OVERDOSE');
  assert.equal(parsed[0].dx, 1);
  assert.equal(parsed[0].lv[3], 13.5);
  assert.equal(parsed[1].name, 'Test Song');
  assert.equal(parsed[1].dx, 0);
  assert.equal(parsed[1].lv[2], 12.2);
});

test('R9-04: ScoreInput fixes ko-KR copy and updates visible fileError message when language switches', () => {
  const {ScoreInput} = loadModule('rating-calculator/components/ScoreInput.js');
  const {LangContext} = loadModule('common/lang-react.js');

  const koHtml = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'ko-KR'},
      React.createElement(ScoreInput, {setPlayerScores: () => {}}),
    ),
  );
  assert.equal(koHtml.includes('아래 칸은 "'), false, koHtml);

  const ctx = new Map([[LangContext, 'en-US']]);
  const harness = createComponentHarness(ScoreInput, ctx);
  const fakeDoc = createMockDocument([]);
  class FakeHTMLInputElement {}
  class FakeFileReader {
    readAsText() {
      this.onload?.({target: {result: '{bad json'}});
    }
  }
  const origErr = console.error;
  console.error = () => {};
  try {
    withDomGlobals(
      {
        document: fakeDoc,
        HTMLInputElement: FakeHTMLInputElement,
        FileReader: FakeFileReader,
      },
      () => {
        let tree = harness.render({setPlayerScores: () => {}});
        const btn = findElements(tree, (n) => n.type === 'button' && n.props.className === 'selectFileBtn')[0];
        fakeDoc.createElement = () => {
          const inp = new FakeHTMLInputElement();
          inp.files = [{name: 'bad.json'}];
          inp.click = () => inp.onchange?.({target: inp});
          return inp;
        };
        btn.props.onClick();
        tree = harness.render({setPlayerScores: () => {}});
        let alertEl = findElements(tree, (n) => n.props?.role === 'alert')[0];
        assert.ok(alertEl.props.children.includes('Invalid JSON file'));

        ctx.set(LangContext, 'ko-KR');
        tree = harness.render({setPlayerScores: () => {}});
        alertEl = findElements(tree, (n) => n.props?.role === 'alert')[0];
        assert.ok(alertEl.props.children.includes('올바르지 않습니다'));
      },
    );
  } finally {
    console.error = origErr;
    harness.unmount();
  }
});

test('R9-05: RatingOverview localizes colon, CandidatesChartRecords labels selects, DxAchievement adds inputMode', () => {
  const {RatingOverview} = loadModule('rating-calculator/components/RatingOverview.js');
  const {DxAchievementCalculator} = loadModule('dx-achievement/DxAchievementCalculator.js');
  const {LangContext} = loadModule('common/lang-react.js');

  const enOverview = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'en-US'},
      React.createElement(RatingOverview, {
        ratingData: {
          date: new Date(2026, 0, 1),
          newChartsRating: 0,
          newTopChartsCount: 0,
          oldChartsRating: 0,
          oldTopChartsCount: 0,
          newChartRecords: [],
          oldChartRecords: [],
        },
        compactMode: false,
      }),
    ),
  );
  assert.ok(enOverview.includes('Rating: '), enOverview);
  assert.equal(enOverview.includes('Rating：'), false, enOverview);

  const candSrc = fs.readFileSync(
    path.join(repoRoot, 'src', 'rating-calculator', 'components', 'CandidatesChartRecords.tsx'),
    'utf8',
  );
  assert.ok(candSrc.includes('aria-label={messages.level}'));
  assert.ok(candSrc.includes('aria-label={`${messages.level} (${resolvedLevelToShow.title})`}'));

  const dxHtml = withDomGlobals(
    {
      location: {origin: 'https://vaporlocomotive-dev.github.io', pathname: '/mai-tools/dx-achievement/', search: ''},
      document: createMockDocument([]),
    },
    () =>
      renderToStaticMarkup(
        React.createElement(
          LangContext.Provider,
          {value: 'en-US'},
          React.createElement(DxAchievementCalculator, {}),
        ),
      ),
  );
  assert.ok(dxHtml.includes('id="finaleAchv" inputMode="decimal"') || dxHtml.includes('inputmode="decimal"'), dxHtml);
  assert.ok(dxHtml.includes('inputmode="numeric"') || dxHtml.includes('inputMode="numeric"'), dxHtml);
});

test('R9-06: play-history handles whitespace text nodes, multi-class difficulty containers, and missing recordBody', () => {
  const {getPlayRecordFromRow} = loadModule('common/play-history.js');

  // Song title block with trailing whitespace text node after injected lv element + multi-class difficulty container
  const titleEl = new MockElement('div', {className: 'm_5 p_5 f_13'}, [
    new MockText('\n\tActual Song Title\t\n'),
    new MockElement('span', {className: 'mai-tools-lv'}, [new MockText('13.8')]),
    new MockText('   \n  '),
  ]);
  const achvEl = new MockElement('div', {className: 'playlog_achievement_txt'}, [new MockText('100.5000%')]);
  const recordBody = new MockElement('div', {className: 'playlog_master_container f_l'}, [titleEl, achvEl]);
  const topBlock = new MockElement('div', {className: 'playlog_top_container'}, []);
  const row = new MockElement('div', {className: 'p_10 t_l f_0 v_b'}, [topBlock, recordBody]);

  const fakeSongDb = {getSongProperties: () => null};
  withDomGlobals({document: createMockDocument([])}, () => {
    const parsed = getPlayRecordFromRow(row, fakeSongDb);
    assert.equal(parsed.songName, 'Actual Song Title');
    assert.equal(parsed.difficulty, 3); // MASTER

    // Missing recordBody must yield null difficulty, not Difficulty.BASIC (0)
    const malformedRow = new MockElement('div', {className: 'p_10 t_l f_0 v_b'}, [topBlock]);
    const parsedMalformed = getPlayRecordFromRow(malformedRow, fakeSongDb);
    assert.equal(parsedMalformed.difficulty, null);
  });
});

test('R9-07..09: userscript hardening checks (Link error isolation, null selection, idempotent summary, TSV sanitization, friend listener)', () => {
  const selfRatingSrc = fs.readFileSync(
    path.join(repoRoot, 'src', 'scripts', 'analyze-rating-in-newtab.ts'),
    'utf8',
  );
  assert.ok(selfRatingSrc.includes('r.difficulty == null || r.difficulty === Difficulty.UTAGE'));
  assert.ok(selfRatingSrc.includes("Failed to fetch Link genre on rating page"));
  assert.ok(selfRatingSrc.includes('if (!achievement || isNaN(achievement))'));

  const friendRatingSrc = fs.readFileSync(
    path.join(repoRoot, 'src', 'scripts', 'analyze-friend-rating-in-new-tab.ts'),
    'utf8',
  );
  assert.ok(friendRatingSrc.includes('window.friendRatingCalcMsgListener'));
  assert.equal(friendRatingSrc.includes('window.ratingCalcMsgListener'), false);
  assert.ok(friendRatingSrc.includes('if (friend.name)'));

  const recentSrc = fs.readFileSync(
    path.join(repoRoot, 'src', 'scripts', 'recent-play-downloader.ts'),
    'utf8',
  );
  assert.ok(recentSrc.includes('if (!selection)'));
  assert.ok(recentSrc.includes('if (diffClass)'));
  assert.ok(recentSrc.includes('clearTimeout(fadeTimer)'));
  assert.ok(recentSrc.includes("Number.isNaN(date.getTime()) ? 'unknown'"));

  const sortSrc = fs.readFileSync(path.join(repoRoot, 'src', 'scripts', 'score-sort.ts'), 'utf8');
  assert.ok(sortSrc.includes("d.getElementById('maiToolsSummaryTable')?.remove()"));
  assert.ok(sortSrc.includes('if (!sortedRows.length || !screwBlocks.length)'));
  assert.ok(sortSrc.includes('if (!cache.songDb)'));

  const dlSrc = fs.readFileSync(path.join(repoRoot, 'src', 'scripts', 'score-download.ts'), 'utf8');
  assert.ok(dlSrc.includes(".replace(/[\\t\\r\\n]+/g, ' ')"));
  assert.ok(dlSrc.includes('const isStale = () => container != null && cache.div !== container'));
});

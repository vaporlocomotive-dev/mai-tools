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
  MockImageElement,
  withDomGlobals,
} from './helpers/dom-env.mjs';

const repoRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '..',
);

test('R11-01: PCManual sets javascript: bookmarklet href imperatively via ref/useEffect instead of React 19 blocked JSX href', () => {
  const src = fs.readFileSync(path.join(repoRoot, 'src', 'index-page', 'PCManual.tsx'), 'utf8');
  assert.ok(src.includes("linkRef.current?.setAttribute('href', BOOKMARKLET_LINK)"));
  assert.equal(src.includes('href={BOOKMARKLET_LINK}'), false);

  const html = withDomGlobals(
    {
      document: createMockDocument([], {
        origin: 'https://vaporlocomotive-dev.github.io',
        pathname: '/mai-tools/',
      }),
    },
    () => {
      const {PCManual} = loadModule('index-page/PCManual.js');
      const {LangContext} = loadModule('common/lang-react.js');
      return renderToStaticMarkup(
        React.createElement(LangContext.Provider, {value: 'en-US'}, React.createElement(PCManual, {})),
      );
    },
  );
  assert.equal(html.includes('React has blocked'), false, html);
  assert.ok(html.includes('class="bookmarkletCopy"'), html);
});

test('R11-02: chart-info skips blank separator lines between note rows and before title without dropping notes or overwriting achievement', () => {
  const src = fs.readFileSync(path.join(repoRoot, 'src', 'chart-info', 'main.ts'), 'utf8');
  assert.ok(src.includes('lines.pop();\n              i--;\n              continue;') || src.includes('lines.pop();\r\n              i--;\r\n              continue;'));
  assert.ok(src.includes('if (achievementMatch && !query.has(QueryParam.Achievement))'));
  assert.ok(src.includes('query.set(QueryParam.SongTitle, titleLine.trim())'));
});

test('R11-03: rating-visualizer enables zoom-in for 14..15 range and cancels pending highlight clear timers', () => {
  const rootSrc = fs.readFileSync(
    path.join(repoRoot, 'src', 'rating-visualizer', 'RootComponent.tsx'),
    'utf8',
  );
  assert.ok(
    rootSrc.includes('Math.round((levels[levels.length - 1].maxLv - levels[0].minLv) * 10) >= 10'),
  );

  const rvSrc = fs.readFileSync(
    path.join(repoRoot, 'src', 'rating-visualizer', 'RatingVisualizer.tsx'),
    'utf8',
  );
  assert.ok(rvSrc.includes('cancelRemoveHighlightInterval();\n      removeIntervalTimeoutRef.current') || rvSrc.includes('cancelRemoveHighlightInterval();\r\n      removeIntervalTimeoutRef.current'));
  assert.ok(rvSrc.includes('cancelRemoveHighlightInterval();\n          setHighlightInterval([minRt, maxRt])') || rvSrc.includes('cancelRemoveHighlightInterval();\r\n          setHighlightInterval([minRt, maxRt])'));
});

test('R11-04: calculateFullRating ignores NaN and Infinity chart levels', () => {
  const {calculateFullRating} = loadModule('common/rating-functions.js');
  const rating = calculateFullRating(
    25,
    [
      {name: 'Bad', genre: '', dx: 1, debut: 25, lv: [NaN, Infinity, -Infinity, 0]},
      {name: 'Good', genre: '', dx: 1, debut: 25, lv: [10, 11, 12, 13.0]},
    ],
    1,
  );
  assert.equal(Number.isFinite(rating), true);
  assert.equal(rating, Math.floor(13.0 * 100.5 * 0.224) + 1);
});

test('R11-05: MultiplierTable accepts intermediate decimal typing, adds inputMode=decimal, and localizes zh-TW rank heading', () => {
  const {MultiplierTable} = loadModule('rating-visualizer/MultiplierTable.js');
  const {LangContext} = loadModule('common/lang-react.js');

  const zhHtml = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'zh-TW'},
      React.createElement(MultiplierTable, {gameVer: 25}),
    ),
  );
  assert.ok(zhHtml.includes('>評價</th>'), zhHtml);
  assert.ok(zhHtml.includes('inputMode="decimal"') || zhHtml.includes('inputmode="decimal"'), zhHtml);

  const src = fs.readFileSync(
    path.join(repoRoot, 'src', 'rating-visualizer', 'MultiplierTable.tsx'),
    'utf8',
  );
  assert.ok(src.includes('/^(?:\\d+(?:\\.\\d*)?|\\.\\d+)$/'));
});

test('R11-06: SongDatabase isolates UTAGE from standardMap, rejects NaN debut updates, and guards regionOverrides', () => {
  const {SongDatabase} = loadModule('common/song-props.js');
  const db = new SongDatabase(25, 'intl', false);
  db.insertOrUpdateSong({name: 'SameTitle', genre: 'POPS', dx: 0, debut: 20, lv: [5, 7, 10, 13]});
  // UTAGE (dx: 2) must not collide with standardMap or overwrite it
  db.insertOrUpdateSong({name: 'SameTitle', genre: 'UTAGE', dx: 2, debut: 25, lv: [14, 14, 14, 14]});
  assert.equal(db.getSongProperties('SameTitle', 'UTAGE', 2), undefined);
  const std = db.getSongProperties('SameTitle', 'POPS', 0);
  assert.equal(std.debut, 20);
  assert.deepEqual(std.lv, [5, 7, 10, 13]);

  // NaN / negative debut must not overwrite existing valid debut
  db.updateSong({name: 'SameTitle', dx: 0, debut: NaN});
  assert.equal(db.getSongProperties('SameTitle', 'POPS', 0).debut, 20);
  db.updateSong({name: 'SameTitle', dx: 0, debut: -5});
  assert.equal(db.getSongProperties('SameTitle', 'POPS', 0).debut, 20);

  // Prototype key on regionOverrides with null region must not crash or read prototype
  const dbNullRegion = new SongDatabase(25, null, false);
  dbNullRegion.insertOrUpdateSong({
    name: 'ProtoSong',
    genre: 'POPS',
    dx: 1,
    debut: 22,
    lv: [5, 7, 10, 12],
    regionOverrides: {},
  });
  assert.equal(dbNullRegion.getSongProperties('ProtoSong', 'POPS', 1).debut, 22);

  // Null regionOverride entry for active region must not throw
  db.insertOrUpdateSong({
    name: 'NullOverrideSong',
    genre: 'POPS',
    dx: 1,
    debut: 23,
    lv: [5, 7, 10, 12],
    regionOverrides: {intl: null},
  });
  assert.equal(db.getSongProperties('NullOverrideSong', 'POPS', 1).debut, 23);
});

test('R11-07: security.ts rejects control chars in bookmarklet scriptPath and trims/guards Windows reserved filenames', () => {
  const {sanitizeBookmarkletScriptUrl, sanitizeFilename} = loadModule('common/security.js');
  assert.throws(
    () => sanitizeBookmarkletScriptUrl('https://vaporlocomotive-dev.github.io/mai-tools', '/scripts/all-in-one.js\n'),
    /Invalid bookmarklet script path/,
  );
  assert.equal(sanitizeFilename('  ..hidden  '), 'hidden');
  assert.equal(sanitizeFilename('. . .'), 'photo');
  assert.equal(sanitizeFilename('... . ...'), 'photo');
  assert.equal(sanitizeFilename('CON'), '_CON');
  assert.equal(sanitizeFilename('nul.txt'), '_nul.txt');
  assert.equal(sanitizeFilename('COM1'), '_COM1');
});

test('R11-08: extractImageStem and extractStatusToken safely handle query/hash/extensionless URLs across play-history and scripts', () => {
  const {extractImageStem, extractStatusToken} = loadModule('common/fetch-score-util.js');
  assert.equal(extractImageStem('https://maimaidx.jp/img/music_icon_app.png?v=1#top'), 'music_icon_app');
  assert.equal(extractImageStem('https://maimaidx.jp/img/noext'), null);
  assert.equal(extractImageStem('https://maimaidx.jp/img/.hidden'), null);
  assert.equal(extractStatusToken('https://maimaidx.jp/img/music_icon_fdx.png?ver=1'), 'fdx');
  assert.equal(extractStatusToken('https://maimaidx.jp/img/music_icon_.png'), null);
  assert.equal(extractStatusToken('https://maimaidx.jp/img/noext'), null);

  // Verify BookmarkItem uses descriptive alt text and index-page contrast/title fixes
  const {BookmarkItem} = loadModule('index-page/BookmarkItem.js');
  const {LangContext} = loadModule('common/lang-react.js');
  const itemHtml = renderToStaticMarkup(
    React.createElement(
      LangContext.Provider,
      {value: 'ko-KR'},
      React.createElement(BookmarkItem, {
        id: 'test',
        itemTitleByLang: {'en-US': 'Title', 'zh-TW': '標題', 'ko-KR': '친구의 디럭스 레이팅 분석'},
        featureByLang: {'en-US': 'F', 'zh-TW': 'F', 'ko-KR': 'F'},
        howToByLang: {'en-US': 'H', 'zh-TW': 'H', 'ko-KR': 'H'},
        screenshotUrl: './test.png',
      }),
    ),
  );
  assert.ok(itemHtml.includes('alt="친구의 디럭스 레이팅 분석"'), itemHtml);
  assert.equal(itemHtml.includes('alt="screenshot"'), false, itemHtml);

  // Verify plate-progress table has horizontal scroll containment
  const plateCss = fs.readFileSync(path.join(repoRoot, 'src', 'plate-progress', 'styles.css'), 'utf8');
  assert.match(plateCss, /table\s*\{[^}]*overflow-x:\s*auto;[^}]*max-width:\s*100%;/s);
});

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
  MockText,
  withDomGlobals,
} from './helpers/dom-env.mjs';

const repoRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '..',
);

test('R10-01: LangSwitcher localizes label for en-US, zh-TW, and ko-KR', () => {
  const {LangSwitcher} = loadModule('common/components/LangSwitcher.js');
  const {LangContext} = loadModule('common/lang-react.js');

  const enHtml = renderToStaticMarkup(
    React.createElement(LangContext.Provider, {value: 'en-US'}, React.createElement(LangSwitcher, {})),
  );
  assert.ok(enHtml.includes('Language: '), enHtml);
  assert.equal(enHtml.includes('語言'), false, enHtml);

  const zhHtml = renderToStaticMarkup(
    React.createElement(LangContext.Provider, {value: 'zh-TW'}, React.createElement(LangSwitcher, {})),
  );
  assert.ok(zhHtml.includes('語言 (Language)：'), zhHtml);

  const koHtml = renderToStaticMarkup(
    React.createElement(LangContext.Provider, {value: 'ko-KR'}, React.createElement(LangSwitcher, {})),
  );
  assert.ok(koHtml.includes('언어 (Language): '), koHtml);
});

test('R10-02: classic-layout DateAndPlace and AchievementInfo buttons preserve visible labels and expose type/aria-pressed', () => {
  const {DateAndPlace} = loadModule('classic-layout/components/DateAndPlace.js');
  const {AchievementInfo} = loadModule('classic-layout/components/AchievementInfo.js');

  const dpHtml = renderToStaticMarkup(
    React.createElement(DateAndPlace, {
      date: '2026-12-24',
      actualPlace: 'DX',
      isDxMode: true,
      toggleDxMode: () => {},
    }),
  );
  assert.ok(dpHtml.includes('type="button"'), dpHtml);
  assert.ok(dpHtml.includes('aria-pressed="true"'), dpHtml);
  assert.equal(dpHtml.includes('aria-label='), false, dpHtml);
  assert.ok(dpHtml.includes('>DX</button>'), dpHtml);

  const achvHtml = renderToStaticMarkup(
    React.createElement(AchievementInfo, {
      apFcStatus: null,
      dxAchv: 100.5,
      finaleAchv: 100.0,
      isDxMode: true,
      isHighScore: false,
      maxFinaleAchv: 101.0,
      rankImgMap: new Map(),
      fetchRankImage: () => {},
      showMaxAchv: true,
      syncStatus: null,
      toggleDisplayMode: () => {},
    }),
  );
  assert.ok(achvHtml.includes('type="button"'), achvHtml);
  assert.ok(achvHtml.includes('aria-pressed="true"'), achvHtml);
  assert.equal(achvHtml.includes('aria-label='), false, achvHtml);
  assert.ok(achvHtml.includes('100.5000％'), achvHtml);
});

test('R10-03 & R10-04: dx-achievement groups break judgements in fieldset/legend and classic-layout avoids hard min-width', () => {
  const {DxAchievementCalculator} = loadModule('dx-achievement/DxAchievementCalculator.js');
  const {LangContext} = loadModule('common/lang-react.js');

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
  assert.ok(dxHtml.includes('<fieldset class="judgementFieldset"><legend>'), dxHtml);

  const classicCss = fs.readFileSync(path.join(repoRoot, 'src', 'classic-layout', 'css', 'styles.css'), 'utf8');
  assert.doesNotMatch(classicCss, /\.widthLimit\s*\{[^}]*min-width:\s*460px;/s);
  assert.match(classicCss, /\.widthLimit\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*500px;/s);
});

test('R10-05 & R10-06: fetch-score-util safely parses icon tokens with query/hash or missing extension, and score fetchers trim genre & guard non-numeric lv', () => {
  const {getApFcStatus, getSyncStatus} = loadModule('common/fetch-score-util.js');

  withDomGlobals({document: createMockDocument([])}, () => {
    // Query + fragment + valid token
    const goodRow = new MockElement('div', {}, [
      new MockElement('div', {}, [
        new MockImageElement({className: 'f_r', src: 'https://maimaidx.jp/img/music_icon_fdx.png?foo=1#bar'}),
        new MockImageElement({className: 'f_r', src: 'https://maimaidx.jp/img/music_icon_app.png?v=2#top'}),
        new MockImageElement({className: 'f_r', src: 'https://maimaidx.jp/img/music_icon_sssp.png'}),
      ]),
    ]);
    assert.equal(getApFcStatus(goodRow), 'AP+');
    assert.equal(getSyncStatus(goodRow), 'FSD');

    // Extensionless URL (dot only in domain) must return null instead of corrupted substring
    const badRow = new MockElement('div', {}, [
      new MockElement('div', {}, [
        new MockImageElement({className: 'f_r', src: 'https://maimaidx.jp/img/music_icon_fdx'}),
        new MockImageElement({className: 'f_r', src: 'https://maimaidx.jp/img/music_icon_ap'}),
        new MockImageElement({className: 'f_r', src: 'https://maimaidx.jp/img/music_icon_sssp'}),
      ]),
    ]);
    assert.equal(getApFcStatus(badRow), null);
    assert.equal(getSyncStatus(badRow), null);
  });

  const selfSrc = fs.readFileSync(path.join(repoRoot, 'src', 'common', 'fetch-self-score.ts'), 'utf8');
  assert.ok(selfSrc.includes("state.genre = (row.innerText ?? row.textContent ?? '').trim()"));
  assert.ok(selfSrc.includes('rawLv && /\\d/.test(rawLv)'));

  const friendSrc = fs.readFileSync(path.join(repoRoot, 'src', 'common', 'fetch-friend-score.ts'), 'utf8');
  assert.ok(friendSrc.includes("state.genre = (row.innerText ?? row.textContent ?? '').trim()"));
  assert.ok(friendSrc.includes('rawLv && /\\d/.test(rawLv)'));
});

test('R10-07: PlateProgressTable exposes scope attributes and descriptive aria-label on interactive cells', () => {
  const {PlateProgressTable} = loadModule('plate-progress/PlateProgressTable.js');

  const html = renderToStaticMarkup(
    React.createElement(PlateProgressTable, {
      activeDifficulties: [0, 3],
      songCount: {0: 10, 1: 10, 2: 10, 3: 10, 4: 0},
      plateNames: {CLEAR: '極', FC: '將', AP: '神', FSD: '舞舞'},
      progressByPlate: {
        CLEAR: {
          0: [[], [{songName: 'A'}]],
          1: [[], []],
          2: [[], []],
          3: [[], [{songName: 'A'}, {songName: 'B'}]],
          4: [[], []],
        },
      },
      selectedDifficulty: 3,
      selectedPlateType: 'CLEAR',
      selectPlateAndDifficulty: () => {},
      lang: 'en-US',
    }),
  );
  assert.ok(html.includes('<th scope="col" class="basic">BAS</th>'), html);
  assert.ok(html.includes('<th scope="row">Total</th>'), html);
  assert.ok(html.includes('<th scope="row">極</th>'), html);
  assert.ok(html.includes('aria-label="極 MAS: 2/10"'), html);
});

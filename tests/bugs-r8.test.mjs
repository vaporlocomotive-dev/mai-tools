import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

import {loadModule} from './helpers/dom-env.mjs';

const repoRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '..',
);

test('R8-01: ChartRecordHeadRow aria-sort direction matches every record-comparator default order', () => {
  const {ChartRecordHeadRow} = loadModule('rating-calculator/components/ChartRecordHeadRow.js');
  const {LangContext} = loadModule('common/lang-react.js');
  const {
    compareSongsByAchv,
    compareSongsByChartType,
    compareSongsByLevel,
    compareSongsByName,
    compareSongsByNextRating,
    compareSongsByRank,
    compareSongsByRating,
    compareSongsByVersion,
  } = loadModule('rating-calculator/record-comparator.js');

  const low = {
    songName: 'Alpha',
    version: 10,
    chartType: 0,
    level: 11.0,
    achievement: 97.0,
    rankTitle: 'S',
    rating: 220,
    target: {delta: 1, rating: 221, name: '98%', cost: 1},
  };
  const high = {
    songName: 'Zeta',
    version: 25,
    chartType: 1,
    level: 14.5,
    achievement: 100.5,
    rankTitle: 'SSS+ AP',
    rating: 326,
    target: {delta: 5, rating: 331, name: 'AP', cost: 0.5},
  };

  const columnsAndComparators = [
    ['songTitle', compareSongsByName],
    ['version', compareSongsByVersion],
    ['chartType', compareSongsByChartType],
    ['level', compareSongsByLevel],
    ['achievement', compareSongsByAchv],
    ['rank', compareSongsByRank],
    ['rating', compareSongsByRating],
    ['target', compareSongsByNextRating],
  ];

  for (const [col, comparator] of columnsAndComparators) {
    // comparator(low, high) < 0 means low comes first -> ascending by default
    const expectedDefault = comparator(low, high) < 0 ? 'ascending' : 'descending';
    const expectedReversed = expectedDefault === 'ascending' ? 'descending' : 'ascending';

    const defaultHtml = renderToStaticMarkup(
      React.createElement(
        LangContext.Provider,
        {value: 'en-US'},
        React.createElement(ChartRecordHeadRow, {
          columns: ['no', col],
          sortBy: () => {},
          sortedColumn: col,
          sortReverse: false,
        }),
      ),
    );
    assert.ok(
      defaultHtml.includes(`aria-sort="${expectedDefault}"`),
      `Expected ${col} (sortReverse=false) to have aria-sort="${expectedDefault}", got: ${defaultHtml}`,
    );
    assert.equal(
      defaultHtml.includes('orderCell" aria-sort='),
      false,
      `Non-sortable NO column must not expose aria-sort: ${defaultHtml}`,
    );

    const reversedHtml = renderToStaticMarkup(
      React.createElement(
        LangContext.Provider,
        {value: 'en-US'},
        React.createElement(ChartRecordHeadRow, {
          columns: [col],
          sortBy: () => {},
          sortedColumn: col,
          sortReverse: true,
        }),
      ),
    );
    assert.ok(
      reversedHtml.includes(`aria-sort="${expectedReversed}"`),
      `Expected ${col} (sortReverse=true) to have aria-sort="${expectedReversed}", got: ${reversedHtml}`,
    );
  }
});

test('R8-02: rating-visualizer CSS avoids fixed sticky header height overlap and mobile overflow', () => {
  const css = fs.readFileSync(
    path.join(repoRoot, 'src', 'rating-visualizer', 'styles.css'),
    'utf8',
  );
  // .optionsContainer must grow naturally when controls wrap on narrow mobile screens
  assert.match(css, /\.optionsContainer\s*\{[^}]*min-height:\s*70px;[^}]*height:\s*auto;/s);
  assert.doesNotMatch(css, /\.optionsContainer\s*\{[^}]*(?<!min-)height:\s*70px;/s);
  assert.doesNotMatch(css, /\.optionsContainer\s*\{[^}]*(?<!min-)height:\s*80px;/s);
  // .optionGroup must not break a label from its select control across lines
  assert.match(css, /\.optionGroup\s*\{[^}]*white-space:\s*nowrap;/s);
  // Base .lvRangeLabelContainer must precede @media (max-width: 500px) so mobile display: block wins
  const baseIdx = css.indexOf('.lvRangeLabelContainer {');
  const mediaIdx = css.indexOf('@media only screen and (max-width: 500px)');
  assert.ok(baseIdx >= 0 && mediaIdx >= 0 && baseIdx < mediaIdx);
  // .ratingContainer clips horizontal graph line overflow without breaking position: sticky
  assert.match(css, /\.ratingContainer\s*\{[^}]*overflow-x:\s*clip;/s);
  assert.doesNotMatch(css, /\.ratingContainer\s*\{[^}]*overflow-x:\s*hidden;/s);
  assert.match(css, /\.intervalBoundary\s*\{[^}]*width:\s*calc\(100%\s*-\s*37px\s*-\s*2px\);/s);
});

test('R8-03: chart-info CSS uses border-box on containers and textarea to prevent mobile overflow', () => {
  const css = fs.readFileSync(
    path.join(repoRoot, 'src', 'chart-info', 'styles.css'),
    'utf8',
  );
  assert.match(
    css,
    /#inputContainer,\s*\.output,\s*\.howto,\s*\.footer\s*\{[^}]*box-sizing:\s*border-box;/s,
  );
  assert.match(css, /\.input\s*\{[^}]*width:\s*100%;[^}]*box-sizing:\s*border-box;/s);
});

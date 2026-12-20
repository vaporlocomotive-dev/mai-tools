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
  MockText,
  withDomGlobals,
} from './helpers/dom-env.mjs';

test('R3-1a: level-helper and play-history handle missing/NaN levels and UTAGE bounds safely', () => {
  const {getDisplayLv, getMinConstant, getMaxConstant} = loadModule('common/level-helper.js');
  const {getChartRecordFromPlayRecordRow} = loadModule('common/play-history.js');
  const {SongDatabase} = loadModule('common/song-props.js');

  assert.equal(getDisplayLv(0, true), '?');
  assert.equal(getDisplayLv(undefined, false), '?');
  assert.equal(getDisplayLv(NaN, true), '?');
  assert.equal(getDisplayLv(13.6, true), '13+?');

  assert.equal(getMaxConstant(25, '14+?'), 14.9);
  assert.equal(getMaxConstant(25, '?'), 1);
  assert.equal(getMinConstant(25, 'abc'), 1);

  const row = new MockElement('div', {className: 'p_10 t_l f_0 v_b'}, [
    new MockElement('div', {className: 'playlog_top_container'}),
    new MockElement('div', {className: 'playlog_remaster_container'}, [
      new MockElement('div', {className: 'm_5 p_5 f_13'}, [new MockText('FourDiffSong')]),
      new MockElement('div', {className: 'playlog_achievement_txt'}, [new MockText('100.5000%')]),
      new MockImageElement({
        className: 'playlog_music_kind_icon',
        src: 'https://maimaidx.jp/maimai-mobile/img/music_standard.png',
      }),
      new MockImageElement({className: 'music_img', src: 'https://maimaidx.jp/img/song.png'}),
      new MockElement('div', {className: 'playlog_result_innerblock'}, [
        new MockImageElement({src: 'https://maimaidx.jp/maimai-mobile/img/playlog/ap.png'}),
        new MockImageElement({src: 'https://maimaidx.jp/maimai-mobile/img/playlog/fs_dummy.png'}),
      ]),
    ]),
  ]);

  withDomGlobals({}, () => {
    const db = new SongDatabase(25, 'jp', false);
    db.insertOrUpdateSong({
      name: 'FourDiffSong',
      genre: 'maimai',
      dx: 0,
      debut: 25,
      lv: [3, 6, 10, 13.5],
    });
    const rec = getChartRecordFromPlayRecordRow(row, db);
    assert.equal(rec.level, 0);
  });
});

test('R3-1b: play-record-helper falls back to song detail page when Re:MASTER lv is absent in SongDatabase', async () => {
  const titleDiv = new MockElement('div', {className: 'basic_block break'}, [
    new MockText('FourDiffSong'),
  ]);
  const playlogDoc = createMockDocument(
    [
      new MockElement('div', {className: 'playlog_top_container'}, [
        new MockImageElement({
          className: 'playlog_diff',
          src: 'https://maimaidx.jp/maimai-mobile/img/diff_remaster.png',
        }),
      ]),
      titleDiv,
      new MockImageElement({
        className: 'playlog_music_kind_icon',
        src: 'https://maimaidx.jp/maimai-mobile/img/music_standard.png',
      }),
      new MockImageElement({className: 'music_img', src: 'https://maimaidx.jp/img/song.png'}),
      new MockInputElement({name: 'idx', value: 'song123'}),
    ],
    {
      origin: 'https://maimaidx.jp',
      pathname: '/maimai-mobile/record/playlogDetail/',
    },
  );

  const detailRows = ['1', '2', '3', '4', '14+'].map(
    (lv) =>
      new MockElement('tr', {}, [
        new MockElement('td', {className: 'music_lv_back'}, [new MockText(lv)]),
      ]),
  );
  const detailDoc = createMockDocument([
    new MockElement('table', {className: 'music_detail_table'}, detailRows),
  ]);

  const storage = createMockStorage({
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
    magicVer25: JSON.stringify({
      value: [{name: 'FourDiffSong', genre: 'maimai', dx: 0, debut: 25, lv: [3, 6, 10, 13.5]}],
      expiration: Date.now() + 60000,
    }),
  });

  let fetchedDetail = false;
  await withDomGlobals(
    {
      document: playlogDoc,
      localStorage: storage,
      fetch: async (url) => {
        if (String(url).includes('/maimai-mobile/record/musicDetail/')) {
          fetchedDetail = true;
          return {ok: true, text: async () => 'detail'};
        }
        return {ok: false, text: async () => '{}'};
      },
      DOMParser: class {
        parseFromString() {
          return detailDoc;
        }
      },
    },
    async () => {
      loadModule('scripts/play-record-helper.js', {fresh: true});
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(fetchedDetail, true, 'Expected fallback fetch to song detail page');
      const lvElem = titleDiv.querySelector('.mai-tools-lv');
      assert.ok(lvElem, 'Expected .mai-tools-lv to be added');
      assert.equal(lvElem.textContent, 'Lv 14+');
    },
  );
});

test('R3-2a: calculateDetailedDxStar is idempotent, guards 0/0, and avoids float rounding drift', () => {
  const {calculateDetailedDxStar} = loadModule('common/dx-star.js');

  const makeRow = (text) => {
    const scoreBlock = new MockElement('div', {className: 'playlog_score_block'}, [
      new MockElement('div', {className: 'w_80'}, [new MockText('DX SCORE')]),
      new MockText(text),
    ]);
    return new MockElement('div', {}, [
      new MockElement('div', {className: 'playlog_result_innerblock'}, [scoreBlock]),
    ]);
  };

  withDomGlobals({}, () => {
    const row = makeRow('1,950 / 2,000');
    assert.equal(calculateDetailedDxStar(row), 5);
    assert.equal(calculateDetailedDxStar(row), 5);
    assert.equal(row.querySelectorAll('.mai-tools-lv').length, 0);
    assert.equal(row.querySelectorAll('.playlog_score_block .white').length, 1);

    const zeroRow = makeRow('0 / 0');
    assert.equal(calculateDetailedDxStar(zeroRow), 0);
    assert.ok(!zeroRow.textContent.includes('NaN'), `Unexpected NaN: ${zeroRow.textContent}`);
    assert.ok(zeroRow.querySelector('.w_80'), '0/0 should not remove .w_80 label');

    const driftRow = makeRow('969 / 1,000');
    assert.equal(calculateDetailedDxStar(driftRow), 4);
    assert.ok(
      driftRow.textContent.includes('96.9%'),
      `Expected 96.9% without float drift, got: ${driftRow.textContent}`,
    );
  });
});

test('R3-2b: getMyDxScoreInfo guards 0 / 0 without returning NaN ratio', () => {
  const {getMyDxScoreInfo} = loadModule('common/fetch-self-score.js');
  withDomGlobals({}, () => {
    const row = new MockElement('div', {}, [
      new MockElement('div', {className: 'music_score_block'}, [new MockText('100.0000%')]),
      new MockElement('div', {className: 'music_score_block'}, [new MockText('0 / 0')]),
    ]);
    const info = getMyDxScoreInfo(row);
    assert.deepEqual(info, {max: 0, player: 0, ratio: 0, star: 0});
    assert.equal(Number.isFinite(info.ratio), true);
  });
});

test('R3-2c: song-detail-helper floors DX percentage, guards 0/0, and tolerates missing .music_lv_back', async () => {
  const validScoreBlock = new MockElement('div', {className: 'music_score_block w_310'}, [
    new MockImageElement({className: 'f_l', src: 'dxscore.png'}),
    new MockText('9,696 / 10,000'),
  ]);
  const zeroScoreBlock = new MockElement('div', {className: 'music_score_block w_310'}, [
    new MockImageElement({className: 'f_l', src: 'dxscore.png'}),
    new MockText('0 / 0'),
  ]);
  const doc = createMockDocument(
    [
      new MockElement('div', {className: 'm_5 f_15 break'}, [new MockText('Detail Song')]),
      new MockElement('div', {className: 't_r blue'}, [new MockText('maimai')]),
      new MockImageElement({
        className: 'f_l h_20',
        src: 'https://maimaidx.jp/maimai-mobile/img/music_dx.png',
      }),
      validScoreBlock,
      zeroScoreBlock,
      new MockElement('div', {id: 'master'}), // intentionally missing .music_lv_back
    ],
    {origin: 'https://maimaidx.jp', pathname: '/maimai-mobile/record/musicDetail/'},
  );
  const storage = createMockStorage({
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
    magicVer25: JSON.stringify({
      value: [{name: 'Detail Song', genre: 'maimai', dx: 1, debut: 25, lv: [3, 6, 10, 13.5]}],
      expiration: Date.now() + 60000,
    }),
  });

  const rejections = [];
  const onRejection = (err) => rejections.push(err);
  process.on('unhandledRejection', onRejection);
  try {
    await withDomGlobals(
      {
        document: doc,
        localStorage: storage,
        fetch: async () => ({ok: false, text: async () => '{}'}),
      },
      async () => {
        loadModule('scripts/song-detail-helper.js', {fresh: true});
        await new Promise((r) => setTimeout(r, 40));
        assert.ok(
          validScoreBlock.textContent.includes('✦4 (96.9%)'),
          `Expected floored 96.9% in song-detail-helper, got: ${validScoreBlock.textContent}`,
        );
        assert.ok(
          !zeroScoreBlock.textContent.includes('NaN'),
          `Unexpected NaN in 0/0 block: ${zeroScoreBlock.textContent}`,
        );
        assert.ok(zeroScoreBlock.querySelector('img.f_l'), '0/0 should preserve img.f_l');
      },
    );
  } finally {
    process.off('unhandledRejection', onRejection);
  }
  assert.equal(rejections.length, 0, `Unexpected unhandled rejection: ${rejections[0]}`);
});

test('R3-3: classic-layout preserves 5-column cp=0 instead of inventing fake 2600 breaks', () => {
  const {parseJudgements} = loadModule('classic-layout/parser.js');
  const {calculateScoreInfo} = loadModule('classic-layout/scoreCalc.js');

  const j5 = parseJudgements('100-0-0-0-0_0-0-0-0-0_0-0-0-0-0_0-4-0-0-0');
  const info5 = calculateScoreInfo(j5, 100.75);
  assert.equal(info5.breakDistribution.get(2600), 0);
  assert.equal(info5.breakDistribution.get(2550), 4);
  assert.equal(info5.breakDistribution.get(2500), 0);

  const j4 = parseJudgements('100-0-0-0_0-0-0-0_0-0-0-0_4-0-0-0');
  const info4 = calculateScoreInfo(j4, 101.0);
  assert.equal(info4.breakDistribution.get(2600), 4);
  assert.equal(Number.isNaN(info4.finaleAchievement), false);
  assert.equal(Number.isNaN(info4.achvLossDetail.dx.get('total').total), false);
});

test('R3-4: dx-achievement finaleBacktracing avoids floor truncation on 700,000 base score charts', () => {
  const {calculateDxAchvFromFinaleResult} = loadModule('dx-achievement/finaleBacktracing.js');

  const res700k = calculateDxAchvFromFinaleResult(99.95, 699700, 25000, [10, 0, 0, 0]);
  assert.ok(
    res700k.has('100.4571'),
    `Expected 100.4571% for 700k base score, got ${[...res700k.keys()]}`,
  );

  const resExact = calculateDxAchvFromFinaleResult(99.95, 699650, 25000, [10, 0, 0, 0]);
  assert.ok(
    resExact.has('100.4500'),
    `Expected 100.4500% at exact multiple boundary, got ${[...resExact.keys()]}`,
  );

  assert.equal(calculateDxAchvFromFinaleResult(0, 0, 0, [1, 0, 0, 0]).size, 0);
});

test('R3-5: SongDatabase.updateSong preserves canonical name when matched via nickname', () => {
  const {SongDatabase} = loadModule('common/song-props.js');
  const {getSheetIdForDxRatingNet} = loadModule('common/song-name-helper.js');
  const {getArcadeSongLink} = loadModule('common/wiki-link.js');

  const db = new SongDatabase(25, 'jp', false);
  db.insertOrUpdateSong({
    name: 'Link',
    genre: 'niconico',
    dx: 0,
    debut: 3,
    lv: [3, 6, 10, 12.7],
  });
  db.updateSong({name: 'Link (nico)', dx: 0, lv: [NaN, NaN, NaN, 12.8, NaN]});
  const props = db.getSongProperties('Link', 'niconico', 0);
  assert.equal(props.name, 'Link');
  assert.equal(props.lv[3], 12.8);
  assert.equal(
    getSheetIdForDxRatingNet(props.name, props.genre, props.dx, 3),
    'Link (2)__dxrt__std__dxrt__master',
  );
  assert.ok(getArcadeSongLink(props.name, props.dx, 3).includes('title=Link&'));
});

test('R3-6: rating-analyzer excludes UTAGE records and DifficultyDistribution skips UTAGE without crashing', () => {
  const utageRecord = {
    songName: 'Utage Song',
    genre: '',
    chartType: 2,
    difficulty: 5,
    level: -14,
    achievement: 100.5,
    fcap: null,
  };

  withDomGlobals({}, () => {
    const {analyzePlayerRating} = loadModule('rating-calculator/rating-analyzer.js');
    const {DifficultyDistribution} = loadModule(
      'rating-calculator/components/DifficultyDistribution.js',
    );
    const {SongDatabase} = loadModule('common/song-props.js');
    const {LangContext} = loadModule('common/lang-react.js');

    assert.doesNotThrow(() => {
      renderToStaticMarkup(
        React.createElement(
          LangContext.Provider,
          {value: 'en-US'},
          React.createElement(DifficultyDistribution, {
            chartRecords: [utageRecord],
            topChartsCount: 1,
          }),
        ),
      );
    });

    const db = new SongDatabase(25, 'jp', false);
    db.insertOrUpdateSong({
      name: 'Normal Song',
      genre: 'maimai',
      dx: 1,
      debut: 25,
      lv: [4, 7, 10, 13.5],
    });
    const analyzed = analyzePlayerRating(
      db,
      new Date(),
      'P',
      [
        {
          songName: 'Normal Song',
          genre: 'maimai',
          chartType: 1,
          difficulty: 3,
          level: 13.5,
          achievement: 100.5,
          fcap: null,
        },
        utageRecord,
      ],
      'jp',
      25,
      false,
    );
    assert.equal(analyzed.newChartRecords.length, 1);
    assert.equal(analyzed.oldChartRecords.length, 0);
    assert.equal(analyzed.oldChartsRating, 0);
  });
});

test('R3-7: rating-visualizer validates corrupted localStorage minLv, maxLv, and minRank', () => {
  const doc = createMockDocument([], {
    origin: 'https://vaporlocomotive-dev.github.io',
    pathname: '/mai-tools/rating-visualizer/',
  });
  const storage = createMockStorage({
    visualizerMinLv: 'abc',
    visualizerMaxLv: 'xyz',
    visualizerMinRank: 'INVALID',
  });
  withDomGlobals({document: doc, localStorage: storage}, () => {
    const {RootComponent} = loadModule('rating-visualizer/RootComponent.js');
    assert.doesNotThrow(() => {
      const html = renderToStaticMarkup(React.createElement(RootComponent));
      assert.ok(html.includes('<th>10</th>'), `Expected fallback min level 10, got: ${html}`);
      assert.ok(html.includes('<th>14+</th>'), `Expected fallback max level 14+, got: ${html}`);
      assert.ok(html.includes('<th>SSS+</th>'), `Expected fallback rank SSS+, got: ${html}`);
      assert.ok(html.includes('<th>SS</th>'), `Expected fallback rank SS, got: ${html}`);
    });
  });
});

test('R3-8: plate-progress excludes UTAGE charts, uses unique STD/DX row keys, and spans 6 columns', () => {
  const {PlateProgressDetail} = loadModule('plate-progress/PlateProgressDetail.js');
  const {ChartRecordTable} = loadModule('plate-progress/ChartRecordTable.js');

  const versionInfo = {
    version_name: 'TEST',
    dx_songs: ['DualSong'],
    std_songs: ['DualSong'],
    dx_remaster_songs: [],
    std_remaster_songs: [],
    plate_name: {CLEAR: '覇者', FC: '極', SSS: '将', AP: '神', FSD: '舞舞'},
  };

  const utageHtml = renderToStaticMarkup(
    React.createElement(PlateProgressDetail, {
      versionInfo,
      playerScores: [
        {
          songName: 'DualSong',
          genre: '',
          chartType: 2,
          difficulty: 3,
          level: 14,
          achievement: 100.5,
          fcap: 'AP',
          sync: 'FSD',
          version: 25,
          dxscore: null,
        },
      ],
    }),
  );
  assert.ok(
    !utageHtml.includes('tabIndex="0">1<'),
    `UTAGE chart must not count toward plate progress: ${utageHtml}`,
  );

  const dualDone = [
    {
      songName: 'DualSong',
      genre: '',
      chartType: 0,
      difficulty: 3,
      level: 13.5,
      achievement: 100.5,
      fcap: 'FC',
      sync: null,
      version: 25,
      dxscore: null,
    },
    {
      songName: 'DualSong',
      genre: '',
      chartType: 1,
      difficulty: 3,
      level: 13.8,
      achievement: 100.4,
      fcap: 'FC',
      sync: null,
      version: 25,
      dxscore: null,
    },
  ];
  const progressByPlate = {
    FC: {
      3: {0: [], 1: dualDone},
    },
  };
  const tableProps = {
    d: 3,
    versionInfo,
    plateType: 'FC',
    progressByPlate,
  };
  const tree = ChartRecordTable(tableProps);
  const tableEl = tree.props.children[1];
  const tbodyEl = tableEl.props.children[1];
  const doneRowKeys = tbodyEl.props.children[0].map((el) => el.key);
  assert.equal(new Set(doneRowKeys).size, 2, `Expected unique keys for STD/DX, got: ${doneRowKeys}`);

  const tableHtml = renderToStaticMarkup(React.createElement(ChartRecordTable, tableProps));
  assert.ok(tableHtml.includes('colSpan="6"'), `Expected separator colSpan="6", got: ${tableHtml}`);
});

test('R3-9: getEpochTimeFromText and chart-info handle malformed input without crashing or setting undefined/NaN', () => {
  const {getEpochTimeFromText} = loadModule('common/net-helpers.js');
  assert.equal(Number.isNaN(getEpochTimeFromText('TRACK 01')), true);

  const makeChartInfoDoc = (inputText) => {
    const touchRow = new MockElement('tr', {className: 'touchRow'}, [
      new MockElement('th', {className: 'touch touchCell'}, [new MockText('TOUCH')]),
      new MockElement('td', {id: 'touchCount'}),
      new MockElement('td', {id: 'pctPerTouch'}),
    ]);
    return createMockDocument(
      [
        new MockElement('div', {id: 'inputContainer'}, [
          new MockElement('textarea', {
            className: 'input',
            value: inputText,
          }),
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
      {origin: 'https://vaporlocomotive-dev.github.io', pathname: '/mai-tools/chart-info/'},
    );
  };

  for (const malformedInput of [
    '100-0-0-0\n10-0-0-0\n2-0-0-0\nTRACK 01\nfoo\nbar',
    '100.0000%\n100-0-0-0\n10-0-0-0\n5-0-0-0\n\n2-0-0-0\nTRACK 01',
  ]) {
    const doc = makeChartInfoDoc(malformedInput);
    const assignedUrls = [];
    doc.location.assign = (url) => assignedUrls.push(url);

    withDomGlobals({document: doc}, () => {
      loadModule('chart-info/main.js', {fresh: true});
      const analyzeBtn = doc.getElementById('analyze');
      assert.doesNotThrow(() => {
        analyzeBtn.dispatchEvent({type: 'click', preventDefault() {}});
      });
      assert.equal(assignedUrls.length, 0, `Unexpected navigation with incomplete data: ${assignedUrls[0]}`);
    });
  }
});

test('R3-10a: album-download-helper skips non-photo black_block and avoids refetching linked photos', async () => {
  const nonPhotoRow = new MockElement('div', {className: 'p_10'}, [
    new MockElement('div', {className: 'black_block'}, [new MockText('Header Only')]),
  ]);
  const validBlackBlock = new MockElement('div', {className: 'black_block'}, [
    new MockText('Valid Photo'),
  ]);
  const validPhotoRow = new MockElement('div', {className: 'music_master_score_back'}, [
    new MockElement('div', {className: 'block_info'}, [new MockText('2026/04/19 12:00')]),
    validBlackBlock,
    new MockImageElement({className: 'w_430', src: 'https://maimaidx.jp/photo.jpg'}),
  ]);
  const doc = createMockDocument([nonPhotoRow, validPhotoRow]);
  const fakeURL = Object.assign(URL, {createObjectURL: () => 'blob:fake'});
  let fetchCount = 0;

  await withDomGlobals(
    {
      document: doc,
      fetch: async () => {
        fetchCount += 1;
        return {ok: true, blob: async () => new Blob(['img'], {type: 'image/jpeg'})};
      },
      URL: fakeURL,
    },
    async () => {
      loadModule('scripts/album-download-helper.js', {fresh: true});
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(fetchCount, 1);
      assert.equal(validBlackBlock.getElementsByTagName('a').length, 1);

      // Running a second time must not re-fetch already-linked photos
      loadModule('scripts/album-download-helper.js', {fresh: true});
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(fetchCount, 1);
    },
  );
});

test('R3-10b: analyze-friend-rating-in-new-tab does not throw unhandledRejection when friend block/idx missing', async () => {
  const doc = createMockDocument([], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/friend/friendGenreVs/',
    search: '',
  });
  const storage = createMockStorage({
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
  });
  const rejections = [];
  const onRejection = (err) => rejections.push(err);
  process.on('unhandledRejection', onRejection);
  try {
    await withDomGlobals({document: doc, localStorage: storage}, async () => {
      loadModule('scripts/analyze-friend-rating-in-new-tab.js', {fresh: true});
      await new Promise((r) => setTimeout(r, 30));
    });
  } finally {
    process.off('unhandledRejection', onRejection);
  }
  assert.equal(rejections.length, 0, `Unexpected unhandledRejection: ${rejections[0]}`);
});

test('R3-10c: recent-play-downloader distinguishes Link (nico) and Link (org) new records', async () => {
  const makePlayRow = (imgHex) =>
    new MockElement('div', {className: 'p_10 t_l f_0 v_b'}, [
      new MockElement('div', {className: 'playlog_top_container'}, [
        new MockElement('div', {className: 'sub_title'}, [
          new MockElement('span', {}, [new MockText('TRACK 01')]),
          new MockElement('span', {}, [new MockText('2026/04/19 12:00')]),
        ]),
      ]),
      new MockElement('div', {className: 'playlog_master_container'}, [
        new MockElement('div', {className: 'basic_block m_5 p_5 f_13 break'}, [
          new MockText('Link'),
        ]),
        new MockElement('div', {className: 'playlog_achievement_txt'}, [new MockText('100.5000%')]),
        new MockElement('div', {className: 'playlog_achievement_label_block'}),
        new MockImageElement({className: 'playlog_achievement_newrecord'}),
        new MockImageElement({
          className: 'playlog_music_kind_icon',
          src: 'https://maimaidx.jp/maimai-mobile/img/music_standard.png',
        }),
        new MockImageElement({
          className: 'music_img',
          src: `https://maimaidx.jp/maimai-mobile/img/Music/${imgHex}.png`,
        }),
        new MockImageElement({
          className: 'playlog_scorerank',
          src: 'https://maimaidx.jp/maimai-mobile/img/playlog/sssplus.png',
        }),
        new MockElement('div', {className: 'playlog_result_innerblock'}, [
          new MockImageElement({src: 'https://maimaidx.jp/maimai-mobile/img/playlog/ap.png'}),
          new MockImageElement({src: 'https://maimaidx.jp/maimai-mobile/img/playlog/fs_dummy.png'}),
        ]),
      ]),
    ]);

  const titleImg = new MockImageElement({className: 'title'});
  const doc = createMockDocument(
    [
      new MockElement('div', {className: 'main_wrapper'}, [
        titleImg,
        makePlayRow('e90f79d9dcff84df'),
        makePlayRow('1111111111111111'),
      ]),
      new MockElement('footer'),
    ],
    {origin: 'https://maimaidx.jp', pathname: '/maimai-mobile/record/'},
  );
  const storage = createMockStorage({
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
    magicVer25: JSON.stringify({
      value: [
        {name: 'Link', genre: 'niconico', dx: 0, debut: 3, lv: [3, 6, 10, 12.7]},
        {name: 'Link', genre: 'maimai', dx: 0, debut: 1, lv: [3, 6, 10, 12.5]},
      ],
      expiration: Date.now() + 60000,
    }),
  });

  await withDomGlobals(
    {
      document: doc,
      localStorage: storage,
      fetch: async () => ({ok: false, text: async () => '{}'}),
    },
    async () => {
      loadModule('scripts/recent-play-downloader.js', {fresh: true});
      await new Promise((r) => setTimeout(r, 40));
      const summaryRows = doc.querySelectorAll('#recordSummary tbody tr');
      assert.equal(
        summaryRows.length,
        2,
        `Expected both Link (nico) and Link (org) rows, got ${summaryRows.length}`,
      );
    },
  );
});

test('R3-10d: fetch-friend-score skips unplayed "―", isolates dxState genre, and score-download guards Rank', async () => {
  const {fetchFriendScores, fetchFriendScoresFull} = loadModule('common/fetch-friend-score.js');
  const {SongDatabase} = loadModule('common/song-props.js');

  const makeFriendRow = (songName, achvText, dxImg) =>
    new MockElement('div', {className: 'w_450 m_15 p_3 f_0'}, [
      new MockElement('div', {className: 'music_lv_block'}, [new MockText('13')]),
      new MockElement('div', {className: 'music_name_block'}, [new MockText(songName)]),
      new MockElement('table', {}, [
        new MockElement('tr', {}, [
          new MockElement('td'),
          new MockElement('td'),
          new MockElement('td', {className: 'w_120 f_b'}, [
            new MockText(achvText),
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
      makeFriendRow('PreHeaderSong', '100.5000%'),
      makeFriendRow('UnplayedDash', '―'),
      new MockElement('div', {className: 'screw_block m_15'}, [new MockText('maimai')]),
      makeFriendRow('MaimaiSong', '99.5000%'),
    ]),
  ]);
  const dxDoc = createMockDocument([
    new MockElement('div', {className: 'main_wrapper t_c'}, [
      makeFriendRow('PreHeaderSong', '1000', 'https://maimaidx.jp/img/icon_dxstar_5.png'),
      makeFriendRow('UnplayedDash', '0'),
      new MockElement('div', {className: 'screw_block m_15'}, [new MockText('maimai')]),
      makeFriendRow('MaimaiSong', '900', 'https://maimaidx.jp/img/icon_dxstar_3.png'),
    ]),
  ]);

  await withDomGlobals(
    {
      fetch: async (url) => ({ok: true, text: async () => url}),
      DOMParser: class {
        parseFromString(url) {
          return String(url).includes('scoreType=1') ? dxDoc : achvDoc;
        }
      },
    },
    async () => {
      const db = new SongDatabase(25, 'jp', false);
      const basic = await fetchFriendScores('f1', 3, db);
      assert.equal(basic.some((r) => r.songName === 'UnplayedDash'), false);

      const full = await fetchFriendScoresFull('f1', 3, db, true);
      const preHeader = full.find((r) => r.songName === 'PreHeaderSong');
      assert.equal(preHeader.dxscore.star, 5, 'dxState genre must start empty and not leak from achvVsDom');
    },
  );

  // score-download should not crash when an input record has a negative or NaN achievement
  const seeThrough = new MockElement('div', {className: 'see_through_block'});
  const doc = createMockDocument([seeThrough], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/home/',
  });
  const storage = createMockStorage({
    MaiToolsGameVer: '25',
    MaiToolsGameVerExpire: String(Date.now() + 60000),
  });
  const negScoreDoc = createMockDocument([
    new MockElement('div', {className: 'main_wrapper t_c'}, [
      new MockElement('div', {className: 'screw_block m_15'}, [new MockText('maimai')]),
      new MockElement('div', {className: 'w_450 m_15 p_r f_0'}, [
        new MockElement('div', {}, [
          new MockElement('div', {className: 'music_lv_block'}, [new MockText('13')]),
          new MockElement('div', {className: 'music_name_block'}, [new MockText('NegSong')]),
          new MockElement('div', {className: 'music_score_block'}, [new MockText('-1.0000%')]),
        ]),
      ]),
    ]),
  ]);

  await withDomGlobals(
    {
      document: doc,
      localStorage: storage,
      fetch: async (url) => ({ok: true, text: async () => url}),
      DOMParser: class {
        parseFromString(url) {
          return String(url).includes('diff=3') ? negScoreDoc : createMockDocument();
        }
      },
    },
    async () => {
      loadModule('scripts/score-download.js', {fresh: true});
      const fetchBtn = doc.getElementsByTagName('button')[0];
      const textarea = doc.getElementById('outputText');
      fetchBtn.dispatchEvent({type: 'click', preventDefault() {}});
      await new Promise((r) => setTimeout(r, 30));
      assert.ok(
        textarea.value.includes('NegSong'),
        `Expected NegSong in score-download output, got:\n${textarea.value}`,
      );
    },
  );
});

test('R3-10e: LangSwitcher preserves existing query parameters when switching language', () => {
  const doc = createMockDocument([], {
    origin: 'https://vaporlocomotive-dev.github.io',
    pathname: '/mai-tools/rating-visualizer/',
    search: '?targetRating=15000',
  });
  withDomGlobals({document: doc}, () => {
    const {LangSwitcher} = loadModule('common/components/LangSwitcher.js');
    const {LangContext} = loadModule('common/lang-react.js');
    const html = renderToStaticMarkup(
      React.createElement(
        LangContext.Provider,
        {value: 'en-US'},
        React.createElement(LangSwitcher),
      ),
    );
    assert.ok(
      html.includes('targetRating=15000'),
      `Expected targetRating=15000 preserved in LangSwitcher links, got: ${html}`,
    );
    assert.ok(html.includes('hl=zh-TW'), `Expected hl=zh-TW in LangSwitcher links, got: ${html}`);
  });
});

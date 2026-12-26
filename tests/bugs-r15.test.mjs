import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createMockDocument,
  createMockStorage,
  loadModule,
  MockElement,
  MockImageElement,
  MockText,
  withDomGlobals,
} from './helpers/dom-env.mjs';

async function suppressConsole(methods, fn) {
  const saved = new Map();
  for (const m of methods) {
    saved.set(m, console[m]);
    console[m] = () => {};
  }
  try {
    return await fn();
  } finally {
    for (const [m, orig] of saved) {
      console[m] = orig;
    }
  }
}

function makeChartInfoDoc(inputValue = '', search = '') {
  const input = new MockElement('textarea', {className: 'input'});
  input.value = inputValue;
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
  elems.find((e) => e.id === 'resetLink').className = 'hidden';
  return createMockDocument(elems, {
    origin: 'https://vaporlocomotive-dev.github.io',
    pathname: '/mai-tools/chart-info/',
    search,
  });
}

test('R15-01a: chart-info skips blank lines between judgement rows without dropping tap or inserting double underscores', () => {
  const paste = [
    'TRACK 01 2026/01/01 12:00',
    'Test Song',
    '100.5000%',
    '100 0 0 0 0',
    '',
    '20 0 0 0 0',
    '',
    '10 0 0 0 0',
    '',
    '30 0 0 0 0',
    '',
    '5 0 0 0 0',
  ].join('\n');
  const doc = makeChartInfoDoc(paste);
  const assigned = [];
  doc.location.assign = (url) => assigned.push(url);
  const win = {
    location: doc.location,
    localStorage: createMockStorage(),
    origin: doc.location.origin,
    addEventListener() {},
    removeEventListener() {},
  };

  withDomGlobals({document: doc, window: win}, () => {
    loadModule('chart-info/main.js', {fresh: true});
    doc.getElementById('analyze').dispatchEvent({type: 'click', preventDefault() {}});
  });

  assert.equal(assigned.length, 1);
  const params = new URL(assigned[0]).searchParams;
  assert.equal(
    params.get('nd'),
    '100-0-0-0-0_20-0-0-0-0_10-0-0-0-0_30-0-0-0-0_5-0-0-0-0',
  );
});

test('R15-01b: chart-info keeps input visible when nd query param is malformed', () => {
  const doc = makeChartInfoDoc('', '?st=BadSong&nd=only_two');
  doc.title = 'Chart info';
  const win = {
    location: doc.location,
    localStorage: createMockStorage(),
    origin: doc.location.origin,
    addEventListener() {},
    removeEventListener() {},
  };

  withDomGlobals({document: doc, window: win}, () => {
    loadModule('chart-info/main.js', {fresh: true});
  });

  assert.equal(doc.getElementById('inputContainer').classList.contains('hidden'), false);
  assert.equal(doc.getElementById('resetLink').classList.contains('hidden'), true);
  assert.equal(doc.title, 'Chart info');
});

test('R15-01c: chart-info skips multiple consecutive blank lines between judgement rows', () => {
  const paste = [
    'TRACK 01 2026/01/01 12:00',
    'Test Song',
    '100.5000%',
    '100 0 0 0 0',
    '',
    '',
    '20 0 0 0 0',
    '   ',
    '',
    '10 0 0 0 0',
    '30 0 0 0 0',
    '5 0 0 0 0',
  ].join('\n');
  const doc = makeChartInfoDoc(paste);
  const assigned = [];
  doc.location.assign = (url) => assigned.push(url);
  const win = {
    location: doc.location,
    localStorage: createMockStorage(),
    origin: doc.location.origin,
    addEventListener() {},
    removeEventListener() {},
  };

  withDomGlobals({document: doc, window: win}, () => {
    loadModule('chart-info/main.js', {fresh: true});
    doc.getElementById('analyze').dispatchEvent({type: 'click', preventDefault() {}});
  });

  assert.equal(assigned.length, 1);
  const params = new URL(assigned[0]).searchParams;
  assert.equal(
    params.get('nd'),
    '100-0-0-0-0_20-0-0-0-0_10-0-0-0-0_30-0-0-0-0_5-0-0-0-0',
  );
});

test('R15-01d: chart-info does not mis-read blank-separated TRACK or % header with 4 integers as a judgement row', () => {
  const cases = [
    [
      'TRACK 01 2026/01/01',
      '',
      'Test Song',
      '100.5000%',
      '',
      '100 0 0 0 0',
      '20 0 0 0 0',
      '10 0 0 0 0',
      '5 0 0 0 0',
    ],
    [
      'TRACK 01 2026/01/01',
      '',
      '1 2 100.5000%',
      '',
      'Test Song',
      '',
      '100 0 0 0 0',
      '20 0 0 0 0',
      '10 0 0 0 0',
      '5 0 0 0 0',
    ],
    [
      'Test Song',
      '100.5000%',
      'TRACK 01 2026/01/01',
      '',
      '100 0 0 0 0',
      '20 0 0 0 0',
      '10 0 0 0 0',
      '5 0 0 0 0',
    ],
  ];

  for (const lines of cases) {
    const doc = makeChartInfoDoc(lines.join('\n'));
    const assigned = [];
    doc.location.assign = (url) => assigned.push(url);
    const win = {
      location: doc.location,
      localStorage: createMockStorage(),
      origin: doc.location.origin,
      addEventListener() {},
      removeEventListener() {},
    };

    withDomGlobals({document: doc, window: win}, () => {
      loadModule('chart-info/main.js', {fresh: true});
      doc.getElementById('analyze').dispatchEvent({type: 'click', preventDefault() {}});
    });

    assert.equal(assigned.length, 1, `Expected redirect for:\n${lines.join('\n')}`);
    const params = new URL(assigned[0]).searchParams;
    assert.equal(
      params.get('nd'),
      '100-0-0-0-0_20-0-0-0-0_10-0-0-0-0_5-0-0-0-0',
      `Unexpected nd for:\n${lines.join('\n')}`,
    );
  }
});

test('R15-02: difficulties, play-history, score-converter, and score-sort safely parse image tokens with query/hash/extensionless URLs', () => {
  const {getDifficultyForRecord} = loadModule('common/difficulties.js');
  const {getPlayRecordFromRow} = loadModule('common/play-history.js');
  const {SongDatabase} = loadModule('common/song-props.js');

  withDomGlobals({document: createMockDocument([])}, () => {
    // getDifficultyForRecord with ?v=1.2#frag and extensionless URL
    const goodDiffRow = new MockElement('div', {}, [
      new MockElement('div', {className: 'playlog_top_container'}, [
        new MockImageElement({
          className: 'playlog_diff',
          src: 'https://maimaidx.jp/img/diff_master.png?cache=1.2#v2.0',
        }),
      ]),
    ]);
    assert.equal(getDifficultyForRecord(goodDiffRow), 3);

    const badDiffRow = new MockElement('div', {}, [
      new MockElement('div', {className: 'playlog_top_container'}, [
        new MockImageElement({
          className: 'playlog_diff',
          src: 'https://maimaidx.jp/img/diff_master#v1.0',
        }),
      ]),
    ]);
    assert.equal(getDifficultyForRecord(badDiffRow), null);

    // play-history getRank / getApFcStatus / getMarks (sync)
    const playRow = new MockElement('div', {}, [
      new MockElement('div', {className: 'playlog_top_container'}, [
        new MockElement('div', {className: 'sub_title'}, [
          new MockElement('span', {}, [new MockText('TRACK 01')]),
          new MockElement('span', {innerText: '2026/01/01 12:00'}),
        ]),
      ]),
      new MockElement('div', {className: 'playlog_master_container'}, [
        new MockElement('div', {className: 'm_5 p_5 f_13'}, [new MockText('Test Song')]),
        new MockElement('div', {className: 'playlog_achievement_txt', innerText: '100.5000%'}),
        new MockImageElement({
          className: 'playlog_scorerank',
          src: 'https://maimaidx.jp/maimai-mobile/img/sssplus.png?cache=1.2#top',
        }),
        new MockElement('div', {className: 'playlog_result_innerblock'}, [
          new MockImageElement({
            src: 'https://maimaidx.jp/maimai-mobile/img/applus.png?t=3.4#hash',
          }),
          new MockImageElement({
            src: 'https://maimaidx.jp/maimai-mobile/img/fdxplus.png?t=5.6#hash',
          }),
        ]),
      ]),
    ]);
    const record = getPlayRecordFromRow(playRow, new SongDatabase(25, 'jp', false));
    assert.equal(record.rank, 'SSS+');
    assert.equal(record.fcap, 'AP+');
    assert.equal(record.marks, 'AP+ FSD+');

    // Extensionless URLs must yield empty/undefined instead of corrupted tokens
    const badPlayRow = new MockElement('div', {}, [
      new MockElement('div', {className: 'playlog_top_container'}, [
        new MockElement('div', {className: 'sub_title'}, [
          new MockElement('span', {}, [new MockText('TRACK 01')]),
          new MockElement('span', {innerText: '2026/01/01 12:00'}),
        ]),
      ]),
      new MockElement('div', {className: 'playlog_master_container'}, [
        new MockElement('div', {className: 'm_5 p_5 f_13'}, [new MockText('Test Song')]),
        new MockElement('div', {className: 'playlog_achievement_txt', innerText: '100.5000%'}),
        new MockImageElement({
          className: 'playlog_scorerank',
          src: 'https://maimaidx.jp/maimai-mobile/img/sssplus',
        }),
        new MockElement('div', {className: 'playlog_result_innerblock'}, [
          new MockImageElement({
            src: 'https://maimaidx.jp/maimai-mobile/img/ap',
          }),
          new MockImageElement({
            src: 'https://maimaidx.jp/maimai-mobile/img/fsd',
          }),
        ]),
      ]),
    ]);
    const badRecord = getPlayRecordFromRow(badPlayRow, new SongDatabase(25, 'jp', false));
    assert.equal(badRecord.rank, '');
    assert.equal(badRecord.fcap, undefined);
    assert.equal(badRecord.marks, '');
  });
});

test('R15-02b: score-converter parses rank/fcap/sync URLs with non-ver query params and fragments', async () => {
  const rankImg = new MockImageElement({
    className: 'playlog_scorerank',
    src: 'https://maimaidx.jp/img/sssplus.png?cb=1.2#frag',
  });
  const apFcImg = new MockImageElement({
    src: 'https://maimaidx.jp/img/applus.png?cb=3.4#frag',
  });
  const syncImg = new MockImageElement({
    src: 'https://maimaidx.jp/img/fdxplus.png?cb=5.6#frag',
  });
  const ratingBlock = new MockElement('div', {className: 'playlog_rating_detail_block'});
  const doc = createMockDocument(
    [
      new MockElement('div', {className: 'playlog_result_innerblock'}, [
        new MockImageElement({src: 'https://maimaidx.jp/img/dummy.png'}),
        apFcImg,
        syncImg,
      ]),
      rankImg,
      ratingBlock,
    ],
    {
      origin: 'https://maimaidx.jp',
      pathname: '/maimai-mobile/record/playlogDetail/',
    },
  );
  const listeners = new Map();
  const win = {
    location: doc.location,
    localStorage: createMockStorage(),
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    removeEventListener(type) {
      listeners.delete(type);
    },
  };
  const posted = [];
  const source = {postMessage: (msg) => posted.push(msg)};
  const fakeFetch = async () => ({
    ok: true,
    status: 200,
    blob: async () => new Blob(['png'], {type: 'image/png'}),
  });

  await suppressConsole(['warn'], async () => {
    await withDomGlobals({document: doc, window: win, fetch: fakeFetch}, async () => {
      loadModule('scripts/score-converter.js', {fresh: true});
      const link = doc.getElementById('openClassicLayout');
      assert.ok(link);
      assert.equal(new URL(link.href).searchParams.get('sc'), 'FSD+');
      listeners.get('message')({
        origin: 'https://vaporlocomotive-dev.github.io',
        source,
        data: {action: 'ready'},
      });
      await new Promise((r) => setTimeout(r, 20));
    });
  });

  const actions = posted.map((m) => m.action).sort();
  assert.deepEqual(actions, ['apFcImage', 'rankImage', 'syncImage']);
  assert.equal(posted.find((m) => m.action === 'rankImage').title, 'SSS+');
});

test('R15-02c: score-sort parses VS result URL with non-ver query/hash and ignores extensionless rank URLs', async () => {
  const mkVsRow = (vsSrc, rankSrc) =>
    new MockElement('div', {className: 'w_450 m_15 f_0'}, [
      new MockElement('table', {}, [
        new MockElement('tr', {}, [
          new MockElement('td'),
          new MockElement('td', {}, [new MockImageElement({src: vsSrc})]),
          new MockElement('td', {className: 'w_120 f_b', innerText: '100.0000%'}),
        ]),
        new MockElement('tr', {}, [
          new MockElement('td'),
          new MockElement('td', {}, [new MockImageElement({src: rankSrc})]),
        ]),
      ]),
    ]);

  const winRow = mkVsRow(
    'https://maimaidx.jp/img/music_icon_win.png?cb=1.2#h',
    'https://maimaidx.jp/img/rank_sss',
  );
  const loseRow = mkVsRow(
    'https://maimaidx.jp/img/music_icon_lose.png?cb=3.4#h',
    'https://maimaidx.jp/img/rank_a.png',
  );
  const screw = new MockElement('div', {className: 'screw_block'});
  const mainWrapper = new MockElement('div', {className: 'main_wrapper t_c'}, [
    screw,
    loseRow,
    winRow,
  ]);
  const doc = createMockDocument([mainWrapper], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/friend/friendGenreVs/battleStart/',
    search: '?scoreType=2',
  });
  const win = {
    location: doc.location,
    localStorage: createMockStorage(),
    addEventListener() {},
    removeEventListener() {},
  };

  await suppressConsole(['warn'], async () => {
    withDomGlobals({document: doc, window: win, fetch: async () => ({ok: false, status: 404})}, () => {
      loadModule('scripts/score-sort.js', {fresh: true});
      const select = doc.querySelector('#scoreSortContainer select');
      assert.ok(select);
      select.value = 'VsResultDes';
      select.dispatchEvent({type: 'change', target: select});
      assert.equal(screw.innerText.includes('WIN'), true, `Expected WIN heading, got: ${screw.innerText}`);

      select.value = 'RankDes';
      select.dispatchEvent({type: 'change', target: select});
      const headings = [screw.innerText, ...mainWrapper.children.filter((c) => c.className.includes('screw_block')).map((c) => c.innerText)];
      assert.equal(
        headings.some((h) => h.includes('NO RANK')),
        true,
        `Expected extensionless rank URL to fall into NO RANK, got: ${JSON.stringify(headings)}`,
      );
      assert.equal(
        headings.some((h) => h.includes('RANK MAIMAIDX')),
        false,
        `Unexpected corrupted rank heading: ${JSON.stringify(headings)}`,
      );
    });
  });
});

test('R15-03: compareSongsByNextRating places records without target last and preserves strict weak ordering', () => {
  const {compareSongsByNextRating} = loadModule('rating-calculator/record-comparator.js');
  const high = {level: 13, target: {delta: 5, rating: 290, name: 'SSS', cost: 1}};
  const low = {level: 13, target: {delta: 1, rating: 286, name: 'SS+', cost: 1}};
  const missing = {level: 14};

  assert.equal(compareSongsByNextRating(missing, high), 1);
  assert.equal(compareSongsByNextRating(high, missing), -1);
  assert.equal(compareSongsByNextRating(missing, missing), 0);

  const sorted = [low, missing, high].sort(compareSongsByNextRating);
  assert.deepEqual(sorted, [high, low, missing]);
});

test('R15-04: MagicApi.loadMagic tolerates non-object entries in cached array without crashing', async () => {
  const {MagicApi} = loadModule('common/infra/magic-api.js');
  const storage = createMockStorage();
  storage.setItem(
    'magicVer25',
    JSON.stringify({
      value: [null, 42, 'bad', {name: 'ValidSong', dx: 1, debut: 25, lv: [5, 7, 10, 13]}],
      expiration: Date.now() + 60_000,
    }),
  );

  const songs = await withDomGlobals(
    {window: {localStorage: storage}, localStorage: storage},
    () => new MagicApi().loadMagic(25),
  );
  assert.equal(songs.length, 1);
  assert.equal(songs[0].name, 'ValidSong');
});

test('R15-05: score-download outputs "?" for Level when chart level is unknown (0)', async () => {
  const container = new MockElement('div', {className: 'see_through_block'});
  const doc = createMockDocument([container], {
    origin: 'https://maimaidx.jp',
    pathname: '/maimai-mobile/home/',
  });
  const win = {
    location: doc.location,
    localStorage: createMockStorage(),
    addEventListener() {},
    removeEventListener() {},
  };
  win.localStorage.setItem('MaiToolsGameVer', '25');
  win.localStorage.setItem('MaiToolsGameVerExpire', String(Date.now() + 60_000));
  win.localStorage.setItem(
    'magicVer25',
    JSON.stringify({
      value: [{name: 'Dummy', dx: 1, debut: 25, lv: [5, 7, 10, 13]}],
      expiration: Date.now() + 60_000,
    }),
  );
  const mockDom = createMockDocument([
    new MockElement('div', {className: 'main_wrapper t_c'}, [
      new MockElement('div', {className: 'screw_block m_15'}, [new MockText('Genre')]),
      new MockElement('div', {className: 'w_450 m_15 p_r f_0'}, [
        new MockElement('div', {}, [
          new MockElement('div', {className: 'music_lv_block'}, [new MockText('?')]),
          new MockElement('div', {className: 'music_name_block'}, [new MockText('UnknownLvSong')]),
          new MockElement('div', {className: 'music_score_block'}, [new MockText('100.0000%')]),
        ]),
      ]),
    ]),
  ]);
  let outputText = '';
  await suppressConsole(['warn'], async () => {
    await withDomGlobals(
      {
        document: doc,
        window: win,
        localStorage: win.localStorage,
        DOMParser: class {
          parseFromString(url) {
            return String(url).includes('diff=3') ? mockDom : createMockDocument();
          }
        },
        fetch: async (url) => ({ok: true, status: 200, text: async () => String(url)}),
      },
      async () => {
        loadModule('scripts/score-download.js', {fresh: true});
        const btn = doc.getElementsByTagName('button')[0];
        assert.ok(btn);
        btn.dispatchEvent({type: 'click', preventDefault() {}});
        await new Promise((r) => setTimeout(r, 50));
        outputText = doc.getElementById('outputText').value;
      },
    );
  });

  const line = outputText.split('\n').find((l) => l.startsWith('UnknownLvSong\t'));
  assert.ok(line, `Expected UnknownLvSong row in output:\n${outputText}`);
  const header = outputText.split('\n')[0].split('\t');
  const cols = line.split('\t');
  const lvIdx = header.indexOf('Level');
  assert.equal(cols[lvIdx], '?', `Expected Level '?' for unknown level, got: ${cols[lvIdx]}`);
});

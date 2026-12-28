import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {after, before, describe, it} from 'node:test';
import {fileURLToPath} from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const tscJsPath = path.resolve(repoRoot, 'node_modules', 'typescript', 'lib', 'tsc.js');

let tmpOutDir;
let utilMod;
let langMod;
let scriptHostMod;
let securityMod;
let netHelpersMod;
let fetchFriendScoreMod;
let cacheMod;
let songNameHelperMod;

function createMockStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(String(key));
    },
    clear() {
      store.clear();
    },
  };
}

function compileCommonModules(outDir) {
  const tmpConfig = path.join(outDir, 'tsconfig.tmp.json');
  const files = [
    'src/common/util.ts',
    'src/common/lang.ts',
    'src/common/script-host.ts',
    'src/common/security.ts',
    'src/common/net-helpers.ts',
    'src/common/fetch-friend-score.ts',
    'src/common/cache.ts',
    'src/common/song-name-helper.ts',
  ].map((f) => path.join(repoRoot, f));
  fs.writeFileSync(tmpConfig, JSON.stringify({
    extends: path.join(repoRoot, 'tsconfig.json'),
    compilerOptions: {
      outDir,
      rootDir: path.join(repoRoot, 'src'),
      incremental: false,
      noEmit: false,
      sourceMap: false,
      module: 'commonjs',
      target: 'es2016',
    },
    files,
  }));
  execFileSync(process.execPath, [
    tscJsPath,
    '-p', tmpConfig,
  ], { encoding: 'utf8' });
}

before(() => {
  const mockStorage = createMockStorage();
  globalThis.window = {
    location: {
      origin: 'https://vaporlocomotive-dev.github.io',
      protocol: 'https:',
      pathname: '/mai-tools/',
      search: '',
    },
    localStorage: mockStorage,
    opener: null,
  };
  globalThis.location = globalThis.window.location;
  globalThis.document = {
    querySelectorAll: () => [],
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: {language: 'en-US'},
    configurable: true,
  });

  tmpOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-sec-tests-'));
  compileCommonModules(tmpOutDir);

  const require = createRequire(import.meta.url);
  utilMod = require(path.join(tmpOutDir, 'common', 'util.js'));
  langMod = require(path.join(tmpOutDir, 'common', 'lang.js'));
  scriptHostMod = require(path.join(tmpOutDir, 'common', 'script-host.js'));
  securityMod = require(path.join(tmpOutDir, 'common', 'security.js'));
  netHelpersMod = require(path.join(tmpOutDir, 'common', 'net-helpers.js'));
  fetchFriendScoreMod = require(path.join(tmpOutDir, 'common', 'fetch-friend-score.js'));
  cacheMod = require(path.join(tmpOutDir, 'common', 'cache.js'));
  songNameHelperMod = require(path.join(tmpOutDir, 'common', 'song-name-helper.js'));
});

after(() => {
  if (tmpOutDir && fs.existsSync(tmpOutDir)) {
    fs.rmSync(tmpOutDir, {recursive: true, force: true});
  }
});

describe('Origin allowlist and postMessage helpers', () => {
  it('ALLOWED_ORIGINS only contains https://vaporlocomotive-dev.github.io and isAllowedOrigin rejects untrusted origins', () => {
    assert.deepEqual([...utilMod.ALLOWED_ORIGINS], ['https://vaporlocomotive-dev.github.io']);
    assert.equal(utilMod.isAllowedOrigin('https://vaporlocomotive-dev.github.io'), true);
    assert.equal(utilMod.isAllowedOrigin('https://hvboq.github.io'), false);

    for (const badOrigin of [
      'https://cdpn.io',
      'https://myjian.github.io',
      'https://hvboq.github.io',
      'http://localhost:8080',
      'https://vaporlocomotive-dev.github.io.evil.com',
      'http://vaporlocomotive-dev.github.io',
      '',
      '*',
    ]) {
      assert.equal(utilMod.isAllowedOrigin(badOrigin), false, `Expected ${badOrigin} to be rejected`);
    }

    const origNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      assert.equal(utilMod.isAllowedOrigin('http://localhost:8080'), true);
    } finally {
      if (origNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = origNodeEnv;
      }
    }
  });

  it('getPostMessageFunc refuses wildcard, empty origins, and invalid target windows', () => {
    const sent = [];
    const targetWindow = {
      postMessage(data, origin) {
        sent.push({data, origin});
      },
    };

    utilMod.getPostMessageFunc(targetWindow, '*')('ready', 'en-US');
    utilMod.getPostMessageFunc(targetWindow, '')('ready', 'en-US');
    utilMod.getPostMessageFunc(null, 'https://vaporlocomotive-dev.github.io')('ready', 'en-US');
    utilMod.getPostMessageFunc({}, 'https://vaporlocomotive-dev.github.io')('ready', 'en-US');
    assert.equal(sent.length, 0);

    utilMod.getPostMessageFunc(targetWindow, 'https://vaporlocomotive-dev.github.io')('gameVersion', 26);
    assert.deepEqual(sent, [
      {
        data: {action: 'gameVersion', payload: 26},
        origin: 'https://vaporlocomotive-dev.github.io',
      },
    ]);
  });

  it('getTrustedMaimaiNetOrigin only accepts exact HTTPS maimai NET origins', () => {
    assert.equal(
      securityMod.getTrustedMaimaiNetOrigin('https://maimaidx.jp/maimai-mobile/home/'),
      'https://maimaidx.jp',
    );
    assert.equal(
      securityMod.getTrustedMaimaiNetOrigin('https://maimaidx-eng.com/maimai-mobile/friend/'),
      'https://maimaidx-eng.com',
    );

    for (const badReferrer of [
      'https://evil.example/maimai-mobile/',
      'http://maimaidx.jp/maimai-mobile/',
      'not-a-valid-url',
      '',
      null,
      undefined,
    ]) {
      assert.equal(securityMod.getTrustedMaimaiNetOrigin(badReferrer), null);
    }
  });

  it('postMessageToMaimaiOpener targets trusted origin or falls back to MAIMAI_NET_ORIGINS only', () => {
    const sent = [];
    const opener = {
      postMessage(data, origin) {
        sent.push({data, origin});
      },
    };

    securityMod.postMessageToMaimaiOpener(opener, 'https://evil.example', {action: 'ready'});
    assert.deepEqual(
      sent.map((m) => m.origin),
      ['https://maimaidx.jp', 'https://maimaidx-eng.com'],
    );
    assert.equal(sent.some((m) => m.origin === '*' || m.origin === 'https://evil.example'), false);

    sent.length = 0;
    securityMod.postMessageToMaimaiOpener(opener, 'https://maimaidx-eng.com', {action: 'ready'});
    assert.deepEqual(sent, [{data: {action: 'ready'}, origin: 'https://maimaidx-eng.com'}]);
  });

  it('isMessageFromMaimaiOpener requires matching opener, maimai origin, and object with string action', () => {
    const opener = {postMessage() {}};
    const otherWindow = {postMessage() {}};

    assert.equal(
      securityMod.isMessageFromMaimaiOpener(
        {origin: 'https://maimaidx.jp', source: opener, data: {action: 'setPlayerScore', payload: []}},
        opener,
      ),
      true,
    );

    for (const badEvt of [
      {origin: 'https://maimaidx.jp', source: opener, data: null},
      {origin: 'https://maimaidx.jp', source: opener, data: 'ready'},
      {origin: 'https://maimaidx.jp', source: opener, data: ['ready']},
      {origin: 'https://maimaidx.jp', source: opener, data: {action: 123}},
      {origin: 'https://maimaidx.jp', source: otherWindow, data: {action: 'ready'}},
      {origin: 'https://vaporlocomotive-dev.github.io', source: opener, data: {action: 'ready'}},
    ]) {
      assert.equal(securityMod.isMessageFromMaimaiOpener(badEvt, opener), false);
    }
  });

  it('isAllowedIncomingMessage enforces origin allowlist, non-self window source, and valid action object', () => {
    const currentWin = {postMessage() {}};
    const childWin = {postMessage() {}};

    assert.equal(
      securityMod.isAllowedIncomingMessage(
        {origin: 'https://vaporlocomotive-dev.github.io', source: childWin, data: {action: 'ready'}},
        currentWin,
      ),
      true,
    );

    for (const badEvt of [
      {origin: 'https://cdpn.io', source: childWin, data: {action: 'ready'}},
      {origin: 'https://myjian.github.io', source: childWin, data: {action: 'ready'}},
      {origin: 'https://hvboq.github.io', source: childWin, data: {action: 'ready'}},
      {origin: 'http://localhost:8080', source: childWin, data: {action: 'ready'}},
      {origin: 'https://vaporlocomotive-dev.github.io', source: currentWin, data: {action: 'ready'}},
      {origin: 'https://vaporlocomotive-dev.github.io', source: childWin, data: null},
      {origin: 'https://vaporlocomotive-dev.github.io', source: childWin, data: 'ready'},
    ]) {
      assert.equal(securityMod.isAllowedIncomingMessage(badEvt, currentWin), false);
    }
  });
});

describe('Language validation', () => {
  it('isSupportedLanguage accepts known languages and rejects untrusted strings', () => {
    assert.equal(langMod.isSupportedLanguage('en-US'), true);
    assert.equal(langMod.isSupportedLanguage('zh-TW'), true);
    assert.equal(langMod.isSupportedLanguage('ko-KR'), true);

    for (const badLang of ['__proto__', 'toString', 'fr-FR', null, 123]) {
      assert.equal(langMod.isSupportedLanguage(badLang), false);
    }
  });

  it('saveLanguage ignores unsupported language values', () => {
    globalThis.window.localStorage.clear();
    langMod.saveLanguage('fr-FR');
    assert.equal(globalThis.window.localStorage.getItem('MaiToolsLang'), null);

    langMod.saveLanguage('zh-TW');
    assert.equal(globalThis.window.localStorage.getItem('MaiToolsLang'), 'zh-TW');
  });
});

describe('DOM, image, CSS, and filename sanitization', () => {
  it('sanitizeImageDataUrl accepts base64 raster data URLs and rejects SVG/HTML/JS/external URLs', () => {
    assert.equal(
      securityMod.sanitizeImageDataUrl('data:image/png;base64,iVBORw0KGgo='),
      'data:image/png;base64,iVBORw0KGgo=',
    );
    assert.equal(
      securityMod.sanitizeImageDataUrl('data:image/jpeg;base64,/9j/4AAQ'),
      'data:image/jpeg;base64,/9j/4AAQ',
    );
    assert.equal(
      securityMod.sanitizeImageDataUrl('data:image/gif;base64,R0lGODlh'),
      'data:image/gif;base64,R0lGODlh',
    );
    assert.equal(
      securityMod.sanitizeImageDataUrl('data:image/webp;base64,UklGRg=='),
      'data:image/webp;base64,UklGRg==',
    );

    for (const badUrl of [
      'data:image/svg+xml;base64,PHN2Zy8+',
      'data:text/html;base64,PHNjcmlwdD4=',
      'javascript:alert(1)',
      'https://evil.example/a.png',
      'data:image/png;base64,AAAA")};background:url(https://evil.example/',
    ]) {
      assert.equal(securityMod.sanitizeImageDataUrl(badUrl), null);
    }
  });

  it('createSafeImageObjectUrl allows raster Blobs, retypes empty MIME to image/png, and rejects SVG/HTML/non-Blobs', () => {
    const pngBlob = new Blob([new Uint8Array([137, 80, 78, 71])], {type: 'image/png'});
    const pngUrl = securityMod.createSafeImageObjectUrl(pngBlob);
    assert.equal(typeof pngUrl, 'string');
    assert.equal(pngUrl.startsWith('blob:'), true);
    URL.revokeObjectURL(pngUrl);

    const origCreateObjectURL = URL.createObjectURL;
    let capturedBlob = null;
    URL.createObjectURL = (blob) => {
      capturedBlob = blob;
      return origCreateObjectURL(blob);
    };
    try {
      const emptyMimeBlob = new Blob(['rawbytes'], {type: ''});
      const retypedUrl = securityMod.createSafeImageObjectUrl(emptyMimeBlob);
      assert.equal(typeof retypedUrl, 'string');
      assert.equal(capturedBlob.type, 'image/png');
      URL.revokeObjectURL(retypedUrl);
    } finally {
      URL.createObjectURL = origCreateObjectURL;
    }

    assert.equal(securityMod.createSafeImageObjectUrl('not-a-blob'), null);
    assert.equal(
      securityMod.createSafeImageObjectUrl(new Blob(['<svg></svg>'], {type: 'image/svg+xml'})),
      null,
    );
    assert.equal(
      securityMod.createSafeImageObjectUrl(new Blob(['<script></script>'], {type: 'text/html'})),
      null,
    );
  });

  it('sanitizeCssImageUrl allows https URLs, escapes CSS delimiters, and rejects dangerous schemes', () => {
    assert.equal(
      securityMod.sanitizeCssImageUrl('https://maimaidx.jp/img.png'),
      'https://maimaidx.jp/img.png',
    );
    assert.equal(
      securityMod.sanitizeCssImageUrl('https://maimaidx.jp/img"test(1).png'),
      'https://maimaidx.jp/img%22test%281%29.png',
    );

    for (const badUrl of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'https://maimaidx.jp/a.png\nbackground:red',
      'https://maimaidx.jp/a.png\r',
    ]) {
      assert.equal(securityMod.sanitizeCssImageUrl(badUrl), null);
    }
  });

  it('sanitizeFilename strips invalid path characters and traversal sequences', () => {
    assert.equal(
      securityMod.sanitizeFilename('..\\../evil<song>:name?"*|'),
      '-.-evil-song--name----',
    );
    assert.equal(securityMod.sanitizeFilename('...'), 'photo');
    assert.equal(securityMod.sanitizeFilename(''), 'photo');
  });
});

describe('Bookmarklet and script host hardening', () => {
  it('sanitizeBookmarkletScriptUrl and buildBookmarkletHref enforce allowlist and safe URL quoting', () => {
    const trustedScript = securityMod.sanitizeBookmarkletScriptUrl(
      'https://vaporlocomotive-dev.github.io/mai-tools/',
      '/scripts/all-in-one.js',
    );
    assert.equal(trustedScript, 'https://vaporlocomotive-dev.github.io/mai-tools/scripts/all-in-one.js');

    const fallbackScript = securityMod.sanitizeBookmarkletScriptUrl(
      'https://evil.example/payload";alert(1);//',
      '/scripts/all-in-one.js',
    );
    assert.equal(fallbackScript, 'https://vaporlocomotive-dev.github.io/mai-tools/scripts/all-in-one.js');

    const href = securityMod.buildBookmarkletHref(trustedScript);
    assert.equal(href.startsWith('javascript:'), true);
    assert.equal(href.includes('["https://maimaidx.jp","https://maimaidx-eng.com"]'), true);
    assert.equal(href.includes('https://vaporlocomotive-dev.github.io/mai-tools/scripts/all-in-one.js?t='), true);
    assert.equal(href.includes('myjian.github.io'), false);
  });

  it('getScriptHost ignores untrusted or extension script sources and accepts allowlisted scripts', () => {
    const origDocument = globalThis.document;
    try {
      globalThis.document = {
        querySelectorAll: () => [
          {src: 'https://evil.example/scripts/all-in-one.js'},
          {src: 'chrome-extension://abc/all-in-one.js'},
        ],
      };
      assert.equal(
        scriptHostMod.getScriptHost('all-in-one'),
        'https://vaporlocomotive-dev.github.io/mai-tools',
      );

      globalThis.document = {
        querySelectorAll: () => [
          {src: 'https://vaporlocomotive-dev.github.io/mai-tools/scripts/all-in-one.js?t=123'},
        ],
      };
      assert.equal(
        scriptHostMod.getScriptHost('all-in-one'),
        'https://vaporlocomotive-dev.github.io/mai-tools',
      );
    } finally {
      globalThis.document = origDocument;
    }
  });

  it('getMaiToolsBaseUrl falls back on file:, null, or maimai NET origins', () => {
    const origLocation = globalThis.window.location;
    try {
      globalThis.window.location = {origin: 'null', protocol: 'file:', pathname: '/index.html'};
      assert.equal(scriptHostMod.getMaiToolsBaseUrl(), 'https://vaporlocomotive-dev.github.io/mai-tools');

      globalThis.window.location = {
        origin: 'https://maimaidx.jp',
        protocol: 'https:',
        pathname: '/maimai-mobile/',
      };
      assert.equal(scriptHostMod.getMaiToolsBaseUrl(), 'https://vaporlocomotive-dev.github.io/mai-tools');

      globalThis.window.location = {
        origin: 'https://vaporlocomotive-dev.github.io',
        protocol: 'https:',
        pathname: '/mai-tools/rating-calculator/',
      };
      assert.equal(scriptHostMod.getMaiToolsBaseUrl(), 'https://vaporlocomotive-dev.github.io/mai-tools');
    } finally {
      globalThis.window.location = origLocation;
    }
  });
});

describe('Network, cache, prototype safety, and payload sanitization', () => {
  it('fetchPage rejects non-relative or protocol-relative URLs', async () => {
    await assert.rejects(
      () => netHelpersMod.fetchPage('https://evil.example/maimai-mobile/'),
      /relative same-origin paths/,
    );
    await assert.rejects(
      () => netHelpersMod.fetchPage('//evil.example/maimai-mobile/'),
      /relative same-origin paths/,
    );
  });

  it('fetchFriendScores URL-encodes friendIdx', async () => {
    const origFetch = globalThis.fetch;
    const origDOMParser = globalThis.DOMParser;
    const fetchedUrls = [];
    globalThis.fetch = async (url) => {
      fetchedUrls.push(url);
      return {text: async () => '<html></html>'};
    };
    globalThis.DOMParser = class {
      parseFromString() {
        return {querySelectorAll: () => []};
      }
    };
    try {
      await fetchFriendScoreMod.fetchFriendScores('abc&scoreType=1#x', 3, {});
      assert.equal(fetchedUrls.length, 1);
      assert.equal(
        fetchedUrls[0].endsWith('&idx=abc%26scoreType%3D1%23x'),
        true,
        `Unexpected fetched URL: ${fetchedUrls[0]}`,
      );
    } finally {
      globalThis.fetch = origFetch;
      globalThis.DOMParser = origDOMParser;
    }
  });

  it('cached recovers from malformed JSON and removes corrupt entry', async () => {
    globalThis.window.localStorage.clear();
    globalThis.window.localStorage.setItem('brokenKey', '{not-valid-json');
    let missCalls = 0;
    const result = await cacheMod.cached(
      'brokenKey',
      10000,
      async () => 'expired',
      async () => {
        missCalls += 1;
        return 'fresh';
      },
    );
    assert.equal(result, 'fresh');
    assert.equal(missCalls, 1);
    const stored = JSON.parse(globalThis.window.localStorage.getItem('brokenKey'));
    assert.equal(stored.value, 'fresh');
  });

  it('getCachedSongGenre is immune to Object.prototype key collisions', () => {
    assert.equal(songNameHelperMod.getCachedSongGenre('toString'), undefined);
    assert.equal(songNameHelperMod.getCachedSongGenre('constructor'), undefined);
    assert.equal(songNameHelperMod.getCachedSongGenre('__proto__'), undefined);
  });

  it('sanitizeChartRecords, sanitizeFullChartRecords, and sanitizeBasicSongProps validate payloads', () => {
    assert.equal(securityMod.sanitizeChartRecords({not: 'array'}), null);
    assert.equal(securityMod.sanitizeFullChartRecords('bad'), null);
    assert.equal(securityMod.sanitizeBasicSongProps(42), null);

    const validChart = {
      songName: 'Test Song',
      genre: 'maimai',
      difficulty: 3,
      level: 13.5,
      chartType: 1,
      achievement: 100.5,
      fcap: 'AP',
    };
    const charts = securityMod.sanitizeChartRecords([
      validChart,
      {songName: 123, achievement: 100, difficulty: 3, chartType: 1},
      {songName: 'Bad Achv', achievement: 105, difficulty: 3, chartType: 1},
      {songName: 'Bad Diff', achievement: 100, difficulty: 99, chartType: 1},
    ]);
    assert.equal(charts.length, 1);
    assert.equal(charts[0].songName, 'Test Song');

    const fullCharts = securityMod.sanitizeFullChartRecords([
      {
        ...validChart,
        version: 26,
        sync: 'FSD+',
        dxscore: {max: 1000, player: 950, ratio: 0.95, star: 4},
      },
      null,
    ]);
    assert.equal(fullCharts.length, 1);
    assert.equal(fullCharts[0].sync, 'FSD+');
    assert.deepEqual(fullCharts[0].dxscore, {max: 1000, player: 950, ratio: 0.95, star: 4});

    const songs = securityMod.sanitizeBasicSongProps([
      {name: 'Link', dx: 0, genre: 'niconico'},
      {name: 'InvalidChartType', dx: 9},
    ]);
    assert.equal(songs.length, 1);
    assert.equal(songs[0].name, 'Link');
  });
});

describe('Static source and bundle security invariants', () => {
  it('public/chart-info/index.html does not embed upstream myjian.github.io/mai-tools URL', () => {
    const html = fs.readFileSync(path.join(repoRoot, 'public', 'chart-info', 'index.html'), 'utf8');
    assert.equal(html.includes('myjian.github.io/mai-tools'), false);
  });

  it('src/scripts/*.ts does not use innerHTML', () => {
    const scriptsDir = path.join(repoRoot, 'src', 'scripts');
    for (const file of fs.readdirSync(scriptsDir)) {
      if (file.endsWith('.ts')) {
        const content = fs.readFileSync(path.join(scriptsDir, file), 'utf8');
        assert.equal(content.includes('.innerHTML'), false, `${file} still uses .innerHTML`);
      }
    }
  });

  it('production bundle (when present) only embeds fork hosted origin and no untrusted origins', () => {
    const bundlePath = path.join(repoRoot, 'build', 'scripts', 'all-in-one.js');
    if (!fs.existsSync(bundlePath)) {
      return;
    }
    const bundle = fs.readFileSync(bundlePath, 'utf8');
    assert.equal(bundle.includes('https://vaporlocomotive-dev.github.io/mai-tools'), true);
    for (const forbidden of ['cdpn.io', 'localhost:8080', 'myjian.github.io/mai-tools', 'https://myjian.github.io', 'hvboq.github.io']) {
      assert.equal(bundle.includes(forbidden), false, `Bundle still contains forbidden string: ${forbidden}`);
    }
  });
});

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildTestZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const crc = crc32(dataBuf);
    const versionMadeBy = entry.versionMadeBy ?? 0x031e;
    const externalAttributes = entry.externalAttributes ?? ((0o100644 << 16) >>> 0);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, dataBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(versionMadeBy, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(externalAttributes, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + dataBuf.length;
  }

  const centralDirSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function createFixtureDist(baseDir, {
  bundleText = 'const BASE = "https://vaporlocomotive-dev.github.io/mai-tools";\n',
  metaText = '// ==UserScript==\n// @version 0.26.1.1\n// ==/UserScript==\n',
  userText = '// ==UserScript==\n// @version 0.26.1.1\n// ==/UserScript==\nconst u = "https://vaporlocomotive-dev.github.io/mai-tools/scripts/all-in-one.js";\n',
  extraZipEntries = [],
} = {}) {
  const targets = [
    {name: 'chrome', extraFiles: {}},
    {name: 'firefox', extraFiles: {}},
    {name: 'samsung-internet', extraFiles: {'README.md': '# Samsung Internet\n'}},
  ];
  for (const target of targets) {
    const dir = path.join(baseDir, 'extensions', target.name);
    fs.mkdirSync(dir, {recursive: true});
    const manifest = JSON.stringify({
      manifest_version: 3,
      name: 'mai-tools',
      version: '0.26.1.1',
      icons: {
        16: 'icons/icon-16.png',
        32: 'icons/icon-32.png',
        48: 'icons/icon-48.png',
        128: 'icons/icon-128.png',
      },
    });
    const contentScript = `const url = chrome.runtime.getURL("all-in-one.js");\n`;
    const files = {
      'all-in-one.js': bundleText,
      'content-script.js': contentScript,
      'manifest.json': manifest,
      'icons/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n',
      'icons/icon-16.png': Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      'icons/icon-32.png': Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      'icons/icon-48.png': Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      'icons/icon-128.png': Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      ...target.extraFiles,
    };
    const zipEntries = [];
    for (const [name, content] of Object.entries(files)) {
      const destPath = path.join(dir, name);
      fs.mkdirSync(path.dirname(destPath), {recursive: true});
      fs.writeFileSync(destPath, content);
      zipEntries.push({name, data: content});
    }
    if (target.name === 'chrome' && extraZipEntries.length > 0) {
      zipEntries.push(...extraZipEntries);
    }
    fs.writeFileSync(path.join(baseDir, `mai-tools-${target.name}-extension.zip`), buildTestZip(zipEntries));
  }
  fs.writeFileSync(path.join(baseDir, 'install-mai-tools.meta.js'), metaText);
  fs.writeFileSync(path.join(baseDir, 'install-mai-tools.user.js'), userText);
}

function runValidateDist(distDir) {
  return spawnSync(process.execPath, [path.join(repoRoot, 'scripts', 'validate-distribution.mjs')], {
    cwd: repoRoot,
    env: {
      ...process.env,
      MAI_TOOLS_ROOT_DIR: distDir,
      MAI_TOOLS_BUILD_DIR: '',
      MAI_TOOLS_BUNDLE_FILE: '',
      MAI_TOOLS_HOSTED_BASE_URL: 'https://vaporlocomotive-dev.github.io/mai-tools',
      MAI_TOOLS_FORBIDDEN_BASE_URLS: '',
    },
    encoding: 'utf8',
  });
}

describe('Distribution workflow and script supply-chain hardening', () => {
  it('update-distribution.yml eliminates upstream sync, separates privileges, and pins all actions to SHAs', () => {
    const workflow = fs.readFileSync(
      path.join(repoRoot, '.github', 'workflows', 'update-distribution.yml'),
      'utf8',
    );
    assert.equal(/\bschedule\s*:/.test(workflow), false, 'schedule trigger must be removed');
    assert.equal(/\bcron\s*:/.test(workflow), false, 'cron trigger must be removed');
    assert.equal(workflow.includes('myjian/mai-tools'), false, 'must not reference upstream myjian/mai-tools');
    assert.equal(workflow.includes('upstream-source'), false, 'must not check out upstream-source');
    assert.equal(workflow.includes('prepare-upstream-source'), false, 'must not call prepare-upstream-source.mjs');
    assert.match(workflow, /^permissions:\s*\{\}/m);
    assert.match(workflow, /MAI_TOOLS_ALLOWED_ORIGIN:\s*https:\/\/vaporlocomotive-dev\.github\.io/);
    assert.match(workflow, /MAI_TOOLS_HOSTED_BASE_URL:\s*https:\/\/vaporlocomotive-dev\.github\.io\/mai-tools/);

    const usesMatches = [...workflow.matchAll(/^\s*uses:\s*(\S+)/gm)].map((m) => m[1]);
    assert.equal(usesMatches.length >= 5, true, 'expected checkout, setup-node, upload-artifact, checkout, download-artifact');
    for (const ref of usesMatches) {
      assert.match(ref, /^[^@]+@[0-9a-f]{40}$/, `Action ref must be pinned to 40-char SHA: ${ref}`);
    }

    const checkoutBlocks = workflow.split(/uses:\s*actions\/checkout@/).slice(1);
    assert.equal(checkoutBlocks.length, 2, 'expected two checkout steps (build and commit)');
    for (const block of checkoutBlocks) {
      const stepSection = block.split(/^\s*-\s+name:/m)[0];
      assert.match(stepSection, /persist-credentials:\s*false/);
    }

    const runLines = workflow.split(/\r?\n/);
    let inRun = false;
    let runIndent = 0;
    for (const line of runLines) {
      const runMatch = line.match(/^(\s*)run:\s*(.*)$/);
      if (runMatch) {
        assert.equal(runMatch[2].includes('${{'), false, `Direct interpolation in run: ${line}`);
        if (runMatch[2].startsWith('|') || runMatch[2].startsWith('>')) {
          inRun = true;
          runIndent = runMatch[1].length;
        } else {
          inRun = false;
        }
        continue;
      }
      if (inRun) {
        if (line.trim() === '') {
          continue;
        }
        const indent = line.match(/^(\s*)/)[1].length;
        if (indent <= runIndent) {
          inRun = false;
        } else {
          assert.equal(line.includes('${{'), false, `Direct interpolation in run block: ${line}`);
        }
      }
    }

    const commitIdx = workflow.indexOf('\n  commit:');
    assert.equal(commitIdx > 0, true, 'commit job must exist');
    const buildJob = workflow.slice(0, commitIdx);
    const commitJob = workflow.slice(commitIdx);
    assert.match(buildJob, /contents:\s*read/);
    assert.equal(/contents:\s*write/.test(buildJob), false, 'build job must not hold contents: write');
    assert.match(commitJob, /needs:\s*build/);
    assert.match(commitJob, /if:\s*github\.ref\s*==\s*'refs\/heads\/gh-pages'/);
    assert.match(commitJob, /contents:\s*write/);
    assert.equal(/\bnpm\s+/.test(commitJob), false, 'commit job must not run npm');
    assert.equal(commitJob.includes('generate-distribution.sh'), false, 'commit job must not run build scripts');
    assert.match(commitJob, /find\s+"\$STAGE_DIR"\s+-type\s+l/);
    assert.match(commitJob, /GIT_CONFIG_KEY_0="http\.https:\/\/github\.com\/\.extraheader"/);
  });

  it('generate-distribution.sh rejects globbing in version validation, uses cd || exit 1, and checks symlinks', () => {
    const script = fs.readFileSync(
      path.join(repoRoot, 'scripts', 'generate-distribution.sh'),
      'utf8',
    );
    assert.match(script, /set -f/);
    assert.match(script, /cd -- "\$stage_dir" \|\| exit 1/);
    assert.match(script, /trap cleanup EXIT/);
    assert.match(script, /mktemp -d/);
    assert.match(script, /ensure_not_symlink/);
  });

  it('generate-distribution.sh avoids Info-ZIP -- before archive name and packages valid zips end-to-end', (t) => {
    const scriptPath = path.join(repoRoot, 'scripts', 'generate-distribution.sh');
    const script = fs.readFileSync(scriptPath, 'utf8');
    const packerScript = fs.readFileSync(
      path.join(repoRoot, 'scripts', 'pack-extension.mjs'),
      'utf8',
    );

    assert.equal(
      /^\s*zip\b[^\n]*\s--\s/m.test(script),
      false,
      'Info-ZIP rejects -- before the archive filename',
    );
    assert.match(script, /node "\$ROOT_DIR\/scripts\/pack-extension\.mjs" \. "\$tmp_zip"/);
    assert.match(script, /TMP_DIR=\$\(CDPATH= cd -- "\$TMP_DIR" && pwd\) \|\| exit 1/);
    assert.match(script, /case "\$tmp_zip" in\r?\n\s*\/\*\) ;;/);
    assert.match(packerScript, /if \(files\.length === 0\)/);

    if (process.platform === 'win32') {
      t.diagnostic('Skipping live sh packaging test on win32');
      return;
    }

    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-gen-dist-'));
    try {
      const scriptsDir = path.join(workDir, 'scripts');
      const buildScriptsDir = path.join(workDir, 'build', 'scripts');
      const samsungDir = path.join(workDir, 'extensions', 'samsung-internet');
      const dashTmpDir = path.join(workDir, '-tmp-dash');
      fs.mkdirSync(scriptsDir, {recursive: true});
      fs.mkdirSync(buildScriptsDir, {recursive: true});
      fs.mkdirSync(samsungDir, {recursive: true});
      fs.mkdirSync(dashTmpDir, {recursive: true});

      const copiedScript = path.join(scriptsDir, 'generate-distribution.sh');
      fs.writeFileSync(copiedScript, script.replace(/\r\n/g, '\n'), {mode: 0o755});
      fs.copyFileSync(
        path.join(repoRoot, 'scripts', 'generate-icons.mjs'),
        path.join(scriptsDir, 'generate-icons.mjs'),
      );
      fs.copyFileSync(
        path.join(repoRoot, 'scripts', 'pack-extension.mjs'),
        path.join(scriptsDir, 'pack-extension.mjs'),
      );
      fs.copyFileSync(
        path.join(repoRoot, 'extensions', 'samsung-internet', 'README.md'),
        path.join(samsungDir, 'README.md'),
      );
      fs.writeFileSync(
        path.join(buildScriptsDir, 'all-in-one.js'),
        'console.log("https://vaporlocomotive-dev.github.io/mai-tools");\n',
      );

      const genRes = spawnSync('sh', [copiedScript], {
        cwd: workDir,
        env: {
          ...process.env,
          TMPDIR: '-tmp-dash',
          MAI_TOOLS_VERSION: '0.26.354.636',
          MAI_TOOLS_SOURCE_DIR: workDir,
          MAI_TOOLS_BUILD_DIR: path.join(workDir, 'build'),
          MAI_TOOLS_HOSTED_BASE_URL: 'https://vaporlocomotive-dev.github.io/mai-tools',
        },
        encoding: 'utf8',
      });
      assert.equal(genRes.status, 0, genRes.stderr || genRes.stdout);

      const valRes = spawnSync(
        process.execPath,
        [path.join(repoRoot, 'scripts', 'validate-distribution.mjs')],
        {
          cwd: workDir,
          env: {
            ...process.env,
            MAI_TOOLS_ROOT_DIR: workDir,
            MAI_TOOLS_BUILD_DIR: path.join(workDir, 'build'),
            MAI_TOOLS_BUNDLE_FILE: '',
            MAI_TOOLS_HOSTED_BASE_URL: 'https://vaporlocomotive-dev.github.io/mai-tools',
            MAI_TOOLS_FORBIDDEN_BASE_URLS: '',
          },
          encoding: 'utf8',
        },
      );
      assert.equal(valRes.status, 0, valRes.stderr || valRes.stdout);
      assert.deepEqual(fs.readdirSync(dashTmpDir), [], 'Expected temp packaging directory to be cleaned up');
    } finally {
      fs.rmSync(workDir, {recursive: true, force: true});
    }
  });

  it('validate-distribution.mjs accepts clean fixtures and rejects forbidden origins, bad userscript URLs, and unsafe zips', (t) => {
    const cleanDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-dist-clean-'));
    try {
      createFixtureDist(cleanDir);
      const okRes = runValidateDist(cleanDir);
      assert.equal(okRes.status, 0, okRes.stderr || okRes.stdout);
    } finally {
      fs.rmSync(cleanDir, {recursive: true, force: true});
    }

    for (const forbidden of ['cdpn.io', 'myjian.github.io', 'hvboq.github.io', 'http://localhost:8080']) {
      const bundleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-dist-bundle-'));
      try {
        createFixtureDist(bundleDir, {
          bundleText: `const BASE = "https://vaporlocomotive-dev.github.io/mai-tools"; const BAD = "${forbidden}";\n`,
        });
        const res = runValidateDist(bundleDir);
        assert.notEqual(res.status, 0, `Expected failure for bundle containing ${forbidden}`);
        assert.match(res.stderr, new RegExp(forbidden.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      } finally {
        fs.rmSync(bundleDir, {recursive: true, force: true});
      }

      const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-dist-user-'));
      try {
        createFixtureDist(userDir, {
          userText: `// ==UserScript==\n// @version 0.26.1.1\n// @namespace ${forbidden}\n// ==/UserScript==\nconst u = "https://vaporlocomotive-dev.github.io/mai-tools/scripts/all-in-one.js";\n`,
        });
        const res = runValidateDist(userDir);
        assert.notEqual(res.status, 0, `Expected failure for userscript containing ${forbidden}`);
      } finally {
        fs.rmSync(userDir, {recursive: true, force: true});
      }

      const metaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-dist-meta-'));
      try {
        createFixtureDist(metaDir, {
          metaText: `// ==UserScript==\n// @version 0.26.1.1\n// @namespace ${forbidden}\n// ==/UserScript==\n`,
        });
        const res = runValidateDist(metaDir);
        assert.notEqual(res.status, 0, `Expected failure for meta userscript containing ${forbidden}`);
      } finally {
        fs.rmSync(metaDir, {recursive: true, force: true});
      }
    }

    const badUserUrlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-dist-userurl-'));
    try {
      createFixtureDist(badUserUrlDir, {
        userText: '// ==UserScript==\n// @version 0.26.1.1\n// ==/UserScript==\nconst u = "https://evil.example/all-in-one.js";\n',
      });
      const res = runValidateDist(badUserUrlDir);
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /install-mai-tools\.user\.js does not reference/);
    } finally {
      fs.rmSync(badUserUrlDir, {recursive: true, force: true});
    }

    const traversalZipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-dist-zip-'));
    try {
      createFixtureDist(traversalZipDir, {
        extraZipEntries: [{name: '../evil.js', data: 'alert(1)'}],
      });
      const res = runValidateDist(traversalZipDir);
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /unsafe zip entry path/);
    } finally {
      fs.rmSync(traversalZipDir, {recursive: true, force: true});
    }

    const unexpectedZipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-dist-zipextra-'));
    try {
      createFixtureDist(unexpectedZipDir, {
        extraZipEntries: [{name: 'unexpected.js', data: 'alert(1)'}],
      });
      const res = runValidateDist(unexpectedZipDir);
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /unexpected file/);
    } finally {
      fs.rmSync(unexpectedZipDir, {recursive: true, force: true});
    }

    const symlinkZipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-dist-zipsym-'));
    try {
      createFixtureDist(symlinkZipDir, {
        extraZipEntries: [{
          name: 'evil-link.js',
          data: '/etc/passwd',
          versionMadeBy: 0x031e,
          externalAttributes: (0o120777 << 16) >>> 0,
        }],
      });
      const res = runValidateDist(symlinkZipDir);
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /forbidden symlink entry/);
    } finally {
      fs.rmSync(symlinkZipDir, {recursive: true, force: true});
    }

    const symlinkFileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-dist-sym-'));
    try {
      createFixtureDist(symlinkFileDir);
      const targetMeta = path.join(symlinkFileDir, 'real-meta.js');
      const metaPath = path.join(symlinkFileDir, 'install-mai-tools.meta.js');
      fs.renameSync(metaPath, targetMeta);
      let symlinkCreated = false;
      try {
        fs.symlinkSync(targetMeta, metaPath);
        symlinkCreated = true;
      } catch (err) {
        if (err && (err.code === 'EPERM' || err.code === 'EACCES')) {
          t.diagnostic(`Skipping filesystem symlink test on this platform: ${err.code}`);
        } else {
          throw err;
        }
      }
      if (symlinkCreated) {
        const res = runValidateDist(symlinkFileDir);
        assert.notEqual(res.status, 0);
        assert.match(res.stderr, /must not be a symlink/);
      }
    } finally {
      fs.rmSync(symlinkFileDir, {recursive: true, force: true});
    }
  });

  it('update-distribution.yml and generate-distribution.sh guard ancestor and assets/icons symlinks', () => {
    const workflow = fs.readFileSync(
      path.join(repoRoot, '.github', 'workflows', 'update-distribution.yml'),
      'utf8',
    );
    assert.match(workflow, /while \[ "\$ancestor" != "\." \] && \[ "\$ancestor" != "\/" \]/);
    assert.match(workflow, /Destination ancestor directory missing or symlink/);

    const script = fs.readFileSync(
      path.join(repoRoot, 'scripts', 'generate-distribution.sh'),
      'utf8',
    );
    assert.match(script, /ensure_not_symlink "\$ROOT_DIR\/extensions"/);
    assert.match(script, /find "\$ROOT_DIR\/assets\/icons" -type l/);
  });

  it('generate-icons.mjs refuses symlink directories and files', (t) => {
    const scriptSrc = path.join(repoRoot, 'scripts', 'generate-icons.mjs');
    const dirSymWork = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-icons-dirsym-'));
    try {
      const scriptsDir = path.join(dirSymWork, 'scripts');
      const outsideDir = path.join(dirSymWork, 'outside');
      const assetsDir = path.join(dirSymWork, 'assets');
      fs.mkdirSync(scriptsDir, {recursive: true});
      fs.mkdirSync(outsideDir, {recursive: true});
      fs.mkdirSync(assetsDir, {recursive: true});
      fs.copyFileSync(scriptSrc, path.join(scriptsDir, 'generate-icons.mjs'));
      const symType = process.platform === 'win32' ? 'junction' : 'dir';
      fs.symlinkSync(outsideDir, path.join(assetsDir, 'icons'), symType);

      const res = spawnSync(process.execPath, [path.join(scriptsDir, 'generate-icons.mjs')], {
        cwd: dirSymWork,
        encoding: 'utf8',
      });
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /Refusing to follow symlink directory/);
      assert.deepEqual(fs.readdirSync(outsideDir), []);
    } finally {
      fs.rmSync(dirSymWork, {recursive: true, force: true});
    }

    const fileSymWork = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-icons-filesym-'));
    try {
      const scriptsDir = path.join(fileSymWork, 'scripts');
      const iconsDir = path.join(fileSymWork, 'assets', 'icons');
      const victimPath = path.join(fileSymWork, 'victim.txt');
      fs.mkdirSync(scriptsDir, {recursive: true});
      fs.mkdirSync(iconsDir, {recursive: true});
      fs.writeFileSync(victimPath, 'KEEP_ME');
      fs.copyFileSync(scriptSrc, path.join(scriptsDir, 'generate-icons.mjs'));
      let linked = false;
      try {
        fs.symlinkSync(victimPath, path.join(iconsDir, 'icon.svg'));
        linked = true;
      } catch (err) {
        if (err && (err.code === 'EPERM' || err.code === 'EACCES')) {
          t.diagnostic(`Skipping icon file symlink test on this platform: ${err.code}`);
        } else {
          throw err;
        }
      }
      if (linked) {
        const res = spawnSync(process.execPath, [path.join(scriptsDir, 'generate-icons.mjs')], {
          cwd: fileSymWork,
          encoding: 'utf8',
        });
        assert.notEqual(res.status, 0);
        assert.match(res.stderr, /Refusing to overwrite symlink/);
        assert.equal(fs.readFileSync(victimPath, 'utf8'), 'KEEP_ME');
      }
    } finally {
      fs.rmSync(fileSymWork, {recursive: true, force: true});
    }
  });

  it('pack-extension.mjs rejects symlinks and unsafe entry names and produces deterministic zips', (t) => {
    const packerPath = path.join(repoRoot, 'scripts', 'pack-extension.mjs');
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-pack-'));
    try {
      const srcDir = path.join(workDir, 'src');
      const subDir = path.join(srcDir, 'icons');
      fs.mkdirSync(subDir, {recursive: true});
      fs.writeFileSync(path.join(srcDir, 'manifest.json'), '{"name":"test"}\n');
      fs.writeFileSync(path.join(subDir, 'icon.svg'), '<svg></svg>\n');
      const zipA = path.join(workDir, 'a.zip');
      const zipB = path.join(workDir, 'b.zip');
      const resA = spawnSync(process.execPath, [packerPath, srcDir, zipA], {encoding: 'utf8'});
      const resB = spawnSync(process.execPath, [packerPath, srcDir, zipB], {encoding: 'utf8'});
      assert.equal(resA.status, 0, resA.stderr || resA.stdout);
      assert.equal(resB.status, 0, resB.stderr || resB.stdout);
      assert.deepEqual(fs.readFileSync(zipA), fs.readFileSync(zipB));

      // Symlinked sourceDir
      const linkSrcDir = path.join(workDir, 'src-link');
      const symType = process.platform === 'win32' ? 'junction' : 'dir';
      fs.symlinkSync(srcDir, linkSrcDir, symType);
      const linkDirRes = spawnSync(process.execPath, [packerPath, linkSrcDir, path.join(workDir, 'c.zip')], {
        encoding: 'utf8',
      });
      assert.notEqual(linkDirRes.status, 0);
      assert.match(linkDirRes.stderr, /Refusing to follow symlink directory/);

      // Symlink inside sourceDir
      const insideDirLink = path.join(srcDir, 'ext-link');
      const outsideDir = path.join(workDir, 'outside');
      fs.mkdirSync(outsideDir, {recursive: true});
      fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'nope');
      fs.symlinkSync(outsideDir, insideDirLink, symType);
      const insideRes = spawnSync(process.execPath, [packerPath, srcDir, path.join(workDir, 'd.zip')], {
        encoding: 'utf8',
      });
      assert.notEqual(insideRes.status, 0);
      assert.match(insideRes.stderr, /Refusing to pack symlink/);
      fs.unlinkSync(insideDirLink);

      // Symlinked outputZip
      const victimZip = path.join(workDir, 'victim.txt');
      fs.writeFileSync(victimZip, 'KEEP_ZIP');
      const linkZip = path.join(workDir, 'link.zip');
      let zipLinked = false;
      try {
        fs.symlinkSync(victimZip, linkZip);
        zipLinked = true;
      } catch (err) {
        if (err && (err.code === 'EPERM' || err.code === 'EACCES')) {
          t.diagnostic(`Skipping outputZip symlink test on this platform: ${err.code}`);
        } else {
          throw err;
        }
      }
      if (zipLinked) {
        const outRes = spawnSync(process.execPath, [packerPath, srcDir, linkZip], {encoding: 'utf8'});
        assert.notEqual(outRes.status, 0);
        assert.match(outRes.stderr, /Refusing to overwrite symlink/);
        assert.equal(fs.readFileSync(victimZip, 'utf8'), 'KEEP_ZIP');
      }

      // Backslash traversal filename (POSIX only)
      if (process.platform !== 'win32') {
        const badSrc = path.join(workDir, 'bad-src');
        fs.mkdirSync(badSrc, {recursive: true});
        fs.writeFileSync(path.join(badSrc, '..\\evil.js'), 'alert(1)');
        const badRes = spawnSync(process.execPath, [packerPath, badSrc, path.join(workDir, 'bad.zip')], {
          encoding: 'utf8',
        });
        assert.notEqual(badRes.status, 0);
        assert.match(badRes.stderr, /Refusing to pack unsafe entry name/);
      }
    } finally {
      fs.rmSync(workDir, {recursive: true, force: true});
    }
  });
});

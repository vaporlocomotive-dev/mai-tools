import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const rootDir = process.env.MAI_TOOLS_ROOT_DIR
  ? path.resolve(process.env.MAI_TOOLS_ROOT_DIR)
  : process.cwd();
const buildDir = process.env.MAI_TOOLS_BUILD_DIR
  ? path.resolve(process.env.MAI_TOOLS_BUILD_DIR)
  : path.join(rootDir, 'build');
const referenceBundle = process.env.MAI_TOOLS_BUNDLE_FILE
  ? path.resolve(process.env.MAI_TOOLS_BUNDLE_FILE)
  : process.env.MAI_TOOLS_BUILD_DIR
    ? path.join(buildDir, 'scripts', 'all-in-one.js')
    : filePath('extensions/chrome/all-in-one.js');
const expectedBaseUrl = (
  process.env.MAI_TOOLS_HOSTED_BASE_URL || 'https://vaporlocomotive-dev.github.io/mai-tools'
).replace(/\/+$/, '');
const defaultForbiddenOrigins = [
  'cdpn.io',
  'myjian.github.io',
  'hvboq.github.io',
  'http://localhost:8080',
];
const extraForbiddenOrigins = (process.env.MAI_TOOLS_FORBIDDEN_BASE_URLS || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const forbiddenOrigins = [...new Set([...defaultForbiddenOrigins, ...extraForbiddenOrigins])];

const iconFiles = [
  'icons/icon.svg',
  'icons/icon-16.png',
  'icons/icon-32.png',
  'icons/icon-48.png',
  'icons/icon-128.png',
];

const extensionTargets = [
  {
    name: 'chrome',
    dir: 'extensions/chrome',
    zip: 'mai-tools-chrome-extension.zip',
    files: ['all-in-one.js', 'content-script.js', 'manifest.json', ...iconFiles],
  },
  {
    name: 'firefox',
    dir: 'extensions/firefox',
    zip: 'mai-tools-firefox-extension.zip',
    files: ['all-in-one.js', 'content-script.js', 'manifest.json', ...iconFiles],
  },
  {
    name: 'samsung-internet',
    dir: 'extensions/samsung-internet',
    zip: 'mai-tools-samsung-internet-extension.zip',
    files: ['all-in-one.js', 'content-script.js', 'manifest.json', 'README.md', ...iconFiles],
  },
];

const failures = [];

function fail(message) {
  failures.push(message);
}

function check(condition, message) {
  if (!condition) {
    fail(message);
  }
}

function filePath(relativePath) {
  return path.join(rootDir, relativePath);
}

function isRegularFile(absPath, label) {
  let stat;
  try {
    stat = fs.lstatSync(absPath);
  } catch {
    fail(`Missing ${label}`);
    return false;
  }

  if (stat.isSymbolicLink()) {
    fail(`${label} must not be a symlink`);
    return false;
  }
  if (!stat.isFile()) {
    fail(`${label} must be a regular file`);
    return false;
  }
  return true;
}

function checkNoSymlinksInDir(absDir, label) {
  let stat;
  try {
    stat = fs.lstatSync(absDir);
  } catch {
    fail(`Missing directory ${label}`);
    return false;
  }
  if (stat.isSymbolicLink()) {
    fail(`${label} must not be a symlink`);
    return false;
  }
  if (!stat.isDirectory()) {
    fail(`${label} must be a directory`);
    return false;
  }

  const stack = [absDir];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current)) {
      const fullPath = path.join(current, entry);
      const rel = path.relative(rootDir, fullPath).replace(/\\/g, '/');
      const entryStat = fs.lstatSync(fullPath);
      if (entryStat.isSymbolicLink()) {
        fail(`${rel} must not be a symlink`);
      } else if (entryStat.isDirectory()) {
        stack.push(fullPath);
      } else if (!entryStat.isFile()) {
        fail(`${rel} must be a regular file`);
      }
    }
  }
  return true;
}

function readText(relativePath) {
  return fs.readFileSync(filePath(relativePath), 'utf8');
}

function sha256(relativePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath(relativePath))).digest('hex');
}

function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function normalizeZipEntry(entry) {
  return entry.replace(/\\/g, '/').replace(/^\.\//, '');
}

function checkNoForbiddenOrigins(text, label) {
  for (const forbidden of forbiddenOrigins) {
    if (!expectedBaseUrl.includes(forbidden)) {
      check(!text.includes(forbidden), `${label} still references forbidden origin ${forbidden}`);
    }
  }
}

function isUnsafeZipEntryName(name) {
  if (!name || name.startsWith('/') || /^[A-Za-z]:/.test(name)) {
    return true;
  }
  return name.split('/').includes('..');
}

function readZipEntries(relativePath) {
  const zipPath = filePath(relativePath);
  const zip = fs.readFileSync(zipPath);
  const minEocdSize = 22;
  const maxCommentSize = 0xffff;
  const searchStart = Math.max(0, zip.length - minEocdSize - maxCommentSize);
  let eocdOffset = -1;

  for (let offset = zip.length - minEocdSize; offset >= searchStart; offset -= 1) {
    if (zip.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }

  check(eocdOffset >= 0, `${relativePath} is not a readable zip file`);
  if (eocdOffset < 0) {
    return new Map();
  }

  const entryCount = zip.readUInt16LE(eocdOffset + 10);
  const centralDirectoryOffset = zip.readUInt32LE(eocdOffset + 16);
  const entries = new Map();
  let offset = centralDirectoryOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > zip.length || zip.readUInt32LE(offset) !== 0x02014b50) {
      fail(`${relativePath} has an invalid zip directory`);
      break;
    }

    const versionMadeBy = zip.readUInt16LE(offset + 4);
    const method = zip.readUInt16LE(offset + 10);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const fileNameLength = zip.readUInt16LE(offset + 28);
    const extraLength = zip.readUInt16LE(offset + 30);
    const commentLength = zip.readUInt16LE(offset + 32);
    const externalAttributes = zip.readUInt32LE(offset + 38);
    const localHeaderOffset = zip.readUInt32LE(offset + 42);

    const nameEnd = offset + 46 + fileNameLength;
    if (nameEnd > zip.length) {
      fail(`${relativePath} has a truncated zip entry header`);
      break;
    }

    const name = normalizeZipEntry(zip.subarray(offset + 46, nameEnd).toString('utf8'));
    if (isUnsafeZipEntryName(name)) {
      fail(`${relativePath} contains unsafe zip entry path: ${name}`);
      offset += 46 + fileNameLength + extraLength + commentLength;
      continue;
    }

    const createdOnUnix = (versionMadeBy >> 8) === 3;
    const unixMode = (externalAttributes >>> 16) & 0o170000;
    if (createdOnUnix && unixMode === 0o120000) {
      fail(`${relativePath} contains forbidden symlink entry: ${name}`);
      offset += 46 + fileNameLength + extraLength + commentLength;
      continue;
    }

    if (localHeaderOffset + 30 > zip.length || zip.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      fail(`${relativePath} has an invalid local header for ${name}`);
      offset += 46 + fileNameLength + extraLength + commentLength;
      continue;
    }

    const localNameLength = zip.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = zip.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zip.length) {
      fail(`${relativePath} has truncated entry data for ${name}`);
      offset += 46 + fileNameLength + extraLength + commentLength;
      continue;
    }

    const compressedData = zip.subarray(dataStart, dataEnd);
    if (!name.endsWith('/')) {
      if (entries.has(name)) {
        fail(`${relativePath} contains duplicate zip entry: ${name}`);
      } else if (method === 0) {
        entries.set(name, compressedData);
      } else if (method === 8) {
        try {
          entries.set(name, zlib.inflateRawSync(compressedData));
        } catch (err) {
          fail(`${relativePath} failed to inflate ${name}: ${err.message}`);
        }
      } else {
        fail(`${relativePath} uses unsupported zip method ${method} for ${name}`);
      }
    }

    offset += 46 + fileNameLength + extraLength + commentLength;
  }

  return entries;
}

function validateVersion(version, source) {
  check(typeof version === 'string' && version.length > 0, `${source} version is missing`);
  if (typeof version !== 'string') {
    return;
  }

  const parts = version.split('.');
  check(parts.length >= 1 && parts.length <= 4, `${source} version must have 1-4 parts`);
  for (const part of parts) {
    check(/^\d+$/.test(part), `${source} version part is not numeric: ${part}`);
    if (/^\d+$/.test(part)) {
      check(part === '0' || !part.startsWith('0'), `${source} version part has a leading zero: ${part}`);
      const value = Number(part);
      check(value >= 0 && value <= 65535, `${source} version part is out of range: ${part}`);
    }
  }
}

const hasReferenceBundle = isRegularFile(referenceBundle, `reference bundle: ${referenceBundle}`);
const referenceHash = hasReferenceBundle
  ? crypto.createHash('sha256').update(fs.readFileSync(referenceBundle)).digest('hex')
  : null;

const versions = new Map();

for (const target of extensionTargets) {
  checkNoSymlinksInDir(filePath(target.dir), target.dir);

  const regularFiles = new Set();
  for (const expectedFile of target.files) {
    if (isRegularFile(filePath(`${target.dir}/${expectedFile}`), `${target.dir}/${expectedFile}`)) {
      regularFiles.add(expectedFile);
    }
  }

  const manifestPath = `${target.dir}/manifest.json`;
  if (regularFiles.has('manifest.json')) {
    try {
      const manifest = JSON.parse(readText(manifestPath));
      validateVersion(manifest.version, `${target.name} manifest`);
      versions.set(target.name, manifest.version);
      for (const size of [16, 32, 48, 128]) {
        check(
          manifest.icons && manifest.icons[size] === `icons/icon-${size}.png`,
          `${target.name} manifest must declare icons.${size} -> icons/icon-${size}.png`,
        );
      }
    } catch (err) {
      fail(`${manifestPath} is not valid JSON: ${err.message}`);
    }
  }

  const contentScriptPath = `${target.dir}/content-script.js`;
  if (regularFiles.has('content-script.js')) {
    const contentScript = readText(contentScriptPath);
    check(
      !/https?:\/\//.test(contentScript),
      `${target.name} content script must not load remote executable code`,
    );
    check(
      contentScript.includes('runtime.getURL("all-in-one.js")') ||
        contentScript.includes('chrome.runtime.getURL("all-in-one.js")'),
      `${target.name} content script must load packaged all-in-one.js`,
    );
  }

  const extensionBundlePath = `${target.dir}/all-in-one.js`;
  if (regularFiles.has('all-in-one.js')) {
    if (referenceHash) {
      check(
        sha256(extensionBundlePath) === referenceHash,
        `${target.name} bundle differs from reference bundle`,
      );
    }
    const bundleText = readText(extensionBundlePath);
    check(
      bundleText.includes(expectedBaseUrl),
      `${target.name} bundle does not reference ${expectedBaseUrl}`,
    );
    checkNoForbiddenOrigins(bundleText, `${target.name} bundle`);
  }

  if (isRegularFile(filePath(target.zip), target.zip)) {
    const zipEntries = readZipEntries(target.zip);
    const expectedFileSet = new Set(target.files);
    for (const entryName of zipEntries.keys()) {
      check(expectedFileSet.has(entryName), `${target.zip} contains unexpected file ${entryName}`);
    }
    for (const expectedFile of target.files) {
      check(zipEntries.has(expectedFile), `${target.zip} is missing ${expectedFile}`);
      if (zipEntries.has(expectedFile) && regularFiles.has(expectedFile)) {
        check(
          sha256Buffer(zipEntries.get(expectedFile)) === sha256(`${target.dir}/${expectedFile}`),
          `${target.zip} contains stale ${expectedFile}`,
        );
      }
    }
  }
}

for (const source of ['install-mai-tools.meta.js', 'install-mai-tools.user.js']) {
  if (!isRegularFile(filePath(source), source)) {
    continue;
  }
  const text = readText(source);
  const match = text.match(/^\/\/ @version\s+(.+)$/m);
  check(Boolean(match), `${source} @version is missing`);
  if (match) {
    validateVersion(match[1], source);
    versions.set(source, match[1]);
  }
  checkNoForbiddenOrigins(text, source);
  if (source === 'install-mai-tools.user.js') {
    const expectedScriptUrl = `${expectedBaseUrl}/scripts/all-in-one.js`;
    check(
      text.includes(expectedScriptUrl),
      `${source} does not reference ${expectedScriptUrl}`,
    );
  }
}

const uniqueVersions = new Set(versions.values());
check(uniqueVersions.size === 1, `Distribution versions differ: ${JSON.stringify([...versions])}`);

if (failures.length) {
  console.error('Distribution validation failed:');
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log(`Distribution validation ok: version ${[...uniqueVersions][0]}`);

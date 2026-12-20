import fs from 'node:fs';
import path from 'node:path';

const sourceRoot = process.argv[2];

if (!sourceRoot) {
  console.error('Usage: node scripts/prepare-upstream-source.mjs <source-root>');
  process.exit(1);
}

const allowedOrigin = process.env.MAI_TOOLS_ALLOWED_ORIGIN || 'https://vaporlocomotive-dev.github.io';
const hostedBaseUrl = process.env.MAI_TOOLS_HOSTED_BASE_URL || 'https://vaporlocomotive-dev.github.io/mai-tools';
const untrustedOrigins = [
  'https://cdpn.io',
  'https://myjian.github.io',
  'http://localhost:8080',
];

function readText(relativePath) {
  return fs.readFileSync(path.join(sourceRoot, relativePath), 'utf8');
}

function writeText(relativePath, text) {
  fs.writeFileSync(path.join(sourceRoot, relativePath), text);
}

function requireCondition(condition, message) {
  if (!condition) {
    console.error(message);
    process.exit(1);
  }
}

function replaceRequired(text, pattern, replacement, label) {
  const nextText = text.replace(pattern, replacement);
  requireCondition(nextText !== text, `Failed to patch ${label}`);
  return nextText;
}

requireCondition(fs.existsSync(sourceRoot), `Source root does not exist: ${sourceRoot}`);

const utilPath = 'src/common/util.ts';
let utilText = readText(utilPath);
const utilEol = utilText.includes('\r\n') ? '\r\n' : '\n';
const allowedOriginsPattern = /export const ALLOWED_ORIGINS = \[[\s\S]*?\];/;
const allowedOriginsMatch = utilText.match(allowedOriginsPattern);
requireCondition(Boolean(allowedOriginsMatch), `${utilPath} is missing ALLOWED_ORIGINS`);
const expectedAllowedOrigins = `export const ALLOWED_ORIGINS = [${utilEol}  '${allowedOrigin}',${utilEol}];`;
if (allowedOriginsMatch[0] !== expectedAllowedOrigins) {
  utilText = replaceRequired(
    utilText,
    allowedOriginsPattern,
    () => expectedAllowedOrigins,
    `${utilPath} ALLOWED_ORIGINS`,
  );
  writeText(utilPath, utilText);
}
const verifiedAllowedOriginsMatch = readText(utilPath).match(allowedOriginsPattern);
requireCondition(
  Boolean(verifiedAllowedOriginsMatch),
  `${utilPath} is missing ALLOWED_ORIGINS after patching`,
);
const verifiedAllowedOrigins = verifiedAllowedOriginsMatch[0];
requireCondition(
  verifiedAllowedOrigins.includes(`'${allowedOrigin}'`),
  `${utilPath} ALLOWED_ORIGINS does not include ${allowedOrigin}`,
);
for (const untrustedOrigin of untrustedOrigins) {
  if (untrustedOrigin !== allowedOrigin) {
    requireCondition(
      !verifiedAllowedOrigins.includes(untrustedOrigin),
      `${utilPath} ALLOWED_ORIGINS still includes untrusted origin ${untrustedOrigin}`,
    );
  }
}

const scriptHostPath = 'src/common/script-host.ts';
let scriptHostText = readText(scriptHostPath);
const fallbackPattern = /export const FALLBACK_MAI_TOOLS_BASE_URL = ['"][^'"]+['"];/;
const fallbackMatch = scriptHostText.match(fallbackPattern);
requireCondition(
  Boolean(fallbackMatch),
  `${scriptHostPath} is missing FALLBACK_MAI_TOOLS_BASE_URL`,
);
const expectedFallbackLine = `export const FALLBACK_MAI_TOOLS_BASE_URL = '${hostedBaseUrl}';`;
if (fallbackMatch[0] !== expectedFallbackLine) {
  scriptHostText = replaceRequired(
    scriptHostText,
    fallbackPattern,
    () => expectedFallbackLine,
    `${scriptHostPath} FALLBACK_MAI_TOOLS_BASE_URL`,
  );
  writeText(scriptHostPath, scriptHostText);
}
const verifiedFallbackMatch = readText(scriptHostPath).match(fallbackPattern);
requireCondition(
  Boolean(verifiedFallbackMatch) && verifiedFallbackMatch[0] === expectedFallbackLine,
  `${scriptHostPath} FALLBACK_MAI_TOOLS_BASE_URL does not use ${hostedBaseUrl}`,
);

console.log(`Prepared upstream source for ${hostedBaseUrl}`);

#!/usr/bin/env sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd) || exit 1
BUILD_DIR="${MAI_TOOLS_BUILD_DIR:-$ROOT_DIR/build}"
SOURCE_DIR="${MAI_TOOLS_SOURCE_DIR:-$ROOT_DIR}"
HOSTED_BASE_URL="${MAI_TOOLS_HOSTED_BASE_URL:-https://vaporlocomotive-dev.github.io/mai-tools}"
HOSTED_BASE_URL="${HOSTED_BASE_URL%/}"
BUNDLE_FILE="$BUILD_DIR/scripts/all-in-one.js"
TMP_DIR=""

cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf -- "$TMP_DIR"
  fi
}
trap cleanup EXIT HUP INT TERM

validate_base_url() {
  url="$1"
  case "$url" in
    https://*) ;;
    *) return 1 ;;
  esac
  case "$url" in
    *[\'\"\\\;\`\$]*|*[[:space:]]*|*cdpn.io*|*myjian.github.io*|*hvboq.github.io*|*localhost:8080*) return 1 ;;
  esac
  printf '%s\n' "$url" | grep -Eq '^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._~/-]*)?$'
}

date_part() {
  format="$1"
  timestamp="$2"
  date -u -d "@$timestamp" "$format" 2>/dev/null ||
    date -u -r "$timestamp" "$format" 2>/dev/null ||
    date -u "$format"
}

strip_leading_zeroes() {
  value=$(printf '%s' "$1" | sed 's/^0*//')
  if [ -z "$value" ]; then
    value=0
  fi
  printf '%s' "$value"
}

version_from_source() {
  commit_count=$(git -C "$SOURCE_DIR" rev-list --count HEAD 2>/dev/null || true)
  commit_timestamp=$(git -C "$SOURCE_DIR" log -1 --format=%ct 2>/dev/null || true)

  case "$commit_count" in
    ''|*[!0-9]*) commit_count=1 ;;
  esac
  case "$commit_timestamp" in
    ''|*[!0-9]*) commit_timestamp=$(date -u +%s) ;;
  esac

  year=$(strip_leading_zeroes "$(date_part +%y "$commit_timestamp")")
  day=$(strip_leading_zeroes "$(date_part +%j "$commit_timestamp")")
  count=$((commit_count % 65536))
  printf '0.%s.%s.%s' "$year" "$day" "$count"
}

validate_version() {
  version="$1"
  case "$version" in
    ''|.*|*.|*..*|*[!0-9.]*) return 1 ;;
  esac

  old_ifs=$IFS
  set -f
  IFS=.
  # shellcheck disable=SC2086
  set -- $version
  IFS=$old_ifs
  set +f

  if [ "$#" -lt 1 ] || [ "$#" -gt 4 ]; then
    return 1
  fi

  for part do
    case "$part" in
      ''|*[!0-9]*|0?*) return 1 ;;
    esac
    if [ "${#part}" -gt 5 ] || [ "$part" -gt 65535 ]; then
      return 1
    fi
  done
}

ensure_not_symlink() {
  target="$1"
  if [ -L "$target" ]; then
    printf 'Refusing to read or overwrite symlink: %s\n' "$target" >&2
    exit 1
  fi
}

if ! validate_base_url "$HOSTED_BASE_URL"; then
  printf 'Invalid MAI_TOOLS_HOSTED_BASE_URL: %s\n' "$HOSTED_BASE_URL" >&2
  exit 1
fi

if [ -n "${MAI_TOOLS_VERSION:-}" ]; then
  VERSION="$MAI_TOOLS_VERSION"
else
  VERSION=$(version_from_source)
fi

if ! validate_version "$VERSION"; then
  printf 'Invalid extension version: %s\n' "$VERSION" >&2
  exit 1
fi

ensure_not_symlink "$BUNDLE_FILE"
if [ ! -f "$BUNDLE_FILE" ]; then
  printf 'Missing %s. Run npm run build before packaging extensions.\n' "$BUNDLE_FILE" >&2
  exit 1
fi

printf 'Packaging mai-tools distribution version %s\n' "$VERSION"

TMP_BASE="${TMPDIR:-/tmp}"
case "$TMP_BASE" in
  /) ;;
  *) TMP_BASE="${TMP_BASE%/}" ;;
esac
case "$TMP_BASE" in
  -*) TMP_BASE="./$TMP_BASE" ;;
esac
TMP_DIR=$(mktemp -d "$TMP_BASE/mai-tools-dist.XXXXXX") || exit 1
TMP_DIR=$(CDPATH= cd -- "$TMP_DIR" && pwd) || exit 1

ensure_not_symlink "$ROOT_DIR/assets"
ensure_not_symlink "$ROOT_DIR/assets/icons"
if [ -d "$ROOT_DIR/assets/icons" ] && [ -n "$(find "$ROOT_DIR/assets/icons" -type l)" ]; then
  printf 'Refusing to overwrite symlink inside %s\n' "$ROOT_DIR/assets/icons" >&2
  exit 1
fi
ensure_not_symlink "$ROOT_DIR/extensions"
for ext in chrome firefox samsung-internet; do
  ext_dir="$ROOT_DIR/extensions/$ext"
  ensure_not_symlink "$ext_dir"
  mkdir -p -- "$ext_dir"
  if [ -n "$(find "$ext_dir" -type l)" ]; then
    printf 'Refusing to package symlink inside %s\n' "$ext_dir" >&2
    exit 1
  fi
done

printf 'Generating icon set\n'
node "$ROOT_DIR/scripts/generate-icons.mjs"

for ext in chrome firefox samsung-internet; do
  ext_dir="$ROOT_DIR/extensions/$ext"
  if [ -n "$(find "$ext_dir" -type l)" ]; then
    printf 'Refusing to package symlink inside %s\n' "$ext_dir" >&2
    exit 1
  fi
  ensure_not_symlink "$ext_dir/all-in-one.js"
  ensure_not_symlink "$ext_dir/content-script.js"
  ensure_not_symlink "$ext_dir/manifest.json"
  cp -- "$BUNDLE_FILE" "$ext_dir/all-in-one.js"
done

ensure_not_symlink "$ROOT_DIR/install-mai-tools.meta.js"
ensure_not_symlink "$ROOT_DIR/install-mai-tools.user.js"

cat > "$ROOT_DIR/install-mai-tools.meta.js" <<META
// ==UserScript==
// @name         run mai-tools on all maimaidx-net pages
// @namespace    https://github.com/vaporlocomotive-dev/mai-tools
// @version      $VERSION
// @description  run mai-tools on all maimaidx-net pages
// @author       Ming-Yuan Jian
// @contributor  hvboq (distribution & packaging)
// @match        https://maimaidx.jp/*
// @match        https://maimaidx-eng.com/*
// @icon         data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==
// @grant        none
// @downloadURL  https://cdn.jsdelivr.net/gh/vaporlocomotive-dev/mai-tools@gh-pages/install-mai-tools.user.js
// @updateURL    https://cdn.jsdelivr.net/gh/vaporlocomotive-dev/mai-tools@gh-pages/install-mai-tools.meta.js
// ==/UserScript==
META

cat > "$ROOT_DIR/install-mai-tools.user.js" <<USER
// ==UserScript==
// @name         run mai-tools on all maimaidx-net pages
// @namespace    https://github.com/vaporlocomotive-dev/mai-tools
// @version      $VERSION
// @description  run mai-tools on all maimaidx-net pages
// @author       Ming-Yuan Jian
// @contributor  hvboq (distribution & packaging)
// @match        https://maimaidx.jp/*
// @match        https://maimaidx-eng.com/*
// @icon         data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==
// @grant        none
// @downloadURL  https://cdn.jsdelivr.net/gh/vaporlocomotive-dev/mai-tools@gh-pages/install-mai-tools.user.js
// @updateURL    https://cdn.jsdelivr.net/gh/vaporlocomotive-dev/mai-tools@gh-pages/install-mai-tools.meta.js
// ==/UserScript==

(function() {
    'use strict';
    const scriptId = 'mai-tools-user-script-loader';
    if (document.getElementById(scriptId)) {
        return;
    }

    const script = document.createElement('script');
    script.id = scriptId;
    script.src = '$HOSTED_BASE_URL/scripts/all-in-one.js?t=' + Math.floor(Date.now() / 60000);
    script.onload = function() {
        script.remove();
    };
    (document.body || document.documentElement).append(script);
})();
USER

cat > "$ROOT_DIR/extensions/chrome/content-script.js" <<'CHROME_CS'
(() => {
  const marker = "data-mai-tools-extension";
  if (document.documentElement.hasAttribute(marker)) {
    return;
  }

  document.documentElement.setAttribute(marker, "chrome");

  const scriptUrl = chrome.runtime.getURL("all-in-one.js");
  const script = document.createElement("script");
  script.src = scriptUrl;
  script.dataset.source = "mai-tools-chrome-extension";
  script.onload = () => script.remove();
  (document.body || document.documentElement).append(script);
})();
CHROME_CS

cat > "$ROOT_DIR/extensions/chrome/manifest.json" <<MANIFEST_CHROME
{
  "manifest_version": 3,
  "name": "mai-tools",
  "version": "$VERSION",
  "description": "Run mai-tools on all maimaidx-net pages.",
  "icons": {
    "16": "icons/icon-16.png",
    "32": "icons/icon-32.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  },
  "content_scripts": [
    {
      "matches": [
        "https://maimaidx.jp/*",
        "https://maimaidx-eng.com/*"
      ],
      "js": [
        "content-script.js"
      ],
      "run_at": "document_idle"
    }
  ],
  "host_permissions": [
    "https://maimaidx.jp/*",
    "https://maimaidx-eng.com/*"
  ],
  "web_accessible_resources": [
    {
      "resources": [
        "all-in-one.js"
      ],
      "matches": [
        "https://maimaidx.jp/*",
        "https://maimaidx-eng.com/*"
      ]
    }
  ]
}
MANIFEST_CHROME

cat > "$ROOT_DIR/extensions/firefox/content-script.js" <<'FIREFOX_CS'
(() => {
  const marker = "data-mai-tools-extension";
  if (document.documentElement.hasAttribute(marker)) {
    return;
  }

  document.documentElement.setAttribute(marker, "firefox");

  const runtime = globalThis.browser?.runtime || globalThis.chrome?.runtime;
  const scriptUrl = runtime.getURL("all-in-one.js");
  const script = document.createElement("script");
  script.src = scriptUrl;
  script.dataset.source = "mai-tools-firefox-extension";
  script.onload = () => script.remove();
  (document.body || document.documentElement).append(script);
})();
FIREFOX_CS

cat > "$ROOT_DIR/extensions/firefox/manifest.json" <<MANIFEST_FIREFOX
{
  "manifest_version": 3,
  "name": "mai-tools",
  "version": "$VERSION",
  "description": "Run mai-tools on all maimaidx-net pages.",
  "icons": {
    "16": "icons/icon-16.png",
    "32": "icons/icon-32.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  },
  "browser_specific_settings": {
    "gecko": {
      "id": "mai-tools@vaporlocomotive-dev.github.io"
    }
  },
  "content_scripts": [
    {
      "matches": [
        "https://maimaidx.jp/*",
        "https://maimaidx-eng.com/*"
      ],
      "js": [
        "content-script.js"
      ],
      "run_at": "document_idle"
    }
  ],
  "host_permissions": [
    "https://maimaidx.jp/*",
    "https://maimaidx-eng.com/*"
  ],
  "web_accessible_resources": [
    {
      "resources": [
        "all-in-one.js"
      ],
      "matches": [
        "https://maimaidx.jp/*",
        "https://maimaidx-eng.com/*"
      ]
    }
  ]
}
MANIFEST_FIREFOX

cat > "$ROOT_DIR/extensions/samsung-internet/content-script.js" <<'SAMSUNG_CS'
(() => {
  const marker = "data-mai-tools-extension";
  if (document.documentElement.hasAttribute(marker)) {
    return;
  }

  document.documentElement.setAttribute(marker, "samsung-internet");

  const runtime = globalThis.chrome?.runtime || globalThis.browser?.runtime;
  const scriptUrl = runtime.getURL("all-in-one.js");
  const script = document.createElement("script");
  script.src = scriptUrl;
  script.dataset.source = "mai-tools-samsung-internet-extension";
  script.onload = () => script.remove();
  (document.body || document.documentElement).append(script);
})();
SAMSUNG_CS

cat > "$ROOT_DIR/extensions/samsung-internet/manifest.json" <<MANIFEST_SAMSUNG
{
  "manifest_version": 3,
  "name": "mai-tools",
  "version": "$VERSION",
  "description": "Run mai-tools on all maimaidx-net pages in Samsung Internet.",
  "icons": {
    "16": "icons/icon-16.png",
    "32": "icons/icon-32.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  },
  "content_scripts": [
    {
      "matches": [
        "https://maimaidx.jp/*",
        "https://maimaidx-eng.com/*"
      ],
      "js": [
        "content-script.js"
      ],
      "run_at": "document_idle"
    }
  ],
  "host_permissions": [
    "https://maimaidx.jp/*",
    "https://maimaidx-eng.com/*"
  ],
  "web_accessible_resources": [
    {
      "resources": [
        "all-in-one.js"
      ],
      "matches": [
        "https://maimaidx.jp/*",
        "https://maimaidx-eng.com/*"
      ]
    }
  ]
}
MANIFEST_SAMSUNG

pack_extension() {
  ext="$1"
  src_dir="$ROOT_DIR/extensions/$ext"
  stage_dir="$TMP_DIR/$ext"
  tmp_zip="$TMP_DIR/mai-tools-$ext-extension.zip"
  dest_zip="$ROOT_DIR/mai-tools-$ext-extension.zip"

  case "$tmp_zip" in
    /*) ;;
    *)
      printf 'Refusing non-absolute archive path: %s\n' "$tmp_zip" >&2
      exit 1
      ;;
  esac

  ensure_not_symlink "$dest_zip"
  if [ -n "$(find "$src_dir" -type l)" ]; then
    printf 'Refusing to pack symlink inside %s\n' "$src_dir" >&2
    exit 1
  fi

  mkdir -p -- "$stage_dir"
  cp -R -- "$src_dir/." "$stage_dir/"
  (
    export TZ=UTC
    cd -- "$stage_dir" || exit 1
    node "$ROOT_DIR/scripts/pack-extension.mjs" . "$tmp_zip"
  )
  mv -f -- "$tmp_zip" "$dest_zip"
}

for ext in chrome firefox samsung-internet; do
  pack_extension "$ext"
done

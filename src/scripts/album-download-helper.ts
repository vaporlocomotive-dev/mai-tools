import {fixTimezone, formatDate} from '../common/date-util';
import {isMaimaiNetOrigin} from '../common/game-region';
import {createSafeImageObjectUrl, sanitizeFilename} from '../common/security';

(function (d) {
  const DIFF_REGEX = /music_(\w+)_score_back/;
  const DOWNLOAD_ICON = '💾';

  function getPlayDate(row: HTMLElement) {
    const info = row.getElementsByClassName('block_info')[0] as HTMLElement | undefined;
    const playDateText = info?.innerText ?? '';
    const m = playDateText.match(/(\d+)\/(\d+)\/(\d+) (\d+):(\d+)/);
    if (!m) {
      return new Date(NaN);
    }
    const japanDt = new Date(
      parseInt(m[1], 10),
      parseInt(m[2], 10) - 1,
      parseInt(m[3], 10),
      parseInt(m[4], 10),
      parseInt(m[5], 10)
    );
    return fixTimezone(japanDt);
  }

  function getFileName(row: HTMLElement) {
    const playDate = getPlayDate(row);
    const block = row.getElementsByClassName('black_block')[0] as HTMLElement | undefined;
    const songName = sanitizeFilename(block?.innerText ?? '');
    const difficulty = row.className.match(DIFF_REGEX);
    const dateText = Number.isNaN(playDate.getTime()) ? 'unknown-date' : formatDate(playDate, '-');
    return difficulty
      ? `${dateText} ${songName} ${difficulty[1].toUpperCase()}.jpg`
      : `${dateText} ${songName}.jpg`;
  }

  async function getPhotoLink(row: HTMLElement) {
    const img = row.querySelector('img.w_430') as HTMLImageElement;
    if (!img || !img.src) {
      throw new Error('Missing photo image URL');
    }
    const url = new URL(img.src, d.location.href);
    if (
      url.protocol !== 'https:' ||
      (!isMaimaiNetOrigin(url.origin) && url.origin !== d.location.origin)
    ) {
      throw new Error(`Refusing to fetch photo from untrusted origin: ${url.origin}`);
    }
    const res = await fetch(url.href);
    if (!res.ok) {
      throw new Error(`Failed to fetch photo: ${res.status}`);
    }
    const blob = await res.blob();
    const objectUrl = createSafeImageObjectUrl(blob);
    if (!objectUrl) {
      throw new Error(`Refusing non-image photo response: ${blob.type}`);
    }
    return objectUrl;
  }

  function addLinkToSongname(row: HTMLElement, href: string, filename: string) {
    const songnameBlock = row.getElementsByClassName('black_block')[0];
    if (songnameBlock.getElementsByTagName('a').length) {
      return;
    }
    const link = d.createElement('a');
    link.download = filename;
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const firstChild = songnameBlock.childNodes[0];
    songnameBlock.append(link);
    if (firstChild) {
      link.append(firstChild, ' ', DOWNLOAD_ICON);
    } else {
      link.append(DOWNLOAD_ICON);
    }
  }

  async function main() {
    if (!isMaimaiNetOrigin(d.location.origin)) {
      return;
    }
    // Enable right click
    d.body.oncontextmenu = null;

    const rows = Array.from(d.getElementsByClassName('black_block'))
      .map((r) => r.parentElement)
      .filter((row): row is HTMLElement => row != null);
    for (const row of rows) {
      const songnameBlock = row.getElementsByClassName('black_block')[0];
      if (!songnameBlock || songnameBlock.getElementsByTagName('a').length) {
        continue;
      }
      try {
        const filename = getFileName(row);
        const photoLink = await getPhotoLink(row);
        addLinkToSongname(row, photoLink, filename);
      } catch (err) {
        console.warn(err);
      }
    }
  }
  main().catch((err) => console.warn(err));
})(document);

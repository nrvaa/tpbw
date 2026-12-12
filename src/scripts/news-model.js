// Model feed "Berita terkini" dari repo AI-News-SPPG-Feed (GitHub Pages).
// Fungsi murni tanpa DOM: dipakai src/scripts/news-feed.ts dan diuji lewat scripts/news-model.test.js.
// Ditulis sebagai JavaScript (tipe lewat JSDoc) supaya `npm test` jalan di Node 20 tanpa langkah build.
// Isi feed berasal dari media pihak ketiga, jadi semua nilai divalidasi di sini sebelum ditampilkan.

export const DEFAULT_FEED_URL = 'https://ucup-pristel.github.io/AI-News-SPPG-Feed/';
export const MAX_CARDS = 5;

/**
 * @typedef {{ url: string, publisher: string, published: string }} NewsSource
 * @typedef {{
 *   title: string, url: string, publisher: string, published: string, status: string,
 *   location: string | null, imageUrl: string | null, supporting: NewsSource[]
 * }} NewsCard
 * @typedef {{ release: string, sha256: string }} Manifest
 * @typedef {{ checkedAt: string | null, publishers: string[] }} FeedStatus
 */

// Label mengikuti kata-kata berita. "Terkonfirmasi" hanya muncul bila kurator mengisinya dari sumber resmi.
/** @type {Record<string, string>} */
const STATUS_LABELS = {
  reported: 'Dilaporkan media',
  reported_unverified: 'Dilaporkan media',
  suspected: 'Dugaan',
  under_investigation: 'Diselidiki',
  confirmed: 'Terkonfirmasi resmi',
};

/** @param {string} status */
export const statusLabel = status => STATUS_LABELS[status] ?? 'Dilaporkan media';

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isRecord = v => typeof v === 'object' && v !== null && !Array.isArray(v);

/** @param {unknown} v @param {number} max */
const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Hanya tautan http(s) absolut yang boleh menjadi href. @param {unknown} value @returns {string | null} */
export function safeHttpUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** @param {unknown} v @returns {v is string} */
const validDate = v => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/** @param {string | null | undefined} [raw] @returns {URL} */
export function feedBase(raw) {
  const value = (raw || '').trim() || DEFAULT_FEED_URL;
  return new URL(value.endsWith('/') ? value : `${value}/`);
}

/** @param {unknown} value @returns {Manifest} */
export function parseManifest(value) {
  if (!isRecord(value) || typeof value.release !== 'string' || typeof value.sha256 !== 'string') {
    throw new Error('manifest tidak valid');
  }
  if (!/^releases\/[A-Za-z0-9_-]+\/top5\.json$/.test(value.release) || !/^[0-9a-f]{64}$/.test(value.sha256)) {
    throw new Error('manifest tidak valid');
  }
  return { release: value.release, sha256: value.sha256 };
}

/** Rilis harus berada di bawah folder feed yang sama dengan manifest. @param {Manifest} manifest @param {URL} manifestUrl */
export function releaseUrl(manifest, manifestUrl) {
  const url = new URL(manifest.release, manifestUrl);
  const base = new URL('./', manifestUrl);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) throw new Error('rilis di luar feed');
  return url;
}

/** @param {unknown} value @returns {NewsSource | null} */
function parseSource(value) {
  if (!isRecord(value)) return null;
  const url = safeHttpUrl(value.url);
  if (!url || !validDate(value.published)) return null;
  return { url, publisher: text(value.publisher, 80) || new URL(url).hostname, published: value.published };
}

/** @param {unknown} value @param {number} [limit] @returns {NewsCard[]} */
export function parseRelease(value, limit = MAX_CARDS) {
  if (!isRecord(value) || !['1.0', '1.1'].includes(String(value.schema_version)) || !Array.isArray(value.articles)) {
    throw new Error('rilis tidak valid');
  }
  /** @type {NewsCard[]} */
  const cards = [];
  for (const raw of value.articles) {
    if (!isRecord(raw)) continue;
    const url = safeHttpUrl(raw.source_url) ?? safeHttpUrl(raw.url);
    const title = text(raw.title, 300);
    if (!url || !title || !validDate(raw.published)) continue;
    const supporting = Array.isArray(raw.supporting_sources)
      ? /** @type {NewsSource[]} */ (raw.supporting_sources.map(parseSource).filter(s => s !== null && s.url !== url))
      : [];
    cards.push({
      title,
      url,
      publisher: text(raw.publisher, 80) || new URL(url).hostname,
      published: raw.published,
      status: text(raw.status, 40),
      location: text(raw.location, 80) || null,
      imageUrl: safeHttpUrl(raw.image_url),
      supporting,
    });
    if (cards.length >= limit) break;
  }
  return cards;
}

/** @param {unknown} value @returns {FeedStatus} */
export function parseStatus(value) {
  if (!isRecord(value)) return { checkedAt: null, publishers: [] };
  const publishers = Array.isArray(value.sources)
    ? value.sources.map(s => (isRecord(s) ? text(s.publisher, 60) : '')).filter(Boolean)
    : [];
  return { checkedAt: validDate(value.checked_at) ? value.checked_at : null, publishers: [...new Set(publishers)] };
}

const TZ = 'Asia/Jakarta';

/** @param {string} iso */
export function dateParts(iso) {
  const d = new Date(iso);
  return {
    day: new Intl.DateTimeFormat('id-ID', { day: 'numeric', timeZone: TZ }).format(d),
    monthYear: new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric', timeZone: TZ }).format(d),
    full: new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: TZ }).format(d),
  };
}

/** @param {string} iso */
export function formatCheckedAt(iso) {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: TZ }).format(d);
  const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ }).format(d);
  return `${day}, pukul ${time} WIB`;
}

/** @param {string[]} names */
export function listPublishers(names) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')}, dan ${names[names.length - 1]}`;
}

/** @param {ArrayBuffer} data @returns {Promise<string | null>} */
export async function sha256Hex(data) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null; // konteks tidak aman: lewati cek integritas, validasi isi tetap jalan
  const digest = await subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

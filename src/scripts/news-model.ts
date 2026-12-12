// Model feed "Berita terkini" dari repo AI-News-SPPG-Feed (GitHub Pages).
// Fungsi murni tanpa DOM: dipakai src/scripts/news-feed.ts dan diuji lewat scripts/news-model.test.ts.
// Isi feed berasal dari media pihak ketiga, jadi semua nilai divalidasi di sini sebelum ditampilkan.

export const DEFAULT_FEED_URL = 'https://ucup-pristel.github.io/AI-News-SPPG-Feed/';
export const MAX_CARDS = 5;

export interface NewsSource {
  url: string;
  publisher: string;
  published: string;
}

export interface NewsCard {
  title: string;
  url: string;
  publisher: string;
  published: string;
  status: string;
  location: string | null;
  imageUrl: string | null;
  supporting: NewsSource[];
}

export interface Manifest {
  release: string;
  sha256: string;
}

export interface FeedStatus {
  checkedAt: string | null;
  publishers: string[];
}

// Label mengikuti kata-kata berita. "Terkonfirmasi" hanya muncul bila kurator mengisinya dari sumber resmi.
const STATUS_LABELS: Record<string, string> = {
  reported: 'Dilaporkan media',
  reported_unverified: 'Dilaporkan media',
  suspected: 'Dugaan',
  under_investigation: 'Diselidiki',
  confirmed: 'Terkonfirmasi resmi',
};

export const statusLabel = (status: string): string => STATUS_LABELS[status] ?? 'Dilaporkan media';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

// Hanya tautan http(s) absolut yang boleh menjadi href.
export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

const validDate = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

export function feedBase(raw?: string | null): URL {
  const value = (raw || '').trim() || DEFAULT_FEED_URL;
  return new URL(value.endsWith('/') ? value : `${value}/`);
}

export function parseManifest(value: unknown): Manifest {
  if (!isRecord(value) || typeof value.release !== 'string' || typeof value.sha256 !== 'string') {
    throw new Error('manifest tidak valid');
  }
  if (!/^releases\/[A-Za-z0-9_-]+\/top5\.json$/.test(value.release) || !/^[0-9a-f]{64}$/.test(value.sha256)) {
    throw new Error('manifest tidak valid');
  }
  return { release: value.release, sha256: value.sha256 };
}

// Rilis harus berada di bawah folder feed yang sama dengan manifest.
export function releaseUrl(manifest: Manifest, manifestUrl: URL): URL {
  const url = new URL(manifest.release, manifestUrl);
  const base = new URL('./', manifestUrl);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) throw new Error('rilis di luar feed');
  return url;
}

function parseSource(value: unknown): NewsSource | null {
  if (!isRecord(value)) return null;
  const url = safeHttpUrl(value.url);
  if (!url || !validDate(value.published)) return null;
  return { url, publisher: text(value.publisher, 80) || new URL(url).hostname, published: value.published };
}

export function parseRelease(value: unknown, limit = MAX_CARDS): NewsCard[] {
  if (!isRecord(value) || !['1.0', '1.1'].includes(String(value.schema_version)) || !Array.isArray(value.articles)) {
    throw new Error('rilis tidak valid');
  }
  const cards: NewsCard[] = [];
  for (const raw of value.articles) {
    if (!isRecord(raw)) continue;
    const url = safeHttpUrl(raw.source_url) ?? safeHttpUrl(raw.url);
    const title = text(raw.title, 300);
    if (!url || !title || !validDate(raw.published)) continue;
    const supporting = Array.isArray(raw.supporting_sources)
      ? raw.supporting_sources.map(parseSource).filter((s): s is NewsSource => s !== null && s.url !== url)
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

export function parseStatus(value: unknown): FeedStatus {
  if (!isRecord(value)) return { checkedAt: null, publishers: [] };
  const publishers = Array.isArray(value.sources)
    ? value.sources.map(s => (isRecord(s) ? text(s.publisher, 60) : '')).filter(Boolean)
    : [];
  return { checkedAt: validDate(value.checked_at) ? value.checked_at : null, publishers: [...new Set(publishers)] };
}

const TZ = 'Asia/Jakarta';

export function dateParts(iso: string) {
  const d = new Date(iso);
  return {
    day: new Intl.DateTimeFormat('id-ID', { day: 'numeric', timeZone: TZ }).format(d),
    monthYear: new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric', timeZone: TZ }).format(d),
    full: new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: TZ }).format(d),
  };
}

export function formatCheckedAt(iso: string): string {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: TZ }).format(d);
  const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ }).format(d);
  return `${day}, pukul ${time} WIB`;
}

export function listPublishers(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')}, dan ${names[names.length - 1]}`;
}

export async function sha256Hex(data: ArrayBuffer): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null; // konteks tidak aman: lewati cek integritas, validasi isi tetap jalan
  const digest = await subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

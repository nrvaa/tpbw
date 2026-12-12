// Uji model feed "Berita terkini". Node 22.18+ menjalankan TypeScript langsung (type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  dateParts,
  feedBase,
  formatCheckedAt,
  listPublishers,
  parseManifest,
  parseRelease,
  parseStatus,
  releaseUrl,
  safeHttpUrl,
  sha256Hex,
  statusLabel,
} from '../src/scripts/news-model.ts';

const card = (extra: Record<string, unknown> = {}) => ({
  title: 'Puluhan Siswa SD di Cipongkor Diduga Keracunan Usai Santap MBG',
  publisher: 'Kabar Contoh',
  published: '2026-12-09T05:30:00+00:00',
  url: 'https://news.example/a',
  source_url: 'https://news.example/a',
  image_url: null,
  status: 'suspected',
  location: 'Cipongkor, Kab. Bandung Barat',
  supporting_sources: [],
  ...extra,
});

test('manifest must point to a release file with a sha256', () => {
  const ok = { release: 'releases/0123456789abcdef/top5.json', sha256: 'a'.repeat(64) };
  assert.deepEqual(parseManifest(ok), ok);
  for (const bad of [null, {}, { ...ok, release: '../evil.json' }, { ...ok, release: 'https://evil.example/x' }, { ...ok, sha256: 'xyz' }]) {
    assert.throws(() => parseManifest(bad));
  }
});

test('release url stays inside the feed folder', () => {
  const manifestUrl = new URL('https://ucup-pristel.github.io/AI-News-SPPG-Feed/manifest.json');
  const url = releaseUrl({ release: 'releases/abc/top5.json', sha256: 'a'.repeat(64) }, manifestUrl);
  assert.equal(url.href, 'https://ucup-pristel.github.io/AI-News-SPPG-Feed/releases/abc/top5.json');
});

test('feed base always ends with a slash and falls back to the default', () => {
  assert.equal(feedBase('http://localhost:8000').href, 'http://localhost:8000/');
  assert.equal(feedBase('').href, 'https://ucup-pristel.github.io/AI-News-SPPG-Feed/');
});

test('cards keep only safe links and valid dates, at most five', () => {
  const payload = {
    schema_version: '1.1',
    generated_at: '2026-12-10T00:00:00+00:00',
    articles: [
      card(),
      card({ url: 'javascript:alert(1)', source_url: 'javascript:alert(1)' }),
      card({ published: 'kemarin' }),
      card({ title: '   ' }),
      card({ image_url: 'data:image/png;base64,AAAA', location: null }),
      card(), card(), card(), card(),
    ],
  };
  const cards = parseRelease(payload);
  assert.equal(cards.length, 5);
  assert.equal(cards[0].location, 'Cipongkor, Kab. Bandung Barat');
  assert.equal(cards[1].imageUrl, null);
  assert.equal(cards[1].location, null);
  assert.ok(cards.every(c => c.url.startsWith('https://')));
});

test('supporting sources drop unsafe links and the card url itself', () => {
  const [c] = parseRelease({
    schema_version: '1.0',
    generated_at: '2026-12-10T00:00:00+00:00',
    articles: [card({ supporting_sources: [
      { url: 'https://warta.example/b', publisher: 'Warta Contoh', published: '2026-12-08T00:00:00+00:00' },
      { url: 'https://news.example/a', publisher: 'Sama', published: '2026-12-08T00:00:00+00:00' },
      { url: 'ftp://x.example/c', publisher: 'X', published: '2026-12-08T00:00:00+00:00' },
    ] })],
  });
  assert.deepEqual(c.supporting.map(s => s.publisher), ['Warta Contoh']);
});

test('unknown schema or shape is rejected', () => {
  assert.throws(() => parseRelease({ schema_version: '9', articles: [] }));
  assert.throws(() => parseRelease([]));
});

test('status labels never upgrade a report', () => {
  assert.equal(statusLabel('suspected'), 'Dugaan');
  assert.equal(statusLabel('under_investigation'), 'Diselidiki');
  assert.equal(statusLabel('anything-else'), 'Dilaporkan media');
});

test('dates are shown in WIB', () => {
  // 20:00 UTC on 8 Dec is already 9 Dec in Jakarta.
  const parts = dateParts('2026-12-08T20:00:00+00:00');
  assert.equal(parts.day, '9');
  assert.match(parts.full, /9 Desember 2026/);
  assert.match(formatCheckedAt('2026-12-12T09:17:00+00:00'), /12 Desember 2026, pukul 16\.17 WIB/);
});

test('status file gives check time and unique publisher names', () => {
  const s = parseStatus({ checked_at: '2026-12-12T09:17:00+00:00', sources: [{ publisher: 'Bing News' }, { publisher: 'detikJabar' }, { publisher: 'detikJabar' }] });
  assert.deepEqual(s.publishers, ['Bing News', 'detikJabar']);
  assert.equal(listPublishers(['A', 'B', 'C']), 'A, B, dan C');
  assert.deepEqual(parseStatus(null), { checkedAt: null, publishers: [] });
});

test('sha256 matches the backend manifest digest', async () => {
  const bytes = new TextEncoder().encode('{"schema_version":"1.1"}');
  assert.equal(await sha256Hex(bytes.buffer), createHash('sha256').update(bytes).digest('hex'));
});

test('safeHttpUrl rejects non-http schemes', () => {
  assert.equal(safeHttpUrl('mailto:a@b.c'), null);
  assert.equal(safeHttpUrl('https://a.example/x'), 'https://a.example/x');
});

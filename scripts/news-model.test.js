// Uji model feed "Berita terkini" (src/scripts/news-model.js). Jalan di Node 20 ke atas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cardDate,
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
} from '../src/scripts/news-model.js';

const card = (extra = {}) => ({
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
  assert.equal(feedBase('/feed/', 'http://127.0.0.1:8000/#berita').href, 'http://127.0.0.1:8000/feed/');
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
  for (const v of ['9', '1.3', '2.0', '1', 1.2, null, undefined]) {
    assert.throws(() => parseRelease({ schema_version: v, articles: [] }), /rilis tidak valid/);
  }
  assert.throws(() => parseRelease({ schema_version: '1.2' }));
  assert.throws(() => parseRelease([]));
});

// Kartu kontrak 1.2: tanpa image_url, dengan incident_id, first_reported, incident_date.
const card12 = (extra = {}) => {
  const { image_url, ...base } = card();
  return {
    ...base,
    incident_id: 'inc-cipongkor-2026-12-08',
    first_reported: '2026-12-08T11:00:00+07:00',
    incident_date: '2026-12-08',
    ...extra,
  };
};

test('schema 1.2 is accepted without image_url and keeps incident dates', () => {
  const [dated, undated] = parseRelease({
    schema_version: '1.2',
    generated_at: '2026-12-14T09:17:00+07:00',
    articles: [
      card12({ supporting_sources: [
        { publisher: 'Warta Contoh', url: 'https://warta.example/b', published: '2026-12-08T13:00:00+07:00' },
      ] }),
      card12({ incident_id: 'inc-lain', url: 'https://news.example/c', source_url: 'https://news.example/c', incident_date: null, status: 'under_investigation' }),
    ],
  });
  assert.equal(dated.imageUrl, null);
  assert.equal(dated.incidentDate, '2026-12-08');
  assert.equal(dated.firstReported, '2026-12-08T11:00:00+07:00');
  assert.deepEqual(dated.supporting.map(s => s.publisher), ['Warta Contoh']);
  assert.deepEqual(cardDate(dated), { iso: '2026-12-08', kind: 'kejadian' });
  assert.equal(dateParts(cardDate(dated).iso).day, '8');

  assert.equal(undated.incidentDate, null);
  assert.equal(undated.status, 'under_investigation');
  assert.deepEqual(cardDate(undated), { iso: '2026-12-08T11:00:00+07:00', kind: 'laporan awal' });
});

test('schema 1.2 ignores a stray image_url, bad incident dates, and duplicate incidents', () => {
  const cards = parseRelease({
    schema_version: '1.2',
    generated_at: '2026-12-14T09:17:00+07:00',
    articles: [
      card12({ image_url: 'https://img.example/a.jpg' }),
      card12({ url: 'https://news.example/dup', source_url: 'https://news.example/dup' }),
      card12({ incident_id: 'b', incident_date: '2026-02-30', first_reported: 'kemarin' }),
      card12({ incident_id: 'c', incident_date: '8 Desember 2026' }),
    ],
  });
  assert.equal(cards.length, 3);
  assert.equal(cards[0].imageUrl, null);
  assert.equal(cards[1].incidentDate, null);
  assert.equal(cards[1].firstReported, null);
  assert.deepEqual(cardDate(cards[1]), { iso: cards[1].published, kind: null });
  assert.equal(cards[2].incidentDate, null);
});

test('older schemas keep image_url and fall back to the article date', () => {
  const [c] = parseRelease({
    schema_version: '1.1',
    generated_at: '2026-12-10T00:00:00+00:00',
    articles: [card({ image_url: 'https://img.example/a.jpg' })],
  });
  assert.equal(c.imageUrl, 'https://img.example/a.jpg');
  assert.equal(c.incidentDate, null);
  assert.equal(c.firstReported, null);
  assert.deepEqual(cardDate(c), { iso: c.published, kind: null });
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

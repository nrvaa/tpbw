// Section "Berita terkini" di landing. Mengambil manifest feed saat halaman dibuka, memeriksa SHA-256
// rilis, lalu menulis kartu dengan textContent (judul berasal dari media pihak ketiga, tidak pernah innerHTML).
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
  sha256Hex,
  statusLabel,
  type NewsCard,
} from './news-model';

type State = 'loading' | 'ready' | 'empty' | 'error';

const TIMEOUT_MS = 12000;

async function fetchOk(url: URL, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, content?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function externalLink(href: string, label: string, hint: string, className?: string) {
  const a = el('a', className, label);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.append(el('span', 'lp-sr', ` (${hint})`));
  return a;
}

function renderCard(card: NewsCard, index: number): HTMLLIElement {
  const item = el('li', 'lp-news-item');
  item.style.setProperty('--i', String(index));

  const date = dateParts(card.published);
  const shown = cardDate(card);
  const shownParts = dateParts(shown.iso);
  const time = el('time', 'lp-news-date');
  time.dateTime = shown.iso;
  time.title = shown.kind ? `Tanggal ${shown.kind}: ${shownParts.full}` : shownParts.full;
  time.append(el('span', 'lp-news-day', shownParts.day), el('span', 'lp-news-month', shownParts.monthYear));
  if (shown.kind) time.append(el('span', 'lp-news-kind', shown.kind));

  const body = el('div', 'lp-news-body');
  const meta = el('p', 'lp-news-meta');
  meta.append(el('span', 'lp-news-status', statusLabel(card.status)));
  if (card.location) meta.append(el('span', 'lp-news-place', card.location));

  const title = el('h3', 'lp-news-title');
  title.append(externalLink(card.url, card.title, `berita ${card.publisher}, ${date.full}, tab baru`));
  // Bila kolom kiri bukan tanggal artikel, tanggal terbit artikel ikut ditulis di samping penerbit.
  const byline = shown.kind ? `${card.publisher}, ${date.full}` : card.publisher;
  body.append(meta, title, el('p', 'lp-news-publisher', byline));

  if (card.supporting.length) {
    const more = el('details', 'lp-news-more');
    more.append(el('summary', undefined, `${card.supporting.length} sumber lain tentang kejadian ini`));
    const list = el('ul');
    for (const source of card.supporting) {
      const when = dateParts(source.published).full;
      const li = el('li');
      li.append(externalLink(source.url, source.publisher, 'tab baru'), document.createTextNode(`, ${when}`));
      list.append(li);
    }
    more.append(list);
    body.append(more);
  }

  item.append(time, body);
  if (card.imageUrl) {
    // Foto dari RSS penerbit, hanya pengenal visual. Bila diblokir atau gagal dimuat, kolomnya hilang.
    const img = el('img', 'lp-news-thumb');
    img.src = card.imageUrl;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.width = 160;
    img.height = 100;
    img.addEventListener('error', () => img.remove(), { once: true });
    item.append(img);
  }
  return item;
}

export function initNewsFeed(root: HTMLElement | null) {
  if (!root) return;
  const list = root.querySelector<HTMLOListElement>('[data-news-list]');
  const message = root.querySelector<HTMLElement>('[data-news-message]');
  const retry = root.querySelector<HTMLButtonElement>('[data-news-retry]');
  const freshness = root.querySelector<HTMLElement>('[data-news-freshness]');
  if (!list || !message || !retry || !freshness) return;
  const base = feedBase(root.dataset.feed);
  let loading = false;

  const messages: Record<Exclude<State, 'ready'>, string> = {
    loading: 'Memuat berita terbaru…',
    empty: 'Belum ada berita kejadian di Bandung Raya yang lolos pemeriksaan otomatis.',
    error: 'Berita belum bisa dimuat. Periksa koneksi, lalu muat ulang.',
  };

  function setState(state: State) {
    root!.dataset.state = state;
    list!.setAttribute('aria-busy', String(state === 'loading'));
    message!.textContent = state === 'ready' ? '' : messages[state];
    message!.hidden = state === 'ready';
    retry!.hidden = state !== 'error';
  }

  async function loadStatus() {
    try {
      const status = parseStatus(await (await fetchOk(new URL('status.json', base), { cache: 'no-cache' })).json());
      const parts = ['Dipantau otomatis tiap jam'];
      if (status.publishers.length) parts[0] += ` dari ${listPublishers(status.publishers)}`;
      if (status.checkedAt) parts.push(`Terakhir dicek ${formatCheckedAt(status.checkedAt)}`);
      freshness!.textContent = `${parts.join('. ')}.`;
    } catch {
      // Info kesegaran bersifat tambahan; teks bawaan di HTML tetap tampil.
    }
  }

  async function load() {
    if (loading) return;
    loading = true;
    setState('loading');
    try {
      const manifestUrl = new URL('manifest.json', base);
      const manifest = parseManifest(await (await fetchOk(manifestUrl, { cache: 'no-cache' })).json());
      const bytes = await (await fetchOk(releaseUrl(manifest, manifestUrl))).arrayBuffer();
      const digest = await sha256Hex(bytes);
      if (digest && digest !== manifest.sha256) throw new Error('isi rilis tidak cocok dengan manifest');
      const cards = parseRelease(JSON.parse(new TextDecoder().decode(bytes)));
      list!.replaceChildren(...cards.map(renderCard));
      setState(cards.length ? 'ready' : 'empty');
    } catch (error) {
      console.warn('[berita] feed gagal dimuat:', error);
      list!.replaceChildren();
      setState('error');
    } finally {
      loading = false;
    }
    void loadStatus();
  }

  retry.addEventListener('click', () => void load());
  void load();
}

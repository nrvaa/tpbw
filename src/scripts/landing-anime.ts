// Animasi landing dengan anime.js v4 (dibundel dari npm, bukan CDN).
// Semua elemen merujuk ke tema survei/pemetaan:
// - background kontur: tergambar sekali dari pusat cekungan ke luar, lalu diam; hanya bergeser
//   sedikit mengikuti kursor (transform satu layer, tanpa gambar ulang garis);
// - reticle juru ukur: muncul hanya di atas plot, membaca koordinat asli dari proyeksi plot dan
//   menyorot titik SPPG terdekat. Di luar plot kursor bawaan tetap dipakai, karena kursor buatan
//   selalu tertinggal satu frame dan membuat seluruh halaman terasa lambat;
// - judul hero: huruf naik dari balik garis; angka statistik menghitung naik saat terlihat.
// Tidak ada animasi yang berulang terus: animasi tanpa akhir memakan GPU tanpa memberi informasi.
// Reduced motion: tidak ada yang dijalankan (konten statis tetap utuh). Layar sentuh: tanpa
// reticle dan parallax kursor.
import { animate, createAnimatable, createDrawable, splitText, stagger } from 'animejs';

const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;

export function initLandingAnime() {
  if (reduce()) return;
  initBackground();
  initHeadline();
  initCountUp();
  if (finePointer()) initReticle();
}

// ---- Background kontur ----
function initBackground() {
  const bg = document.querySelector<HTMLElement>('.lp-bg');
  const svg = bg?.querySelector<SVGSVGElement>('svg');
  const rings = bg ? [...bg.querySelectorAll<SVGPathElement>('path')] : [];
  if (!bg || !svg || !rings.length) return;

  // Tergambar dari ring terdalam (pusat cekungan) ke luar, sekali saat halaman dibuka.
  // Dibuat singkat karena berjalan bersamaan dengan animasi judul dan plot.
  bg.classList.add('is-drawing');
  animate(createDrawable(rings), {
    draw: ['0 0', '0 1'],
    duration: 1100,
    delay: stagger(25),
    ease: 'inOut(3)',
    onComplete: () => bg.classList.remove('is-drawing'),
  });

  // Parallax kursor: layer bergeser maks ±18px berlawanan arah kursor.
  if (finePointer()) {
    const drift = createAnimatable(bg, { x: 1400, y: 1400, ease: 'out(4)' });
    window.addEventListener('pointermove', e => {
      const nx = e.clientX / window.innerWidth - 0.5;
      const ny = e.clientY / window.innerHeight - 0.5;
      drift.x(-nx * 36);
      drift.y(-ny * 36);
    }, { passive: true });
  }
}

// ---- Judul hero: huruf naik dari balik garis tiap kata ----
function initHeadline() {
  const h1 = document.querySelector<HTMLElement>('#judul');
  if (!h1) return;
  const split = splitText(h1, { words: { wrap: 'clip' }, chars: true });
  h1.classList.add('is-split');
  animate(split.chars, {
    y: ['110%', '0%'],
    opacity: [0, 1],
    duration: 900,
    delay: stagger(22, { start: 150 }),
    ease: 'out(4)',
  });
}

// ---- Angka menghitung naik saat pertama terlihat ----
function initCountUp() {
  const els = [...document.querySelectorAll<HTMLElement>('[data-count]')];
  if (!els.length || !('IntersectionObserver' in window)) return;
  const run = (el: HTMLElement) => {
    const end = Number(el.dataset.count);
    if (!Number.isFinite(end) || end === 0) return;
    const state = { v: 0 };
    el.textContent = '0';
    animate(state, {
      v: end,
      duration: 1400,
      ease: 'out(3)',
      onUpdate: () => { el.textContent = String(Math.round(state.v)); },
    });
  };
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      run(e.target as HTMLElement);
    });
  }, { threshold: 0.6 });
  els.forEach(el => io.observe(el));
}

// ---- Reticle juru ukur di atas plot (hanya perangkat mouse) ----
// Listener dipasang di plot saja, jadi menggerakkan mouse di bagian lain halaman tidak
// menjalankan kode apa pun. Di atas plot kursor bawaan disembunyikan (kelas has-reticle) dan
// reticle menjadi kursornya; posisinya ditulis langsung di event, tanpa menunggu frame berikutnya.
function initReticle() {
  const reticle = document.querySelector<HTMLElement>('.lp-reticle');
  const readout = reticle?.querySelector<HTMLElement>('.lp-reticle-readout');
  const plot = document.querySelector<SVGSVGElement>('.lp-plot svg');
  const proj = plot?.dataset.proj ? JSON.parse(plot.dataset.proj) : null;
  if (!reticle || !readout || !plot || !proj) return;

  plot.classList.add('has-reticle');
  const circles = [...plot.querySelectorAll<SVGCircleElement>('circle')].map(c => ({
    el: c, x: Number(c.getAttribute('cx')), y: Number(c.getAttribute('cy')),
  }));
  let near: SVGCircleElement | null = null;
  let rect: DOMRect | null = null;

  const setNear = (c: SVGCircleElement | null) => {
    if (c === near) return;
    near?.classList.remove('is-near');
    c?.classList.add('is-near');
    near = c;
  };

  plot.addEventListener('pointerenter', () => {
    rect = plot.getBoundingClientRect();
    reticle.classList.add('is-on', 'is-plot');
  });
  plot.addEventListener('pointerleave', () => {
    reticle.classList.remove('is-on', 'is-plot');
    setNear(null);
  });
  // Ukuran plot berubah saat scroll/resize; diukur ulang di event berikutnya.
  const stale = () => { rect = null; };
  window.addEventListener('scroll', stale, { passive: true });
  window.addEventListener('resize', stale);

  plot.addEventListener('pointermove', e => {
    reticle.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
    const r = rect ?? (rect = plot.getBoundingClientRect());

    // Balik proyeksi ke lintang/bujur asli dan sorot titik terdekat (radius 14px).
    const k = proj.w / r.width;
    const x = (e.clientX - r.left) * k;
    const y = (e.clientY - r.top) * k;
    const lat = proj.maxLat - (y - proj.pad) / proj.scale;
    const lng = proj.minLng + (x - proj.pad) / (proj.kx * proj.scale);
    readout.textContent = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    let best: SVGCircleElement | null = null;
    let bestD = (14 * k) ** 2;
    for (const c of circles) {
      const d = (c.x - x) ** 2 + (c.y - y) ** 2;
      if (d < bestD) { bestD = d; best = c.el; }
    }
    setNear(best);
  }, { passive: true });
}

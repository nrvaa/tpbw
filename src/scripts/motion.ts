// Pasangan dari src/styles/motion.css. Dipakai landing (/) dan dashboard (/peta).

export const prefersMotion = () =>
  'IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Tandai elemen [data-reveal] dengan .is-in saat pertama kali masuk layar.
// threshold 0: elemen yang lebih tinggi dari layar (direktori ratusan kartu) tetap terpicu.
// Dengan rasio > 0, elemen setinggi itu tidak pernah mencapai rasionya dan tidak pernah muncul.
export function initReveal() {
  document.documentElement.classList.add('reveal-ready');
  const els = document.querySelectorAll<HTMLElement>('[data-reveal]');
  if (!prefersMotion()) {
    els.forEach(el => el.classList.add('is-in'));
    return;
  }
  const io = new IntersectionObserver(
    entries => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      }
    },
    { rootMargin: '0px 0px -10% 0px', threshold: 0 },
  );
  els.forEach(el => io.observe(el));
}

// Jalankan cb sekali saat el terlihat (dipakai agar animasi grafik terjadi saat dilihat, bukan di luar layar).
export function whenVisible(el: Element | null, cb: () => void) {
  if (!el || !prefersMotion()) return cb();
  const io = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) {
      io.disconnect();
      cb();
    }
  }, { rootMargin: '0px 0px -10% 0px', threshold: 0 });
  io.observe(el);
}


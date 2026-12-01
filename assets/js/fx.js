/* ============================================================
   fx.js —— 夜空粒子、墨点光标、步骤墨条、灵感动效
   ============================================================ */

const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* ---------------- 雪 / 墨点粒子 ---------------- */
function startCanvas(canvas) {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  let w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
  let raf = 0, running = true;
  let parts = [];

  const build = () => {
    w = canvas.clientWidth || window.innerWidth;
    h = canvas.clientHeight || window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.min(90, Math.round(w * h / 22000));
    parts = Array.from({ length: n }, () => spawn(true));
  };

  function spawn(init) {
    const kind = Math.random() < 0.72 ? 'snow' : 'ink';
    return {
      x: Math.random() * w,
      y: init ? Math.random() * h : -12,
      r: kind === 'snow' ? 0.8 + Math.random() * 2.1 : 0.7 + Math.random() * 1.4,
      vy: kind === 'snow' ? 0.16 + Math.random() * 0.5 : 0.1 + Math.random() * 0.3,
      vx: -0.22 + Math.random() * 0.44,
      a: 0.12 + Math.random() * (kind === 'snow' ? 0.5 : 0.3),
      ph: Math.random() * Math.PI * 2,
      kind,
    };
  }

  function tick(t) {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      p.ph += 0.008;
      p.x += p.vx + Math.sin(p.ph) * 0.28;
      p.y += p.vy;
      if (p.y > h + 12 || p.x < -20 || p.x > w + 20) parts[i] = spawn(false);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      if (p.kind === 'snow') {
        ctx.fillStyle = `rgba(240,236,222,${p.a})`;
      } else {
        ctx.fillStyle = `rgba(217,66,60,${p.a * 0.8})`;
      }
      ctx.fill();
      if (p.kind === 'snow' && p.r > 2.2) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 2.6, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(240,236,222,${p.a * 0.08})`;
        ctx.fill();
      }
    }
    if (running) raf = requestAnimationFrame(tick);
  }

  build();
  raf = requestAnimationFrame(tick);

  const onResize = () => { build(); };
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running) raf = requestAnimationFrame(tick);
    else cancelAnimationFrame(raf);
  });

  return () => { running = false; cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); };
}

/* ---------------- 墨点光标 ---------------- */
function inkCursor(el) {
  if (!el || matchMedia('(hover: none)').matches) return;
  let tx = 0, ty = 0, cx = 0, cy = 0, on = false, idle = 0;
  window.addEventListener('pointermove', (e) => {
    tx = e.clientX; ty = e.clientY;
    if (!on) { on = true; }
    el.classList.add('is-on');
    clearTimeout(idle);
    idle = setTimeout(() => el.classList.remove('is-on'), 1400);
    el.classList.toggle('is-hot', !!e.target.closest('button, .style-card, .lib-item, .page-card, a, .thumb'));
  }, { passive: true });
  window.addEventListener('pointerleave', () => el.classList.remove('is-on'));
  window.addEventListener('blur', () => el.classList.remove('is-on'));
  const loop = () => {
    cx += (tx - cx) * 0.18;
    cy += (ty - cy) * 0.18;
    el.style.transform = `translate(${cx}px, ${cy}px) translate(-50%,-50%)`;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

/* ---------------- 步骤墨条 ---------------- */
export function moveStepInk(host, index) {
  const ink = host?.querySelector('.steps-ink');
  const btn = host?.querySelectorAll('.step')[index];
  if (!ink || !btn) return;
  ink.style.left = btn.offsetLeft + 'px';
  ink.style.width = btn.offsetWidth + 'px';
}

/* ---------------- 按钮光斑跟随 ---------------- */
function magnetRipple() {
  document.addEventListener('pointermove', (e) => {
    const btn = e.target.closest?.('.btn');
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    btn.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100) + '%');
    btn.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100) + '%');
  }, { passive: true });
  document.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest?.('.btn');
    if (!btn) return;
    btn.animate?.(
      [{ transform: 'scale(1)' }, { transform: 'scale(.965)' }, { transform: 'scale(1)' }],
      { duration: 220, easing: 'cubic-bezier(.2,.9,.25,1.12)' }
    );
  }, { passive: true });
}

/* ---------------- 滚动显现 ---------------- */
export function observeReveal(root = document) {
  if (!('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
    });
  }, { threshold: 0.12 });
  root.querySelectorAll('.reveal:not(.is-in)').forEach((el) => io.observe(el));
}

/* ---------------- 入场编排 ---------------- */
export function boot() {
  const el = document.getElementById('boot');
  if (!el) return;
  const finish = () => {
    el.classList.add('is-done');
    document.body.classList.add('is-ready');
    setTimeout(() => el.remove(), 900);
  };
  const seen = sessionStorage.getItem('bdmx.booted');
  if (seen || reduce()) { el.remove(); document.body.classList.add('is-ready'); return; }
  sessionStorage.setItem('bdmx.booted', '1');
  setTimeout(finish, 1750);
  el.addEventListener('click', finish, { once: true });
}

export function setMotion(on) {
  document.body.classList.toggle('no-motion', !on);
}

export function initFx() {
  const canvas = document.getElementById('fxCanvas');
  const stop = startCanvas(canvas);
  inkCursor(document.getElementById('inkCursor'));
  magnetRipple();
  boot();
  return stop;
}

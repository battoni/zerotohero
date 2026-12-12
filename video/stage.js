/* Page-side runtime of the Zero to Hero launch video. Injected at document start into the app
   (the demo build, served locally), before any of the app's own code runs.

   One clock: `__v.now` (ms, local to the scene). Nothing in the page reads real time:
   - Date is frozen at the world's NOW (world.mjs) plus the scene clock, so "há 2 dias", the
     greeting and the finish forecast are the same on every render;
   - setTimeout / setInterval are replaced by virtual timers that fire from `seek()`;
   - every animation (ours, and the app's own CSS animations and transitions) is paused the
     moment it exists and its currentTime is set from the clock on each frame;
   - taps, typing and scrolls are timed events; scrolls are tweens evaluated per frame.
   The overlay (captions, the tap, the cover) is a manual popover, raised again above any modal
   <dialog> the app opens, so it stays in the top layer.
   `seek(t)` only moves forward. */
(() => {
  const V = (window.__v = { fires: 0, now: 0, timers: [], seq: 0, events: [], ei: 0, tweens: [], dur: 0, adoptAt: 0, live: false });

  /* The browser reaches the local server under the public host name over plain http (render.mjs),
     which is not a secure context, so crypto.randomUUID is missing: the same thing, from getRandomValues. */
  if (!crypto.randomUUID) crypto.randomUUID = () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));

  /* ---------- frozen time ---------- */
  const T0 = window.__vT0;
  const RealDate = Date;
  class VDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(T0 + V.now); }
    static now() { return T0 + V.now; }
  }
  window.Date = VDate;

  /* ---------- virtual timers (from setup on; before it, the app's start-up runs in real time) ---------- */
  const realSet = window.setTimeout.bind(window), realClear = window.clearTimeout.bind(window);
  const realSetI = window.setInterval.bind(window), realClearI = window.clearInterval.bind(window);
  const addTimer = (fn, ms, every) => {
    const id = 1e9 + ++V.seq;
    V.timers.push({ id, at: V.now + Math.max(0, +ms || 0), fn, every });
    return id;
  };
  window.setTimeout = (fn, ms, ...a) => (V.live ? addTimer(() => fn(...a), ms, 0) : realSet(fn, ms, ...a));
  window.setInterval = (fn, ms, ...a) => (V.live ? addTimer(() => fn(...a), ms, Math.max(1, +ms || 1)) : realSetI(fn, ms, ...a));
  window.clearTimeout = (id) => { if (id > 1e9) V.timers = V.timers.filter((x) => x.id !== id); else realClear(id); };
  window.clearInterval = (id) => { if (id > 1e9) V.timers = V.timers.filter((x) => x.id !== id); else realClearI(id); };
  const nextTimer = () => V.timers.reduce((m, x) => (!m || x.at < m.at || (x.at === m.at && x.id < m.id) ? x : m), null);

  /* ---------- helpers ---------- */
  const sel = (s) => (s.startsWith('t:') ? `[data-testid="${s.slice(2)}"]` : s);
  const all = (s) => [...document.querySelectorAll(sel(s))].filter((el) => el.getClientRects().length);
  const one = (s) => all(s)[0] || null;
  const need = (s) => { const el = one(s); if (!el) throw new Error(`[${V.id}] nothing visible matches ${s} (data-testid hook missing?) at ${V.now} ms`); return el; };
  const EASE = 'cubic-bezier(.2,.7,.2,1)';
  const KF = {
    in: { kf: [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], dur: 520, easing: EASE, fill: 'both' },
    fade: { kf: [{ opacity: 0 }, { opacity: 1 }], dur: 420, easing: 'ease-out', fill: 'both' },
    out: { kf: [{ opacity: 1 }, { opacity: 0 }], dur: 300, easing: 'ease-in', fill: 'forwards' },
  };
  const anim = (el, kf, o, born) => {
    const a = el.animate(kf, { duration: o.dur, easing: o.easing || 'linear', fill: o.fill || 'both' });
    a.pause(); a.__born = born;
    return a;
  };
  const preset = (el, name, born, dur) => { const p = KF[name]; return anim(el, p.kf, { ...p, dur: dur || p.dur }, born); };
  const adopt = (born = V.now) => {
    void document.documentElement.offsetHeight;
    for (const a of document.getAnimations()) if (a.__born === undefined) { a.__born = born; a.pause(); }
  };
  /* keep the overlay above any modal dialog: re-entering the top layer puts it last */
  let opened = false;
  new MutationObserver((ms) => { if (ms.some((m) => m.target.tagName === 'DIALOG' && m.target.open)) opened = true; })
    .observe(document, { subtree: true, attributes: true, attributeFilter: ['open'] });
  const raise = () => {
    if (!opened) return;
    opened = false;
    const r = document.getElementById('v'); if (r) { r.hidePopover(); r.showPopover(); }
  };

  /* ---------- timed events ---------- */
  const DO = {
    /* the tap indicator appears, closes in, and the tap acts 600 ms later (on the clock) */
    tap(e) {
      const el = need(e.sel);
      const r = el.getBoundingClientRect();
      const ring = document.createElement('i'); ring.className = 'v-ring';
      ring.style.left = r.left + r.width * (e.x ?? 0.5) + 'px'; ring.style.top = r.top + r.height * (e.y ?? 0.5) + 'px';
      document.getElementById('v-taps').appendChild(ring);
      anim(ring, [
        { opacity: 0, transform: 'scale(1.5)' }, { opacity: 1, transform: 'scale(1)', offset: 0.35 },
        { opacity: 1, transform: 'scale(1)', offset: 0.6 }, { opacity: 0.9, transform: 'scale(.6)', offset: 0.72 }, { opacity: 0, transform: 'scale(.5)' },
      ], { dur: 850, easing: 'ease-out' }, V.now);
      addTimer(() => { const t = need(e.sel); if (e.focus) t.focus(); else t.click(); }, 600, 0);
    },
    click(e) { need(e.sel).click(); },
    type(e) {
      const per = e.per || 90;
      for (let i = 1; i <= e.text.length; i++) addTimer(() => {
        const el = need(e.sel);
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, e.text.slice(0, i));
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, i * per, 0);
    },
    /* a scroll with a duration of our choosing: `to` in px, or `sel` brought to `align` of the viewport */
    scroll(e) {
      const box = e.in ? need(e.in) : null;
      const view = box ? box.clientHeight : innerHeight;
      const from = box ? box.scrollTop : scrollY;
      const max = (box ? box.scrollHeight : document.scrollingElement.scrollHeight) - view;
      let to = e.to;
      if (e.sel) {
        const r = need(e.sel).getBoundingClientRect(), top = box ? box.getBoundingClientRect().top : 0;
        to = from + (r.top - top) + r.height / 2 - view * (e.align ?? 0.4);
      }
      to = Math.max(0, Math.min(max, to));
      V.tweens.push({ at: V.now, dur: (e.dur || 1) * 1000, from, to, in: e.in || null });
    },
  };
  /* eased in and out, gently: a smootherstep */
  const ease = (k) => k * k * k * (k * (6 * k - 15) + 10);

  /* ---------- scene setup ---------- */
  V.setup = (sc) => {
    V.id = sc.id; V.dur = sc.dur * 1000; V.now = 0; V.live = true;
    const root = document.createElement('div'); root.id = 'v'; root.popover = 'manual';
    root.innerHTML = `<div id="v-board"${sc.board ? '' : ' hidden'}>${sc.board || ''}</div><div id="v-caps"></div><div id="v-taps"></div><div id="v-cover"></div>`;
    document.body.appendChild(root);
    root.showPopover();
    document.documentElement.classList.add('v-on');
    const ms = (s) => Math.round(s * 1000);
    for (const c of sc.clips || []) {
      const els = c.all ? all(c.sel) : [need(c.sel)];
      els.forEach((el, i) => {
        const lag = ms((c.stagger || 0) * i);
        if (c.in != null) preset(el, c.kind || 'in', ms(c.in) + lag);
        if (c.out != null) preset(el, 'out', ms(c.out));
        if (c.kf) anim(el, c.kf, { dur: c.dur, easing: c.easing, fill: c.fill }, ms(c.at) + lag);
      });
    }
    const caps = document.getElementById('v-caps');
    for (const c of sc.caps || []) {
      const d = document.createElement('div'); d.className = 'v-cap';
      const s = document.createElement('span'); s.textContent = c.text; d.appendChild(s); caps.appendChild(d);
      /* hard rule: at most two lines */
      const cs = getComputedStyle(s);
      const n = Math.round((s.getBoundingClientRect().height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / parseFloat(cs.lineHeight));
      if (n > 2) throw new Error(`[${V.id}] caption takes ${n} lines: ${c.text}`);
      preset(d, 'in', ms(c.at), 420); preset(d, 'out', ms(c.until), 300);
    }
    const cover = document.getElementById('v-cover');
    if (!sc.first) anim(cover, [{ opacity: 1 }, { opacity: 0 }], { dur: 400, easing: 'ease-out', fill: 'both' }, 0);
    if (!sc.last) anim(cover, [{ opacity: 0 }, { opacity: 1 }], { dur: 320, easing: 'ease-in', fill: 'forwards' }, V.dur - 320);
    V.events = (sc.events || []).map((e) => ({ ...e, at: ms(e.at) })).sort((a, b) => a.at - b.at);
    V.ei = 0;
    /* what the app was already playing when the scene starts (e.g. the bell's ring) plays from `adoptAt` */
    adopt(ms(sc.adoptAt || 0));
    return { caps: (sc.caps || []).length, events: V.events.length };
  };

  /* ---------- the frame ---------- */
  V.seek = (t) => {
    if (t < V.now) throw new Error('the clock only moves forward');
    for (;;) {
      const e = V.events[V.ei], tm = nextTimer();
      const te = e ? e.at : Infinity, tt = tm ? tm.at : Infinity;
      if (Math.min(te, tt) > t) break;
      if (tt <= te) {
        V.now = tt;
        if (tm.every) tm.at += tm.every; else V.timers = V.timers.filter((x) => x !== tm);
        V.fires++; tm.fn();
      } else { V.now = te; V.ei++; V.fires++; DO[e.do](e); }
      adopt();
    }
    V.now = t;
    for (const tw of V.tweens) {
      if (tw.done) continue;
      const k = Math.min(1, (t - tw.at) / tw.dur), y = tw.from + (tw.to - tw.from) * ease(k);
      if (tw.in) need(tw.in).scrollTop = y; else scrollTo(0, y);
      if (k >= 1) tw.done = true;
    }
    adopt();
    raise();
    for (const a of document.getAnimations()) a.currentTime = t - a.__born;
  };
  /* after the app's own async work of a frame (a route change, a repository call) settles */
  V.settle = () => { adopt(); raise(); for (const a of document.getAnimations()) a.currentTime = V.now - a.__born; };
})();

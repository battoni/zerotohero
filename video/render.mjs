/* Renders the Zero to Hero launch video, frame by frame. See README.md.

     node render.mjs                     every frame, the music, and zerotohero.mp4
     node render.mjs --table             the scene timing table (markdown)
     node render.mjs --pacing            the caption timing table, checked against the pacing rules
     node render.mjs --still 1.5,40      stills at those seconds of the whole video → out/stills/
     node render.mjs --stills            a still at the middle of every caption → out/stills/
     node render.mjs --scene marco       only those scenes' frames (then --mux)
     node render.mjs --mux               only music + ffmpeg, from the frames already in out/frames/
     node render.mjs --track 5           which bed of tracks/tracks.py (default 9)
     node render.mjs --mux --out out/x.mp4   write the video somewhere else (a preview)
     node render.mjs --contrast          measures the text pairs the video uses
     node render.mjs --jobs 4            scenes rendered at once

   The app must be running in demo mode on 127.0.0.1:PORT (default 3118), see README.md.
   The capture is deterministic: Chromium never plays anything. For each frame the page's clock
   is set (stage.js), the events due are fired, and a screenshot is taken. */
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FPS, SIZE, SCHEME, SCENES, TAP_ACT } from './timeline.mjs';
import { buildWorld, KEY, NOW } from './world.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/* the app runs locally (PORT, default 3118); the browser reaches it under the public host name,
   so the share dialog's link reads zerotohero.battoni.dev and not localhost. Nothing leaves the machine. */
const PORT = process.env.PORT || '3118';
const HOST = 'zerotohero.battoni.dev';
const BASE = `http://${HOST}`;
const LAUNCH = { args: [`--host-resolver-rules=MAP ${HOST}:80 127.0.0.1:${PORT}`] };
const OUT = path.join(HERE, 'out');
const FRAMES = path.join(OUT, 'frames');
const TRACK = 9; // "Folk esperançoso", chosen by the owner for v2 (v1 had 10, "Eletrônico suave")
const PAPER = '0xf2f1fa'; // --bg, for the closing fade (ffmpeg takes no CSS token)

const args = process.argv.slice(2);
const flag = (n) => args.includes('--' + n);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i > -1 ? args[i + 1] : d; };
const list = (n) => (opt(n, '') || '').split(',').filter(Boolean);

/* ---------- the timeline, in frames ---------- */
let f0 = 0;
const scenes = SCENES.map((s, i) => {
  const frames = Math.round(s.dur * FPS);
  if (Math.abs(frames - s.dur * FPS) > 1e-6) throw new Error(`${s.id}: ${s.dur}s is not a whole number of frames`);
  const o = { ...s, i, frames, start: f0, first: i === 0, last: i === SCENES.length - 1 };
  f0 += frames;
  return o;
});
const TOTAL = f0, SECONDS = TOTAL / FPS;
const clock = (s) => `${String(Math.floor(s / 60))}:${(s % 60).toFixed(1).padStart(4, '0')}`;

function table() {
  const rows = ['| # | Parte | Cena | Início | Duração | O que aparece |', '| --- | --- | --- | --- | --- | --- |'];
  scenes.forEach((s) => rows.push(`| ${s.i} | ${s.group} | \`${s.id}\` | ${clock(s.start / FPS)} | ${s.dur.toFixed(1)} s | ${s.what} |`));
  return rows.join('\n') + `\n\nTotal: ${SECONDS.toFixed(1)} s (${TOTAL} frames at ${FPS} fps).`;
}

/* ---------- pacing: the owner's hard rules, checked on the timeline ---------- */
function captions() {
  const out = [];
  for (const s of scenes) {
    const t0 = s.start / FPS;
    for (const c of s.caps || []) out.push({ s, text: c.text, at: c.at, until: c.until, g0: t0 + c.at, g1: t0 + c.until, board: false });
    for (const [a, u, text] of s.boardCaps || []) out.push({ s, text, at: a, until: u, g0: t0 + a, g1: t0 + u, board: true });
  }
  return out;
}
function pacing() {
  const bad = [];
  const changes = (s) => {
    const c = [{ t: 0, what: 'scene start' }, { t: s.dur, what: 'scene end' }];
    if (s.adoptAt) c.push({ t: s.adoptAt, what: 'app animation' });
    for (const e of s.events || []) {
      if (e.do === 'tap') c.push({ t: e.at + TAP_ACT, what: `tap ${e.sel}`, tap: true });
      if (e.do === 'scroll') c.push({ t: e.at, what: 'scroll start' }, { t: e.at + e.dur, what: 'scroll end' });
      if (e.do === 'type') c.push({ t: e.at, what: 'typing start' }, { t: e.at + e.text.length * (e.per || 90) / 1000, what: 'typing end' });
    }
    return c.sort((a, b) => a.t - b.t);
  };
  const rows = ['| Legenda | Cena | Início | Fim | Segundos | Verificação |', '| --- | --- | --- | --- | --- | --- |'];
  for (const c of captions()) {
    const len = c.until - c.at, notes = [];
    const min = c.board ? 6 : 5;
    if (len < min - 1e-6) notes.push(`< ${min} s`);
    if (!c.board) for (const x of changes(c.s)) {
      for (const [k, v] of [['entra', c.at], ['sai', c.until]]) if (Math.abs(x.t - v) < 1.5 - 1e-6) notes.push(`${k} a ${Math.abs(x.t - v).toFixed(2)} s de ${x.what}`);
    }
    if (notes.length) bad.push(c.text);
    rows.push(`| ${c.text} | \`${c.s.id}\` | ${clock(c.g0)} | ${clock(c.g1)} | ${len.toFixed(1)} | ${notes.length ? 'FALHA: ' + notes.join('; ') : 'ok'} |`);
  }
  /* a tap holds 1.5 s before anything else changes */
  const holds = [];
  for (const s of scenes) {
    const ch = changes(s);
    const next = [...ch.map((x) => x.t), ...(s.events || []).map((e) => e.at), ...(s.caps || []).flatMap((c) => [c.at, c.until])];
    for (const x of ch.filter((y) => y.tap)) {
      const n = Math.min(...next.filter((t) => t > x.t + 1e-6));
      const ok = n - x.t >= 1.5 - 1e-6;
      if (!ok) bad.push(`${s.id} ${x.what}`);
      holds.push(`| \`${s.id}\` | ${x.what} | ${x.t.toFixed(1)} s | ${(n - x.t).toFixed(1)} s | ${ok ? 'ok' : 'FALHA'} |`);
    }
    for (const e of (s.events || []).filter((y) => y.do === 'type')) holds.push(`| \`${s.id}\` | typing "${e.text}" | ${e.at.toFixed(1)} s | ${(1000 / (e.per || 90)).toFixed(1)} car/s | ${1000 / (e.per || 90) >= 10 && 1000 / (e.per || 90) <= 12 ? 'ok' : 'FALHA'} |`);
  }
  console.log(rows.join('\n'));
  console.log('\n| Cena | Toque | Age em | Pausa até a próxima mudança | Verificação |\n| --- | --- | --- | --- | --- |\n' + holds.join('\n'));
  console.log(`\nTotal ${SECONDS.toFixed(1)} s. ${bad.length ? 'FALHAS: ' + bad.length : 'Todas as regras de ritmo passam.'}`);
  if (bad.length) process.exitCode = 1;
}

/* ---------- the browser ---------- */
const CSS = fs.readFileSync(path.join(HERE, 'stage.css'), 'utf8');
const cookies = [
  { name: 'zth_demo', value: '%221%22', url: BASE }, // useCookie stores JSON: "1"
  { name: 'zth_locale', value: 'pt-BR', url: BASE },
];
async function context(browser, state, { stage = true } = {}) {
  const ctx = await browser.newContext({
    baseURL: BASE, viewport: { width: SIZE.width, height: SIZE.height }, deviceScaleFactor: SIZE.scale,
    colorScheme: SCHEME, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', reducedMotion: 'no-preference',
  });
  await ctx.addCookies(cookies);
  await ctx.addInitScript((t0) => { window.__vT0 = t0; }, NOW);
  await ctx.addInitScript({ path: path.join(HERE, 'stage.js') });
  await ctx.addInitScript(({ css, key, state, stage }) => {
    if (!sessionStorage.getItem('v-seeded')) { localStorage.setItem(key, state); sessionStorage.setItem('v-seeded', '1'); }
    if (!stage) return;
    const put = () => { const s = document.createElement('style'); s.id = 'v-css'; s.textContent = css; document.head.appendChild(s); };
    if (document.head) put();
    else new MutationObserver((_, o) => { if (document.head) { put(); o.disconnect(); } }).observe(document, { childList: true, subtree: true });
  }, { css: CSS, key: KEY, state, stage });
  return ctx;
}
/* the state a scene starts from: the world, what its prep did in the real app, and who is signed in */
async function stateFor(browser, s) {
  let state = buildWorld();
  if (s.prep) {
    const ctx = await context(browser, JSON.stringify(state), { stage: false });
    const page = await ctx.newPage();
    await s.prep(page);
    const raw = await page.evaluate((k) => localStorage.getItem(k), KEY);
    await ctx.close();
    if (!raw) throw new Error(`${s.id}: the prep left no saved state`);
    state = JSON.parse(raw);
  }
  state.meId = s.me || 'u-alex';
  return state;
}
async function open(browser, s) {
  const ctx = await context(browser, JSON.stringify(await stateFor(browser, s)));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(s.route, { waitUntil: 'networkidle' });
  const at = new URL(page.url()).pathname;
  if (at !== s.route) throw new Error(`${s.id}: asked for ${s.route}, the app went to ${at}`);
  await page.evaluate(async () => {
    await Promise.all(['400', '500', '600', '700', '800', '900'].map((w) => document.fonts.load(`${w} 16px Figtree`)).concat(document.fonts.load('500 16px "IBM Plex Mono"')));
    await document.fonts.ready;
  });
  await page.waitForTimeout(400);
  const { board, clips, caps, events, id, dur, first, last, adoptAt } = s;
  await page.evaluate((sc) => window.__v.setup(sc), { board, clips, caps, events, id, dur, first, last, adoptAt });
  return { ctx, page, errors };
}
/* one frame: the clock moves, then the app's own async work (a route, a repository call) settles */
async function seek(page, f) {
  const fired = await page.evaluate((t) => { const n = window.__v.fires; window.__v.seek(t); return window.__v.fires !== n; }, (f * 1000) / FPS);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  if (fired) { await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(120); }
  await page.evaluate(() => window.__v.settle());
}
const check = (s, errors) => { if (errors.length) throw new Error(`${s.id}: ${errors.join(' | ')}`); };

async function renderScene(browser, s) {
  const { ctx, page, errors } = await open(browser, s);
  for (let f = 0; f < s.frames; f++) {
    try { await seek(page, f); }
    catch (e) { throw new Error(`${e.message}\napp errors: ${errors.join(' | ') || 'none'}`, { cause: e }); }
    await page.screenshot({ path: path.join(FRAMES, String(s.start + f).padStart(6, '0') + '.png'), type: 'png' });
    check(s, errors);
  }
  await ctx.close();
  console.log(`  ${s.id}: ${s.frames} frames`);
}
async function stills(browser, secs) {
  fs.mkdirSync(path.join(OUT, 'stills'), { recursive: true });
  const want = secs.map((sec) => { const g = Math.min(TOTAL - 1, Math.round(sec * FPS)); return { g, s: scenes.findLast((x) => x.start <= g) }; });
  const files = [];
  for (const s of scenes) {
    const mine = want.filter((w) => w.s === s).sort((a, b) => a.g - b.g);
    if (!mine.length) continue;
    const { ctx, page, errors } = await open(browser, s);
    let f = 0;
    for (const w of mine) {
      try { for (; f <= w.g - s.start; f++) await seek(page, f); }
      catch (e) { throw new Error(`${e.message}\napp errors: ${errors.join(' | ') || 'none'}\npage: ${(await page.evaluate(() => document.body.innerText)).slice(0, 400)}`, { cause: e }); }
      check(s, errors);
      const file = path.join(OUT, 'stills', `${(w.g / FPS).toFixed(2).padStart(6, '0')}-${s.id}.png`);
      await page.screenshot({ path: file, type: 'png' });
      files.push(file);
      console.log(file);
    }
    await ctx.close();
  }
  return files;
}

/* ---------- contrast ---------- */
async function contrast(browser) {
  const { ctx, page } = await open(browser, scenes[0]);
  const pairs = [
    ['ink', 'bg', 4.5, 'frases dos quadros'], ['muted', 'bg', 4.5, 'texto de apoio, crédito'], ['violet', 'bg', 4.5, 'o endereço no fecho'],
    ['on-color', 'violet', 4.5, 'legendas'], ['violet', 'surface', 3, 'anel do toque sobre um cartão'],
  ];
  const hex = await page.evaluate((names) => Object.fromEntries(names.map((n) => [n, getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim()])), [...new Set(pairs.flatMap((p) => p.slice(0, 2)))]);
  await ctx.close();
  const lum = (h) => { if (h.length === 4) h = '#' + [...h.slice(1)].map((x) => x + x).join(''); const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  let bad = 0;
  console.log(`| Par (${SCHEME}) | Uso | Contraste | Mínimo |\n| --- | --- | --- | --- |`);
  for (const [a, b, min, use] of pairs) {
    const [x, y] = [lum(hex[a]), lum(hex[b])].sort((m, n) => n - m), r = (x + 0.05) / (y + 0.05);
    if (r < min) bad++;
    console.log(`| \`--${a}\` ${hex[a]} sobre \`--${b}\` ${hex[b]} | ${use} | ${r.toFixed(2)}:1 | ${min}:1${r < min ? ' FALHA' : ''} |`);
  }
  if (bad) process.exitCode = 1;
}

/* ---------- music and ffmpeg ---------- */
function run(cmd, a, o = {}) {
  const r = spawnSync(cmd, a, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', ...o });
  if (r.status !== 0) throw new Error(`${cmd} failed:\n${(r.stderr || '').split('\n').slice(-12).join('\n')}`);
  return r.stdout;
}
function music(n) {
  const dir = path.join(OUT, 'music');
  fs.mkdirSync(dir, { recursive: true });
  const find = () => fs.readdirSync(dir).find((f) => f.startsWith(String(n).padStart(2, '0') + '-') && f.endsWith('.wav'));
  const stamp = path.join(dir, `.len-${n}`), len = SECONDS.toFixed(1); // the bed is composed to end with the video
  if (!find() || !fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== len) {
    for (const f of fs.readdirSync(dir)) if (f.startsWith(String(n).padStart(2, '0') + '-')) fs.rmSync(path.join(dir, f));
    console.log(run('python3', [path.join(HERE, 'tracks', 'tracks.py'), len, String(n)], { cwd: dir }).trim());
    fs.writeFileSync(stamp, len);
  }
  return path.join(dir, find());
}
function mux(n, file) {
  const have = fs.readdirSync(FRAMES).filter((f) => f.endsWith('.png')).length;
  if (have !== TOTAL) throw new Error(`out/frames has ${have} frames, the timeline has ${TOTAL}: render everything first`);
  const wav = music(n), d = SECONDS;
  run('ffmpeg', ['-y', '-framerate', String(FPS), '-i', path.join(FRAMES, '%06d.png'), '-i', wav,
    '-filter_complex',
    `[0:v]scale=in_range=full:out_range=tv:out_color_matrix=bt709,fade=t=out:st=${(d - 1.2).toFixed(3)}:d=1.2:color=${PAPER},format=yuv420p[v];` +
    `[1:a]afade=t=in:st=0:d=0.5,afade=t=out:st=${(d - 3.5).toFixed(3)}:d=3.5[a]`,
    '-map', '[v]', '-map', '[a]', '-t', d.toFixed(3), '-r', String(FPS),
    '-c:v', 'libx264', '-crf', '17', '-preset', 'slow', '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', file]);
  console.log(`${path.relative(HERE, file)}: ${(fs.statSync(file).size / 1e6).toFixed(1)} MB, ${d.toFixed(1)} s, bed ${path.basename(wav)}`);
}

/* ---------- main ---------- */
if (flag('table')) { console.log(table()); process.exit(0); }
if (flag('pacing')) { pacing(); process.exit(process.exitCode || 0); }
const browser = await chromium.launch(LAUNCH);
try {
  if (flag('contrast')) await contrast(browser);
  else if (opt('still')) await stills(browser, list('still').map(parseFloat));
  else if (flag('stills')) await stills(browser, captions().map((c) => (c.g0 + c.g1) / 2));
  else {
    if (!flag('mux')) {
      const only = list('scene');
      const todo = only.length ? scenes.filter((s) => only.includes(s.id)) : scenes;
      if (only.length && todo.length !== only.length) throw new Error('unknown scene in --scene');
      if (!only.length) fs.rmSync(FRAMES, { recursive: true, force: true });
      else for (const s of todo) for (let f = 0; f < s.frames; f++) fs.rmSync(path.join(FRAMES, String(s.start + f).padStart(6, '0') + '.png'), { force: true });
      fs.mkdirSync(FRAMES, { recursive: true });
      console.log(`rendering ${todo.reduce((a, s) => a + s.frames, 0)} frames, ${SIZE.width * SIZE.scale}×${SIZE.height * SIZE.scale}`);
      const queue = [...todo], jobs = Math.max(1, +opt('jobs', 4));
      await Promise.all(Array.from({ length: jobs }, async () => { for (let s; (s = queue.shift());) await renderScene(browser, s); }));
    }
    if (!list('scene').length || flag('mux')) mux(+opt('track', TRACK), path.resolve(HERE, opt('out', 'zerotohero.mp4')));
  }
} finally { await browser.close(); }

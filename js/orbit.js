/* Облёт. Весь круг заранее собран в видео (96 с, 2880 кадров): каждый кадр посчитан по точной геометрии, в браузере ничего не достраивается —
   поэтому на любом компьютере и телефоне картинка одна и та же. Видео днём и вечером, два размера; вечернее скачивается, когда его попросили.
   Останавливаемся только на кадрах, для которых есть карта этажей (через каждые 8), — подсветка ложится ровно по контуру. */
window.Orbit = (cam, view, opt) => {
"use strict";
const N = opt.n, FPS = 30, SEG = 48, ALL = N * SEG, STEP = 8, MW = 1600, MH = 900, VER = "?v=2", DIR = "img/orbit/";
const TX = 18 / opt.lens, TY = TX * 9 / 16, coarse = matchMedia("(pointer:coarse)").matches, net = navigator.connection || {};
const V = {sub: (a, b) => a.map((x, i) => x - b[i]), dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm: a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); }};
const cover = (W, H) => { const s = Math.max(W / MW, H / MH); return {s, x: (W - MW * s) / 2, y: (H - MH * s) / 2}; };
const sleep = ms => new Promise(r => setTimeout(r, ms)), once = (el, ev, ms) => new Promise(r => { const f = () => { clearTimeout(t); el.removeEventListener(ev, f); r(); }, t = setTimeout(f, ms); el.addEventListener(ev, f); });

/* ---------- видео */
let size = !coarse && Math.max(innerWidth / MW, innerHeight / MH) * MW * Math.min(devicePixelRatio || 1, 2) > 1700 && !net.saveData && !/2g|3g/.test(net.effectiveType) ? "hi" : "md";
let cur = "day", running = false, stopAt = -1, stopped = true, rate = 1, frame = 0, busy = 0, blocked = false, stalls = [], last = performance.now();
const vids = {}, poster = {};
const url = s => `${DIR}${s}-${size}.mp4${VER}`;
function video(s) {
  if (vids[s]) return vids[s];
  const v = vids[s] = document.createElement("video"); v.muted = v.playsInline = v.loop = true; v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.disablePictureInPicture = true; v.preload = "auto"; v.tabIndex = -1;
  v.style.opacity = 0; v.src = url(s); cam.insertBefore(v, view);
  v.addEventListener("waiting", () => { if (s !== cur || !running || v.seeking) return; const t = performance.now(); stalls = stalls.filter(x => t - x < 25000); stalls.push(t); if (stalls.length > 1 && size === "hi") smaller(); });
  v.addEventListener("error", () => console.warn("видео", v.error && v.error.message));
  if (v.requestVideoFrameCallback) { const f = (_, m) => { if (s === cur) seen(Math.round(m.mediaTime * FPS)); v.requestVideoFrameCallback(f); }; v.requestVideoFrameCallback(f); }
  return v;
}
const at = k => (((k % ALL) + ALL) % ALL + .5) / FPS;                               // середина кадра — чтобы перемотка не попала на соседний
function smaller() { size = "md"; stalls = []; reload(); }                          // сеть не успевает — переходим на лёгкое видео с того же места
function reload() { for (const s in vids) { const v = vids[s]; v.src = url(s); v.currentTime = at(frame); if (s === cur && running) play(); } }
function seen(k) { frame = k % ALL; if (stopAt >= 0 && ((frame - stopAt + ALL) % ALL) < ALL / 2) halt(); }
function halt() { const v = vids[cur], k = stopAt; stopAt = -1; v.pause(); if (frame !== k) { frame = k; v.currentTime = at(k); } stopped = true; }
function play() { const v = vids[cur]; const p = v.play(); if (p) p.catch(e => { if (e.name === "NotAllowedError" && !blocked) { blocked = true; addEventListener("pointerdown", () => { blocked = false; if (running) play(); }, {once: true}); } }); }
function run(on) {
  if (on === running || !vids[cur]) return; running = on;
  if (busy) return;
  if (on) { stopAt = -1; if (stopped) rate = .3; stopped = false; play(); }
  else if (vids[cur].paused) stopped = true;
  else stopAt = Math.ceil((frame + 2) / STEP) * STEP % ALL;
}
async function light(s) {                                                           // день ↔ вечер: оба видео на одном и том же кадре, плавная смена
  if (s === cur || busy) return; busy = s; const a = vids[cur], b = video(s); loadPoster(s);
  if (b.readyState < 3) { b.load(); await once(b, "canplay", 15000); }
  a.pause(); await sleep(60); const k = Math.min(ALL - 1, Math.floor(a.currentTime * FPS + .01)); b.pause(); b.currentTime = at(k); await once(b, "seeked", 8000);
  cam.insertBefore(b, view); b.style.transition = "opacity 1.1s ease"; b.getBoundingClientRect(); b.style.opacity = 1; cur = s; frame = k; await sleep(1150);
  a.style.transition = "none"; a.style.opacity = 0; busy = 0; stopAt = -1; stopped = true;
  if (running) { rate = .3; stopped = false; play(); } else align();
}
function align() { const k = Math.round(frame / STEP) * STEP % ALL; if (k !== frame) { frame = k; vids[cur].currentTime = at(k); } stopped = true; }
function loadPoster(s) { if (poster[s]) return poster[s]; const i = new Image(); poster[s] = i; i.src = `${DIR}${s}.jpg${VER}`; return i; }

/* ---------- карты этажей: id (1…16 — этаж, 20… — зона) в каждой точке */
const ids = new Map(), going = new Set(), cv = document.createElement("canvas"); cv.width = MW; cv.height = MH; const cx = cv.getContext("2d", {willReadFrequently: true});
const slot = () => Math.round(frame / STEP) % (ALL / STEP);
async function need(i = slot()) {
  if (ids.has(i)) return ids.get(i); if (going.has(i)) { while (going.has(i)) await sleep(30); return ids.get(i); } going.add(i);
  try {
    const r = await fetch(`${DIR}id/${String(i).padStart(3, "0")}.webp${VER}`); if (!r.ok) throw new Error(r.status); const b = await createImageBitmap(await r.blob(), {colorSpaceConversion: "none"});
    cx.globalCompositeOperation = "copy"; cx.drawImage(b, 0, 0); b.close(); const d = cx.getImageData(0, 0, MW, MH).data, a = new Uint8Array(MW * MH); for (let p = 0, q = 0; q < a.length; p += 4, q++) a[q] = Math.round(d[p] / 10);
    ids.set(i, a); while (ids.size > 16) ids.delete(ids.keys().next().value); return a;
  } catch (e) { console.warn("карта", i, e); await sleep(1500); } finally { going.delete(i); }
}
/* подсветка: рисуется один раз на остановленный кадр, дальше меняется только прозрачность */
let lit = ""; const vx = view.getContext("2d"); view.width = MW; view.height = MH;
const st = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, LUT = new Uint8ClampedArray(26 * 4);
for (let i = 0; i < 26; i++) { const m = i / 25, f = st(.35, .65, m), e = st(.12, .45, m) * (1 - st(.62, .95, m)) * .85, af = .3 * (1 - f) + .2964 * f, a = 1 - (1 - af) * (1 - e); [255, 222, 130].forEach((c, j) => LUT[i * 4 + j] = ([255, 230, 173][j] * e + c * f * af * (1 - e)) / a); LUT[i * 4 + 3] = a * 255; }
function mark(id) {
  const i = slot(), m = ids.get(i), key = i + ":" + id; if (!m) { need(i); return false; } if (lit === key) return true; lit = key;
  const o = vx.createImageData(MW, MH), d = new Uint32Array(o.data.buffer), L = new Uint32Array(LUT.buffer), h = new Uint8Array(MW * MH); d.fill(L[0]);
  for (let y = 0, p = 0; y < MH; y++) for (let x = 0; x < MW; x++, p++) if (m[p] === id && x > 1 && x < MW - 2) for (let k = -2; k < 3; k++) h[p + k]++;
  for (let y = 2; y < MH - 2; y++) for (let x = 0, p = y * MW; x < MW; x++, p++) { const s = h[p - 2 * MW] + h[p - MW] + h[p] + h[p + MW] + h[p + 2 * MW]; if (s) d[p] = L[s]; }
  vx.putImageData(o, 0, 0); return true;
}

/* ---------- кадр: наезд камеры — плавное приближение к точке aim */
let tf = "";
function project(p, f) {
  const a = (opt.a0 + 360 * f / N) * Math.PI / 180, pos = [opt.center[0] + opt.r * Math.cos(a), opt.center[1] + opt.r * Math.sin(a), opt.h], z = V.norm(V.sub(opt.center, pos)), r = V.norm(V.cross(z, [0, 0, 1])), u = V.cross(r, z), d = V.sub(p, pos), k = V.dot(d, z);
  return [((V.dot(d, r) / k / TX * .5 + .5) * 2400 - 36) / 2328 * MW, ((.5 - V.dot(d, u) / k / TY * .5) * 1350 - 14) / 1310 * MH];      // видео обрезано по краям: 2400×1350 → 2328×1310 от (36, 14)
}
function render(S, W, H) {
  const now = performance.now(), dt = Math.min(.05, (now - last) / 1000), v = vids[cur]; last = now;
  if (v && !busy) {
    if (!v.requestVideoFrameCallback && !v.paused) seen(Math.floor(v.currentTime * FPS + .01));
    if (running) rate = Math.min(1, rate + dt * .55); else if (stopAt >= 0) rate = Math.max(.45, rate - dt * 3);
    if (!v.paused && Math.abs(v.playbackRate - rate) > .04 || rate === 1 && v.playbackRate !== 1) v.playbackRate = rate;
  }
  view.style.opacity = S.ha > .003 && stopped && !busy && S.hl && mark(S.hl) ? S.ha : 0;
  const e = S.push || 0; let t = "none";
  if (e > .0005) {
    const c = cover(W, H), s = 1 / (1 - .7 * e), k = Math.min(1, e * 1.35), q = project(S.aim || opt.center, frame / SEG), px = c.x + q[0] * c.s, py = c.y + q[1] * c.s;
    const fit = (x, a, w, L) => Math.min(-a * s, Math.max(L - (a + w) * s, x));    // край картинки не должен показаться
    t = `translate(${fit(px + (W / 2 - px) * k - px * s, c.x, MW * c.s, W).toFixed(2)}px,${fit(py + (H / 2 - py) * k - py * s, c.y, MH * c.s, H).toFixed(2)}px) scale(${s.toFixed(4)})`;
  }
  if (t !== tf) cam.style.transform = tf = t;
}
async function load(set, progress) {
  cur = set; const p = loadPoster(set); cam.style.backgroundImage = `url("${p.src}")`; const v = video(set);
  for (let i = 0; ; i++) { const a = p.complete ? .5 : 0; progress(a + v.readyState / 8); if (a && (v.readyState >= 3 || i > 60)) break; await sleep(50); }      // видео не спешит — показываем первый кадр, облёт начнётся сам
  const show = () => { v.style.opacity = 1; }; v.readyState >= 2 ? show() : v.addEventListener("loadeddata", show, {once: true});
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && running && !busy) play(); });
return {load, run, light, render, cover, need, MW, MH, f: () => frame / SEG, stopped: () => stopped && !busy, ids: () => ids.get(slot()), still: () => { const v = vids[cur]; return v && v.readyState >= 2 ? v : poster[cur]; },
  seek: k => { running = false; stopAt = -1; stopped = true; vids[cur].pause(); frame = ((k % ALL) + ALL) % ALL; vids[cur].currentTime = at(frame); return once(vids[cur], "seeked", 5000); },
  info: () => ({size, cur, frame, running, stopped, rate, busy, blocked, stalls: stalls.length, ready: vids[cur] && vids[cur].readyState, time: vids[cur] && vids[cur].currentTime, vids: Object.keys(vids), quality: vids[cur] && vids[cur].getVideoPlaybackQuality && (q => [q.totalVideoFrames, q.droppedVideoFrames])(vids[cur].getVideoPlaybackQuality())})};
};

/* Облёт. Весь круг заранее собран в видео (96 с, 2880 кадров): каждый кадр посчитан по точной геометрии, в браузере ничего не достраивается —
   поэтому на любом компьютере и телефоне картинка одна и та же. Видео днём и вечером, три размера; вечернее скачивается, когда его попросили.
   Останавливаемся только на кадрах, для которых есть карта этажей (через каждые 8), — подсветка ложится ровно по контуру. */
window.Orbit = (cam, view, opt) => {
"use strict";
const N = 60, FPS = 30, SEG = 48, ALL = N * SEG, STEP = 8, MW = 1600, MH = 900, VER = "?v=3", DIR = "img/orbit/";
const coarse = matchMedia("(pointer:coarse)").matches, net = navigator.connection || {};
const V = {sub: (a, b) => a.map((x, i) => x - b[i]), dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm: a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); }};
const cover = (W, H) => { const s = Math.max(W / MW, H / MH); return {s, x: (W - MW * s) / 2, y: (H - MH * s) / 2}; };
const sleep = ms => new Promise(r => setTimeout(r, ms)), once = (el, ev, ms) => new Promise(r => { const f = () => { clearTimeout(t); el.removeEventListener(ev, f); r(); }, t = setTimeout(f, ms); el.addEventListener(ev, f); });

/* ---------- видео: три размера — lo 1024×576 (старт за доли секунды), md 1600×900, hi 2328×1310.
   Всегда начинаем с lo и, как только более чёткое видео скачалось с запасом, незаметно переходим на него на ходу. Не успевает сеть — так же возвращаемся на lo.
   Поэтому дом крутится с первой секунды и не замирает. */
const big = !coarse && Math.max(innerWidth / MW, innerHeight / MH) * MW * Math.min(devicePixelRatio || 1, 2) > 1700;
let top = net.saveData ? "lo" : big ? "hi" : "md", nextTry = 0;
let cur = "day", act = null, running = false, stopAt = -1, stopped = true, rate = 1, frame = 0, busy = 0, manual = false, pos = 0, token = 0, last = performance.now(), moved = last, kick = 0, log = [];
const vids = {}, poster = {}, raf = () => new Promise(r => { let ok = 0; const f = () => { if (!ok) { ok = 1; r(); } }; requestAnimationFrame(f); setTimeout(f, 60); });
const at = k => (((k % ALL) + ALL) % ALL + .5) / FPS;                               // середина кадра — чтобы перемотка не попала на соседний
const of = v => Math.floor(v.currentTime * FPS + .01) % ALL, ahead = v => { const t = v.currentTime; for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= t + .1 && v.buffered.end(i) > t) return v.buffered.end(i) - t; return 0; };
const gap = (x, y) => ((x - y + ALL * 1.5) % ALL) - ALL / 2;                       // насколько кадр x впереди y по кругу
const from = (v, k) => { const t = at(k); for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= t && v.buffered.end(i) > t) return v.buffered.end(i) - t; return 0; };      // запас, считая от кадра k
function el(s, size) {
  const id = s + "-" + size; if (vids[id]) return vids[id];
  const v = vids[id] = document.createElement("video"); v.muted = v.playsInline = v.loop = true; v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.disablePictureInPicture = true; v.preload = "auto"; v.tabIndex = -1; v.size = size; v.born = performance.now();
  v.style.opacity = 0; v.src = `${DIR}${id}.mp4${VER}`; cam.insertBefore(v, cam.firstChild);
  v.addEventListener("error", () => { log.push("ошибка " + id); if (v === act && size !== "lo") drop(); });
  if (v.requestVideoFrameCallback) { const f = (_, m) => { if (v === act) seen(Math.round(m.mediaTime * FPS)); v.requestVideoFrameCallback(f); }; v.requestVideoFrameCallback(f); }
  return v;
}
function seen(k) { k %= ALL; if (k !== frame) { const n = performance.now(); if (shown && running && !stopped && n - moved > worst) worst = Math.round(n - moved); moved = n; } frame = k; if (stopAt >= 0 && ((frame - stopAt + ALL) % ALL) < ALL / 2) halt(); }
function halt() { const k = stopAt; stopAt = -1; act.pause(); if (frame !== k) { frame = k; act.currentTime = at(k); } stopped = true; }
function play() {
  kick = performance.now(); if (manual) return; const p = act.play();
  if (p) p.catch(e => { if (e.name === "NotAllowedError" && !manual) { manual = true; pos = frame; log.push("автозапуск запрещён"); } });      // браузер не даёт запускать видео без нажатия — листаем кадры сами
}
for (const e of ["pointerdown", "touchend", "keydown"]) addEventListener(e, () => { if (manual) { manual = false; if (running && !busy) play(); } }, {passive: true});
function run(on) {
  if (on === running || !act) return; running = on;
  if (on) { stopAt = -1; if (stopped) { rate = .3; pos = frame; } stopped = false; moved = performance.now(); if (!busy) play(); }
  else { token++; if (busy !== "swap") busy = 0; if (act.paused && !manual) { stopped = true; align(); } else stopAt = Math.ceil((frame + 2) / STEP) * STEP % ALL; }      // начатый переход на другое видео отменяется
}
function align() { const k = Math.round(frame / STEP) * STEP % ALL; if (k !== frame) { frame = k; act.currentTime = at(k); } stopped = true; }
/* переход на другое видео на том же кадре: новое едет под старым, догоняет его кадр в кадр и плавно проявляется */
async function swap(b, ms, wait) {
  const a = act, my = ++token, live = () => my === token; if (b === a) return true;
  const go = running && !manual, lead = gap(of(b), frame); let k = go ? frame + Math.round(20 * rate) : frame; if (go && lead >= 10 && lead < 130 && ahead(b) > 2) k = of(b);      // уже стоит впереди с запасом — там и встретимся
  b.pause(); if (Math.abs(b.currentTime - at(k)) > .01) { b.currentTime = at(k); await once(b, "seeked", wait); } if (!live()) return false;
  for (const t = performance.now(); b.readyState < 3 && performance.now() - t < wait;) { await raf(); if (!live()) return false; }
  if (b.readyState < 2 || b.seeking) return false;
  if (go) {
    const d = () => gap(a.currentTime * FPS, b.currentTime * FPS);      // на сколько кадров новое отстаёт
    if (d() > 45 || d() < -140) { b.currentTime = at(of(a) + 25); await once(b, "seeked", 1500); if (!live()) return false; }
    while (d() < -1 && running && !a.paused) { await raf(); if (!live()) return false; }
    try { await b.play(); } catch (e) { return false; }
    for (const t = performance.now(); performance.now() - t < 2500 && Math.abs(d()) > .6;) { b.playbackRate = Math.max(.5, Math.min(1.8, rate * (1 + d() * .12))); await raf(); if (!live()) { b.pause(); return false; } }
    b.playbackRate = rate;
  }
  if (!live()) { b.pause(); return false; }
  busy = "swap"; cam.insertBefore(b, view); b.style.transition = `opacity ${ms}ms linear`; b.getBoundingClientRect(); b.style.opacity = 1; act = b; if (!go) frame = k % ALL; moved = performance.now();
  await sleep(ms + 40); a.style.transition = "none"; a.style.opacity = 0; a.pause(); cam.insertBefore(a, cam.firstChild); busy = 0;
  if (running) { if (act.paused) play(); } else if (stopAt < 0) { act.pause(); align(); }
  return true;
}
const MBIT = {day: {lo: 1.25, md: 4.3, hi: 5.8}, night: {lo: .9, md: 2.9, hi: 3.9}};      // сколько в среднем нужно каждому видео
let mark0 = null, falls = 0;
function speed() {                                                                  // скорость сети, пока качается одно лёгкое видео; когда оно докачалось, помним последний замер
  const v = act, now = performance.now(), x = ahead(v) + v.currentTime; if (!mark0 || mark0.v !== v) { mark0 = v.marked ? {v, t: now, x, top: x, net: 0} : {v, t: v.born, x: 0, top: 0, net: 0}; v.marked = true; }
  if (x > mark0.top + .05) { mark0.top = x; mark0.net = (x - mark0.x) * MBIT[cur].lo / Math.max(.25, (now - mark0.t) / 1000); } return mark0.net;
}
let climbing = false, worst = 0, shown = 0;
async function climb() {                                                            // подняться на чёткое видео, когда оно скачано с запасом
  const s = cur, B = MBIT[s], full = ahead(act) > 24, net = speed(), size = top === "hi" && net > B.hi * 1.25 ? "hi" : net > B.md * 1.25 ? "md" : full ? (net ? "md" : top) : ""; if (!size) { if (performance.now() - mark0.t > 8000) mark0 = null; nextTry = performance.now() + 400; return; }
  climbing = true; const b = el(s, size), t0 = performance.now(), sec = () => ((performance.now() - t0) / 1000).toFixed(1), fast = net > B[size] * 2.5 || full && !net, lead = fast ? 75 : 240; b.pause(); let ok = false;      // на средней сети даём чёткому видео 8 секунд форы
  let head = fast && frame < 200 && !b.zero && b.currentTime === 0; if (head) b.zero = true; else b.currentTime = at(frame + lead);      // в начале круга качаем с нуля, чтобы начало уже лежало в памяти к следующему обороту
  while (performance.now() - t0 < 4000 + lead * 34) {
    await sleep(100); if (cur !== s || !act || act.size !== "lo") { climbing = false; return; } if (busy) continue; if (running && ahead(act) < 3) break;      // лёгкое важнее: без него всё замрёт
    if (frame > ALL - 200) { nextTry = performance.now() + 8000; climbing = false; return; } if (head) { if (ahead(b) > 2.6) { head = false; b.currentTime = at(frame + 75); } continue; }
    const have = Math.max(from(b, frame + 20), gap(of(b), frame) > 20 ? ahead(b) : 0);
    if (have >= 3.5 && gap(of(b), frame) < 120) { ok = true; break; } if (running && !have && gap(of(b), frame) < 10 && !b.seeking) b.currentTime = at(frame + lead);       // нужное место проехали раньше, чем скачалось
  }
  if (ok) { if (await swap(b, 260, 1500)) { log.push(`${size} за ${sec()} с, сеть ${net.toFixed(1)}`); mark0 = null; } else nextTry = performance.now() + 800; }
  else { log.push(`${size} не успевает, сеть ${net.toFixed(1)}`); b.removeAttribute("src"); b.load(); b.remove(); delete vids[s + "-" + size]; if (size === "hi") top = "md"; nextTry = performance.now() + (size === "hi" ? 1500 : 45000); mark0 = null; }
  climbing = false;
}
async function drop() {                                                             // чёткое не успевает скачиваться — сразу назад на лёгкое, на том же кадре
  if (busy || act.size === "lo") return; const a = act, b = el(cur, "lo"); token++; busy = "swap"; log.push("назад на lo"); if (a.size === "hi" && frame > 90) top = "md"; nextTry = performance.now() + (frame > 90 ? 20000 : 4000);
  b.currentTime = at(frame); await once(b, "seeked", 4000); for (const t = performance.now(); b.readyState < 3 && performance.now() - t < 6000;) await raf();
  cam.insertBefore(b, view); b.style.transition = "opacity 260ms linear"; b.getBoundingClientRect(); b.style.opacity = 1; act = b; b.playbackRate = rate; busy = 0; moved = performance.now(); if (running) play(); else { stopAt = -1; align(); }
  await sleep(300); a.pause(); a.style.transition = "none"; a.style.opacity = 0; cam.insertBefore(a, cam.firstChild);
}
async function ease(slow) {                                                             // запас кончается — уходим на лёгкое заранее, пока ничего не замерло
  climbing = true; const a = act; el(cur, "lo").currentTime = at(frame + 20); if (await swap(el(cur, "lo"), 260, 1500)) { log.push("мягко на lo"); if (slow && ++falls > 1 && a.size === "hi") top = "md"; mark0 = null; nextTry = performance.now() + (!slow ? 2500 : falls > 1 ? 60000 : 10000); } climbing = false;
}
let lighting = false;
async function light(s) {                                                           // день ↔ вечер: второе видео едет кадр в кадр с первым и проявляется; дом не останавливается
  if (s === cur || lighting || busy || !act) return; lighting = true;
  const size = act.size, same = el(s, size), t0 = performance.now(); let b = same; same.currentTime = at(frame + (running ? 24 : 0));
  while (same.readyState < 4 && performance.now() - t0 < (size === "lo" ? 6000 : 900)) await raf();
  if (same.readyState < 3 && size !== "lo") { b = el(s, "lo"); b.currentTime = at(frame + (running ? 24 : 0)); for (const t = performance.now(); b.readyState < 3 && performance.now() - t < 6000;) await raf(); }
  const was = cur; cur = s; if (await swap(b, 1000, 3000)) nextTry = performance.now() + 700; else cur = was; lighting = false; loadPoster(s);
}
function loadPoster(s) { if (poster[s]) return poster[s]; const i = new Image(); poster[s] = i; i.src = `${DIR}${s}.jpg${VER}`; return i; }
/* каждый кадр: сторож. Видео обязано ехать; если браузер его остановил или данные кончились — чиним сами, не дожидаясь мыши */
let had = 0, hadT = 0, fall = 0;                                                    // fall — на сколько секунд тает запас за полсекунды
function watch(now) {
  if (act && now - hadT > 500) { const a = ahead(act); fall = now - hadT < 900 ? had - a : 0; had = a; hadT = now; }
  if (!running || busy || !act || document.hidden) { moved = now; return; }
  if (manual) return;
  if (act.paused) { if (now - kick > 350) play(); return; }
  if (now - moved > (act.size === "lo" ? 2500 : 380)) { if (act.size !== "lo") drop(); else { moved = now; play(); } return; }
  if (act.size !== "lo" && !climbing && !lighting && !stopped && frame < ALL - 90 && (frame > 150 && ahead(act) < 1.6 && fall > .15)) { ease(1); return; }
  if (act.size !== "lo" && !act.zero && !climbing && !lighting && !stopped && frame > ALL - 75 && frame < ALL - 45) { ease(0); return; }      // начало круга в чётком виде ещё не скачано — проедем стык на лёгком
  if (act.size === "lo" && frame < ALL - 260 && top !== "lo" && !climbing && !lighting && now > nextTry && !stopped && ahead(act) > 5) climb().catch(e => { console.warn("видео", e); climbing = false; nextTry = performance.now() + 5000; });
}
function step(now, dt) {
  if (!act) return;
  if (busy !== "swap" && !act.requestVideoFrameCallback && !act.paused) seen(of(act));
  if (running) rate = Math.min(1, rate + dt * .55); else if (stopAt >= 0) rate = Math.max(.45, rate - dt * 3);
  if (manual && (running || stopAt >= 0)) { pos += dt * FPS * rate; const k = Math.floor(pos) % ALL; if (!act.seeking && act.readyState >= 2 && k !== frame) { act.currentTime = at(k); seen(k); } }
  if (!act.paused && Math.abs(act.playbackRate - rate) > .04 || rate === 1 && act.playbackRate !== 1) act.playbackRate = rate;
  watch(now);
}
/* Заставка уходит, только когда дом уже поворачивается и видео скачано на пару секунд вперёд */
async function load(set, progress, move) {
  cur = set; const v = act = el(set, "lo"), t0 = performance.now(); let prev = t0; const show = () => { v.style.opacity = 1; }; v.readyState >= 2 ? show() : v.addEventListener("loadeddata", show, {once: true});
  if (move) { running = true; stopped = false; rate = 1; play(); }
  for (;;) {
    await raf(); const now = performance.now(), wait = now - t0, a = ahead(v); if (move) step(now, Math.min(.1, (now - prev) / 1000)); prev = now;
    speed(); progress(Math.min(1, v.readyState / 8 + Math.min(a, 2) / 4)); if (move ? frame > 3 && a > 1.8 : v.readyState >= 2) break;
    if (wait > 2500 && !poster[set]) cam.style.backgroundImage = `url("${loadPoster(set).src}")`;
    if (wait > 12000 && (poster[set].complete || wait > 20000)) break;
  }
  shown = Math.round(performance.now()); nextTry = shown + 300; last = performance.now(); setTimeout(() => { cam.style.backgroundImage = `url("${loadPoster(set).src}")`; }, 4000);
}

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
  const TX = 18 / opt.lens, TY = TX * 9 / 16;
  const a = (opt.a0 + 360 * f / N) * Math.PI / 180, pos = [opt.center[0] + opt.r * Math.cos(a), opt.center[1] + opt.r * Math.sin(a), opt.h], z = V.norm(V.sub(opt.center, pos)), r = V.norm(V.cross(z, [0, 0, 1])), u = V.cross(r, z), d = V.sub(p, pos), k = V.dot(d, z);
  return [((V.dot(d, r) / k / TX * .5 + .5) * 2400 - 36) / 2328 * MW, ((.5 - V.dot(d, u) / k / TY * .5) * 1350 - 14) / 1310 * MH];      // видео обрезано по краям: 2400×1350 → 2328×1310 от (36, 14)
}
function render(S, W, H) {
  const now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now; step(now, dt);
  view.style.opacity = S.ha > .003 && stopped && !busy && S.hl && mark(S.hl) ? S.ha : 0;
  const e = S.push || 0; let t = "none";
  if (e > .0005) {
    const c = cover(W, H), s = 1 / (1 - .7 * e), k = Math.min(1, e * 1.35), q = project(S.aim || opt.center || [0, 0, 0], frame / SEG), px = c.x + q[0] * c.s, py = c.y + q[1] * c.s;
    const fit = (x, a, w, L) => Math.min(-a * s, Math.max(L - (a + w) * s, x));    // край картинки не должен показаться
    t = `translate(${fit(px + (W / 2 - px) * k - px * s, c.x, MW * c.s, W).toFixed(2)}px,${fit(py + (H / 2 - py) * k - py * s, c.y, MH * c.s, H).toFixed(2)}px) scale(${s.toFixed(4)})`;
  }
  if (t !== tf) cam.style.transform = tf = t;
}
document.addEventListener("visibilitychange", () => { moved = last = performance.now(); if (!document.hidden && running && !busy) play(); });
return {load, run, light, render, cover, need, MW, MH, set: o => Object.assign(opt, o), f: () => frame / SEG, stopped: () => stopped && !busy, ids: () => ids.get(slot()), still: () => act && act.readyState >= 2 ? act : loadPoster(cur),
  seek: k => { token++; running = false; stopAt = -1; stopped = true; act.pause(); frame = ((k % ALL) + ALL) % ALL; act.currentTime = at(frame); return once(act, "seeked", 5000); },
  info: () => ({size: act && act.size, top, cur, frame, running, stopped, rate, busy, manual, climbing, shown, worst, log, paused: act && act.paused, ready: act && act.readyState, ahead: act && +ahead(act).toFixed(1), vids: Object.keys(vids), quality: act && act.getVideoPlaybackQuality && (q => [q.totalVideoFrames, q.droppedVideoFrames])(act.getVideoPlaybackQuality())})};
};

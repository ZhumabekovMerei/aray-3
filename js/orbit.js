/* Облёт. Весь круг заранее собран в видео (96 с, 2880 кадров): каждый кадр посчитан по точной геометрии, в браузере ничего не достраивается —
   поэтому на любом компьютере и телефоне картинка одна и та же. Видео днём и вечером, три размера; вечернее скачивается, когда его попросили.
   Останавливаемся только на кадрах, для которых есть карта этажей (через каждые 8), — подсветка ложится ровно по контуру. */
window.Orbit = (cam, view, opt) => {
"use strict";
const N = 60, FPS = 30, SEG = 48, ALL = N * SEG, STEP = 8, MW = 1600, MH = 900, VER = "?v=4", DIR = "img/orbit/";
const coarse = matchMedia("(pointer:coarse)").matches, net = navigator.connection || {};
const V = {sub: (a, b) => a.map((x, i) => x - b[i]), dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm: a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); }};
const cover = (W, H) => { const s = Math.max(W / MW, H / MH); return {s, x: (W - MW * s) / 2, y: (H - MH * s) / 2}; };
const sleep = ms => new Promise(r => setTimeout(r, ms)), once = (el, ev, ms) => new Promise(r => { const f = () => { clearTimeout(t); el.removeEventListener(ev, f); r(); }, t = setTimeout(f, ms); el.addEventListener(ev, f); });

/* ---------- видео: три размера — lo 1024×576 (старт за доли секунды), md 1600×900, hi 2328×1310.
   Заставка ждёт чёткое видео: дом появляется сразу красивым. Если сеть его не тянет, берём размер поменьше, а с lo потом незаметно поднимаемся на чёткое на ходу. */
/* Safari и любой браузер на iPhone: видео скачивается, только пока оно играет, и всего на несколько секунд вперёд. Ждать «запас», как в Chrome, нельзя — он не появится.
   Поэтому там скорость сети меряем отдельной маленькой загрузкой, видео сразу запускаем под заставкой и смотрим, поехало ли оно. */
const wk = /^Apple/.test(navigator.vendor || "");
let stopLen = 12;
const big = !coarse && Math.max(innerWidth / MW, innerHeight / MH) * MW * Math.min(devicePixelRatio || 1, 2) > 1700;
/* HEVC (файлы «-h») при том же качестве заметно легче H.264: берём его, только если устройство умеет показывать такое видео аппаратно, без нагрузки на процессор */
let hevc = false; const codec = (async () => { try { const d = await Promise.race([navigator.mediaCapabilities.decodingInfo({type: "file", video: {contentType: 'video/mp4; codecs="hvc1.1.6.L150.90"', width: 2328, height: 1310, bitrate: 5e6, framerate: 30}}), sleep(700)]); hevc = !!(d && d.supported && d.smooth && d.powerEfficient); } catch (e) {} if (hevc) MBIT = MBIT_H; })();
let top = net.saveData ? "lo" : big && !opt.lite ? "hi" : "md", nextTry = 0;
let cur = "day", act = null, running = false, stopAt = -1, stopped = true, rate = 1, frame = 0, busy = 0, manual = false, pos = 0, token = 0, last = performance.now(), moved = last, kick = 0, log = [];
const vids = {}, poster = {}, raf = () => new Promise(r => { let ok = 0; const f = () => { if (!ok) { ok = 1; r(); } }; requestAnimationFrame(f); setTimeout(f, 60); });
const at = k => (((k % ALL) + ALL) % ALL + .5) / FPS;                               // середина кадра — чтобы перемотка не попала на соседний
const of = v => Math.floor(v.currentTime * FPS + .01) % ALL, ahead = v => { const t = v.currentTime; for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= t + .1 && v.buffered.end(i) > t) return v.buffered.end(i) - t; return 0; };
const gap = (x, y) => ((x - y + ALL * 1.5) % ALL) - ALL / 2;                       // насколько кадр x впереди y по кругу
const from = (v, k) => { const t = at(k); for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= t && v.buffered.end(i) > t) return v.buffered.end(i) - t; return 0; };      // запас, считая от кадра k
function el(s, size) {
  const id = s + "-" + size; if (vids[id]) return vids[id];
  const v = vids[id] = document.createElement("video"); v.muted = v.playsInline = v.loop = true; v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.disablePictureInPicture = true; v.preload = "auto"; v.tabIndex = -1; v.size = size; v.born = performance.now();
  v.style.opacity = 0; v.src = `${DIR}${id}${hevc && size !== "lo" ? "-h" : ""}.mp4${VER}`; cam.insertBefore(v, cam.firstChild);
  v.addEventListener("error", () => { log.push("ошибка " + id + (hevc ? " hevc" : "")); if (hevc && size !== "lo") { hevc = false; MBIT = MBIT_4; } v.bad = true; if (shown && v === act && size !== "lo") drop(); });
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
  else { token++; if (busy !== "swap") busy = 0; if (act.paused && !manual) { stopped = true; align(); } else { stopAt = Math.ceil((frame + 9) / STEP) * STEP % ALL; stopLen = gap(stopAt, frame); need(stopAt / STEP); } }      // начатый переход на другое видео отменяется
}
function align() { const k = Math.round(frame / STEP) * STEP % ALL; if (k !== frame) { frame = k; act.currentTime = at(k); } stopped = true; }
/* переход на другое видео на том же кадре: новое едет под старым, догоняет его кадр в кадр и плавно проявляется */
async function swap(b, ms, wait) {
  const a = act, my = ++token, live = () => my === token; if (b === a) return true;
  const go = running && !manual, lead = gap(of(b), frame); let k = go ? frame + Math.round(20 * rate) : frame; if (go && lead >= 10 && lead < 130 && (wk ? b.readyState > 3 : ahead(b) > 2)) k = of(b);      // уже стоит впереди с запасом — там и встретимся
  b.pause(); if (Math.abs(b.currentTime - at(k)) > .01) { b.currentTime = at(k); await once(b, "seeked", wait); } if (!live()) return false;
  for (const t = performance.now(); b.readyState < 3 && performance.now() - t < wait;) { await raf(); if (!live()) return false; }
  if (b.readyState < 2 || b.seeking) return false;
  if (go) {
    const d = () => gap(a.currentTime * FPS, b.currentTime * FPS);      // на сколько кадров новое отстаёт
    if (d() > 45 || d() < -140) { b.currentTime = at(of(a) + 25); await once(b, "seeked", 1500); if (!live()) return false; }
    for (const t = performance.now(); d() < -1 && running && !a.paused && performance.now() - t < 3500;) { await raf(); if (!live()) return false; }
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
const MBIT_4 = {day: {lo: 1.2, md: 3.6, hi: 5.7}, night: {lo: .85, md: 2.3, hi: 3.6}}, MBIT_H = {day: {lo: 1.2, md: 2.3, hi: 3.7}, night: {lo: .85, md: 1.4, hi: 2.0}}; let MBIT = MBIT_4;      // сколько в среднем нужно каждому видео
let mark0 = null, falls = 0, known = 0;      // known — последний надёжный замер сети
async function probe() {                                                            // скорость сети, Мбит/с: до 384 КБ лёгкого видео, не дольше двух с половиной секунд
  const c = new AbortController(), T = setTimeout(() => c.abort(), 3500); let n = 0, t0 = 0, t1 = 0;
  try { const r = (await fetch(`${DIR}${cur}-lo.mp4${VER}`, {headers: {Range: "bytes=0-393215"}, cache: "no-store", signal: c.signal})).body.getReader(); t0 = t1 = performance.now();
    for (;;) { const {done, value} = await r.read(); if (done) break; n += value.length; t1 = performance.now(); if (n >= 393216 || t1 - t0 > 2500) { c.abort(); break; } } } catch (e) {}
  clearTimeout(T); return known = n < 60000 ? 0 : n * 8 / 1000 / Math.max(40, t1 - t0);
}
const fits = (s, k = 1.7) => { for (const z of top === "hi" ? ["hi", "md"] : top === "md" ? ["md"] : []) if (known > MBIT[s][z] * k) return z; return "lo"; };      // самый чёткий размер, который эта сеть тянет с запасом
/* Safari: запустить видео невидимым под текущим и дождаться, пока оно действительно пойдёт */
async function warmUp(b, lead, ms) {
  const go = running && !manual; b.currentTime = at(frame + (go ? lead : 0)); if (!go) { for (const t = performance.now(); (b.seeking || b.readyState < 2) && performance.now() - t < ms;) await sleep(40); return b.readyState >= 2 && !b.seeking; }
  try { await Promise.race([b.play(), sleep(ms)]); } catch (e) { return false; }
  for (const t = performance.now(); performance.now() - t < ms; await sleep(40)) {
    if (b.bad) return false; const g = gap(of(b), frame); if (!b.seeking && g < 8) { b.currentTime = at(frame + (lead = Math.min(240, lead * 2))); continue; }
    if (!b.seeking && b.readyState > 3 && g < 128) { b.pause(); return true; } if (g > 120 && !b.paused) b.pause();
  }
  return false;
}
async function climbWK() {
  climbing = true; const s = cur, from0 = act.size; await probe(); const z = fits(s); if (cur !== s || act.size !== from0 || z === "lo" || z === from0 || lighting || !running) { nextTry = performance.now() + 20000; climbing = false; return; }
  const b = el(s, z), ok = await warmUp(b, 90, 8000) && cur === s && running && await swap(b, 260, 1500); log.push(`${z} ${ok ? "на ходу" : "не вышло"}, сеть ${known.toFixed(1)}`);
  if (!ok) { if (b !== act) kill(b); nextTry = performance.now() + 30000; } climbing = false;
}
function speed() { if (wk) return known;                                                                  // скорость сети, пока качается одно лёгкое видео; когда оно докачалось, помним последний замер
  const v = act, now = performance.now(), x = ahead(v) + v.currentTime, bit = MBIT[cur][v.size]; if (!mark0 || mark0.v !== v) { mark0 = {v, t: now, x, top: x, net: 0}; } if (!mark0.x && x > 0) Object.assign(mark0, {t: now, x, top: x});
  if (x > mark0.top + .05 && now - mark0.t > 120) { mark0.top = x; mark0.net = (x - mark0.x) * bit / Math.max(.25, (now - mark0.t) / 1000); if (now - mark0.t > 1200) known = mark0.net; } return mark0.net;
}
let climbing = false, worst = 0, shown = 0;
async function climb() {                                                            // подняться на чёткое видео, когда оно скачано с запасом
  const s = cur, B = MBIT[s], full = ahead(act) > 13, net = speed(), now0 = act.size, size = now0 === "md" ? (net > B.hi * 1.15 || full && top === "hi" ? "hi" : "") : top === "hi" && net > B.hi * 1.25 ? "hi" : net > B.md * 1.25 ? "md" : full ? (net ? "md" : top) : ""; if (!size) { if (performance.now() - mark0.t > 8000) mark0 = null; nextTry = performance.now() + 400; return; }
  climbing = true; const b = el(s, size), t0 = performance.now(), sec = () => ((performance.now() - t0) / 1000).toFixed(1), fast = net > B[size] * 2.5 || full && !net, lead = fast ? 75 : 240; b.pause(); let ok = false;      // на средней сети даём чёткому видео 8 секунд форы
  let head = fast && frame < 200 && !b.zero && b.currentTime === 0; if (head) b.zero = true; else b.currentTime = at(frame + lead);      // в начале круга качаем с нуля, чтобы начало уже лежало в памяти к следующему обороту
  while (performance.now() - t0 < 4000 + lead * 34) {
    await sleep(100); if (wanted && wanted !== s) { kill(b); climbing = false; return; } if (cur !== s || !act || act.size !== now0) { climbing = false; return; } if (busy) continue; if (running && ahead(act) < 3) break;      // лёгкое важнее: без него всё замрёт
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
  if (wk) b.play().catch(() => 0); b.currentTime = at(frame); await once(b, "seeked", 4000); for (const t = performance.now(); b.readyState < 3 && performance.now() - t < 6000;) await raf();
  cam.insertBefore(b, view); b.style.transition = "opacity 260ms linear"; b.getBoundingClientRect(); b.style.opacity = 1; act = b; b.playbackRate = rate; busy = 0; moved = performance.now(); if (running) play(); else { stopAt = -1; align(); }
  await sleep(300); a.pause(); a.style.transition = "none"; a.style.opacity = 0; cam.insertBefore(a, cam.firstChild);
}
async function ease(slow) {                                                             // запас кончается — уходим на лёгкое заранее, пока ничего не замерло
  climbing = true; const a = act; el(cur, "lo").currentTime = at(frame + 20); if (await swap(el(cur, "lo"), 260, 1500)) { log.push("мягко на lo"); if (slow && ++falls > 1 && a.size === "hi") top = "md"; mark0 = null; nextTry = performance.now() + (!slow ? 2500 : falls > 1 ? 60000 : 10000); } climbing = false;
}
let lighting = false, wanted = ""; const kill = v => { v.removeAttribute("src"); v.load(); v.remove(); for (const k in vids) if (vids[k] === v) delete vids[k]; };      // больше не качать
async function light(s) {                                                           // день ↔ вечер: второе видео едет кадр в кадр с первым и проявляется; дом не останавливается
  wanted = s; if (s === cur || lighting || busy || climbing || !act || !shown) return; lighting = true; const bar = setTimeout(() => document.body.classList.add("loading"), 500);
  const go = running, a = act, n = speed() || known, B = MBIT[s], quick = z => !n || n > B[z] * 3.2; let size = a.size, b; if (size === "hi" && !quick("hi")) size = "md"; if (size === "md" && !quick("md")) size = "lo";      // сеть слабая — сразу берём лёгкое, оно включится за секунду-две, а чёткое подъедет само
  if (wk) for (const z of n && fits(s) !== "lo" ? [fits(s), "lo"] : ["lo"]) { b = el(s, z); if (await warmUp(b, 75, z === "lo" ? 9000 : 5000) || z === "lo") break; kill(b); }
  else for (const z of size === "lo" ? ["lo"] : [size, "lo"]) {
    let lead = z === "lo" && n ? 120 : 75; b = el(s, z); b.currentTime = at(frame + (go ? lead : 0));      // старое видео едет дальше, пока новое набирает запас
    for (const t = performance.now(); performance.now() - t < (z === "lo" ? 12000 : 4000);) { if (go && gap(of(b), frame) < 12 && !b.seeking) { if (b.readyState > 2 && ahead(b) > .7) break; b.currentTime = at(frame + (lead = Math.min(240, lead * 2))); } if (b.readyState > 2 && (!go || ahead(b) > (z === "lo" ? 1.6 : 2.2))) break; await sleep(40); }
    if (b.readyState > 2 && (!go || ahead(b) > .7) || z === "lo") break; kill(b);
  }
  const was = cur; cur = s; if (await swap(b, 1000, 3000)) { nextTry = performance.now() + 700; mark0 = null; if (wk || n && !quick("hi")) kill(a); } else cur = was; lighting = false; clearTimeout(bar); document.body.classList.remove("loading"); loadPoster(s);
}
function loadPoster(s) { if (poster[s]) return poster[s]; const i = new Image(); poster[s] = i; i.fetchPriority = "low"; i.src = `${DIR}${s}.jpg${VER}`; return i; }
/* каждый кадр: сторож. Видео обязано ехать; если браузер его остановил или данные кончились — чиним сами, не дожидаясь мыши */
let had = 0, hadT = 0, fall = 0;                                                    // fall — на сколько секунд тает запас за полсекунды
let qa = null, bad = 0;
function choke(now) {                                                               // компьютер не успевает показывать видео (теряет больше четверти кадров два замера подряд) — переходим на размер поменьше
  if (!act.getVideoPlaybackQuality || act.size === "lo" || !running || busy || climbing || lighting || document.hidden || act.paused) { qa = null; return false; }
  const q = act.getVideoPlaybackQuality(); if (!qa || qa.v !== act) { qa = {v: act, t: now, n: q.totalVideoFrames, d: q.droppedVideoFrames}; return false; } if (now - qa.t < 2500) return false;
  const n = q.totalVideoFrames - qa.n, d = q.droppedVideoFrames - qa.d; qa = null; bad = n > 30 && d / n > (wk ? .45 : .25) ? bad + 1 : 0; if (bad < (wk ? 3 : 2)) return false;
  bad = 0; top = act.size === "hi" ? "md" : "lo"; log.push(`компьютер не успевает: ${d} из ${n} кадров`); if (opt.weak) opt.weak(); ease(0); return true;
}
function watch(now) {
  if (act && now - hadT > 500) { const a = ahead(act); fall = now - hadT < 900 ? had - a : 0; had = a; hadT = now; if (choke(now)) return; }
  if (!running || busy || !act || document.hidden) { moved = now; return; }
  if (manual || lighting) { moved = now; return; }
  if (act.paused) { if (now - kick > 350) play(); return; }
  const still = now - moved;
  if (wk) {
    if (act.size !== "lo" && still > 2500) { drop(); return; } if (still > 1500) { if (now - kick > 1200) play(); return; }
    if (act.size !== top && !climbing && !lighting && now > nextTry && !stopped && ALL - frame > 330) climbWK().catch(() => { climbing = false; nextTry = performance.now() + 30000; }); return;
  }
  if (act.size !== "lo" && (still > 380 && ahead(act) < .4 || still > 4000)) { drop(); return; }      // кончились данные; если данные есть, а кадры стоят (компьютер задумался) — качество не роняем
  if (still > 1500) { if (now - kick > 1200) play(); if (act.size === "lo") moved = now; return; }
  if (act.size !== "lo" && !climbing && !lighting && !stopped && frame < ALL - 90 && (frame > 150 && ahead(act) < 1.6 && fall > .15)) { ease(1); return; }
  if (act.size !== "lo" && !act.zero && !climbing && !lighting && !stopped && frame > ALL - 75 && frame < ALL - 45) { ease(0); return; }      // начало круга в чётком виде ещё не скачано — проедем стык на лёгком
  if (act.size !== top && (act.size === "lo" || top === "hi") && ALL - frame > 260 && !climbing && !lighting && now > nextTry && !stopped && ahead(act) > 5) climb().catch(e => { console.warn("видео", e); climbing = false; nextTry = performance.now() + 5000; });
}
function step(now, dt) {
  if (!act) return;
  if (busy !== "swap" && !act.requestVideoFrameCallback && !act.paused) seen(of(act));
  if (running) rate = Math.min(1, rate + dt * .55); else if (stopAt >= 0) rate = Math.min(rate, Math.max(.22, .22 + .78 * gap(stopAt, frame) / stopLen));      // дом мягко тормозит примерно за полсекунды
  if (manual && (running || stopAt >= 0)) { pos += dt * FPS * rate; const k = Math.floor(pos) % ALL; if (!act.seeking && act.readyState >= 2 && k !== frame) { act.currentTime = at(k); seen(k); } }
  if (!act.paused && Math.abs(act.playbackRate - rate) > .04 || rate === 1 && act.playbackRate !== 1) act.playbackRate = rate;
  watch(now);
}
/* Заставка. Сначала чёткое видео с запасом в несколько секунд, потом дом трогается, и только тогда заставка уходит.
   Скорость сети меряем по самому видео: не тянет самое чёткое — берём среднее, не тянет и его — лёгкое. */
async function load(set, progress, move) {
  cur = set; await codec; const t0 = performance.now(), order = top === "hi" ? ["hi", "md", "lo"] : top === "md" ? ["md", "lo"] : ["lo"]; let v, done = 0; const up = p => { done = Math.max(done, p); progress(Math.min(1, done)); };
  loadPoster(set).decode().then(() => { cam.style.backgroundImage = `url("${poster[set].src}")`; }, () => {});
  if (wk) {
    if (move) { await probe(); up(.3); }
    for (let z = move ? fits(set) : top === "hi" ? "md" : top; ; z = "lo") {
      v = act = el(set, z); const t = performance.now(); let ok = false, no = false; if (move) v.play().catch(e => { no = e.name === "NotAllowedError"; });
      while (!v.bad && !no && performance.now() - t < (!move ? 1500 : z === "lo" ? 9000 : 6000)) { await sleep(40); up(.3 + .62 * Math.max(v.readyState / 4 * .8, Math.min(1, v.currentTime / .4))); if (move ? v.readyState > 3 && v.currentTime > .3 : v.readyState >= 2) { ok = true; break; } }
      if (no) { manual = true; pos = 0; log.push("автозапуск запрещён"); await Promise.race([poster[set].decode().catch(() => 0), sleep(5000)]); break; }      // режим экономии энергии: показываем готовый кадр, дом поедет после первого касания
      if (ok || z === "lo" || !move) break; log.push(`${z} не пошло, сеть ${known.toFixed(1)}`); v.bad = false; kill(v);
    }
    if (!move) await Promise.race([poster[set].decode().catch(() => 0), sleep(4000)]);
  } else { let retry = 0; for (const size of order) {
    v = act = el(set, size); mark0 = null; let t1 = performance.now(), first = false; const needS = size === "lo" ? 2.5 : 4; let ok = false;
    for (;;) {
      await sleep(40); if (v.bad) break; if (!first && ahead(v) > 0) { first = true; if (performance.now() - t1 < 6000) t1 = performance.now(); } const w = (performance.now() - t1) / 1000, a = ahead(v), n = speed(), B = MBIT[set][size]; up(.92 * Math.min(1, a / needS) * (v.readyState >= 2 ? 1 : .5));
      const calm = n > B * 1.15 || a >= 8 && a > w * 1.6 || v.networkState === 1 && a >= needS * 1.5 || a >= Math.min(16, needS + (B * 1.15 - n) / B * 40);      // сеть быстрее видео — хватит нескольких секунд, медленнее — нужен запас побольше
      if (v.readyState >= 3 && a >= needS && calm) { ok = true; break; }
      if (size !== "lo" && w > (n ? 3 : 4.5) && n < B * .9 && a < needS * 2 || size !== "lo" && w > 9) break;
      if (size === "lo" && w > 14) break;
    }
    if (ok || size === "lo") break;
    log.push(`${size} не тянет, сеть ${speed().toFixed(1)}`); v.removeAttribute("src"); v.load(); v.remove(); delete vids[set + "-" + size]; if (v.bad) { order.splice(order.indexOf(size) + 1, 0, size + ""); v.bad = false; if (++retry > 2) break; }
  } }
  if (v.readyState >= 2) v.style.opacity = 1; else v.addEventListener("loadeddata", () => { v.style.opacity = 1; }, {once: true});
  v.zero = true; if (v.size !== "lo") log.push(`сразу ${v.size}, сеть ${speed().toFixed(1)}`); need(0); if (move) { running = true; stopped = false; rate = 1; moved = performance.now() + 800; play(); }
  for (let prev = performance.now(), t2 = prev; ;) {
    await raf(); const now = performance.now(); if (move) step(now, Math.min(.1, (now - prev) / 1000)); prev = now; up(.92 + .08 * Math.min(1, frame / 4));
    if (!move || manual && v.readyState < 2 || frame > 3 || now - t2 > 6000) break;
  }
  up(1); shown = Math.round(performance.now()); nextTry = shown + 300; last = performance.now(); quiet();
}
/* потом, не мешая облёту: лёгкое видео про запас и карты этажей всего круга, чтобы этаж загорался под мышкой мгновенно */
async function quiet() {
  const calm = async (min = 7) => { while (document.hidden || document.body.classList.contains("away") || !act || busy || climbing || (wk ? act.readyState < 4 : ahead(act) < min) && !stopped) await sleep(400); };
  await sleep(1500); for (const u of opt.warm || []) { await calm(3.8); await fetch(u, {priority: "low"}).then(r => r.blob(), () => 0); }
  for (const t = performance.now(); act.size !== top && performance.now() - t < 30000;) await sleep(500); await calm(); if (act.size !== "lo" && !wk) el(cur, "lo");      // запасное лёгкое — после того, как поднялись до самого чёткого
  for (let i = 0; i < ALL / STEP; i += 3) { await calm(); const b = Math.round(frame / STEP); await Promise.all([0, 1, 2].map(k => fetch(`${DIR}id/${String((b + i + k) % (ALL / STEP)).padStart(3, "0")}.webp${VER}`, {priority: "low"}).then(r => r.blob(), () => 0))); await sleep(60); }
}

/* ---------- карты этажей: id (1…16 — этаж, 20… — зона) в каждой точке */
const ids = new Map(), going = new Set(), slot = () => Math.round(frame / STEP) % (ALL / STEP);
function reader() {                                  // скачать карту и разобрать её; работает в отдельном потоке, чтобы облёт и переходы не дёргались
  let cx;
  self.readMap = async (url, W, H) => {
    if (!cx) { const c = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), {width: W, height: H}); cx = c.getContext("2d", {willReadFrequently: true}); }
    const r = await fetch(url); if (!r.ok) throw new Error(r.status); const b = await createImageBitmap(await r.blob(), {colorSpaceConversion: "none"});
    cx.globalCompositeOperation = "copy"; cx.drawImage(b, 0, 0); b.close(); const d = cx.getImageData(0, 0, W, H).data, a = new Uint8Array(W * H), box = new Int16Array(104);
    for (let i = 0; i < 26; i++) { box[i * 4] = W; box[i * 4 + 1] = H; box[i * 4 + 2] = box[i * 4 + 3] = -1; }
    for (let y = 0, q = 0; y < H; y++) for (let x = 0; x < W; x++, q++) { const v = a[q] = Math.round(d[q * 4] / 10), k = v * 4; if (v && v < 26) { if (x < box[k]) box[k] = x; if (y < box[k + 1]) box[k + 1] = y; if (x > box[k + 2]) box[k + 2] = x; if (y > box[k + 3]) box[k + 3] = y; } }
    return {a, box};
  };
}
let worker = null, jobs = new Map(), jobN = 0;
try { if (typeof OffscreenCanvas === "function") {
  worker = new Worker(URL.createObjectURL(new Blob([`(${reader})();onmessage=async e=>{const [n,u,w,h]=e.data;try{const m=await readMap(u,w,h);postMessage([n,m],[m.a.buffer,m.box.buffer])}catch(x){postMessage([n,null,String(x)])}}`], {type: "text/javascript"})));
  worker.onmessage = e => { const j = jobs.get(e.data[0]); jobs.delete(e.data[0]); if (j) e.data[1] ? j[0](e.data[1]) : j[1](new Error(e.data[2])); }; worker.onerror = () => { worker = null; for (const j of jobs.values()) j[1](new Error("поток")); jobs.clear(); };
} } catch (e) { worker = null; }
const readMap = url => { if (worker) return new Promise((ok, no) => { jobs.set(++jobN, [ok, no]); worker.postMessage([jobN, url, MW, MH]); }); if (!window.readMap) reader(); return window.readMap(url, MW, MH); };
async function need(i = slot()) {
  if (ids.has(i)) return ids.get(i).a; if (going.has(i)) { while (going.has(i)) await sleep(30); return ids.has(i) ? ids.get(i).a : null; } going.add(i);
  try {
    const m = await readMap(new URL(`${DIR}id/${String(i).padStart(3, "0")}.webp${VER}`, location.href).href); ids.set(i, m); while (ids.size > 16) ids.delete(ids.keys().next().value); return m.a;
  } catch (e) { console.warn("карта", i, e); await sleep(1500); } finally { going.delete(i); }
}
/* подсветка: рисуется один раз на остановленный кадр, дальше меняется только прозрачность */
let lit = ""; const vx = view.getContext("2d"); view.width = MW; view.height = MH;
const st = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, LUT = new Uint8ClampedArray(26 * 4);
for (let i = 0; i < 26; i++) { const m = i / 25, f = st(.35, .65, m), e = st(.12, .45, m) * (1 - st(.62, .95, m)) * .85, af = .3 * (1 - f) + .2964 * f, a = 1 - (1 - af) * (1 - e); [255, 222, 130].forEach((c, j) => LUT[i * 4 + j] = ([255, 230, 173][j] * e + c * f * af * (1 - e)) / a); LUT[i * 4 + 3] = a * 255; }
function mark(id) {
  const i = slot(), g = ids.get(i), key = i + ":" + id; if (!g) { need(i); return false; } if (lit === key) return true; lit = key; vx.clearRect(0, 0, MW, MH);
  const m = g.a, x0 = Math.max(2, g.box[id * 4] - 3), y0 = Math.max(2, g.box[id * 4 + 1] - 3), x1 = Math.min(MW - 3, g.box[id * 4 + 2] + 3), y1 = Math.min(MH - 3, g.box[id * 4 + 3] + 3), w = x1 - x0 + 1, hh = y1 - y0 + 1; if (w < 1 || hh < 1) return true;
  const o = vx.createImageData(w, hh), d = new Uint32Array(o.data.buffer), L = new Uint32Array(LUT.buffer), h = new Uint8Array(w * (hh + 4));      // считаем только прямоугольник вокруг этажа
  for (let y = -2; y < hh + 2; y++) for (let x = 0, p = (y + 2) * w; x < w; x++, p++) { const q = (y0 + y) * MW + x0 + x; h[p] = (m[q - 2] === id) + (m[q - 1] === id) + (m[q] === id) + (m[q + 1] === id) + (m[q + 2] === id); }
  for (let y = 0, p = 0; y < hh; y++) for (let x = 0; x < w; x++, p++) { const s = h[p] + h[p + w] + h[p + 2 * w] + h[p + 3 * w] + h[p + 4 * w]; if (s) d[p] = L[s]; }
  vx.putImageData(o, x0, y0); return true;
}

/* ---------- кадр: наезд камеры — плавное приближение к точке aim */
let tf = "", T = [0, 0, 1];
function screen(p, W, H) { const c = cover(W, H), q = project(p, frame / SEG); return [T[0] + (c.x + q[0] * c.s) * T[2], T[1] + (c.y + q[1] * c.s) * T[2]]; }
function point(x, y, W, H) { const c = cover(W, H); return [((x - T[0]) / T[2] - c.x) / c.s, ((y - T[1]) / T[2] - c.y) / c.s]; }
function azimuth() { return (opt.a0 + 360 * frame / ALL) * Math.PI / 180; }
function project(p, f) {
  const TX = 18 / opt.lens, TY = TX * 9 / 16;
  const a = (opt.a0 + 360 * f / N) * Math.PI / 180, pos = [opt.center[0] + opt.r * Math.cos(a), opt.center[1] + opt.r * Math.sin(a), opt.h], z = V.norm(V.sub(opt.center, pos)), r = V.norm(V.cross(z, [0, 0, 1])), u = V.cross(r, z), d = V.sub(p, pos), k = V.dot(d, z);
  return [((V.dot(d, r) / k / TX * .5 + .5) * 2400 - 36) / 2328 * MW, ((.5 - V.dot(d, u) / k / TY * .5) * 1350 - 14) / 1310 * MH];      // видео обрезано по краям: 2400×1350 → 2328×1310 от (36, 14)
}
function render(S, W, H) {
  const now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now; step(now, dt);
  view.style.opacity = S.ha > .003 && stopped && !busy && S.hl && mark(S.hl) ? S.ha : 0;
  const e = S.push || 0; let t = "none"; T = [0, 0, 1];
  if (e > .0005) {
    const c = cover(W, H), s = 1 / (1 - .7 * e), k = Math.min(1, e * 1.35), q = project(S.aim || opt.center || [0, 0, 0], frame / SEG), px = c.x + q[0] * c.s, py = c.y + q[1] * c.s;
    const fit = (x, a, w, L) => Math.min(-a * s, Math.max(L - (a + w) * s, x));    // край картинки не должен показаться
    T = [fit(px + (W / 2 - px) * k - px * s, c.x, MW * c.s, W), fit(py + (H / 2 - py) * k - py * s, c.y, MH * c.s, H), s];
    t = `translate3d(${T[0].toFixed(2)}px,${T[1].toFixed(2)}px,0) scale(${s.toFixed(4)})`;
  }
  if (t !== tf) cam.style.transform = tf = t;
}
document.addEventListener("visibilitychange", () => { moved = last = performance.now(); if (!document.hidden && running && !busy) play(); });
return {screen, point, azimuth, load, run, light, render, cover, need, MW, MH, set: o => Object.assign(opt, o), f: () => frame / SEG, stopped: () => stopped && !busy, ids: () => { const g = ids.get(slot()); return g && g.a; }, still: () => act && act.readyState >= 2 ? act : loadPoster(cur),
  seek: k => { token++; running = false; stopAt = -1; stopped = true; act.pause(); frame = ((k % ALL) + ALL) % ALL; act.currentTime = at(frame); return once(act, "seeked", 5000); },
  info: () => ({size: act && act.size, top, cur, frame, running, stopped, rate, busy, manual, climbing, shown, worst, log, paused: act && act.paused, ready: act && act.readyState, ahead: act && +ahead(act).toFixed(1), vids: Object.keys(vids), quality: act && act.getVideoPlaybackQuality && (q => [q.totalVideoFrames, q.droppedVideoFrames])(act.getVideoPlaybackQuality())})};
};

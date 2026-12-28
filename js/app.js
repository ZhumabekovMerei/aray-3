/* ЖК «Арай-3» — облёт дома с выбором этажа и зон. Саму картинку облёта рисует js/orbit.js,
   здесь — управление, подсказки, переходы и страницы (этаж, двор, въезд, вход, паркинг). */
(() => {
"use strict";
const ZONE = {20: "yard", 21: "parking", 22: "entry", 23: "lobby"};
const ZNAME = {20: ["Двор", "на кровле подиума · +5,4 м"], 21: ["Паркинг −1", "41 место · въезд по пандусу"],
               22: ["Въезд и шлагбаум", "гостевая парковка · 22 места"], 23: ["Парадный вход", "портик с гербом"]};
const SCENES = {
  yard:    {eyebrow: "Подиум · отметка +5,4 м", title: "Двор", views: ["Кам_Двор_площадка", "Кам_Фото_двор", "Кам_Беседка", "Кам_Подъезд_двор"],
            text: "Закрытый двор на кровле подиума: игровая площадка, воркаут-круг, лавочки вдоль парапета, садик с беседкой и вход в подъезд."},
  parking: {eyebrow: "Подземный уровень", title: "Паркинг −1", views: ["Кам_Паркинг-1", "Кам_Пандус"], plan: true,
            text: "41 машино-место под двором и платформой. Въезд — по пандусу дугой с восточной стороны и через ворота в южной стене."},
  entry:   {eyebrow: "Улица Әлімхан Ермеков", title: "Въезд", views: ["Кам_Фото_въезд", "Кам_Пандус"],
            text: "Шлагбаум с будкой охраны напротив парадного входа, гостевая парковка вдоль живой изгороди, отдел продаж и гаражи."},
  lobby:   {eyebrow: "Южный фасад", title: "Парадный вход", views: ["Кам_Парадный_вход", "Кам_Фото_въезд"],
            text: "Портик на квадратных колоннах с каннелюрами, золотой герб и вазы, двойной марш гранитных ступеней к витражу входа."},
};
const $ = s => document.querySelector(s);
const stage = $("#stage"), tip = $("#tip");
let M = null, O = null, PL = null, HD = null, HL = null, wantApt = null;                  // model.json, движок облёта, планировки (data/plans.json)
let idleT = 0, hov = 0, hovList = 0, route = "home", busy = false;
let mixTo = 0, lightMode = "auto", intro = null, pointerIn = false;
let hold = false, hl = 0, ha = 0, push = 0, aim = null;           // подсветка (что и насколько), наезд камеры и его цель
let W = innerWidth, H = innerHeight;
/* Слабый компьютер: мало ядер или памяти (или просьба экономить трафик). Берём видео 1600×900, обзор 360° полегче и убираем размытие под панелями */
const LITE = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4 || !!(navigator.connection || {}).saveData, setLite = () => document.documentElement.classList.add("lite"); if (LITE) setLite();
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- загрузка: заставка ждёт шрифты, чёткое видео и данные, чтобы ничего не «допрыгивало» на глазах */
const fonts = Promise.race([new Promise(r => { const l = $("#gfonts"); if (!l || l.media === "all") r(); else { l.addEventListener("load", r); l.addEventListener("error", r); } })
  .then(() => Promise.all(['600 56px "Cormorant Garamond"', '500 44px "Cormorant Garamond"', '400 14px Manrope', '600 14px Manrope'].map(f => document.fonts.load(f, "Арай Aray 3")))).catch(() => {}), new Promise(r => setTimeout(r, 3500))])
  .then(() => document.body.classList.add("fonts"));
async function boot() {
  O = Orbit($("#cam"), $("#view"), {lite: LITE, weak: setLite});                                              // видео начинает скачиваться сразу, не дожидаясь остальных данных
  const move = !REDUCED && !location.hash, ready = O.load(setName(), p => { const t = Math.round(p * 100) + "%"; $("#loader-fill").style.width = t; $("#loader-pct").textContent = t; }, move);
  const pl = fetch("data/plans.json").then(r => r.ok ? r.json() : null).catch(() => null);
  const hd = fetch("data/halls.json").then(r => r.ok ? r.json() : null).catch(() => null);
  M = await (await fetch("data/model.json")).json(); PL = await pl;
  HD = await hd; if (HD) HL = Hall($("#hall"), HD, {go, lite: LITE, calm: REDUCED, apt: (n, i) => { const t = planType(n); return t && t.apts[i]; }, want: i => { wantApt = i; }});
  buildFloorList(); const o = M.orbit; O.set({a0: o.a0, r: o.r, h: o.h, lens: o.lens, center: o.center});
  await Promise.all([ready, fonts]); if (move) { intro = {t: 0, dur: 5.5}; push = .15; aim = [0, 0, 32]; }
  if (!(navigator.connection && navigator.connection.saveData)) O.set({warm: [...Object.values(SCENES).map(x => viewSrc(x.views[0])), ...(HL ? HL.files() : [])]});      // пока дом крутится, заранее и тихо качаем то, на что могут нажать
  const first = ROUTE(alias(location.hash.replace("#", "") || "home"));                      // открыли сразу страницу этажа, холла или двора — показываем её без пролёта, но уже загруженной
  if (first !== "home") { route = first; aim = aimOf(first); push = FAR; document.body.classList.add("away"); navOn(first); await preload(first); showPage(first); await wait(150); }
  prev = performance.now(); requestAnimationFrame(tick); await wait(120); $("#loader").classList.add("done"); document.body.classList.add("ready");
  onRoute();
}
addEventListener("resize", () => { W = innerWidth; H = innerHeight; });
const setName = () => mixTo > .5 ? "night" : "day";

/* ---------- что под курсором */
function idAt(px, py, m = O.ids()) {
  if (!m) { O.need(); return 0; }
  const [x, y] = O.point(px, py, W, H).map(Math.floor);
  if (x < 0 || y < 0 || x >= O.MW || y >= O.MH) return 0;
  const id = m[y * O.MW + x];
  return (id >= 1 && id <= 16) || ZONE[id] ? id : 0;
}
/* Дом под мышкой? Пока он едет, сверяемся не с картой этажей (её надо скачать), а с силуэтом башни и двора из модели — ответ мгновенный, и дом останавливается сразу */
let over = false, boxes = null;
function hull(P) {
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const half = L => { const h = []; for (const p of L) { while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return [...half(P), ...half([...P].reverse())];
}
function overHouse(x, y) {
  if (!boxes) {
    const T = M.tower, a = T.W / 2 + T.EP, b = T.D / 2 + T.CO, top = M.floors[15].z1, box = (P, z0, z1) => P.flatMap(p => [[p[0], p[1], z0], [p[0], p[1], z1]]);
    boxes = [box([[-a, -b], [a, -b], [a, b], [-a, b]], 0, top), box(M.parking.deck, 0, 5.4), box([[-14, -36], [24, -36], [24, -14], [-14, -14]], 0, .5)];
  }
  return boxes.some(B => { const h = hull(B.map(p => O.screen(p, W, H))), n = h.length; let ok = true;
    for (let i = 0; i < n && ok; i++) { const p = h[i], q = h[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; ok = ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) / l > -8; } return ok; });
}
const AIM = {yard: [-1, 38, 6], parking: [37, -2, 3], entry: [6, -29, 1.5], lobby: [0, -17, 3.5]};      // точки, к которым летит камера (м, оси модели)
const hallOf = r => HL ? HL.floorOf(r) : 0;             // этаж, если это страница холла или квартиры
function aimOf(r) { if (r.startsWith("floor-") || hallOf(r)) { const fl = M.floors[(hallOf(r) || +r.split("-")[1]) - 1]; return [0, 0, (fl.z0 + fl.z1) / 2]; } return AIM[r]; }

/* ---------- цикл */
let prev = performance.now();
function tick(now) {
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
  if (intro) { intro.t += dt; const u = Math.min(1, intro.t / intro.dur); push = .15 * (1 - glide(u)); if (u >= 1) { intro = null; push = 0; } }      // вступление: камера отъезжает, дом уже поворачивается
  idleT += dt; if (hov || hovList || over) idleT = 0;
  O.run(!hold && !REDUCED && route === "home" && !busy && !hov && !hovList && !over && (!!intro || idleT > .9 || !O.stopped()));      // под курсором дом мягко останавливается, потом едет дальше
  O.light(setName());
  const want = glow || (busy || route !== "home" ? 0 : hovList || hov);                         // подсветка плавно гаснет и загорается
  if (want !== hl && ha > .01) ha -= ha * Math.min(1, dt * 11); else { if (want !== hl) { hl = want; ha = 0; } if (!hl || O.stopped()) ha += ((hl ? 1 : 0) - ha) * Math.min(1, dt * 6); }
  O.render({hl, ha, push, aim}, W, H);
  over = !!lastPt && route === "home" && !busy && overHouse(lastPt[0], lastPt[1]);
  if (lastPt && route === "home" && !busy) { const id = O.stopped() ? idAt(lastPt[0], lastPt[1]) : 0; if (id !== hov) setHover(id); }
  requestAnimationFrame(tick);
}

/* ---------- мышь / касание: дом поворачивается сам, вручную не крутится — только наведение и нажатие */
let lastPt = null, downAt = null;
stage.addEventListener("pointerdown", e => {
  if (route !== "home" || busy) return;
  downAt = [e.clientX, e.clientY];
});
stage.addEventListener("pointermove", e => {
  if (route !== "home" || busy || e.pointerType !== "mouse") return;
  lastPt = [e.clientX, e.clientY]; moveTip(e.clientX, e.clientY);
});
stage.addEventListener("pointerup", e => {
  if (!downAt || route !== "home" || busy) return;
  const tap = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 10; downAt = null;
  if (!tap) return; const x = e.clientX, y = e.clientY;
  if (O.ids()) { const id = idAt(x, y); if (id) open(id); }
  else O.need().then(m => { const id = m ? idAt(x, y, m) : 0; if (id && route === "home" && !busy) open(id); });      // первое касание: карта этажей этого кадра ещё не скачана — дожидаемся, а не теряем нажатие
});
stage.addEventListener("pointercancel", () => { downAt = null; });
stage.addEventListener("pointerleave", () => { lastPt = null; over = false; setHover(0); });

function setHover(id) {
  if (id === hov) return; hov = id; warmFloor(id);
  stage.classList.toggle("over", !!id);
  if (id) {
    const fl = M.floors[id - 1];
    tip.querySelector("b").textContent = id >= 20 ? ZNAME[id][0] : `${id} этаж`;
    tip.querySelector("span").textContent = id >= 20 ? ZNAME[id][1] : (fl ? `отметка +${fmt(fl.z0)} м${fl.mansard ? " · мансарда" : ""}` : "");
  }
  tip.classList.toggle("on", !!id);
  document.querySelectorAll("#fl-list button").forEach(b => b.classList.toggle("on", +b.dataset.n === id));
}
let tx = 0, ty = 0, tX = 0, tY = 0;
function moveTip(x, y) { tX = x + 18; tY = y + 18; }
(function tipLoop() { tx += (tX - tx) * 0.22; ty += (tY - ty) * 0.22; tip.style.transform = `translate3d(${tx}px,${ty}px,0)`; requestAnimationFrame(tipLoop); })();
const fmt = v => v.toFixed(1).replace(".", ",");

/* ---------- список этажей */
function buildFloorList() {
  const ol = $("#fl-list");
  for (let n = 16; n >= 1; n--) {
    const li = document.createElement("li"), b = document.createElement("button");
    b.textContent = n; b.dataset.n = n; b.title = `${n} этаж`;
    b.onmouseenter = () => { hovList = n; idleT = 0; warmFloor(n); }; b.onmouseleave = () => { hovList = 0; };
    b.onclick = () => go(entry(n));
    li.appendChild(b); ol.appendChild(li);
  }
}

/* ---------- маршруты и переходы */
function go(r) { if (("#" + r) !== location.hash) location.hash = r === "home" ? "" : r; else onRoute(); }
document.addEventListener("click", e => { const a = e.target.closest("[data-go]"); if (a) { e.preventDefault(); const r = a.dataset.go; go(isFloor(r) ? entry(+r.slice(6)) : r); } });
addEventListener("hashchange", onRoute);
function open(id) { go(id >= 20 ? ZONE[id] : entry(id)); }
const entry = n => HL && HL.main(n) || `floor-${n}`;    // что открыть по нажатию на этаж: обзор 360°, а где его ещё нет — план
let warmT = 0; function warmFloor(n) { clearTimeout(warmT); if (n && n < 20 && HL && HL.main(n)) warmT = setTimeout(() => HL.preload(HL.main(n)), 120); }      // навели на этаж — его обзор уже качается

/* «Проваливаемся»: камера летит к выбранной точке. На этаж — его контур отрывается от дома, разворачивается к нам и ложится ровно в план; назад — складывается обратно в дом */
const FAR = .72, glide = u => .5 - .5 * Math.cos(Math.PI * Math.min(1, Math.max(0, u)));
let flight = 0, glow = 0;                            // glow — этаж, который горит, пока готовится вход в него
function anim(ms, f) { const t0 = performance.now(); return new Promise(ok => (function step() { const t = performance.now() - t0; f(Math.min(t, ms)); t < ms ? requestAnimationFrame(step) : ok(); })()); }
function fly(to, ms) { const from = push, my = ++flight; return anim(ms, t => { if (my === flight) push = from + (to - from) * glide(t / ms); }); }
const isFloor = r => r.startsWith("floor-"), pageOf = r => isFloor(r) ? $("#floor") : hallOf(r) ? $("#hall") : SCENES[r] ? $("#scene") : null;
function lifter(n) {                                 // контур этажа n: u = 0 — на доме, u = 1 — в плане
  const t = planType(n), fl = M.floors[n - 1], pts = t ? (t.slab || PL.slab).map(p => [p[0] - 12.3, 13.8 - p[1]]) : outline(n), off = t ? [12.3, 13.8] : [0, 0], [lo, hi] = $("#lift").children, mix = (a, b, u) => a + (b - a) * u;
  return u => {
    const K = $("#plan").getScreenCTM(); if (!K) return; const az = O.azimuth(), r = [-Math.sin(az), Math.cos(az)], f = [-Math.cos(az), -Math.sin(az)], az1 = az + Math.atan2(Math.sin(-Math.PI / 2 - az), Math.cos(-Math.PI / 2 - az));
    const E = [K.a * off[0] + K.e, K.d * off[1] + K.f], a = mix(az, az1, u), sa = Math.sin(a), ca = Math.cos(a);
    [[lo, fl.z0], [hi, fl.z1]].forEach(([el, z]) => {
      const S = p => O.screen([p[0], p[1], z], W, H), C = S([0, 0]), k0 = (S([r[0] * 5, r[1] * 5])[0] - C[0]) / 5, y0 = (C[1] - S([f[0] * 5, f[1] * 5])[1]) / 5;
      const k = Math.exp(mix(Math.log(k0), Math.log(K.a), u)), ky = k * mix(y0 / k0, 1, u), cx = mix(C[0], E[0], u), cy = mix(C[1], E[1], u);
      el.setAttribute("points", pts.map(p => {
        const s0 = S(p), dx = s0[0] - (C[0] + k0 * (r[0] * p[0] + r[1] * p[1])), dy = s0[1] - (C[1] - y0 * (f[0] * p[0] + f[1] * p[1]));      // перспектива дома, постепенно сходит на нет
        return (cx + k * (-sa * p[0] + ca * p[1]) + dx * (1 - u)).toFixed(1) + "," + (cy + ky * (ca * p[0] + sa * p[1]) + dy * (1 - u)).toFixed(1);
      }).join(" "));
    });
    lo.style.opacity = 1 - u;
  };
}
async function unfold(n) {                           // дом → план этажа
  const F = $("#floor"), L = $("#lift"); F.classList.add("wait"); F.querySelector(".floor-grid").scrollTop = 0; showFloor(n); const draw = lifter(n); let on = false;
  draw(0); L.classList.add("on"); fly(FAR, 1900);
  await anim(2000, t => { draw(glide((t - 420) / 1530)); if (!on && t > 520) { on = true; F.classList.add("on"); F.setAttribute("aria-hidden", "false"); } });
  F.classList.remove("wait"); await wait(120); L.classList.remove("on"); await wait(380); locator(n);
}
async function fold(n) {                             // план этажа → дом
  const F = $("#floor"), L = $("#lift"), draw = lifter(n); let off = false, ui = false;
  draw(1); L.classList.add("on"); F.classList.add("wait"); await wait(260); fly(0, 2100);
  await anim(1900, t => { draw(1 - glide((t - 60) / 1700)); if (!off && t > 120) { off = true; pageOff(); } if (!ui && t > 1150) { ui = true; document.body.classList.remove("away"); } });
  L.classList.remove("on"); await wait(250); F.classList.remove("wait");
}
/* где сейчас на экране: полоска этажа на фасаде; холл на плане; щель посередине */
function band(n) { const fl = M.floors[n - 1], T = M.tower, a = T.W / 2 + T.EP, b = T.D / 2 + T.CO, xs = [[-a, -b], [a, -b], [a, b], [-a, b]].map(p => O.screen([...p, (fl.z0 + fl.z1) / 2], W, H)[0]), y0 = O.screen([0, 0, fl.z1], W, H)[1], y1 = O.screen([0, 0, fl.z0], W, H)[1], x0 = Math.min(...xs), x1 = Math.max(...xs), p = (x1 - x0) * .06; return [x0 + p, y0, x1 - x0 - 2 * p, y1 - y0]; }
function hallRect() { const K = $("#plan").getScreenCTM(); return K ? [K.a * 9.3 + K.e, K.d * 4.6 + K.f, K.a * 3.3, K.d * 14] : slit(); }
const slit = () => [W * .3, H * .5 - 2, W * .4, 4], spotOf = p => { const [x, y] = O.screen(p, W, H); return [x - 40, y - 24, 80, 48]; };
const isPano = r => !!HL && r.startsWith("pano-") && !!hallOf(r);
async function dive(r) {                             // дом → обзор этажа: этаж загорается, камера летит к нему, и он раскрывается во весь экран
  const n = hallOf(r), got = HL.prepare(r); got.catch(() => {}); glow = n; await Promise.race([got, wait(900)]); const z = fly(1, 2500); await got; await wait(220); glow = 0; await HL.open(r, () => band(n)); await z;
}
async function rise(was) {                           // обзор этажа → дом: экран сжимается обратно в полоску этажа, камера отъезжает
  const n = hallOf(was); flight++; push = 1; O.render({hl: 0, ha: 0, push, aim}, W, H); const c = HL.close(() => band(n)); await wait(160); const z = fly(0, 2300); setTimeout(() => document.body.classList.remove("away"), 1300); await Promise.all([c, z]); HL.off();
}
function hide(p) { p.style.transition = "none"; p.classList.remove("on"); p.setAttribute("aria-hidden", "true"); $("#park").classList.remove("on"); $("#park").hidden = true; p.getBoundingClientRect(); p.style.transition = ""; }
const zoomPlan = (out, r) => $("#floor .floor-grid").animate([{transform: "none", opacity: 1}, {transform: "scale(2.1)", opacity: 0}], {duration: 1500, easing: "cubic-bezier(.6,0,.3,1)", direction: out ? "normal" : "reverse", fill: "both"});
async function through(was, r) {                     // переходы, где с одной стороны обзор 360°: план ↔ обзор, двор → обзор и обратно
  const a = pageOf(was), F = $("#floor .floor-grid"), plan = isFloor(isPano(r) ? was : r);
  if (isPano(r)) {
    await HL.prepare(r); const q = plan ? hallRect() : slit(); let an = null; if (plan) { F.style.transformOrigin = `${q[0] + q[2] / 2 - F.offsetLeft}px ${q[1] + q[3] / 2 - F.offsetTop}px`; an = zoomPlan(true); }
    $("#hall").style.zIndex = 8; await HL.open(r, () => q, 1700); $("#hall").style.zIndex = ""; hide(a); if (an) an.cancel();
  } else {
    showPage(r); const b = pageOf(r); b.style.transition = "none"; $("#hall").style.zIndex = 8; let an = null, q = slit(); if (plan) { q = hallRect(); F.style.transformOrigin = `${q[0] + q[2] / 2 - F.offsetLeft}px ${q[1] + q[3] / 2 - F.offsetTop}px`; an = zoomPlan(false); }
    await HL.close(() => q, 1500); $("#hall").style.zIndex = ""; HL.off(); b.style.transition = ""; if (an) an.finished.then(() => an.cancel());
  }
}
/* картинка двора, въезда или входа раскрывается из этого места на доме (и обратно) */
const viewImg = async r => { const i = new Image(); i.fetchPriority = "high"; i.src = viewSrc(SCENES[r].views[0]); await i.decode(); return i; };
async function bloom(r, rect, back) {
  if (REDUCED || !window.FX) return false; const p = $("#scene"); let im; try { im = back ? scImgs[scI] : await viewImg(r); } catch (e) { return false; }
  const done = await FX.run({to: im, rect, back, weak: LITE, ms: back ? 1700 : 2000, start: () => { if (back) hide(p); else { p.style.transition = "none"; } }, step: u => { if (!back && u > .8 && !p.classList.contains("on")) { sceneText(r); still(r); p.classList.add("on"); p.setAttribute("aria-hidden", "false"); } }});
  if (!done) return false; if (!back && !p.classList.contains("on")) showPage(r); await wait(40); done(); p.style.transition = ""; return true;
}
function still(r) { const a = scImgs[scI ^= 1], b = scImgs[scI ^ 1], tok = ++viewTok; curView = 0; for (const i of [a, b]) { i.style.transition = "none"; i.classList.remove("on", "drift"); } a.src = viewSrc(SCENES[r].views[0]); a.style.zIndex = 2; b.style.zIndex = 1; a.classList.add("on"); a.getBoundingClientRect(); a.style.transition = b.style.transition = ""; document.querySelectorAll("#sc-thumbs button").forEach((t, j) => t.classList.toggle("on", !j)); setTimeout(() => { if (tok === viewTok) a.classList.add("drift"); }, 900); }
async function cross(was, r) {                       // страница → страница: новая проявляется поверх старой, без чёрной паузы
  if (!REDUCED && HL && (isPano(was) || isPano(r))) return through(was, r);
  const a = pageOf(was), b = pageOf(r); if (a === b) { if (SCENES[r]) await swapScene(r); else showPage(r); return; }
  showPage(r); b.style.zIndex = 8; const e = "cubic-bezier(.4,0,.2,1)";
  if (!REDUCED) { a.animate([{transform: "none"}, {transform: hallOf(r) ? "scale(1.12)" : "scale(1.03)"}], {duration: 1000, easing: e}); if (b !== $("#hall")) b.animate([{transform: hallOf(was) ? "scale(.95)" : "scale(1.03)"}, {transform: "none"}], {duration: 1000, easing: e}); }
  await wait(1000); a.style.transition = "none"; a.classList.remove("on"); a.setAttribute("aria-hidden", "true"); $("#park").classList.remove("on"); $("#park").hidden = true; b.style.zIndex = ""; a.getBoundingClientRect(); a.style.transition = "";
}
const alias = r => { const m = /^hall-(\d+)$/.exec(r); if (m) return HL && HL.main(+m[1]) || r; const p = /^pano-(\d+)$/.exec(r); return p && HL && !hallOf(r) && hallOf('hall-' + p[1]) ? 'hall-' + p[1] : r; };      // старые ссылки на холл ведут в обзор 360°
const ROUTE = r => r === "home" || SCENES[r] || (hallOf(r) && !(r.startsWith("hall-") && HL.main(hallOf(r)) !== r)) || (/^floor-(\d+)$/.test(r) && +r.slice(6) >= 1 && +r.slice(6) <= 16) ? r : "home";
function navOn(r) { document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("on", a.dataset.go === r || ((isFloor(r) || hallOf(r)) && a.dataset.go.startsWith("floor")))); }
async function onRoute() {
  if (!M || !O) return;
  let r = ROUTE(alias(location.hash.replace("#", "") || "home"));
  if (busy) { pending = r; return; }
  if (r === route) return;
  busy = true; setHover(0); lastPt = null; over = false; navOn(r);
  const was = route; route = r; const bar = setTimeout(() => document.body.classList.add("loading"), 400);
  try {
    if (r === "home") {
      aim = aimOf(was) || aim;
      if (isFloor(was) && !REDUCED) await fold(+was.slice(6));
      else if (isPano(was) && !REDUCED) await rise(was);
      else if (SCENES[was] && !REDUCED && (push = 1, flight++, true)) { const at = aim, z = wait(150).then(() => fly(0, 2200)); setTimeout(() => document.body.classList.remove("away"), 1300); if (!await bloom(was, () => spotOf(at), true)) pageOff(); await z; pageOff(); }
      else { pageOff(); setTimeout(() => document.body.classList.remove("away"), 700); await fly(0, REDUCED ? 1 : 2000); }
    } else if (was === "home") {
      if (intro) { intro = null; }
      document.body.classList.add("away"); aim = aimOf(r); const got = preload(r);
      if (isFloor(r) && !REDUCED) await unfold(+r.slice(6));
      else if (isPano(r) && !REDUCED) await dive(r);
      else if (SCENES[r] && !REDUCED) { const z = fly(1, 2300), at = aim; await Promise.all([wait(260), got]); if (!await bloom(r, () => spotOf(at))) { showPage(r); await wait(1100); } await z; }
      else { const z = fly(FAR, REDUCED ? 1 : 1900); await Promise.all([wait(REDUCED ? 0 : 750), got]); showPage(r); await Promise.all([z, wait(1100)]); }
    } else { await preload(r); if (hallOf(was) && hallOf(r)) await HL.move(r); else await cross(was, r); aim = aimOf(r); flight++; push = FAR; } if (glow) glow = 0;
  } finally { glow = 0; clearTimeout(bar); document.body.classList.remove("loading"); busy = false; idleT = 0; }
  if (pending) { const p = pending; pending = null; if (p !== route) onRoute(); }
}
let pending = null;
const wait = ms => new Promise(r => setTimeout(r, ms));
function pageOff() {
  for (const p of document.querySelectorAll(".page")) { p.classList.remove("on"); p.setAttribute("aria-hidden", "true"); }
  $("#park").classList.remove("on"); setTimeout(() => $("#park").hidden = true, 900);
}
function showPage(r) {
  const p = pageOf(r); if (isFloor(r)) showFloor(+r.slice(6)); else if (hallOf(r)) HL.show(r); else showScene(r);
  p.classList.add("on"); p.setAttribute("aria-hidden", "false");
}

/* ---------- этаж: контур по модели */
let curFloor = 8;
function showFloor(n, dir) {
  const fl = M.floors[n - 1];
  const apply = () => {
    curFloor = n;
    $("#f-num").textContent = n;
    const t = planType(n), z = PL && PL.z[n];
    $("#f-kind").textContent = n === 1 ? "первый этаж · вход" : t && t.kind === "tech" ? "технический этаж" : fl.mansard ? "мансардный этаж" : "жилой этаж";
    $("#f-z").textContent = z != null ? `${z > 0 ? "+" : "±"}${z.toFixed(3).replace(".", ",")}` : `${fl.z0 > 0 ? "+" : ""}${fmt(fl.z0)} м`;
    $("#f-h").textContent = z != null && n < 15 ? (n === 1 ? "3,6 м" : "3,3 м") : `${fmt(fl.z1 - fl.z0)} м`;
    const res = t ? t.apts.filter(a => a.kind !== "office") : [];
    const kv = t && !t.kind;
    $("#f-wl").textContent = kv || (t && t.apts.length) ? "Квартир" : "Окна";
    $("#f-win").textContent = kv || (t && t.apts.length) ? `${res.length}` : t && t.kind === "tech" ? "слуховые" : fl.mansard ? "круглые и слуховые окна" : "на 4 стороны";
    if (HD && HD.floors[n] && res.length === (t ? t.apts.length : 0)) { $("#f-wl").textContent = "Квартир"; $("#f-win").textContent = HD.floors[n].flats.length; }      // сколько дверей с номерами на самом деле
    $("#f-note").textContent = t && t.kind === "tech" ? "Технический этаж под кровлей: лестница, лифты и венткамеры."
      : t && t.kind === "empty" ? `Чертёж ${n} этажа пока не прислан — показаны стены, общие для этажей 3–14.`
      : n === 6 ? "Планировка как на 3 этаже: отдельного листа для 6 этажа в чертежах нет. Наведите на квартиру — покажем комнаты и площади."
      : t ? "Наведите на квартиру — покажем комнаты и площади. План снят с рабочих чертежей, площади — по чертежу."
      : `Чертёж ${n} этажа пока не прислан. Показан контур этажа по модели.`;
    $("#f-up").disabled = n >= 16; $("#f-down").disabled = n <= 1;
    const hb = $("#f-hall"); hb.hidden = !(HD && HD.floors[n]); hb.href = "#" + (HL ? HL.main(n) : "hall-" + n); hb.querySelector("i").style.backgroundImage = hb.hidden ? "" : `url("img/halls/${n}_hall.webp?v=${HD.v}")`;
    plan(n); if (!busy) locator(n); else setTimeout(() => { if (route === `floor-${n}` && !busy) locator(n); }, 2600);
  };
  if (!dir) return apply();
  const p = $("#plan"); p.classList.add(dir > 0 ? "swap-up" : "swap-down");
  setTimeout(() => { apply(); p.classList.remove("swap-up", "swap-down"); p.style.transition = "none"; p.classList.add(dir > 0 ? "swap-down" : "swap-up");
    requestAnimationFrame(() => { p.style.transition = ""; p.classList.remove("swap-up", "swap-down"); }); }, 650);
  route = `floor-${n}`; aim = aimOf(route); history.replaceState(null, "", "#" + route);
}
$("#f-up").onclick = () => curFloor < 16 && showFloor(curFloor + 1, 1);
$("#f-down").onclick = () => curFloor > 1 && showFloor(curFloor - 1, -1);
addEventListener("keydown", e => {
  if (route.startsWith("floor-")) { if (e.key === "ArrowUp") $("#f-up").click(); if (e.key === "ArrowDown") $("#f-down").click(); }
  if (e.key === "Escape" && route !== "home") go(hallOf(route) ? HL.back(route) : "home");
});

function outline(n) {                               // контур в осях модели (м), +Y — двор
  const T = M.tower, w = T.W / 2, d = T.D / 2;
  if (n >= 15) { const h = 10.45; return [[-h, -h], [h, -h], [h, h], [-h, h]]; }
  const S = [[-w, -d], [-T.BH, -d], [-T.BH, -d - T.BO], [-T.CH, -d - T.BO], [-T.CH, -d - T.CO], [T.CH, -d - T.CO], [T.CH, -d - T.BO], [T.BH, -d - T.BO], [T.BH, -d]];
  const E = [[w, -d], [w, -T.UB], [w + T.EP, -T.UB], [w + T.EP, T.UB], [w, T.UB]];
  const Nn = [[w, d], [T.BH, d], [T.BH, d + T.BO], [T.CH, d + T.BO], [T.CH, d], [-T.CH, d], [-T.CH, d + T.BO], [-T.BH, d + T.BO], [-T.BH, d]];
  const Ww = [[-w, d], [-w, T.UB], [-w - T.EP, T.UB], [-w - T.EP, -T.UB], [-w, -T.UB]];
  return [...S, ...E, ...Nn, ...Ww];
}
function windows(n) {
  const T = M.tower, w = T.W / 2, d = T.D / 2, L = [];
  if (n >= 15) { for (const s of [-1, 1]) L.push([[-1.1, s * 10.45], [1.1, s * 10.45]], [[s * 10.45, -1.1], [s * 10.45, 1.1]]); return L; }
  for (const s of [-1, 1]) {
    L.push([[s * T.BU - T.BWN / 2, -d - T.BO], [s * T.BU + T.BWN / 2, -d - T.BO]], [[s * T.BU - T.BWN / 2, d + T.BO], [s * T.BU + T.BWN / 2, d + T.BO]]);
    for (const [u, ww, off] of [[T.UW, T.WW, T.EP], [T.UC, T.WC, T.EP], [T.US, T.WS, 0]])
      for (const sx of [-1, 1]) L.push([[sx * (w + off), s * u - ww / 2], [sx * (w + off), s * u + ww / 2]]);
    for (const sx of [-1, 1]) L.push([[sx * w, s * (T.UB - 0.05)], [sx * (w + T.EP), s * (T.UB - 0.05)]]);
  }
  if (n > 1) L.push([[-T.CH + 0.05, -d - T.CO], [T.CH - 0.05, -d - T.CO]]);
  L.push([[-1.7, d], [1.7, d]]);
  return L;
}
function plan(n) {
  if (planType(n)) return drawPlan(n);
  $("#f-apts").innerHTML = ""; $(".floor-plan").classList.remove("has-card");
  const svg = $("#plan"), ns = "http://www.w3.org/2000/svg", T = M.tower;
  svg.setAttribute("viewBox", "-25 -25 50 50");
  svg.innerHTML = "";
  const el = (tag, at, parent = svg) => { const e = document.createElementNS(ns, tag); for (const k in at) e.setAttribute(k, at[k]); parent.appendChild(e); return e; };
  const P = p => `${p[0].toFixed(2)},${(-p[1]).toFixed(2)}`;
  const g = el("g", {});
  const o = outline(n), pth = el("path", {d: "M" + o.map(P).join("L") + "Z", class: "wall draw"}, g);
  const len = pth.getTotalLength ? pth.getTotalLength() : 200; pth.style.setProperty("--len", len);
  if (n === 1) {                                     // портик и лестница на улицу
    el("rect", {x: -2.75, y: T.D / 2, width: 5.5, height: 7.4, class: "gold"}, g);
    for (let k = 1; k < 9; k++) el("line", {x1: -2.6, x2: 2.6, y1: T.D / 2 + 0.3 * k + 0.5, y2: T.D / 2 + 0.3 * k + 0.5, class: "dim"}, g);
    el("text", {x: 0, y: T.D / 2 + 9.0, "text-anchor": "middle", class: "lbl"}, g).textContent = "ПАРАДНЫЙ ВХОД";
  }
  if (n === 2) el("text", {x: 0, y: -T.D / 2 - 4.2, "text-anchor": "middle", class: "lbl"}, g).textContent = "ВЫХОД ВО ДВОР";
  windows(n).forEach(([a, b], i) => { const l = el("line", {x1: a[0], y1: -a[1], x2: b[0], y2: -b[1], class: "win"}, g); l.style.opacity = 0;
    l.animate([{opacity: 0}, {opacity: 1}], {duration: 600, delay: 900 + i * 25, fill: "forwards"}); });
  const w = n >= 15 ? 20.9 : T.W, y0 = n >= 15 ? 12.4 : T.D / 2 + T.BO + 2.2;   // размер по ширине
  el("line", {x1: -w / 2, x2: w / 2, y1: y0, y2: y0, class: "dim"}, g);
  for (const s of [-1, 1]) el("line", {x1: s * w / 2, x2: s * w / 2, y1: y0 - 0.5, y2: y0 + 0.5, class: "dim"}, g);
  el("text", {x: 0, y: y0 + 1.4, "text-anchor": "middle", class: "dimt"}, g).textContent = `${fmt(w)} м`;
  const lab = [[0, -20.2, "ДВОР"], [0, 21.6, "УЛ. ӘЛІМХАН ЕРМЕКОВ"], [19.2, 0.4, "ПАНДУС"], [-19.4, 0.4, "ПРИСТРОЙКА"]];
  for (const [x, y, t] of lab) el("text", {x, y, "text-anchor": "middle", class: "lbl"}, g).textContent = t;
  const c = el("g", {transform: `translate(19,-19) rotate(${M.north_offset_deg})`}, g);              // север
  el("circle", {r: 2.1, class: "gold"}, c); el("path", {d: "M0,-1.7 L0.55,0.4 L0,0 L-0.55,0.4Z", class: "goldf"}, c);
  el("text", {x: 0, y: 0.4, "text-anchor": "middle", class: "lbl", transform: `translate(0,-3) rotate(${-M.north_offset_deg})`}, c).textContent = "С";
}


/* ---------- план этажа по чертежу (data/plans.json, координаты в метрах от осей «1» и «М», север вверх) */
function planType(n) {
  if (!PL) return null;
  if (PL.floors[n]) return PL.types[PL.floors[n]];
  if (n < 3 || n > 14) return null;                 // типовой этаж без чертежа: коробка и общие помещения
  const A = PL.types[PL.floors[3]], ins = inset(PL.slab, 0.45);
  return {kind: "empty", apts: [], common: [{n: "", k: "open", p: ins, c: [0, 0, 0]}, ...A.common.map(r => ({...r, k: (r.k || "") + " box"}))]};
}
function inset(P, d) {                              // сдвиг прямоугольного контура внутрь
  const s = Math.sign(P.reduce((a, p, i) => { const q = P[(i + 1) % P.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0));
  return P.map((p, i) => {
    const a = P[(i + P.length - 1) % P.length], b = P[(i + 1) % P.length];
    const n1 = [-(p[1] - a[1]), p[0] - a[0]], n2 = [-(b[1] - p[1]), b[0] - p[0]], u = v => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l]; };
    const m1 = u(n1), m2 = u(n2);
    return [p[0] + s * d * (m1[0] + m2[0]), p[1] + s * d * (m1[1] + m2[1])];
  });
}
const fa = v => v.toFixed(2).replace(".", ",");
const aptKind = a => a.name ? a.name : a.kind === "office" ? "Офис" : /^\d/.test(a.id) ? `${a.id[0]}-комнатная` : a.id;
const flatNo = (n, id) => { const f = HD && HD.floors[n]; return f ? f.flats.find(k => HD.flats[k].apt === id) || 0 : 0; };
let selApt = -1;
function drawPlan(n) {
  const t = planType(n), svg = $("#plan"), ns = "http://www.w3.org/2000/svg";
  svg.innerHTML = ""; selApt = -1; svg.classList.remove("hl"); $(".floor-plan").classList.add("has-card");
  svg.setAttribute("viewBox", "-4.9 -4.6 34.4 38.9");
  const el = (tag, at, parent = svg) => { const e = document.createElementNS(ns, tag); for (const k in at) e.setAttribute(k, at[k]); parent.appendChild(e); return e; };
  const d = P => "M" + P.map(p => p[0] + "," + p[1]).join("L") + "Z";
  const defs = el("defs", {}), pat = el("pattern", {id: "hatch", width: 0.32, height: 0.32, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)"}, defs);
  el("line", {x1: 0, y1: 0, x2: 0, y2: 0.32, class: "hl-line"}, pat);
  const g = el("g", {class: "pl"});
  el("path", {d: d(t.slab || PL.slab), class: "slab"}, g);
  let k = 0;
  const room = (r, parent) => {
    const cls = "rm" + (r.k ? " " + r.k : "");
    const p = el("path", {d: d(r.p), class: cls}, parent); p.style.animationDelay = (0.05 + k++ * 0.012) + "s";
    if (r.k === "out") el("path", {d: d(r.p), class: "hatch"}, parent);
    const [x, y, rad] = r.c, nm = r.s || r.n;
    if (r.k === "open") return;
    if (rad >= 0.95 && nm.length * 0.3 < rad * 2.6) {
      el("text", {x, y: y - 0.12, class: "rn"}, parent).textContent = nm;
      if (r.a) el("text", {x, y: y + 0.62, class: "ra"}, parent).textContent = fa(r.a);
    } else if (rad >= 0.42 && r.a) el("text", {x, y: y + 0.22, class: "ra s"}, parent).textContent = fa(r.a);
    else if (rad >= 0.42 && r.k && r.k.includes("lift")) el("text", {x, y: y + 0.2, class: "ra s"}, parent).textContent = "лифт";
  };
  t.common.forEach(r => room(r, g));
  (t.cols || []).forEach(([x, y]) => el("rect", {x: x - 0.22, y: y - 0.22, width: 0.44, height: 0.44, class: "col"}, g));
  const gs = t.apts.map((a, i) => {
    const ga = el("g", {class: "apt" + (a.kind === "office" ? " office" : ""), "data-i": i}, g);
    a.rooms.forEach(r => room(r, ga));
    const [x, y] = a.at, w = Math.max(2.1, (flatNo(n, i) ? 1 : a.id.length) * 0.62 + 1.1), b = el("g", {class: "badge", transform: `translate(${x},${y})`}, ga);
    el("rect", {x: -w / 2, y: -0.72, width: w, height: 1.44, rx: 0.72}, b);
    el("text", {x: 0, y: 0.36, class: "bt"}, b).textContent = flatNo(n, i) || a.id;
    ga.onmouseenter = () => hiApt(i, true); ga.onmouseleave = () => hiApt(-1, true);
    ga.onclick = e => { e.stopPropagation(); hiApt(selApt === i ? -1 : i); };
    return ga;
  });
  svg.onclick = () => hiApt(-1);
  // подписи сторон, размер по осям, север
  const lab = [[12.3, -3.3, "ДВОР", 0], [12.3, 32.9, "УЛ. ӘЛІМХАН ЕРМЕКОВ", 0], [-3.7, 14.5, "ПРИСТРОЙКА", -90], [28.3, 14.5, "ПАНДУС", 90]];
  for (const [x, y, s, r] of lab) el("text", {x, y, class: "lbl", transform: `rotate(${r} ${x} ${y})`, "text-anchor": "middle"}, g).textContent = s;
  const y0 = 31.1;
  el("line", {x1: 0, x2: 24.6, y1: y0, y2: y0, class: "dim"}, g);
  for (const x of [0, 4.2, 9.3, 12.3, 15.3, 20.4, 24.6]) el("line", {x1: x, x2: x, y1: y0 - 0.3, y2: y0 + 0.3, class: "dim"}, g);
  el("text", {x: 12.3, y: y0 - 0.45, class: "dimt", "text-anchor": "middle"}, g).textContent = "24,6 м · оси 1–7";
  const c = el("g", {transform: `translate(27.2,-2.6) rotate(${M.north_offset_deg})`}, g);
  el("circle", {r: 1.5, class: "gold"}, c); el("path", {d: "M0,-1.2 L0.4,0.3 L0,0 L-0.4,0.3Z", class: "goldf"}, c);
  el("text", {x: 0, y: 0.3, "text-anchor": "middle", class: "lbl", transform: `translate(0,-2.15) rotate(${-M.north_offset_deg})`}, c).textContent = "С";
  // список квартир
  const list = $("#f-apts"); list.innerHTML = "";
  t.apts.forEach((a, i) => {
    const b = document.createElement("button"); b.dataset.i = i;
    b.innerHTML = `<b>${flatNo(n, i) || a.id}</b><span>${flatNo(n, i) ? "кв. · " : ""}${aptKind(a)}</span><em>${fa(a.total)} м²</em>`;
    b.onmouseenter = () => hiApt(i, true); b.onmouseleave = () => hiApt(-1, true); b.onclick = () => hiApt(selApt === i ? -1 : i);
    if (HD && HD.floors[n]) b.style.order = flatNo(n, i) || 999; list.appendChild(b);
  });
  const w0 = wantApt ?? -1; wantApt = null; hiApt(w0);
  function hiApt(i, hover) {
    if (!hover) selApt = i;
    const show = i >= 0 ? i : selApt;
    gs.forEach((ga, j) => ga.classList.toggle("on", j === show));
    svg.classList.toggle("hl", show >= 0);
    list.querySelectorAll("button").forEach((b, j) => b.classList.toggle("on", j === show));
    const card = $("#f-card");
    let html;
    if (show < 0 && t.kind === "empty") html = `<div class="eyebrow">Планировка</div><h3>Нет чертежа</h3><p>Пришлите фото плана ${n} этажа — квартиры появятся здесь так же, как на соседних этажах.</p>`;
    else if (show < 0) html = t.kind === "tech" ? `<div class="eyebrow">Технический этаж</div><h3>+46,610</h3><ul>${t.common.filter(r => r.a).map(r => `<li><span>${r.n}</span><span>${fa(r.a)}</span></li>`).join("")}</ul><p>Над жилыми этажами: инженерное оборудование, выход на кровлю по лестнице.</p>`
      : `<div class="eyebrow">Планировка</div><h3>Выберите квартиру</h3><p>Наведите курсор на квартиру на плане или в списке слева, нажмите — чтобы закрепить.</p><p>Отметки этажей: ${n === 6 ? "+16,800" : t.marks}</p>`;
    else {
      const i = show, a = t.apts[show], rows = a.rooms.filter(r => r.a).sort((p, q) => (p.k === "out") - (q.k === "out")).map(r => `<li class="${r.k === "out" ? "o" : ""}"><span>${r.n}</span><span>${fa(r.a)}</span></li>`).join("");
      html = `<div class="eyebrow">${a.kind === "office" ? (flatNo(n, i) ? "На чертеже — офис" : "Коммерческое помещение") : "Квартира"}${/[а-я]/.test(a.id) ? " · тип " + a.id : ""}</div>
      <h3>${flatNo(n, i) ? "Квартира " + flatNo(n, i) : aptKind(a)}</h3><div class="ar"><span><b>${fa(a.total)}</b> м² общая</span>${a.living ? `<span><b>${fa(a.living)}</b> м² жилая</span>` : ""}</div><ul>${rows}</ul>
      ${a.kind === "office" ? "" : "<p>Лоджии и балконы входят в общую площадь с коэффициентом 0,5.</p>"}${a.note ? `<p>${a.note}</p>` : ""}${flatNo(n, i) ? `<a class="hbtn" href="#flat-${flatNo(n, i)}">Подойти к двери</a>` : HD && HD.floors[n] ? "<p>Своей двери с номером на этаже нет: возможно, объединена с соседней квартирой.</p>" : ""}`;
    }
    if (card.dataset.k === String(show) + n) return;
    card.dataset.k = String(show) + n;
    card.classList.add("swap"); clearTimeout(card._t);
    card._t = setTimeout(() => { card.innerHTML = html; card.classList.toggle("idle", show < 0); card.classList.remove("swap"); }, card.innerHTML ? 180 : 0);
  }
}

/* мини-кадр: где этот этаж на фасаде */
function locator(n) {
  const c = $("#f-loc"), x = c.getContext("2d"), src = O.still(), m = O.ids(), MW = O.MW, MH = O.MH;
  c.width = 640; c.height = 360;
  if (!m || !O.stopped() || !src || src.complete === false) { O.need(); setTimeout(() => { if (route === `floor-${n}`) locator(n); }, 200); return; }
  const k = document.createElement("canvas"); k.width = 640; k.height = 360; const kx = k.getContext("2d"), o = kx.createImageData(640, 360), d = new Uint32Array(o.data.buffer);      // маску кладём поверх кадра, сам кадр из видеокарты не читаем — без рывка
  for (let yy = 0, p = 0; yy < 360; yy++) for (let xx = 0, r = Math.floor(yy * MH / 360) * MW; xx < 640; xx++, p++) d[p] = m[r + Math.floor(xx * MW / 640)] === n ? 0xB278BEE8 : 0x73000000;
  kx.putImageData(o, 0, 0); x.drawImage(src, 0, 0, 640, 360); x.drawImage(k, 0, 0);
}

/* ---------- сцены: двор, въезд, вход, паркинг */
let scImgs = [$("#sc-a"), $("#sc-b")], scI = 0, viewTok = 0, curScene = null, curView = 0;
const viewSrc = v => `img/views/${v}_${mixTo > 0.5 && v !== "Кам_Паркинг-1" ? "night" : "day"}.webp?v=2`;
const thumb = v => viewSrc(v).replace("views/", "views/t/");
function preload(r) {                                // готово, когда картинка новой страницы скачана и раскодирована (ждём не дольше 6 с)
  let p = null; if (hallOf(r)) p = HL.preload(r); else if (SCENES[r]) { const i = new Image(); i.fetchPriority = "high"; i.src = viewSrc(SCENES[r].views[0]); p = i.decode().catch(() => {}); }
  return Promise.race([p || Promise.resolve(), wait(6000)]);
}
async function wave(src) {                            // волна света меняет один кадр сцены на другой
  if (REDUCED || !window.FX) return false; const a = scImgs[scI], n = new Image(); n.src = src; try { await n.decode(); if (!a.naturalWidth) return false; } catch (e) { return false; }
  const b = scImgs[scI ^ 1], tok = ++viewTok, done = await FX.run({to: n, from: a, weak: LITE, ms: 1500, start: () => { for (const i of [a, b]) { i.style.transition = "none"; i.classList.remove("on", "drift"); } b.src = src; b.style.zIndex = 2; a.style.zIndex = 1; b.classList.add("on"); }});
  if (!done) return false; scI ^= 1; await b.decode().catch(() => {}); b.getBoundingClientRect(); a.style.transition = b.style.transition = ""; done(); setTimeout(() => { if (tok === viewTok) b.classList.add("drift"); }, 600); return true;
}
async function swapScene(r) {                        // двор ↔ въезд ↔ вход: кадры сменяются наплывом, подпись — следом
  const c = document.querySelector(".scene-card"); c.classList.add("hush"); $("#park").classList.remove("on"); await wait(300); $("#park").hidden = true; const w = setView(0, r); await wait(500); sceneText(r); document.querySelectorAll("#sc-thumbs button").forEach((b, j) => b.classList.toggle("on", !j)); await wait(250); c.classList.remove("hush"); await w; await wait(200);
}
function sceneText(r) {
  const S = SCENES[r]; curScene = r;
  $("#sc-eyebrow").textContent = S.eyebrow; $("#sc-title").textContent = S.title; $("#sc-text").textContent = S.text;
  const th = $("#sc-thumbs"); th.innerHTML = "";
  S.views.forEach((v, i) => { const b = document.createElement("button"); b.style.backgroundImage = `url("${thumb(v)}")`; b.title = "Сменить ракурс";
    b.onclick = () => setView(i); th.appendChild(b); });
  $("#sc-plan").hidden = !S.plan;
}
function showScene(r) { sceneText(r); scImgs.forEach(i => i.classList.remove("on", "drift")); setView(0); }
async function setView(i, r = curScene) {
  const S = SCENES[r]; curView = i;
  document.querySelectorAll("#sc-thumbs button").forEach((b, j) => b.classList.toggle("on", j === i));
  if (scImgs[scI].classList.contains("on") && pageOf(r).classList.contains("on") && await wave(viewSrc(S.views[i]))) return;
  const tok = ++viewTok, next = scImgs[scI ^= 1], prevI = scImgs[scI ^ 1];
  next.classList.remove("on", "drift"); next.src = viewSrc(S.views[i]);
  try { await next.decode(); } catch (e) {}
  if (tok !== viewTok) return;                       // пока кадр грузился, выбрали другой
  next.style.zIndex = 2; prevI.style.zIndex = 1;
  requestAnimationFrame(() => { if (tok !== viewTok) return; next.classList.add("on"); setTimeout(() => { if (tok === viewTok) next.classList.add("drift"); }, 2400); setTimeout(() => { if (tok === viewTok) prevI.classList.remove("on", "drift"); }, 1700); });
}
function refreshScene() { document.querySelectorAll("#sc-thumbs button").forEach((b, i) => b.style.backgroundImage = `url("${thumb(SCENES[curScene].views[i])}")`); setView(curView); }
$("#sc-plan").onclick = () => { const p = $("#park"); p.hidden = false; parkPlan(); requestAnimationFrame(() => p.classList.add("on")); };
$("#pp-close").onclick = () => { const p = $("#park"); p.classList.remove("on"); setTimeout(() => p.hidden = true, 900); };

function parkPlan() {
  const svg = $("#pp-svg"), ns = "http://www.w3.org/2000/svg", P = M.parking; svg.innerHTML = "";
  const xs = P.deck.map(p => p[0]), ys = P.deck.map(p => -p[1]);
  const x0 = Math.min(...xs) - 2, x1 = Math.max(...xs) + 2, y0 = Math.min(...ys) - 2, y1 = Math.max(...ys) + 2;
  svg.setAttribute("viewBox", `${x0} ${y0} ${x1 - x0} ${y1 - y0}`);
  const el = (t, a) => { const e = document.createElementNS(ns, t); for (const k in a) e.setAttribute(k, a[k]); svg.appendChild(e); return e; };
  el("path", {d: "M" + P.deck.map(p => `${p[0]},${-p[1]}`).join("L") + "Z", fill: "rgba(242,234,217,.03)", stroke: "rgba(242,234,217,.55)", "stroke-width": .18});
  const [a, b, c, d] = P.tower; el("rect", {x: a, y: -d, width: b - a, height: d - c, fill: "rgba(201,164,106,.14)", stroke: "#c9a46a", "stroke-width": .12});
  el("text", {x: (a + b) / 2, y: -(c + d) / 2, "text-anchor": "middle", style: "font:600 1.6px Manrope,sans-serif;fill:#c9a46a"}).textContent = "БАШНЯ";
  const [e, f_, g, h] = P.core; el("rect", {x: e, y: -h, width: f_ - e, height: h - g, fill: "rgba(242,234,217,.08)", stroke: "rgba(242,234,217,.4)", "stroke-width": .08});
  el("text", {x: (e + f_) / 2, y: -(g + h) / 2 + 0.4, "text-anchor": "middle"}).textContent = "лифты";
  el("line", {x1: P.gate[0], x2: P.gate[1], y1: 11.0, y2: 11.0, stroke: "#c9a46a", "stroke-width": .5});
  el("text", {x: (P.gate[0] + P.gate[1]) / 2, y: 13.0, "text-anchor": "middle"}).textContent = "ворота";
  for (const s of P.stalls) {
    const deg = -s.a * 180 / Math.PI;
    const r = el("rect", {x: s.x - 2.6, y: -s.y - 1.2, width: 5.2, height: 2.4, rx: .15, class: "st", transform: `rotate(${deg} ${s.x} ${-s.y})`});
    r.onmouseenter = () => { r.classList.add("on"); $("#pp-info").textContent = `Место № ${s.n} · статус подключится из базы ОСИ`; };
    r.onmouseleave = () => { r.classList.remove("on"); $("#pp-info").textContent = "Наведите на место"; };
    el("text", {x: s.x, y: -s.y + 0.4, "text-anchor": "middle"}).textContent = s.n;
  }
}

/* ---------- время Астаны, день и вечер */
function astanaNow() { const d = new Date(); return new Date(d.getTime() + d.getTimezoneOffset() * 60000 + 5 * 3600000); }
function sunAlt(d) {                                // упрощённая формула высоты солнца для Астаны (51,13° с. ш., 71,43° в. д.)
  const doy = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5), hr = d.getHours() + d.getMinutes() / 60;
  const g = 2 * Math.PI / 365 * (doy - 1 + (hr - 12) / 24);
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const ha = ((hr * 60 + eqt + 4 * 71.43 - 60 * 5) / 4 - 180) * Math.PI / 180, lat = 51.13 * Math.PI / 180;
  return Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha)) * 180 / Math.PI;
}
function tickClock() {
  const d = astanaNow(); $("#clock-t").textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (lightMode === "auto") mixTo = sunAlt(d) < -2 ? 1 : 0;
}
function setLight(m) {
  lightMode = m; document.querySelectorAll(".dn button").forEach(b => b.classList.toggle("on", b.dataset.light === m));
  if (m === "day") mixTo = 0; else if (m === "night") mixTo = 1; else tickClock();
  if (curScene && route === curScene) refreshScene();
  if (route.startsWith("floor-")) setTimeout(() => locator(curFloor), 1400);
}
document.querySelectorAll(".dn button").forEach(b => b.onclick = () => setLight(b.dataset.light));
setInterval(tickClock, 15000); tickClock();
window.ARAY = {state: () => ({mixTo, route, busy, hov, hl, ha, push, idleT, ...O.info(), moving: busy}), seek: k => { hold = true; intro = null; push = 0; return O.seek(k); }, free: () => { hold = false; idleT = 9; }};      // для проверки из консоли

boot().catch(e => { console.error(e); $("#loader-pct").textContent = "Не удалось загрузить облёт: " + e.message; });
})();

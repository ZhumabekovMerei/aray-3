/* ЖК «Арай-3» — облёт дома с выбором этажа и зон. Саму картинку облёта рисует js/orbit.js,
   здесь — управление, подсказки, переходы и страницы (этаж, двор, въезд, вход, паркинг). */
(() => {
"use strict";
const N = 60;                                      // кадров облёта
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
let M = null, O = null, PL = null;                  // model.json, движок облёта, планировки (data/plans.json)
let f = 0, vel = 0, idleT = 0, hov = 0, hovList = 0, route = "home", busy = false;
let mix = 0, mixTo = 0, lightMode = "auto", intro = null, pointerIn = false;
let hold = false, hl = 0, ha = 0, push = 0, aim = null;           // подсветка (что и насколько), наезд камеры и его цель
const DPR_MAX = Math.min(window.devicePixelRatio || 1, 1.5);
let dpr = DPR_MAX, W = innerWidth, H = innerHeight, half = false, lastDraw = 0;
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- загрузка */
async function boot() {
  const pl = fetch("data/plans.json").then(r => r.ok ? r.json() : null).catch(() => null);
  M = await (await fetch("data/model.json")).json();
  PL = await pl;
  buildFloorList();
  const o = M.orbit; O = Orbit($("#view"), {n: o.n, a0: o.a0, r: o.r, h: o.h, lens: o.lens, center: o.center});
  await O.load(p => { const t = Math.round(p * 100) + "%"; $("#loader-fill").style.width = t; $("#loader-pct").textContent = t; });
  setLight("auto", true);
  if (!REDUCED && !location.hash) intro = {t: 0, from: -8, dur: 6.5};
  f = intro ? intro.from : 0;
  requestAnimationFrame(tick); setTimeout(() => $("#loader").classList.add("done"), 250);
  onRoute();
}
addEventListener("resize", () => { W = innerWidth; H = innerHeight; });
const wrap = k => ((k % N) + N) % N;

/* ---------- что под курсором */
function idAt(px, py) {
  const c = O.cover(W, H), m = O.ids[wrap(Math.round(f))]; if (!m) return 0;
  const x = Math.floor((px - c.x) / c.s / 2), y = Math.floor((py - c.y) / c.s / 2);
  if (x < 0 || y < 0 || x >= O.MW || y >= O.MH) return 0;
  const id = m[y * O.MW + x];
  return (id >= 1 && id <= 16) || ZONE[id] ? id : 0;
}
const AIM = {yard: [-1, 38, 6], parking: [37, -2, 3], entry: [6, -29, 1.5], lobby: [0, -17, 3.5]};      // точки, к которым летит камера (м, оси модели)
function aimOf(r) { if (r.startsWith("floor-")) { const fl = M.floors[+r.split("-")[1] - 1]; return [0, 0, (fl.z0 + fl.z1) / 2]; } return AIM[r]; }

/* ---------- цикл */
let prev = performance.now(), last = prev, slow = 16, lastDrop = prev + 4000;
document.addEventListener("visibilitychange", () => { slow = 16; lastDrop = performance.now(); });
const ease = u => u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
function tick(now) {
  const dt = Math.min(0.05, (now - prev) / 1000), f0 = f; prev = now;
  if (now - last < 150) slow += ((now - last) - slow) * .04; last = now;                                    // слабая видеокарта: чуть снижаем чёткость, чтобы движение осталось плавным
  if (slow > 30 && now - lastDrop > 3000) { if (dpr > 1) dpr = Math.max(1, dpr * .8); else half = true; lastDrop = now; }   // слабый компьютер: ниже чёткость, потом 30 кадров/с
  let seen = route === "home" || busy;                // на страницах облёт закрыт — не тратим видеокарту
  if (intro) {                                       // вступление: камера отъезжает от дома и останавливается у входа
    intro.t += dt; const u = Math.min(1, intro.t / intro.dur), e = 1 - Math.pow(1 - u, 3);
    f = intro.from * (1 - e); push = .42 * (1 - ease(u)); aim = [0, 0, 40]; if (u >= 1) { intro = null; push = 0; idleT = 0; f = 0; }
  } else if (!hold && route === "home" && !busy) {
    idleT += dt;
    if (idleT > 1.5 && !hovList && !hov && !REDUCED) f += dt * 0.34 * Math.min(1, (idleT - 1.5) / 3);   // медленный самоповорот направо
    else { idleT = Math.min(idleT, 1.5); const r = Math.round(f); f += (r - f) * Math.min(1, dt * 2.6); if (Math.abs(r - f) < .0012) f = r; }   // под курсором мягко встаём на чёткий кадр
  }
  mix += (mixTo - mix) * Math.min(1, dt * 1.5); if (Math.abs(mixTo - mix) < .002) mix = mixTo;
  const want = busy || route !== "home" ? 0 : hovList || hov;                         // подсветка плавно гаснет и загорается
  if (want !== hl && ha > .01) ha -= ha * Math.min(1, dt * 11); else { if (want !== hl) { hl = want; ha = 0; } ha += ((hl ? 1 : 0) - ha) * Math.min(1, dt * 6); }
  if (half && !busy && now - lastDraw < 30) seen = false; else if (seen) lastDraw = now;
  if (seen) O.render({f, mix, mixTo, hl, ha, push, aim, speed: dt ? (f - f0) / dt : 0}, W, H, dpr);
  if (lastPt && route === "home" && !busy) { const id = idAt(lastPt[0], lastPt[1]); if (id !== hov) setHover(id); }
  requestAnimationFrame(tick);
}

/* ---------- мышь / касание: дом поворачивается сам, вручную не крутится — только наведение и нажатие */
let lastPt = null, downAt = null;
stage.addEventListener("pointerdown", e => {
  if (route !== "home" || busy) return;
  if (intro) { intro = null; push = 0; }
  downAt = [e.clientX, e.clientY];
});
stage.addEventListener("pointermove", e => {
  if (route !== "home" || busy || e.pointerType !== "mouse") return;
  lastPt = [e.clientX, e.clientY]; setHover(idAt(e.clientX, e.clientY)); moveTip(e.clientX, e.clientY);
});
stage.addEventListener("pointerup", e => {
  if (!downAt || route !== "home" || busy) return;
  const tap = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 10; downAt = null;
  if (tap) { const id = idAt(e.clientX, e.clientY); if (id) open(id); }
});
stage.addEventListener("pointercancel", () => { downAt = null; });
stage.addEventListener("pointerleave", () => { lastPt = null; setHover(0); });

function setHover(id) {
  if (id === hov) return; hov = id;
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
    b.onmouseenter = () => { hovList = n; idleT = 0; }; b.onmouseleave = () => { hovList = 0; };
    b.onclick = () => go(`floor-${n}`);
    li.appendChild(b); ol.appendChild(li);
  }
}

/* ---------- маршруты и переходы */
function go(r) { if (("#" + r) !== location.hash) location.hash = r === "home" ? "" : r; else onRoute(); }
document.addEventListener("click", e => { const a = e.target.closest("[data-go]"); if (a) { e.preventDefault(); go(a.dataset.go); } });
addEventListener("hashchange", onRoute);
function open(id) { go(id >= 20 ? ZONE[id] : `floor-${id}`); }

/* «Проваливаемся»: камера настоящим движением летит к выбранной точке, в конце картинка мягко уходит в новую страницу */
let flight = 0;
function fly(to, ms) {
  const from = push, t0 = performance.now(), my = ++flight;
  return new Promise(ok => { (function step(now) {
    if (my !== flight) return ok();
    const u = Math.min(1, Math.max(0, (now - t0) / ms)); push = from + (to - from) * ease(u);
    const q = Math.max(0, (push - .45) / .55); stage.style.filter = q > .01 ? `blur(${(q * 9).toFixed(2)}px) brightness(${(1 - q * .45).toFixed(3)})` : "";
    u < 1 ? requestAnimationFrame(step) : ok();
  })(t0); });
}
const ROUTE = r => r === "home" || SCENES[r] || (/^floor-(\d+)$/.test(r) && +r.slice(6) >= 1 && +r.slice(6) <= 16) ? r : "home";
async function onRoute() {
  if (!M || !O) return;
  const r = ROUTE(location.hash.replace("#", "") || "home");
  if (busy) { pending = r; return; }
  if (r === route) return;
  busy = true; setHover(0); lastPt = null; vel = 0;
  document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("on", a.dataset.go === r || (r.startsWith("floor") && a.dataset.go.startsWith("floor"))));
  const was = route; route = r;
  if (r === "home") {
    aim = aimOf(was) || aim; pageOff(); document.body.classList.remove("away");
    await wait(250); await fly(0, 2200);
  } else if (was === "home") {
    if (intro) { intro = null; push = 0; }
    document.body.classList.add("away"); aim = aimOf(r); preload(r);
    const z = fly(1, 2400); await wait(1650); showPage(r); await z; await wait(500);
  } else {
    const v = $("#veil"); preload(r); v.style.opacity = 1; await wait(900); pageOff(true); showPage(r); v.style.opacity = 0; await wait(600);
    aim = aimOf(r); flight++; push = 1;
  }
  busy = false; idleT = 0;
  if (pending) { const p = pending; pending = null; if (p !== route) onRoute(); }
}
let pending = null;
const wait = ms => new Promise(r => setTimeout(r, ms));
function pageOff(instant) {
  for (const p of document.querySelectorAll(".page")) { p.classList.remove("on"); p.setAttribute("aria-hidden", "true"); }
  $("#park").classList.remove("on"); setTimeout(() => $("#park").hidden = true, instant ? 0 : 900);
}
function showPage(r) {
  if (r.startsWith("floor-")) { showFloor(Math.max(1, Math.min(16, +r.split("-")[1] || 8))); $("#floor").classList.add("on"); $("#floor").setAttribute("aria-hidden", "false"); }
  else if (SCENES[r]) { showScene(r); $("#scene").classList.add("on"); $("#scene").setAttribute("aria-hidden", "false"); }
}

/* ---------- этаж: контур по модели */
let curFloor = 8;
function showFloor(n, dir) {
  const fl = M.floors[n - 1];
  const apply = () => {
    curFloor = n;
    $("#f-num").textContent = n;
    const t = planType(n), z = PL && PL.z[n];
    $("#f-kind").textContent = n === 1 ? "первый этаж · вход" : n === 2 ? "квартиры и офис" : t && t.kind === "tech" ? "технический этаж" : fl.mansard ? "мансардный этаж" : "жилой этаж";
    $("#f-z").textContent = z != null ? `${z > 0 ? "+" : "±"}${z.toFixed(3).replace(".", ",")}` : `${fl.z0 > 0 ? "+" : ""}${fmt(fl.z0)} м`;
    $("#f-h").textContent = z != null && n < 15 ? (n === 1 ? "3,6 м" : "3,3 м") : `${fmt(fl.z1 - fl.z0)} м`;
    const res = t ? t.apts.filter(a => a.kind !== "office") : [];
    const kv = t && !t.kind;
    $("#f-wl").textContent = kv || (t && t.apts.length) ? "Квартир" : "Окна";
    $("#f-win").textContent = kv || (t && t.apts.length) ? `${res.length}${t.apts.length > res.length ? " + офис" : ""}` : t && t.kind === "tech" ? "слуховые" : fl.mansard ? "круглые и слуховые окна" : "на 4 стороны";
    $("#f-note").textContent = t && t.kind === "tech" ? "Технический этаж под кровлей: лестница, лифты и венткамеры."
      : t && t.kind === "empty" ? `Чертёж ${n} этажа пока не прислан — показаны стены, общие для этажей 3–14.`
      : t ? "Наведите на квартиру — покажем комнаты и площади. План снят с рабочих чертежей, площади — по чертежу."
      : `Чертёж ${n} этажа пока не прислан. Показан контур этажа по модели.`;
    $("#f-up").disabled = n >= 16; $("#f-down").disabled = n <= 1;
    plan(n); locator(n);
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
  if (e.key === "Escape" && route !== "home") go("home");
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
const aptKind = a => a.kind === "office" ? "Офис" : /^\d/.test(a.id) ? `${a.id[0]}-комнатная` : a.id;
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
    const p = el("path", {d: d(r.p), class: cls}, parent); p.style.animationDelay = (0.35 + k++ * 0.018) + "s";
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
    const [x, y] = a.at, w = Math.max(2.1, a.id.length * 0.62 + 1.1), b = el("g", {class: "badge", transform: `translate(${x},${y})`}, ga);
    el("rect", {x: -w / 2, y: -0.72, width: w, height: 1.44, rx: 0.72}, b);
    el("text", {x: 0, y: 0.36, class: "bt"}, b).textContent = a.id;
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
    b.innerHTML = `<b>${a.id}</b><span>${aptKind(a)}</span><em>${fa(a.total)} м²</em>`;
    b.onmouseenter = () => hiApt(i, true); b.onmouseleave = () => hiApt(-1, true); b.onclick = () => hiApt(selApt === i ? -1 : i);
    list.appendChild(b);
  });
  hiApt(-1);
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
      : `<div class="eyebrow">Планировка</div><h3>Выберите квартиру</h3><p>Наведите курсор на квартиру на плане или в списке слева, нажмите — чтобы закрепить.</p><p>Отметки этажей: ${t.marks}</p>`;
    else {
      const a = t.apts[show], rows = a.rooms.filter(r => r.a).sort((p, q) => (p.k === "out") - (q.k === "out")).map(r => `<li class="${r.k === "out" ? "o" : ""}"><span>${r.n}</span><span>${fa(r.a)}</span></li>`).join("");
      html = `<div class="eyebrow">${a.kind === "office" ? "Коммерческое помещение" : "Квартира"}${/[а-я]/.test(a.id) ? " · тип " + a.id : ""}</div>
      <h3>${aptKind(a)}</h3><div class="ar"><span><b>${fa(a.total)}</b> м² общая</span>${a.living ? `<span><b>${fa(a.living)}</b> м² жилая</span>` : ""}</div><ul>${rows}</ul>
      ${a.kind === "office" ? "" : "<p>Лоджии и балконы входят в общую площадь с коэффициентом 0,5.</p>"}`;
    }
    if (card.dataset.k === String(show) + n) return;
    card.dataset.k = String(show) + n;
    card.classList.add("swap"); clearTimeout(card._t);
    card._t = setTimeout(() => { card.innerHTML = html; card.classList.toggle("idle", show < 0); card.classList.remove("swap"); }, card.innerHTML ? 180 : 0);
  }
}

/* мини-кадр: где этот этаж на фасаде */
function locator(n) {
  const c = $("#f-loc"), x = c.getContext("2d"), k = wrap(Math.round(f));
  c.width = 640; c.height = 360;
  const src = O.lowImg[mix > 0.5 ? "night" : "day"][k], MW = O.MW, MH = O.MH; if (!src) return;
  x.drawImage(src, 0, 0, 640, 360);
  const m = O.ids[k]; if (!m) return;
  const img = x.getImageData(0, 0, 640, 360), d = img.data;
  for (let yy = 0; yy < 360; yy++) for (let xx = 0; xx < 640; xx++) {
    const id = m[Math.floor(yy * MH / 360) * MW + Math.floor(xx * MW / 640)], p = (yy * 640 + xx) * 4;
    if (id === n) { d[p] = d[p] * .3 + 232 * .7; d[p + 1] = d[p + 1] * .3 + 190 * .7; d[p + 2] = d[p + 2] * .3 + 120 * .7; }
    else { d[p] *= .55; d[p + 1] *= .55; d[p + 2] *= .55; }
  }
  x.putImageData(img, 0, 0);
}

/* ---------- сцены: двор, въезд, вход, паркинг */
let scImgs = [$("#sc-a"), $("#sc-b")], scI = 0, viewTok = 0, curScene = null, curView = 0;
const viewSrc = v => `img/views/${v}_${mixTo > 0.5 && v !== "Кам_Паркинг-1" ? "night" : "day"}.webp?v=2`;
function preload(r) { if (SCENES[r]) { const i = new Image(); i.src = viewSrc(SCENES[r].views[0]); } }
function showScene(r, viewIdx = 0) {
  const S = SCENES[r]; curScene = r;
  $("#sc-eyebrow").textContent = S.eyebrow; $("#sc-title").textContent = S.title; $("#sc-text").textContent = S.text;
  const th = $("#sc-thumbs"); th.innerHTML = "";
  S.views.forEach((v, i) => { const b = document.createElement("button"); b.style.backgroundImage = `url("${viewSrc(v)}")`; b.title = "Сменить ракурс";
    b.onclick = () => setView(i); th.appendChild(b); });
  $("#sc-plan").hidden = !S.plan;
  scImgs.forEach(i => { i.classList.remove("on", "drift"); });
  setView(viewIdx, true);
}
async function setView(i, first) {
  const S = SCENES[curScene], tok = ++viewTok; curView = i;
  document.querySelectorAll("#sc-thumbs button").forEach((b, j) => b.classList.toggle("on", j === i));
  const next = scImgs[scI ^= 1], prevI = scImgs[scI ^ 1];
  next.classList.remove("on", "drift"); next.src = viewSrc(S.views[i]);
  try { await next.decode(); } catch (e) {}
  if (tok !== viewTok) return;                       // пока кадр грузился, выбрали другой
  next.style.zIndex = 2; prevI.style.zIndex = 1;
  requestAnimationFrame(() => { if (tok !== viewTok) return; next.classList.add("on"); setTimeout(() => { if (tok === viewTok) next.classList.add("drift"); }, 2400); setTimeout(() => { if (tok === viewTok) prevI.classList.remove("on", "drift"); }, 1700); });
}
function refreshScene() { document.querySelectorAll("#sc-thumbs button").forEach((b, i) => b.style.backgroundImage = `url("${viewSrc(SCENES[curScene].views[i])}")`); setView(curView); }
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
function setLight(m, instant) {
  lightMode = m; document.querySelectorAll(".dn button").forEach(b => b.classList.toggle("on", b.dataset.light === m));
  if (m === "day") mixTo = 0; else if (m === "night") mixTo = 1; else tickClock();
  if (instant) mix = mixTo;
  if (curScene && route === curScene) refreshScene();
  if (route.startsWith("floor-")) { mix = mixTo; locator(curFloor); }
}
document.querySelectorAll(".dn button").forEach(b => b.onclick = () => setLight(b.dataset.light));
setInterval(tickClock, 15000); tickClock();
window.ARAY = {state: () => ({f, vel, mix, mixTo, route, busy, hov, ha, push, sun: sunAlt(astanaNow()), dpr, slow, hi: O.loaded()}), setF: v => { f = v; vel = 0; idleT = -1e9; intro = null; push = 0; hold = true; }, free: () => { hold = false; idleT = 0; }};      // для проверки из консоли

boot().catch(e => { console.error(e); $("#loader-pct").textContent = "Не удалось загрузить облёт: " + e.message; });
})();

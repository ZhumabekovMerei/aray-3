/* Холл этажа: готовые кадры из Blender, поверх них двери квартир. Главный вид этажа — обзор 360° (js/pano.js); обычный кадр холла остаётся запасным, если видеокарта не умеет 3D.
   Переходы: в этаж — через окно в фасаде (open), между этажами — как в лифте (ride), к двери — камера подъезжает, и кадр у двери встаёт ровно на её место (approach). */
"use strict";
window.Hall = function (root, H, api) {
  const $ = s => root.querySelector(s), wrap = $(".hw"), NS = "http://www.w3.org/2000/svg", wait = ms => new Promise(r => setTimeout(r, ms));
  let cur = null, world = null, tok = 0, via = {}, look = {}, hinted = false;                       // via — откуда подошли к двери, look — куда смотрели в обзоре
  const LOBBY = 1, face0 = f => f === LOBBY ? 88 : 180;      // вестибюль: квартир нет, сначала смотрим на гостиную
  const nn = n => !!H.flats[n].nn;      // nn — дверь без номера
  const isPano = r => r.startsWith("pano-"), can360 = n => !!(H.pano && H.pano[n]) && Pano.ok(), small = api.lite || matchMedia("(pointer:coarse)").matches;
  const floorOf = r => { const m = /^(hall|lift|pano|flat)-(\d+)$/.exec(r); if (!m) return 0; const n = +m[2]; return m[1] !== "flat" ? (H.floors[n] && (m[1] !== "pano" || can360(n)) ? n : 0) : (H.flats[n] ? H.flats[n].floor : 0); };
  const isFlat = r => r.startsWith("flat-"), num = r => +r.slice(5);
  const viewOf = r => isFlat(r) ? "d" + H.flats[num(r)].pos : r.startsWith("lift-") ? "lifts" : "hall";
  const port = () => innerWidth < innerHeight ? "_p" : "", src = (f, v) => `img/halls/${f}_${v}${port()}.webp?v=${H.v}`;
  const seen = new Map(), load = (u, low) => { if (seen.has(u)) return seen.get(u); const i = new Image(); i.fetchPriority = low ? "low" : "high"; i.src = u; const p = i.decode().then(() => i, () => { seen.delete(u); return i; }); seen.set(u, p); return p; };      // один и тот же раскодированный кадр, без повторной работы
  const grab = (r, low) => { const f = floorOf(r); return isPano(r) ? Pano.load(n => `img/halls/${f}_360_${n}${small ? "_s" : ""}.webp?v=${H.v}`, low) : load(src(f, viewOf(r)), low); };
  function preload(r, low) { if (floorOf(r)) return grab(r, low).catch(() => {}); }
  function files() { const a = []; for (const f of Object.keys(H.pano || {}).sort((a, b) => a - b)) for (const n of ["px", "nx", "pz", "nz", "py", "ny"]) a.push(`img/halls/${f}_360_${n}${small ? "_s" : ""}.webp?v=${H.v}`); return a; }
  function fit(w) { if (w.pano) return w.pano.size(); const a = w.port ? 9 / 16 : 16 / 9, W = innerWidth, h = Math.max(innerHeight, W / a), ww = h * a; w.W = ww; w.H = h; w.X = (W - ww) / 2; w.Y = (innerHeight - h) / 2 - (w.port && isFlat(w.r) ? h * .13 : 0); Object.assign(w.el.style, {width: ww + "px", height: h + "px", left: w.X + "px", top: w.Y + "px"}); tags(w); }
  const quad = (f, v, p, pos) => ((H.spots[`${f}_${v}${p}`] || {})[pos] || null);
  function mid(q) { const xs = q.map(p => p[0]), ys = q.map(p => p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }
  function tags(w) {                                   // подписи дверей держим в видимой части экрана
    for (const t of w.tags) { const [cx, , , y0] = mid(t.q), x = Math.max(34, Math.min(innerWidth - (t.edge ? 60 : 34), w.X + cx * w.W - (t.edge ? 46 : 0))) - w.X, y = (t.edge ? 58 : 0) + Math.max(port() ? 150 : 176, w.Y + y0 * w.H - 14) - w.Y; t.el.style.left = x + "px"; t.el.style.top = y + "px"; }
  }
  async function make360(r, blobs) {
    const f = floorOf(r), el = document.createElement("div"), w = {el, r, f, v: "pano", port: !!port(), tags: []}; el.className = "world pano"; const doors = {}; for (const n of H.floors[f].flats) doors[n] = H.pano[f][H.flats[n].pos];
    const hint = document.createElement("div"); hint.className = "phint" + (hinted ? " off" : ""); hint.textContent = "Потяните картинку, чтобы осмотреться"; el.append(hint);
    w.pano = await Pano.create(el, blobs, {doors, label: n => nn(n) ? "<b>?</b><span>без номера</span>" : `<b>${n}</b><span>кв.</span>`, yaw: look[f] ?? face0(f) - 22, weak: api.lite, click: n => api.go("flat-" + n), used: () => { hinted = true; hint.classList.add("off"); }, lost: () => { if (world === w) api.go("hall-" + f); }}); return w;
  }
  async function make(r, im) {
    if (isPano(r)) return make360(r, im);
    const f = floorOf(r), v = viewOf(r), p = port(), el = document.createElement("div"), w = {el, r, f, v, port: !!p, tags: []}; el.className = "world"; im.alt = ""; im.className = "hi"; el.appendChild(im);
    if (!isFlat(r)) {
      const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", "0 0 1 1"); svg.setAttribute("preserveAspectRatio", "none"); el.appendChild(svg);
      for (const n of H.floors[f].flats) {
        const F = H.flats[n], q = quad(f, v, p, F.pos); if (!q) continue; if (v === "lifts" && F.pos !== 2 && F.pos !== 3) continue; const hid = F.pos === 2 && v === "hall";      // дверь за лифтами с этой точки не видна — у неё только подпись
        const b = document.createElement("a"); b.href = "#flat-" + n; b.className = "dtag" + (hid ? " far" : ""); b.innerHTML = `<b>${nn(n) ? "?" : n}</b><span>${hid ? "за лифтами" : nn(n) ? "без номера" : "кв."}</span>`; el.appendChild(b); w.tags.push({el: b, q, edge: hid});
        if (hid) continue;
        const g = document.createElementNS(NS, "polygon"); g.setAttribute("points", [q[0], q[1], q[3], q[2]].map(c => c[0] + "," + c[1]).join(" ")); svg.appendChild(g);
        const on = s => { g.classList.toggle("on", s); b.classList.toggle("on", s); };
        g.onmouseenter = b.onmouseenter = () => on(true); g.onmouseleave = b.onmouseleave = () => on(false); g.onclick = () => api.go("flat-" + n);
      }
    }
    fit(w); return w;
  }
  const fa = v => v.toFixed(2).replace(".", ",");
  function card(r) {
    const f = floorOf(r), c = $(".hcard"), strip = $(".hstrip"); let h;
    if (isFlat(r)) {
      const n = num(r), F = H.flats[n], a = api.apt(f, F.apt) || {}, rooms = a.n || parseInt(a.id), kind = /[а-я]/.test(a.id || "") ? " · тип " + a.id : "";
      h = `<div class="eyebrow">${f} этаж${kind}</div><h2>${nn(n) ? "Дверь без номера" : "Квартира " + n}</h2>${F.part ? `<p>По проекту здесь одна квартира на ${fa(api.apt(f, F.part).total)} м², а дверей две: ${H.floors[f].flats.filter(k => H.flats[k].part === F.part).join(" и ")}. Площадь каждой не указана.</p>` : f === 15 ? "<p>Двухуровневая: 15 и 16 этажи. Чертежа квартир пока нет, поэтому площадь не указана.</p>" : a.total ? `<dl>${rooms ? `<div><dt>Комнат</dt><dd>${rooms}</dd></div>` : ""}<div><dt>Общая</dt><dd>${fa(a.total)} м²</dd></div>${a.living ? `<div><dt>Жилая</dt><dd>${fa(a.living)} м²</dd></div>` : ""}</dl>` : "<p>Чертежа этого этажа пока нет, поэтому площадь не указана.</p>"}
      <div class="own"><svg viewBox="0 0 24 24"><path d="M7 11V8a5 5 0 0 1 10 0v3M5.5 11h13v9h-13z"/></svg><div><b>Собственник</b><span>Данные закрыты<em>. Откроются после входа для сотрудников ОСИ.</em></span></div></div>
      ${a.total ? `<a class="hbtn" href="#floor-${f}" data-apt="${F.apt}">Планировка квартиры</a>` : ""}`;
    } else if (f === LOBBY) h = `<div class="eyebrow">${r.startsWith("lift-") ? "Гостиная" : isPano(r) ? "Обзор 360°" : "Первый этаж"}</div><h2>Вестибюль</h2><p>${r.startsWith("lift-") ? "Диваны, столик и панно справа от входа." : "Стойка охраны, гостиная с диванами, за часами проход к лифтам."}</p>${!isPano(r) && can360(f) ? `<a class="hbtn" href="#pano-${f}">Осмотреться на 360°</a>` : ""}`;
    else h = `<div class="eyebrow">${r.startsWith("lift-") ? "Лифтовой холл" : isPano(r) ? "Обзор 360°" : "Холл этажа"}</div><h2>${f} этаж</h2><p>${f === 15 ? "Нижний уровень двухуровневых квартир, второй уровень на 16 этаже. " : ""}Нажмите на дверь, чтобы подойти к квартире.</p>${!isPano(r) && can360(f) ? `<a class="hbtn" href="#pano-${f}">Осмотреться на 360°</a>` : isPano(r) ? `<a class="hbtn" href="#floor-${f}">План этажа</a>` : ""}`;
    c.classList.toggle("flat", isFlat(r)); c.innerHTML = h;
    const pl = c.querySelector("[data-apt]"); if (pl) pl.onclick = () => api.want(+pl.dataset.apt);
    const FS = Object.keys(H.floors).map(Number).sort((x, y) => x - y), step = (d, t, p) => { const k = FS[FS.indexOf(f) + d]; return `<a class="st${k ? "" : " off"}" ${k ? `href="#${isPano(r) && can360(k) ? "pano" : "hall"}-${k}"` : 'aria-disabled="true"'} aria-label="${t}"><svg viewBox="0 0 24 24"><path d="${p}"/></svg></a>`; };
    strip.innerHTML = H.floors[f].flats.map(n => `<a href="#flat-${n}" class="${r === "flat-" + n ? "on" : ""}" aria-label="${nn(n) ? "Дверь без номера" : "Квартира " + n}">${nn(n) ? "?" : n}</a>`).join("") + `<a href="#lift-${f}" class="fl${r.startsWith("lift-") ? " on" : ""}">${f === LOBBY ? "Гостиная" : "Лифты"}</a>` + (can360(f) ? `<a href="#pano-${f}" class="fl${isPano(r) ? " on" : ""}">360°</a>` : "") + "<i></i>" + step(-1, "Этаж ниже", "M6 9l6 6 6-6") + `<b>${f} эт.</b>` + step(1, "Этаж выше", "M6 15l6-6 6 6");
    const bk = back(r); $(".hback span").textContent = bk === "home" ? "К облёту" : bk.startsWith("floor-") ? "К плану этажа" : "В холл"; $(".hback").setAttribute("href", bk === "home" ? "#" : "#" + bk);
  }
  const back = r => { const f = floorOf(r); return isPano(r) ? "home" : r.startsWith("hall-") ? "floor-" + f : isFlat(r) && via[f] || (can360(f) ? "pano-" : "hall-") + f; };
  const drop = w => { if (w && w.pano) { look[w.f] = w.pano.yaw(); w.pano.destroy(); } };
  async function show(r) {                              // вход на страницу холла без перелёта
    const my = ++tok, im = await grab(r), w = await make(r, im); if (my !== tok) { w.pano && w.pano.destroy(); return; }
    drop(world); wrap.innerHTML = ""; world = w; cur = r; note(r); wrap.appendChild(w.el); card(r); if (w.pano) { w.pano.size(); w.pano.turn(look[w.f] ?? face0(w.f), -4, 1, 1800); } else world.el.animate([{transform: "scale(1.09)"}, {transform: "none"}], {duration: 2200, easing: "cubic-bezier(.22,1,.36,1)"}); warm(r);
  }
  function warm(r) { const f = floorOf(r); setTimeout(async () => { const q = [H.floors[f].flats.map(n => () => load(src(f, "d" + H.flats[n].pos)))]; if (isPano(r) || r.startsWith("hall-")) q.push([() => load(src(f, "lifts"), 1)]); if (isFlat(r) || r.startsWith("lift-")) q.unshift([() => preload(can360(f) ? "pano-" + f : "hall-" + f, 1)]); if (isPano(r)) for (const k of [f + 1, f - 1]) if (can360(k)) q.push([() => preload("pano-" + k, 1)]);
    for (const g of q) { if (cur !== r) return; await Promise.all(g.map(x => x())); } }, 250); }      // по очереди: сначала двери этого этажа, потом лифты, потом соседние этажи — нажатое не ждёт лишнего
  /* ---- вход с облёта и выход: обзор проявляется, а камера заканчивает то же движение вперёд, которое начала у дома */
  const anim = (T, f) => { const t0 = performance.now(); return new Promise(ok => { const s = () => { const u = Math.min(1, (performance.now() - t0) / T); f(u); u < 1 ? requestAnimationFrame(s) : ok(); }; s(); }); };
  const fade = (from, to, ms) => root.animate([{opacity: from}, {opacity: to}], {duration: ms, easing: "cubic-bezier(.4,0,.3,1)", fill: "both"});
  let ready = null;                                    // этаж, подготовленный заранее: грани уже на видеокарте
  async function prepare(r) { const w = await make(r, await grab(r)); if (ready) drop(ready); ready = w; return w; }
  async function enter(r, T) {
    const my = ++tok, w = ready && ready.r === r ? ready : await prepare(r); ready = null; if (my !== tok) { w.pano.destroy(); return; }
    drop(world); wrap.innerHTML = ""; world = w; cur = r; note(r); wrap.appendChild(w.el); w.el.classList.add("moving"); root.classList.add("glass", "cut", "on"); root.setAttribute("aria-hidden", "false"); w.pano.size(); const Y = look[w.f] ?? face0(w.f), a = fade(0, 1, 900);
    await anim(T, u => { const g = 1 - Math.pow(1 - u, 3); w.pano.frame({yaw: Y, el: -4, zoom: .78 + .22 * g}); if (u > .42 && root.classList.contains("glass")) { root.classList.remove("glass"); card(r); } });
    a.cancel(); if (world !== w) return; w.pano.go(); w.el.classList.remove("moving"); root.classList.remove("cut", "glass"); warm(r);
  }
  async function leave(ms) {
    const w = world; if (!w || !w.pano) return; tok++; w.el.classList.add("moving"); root.classList.add("glass", "cut"); const s = w.pano.state(), a = fade(1, 0, ms);
    await anim(ms, u => w.pano.frame({zoom: s.zoom * (1 - .2 * u * u * (3 - 2 * u))})); look[w.f] = s.yaw; w.pano.destroy(); if (world === w) world = null; wrap.innerHTML = "";
    root.classList.remove("on"); root.setAttribute("aria-hidden", "true"); root.getBoundingClientRect(); a.cancel(); root.classList.remove("cut", "glass"); cur = null;
  }
  async function move(r) {                              // холл ↔ дверь: камера идёт к двери, кадры сменяются на ходу
    const my = ++tok, im = await grab(r); if (my !== tok || !world) return;
    const a = world, b = await make(r, im); if (my !== tok) { b.pano && b.pano.destroy(); return; } if (a.pano && isFlat(r) && floorOf(r) === a.f) await a.pano.face(num(r)); note(r);
    const same = floorOf(r) === floorOf(a.r), qa = quad(a.f, a.v, a.port ? "_p" : "", isFlat(r) ? H.flats[num(r)].pos : 0), into = same && isFlat(r) && !isFlat(a.r) && !!qa, bk = same && r.startsWith("hall-") && isFlat(a.r); card(r); if (b.pano) { b.pano.size(); b.pano.turn(look[b.f] ?? face0(b.f), -4, 1, 1700); }
    let ka = [{transform: "none"}, {transform: "scale(1.06)"}], kb = [{transform: "scale(1.06)"}, {transform: "none"}], T = 900;
    if (into || bk) {
      const far = into ? a : b, near = into ? b : a, pos = H.flats[num(near.r)].pos, qf = quad(far.f, far.v, far.port ? "_p" : "", pos), qn = quad(near.f, near.v, near.port ? "_p" : "", pos);
      const [fx, fy, , f0, , f1] = mid(qf), [nx, ny, , n0, , n1] = mid(qn), k = Math.min(6, (n1 - n0) * near.H / ((f1 - f0) * far.H));
      // совмещаем дверь на дальнем и ближнем кадре, чтобы она росла на месте, а не прыгала
      const P = (w, x, y) => [w.X + x * w.W, w.Y + y * w.H], [ax, ay] = P(far, fx, fy), [bx, by] = P(near, nx, ny), ox = v => v - 0;
      const tf = `translate(${ox(bx - ax).toFixed(1)}px,${ox(by - ay).toFixed(1)}px) scale(${k.toFixed(3)})`, tn = `translate(${ox(ax - bx).toFixed(1)}px,${ox(ay - by).toFixed(1)}px) scale(${(1 / k).toFixed(3)})`;
      far.el.style.transformOrigin = `${fx * 100}% ${fy * 100}%`; near.el.style.transformOrigin = `${nx * 100}% ${ny * 100}%`; T = 1500;
      if (into) { ka = [{transform: "none"}, {transform: tf}]; kb = [{transform: tn}, {transform: "none"}]; } else { ka = [{transform: "none"}, {transform: tn}]; kb = [{transform: tf}, {transform: "none"}]; }
    }
    a.el.classList.add("moving"); b.el.classList.add("moving"); const e = "cubic-bezier(.6,0,.25,1)"; bk ? wrap.insertBefore(b.el, a.el) : wrap.appendChild(b.el);
    a.el.animate(ka, {duration: T, easing: e, fill: "forwards"}); b.el.animate(kb, {duration: T, easing: e});
    const top = bk ? a : b; top.el.animate(bk ? [{opacity: 1}, {opacity: 1, offset: .25}, {opacity: 0, offset: .7}, {opacity: 0}] : [{opacity: 0}, {opacity: 0, offset: .3}, {opacity: 1, offset: .75}, {opacity: 1}], {duration: T, fill: "forwards"});
    world = b; cur = r; await wait(T + 30); drop(a); a.el.remove(); b.el.classList.remove("moving"); while (wrap.children.length > 1) wrap.firstChild.remove(); warm(r);
  }
  addEventListener("resize", () => { if (!world) return; if (world.port !== !!port() && !world.pano) show(cur); else fit(world); });
  const note = r => { if (!isFlat(r)) via[floorOf(r)] = r; };
  const main = n => can360(n) ? "pano-" + n : H.floors[n] ? "hall-" + n : "";      // главный вид этажа
  return {floorOf, isFlat, isPano, back, preload, files, prepare, show, move, enter, leave, main, active: () => cur, off: () => { tok++; cur = null; }};
};

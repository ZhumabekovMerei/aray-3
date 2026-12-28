/* Обзор 360°. Шесть готовых граней куба, один прямоугольник на видеокарте. Кадр рисуется, только когда что-то меняется: стоит картинка — нагрузки нет.
   На слабом компьютере при движении снижается разрешение, а когда остановились, картинка снова чёткая. */
"use strict";
window.Pano = (() => {
  const FACES = ["px", "nx", "pz", "nz", "py", "ny"], RAD = Math.PI / 180, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), cache = new Map();
  const VS = "attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}";
  /* b, q — «окно», из которого раскрывается обзор: центр и полуразмеры, скругление, мягкость края, яркость и ширина золотого контура; l — линза, e — проявление */
  const FS = `precision highp float;varying vec2 v;uniform samplerCube t;uniform vec3 r,u,f;uniform vec2 k,S,l;uniform vec4 b,q;void main(){vec2 w=v*(1.+l.x*dot(v,v));vec3 d=f+r*w.x*k.x+u*w.y*k.y,c=textureCube(t,vec3(d.x,d.z,d.y)).rgb;
    if(q.w<=0.){gl_FragColor=vec4(c,1.);return;}
    vec2 P=(v*vec2(.5,-.5)+.5)*S,a=abs(P-b.xy)-b.zw+q.x;float D=length(max(a,0.))+min(max(a.x,a.y),0.)-q.x,s=(1.-smoothstep(-q.y,q.y,D))*l.y,g=exp(-abs(D)/q.w)*q.z;gl_FragColor=vec4(c*s*(1.-.18*q.z)*(1.-.5*g)+vec3(1.,.76,.42)*g,clamp(s+g*.6,0.,1.));}`;
  let can = null;
  const ok = () => { if (can === null) { try { const g = document.createElement("canvas").getContext("webgl", {failIfMajorPerformanceCaveat: true}); can = !!g; if (g) g.getExtension("WEBGL_lose_context")?.loseContext(); } catch (e) { can = false; } } return can; };
  function load(url, low) {                                 // url(грань) → шесть раскодированных картинок; храним несколько этажей в сжатом виде (по 400 КБ), чтобы соседний открывался сразу
    const key = url("px"); if (cache.has(key)) return cache.get(key);
    const p = Promise.all(FACES.map(n => fetch(url(n), {priority: low ? "low" : "high"}).then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); }))); p.catch(() => cache.delete(key));
    while (cache.size > 3) cache.delete(cache.keys().next().value); cache.set(key, p); return p;
  }
  async function create(host, blobs, o) {              // o: doors {n: четырёхугольник [азимут, высота]}, yaw, lite, click(n), label(n)
    const cv = document.createElement("canvas"), svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); host.append(cv, svg);
    const gl = cv.getContext("webgl2", {alpha: true, premultipliedAlpha: true, antialias: false}) || cv.getContext("webgl", {alpha: true, premultipliedAlpha: true, antialias: false}); if (!gl) throw new Error("нет WebGL");
    const pr = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(pr, h); } gl.linkProgram(pr); gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const l = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    const U = {}; for (const n of ["r", "u", "f", "k", "S", "l", "b", "q"]) U[n] = gl.getUniformLocation(pr, n);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, gl.createTexture()); for (const [a, b] of [["MIN_FILTER", "LINEAR"], ["MAG_FILTER", "LINEAR"], ["WRAP_S", "CLAMP_TO_EDGE"], ["WRAP_T", "CLAMP_TO_EDGE"]]) gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl["TEXTURE_" + a], gl[b]);
    for (let i = 0; i < 6; i++) { const b = await createImageBitmap(blobs[i]); gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, b); b.close(); await new Promise(r => setTimeout(r)); }      // по одной грани, чтобы не было рывка
    let yaw = o.yaw, el = 0, zoom = 1, vy = 0, ve = 0, W = 1, H = 1, scale = 1, raf = 0, last = 0, slow = 0, cnt = 0, down = null, moved = false, tween = null, dead = false, base = null, veil = null;
    const maxR = Math.min(devicePixelRatio || 1, o.weak ? 1 : 2), fovV = () => (W < H ? 82 : 64) / zoom;
    function basis() { const a = yaw * RAD, e = el * RAD, sa = Math.sin(a), ca = Math.cos(a), se = Math.sin(e), ce = Math.cos(e); return {f: [sa * ce, ca * ce, se], r: [ca, -sa, 0], u: [-sa * se, -ca * se, ce]}; }      // азимут — по часовой стрелке от двора
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const doors = Object.entries(o.doors).map(([n, q]) => {
      const g = document.createElementNS("http://www.w3.org/2000/svg", "polygon"), b = document.createElement("a"), far = Math.abs(q[1][0] - q[0][0]) < 3; svg.append(g); host.append(b); b.href = "#flat-" + n; b.className = "dtag" + (far ? " far" : ""); b.innerHTML = `<b>${n}</b><span>кв.</span>`; b.draggable = false;
      const on = s => { if (down && moved) s = false; g.classList.toggle("on", s); b.classList.toggle("on", s); }; g.onpointerenter = b.onpointerenter = () => on(true); g.onpointerleave = b.onpointerleave = () => on(false);
      return {n, g, b, d: q.map(([a, e]) => [Math.sin(a * RAD) * Math.cos(e * RAD), Math.cos(a * RAD) * Math.cos(e * RAD), Math.sin(e * RAD)]), mid: (q[0][0] + q[1][0]) / 2, e: (q[0][1] + q[2][1]) / 2, w: Math.abs(q[1][0] - q[0][0])};
    });
    function draw(s) {
      const r = maxR * s, w = Math.max(1, Math.round(W * r)), h = Math.max(1, Math.round(H * r)); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h); }
      const B = basis(), ky = Math.tan(fovV() * RAD / 2), kx = ky * W / H; for (const n of "ruf") gl.uniform3fv(U[n], B[n]); gl.uniform2f(U.k, kx, ky); if (veil) { gl.uniform2f(U.S, W, H); gl.uniform4f(U.b, ...veil.m); gl.uniform4f(U.q, veil.r, veil.s, veil.g, veil.w); gl.uniform2f(U.l, veil.l, veil.e); } else { gl.uniform4f(U.q, 0, 0, 0, 0); gl.uniform2f(U.l, 0, 1); } gl.drawArrays(gl.TRIANGLES, 0, 3);
      for (const D of doors) {
        const P = D.d.map(d => { const z = dot(d, B.f); return z > .08 ? [(dot(d, B.r) / z / kx * .5 + .5) * W, (.5 - dot(d, B.u) / z / ky * .5) * H] : null; }), vis = P.every(Boolean) && Math.max(...P.map(p => p[0])) > 0 && Math.min(...P.map(p => p[0])) < W;
        D.g.style.display = D.b.style.display = vis ? "" : "none"; if (!vis) continue; D.g.setAttribute("points", P.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" "));
        const x = (P[2][0] + P[3][0]) / 2, y = Math.max(W < H ? 150 : 176, Math.min(P[2][1], P[3][1]) - 10); D.b.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,-100%)`;
      }
    }
    const go = () => { if (!raf && !dead) { last = 0; raf = requestAnimationFrame(step); } };
    function step(now) {
      raf = 0; if (dead) return; const dt = last ? Math.min(.1, (now - last) / 1000) : 1 / 60;
      if (last) { slow += now - last; if (++cnt === 12) { if (slow / 12 > 27 && scale > .5) scale = Math.max(.5, scale * .75); slow = cnt = 0; } } last = now;      // кадры идут медленно — на время движения рисуем мельче
      let busy = !!down;
      if (tween) { const u = Math.min(1, (now - (tween.t0 ||= now)) / tween.ms), k = .5 - .5 * Math.cos(Math.PI * u); yaw = tween.a[0] + (tween.b[0] - tween.a[0]) * k; el = tween.a[1] + (tween.b[1] - tween.a[1]) * k; zoom = tween.a[2] + (tween.b[2] - tween.a[2]) * k; if (u >= 1) { const f = tween.ok; tween = null; f(); } else busy = true; }
      else if (!down && (Math.abs(vy) > 1 || Math.abs(ve) > 1)) { yaw += vy * dt; el += ve * dt; const s = Math.exp(-dt * 4.2); vy *= s; ve *= s; busy = true; }
      el = clamp(el, -62, 62); draw(busy ? scale : 1); if (busy) raf = requestAnimationFrame(step); else { slow = cnt = 0; }
    }
    /* управление снаружи — для переходов: один кадр с заданным взглядом и «окном» */
    function frame(s) { if (dead) return; tween = null; cancelAnimationFrame(raf); raf = 0; vy = ve = 0; if (s.yaw != null) yaw = s.yaw; if (s.el != null) el = s.el; if (s.zoom != null) zoom = s.zoom; veil = s.veil || null; draw(o.weak ? Math.min(scale, .7) : scale); }
    const find = n => doors.find(d => +d.n === n);
    function rect(n, y = yaw, e = el, z = zoom) {        // где на экране дверь n при таком взгляде: центр и высота
      const D = find(n); if (!D) return null; const k = [yaw, el, zoom]; yaw = y; el = e; zoom = z; const B = basis(), ky = Math.tan(fovV() * RAD / 2), kx = ky * W / H; [yaw, el, zoom] = k;
      const P = D.d.map(d => { const c = dot(d, B.f); return c > .05 ? [(dot(d, B.r) / c / kx * .5 + .5) * W, (.5 - dot(d, B.u) / c / ky * .5) * H] : null; }); if (!P.every(Boolean)) return null;
      return {x: (P[0][0] + P[1][0] + P[2][0] + P[3][0]) / 4, y: (P[0][1] + P[1][1] + P[2][1] + P[3][1]) / 4, h: (P[0][1] + P[1][1] - P[2][1] - P[3][1]) / 2};
    }
    function solve(n, x, y, h) {                         // куда повернуться и насколько приблизить, чтобы дверь n встала в точку x, y и была высотой h
      const D = find(n); if (!D) return null; let Y = D.mid, E = D.e, Z = 1; const f = () => (W < H ? 82 : 64) / Z / H;
      for (let i = 0; i < 24; i++) { const r = rect(n, Y, E, Z); if (!r) break; Z = clamp(Z * Math.pow(h / r.h, .8), .8, 3.4); Y += (r.x - x) * f() * .8; E = clamp(E - (r.y - y) * f() * .8, -62, 62); }
      return {yaw: yaw + ((Y - yaw + 540) % 360 + 360) % 360 - 180, el: E, zoom: Z};
    }
    const toDeg = () => fovV() / H;
    const turn = (y, e, z, ms) => new Promise(r => { const d = ((y - yaw + 540) % 360 + 360) % 360 - 180; vy = ve = 0; tween = {a: [yaw, el, zoom], b: [yaw + d, e, z], ms, ok: r}; go(); });
    host.addEventListener("pointerdown", e => { if (e.button || tween && tween.lock) return; if (tween) { const f = tween.ok; tween = null; f(); } down = {id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now()}; base = [e.clientX, e.clientY]; moved = false; vy = ve = 0; go(); });
    const mv = e => {
      if (!down || e.pointerId !== down.id) return; const dx = e.clientX - down.x, dy = e.clientY - down.y, t = performance.now(), dt = Math.max(8, t - down.t) / 1000, k = toDeg();
      if (!moved && Math.hypot(e.clientX - base[0], e.clientY - base[1]) < 6) return; if (!moved) { moved = true; host.classList.add("drag"); o.used && o.used(); }
      yaw -= dx * k; el += dy * k; vy = vy * .6 - dx * k / dt * .4; ve = ve * .6 + dy * k / dt * .4; Object.assign(down, {x: e.clientX, y: e.clientY, t});
    };
    const up = e => { if (!down || e.pointerId !== down.id) return; if (performance.now() - down.t > 90) vy = ve = 0; down = null; host.classList.remove("drag"); go(); };
    addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    host.addEventListener("click", e => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; return; } const g = e.target.closest("polygon"), D = g && doors.find(d => d.g === g); if (D) o.click(+D.n); }, true);
    host.addEventListener("dragstart", e => e.preventDefault());
    host.addEventListener("wheel", e => { e.preventDefault(); zoom = clamp(zoom * Math.exp(-e.deltaY * .0012), .85, 1.9); go(); }, {passive: false});
    const key = e => { const d = {ArrowLeft: [-14, 0], ArrowRight: [14, 0], ArrowUp: [0, 9], ArrowDown: [0, -9]}[e.key]; if (d && host.isConnected && host.closest(".page.on")) { e.preventDefault(); vy += d[0] * 4; ve += d[1] * 4; o.used && o.used(); go(); } }; addEventListener("keydown", key);
    cv.addEventListener("webglcontextlost", e => { e.preventDefault(); if (!dead) o.lost && o.lost(); });
    const size = () => { W = innerWidth; H = innerHeight; svg.setAttribute("viewBox", `0 0 ${W} ${H}`); go(); }; size(); draw(1);
    return {size, turn, frame, rect, solve, go, state: () => ({yaw, el, zoom}), yaw: () => yaw, face: n => { const D = doors.find(d => +d.n === n); return D && turn(D.mid, clamp(D.e, -12, 0), clamp(26 / Math.max(D.w, 9), 1.05, 1.9), 800); },
      info: () => ({yaw, el, zoom, scale, idle: !raf, px: [cv.width, cv.height]}),
      destroy: () => { dead = true; cancelAnimationFrame(raf); removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); removeEventListener("keydown", key); gl.getExtension("WEBGL_lose_context")?.loseContext(); }};
  }
  return {ok, load, create};
})();

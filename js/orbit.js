/* Движок облёта (WebGL2). Кадры отрендерены через каждые 6°, у каждого есть карта глубины.
   Между кадрами картинка не «просвечивает», а перестраивается по глубине: два соседних кадра
   проецируются в промежуточное положение камеры и складываются. Поэтому вращение плавное, без двоения. */
window.Orbit = (() => {
"use strict";
const MW = 800, MH = 450, ZN = 50;      // карта: id·10 в R, 12 бит ZN/глубина в G и B
const pad = k => String(k).padStart(2, "0");
const V = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm: a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
};
const basis = (pos, at) => { const f = V.norm(V.sub(at, pos)), r = V.norm(V.cross(f, [0, 0, 1])), u = V.cross(r, f); return {pos, f, r, u}; };

const VS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uD; uniform ivec2 uG; uniform int uStep; uniform mat3 uR; uniform vec3 uT; uniform vec2 uCov; uniform vec2 uTan; uniform float uZn;
out vec2 v; out float e;
float dep(ivec2 p){ vec4 t = texelFetch(uD, clamp(p, ivec2(0), ivec2(${MW - 1}, ${MH - 1})), 0); return (floor(t.g * 255. + .5) * 16. + floor(t.b * 255. + .5)) / 4095.; }
void main(){
  ivec2 g = ivec2(gl_VertexID % uG.x, gl_VertexID / uG.x), p = min(g * uStep, ivec2(${MW - 1}, ${MH - 1}));
  float d = dep(p), m = 0.;                                                       // фон вплотную к контуру дома «запачкан» его цветом — ему меньше доверия
  for (int i = 1; i < 3; i++) m = max(m, max(max(dep(p + ivec2(i, 0)), dep(p - ivec2(i, 0))), max(dep(p + ivec2(0, i)), dep(p - ivec2(0, i)))));
  e = m > d * 1.07 ? .01 : 1.;
  float z = d > 0. ? uZn / d : 20000.;
  vec2 uv = (vec2(p) + .5) / vec2(${MW}., ${MH}.);
  if (g.x == 0) uv.x = 0.; if (g.y == 0) uv.y = 0.; if (g.x == uG.x - 1) uv.x = 1.; if (g.y == uG.y - 1) uv.y = 1.;
  v = uv;
  vec2 w = uv * 2. - 1.; if (abs(w.x) > .9999) w.x *= 1.9; if (abs(w.y) > .9999) w.y *= 1.9;      // край кадра тянем наружу: при наезде не видно пустоты
  vec3 c = uR * (vec3(w * vec2(1., -1.) * uTan, -1.) * z) + uT;                   // точка кадра в осях новой камеры
  float n = 4., f = 60000.;
  gl_Position = vec4(c.x / uTan.x * uCov.x, c.y / uTan.y * uCov.y, -c.z * (f + n) / (f - n) - 2. * f * n / (f - n), -c.z);
}`;
const FS = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 v; in float e; uniform sampler2D uDay, uNight, uD; uniform float uMix, uHl, uHa; uniform vec2 uPx; out vec4 o;
float same(ivec2 p){ p = clamp(p, ivec2(0), ivec2(${MW - 1}, ${MH - 1})); return abs(floor(texelFetch(uD, p, 0).r * 25.5 + .5) - uHl) < .5 ? 1. : 0.; }
float tap(vec2 g){ g -= .5; vec2 fr = fract(g); ivec2 b = ivec2(floor(g));
  return mix(mix(same(b), same(b + ivec2(1, 0)), fr.x), mix(same(b + ivec2(0, 1)), same(b + ivec2(1, 1)), fr.x), fr.y); }
void main(){
  vec3 c = mix(texture(uDay, v).rgb, texture(uNight, v).rgb, uMix);
  vec2 s = vec2(length(vec2(dFdx(v.x), dFdy(v.x))), length(vec2(dFdx(v.y), dFdy(v.y)))) * uPx;
  float q = smoothstep(.22, .8, s.x) * smoothstep(.22, .8, s.y) * min(e * e, 1.);                  // растянутые места закрывает соседний кадр
  if (uHa > .003) {
    vec2 g = v * vec2(${MW}., ${MH}.); float m = .25 * (tap(g + vec2(-.55, -.2)) + tap(g + vec2(.2, -.55)) + tap(g + vec2(.55, .2)) + tap(g + vec2(-.2, .55)));
    float fill = smoothstep(.35, .65, m), edge = smoothstep(.12, .45, m) * (1. - smoothstep(.62, .95, m));
    c *= 1. - .30 * uHa * (1. - fill);
    c = mix(c, c * .62 + vec3(.93, .72, .42) * .46, fill * .78 * uHa);
    c = mix(c, vec3(1., .90, .68), edge * .85 * uHa);
  }
  o = vec4(c, max(q, .004));
}`;
const VQ = `#version 300 es
out vec2 v; void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); v = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
const FQ = `#version 300 es
precision highp float; in vec2 v; uniform sampler2D uA, uB; uniform float uW; out vec4 o;
void main(){ vec4 a = texture(uA, v), b = texture(uB, v); float wa = a.a * (1. - uW), wb = b.a * uW, s = wa + wb;
  o = vec4(s > 0. ? (a.rgb * wa + b.rgb * wb) / s : vec3(.05), 1.); }`;

return function (canvas, opt) {
  const TX = 18 / opt.lens, TY = TX * 9 / 16;                                     // поле зрения камеры облёта (матрица 36 мм)
  const N = opt.n, coarse = matchMedia("(pointer:coarse)").matches, MAXHI = coarse ? 5 : 10, STEP = coarse ? 2 : 1;
  const gl = canvas.getContext("webgl2", {alpha: false, antialias: false, powerPreference: "high-performance"});
  if (!gl) throw new Error("этот браузер не поддерживает WebGL 2");
  const wrap = k => ((k % N) + N) % N;
  const pose = f => { const a = (opt.a0 + 360 * f / N) * Math.PI / 180; return [opt.center[0] + opt.r * Math.cos(a), opt.center[1] + opt.r * Math.sin(a), opt.h]; };
  const camAt = f => basis(pose(f), opt.center);

  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
  const prog = (v, f) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); } return {p, u}; };
  const P1 = prog(VS, FS), P2 = prog(VQ, FQ);
  const GW = Math.ceil((MW - 1) / STEP) + 1, GH = Math.ceil((MH - 1) / STEP) + 1, idx = new Uint32Array((GW - 1) * (GH - 1) * 6);
  for (let y = 0, q = 0; y < GH - 1; y++) for (let x = 0; x < GW - 1; x++) { const a = y * GW + x, b = a + GW; idx[q++] = a; idx[q++] = b; idx[q++] = a + 1; idx[q++] = a + 1; idx[q++] = b; idx[q++] = b + 1; }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  function tex(src, filter) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
    return t;
  }
  let fbo = [], fw = 0, fh = 0;
  function targets(w, h) {
    if (w === fw && h === fh) return; fw = w; fh = h;
    for (const x of fbo) { gl.deleteTexture(x.t); gl.deleteRenderbuffer(x.r); gl.deleteFramebuffer(x.f); }
    fbo = [0, 1].map(() => { const t = tex(null2(w, h), gl.LINEAR), f = gl.createFramebuffer(), r = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, r); return {t, f, r}; });
  }
  const null2 = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

  /* ---------- данные: мелкие кадры и карты — сразу, крупные — по мере надобности */
  const low = {day: [], night: []}, lowImg = {day: [], night: []}, map = [], ids = [], hi = {day: new Map(), night: new Map()}, blobs = {day: [], night: []}, busy = new Set();
  const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u + " — " + r.status); return r.blob(); };
  const bmp = b => createImageBitmap(b, {premultiplyAlpha: "none", colorSpaceConversion: "none"});
  async function pool(list, n, fn) { let i = 0; await Promise.all(Array.from({length: n}, async () => { while (i < list.length) await fn(list[i++]); })); }
  const cv = document.createElement("canvas"); cv.width = MW; cv.height = MH; const cx = cv.getContext("2d", {willReadFrequently: true});
  async function load(progress) {
    const jobs = []; for (let k = 0; k < N; k++) jobs.push(["map", k], ["day", k], ["night", k]);
    let done = 0;
    await pool(jobs, 12, async ([s, k]) => {
      if (s === "map") {
        const b = await bmp(await get(`img/orbit/map/${pad(k)}.webp`)); map[k] = tex(b, gl.NEAREST);
        cx.globalCompositeOperation = "copy"; cx.drawImage(b, 0, 0); const d = cx.getImageData(0, 0, MW, MH).data, a = new Uint8Array(MW * MH);
        for (let p = 0, q = 0; q < a.length; p += 4, q++) a[q] = Math.round(d[p] / 10);
        ids[k] = a; b.close();
      } else { const b = await bmp(await get(`img/orbit/${s}-s/${pad(k)}.webp`)); lowImg[s][k] = b; low[s][k] = tex(b, gl.LINEAR); }
      progress(++done / jobs.length);
    });
  }
  let decoding = 0, pause = 0;
  async function want(s, k) {
    k = wrap(k); const key = s + k, H = hi[s];
    if (H.has(k)) { const t = H.get(k); H.delete(k); H.set(k, t); return; }
    if (busy.has(key) || decoding >= 3 || performance.now() < pause) return; busy.add(key); decoding++;
    try {
      blobs[s][k] = blobs[s][k] || await get(`img/orbit/${s}/${pad(k)}.webp`);
      const b = await bmp(blobs[s][k]); H.set(k, tex(b, gl.LINEAR)); b.close();
      while (H.size > MAXHI) { const [o, t] = H.entries().next().value; gl.deleteTexture(t); H.delete(o); }
    } catch (e) { pause = performance.now() + 8000; console.warn(e); }          // сеть пропала — не долбим сервер, пробуем позже
    finally { decoding--; busy.delete(key); }
  }
  const pick = (s, k) => hi[s].get(k) || low[s][k];

  /* ---------- кадр */
  const cover = (W, H) => { const s = Math.max(W / 1600, H / 900); return {s, x: (W - 1600 * s) / 2, y: (H - 900 * s) / 2}; };
  function pass(k, cam, S, target) {
    const A = camAt(k), {u} = P1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.f); gl.viewport(0, 0, fw, fh); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const ax = [A.r, A.u, V.lerp([0, 0, 0], A.f, -1)], cax = [cam.r, cam.u, V.lerp([0, 0, 0], cam.f, -1)], R = [];
    for (const a of ax) for (const c of cax) R.push(V.dot(a, c));                  // столбцы: оси исходной камеры в осях новой
    const d = V.sub(A.pos, cam.pos);
    gl.uniformMatrix3fv(u.uR, false, R); gl.uniform3f(u.uT, V.dot(d, cax[0]), V.dot(d, cax[1]), V.dot(d, cax[2]));
    [[map[k], "uD"], [pick("day", k), "uDay"], [pick("night", k), "uNight"]].forEach(([t, n], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u[n], i); });
    gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_INT, 0);
  }
  /* S: f — положение на орбите, mix — день/вечер, hl/ha — подсветка, push — наезд 0…1 к точке aim, speed — кадров/с */
  function render(S, W, H, dpr) {
    const w = Math.round(W * dpr), h = Math.round(H * dpr); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } targets(w, h);
    const fl = Math.floor(S.f), t = S.f - fl, k0 = wrap(fl), k1 = wrap(fl + 1), still = Math.abs(S.speed || 0) < 7;
    if (still) {
      const near = t < .5 ? [k0, k1] : [k1, k0], dir = (S.speed || 0) < 0 ? -1 : 1, sets = S.mix > .5 ? ["night", "day"] : ["day", "night"];
      for (const s of sets) { if (s === "night" ? S.mix < .02 && S.mixTo < .5 : S.mix > .98 && S.mixTo > .5) continue; for (const k of near) want(s, k); if (S.speed) want(s, dir > 0 ? k1 + 1 : k0 - 1); }
    }
    const P = pose(S.f), aim = S.aim || opt.center, e = S.push || 0;
    const cam = basis(V.lerp(P, V.lerp(aim, P, .3), e), V.lerp(opt.center, aim, Math.min(1, e * 1.35)));
    const c = cover(W, H), ww = t * t * (3 - 2 * t), {u} = P1;
    gl.useProgram(P1.p); gl.bindVertexArray(vao); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.uniform2i(u.uG, GW, GH); gl.uniform1i(u.uStep, STEP); gl.uniform1f(u.uZn, ZN); gl.uniform2f(u.uTan, TX, TY);
    gl.uniform2f(u.uCov, 1600 * c.s / W, 900 * c.s / H); gl.uniform2f(u.uPx, 1600 * c.s * dpr, 900 * c.s * dpr);
    gl.uniform1f(u.uMix, S.mix); gl.uniform1f(u.uHl, S.hl || 0); gl.uniform1f(u.uHa, S.ha || 0);
    const two = t > .001 && t < .999;
    if (two || t <= .001) pass(k0, cam, S, fbo[0]); if (two || t >= .999) pass(k1, cam, S, fbo[1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.disable(gl.DEPTH_TEST); gl.useProgram(P2.p);
    [[fbo[0].t, "uA"], [fbo[1].t, "uB"]].forEach(([x, n], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x); gl.uniform1i(P2.u[n], i); });
    gl.uniform1f(P2.u.uW, two ? ww : t >= .999 ? 1 : 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  return {loaded: () => ({day: [...hi.day.keys()], night: [...hi.night.keys()], busy: [...busy]}), load, render, cover, MW, MH, ids, lowImg, wrap};
};
})();

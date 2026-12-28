/* Богатые переходы между картинками на видеокарте. Один холст на весь экран, рисуется только пока идёт переход, потом убирается.
   open — новая картинка раскрывается из выбранного места (окно растёт до краёв экрана); wipe — волна света проходит по экрану и меняет одну картинку на другую. */
"use strict";
window.FX = (() => {
  const VS = "attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}";
  const FS = `precision highp float;varying vec2 v;uniform sampler2D A,B;uniform vec2 S,a,b;uniform vec4 m,q;uniform float u,k,z;
  const vec3 G=vec3(1.,.76,.42);
  vec3 tx(sampler2D t,vec2 c,vec2 p){return texture2D(t,clamp((p-.5)*c+.5,.001,.999)).rgb;}
  void main(){
    if(k<.5){vec2 P=v*S,d=abs(P-m.xy)-m.zw+q.x;float D=length(max(d,0.))+min(max(d.x,d.y),0.)-q.x,s=1.-smoothstep(-q.y,q.y,D),g=exp(-abs(D)/q.w)*q.z;
      vec2 c=(v-.5)*z;vec3 t=tx(B,b,.5+c*(1.+(1.-u)*.35*dot(c,c)));float h=s*smoothstep(0.,.16,u);gl_FragColor=vec4(t*h*(1.-.5*g)*(1.-.15*q.z)+G*g,clamp(h+g*.6,0.,1.));}
    else{float x=v.x*.86+v.y*.14,f=mix(-.32,1.32,u),e=x-f,s=smoothstep(.17,-.17,e),l=exp(-e*e/.012),n=sin(3.1416*u);
      vec2 r=vec2(l*.035*n,0.);vec3 o=tx(A,a,.5+(v-.5)*(1.-.07*u)-r+vec2(.05*u,0.)),w=tx(B,b,.5+(v-.5)*(.90+.10*u)+r-vec2(.07*(1.-u),0.));gl_FragColor=vec4(mix(o,w,s)+G*l*.20*n,1.);}
  }`;
  let cv = null, gl, U = {}, tex = [], busy = false, bad = false;
  function init() {
    if (cv || bad) return !bad; cv = document.createElement("canvas"); cv.id = "fx"; gl = cv.getContext("webgl", {alpha: true, premultipliedAlpha: true, antialias: false, failIfMajorPerformanceCaveat: true}); if (!gl) { bad = true; return false; }
    const pr = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(pr, h); } gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.warn("переход", gl.getProgramInfoLog(pr)); bad = true; return false; }
    gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const l = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    for (const n of ["A", "B", "S", "a", "b", "m", "q", "u", "k", "z"]) U[n] = gl.getUniformLocation(pr, n); gl.uniform1i(U.A, 0); gl.uniform1i(U.B, 1);
    for (let i = 0; i < 2; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[i] = gl.createTexture()); for (const [a, b] of [["MIN_FILTER", "LINEAR"], ["MAG_FILTER", "LINEAR"], ["WRAP_S", "CLAMP_TO_EDGE"], ["WRAP_T", "CLAMP_TO_EDGE"]]) gl.texParameteri(gl.TEXTURE_2D, gl["TEXTURE_" + a], gl[b]); }
    cv.addEventListener("webglcontextlost", () => { bad = true; }); document.body.appendChild(cv); return true;
  }
  const S = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  const expo = x => x <= 0 ? 0 : x >= 1 ? 1 : x < .5 ? Math.pow(2, 16 * x - 8) / 2 : 1 - Math.pow(2, 8 - 16 * x) / 2;      // медленно тронулись, быстро прошли середину, мягко остановились
  /* окно, растущее от прямоугольника r до всего экрана: k 0…1 */
  function windowAt(r, k, W, H) { const m = Math.max(W, H) * .05, L = [r[0], r[1], r[0] + r[2], r[1] + r[3]], F = [-m, -m, W + m, H + m], e = L.map((v, i) => v + (F[i] - v) * k); return [(e[0] + e[2]) / 2, (e[1] + e[3]) / 2, (e[2] - e[0]) / 2, (e[3] - e[1]) / 2]; }
  async function up(i, im) { const b = await createImageBitmap(im); gl.activeTexture(gl.TEXTURE0 + i); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, b); b.close(); }
  const cover = (im, W, H) => { const s = Math.max(W / im.naturalWidth, H / im.naturalHeight); return [W / (im.naturalWidth * s), H / (im.naturalHeight * s)]; };
  /* o: to — картинка, from — старая (для волны), rect() — откуда раскрываться, ms, back — закрываться обратно, weak. Вернёт функцию «убрать холст» или null, если видеокарта не годится */
  async function run(o) {
    if (busy || !init()) return null; busy = true; const W = innerWidth, H = innerHeight, r = Math.min(devicePixelRatio || 1, o.weak ? .75 : 1.5);
    try {
      await up(1, o.to); if (o.from) await up(0, o.from); cv.width = Math.round(W * r); cv.height = Math.round(H * r); gl.viewport(0, 0, cv.width, cv.height);
      gl.uniform2f(U.S, W, H); gl.uniform2f(U.b, ...cover(o.to, W, H)); if (o.from) gl.uniform2f(U.a, ...cover(o.from, W, H)); gl.uniform1f(U.k, o.from ? 1 : 0);
      const draw = p => {
        const x = o.back ? 1 - p : p, k = o.from ? S(0, 1, x) : expo(.06 + .94 * x);
        if (!o.from) { const m = windowAt(o.rect(), k, W, H); gl.uniform4f(U.m, ...m); gl.uniform4f(U.q, 4 + 40 * Math.sin(Math.PI * k), 1.2 + 26 * k, .85 * S(0, .08, x) * (1 - S(.35, .9, k)), 3.5 + 20 * k); gl.uniform1f(U.z, 1 - .22 * (1 - S(0, 1, x))); }
        gl.uniform1f(U.u, o.from ? k : x); gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      draw(0); cv.classList.add("on"); if (o.start) o.start();
      const T = o.ms || 1700, t0 = performance.now(); await new Promise(ok => { const f = () => { const t = performance.now() - t0; draw(Math.min(1, t / T)); if (o.step) o.step(Math.min(1, t / T)); t < T ? requestAnimationFrame(f) : ok(); }; requestAnimationFrame(f); });
      return () => { cv.classList.remove("on"); busy = false; };
    } catch (e) { console.warn("переход", e); cv.classList.remove("on"); busy = false; return null; }
  }
  return {run, windowAt, expo, S, ok: init};
})();

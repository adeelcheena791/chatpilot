/** Draws the town with WebGL2 and no library. The ground is painted by the graphics chip itself, so it needs no pictures.
 *  Everything that moves is one small shape that is drawn many times. */
import { HALF, PITCH, RAMP, ROADS, SIZE, type BlockKind, type Town } from "../../shared/games/city.ts";

type Rgb = [number, number, number];
const hex = (text: string): Rgb => [1, 3, 5].map(i => parseInt(text.slice(i, i + 2), 16) / 255) as Rgb;
export const colour = (text: string): Rgb => text[0] === "#" ? hex(text) : (text.match(/\d+/g) ?? [0, 0, 0]).slice(0, 3).map(n => Number(n) / 255) as Rgb;

// ---------- Shapes ----------
/** How a corner is painted: its own colour, the colour of the object, a wall with windows, or light. 4 and 5 are legs and arms that swing. */
const OWN = 0, TINT = 1, WALL = 2, LIGHT = 3, SWING = 4, BACK = 5;
class Shape {
  data: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], rgb: Rgb, kind = OWN) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], long = Math.hypot(...n) || 1;
    for (const p of [a, b, c, a, c, d]) this.data.push(...p, n[0] / long, n[1] / long, n[2] / long, ...rgb, kind);
  }
  /** A box that may be narrower at the top: `k` is how much of its width and depth is left there. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, rgb: Rgb, kind = OWN, k = 1, top: Rgb = rgb) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, a = cx + (x0 - cx) * k, b = cx + (x1 - cx) * k, c = cz + (z0 - cz) * k, d = cz + (z1 - cz) * k;
    this.quad([x0, y0, z1], [x1, y0, z1], [b, y1, d], [a, y1, d], rgb, kind);
    this.quad([x1, y0, z0], [x0, y0, z0], [a, y1, c], [b, y1, c], rgb, kind);
    this.quad([x1, y0, z1], [x1, y0, z0], [b, y1, c], [b, y1, d], rgb, kind);
    this.quad([x0, y0, z0], [x0, y0, z1], [a, y1, d], [a, y1, c], rgb, kind);
    this.quad([a, y1, d], [b, y1, d], [b, y1, c], [a, y1, c], top, kind === WALL ? OWN : kind);
  }
  /** A round body with `sides` corners, from radius r0 below to r1 above. */
  drum(x: number, z: number, y0: number, y1: number, r0: number, r1: number, sides: number, rgb: Rgb, kind = OWN) {
    for (let i = 0; i < sides; i++) {
      const a = i / sides * Math.PI * 2, b = (i + 1) / sides * Math.PI * 2, p = (t: number, y: number, r: number) => [x + Math.sin(t) * r, y, z + Math.cos(t) * r];
      this.quad(p(a, y0, r0), p(b, y0, r0), p(b, y1, r1), p(a, y1, r1), rgb, kind);
      if (r1 > 0.01) this.quad([x, y1, z], p(a, y1, r1), p(b, y1, r1), [x, y1, z], rgb, kind);
    }
  }
}
const DARK = hex("#1b2138"), GLASS = hex("#26345f"), WHITE: Rgb = [1, 1, 1], RED = hex("#ff4040"), WARM = hex("#fff0c4");
/** The five cars that people can take, and the police car as number 5. The front looks towards +z. */
function carShape(kind: number): Shape {
  const s = new Shape(), long = [4.1, 4.4, 5, 4.3, 3.4, 4.3][kind] / 2, wide = [0.9, 0.96, 1, 0.9, 0.95, 0.92][kind], low = kind === 4 ? 0.5 : 0.32, side = [0.86, 0.72, 1.05, 0.86, 0.85, 0.86][kind];
  for (const x of [-1, 1]) for (const z of [-1, 1]) { const r = kind === 4 ? 0.48 : 0.36, cx = x * (wide - 0.08), cz = z * long * 0.62; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.2832, b = (i + 1) / 8 * 6.2832, p = (t: number, w: number) => [cx + w, r + Math.cos(t) * r, cz + Math.sin(t) * r], o = x * 0.14; s.quad(p(a, -0.14), p(a, 0.14), p(b, 0.14), p(b, -0.14), DARK); s.quad([cx + o, r, cz], p(x > 0 ? b : a, o), p(x > 0 ? a : b, o), [cx + o, r, cz], i % 2 ? hex("#8d95ab") : DARK); } }
  s.box(-wide, low, -long, wide, side, long, WHITE, TINT, 0.95);
  s.box(-wide * 0.96, low - 0.1, -long * 0.97, wide * 0.96, low + 0.02, long * 0.97, DARK);
  if (kind === 2) { s.box(-wide * 0.95, side, -long * 0.97, wide * 0.95, 2.15, long * 0.5, WHITE, TINT, 0.95); s.box(-wide * 0.9, side + 0.12, long * 0.42, wide * 0.9, 1.9, long * 0.66, GLASS, OWN, 0.86); s.box(-wide * 0.97, side + 0.3, long * 0.02, wide * 0.97, 1.75, long * 0.42, GLASS); }
  else if (kind === 4) { for (const x of [-1, 1]) for (const z of [-1, 1]) s.box(x * wide * 0.75 - 0.06, side, z * 0.75 - 0.06, x * wide * 0.75 + 0.06, 1.85, z * 0.75 + 0.06, DARK); s.box(-wide * 0.85, 1.85, -0.9, wide * 0.85, 1.95, 0.9, WHITE, TINT); for (const x of [-0.4, 0.4]) s.box(x - 0.28, side, -0.5, x + 0.28, 1.35, -0.2, DARK); }
  else {
    const back = kind === 1 ? -long * 0.62 : -long * 0.6, front = long * (kind === 1 ? 0.28 : 0.36), roof = kind === 1 ? 1.2 : 1.45;
    s.box(-wide * 0.9, side, back, wide * 0.9, roof, front, GLASS, OWN, 0.76);
    s.box(-wide * 0.71, roof, back * 0.76 + front * 0.12, wide * 0.71, roof + 0.05, front * 0.78 + back * 0.12, WHITE, TINT);
    if (kind === 1) { s.box(-wide * 0.95, side + 0.28, -long, wide * 0.95, side + 0.34, -long + 0.4, WHITE, TINT); for (const x of [-0.6, 0.6]) s.box(x - 0.05, side, -long + 0.1, x + 0.05, side + 0.3, -long + 0.25, DARK); }
    if (kind === 3) s.box(-0.35, roof + 0.05, -0.35, 0.35, roof + 0.3, 0.05, hex("#ffe9a0"), LIGHT, 0.85);
    if (kind === 5) { s.box(-0.65, roof + 0.05, -0.32, 0, roof + 0.22, 0, RED, LIGHT); s.box(0, roof + 0.05, -0.32, 0.65, roof + 0.22, 0, hex("#4d7dff"), LIGHT); s.box(-wide * 1.005, 0.5, -long * 0.45, wide * 1.005, side * 0.97, long * 0.35, hex("#1d2f78")); }
  }
  for (const x of [-1, 1]) { s.box(x * wide * 0.66 - 0.2, side - 0.28, long * 0.97, x * wide * 0.66 + 0.2, side - 0.1, long + 0.03, WARM, LIGHT); s.box(x * wide * 0.66 - 0.22, side - 0.28, -long - 0.03, x * wide * 0.66 + 0.22, side - 0.1, -long * 0.97, RED, LIGHT); }
  return s;
}
function personShape(): Shape {
  const s = new Shape(), skin = hex("#d9a47c"), trousers = hex("#2c3a66");
  s.box(-0.2, 0, -0.1, -0.03, 0.82, 0.12, trousers, SWING); s.box(0.03, 0, -0.1, 0.2, 0.82, 0.12, trousers, BACK);
  s.box(-0.26, 0.78, -0.15, 0.26, 1.42, 0.15, WHITE, TINT, 0.9);
  s.box(-0.39, 0.82, -0.08, -0.27, 1.38, 0.08, skin, BACK); s.box(0.27, 0.82, -0.08, 0.39, 1.38, 0.08, skin, SWING);
  s.box(-0.14, 1.46, -0.14, 0.14, 1.76, 0.14, skin, OWN, 0.9); s.box(-0.16, 1.66, -0.17, 0.16, 1.84, 0.11, hex("#2a2020"), OWN, 0.85);
  return s;
}
const treeShape = () => { const s = new Shape(); s.drum(0, 0, 0, 1.6, 0.2, 0.15, 5, hex("#6b4a35")); s.drum(0, 0, 1.3, 2.7, 1, 1.55, 7, WHITE, TINT); s.drum(0, 0, 2.7, 4.1, 1.55, 0.95, 7, WHITE, TINT); s.drum(0, 0, 4.1, 4.9, 0.95, 0.15, 7, WHITE, TINT); return s; };
function palmShape(): Shape {
  const s = new Shape(), leaf = hex("#3a9a5c");
  s.drum(0, 0, 0, 5, 0.24, 0.14, 5, hex("#94704c"));
  for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283, sin = Math.sin(a), cos = Math.cos(a), p = (far: number, y: number, w: number) => [sin * far + cos * w, y, cos * far - sin * w]; s.quad(p(0.1, 5, -0.25), p(0.1, 5, 0.25), p(1.5, 5.5, 0.45), p(1.5, 5.5, -0.45), leaf); s.quad(p(1.5, 5.5, -0.45), p(1.5, 5.5, 0.45), p(3, 4.5, 0.1), p(3, 4.5, -0.1), leaf); }
  return s;
}
const lampShape = () => { const s = new Shape(), post = hex("#5b647e"); s.box(-0.08, 0, -0.08, 0.08, 5.4, 0.08, post, OWN, 0.7); s.box(-0.06, 5.35, 0, 0.06, 5.45, 1.6, post); s.box(-0.18, 5.24, 1.1, 0.18, 5.36, 1.8, WARM, LIGHT); return s; };
const coinShape = () => { const s = new Shape(), gold = hex("#ffc23d"), edge = hex("#d8931a"); for (let i = 0; i < 12; i++) { const a = i / 12 * 6.2832, b = (i + 1) / 12 * 6.2832, p = (t: number, z: number) => [Math.sin(t) * 0.6, Math.cos(t) * 0.6, z]; s.quad([0, 0, 0.08], p(b, 0.08), p(a, 0.08), [0, 0, 0.08], gold, LIGHT); s.quad([0, 0, -0.08], p(a, -0.08), p(b, -0.08), [0, 0, -0.08], gold, LIGHT); s.quad(p(a, 0.08), p(b, 0.08), p(b, -0.08), p(a, -0.08), edge); } return s; };
const starShape = () => { const s = new Shape(), gold = hex("#ffd257"); for (let i = 0; i < 10; i++) { const a = i / 10 * 6.2832, b = (i + 1) / 10 * 6.2832, r = (n: number) => n % 2 ? 0.75 : 1.8, p = (t: number, q: number) => [Math.sin(t) * q, Math.cos(t) * q, 0]; for (const z of [0.5, -0.5]) s.quad([0, 0, z], p(z > 0 ? b : a, r(z > 0 ? i + 1 : i)), p(z > 0 ? a : b, r(z > 0 ? i : i + 1)), [0, 0, z], i % 2 ? gold : hex("#ffbe2e"), LIGHT); } return s; };
const beamShape = () => { const s = new Shape(); for (let i = 0; i < 20; i++) { const a = i / 20 * 6.2832, b = (i + 1) / 20 * 6.2832; s.quad([Math.sin(a), 0, Math.cos(a)], [Math.sin(b), 0, Math.cos(b)], [Math.sin(b), 1, Math.cos(b)], [Math.sin(a), 1, Math.cos(a)], WHITE, TINT); } return s; };

const TONES = ["#c9d3e6", "#e0b38a", "#b96e5c", "#8fa6c9", "#d8c69a", "#7f8db0", "#a9c0b4", "#cf9c8f"].map(hex), ROOFS = ["#a8523f", "#7c4a3c", "#566087", "#8c5a3a"].map(hex);
/** Everything that stands still: houses, the tower, the arena and the ramps. */
function townShape(t: Town): Shape {
  const s = new Shape();
  for (const { i, j, kind, boxes } of t.blocks) for (const b of boxes) {
    const tone = TONES[b.tone], flat = tone.map(v => v * 0.72) as Rgb, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    if (kind === "tower") { // the landmark, which can be seen from everywhere
      const white = hex("#e8edf8");
      s.box(b.x0, 0, b.z0, b.x1, 9, b.z1, hex("#8fa6c9"), WALL, 1, white); s.drum(cx, cz, 9, 78, 4, 1.7, 12, white); s.drum(cx, cz, 62, 68, 3, 8, 16, hex("#26357f")); s.drum(cx, cz, 68, 71, 8, 8, 16, hex("#ffc23d"), LIGHT); s.drum(cx, cz, 71, 75, 8, 2, 16, hex("#26357f")); s.drum(cx, cz, 78, 102, 0.8, 0.1, 6, hex("#d93f5f"));
      continue;
    }
    if (kind === "dome") { const r = (b.x1 - b.x0) / 2; s.drum(cx, cz, 0, 5, r, r, 20, hex("#e8edf8"), WALL); for (let k = 0; k < 4; k++) s.drum(cx, cz, 5 + Math.sin(k / 4 * 1.5) * 9, 5 + Math.sin((k + 1) / 4 * 1.5) * 9, r * Math.cos(k / 4 * 1.5), r * Math.cos((k + 1) / 4 * 1.5), 20, k % 2 ? hex("#f2ab13") : hex("#2f7de1")); continue; }
    if (b.roof === "gable") {
      const roof = ROOFS[b.tone % 4], o = 0.5, top = b.h + 2.6;
      s.box(b.x0, 0, b.z0, b.x1, b.h, b.z1, tone, WALL);
      s.quad([b.x0 - o, b.h, b.z1 + o], [b.x1 + o, b.h, b.z1 + o], [b.x1 + o, top, cz], [b.x0 - o, top, cz], roof);
      s.quad([b.x1 + o, b.h, b.z0 - o], [b.x0 - o, b.h, b.z0 - o], [b.x0 - o, top, cz], [b.x1 + o, top, cz], roof);
      for (const [x, way] of [[b.x1, 1], [b.x0, -1]]) s.quad([x, b.h, cz + way * (b.z1 - cz)], [x, b.h, cz - way * (b.z1 - cz)], [x, top, cz], [x, top, cz], tone);
      continue;
    }
    if (b.h > 40) { // a tall one gets smaller on its way up
      s.box(b.x0, 0, b.z0, b.x1, b.h * 0.6, b.z1, tone, WALL, 1, flat); const m = (b.x1 - b.x0) * 0.12;
      s.box(b.x0 + m, b.h * 0.6, b.z0 + m, b.x1 - m, b.h * 0.9, b.z1 - m, tone, WALL, 1, flat); s.box(b.x0 + m * 2, b.h * 0.9, b.z0 + m * 2, b.x1 - m * 2, b.h, b.z1 - m * 2, tone, WALL, 1, flat);
      s.box(cx - 0.2, b.h, cz - 0.2, cx + 0.2, b.h + 9, cz + 0.2, flat); s.box(cx - 0.35, b.h + 9, cz - 0.35, cx + 0.35, b.h + 9.7, cz + 0.35, RED, LIGHT);
    } else {
      s.box(b.x0, 0, b.z0, b.x1, b.h, b.z1, tone, WALL, 1, flat);
      s.box(b.x0 - 0.15, b.h, b.z0 - 0.15, b.x1 + 0.15, b.h + 0.45, b.z1 + 0.15, flat, OWN, 1, tone.map(v => v * 0.6) as Rgb);
      if ((i * 3 + j + b.tone) % 3 === 0) s.box(cx - 1.4, b.h + 0.4, cz - 1, cx + 1.4, b.h + 1.8, cz + 1, hex("#8b93a8"));
    }
  }
  const [l, w] = [RAMP.long / 2, RAMP.wide / 2], deck = hex("#e9eefb"), side = hex("#26357f");
  for (const ramp of t.ramps) {
    const p = (a: number, y: number, b: number) => { const [sin, cos] = [[0, 1], [1, 0], [0, -1], [-1, 0]][ramp.turn]; return [ramp.x + sin * a + cos * b, y, ramp.z + cos * a - sin * b]; };
    for (let k = 0; k < 6; k++) { const a = -l + k * l / 3, b = a + l / 3, y = (v: number) => (v / RAMP.long + 0.5) * RAMP.high; s.quad(p(a, y(a), w), p(b, y(b), w), p(b, y(b), -w), p(a, y(a), -w), k % 2 ? hex("#ffc23d") : deck); }
    s.quad(p(l, 0, w), p(l, 0, -w), p(l, RAMP.high, -w), p(l, RAMP.high, w), side);
    for (const q of [w, -w]) s.quad(p(q > 0 ? -l : l, 0, q), p(q > 0 ? l : -l, 0, q), p(l, RAMP.high, q), p(q > 0 ? l : -l, q > 0 ? RAMP.high : 0, q), side);
  }
  return s;
}

// ---------- Programs for the graphics chip ----------
const COMMON = `#version 300 es
precision highp float;
uniform vec3 uSun,uSunColour,uAmbient,uFogColour,uEye; uniform float uFog,uNight,uTime,uSnow,uWet;
vec3 foggy(vec3 c,float d){ return mix(uFogColour,c,exp(-d*uFog)); }
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }`;
const THING_V = `#version 300 es
precision highp float;
layout(location=0) in vec3 aAt; layout(location=1) in vec3 aNormal; layout(location=2) in vec3 aColour; layout(location=3) in float aKind;
layout(location=4) in vec4 iPlace; layout(location=5) in vec4 iTint; layout(location=6) in vec4 iMore;
uniform mat4 uView; uniform vec3 uSun; uniform bool uShadow;
out vec3 vAt,vNormal,vColour; out float vKind;
void main(){
  vec3 p=aAt*iMore.xyz,n=aNormal; float walk=iTint.w;
  if(aKind>3.5){ float hip=p.y>.85?1.38:.82; p.z+=sin(walk+(aKind>4.5?3.1416:0.))*(hip-p.y)*.62; }
  if(iMore.w<.5&&walk!=0.){ float s=sin(walk),c=cos(walk); p=vec3(p.x,p.y*c+p.z*s,p.z*c-p.y*s); n=vec3(n.x,n.y*c+n.z*s,n.z*c-n.y*s); }
  float s=sin(iPlace.w),c=cos(iPlace.w); p=vec3(p.x*c+p.z*s,p.y,p.z*c-p.x*s)+iPlace.xyz; n=vec3(n.x*c+n.z*s,n.y,n.z*c-n.x*s);
  vAt=p; vNormal=n; vColour=aKind==1.?iTint.rgb:aColour; vKind=aKind;
  if(uShadow){ p.xz-=uSun.xz/uSun.y*p.y; p.y=.02; vAt=p; }
  gl_Position=uView*vec4(p,1.);
}`;
const THING_F = `${COMMON}
in vec3 vAt,vNormal,vColour; in float vKind; out vec4 o; uniform float uBright;
void main(){
  vec3 n=normalize(vNormal),c=vColour,glow=vec3(0.); float d=distance(vAt,uEye),shine=0.;
  if(vKind>2.5&&vKind<3.5){ o=vec4(foggy(c*mix(.95,1.25,uNight),d*.6),1.); return; }
  if(vKind>1.5&&vKind<2.5&&abs(n.y)<.5){
    vec2 w=vec2(abs(n.x)>abs(n.z)?vAt.z:vAt.x,vAt.y); bool shop=w.y<3.6; vec2 size=shop?vec2(4.4,3.6):vec2(2.7,3.3),cell=floor(w/size),q=fract(w/size);
    vec2 wide=fwidth(w/size); float soft=clamp(max(wide.x,wide.y),.004,.3),inside=smoothstep(.16-soft,.16+soft,q.x)*smoothstep(.84+soft,.84-soft,q.x)*smoothstep(.2-soft,.2+soft,q.y)*smoothstep(.82+soft,.82-soft,q.y);
    float lit=step(shop?.25:.55,hash(cell+floor(vAt.xz/19.)*7.)); vec3 view=normalize(vAt-uEye),glass=mix(vec3(.16,.22,.38),uFogColour,.35+.45*pow(1.-abs(dot(view,n)),2.));
    if(shop&&q.y>.82) c=mix(c,vec3(.85,.3,.3)*(.6+.8*hash(cell+3.)),.6);
    c=mix(c*(.94+.06*step(.04,q.y)),glass,inside*.92); glow=vec3(1.,.8,.46)*inside*lit*uNight*(shop?1.05:.8);
  }
  if(n.y>.6) c=mix(c,vec3(.95,.97,1.),uSnow*.85);
  if(vKind<1.5&&vKind>.5) shine=pow(max(0.,dot(reflect(normalize(vAt-uEye),n),uSun)),30.)*.5;
  float face=dot(n,uSun),sun=max(0.,face)*.75+.25*(face*.5+.5),low=mix(.86,1.,clamp(vAt.y/5.,0.,1.));
  vec3 light=uAmbient*(.84+.16*n.y+.07*n.x)*low+uSunColour*sun;
  o=vec4(foggy(c*light*uBright+glow+shine*uSunColour,d),1.);
}`;
const FLAT_V = `#version 300 es
precision highp float; layout(location=0) in vec2 aAt; uniform mat4 uView; uniform vec3 uEye; out vec2 vAt;
void main(){ vAt=aAt*1400.+uEye.xz; gl_Position=uView*vec4(vAt.x,0.,vAt.y,1.); }`;
const GROUND_F = `${COMMON}
in vec2 vAt; out vec4 o; uniform sampler2D uBlocks; uniform vec4 uBeam;
const float P=${PITCH}.,H=${HALF}.,S=${SIZE}.;
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y); }
void main(){
  vec2 p=vAt; float d=length(vec3(p.x,0.,p.y)-uEye),soft=clamp(d*.004,.03,1.2); vec3 c; float wet=0.;
  vec2 out2=max(-p,p-S); float out1=max(out2.x,out2.y),shore=33.+noise(p*.06)*9.;
  if(out1>shore){
    float wave=noise(p*.22+uTime*.5)+noise(p*.5-uTime*.4)*.5; c=mix(vec3(.10,.42,.62),vec3(.05,.22,.44),clamp((out1-shore)/60.,0.,1.))+wave*.07; c=mix(vec3(.93,.97,1.),c,smoothstep(0.,1.6+sin(uTime+p.x*.1+p.y*.1),out1-shore)); wet=.6;
  } else if(out1>H+1.){
    c=mix(vec3(.91,.82,.60),vec3(.87,.76,.53),noise(p*.5)); if(out1>shore-3.) c*=.86; c=mix(c,vec3(.95),uSnow*.5);
  } else {
    vec2 near=abs(p-floor(p/P+.5)*P),cell=fract(p/P)*P; float road=min(near.x,near.y); bool alongX=near.y<near.x; float way=alongX?p.x:p.y,other=alongX?near.x:near.y;
    if(road<H){
      c=vec3(.31,.335,.42)*(.94+.1*noise(p*1.3)); bool cross2=near.x<H&&near.y<H;
      if(!cross2){
        float line=smoothstep(.1+soft,.1,abs(road-.0))*step(.5,fract(way/8.)); c=mix(c,vec3(.95,.8,.35),line);
        c=mix(c,vec3(.8),smoothstep(.08+soft,.08,abs(road-4.45))*.6*step(H+5.,other));
        if(other<H+4.2&&other>H+.9) c=mix(c,vec3(.9),smoothstep(.25,.25+soft,abs(fract(road/1.5)-.5)*1.5)*.85);
      }
      c=mix(c,vec3(.88,.91,.96),uSnow*.35*smoothstep(.4,1.6,min(abs(road-1.5),abs(road-3.6))+noise(p*.8)*.5)); wet=uWet;
    } else if(road<H+4.){
      vec2 tile=abs(fract(p/1.6)-.5); c=vec3(.70,.73,.79)*(1.-.08*smoothstep(.46,.5,max(tile.x,tile.y))*step(d,60.)); if(road<H+.35) c=vec3(.84,.86,.9); c=mix(c,vec3(.94,.96,1.),uSnow*.6); wet=uWet*.5;
    } else {
      float kind=texelFetch(uBlocks,ivec2(clamp(floor(p/P),0.,${ROADS - 2}.)),0).r*255.; vec2 q=cell-P*.5;
      vec3 grass=mix(vec3(.40,.64,.36),vec3(.47,.70,.40),noise(p*.35)); grass=mix(grass,vec3(.93,.96,1.),uSnow*.85);
      if(kind<.5) c=vec3(.62,.65,.72); else if(kind<1.5) c=vec3(.72,.69,.66); else if(kind<2.5) c=grass;
      else if(kind<3.5){ c=grass; float path=min(abs(abs(q.x)-abs(q.y))*.7,abs(length(q)-9.)); c=mix(c,vec3(.84,.76,.6),smoothstep(1.+soft,1.,path)); float pond=length(q*vec2(1.,1.25)); if(pond<6.5) c=mix(vec3(.2,.5,.66)+.06*noise(p+uTime),vec3(.8,.8,.82),smoothstep(5.9,6.,pond)); }
      else if(kind<4.5){ vec2 t=step(.5,fract(p/8.)); c=mix(vec3(.78,.74,.7),vec3(.70,.67,.66),abs(t.x-t.y)); }
      else if(kind<5.5){ c=vec3(.36,.39,.47); vec2 bay=abs(q); if(bay.y>5.&&bay.y<19.5&&smoothstep(.1+soft,.1,abs(fract(p.x/10.25+.02)-.5)*10.25)>.5) c=vec3(.85); }
      else { c=mix(vec3(.80,.82,.88),vec3(.66,.70,.80),step(.5,fract(length(q)/5.))); }
      wet=uWet*.4;
    }
  }
  vec3 light=uAmbient+uSunColour*uSun.y; c*=light;
  if(uNight>.01&&out1<H+12.){
    vec2 k=abs(p-floor(p/P+.5)*P)-vec2(6.3); c+=c/max(light,vec3(.12))*vec3(1.,.78,.45)*uNight*.85*exp(-dot(k,k)*.018);
    vec2 v=p-uBeam.xy; float ahead=dot(v,uBeam.zw),off=abs(v.x*uBeam.w-v.y*uBeam.z); c+=vec3(.5,.46,.36)*uNight*step(0.,ahead)*smoothstep(2.+ahead*.34,.6+ahead*.12,off)*exp(-ahead*.055)*smoothstep(0.,3.,ahead)*step(.5,length(uBeam.zw));
  }
  if(wet>0.){ float flat1=pow(1.-abs(normalize(vec3(p.x,0.,p.y)-uEye).y),4.); c=mix(c,uFogColour,wet*flat1*.6); }
  o=vec4(foggy(c,d),1.);
}`;
const SKY_V = `#version 300 es
precision highp float; layout(location=0) in vec2 aAt; uniform mat4 uBack; out vec3 vWay; void main(){ vec4 p=uBack*vec4(aAt,1.,1.); vWay=p.xyz/p.w; gl_Position=vec4(aAt,.9999,1.); }`;
const SKY_F = `${COMMON}
in vec3 vWay; out vec4 o; uniform vec3 uTop; uniform float uCloud; uniform vec3 uDisc;
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y); }
void main(){
  vec3 v=normalize(vWay-uEye); float up=max(0.,v.y); vec3 c=mix(uFogColour,uTop,pow(smoothstep(0.,.75,up),.7));
  float sun=dot(v,uDisc); c+=mix(vec3(1.,.85,.55),vec3(.8,.86,1.),uNight)*(smoothstep(.9988,.9993,sun)+pow(max(0.,sun),180.)*.35)*(1.-uCloud*.85);
  if(uNight>.3&&up>.02){ vec2 q=v.xz/(up+.35)*70.; float s=hash(floor(q)); c+=step(.986,s)*smoothstep(.5,.0,length(fract(q)-.5))*uNight*(1.-uCloud); }
  if(up>.015){ vec2 q=v.xz/(up+.12)*1.6+uTime*.012; float n=noise(q)*.55+noise(q*2.3)*.3+noise(q*5.)*.15; c=mix(c,mix(vec3(1.),uFogColour,.35)*mix(1.,.25,uNight)*mix(1.,.8,uCloud),smoothstep(.72-uCloud*.5,.95-uCloud*.3,n)*smoothstep(.015,.2,up)*.8); }
  o=vec4(c,1.);
}`;
const BEAM_F = `${COMMON}
in vec3 vAt,vNormal,vColour; in float vKind; out vec4 o; void main(){ float up=vAt.y/22.; o=vec4(vColour,(1.-smoothstep(0.,1.,up))*.55*exp(-distance(vAt,uEye)*.0016)+step(vAt.y,.5)*.3); }`;

// ---------- Small maths ----------
type M4 = Float32Array;
const times = (a: M4, b: M4): M4 => { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[i * 4 + j] += a[k * 4 + j] * b[i * 4 + k]; return o; };
const NEAR = 0.4, FAR = 1300;
const lens = (fov: number, aspect: number): M4 => { const f = 1 / Math.tan(fov / 2), d = 1 / (NEAR - FAR); return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (FAR + NEAR) * d, -1, 0, 0, 2 * FAR * NEAR * d, 0]); };
const unlens = (fov: number, aspect: number): M4 => { const f = 1 / Math.tan(fov / 2), d = 1 / (NEAR - FAR), c = (FAR + NEAR) * d, e = 2 * FAR * NEAR * d; return new Float32Array([aspect / f, 0, 0, 0, 0, 1 / f, 0, 0, 0, 0, 0, 1 / e, 0, 0, -1, c / e]); };
function look(eye: number[], to: number[]): { view: M4; back: M4 } {
  const norm = (v: number[]) => { const l = Math.hypot(...v) || 1; return v.map(n => n / l); }, z = norm(eye.map((n, i) => n - to[i])), x = norm([z[2], 0, -z[0]]), y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], dot = (a: number[]) => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  return { view: new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, dot(x), dot(y), dot(z), 1]), back: new Float32Array([...x, 0, ...y, 0, ...z, 0, ...eye, 1]) };
}

// ---------- The scene ----------
/** One thing to draw: place, direction, colour, and either the lean of a car or the step of a person. */
export interface Thing { shape: ShapeName; x: number; y: number; z: number; h: number; tint?: Rgb; lean?: number; size?: number; tall?: number }
export type ShapeName = "car0" | "car1" | "car2" | "car3" | "car4" | "car5" | "person" | "tree" | "palm" | "lamp" | "coin" | "star" | "beam";
export interface Air { top: string; low: string; night: number; /** Where the sun or the moon stands, from 0 to 1 across the sky, and how high. */ across: number; height: number; cloud: number; fog: number; wet: number; snow: number }
export interface View { eye: number[]; to: number[]; time: number; fov: number; /** The front lights of the own car: place and direction. */ beam: [number, number, number, number] }
const KINDS: BlockKind[] = ["tall", "shops", "homes", "park", "plaza", "parking", "tower", "dome"], STEP = 12;

/** Returns null when this phone has no WebGL2. */
export function makeScene(canvas: HTMLCanvasElement, town: Town) {
  const gl = canvas.getContext("webgl2", { antialias: true, stencil: true, alpha: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const program = (vertex: string, fragment: string) => {
    const p = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? "shader"); gl.attachShader(p, s); }
    gl.linkProgram(p);
    const places = new Map<string, WebGLUniformLocation | null>();
    return { p, at: (name: string) => { if (!places.has(name)) places.set(name, gl.getUniformLocation(p, name)); return places.get(name)!; } };
  };
  const things = program(THING_V, THING_F), beams = program(THING_V, BEAM_F), floor = program(FLAT_V, GROUND_F), heaven = program(SKY_V, SKY_F);
  const square = gl.createVertexArray(), many = gl.createBuffer(), corners = gl.createBuffer();
  gl.bindVertexArray(square);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const upload = (shape: Shape, instances: WebGLBuffer | null) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape.data), gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 1, 36]].forEach(([at, size, from]) => { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, 40, from); });
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    for (const at of [4, 5, 6]) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 4, gl.FLOAT, false, STEP * 4, (at - 4) * 16); gl.vertexAttribDivisor(at, 1); }
    return { vao, count: shape.data.length / 10 };
  };
  const fixed = (list: Thing[]) => { const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list.flatMap(pack)), gl.STATIC_DRAW); return buffer; };
  const pack = (t: Thing) => [t.x, t.y, t.z, t.h, ...(t.tint ?? WHITE), t.lean ?? 0, t.size ?? 1, t.tall ?? t.size ?? 1, t.size ?? 1, t.shape === "person" ? 1 : 0];
  const SHAPES: Record<ShapeName, Shape> = { car0: carShape(0), car1: carShape(1), car2: carShape(2), car3: carShape(3), car4: carShape(4), car5: carShape(5), person: personShape(), tree: treeShape(), palm: palmShape(), lamp: lampShape(), coin: coinShape(), star: starShape(), beam: beamShape() };
  const shapes = Object.fromEntries(Object.entries(SHAPES).map(([name, shape]) => [name, upload(shape, many)])) as Record<ShapeName, ReturnType<typeof upload>>;
  const GREENS = ["#4c9a52", "#3f8a4c", "#62a84f", "#7db356"].map(hex), lamps: Thing[] = [];
  for (let j = 0; j < ROADS; j++) for (let i = 0; i < ROADS; i++) for (const [a, b, h] of [[1, 1, -2.36], [-1, -1, 0.785]]) lamps.push({ shape: "lamp", x: i * PITCH + a * (HALF + 0.9), y: 0, z: j * PITCH + b * (HALF + 0.9), h });
  const still = ([["tree", town.trees.filter(t => !t.palm)], ["palm", town.trees.filter(t => t.palm)]] as const).map(([shape, list]) => ({ list: list.map((t, i): Thing => ({ shape, x: t.x, y: 0, z: t.z, h: i, tint: GREENS[i % 4], size: t.size })), shape: SHAPES[shape] }))
    .concat({ list: lamps, shape: SHAPES.lamp }, { list: [{ shape: "car0", x: 0, y: 0, z: 0, h: 0 }], shape: townShape(town) }).map(({ list, shape }) => ({ ...upload(shape, fixed(list)), copies: list.length }));
  const map = gl.createTexture(), pixels = new Uint8Array((ROADS - 1) ** 2);
  for (const b of town.blocks) pixels[b.j * (ROADS - 1) + b.i] = KINDS.indexOf(b.kind);
  gl.bindTexture(gl.TEXTURE_2D, map);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, ROADS - 1, ROADS - 1, 0, gl.RED, gl.UNSIGNED_BYTE, pixels);
  for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST);

  let matrix: M4 = new Float32Array(16), wide = 1, high = 1, sharp = Math.min(2, devicePixelRatio), slow = 0;
  return {
    gl,
    /** Where a place in the town is on the screen, in CSS pixels, or null when it is behind the camera. */
    onScreen(x: number, y: number, z: number): { x: number; y: number } | null {
      const m = matrix, w = m[3] * x + m[7] * y + m[11] * z + m[15];
      return w < 1 ? null : { x: ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2 * wide, y: (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2 * high };
    },
    /** An older phone gets fewer pixels, so that the town stays smooth. */
    pace(ms: number) { slow = slow * 0.97 + (ms > 27 ? 0.03 : ms < 19 ? -0.004 : 0); if (slow > 0.6 && sharp > 0.8) { sharp *= 0.8; slow = 0; } },
    draw(list: Thing[], air: Air, view: View) {
      wide = canvas.clientWidth; high = canvas.clientHeight;
      const w = Math.round(wide * sharp), h = Math.round(high * sharp);
      if (!w || !h || gl.isContextLost()) return;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      const fov = h > w ? view.fov * 1.25 : view.fov, { view: turn, back } = look(view.eye, view.to), top = colour(air.top), low = colour(air.low), n = air.night, dull = 1 - air.cloud * 0.6;
      matrix = times(lens(fov, w / h), turn);
      const a = (air.across - 0.5) * 2.6, disc = [Math.sin(a) * 0.8, Math.max(0.1, air.height) * 0.95 + 0.06, -0.5 - Math.cos(a) * 0.25], long = Math.hypot(...disc), sky3 = disc.map(v => v / long), sun = [sky3[0], Math.max(0.42, sky3[1]), sky3[2]], len = Math.hypot(...sun);
      const set = (p: ReturnType<typeof program>) => {
        gl.useProgram(p.p);
        gl.uniformMatrix4fv(p.at("uView"), false, matrix);
        gl.uniform3fv(p.at("uSun"), sun.map(v => v / len)); gl.uniform3fv(p.at("uEye"), view.eye); gl.uniform3fv(p.at("uFogColour"), low.map((v, i) => v * (1 - n * 0.35) + (air.cloud * 0.12 * (1 - n)) * (0.8 - v))); gl.uniform1f(p.at("uFog"), air.fog);
        gl.uniform3fv(p.at("uSunColour"), [1, 0.93, 0.8].map((v, i) => (v * (1 - n) * 0.62 + [0.16, 0.2, 0.34][i] * n) * dull)); gl.uniform3fv(p.at("uAmbient"), [0.7, 0.73, 0.8].map((v, i) => v * (1 - n) + [0.3, 0.34, 0.52][i] * n));
        gl.uniform1f(p.at("uNight"), n); gl.uniform1f(p.at("uTime"), view.time % 1000); gl.uniform1f(p.at("uSnow"), air.snow); gl.uniform1f(p.at("uWet"), air.wet);
      };
      gl.viewport(0, 0, w, h);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      // The sky, then the ground on it, then shadows on the ground. Nothing has a depth yet.
      gl.bindVertexArray(square);
      set(heaven); gl.uniformMatrix4fv(heaven.at("uBack"), false, times(back, unlens(fov, w / h))); gl.uniform3fv(heaven.at("uTop"), top); gl.uniform1f(heaven.at("uCloud"), air.cloud); gl.uniform3fv(heaven.at("uDisc"), sky3); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      set(floor); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, map); gl.uniform1i(floor.at("uBlocks"), 0); gl.uniform4fv(floor.at("uBeam"), view.beam); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      const groups = new Map<ShapeName, Thing[]>();
      for (const t of list) { const group = groups.get(t.shape); if (group) group.push(t); else groups.set(t.shape, [t]); }
      const all: number[] = [], runs: { shape: ShapeName; from: number; count: number }[] = [];
      for (const [shape, group] of groups) { runs.push({ shape, from: all.length / STEP, count: group.length }); for (const t of group) all.push(...pack(t)); }
      gl.bindBuffer(gl.ARRAY_BUFFER, many);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(all), gl.DYNAMIC_DRAW);
      const everything = (shadow: boolean) => {
        for (const s of still) { gl.bindVertexArray(s.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, s.count, s.copies); }
        for (const r of runs) {
          if (r.shape === "beam" || (shadow && (r.shape === "coin" || r.shape === "star"))) continue;
          run(r);
        }
      };
      const run = (r: typeof runs[number]) => {
        const s = shapes[r.shape];
        gl.bindVertexArray(s.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, many);
        for (const at of [4, 5, 6]) gl.vertexAttribPointer(at, 4, gl.FLOAT, false, STEP * 4, r.from * STEP * 4 + (at - 4) * 16);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, s.count, r.count);
      };
      const dark = (0.34 * (1 - n) + 0.16 * n) * (1 - air.cloud * 0.75);
      if (dark > 0.05) {
        // Each place gets dark only once, also where two shadows meet.
        set(beams); gl.uniform1i(beams.at("uShadow"), 1);
        gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR); gl.enable(gl.BLEND);
        gl.blendColor(0, 0, 0, 1 - dark); gl.blendFunc(gl.ZERO, gl.CONSTANT_ALPHA);
        everything(true);
        gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND); gl.uniform1i(beams.at("uShadow"), 0);
      }
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
      set(things); gl.uniform1i(things.at("uShadow"), 0); gl.uniform1f(things.at("uBright"), 1.06);
      everything(false);
      const columns = runs.find(r => r.shape === "beam");
      if (columns) { set(beams); gl.uniform1i(beams.at("uShadow"), 0); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); run(columns); gl.depthMask(true); gl.disable(gl.BLEND); }
      gl.bindVertexArray(null);
    },
    stop() { gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
export type Scene = NonNullable<ReturnType<typeof makeScene>>;

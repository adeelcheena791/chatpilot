/** A living Earth drawn from dots: daylight where the sun is now, warm city lights where it is night. */
import { useEffect, useRef } from "preact/hooks";
import { sunAt, type Point } from "../shared/sky.ts";
import { LAND } from "./land.ts";

export interface Pin extends Point { label: string; note?: string; colour?: string; me?: boolean }
type Vector = [number, number, number];
const RAD = Math.PI / 180;
const vector = ({ lat, lon }: Point): Vector => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

let dots: Vector[] | null = null;
function land(): Vector[] {
  if (dots) return dots;
  const bits = atob(LAND);
  dots = [];
  for (let lat = -78, at = 0; lat <= 84; lat += 2.5) {
    const count = Math.round(144 * Math.cos(lat * RAD));
    for (let i = 0; i < count; i++, at++) if (bits.charCodeAt(at >> 3) >> (at & 7) & 1) dots.push(vector({ lat, lon: -180 + 360 * i / count }));
  }
  return dots;
}

/** The point halfway between two places, so that both can be seen. */
export function middle(a: Point, b: Point): Point {
  const [x, y, z] = vector(a).map((v, i) => v + vector(b)[i]);
  return { lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lon: Math.atan2(y, x) / RAD };
}

export function Earth({ pins, from, to, tunnel = false, centre, spin = 0, zoom = 1, onPick, class: extra = "", label }: {
  pins: Pin[]; from?: Point; to?: Point; tunnel?: boolean; centre: Point; spin?: number; zoom?: number; /** Called with the place that was tapped. */ onPick?(point: Point): void; class?: string; label: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), view = useRef({ lat: centre.lat, lon: centre.lon, held: false }), props = useRef({ pins, from, to, tunnel, spin, zoom, onPick });
  props.current = { pins, from, to, tunnel, spin, zoom, onPick };
  useEffect(() => { Object.assign(view.current, { lat: Math.max(-60, Math.min(60, centre.lat)), lon: centre.lon }); }, [centre.lat, centre.lon]);

  useEffect(() => {
    const el = canvas.current!, paint = el.getContext("2d")!, still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0, last = 0, seen = true, width = 0, height = 0;
    const size = () => {
      const scale = Math.min(2, devicePixelRatio);
      width = el.clientWidth;
      height = el.clientHeight;
      el.width = width * scale;
      el.height = height * scale;
      paint.setTransform(scale, 0, 0, scale, 0, 0);
      last = 0;
    };
    const watchSize = new ResizeObserver(size), watchView = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; });
    watchSize.observe(el);
    watchView.observe(el);

    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      if (!seen || document.hidden || !width || time - last < (still ? 1000 : 32)) return;
      const { pins, from, to, tunnel, spin } = props.current, eye = view.current;
      if (spin && !eye.held && !still && last) eye.lon += spin * Math.min(100, time - last) / 1000;
      last = time;
      // Three directions of the viewer: right, up and towards the eye.
      const near = vector(eye), right: Vector = [-Math.sin(eye.lon * RAD), Math.cos(eye.lon * RAD), 0];
      const up: Vector = [near[1] * right[2] - near[2] * right[1], near[2] * right[0] - near[0] * right[2], near[0] * right[1] - near[1] * right[0]];
      const radius = Math.min(width, height) * 0.43 * props.current.zoom, cx = width / 2, cy = height / 2;
      const place = (v: Vector, rise = 1) => ({ x: cx + dot(v, right) * radius * rise, y: cy - dot(v, up) * radius * rise, z: dot(v, near) });
      const sun = vector(sunAt(Date.now())), lit = place(sun);
      paint.clearRect(0, 0, width, height);

      const air = paint.createRadialGradient(cx, cy, radius * 0.96, cx, cy, radius * 1.16);
      air.addColorStop(0, "rgb(143 190 255 / .5)");
      air.addColorStop(1, "rgb(143 190 255 / 0)");
      paint.fillStyle = air;
      paint.beginPath();
      paint.arc(cx, cy, radius * 1.16, 0, 7);
      paint.fill();

      // The bright spot sits under the sun, or beyond the edge when the sun is on the far side.
      const side = Math.hypot(lit.x - cx, lit.y - cy) || 1, push = lit.z >= 0 ? 1 : (radius / side) * (1 - lit.z * 1.4);
      const sx = cx + (lit.x - cx) * push, sy = cy + (lit.y - cy) * push, sea = paint.createRadialGradient(sx, sy, 0, sx, sy, radius * 1.75);
      sea.addColorStop(0, "#4d9be0");
      sea.addColorStop(0.45, "#2a66b4");
      sea.addColorStop(0.62, "#25397f");
      sea.addColorStop(1, "#0d1640");
      paint.globalAlpha = tunnel ? 0.62 : 1;
      paint.fillStyle = sea;
      paint.beginPath();
      paint.arc(cx, cy, radius, 0, 7);
      paint.fill();
      paint.globalAlpha = 1;

      const dotSize = Math.max(1.1, radius / 125);
      for (const day of [false, true]) {
        paint.fillStyle = day ? "#f2f7ff" : "#ffc23d";
        for (const spot of land()) {
          const height = dot(spot, sun);
          if (day !== height > 0) continue;
          const at = place(spot);
          if (at.z < 0.02) continue;
          paint.globalAlpha = (day ? 0.45 + Math.min(0.5, height) : 0.75 - Math.max(0, 0.1 + height) * 3) * Math.min(1, 0.35 + at.z);
          const s = dotSize * (0.55 + at.z * 0.6);
          paint.fillRect(at.x - s, at.y - s, s * 2, s * 2);
        }
      }
      paint.globalAlpha = 1;

      if (from && to) {
        const a = vector(from), b = vector(to), angle = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))), steps = 60, line: { x: number; y: number; hidden: boolean }[] = [];
        for (let i = 0; i <= steps && angle > 0.002; i++) {
          const t = i / steps;
          if (tunnel) {
            // Straight through the planet.
            const through = a.map((v, k) => v + (b[k] - v) * t) as Vector;
            line.push({ ...place(through), hidden: false });
          } else {
            const p = Math.sin((1 - t) * angle) / Math.sin(angle), q = Math.sin(t * angle) / Math.sin(angle), rise = 1 + Math.sin(Math.PI * t) * 0.16 * Math.min(1, angle);
            const at = place(a.map((v, k) => v * p + b[k] * q) as Vector, rise);
            line.push({ ...at, hidden: at.z < 0 && Math.hypot(at.x - cx, at.y - cy) < radius });
          }
        }
        for (const [thick, colour] of [[9, "rgb(255 194 61 / .22)"], [2.6, "#ffd67a"]] as const) {
          paint.strokeStyle = colour;
          paint.lineWidth = thick;
          paint.lineCap = "round";
          paint.beginPath();
          line.forEach((p, i) => { if (i && !p.hidden && !line[i - 1].hidden) { paint.moveTo(line[i - 1].x, line[i - 1].y); paint.lineTo(p.x, p.y); } });
          paint.stroke();
        }
        const light = line[Math.floor((still ? 0.5 : (time / 2600) % 1) * line.length)];
        if (light && !light.hidden) {
          paint.fillStyle = "#fff";
          paint.shadowColor = "#ffc23d";
          paint.shadowBlur = 16;
          paint.beginPath();
          paint.arc(light.x, light.y, 4, 0, 7);
          paint.fill();
          paint.shadowBlur = 0;
        }
      }

      const taken: { x: number; y: number; w: number }[] = [];
      for (const pin of pins) {
        const at = place(vector(pin));
        if (at.z < 0.05 && !tunnel) continue;
        paint.fillStyle = pin.colour ?? "#ffc23d";
        paint.strokeStyle = "#fff";
        paint.lineWidth = 2;
        paint.beginPath();
        paint.arc(at.x, at.y, pin.me ? 6 : 7, 0, 7);
        paint.fill();
        paint.stroke();
        paint.font = "600 14px Gabarito, sans-serif";
        const w = Math.max(paint.measureText(pin.label).width, pin.note ? paint.measureText(pin.note).width : 0), x = at.x + 14 + w > width ? at.x - 14 - w : at.x + 14;
        if (taken.some(t => Math.abs(t.y - at.y) < 36 && x < t.x + t.w + 8 && t.x < x + w + 8)) continue;
        taken.push({ x, y: at.y, w });
        paint.fillStyle = "#fff";
        paint.shadowColor = "#0b1437";
        paint.shadowBlur = 7;
        paint.fillText(pin.label, x, at.y + (pin.note ? -1 : 5));
        if (pin.note) { paint.font = "500 13px Hyperlegible, sans-serif"; paint.fillText(pin.note, x, at.y + 15); }
        paint.shadowBlur = 0;
      }
    };
    frame = requestAnimationFrame(draw);

    // Sideways drags turn the Earth. Up and down stays with the page, so a phone can still scroll.
    let x = 0, y = 0, startX = 0, startY = 0;
    const down = (e: PointerEvent) => { view.current.held = true; startX = e.clientX; startY = e.clientY; x = e.clientX; y = e.clientY; el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      if (!view.current.held) return;
      const pace = 0.35 / props.current.zoom;
      view.current.lon -= (e.clientX - x) * pace;
      view.current.lat = Math.max(-75, Math.min(75, view.current.lat + (e.clientY - y) * pace));
      x = e.clientX;
      y = e.clientY;
      if (still) last = 0;
    };
    const lift = () => { view.current.held = false; };
    /** Turns a point on the screen back into a place on the Earth. */
    const tap = (e: PointerEvent) => {
      const { onPick, zoom } = props.current, box = el.getBoundingClientRect(), eye = view.current, radius = Math.min(width, height) * 0.43 * zoom;
      const right = (e.clientX - box.left - width / 2) / radius, up = (height / 2 - (e.clientY - box.top)) / radius, far = right * right + up * up;
      if (!onPick || far > 1 || Math.hypot(e.clientX - startX, e.clientY - startY) > 8) return;
      const near = Math.sqrt(1 - far), sin = Math.sin(eye.lat * RAD), cos = Math.cos(eye.lat * RAD), z = near * sin + up * cos, out = near * cos - up * sin;
      onPick({ lat: Math.asin(Math.max(-1, Math.min(1, z))) / RAD, lon: ((eye.lon + Math.atan2(right, out) / RAD + 540) % 360 + 360) % 360 - 180 });
    };
    const key = (e: KeyboardEvent) => {
      const { onPick, zoom } = props.current, by = ({ ArrowLeft: [0, -4], ArrowRight: [0, 4], ArrowUp: [4, 0], ArrowDown: [-4, 0] } as Record<string, number[]>)[e.key];
      if (!onPick || (!by && e.key !== "Enter")) return;
      e.preventDefault();
      if (by) { view.current.lat = Math.max(-75, Math.min(75, view.current.lat + by[0] / zoom)); view.current.lon += by[1] / zoom; }
      else onPick({ lat: view.current.lat, lon: ((view.current.lon + 540) % 360 + 360) % 360 - 180 });
    };
    el.addEventListener("pointerup", tap);
    el.addEventListener("keydown", key);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    for (const end of ["pointerup", "pointercancel"]) el.addEventListener(end, lift);
    return () => { cancelAnimationFrame(frame); watchSize.disconnect(); watchView.disconnect(); };
  }, []);
  return <canvas ref={canvas} class={`earth ${extra}`} role="img" aria-label={label} tabIndex={onPick ? 0 : undefined} />;
}

/** Sky Race: a road with hills and bends, drawn on a canvas. Every phone drives its own car and tells the others where it is. */
import { useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { along, BOOST, botAt, LENGTH, random, road, TOP, type Race } from "../../shared/games/race.ts";
import { hourIn, sky } from "../lib.ts";
import { me } from "../store.ts";
import { Icon } from "../ui.tsx";
import { COLOURS, first, motor, Players, sound, type Table } from "./table.tsx";

/** Metres. The camera follows 7 metres behind the car, and the road is cut into pieces of 6 metres. */
const CAMERA = 7, PIECE = 6, PIECES = 44, HALF = 4.6, LANE = 2.9;
/** Seconds that a full nitro lasts. */
const FULL = 3.6;
interface Other { d: number; x: number; v: number; at: number }
interface Spot { x: number; y: number; s: number }
/** The time of a car that has arrived. The server knows the times of computer cars before, but nobody should see them early. */
const home = (time: number | null, clock: number) => time !== null && time <= clock ? time : null;
const place = (n: number) => ["1st", "2nd", "3rd", "4th"][n - 1];
const LOOK = {
  city: { name: "City", ground: ["#5d9a63", "#66a56c"], dark: ["#18244a", "#1b2850"], hill: ["#7f9cc4", "#121b3f"], edge: "#d93f5f" },
  desert: { name: "Desert", ground: ["#dca864", "#e3b270"], dark: ["#3b3048", "#40354e"], hill: ["#c9875a", "#2b2340"], edge: "#c4572e" },
  snow: { name: "Snow", ground: ["#e4ecf6", "#eef4fb"], dark: ["#34436f", "#3a4a78"], hill: ["#a9bedb", "#1c2850"], edge: "#2f7de1" },
  coast: { name: "Coast", ground: ["#e7d49b", "#eddca8"], dark: ["#343a5c", "#3a4064"], hill: ["#4f9fb5", "#14234c"], edge: "#0f94a8" },
};

export function RaceRoad({ table }: { table: Table }) {
  const s = table.state as Race, canvas = useRef<HTMLCanvasElement>(null), car = useRef({ d: 0, x: 0, lane: 0, v: 0, hit: 0, boost: 0, nitro: 0.25, burn: 0, done: 0 }), others = useRef(new Map<number, Other>());
  const rank = useSignal(1), speed = useSignal(0), count = useSignal(4), fuel = useSignal(0.25), dots = useSignal<(number | null)[]>([]), call = useSignal(""), record = useSignal(false), latest = useRef(table);
  latest.current = table;
  const look = LOOK[road(s.seed).land], timer = useRef<ReturnType<typeof setTimeout>>(undefined), early = useRef(-Infinity);
  const shout = (text: string) => { call.value = text; clearTimeout(timer.current); timer.current = setTimeout(() => { call.value = ""; }, 1100); };
  const steer = (by: number) => { const c = car.current; if (!c.done && latest.current.me >= 0) c.lane = Math.max(-1, Math.min(1, c.lane + by)); };
  const burn = () => {
    const c = car.current, clock = latest.current.now() - s.startAt;
    if (c.done || latest.current.me < 0) return;
    if (clock < 0) { early.current = clock; return; }
    if (clock < 350 && c.v < 30) { c.v = 44; sound("boost"); return shout("Perfect start"); }
    if (c.nitro >= 0.2 && c.burn <= 0) { c.burn = c.nitro * FULL; c.nitro = 0; sound("boost"); }
  };

  useEffect(() => table.onLive((from, { car: c }) => {
    const seat = latest.current.seats.findIndex(p => p.id === from);
    if (seat >= 0 && Array.isArray(c) && c.length === 3 && c.every(Number.isFinite)) others.current.set(seat, { d: c[0], x: c[1], v: c[2], at: performance.now() });
  }), []);

  useEffect(() => {
    const el = canvas.current!, paint = el.getContext("2d")!, { things, bends, hills, land } = road(s.seed), mine = latest.current.me, passed = new Set<number>(), still = matchMedia("(prefers-reduced-motion: reduce)").matches, engine = motor();
    const light = sky(hourIn(me.value?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone)), night = light.stars || !light.day, ground = night ? look.dark : look.ground, tar = night ? ["#262d4c", "#2b3252"] : ["#545b73", "#5b627b"];
    const r = random(s.seed + 5), stars = Array.from({ length: 70 }, () => [r(), r(), r()]);
    // What stands beside the road, the same for everybody.
    const beside = Array.from({ length: Math.ceil(LENGTH / 17) + 14 }, (_, i) => ({ at: 12 + i * 17, side: i % 2 ? 1 : -1, off: HALF + 2.4 + r() * 9, size: 0.75 + r() * 0.7, kind: r() }));
    const bits: { x: number; y: number; vx: number; vy: number; life: number; colour: string; size: number }[] = [];
    let width = 0, height = 0, frame = 0, last = performance.now(), sent = 0, shown = 0, beep = 5, shake = 0, tail = 0;
    const size = new ResizeObserver(() => {
      const scale = Math.min(2, devicePixelRatio);
      width = el.clientWidth; height = el.clientHeight;
      el.width = width * scale; el.height = height * scale;
      paint.setTransform(scale, 0, 0, scale, 0, 0);
    });
    size.observe(el);
    const whereIs = (seat: number, clock: number): { d: number; x: number } | null => {
      if (latest.current.seats[seat].kind === "bot") { const b = botAt(s.seed, seat, clock), c = car.current, closeBy = 1 - Math.abs(b.d - c.d) / 7, off = b.lane - c.x; return { d: Math.min(LENGTH + 12, b.d), x: b.lane + (mine >= 0 && closeBy > 0 && Math.abs(off) < 0.7 ? Math.sign(off || 1) * (0.7 - Math.abs(off)) * Math.min(1, closeBy * 2) : 0) }; } // makes room for this car
      const o = others.current.get(seat);
      return o ? { d: o.d + o.v * Math.min(1.2, (performance.now() - o.at) / 1000), x: o.x } : latest.current.seats[seat].kind === "left" ? null : { d: 0, x: 0 };
    };
    const poly = (colour: string, ...p: number[]) => { paint.fillStyle = colour; paint.beginPath(); paint.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) paint.lineTo(p[i], p[i + 1]); paint.fill(); };
    const box = (colour: string, x: number, y: number, w: number, h: number, round: number) => { paint.fillStyle = colour; paint.beginPath(); paint.roundRect(x, y, w, h, round); paint.fill(); };
    const throwBits = (n: number, x: number, y: number, colours: string[], power: number) => { if (!still) for (let i = 0; i < n; i++) bits.push({ x, y, vx: (Math.random() - 0.5) * power, vy: -Math.random() * power, life: 0.4 + Math.random() * 0.5, colour: colours[i % colours.length], size: 2 + Math.random() * 4 }); };

    function drive(step: number, clock: number, cars: ({ d: number; x: number } | null)[]) {
      const c = car.current, fast = c.burn > 0 ? BOOST : c.boost > 0 ? 84 : TOP;
      // Close behind another car the air is calmer, which fills the nitro.
      const calm = cars.some((o, i) => o && i !== mine && o.d - c.d > 3 && o.d - c.d < 24 && Math.abs(o.x - c.x) < 0.5), before = tail;
      tail = calm ? tail + step : 0;
      if (tail > 0.8 && before <= 0.8) shout("Slipstream");
      c.nitro = Math.min(1, c.nitro + (tail > 0.8 ? 0.16 : 0.018) * step);
      c.v = Math.min(BOOST, c.v + (fast + (tail > 0.8 ? 4 : 0) - c.v) * step * (c.v > fast ? 0.9 : c.burn > 0 ? 1.6 : 0.62));
      c.burn -= step; c.boost -= step; c.hit -= step;
      const from = c.d, down = height * 0.78;
      c.d += c.v * step;
      c.x += Math.max(-step * 5.5, Math.min(step * 5.5, c.lane - c.x));
      things.forEach((t, i) => {
        if (passed.has(i) || t.at < from - 1 || t.at > c.d + 1.6) return;
        const side = Math.abs(t.lane - c.x), solid = t.kind === "rock" || t.kind === "cone";
        if (side > (solid ? 0.55 : 0.7)) {
          if (solid && side < 0.82 && c.hit <= 0) { passed.add(i); c.nitro = Math.min(1, c.nitro + 0.12); shout("Close one!"); sound("coin"); }
          return;
        }
        passed.add(i);
        if (t.kind === "boost") { c.boost = 1.5; c.v = Math.max(c.v, 76); sound("boost"); }
        else if (t.kind === "can") { c.nitro = Math.min(1, c.nitro + 0.09); sound("coin"); throwBits(5, width / 2, down, ["#5fe0ff", "#fff"], 160); }
        else if (c.hit <= 0) {
          c.v *= t.kind === "rock" ? 0.3 : 0.55;
          c.boost = c.burn = 0; c.hit = 0.8; shake = still ? 0 : 1;
          sound("crash"); navigator.vibrate?.(90);
          throwBits(22, width / 2, down, t.kind === "rock" ? ["#b4b9ca", "#8e94a8", "#ffd257"] : ["#ff7a2e", "#fff", "#ffd257"], 420);
        }
      });
      if (c.d < LENGTH) return;
      c.done = clock - (c.d - LENGTH) / Math.max(1, c.v) * 1000; // the exact moment lies between two pictures
      latest.current.live({ car: [LENGTH + 4, c.x, 0] });
      latest.current.move({ time: c.done });
      const old = Number(localStorage.getItem("race-best")) || Infinity;
      if (c.done < old) { localStorage.setItem("race-best", String(Math.round(c.done))); record.value = old < Infinity; }
      sound("win");
    }

    function vehicle(p: Spot, colour: string, lean: number, name: string, flames: boolean) {
      const k = p.s;
      paint.save();
      paint.translate(p.x, p.y);
      paint.fillStyle = "rgb(8 12 36 / .38)"; paint.beginPath(); paint.ellipse(0, 0, k * 1.2, k * 0.24, 0, 0, 7); paint.fill();
      paint.rotate(lean);
      if (flames) for (const x of [-0.5, 0.5]) { poly("#5fa8ff", k * (x - 0.2), -k * 0.3, k * x, k * (0.9 + Math.random() * 0.45), k * (x + 0.2), -k * 0.3); poly("#fff", k * (x - 0.1), -k * 0.3, k * x, k * (0.5 + Math.random() * 0.3), k * (x + 0.1), -k * 0.3); }
      for (const x of [-1, 0.58]) box("#12182f", k * x, -k * 0.48, k * 0.42, k * 0.48, k * 0.08);
      box(colour, -k * 1.04, -k * 0.98, k * 2.08, k * 0.74, k * 0.22);
      box("rgb(0 0 20 / .22)", -k * 1.04, -k * 0.52, k * 2.08, k * 0.28, k * 0.14);
      poly(colour, -k * 0.8, -k * 0.94, -k * 0.56, -k * 1.54, k * 0.56, -k * 1.54, k * 0.8, -k * 0.94);
      poly("#16204a", -k * 0.64, -k * 0.97, -k * 0.47, -k * 1.42, k * 0.47, -k * 1.42, k * 0.64, -k * 0.97);
      poly("rgb(255 255 255 / .22)", -k * 0.5, -k * 1.02, -k * 0.38, -k * 1.4, -k * 0.1, -k * 1.4, -k * 0.24, -k * 1.02);
      for (const x of [-0.8, 0.7]) box("rgb(0 0 20 / .35)", k * x, -k * 1.1, k * 0.1, k * 0.14, 0);
      box(colour, -k * 0.98, -k * 1.2, k * 1.96, k * 0.12, 0); // the wing
      for (const x of [-0.94, 0.58]) box(night ? "#ff3d3d" : "#ff5a5a", k * x, -k * 0.84, k * 0.36, k * 0.2, k * 0.06);
      box("#fff", -k * 0.3, -k * 0.7, k * 0.6, k * 0.2, 0);
      paint.restore();
      if (!name || k <= 4) return;
      paint.font = `600 ${Math.max(12, Math.min(17, k * 0.7))}px Gabarito, sans-serif`;
      paint.textAlign = "center"; paint.fillStyle = "#fff"; paint.shadowColor = "#0b1437"; paint.shadowBlur = 5;
      paint.fillText(name, p.x, p.y - k * 1.85);
      paint.shadowBlur = 0;
    }
    function scenery(o: typeof beside[number], { x, y, s: k0 }: Spot, sea: boolean) {
      const k = k0 * o.size, post = night ? "#3a4674" : "#4b5570";
      if (o.kind < 0.16 && land !== "snow") { // a lamp
        const lx = x - o.side * k * 1.2;
        poly(post, x - k * 0.08, y, x + k * 0.08, y, x + k * 0.06, y - k * 5, x - k * 0.06, y - k * 5);
        poly(post, x, y - k * 5, x, y - k * 4.85, lx, y - k * 4.95, lx, y - k * 5.1);
        for (const [size, colour] of [[night ? 1.1 : 0, "rgb(255 220 140 / .22)"], [0.18, night ? "#ffe9b0" : "#f5f7ff"]] as [number, string][]) { paint.fillStyle = colour; paint.beginPath(); paint.arc(lx, y - k * 4.9, k * size, 0, 7); paint.fill(); }
      } else if (o.kind < 0.24) { // a sign for the next bend
        const way = along(bends, o.at + 60) > 0 ? 1 : -1;
        box("#7b8397", x - k * 0.07, y - k * 2, k * 0.14, k * 2, 0);
        box("#ffc23d", x - k * 0.9, y - k * 3, k * 1.8, k * 1.1, k * 0.1);
        for (const q of [-0.5, 0.05]) poly("#16204a", x + way * k * q, y - k * 2.85, x + way * k * (q + 0.45), y - k * 2.45, x + way * k * q, y - k * 2.05, x + way * k * (q + 0.2), y - k * 2.45);
      } else if (land === "city") {
        const h = k * (5 + o.kind * 14), w = k * (2.6 + (o.kind * 10 % 1) * 2), middle = x + o.side * w;
        box(night ? ["#1a2552", "#212d60"][Math.floor(o.kind * 20) % 2] : ["#c96f5d", "#8aa0c4", "#d9b26a", "#7d8fb5"][Math.floor(o.kind * 40) % 4], middle - w, y - h, w * 2, h, 0);
        if (k <= 5) return;
        paint.fillStyle = night ? "#ffd98a" : "rgb(255 255 255 / .5)";
        for (let a = 0; a < Math.min(9, Math.floor(h / (k * 1.5))); a++) for (let b = 0; b < 4; b++) if (!night || (a * 7 + b * 5 + Math.floor(o.kind * 97)) % 3) paint.fillRect(middle - w * 0.78 + b * w * 0.43, y - h + k * 0.6 + a * k * 1.5, w * 0.26, k * 0.8);
      } else if (land === "desert" && o.kind < 0.65) { // a cactus
        paint.strokeStyle = night ? "#2d5a4e" : "#3f8f5c"; paint.lineCap = "round"; paint.lineWidth = k * 0.5;
        paint.beginPath(); paint.moveTo(x, y); paint.lineTo(x, y - k * 3);
        paint.moveTo(x, y - k * 1.2); paint.lineTo(x - k * 0.9, y - k * 1.2); paint.lineTo(x - k * 0.9, y - k * 2.1);
        paint.moveTo(x, y - k * 1.6); paint.lineTo(x + k * 0.8, y - k * 1.6); paint.lineTo(x + k * 0.8, y - k * 2.6); paint.stroke();
      } else if (land === "desert") poly(night ? "#5a3d4c" : "#b9693f", x - k * 2, y, x - k * 1.5, y - k * 1.7, x - k * 0.2, y - k * 2.5, x + k * 1.2, y - k * 1.5, x + k * 1.9, y);
      else if (land === "snow" || (!sea && o.kind < 0.4)) { // a fir
        box("#5a4232", x - k * 0.16, y - k, k * 0.32, k, 0);
        for (const [low, w] of [[0.6, 1.5], [1.6, 1.15], [2.6, 0.8]]) {
          poly(night ? "#1d4a52" : "#2c7a5c", x - k * w, y - k * low, x + k * w, y - k * low, x, y - k * (low + 1.7));
          if (land === "snow") poly(night ? "#8fa4cf" : "#fff", x - k * w * 0.42, y - k * (low + 0.98), x + k * w * 0.42, y - k * (low + 0.98), x, y - k * (low + 1.7));
        }
      } else { // a palm
        const tx = x + k * 0.2, ty = y - k * 4;
        paint.strokeStyle = night ? "#4d3f3a" : "#8a6242"; paint.lineWidth = k * 0.26; paint.beginPath(); paint.moveTo(x, y); paint.quadraticCurveTo(x + k * 0.5, y - k * 2, tx, ty); paint.stroke();
        paint.strokeStyle = night ? "#1f5a52" : "#2f9460"; paint.lineWidth = k * 0.34; paint.beginPath();
        for (const a of [-2.9, -2.3, -1.2, -0.5, 0.1]) { paint.moveTo(tx, ty); paint.quadraticCurveTo(tx + Math.cos(a) * k, ty + Math.sin(a) * k - k * 0.3, tx + Math.cos(a) * k * 1.9, ty + Math.sin(a) * k * 1.1 + k * 0.5); }
        paint.stroke();
      }
    }

    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      const step = Math.min(0.05, (time - last) / 1000), c = car.current, clock = latest.current.now() - s.startAt;
      last = time;
      if (!width) return;
      const wait = Math.ceil(-clock / 1000);
      if (wait !== beep && wait <= 3 && wait >= 0) {
        beep = wait;
        sound(wait ? "count" : "go");
        if (!wait && early.current > -350 && mine >= 0) { c.v = 44; shout("Perfect start"); }
      }
      count.value = Math.max(0, wait);
      const cars = latest.current.seats.map((_, i) => i === mine ? { d: c.d, x: c.x } : whereIs(i, clock));
      if (clock > 0 && mine >= 0 && !c.done) drive(step, clock, cars); else if (c.done) { c.v *= 1 - step * 1.4; c.d += c.v * step; }
      if (mine >= 0) engine.set(clock > 0 ? c.v / TOP : 0.12 + Math.abs(Math.sin(time / 300)) * 0.1, c.burn > 0 ? 1 : clock > 0 && !c.done ? 0.4 : 0);
      if (mine >= 0 && time - sent > 220 && !c.done) { sent = time; latest.current.live({ car: [Math.round(c.d * 10) / 10, Math.round(c.x * 100) / 100, Math.round(c.v)] }); }
      // Someone who only watches sits behind the leader.
      const self = mine >= 0 ? c : { d: Math.max(0, ...cars.map(o => o?.d ?? 0)) - 9, x: 0 };
      if (time - shown > 90) {
        shown = time;
        rank.value = 1 + cars.filter((o, i) => { const t = home(latest.current.state.times[i], clock); return i !== mine && (t !== null ? t < (c.done || Infinity) : !c.done && !!o && o.d > c.d); }).length;
        speed.value = Math.round(c.v * 3.2);
        fuel.value = c.burn > 0 ? c.burn / FULL : c.nitro;
        dots.value = cars.map(o => o && Math.min(1, Math.max(0, o.d) / LENGTH));
      }

      // ----- The shape of the road, from near to far, and how much of each piece the hills before it hide -----
      shake = Math.max(0, shake - step * 2.4);
      const tallOne = height > width, horizon = height * (tallOne ? 0.34 : 0.4), floor = height - horizon, wide = Math.min(width, height * 1.15) / 2, focal = wide * 1.83 * (c.burn > 0 && !still ? 0.92 : 1), eye = Math.max(3, Math.min(8.4, floor * (tallOne ? 0.74 : 0.8) * CAMERA / focal));
      const cx = width / 2 + (Math.random() - 0.5) * shake * 14, start = self.d - CAMERA, base = along(hills, start) * 0.5 + along(hills, self.d + 20) * 0.5 + eye, turn = along(bends, self.d + 40);
      const begin = Math.floor(start / PIECE), end = start + (PIECES - 1) * PIECE, edges: (Spot & { top: number })[] = [], deep = (d: number) => Math.max(1.1, d - start);
      let shift = 0, slope = 0, top = height + 60;
      for (let i = 0; i <= PIECES; i++) {
        const d = (begin + i) * PIECE, k = focal / deep(d);
        if (i > 1) { slope += along(bends, d) * 0.072; shift += slope; }
        const y = horizon + (base - along(hills, d)) * k;
        edges.push({ x: cx + (shift - self.x * LANE * 0.85) * k, y, s: k, top });
        top = Math.min(top, y);
      }
      const at = (d: number, x: number): (Spot & { top: number }) | null => {
        const n = Math.floor(d / PIECE), a = edges[n - begin], b = edges[n - begin + 1];
        if (!a || !b) return null;
        const t = d / PIECE - n, k = focal / deep(d), middle = (a.x - cx) * deep(n * PIECE) * (1 - t) + (b.x - cx) * deep((n + 1) * PIECE) * t;
        return { x: cx + middle / deep(d) + x * LANE * k, y: horizon + (base - along(hills, d)) * k, s: k, top: a.top };
      };

      // ----- Sky and land -----
      const air = paint.createLinearGradient(0, 0, 0, horizon * 1.15);
      air.addColorStop(0, light.top);
      air.addColorStop(1, light.low);
      paint.fillStyle = air;
      paint.fillRect(0, 0, width, height);
      if (light.stars) { paint.fillStyle = "#fff"; for (const [x, y, b] of stars) { paint.globalAlpha = 0.3 + b * 0.6; paint.fillRect(x * width, y * horizon, 1.6, 1.6); } paint.globalAlpha = 1; }
      paint.fillStyle = light.day ? "#ffdf8e" : "#eef2ff";
      paint.beginPath(); paint.arc(width * (0.2 + light.across * 0.6) - turn * 20, horizon * (0.85 - light.height * 0.6), Math.min(34, width * 0.045), 0, 7); paint.fill();
      const drift = self.d * 0.02 + turn * 40;
      paint.fillStyle = night ? "rgb(160 175 225 / .16)" : "rgb(255 255 255 / .6)";
      for (const [x, y, size] of stars.slice(0, 6)) { const far = ((x * 1.4 - drift * 0.0012) % 1.4 + 1.4) % 1.4 - 0.2, w = (30 + size * 40) * Math.min(1.6, width / 500); paint.beginPath(); for (const [a, b, r2] of [[-0.6, 0.08, 0.34], [-0.15, -0.1, 0.46], [0.35, 0, 0.4], [0.75, 0.1, 0.26]]) { paint.moveTo(far * width + a * w + r2 * w, horizon * (0.15 + y * 0.5) + b * w); paint.ellipse(far * width + a * w, horizon * (0.15 + y * 0.5) + b * w, r2 * w, r2 * w * 0.62, 0, 0, 7); } paint.fill(); }
      for (const [far, tall, colour] of [[0.5, 1, look.hill[night ? 1 : 0]], [1.4, 0.55, ground[0]]] as [number, number, string][]) {
        paint.globalAlpha = far < 1 ? 0.75 : 1;
        paint.fillStyle = colour;
        paint.beginPath(); paint.moveTo(0, height);
        for (let x = 0; x <= width + 24; x += 24) { const q = x + drift * 8 * far; paint.lineTo(x, horizon + 8 - (Math.abs(Math.sin(q * 0.009) * 34 + Math.sin(q * 0.023) * 16) + 6) * tall * (land === "desert" ? 0.6 : 1)); }
        paint.lineTo(width + 24, height); paint.fill();
      }
      paint.globalAlpha = 1;

      for (let i = PIECES - 1; i >= 0; i--) {
        const a = edges[i], b = edges[i + 1], d = (begin + i) * PIECE, even = Math.floor((begin + i) / 2) % 2 === 0;
        if (b.y >= a.y || b.y >= a.top) continue; // behind a hill
        const bottom = Math.min(a.y, height + 60), strip = (left: number, right: number, colour: string) => poly(colour, a.x + left * a.s, bottom, a.x + right * a.s, bottom, b.x + right * b.s, b.y - 0.6, b.x + left * b.s, b.y - 0.6);
        paint.fillStyle = ground[even ? 0 : 1];
        paint.fillRect(0, b.y, width, a.y - b.y + 1);
        const shore = Math.min(a.x - 14 * a.s, b.x - 14 * b.s);
        if (land === "coast" && shore > 0) { paint.fillStyle = night ? "#16306b" : even ? "#3aa3c4" : "#42abcb"; paint.fillRect(0, b.y, shore, a.y - b.y + 1); }
        strip(-HALF - 0.5, HALF + 0.5, even ? "#eef2fb" : look.edge);
        strip(-HALF, HALF, tar[even ? 0 : 1]);
        if (even) for (const x of [-0.5, 0.5]) strip(x * LANE - 0.07, x * LANE + 0.07, "#dfe5f7");
        if ((d <= LENGTH && d + PIECE > LENGTH) || d === PIECE) for (let k = 0; k < 10; k++) strip(-HALF + k * HALF / 5, -HALF + (k + 1) * HALF / 5, k % 2 ? "#fff" : "#16204a");
      }

      // ----- Everything that stands on it, from far to near -----
      const items: { d: number; draw(): void }[] = [];
      const put = (d: number, x: number, paintIt: (p: Spot) => void) => {
        if (d <= start + 1.6 || d >= end) return;
        items.push({ d, draw() {
          const p = at(d, x);
          if (!p) return;
          paint.save();
          if (p.y > p.top) { paint.beginPath(); paint.rect(0, 0, width, p.top); paint.clip(); } // the hill before it hides the lower part
          paint.globalAlpha = Math.min(1, (end - d) / 40);
          paintIt(p);
          paint.restore();
        } });
      };
      for (const o of beside) { const sea = land === "coast" && o.side < 0; put(o.at, o.side * (sea ? HALF + 2 : o.off) / LANE, p => scenery(o, p, sea)); }
      // Gates over the road at every quarter, and the finish.
      for (let q = 1; q <= 4; q++) put(LENGTH * q / 4, 0, ({ x, y, s: k }) => {
        const w = (HALF + 0.9) * k, left = LENGTH * (4 - q) / 4;
        for (const side of [-1, 1]) box("#e9eefb", x + side * w - k * 0.2, y - k * 5, k * 0.4, k * 5, 0);
        box(q === 4 ? "#ffc23d" : "#2f7de1", x - w - k * 0.2, y - k * 6.1, w * 2 + k * 0.4, k * 1.3, k * 0.15);
        if (k > 8) { paint.fillStyle = q === 4 ? "#16204a" : "#fff"; paint.font = `700 ${k * 0.95}px Gabarito, sans-serif`; paint.textAlign = "center"; paint.fillText(q === 4 ? "Finish" : `${left < 1000 ? `${left} m` : `${(left / 1000).toFixed(1)} km`} to go`, x, y - k * 5.15); }
      });
      things.forEach((t, i) => {
        if (t.kind === "can" && passed.has(i)) return;
        put(t.at, t.lane, ({ x, y, s: k }) => {
          if (t.kind === "boost") {
            paint.fillStyle = Math.floor(time / 120) % 2 ? "#ffd257" : "#fff0b8";
            for (const o of [0, 1.5, 3]) { const a = at(t.at + o, t.lane - 0.34), b = at(t.at + o, t.lane + 0.34), m = at(t.at + o + 1.7, t.lane), n = at(t.at + o + 0.8, t.lane); if (a && b && m && n) { paint.beginPath(); paint.moveTo(a.x, a.y); paint.lineTo(m.x, m.y); paint.lineTo(b.x, b.y); paint.lineTo(n.x, n.y); paint.fill(); } }
            return;
          }
          paint.fillStyle = "rgb(8 12 36 / .28)"; paint.beginPath(); paint.ellipse(x, y, k * 0.8, k * 0.16, 0, 0, 7); paint.fill();
          if (t.kind === "can") {
            const up = y - k * (0.85 + Math.sin(time / 190 + t.at) * 0.12), w = k * Math.abs(Math.cos(time / 300 + t.at));
            paint.fillStyle = "#5fe0ff"; paint.beginPath(); paint.ellipse(x, up, k * 0.12 + w * 0.34, k * 0.46, 0, 0, 7); paint.fill();
            poly("#fff", x + w * 0.1, up - k * 0.32, x - w * 0.2, up + k * 0.08, x, up + k * 0.06, x - w * 0.08, up + k * 0.34, x + w * 0.2, up - k * 0.06, x, up - k * 0.04);
          } else if (t.kind === "cone") { poly("#ff7a2e", x - k * 0.55, y, x, y - k * 1.5, x + k * 0.55, y); poly("#fff", x - k * 0.36, y - k * 0.52, x - k * 0.24, y - k * 0.84, x + k * 0.24, y - k * 0.84, x + k * 0.36, y - k * 0.52); }
          else { poly("#868ca1", x - k * 0.95, y, x - k * 0.7, y - k * 0.9, x + k * 0.1, y - k * 1.25, x + k * 0.85, y - k * 0.7, x + k, y); poly("#b4b9ca", x - k * 0.7, y - k * 0.9, x + k * 0.1, y - k * 1.25, x + k * 0.2, y - k * 0.6); }
        });
      });
      cars.forEach((o, i) => { if (o && i !== mine) put(o.d, o.x, p => vehicle(p, COLOURS[i], 0, first(latest.current.seats[i].name), false)); });
      if (mine >= 0) items.push({ d: self.d + 0.4, draw() {
        const p = at(self.d + 0.4, c.x);
        if (p && !(c.hit > 0 && Math.floor(time / 70) % 2)) vehicle({ ...p, y: p.y + (still ? 0 : Math.sin(time / 34) * c.v * 0.006) }, COLOURS[mine], (c.lane - c.x) * 0.09, "", c.burn > 0 || c.boost > 0);
      } });
      for (const item of items.sort((a, b) => b.d - a.d)) item.draw();

      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        b.life -= step;
        if (b.life <= 0) { bits.splice(i, 1); continue; }
        b.x += b.vx * step; b.y += b.vy * step; b.vy += 900 * step;
        paint.globalAlpha = Math.min(1, b.life * 3); paint.fillStyle = b.colour; paint.fillRect(b.x, b.y, b.size, b.size);
      }
      paint.globalAlpha = 1;
      if ((c.burn > 0 || c.boost > 0) && !still) {
        paint.strokeStyle = "rgb(255 255 255 / .32)"; paint.lineWidth = 2; paint.beginPath();
        for (let i = 0; i < 16; i++) { const a = Math.random() * 6.3, q = 0.38 + Math.random() * 0.3; paint.moveTo(cx + Math.cos(a) * width * q, horizon + Math.sin(a) * height * q); paint.lineTo(cx + Math.cos(a) * width * (q + 0.13), horizon + Math.sin(a) * height * (q + 0.13)); }
        paint.stroke();
      }
    };
    frame = requestAnimationFrame(draw);

    let x0 = 0, y0 = 0, swiped = false;
    const down = (e: PointerEvent) => { x0 = e.clientX; y0 = e.clientY; swiped = false; };
    const move = (e: PointerEvent) => { if (!swiped && e.buttons && Math.abs(e.clientX - x0) > 34 && Math.abs(e.clientX - x0) > Math.abs(e.clientY - y0)) { swiped = true; steer(Math.sign(e.clientX - x0)); } };
    const up = (e: PointerEvent) => { if (swiped) return; if (y0 - e.clientY > 60) burn(); else if (Math.hypot(e.clientX - x0, e.clientY - y0) < 14) steer(e.clientX < el.getBoundingClientRect().left + el.clientWidth / 2 ? -1 : 1); };
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest("input, textarea")) return;
      const by = ({ ArrowLeft: -1, a: -1, ArrowRight: 1, d: 1 } as Record<string, number>)[e.key];
      if (by) { e.preventDefault(); if (!e.repeat) steer(by); } else if (e.key === " " || e.key === "ArrowUp") { e.preventDefault(); if (!e.repeat) burn(); }
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    addEventListener("keydown", key);
    return () => { cancelAnimationFrame(frame); size.disconnect(); removeEventListener("keydown", key); engine.stop(); clearTimeout(timer.current); };
  }, [s.seed]);

  const finished = s.times[table.me] ?? null, best = Number(localStorage.getItem("race-best")) || 0;
  /** Reacts when the finger touches, not when it leaves. A keyboard or a screen reader only sends a click. */
  const press = (act: () => void) => ({ onPointerDown: (e: PointerEvent) => { e.preventDefault(); act(); }, onClick: (e: MouseEvent) => { if (e.detail === 0) act(); } });
  return (
    <div class="race">
      <Players table={table} points={s.times.map((t, i) => home(t, i === table.me ? Infinity : table.now() - s.startAt)).map(t => t === null ? "" : `${(t / 1000).toFixed(1)} s`)} />
      <div class="track">
        <canvas ref={canvas} aria-label="The race track. Tap left or right, or use the arrow keys. Swipe up or press the space bar for nitro." />
        {count.value > 0 && <div class="race-ready"><p class="race-count" key={count.value}>{count.value > 3 ? look.name : count.value}</p><p>{count.value > 3 ? best ? `Your best time: ${(best / 1000).toFixed(2)} s` : "Catch the blue cans to fill your nitro" : "Tap Nitro exactly at the start"}</p></div>}
        {call.value && <p class="race-shout" key={call.value}>{call.value}</p>}
        {table.me >= 0 && <div class="race-info"><strong>{place(rank.value)}</strong><span>{speed.value} km/h</span></div>}
        <div class="race-way">{dots.value.map((part, i) => part !== null && <i key={i} class={i === table.me ? "me" : ""} style={{ left: `${part * 100}%`, background: COLOURS[i] }} />)}</div>
        {finished !== null && !s.over && <p class="race-done">{(finished / 1000).toFixed(2)} seconds{record.value ? ", a new record for you" : ""}. Waiting for the others</p>}
        {table.me >= 0 && finished === null && <><button type="button" class="steer left" aria-label="Left" {...press(() => steer(-1))}><Icon name="back" size={30} /></button><button type="button" class="steer right" aria-label="Right" {...press(() => steer(1))}><Icon name="back" size={30} /></button>
          <button type="button" class={`nitro ${fuel.value >= 0.2 ? "full" : ""}`} style={{ "--fuel": fuel.value }} {...press(burn)}>Nitro</button></>}
      </div>
    </div>
  );
}

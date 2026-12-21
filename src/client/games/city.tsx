/** Open City: the camera, the buttons, the small map, and what friends see of each other. The town itself is in shared/games/city.ts. */
import { useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { CARS, crossing, Drive, HALF, PITCH, ROADS, SIZE, STAR, type City, type Control } from "../../shared/games/city.ts";
import { hourIn, sky } from "../lib.ts";
import { me } from "../store.ts";
import { Icon } from "../ui.tsx";
import { looks, weathers } from "../weather.ts";
import { colour, makeScene, type Air, type Thing } from "./scene.ts";
import { COLOURS, first, motor, Players, sound, type Table } from "./table.tsx";

/** A friend, as their phone last told it. Between two messages this phone moves them on by itself. */
interface Friend { x: number; y: number; z: number; h: number; v: number; kind: number; car: number; ride: number; at: number; sx: number; sz: number; sh: number; sy: number; walked: number }
const JOB = { ride: { name: "Taxi ride", colour: "#ffc23d", start: "Your guest is in. Follow the arrow", next: "", late: "Too late. Your guest took a bus" }, parcel: { name: "Parcels", colour: "#4d94f5", start: "Three parcels. Stop in the blue light", next: "Delivered. On to the next one", late: "Too late. The shop has closed" }, race: { name: "Time trial", colour: "#f0526f", start: "Drive through the six lights", next: "", late: "Out of time. Try again" } };
const PAINT = ["#f2ab13", "#2f7de1", "#1c9a63", "#d93f5f", "#eef2fb", "#8250b4", "#e2702a", "#31405f"].map(colour), SHIRTS = ["#d93f5f", "#2f7de1", "#f2ab13", "#1c9a63", "#8250b4", "#e9eefb", "#e2702a", "#0f94a8"].map(colour), TAXI = colour("#ffc23d"), POLICE = colour("#f4f7ff");
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

/** The sky of the player's own city, now. */
function airNow(): Air & { rain: number; flakes: number } {
  const user = me.value, light = sky(hourIn(user?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone)), now = user ? weathers.value[user.id] : undefined, code = now?.code ?? 0, kind = now ? looks(now).effect : "";
  const snow = kind === "snowy", rain = kind === "rainy", misty = kind === "foggy" || (now?.sight ?? 99) < 3, cloud = !now ? 0.2 : rain || snow ? 0.95 : misty || code === 3 ? 0.8 : [0.08, 0.25, 0.45][code] ?? 0.4;
  return { top: light.top, low: light.low, night: light.stars ? 1 : light.day ? Math.max(0, 0.5 - light.height * 4) : 0.7, across: light.across, height: light.height, cloud, fog: misty ? 0.0095 : rain || snow ? 0.0048 : 0.0024, wet: rain ? 1 : 0, snow: snow ? 1 : 0, rain: rain ? 1 : 0, flakes: snow ? 1 : 0 };
}

export function CityBoard({ table }: { table: Table }) {
  const s = table.state as City, latest = useRef(table), box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), map = useRef<HTMLCanvasElement>(null), drops = useRef<HTMLCanvasElement>(null), tags = useRef<HTMLDivElement>(null), arrow = useRef<HTMLElement>(null), knob = useRef<HTMLElement>(null);
  latest.current = table;
  const game = useRef<Drive | null>(null), hands = useRef({ steer: 0, gas: 0, brake: 0, hand: false, x: 0, y: 0, keys: new Set<string>() }), act = useRef<(what: "door" | "horn" | "quit") => void>(() => {});
  const hud = useSignal({ car: -1, speed: 0, heat: 0, caught: 0, coins: 0, left: 0, door: "", job: null as null | { name: string; colour: string; left: number; far: number; step: string }, wait: 0 }), toast = useSignal<{ text: string; good: boolean; id: number } | null>(null), broken = useSignal(false), large = useSignal(false), help = useSignal(!localStorage.getItem("city-help"));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const tell = (text: string, good = true) => { toast.value = { text, good, id: Math.random() }; clearTimeout(timer.current); timer.current = setTimeout(() => { toast.value = null; }, 2600); };

  useEffect(() => {
    const seat = latest.current.me, d = new Drive(s.seed, Math.max(0, seat), s.coins[seat] ?? 0), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let scene: ReturnType<typeof makeScene> = null;
    try { scene = makeScene(canvas.current!, d.town); } catch (error) { console.error(error); }
    if (!scene) { broken.value = true; return; }
    game.current = d;
    const { town } = d, friends = new Map<number, Friend>(), engine = motor(), small = map.current!, plan = drawPlan(town), wetness = drops.current!;
    let frame = 0, last = performance.now(), sent = 0, shown = 0, saved = performance.now(), told = s.coins[seat] ?? 0, yaw = d.h, pitch = 0, free = 0, tall = 2.6, far = 6, riding = -1, shake = 0, starSent = -1, wasStar = s.star.n, air = airNow(), airAt = 0, gone = false, horn = 0;
    const steerSoft = { v: 0 };

    // ----- What friends send -----
    const stopLive = latest.current.onLive((from, data) => {
      const i = latest.current.seats.findIndex(p => p.id === from), c = data?.city;
      if (i < 0) return;
      if (Array.isArray(data?.park) && data.park.length === 4 && data.park.every(Number.isFinite)) d.moved(data.park[0], data.park[1], data.park[2], data.park[3]);
      if (data?.horn) sound("horn");
      if (!Array.isArray(c) || c.length !== 7 || !c.every(Number.isFinite)) return;
      const [x, y, z, h, v, car, ride] = c, old = friends.get(i);
      if (old && old.car >= 0 && old.car !== car) d.moved(old.car, old.x, old.z, old.h);
      if (car >= 0 && town.parked[car]) {
        // Both took the same car at the same moment: the one who sits further ahead keeps it.
        if (car === d.car && i < seat) { d.car = -1; d.v = d.side = 0; tell("Your friend was faster", false); }
        d.takenBy(car, i);
      }
      friends.set(i, { x, y, z, h, v, car, kind: car >= 0 ? d.parked[car]?.kind ?? 0 : -1, ride, at: performance.now(), sx: old?.sx ?? x, sz: old?.sz ?? z, sh: old?.sh ?? h, sy: old?.sy ?? y, walked: old?.walked ?? 0 });
    });
    const send = (data: object) => { if (seat >= 0) latest.current.live(data); };

    // ----- Getting in and out, also into the car of a friend -----
    const lift = () => { if (d.car >= 0 || riding >= 0) return -1; for (const [i, f] of friends) if (f.car >= 0 && f.v < 5 && Math.hypot(f.x - d.x, f.z - d.z) < 5) return i; return -1; };
    act.current = what => {
      if (seat < 0 || latest.current.now() < s.startAt) return;
      if (what === "horn") { if (performance.now() - horn > 700) { horn = performance.now(); sound("horn"); send({ horn: 1 }); } return; }
      if (what === "quit") { d.giveUp(); return tell("Job stopped", false); }
      if (riding >= 0) { riding = -1; d.x += Math.cos(d.h) * 2.2; d.z -= Math.sin(d.h) * 2.2; return; }
      if (d.car >= 0) { const i = d.car, p = d.exit(); if (p) send({ park: [i, p.x, p.z, p.h].map(n => Math.round(n * 100) / 100) }); else tell("Stop first, then get out", false); return; }
      const friend = lift(), i = d.nearCar();
      if (friend >= 0) { riding = friend; tell(`You ride with ${first(latest.current.seats[friend].name)}`); } else if (i >= 0) { d.enter(i); yaw = d.h; }
      if (help.peek()) { help.value = false; localStorage.setItem("city-help", "1"); }
    };

    // ----- One picture -----
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop);
      const raw = time - last, dt = Math.min(0.05, raw / 1000), t = latest.current, state = t.state as City, now = t.now(), at = now - s.startAt, run = at > 0 && !state.over && seat >= 0, k = hands.current, held = (...names: string[]) => names.some(n => k.keys.has(n)) ? 1 : 0;
      last = time;
      scene!.pace(raw);
      if (time - airAt > 20_000) { airAt = time; air = airNow(); }

      // Where friends are now.
      const list: Thing[] = [], near: { x: number; z: number }[] = [];
      for (const [i, f] of friends) {
        if (time - f.at > 9000 || t.seats[i]?.kind === "left") { if (f.car >= 0) d.moved(f.car, f.sx, f.sz, f.sh); friends.delete(i); if (riding === i) riding = -1; continue; }
        const ahead = Math.min(0.6, (time - f.at) / 1000), x = f.x + Math.sin(f.h) * f.v * ahead, z = f.z + Math.cos(f.h) * f.v * ahead, jump = Math.hypot(x - f.sx, z - f.sz) > 25, soft = jump ? 1 : 1 - Math.exp(-dt * 9), before = { x: f.sx, z: f.sz };
        f.sx += (x - f.sx) * soft; f.sz += (z - f.sz) * soft; f.sh += wrap(f.h - f.sh) * soft; f.sy += (f.y - f.sy) * soft;
        f.walked += Math.hypot(f.sx - before.x, f.sz - before.z);
        if (f.ride >= 0) continue;
        if (f.car >= 0) { if (i !== riding) near.push({ x: f.sx, z: f.sz }); list.push({ shape: `car${f.kind}` as "car0", x: f.sx, y: f.sy, z: f.sz, h: f.sh, tint: colour(COLOURS[i]) }); }
        else list.push({ shape: "person", x: f.sx, y: f.sy, z: f.sz, h: f.sh, tint: colour(COLOURS[i]), lean: f.walked * 2.4 + 0.001 });
      }

      // ----- My own hands -----
      const keySteer = held("arrowright", "d") - held("arrowleft", "a"), keyGas = held("arrowup", "w"), keyBack = held("arrowdown", "s");
      steerSoft.v += ((keySteer || k.steer) - steerSoft.v) * Math.min(1, dt * (keySteer ? 7 : 14));
      const walkX = keySteer || k.x, walkY = keyGas - keyBack || k.y, sin = Math.sin(yaw + free), cos = Math.cos(yaw + free);
      const control: Control = run && riding < 0 ? { steer: steerSoft.v, gas: Math.max(keyGas, k.gas), brake: Math.max(keyBack, k.brake), hand: k.hand || !!held(" "), walk: { x: sin * walkY - cos * walkX, z: cos * walkY + sin * walkX } } : { steer: 0, gas: 0, brake: at > 0 ? 1 : 0, hand: false, walk: { x: 0, z: 0 } };
      if (seat < 0 && riding < 0) riding = [...friends.keys()][0] ?? -1; // someone who only watches follows a player
      if (!state.over) d.step(dt, control, Math.max(0, at), near);
      const host = riding >= 0 ? friends.get(riding) : undefined;
      if (riding >= 0 && (!host || (host.car < 0 && seat >= 0))) riding = -1;
      if (host) { Object.assign(d, { x: host.sx, z: host.sz, y: host.sy, h: host.sh, v: 0 }); }

      // ----- News -----
      for (const n of d.heard()) {
        if (n.type === "coin") sound("coin");
        else if (n.type === "crash" || n.type === "knock") { sound("crash"); navigator.vibrate?.(60); shake = still ? 0 : 0.5; }
        else if (n.type === "chase") { sound("fine"); tell("The police saw that. Get away from them", false); }
        else if (n.type === "fine") { sound("fine"); tell(n.coins ? `Stopped by the police. ${n.coins} coins fine` : "Stopped by the police", false); }
        else if (n.type === "safe") { sound("done"); tell("You got away. 10 coins"); }
        else if (n.type === "jump") { sound("star"); tell(`${n.seconds!.toFixed(1)} seconds in the air. ${n.coins} coins`); }
        else if (n.type === "splash") { sound("fine"); tell("A swim costs 5 coins", false); }
        else if (n.type === "start") { sound("turn"); tell(JOB[d.job!.kind].start); }
        else if (n.type === "next") { sound("right"); if (d.job && JOB[d.job.kind].next) tell(JOB[d.job.kind].next); }
        else if (n.type === "done") { sound("done"); tell(`Job done. ${n.coins} coins`); }
        else if (n.type === "late") { sound("wrong"); tell("Out of time. Find the next job", false); }
        else if (n.type === "in" || n.type === "out") sound("tap");
      }
      const star = crossing(state.star.spot);
      if (state.star.n !== wasStar) { if (starSent !== wasStar) tell("The golden star has moved"); else { sound("star"); tell(`The golden star is yours. ${STAR} coins`); } wasStar = state.star.n; }
      if (run && starSent !== state.star.n && Math.hypot(star.x - d.x, star.z - d.z) < 5) { starSent = state.star.n; t.move({ star: state.star.n }); }
      if (seat >= 0 && !state.over && d.coins !== told && time - saved > (s.endAt - now < 6000 ? 700 : 3000)) { saved = time; told = d.coins; t.move({ coins: d.coins }); }
      if (seat >= 0 && time - sent > 210 && !state.over) { sent = time; send({ city: [d.x, d.y, d.z, wrap(d.h), d.v, d.car, riding].map(n => Math.round(n * 100) / 100) }); }
      engine.set(d.car >= 0 ? Math.abs(d.v) / 36 : 0, d.car >= 0 ? control.gas * 0.6 : 0, d.heat && d.cops.some(c => Math.hypot(c.x - d.x, c.z - d.z) < 90) ? 1 : 0);
      if (d.car < 0 && riding < 0) engine.set(0, 0, d.heat ? 0.6 : 0);

      // ----- The camera -----
      const inCar = d.car >= 0 || riding >= 0, wantFar = inCar ? 8.4 + Math.abs(d.v) * 0.07 : 5.2;
      if (inCar) { yaw += wrap(d.h - yaw) * Math.min(1, dt * (host ? 3 : 4.2)); if (!dragging) free *= Math.exp(-dt * 1.6); } else if (Math.abs(d.v) > 1 && !dragging) yaw += wrap(d.h - yaw - free) * Math.min(1, dt * 0.9) * (Math.abs(wrap(d.h - yaw - free)) < 2.2 ? 1 : 0);
      far += (wantFar - far) * Math.min(1, dt * 3); tall += ((inCar ? 3.6 : 2.7) - tall) * Math.min(1, dt * 3);
      shake = Math.max(0, shake - dt * 1.6);
      const look = yaw + free, sinL = Math.sin(look), cosL = Math.cos(look);
      let reach = far;
      // Not through a wall: the camera comes closer instead.
      for (let q = 1; q <= far; q += 0.5) if (blocked(d.x - sinL * q, d.z - cosL * q, d.y + tall)) { reach = Math.max(1.6, q - 0.7); break; }
      const eye = [d.x - sinL * reach + (Math.random() - 0.5) * shake, d.y + tall + pitch * 5 + (far - reach) * 0.25 + (Math.random() - 0.5) * shake, d.z - cosL * reach], to = [d.x + sinL * 4, d.y + 1.5 - pitch * 2, d.z + cosL * 4];

      // ----- Everything that moves -----
      if (d.car >= 0) list.push({ shape: `car${d.kind}` as "car0", x: d.x, y: d.y, z: d.z, h: d.h, tint: colour(COLOURS[Math.max(0, seat)]), lean: d.y > 0.02 ? Math.max(-0.4, Math.min(0.4, d.air > 0 ? d.up * 0.03 : Math.sign(d.up) * 0.24)) : 0 });
      else if (riding < 0 && seat >= 0) list.push({ shape: "person", x: d.x, y: d.y, z: d.z, h: d.h, tint: colour(COLOURS[seat]), lean: d.walked * 2.4 + 0.001 });
      const close = (p: { x: number; z: number }, most: number) => Math.abs(p.x - d.x) < most && Math.abs(p.z - d.z) < most;
      d.parked.forEach((p, i) => { if (p.by === null && close(p, 260)) list.push({ shape: `car${p.kind}` as "car0", x: p.x, y: 0, z: p.z, h: p.h, tint: p.kind === 3 ? TAXI : PAINT[i % 8] }); });
      d.moving.cars.forEach((p, i) => { if (close(p, 320)) list.push({ shape: `car${d.cars[i].kind}` as "car0", x: p.x, y: 0, z: p.z, h: p.h, tint: d.cars[i].kind === 3 ? TAXI : PAINT[d.cars[i].tone] }); });
      d.moving.people.forEach((p, i) => { if (close(p, 130)) list.push({ shape: "person", x: p.x, y: 0, z: p.z, h: p.h, tint: SHIRTS[d.people[i].tone], lean: (at / 1000 * d.people[i].speed + i) * 2.6 + 0.001, size: 0.92 + i % 4 * 0.05 }); });
      for (const c of d.cops) list.push({ shape: "car5", x: c.x, y: 0, z: c.z, h: c.h, tint: POLICE });
      town.coins.forEach((c, i) => { if (close(c, 150) && d.coinThere(i, Math.max(0, at))) list.push({ shape: "coin", x: c.x, y: 1.1 + Math.sin(time / 400 + i) * 0.12, z: c.z, h: time / 500 + i }); });
      list.push({ shape: "star", x: star.x, y: 3 + Math.sin(time / 500) * 0.4, z: star.z, h: time / 700 }, { shape: "beam", x: star.x, y: 0, z: star.z, h: 0, tint: TAXI, size: 1.6, tall: 60 });
      const goal = d.job?.to[d.job.i];
      if (goal) list.push({ shape: "beam", x: goal.x, y: 0, z: goal.z, h: 0, tint: colour(JOB[d.job!.kind].colour), size: d.job!.kind === "race" ? 9 : 6, tall: 26 });
      else for (const p of d.places) if (close(p.spot, 330)) list.push({ shape: "beam", x: p.spot.x, y: 0, z: p.spot.z, h: 0, tint: colour(JOB[p.kind].colour), size: 3.4, tall: 16 });
      scene!.draw(list, air, { eye, to, time: time / 1000, fov: 1.02 + Math.min(0.2, Math.abs(d.v) * 0.004), beam: d.car >= 0 || host ? [d.x, d.z, Math.sin(d.h), Math.cos(d.h)] : [0, 0, 0, 0] });
      if (air.rain || air.flakes) weather(wetness, air.flakes > 0, time, still);

      // ----- Names over friends, the arrow and the map -----
      const nodes = tags.current!.children;
      t.seats.forEach((_, i) => {
        const node = nodes[i] as HTMLElement | undefined, f = friends.get(i), p = f && f.ride < 0 ? scene!.onScreen(f.sx, f.sy + (f.car >= 0 ? 2.6 : 2.3), f.sz) : null;
        if (node) { node.style.display = p ? "" : "none"; if (p) node.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%)`; }
      });
      const aim = goal ?? null;
      if (arrow.current && aim) arrow.current.style.transform = `rotate(${wrap(look - Math.atan2(aim.x - d.x, aim.z - d.z))}rad)`;
      if (time - shown > 110) {
        shown = time;
        paintMap(small, plan, d, look, large.peek(), star, friends, seat, time);
        const friend = lift(), i = d.nearCar(), job = d.job;
        hud.value = {
          car: riding >= 0 ? 9 : d.car >= 0 ? d.kind : -1, speed: Math.round(Math.abs(d.v) * 3), heat: d.heat, caught: d.caught, coins: d.coins + (state.stars[seat] ?? 0) * STAR, left: Math.max(0, s.endAt - Math.max(now, s.startAt)), wait: Math.max(0, Math.ceil(-at / 1000)),
          door: riding >= 0 ? "Get out" : d.car >= 0 ? "Get out" : friend >= 0 ? `Ride with ${first(t.seats[friend].name)}` : i >= 0 ? `Take the ${CARS[d.parked[i].kind].name.toLowerCase()}` : "",
          job: job ? { name: JOB[job.kind].name, colour: JOB[job.kind].colour, left: Math.ceil(job.left), far: Math.round(Math.hypot(goal!.x - d.x, goal!.z - d.z)), step: job.to.length > 1 ? `${job.i + 1} of ${job.to.length}` : "" } : null,
        };
      }
    };
    const blocked = (x: number, z: number, y: number) => { const i = Math.floor(x / PITCH), j = Math.floor(z / PITCH); return i >= 0 && j >= 0 && i < ROADS - 1 && j < ROADS - 1 && town.blocks[j * (ROADS - 1) + i].boxes.some(b => x > b.x0 - 0.5 && x < b.x1 + 0.5 && z > b.z0 - 0.5 && z < b.z1 + 0.5 && y < b.h + 1); };
    frame = requestAnimationFrame(loop);

    // ----- Looking around with a finger or the mouse, and the keys -----
    let dragging = false, x0 = 0, y0 = 0;
    const el = canvas.current!, down = (e: PointerEvent) => { dragging = true; x0 = e.clientX; y0 = e.clientY; el.setPointerCapture?.(e.pointerId); }, move = (e: PointerEvent) => { if (!dragging) return; free -= (e.clientX - x0) * 0.006; pitch = Math.max(-0.35, Math.min(1.6, pitch + (e.clientY - y0) * 0.004)); x0 = e.clientX; y0 = e.clientY; }, up = () => { dragging = false; if (d.car < 0) { yaw += free; free = 0; } };
    const typing = (e: Event) => !!(e.target as Element).closest?.("input, textarea, select");
    const keydown = (e: KeyboardEvent) => { if (typing(e) || e.ctrlKey || e.metaKey) return; const key = e.key.toLowerCase(); if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) e.preventDefault(); if (!e.repeat) { if (key === "e" || key === "f" || (key === "enter" && !(e.target as Element).closest("button"))) act.current("door"); if (key === "h") act.current("horn"); if (key === "m") large.value = !large.value; } hands.current.keys.add(key); };
    const keyup = (e: KeyboardEvent) => { hands.current.keys.delete(e.key.toLowerCase()); }, clear = () => { hands.current.keys.clear(); Object.assign(hands.current, { steer: 0, gas: 0, brake: 0, hand: false, x: 0, y: 0 }); };
    const lost = (e: Event) => { e.preventDefault(); if (!gone) broken.value = true; };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); el.addEventListener("webglcontextlost", lost);
    addEventListener("keydown", keydown); addEventListener("keyup", keyup); addEventListener("blur", clear);
    return () => {
      gone = true;
      cancelAnimationFrame(frame); stopLive(); engine.stop(); clearTimeout(timer.current);
      removeEventListener("keydown", keydown); removeEventListener("keyup", keyup); removeEventListener("blur", clear); el.removeEventListener("webglcontextlost", lost);
      if (seat >= 0 && d.coins !== told && !latest.current.state.over) latest.current.move({ coins: d.coins });
      scene!.stop();
    };
  }, [s.seed]);

  // ----- The round stick for the thumb -----
  const stick = (e: PointerEvent) => {
    const pad = e.currentTarget as HTMLElement, k = hands.current;
    if (e.type === "pointerdown") { pad.setPointerCapture(e.pointerId); e.preventDefault(); } else if (!pad.hasPointerCapture(e.pointerId)) return;
    const end = e.type === "pointerup" || e.type === "pointercancel", r = pad.getBoundingClientRect(), half = r.width / 2;
    let x = end ? 0 : (e.clientX - r.left - half) / (half * 0.8), y = end ? 0 : (r.top + half - e.clientY) / (half * 0.8);
    const long = Math.hypot(x, y); if (long > 1) { x /= long; y /= long; }
    knob.current!.style.transform = `translate(${x * half * 0.55}px, ${-y * half * 0.55}px)`;
    const dead = (n: number) => Math.abs(n) < 0.12 ? 0 : n;
    k.x = dead(x); k.y = dead(y); k.steer = Math.sign(x) * Math.abs(dead(x)) ** 1.35;
  };
  const hold = (set: (on: boolean) => void) => ({ onPointerDown: (e: PointerEvent) => { e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId); set(true); }, onPointerUp: () => set(false), onPointerCancel: () => set(false), onLostPointerCapture: () => set(false), onContextMenu: (e: Event) => e.preventDefault() });
  const press = (what: "door" | "horn" | "quit") => ({ onPointerDown: (e: PointerEvent) => { e.preventDefault(); act.current(what); }, onClick: (e: MouseEvent) => { if (e.detail === 0) act.current(what); } });
  const full = async () => {
    try {
      if (document.fullscreenElement) return await document.exitFullscreen();
      await box.current!.requestFullscreen();
      await (screen.orientation as unknown as { lock?(to: string): Promise<void> }).lock?.("landscape");
    } catch { /* this phone keeps its own way */ }
  };
  const h = hud.value, driving = h.car >= 0 && h.car < 9, points = s.coins.map((c, i) => (i === table.me ? h.coins || c + s.stars[i] * STAR : c + s.stars[i] * STAR));
  if (broken.value) return <div class="city"><div class="center city-none"><h2>The city cannot be drawn here</h2><p>This game needs 3D graphics (WebGL 2), which this browser does not offer. Try a newer browser, or restart it.</p></div></div>;
  return (
    <div class="city" ref={box}>
      {table.seats.length > 1 && <Players table={table} points={points} />}
      <div class="city-view">
        <canvas ref={canvas} aria-label="The city. Arrow keys or W A S D to move, E to get in or out of a car, space to slide, H for the horn." />
        <canvas ref={drops} class="city-drops" aria-hidden="true" />
        <div class="city-tags" ref={tags} aria-hidden="true">{table.seats.map((seat, i) => <span key={seat.id} style={{ display: "none", "--seat": COLOURS[i] }}>{first(seat.name)}</span>)}</div>
        <div class="city-top">
          <p class="city-coins"><i class="coin" /><b>{h.coins}</b><span>{clock(h.left)}</span></p>
          {h.heat > 0 && <p class="city-heat" role="status"><span aria-label={`Police level ${h.heat}`}>{[1, 2, 3].map(n => <i key={n} class={n <= h.heat ? "on" : ""} />)}</span>Police{h.caught > 0 && <em style={{ width: `${h.caught * 100}%` }} />}</p>}
          {h.job && <p class="city-job" style={{ "--job": h.job.colour }}><i ref={arrow}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l7 18-7-4-7 4z" /></svg></i><span><strong>{h.job.name}{h.job.step && <small> {h.job.step}</small>}</strong><small>{h.job.far} m</small></span><b class={h.job.left < 8 ? "soon" : ""}>{h.job.left}</b><button type="button" aria-label="Stop this job" {...press("quit")}><Icon name="close" size={16} /></button></p>}
        </div>
        <button type="button" class={`city-map ${large.value ? "large" : ""}`} aria-label={large.value ? "Make the map smaller" : "Make the map larger"} onClick={() => { large.value = !large.value; }}><canvas ref={map} /></button>
        <button type="button" class="city-full" aria-label="Full screen" onClick={full}><svg viewBox="0 0 24 24" width="20" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg></button>
        {toast.value && <p class={`city-toast ${toast.value.good ? "" : "bad"}`} key={toast.value.id} role="status">{toast.value.text}</p>}
        {h.wait > 0 && <p class="race-count" key={h.wait}>{h.wait}</p>}
        {help.value && table.me >= 0 && h.wait === 0 && !driving && <div class="city-help"><p><strong>Walk to a car and get in.</strong> Yellow light: taxi ride. Blue light: parcels. Red light: time trial. Stop in a light to begin.</p><button type="button" class="plain" onClick={() => { help.value = false; localStorage.setItem("city-help", "1"); }}>OK</button></div>}
        {table.me >= 0 && !s.over && <>
          <div class="city-stick" onPointerDown={stick} onPointerMove={stick} onPointerUp={stick} onPointerCancel={stick} aria-hidden="true"><i ref={knob} /></div>
          {h.door && (h.car < 0 || h.car === 9 || h.speed < 18) && <button type="button" class={`city-door ${driving ? "out" : ""}`} {...press("door")}>{h.door}</button>}
          {driving && <><p class="city-speed"><b>{h.speed}</b> km/h</p>
            <div class="city-pedals"><button type="button" class="horn" aria-label="Horn" {...press("horn")}><Icon name="sound" size={22} /></button><button type="button" class="slide" {...hold(on => { hands.current.hand = on; })}>Slide</button><button type="button" class="brake" {...hold(on => { hands.current.brake = on ? 1 : 0; })}>Brake</button><button type="button" class="gas" {...hold(on => { hands.current.gas = on ? 1 : 0; })}>Gas</button></div></>}
        </>}
      </div>
    </div>
  );
}

// ---------- The small map ----------
const SCALE = 1.1, EDGE = 60, FLAT: Record<string, string> = { tall: "#8190b8", shops: "#b59a8a", homes: "#7fb47a", park: "#4f9e57", plaza: "#d7cbb9", parking: "#5f6a85", tower: "#ffc23d", dome: "#6aa4ee" };
function drawPlan(town: Drive["town"]): HTMLCanvasElement {
  const el = document.createElement("canvas"), c = el.getContext("2d")!;
  el.width = el.height = (SIZE + EDGE * 2) * SCALE;
  c.scale(SCALE, SCALE); c.translate(EDGE, EDGE);
  c.fillStyle = "#2f78b4"; c.fillRect(-EDGE, -EDGE, SIZE + EDGE * 2, SIZE + EDGE * 2);
  c.fillStyle = "#ead9a5"; c.beginPath(); c.roundRect(-38, -38, SIZE + 76, SIZE + 76, 22); c.fill();
  c.fillStyle = "#3d4766"; c.fillRect(-HALF, -HALF, SIZE + HALF * 2, SIZE + HALF * 2);
  for (const b of town.blocks) { c.fillStyle = FLAT[b.kind]; c.beginPath(); c.roundRect(b.i * PITCH + HALF, b.j * PITCH + HALF, PITCH - HALF * 2, PITCH - HALF * 2, 4); c.fill(); }
  return el;
}
function paintMap(el: HTMLCanvasElement, plan: HTMLCanvasElement, d: Drive, look: number, large: boolean, star: { x: number; z: number }, friends: Map<number, Friend>, seat: number, time: number) {
  const size = el.clientWidth, sharp = Math.min(2, devicePixelRatio), c = el.getContext("2d")!;
  if (!size) return;
  if (el.width !== Math.round(size * sharp)) el.width = el.height = Math.round(size * sharp);
  const zoom = large ? size / (SIZE + EDGE * 2) : size / 230;
  c.setTransform(sharp, 0, 0, sharp, size / 2 * sharp, size / 2 * sharp);
  c.fillStyle = "#2f78b4"; c.fillRect(-size, -size, size * 2, size * 2);
  // The small one turns with the camera, so "up" is always ahead.
  if (!large) c.rotate(look + Math.PI);
  c.scale(zoom, zoom);
  c.translate(large ? -SIZE / 2 : -d.x, large ? -SIZE / 2 : -d.z);
  c.drawImage(plan, -EDGE, -EDGE, SIZE + EDGE * 2, SIZE + EDGE * 2);
  const dot = (x: number, z: number, fill: string, r: number) => {
    if (!large) { const dx = x - d.x, dz = z - d.z, far = Math.hypot(dx, dz), most = size / 2 / zoom - 8 / zoom; if (far > most) { x = d.x + dx / far * most; z = d.z + dz / far * most; } }
    c.fillStyle = fill; c.strokeStyle = "#fff"; c.lineWidth = 1.5 / zoom; c.beginPath(); c.arc(x, z, r / zoom, 0, 7); c.fill(); c.stroke();
  };
  const goal = d.job?.to[d.job.i];
  if (goal) dot(goal.x, goal.z, JOB[d.job!.kind].colour, 6.5); else for (const p of d.places) if (large || Math.hypot(p.spot.x - d.x, p.spot.z - d.z) < 200) dot(p.spot.x, p.spot.z, JOB[p.kind].colour, 4.5);
  dot(star.x, star.z, "#ffd257", 6);
  for (const p of d.cops) dot(p.x, p.z, Math.floor(time / 250) % 2 ? "#ff4040" : "#4d7dff", 4.5);
  for (const [i, f] of friends) dot(f.sx, f.sz, COLOURS[i], 5);
  c.translate(d.x, d.z); c.rotate(-d.h); c.scale(1 / zoom, 1 / zoom);
  c.fillStyle = "#fff"; c.strokeStyle = seat >= 0 ? "#16204a" : "#fff"; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 9); c.lineTo(6, -6); c.lineTo(0, -3); c.lineTo(-6, -6); c.closePath(); c.stroke(); c.fill();
}
/** Rain or snow in front of the picture. */
function weather(el: HTMLCanvasElement, snow: boolean, time: number, still: boolean) {
  const w = el.clientWidth, h = el.clientHeight, c = el.getContext("2d")!;
  if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
  c.clearRect(0, 0, w, h);
  c.strokeStyle = "rgb(225 235 255 / .34)"; c.fillStyle = "rgb(255 255 255 / .8)"; c.lineWidth = 1;
  c.beginPath();
  const t = still ? 0 : time;
  for (let i = 0; i < (snow ? 90 : 120); i++) {
    const speed = snow ? 0.05 + i % 5 * 0.014 : 0.75 + i % 5 * 0.1, y = (i * 97.3 + t * speed) % (h + 30) - 20, x = (i * 61.7 + (snow ? Math.sin(t / 900 + i) * 14 : y * -0.12) + w) % w;
    if (snow) { c.moveTo(x, y); c.arc(x, y, 1 + i % 3 * 0.7, 0, 7); } else { c.moveTo(x, y); c.lineTo(x - 2, y + 13); }
  }
  if (snow) c.fill(); else c.stroke();
}

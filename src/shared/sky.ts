/** Directions, distances and the position of the sun. Used by the server and the browser. */
export interface Point { lat: number; lon: number }
const RAD = Math.PI / 180, EARTH = 6_371_000;
const turn = (degrees: number) => ((degrees % 360) + 360) % 360;
/** How far to turn from one direction to another: negative is left, positive is right. */
export const turnBetween = (from: number, to: number) => turn(to - from + 180) - 180;

/** Metres between two places along the ground. */
export function distance(a: Point, b: Point): number {
  const h = Math.sin((b.lat - a.lat) * RAD / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin((b.lon - a.lon) * RAD / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Compass direction in degrees, so 0 is north and 90 is east. */
export function bearing(a: Point, b: Point): number {
  const turned = (b.lon - a.lon) * RAD, from = a.lat * RAD, to = b.lat * RAD;
  return turn(Math.atan2(Math.sin(turned) * Math.cos(to), Math.cos(from) * Math.sin(to) - Math.sin(from) * Math.cos(to) * Math.cos(turned)) / RAD);
}
const WINDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export const wind = (degrees: number) => WINDS[Math.round(turn(degrees) / 45) % 8];

/** Where someone is along a route: metres away from it, metres still to walk, and the point a few steps ahead. */
export function follow(p: Point, line: number[][]): { off: number; left: number; ahead: Point } {
  const tall = 111_195, wide = Math.cos(p.lat * RAD) * tall, spots = line.map(([lat, lon]) => [(lon - p.lon) * wide, (lat - p.lat) * tall]);
  let best = { off: Infinity, left: 0, i: 0, x: 0, y: 0 }, passed = 0;
  for (let i = 0; i < spots.length - 1; i++) {
    const [ax, ay] = spots[i], dx = spots[i + 1][0] - ax, dy = spots[i + 1][1] - ay, long = Math.hypot(dx, dy);
    const t = long ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / long ** 2)) : 0, x = ax + dx * t, y = ay + dy * t, off = Math.hypot(x, y);
    if (off < best.off) best = { off, left: passed + long * t, i, x, y };
    passed += long;
  }
  let { x, y } = best, steps = 25;
  for (let i = best.i + 1; i < spots.length && steps > 0; i++) {
    const dx = spots[i][0] - x, dy = spots[i][1] - y, long = Math.hypot(dx, dy), t = long > steps ? steps / long : 1;
    x += dx * t;
    y += dy * t;
    steps -= long;
  }
  return { off: best.off, left: passed - best.left, ahead: { lat: p.lat + y / tall, lon: p.lon + x / wide } };
}

/** The place on Earth where the sun is straight overhead. */
export function sunAt(at: number): Point {
  const days = at / 86_400_000 - 10_957.5, mean = (357.529 + 0.98560028 * days) * RAD;
  const along = (280.459 + 0.98564736 * days + 1.915 * Math.sin(mean) + 0.02 * Math.sin(2 * mean)) * RAD, tilt = (23.439 - 0.00000036 * days) * RAD;
  const right = Math.atan2(Math.cos(tilt) * Math.sin(along), Math.cos(along)) / RAD, spin = 15 * (18.697374558 + 24.06570982441908 * days);
  return { lat: Math.asin(Math.sin(tilt) * Math.sin(along)) / RAD, lon: turn(right - spin + 180) - 180 };
}
/** Height of the sun above the horizon in degrees. Below zero it is dark or dusk. */
export function sunHeight(place: Point, at: number): number {
  const sun = sunAt(at);
  return Math.asin(Math.sin(place.lat * RAD) * Math.sin(sun.lat * RAD) + Math.cos(place.lat * RAD) * Math.cos(sun.lat * RAD) * Math.cos((place.lon - sun.lon) * RAD)) / RAD;
}
/** The next sunrise, or null near the poles when the sun does not rise within a day and a half. */
export function nextSunrise(place: Point, after: number): number | null {
  const step = 300_000, up = (at: number) => sunHeight(place, at) > -0.833;
  for (let at = after; at < after + 36 * 3_600_000; at += step) {
    if (up(at) || !up(at + step)) continue;
    let low = at, high = at + step;
    while (high - low > 1000) { const middle = (low + high) / 2; if (up(middle)) high = middle; else low = middle; }
    return Math.round(high);
  }
  return null;
}

/** Distance and direction on the real, slightly flattened Earth (WGS 84), correct to about a millimetre. A round Earth is up to 0.5% wrong. */
export function exact(a: Point, b: Point): { metres: number; way: number } {
  const f = 1 / 298.257223563, R = 6_378_137, r = R * (1 - f), L = (b.lon - a.lon) * RAD, u1 = Math.atan((1 - f) * Math.tan(a.lat * RAD)), u2 = Math.atan((1 - f) * Math.tan(b.lat * RAD));
  const [s1, c1, s2, c2] = [Math.sin(u1), Math.cos(u1), Math.sin(u2), Math.cos(u2)];
  let turned = L;
  for (let i = 0; i < 200; i++) {
    const sin = Math.sin(turned), cos = Math.cos(turned), arc = Math.hypot(c2 * sin, c1 * s2 - s1 * c2 * cos);
    if (!arc) return { metres: 0, way: 0 };
    const along = s1 * s2 + c1 * c2 * cos, angle = Math.atan2(arc, along), tilt = c1 * c2 * sin / arc, flat = 1 - tilt ** 2, mid = flat ? along - 2 * s1 * s2 / flat : 0;
    const C = f / 16 * flat * (4 + f * (4 - 3 * flat)), before = turned;
    turned = L + (1 - C) * f * tilt * (angle + C * arc * (mid + C * along * (2 * mid ** 2 - 1)));
    if (Math.abs(turned - before) > 1e-12) continue;
    const u = flat * (R ** 2 - r ** 2) / r ** 2, A = 1 + u / 16384 * (4096 + u * (u * (320 - 175 * u) - 768)), B = u / 1024 * (256 + u * (u * (74 - 47 * u) - 128));
    const change = B * arc * (mid + B / 4 * (along * (2 * mid ** 2 - 1) - B / 6 * mid * (4 * arc ** 2 - 3) * (4 * mid ** 2 - 3)));
    return { metres: r * A * (angle - change), way: turn(Math.atan2(c2 * Math.sin(turned), c1 * s2 - s1 * c2 * Math.cos(turned)) / RAD) };
  }
  return { metres: distance(a, b), way: bearing(a, b) }; // almost exactly opposite each other, where this method finds no answer
}

/** The place on Earth where the moon is straight overhead, right to about half a degree. */
export function moonAt(at: number): Point {
  const days = at / 86_400_000 - 10_957.5, wave = (start: number, speed: number) => (start + speed * days) * RAD;
  const anomaly = wave(134.963, 13.064993), node = wave(93.272, 13.22935), apart = wave(297.85, 12.190749), sun = wave(357.529, 0.98560028), tilt = 23.439 * RAD;
  const lon = (218.316 + 13.176396 * days + 6.289 * Math.sin(anomaly) + 1.274 * Math.sin(2 * apart - anomaly) + 0.658 * Math.sin(2 * apart) + 0.214 * Math.sin(2 * anomaly) - 0.186 * Math.sin(sun) - 0.114 * Math.sin(2 * node)) * RAD;
  const lat = (5.128 * Math.sin(node) + 0.281 * Math.sin(anomaly + node) + 0.278 * Math.sin(anomaly - node) + 0.173 * Math.sin(2 * apart - node)) * RAD;
  const right = Math.atan2(Math.sin(lon) * Math.cos(tilt) - Math.tan(lat) * Math.sin(tilt), Math.cos(lon)) / RAD, spin = 15 * (18.697374558 + 24.06570982441908 * days);
  return { lat: Math.asin(Math.sin(lat) * Math.cos(tilt) + Math.cos(lat) * Math.sin(tilt) * Math.sin(lon)) / RAD, lon: turn(right - spin + 180) - 180 };
}
export const heightOf = (overhead: Point, place: Point) => 90 - distance(overhead, place) / EARTH / RAD;
/** How much of the moon is lit, from 0 at new moon to 1 at full moon. */
export const moonLight = (at: number) => (1 - Math.cos(distance(sunAt(at), moonAt(at)) / EARTH)) / 2;
/** The next time in two days when two people can both see the moon in a dark sky, for at least 20 minutes. */
export function sameMoon(a: Point, b: Point, after: number): { start: number; end: number } | null {
  const step = 600_000, sees = (at: number) => { const moon = moonAt(at); return moonLight(at) > 0.04 && [a, b].every(p => heightOf(moon, p) > 6 && sunHeight(p, at) < -4); };
  for (let at = after; at < after + 48 * 3_600_000; at += step) {
    if (!sees(at)) continue;
    let end = at;
    while (sees(end + step)) end += step;
    if (end - at >= 2 * step) return { start: at, end };
    at = end;
  }
  return null;
}

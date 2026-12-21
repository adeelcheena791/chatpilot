/** Which way the back of the phone points: a compass direction, and how far it is tilted up or down. */
import { signal } from "@preact/signals";

export const aim = signal<{ heading: number; tilt: number } | null>(null);
const RAD = Math.PI / 180;
/** Compasses show magnetic north. `north` is the known difference in this region, and `fix` is measured with the sun or moon. */
export const correction: { north: number; fix: number | null } = { north: 0, fix: null };
/** The phone points exactly at `true` degrees right now, so every later reading can be corrected. */
export function fixCompass(real: number) {
  if (aim.value) correction.fix = (correction.fix ?? correction.north) + ((real - aim.value.heading + 540) % 360) - 180;
}
let listening = false, smooth: [number, number, number] | null = null, offset: number | null = null, painted = 0;

function turned(event: DeviceOrientationEvent) {
  let { alpha } = event;
  const { beta, gamma } = event, apple = (event as { webkitCompassHeading?: number }).webkitCompassHeading;
  if (alpha === null || beta === null || gamma === null) return;
  if (apple !== undefined) {
    // iPhones count from where the page was opened. Their compass value is reliable while the phone is fairly flat, and gives the correction.
    if (apple >= 0 && (Math.abs(beta) < 55 || offset === null)) {
      const wanted = (360 - apple) - alpha, change = offset === null ? 0 : ((wanted - offset + 540) % 360) - 180;
      offset = offset === null ? wanted : offset + change * 0.1;
    }
    if (offset === null) return;
    alpha += offset;
  } else if (!event.absolute) return; // without north there is nothing to point with
  const a = alpha * RAD, b = beta * RAD, g = gamma * RAD;
  const toward: [number, number, number] = [
    -(Math.cos(g) * Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.sin(g)), -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.cos(g) * Math.sin(b)), -Math.cos(b) * Math.cos(g)];
  // A phone lying flat looks at the floor, so its top edge shows the direction instead.
  const flat = Math.abs(toward[2]) > 0.85, way: [number, number, number] = flat ? [-Math.cos(b) * Math.sin(a), Math.cos(a) * Math.cos(b), toward[2]] : toward;
  smooth = smooth ? smooth.map((v, i) => v + (way[i] - v) * 0.18) as [number, number, number] : way;
  if (event.timeStamp - painted < 30) return;
  painted = event.timeStamp;
  aim.value = { heading: (Math.atan2(smooth[0], smooth[1]) / RAD + (correction.fix ?? correction.north) + 720) % 360, tilt: Math.asin(Math.max(-1, Math.min(1, smooth[2]))) / RAD };
}

/** Start reading the sensors. Call this from a tap, because iPhones ask for permission. False when there is no compass. */
export async function startCompass(): Promise<boolean> {
  const sensor = window.DeviceOrientationEvent as unknown as { requestPermission?(): Promise<string> } | undefined;
  if (!sensor) return false;
  // Some browsers refuse this question but still send readings, so the readings themselves decide.
  await sensor.requestPermission?.().catch(() => {});
  if (!listening) {
    listening = true;
    addEventListener("ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation", turned as EventListener);
  }
  for (let i = 0; i < 15 && !aim.value; i++) await new Promise(done => setTimeout(done, 100));
  return !!aim.value;
}
export function stopCompass() {
  listening = false;
  smooth = null;
  aim.value = null;
  for (const name of ["deviceorientationabsolute", "deviceorientation"]) removeEventListener(name, turned as EventListener);
}

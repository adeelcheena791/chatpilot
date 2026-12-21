/** The weather where friends are, and words and pictures for it. */
import { effect, signal } from "@preact/signals";
import type { Weather } from "../shared/types.ts";
import { ask, friends, me, online } from "./store.ts";

export const weathers = signal<Record<string, Weather>>({});
let asked = "", at = 0;
function refresh() {
  if (!online.peek() || document.hidden) return;
  at = Date.now();
  ask<Record<string, Weather>>("skies").then(found => { weathers.value = found; }, () => {});
}
effect(() => {
  // Load again when the circle of friends or a city changes.
  const key = online.value && me.value ? [me.value, ...friends.value].map(u => `${u.id}${u.place?.lat},${u.place?.lon}`).join() : "";
  if (!key || key === asked) return;
  asked = key;
  refresh();
});
setInterval(() => { if (Date.now() - at > 10 * 60_000) refresh(); }, 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && asked && Date.now() - at > 5 * 60_000) refresh(); });

type Look = { word: string; icon: "moments" | "moon" | "cloud" | "fog" | "rain" | "snow" | "storm"; effect: "" | "cloudy" | "foggy" | "rainy" | "snowy" };
export function looks({ code }: Weather, dark = false): Look {
  const clear = dark ? "moon" as const : "moments" as const;
  if (code === 0) return { word: "Clear", icon: clear, effect: "" };
  if (code === 1) return { word: "Mostly clear", icon: clear, effect: "" };
  if (code === 2) return { word: "Partly cloudy", icon: "cloud", effect: "cloudy" };
  if (code === 3) return { word: "Cloudy", icon: "cloud", effect: "cloudy" };
  if (code === 4) return { word: "Smoke", icon: "fog", effect: "foggy" };
  if (code === 5) return { word: "Haze", icon: "fog", effect: "foggy" };
  if (code === 6 || code === 7) return { word: code === 6 ? "Dust in the air" : "Dust storm", icon: "fog", effect: "foggy" };
  if (code === 10) return { word: "Mist", icon: "fog", effect: "foggy" };
  if (code === 45 || code === 48) return { word: "Fog", icon: "fog", effect: "foggy" };
  if (code <= 57) return { word: "Light drizzle", icon: "rain", effect: "rainy" };
  if (code <= 61) return { word: "Light rain", icon: "rain", effect: "rainy" };
  if (code === 65) return { word: "Heavy rain", icon: "rain", effect: "rainy" };
  if (code <= 67) return { word: code >= 66 ? "Freezing rain" : "Rain", icon: "rain", effect: "rainy" };
  if (code <= 77) return { word: "Snow", icon: "snow", effect: "snowy" };
  if (code <= 82) return { word: "Rain showers", icon: "rain", effect: "rainy" };
  if (code <= 86) return { word: "Snow showers", icon: "snow", effect: "snowy" };
  return { word: "Thunderstorm", icon: "storm", effect: "rainy" };
}
/** The language of a phone says little about where its owner lives, so the own city decides, or the choice made in the settings. */
const AMERICA = /^(America\/(New_York|Detroit|Chicago|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Indiana.*|Kentucky.*|North_Dakota.*|Menominee)|Pacific\/Honolulu)$/;
export const units = signal<"c" | "f" | "">((localStorage.getItem("degrees") ?? "") as "c" | "f" | "");
export const fahrenheit = () => units.value ? units.value === "f" : AMERICA.test(me.value?.tz ?? "");
export const setUnits = (to: "c" | "f") => { units.value = to; localStorage.setItem("degrees", to); };
export const degrees = (celsius: number, unit = true) => { const f = fahrenheit(), value = Math.round(f ? celsius * 1.8 + 32 : celsius); return `${value === 0 ? 0 : value}°${unit ? (f ? "F" : "C") : ""}`; };
/** Where the numbers come from, so that nobody has to guess how old or exact they are. */
export function source({ at: time, station }: Weather): string {
  const minutes = Math.max(0, Math.round((Date.now() - time) / 60_000)), when = minutes < 2 ? "just now" : minutes < 90 ? `${minutes} min ago` : `${Math.round(minutes / 60)} hours ago`;
  return station ? `Measured at ${/airport|airfield|base/i.test(station) ? station : `${station} airport`} ${when}` : `From the Open-Meteo forecast, ${when}`;
}
export const airWord = (index: number) => index <= 50 ? "good" : index <= 100 ? "acceptable" : index <= 150 ? "poor for sensitive people" : index <= 200 ? "unhealthy" : index <= 300 ? "very unhealthy" : "dangerous";

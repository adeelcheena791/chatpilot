/** Facts about places from free public services that need no key. All of them may be slow or down, so every caller has a fallback. */
import geomagnetism from "geomagnetism";
import { distance, type Point } from "../shared/sky.ts";
import type { Address, City, Day, Hour, Weather } from "../shared/types.ts";
import { UserError } from "./hub.ts";

interface Host { limit(key: string, max: number, seconds: number, message?: string): void; spend(name: string, max: number, step: number): boolean }
const AGENT = { "User-Agent": "chatpilot-web" }, WEATHER_AGE = 10 * 60_000;
async function load(url: string, wait = 7000): Promise<any> {
  const response = await fetch(url, { headers: AGENT, signal: AbortSignal.timeout(wait) });
  if (!response.ok) throw new Error(`${response.status}`);
  return response.json();
}
const some = (...parts: unknown[]) => [...new Set(parts.filter((p): p is string => typeof p === "string" && p !== ""))];
export function point(d: { lat?: unknown; lon?: unknown }): Point {
  const lat = Number(d.lat), lon = Number(d.lon);
  if (d.lat == null || d.lon == null || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) throw new UserError("That position is not valid.");
  return { lat, lon };
}
/** How far magnetic north is from true north here, in degrees. A compass needs this correction, which reaches 10 degrees in some cities. */
export function magneticTurn(place: Point): number {
  try { return Math.round(geomagnetism.model(new Date(), { allowOutOfBoundsModel: true }).point([place.lat, place.lon]).decl * 10) / 10; } catch { return 0; }
}

// ---------- Weather that was really measured ----------
/** One report of an airport, as the Aviation Weather Center gives it. Airports measure every 20 to 60 minutes. */
export interface Report { lat: number; lon: number; obsTime: number; name: string; temp: number | null; dewp: number | null; wspd: number | null; visib: number | string | null; wxString: string | null; cover: string | null }
/** The weather code for the signs in an airport report, or null when nothing falls and the air is clear. */
export function signs(text: string): number | null {
  const all = text.split(" "), has = (...parts: string[]) => all.find(w => parts.some(p => w.includes(p)) && !w.startsWith("VC")), power = (word: string, light: number, normal: number, strong: number) => word.startsWith("-") ? light : word.startsWith("+") ? strong : normal;
  let word;
  if (has("TS")) return has("GR", "GS") ? 96 : 95;
  if (word = has("SHSN", "SHSG")) return power(word, 85, 85, 86);
  if (word = has("SN", "SG", "PL", "IC")) return power(word, 71, 73, 75);
  if (word = has("FZRA", "FZDZ")) return power(word, 66, 66, 67);
  if (word = has("SHRA", "SHGR", "SHGS")) return power(word, 80, 81, 82);
  if (word = has("RA")) return power(word, 61, 63, 65);
  if (word = has("DZ")) return power(word, 51, 53, 55);
  if (has("FG")) return 45;
  if (has("DS", "SS")) return 7;
  if (has("DU", "SA")) return 6;
  if (has("FU")) return 4;
  if (has("HZ")) return 5;
  return has("BR") ? 10 : null;
}
/** Corrects a forecast with what an airport nearby measured. Works without a forecast too. */
export function measured(report: Report, forecast: Weather | null): Weather | null {
  const temp = report.temp ?? forecast?.temp;
  if (typeof temp !== "number") return null;
  const vapour = (t: number) => Math.exp(17.625 * t / (243.04 + t)), sight = typeof report.visib === "number" ? report.visib * 1.609 : /^\d+\+$/.test(String(report.visib)) ? 10 : null;
  // Airports only report clouds that matter to pilots, so high clouds come from the forecast.
  const clouds = ({ FEW: 1, SCT: 2, BKN: 3, OVC: 3 } as Record<string, number>)[report.cover ?? ""] ?? Math.min(3, forecast && forecast.code <= 3 ? forecast.code : forecast ? 2 : 0);
  return {
    high: null, low: null, rain: null, air: null, ...forecast,
    ...(forecast?.high != null && { high: Math.max(forecast.high, temp) }), ...(forecast?.low != null && { low: Math.min(forecast.low, temp) }),
    temp, feels: forecast ? Math.round((forecast.feels + temp - forecast.temp) * 10) / 10 : temp, code: signs(report.wxString ?? "") ?? clouds,
    wind: report.wspd !== null && report.wspd !== undefined ? Math.round(report.wspd * 1.852) : forecast?.wind ?? 0,
    humid: typeof report.dewp === "number" ? Math.min(100, Math.round(100 * vapour(report.dewp) / vapour(temp))) : forecast?.humid ?? 0,
    at: report.obsTime * 1000, station: report.name.split(",")[0].replace("/", " ").slice(0, 40), sight: sight === null ? null : Math.min(10, Math.round(sight * 10) / 10),
  };
}
const NEAR = 35_000, OLD = 100 * 60_000;
async function reportNear(place: Point, now: number): Promise<Report | null> {
  const up = 0.32, side = Math.min(3, up / Math.max(0.1, Math.cos(place.lat * Math.PI / 180))), n = (v: number) => v.toFixed(2);
  const response = await fetch(`https://aviationweather.gov/api/data/metar?format=json&bbox=${n(place.lat - up)},${n(place.lon - side)},${n(place.lat + up)},${n(place.lon + side)}`, { headers: AGENT, signal: AbortSignal.timeout(6000) });
  if (response.status !== 200) return null; // 204 means that no airport is near
  const usable = (await response.json() as Report[]).filter(r => typeof r.temp === "number" && now - r.obsTime * 1000 < OLD && distance(place, r) < NEAR);
  return usable.sort((a, b) => distance(place, a) - distance(place, b))[0] ?? null;
}

/** Big cities for the moments when no city service answers. */
const BIG: City[] = ("Karachi 24.86 67.01 Pakistan|Lahore 31.56 74.35 Pakistan|Faisalabad 31.42 73.08 Pakistan|Rawalpindi 33.6 73.04 Pakistan|Islamabad 33.72 73.04 Pakistan|Multan 30.2 71.46 Pakistan|Gujranwala 32.16 74.19 Pakistan|Sialkot 32.49 74.53 Pakistan|Peshawar 34.01 71.58 Pakistan|Quetta 30.18 66.98 Pakistan|Hyderabad 25.39 68.37 Pakistan|Beijing 39.91 116.4 China|Shanghai 31.22 121.46 China|Zhengzhou 34.76 113.65 China|Guangzhou 23.12 113.25 China|Shenzhen 22.55 114.07 China|Wuhan 30.58 114.27 China|Xi'an 34.26 108.93 China|Chengdu 30.67 104.07 China|Nanjing 32.06 118.78 China|Hangzhou 30.29 120.16 China|Delhi 28.65 77.23 India|Mumbai 19.07 72.88 India|Bengaluru 12.97 77.59 India|Dhaka 23.71 90.41 Bangladesh|Dubai 25.08 55.31 UAE|Riyadh 24.69 46.72 Saudi_Arabia|Jeddah 21.49 39.19 Saudi_Arabia|Istanbul 41.01 28.95 Turkey|Cairo 30.06 31.25 Egypt|Lagos 6.45 3.39 Nigeria|Nairobi -1.28 36.82 Kenya|London 51.51 -0.13 United_Kingdom|Manchester 53.48 -2.24 United_Kingdom|Paris 48.85 2.35 France|Berlin 52.52 13.41 Germany|Madrid 40.42 -3.7 Spain|Rome 41.89 12.51 Italy|Moscow 55.75 37.62 Russia|Toronto 43.71 -79.4 Canada|Chicago 41.85 -87.65 USA|Houston 29.76 -95.36 USA|Sydney -33.87 151.21 Australia|Melbourne -37.81 144.96 Australia|Tokyo 35.69 139.69 Japan|Seoul 37.57 126.98 South_Korea|Singapore 1.29 103.85 Singapore|Jakarta -6.21 106.85 Indonesia|Bangkok 13.75 100.5 Thailand")
  .split("|").map(line => { const [name, lat, lon, region] = line.split(" "); return { name, lat: Number(lat), lon: Number(lon), region: region.replace("_", " ") }; });

export class World {
  private host: Host;
  private weathers = new Map<string, { at: number; weather: Weather }>();
  constructor(host: Host) { this.host = host; }

  /** Cities by name, from Open-Meteo and GeoNames. */
  async cities(query: string): Promise<City[]> {
    if (!this.host.spend("cities", 6000, 10)) throw new UserError("City search is resting until tomorrow.");
    // Nobody can join without a city, so a second service and a short list stand behind the first service.
    const services: (() => Promise<City[]>)[] = [
      async () => ((await load(`https://geocoding-api.open-meteo.com/v1/search?count=7&name=${encodeURIComponent(query)}`, 5000)).results ?? []).map((r: any) => ({ name: r.name, lat: r.latitude, lon: r.longitude, region: some(r.admin1, r.country).join(", ") })),
      async () => (await load(`https://photon.komoot.io/api/?limit=7&lang=en&layer=city&q=${encodeURIComponent(query)}`, 8000)).features.filter((f: any) => f.properties.name).map((f: any) => ({ name: String(f.properties.name).slice(0, 60), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], region: some(f.properties.state, f.properties.country).join(", ") })),
    ];
    for (const service of services) try { const found = await service(); if (found.length) return found; } catch { /* ask the next one */ }
    return BIG.filter(c => c.name.toLowerCase().startsWith(query.toLowerCase())).slice(0, 7);
  }
  /** Streets and buildings, from OpenStreetMap. Its search allows one question per second for the whole app. */
  async addresses(query: string): Promise<Address[]> {
    if (!this.host.spend("addresses", 3000, 5)) throw new UserError("Address search is resting until tomorrow.");
    const photon = async () => (await load(`https://photon.komoot.io/api/?limit=6&lang=en&q=${encodeURIComponent(query)}`, 12_000)).features.map((f: any) => this.fromPhoton(f));
    try {
      this.host.limit("nominatim", 1, 1);
      const found = await load(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=en&q=${encodeURIComponent(query)}`);
      if (found.length) return found.map((r: any) => ({ address: String(r.display_name).slice(0, 200), lat: Number(r.lat), lon: Number(r.lon) }));
    } catch { /* busy, so ask the other service */ }
    try { return await photon(); } catch { throw new UserError("The address search did not answer. Try again in a moment.", 503); }
  }
  private fromPhoton(f: any): Address {
    const p = f.properties, street = p.street && p.housenumber ? `${p.housenumber} ${p.street}` : p.street;
    return { address: some(p.name, street, p.district, p.city, p.state, p.country).join(", ").slice(0, 200), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
  }
  /** The city and address at a position. The city gets the position of its centre, so it says nothing about the street. */
  async around(here: Point): Promise<{ city: City | null; address: Address }> {
    if (!this.host.spend("addresses", 3000, 5)) throw new UserError("Address search is resting until tomorrow.");
    const at = `lat=${here.lat.toFixed(5)}&lon=${here.lon.toFixed(5)}`, blur = (n: number) => Math.round(n * 10) / 10;
    const services: (() => Promise<{ name: string; region: string; address: string }>)[] = [
      async () => {
        this.host.limit("nominatim", 1, 1);
        const { address: p, display_name } = await load(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=en&${at}`);
        // In China the "city" can be a district, and then the real city comes next in the full name.
        const parts = String(display_name).split(", "), first = p.city ?? p.town ?? p.village ?? p.municipality ?? p.county ?? p.state, name = / District$/.test(first) ? parts[parts.indexOf(first) + 1] ?? first : first;
        return { name, region: some(p.state, p.country).join(", "), address: String(display_name).slice(0, 200) };
      },
      async () => {
        const f = (await load(`https://photon.komoot.io/reverse?lang=en&${at}`, 12_000)).features[0], p = f.properties;
        return { name: p.city ?? p.town ?? p.county ?? p.state ?? p.name, region: some(p.state, p.country).join(", "), address: this.fromPhoton(f).address };
      },
    ];
    for (const service of services) try {
      const found = await service();
      if (!found.name) continue;
      const near = (await this.cities(found.name).catch(() => [])).find(c => distance(c, here) < 80_000);
      return { city: near ?? { name: found.name, region: found.region, lat: blur(here.lat), lon: blur(here.lon) }, address: { address: found.address, ...here } };
    } catch { /* ask the next one */ }
    // The position itself is known, so only its name is missing.
    const address = { address: `Position ${here.lat.toFixed(4)}, ${here.lon.toFixed(4)}`, ...here }, big = BIG.map(city => ({ city, far: distance(city, here) })).sort((a, b) => a.far - b.far)[0];
    return { city: big.far < 40_000 ? big.city : null, address };
  }

  /** The weather now at each place, in the same order. Null where it is not known. An airport nearby has the last word, because it measures. */
  async weather(places: Point[]): Promise<(Weather | null)[]> {
    const spot = (p: Point) => `${p.lat.toFixed(1)},${p.lon.toFixed(1)}`, now = Date.now(), fresh = (key: string) => { const old = this.weathers.get(key); return old && now - old.at < WEATHER_AGE ? old : null; };
    const missing = [...new Set(places.map(spot))].filter(key => !fresh(key)).slice(0, 50);
    if (missing.length && missing.every(() => this.host.spend("weather", 6000, 10))) {
      const lat = missing.map(k => k.split(",")[0]).join(), lon = missing.map(k => k.split(",")[1]).join(), many = (data: any): any[] => Array.isArray(data) ? data : [data];
      const [sky, air, reports] = await Promise.all([
        load(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code,precipitation_probability,is_day&forecast_hours=13&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&forecast_days=4&timezone=auto&timeformat=unixtime`, 9000).then(many, () => []),
        load(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi`, 9000).then(many, () => []),
        Promise.all(missing.map((key, i) => i < 12 ? reportNear({ lat: Number(key.split(",")[0]), lon: Number(key.split(",")[1]) }, now).catch(() => null) : null))]);
      if (this.weathers.size > 5000) this.weathers.clear();
      missing.forEach((key, i) => {
        const c = sky[i]?.current, d = sky[i]?.daily, h = sky[i]?.hourly, quality = air[i]?.current?.us_aqi ?? null;
        const forecast: Weather | null = typeof c?.temperature_2m !== "number" ? null : {
          temp: c.temperature_2m, feels: c.apparent_temperature, code: c.weather_code, wind: c.wind_speed_10m, humid: c.relative_humidity_2m, at: c.time * 1000, station: null, sight: null,
          high: d?.temperature_2m_max?.[0] ?? null, low: d?.temperature_2m_min?.[0] ?? null, rain: d?.precipitation_probability_max?.[0] ?? null, air: quality,
          hours: (h?.time ?? []).slice(1).map((time: number, k: number): Hour => ({ at: time * 1000, temp: h.temperature_2m[k + 1], code: h.weather_code[k + 1], rain: h.precipitation_probability?.[k + 1] ?? null, dark: !h.is_day[k + 1] })),
          days: (d?.time ?? []).slice(1).map((time: number, k: number): Day => ({ at: time * 1000, high: d.temperature_2m_max[k + 1], low: d.temperature_2m_min[k + 1], code: d.weather_code[k + 1], rain: d.precipitation_probability_max?.[k + 1] ?? null })),
        };
        const report = reports[i], weather = report ? measured(report, forecast) : forecast;
        if (weather) this.weathers.set(key, { at: now, weather: { ...weather, air: quality } });
      });
    }
    return places.map(p => fresh(spot(p))?.weather ?? null);
  }
}

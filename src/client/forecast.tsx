/** Everything about the weather of one person: now, the next hours and the next days. */
import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import type { User, Weather } from "../shared/types.ts";
import { ask, me, online } from "./store.ts";
import { Clock, Icon, Modal, Sky } from "./ui.tsx";
import { airWord, degrees, fahrenheit, looks, setUnits, source, weathers } from "./weather.ts";

const hourName = (at: number, tz: string) => new Intl.DateTimeFormat(undefined, { hour: "numeric", timeZone: tz }).format(at);
const dayName = (at: number, tz: string) => new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: tz }).format(at);
const wet = (code: number) => code >= 51;
/** One sentence that helps to decide something, such as taking an umbrella. */
function advice(w: Weather, tz: string): string | null {
  const next = w.hours?.find(h => wet(h.code) && (h.rain ?? 100) >= 40), dry = w.hours?.find(h => !wet(h.code));
  if (wet(w.code)) return dry ? `It should stop around ${hourName(dry.at, tz)}.` : "It goes on for the next 12 hours.";
  if (next) return `${looks({ ...w, code: next.code }).word} is likely from ${hourName(next.at, tz)}.`;
  if (w.sight !== null && w.sight < 1) return "Very hard to see far. Take care on the road.";
  if (w.air !== null && w.air > 150) return "The air is unhealthy. A mask helps outside.";
  return w.hours?.length ? "No rain is expected in the next 12 hours." : null;
}
export function Forecast({ user, onClose }: { user: User; onClose(): void }) {
  const own = user.id === me.value!.id, full = useSignal<Weather | null>(weathers.value[user.id] ?? null), failed = useSignal(false);
  useEffect(() => { if (online.value) ask<Weather | null>("forecast", { userId: user.id }).then(w => { if (w) full.value = w; else failed.value = true; }, () => { failed.value = true; }); }, [online.value, user.id]);
  const w = full.value, look = w && looks(w), hours = w?.hours ?? [], all = hours.map(h => h.temp), low = Math.min(...all), span = Math.max(1, Math.max(...all) - low), f = fahrenheit();
  return (
    <Modal title={own ? "Your weather" : `Weather for ${user.name}`} onClose={onClose} class="forecast">
      <Sky tz={user.tz} weather={look?.effect} class="forecast-now"><span>{user.place?.name}, <Clock tz={user.tz} /></span>
        {w && look ? <><b><Icon name={look.icon} size={40} /> {degrees(w.temp)}</b><strong>{look.word}, feels like {degrees(w.feels, false)}</strong></> : <strong>{failed.value ? "No weather report right now. Try again in a few minutes." : "Looking outside…"}</strong>}</Sky>
      {w && <>
        {advice(w, user.tz) && <p class="advice">{advice(w, user.tz)}</p>}
        {hours.length > 0 && <ol class="hours" aria-label="The next 12 hours">{hours.map(h => <li key={h.at}><small>{hourName(h.at, user.tz)}</small><i style={{ "--up": (h.temp - low) / span }}><b>{degrees(h.temp, false)}</b><Icon name={looks({ ...w, code: h.code }, h.dark).icon} size={20} /></i><small>{h.rain !== null && h.rain >= 10 ? `${h.rain}%` : ""}</small></li>)}</ol>}
        <dl class="facts">
          {w.high !== null && w.low !== null && <><dt>Today</dt><dd>{degrees(w.low, false)} to {degrees(w.high)}</dd></>}
          {w.rain !== null && <><dt>Chance of rain today</dt><dd>{w.rain}%</dd></>}
          <dt>Wind</dt><dd>{Math.round(w.wind)} km/h</dd><dt>Humidity</dt><dd>{w.humid}%</dd>
          {w.sight !== null && <><dt>You can see</dt><dd>{w.sight >= 10 ? "10 km or more" : `${w.sight} km`}</dd></>}
          {w.air !== null && <><dt>Air quality</dt><dd>{airWord(w.air)} ({w.air})</dd></>}
        </dl>
        {!!w.days?.length && <ul class="days">{w.days.map(d => <li key={d.at}><span>{dayName(d.at + 43_200_000, user.tz)}</span><Icon name={looks({ ...w, code: d.code }).icon} size={20} /><span>{looks({ ...w, code: d.code }).word}{d.rain !== null && d.rain >= 20 && `, ${d.rain}%`}</span><b>{degrees(d.low, false)} to {degrees(d.high, false)}</b></li>)}</ul>}
        <div class="forecast-foot"><p class="fine">{source(w)}.{w.station && " Hours and days come from Open-Meteo."}</p>
          <span class="chips" role="group" aria-label="Unit"><button type="button" aria-pressed={!f} onClick={() => setUnits("c")}>°C</button><button type="button" aria-pressed={f} onClick={() => setUnits("f")}>°F</button></span></div>
      </>}
    </Modal>
  );
}
/** The own weather in one line. It opens the rest. */
export function MyWeather() {
  const open = useSignal(false), user = me.value!, w = weathers.value[user.id], look = w && looks(w);
  if (!w || !look || !user.place) return null;
  return <><button type="button" class="my-weather" onClick={() => { open.value = true; }}><Sky tz={user.tz} weather={look.effect}><Icon name={look.icon} size={30} /><b>{degrees(w.temp)}</b><span><strong>{look.word} in {user.place.name}</strong><small>{source(w)}</small></span></Sky></button>
    {open.value && <Forecast user={user} onClose={() => { open.value = false; }} />}</>;
}

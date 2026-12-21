/** Choosing a city, a full address and a language. Used when joining and on the Me page. */
import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { LANGUAGES } from "../shared/languages.ts";
import type { Address, City, Place } from "../shared/types.ts";
import { http } from "./store.ts";
import { Icon } from "./ui.tsx";

/** One reading of this phone's position. It is asked for only after a tap. */
export function position(exact = true): Promise<{ lat: number; lon: number; acc: number }> {
  return new Promise((done, fail) => {
    if (!navigator.geolocation) return fail(new Error("This browser cannot read your location."));
    navigator.geolocation.getCurrentPosition(({ coords }) => done({ lat: coords.latitude, lon: coords.longitude, acc: Math.round(coords.accuracy) }), error => fail(new Error(
      error.code === 1 ? "Allow location for ChatPilot in your browser's settings, or type it instead." : "Your position could not be found. Type it instead.")), { enableHighAccuracy: exact, maximumAge: 0, timeout: 20_000 });
  });
}
const around = async () => { const here = await position(); return http<{ city: City | null; address: Address }>("places", { lat: here.lat, lon: here.lon }); };

function Picked({ icon, title, detail, change }: { icon: "pin" | "home"; title: string; detail?: string; change(): void }) {
  return <div class="picked"><Icon name={icon} size={20} /><span><b>{title}</b>{detail && <small>{detail}</small>}</span><button type="button" class="link" onClick={change}>Change</button></div>;
}

export function CityPicker({ value, onPick, label = "City where you live" }: { value: Place | null; onPick(city: Place): void; label?: string }) {
  const query = useSignal(""), found = useSignal<City[] | null>(null), busy = useSignal(""), problem = useSignal(""), open = useSignal(!value);
  useEffect(() => {
    const wanted = query.value.trim();
    problem.value = "";
    if (wanted.length < 2) { found.value = null; return; }
    const timer = setTimeout(() => {
      busy.value = "search";
      http<City[]>("places", { kind: "city", query: wanted }).then(list => { if (query.value.trim() === wanted) found.value = list; }, error => { if (query.value.trim() === wanted) problem.value = error.message; })
        .finally(() => { if (query.value.trim() === wanted) busy.value = ""; });
    }, 350);
    return () => clearTimeout(timer);
  }, [query.value]);
  const pick = (city: City) => { onPick(city); query.value = ""; found.value = null; open.value = false; };
  const locate = async () => { busy.value = "locate"; problem.value = ""; try { const { city } = await around(); if (city) pick(city); else problem.value = "Your city was not found. Type it instead."; } catch (error) { problem.value = (error as Error).message; } busy.value = ""; };
  if (value && !open.value) return <div class="field"><span>{label}</span><Picked icon="pin" title={value.name} detail={value.region} change={() => { open.value = true; }} /></div>;
  return (
    <div class="field"><label><span>{label}</span><input type="search" value={query.value} maxLength={60} placeholder="Type your city" autoComplete="off" onInput={e => { query.value = e.currentTarget.value; }} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (found.value?.[0]) pick(found.value[0]); } }} /></label>
      {found.value && (found.value.length ? <ul class="cities">{found.value.map(city => <li key={`${city.lat},${city.lon}`}><button type="button" onClick={() => pick(city)}><b>{city.name}</b> <small>{city.region}</small></button></li>)}</ul> : <p class="fine">That city was not found. Try the English spelling, or the nearest big city.</p>)}
      {busy.value === "search" && !found.value && <p class="fine" role="status">Searching…</p>}
      {problem.value && <p class="form-error" role="alert">{problem.value}</p>}
      <button type="button" class="link locate" disabled={busy.value === "locate"} onClick={locate}><Icon name="pin" size={18} /> {busy.value === "locate" ? "Finding your city…" : "Use my location"}</button></div>
  );
}

export function AddressPicker({ value, near, locate = "I am at home now, use my location", onPick }: { value: Address | null; near?: string; locate?: string; onPick(address: Address): void }) {
  const query = useSignal(""), found = useSignal<Address[] | null>(null), busy = useSignal(false), problem = useSignal(""), open = useSignal(!value);
  const work = async (load: () => Promise<Address[]>) => { busy.value = true; problem.value = ""; try { found.value = await load(); } catch (error) { problem.value = (error as Error).message; } busy.value = false; };
  const search = () => { const typed = query.value.trim(); if (typed.length > 2) work(() => http<Address[]>("places", { kind: "address", query: near && !typed.toLowerCase().includes(near.toLowerCase()) ? `${typed}, ${near}` : typed })); };
  if (value && !open.value) return <Picked icon="home" title={value.address} change={() => { open.value = true; }} />;
  return <>
    <div class="inline"><input type="search" value={query.value} maxLength={160} placeholder="Street, house number, building" aria-label="Full address" autoComplete="street-address" onInput={e => { query.value = e.currentTarget.value; }} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); search(); } }} />
      <button type="button" class="plain" disabled={busy.value || query.value.trim().length < 3} onClick={search}>Search</button></div>
    {busy.value && <p class="fine" role="status">Searching…</p>}
    {found.value && !busy.value && (found.value.length ? <ul class="cities">{found.value.map(a => <li key={`${a.lat},${a.lon}`}><button type="button" onClick={() => { onPick(a); found.value = null; query.value = ""; open.value = false; }}>{a.address}</button></li>)}</ul> : <p class="fine">That address was not found. Try only the street, or the name of a place nearby.</p>)}
    {problem.value && <p class="form-error" role="alert">{problem.value}</p>}
    <button type="button" class="link locate" disabled={busy.value} onClick={() => work(async () => [(await around()).address])}><Icon name="pin" size={18} /> {locate}</button>
  </>;
}

export const LanguageSelect = ({ value, onPick, label, none }: { value: string; onPick(code: string): void; label: string; none?: string }) => (
  <label class="field"><span>{label}</span><select value={value} onChange={e => onPick(e.currentTarget.value)}>
    {none && <option value="">{none}</option>}{LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.own === l.name ? l.name : `${l.own} (${l.name})`}</option>)}</select></label>
);

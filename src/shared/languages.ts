/** The languages people can read their messages in, and rules that decide whether a message needs translating. */
type Script = "Latin" | "Arabic" | "Han" | "Japanese" | "Hangul" | "Devanagari" | "Bengali" | "Cyrillic" | "Thai" | "Gurmukhi" | "Tamil" | "Hebrew" | "Greek";
export interface Language { code: string; name: string; own: string; ask: string; script: Script; rtl?: boolean }
const list: [code: string, name: string, own: string, script: Script, ask?: string][] = [
  ["en", "English", "English", "Latin"], ["ur", "Urdu", "اردو", "Arabic", "Urdu (in Urdu script)"], ["ur-Latn", "Roman Urdu", "Roman Urdu", "Latin", "Roman Urdu (Urdu in Latin letters, the way people text)"],
  ["zh", "Chinese, Simplified", "简体中文", "Han", "Simplified Chinese"], ["zh-TW", "Chinese, Traditional", "繁體中文", "Han", "Traditional Chinese (Taiwan)"],
  ["hi", "Hindi", "हिन्दी", "Devanagari"], ["ar", "Arabic", "العربية", "Arabic"], ["fa", "Persian", "فارسی", "Arabic"], ["ps", "Pashto", "پښتو", "Arabic"], ["pa", "Punjabi", "ਪੰਜਾਬੀ", "Gurmukhi"],
  ["bn", "Bengali", "বাংলা", "Bengali"], ["ta", "Tamil", "தமிழ்", "Tamil"], ["tr", "Turkish", "Türkçe", "Latin"], ["id", "Indonesian", "Bahasa Indonesia", "Latin"], ["ms", "Malay", "Bahasa Melayu", "Latin"],
  ["ja", "Japanese", "日本語", "Japanese"], ["ko", "Korean", "한국어", "Hangul"], ["th", "Thai", "ไทย", "Thai"], ["vi", "Vietnamese", "Tiếng Việt", "Latin"], ["ru", "Russian", "Русский", "Cyrillic"], ["uk", "Ukrainian", "Українська", "Cyrillic"],
  ["fr", "French", "Français", "Latin"], ["de", "German", "Deutsch", "Latin"], ["es", "Spanish", "Español", "Latin"], ["pt", "Portuguese", "Português", "Latin"], ["it", "Italian", "Italiano", "Latin"],
  ["nl", "Dutch", "Nederlands", "Latin"], ["pl", "Polish", "Polski", "Latin"], ["el", "Greek", "Ελληνικά", "Greek"], ["he", "Hebrew", "עברית", "Hebrew"], ["sw", "Swahili", "Kiswahili", "Latin"],
];
export const LANGUAGES: Language[] = list.map(([code, name, own, script, ask = name]) => ({ code, name, own, script, ask, rtl: script === "Arabic" || script === "Hebrew" }));
export const language = (code: string) => LANGUAGES.find(l => l.code === code);
/** The closest language to what a browser or phone is set to. */
export function closest(tags: readonly string[]): string {
  for (const tag of tags) {
    if (/^zh-(TW|HK|MO|Hant)/i.test(tag)) return "zh-TW";
    const found = language(tag.split("-")[0].toLowerCase());
    if (found) return found.code;
  }
  return "en";
}

const LETTERS: Record<Script, RegExp> = {
  Latin: /\p{Script=Latin}/gu, Arabic: /\p{Script=Arabic}/gu, Han: /\p{Script=Han}/gu, Japanese: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu, Hangul: /\p{Script=Hangul}/gu,
  Devanagari: /\p{Script=Devanagari}/gu, Bengali: /\p{Script=Bengali}/gu, Cyrillic: /\p{Script=Cyrillic}/gu, Thai: /\p{Script=Thai}/gu, Gurmukhi: /\p{Script=Gurmukhi}/gu, Tamil: /\p{Script=Tamil}/gu,
  Hebrew: /\p{Script=Hebrew}/gu, Greek: /\p{Script=Greek}/gu,
};
export const LINK = /https?:\/\/[^\s<>"]+[^\s<>".,!?)\]]/g;
export const HANDLE = /@[a-z0-9_]{3,20}/gi;
const bare = (text: string) => text.replace(LINK, " ").replace(HANDLE, " ");
const count = (text: string, rule: RegExp) => text.match(rule)?.length ?? 0;
/** Which part of the letters, from 0 to 1, is written the way this language is. Null when there are no letters. */
export function share(text: string, code: string): number | null {
  const clean = bare(text), all = count(clean, /\p{L}/gu), script = language(code)?.script;
  return all && script ? count(clean, LETTERS[script]) / all : null;
}
/** `from` is the language the sender reads, which hints at what they write. It may be unknown. */
export function needsTranslation(text: string, from: string, to: string): boolean {
  const there = language(to), part = share(text, to);
  if (!there || part === null) return false;
  const fits = part >= 0.5;
  // Two people with the same language understand each other, also when they mix in some English.
  if (from === to) return !fits && share(text, "en")! < 0.5;
  if (!fits) return true;
  return there.script === "Latin" || there.script === "Arabic" || there.script === "Cyrillic" || there.script === "Japanese" || (there.script === "Han" && from.startsWith("zh"));
}

/** Plain rules that warn about common scams. Nothing here is sent anywhere. Add words to the lists to teach it more. */

// Asking for money, in English, Roman Urdu, Urdu and Chinese.
const ASKS = [
  /\b(send|lend|loan|transfer|wire|give|pay)\b.{0,25}\b(me|us)?\b.{0,25}(\bmoney\b|\bcash\b|\bfunds?\b|\bamount\b|\brs\.?\b|\brupees\b|\bpkr\b|\brmb\b|\byuan\b|\bdollars?\b|[$€£¥₹]|\d{3,})/i,
  /\bneed\b.{0,25}(\bmoney\b|\bcash\b|\bloan\b|\brupees\b|[$€£¥₹]\s?\d|\d{3,}\s?(rs|pkr|rmb|yuan|dollars))/i,
  /\b(buy|send|get)\b.{0,20}\bgift ?cards?\b/i,
  /\b(send|share|tell|give)\b.{0,20}\b(otp|verification code|pin code|bank details|account number|card number)\b/i,
  /\b(pai?s[aey]+|paise|raqam|rupay|rupees?)\b.{0,30}\b(bhej|bhejo|bhejna|bhej ?do|transfer|de ?do|dedo|dena|chah?iye|udhar)\b/i,
  /\b(bhej|bhejo|bhej ?do|udhar|transfer)\b.{0,30}\b(pai?s[aey]+|paise|raqam|rupay|rupees?)\b/i,
  /\b(easypaisa|jazzcash)\b.{0,30}\b(bhej|kar|karo|send|transfer)/i,
  /(پیسے|رقم|روپے).{0,30}(بھیج|دے دو|چاہی|ادھار)/, /(借|转|打|汇)(我|点|给我|一下)?.{0,6}(钱|款|账|\d{3,})/,
];
// The same words often appear when nothing is being asked for.
const HARMLESS = [
  /\b(i|we|already|just)\s+(have\s+)?(sent|paid|transferred|gave|received|got)\b/i, /\b(thanks|thank you|shukriya)\b.{0,30}\b(money|paise|paisay)\b/i,
  /\b(bhej diye?|bhej diya|mil gaye?|mil gaya)\b/i, /\bdid you (get|receive|send)\b/i, /\b(don'?t|do not|never|no need to|mat)\b.{0,15}\b(send|pay|transfer|give|bhej\w*)\b/i,
];
/** True when a message looks like a request for money or for a secret code. */
export const asksForMoney = (text: string) => text.length < 2000 && ASKS.some(rule => rule.test(text)) && !HARMLESS.some(rule => rule.test(text));

// Letters that look alike in different alphabets, and digits used as letters.
const ALIKE: Record<string, string> = { а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", і: "i", ӏ: "l", ѕ: "s", ԁ: "d", һ: "h", α: "a", ο: "o", ν: "v", ρ: "p", ι: "i", "0": "o", "1": "l", "3": "e", "5": "s", "|": "l" };
/** A name reduced to how it looks, so "Ahmed", "AHMED" and "Аhmеd" with Russian letters are the same. */
export const looksLike = (name: string) => [...name.normalize("NFKD").toLowerCase()].map(c => ALIKE[c] ?? c).join("").replace(/[^\p{L}\p{N}]/gu, "").replace(/i/g, "l");

const SIGNS = [..."🐶🐱🐭🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🐔🐧🦉🐴🐝🦋🐌🐞🐢🐙🦀🐠🐬🐳🐊🐘🍎🍋🍌🍉🍇🍓🍍🥕🌽🍄🌵🌲🌻🌈🔥🚗🚀🚲🎈🎁🎸🎺🔑🔔🏀👑🌙🏠📚💄🎩👓🧦🚪"];
/** A short code made from the keys of both phones. If someone sits between the two, each phone gets a different one. */
export async function callCode(callId: string, keys: string[]): Promise<string> {
  const text = [callId, ...keys.map(key => key.toUpperCase()).sort()].join("|"), hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return `${[...hash.slice(0, 3)].map(byte => SIGNS[byte % SIGNS.length]).join(" ")} ${String(hash[3] % 100).padStart(2, "0")}`;
}

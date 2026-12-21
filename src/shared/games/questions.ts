/** Questions that need no internet: a list of facts, and word questions made from the dictionary of the app. */
import type { Question, Quiz, Words } from "./rounds.ts";
import { pick, shuffle, type TopicId } from "./types.ts";
import { COUNT, word } from "./words.ts";

/** Topic, question, right answer, three wrong ones. */
export const FACTS = `Geography|Which is the largest ocean?|Pacific Ocean|Atlantic Ocean|Indian Ocean|Arctic Ocean
Geography|Which river flows through Cairo?|Nile|Amazon|Indus|Danube
Geography|What is the capital of Australia?|Canberra|Sydney|Melbourne|Perth
Geography|What is the capital of Canada?|Ottawa|Toronto|Vancouver|Montreal
Geography|What is the capital of Turkey?|Ankara|Istanbul|Izmir|Antalya
Geography|Which country has the most people?|India|China|United States|Indonesia
Geography|Which country has the largest area?|Russia|Canada|China|Brazil
Geography|In which country is the city of Lahore?|Pakistan|India|Bangladesh|Iran
Geography|Which desert is the largest hot desert?|Sahara|Gobi|Thar|Kalahari
Geography|On which continent is Egypt's capital?|Africa|Asia|Europe|South America
Geography|Which mountain is the second highest in the world?|K2|Kilimanjaro|Mont Blanc|Denali
Geography|Which is the longest river in China?|Yangtze|Yellow River|Pearl River|Mekong
Geography|Which sea lies between Europe and Africa?|Mediterranean Sea|Black Sea|Red Sea|Baltic Sea
Science & Nature|Which planet is closest to the Sun?|Mercury|Venus|Mars|Earth
Science & Nature|Which planet is the largest?|Jupiter|Saturn|Neptune|Earth
Science & Nature|What do plants take in from the air to make food?|Carbon dioxide|Oxygen|Nitrogen|Helium
Science & Nature|How many bones does an adult human have?|206|150|300|412
Science & Nature|At what temperature does water boil at sea level?|100 °C|90 °C|80 °C|120 °C
Science & Nature|Which gas makes up most of the air?|Nitrogen|Oxygen|Carbon dioxide|Hydrogen
Science & Nature|What is the hardest natural material?|Diamond|Iron|Gold|Granite
Science & Nature|What is the chemical formula of water?|H₂O|CO₂|O₂|NaCl
Science & Nature|Which organ pumps blood through the body?|Heart|Liver|Lungs|Kidney
Science & Nature|About how long does light from the Sun need to reach the Earth?|8 minutes|8 seconds|8 hours|8 days
Science & Nature|Which metal is liquid at room temperature?|Mercury|Iron|Silver|Lead
Animals|Which animal is the fastest on land?|Cheetah|Lion|Horse|Ostrich
Animals|How many legs does a spider have?|8|6|10|12
Animals|Which is the largest animal that has ever lived?|Blue whale|African elephant|Giraffe|Great white shark
Animals|Which of these birds cannot fly?|Penguin|Eagle|Parrot|Swallow
Animals|How many hearts does an octopus have?|3|1|2|8
Animals|What does a panda mostly eat?|Bamboo|Fish|Honey|Grass
Animals|Which of these animals is a mammal?|Dolphin|Shark|Tuna|Octopus
Animals|What does a caterpillar become?|Butterfly|Beetle|Spider|Bee
Animals|Which animal has the longest neck?|Giraffe|Camel|Ostrich|Swan
History|Which country gave the Statue of Liberty to the United States?|France|United Kingdom|Spain|Italy
History|Who was the first person to walk on the Moon?|Neil Armstrong|Yuri Gagarin|Buzz Aldrin|John Glenn
History|In which year did the Second World War end?|1945|1918|1939|1950
History|Which country did paper come from?|China|Egypt|Greece|India
History|In which year did Pakistan become independent?|1947|1940|1956|1971
History|Who built the Taj Mahal?|Shah Jahan|Akbar|Babur|Aurangzeb
History|Which empire built the Colosseum?|Roman Empire|Ottoman Empire|Persian Empire|Mongol Empire
History|Who was the first person in space?|Yuri Gagarin|Neil Armstrong|Valentina Tereshkova|Laika
History|In which city did the Titanic's first journey begin?|Southampton|New York|Liverpool|Dublin
Mathematics|What is 12 × 12?|144|124|132|156
Mathematics|How many sides does a hexagon have?|6|5|7|8
Mathematics|What is the next prime number after 7?|11|9|13|10
Mathematics|What is 15% of 200?|30|15|20|35
Mathematics|How many degrees do the angles of a triangle add up to?|180|90|270|360
Mathematics|What is the square root of 81?|9|8|7|18
Computers|How many bits are in one byte?|8|4|16|10
Computers|What does CPU stand for?|Central Processing Unit|Computer Power Unit|Central Program Utility|Core Processing Union
Computers|Which of these is a programming language?|Python|Photoshop|Firefox|Android
Computers|Which number system uses only 0 and 1?|Binary|Decimal|Hexadecimal|Octal
Computers|Which of these is an operating system?|Linux|Chrome|Java|Excel
Computers|What does the "www" in a web address stand for?|World Wide Web|World Web Window|Wide World Wire|Web Without Wires
Sports|How many players of one football team are on the field?|11|9|10|12
Sports|How often are the Summer Olympic Games held?|Every 4 years|Every 2 years|Every 3 years|Every 5 years
Sports|How many balls are in one over in cricket?|6|5|8|10
Sports|In which sport do players hit a shuttlecock?|Badminton|Tennis|Squash|Table tennis
Sports|How many rings are on the Olympic flag?|5|4|6|7
Sports|Which country won the Cricket World Cup in 1992?|Pakistan|England|Australia|India
Sports|In which sport can you score a slam dunk?|Basketball|Volleyball|Handball|Hockey`.split("\n").map(line => { const [topic, q, ...a] = line.split("|"); return { topic, q, a }; });

/** The topics a host can choose, and the names the questions carry. */
export const BELONGS: Record<TopicId, string[]> = {
  mix: [], world: ["Geography"], science: ["Science & Nature", "Science"], animals: ["Animals"], history: ["History"], sport: ["Sports", "Sport"], tech: ["Computers", "Mathematics"], words: [], photos: [],
};
export const fits = (topic: string, wanted: TopicId) => wanted === "mix" || BELONGS[wanted].includes(topic);

// ---------- What does this word mean? ----------
const SPOKEN = ["en", "ur", "ur-Latn", "zh", "hi", "ar"];
const ASK: Record<string, (language: string, word: string) => string> = {
  en: (l, w) => `What does this ${l} word mean?  ${w}`, ur: (l, w) => `اس ${l} لفظ کا کیا مطلب ہے؟  ${w}`, "ur-Latn": (l, w) => `Is ${l} lafz ka kya matlab hai?  ${w}`,
  zh: (l, w) => `这个${l}单词是什么意思？  ${w}`, hi: (l, w) => `इस ${l} शब्द का क्या मतलब है?  ${w}`, ar: (l, w) => `ما معنى هذه الكلمة ${l}؟  ${w}`,
};
const NAMES: Record<string, string[]> = {
  ur: ["Urdu", "اردو", "Urdu", "乌尔都语", "उर्दू", "الأردية"], zh: ["Chinese", "چینی", "Chinese", "中文", "चीनी", "الصينية"], hi: ["Hindi", "ہندی", "Hindi", "印地语", "हिन्दी", "الهندية"], ar: ["Arabic", "عربی", "Arabic", "阿拉伯语", "अरबी", "العربية"],
};
const plain = (lang: string) => lang === "zh-TW" ? "zh" : lang;
/** A question and the same question in the players' languages. Nobody is asked about a word of their own language when that can be avoided. */
export function wordQuestion(langs: string[], used: Set<number>): { question: Omit<Question, "right">; tr: Record<string, Words> } {
  const own = new Set(langs.map(plain).flatMap(l => l === "ur-Latn" ? ["ur", "hi"] : l === "ur" ? ["ur"] : [l])), free = Object.keys(NAMES).filter(l => !own.has(l)), foreign = pick(free.length ? free : Object.keys(NAMES));
  for (;;) {
    const four = shuffle(Array.from({ length: COUNT }, (_, i) => i)).filter(i => !used.has(i)).slice(0, 4);
    if (four.length < 4) { used.clear(); continue; }
    if (SPOKEN.some(l => new Set(four.map(i => word(i, l))).size < 4)) continue; // two of them share a word somewhere
    used.add(four[0]);
    const inside = (lang: string): Words => ({ q: ASK[lang](NAMES[foreign][SPOKEN.indexOf(lang)], word(four[0], foreign)), a: four.map(i => word(i, lang)) });
    return { question: { topic: `${NAMES[foreign][0]} words`, ...inside("en") }, tr: Object.fromEntries(langs.filter(l => l !== "en" && SPOKEN.includes(plain(l))).map(l => [l, inside(plain(l))])) };
  }
}
/** Mixes the answers of each question, in the same way for every language. The right one comes first in the lists. */
export function mixUp(list: { question: Omit<Question, "right">; tr: Record<string, Words> }[], langs: string[]): Pick<Quiz, "questions" | "tr"> {
  const orders = list.map(() => shuffle([0, 1, 2, 3])), mixed = (a: string[], i: number) => orders[i].map(k => a[k]);
  return {
    questions: list.map(({ question }, i) => ({ ...question, a: mixed(question.a, i), right: orders[i].indexOf(0) })),
    tr: Object.fromEntries(langs.map(lang => [lang, list.map(({ tr }, i) => tr[lang] ? { q: tr[lang].q, a: mixed(tr[lang].a, i) } : null)])),
  };
}
/** A whole quiz without any server. The facts are in English, the word questions in the player's language. */
export function ownQuiz(topic: TopicId, rounds: number, lang: string): Pick<Quiz, "questions" | "tr"> {
  const used = new Set<number>(), facts = topic === "words" ? [] : shuffle(FACTS.filter(f => fits(f.topic, topic))), langs = lang && lang !== "en" ? [lang] : [];
  return mixUp(shuffle(Array.from({ length: rounds }, (_, i) => topic === "mix" && i % 4 === 3 || !facts.length ? wordQuestion(langs, used) : { question: facts.pop()!, tr: {} })), langs);
}

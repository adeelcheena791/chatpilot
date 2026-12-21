import { city } from "./city.ts";
import { ludo } from "./ludo.ts";
import { race } from "./race.ts";
import { quiz } from "./rounds.ts";
import type { GameId, Rules } from "./types.ts";
export const RULES = { ludo, race, city, quiz } as Record<GameId, Rules<any>>;
export * from "./types.ts";

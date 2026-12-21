/** Shapes shared by the server and the browser. */
import type { GameId, Kind, TopicId } from "./games/types.ts";

export interface Place { name: string; lat: number; lon: number; region?: string; /** Only guessed from the time zone. */ guess?: boolean }
export type City = Place & { region: string };
export interface Address { address: string; lat: number; lon: number }
/** Degrees Celsius, km/h and percent. `code` is the weather code of the World Meteorological Organization, `air` the US air quality index. */
export interface Weather {
  temp: number; feels: number; code: number; wind: number; humid: number; high: number | null; low: number | null; rain: number | null; air: number | null;
  /** When this was measured or calculated, and the airport that measured it. Without an airport nearby it comes from the forecast. */
  at: number; station: string | null;
  /** How far people can see, in km. Only airports measure it. */
  sight: number | null;
  /** The next hours and days. Only sent for one or two people at a time. */
  hours?: Hour[]; days?: Day[];
}
export interface Hour { at: number; temp: number; code: number; rain: number | null; dark: boolean }
export interface Day { at: number; high: number; low: number; code: number; rain: number | null }
/** Where a friend is, as exactly as they allow, with the weather for both people. */
export interface Look { mine: Spot | null; theirs: Spot | null; weather: [Weather | null, Weather | null]; shared: boolean }
export interface Spot { name: string; lat: number; lon: number; kind: "home" | "city" | "zone" }
export interface User {
  id: string;
  username: string;
  name: string;
  bio: string;
  status: string;
  avatar: string | null;
  tz: string;
  /** The city this person is in. Only friends and people in the same chat can see it. */
  place: Place | null;
  /** The language this person reads messages in. Empty when they have not chosen one. */
  lang: string;
  online: boolean;
  lastSeen: number;
  bot: boolean;
}
export interface Me extends User {
  guest: boolean;
  blocked: User[];
  /** The full address, if there is one, and the friends who may use it for exact distances. Nobody else receives these. */
  home: Address | null;
  homeFor: string[];
  /** Degrees between magnetic and true north in this person's city. */
  north: number;
}
export type MessageKind = "text" | "photo" | "voice" | "call" | "system" | "game" | "pulse";
export interface Message {
  id: string;
  chatId: string;
  seq: number;
  from: string;
  kind: MessageKind;
  text: string;
  media: string | null;
  replyTo: string | null;
  meta: { w?: number; h?: number; seconds?: number; video?: boolean; result?: CallResult; sunrise?: boolean; seal?: Seal; opened?: boolean; /** An invitation to a game room. */ game?: GameId; code?: string; /** A heartbeat: its speed, and the milliseconds between the beats. */ bpm?: number; gaps?: number[] } | null;
  at: number;
  edited: boolean;
  deleted: boolean;
  reactions: Record<string, string[]>;
  /** The message in other languages, by language code. "said" holds the words of a voice message. */
  tr?: Record<string, string>;
  /** Languages that are being translated right now. */
  waiting?: string[];
}
/** A message that stays closed for both people until a time, or until the friend stands at a place. */
export interface Seal { at?: number; hint?: string }
export type CallResult = "answered" | "missed" | "declined";
export interface Chat {
  id: string;
  kind: "direct" | "group";
  name: string;
  owner: string | null;
  members: { user: User; read: number }[];
  last: Message | null;
  lastSeq: number;
  created: number;
}
export interface Moment {
  id: string;
  user: User;
  text: string;
  photos: string[];
  at: number;
  likes: string[];
  comments: { id: string; user: User; text: string; at: number }[];
}
export interface Sync {
  me: Me;
  friends: User[];
  incoming: User[];
  outgoing: User[];
  chats: Chat[];
  find: Find | null;
  later: Later[];
  /** Group calls that are going on in this person's groups. */
  talks: Talk[];
  /** The code of the game room this person is in. */
  room: string | null;
}
/** A group call. Sound and video go straight from phone to phone. Each phone has its own key, because one person may have two. */
export interface Talk { id: string; since: number; people: { user: User; key: string; muted: boolean; video: boolean }[] }
/** Someone in a game room. Computer players have a name and no user. */
export interface Player { id: string; name: string; user: User | null; here: boolean }
export interface Room {
  code: string; game: GameId; host: string; chatId: string | null; teams: boolean; short: boolean; topic: TopicId; power: boolean; loading: boolean;
  people: Player[]; /** Who plays, in the order of their turns. Empty before the game starts. */ seats: (Player & { kind: Kind })[];
  state: any; /** The clock of the server, for the countdowns. */ now: number;
}
export interface Score { user: User; played: number; won: number; best: GameId }
/** Two friends who are finding each other. Positions are passed on live and are not part of this. */
export interface Find { id: string; role: "seeker" | "sharer"; peer: User; live: boolean; started: number; expires: number }
export interface Route { line: number[][]; metres: number; seconds: number }
/** A message that waits for the friend's next sunrise. */
export interface Later { id: string; chatId: string; text: string; due: number }
export interface Device { id: string; label: string; first: number; last: number; here: boolean }
export type Tone = "friendly" | "funny" | "caring" | "formal";

/** Messages the server pushes to the browser. */
export type Push =
  | { ev: "message"; message: Message; tempChat?: never }
  | { ev: "message_update"; message: Message }
  | { ev: "typing"; chatId: string; userId: string }
  | { ev: "read"; chatId: string; userId: string; seq: number }
  | { ev: "presence"; userId: string; online: boolean; lastSeen: number }
  | { ev: "user"; user: User }
  | { ev: "chat"; chat: Chat }
  | { ev: "chat_removed"; chatId: string }
  | { ev: "people"; friends: User[]; incoming: User[]; outgoing: User[] }
  | { ev: "moments"; momentId?: string }
  | { ev: "me"; me: Me }
  | { ev: "beam"; userId: string; on: boolean }
  | { ev: "beam_lock"; userId: string }
  | { ev: "pulse"; userId: string; bpm: number | null; at: number }
  | { ev: "find"; type: "state"; find: Find }
  | { ev: "find"; type: "spot"; id: string; lat: number; lon: number; acc: number }
  | { ev: "find"; type: "meet_ask"; id: string }
  | { ev: "find"; type: "meet"; id: string; lat: number; lon: number; minutes: number | null }
  | { ev: "find"; type: "end"; id: string; why: "declined" | "stopped" | "expired" | "arrived"; seconds: number }
  | { ev: "later"; later: Later[] }
  | { ev: "talk"; type: "state"; talk: Talk }
  | { ev: "talk"; type: "ring"; id: string; from: User }
  | { ev: "talk"; type: "signal"; id: string; from: string; key: string; toKey: string; data: unknown }
  | { ev: "game"; room: Room }
  | { ev: "game_state"; code: string; state: any; now: number }
  | { ev: "game_live"; code: string; from: string; data: any }
  | { ev: "game_gone"; code: string }
  | { ev: "erased"; chatId: string; userId: string }
  | { ev: "call"; type: "ring"; callId: string; chatId: string; from: User; video: boolean }
  | { ev: "call"; type: "accept" | "decline" | "end" | "busy" | "taken"; callId: string }
  | { ev: "call"; type: "signal"; callId: string; data: unknown };

/** Shapes shared by the server and the browser. */
export interface User {
  id: string;
  username: string;
  name: string;
  bio: string;
  status: string;
  avatar: string | null;
  tz: string;
  online: boolean;
  lastSeen: number;
  bot: boolean;
}
export interface Me extends User {
  guest: boolean;
  blocked: User[];
}
export type MessageKind = "text" | "photo" | "voice" | "call" | "system";
export interface Message {
  id: string;
  chatId: string;
  seq: number;
  from: string;
  kind: MessageKind;
  text: string;
  media: string | null;
  replyTo: string | null;
  meta: { w?: number; h?: number; seconds?: number; video?: boolean; result?: CallResult } | null;
  at: number;
  edited: boolean;
  deleted: boolean;
  reactions: Record<string, string[]>;
}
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
}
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
  | { ev: "erased"; chatId: string; userId: string }
  | { ev: "call"; type: "ring"; callId: string; chatId: string; from: User; video: boolean }
  | { ev: "call"; type: "accept" | "decline" | "end" | "busy" | "taken"; callId: string }
  | { ev: "call"; type: "signal"; callId: string; data: unknown };

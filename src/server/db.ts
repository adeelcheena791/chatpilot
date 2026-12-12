/** The few database features the app needs, so it can run on Cloudflare and on Node. */
export type Value = string | number | null | Uint8Array;
export interface Db {
  all<T = Record<string, any>>(sql: string, ...params: Value[]): T[];
  get<T = Record<string, any>>(sql: string, ...params: Value[]): T | undefined;
  run(sql: string, ...params: Value[]): void;
  /** Run several writes so that all of them happen or none do. */
  tx<T>(work: () => T): T;
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, pass TEXT,
  bio TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', avatar TEXT, tz TEXT NOT NULL DEFAULT 'UTC',
  guest INTEGER NOT NULL DEFAULT 0, bot INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, last_seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS friends (
  a TEXT NOT NULL, b TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (a, b)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS requests (
  from_id TEXT NOT NULL, to_id TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (from_id, to_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS requests_to ON requests(to_id);
CREATE TABLE IF NOT EXISTS blocks (
  user_id TEXT NOT NULL, blocked_id TEXT NOT NULL, PRIMARY KEY (user_id, blocked_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', owner TEXT, pair TEXT UNIQUE,
  last_seq INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS members (
  chat_id TEXT NOT NULL, user_id TEXT NOT NULL, since INTEGER NOT NULL DEFAULT 0, read_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (chat_id, user_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS members_user ON members(user_id);
CREATE TABLE IF NOT EXISTS messages (
  chat_id TEXT NOT NULL, seq INTEGER NOT NULL, id TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, kind TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '', media TEXT, reply_to TEXT, meta TEXT, created INTEGER NOT NULL,
  edited INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (chat_id, seq)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS reactions (
  message_id TEXT NOT NULL, user_id TEXT NOT NULL, emoji TEXT NOT NULL, PRIMARY KEY (message_id, user_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, scope TEXT NOT NULL, ref TEXT, type TEXT NOT NULL, size INTEGER NOT NULL,
  data BLOB NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS media_owner ON media(owner, size);
CREATE TABLE IF NOT EXISTS moments (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', photos TEXT NOT NULL DEFAULT '[]',
  created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS moments_user ON moments(user_id, created);
CREATE INDEX IF NOT EXISTS moments_created ON moments(created);
CREATE TABLE IF NOT EXISTS likes (
  moment_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (moment_id, user_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY, moment_id TEXT NOT NULL, user_id TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS comments_moment ON comments(moment_id, created);
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, caller TEXT NOT NULL, callee TEXT NOT NULL, video INTEGER NOT NULL,
  state TEXT NOT NULL, created INTEGER NOT NULL, answered INTEGER);
CREATE INDEX IF NOT EXISTS messages_media ON messages(media) WHERE media IS NOT NULL;
CREATE INDEX IF NOT EXISTS media_ref ON media(ref);
CREATE INDEX IF NOT EXISTS likes_user ON likes(user_id);
CREATE INDEX IF NOT EXISTS comments_user ON comments(user_id);
CREATE INDEX IF NOT EXISTS reactions_user ON reactions(user_id);
CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks(blocked_id);
CREATE INDEX IF NOT EXISTS calls_chat ON calls(chat_id);
CREATE INDEX IF NOT EXISTS calls_caller ON calls(caller);
CREATE INDEX IF NOT EXISTS calls_callee ON calls(callee);
CREATE TABLE IF NOT EXISTS left_groups (user_id TEXT NOT NULL, chat_id TEXT NOT NULL, PRIMARY KEY (user_id, chat_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS daily (name TEXT PRIMARY KEY, day INTEGER NOT NULL, used INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS stats (name TEXT PRIMARY KEY, value INTEGER NOT NULL) WITHOUT ROWID;
`;

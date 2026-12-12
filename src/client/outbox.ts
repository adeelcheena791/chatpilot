/** Unsent messages are also saved in the browser, so they survive a reload or a closed tab. */
import type { LocalMessage } from "./store.ts";

let database: Promise<IDBDatabase> | null = null;
const open = () => database ??= new Promise((resolve, reject) => {
  const request = indexedDB.open("chatpilot", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("outbox", { keyPath: "id" });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
async function use<T>(work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const store = (await open()).transaction("outbox", "readwrite").objectStore("outbox");
    return await new Promise((resolve, reject) => {
      const request = work(store);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } catch { return undefined; } // some private windows have no storage, and sending still works without it
}
export const keep = (message: LocalMessage) => use(store => store.put(message));
export const forget = (id: string) => use(store => store.delete(id));
export const forgetAll = () => use(store => store.clear());
export const kept = async (user: string) => ((await use<LocalMessage[]>(store => store.getAll())) ?? []).filter(m => m.from === user).sort((a, b) => a.at - b.at);

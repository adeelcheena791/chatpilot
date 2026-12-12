/** Moments: photos and thoughts shared with friends only. */
import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import type { Moment } from "../shared/types.ts";
import { ago, shrink } from "./lib.ts";
import { ask, friends, http, me, mediaUrl, momentListeners, momentsVersion, newMoments, online, problem, say } from "./store.ts";
import { Avatar, confirmThen, Icon, IconButton, Modal, pickFiles } from "./ui.tsx";

export function Moments() {
  const list = useSignal<Moment[] | null>(null), more = useSignal(false), photo = useSignal<string | null>(null);
  useEffect(() => {
    newMoments.value = false;
    if (online.value) ask<{ moments: Moment[]; more: boolean }>("moments").then(page => {
      const oldest = page.moments.at(-1)?.at ?? 0;
      // Keep older moments that were already loaded, and replace the newest page.
      const older = page.more ? (list.value ?? []).filter(m => m.at < oldest) : [];
      list.value = [...page.moments, ...older];
      if (!older.length) more.value = page.more;
    }, problem);
  }, [momentsVersion.value, online.value]);
  useEffect(() => {
    // Reload only the moment that changed, wherever it is in the list.
    const changed = async (id: string) => {
      if (!list.value?.some(m => m.id === id)) return;
      const fresh = await ask<Moment>("moment_get", { momentId: id }).catch(error => (error as { status?: number }).status === 404 ? null : undefined);
      if (fresh !== undefined) list.value = list.value!.flatMap(m => m.id !== id ? [m] : fresh ? [fresh] : []);
    };
    momentListeners.add(changed);
    return () => { momentListeners.delete(changed); };
  }, []);
  const older = () => ask<{ moments: Moment[]; more: boolean }>("moments", { before: list.value!.at(-1)!.at }).then(page => {
    list.value = [...list.value!, ...page.moments];
    more.value = page.more;
  }, problem);
  return (
    <div class="page moments">
      <header class="page-top"><h1>Moments</h1></header>
      <NewMoment />
      {list.value?.length === 0 && <p class="quiet">{friends.value.length > 1 ? "Nothing here yet. Share the first moment." : "Moments from you and your friends appear here. Only friends can see them."}</p>}
      {list.value?.map(moment => <MomentCard key={moment.id} moment={moment} onPhoto={src => { photo.value = src; }} />)}
      {more.value && <button type="button" class="plain" onClick={older}>Show older moments</button>}
      {photo.value && <Modal title="Photo" onClose={() => { photo.value = null; }} class="viewer"><img src={photo.value} alt="Photo from a moment" /></Modal>}
    </div>
  );
}

function NewMoment() {
  const text = useSignal(""), photos = useSignal<{ blob: Blob; url: string }[]>([]), busy = useSignal(false);
  const add = async (files: File[]) => {
    if (files.length > 4 - photos.value.length) say("A moment can hold 4 photos, so the others were left out.");
    for (const file of files.slice(0, 4 - photos.value.length)) {
      try { const { blob } = await shrink(file, 1440, 700_000); photos.value = [...photos.value, { blob, url: URL.createObjectURL(blob) }]; } catch (error) { problem(error); }
    }
  };
  const remove = (url: string) => { URL.revokeObjectURL(url); photos.value = photos.value.filter(p => p.url !== url); };
  const share = async () => {
    busy.value = true;
    try {
      const ids = await Promise.all(photos.value.map(async p => (await http<{ id: string }>("upload?scope=moment", p.blob)).id));
      await ask("moment", { text: text.value, photos: ids });
      photos.value.forEach(p => URL.revokeObjectURL(p.url));
      text.value = "";
      photos.value = [];
      say("Moment shared with your friends");
    } catch (error) { problem(error); }
    busy.value = false;
  };
  return (
    <form class="new-moment" onSubmit={e => { e.preventDefault(); share(); }}>
      <Avatar user={me.value!} size={44} />
      <div>
        <textarea rows={2} maxLength={1000} dir="auto" placeholder="What is happening where you are?" aria-label="New moment" value={text.value} onInput={e => { text.value = e.currentTarget.value; }} />
        {photos.value.length > 0 && <div class="thumbs">{photos.value.map(p => <span key={p.url}><img src={p.url} alt="Chosen photo" /><IconButton icon="close" label="Remove photo" onClick={() => remove(p.url)} /></span>)}</div>}
        <div class="buttons"><button type="button" class="plain" disabled={photos.value.length >= 4} onClick={() => pickFiles("image/*", true, add)}><Icon name="photo" size={18} /> Add photos</button>
          <button type="submit" class="primary" disabled={busy.value || (!text.value.trim() && !photos.value.length)}>{busy.value ? "Sharing…" : "Share moment"}</button></div>
      </div>
    </form>
  );
}

function MomentCard({ moment, onPhoto }: { moment: Moment; onPhoto(src: string): void }) {
  const mine = me.value!, liked = moment.likes.includes(mine.id), open = useSignal(false), text = useSignal(""), busy = useSignal(false);
  const names = moment.likes.map(id => id === mine.id ? "You" : id === moment.user.id ? moment.user.name : friends.value.find(f => f.id === id)?.name ?? "Someone");
  const comment = async () => {
    if (!text.value.trim() || busy.value) return;
    busy.value = true;
    try { await ask("comment", { momentId: moment.id, text: text.value }); text.value = ""; } catch (error) { problem(error); }
    busy.value = false;
  };
  return (
    <article class="moment">
      <Avatar user={moment.user} size={44} />
      <div>
        <header><strong>{moment.user.name}</strong><time>{ago(moment.at)}</time>
          {moment.user.id === mine.id && <IconButton icon="trash" label="Delete moment" onClick={() => confirmThen("Delete this moment?", "Delete moment", () => { ask("moment_delete", { momentId: moment.id }).catch(problem); })} />}</header>
        {moment.text && <p class="moment-text" dir="auto">{moment.text}</p>}
        {moment.photos.length > 0 && <div class={`grid n${moment.photos.length}`}>{moment.photos.map(id => <button type="button" key={id} aria-label="Open photo" onClick={() => onPhoto(mediaUrl(id))}><img src={mediaUrl(id)} alt="" loading="lazy" /></button>)}</div>}
        <div class="moment-actions">
          <button type="button" class={liked ? "liked" : ""} aria-pressed={liked} onClick={() => ask("like", { momentId: moment.id, on: !liked }).catch(problem)}><Icon name="heart" size={20} /> {liked ? "Liked" : "Like"}</button>
          <button type="button" aria-expanded={open.value} onClick={() => { open.value = !open.value; }}><Icon name="comment" size={20} /> Comment</button>
        </div>
        {(names.length > 0 || moment.comments.length > 0 || open.value) && <div class="responses">
          {names.length > 0 && <p><Icon name="heart" size={16} /> {names.join(", ")}</p>}
          {moment.comments.map(c => <p key={c.id}><b>{c.user.name}</b> <bdi>{c.text}</bdi>{(c.user.id === mine.id || moment.user.id === mine.id) && <IconButton icon="close" label="Delete comment" onClick={() => ask("comment_delete", { commentId: c.id }).catch(problem)} />}</p>)}
          {open.value && <form onSubmit={e => { e.preventDefault(); comment(); }}><input value={text.value} maxLength={500} placeholder={`Comment to ${moment.user.name}`} aria-label="Comment" dir="auto" autoFocus onInput={e => { text.value = e.currentTarget.value; }} /><button type="submit" class="primary" disabled={busy.value || !text.value.trim()}>Post</button></form>}
        </div>}
      </div>
    </article>
  );
}

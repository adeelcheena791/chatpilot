/** Profile, settings and the page about who built the app. */
import { useSignal } from "@preact/signals";
import type { Me } from "../shared/types.ts";
import { author } from "./author.ts";
import { shrink } from "./lib.ts";
import { shareLink } from "./people.tsx";
import { ask, http, me, problem, say, signedOut } from "./store.ts";
import { Avatar, Clock, confirmThen, Field, Icon, Link, LocalTime, pickFiles, Sky } from "./ui.tsx";

const STATUSES = ["Free to talk", "Studying", "At work", "Sleeping, message me", "Travelling"];
const save = (change: Partial<Me>, done: string) => ask<Me>("profile", change).then(updated => { me.value = updated; say(done); }, problem);

export function Profile() {
  const mine = me.value!, status = useSignal(mine.status), alerts = useSignal("Notification" in window ? Notification.permission : "denied");
  const changePhoto = () => pickFiles("image/*", false, async ([file]) => {
    if (!file) return;
    try {
      const { blob } = await shrink(file, 480, 200_000, true), { id } = await http<{ id: string }>("upload?scope=avatar", blob);
      await save({ avatar: id }, "Photo updated");
    } catch (error) { problem(error); }
  });
  const logOut = async () => { try { await http("logout", {}); signedOut(); } catch (error) { problem(error); } };
  return (
    <div class="page">
      <Sky tz={mine.tz} class="profile-sky">
        <Avatar user={mine} size={104} />
        <div><h1>{mine.name}</h1><p>@{mine.username}, <LocalTime tz={mine.tz} /></p></div>
      </Sky>
      <div class="buttons start"><button type="button" class="primary" onClick={changePhoto}>{mine.avatar ? "Change photo" : "Add photo"}</button>
        {mine.avatar && <button type="button" class="plain" onClick={() => save({ avatar: null }, "Photo removed")}>Remove photo</button>}
        <button type="button" class="plain" onClick={shareLink}>Share my link</button></div>

      {mine.guest && <Claim />}

      <section><h2>Status</h2>
        <form class="inline" onSubmit={e => { e.preventDefault(); save({ status: status.value }, "Status updated"); }}>
          <input value={status.value} maxLength={60} placeholder="What are you up to?" aria-label="Status" onInput={e => { status.value = e.currentTarget.value; }} />
          <button type="submit" class="primary" disabled={status.value === mine.status}>Set status</button></form>
        <div class="chips">{STATUSES.map(s => <button type="button" key={s} aria-pressed={mine.status === s} onClick={() => { status.value = mine.status === s ? "" : s; save({ status: status.value }, "Status updated"); }}>{s}</button>)}</div>
      </section>

      <section><h2>Profile</h2>
        <Details key={`${mine.guest}`} /></section>

      {alerts.value === "default" && <section><h2>Notifications</h2><p>Hear about messages and calls while ChatPilot is open in another tab.</p>
        <div class="buttons start"><button type="button" class="plain" onClick={() => Notification.requestPermission().then(p => { alerts.value = p; })}>Turn on notifications</button></div></section>}

      {mine.blocked.length > 0 && <section><h2>Blocked people</h2><ul class="people">{mine.blocked.map(user => <li key={user.id}><Avatar user={user} size={40} /><span><strong>{user.name}</strong><small>@{user.username}</small></span>
        <button type="button" class="plain" onClick={() => ask<Me>("unblock", { userId: user.id }).then(v => { me.value = v; }, problem)}>Unblock</button></li>)}</ul></section>}

      {!mine.guest && <Password />}
      <section><h2>Account</h2><p>Messages are private to the people in each chat, and stored on the server so you can read them on any device. They are not end-to-end encrypted. When you ask for a suggestion, the last 12 messages go to an AI model at Cloudflare without names. Chats with Pilot go there too.</p>
        <div class="buttons start"><button type="button" class="plain" onClick={() => mine.guest ? confirmThen("Log out? Guest chats cannot be opened again.", "Log out", logOut) : logOut()}>Log out</button><DeleteAccount /></div></section>
      <p><Link to="/about">About ChatPilot and who built it</Link></p>
    </div>
  );
}

function Details() {
  const mine = me.value!, name = useSignal(mine.name), bio = useSignal(mine.bio);
  return (
    <form onSubmit={e => { e.preventDefault(); save({ name: name.value, bio: bio.value }, "Profile saved"); }}>
      <Field label="Name" value={name.value} maxLength={40} required onInput={e => { name.value = e.currentTarget.value; }} />
      <label class="field"><span>About you</span><textarea rows={2} maxLength={160} dir="auto" value={bio.value} onInput={e => { bio.value = e.currentTarget.value; }} /></label>
      <div class="buttons start"><button type="submit" class="primary" disabled={name.value === mine.name && bio.value === mine.bio}>Save profile</button></div>
    </form>
  );
}

function Claim() {
  const form = useSignal({ name: "", username: "", password: "" });
  const set = (key: keyof typeof form.value) => (e: Event) => { form.value = { ...form.value, [key]: (e.currentTarget as HTMLInputElement).value }; };
  return (
    <section class="highlight"><h2>Keep your chats</h2><p>You are a guest. Guest accounts are removed after two days without a visit. Choose a username to keep yours.</p>
      <form onSubmit={e => { e.preventDefault(); ask<Me>("claim", form.value).then(v => { me.value = v; say("Account created"); }, problem); }}>
        <Field label="Name" value={form.value.name} maxLength={40} required autoComplete="name" onInput={set("name")} />
        <Field label="Username" value={form.value.username} maxLength={20} required autoComplete="username" autoCapitalize="none" onInput={set("username")} />
        <Field label="Password" hint="At least 8 characters" type="password" minLength={8} required autoComplete="new-password" value={form.value.password} onInput={set("password")} />
        <div class="buttons start"><button type="submit" class="primary">Create account</button></div>
      </form></section>
  );
}
function Password() {
  const current = useSignal(""), password = useSignal("");
  return (
    <section><h2>Password</h2><form onSubmit={e => { e.preventDefault(); ask("password", { current: current.value, password: password.value }).then(() => { current.value = password.value = ""; say("Password changed. Other devices were logged out."); }, problem); }}>
      <Field label="Current password" type="password" required autoComplete="current-password" value={current.value} onInput={e => { current.value = e.currentTarget.value; }} />
      <Field label="New password" hint="At least 8 characters" type="password" minLength={8} required autoComplete="new-password" value={password.value} onInput={e => { password.value = e.currentTarget.value; }} />
      <div class="buttons start"><button type="submit" class="plain">Change password</button></div></form></section>
  );
}
function DeleteAccount() {
  const open = useSignal(false), password = useSignal(""), guest = me.value!.guest;
  const run = () => ask("leave", { password: password.value }).then(() => { signedOut(); say("Your account was deleted"); }, problem);
  if (!open.value) return <button type="button" class="plain bad" onClick={() => { open.value = true; }}>Delete account</button>;
  return (
    <form class="highlight" onSubmit={e => { e.preventDefault(); run(); }}><p>This deletes your profile, chats, photos and moments for good.</p>
      {!guest && <Field label="Password" type="password" required autoComplete="current-password" value={password.value} onInput={e => { password.value = e.currentTarget.value; }} />}
      <div class="buttons start"><button type="button" class="plain" onClick={() => { open.value = false; }}>Keep my account</button><button type="submit" class="danger">Delete for good</button></div></form>
  );
}

export function About() {
  return (
    <div class="page about">
      <h1>About ChatPilot</h1>
      <p class="lead">A chat app for friends who live under different skies. Each chat shows the sky where your friend is, so you know if it is a good time to call.</p>
      <Sky tz={author.timezone} class="builder">
        <span class="initials" aria-hidden="true">MA</span>
        <div><h2>{author.name}</h2><p>{author.role}</p>{author.places.map(p => <p key={p.name}><Clock tz={p.timezone} /> in {p.name}</p>)}</div>
      </Sky>
      {author.about.map(text => <p key={text}>{text}</p>)}
      <ul class="links">{author.links.map(link => <li key={link.url}><a href={link.url} target="_blank" rel="noopener noreferrer"><strong>{link.label}</strong><span>{link.text}</span></a></li>)}</ul>
      <section><h2>How it is made</h2>
        <dl><dt>Live messages</dt><dd>One open WebSocket for each device. Messages wait on your device when the connection drops, then send themselves.</dd>
          <dt>Calls</dt><dd>WebRTC sends sound and video directly between the two browsers, encrypted on the way.</dd>
          <dt>Database</dt><dd>SQLite on Cloudflare's network, next to the code that uses it.</dd>
          <dt>AI</dt><dd>Several AI models take turns. If all of them are busy, ready-made replies appear and chat carries on.</dd>
          <dt>Interface</dt><dd>TypeScript and Preact. The whole app is smaller than one photo.</dd></dl></section>
      <p><a href={author.source} target="_blank" rel="noopener noreferrer"><Icon name="link" size={18} /> Read the source code</a></p>
    </div>
  );
}

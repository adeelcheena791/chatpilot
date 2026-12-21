/** Profile, settings and the page about the app. */
import { useSignal } from "@preact/signals";
import type { Me, Place } from "../shared/types.ts";
import { InstallSection } from "./install.tsx";
import { shrink } from "./lib.ts";
import { shareLink } from "./people.tsx";
import { AlertSection, DeviceSection, LanguageSection, PlaceSection } from "./settings.tsx";
import { ask, http, me, problem, say, signedOut } from "./store.ts";
import { Avatar, confirmThen, Field, Link, LocalTime, pickFiles, Sky } from "./ui.tsx";
import { CityPicker } from "./where.tsx";

const STATUSES = ["Free to talk", "Studying", "At work", "Sleeping, message me", "Travelling"];
const save = (change: Partial<Me>, done: string) => ask<Me>("profile", change).then(updated => { me.value = updated; say(done); }, problem);

export function Profile() {
  const mine = me.value!, status = useSignal(mine.status);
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

      <LanguageSection />
      <PlaceSection />

      <section><h2>Profile</h2>
        <Details key={`${mine.guest}`} /></section>

      <InstallSection />
      <AlertSection />

      {mine.blocked.length > 0 && <section><h2>Blocked people</h2><ul class="people">{mine.blocked.map(user => <li key={user.id}><Avatar user={user} size={40} /><span><strong>{user.name}</strong><small>@{user.username}</small></span>
        <button type="button" class="plain" onClick={() => ask<Me>("unblock", { userId: user.id }).then(v => { me.value = v; }, problem)}>Unblock</button></li>)}</ul></section>}

      {!mine.guest && <Password />}
      <DeviceSection />
      <section><h2>Account</h2><p>Messages are private to the people in each chat, and stored on the server so you can read them on any device. They are not end-to-end encrypted. When you ask for a suggestion, the last 12 messages go to an AI model at Cloudflare without names. Chats with Pilot go there too. When friends read another language, the message and up to three before it go to that AI to be translated, also without names. Voice messages go there only when someone taps "Show as text". City search and weather ask Open-Meteo, address search asks OpenStreetMap and Photon, and walking routes ask OpenStreetMap's route service, all without your name. If you save an address, it stays on the server for your own use and is deleted with your account.</p>
        <div class="buttons start"><button type="button" class="plain" onClick={() => mine.guest ? confirmThen("Log out? Guest chats cannot be opened again.", "Log out", logOut) : logOut()}>Log out</button><DeleteAccount /></div></section>
      <p><Link to="/about">About ChatPilot</Link></p>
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
  const form = useSignal({ name: "", username: "", password: "" }), guessed = !me.value!.place || !!me.value!.place.guess, place = useSignal<Place | null>(null);
  const set = (key: keyof typeof form.value) => (e: Event) => { form.value = { ...form.value, [key]: (e.currentTarget as HTMLInputElement).value }; };
  return (
    <section class="highlight"><h2>Keep your chats</h2><p>You are a guest. Guest accounts are removed after two days without a visit. Choose a username to keep yours.</p>
      <form onSubmit={e => { e.preventDefault(); if (guessed && !place.value) return say("Choose the city where you live from the list."); (place.value ? ask("profile", { place: place.value }) : Promise.resolve()).then(() => ask<Me>("claim", form.value)).then(v => { me.value = v; say("Account created"); }, problem); }}>
        <Field label="Name" value={form.value.name} maxLength={40} required autoComplete="name" onInput={set("name")} />
        <Field label="Username" value={form.value.username} maxLength={20} required autoComplete="username" autoCapitalize="none" onInput={set("username")} />
        <Field label="Password" hint="At least 8 characters" type="password" minLength={8} required autoComplete="new-password" value={form.value.password} onInput={set("password")} />
        {guessed && <CityPicker value={place.value} onPick={city => { place.value = city; }} />}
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
      <section><h2>How it is made</h2>
        <dl><dt>Live messages</dt><dd>One open WebSocket for each device. Messages wait on your device when the connection drops, then send themselves.</dd>
          <dt>Calls</dt><dd>WebRTC sends sound and video directly between the two browsers, encrypted on the way.</dd>
          <dt>Database</dt><dd>SQLite on Cloudflare's network, next to the code that uses it.</dd>
          <dt>AI</dt><dd>Several AI models take turns. If all of them are busy, ready-made replies appear and chat carries on.</dd>
          <dt>Translation</dt><dd>An open AI model translates each message for the person who reads it. Before a translation is shown, the app checks that links, names and numbers are still right and that the alphabet fits. If not, another model tries, and otherwise you see the original. AI can still choose a wrong word, so the original is always one tap away.</dd>
          <dt>Sealed messages</dt><dd>The words stay on the server until the time comes, or until your friend stands within 60 metres of the place. A phone's position can be faked, so use them for surprises, not for secrets.</dd>
          <dt>SkyBeam</dt><dd>The compass, the camera and GPS of your own phone, with maths for the real, slightly flat shape of the Earth. The compass is corrected for magnetic north in your region, and the sun or moon can correct it further. Between two saved addresses the distance is as exact as the addresses. Between cities it counts from centre to centre. Live positions pass through the server to one friend and are never written to the database. Between cities, the direction is as good as your phone's compass, often within 15 degrees. Near a friend, GPS is right to about 5 to 20 metres outside, and worse inside buildings.</dd>
          <dt>Games</dt><dd>The server rolls the dice and keeps the right answers of the quiz, so nobody can look at them early. The same rules also run on your phone, which is why you can play alone without internet. The whole city of Open City grows from one number, so every friend sees the same streets and the same traffic. The computer players follow simple rules. They are not AI.</dd>
          <dt>Group calls</dt><dd>Every phone is connected straight to every other one, for up to eight people. With video on, four or five is a good number. On some strict mobile networks a direct connection is not possible.</dd>
          <dt>Sound messages</dt><dd>Your phone turns text into tones: six at a time, each one of 16 pitches. The phone beside it finds the start by a short whistle and repairs what noise destroyed with Reed-Solomon codes, the same maths that protects QR pictures. Turn the volume up and stay within about a metre. Every phone in the room can hear it.</dd>
          <dt>Heartbeat</dt><dd>With each beat, a little more blood flows through your fingertip and a little less light comes through. The camera sees that. Your phone finds the rhythm itself and sends only the beats. It is not a medical device.</dd>
          <dt>Trust Shield</dt><dd>A call code that differs when someone sits between two phones, a warning for copied profiles, a pause before sending money, and a note when a friend logs in on a new device. These are helpers, not guarantees: they cannot recognise a voice or a stolen, unlocked phone.</dd>
          <dt>Free services</dt><dd>Walking routes from OpenStreetMap contributors and FOSSGIS, addresses from OpenStreetMap and Photon, cities and weather from Open-Meteo and GeoNames, air quality from CAMS through Open-Meteo. Quiz questions from <a href="https://opentdb.com" target="_blank" rel="noopener noreferrer">Open Trivia Database</a>, used under CC BY-SA 4.0 and translated. Photos of places from Wikipedia and Wikimedia Commons, with the licence one tap away.</dd>
          <dt>Interface</dt><dd>TypeScript and Preact. The whole app is smaller than one photo.</dd></dl></section>
    </div>
  );
}

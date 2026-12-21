# ChatPilot

A full-stack chat app for friends who live in different countries. You write in your language and your friend reads it in theirs. Every chat shows the sky where your friend is right now, so you know if it is a good time to call.

**Live: [chatpilot-app.pages.dev](https://chatpilot-app.pages.dev)**. No email needed, and you can look around as a guest.

## What you can do

- **Chat live** one-to-one or in groups: photos, voice messages, replies, reactions, editing, deleting, typing signs and read receipts
- **Write in any of 31 languages**, and each friend reads the message in their own. See below
- **Seal a message** until a date, or until your friend stands at a certain place
- **Turn a voice message into text**, translated too, and have any message read aloud
- **Call** friends with voice or video, share your screen, or start a group call for up to eight people
- **Play four games together** while the call goes on, with an open 3D city among them, see below
- **Find friends with SkyBeam**, see below
- **Send messages by sound** to the phone beside you, with no internet at all, see below
- **Share your real heartbeat**, read by the camera from your fingertip, see below
- **Send a sunrise message** that arrives when the sun comes up in your friend's city
- **See the best time to call**, when both of you are usually awake
- **Get notifications**, also while the app is closed, in browsers that support it
- **Post moments** with photos, likes and comments that only friends can see
- **Set up a profile** with a photo, a status and a personal link that friends can open to add you
- **Get reply suggestions** that fit the conversation, have your own text improved, or talk to Pilot, the AI companion
- **Install it** on Android, iPhone or a computer from the browser, with no app store
- **Look around as a guest**, then turn the guest into a real account without losing the chats

## Messages in every language

Everyone chooses a language when they join. A message arrives at once in the original, and the translation replaces it about two seconds later. One tap shows the original. It understands slang, idioms, mixed languages and Urdu written in Latin letters.

- **Check before sending:** see what your friend will read, and what that means translated back
- **Every translation is tested** before anyone sees it: links, names and numbers must be the same and the alphabet must fit. If not, another model tries. If none passes, your friend sees the original and can ask again
- **Limits:** AI still chooses a wrong word sometimes. The free plan covers about 2,500 translations a day for everyone together, and 400 for one person

## Games

Open a room, and friends join from a chat, with a link, with a five-letter code, or by scanning a QR picture. They need no account: a name is enough. The call stays on while you play.

| Game | Players | Teams | On one phone, without internet |
|---|---|---|---|
| **Open City**, an open 3D city to drive in together | 1 to 8 | No | Play alone |
| **Sky Race**, four cars live on one road | 1 to 4 | Yes | Play alone |
| **Ludo** | 2 to 4 | Two against two | Yes |
| **World Quiz** | 1 to 8 | Yes | Play alone, with the built-in questions |

- **Open City:** walk up to a car and get in. Give taxi rides, carry parcels, race the clock, jump from ramps and look for the golden star. Drive too wildly and the police follow you with fines. There are no weapons, and people always step aside. Friends see each other in the same streets and can ride in the same car. The sky shows the real time and weather of your city
- **Sky Race:** hills, bends and four landscapes. Cans, slipstream and near misses fill your nitro
- **Ludo:** three boards to choose from, a dice in 3D, and power squares if you want them
- **World Quiz:** nine topics, with photos of famous places and words from many languages. Each player reads the questions in their own language
- **Fair:** the server rolls the dice and keeps the answers. In Sky Race and Open City each phone reports its own car, and the server refuses impossible times and coins
- **Nobody has to wait:** a turn has a time limit, the computer plays on for someone who left, and a person who lost the connection comes back into the running game
- Free places can be filled with computer players, others can watch, and friends have a shared table of wins

The rules are in [`src/shared/games`](src/shared/games). They contain no drawing and no network code, so the server and the phone run the same files.

## Sound messages

Open *Sound messages* on two phones. One plays short tones, and the other shows the text. No internet, Wi-Fi, Bluetooth, account, AI or outside service takes part. Open the app once with internet, and after that it works with the network off.

- **How:** a rising whistle marks the exact start. Then six tones play at once, each one of 16 pitches, so every 192 ms carry 6 bytes. A short message takes about three to five seconds
- **Noise and echo:** Reed-Solomon codes repair damaged bytes, and a checksum stops a broken message from being shown. The tests add noise, echo, a humming machine, a talking voice and slightly wrong phone clocks
- **An answer by sound:** the other phone chirps back, so you see *heard by a phone nearby*
- It carries text in any script, your username, or the code of your game room

The code is in [`src/shared/air.ts`](src/shared/air.ts).

## Heartbeat

Cover the back camera with a fingertip. The camera sees the tiny change of colour with every beat, and your phone works out the rhythm. Your friend sees the heart beat, hears it, and on most Android phones feels it as a vibration, live or later as a message. When both share, you see how close your hearts are.

The picture never leaves the phone. Live beats are passed on and not stored. No number is shown until the rhythm is clear. The code is in [`src/shared/pulse.ts`](src/shared/pulse.ts). This is not a medical device.

## SkyBeam

**Exact distance.** Everyone chooses their city when they join, and can add a full address. The distance uses the real, slightly flat shape of the Earth (WGS 84), not a round ball. Friends never see the address, and each one gets the exact distance only if you say so. Both sides also show live weather with the next hours and days, air quality, the time to the next sunrise, the flight time, and when you can both see the moon.

**Far away.** A living Earth shows day and night, you and your friend, with a line around or straight through the planet. Tap *Point*, turn your phone, and a beam of light shows which way your friend is. Hold the phone flat to look through the ground. When both of you point at each other, both phones light up.

**Nearby.** Ask a friend to share their position for 15 minutes or 1 hour. After a yes, an arrow, a walking route and the distance lead you to each other. You can also meet in the middle. Sharing stops on arrival, when the time is up, or with one tap.

| | What to expect |
|---|---|
| Far direction | As good as the phone's compass, often up to 15 degrees off. It is corrected for magnetic north, and the sun or moon can correct it further |
| Far distance | Between two addresses as exact as the addresses. Between cities, from centre to centre |
| Near position | GPS, about 5 to 20 metres outside and worse indoors. The app shows the number and never guesses a floor |
| Stored | Your city and, only if you add it, your address. Live positions are passed on live and never written to the database |
| No compass, camera or location | The Earth, the map and the direction in words still work where they can |

## Trust Shield

- **Call code:** three pictures and a number, made from the encryption keys of both phones. If they differ, someone sits between you
- **Copied profiles:** a warning when a stranger has the name of one of your friends, and a stronger one when the photo matches too
- **Money pause:** when a message asks for money or a code, the app suggests a video call and waits ten seconds. English, Roman Urdu, Urdu and Chinese. The check runs on your device
- **New device:** friends see a note when someone logs in to your account on a new device, and you can log devices out

These are helpers, not guarantees. They work with simple rules, miss some cases, and cannot recognise a voice or a stolen, unlocked phone.

## Built to keep working

| If this happens | ChatPilot does this |
|---|---|
| The AI is slow or out of quota | Tries the next model, then shows ready-made replies. Chat is never blocked |
| Your connection drops | Saves your message on your device, even if you close the page, and sends it once when you are back |
| Your friend is offline | Stores the message and shows it when they return |
| A call loses its connection | Tries to reconnect for 20 seconds before ending |

## How it works

```
Browser (TypeScript, Preact)
   |  WebSocket: messages, typing, presence, call setup
   |  HTTP: login, photos, voice messages, AI suggestions
   v
Cloudflare Worker -> one Durable Object -> SQLite database
                                        -> AI models, one after another
                                        -> walking routes, city search
                                        -> quiz questions, photos of places

Browser <------ WebRTC: sound and video ------> Browser
```

All chat rules are in [`src/server/hub.ts`](src/server/hub.ts). It does not know where it runs, so the same code works on Cloudflare ([`worker.ts`](src/server/worker.ts)) and on any computer with Node ([`node.ts`](src/server/node.ts)).

## Run it on your computer

You need Node 24 or newer.

```bash
git clone https://github.com/adeelcheena791/chatpilot.git
cd chatpilot
npm ci
npm start
```

Open http://localhost:3000. To try a chat with yourself, open http://127.0.0.1:3000 as a second person.

## Put it online for free

```bash
npx wrangler login
npx wrangler pages project create chatpilot-app --production-branch main
npm run deploy
```

Everything fits Cloudflare's free plan. These optional secrets add more:

| Secret | What it adds |
|---|---|
| `TURN_KEY_ID`, `TURN_KEY_API_TOKEN` | A relay, so calls also connect on strict mobile and office networks |
| `GEMINI_API_KEY` | Google Gemini as the first AI model to try |

Set one with `npx wrangler secret put NAME`.

## Safety

- Passwords are salted and hashed with PBKDF2, and only a hash of each login token is stored
- Only friends can message or call each other, and blocking is immediate
- Photos and voice messages can be opened only by people in that chat
- Uploads are checked by content, and location data is removed from photos before they leave your device
- Logins, messages, uploads and AI requests have rate limits and daily limits
- Reply suggestions send the last 12 messages, without names, to an AI model at Cloudflare. When you run the app elsewhere without your own key, they go to the public Kilo gateway instead

- Notifications carry no text through push companies. The device asks this server what is new
- A message to a friend who reads another language goes, with up to three earlier ones and without names, to an AI model at Cloudflare. Voice messages go there only when someone taps *Show as text*
- City search and weather ask Open-Meteo, address search asks OpenStreetMap and Photon, without your name. Your address is stored only if you add it, only friends you choose get the exact distance, and it is deleted with your account. An exact distance and direction can reveal where you live, and the app says so first
- Sealed messages stay on the server until they open. A phone's position can be faked, so they are for surprises, not secrets.
- Walking routes send two positions, without names, to the OpenStreetMap route service of FOSSGIS

Messages are stored on the server and are not end-to-end encrypted.

## Credits

Walking routes © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), served by FOSSGIS. Measured weather from airport stations through the [Aviation Weather Center](https://aviationweather.gov) of NOAA. City search and forecasts by [Open-Meteo](https://open-meteo.com) with data from GeoNames and CAMS. Addresses by Nominatim and [Photon](https://photon.komoot.io). Magnetic north from the World Magnetic Model through `geomagnetism`. Quiz questions from [Open Trivia Database](https://opentdb.com), CC BY-SA 4.0, translated by AI. Photos of places from Wikipedia and Wikimedia Commons, each linked to its licence in the game. QR pictures by `qrcode-generator`.

## Tests

```bash
npm run check
npm test
```

## Limits

- Open City needs a browser with WebGL 2, which phones from the last years have
- Weather is measured at the nearest airport when one is close, and otherwise calculated by a forecast model. Local showers can still be missed
- Some networks block `workers.dev` addresses, for example in mainland China. The same app with the same accounts therefore also runs at `pages.dev`, and it says so when a network does not reach it
- Group calls connect every phone to every other one. Eight people can talk, but with video four or five is a good number. Without a relay, calls can fail on strict mobile networks
- Quiz translations come from AI and can contain a wrong word. The English question is one tap away
- While the app is closed, a call shows a notification but cannot ring like a phone call
- Notifications for closed apps need Google's, Apple's or Mozilla's push service, which some networks block
- Voice messages become text up to about 60 times a day for everyone together
- Reading aloud uses the voices on your device, and some devices have none for Urdu
- Without internet, only sound messages work between phones. They reach about a metre, depending on the speaker, the microphone and the room, and everyone nearby can receive them
- A heartbeat needs a still finger and enough light. iPhones do not let websites vibrate, so friends there see and hear it
- Walking routes come from a free public service. When it is busy, SkyBeam shows the straight direction
- The free plan handles 100,000 requests a day, and the app keeps up to 800 MB of photos and voice messages
- There is no password reset yet, because the app does not ask for an email address

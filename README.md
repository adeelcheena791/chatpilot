# ChatPilot

A full-stack chat app for friends who live in different time zones. Every chat shows the sky where your friend is right now, so you know if it is a good time to call.

**Live: [chatpilot.chatpilot.workers.dev](https://chatpilot.chatpilot.workers.dev)**. No email needed, and you can look around as a guest.

## What you can do

- **Chat live** one-to-one or in groups: photos, voice messages, replies, reactions, editing, deleting, typing signs and read receipts
- **Call** friends with voice or video, and share your screen
- **Post moments** with photos, likes and comments that only friends can see
- **Set up a profile** with a photo, a status and a personal link that friends can open to add you
- **Get reply suggestions** in four tones, or talk to Pilot, the AI companion
- **Look around as a guest**, then turn the guest into a real account without losing the chats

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

Messages are stored on the server and are not end-to-end encrypted.

## Tests

```bash
npm run check
npm test
```

## Limits

- Calls are between two people, and ring only while ChatPilot is open
- The free plan handles 100,000 requests a day, and the app keeps up to 800 MB of photos and voice messages
- There is no password reset yet, because the app does not ask for an email address

## Author

Muhammad Adeel, Software Engineering, Zhengzhou University. [GitHub](https://github.com/adeelcheena791), [LinkedIn](https://www.linkedin.com/in/muhammad-adeel-937bb6283), [WhatsApp](https://wa.me/8616638159351)

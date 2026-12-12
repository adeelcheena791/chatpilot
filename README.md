# ChatPilot AI

A real-time chat app where an LLM reads the live conversation and suggests three replies in the tone you choose.

**Live demo:** https://chatpilot-hwhr.onrender.com

## Features

- **Real-time chat** over WebSockets (Flask-SocketIO)
- **AI reply suggestions** based on the last messages in the chat
- **Tone control:** Friend, Teacher or Business
- **Friend system:** search, shareable profile link, requests
- **Graceful fallback:** preset replies if the model fails or returns unusable output

## How it works

```
message arrives -> recent messages + tone -> OpenRouter LLM -> JSON array is parsed and checked
                                                                 |-- usable   -> 3 suggestions
                                                                 '-- unusable -> preset replies for that tone
```

## Stack

Python, Flask, Flask-SocketIO, Supabase (PostgreSQL), OpenRouter, HTML/CSS/JavaScript, Render.

## Run locally

```bash
git clone https://github.com/adeelcheena791/chatpilot.git
cd chatpilot
pip install -r requirements.txt
cp .env.example .env    # then fill in your own values
python app.py
```

Use Python 3.11 or 3.12 and open http://127.0.0.1:5000.

| Variable | Purpose |
|---|---|
| `SECRET_KEY` | Signs login sessions. If unset, a temporary key is used and logins reset on restart |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_KEY` | Server-side database key. `SUPABASE_ANON_KEY` is used if this is unset |
| `OPENROUTER_API_KEY` | LLM access |

## Security

- Salted password hashes; accounts with older SHA-256 hashes are upgraded at the next login
- Messages are delivered only between confirmed friends
- A friend request can be accepted only by the person it was sent to
- Names are escaped before they are shown in the chat page
- Row level security should be enabled on the `users`, `friends` and `friend_requests` tables, with the service key used only by the server

## Tests

```bash
pip install pytest
python -m pytest -q
```

Tests use an in-memory database stand-in, so they need no keys or network.

## Known limitations

- Messages are not stored: chat history is lost when the page reloads
- A message sent to someone who is offline is not delivered later
- No rate limiting yet

## Author

Muhammad Adeel, Software Engineering, Zhengzhou University

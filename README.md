[ChatPilot_README.md](https://github.com/user-attachments/files/29670106/ChatPilot_README.md)
ChatPilot AI — Intelligent Real-Time Chat Platform

<div align="center">

![ChatPilot AI](https://img.shields.io/badge/ChatPilot-AI%20Powered-e63946?style=for-the-badge)
![Python](https://img.shields.io/badge/Python-3.11-blue?style=for-the-badge&logo=python)
![Flask](https://img.shields.io/badge/Flask-3.0-black?style=for-the-badge&logo=flask)
![Supabase](https://img.shields.io/badge/Supabase-Database-green?style=for-the-badge&logo=supabase)
![OpenRouter](https://img.shields.io/badge/OpenRouter-AI-orange?style=for-the-badge)
![Live](https://img.shields.io/badge/Status-Live-brightgreen?style=for-the-badge)

A real-time chat platform where AI reads your live conversation and suggests the perfect reply automatically.



</div>

---

 Features

| Feature | Description |
|---------|-------------|
| Real-time Chat | Instant messaging using WebSocket — zero delay |
| AI Reply Suggestions | AI reads conversation and suggests 3 smart replies |
| Tone Detection | Friend / Teacher / Business modes — AI adapts language |
| Friend System | Search by username, send/accept friend requests |
| Profile Sharing | Share profile link to add friends |
| Secure Auth | SHA-256 password hashing, session management |
| Mobile Responsive | Works perfectly on phone and desktop |
| Cloud Database| Supabase PostgreSQL — data never lost |

---

 How It Works

```
User sends message
       ↓
AI reads last 8 messages of conversation
       ↓
Sends to OpenRouter LLM with tone instructions
       ↓
AI returns 3 contextual reply suggestions
       ↓
User clicks suggestion → message sent instantly
```

---

 Tech Stack

```
Backend:    Python + Flask
Real-time:  Flask-SocketIO (WebSocket)
Database:   Supabase (PostgreSQL)
AI:         OpenRouter API (LLaMA / Gemini models)
Frontend:   HTML + CSS + JavaScript
Hosting:    Render.com
```

---

 Live Demo

👉 [https://chatpilot-hwhr.onrender.com](https://chatpilot-hwhr.onrender.com)

1. Register a free account
2. Search for a friend by username or share your profile link
3. Start chatting — watch AI suggest replies in real time!
4. Switch between Friend  / Teacher  / Business  tones

---

 Screenshots

 Welcome Page
![Welcome](https://chatpilot-hwhr.onrender.com)

 Live Chat with AI Suggestions
The AI reads the conversation and suggests 3 relevant replies based on context and selected tone.

---

 Run Locally

```bash
Clone the repository
git clone https://github.com/adeelcheena791/chatpilot.git
cd chatpilot

 Install dependencies
pip install -r requirements.txt

 Create .env file
SUPABASE_URL=your_supabase_url
SUPABASE_ANON_KEY=your_supabase_key
OPENROUTER_API_KEY=your_openrouter_key

Run the app
python app.py
```

Open `http://127.0.0.1:5000` in your browser!

---

 Project Structure

```
chatpilot/
├── app.py              # Main Flask application
├── requirements.txt    # Python dependencies
├── Procfile           # Render deployment config
├── templates/
│   ├── welcome.html   # Landing page
│   ├── auth.html      # Login/Register page
│   ├── chat.html      # Main chat interface
│   └── add_friend.html # Friend request page
└── static/            # CSS and assets
```

---
 AI Prompt Engineering

The AI suggestion system uses carefully crafted prompts:

```python
prompt = f"""You are a smart AI chat assistant.
Tone: {tone_desc}
Conversation: {chat_history}
Suggest 3 short natural replies for "Me".
Return ONLY a JSON array of 3 strings."""
```

---

About the Developer

Muhammad Adeel
- Software Engineering @ Zhengzhou University (ZZU), China
-  Building AI-powered applications
- adeelcheena791@gmail.com

---

 License

MIT License — feel free to use and modify!

---

<div align="center">
Built with by Muhammad Adeel | ZZU China 2026
</div>

import urllib.request
import json

key = 'your_key_here'

payload = json.dumps({
    "model": "openrouter/auto",
    "max_tokens": 200,
    "messages": [{"role": "user", "content": 'Reply with ONLY this JSON array: ["hi there","hello friend","hey whats up"]'}]
}).encode()

req = urllib.request.Request(
    'https://openrouter.ai/api/v1/chat/completions',
    data=payload,
    headers={
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key
    }
)

try:
    resp = urllib.request.urlopen(req, timeout=15)
    result = json.loads(resp.read())
    print("✅ SUCCESS!")
    print(result['choices'][0]['message']['content'])
except urllib.error.HTTPError as e:
    print(f"❌ HTTP Error: {e.code}")
    print(f"❌ Response: {e.read().decode()}")
except Exception as e:
    print(f"❌ Error: {e}")
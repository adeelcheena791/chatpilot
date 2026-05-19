import urllib.request
import json

key = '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'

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
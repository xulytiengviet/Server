# Bila AI Server 1.0

A self-hostable Vietnamese voice gateway inspired by [XiaoZhi ESP32](https://github.com/78/xiaozhi-esp32): **Google Gemini Audio / Whisper-compatible STT → DeepSeek Flash, Ollama, Gemini or OpenRouter LLM → VieNeu TTS or browser speech**. Modes: chat, English tutor, Vietnamese-English interpreter, and simulated robot Task IR.

> **Important:** [VieNeu Cloud API](https://docs.vieneu.io/docs/cloud-api/quickstart/) provides **Text-to-Speech**, not documented Speech-to-Text. The recognition providers in this release are Google Gemini Audio and an OpenAI-compatible Whisper service. Do not confuse the VieNeu `/mcp` endpoint with an ASR endpoint.

## Quick start (Node.js 22+)

```bash
git clone https://github.com/xulytiengviet/Server.git
cd Server
npm install
cp .env.example .env
# Edit .env. Keep it private. Enter your own API keys.
node --env-file=.env src/server.js
```

On Windows PowerShell, run `Copy-Item .env.example .env` and then `node --env-file=.env src/server.js`. Open <http://localhost:3000>. Enter `SERVER_TOKEN` on the UI (the token stays in browser `sessionStorage` and is sent only to your own server); on local-only installations you may remove it to allow requests from loopback.

**Low-cost defaults:** Google Gemini Audio for audio transcription (`GOOGLE_API_KEY`), `deepseek-flash` for dialog (`DEEPSEEK_API_KEY`) or `ollama` for zero *API token* cost (local CPU/RAM/electricity still apply); use browser-native TTS for free or configure VieNeu. For completely offline testing, select **Demo offline** for LLM. Note that Google ASR and VieNeu TTS are still cloud calls unless separately disabled/replaced.

```bash
curl http://127.0.0.1:3000/api/health
curl -X POST http://127.0.0.1:3000/api/chat \
  -H 'Authorization: Bearer YOUR_SERVER_TOKEN' -H 'Content-Type: application/json' \
  -d '{"text":"Xin chào","provider":"deepseek","mode":"chat"}'
# WAV 16kHz mono:
curl -X POST 'http://127.0.0.1:3000/api/transcribe?provider=gemini' \
  -H 'Authorization: Bearer YOUR_SERVER_TOKEN' -H 'Content-Type: audio/wav' \
  --data-binary @voice.wav
```

## API surface

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/health` | GET | Public liveness |
| `/api/config` | GET | Available providers / sanitized settings (authenticated) |
| `/api/usage` | GET | UTC daily usage estimates (authenticated) |
| `/api/chat` | POST JSON | `text`, optional `mode`, `provider`, `history` |
| `/api/transcribe?provider=gemini\|whisper` | POST raw WAV/MP3 | Speech to Unicode |
| `/api/speech` | POST JSON `{ "text": "..." }` | VieNeu MP3 bytes |
| `/api/robot/plan` | POST JSON | Deterministic fail-closed simulated Task IR |
| `/xiaozhi` | WebSocket | XiaoZhi protocol v1 raw Opus bridge; see [docs](docs/XIAOZHI.md) |

### Provider configuration

- **ASR: Gemini:** Use Google AI Studio API key with the Gemini `generateContent` audio inlineData interface; `GOOGLE_ASR_MODEL=gemini-2.5-flash` as the stable broadly supported default. High-accuracy dedicated transcription products can be integrated later, but are **not** silently swapped into this endpoint.
- **ASR: Whisper:** `WHISPER_URL` is a full `/v1/audio/transcriptions` endpoint served by your trusted Whisper-compatible backend. Start your local backend separately and adjust model name as needed.
- **LLM: DeepSeek:** `https://api.deepseek.com/chat/completions`, default `deepseek-flash`; legacy `deepseek-chat` is retired. See [DeepSeek pricing](https://api-docs.deepseek.com/quick_start/pricing/).
- **LLM: Ollama:** start Ollama, `ollama pull qwen3:1.7b`, `OLLAMA_URL=http://127.0.0.1:11434/v1` and set `LLM_PROVIDER=ollama`. Model is configurable in `.env`; install a model available to your machine.
- **LLM: OpenRouter:** configure key and exact `OPENROUTER_MODEL` (verify model availability, pricing and privacy before use).
- **LLM: Gemini:** `GOOGLE_API_KEY`, Gemini Flash-Lite for inexpensive text.
- **TTS: VieNeu:** server-side API key, `VIENEU_VOICE=Ngọc Lan`, official MP3 endpoint; or browser TTS via `speechSynthesis` (no external API key).

## Security, spending and limitations

- **Never commit `.env`, API keys, or real production device tokens.** Keys stay server-side; public dashboards should be deployed only behind TLS and with `SERVER_TOKEN` set. Add IP allowlisting/reverse-proxy authentication for internet exposure.
- `HOST=127.0.0.1` default. If binding to another IP/`0.0.0.0`, `SERVER_TOKEN` is required at startup. `wss://` requires an HTTPS reverse proxy; this app does not terminate TLS by itself.
- Audio body ≤8 MB default; TTS output ≤400 characters; 25 API requests/minute/IP; maximum LLM output 180 tokens default and last 8 chat messages carried per request.
- Daily USD guard is **only a rough DeepSeek Flash text-token estimate** (using peak cache-miss rates). It is **not authoritative billing**, excludes ASR/TTS and other models, resets after process restart, and can be exceeded by concurrent requests. Set *actual quotas* in provider consoles, and use a persistent counter plus reservation logic before production.
- Web clients produce valid 16 kHz mono WAV. Browser microphone requires `localhost` or HTTPS. `ScriptProcessorNode` is used for broad Chromium compatibility; replace with AudioWorklet for a production low-latency frontend.
- XiaoZhi bridge only handles v1 Opus frames; hardware and low-latency VAD/TTS need validation. See [protocol limitations](docs/XIAOZHI.md).
- Robot instructions are **not** executed. The Safety Gate only emits a bounded, reviewable Task IR and rejects ambiguous commands. No ROS2/MQTT actuator transport is present.

## Tests

```bash
npm test
npm run check
```

Use `docker build -t bila-server .` and `docker run --rm -p 127.0.0.1:3000:3000 --env-file .env bila-server` for local Docker deployment; configure your cloud reverse proxy for `wss` / WebSocket upgrades.

License: MIT. Built as an independently authored gateway; does not copy XiaoZhi server source code.

## BilaVoice Speech IR v4
Focused local demo: `/voice/` (HTTPS or localhost for offline cache/microphone). Exact CQN/CVNSS source payload; orthographic syllable candidates; CRC-checked 27-FSK WAV is data, not human speech. New authenticated routes: POST /api/voice/ir, /api/voice/restore, /api/voice/wav, /api/voice/decode. See [docs/SPEECH-IR.md](docs/SPEECH-IR.md). Existing robot/chat routes retained for compatibility, not loaded by focused demo.

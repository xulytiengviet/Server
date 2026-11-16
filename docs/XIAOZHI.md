# XiaoZhi bridge (MVP)

- Endpoint: `ws://<host>:3000/xiaozhi` (use `wss://` behind TLS for real devices).
- Authentication: header `Authorization: Bearer <SERVER_TOKEN>`; `Protocol-Version: 1`.
- This MVP accepts only XiaoZhi websocket **v1 raw Opus**, mono 16 kHz uplink (60 ms packets).
- After a `hello` message containing `{"type":"hello","transport":"websocket","audio_params":{"format":"opus","sample_rate":16000}}`, the server acknowledges a session ID and 24 kHz Opus downlink format.
- Device sends `{"type":"listen","state":"start"}`, then raw binary Opus frames; server performs elementary RMS-based voice end-point detection or responds to `{"type":"listen","state":"stop"}`. Endpoints/silence settings must be tuned per microphone.
- Server sends `stt`, `llm`, `tts` events; VieNeu MP3 is converted by FFmpeg to PCM and packetized into Opus 24 kHz/60 ms.
- Custom optional `{"type":"bila_mode","mode":"english"}` (other values `chat`, `translate`, `robot`). Hardware firmware may ignore this event; use chat by default.

## Important limits

This is a **bridge to the v1 XiaoZhi-style transport**, not a guarantee of plug-and-play with all production XiaoZhi firmware. XiaoZhi also uses protocol v2/v3 binary framing, MQTT+UDP, activation, wake-word, tool/MCP and barge-in variants. These are **not implemented** here. Firmware interoperability must be validated on your exact board before marking as supported.

Robot command messages carry **Task IR simulations only**. Neither an MQTT actuator bridge nor ROS2 action execution is connected. Safety-critical motion requires physical e-stop, authentication, dead-man controls, watchdog, geofence, and hardware validation before any real-world dispatch.

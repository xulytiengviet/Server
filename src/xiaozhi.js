import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import OpusScript from 'opusscript';
import { WebSocket } from 'ws';
import { config } from './config.js';
import { transcribe, chat, synthesize } from './providers.js';
import { planRobot } from './robot.js';

function send(ws, value) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(value)); }
function toWav(raw, rate = 16000) {
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + raw.length, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36);
  head.writeUInt32LE(raw.length, 40); return Buffer.concat([head, raw]);
}
function rms(pcm) {
  let sum = 0; const n = Math.floor(pcm.length / 2);
  if (!n) return 0;
  for (let i = 0; i < n; i++) { const s = pcm.readInt16LE(i * 2) / 32768; sum += s * s; }
  return Math.sqrt(sum / n);
}
async function mp3ToPcm(mp3) {
  return new Promise((resolve, reject) => {
    const proc = spawn(config.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'mp3', '-i', 'pipe:0', '-f', 's16le', '-ac', '1', '-ar', '24000', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks = []; let size = 0; let stderr = '';
    const timer = setTimeout(() => proc.kill('SIGKILL'), 30000);
    proc.on('error', e => { clearTimeout(timer); reject(e); });
    proc.stdout.on('data', c => { size += c.length; if (size > 4 * 1024 * 1024) proc.kill('SIGKILL'); else chunks.push(c); });
    proc.stderr.on('data', c => { stderr += c.toString().slice(0, 200); });
    proc.on('close', code => { clearTimeout(timer); code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg failed (${code}): ${stderr}`)); });
    proc.stdin.on('error', () => {}); proc.stdin.end(mp3);
  });
}

export function handleXiaozhi(ws, req, usage, checkRate) {
  const session = randomUUID();
  const version = String(req.headers['protocol-version'] || '1');
  if (version !== '1') { send(ws, { type: 'error', message: 'MVP chỉ hỗ trợ XiaoZhi Protocol-Version 1 (raw Opus), chưa hỗ trợ v2/v3.' }); ws.close(1003); return; }
  const decoder = new OpusScript(16000, 1, OpusScript.Application.VOIP);
  const encoder = new OpusScript(24000, 1, OpusScript.Application.VOIP);
  let chunks = []; let total = 0; let lastVoiceAt = 0; let voiceSeen = false;
  let busy = false; let listening = false; let mode = 'chat';
  const reset = () => { chunks = []; total = 0; lastVoiceAt = 0; voiceSeen = false; };
  const flush = async () => {
    if (busy || !voiceSeen || total < 16000) { reset(); return; }
    if (!checkRate(req)) { send(ws, { type: 'error', message: 'Quá giới hạn yêu cầu' }); reset(); return; }
    busy = true; listening = false;
    const wav = toWav(Buffer.concat(chunks)); reset();
    try {
      const stt = await transcribe(wav, 'audio/wav');
      if (!stt.text.trim()) return;
      send(ws, { session_id: session, type: 'stt', text: stt.text.trim() });
      if (!usage.allowed()) throw new Error('Đã đạt ngân sách LLM cấu hình');
      const result = await chat({ text: stt.text.trim(), mode });
      usage.record(config.llm, result.usage);
      send(ws, { session_id: session, type: 'llm', emotion: 'neutral', text: '🙂' });
      const spoken = result.answer.slice(0, config.maxTtsChars);
      if (mode === 'robot') send(ws, { session_id: session, type: 'robot_ir', ...planRobot(stt.text) });
      if (config.tts === 'off' || !process.env.VIENEU_API_KEY) {
        send(ws, { session_id: session, type: 'tts', state: 'start' });
        send(ws, { session_id: session, type: 'tts', state: 'sentence_start', text: spoken });
        send(ws, { session_id: session, type: 'tts', state: 'stop' }); return;
      }
      const mp3 = await synthesize(spoken);
      const pcm = await mp3ToPcm(mp3);
      send(ws, { session_id: session, type: 'tts', state: 'start' });
      send(ws, { session_id: session, type: 'tts', state: 'sentence_start', text: spoken });
      const frame = 1440 * 2; // 60 ms, 24 kHz, mono, PCM 16-bit
      for (let i = 0; i < pcm.length; i += frame) {
        const chunk = Buffer.alloc(frame); pcm.copy(chunk, 0, i, Math.min(i + frame, pcm.length));
        if (ws.readyState !== WebSocket.OPEN) break;
        ws.send(encoder.encode(chunk, 1440), { binary: true });
        // Hardware buffers 60ms packets: use gentle pacing, not burst.
        await new Promise(r => setTimeout(r, 55));
      }
      send(ws, { session_id: session, type: 'tts', state: 'stop' });
    } catch (e) {
      send(ws, { session_id: session, type: 'error', message: e.message });
      send(ws, { session_id: session, type: 'tts', state: 'stop' });
    } finally { busy = false; }
  };
  ws.on('message', (data, binary) => {
    if (binary) {
      if (!listening || busy) return;
      try {
        const pcm = Buffer.from(decoder.decode(data));
        if (total + pcm.length > 16000 * 2 * 15) { void flush(); return; }
        chunks.push(pcm); total += pcm.length;
        if (rms(pcm) > 0.018) { voiceSeen = true; lastVoiceAt = Date.now(); }
        if (voiceSeen && Date.now() - lastVoiceAt > 900 && total > 16000) void flush();
      } catch { send(ws, { type: 'error', message: 'Gói Opus không hợp lệ' }); }
      return;
    }
    let event;
    try { event = JSON.parse(data.toString()); } catch { return; }
    if (event.type === 'hello') {
      if (event.transport !== 'websocket' || event.audio_params?.format !== 'opus') { ws.close(1003, 'Only websocket/opus'); return; }
      send(ws, { type: 'hello', transport: 'websocket', version: 1, session_id: session,
        audio_params: { format: 'opus', sample_rate: 24000, channels: 1, frame_duration: 60 } });
    }
    if (event.type === 'listen') {
      if (event.state === 'start') { reset(); listening = true; }
      if (event.state === 'stop' || event.state === 'detect') { void flush(); }
    }
    if (event.type === 'abort') { reset(); listening = false; }
    if (event.type === 'bila_mode' && ['chat', 'english', 'translate', 'robot'].includes(event.mode)) mode = event.mode;
  });
  ws.on('close', () => { decoder.delete(); encoder.delete(); reset(); });
}

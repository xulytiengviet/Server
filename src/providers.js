import { config } from './config.js';

export class ProviderError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

function requireKey(key, name) { if (!key) throw new ProviderError(`Chưa cấu hình ${name}`, 422); }
async function fetchChecked(url, options, timeout = 30000) {
  let response;
  try { response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) }); }
  catch (e) { throw new ProviderError(`Kết nối nhà cung cấp thất bại: ${e.message}`); }
  if (!response.ok) {
    // Never echo upstream response: may contain credentials and internal information.
    throw new ProviderError(`Nhà cung cấp trả HTTP ${response.status}`, response.status === 429 ? 429 : 502);
  }
  return response;
}
const base = (s) => s.replace(/\/+$/, '');
const systemPrompts = {
  chat: 'Bạn là Bila, trợ lý AI thân thiện. Trả lời ngắn, chính xác, ưu tiên tiếng Việt Unicode.',
  english: 'You are an English tutor for Vietnamese speakers. Reply briefly with: (1) natural English, (2) Vietnamese explanation, (3) one pronunciation or grammar tip. Be encouraging, never invent audio scores.',
  translate: 'You are a precise Vietnamese-English interpreter. Translate to the other language, preserving meaning and tone. Output only the translation unless clarification is needed.',
  robot: 'Bạn là trợ lý giải thích cho robot. Chỉ mô tả ý định; KHÔNG khẳng định rằng động cơ đã chạy, KHÔNG thực thi lệnh phần cứng. Giải thích ngắn gọn bằng tiếng Việt.'
};
function asText(parts) { return (parts || []).map(p => p.text || '').join('').trim(); }
export async function chat({ text, history = [], mode = 'chat', provider = config.llm }) {
  if (provider === 'demo') return { answer: `[MÔ PHỎNG, không gọi API] Tôi đã nhận: ${text}`, usage: { prompt_tokens: 0, completion_tokens: 0 }, model: 'demo' };
  const historyTrimmed = Array.isArray(history) ? history.slice(-8).filter(x => x && ['user', 'assistant'].includes(x.role) && typeof x.content === 'string').map(x => ({ role: x.role, content: x.content.slice(0, 1200) })) : [];
  const messages = [{ role: 'system', content: systemPrompts[mode] || systemPrompts.chat }, ...historyTrimmed, { role: 'user', content: text }];
  if (provider === 'gemini') {
    requireKey(process.env.GOOGLE_API_KEY, 'GOOGLE_API_KEY');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.models.gemini)}:generateContent`;
    const res = await fetchChecked(url, {
      method: 'POST', headers: { 'x-goog-api-key': process.env.GOOGLE_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: systemPrompts[mode] || systemPrompts.chat }] },
        contents: [...historyTrimmed, { role: 'user', content: text }].map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        generationConfig: { maxOutputTokens: config.maxReplyTokens, temperature: 0.5 } })
    });
    const data = await res.json();
    return { answer: asText(data.candidates?.[0]?.content?.parts) || '(Không có văn bản trả về)', model: config.models.gemini,
      usage: { prompt_tokens: data.usageMetadata?.promptTokenCount || 0, completion_tokens: data.usageMetadata?.candidatesTokenCount || 0 } };
  }
  const spec = {
    deepseek: { url: 'https://api.deepseek.com', key: process.env.DEEPSEEK_API_KEY, model: config.models.deepseek },
    ollama: { url: process.env.OLLAMA_URL || 'http://127.0.0.1:11434/v1', key: 'ollama', model: config.models.ollama },
    openrouter: { url: 'https://openrouter.ai/api/v1', key: process.env.OPENROUTER_API_KEY, model: config.models.openrouter }
  }[provider];
  if (!spec) throw new ProviderError('LLM không được hỗ trợ', 400);
  requireKey(spec.key, provider.toUpperCase() + '_API_KEY');
  requireKey(spec.model, provider.toUpperCase() + '_MODEL');
  const res = await fetchChecked(base(spec.url) + '/chat/completions', {
    method: 'POST', headers: { authorization: `Bearer ${spec.key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: spec.model, messages, max_tokens: config.maxReplyTokens, temperature: 0.4, stream: false })
  }, 45000);
  const data = await res.json();
  return { answer: data.choices?.[0]?.message?.content?.trim() || '(Không có văn bản trả về)', usage: data.usage || {}, model: spec.model };
}

export async function transcribe(audio, mimeType, provider = config.asr) {
  if (!Buffer.isBuffer(audio) || !audio.length) throw new ProviderError('Tệp âm thanh trống', 400);
  if (!['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/mpeg', 'audio/mp3'].includes(mimeType)) throw new ProviderError('Chỉ hỗ trợ WAV/MP3', 415);
  if (provider === 'gemini') {
    requireKey(process.env.GOOGLE_API_KEY, 'GOOGLE_API_KEY');
    const model = process.env.GOOGLE_ASR_MODEL || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetchChecked(url, {
      method: 'POST', headers: { 'x-goog-api-key': process.env.GOOGLE_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [
        { text: 'Transcribe the spoken words exactly. Return ONLY the transcript as plain Unicode text. Preserve Vietnamese accents and English words; never invent speech if silent.' },
        { inlineData: { mimeType: mimeType === 'audio/x-wav' || mimeType === 'audio/wave' ? 'audio/wav' : mimeType, data: audio.toString('base64') } }
      ] }], generationConfig: { temperature: 0, maxOutputTokens: 1024 } })
    }, 60000);
    const data = await res.json();
    return { text: asText(data.candidates?.[0]?.content?.parts), provider, model };
  }
  if (provider === 'whisper') {
    // The URL is server-controlled through .env; never taken from an HTTP request.
    const url = process.env.WHISPER_URL;
    requireKey(url, 'WHISPER_URL');
    const form = new FormData();
    form.append('model', process.env.WHISPER_MODEL || 'whisper-1');
    form.append('file', new Blob([audio], { type: mimeType }), mimeType.startsWith('audio/wav') ? 'voice.wav' : 'voice.mp3');
    const res = await fetchChecked(url, { method: 'POST', headers: process.env.WHISPER_API_KEY ? { authorization: `Bearer ${process.env.WHISPER_API_KEY}` } : {}, body: form }, 60000);
    const data = await res.json();
    return { text: String(data.text || ''), provider, model: process.env.WHISPER_MODEL || 'whisper-1' };
  }
  throw new ProviderError('ASR không được hỗ trợ', 400);
}

export async function synthesize(text, slot) {
  if (slot !== undefined && !['male','female'].includes(slot)) throw new ProviderError('Chỉ chấp nhận male/female', 400);
  const voice = slot ? process.env[slot === 'male' ? 'VIENEU_VOICE_MALE' : 'VIENEU_VOICE_FEMALE'] : (process.env.VIENEU_VOICE || 'Ngọc Lan');
  if (!voice) throw new ProviderError('Chưa cấu hình giọng tiếng Việt theo slot', 422);
  if (slot && process.env.VIENEU_VOICE_MALE === process.env.VIENEU_VOICE_FEMALE) throw new ProviderError('Hai slot phải dùng hai giọng khác nhau', 422);
  requireKey(process.env.VIENEU_API_KEY, 'VIENEU_API_KEY');
  if (text.length > config.maxTtsChars) text = text.slice(0, config.maxTtsChars);
  const res = await fetchChecked('https://api.vieneu.io/api/v1/audio/speech', {
    method: 'POST', headers: { authorization: `Bearer ${process.env.VIENEU_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ input: text, voice, response_format: 'mp3' })
  }, 120000);
  return Buffer.from(await res.arrayBuffer());
}

export class UsageMeter {
  constructor() { this.day = ''; this.usd = 0; this.input = 0; this.output = 0; this.calls = 0; }
  reset() { const today = new Date().toISOString().slice(0, 10); if (this.day !== today) { this.day = today; this.usd = 0; this.input = 0; this.output = 0; this.calls = 0; } }
  allowed() { this.reset(); return config.dailyBudget === 0 || this.usd < config.dailyBudget; }
  record(provider, usage) {
    this.reset(); const inTokens = Number(usage.prompt_tokens || 0); const outTokens = Number(usage.completion_tokens || 0);
    if (Number.isFinite(inTokens) && inTokens > 0) this.input += inTokens;
    if (Number.isFinite(outTokens) && outTokens > 0) this.output += outTokens;
    this.calls++;
    // Conservative PEAK DeepSeek Flash estimate (cache misses), US dollars.
    if (provider === 'deepseek' && config.models.deepseek === 'deepseek-flash') this.usd += (inTokens * 0.30 + outTokens * 1.20) / 1e6;
  }
  summary() { this.reset(); return { dayUTC: this.day, estimateUSD: Number(this.usd.toFixed(6)), inputTokens: this.input, outputTokens: this.output, llmCalls: this.calls, limitUSD: config.dailyBudget, note: 'Chỉ ước tính DeepSeek Flash; không bao gồm Google ASR/VieNeu TTS và dịch vụ khác.' }; }
}

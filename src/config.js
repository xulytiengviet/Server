const int = (name, fallback, min, max) => {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw >= min && raw <= max ? Math.floor(raw) : fallback;
};
const choice = (name, fallback, values) => values.includes(process.env[name]) ? process.env[name] : fallback;
export const config = Object.freeze({
  host: process.env.HOST || '127.0.0.1', port: int('PORT', 3000, 1, 65535),
  token: process.env.SERVER_TOKEN || '',
  asr: choice('ASR_PROVIDER', 'gemini', ['gemini', 'whisper']),
  llm: choice('LLM_PROVIDER', 'demo', ['deepseek', 'ollama', 'openrouter', 'gemini', 'demo']),
  tts: choice('TTS_PROVIDER', 'vieneu', ['vieneu', 'off']),
  maxReplyTokens: int('MAX_REPLY_TOKENS', 180, 20, 1024),
  maxAudioBytes: int('MAX_AUDIO_MB', 8, 1, 20) * 1024 * 1024,
  maxTtsChars: int('MAX_TTS_CHARS', 400, 50, 2000),
  rateLimit: int('MAX_REQUESTS_PER_MINUTE', 25, 1, 300),
  dailyBudget: Number.isFinite(Number(process.env.MAX_DAILY_USD)) ? Math.max(0, Number(process.env.MAX_DAILY_USD)) : 0.5,
  ffmpeg: process.env.FFMPEG_BIN || 'ffmpeg',
  models: Object.freeze({
    deepseek: process.env.DEEPSEEK_MODEL || 'deepseek-flash',
    ollama: process.env.OLLAMA_MODEL || 'qwen3:1.7b',
    openrouter: process.env.OPENROUTER_MODEL || '',
    gemini: process.env.GEMINI_LLM_MODEL || 'gemini-2.5-flash-lite'
  })
});
export const llmProviders = ['deepseek', 'ollama', 'openrouter', 'gemini', 'demo'];
export const asrProviders = ['gemini', 'whisper'];
export const modes = ['chat', 'english', 'translate', 'robot'];
export function publicConfig() {
  return { llm: config.llm, asr: config.asr, tts: config.tts, maxReplyTokens: config.maxReplyTokens,
    providers: {
      deepseek: Boolean(process.env.DEEPSEEK_API_KEY),
      ollama: Boolean(process.env.OLLAMA_URL),
      openrouter: Boolean(process.env.OPENROUTER_API_KEY && config.models.openrouter),
      gemini: Boolean(process.env.GOOGLE_API_KEY), demo: true,
      'asr:gemini': Boolean(process.env.GOOGLE_API_KEY),
      'asr:whisper': Boolean(process.env.WHISPER_URL),
      'tts:vieneu': Boolean(process.env.VIENEU_API_KEY)
    } };
}

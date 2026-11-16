const $ = id => document.getElementById(id);
const state = { mode: 'chat', messages: [], token: sessionStorage.getItem('bila_token') || '', busy: false, recording: false, audio: null };
const titles = { chat: ['Trợ lý AI tiếng Việt', 'Một trợ lý, nhiều mô hình. Tiết kiệm token, nhận kết quả Unicode.'], english: ['Luyện giao tiếp tiếng Anh', 'Trò chuyện, luyện câu, nhận giải thích ngữ pháp bằng tiếng Việt.'], translate: ['Phiên dịch Việt – Anh', 'Nói bằng một ngôn ngữ và nhận bản dịch sang ngôn ngữ còn lại.'], robot: ['Robot AI & Safety Gate', 'Kiểm thử Task IR trước khi nối thiết bị. Không điều khiển động cơ thực.'] };
$('token').value = state.token;
function auth() { return state.token ? { authorization: `Bearer ${state.token}` } : {}; }
function notice(text = '') { $('notice').textContent = text; }
async function api(route, options = {}) {
  const response = await fetch(route, { ...options, headers: { ...auth(), ...(options.headers || {}) } });
  const type = response.headers.get('content-type') || '';
  if (!response.ok) { let err; try { err = (await response.json()).error; } catch {} throw Error(err || `HTTP ${response.status}`); }
  return type.includes('application/json') ? response.json() : response.blob();
}
function say(text) { if ($('tts').value !== 'browser' || !('speechSynthesis' in window)) return; speechSynthesis.cancel(); const utter = new SpeechSynthesisUtterance(text.slice(0, 500)); utter.lang = state.mode === 'english' ? 'en-US' : 'vi-VN'; speechSynthesis.speak(utter); }
function addTurn(role, text, subtext = '') {
  const welcome = $('transcript').querySelector('.welcome'); if (welcome) welcome.remove();
  const outer = document.createElement('div'); outer.className = `turn ${role}`;
  const avatar = document.createElement('div'); avatar.className = 'avatar'; avatar.textContent = role === 'user' ? 'U' : 'B';
  const body = document.createElement('div');
  if (subtext) { const meta = document.createElement('div'); meta.className = 'meta'; meta.textContent = subtext; body.append(meta); }
  const bubble = document.createElement('div'); bubble.className = 'bubble'; bubble.textContent = text; body.append(bubble); outer.append(avatar, body);
  $('transcript').append(outer); $('transcript').scrollTop = $('transcript').scrollHeight;
}
async function refresh() {
  try {
    const c = await api('/api/config');
    $('llm').value = c.llm; $('asr').value = c.asr;
    $('api-status').textContent = 'Đã kết nối'; $('status-pill').textContent = '● Máy chủ hoạt động';
    $('status-pill').style.color = '#83f0c0';
    const s = await api('/api/usage'); $('call-count').textContent = String(s.llmCalls);
    $('cost').textContent = '$' + s.estimateUSD.toFixed(4); $('limit').textContent = '$' + s.limitUSD.toFixed(2);
    notice('');
  } catch (e) { $('api-status').textContent = 'Chưa xác thực'; $('status-pill').textContent = '● Cần token hoặc cấu hình'; $('status-pill').style.color = '#ffc1b3'; notice(e.message); }
}
async function ask(text) {
  if (state.busy || !text.trim()) return;
  state.busy = true; $('send').disabled = true; $('mic').disabled = true; notice('Đang xử lý...');
  addTurn('user', text); const history = state.messages.slice(-8);
  try {
    const r = await api('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, mode: state.mode, provider: $('llm').value, history }) });
    let answer = r.answer;
    if (r.robot) answer += '\n\nSafety Gate (mô phỏng):\n' + JSON.stringify(r.robot, null, 2);
    addTurn('assistant', answer, `${$('llm').selectedOptions[0].text} · ${r.model}`);
    state.messages.push({ role: 'user', content: text }, { role: 'assistant', content: r.answer });
    if ($('tts').value === 'vieneu') {
      try { const blob = await api('/api/speech', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: r.answer.slice(0, 400) }) });
        if (state.audio) URL.revokeObjectURL(state.audio); state.audio = URL.createObjectURL(blob); await new Audio(state.audio).play(); }
      catch (e) { notice(`TTS: ${e.message}`); }
    } else say(r.answer);
    if (!$('notice').textContent.startsWith('TTS:')) notice('');
    void refresh();
  } catch (e) { notice(e.message); addTurn('assistant', 'Không thể hoàn tất: ' + e.message); }
  finally { state.busy = false; $('send').disabled = false; $('mic').disabled = false; }
}
$('compose').addEventListener('submit', e => { e.preventDefault(); const t = $('message').value.trim(); if (t) { $('message').value = ''; void ask(t); } });
$('message').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('compose').requestSubmit(); } });
$('connect').addEventListener('click', () => { state.token = $('token').value.trim(); sessionStorage.setItem('bila_token', state.token); void refresh(); });
$('new-chat').addEventListener('click', () => { state.messages = []; $('transcript').replaceChildren(); const box = document.createElement('div'); box.className = 'welcome'; const h = document.createElement('h2'); h.textContent = 'Cuộc trò chuyện mới'; box.append(h); $('transcript').append(box); notice(''); });
for (const btn of document.querySelectorAll('.mode')) btn.addEventListener('click', () => {
  state.mode = btn.dataset.mode; for (const b of document.querySelectorAll('.mode')) b.classList.toggle('active', b === btn);
  $('headline').textContent = titles[state.mode][0]; $('subtitle').textContent = titles[state.mode][1]; state.messages = [];
  $('transcript').replaceChildren(); notice('Đã chuyển chế độ và tạo phiên hội thoại mới.');
});

// Collect Float32 mono PCM in the browser, then downsample and write proper WAV.
function makeWav(frames, sampleRate) {
  const len = frames.reduce((n, a) => n + a.length, 0), joined = new Float32Array(len);
  let p = 0; for (const f of frames) { joined.set(f, p); p += f.length; }
  const outRate = 16000, ratio = sampleRate / outRate, count = Math.floor(joined.length / ratio);
  const bytes = new ArrayBuffer(44 + count * 2), view = new DataView(bytes);
  function str(i, text) { for (let j = 0; j < text.length; j++) view.setUint8(i + j, text.charCodeAt(j)); }
  str(0,'RIFF'); view.setUint32(4,36+count*2,true); str(8,'WAVE'); str(12,'fmt '); view.setUint32(16,16,true);
  view.setUint16(20,1,true); view.setUint16(22,1,true); view.setUint32(24,outRate,true); view.setUint32(28,outRate*2,true);
  view.setUint16(32,2,true); view.setUint16(34,16,true); str(36,'data'); view.setUint32(40,count*2,true);
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i*ratio), end = Math.min(joined.length, Math.floor((i+1)*ratio));
    let sum = 0; for (let j=start; j<end; j++) sum += joined[j];
    const v = Math.max(-1, Math.min(1, sum/Math.max(1,end-start)));
    view.setInt16(44+i*2, v < 0 ? Math.round(v*32768) : Math.round(v*32767),true);
  }
  return new Blob([bytes], { type:'audio/wav' });
}
async function toggleRecord() {
  if (state.recording) {
    state.recording = false; $('mic').classList.remove('active'); $('recording').hidden = true;
    const rec = state.rec; clearTimeout(rec.timer); rec.source.disconnect(); rec.processor.disconnect(); rec.stream.getTracks().forEach(t => t.stop());
    await rec.context.close();
    const wav = makeWav(rec.chunks, rec.rate);
    if (wav.size < 2000) { notice('Âm thanh quá ngắn'); return; }
    $('mic').disabled = true; notice('Đang nhận dạng tiếng nói...');
    try { const result = await api(`/api/transcribe?provider=${encodeURIComponent($('asr').value)}`, { method:'POST', headers: { 'content-type':'audio/wav' }, body:wav });
      if (result.text?.trim()) await ask(result.text.trim()); else notice('ASR không nhận dạng được lời nói.'); }
    catch(e){notice('ASR: '+e.message);}finally{$('mic').disabled=false;}
    return;
  }
  if (state.busy) return;
  if (!navigator.mediaDevices?.getUserMedia) { notice('Micro yêu cầu HTTPS hoặc localhost.'); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation:true, noiseSuppression:true, autoGainControl:true }, video:false });
    const context = new AudioContext(), source = context.createMediaStreamSource(stream), processor = context.createScriptProcessor(4096,1,1);
    const chunks = []; processor.onaudioprocess = ev => { if (state.recording) chunks.push(new Float32Array(ev.inputBuffer.getChannelData(0))); };
    source.connect(processor); processor.connect(context.destination);
    state.rec = { stream, context, source, processor, chunks, rate:context.sampleRate, timer:setTimeout(()=>{if(state.recording)void toggleRecord();},15000) };
    state.recording = true; $('mic').classList.add('active'); $('recording').hidden = false; notice('');
  } catch(e) { notice('Không mở được micro: '+e.message); }
}
$('mic').addEventListener('click', () => { void toggleRecord(); });
void refresh();

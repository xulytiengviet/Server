import test from 'node:test';
import assert from 'node:assert/strict';
import { planRobot } from '../src/robot.js';
import { UsageMeter, transcribe, ProviderError, chat } from '../src/providers.js';

test('STOP is recognized but never dispatched', () => {
  const x = planRobot('Dừng ngay'); assert.equal(x.task_ir.op, 'STOP'); assert.equal(x.dispatched, false);
});
test('motion requires confirmation and is bounded', () => {
  const x = planRobot('tiến 2 giây'); assert.equal(x.task_ir.duration_ms, 2000); assert.equal(x.requires_confirmation, true);
  assert.equal(planRobot('tiến 100 giây').allowed, false);
  assert.equal(planRobot('tiến rồi lùi').allowed, false);
});
test('unrecognized and dangerous instructions fail closed', () => {
  assert.equal(planRobot('bắt đầu phóng máy bay').allowed, false);
  assert.equal(planRobot('giúp tôi dịch từ sách').allowed, false);
});
test('demo LLM stays offline and explicit', async () => {
  const r = await chat({ text: 'Xin chào', provider: 'demo' }); assert.match(r.answer, /MÔ PHỎNG/); assert.equal(r.usage.prompt_tokens, 0);
});
test('ASR validates file MIME and payload before contacting cloud', async () => {
  await assert.rejects(transcribe(Buffer.from('x'), 'audio/webm', 'gemini'), e => e instanceof ProviderError && e.status === 415);
  await assert.rejects(transcribe(Buffer.alloc(0), 'audio/wav', 'gemini'), e => e.status === 400);
});
test('usage meter accumulates estimated deepseek flash fees', () => {
  const u = new UsageMeter(); u.record('deepseek', { prompt_tokens: 1000, completion_tokens: 500 });
  assert.equal(u.summary().estimateUSD, 0.0009); assert.equal(u.summary().llmCalls, 1);
});

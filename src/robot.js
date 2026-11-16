// Deterministic Task IR. Never sends actual motor commands.
const DIRECTIONS = [
  { pattern: /\b(stop|halt|emergency stop|freeze)\b|dừng|đứng lại|ngừng/i, intent: 'stop' },
  { pattern: /\b(forward|go ahead)\b|tiến|đi thẳng/i, intent: 'forward' },
  { pattern: /\b(back|reverse|backward)\b|lùi|đi lùi/i, intent: 'backward' },
  { pattern: /\b(left|turn left)\b|rẽ trái|quay trái/i, intent: 'left' },
  { pattern: /\b(right|turn right)\b|rẽ phải|quay phải/i, intent: 'right' }
];

export function planRobot(text) {
  if (typeof text !== 'string' || text.length > 500) return { allowed: false, reason: 'invalid_command' };
  const matches = DIRECTIONS.filter(({ pattern }) => pattern.test(text));
  if (matches.length !== 1) return { allowed: false, reason: matches.length ? 'ambiguous_direction' : 'unknown_command' };
  const intent = matches[0].intent;
  // Stop is safe to emit as an IR intent, but still no actuator is attached.
  if (intent === 'stop') return { allowed: true, task_ir: { op: 'STOP' }, requires_confirmation: false, dispatched: false };
  const durationMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:s|sec|seconds|giây)\b/i);
  const duration = durationMatch ? Math.round(Number(durationMatch[1].replace(',', '.')) * 1000) : 500;
  if (!Number.isFinite(duration) || duration < 100 || duration > 2000) return { allowed: false, reason: 'duration_out_of_bounds' };
  return { allowed: true, task_ir: { op: 'MOVE', direction: intent, duration_ms: duration, speed: 0.2 }, requires_confirmation: true, dispatched: false };
}

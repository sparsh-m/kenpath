// Stands in for OpenRouter's decisions endpoint in tests. It rejects a request that is not
// shaped as expected, and picks its answer from a word in the description.
import { createServer } from 'node:http';

createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const send = (status, value) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));

  const { state, questions } = JSON.parse(body || '{}');
  const q = questions?.complaint_type;
  const s = questions?.severity;
  const wellFormed =
    req.url === '/decisions' && req.headers.authorization === 'Bearer test-key' &&
    q?.type === 'choice' && Object.keys(q.criteria).length === 61 && s?.type === 'choice' && Object.keys(s.criteria).join() === 'low,medium,high' &&
    state?.slice(1).every((p) => p.image_url?.url.startsWith('data:image/'));
  if (!wellFormed) return send(400, { error: { code: 400, message: 'bad request' } });
  if (state[0].includes('FAIL')) return send(502, { error: { code: 502, message: 'upstream failed' } });
  const choice = state[0].includes('UNSURE') ? 'unclear' : 'pothole';
  const level = state[0].includes('DANGER') ? 'high' : state[0].includes('MINOR') ? 'low' : 'medium';
  const probabilities = { low: 0, medium: 0, high: 0, [level]: 1 };
  send(200, {
    model: 'mock/jev',
    answers: {
      complaint_type: { type: 'choice', choice, confidence: 0.9 },
      severity: { type: 'choice', choice: level, probabilities },
    },
  });
}).listen(8080);

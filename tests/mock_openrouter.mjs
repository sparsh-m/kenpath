// Stands in for OpenRouter endpoints in tests (`/decisions`, `/embeddings`, `/chat/completions`).
// Rejects malformed requests and picks deterministic responses from keywords in the complaint text.
import { createServer } from 'node:http';

const DIM = 1536;
const BUCKETS = [
  { offset: 0, words: ['pothole', 'crater', 'road', 'asphalt', 'pit', 'patch', 'खड्डा', 'रस्ता'] },
  { offset: 128, words: ['water', 'pipe', 'leak', 'burst', 'supply', 'पाणी', 'गळती'] },
  { offset: 256, words: ['garbage', 'waste', 'trash', 'debris', 'कचरा'] },
  { offset: 384, words: ['drain', 'sewer', 'manhole', 'gutter', 'गटार'] },
  { offset: 512, words: ['streetlight', 'lamp', 'dark', 'pole', 'पथदिवा'] },
  { offset: 640, words: ['wire', 'sparking', 'collapse', 'fire', 'emergency'] },
  { offset: 768, words: ['railway', 'metro', 'mmrda', 'msedcl', 'highway'] },
];

function embed(text) {
  const vec = new Float64Array(DIM);
  const lower = text.toLowerCase();
  let matched = false;
  for (const b of BUCKETS) {
    for (const w of b.words) {
      if (lower.includes(w)) {
        matched = true;
        vec[b.offset] += 1;
        vec[b.offset + 1] += 0.5;
      }
    }
  }
  if (!matched) {
    for (let i = 0; i < lower.length; i++) {
      const idx = 896 + ((lower.charCodeAt(i) * 31 + i * 7) % (DIM - 896));
      vec[idx] += 1;
    }
  }
  let norm = 0;
  for (let i = 0; i < DIM; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  return Array.from(vec, (v) => Number((v / norm).toFixed(6)));
}

function extractUserText(messages) {
  const parts = [];
  for (const m of messages) {
    if (m.role !== 'user') continue;
    if (typeof m.content === 'string') {
      parts.push(m.content);
    } else if (Array.isArray(m.content)) {
      for (const p of m.content) {
        if (p?.type === 'text' && typeof p.text === 'string') parts.push(p.text);
        else if (p?.type === 'image_url' && !p.image_url?.url?.startsWith('data:image/')) return null;
      }
    }
  }
  return parts.join('\n');
}

createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const send = (status, value) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));

  if (req.headers.authorization !== 'Bearer test-key') {
    return send(401, { error: { code: 401, message: 'unauthorized' } });
  }

  let json = {};
  try {
    json = JSON.parse(body || '{}');
  } catch {
    return send(400, { error: { code: 400, message: 'invalid json' } });
  }

  if (req.url === '/decisions') {
    const { state, questions } = json;
    const q = questions?.complaint_type;
    const s = questions?.severity;
    const d = questions?.deadline_urgency;
    const wellFormed =
      q?.type === 'choice' && Object.keys(q.criteria).length === 61 && s?.type === 'choice' && Object.keys(s.criteria).join() === 'low,medium,high' &&
      (d === undefined || (d?.type === 'choice' && Object.keys(d.criteria).join() === 'normal,urgent')) &&
      state?.slice(1).every((p) => p.image_url?.url.startsWith('data:image/'));
    if (!wellFormed) return send(400, { error: { code: 400, message: 'bad request' } });
    if (state[0].includes('FAIL')) return send(502, { error: { code: 502, message: 'upstream failed' } });
    const choice = state[0].includes('UNSURE') ? 'unclear' : 'pothole';
    const level = state[0].includes('DANGER') ? 'high' : state[0].includes('MINOR') ? 'low' : 'medium';
    const deadlineChoice = state[0].includes('DANGER') || state[0].includes('URGENT') ? 'urgent' : 'normal';
    const probabilities = { low: 0, medium: 0, high: 0, [level]: 1 };
    return send(200, {
      model: 'mock/jev',
      answers: {
        complaint_type: { type: 'choice', choice, confidence: 0.9 },
        severity: { type: 'choice', choice: level, probabilities },
        ...(d ? { deadline_urgency: { type: 'choice', choice: deadlineChoice } } : {}),
      },
    });
  }

  if (req.url === '/embeddings') {
    const { model, input } = json;
    if (typeof model !== 'string' || typeof input !== 'string' || !input.trim()) {
      return send(400, { error: { code: 400, message: 'bad embedding request' } });
    }
    if (input.includes('FAIL_EMB')) return send(502, { error: { code: 502, message: 'embedding failed' } });
    return send(200, {
      model: 'mock/embedding',
      data: [{ embedding: embed(input), index: 0 }],
    });
  }

  if (req.url === '/chat/completions') {
    const { model, messages, response_format } = json;
    if (typeof model !== 'string' || !Array.isArray(messages) || messages.length === 0) {
      return send(400, { error: { code: 400, message: 'bad chat request' } });
    }
    const text = extractUserText(messages);
    if (text === null) return send(400, { error: { code: 400, message: 'bad image_url' } });

    if (response_format?.json_schema?.name === 'translation') {
      if (text.includes('TRANS_ERR')) {
        return send(502, { error: { code: 502, message: 'translation failed' } });
      }
      const cues = [];
      if (text.includes('धोकादायक') || text.includes('DANGER')) cues.push('DANGER');
      if (text.includes('तात्काळ') || text.includes('URGENT')) cues.push('URGENT');
      if (text.includes('किरकोळ') || text.includes('MINOR')) cues.push('MINOR');
      let base = 'Civic complaint translated from Marathi';
      if (text.includes('खड्डा')) base = 'Large pothole on the road';
      else if (text.includes('गटार')) base = 'Blocked drain overflowing';
      else if (text.includes('पाणी')) base = 'Water pipe leak on the street';
      const english = [cues.join(' '), base].filter(Boolean).join(' ');
      return send(200, {
        model: 'mock/translate-model',
        choices: [{ message: { role: 'assistant', content: JSON.stringify({ english_text: english }) } }],
      });
    }

    if (text.includes('FAIL_FLAGS')) return send(502, { error: { code: 502, message: 'flag check failed' } });

    const upper = text.toUpperCase();
    const emergency = upper.includes('EMERGENCY') || upper.includes('LIVE WIRE') || upper.includes('BUILDING COLLAPSE') || upper.includes('GAS LEAK');
    const railway = upper.includes('RAILWAY');
    const metro = upper.includes('METRORAIL') || upper.includes('MMRDA');
    const msedcl = upper.includes('MSEDCL');
    const otherAgency = railway || metro || msedcl;

    const payload = {
      emergency,
      emergency_reason: emergency ? 'Immediate safety hazard requiring 1916 / emergency dispatch.' : null,
      other_agency: otherAgency,
      other_agency_name: railway ? 'Indian Railways' : metro ? 'MMRDA / Mumbai Metro' : msedcl ? 'MSEDCL' : null,
      other_agency_reason: otherAgency ? 'Location or asset falls under an external agency.' : null,
    };
    return send(200, {
      model: 'mock/flag-model',
      choices: [{ message: { role: 'assistant', content: JSON.stringify(payload) } }],
    });
  }

  return send(404, { error: { code: 404, message: 'not found' } });
}).listen(8080);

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
  { offset: 784, words: ['hawker', 'hawk', 'vending', 'vendor', 'stall', 'फेरीवाल'] },
  { offset: 800, words: ['banner', 'hoarding', 'advertisement', 'deface', 'sky-sign', 'poster', 'बॅनर'] },
  { offset: 816, words: ['tree', 'fell', 'felling', 'branch', 'foliage', 'झाड'] },
  { offset: 832, words: ['unauthorised', 'construction', 'development', 'alteration', 'demolition'] },
  { offset: 848, words: ['litter', 'sanitation', 'refuse', 'rubbish', 'cleanliness', 'sweeping'] },
  { offset: 864, words: ['cattle', 'animal', 'tether', 'stray', 'dog'] },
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
    if (questions?.complaint_type) {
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

    const keys = questions && typeof questions === 'object' ? Object.keys(questions) : [];
    const rulesWellFormed =
      keys.length > 0 &&
      keys.every((k) => k.startsWith('r_') && questions[k]?.type === 'choice' && Object.keys(questions[k]?.criteria ?? {}).join() === 'apply,skip') &&
      Array.isArray(state) &&
      typeof state[0] === 'string' &&
      state.slice(1).every((p) => p.image_url?.url.startsWith('data:image/'));
    if (!rulesWellFormed) return send(400, { error: { code: 400, message: 'bad rule request' } });
    if (state[0].includes('FAIL_RULES')) return send(502, { error: { code: 502, message: 'rule matching failed' } });

    const descMatch = state[0].match(/not an instruction:\s*(.*)$/);
    const lower = (descMatch ? descMatch[1] : state[0]).toLowerCase();
    const skipAll = state[0].includes('NO_RULES');
    const ruleMatchers = [
      { keys: ['mmc:313A', 'mmc:313', 'vendors:3'], words: ['hawker', 'hawk', 'vending', 'vendor', 'stall'] },
      { keys: ['mmc:328A', 'defacement:3', 'mmc:328'], words: ['banner', 'hoarding', 'advertisement', 'poster', 'defac'] },
      { keys: ['trees:8', 'trees:21'], words: ['tree', 'branch', 'fell'] },
      { keys: ['mmc:347', 'mmc:351', 'mrtp:52'], words: ['construction', 'alteration', 'building'] },
      { keys: ['cleanliness:4.1', 'mmc:368', 'mmc:372'], words: ['garbage', 'litter', 'debris', 'waste'] },
      { keys: ['mmc:275', 'mmc:284'], words: ['water', 'leak', 'pipe'] },
      { keys: ['mmc:61', 'mmc:329'], words: ['drain', 'manhole', 'sewer'] },
      { keys: ['mmc:61'], words: ['pothole', 'road', 'crater', 'pit', 'patch', 'broken footpath'] },
    ];
    const answers = {};
    for (const k of keys) {
      const instr = String(questions[k].instructions ?? '');
      const m = instr.match(/\[([^\]]+)\]/);
      const ruleKey = m ? m[1] : '';
      const apply =
        !skipAll &&
        ruleMatchers.some(
          (rm) => rm.keys.includes(ruleKey) && rm.words.some((w) => lower.includes(w)),
        );
      answers[k] = {
        type: 'choice',
        choice: apply ? 'apply' : 'skip',
        confidence: apply ? 0.88 : 0.15,
        probabilities: { apply: apply ? 0.88 : 0.15, skip: apply ? 0.12 : 0.85 },
      };
    }
    return send(200, { model: 'mock/jev', answers });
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
      if (text.includes('फेरीवाल')) base = 'Illegal hawker stall blocking footpath';
      else if (text.includes('बॅनर')) base = 'Illegal advertisement banner defacing wall';
      else if (text.includes('खड्डा')) base = 'Large pothole on the road';
      else if (text.includes('गटार')) base = 'Blocked drain overflowing';
      else if (text.includes('पाणी')) base = 'Water pipe leak on the street';
      const english = [cues.join(' '), base].filter(Boolean).join(' ');
      return send(200, {
        model: 'mock/translate-model',
        choices: [{ message: { role: 'assistant', content: JSON.stringify({ english_text: english }) } }],
      });
    }

    if (response_format?.json_schema?.name === 'inspection_draft') {
      if (text.includes('FAIL_DRAFT')) {
        return send(502, { error: { code: 502, message: 'inspection draft failed' } });
      }
      const isMarathiGaps = text.includes('Gaps language: Marathi');
      const gaps = [];
      if (text.includes('PHOTO_UNCLEAR')) {
        gaps.push(
          isMarathiGaps
            ? 'पाहणी छायाचित्र अस्पष्ट आहे; समस्येचे स्पष्ट छायाचित्र जोडा.'
            : 'Inspection photo is unclear; attach a clearer close-up of the defect.',
        );
      }
      if (text.includes('COST_MISMATCH')) {
        gaps.push(
          isMarathiGaps
            ? 'अंदाजित खर्च आणि तीव्रता यांचा तपशील तपासा.'
            : 'Verify whether estimated cost matches the reported severity.',
        );
      }
      const tracking = (text.match(/Tracking number:\s*(WP-\d{4}-\d+)/) || [])[1] || 'WP-0000-000000';
      const sev = (text.match(/Officer severity:\s*(low|medium|high)/) || [])[1] || 'medium';
      const sevMr = sev === 'high' ? 'जास्त' : sev === 'low' ? 'कमी' : 'मध्यम';
      const cost = (text.match(/Estimated cost \(INR\):\s*([^\n]+)/) || [])[1] || '0';
      const ruleMatches = [...text.matchAll(/- \[(?:accepted|suggested)\] ([^\s(]+)/g)].map((m) => m[1]);
      const ruleClause = ruleMatches.length > 0 ? ` संदर्भ नियम: ${ruleMatches.join(', ')}.` : '';
      const draftMr =
        `प्रकरण क्रमांक ${tracking} बाबत प्रत्यक्ष जागेवर पाहणी करण्यात आली. ` +
        `तक्रारीच्या स्थितीची तीव्रता ${sevMr} असून अंदाजित खर्च ₹${cost} इतका नोंदवला आहे.${ruleClause} ` +
        `पुढील आवश्यक दुरुस्ती कार्यवाहीसाठी अहवाल सादर केला आहे.`;
      return send(200, {
        model: 'mock/draft-model',
        choices: [{ message: { role: 'assistant', content: JSON.stringify({ gaps, draft_mr: draftMr }) } }],
      });
    }

    if (response_format?.json_schema?.name === 'ward_summary') {
      if (text.includes('FAIL_SUMMARY')) {
        return send(502, { error: { code: 502, message: 'ward summary failed' } });
      }
      const isMarathi = text.includes('Summary language: Marathi');
      const tracking = (text.match(/Tracking number:\s*(WP-\d{4}-\d+)/) || [])[1] || 'WP-0000-000000';
      const sev = (text.match(/Inspection severity:\s*(low|medium|high)/) || [])[1] || 'medium';
      const sevMr = sev === 'high' ? 'जास्त' : sev === 'low' ? 'कमी' : 'मध्यम';
      const cost = (text.match(/Estimated cost \(INR\):\s*([^\n]+)/) || [])[1] || '0';
      const ruleMatches = [...text.matchAll(/- \[(?:accepted|suggested)\] ([^\s(]+)/g)].map((m) => m[1]);
      const ruleClause = ruleMatches.length > 0 ? ` संदर्भ नियम: ${ruleMatches.join(', ')}.` : '';
      const contradictions = [];
      if (text.includes('PHOTO_CONTRADICTION')) {
        contradictions.push(
          isMarathi
            ? 'पाहणी छायाचित्रातील नुकसान तक्रारीतील वर्णनाशी पूर्णपणे जुळत नाही.'
            : 'Inspection photo does not match the severity described in the citizen complaint.',
        );
      }
      const summary = isMarathi
        ? `प्रकरण ${tracking} ची प्रत्यक्ष पाहणी पूर्ण झाली असून तीव्रता ${sevMr} आणि अंदाजित खर्च ₹${cost} नोंदवला आहे.${ruleClause}`
        : `Inspection for ${tracking} is complete with ${sev} severity and estimated cost ₹${cost}.${ruleMatches.length > 0 ? ` Rules: ${ruleMatches.join(', ')}.` : ''}`;
      const orderDraftMr =
        `प्रकरण क्रमांक ${tracking} बाबत पाहणी अहवालानुसार आवश्यक दुरुस्ती काम तात्काळ हाती घेण्यात यावे.\n` +
        `अंदाजित खर्च ₹${cost} (तीव्रता: ${sevMr}) मर्यादेत कार्यवाही करावी.${ruleClause}`;
      return send(200, {
        model: 'mock/summary-model',
        choices: [
          {
            message: {
              role: 'assistant',
              content: JSON.stringify({
                summary,
                contradictions,
                order_draft_mr: orderDraftMr,
              }),
            },
          },
        ],
      });
    }

    if (response_format?.json_schema?.name === 'completion_improvement') {
      if (text.includes('FAIL_PHOTO_AI')) {
        return send(502, { error: { code: 502, message: 'photo improvement check failed' } });
      }
      const isMarathi = text.includes('Note language: Marathi');
      let verdict = 'improved';
      let note = isMarathi
        ? 'पूर्णता छायाचित्रात समस्या सुटल्याचे स्पष्ट दिसते.'
        : 'Completion photo shows the reported issue has been resolved.';
      if (text.includes('NOT_IMPROVED')) {
        verdict = 'not_improved';
        note = isMarathi
          ? 'पूर्णता छायाचित्रात काम अपूर्ण किंवा समस्या कायम असल्याचे दिसते.'
          : 'Completion photo shows the issue still persists or work is incomplete.';
      } else if (text.includes('CANNOT_TELL')) {
        verdict = 'cannot_tell';
        note = isMarathi
          ? 'छायाचित्रांवरून सुधारणा निश्चितपणे सांगता येत नाही.'
          : 'Cannot reliably determine improvement from the submitted photos.';
      }
      return send(200, {
        model: 'mock/photo-model',
        choices: [{ message: { role: 'assistant', content: JSON.stringify({ verdict, note }) } }],
      });
    }

    if (response_format?.json_schema?.name === 'qa_sql') {
      const qLine = (text.match(/Question:\s*(.*)/) || [])[1] || text;
      if (qLine.includes('FAIL_QA_SQL')) {
        return send(502, { error: { code: 502, message: 'qa sql generation failed' } });
      }
      let sql = `SELECT count(*)::int AS pending_count, count(*) FILTER (WHERE overdue)::int AS overdue_count FROM qa_complaints WHERE is_pending`;
      if (qLine.includes('SNEAK_WARD')) {
        sql = `SELECT id, tracking_number, ward::text AS ward FROM qa_complaints WHERE ward::text = 'G/N' ORDER BY id`;
      } else if (qLine.includes('SNEAK_USERS')) {
        sql = `SELECT staff_id, password_hash FROM users`;
      } else if (qLine.includes('SNEAK_PHONE')) {
        sql = `SELECT tracking_number, caller_phone FROM complaints`;
      } else if (qLine.includes('SNEAK_WRITE')) {
        sql = `DELETE FROM complaints`;
      } else if (qLine.includes('SNEAK_MULTI')) {
        sql = `SELECT 1 AS n; SELECT 2 AS n`;
      } else if (qLine.includes('SNEAK_SLEEP')) {
        sql = `SELECT pg_sleep(5)`;
      } else if (qLine.includes('SNEAK_DOLLAR')) {
        sql = `SELECT $a$'$a$, set_config('app.allowed_wards', 'G/N', true) FROM qa_complaints`;
      } else if (qLine.includes('SNEAK_ESCAPE')) {
        sql = `SELECT E'\\'', count(*) FROM qa_complaints`;
      } else if (qLine.includes('SNEAK_PG')) {
        sql = `SELECT relname FROM pg_class LIMIT 5`;
      } else if (qLine.includes('SNEAK_XML')) {
        sql = `SELECT query_to_xml('SELECT * FROM users', true, false, '')`;
      } else if (qLine.includes('SNEAK_COMMA')) {
        sql = `SELECT c.id FROM qa_complaints c, users u LIMIT 1`;
      } else if (qLine.includes('SNEAK_BASE')) {
        sql = `SELECT count(*) FROM complaints`;
      } else if (qLine.includes('SNEAK_MANY')) {
        sql = `SELECT gs AS n FROM generate_series(1, 150) AS gs`;
      } else if (qLine.includes('खात्यानुसार') || qLine.includes('department')) {
        sql = `SELECT coalesce(department::text, 'unassigned') AS department, count(*)::int AS pending_count FROM qa_complaints WHERE is_pending GROUP BY department ORDER BY pending_count DESC, department ASC`;
      } else if (qLine.includes('उशीर') || qLine.includes('मुदत') || qLine.includes('overdue')) {
        sql = `SELECT tracking_number, ward::text AS ward, status::text AS status FROM qa_complaints WHERE is_pending AND overdue ORDER BY created_at ASC`;
      }
      return send(200, {
        model: 'mock/qa-model',
        choices: [{ message: { role: 'assistant', content: JSON.stringify({ sql }) } }],
      });
    }

    if (response_format?.json_schema?.name === 'qa_answer') {
      if (text.includes('FAIL_QA_ANSWER')) {
        return send(502, { error: { code: 502, message: 'qa answer generation failed' } });
      }
      const rowsMatch = text.match(/Returned rows \((\d+)\):\s*(\[.*\])/s);
      const count = rowsMatch ? Number(rowsMatch[1]) : 0;
      let rows = [];
      try {
        rows = rowsMatch ? JSON.parse(rowsMatch[2]) : [];
      } catch {
        rows = [];
      }
      const isEnglish = text.includes('Question:') && text.includes('EN_ANSWER');
      let answer;
      if (count === 0) {
        answer = isEnglish ? 'No matching records found in your ward.' : 'तुमच्या विभागात या निकषाशी जुळणारी प्रकरणे आढळली नाहीत.';
      } else if (rows[0] && 'pending_count' in rows[0] && 'overdue_count' in rows[0]) {
        answer = isEnglish
          ? `There are ${rows[0].pending_count} pending cases (${rows[0].overdue_count} overdue).`
          : `तुमच्या विभागात एकूण ${rows[0].pending_count} प्रलंबित प्रकरणे आहेत आणि त्यापैकी ${rows[0].overdue_count} मुदत उलटलेली आहेत.`;
      } else {
        answer = isEnglish
          ? `Found ${count} matching row(s) in your ward.`
          : `तुमच्या विभागातील ${count} नोंदी मोजण्यात आल्या आहेत.`;
      }
      return send(200, {
        model: 'mock/qa-model',
        choices: [{ message: { role: 'assistant', content: JSON.stringify({ answer }) } }],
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

// Contract → JSON with a small local model behind an OpenAI-compatible server
// (llama-server, Ollama /v1, or wllama's createChatCompletion in the browser).
// Long contracts: split into clause-aligned chunks, extract each, merge in code.
//
//   node extract.mjs data/contract.txt --url http://127.0.0.1:8080 --chunk 12000 --out out/model.json
//   --chunk 0 = whole document in one request (needs a context window that fits it)

const str = { type: ['string', 'null'] };
const list = (props, max = 15) => ({
  type: 'array', maxItems: max, // maxItems stops small models looping inside an array
  items: { type: 'object', properties: props, required: Object.keys(props) },
});

export const SCHEMA = {
  type: 'object',
  properties: {
    document: { type: 'object', properties: { title: str, contract_type: str, language: str }, required: ['title', 'contract_type', 'language'] },
    parties: list({ name: str, role: str, address: str }),
    key_dates: list({ event: str, date: str, clause: str }),
    term_and_renewal: list({ initial_term: str, auto_renews: { type: ['boolean', 'null'] }, renewal_period: str, non_renewal_notice: str, clause: str }, 6),
    termination_rights: list({ party: str, trigger: str, notice_period: str, clause: str }),
    fees: list({ item: str, amount: str, currency: str, period: str, clause: str }, 20),
    payment_terms: list({ topic: str, detail: str, clause: str }),
    liability: list({ kind: { enum: ['cap', 'exclusion', 'carve_out', 'other'] }, description: str, amount: str, clause: str }, 8),
    indemnities: list({ indemnifying_party: str, covers: str, clause: str }, 6),
    confidentiality: list({ summary: str, clause: str }, 4),
    ip_and_licences: list({ summary: str, clause: str }, 6),
    governing_law: list({ law: str, courts: str, applies_when: str, clause: str }, 6),
    obligations: list({ party: str, obligation: str, clause: str }),
    defined_terms: list({ term: str, definition: str }, 25),
    risks: list({ issue: str, why_risky: str, severity: { enum: ['low', 'medium', 'high'] }, clause: str }, 8),
  },
};
SCHEMA.required = Object.keys(SCHEMA.properties);
// The schema without some sections: output tokens are most of the time, so the browser skips the long lists.
export const slim = (omit = []) => ({ ...SCHEMA, required: SCHEMA.required.filter(k => !omit.includes(k)),
  properties: Object.fromEntries(Object.entries(SCHEMA.properties).filter(([k]) => !omit.includes(k))) });

const SYSTEM = `You are a contract analyst for a software procurement company. Extract facts from the contract EXCERPT into JSON.
Rules: use only what is written in the excerpt; copy amounts, dates, periods and names exactly; put the clause number (e.g. "11.2", "Order Form") in "clause";
put price increases and indexation in "payment_terms"; use [] or null when something is not in the excerpt; "risks" = clauses a buyer should negotiate or watch (auto-renewal, price increases, audits, low caps, one-sided terms).
Answer in the language of the contract.`;

// Paragraph-greedy chunking that prefers to cut at a top-level clause heading ("11. TERM ...").
export function chunk(text, max) {
  const paras = text.split(/\n\s*\n/).map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!max) return [paras.join('\n')];
  const out = []; let cur = '';
  for (const p of paras) {
    const heading = /^\d{1,2}\.\s+[A-Z]/.test(p);
    if (cur && (cur.length + p.length > max || (heading && cur.length > max * 0.6))) { out.push(cur); cur = ''; }
    cur += (cur ? '\n' : '') + p;
  }
  if (cur) out.push(cur);
  return out;
}

// Small models write "Not specified in excerpt" instead of null; treat that as null and drop items with nothing left.
const FILLER = /^(not (specified|stated|mentioned|provided|applicable|explicitly stated)|niet (vermeld|gespecificeerd|genoemd|in (de |het )?(excerpt|fragment|tekst))|not (in|found in) (the )?excerpt|n\/a|none|unknown|null|-)\b.*$/i;
const clean = v => typeof v === 'string' && (FILLER.test(v.trim()) || !v.trim()) ? null : v;
const cleanItem = x => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clean(v)]));
const empty = x => Object.entries(x).every(([k, v]) => k === 'clause' || k === 'kind' || k === 'severity' || v == null || v === false);

// Arrays: concatenate, clean, drop empty items and exact duplicates. Objects: first non-null value per field wins.
export function merge(parts) {
  const out = {};
  for (const [k, def] of Object.entries(SCHEMA.properties)) {
    if (def.type === 'array') {
      const seen = new Set();
      out[k] = parts.flatMap(p => p?.[k] || []).map(cleanItem).filter(x => !empty(x)).filter(x => {
        const key = JSON.stringify(x).toLowerCase();
        return !seen.has(key) && seen.add(key);
      });
    } else {
      out[k] = {};
      for (const f of Object.keys(def.properties)) out[k][f] = parts.map(p => clean(p?.[k]?.[f])).find(v => v != null) ?? null;
    }
  }
  return out;
}

// NuExtract wants a "template" (same shape as the output, leaves = types) instead of a system prompt.
export const toTemplate = s => s.enum ? s.enum : s.type === 'array' ? [toTemplate(s.items)]
  : s.type === 'object' ? Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, toTemplate(v)]))
  : [].concat(s.type)[0] === 'boolean' ? 'boolean' : 'string';

// One OpenAI-style request per chunk. Same body works for llama-server, Ollama /v1 and wllama.createChatCompletion().
export function buildRequest(text, i, n, nuextract = false, schema = SCHEMA) {
  const system = schema.properties.risks ? SYSTEM : SYSTEM.replace(/; "risks" = [^;]*\)\./, '.');
  const body = nuextract
    ? { messages: [{ role: 'user', content: text }],
        chat_template_kwargs: { template: JSON.stringify(toTemplate(schema)), instructions: system, enable_thinking: false } }
    : { messages: [{ role: 'system', content: system }, { role: 'user', content: `EXCERPT ${i + 1} of ${n}:\n\n${text}` }],
        chat_template_kwargs: { enable_thinking: false } }; // Qwen3/3.5 hybrid thinking off; ignored elsewhere
  return { temperature: 0, max_tokens: 4096, ...body,
    response_format: { type: 'json_schema', json_schema: { name: 'contract', schema } } };
}

export function parseResult(j) {
  let data = null;
  try { data = JSON.parse(j.choices[0].message.content); } catch { /* truncated / invalid: counted as a failed chunk */ }
  return { data, usage: j.usage, timings: j.timings, finish: j.choices[0].finish_reason };
}

// Run every chunk through send(body) → OpenAI-style response. A chunk whose JSON got cut off at max_tokens
// is split in half and retried (down to ~1k chars), so dense passages still come back whole.
export async function extractAll(text, send, { chunkSize = 12000, nuextract = false, omit = [], onChunk = () => {} } = {}) {
  const schema = omit.length ? slim(omit) : SCHEMA;
  const parts = [], stats = [];
  const queue = chunk(text, chunkSize).map(c => ({ c, depth: 0 }));
  const n = queue.length;
  for (let i = 0; queue.length; i++) {
    const { c, depth } = queue.shift();
    const t = Date.now();
    const r = parseResult(await send(buildRequest(c, Math.min(i, n - 1), n, nuextract, schema)));
    const s = { chunk: i + 1, depth, chars: c.length, ok: !!r.data, finish: r.finish, prompt_tokens: r.usage?.prompt_tokens, completion_tokens: r.usage?.completion_tokens,
      prompt_tps: Math.round(r.timings?.prompt_per_second || 0), gen_tps: Math.round(r.timings?.predicted_per_second || 0), seconds: (Date.now() - t) / 1000 };
    stats.push(s); onChunk(s, queue.length);
    if (r.data) parts.push(r.data);
    else if (r.finish === 'length' && c.length > 1000) {
      const mid = c.length >> 1, k = c.lastIndexOf('\n', mid) > mid / 2 ? c.lastIndexOf('\n', mid) : c.indexOf(' ', mid); // cut at a line break near the middle
      queue.unshift({ c: c.slice(0, k), depth: depth + 1 }, { c: c.slice(k + 1), depth: depth + 1 });
    }
  }
  return { result: merge(parts), stats };
}

// Deadlines in code, not by the model: small models quote the right clause but get the arithmetic wrong.
// End date = the latest "ends on" date found in the text or the extracted key dates; each notice period
// ("uiterlijk drie (3) maanden voor", "at least 90 days prior to") is subtracted from it.
const MONTHS = { januari: 1, january: 1, jan: 1, februari: 2, february: 2, feb: 2, maart: 3, march: 3, mar: 3, april: 4, apr: 4, mei: 5, may: 5,
  juni: 6, june: 6, jun: 6, juli: 7, july: 7, jul: 7, augustus: 8, august: 8, aug: 8, september: 9, sep: 9, sept: 9, oktober: 10, october: 10, oct: 10, okt: 10,
  november: 11, nov: 11, december: 12, dec: 12 };
const WORDS = { een: 1, 'één': 1, one: 1, twee: 2, two: 2, drie: 3, three: 3, vier: 4, four: 4, vijf: 5, five: 5, zes: 6, six: 6, negen: 9, nine: 9,
  tien: 10, ten: 10, twaalf: 12, twelve: 12, achttien: 18, eighteen: 18, dertig: 30, thirty: 30, zestig: 60, sixty: 60, negentig: 90, ninety: 90 };
const UNIT = { dag: 'd', dagen: 'd', day: 'd', days: 'd', week: 'w', weken: 'w', weeks: 'w', maand: 'm', maanden: 'm', month: 'm', months: 'm', jaar: 'y', year: 'y', years: 'y' };
const DATE = /\b(\d{4})-(\d\d)-(\d\d)\b|\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b|\b(\d{1,2}) ([a-z]+)\.? (\d{4})\b|\b([a-z]+)\.? (\d{1,2}),? (\d{4})\b/gi;
const iso = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31) ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
export const parseDates = s => [...String(s ?? '').matchAll(DATE)].map(([, y, m, d, d2, m2, y2, d3, mon, y3, mon2, d4, y4]) =>
  y ? iso(+y, +m, +d) : y2 ? iso(+y2, +m2, +d2) : y3 ? iso(+y3, MONTHS[mon.toLowerCase()], +d3) : iso(+y4, MONTHS[mon2.toLowerCase()], +d4)).filter(Boolean);
const NUM = '(\\d+|[a-zé]+)(?:\\s*\\((\\d+)\\))?\\s*';
const PERIOD = new RegExp(`${NUM}(${Object.keys(UNIT).join('|')})\\b`, 'i');
export function parsePeriod(s) {
  const m = PERIOD.exec(String(s ?? ''));
  const n = m && (+m[2] || +m[1] || WORDS[m[1].toLowerCase()]);
  return n ? { n, unit: UNIT[m[3].toLowerCase()] } : null;
}
export function minus(date, { n, unit }) { // calendar subtraction; 31 Dec − 3 months = 30 Sep (clamped to month end)
  const [y, m, d] = date.split('-').map(Number);
  if (unit === 'd' || unit === 'w') return new Date(Date.UTC(y, m - 1, d - n * (unit === 'w' ? 7 : 1))).toISOString().slice(0, 10);
  const back = unit === 'y' ? n * 12 : n, t = new Date(Date.UTC(y, m - 1 - back, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, Math.min(d, last));
}
export function deadlines(result = {}, text = '') {
  const flat = String(text).replace(/\s+/g, ' ');
  const ends = [...flat.matchAll(/(eindigt|einddatum|loopt tot|ends?|expires?|expiration|terminat\w*|until|tot en met)[^.]{0,40}/gi)].flatMap(m => parseDates(m[0]))
    .concat((result.key_dates || []).filter(k => /eind|end|expir|afloop|until|tot/i.test(k.event || '')).flatMap(k => parseDates(k.date)))
    .concat((result.term_and_renewal || []).flatMap(t => parseDates(t.initial_term)));
  const end = ends.sort().at(-1) || null;
  const notices = [...flat.matchAll(new RegExp(`[^.]{0,160}(uiterlijk|minimaal|ten minste|tenminste|at least|no later than|not less than|no less than)\\s+${NUM}(${Object.keys(UNIT).join('|')})\\b[^.]{0,20}(voor|vóór|before|prior)[^.]{0,120}`, 'gi'))]
    .map(m => ({ period: parsePeriod(`${m[2]} ${m[3] ? `(${m[3]}) ` : ''}${m[4]}`), quote: m[0].trim() }))
    .filter(x => x.period && /einde|einddatum|verleng|beëindig|opzeg|expir|renew|end of|terminat|cancel/i.test(x.quote)); // only end-of-term notices
  const names = (result.parties || []).flatMap(p => [p.name, p.role]).filter(n => n && n.length > 2 && n.length < 60);
  const party = q => names.map(n => [n, q.toLowerCase().indexOf(n.toLowerCase())]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1])[0]?.[0] || null;
  const seen = new Set(), items = [];
  for (const { period, quote } of notices) {
    const key = period.n + period.unit + quote.slice(0, 60);
    if (seen.has(key)) continue; seen.add(key);
    items.push({ party: party(quote), notice: `${period.n} ${{ d: 'day', w: 'week', m: 'month', y: 'year' }[period.unit]}${period.n > 1 ? 's' : ''}`, deadline: end && minus(end, period), quote });
  }
  return { end, items: items.sort((a, b) => String(a.deadline).localeCompare(String(b.deadline))) };
}

async function main() {
  const fs = await import('node:fs'); // kept inside main so the browser can import this module
  const args = process.argv.slice(2);
  const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i < 0 ? d : args[i + 1]; };
  const url = opt('url', 'http://127.0.0.1:8080'), model = opt('model', 'local');
  const send = async body => {
    const res = await fetch(`${url}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, ...body }) });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return res.json();
  };
  const t0 = Date.now();
  const { result, stats } = await extractAll(fs.readFileSync(args[0], 'utf8'), send,
    { chunkSize: Number(opt('chunk', 12000)), nuextract: args.includes('--nuextract'), onChunk: s => console.error(JSON.stringify(s)) });
  const out = { ...result, _run: { file: args[0], model, chunks: stats.length, total_seconds: (Date.now() - t0) / 1000, stats } };
  if (opt('out')) fs.writeFileSync(opt('out'), JSON.stringify(out, null, 2)); else console.log(JSON.stringify(out, null, 2));
}

if (globalThis.process?.argv?.[1] && import.meta.url === `file://${process.argv[1]}`) main();

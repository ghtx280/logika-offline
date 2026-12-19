import type { Task } from './types';

export function itemText(item: any): string {
  if (!item) return '';
  const v = item.value || item;
  if (v && typeof v.text === 'string') return v.text;
  if (v && v.mediaDto) return '[картинка ' + (v.mediaDto.id != null ? v.mediaDto.id : '') + ']';
  if (item.type === 'image') return '[картинка]';
  return '';
}
export function itemValueId(item: any): string | null {
  if (!item) return null;
  const v = item.value || item;
  return (v && v.id) || item.id || null;
}
export function choiceGrade(task: Task, selected2d: string[][]) {
  const qs = task.questionList || [];
  let correct = 0;
  qs.forEach((q, i) => {
    const want = new Set((q.answerList || []).filter(a => a.isCorrect).map(a => a.id));
    const got = new Set((selected2d && selected2d[i]) || []);
    if (want.size === got.size && [...want].every(x => got.has(x))) correct++;
  });
  return { correct, total: qs.length, allCorrect: qs.length > 0 && correct === qs.length };
}
export function gapValuesFromSaved(answers: any): Record<string, string> {
  const out: Record<string, string> = {};
  if (!answers || typeof answers !== 'object') return out;
  const gm = answers.gapMap || answers;
  for (const [k, v] of Object.entries<any>(gm)) {
    if (typeof v === 'string') out[k] = v;
    else if (v && typeof v === 'object') for (const [ik, iv] of Object.entries<any>(v)) if (typeof iv === 'string') out[ik] = iv;
  }
  return out;
}
export function normText(s: any): string { return String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase(); }
export function gapGrade(correctBySpanId: Record<string, string>, values: Record<string, string>) {
  let correct = 0; const ids = Object.keys(correctBySpanId);
  for (const id of ids) if (normText(values[id]) === normText(correctBySpanId[id])) correct++;
  return { correct, total: ids.length, allCorrect: ids.length > 0 && correct === ids.length };
}
export function pairGrade(correctPairs: any[], savedPairs: any[], leftKey: string, rightKey: string) {
  const correct = new Map<string | null, string | null>();
  for (const p of correctPairs) correct.set(itemValueId(p[leftKey]), itemValueId(p[rightKey]));
  let hit = 0;
  for (const p of savedPairs || []) {
    if (correct.get(itemValueId(p[leftKey])) === itemValueId(p[rightKey])) hit++;
  }
  return { correct: hit, total: correct.size, allCorrect: correct.size > 0 && hit === correct.size };
}

export function keyboardNormalize(s: any): string {
  return String(s ?? '').replace(/\r\n?/g, '\n').trimEnd();
}
export interface KeyboardGrade { allCorrect: boolean; correct: number; total: number }
export function keyboardGrade(task: Task, typed: string): KeyboardGrade {
  const ce = (task && task.contentExtra) || {};
  const want = keyboardNormalize(ce.taskText || '');
  const got = keyboardNormalize(typed);
  const wantChars = Array.from(want);
  const gotChars = Array.from(got);
  let correct = 0;
  for (let i = 0; i < wantChars.length; i++) if (gotChars[i] === wantChars[i]) correct++;
  return { allCorrect: want.length > 0 && got === want, correct, total: wantChars.length };
}
function parseHtmlAttrs(s: any): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>`=]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(s || '')))) {
    const key = m[1].toLowerCase();
    if (key === '/') continue;
    out[key] = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
  }
  return out;
}
export interface SelectedWordGroup { ids: string[]; rightIds: string[] }
export function chooseSelectedWordGroups(html: any): SelectedWordGroup[] {
  const src = String(html || '');
  const blocks: string[] = [];
  const blockRe = /<(p|div|li|td|th|h[1-6])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi;
  let bm: RegExpExecArray | null;
  while ((bm = blockRe.exec(src))) blocks.push(bm[2]);
  if (!blocks.length) blocks.push(src);
  const groups: SelectedWordGroup[] = [];
  for (const inner of blocks) {
    const spans: { id: string; right: boolean }[] = [];
    const spanRe = /<span\b([^>]*)>([\s\S]*?)<\/span\s*>/gi;
    let sm: RegExpExecArray | null;
    while ((sm = spanRe.exec(inner))) {
      const attrs = parseHtmlAttrs(sm[1]);
      const hasVariant = Object.prototype.hasOwnProperty.call(attrs, 'data-variant');
      const hasRight = Object.prototype.hasOwnProperty.call(attrs, 'data-right-variant');
      if (!hasVariant && !hasRight) continue;
      const id = String(attrs.id || '').trim();
      if (!id) continue;
      spans.push({ id, right: hasRight });
    }
    if (spans.length) groups.push({ ids: spans.map(s => s.id), rightIds: spans.filter(s => s.right).map(s => s.id) });
  }
  return groups;
}
export interface SelectedWordGrade { allCorrect: boolean; correct: number; total: number }
export function chooseSelectedWordGrade(task: Task, selectedIds: string[] | { selectedIds?: string[] } | null): SelectedWordGrade {
  const ce = (task && task.contentExtra) || {};
  const groups = chooseSelectedWordGroups(ce.html || '');
  const raw = selectedIds && typeof selectedIds === 'object' && !Array.isArray(selectedIds) && Array.isArray(selectedIds.selectedIds)
    ? selectedIds.selectedIds
    : selectedIds;
  const sel = new Set((Array.isArray(raw) ? raw : []).map(x => String(x)));
  const known = new Set<string>();
  let correct = 0;
  for (const g of groups) {
    for (const id of g.ids) known.add(id);
    const right = new Set(g.rightIds);
    const got = g.ids.filter(id => sel.has(id));
    const ok = right.size > 0 && got.length === right.size && [...right].every(id => sel.has(id));
    if (ok) correct++;
  }
  let stray = 0;
  for (const id of sel) if (!known.has(id)) stray++;
  const total = groups.length;
  return { allCorrect: total > 0 && correct === total && stray === 0, correct, total };
}
export function sequenceColumnsFromSaved(answers: any): any[] | null {
  if (Array.isArray(answers)) return answers;
  if (answers && Array.isArray(answers.columns)) return answers.columns;
  return null;
}
export function sequenceGrade(task: Task, saved: any) {
  const cols = sequenceColumnsFromSaved(saved);
  if (!cols) return { correct: 0, total: 0, allCorrect: false };
  const ce = (task && task.contentExtra) || {};
  const noOrder = !!ce.disableOrderCheckingInsideColumn;
  const taskCols = ce.columns || [];
  let correct = 0, total = 0;
  taskCols.forEach((tc: any, ci: number) => {
    const sc = cols[ci] || {};
    const want = (tc.items || []).map(itemValueId);
    const got = (sc.items || []).map(itemValueId);
    total += want.length;
    if (noOrder) {
      const gotSet = new Set(got);
      for (const id of want) if (gotSet.has(id)) correct++;
    } else {
      want.forEach((id: string | null, i: number) => { if (got[i] === id) correct++; });
    }
  });
  return { correct, total, allCorrect: total > 0 && correct === total };
}
export function decodeEntities(s: any): string {
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#0*39;/g, "'").replace(/&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch (_) { return m; } })
    .replace(/&#([0-9]+);/g, (m, n) => { try { return String.fromCodePoint(Number(n)); } catch (_) { return m; } })
    .replace(/&amp;/gi, '&');
}
export function normalizeOutput(s: any): string {
  const LF = String.fromCharCode(10), CR = String.fromCharCode(13);
  let t = String(s ?? '').split(String.fromCharCode(0xFEFF)).join('');
  t = t.split(String.fromCharCode(0xA0)).join(' ');
  const lines = t.split(LF).map(l => { let x = l; while (x.endsWith(CR)) x = x.slice(0, -1); return x.replace(/[ \t]+$/, ''); });
  while (lines.length && lines[0] === '') lines.shift();
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.join(LF);
}
function decodePre(html: string): string {
  const LF = String.fromCharCode(10);
  return normalizeOutput(decodeEntities(String(html).replace(/<br[^>]*>/gi, LF).replace(/<[^>]+>/g, '')));
}
export function expectedPreBlocks(task: Task): string[] {
  const subs = (task && task.subTaskList) || [];
  const out: string[] = [];
  for (const s of subs) {
    if (!/очік/i.test(s.title || '')) continue;
    const html = String(s.description || '');
    const re = /<pre[^>]*>([\s\S]*?)<\/pre>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html))) { const t = decodePre(m[1]); if (t) out.push(t); }
    if (out.length) continue;
    // Quill code-blocks (div.ql-code-block) замість <pre>
    const blocks: string[] = [];
    const blockRe = /<div[^>]*class="[^"]*\bql-code-block\s*"[^>]*>([\s\S]*?)<\/div>/gi;
    let bm: RegExpExecArray | null;
    while ((bm = blockRe.exec(html))) { const t = decodePre(bm[1]); if (t) blocks.push(t); }
    if (blocks.length) out.push(blocks.join(String.fromCharCode(10)));
  }
  return out;
}
export function expectedOutput(task: Task): string | null {
  const blocks = expectedPreBlocks(task);
  return blocks.length ? blocks[0] : null;
}
const ANNOT_RE = /(?:#|\/\/)\s*(вводить користувач|результат)/i;
function lineAnnot(line: string): { kind: 'input' | 'result'; index: number; before: string } | null {
  const m = String(line || '').match(ANNOT_RE);
  if (!m) return null;
  return { kind: /вводить/i.test(m[1]) ? 'input' : 'result', index: m.index!, before: String(line).slice(0, m.index).replace(/\s+$/, '') };
}
// Розділяє «підказка + значення» в рядках очікуваного результату.
// Значення — після останнього роздільника :/? , за яким іде пробіл (або кінець рядка = підказка без значення).
function splitPromptValue(s: string): { prompt: string; value: string } {
  const text = String(s || '').trim();
  if (!text) return { prompt: '', value: '' };
  const re = /([:?])(?=\s|$)/g;
  let last = -1, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const after = text.slice(m.index + 1).trim();
    if (after) last = m.index;
    else if (last < 0) return { prompt: text, value: '' };
  }
  if (last >= 0) return { prompt: text.slice(0, last + 1).trim(), value: text.slice(last + 1).trim() };
  return { prompt: '', value: text };
}
export interface ExpectedSpec {
  applicable: boolean; raw: string | null; expected: string | null; expectedDisplay: string | null;
  annotated: boolean; inputs: string[]; expectedLines: string[] | null; reason: string;
}
function expectedHasImage(task: Task): boolean {
  for (const s of (task && task.subTaskList) || []) {
    if (!/очік/i.test(s.title || '')) continue;
    if (/<img\b/i.test(String(s.description || ''))) return true;
  }
  return false;
}
export function expectedSpec(task: Task): ExpectedSpec {
  const raw = expectedOutput(task);
  const res: ExpectedSpec = { applicable: false, raw, expected: raw, expectedDisplay: raw, annotated: false, inputs: [], expectedLines: null, reason: 'no-expected' };
  if (!raw) { if (expectedHasImage(task)) res.reason = 'image-expected'; return res; }
  res.applicable = true;
  const lines = raw.split(String.fromCharCode(10));
  const platform = lines.some(l => /^\s*(Input|Output)\s*:/i.test(l));
  const inputs: string[] = [], expLines: string[] = [];
  if (platform) {
    res.annotated = true;
    let mode: 'out' | 'inputValues' = 'out';
    for (const lineRaw of lines) {
      const line = lineRaw.replace(/\r/g, '');
      const trimmed = line.trim();
      let m: RegExpMatchArray | null;
      if ((m = line.match(/^\s*Input\s*:\s*(.*)$/i))) {
        const rest = (m[1] || '').trim();
        if (!rest || /[:?]$/.test(rest)) { mode = 'inputValues'; continue; }
        const pv = splitPromptValue(rest);
        if (pv.value) inputs.push(pv.value);
        mode = 'out';
        continue;
      }
      if ((m = line.match(/^\s*Output\s*:\s*(.*)$/i))) {
        mode = 'out';
        const rest = (m[1] || '').trim();
        if (rest) expLines.push(rest);
        continue;
      }
      if (mode === 'inputValues') {
        if (!trimmed) { mode = 'out'; continue; }
        inputs.push(trimmed);
        continue;
      }
      if (trimmed) expLines.push(trimmed);
    }
    res.inputs = inputs; res.expectedLines = expLines; res.expectedDisplay = raw;
    return res;
  }
  const annotated = lines.some(l => lineAnnot(l));
  if (!annotated) { res.expectedLines = lines; return res; }
  res.annotated = true;
  for (const line of lines) {
    const a = lineAnnot(line);
    if (!a) { const t = line.trim(); if (t) expLines.push(t); continue; }
    const content = a.before.trim();
    if (a.kind === 'input') {
      const pv = splitPromptValue(content);
      if (pv.value) inputs.push(pv.value);
    } else if (content) expLines.push(content);
  }
  res.inputs = inputs; res.expectedLines = expLines; res.expectedDisplay = raw;
  return res;
}
function lineNorm(s: any): string { return String(s ?? '').replace(/[\uFEFF\u00a0]/g, ' ').trim().replace(/[ \t]+/g, ' '); }
function isWordChar(ch: string): boolean { return !!ch && /[\p{L}\p{N}_]/u.test(ch); }
function lineFoundInHay(hay: string, want: string, from: number): number {
  let pos = from;
  for (;;) {
    const i = hay.indexOf(want, pos);
    if (i < 0) return -1;
    const before = i > 0 ? hay[i - 1] : '';
    const after = hay[i + want.length] || '';
    const okBefore = !before || !isWordChar(before) || !isWordChar(want[0]);
    const okAfter = !after || !isWordChar(after) || !isWordChar(want[want.length - 1]);
    if (okBefore && okAfter) return i;
    pos = i + 1;
  }
}
export interface PythonGrade {
  applicable: boolean; allCorrect: boolean; reason: string; expected: string | null;
  expectedDisplay: string | null; got: string; error: string; inputs: string[];
}
export function pythonAutoGrade(task: Task, run: { code?: number; stdout?: string; stderr?: string; timedOut?: boolean } | null): PythonGrade {
  const LF = String.fromCharCode(10);
  const res: PythonGrade = { applicable: false, allCorrect: false, reason: 'no-expected', expected: null, expectedDisplay: null, got: '', error: '', inputs: [] };
  if (!task || task.mechanicType !== 'PYTHON') return res;
  if (!(task.result && task.result.resultCheck === 'auto')) { res.reason = 'manual'; return res; }
  const spec = expectedSpec(task);
  if (!spec.applicable) { res.reason = spec.reason || 'no-expected'; return res; }
  res.applicable = true; res.expected = spec.expected; res.expectedDisplay = spec.expectedDisplay; res.inputs = spec.inputs;
  if (!run) { res.reason = 'no-run'; return res; }
  const stderr = String(run.stderr || '');
  if (/EOFError/.test(stderr)) { res.applicable = false; res.reason = 'input'; return res; }
  if (run.timedOut) { res.reason = 'timeout'; return res; }
  if (Number(run.code) !== 0) {
    res.reason = 'error';
    res.error = stderr.split(LF).map(x => x.trim()).filter(Boolean).slice(-3).join(LF);
    return res;
  }
  const got = normalizeOutput(run.stdout || '');
  res.got = got;
  if (spec.annotated) {
    const wantLines = (spec.expectedLines || []).map(lineNorm).filter(Boolean);
    const hay = got.split(LF).map(lineNorm).filter(Boolean).join(LF);
    let pos = 0, ok = wantLines.length > 0;
    for (const l of wantLines) {
      const i = lineFoundInHay(hay, l, pos);
      if (i < 0) { ok = false; break; }
      pos = i + l.length;
    }
    res.allCorrect = ok;
  } else {
    res.allCorrect = got === normalizeOutput(spec.expected);
  }
  res.reason = res.allCorrect ? 'match' : 'mismatch';
  return res;
}
export function runStdinForTask(task: Task): string {
  const spec = expectedSpec(task);
  if (!spec.annotated) return '';
  return spec.inputs.join(String.fromCharCode(10)) + (spec.inputs.length ? String.fromCharCode(10) : '');
}
function seededRandom(seed: number) {
  let s = (Number(seed) || 1) >>> 0;
  if (!s) s = 0x9e3779b9;
  return function () {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
export function shuffled<T>(arr: T[], seed?: string | number | null): T[] {
  const out = (arr || []).slice();
  let h = 2166136261;
  const str = String(seed == null ? '' : seed);
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  const rnd = seededRandom(h);
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = out[i]; out[i] = out[j]; out[j] = t; }
  return out;
}

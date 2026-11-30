// Question forms: a bot's reply may hold a fenced `question-form` block of JSON. Ported from the desktop's
// src/gui/question-form.js, the same rules and the same answer message, so the harness reads both alike.
// The JSON is untrusted: the parser returns a fresh object of known keys only, or null; it never throws.

export const TYPES = ['radio', 'checkbox', 'select', 'text', 'textarea', 'range', 'color'] as const;
export type QuestionType = (typeof TYPES)[number];
const CHOICE = new Set(['radio', 'checkbox', 'select']);
const MAX_TEXT = 20000;
export const NO_COLOR = '#000000';

export interface Question {
  id: string;
  label: string;
  type: QuestionType;
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  allow_custom?: boolean;
  default?: string | number | string[];
}

export interface QuestionForm {
  id: string;
  title?: string;
  questions: Question[];
}

export type Value = string | number | string[];

// Bot-written labels and ids end up in the user's message, so a line break or control character fails the form.
const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]/;
const str = (v: unknown, min: number, max: number): v is string => typeof v === 'string' && v.length >= min && v.length <= max;
const plain = (v: unknown, min: number, max: number): v is string => str(v, min, max) && !CONTROL.test(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function question(q: any): Question | null {
  if (!q || typeof q !== 'object' || Array.isArray(q)) return null;
  if (!plain(q.id, 1, 64) || !plain(q.label, 1, 200) || !(TYPES as readonly string[]).includes(q.type)) return null;
  const out: Question = { id: q.id, label: q.label, type: q.type };
  if (CHOICE.has(q.type)) {
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 12 || !q.options.every((o: unknown) => plain(o, 1, 200))) return null;
    out.options = [...q.options];
  }
  if (q.type === 'range') {
    if (!num(q.min) || !num(q.max) || q.min >= q.max) return null;
    if (q.step !== undefined && !(num(q.step) && q.step > 0)) return null;
    out.min = q.min;
    out.max = q.max;
    if (q.step !== undefined) out.step = q.step;
  }
  if (q.allow_custom !== undefined) {
    if (typeof q.allow_custom !== 'boolean') return null;
    out.allow_custom = q.allow_custom;
  }
  const d = q.default;
  if (q.type === 'checkbox' ? Array.isArray(d) && d.every((x: unknown) => out.options!.includes(x as string))
    : CHOICE.has(q.type) ? out.options!.includes(d)
    : q.type === 'range' ? num(d)
      : q.type === 'color' ? typeof d === 'string' && /^#[0-9a-fA-F]{6}$/.test(d)
        : typeof d === 'string') out.default = Array.isArray(d) ? [...d] : d;
  return out;
}

/** A valid form (a clean copy) from a block's text, or null. */
export function parseQuestionForm(text: unknown): QuestionForm | null {
  if (typeof text !== 'string' || text.length > MAX_TEXT) return null;
  let raw: any;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!plain(raw.id, 1, 64)) return null;
  if (raw.title !== undefined && !plain(raw.title, 0, 120)) return null;
  if (!Array.isArray(raw.questions) || raw.questions.length < 1 || raw.questions.length > 5) return null;
  const questions = raw.questions.map(question);
  if (questions.some((q: Question | null) => !q) || new Set(questions.map((q: Question) => q.id)).size !== questions.length) return null;
  const out: QuestionForm = { id: raw.id, questions };
  if (raw.title !== undefined) out.title = raw.title;
  return out;
}

/** Starting answers: each question's default, else empty. */
export function initialValues(form: QuestionForm): Record<string, Value> {
  const v: Record<string, Value> = {};
  for (const q of form.questions) v[q.id] = q.default ?? (q.type === 'checkbox' ? [] : q.type === 'range' ? q.min! : q.type === 'color' ? NO_COLOR : '');
  return v;
}

const oneLine = (s: unknown) => String(s).replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ').trim();

/** The answers as the user's next message, word for word as the desktop sends them. */
export function answersMessage(form: QuestionForm, values: Record<string, Value>, others: Record<string, string> = {}): string {
  const lines = form.questions.map(q => {
    const v = values?.[q.id];
    const custom = oneLine(others?.[q.id] ?? '');
    let a: string;
    if (q.type === 'checkbox') a = [...(Array.isArray(v) ? v : []).map(oneLine).filter(Boolean), ...(custom ? [custom] : [])].join(', ');
    else if (q.type === 'textarea') a = String(v ?? '').trim().split(/\r?\n/).join('\n  ');
    else a = custom || (v === undefined || v === null ? '' : oneLine(v));
    return `- ${oneLine(q.label)}: ${a || '(no answer)'}`;
  });
  return `Form answers (${oneLine(form.id)}):\n${lines.join('\n')}`;
}

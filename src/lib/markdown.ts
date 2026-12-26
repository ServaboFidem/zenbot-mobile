// Bot replies are Markdown, rendered safely: only marked's tokenizer is used, never its HTML output, and the tokens
// become a small tree the app draws with native text. Raw HTML is shown as the text it is, an image becomes its
// address (nothing is fetched), and a link always shows its full real address. A fenced `question-form` block that
// parses becomes a form; one that does not stays a code block.

import { Lexer, type Token, type Tokens } from 'marked';
import { parseQuestionForm, type QuestionForm } from './question-form';

export type Inline =
  | { t: 'text'; s: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'del'; c: Inline[] }
  | { t: 'code'; s: string }
  | { t: 'link'; href: string; c: Inline[] }
  | { t: 'br' };

export type Align = 'left' | 'center' | 'right';
/** Every row has as many cells as the header, and `align` one entry a column. */
export type TableBlock = { type: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] };

export type Block =
  | TableBlock
  | { type: 'p'; c: Inline[] }
  | { type: 'h'; level: number; c: Inline[] }
  | { type: 'code'; lang: string; text: string }
  | { type: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'hr' }
  | { type: 'form'; form: QuestionForm };

const MAX_DEPTH = 8;

const PROSE = new Set(['', 'text', 'plaintext', 'txt', 'prompt', 'markdown', 'md']);

/** A code block with no language, or a plain-text one (a prompt, a message to paste), wraps its lines; real code
 *  keeps them and scrolls. The desktop's rule (`src/gui/copy.js`). */
export const isProse = (lang: string): boolean => PROSE.has(langWord(lang).toLowerCase());

/** The first word of a fence's info string, as written: the language, without a title or other words after it. */
export const langWord = (lang: string): string => lang.trim().split(/\s+/)[0];

/** The address a link may open: http and https only. Anything else is shown and never opened. */
export function openable(href: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(href);
}

function inline(tokens: Token[] | undefined, depth = 0): Inline[] {
  if (!tokens) return [];
  if (depth > MAX_DEPTH) return [{ t: 'text', s: tokens.map(t => t.raw).join('') }];
  const out: Inline[] = [];
  for (const tok of tokens) {
    switch (tok.type) {
      case 'text': {
        const t = tok as Tokens.Text;
        if (t.tokens?.length) out.push(...inline(t.tokens, depth + 1));
        else out.push({ t: 'text', s: t.text });
        break;
      }
      case 'escape':
        out.push({ t: 'text', s: (tok as Tokens.Escape).text });
        break;
      case 'strong':
        out.push({ t: 'strong', c: inline((tok as Tokens.Strong).tokens, depth + 1) });
        break;
      case 'em':
        out.push({ t: 'em', c: inline((tok as Tokens.Em).tokens, depth + 1) });
        break;
      case 'del':
        out.push({ t: 'del', c: inline((tok as Tokens.Del).tokens, depth + 1) });
        break;
      case 'codespan':
        out.push({ t: 'code', s: (tok as Tokens.Codespan).text });
        break;
      case 'br':
        out.push({ t: 'br' });
        break;
      case 'link': {
        const l = tok as Tokens.Link;
        out.push({ t: 'link', href: l.href, c: inline(l.tokens, depth + 1) });
        break;
      }
      case 'image': {
        // never loaded: the alt text and the real address, as text
        const im = tok as Tokens.Image;
        out.push({ t: 'text', s: im.text ? `${im.text} ` : '' }, { t: 'link', href: im.href, c: [] });
        break;
      }
      default:
        // raw HTML and anything unknown: the source text, shown as text
        out.push({ t: 'text', s: tok.raw });
    }
  }
  return out;
}

function blocks(tokens: Token[], depth = 0): Block[] {
  const out: Block[] = [];
  if (depth > MAX_DEPTH) return [{ type: 'p', c: [{ t: 'text', s: tokens.map(t => t.raw).join('') }] }];
  for (const tok of tokens) {
    switch (tok.type) {
      case 'space':
        break;
      case 'paragraph':
        out.push({ type: 'p', c: inline((tok as Tokens.Paragraph).tokens, depth) });
        break;
      case 'text': {
        const t = tok as Tokens.Text;
        out.push({ type: 'p', c: t.tokens?.length ? inline(t.tokens, depth) : [{ t: 'text', s: t.text }] });
        break;
      }
      case 'heading': {
        const h = tok as Tokens.Heading;
        out.push({ type: 'h', level: h.depth, c: inline(h.tokens, depth) });
        break;
      }
      case 'code': {
        const c = tok as Tokens.Code;
        const lang = (c.lang ?? '').trim();
        const form = lang === 'question-form' ? parseQuestionForm(c.text) : null;
        out.push(form ? { type: 'form', form } : { type: 'code', lang, text: c.text });
        break;
      }
      case 'list': {
        const l = tok as Tokens.List;
        out.push({
          type: 'list',
          ordered: l.ordered,
          start: typeof l.start === 'number' ? l.start : 1,
          items: l.items.map(item => blocks(item.tokens, depth + 1)),
        });
        break;
      }
      case 'blockquote':
        out.push({ type: 'quote', blocks: blocks((tok as Tokens.Blockquote).tokens, depth + 1) });
        break;
      case 'hr':
        out.push({ type: 'hr' });
        break;
      case 'table': {
        const t = tok as Tokens.Table;
        const cells = (row: Tokens.TableCell[]) => t.header.map((_, i) => inline(row[i]?.tokens, depth + 1));
        out.push({ type: 'table', align: t.align.map(a => a ?? 'left'), head: cells(t.header), rows: t.rows.map(cells) });
        break;
      }
      default:
        // block HTML and anything unknown: shown as its source text
        out.push({ type: 'p', c: [{ t: 'text', s: tok.raw.trim() }] });
    }
  }
  return out;
}

export function parseMarkdown(text: string): Block[] {
  if (!text) return [];
  try {
    return blocks(new Lexer({ gfm: true, breaks: true }).lex(text));
  } catch {
    return [{ type: 'p', c: [{ t: 'text', s: text }] }];
  }
}

/** The plain text of inline content, for a link whose text equals its address. */
export function plainOf(c: Inline[]): string {
  return c.map(i => (i.t === 'text' || i.t === 'code' ? i.s : i.t === 'br' ? '\n' : i.t === 'link' ? plainOf(i.c) || i.href : plainOf(i.c))).join('');
}

/** The first form in a reply, if any. */
export const formOf = (bs: Block[]): QuestionForm | null => {
  for (const b of bs) if (b.type === 'form') return b.form;
  return null;
};

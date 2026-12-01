// Knowledge: what ZenBot remembers in shared memory (GET /memory?namespace=shared), the same list as the desktop's
// Settings > Memory, and Forget (DELETE /memory/{id}). A fact's text was written by a bot or learned from what the
// owner typed: plain text, never a link.
import { ago } from '@/lib/time';

export interface Fact {
  id: string;
  text: string;
  tier: string;
  bot_id: string;
  source: string;
  at: string;
}

export interface FactGroup {
  title: string;
  facts: Fact[];
}

export const FORGET_BODY = 'ZenBot will stop using it. This cannot be undone.';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The answer of GET /memory, keeping only well-formed facts, newest first. */
export function readFacts(body: unknown): Fact[] {
  const list = Array.isArray(body) ? body : [];
  const facts: Fact[] = [];
  for (const f of list) {
    if (!f || typeof f !== 'object') continue;
    const r = f as Record<string, unknown>;
    if (!str(r.id) || !str(r.text).trim()) continue;
    facts.push({ id: str(r.id), text: str(r.text), tier: str(r.tier), bot_id: str(r.bot_id), source: str(r.source), at: str(r.at) });
  }
  return facts.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
}

/** Preferences first, then everything else as About you; an empty group is left out. */
export function groupFacts(facts: Fact[]): FactGroup[] {
  const groups: FactGroup[] = [
    { title: 'Preferences', facts: facts.filter(f => f.tier === 'user_pref') },
    { title: 'About you', facts: facts.filter(f => f.tier !== 'user_pref') },
  ];
  return groups.filter(g => g.facts.length);
}

/** Every word typed must be in the fact's text, any case. */
export function filterFacts(facts: Fact[], query: string): Fact[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return facts;
  return facts.filter(f => { const t = f.text.toLowerCase(); return words.every(w => t.includes(w)); });
}

/** Where a fact came from, in words: never the conversation id, page address or path the source holds. */
export function originOf(f: Fact, botName: (id: string) => string): string {
  const s = f.source;
  if (s.startsWith('dream:')) return 'Learned from your messages';
  if (s.startsWith('onboarding:')) return 'From getting to know you';
  if (s.startsWith('web:')) return 'From a web page';
  if (f.bot_id) return `From ${botName(f.bot_id)}`;
  return 'Remembered';
}

/** "Learned from your messages · 2 days ago". */
export function sourceLine(f: Fact, botName: (id: string) => string, now = Date.now()): string {
  const when = ago(f.at, now);
  const origin = originOf(f, botName);
  return when ? `${origin} · ${when}` : origin;
}

/** "Forget “Prefers tea…”?": the fact's start, cut at 60 characters. */
export function forgetTitle(f: Fact): string {
  const t = f.text.trim().replace(/\s+/g, ' ');
  return `Forget “${t.length > 60 ? `${t.slice(0, 59)}…` : t}”?`;
}

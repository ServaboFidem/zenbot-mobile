import { filterFacts, forgetTitle, groupFacts, originOf, readFacts, sourceLine, type Fact } from '@/lib/knowledge';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const name = (id: string) => (id === 'music-librarian' ? 'Music Librarian' : id);
const fact = (over: Partial<Fact>): Fact => ({ id: 'f', text: 'Likes jazz', tier: 'project', bot_id: '', source: '', at: '2026-11-29T12:00:00Z', ...over });

describe('readFacts', () => {
  it('keeps well-formed facts, newest first', () => {
    const got = readFacts([
      { id: 'a', text: 'Old', tier: 'project', at: '2026-01-01T00:00:00Z' },
      { id: 'b', text: 'New', tier: 'user_pref', at: '2026-11-01T00:00:00Z' },
      { id: 'c', text: '   ' }, { text: 'no id' }, null,
    ]);
    expect(got.map(f => f.id)).toEqual(['b', 'a']);
    expect(readFacts({ facts: [] })).toEqual([]);
  });
});

describe('groupFacts', () => {
  it('puts preferences first and leaves out empty groups', () => {
    const g = groupFacts([fact({ id: 'a' }), fact({ id: 'b', tier: 'user_pref' })]);
    expect(g.map(x => [x.title, x.facts.map(f => f.id)])).toEqual([['Preferences', ['b']], ['About you', ['a']]]);
    expect(groupFacts([fact({})]).map(x => x.title)).toEqual(['About you']);
    expect(groupFacts([])).toEqual([]);
  });
});

describe('filterFacts', () => {
  it('needs every word, any case', () => {
    const facts = [fact({ id: 'a', text: 'Likes Jazz records' }), fact({ id: 'b', text: 'Lives in Columbus' })];
    expect(filterFacts(facts, 'jazz LIKES').map(f => f.id)).toEqual(['a']);
    expect(filterFacts(facts, '  ').length).toBe(2);
    expect(filterFacts(facts, 'jazz columbus')).toEqual([]);
  });
});

describe('where a fact came from', () => {
  it('says it in words, never the source itself', () => {
    expect(originOf(fact({ source: 'dream:c123' }), name)).toBe('Learned from your messages');
    expect(originOf(fact({ source: 'onboarding:music' }), name)).toBe('From getting to know you');
    expect(originOf(fact({ source: 'web:https://example.com/x', bot_id: 'music-librarian' }), name)).toBe('From a web page');
    expect(originOf(fact({ source: 'sess-1', bot_id: 'music-librarian' }), name)).toBe('From Music Librarian');
    expect(originOf(fact({}), name)).toBe('Remembered');
    expect(sourceLine(fact({ source: 'dream:c' }), name, NOW)).toBe('Learned from your messages · 2 days ago');
    expect(sourceLine(fact({ at: '' }), name, NOW)).toBe('Remembered');
  });
});

describe('forgetTitle', () => {
  it('quotes the start of the fact', () => {
    expect(forgetTitle(fact({ text: 'Likes\n jazz' }))).toBe('Forget “Likes jazz”?');
    expect(forgetTitle(fact({ text: 'x'.repeat(80) }))).toBe(`Forget “${'x'.repeat(59)}…”?`);
  });
});

import { healthLines, readHealth } from './about';
import { canUnselect, connectionLine, readGoogleCalendars } from './calendarPanel';
import { dataLine, entryTitle, kindLabel, ledgerPath, readLedger } from './ledger';
import {
  cardSource, doneLine, initialPicks, nextSteps, offeredBots, readBots, readCatalog, readFit, readSuggestions, readTunerStatus, statusLine,
} from './skillsPanel';

describe('skills', () => {
  const bots = readBots([
    { id: 'zen', name: 'ZenBot', skills: ['a'] }, { id: 'cw', name: 'Copywriter', skills: [] },
    { id: 'nar', name: 'Narrator', narrates: true }, { id: 'des', name: 'Designer', studio: true }, { id: 'pt', name: 'PromptTuner', tunes_prompts: true }, { id: 'x' },
  ]);

  test('catalog, status and cards', () => {
    expect(readCatalog([{ kind: 'mcp', ref: 'f.read' }, { kind: 'skill', ref: 'b', name: 'Beta' }, { kind: 'skill', ref: 'a', name: 'Alpha' }]).map(s => s.ref)).toEqual(['a', 'b']);
    const s = readTunerStatus({ enabled: true, ready: true, pending: 2, spent_today: 3, budget: 40, last_pass_at: '' });
    expect(statusLine(s)).toBe('Has not looked yet. 2 suggestions waiting. 3 of 40 requests used today.');
    expect(statusLine({ ...s, enabled: false })).toBe('SkillTuner is off.');
    expect(statusLine({ ...s, ready: false, why_not: 'Switch on dreaming first.' })).toBe('Switch on dreaming first.');
    expect(statusLine({ ...s, error: 'budget', error_source: 'github' })).toBe("Today's GitHub reads are used up. Trying again tomorrow.");
    expect(statusLine({ ...s, error: 'network' })).toMatch(/agentskills\.finance could not be reached/);
    const [card] = readSuggestions([{ id: '1', slug: 's', name: 'S', license: 'MIT', source: 'github.com/o/r' }, { id: '2' }]);
    expect(cardSource(card)).toBe('From github.com/o/r · MIT');
    expect(cardSource({ ...card, source: '', license: '' })).toBe('From agentskills.finance');
  });

  test('which bots: offered, ticked, and the steps of Done', () => {
    expect(offeredBots(bots).map(b => b.id)).toEqual(['zen', 'cw', 'x']);
    const fit = readFit({ id: 'f1', skill: 'new', bot_ids: ['cw', 'nar'] });
    expect(initialPicks(bots, fit)).toEqual(['cw']);
    const none = { confirmed: [], updated: [] };
    expect(nextSteps(fit, ['cw', 'zen'], bots, 'new', none)).toEqual({ confirm: ['cw'], update: [{ id: 'zen', skills: ['a', 'new'] }] });
    // a retry after the confirm worked: nothing is confirmed again, and done updates are skipped
    expect(nextSteps(fit, ['cw', 'zen'], bots, 'new', { confirmed: ['cw'], updated: [] })).toEqual({ confirm: [], update: [{ id: 'zen', skills: ['a', 'new'] }] });
    expect(nextSteps(fit, ['cw', 'zen'], bots, 'new', { confirmed: ['cw'], updated: ['zen'] })).toEqual({ confirm: [], update: [] });
    // no fit: every ticked bot is an update; a bot that already has it is left alone
    expect(nextSteps(null, ['zen', 'cw'], [{ ...bots[0], skills: ['new'] }, bots[1]], 'new', none)).toEqual({ confirm: [], update: [{ id: 'cw', skills: ['new'] }] });
    expect(doneLine([])).toBe('Not added to any bot yet.');
    expect(doneLine(['A', 'B', 'C'])).toBe('Added to A, B and C.');
  });
});

describe('calendar', () => {
  test('google calendars and the lines', () => {
    const rows = readGoogleCalendars([{ id: 'local', source: 'local' }, { id: 'me@x', name: 'Me', source: 'google', selected: 1, locked: true }, { id: 'h', source: 'google', selected: 0 }]);
    expect(rows.map(r => [r.id, r.selected])).toEqual([['me@x', true], ['h', false]]);
    expect(canUnselect(rows[0])).toBe(false);
    expect(canUnselect(rows[1])).toBe(true);
    expect(connectionLine('connected', 'me@x')).toBe('Connected to Google as me@x.');
    expect(connectionLine('ready', '')).toMatch(/Not connected/);
    expect(connectionLine('needs_reconnect', '')).toMatch(/expired/);
  });
});

describe('ledger', () => {
  test('reads newest first and flattens data', () => {
    const list = readLedger([{ id: 'a', ts: '2026-12-01T01:00:00Z', kind: 'dream', data: { event: 'pass_end' } }, { id: 'b', ts: '2026-12-01T02:00:00Z', kind: 'error', data: [] }, { kind: 'x' }]);
    expect(list.map(e => e.id)).toEqual(['b', 'a']);
    expect(list[0].data).toEqual({});
    expect(dataLine({ event: 'x', n: 2, empty: '', obj: { k: 1 }, text: 'a\nb' })).toBe('event: x · n: 2 · obj: {"k":1} · text: a b');
    expect(dataLine({ long: 'z'.repeat(200) }).length).toBeLessThanOrEqual(86);
    expect(ledgerPath('')).toBe('/ledger?n=50');
    expect(ledgerPath('tool_call')).toBe('/ledger?n=50&kind=tool_call');
    expect(kindLabel('error')).toBe('Errors');
    expect(kindLabel('design_edit')).toBe('design edit');
    expect(entryTitle('tool_call')).toBe('Tool call');
  });
});

describe('about', () => {
  test('health lines', () => {
    expect(healthLines(readHealth({ warmup: 'ready', provider: 'openrouter', scorer: null, memory: 'hindsight', bots: 1, mcps: 3 })))
      .toEqual(['Ready.', 'Runs models through openrouter, decisions off, memory in hindsight.', '1 bot, 3 MCP servers connected.']);
  });
});

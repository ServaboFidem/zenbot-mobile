import { afterApproval, canApprove, doneText, errorLine, needsDreaming, NO_CHANGE, readPromptTuner, readRefinements, serverLine, statusLine } from './promptTuner';

const on = { enabled: true, ready: true, why_not: '', last_pass_at: '', error: '', pending: 0, waiting: 0, waiting_servers: 0 };
const [words, server] = readRefinements([
  { id: '1', bot_id: 'cw', bot_name: 'Copywriter', bot_exists: true, mcp: '', title: 'Short', reason: 'You asked twice.', addition: 'Be brief.', current_instructions: 'Write well.\n' },
  { id: '2', bot_id: 'dev', bot_name: 'Dev', mcp: 'github', source: 'evidence', addition: '', current_instructions: '' },
  { bot_name: 'no id' }, null,
]);

test('reads only what it knows', () => {
  expect(readPromptTuner(null)).toEqual({ ...on, enabled: false, ready: false });
  expect(readRefinements('x')).toEqual([]);
  expect([words.id, server.id, server.bot_exists]).toEqual(['1', '2', true]);
});

test('the status line', () => {
  expect(statusLine({ ...on, enabled: false, why_not: 'x' })).toBe('Off.');
  expect(statusLine({ ...on, why_not: 'Switch on dreaming first.' })).toBe('Switch on dreaming first.');
  expect(statusLine(on)).toBe('No pending suggestions');
  expect(statusLine({ ...on, pending: 1, waiting: 3, waiting_servers: 1 })).toBe('1 suggestion waiting for your approval · 2 quiet conversations waiting · 1 server suggestion ready');
  const now = new Date(2027, 0, 1, 12);
  expect(statusLine({ ...on, last_pass_at: new Date(2027, 0, 1, 9, 5).toISOString() }, now)).toBe('No pending suggestions · last checked 9:05 AM');
});

test('errors and the dreaming gate', () => {
  expect(errorLine(on)).toBe('');
  expect(errorLine({ ...on, error: 'unreachable' })).toBe('PromptTuner’s model could not be reached. Trying again tomorrow.');
  expect(errorLine({ ...on, error: 'odd' })).toBe('PromptTuner error: odd.');
  expect(needsDreaming({ ...on, enabled: false, why_not: 'Switch on dreaming first.' })).toBe(true);
  expect(needsDreaming({ ...on, enabled: false, why_not: 'PromptTuner is off.' })).toBe(false);
});

test('what an approval would change', () => {
  expect(afterApproval(words, ' Be brief. ')).toBe('Write well.\n\nBe brief.');
  expect(afterApproval(server, 'Use it.')).toBe('Use it.');
  expect(afterApproval(words, '  ')).toBe(NO_CHANGE);
  expect([canApprove(words, 'x'), canApprove(words, ' '), canApprove(server, ''), canApprove({ ...server, bot_exists: false }, 'x')]).toEqual([true, false, true, false]);
  expect([serverLine(words), serverLine(server), serverLine({ ...server, source: 'judgement' })]).toEqual(['', 'Adds server: github · From your usage', 'Adds server: github · From your conversations']);
  expect([doneText(words), doneText(server)]).toEqual(["Updated Copywriter's prompt", 'Updated Dev']);
});

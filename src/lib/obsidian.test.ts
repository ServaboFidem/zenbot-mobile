import { missing, readObsidian } from './obsidian';

test('reads the status, and a body it does not know as nothing there', () => {
  const s = readObsidian({ installed: true, cli_enabled: true, available: true, active: true, vault: 'Notes', vaults: [{ id: 'v1', name: 'Notes', path: 'C:/x', open: true }, { id: 'v2' }, null] });
  expect(s).toEqual({ installed: true, cli_enabled: true, available: true, active: true, vault: 'Notes', vaults: [{ id: 'v1', name: 'Notes', open: true }] });
  expect(readObsidian(null)).toEqual({ installed: false, cli_enabled: false, available: false, active: false, vault: '', vaults: [] });
});

test('says what is missing', () => {
  const none = readObsidian({});
  expect(missing(none)).toMatch(/^Install Obsidian/);
  expect(missing({ ...none, installed: true })).toMatch(/Obsidian CLI is off/);
  expect(missing({ ...none, installed: true, available: true })).toBe('');
});

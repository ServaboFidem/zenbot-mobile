import { BAD_BODY, BAD_CODE, BAD_NAME, cleanHost, cleanName, isCodeRefusal, machineOf, nameProblem, parsePairLink } from './pairing';

describe('parsePairLink', () => {
  it('reads the link the desktop draws', () => {
    expect(parsePairLink('openzenbot-pair:v1?host=sam-desktop.tail4f2a.ts.net&code=Ab_c-12')).toEqual({ host: 'sam-desktop.tail4f2a.ts.net', code: 'Ab_c-12' });
  });
  it('decodes percent-encoding, as encodeURIComponent writes it', () => {
    expect(parsePairLink('openzenbot-pair:v1?host=sam-desktop.tail4f2a.ts.net&code=Ab%5Fc')?.code).toBe('Ab_c');
  });
  it.each([
    'https://sam-desktop.tail4f2a.ts.net/',
    'openzenbot-pair:v2?host=a.b.ts.net&code=x',
    'openzenbot-pair:v1?host=evil.example.com&code=x',
    'openzenbot-pair:v1?host=a.b.ts.net',
    'openzenbot-pair:v1?host=a.b.ts.net&code=x&code=y',
    'openzenbot-pair:v1?host=a.b.ts.net&code=bad code!',
    'openzenbot-pair:v1?host=a.b.ts.net&code=%E0%A4%A',
  ])('refuses %s', text => expect(parsePairLink(text)).toBeNull());
});

describe('cleanHost', () => {
  it('takes what a person may type', () => {
    expect(cleanHost(' https://Sam-Desktop.tail4f2a.ts.net:443/ ')).toBe('sam-desktop.tail4f2a.ts.net');
    expect(cleanHost('sam-desktop.tail4f2a.ts.net.')).toBe('sam-desktop.tail4f2a.ts.net');
  });
  it('refuses anything that is not a tailnet name', () => {
    for (const h of ['ts.net', 'a.ts.net', '192.168.1.2', 'a.b.ts.net:8765', 'a_b.c.ts.net', 'a.b.ts.net/x', '-a.b.ts.net']) expect(cleanHost(h)).toBeNull();
  });
  it('names the machine', () => expect(machineOf('sam-desktop.tail4f2a.ts.net')).toBe('sam-desktop'));
});

describe('names', () => {
  it('drops control characters and trims, as the harness does', () => {
    expect(cleanName('  My\u2028 Pixel\u0007 ')).toBe('My Pixel');
  });
  it('gives the harness sentence before sending', () => {
    expect(nameProblem('   ')).toBe(BAD_BODY);
    expect(nameProblem('x'.repeat(61))).toBe(BAD_NAME);
    expect(nameProblem('x'.repeat(60))).toBeNull();
  });
  it('knows the code refusal', () => {
    expect(isCodeRefusal(BAD_CODE)).toBe(true);
    expect(isCodeRefusal(BAD_BODY)).toBe(false);
  });
});

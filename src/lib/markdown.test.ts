import { isProse, openable, parseMarkdown } from './markdown';

describe('parseMarkdown', () => {
  it('keeps raw HTML as text', () => {
    expect(parseMarkdown('<script>alert(1)</script>')).toEqual([{ type: 'p', c: [{ t: 'text', s: '<script>alert(1)</script>' }] }]);
  });
  it('turns an image into its address and loads nothing', () => {
    const [p] = parseMarkdown('![a cat](https://evil.example/x.png)');
    expect(p).toEqual({ type: 'p', c: [{ t: 'text', s: 'a cat ' }, { t: 'link', href: 'https://evil.example/x.png', c: [] }] });
  });
  it('keeps a link with its real address', () => {
    const [p] = parseMarkdown('[click](https://real.example/a)');
    expect(p).toEqual({ type: 'p', c: [{ t: 'link', href: 'https://real.example/a', c: [{ t: 'text', s: 'click' }] }] });
  });
  it('reads headings, lists and code', () => {
    const bs = parseMarkdown('## Title\n\n- one\n- **two**\n\n```sh\nls -la\n```');
    expect(bs.map(b => b.type)).toEqual(['h', 'list', 'code']);
    expect(bs[2]).toEqual({ type: 'code', lang: 'sh', text: 'ls -la' });
  });
  it('makes a question form of a valid block, and leaves a broken one as code', () => {
    const good = '```question-form\n{"id":"f","questions":[{"id":"q","label":"Which?","type":"radio","options":["A","B"]}]}\n```';
    expect(parseMarkdown(good)[0].type).toBe('form');
    expect(parseMarkdown('```question-form\n{"id":\n```')[0].type).toBe('code');
  });
  it('opens only http and https', () => {
    expect(openable('https://a.example/x')).toBe(true);
    expect(openable('javascript:alert(1)')).toBe(false);
    expect(openable('file:///etc/passwd')).toBe(false);
  });
});

describe('isProse', () => {
  it('is the desktop rule: no language or a plain-text one wraps', () => {
    for (const lang of ['', 'text', 'plaintext', 'txt', 'prompt', 'markdown', 'md', 'TXT', 'Prompt']) expect(isProse(lang)).toBe(true);
    for (const lang of ['python', 'js', 'json', 'question-form', 'sh']) expect(isProse(lang)).toBe(false);
  });
});

it('keeps a code block exactly: inner blank lines and leading spaces, no fence, no language line', () => {
  const [b] = parseMarkdown('```py\ndef f():\n\n    return 1\n```');
  expect(b).toEqual({ type: 'code', lang: 'py', text: 'def f():\n\n    return 1' });
});

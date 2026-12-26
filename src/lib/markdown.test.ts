import { isProse, langWord, openable, parseMarkdown, plainOf } from './markdown';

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
    for (const lang of ['', 'text', 'plaintext', 'txt', 'prompt', 'markdown', 'md', 'TXT', 'Prompt', 'text title', 'md foo']) expect(isProse(lang)).toBe(true);
    for (const lang of ['python', 'js', 'json', 'question-form', 'sh', 'python title="x.py"']) expect(isProse(lang)).toBe(false);
  });
});

describe('langWord', () => {
  it('is the first word of the info string, as written', () => {
    expect(langWord('Python title="x.py"')).toBe('Python');
    expect(langWord('  md\tfoo ')).toBe('md');
    expect(langWord('js')).toBe('js');
    expect(langWord('')).toBe('');
  });
});

it('keeps a code block exactly: inner blank lines and leading spaces, no fence, no language line', () => {
  const [b] = parseMarkdown('```py\ndef f():\n\n    return 1\n```');
  expect(b).toEqual({ type: 'code', lang: 'py', text: 'def f():\n\n    return 1' });
});

describe('tables', () => {
  const table = (md: string) => {
    const [b] = parseMarkdown(md);
    if (b?.type !== 'table') throw new Error(`not a table: ${b?.type}`);
    return b;
  };
  it('reads the header, the rows and the alignment', () => {
    const t = table('| A | B | C |\n|:--|--:|:-:|\n| 1 | **2** | 3 |');
    expect(t.align).toEqual(['left', 'right', 'center']);
    expect(t.head.map(plainOf)).toEqual(['A', 'B', 'C']);
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0][1]).toEqual([{ t: 'strong', c: [{ t: 'text', s: '2' }] }]);
  });
  it('is left where the Markdown says nothing', () => {
    expect(table('| A |\n|---|\n| 1 |').align).toEqual(['left']);
  });
  it('gives every row as many cells as the header', () => {
    const t = table('| A | B |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |');
    expect(t.rows.map(r => r.length)).toEqual([2, 2]);
  });
  it('keeps a hostile cell as text and addresses', () => {
    const t = table('| A | B | C |\n|---|---|---|\n| <b>x</b><script>y</script> | ![alt](https://e.com/p.png) | [go](javascript:void) |');
    expect(plainOf(t.rows[0][0])).toContain('<script>');
    expect(t.rows[0][1]).toEqual([{ t: 'text', s: 'alt ' }, { t: 'link', href: 'https://e.com/p.png', c: [] }]);
    const hrefs = t.rows[0][2].flatMap(i => (i.t === 'link' ? [i.href] : []));
    expect(hrefs).toEqual(['javascript:void']);
    expect(openable(hrefs[0])).toBe(false);
  });
  it('sits inside a quote', () => {
    const [q] = parseMarkdown('> | A |\n> |---|\n> | 1 |');
    expect(q.type === 'quote' && q.blocks[0].type).toBe('table');
  });
  it('never throws on a reply still being written', () => {
    const full = 'Here:\n\n| A | B |\n|---|--:|\n| 1 | `x` |\n\n```py\nprint(1)\n```\n';
    const hasTable = (md: string) => parseMarkdown(md).some(b => b.type === 'table');
    // parseMarkdown catches its own errors and answers a paragraph, so also check that the table is still there
    const delimiter = '|---|--:|';
    const from = full.indexOf(delimiter) + delimiter.length;
    expect(hasTable(full)).toBe(true);
    for (let n = 0; n <= full.length; n++) {
      expect(() => parseMarkdown(full.slice(0, n))).not.toThrow();
      if (n >= from) expect([n, hasTable(full.slice(0, n))]).toEqual([n, true]);
    }
  });
});

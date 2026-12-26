import { COPIED_MS, copyText, copyWord } from './copy';

describe('copyText', () => {
  it('says whether the clipboard took it, and never throws', async () => {
    expect(await copyText('a', async () => true)).toBe(true);
    expect(await copyText('a', async () => false)).toBe(false);
    expect(await copyText('a', async () => { throw new Error('no clipboard'); })).toBe(false);
  });
  it('hands the text over unchanged', async () => {
    let got = '';
    await copyText('  a\n\n\tb  ', async s => { got = s; return true; });
    expect(got).toBe('  a\n\n\tb  ');
  });
});

describe('copyWord', () => {
  it('is the label, then what happened', () => {
    expect(copyWord('idle', 'Copy reply')).toBe('Copy reply');
    expect(copyWord('copied', 'Copy reply')).toBe('Copied');
    expect(copyWord('failed', 'Copy')).toBe("Couldn't copy");
    expect(COPIED_MS).toBe(1500);
  });
});

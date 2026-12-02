import * as Phonon from '../../modules/phonon';

describe('the Phonon module without its native side', () => {
  it('is not available and refuses to load or speak', async () => {
    expect(Phonon.available()).toBe(false);
    expect(Phonon.quiet()).toBe(false);
    await expect(Phonon.load('file:///x')).rejects.toThrow('Phonon is not available on this phone.');
    await expect(Phonon.speak('a', 'hello')).rejects.toThrow('Phonon is not available on this phone.');
    await expect(Phonon.sha256('file:///x')).rejects.toThrow('Phonon is not available on this phone.');
    await expect(Phonon.unload()).resolves.toBeUndefined();
    expect(() => Phonon.stop()).not.toThrow();
    const sub = Phonon.addSpeechListener(() => {});
    expect(() => sub.remove()).not.toThrow();
  });
});

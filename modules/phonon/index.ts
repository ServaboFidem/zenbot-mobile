// Phonon, Gradium's text to speech, run on this phone (android/src/main/java/dev/openzenbot/phonon). The native side
// exists only on Android; elsewhere (iOS, jest) `available()` is false, `load`, `speak` and `sha256` reject, and the
// rest do nothing.
import { requireOptionalNativeModule, type EventSubscription } from 'expo';

export type SpeechState = 'start' | 'done' | 'stopped' | 'error';
/** `kind` is an exception's class name on `error`, never text. */
export interface SpeechEvent { id: string; state: SpeechState; kind?: string }

interface Native {
  available(): boolean;
  load(dir: string): Promise<void>;
  unload(): Promise<void>;
  speak(id: string, text: string): Promise<void>;
  stop(): void;
  quiet(): boolean;
  sha256(path: string): Promise<string>;
  addListener(event: 'onSpeech', fn: (e: SpeechEvent) => void): EventSubscription;
}

const native = requireOptionalNativeModule<Native>('Phonon');
const absent = () => Promise.reject(new Error('Phonon is not available on this phone.'));

/** Whether this phone can run Phonon (Android, and a CPU with dotprod and fp16). Nothing loads until it is true. */
export function available(): boolean {
  return native ? native.available() : false;
}
/** Load the model from a folder (a `file://` URI or a path) in the Easton voice; nothing when already loaded. */
export function load(dir: string): Promise<void> {
  return native ? native.load(dir) : absent();
}
export function unload(): Promise<void> {
  return native ? native.unload() : Promise.resolve();
}
/** Stop what plays and speak `text`; resolves once accepted. Progress comes as `onSpeech` events for `id`. */
export function speak(id: string, text: string): Promise<void> {
  return native ? native.speak(id, text) : absent();
}
export function stop(): void {
  native?.stop();
}
/** The ringer is on silent or vibrate, or Do Not Disturb is on. */
export function quiet(): boolean {
  return native ? native.quiet() : false;
}
/** A file's SHA-256, lowercase hex. */
export function sha256(path: string): Promise<string> {
  return native ? native.sha256(path) : absent();
}
export function addSpeechListener(fn: (e: SpeechEvent) => void): { remove(): void } {
  return native ? native.addListener('onSpeech', fn) : { remove() {} };
}

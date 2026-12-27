// On-device hands-free voice input: Silero VAD + Moonshine Tiny English int8 via sherpa-onnx
// (android/src/main/java/dev/openzenbot/voiceinput/VoiceInputModule.kt). Android only; elsewhere (iOS, jest)
// `available()` is false, `load` and `start` reject, and the rest do nothing.
import { requireOptionalNativeModule, type EventSubscription } from 'expo';

export type VoiceInputEventType = 'listening' | 'speech_start' | 'transcribing' | 'transcript' | 'stopped' | 'error';

export interface VoiceInputEvent {
  type: VoiceInputEventType;
  /** Set on `transcript`. */
  text?: string;
  /** Exception class name or reason on `error`, never user speech. */
  kind?: string;
}

interface Native {
  available(): boolean;
  hasPermission(): boolean;
  requestPermission(): Promise<boolean>;
  load(dir: string): Promise<void>;
  unload(): Promise<void>;
  start(): Promise<void>;
  stop(): void;
  addListener(event: 'onVoiceInput', fn: (e: VoiceInputEvent) => void): EventSubscription;
}

const native = requireOptionalNativeModule<Native>('VoiceInput');
const absent = () => Promise.reject(new Error('Voice input is not available on this phone.'));

/** Whether this phone supports on-device voice input (Android). */
export function available(): boolean {
  return native ? native.available() : false;
}

/** Whether RECORD_AUDIO permission is currently granted. */
export function hasPermission(): boolean {
  return native ? native.hasPermission() : false;
}

/** Ask Android for RECORD_AUDIO permission; resolves to whether it was granted. */
export function requestPermission(): Promise<boolean> {
  return native ? native.requestPermission() : Promise.resolve(false);
}

/** Load Silero VAD and Moonshine Tiny from a folder (`file://` URI or path); no-op if already loaded. */
export function load(dir: string): Promise<void> {
  return native ? native.load(dir) : absent();
}

/** Stop listening and free VAD + STT models. */
export function unload(): Promise<void> {
  return native ? native.unload() : Promise.resolve();
}

/** Start capturing microphone audio and running VAD + STT. */
export function start(): Promise<void> {
  return native ? native.start() : absent();
}

/** Stop capturing microphone audio immediately (keeps models loaded for fast resume). */
export function stop(): void {
  native?.stop();
}

export function addVoiceInputListener(fn: (e: VoiceInputEvent) => void): { remove(): void } {
  return native ? native.addListener('onVoiceInput', fn) : { remove() {} };
}

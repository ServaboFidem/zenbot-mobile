// Half-duplex hands-free Conversation Mode hook, shared by 1-to-1 threads and multi-bot rooms.
// Coordinates VoiceInput (Silero VAD + Moonshine Tiny) with SpeechProvider (Phonon TTS) so the mic never listens
// while a bot is working, waiting on an approval, or speaking.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState as RNAppState, Linking, PermissionsAndroid, Platform, type AppStateStatus } from 'react-native';

import * as VoiceInput from '../../modules/voice-input';
import {
  REARM_DELAY_MS, cleanTranscript, shouldListen, type ConversationPhase,
} from '@/lib/conversationMode';
import { useApp } from './app';
import { useSpeech } from './speech';

export interface ConversationModeOptions {
  /** True while a bot is actively generating or a request is in flight. */
  busy: boolean;
  /** True while an approval card is blocking the turn. */
  waitingApproval: boolean;
  /** Sends a recognized utterance; resolves once accepted (or failed). */
  onTranscript(text: string): Promise<void>;
  /** Called right before Conversation Mode exits. */
  onExit?(): void;
}

export interface ConversationModeState {
  /** Whether the phone hardware supports both TTS and STT. */
  supported: boolean;
  /** Whether both Easton (TTS) and Moonshine Tiny + Silero VAD (STT) are downloaded. */
  ready: boolean;
  active: boolean;
  muted: boolean;
  phase: ConversationPhase;
  error: string;
  lastHeard: string;
  enter(): Promise<boolean>;
  exit(): void;
  toggleMute(): void;
  interrupt(): void;
}

type MicState = 'idle' | 'starting' | 'listening' | 'hearing' | 'transcribing';

export function useConversationMode(opts: ConversationModeOptions): ConversationModeState {
  const { showToast } = useApp();
  const speech = useSpeech();
  const [active, setActive] = useState(false);
  const [muted, setMuted] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [sending, setSending] = useState(false);
  const [mic, setMic] = useState<MicState>('idle');
  const [error, setError] = useState('');
  const [lastHeard, setLastHeard] = useState('');
  const [foreground, setForeground] = useState(RNAppState.currentState === 'active');

  const cb = useRef(opts);
  useEffect(() => { cb.current = opts; });
  const activeRef = useRef(active);
  useEffect(() => { activeRef.current = active; }, [active]);

  const supported = speech.available && speech.sttAvailable;
  const ready = supported && speech.voice.state === 'ready' && speech.stt.state === 'ready';
  const speaking = speech.speaking !== null;

  const exit = useCallback(() => {
    setActive(false);
    setMuted(false);
    setLoaded(false);
    setSending(false);
    setMic('idle');
    setError('');
    setLastHeard('');
    VoiceInput.stop();
    VoiceInput.unload().catch(() => {});
    speech.stop();
    cb.current.onExit?.();
  }, [speech]);

  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (s: AppStateStatus) => {
      const fg = s === 'active';
      setForeground(fg);
      if (!fg && activeRef.current) {
        VoiceInput.stop();
        setMic('idle');
      }
    });
    return () => sub.remove();
  }, []);

  useEffect(() => () => {
    if (activeRef.current) {
      VoiceInput.stop();
      VoiceInput.unload().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    const sub = VoiceInput.addVoiceInputListener(e => {
      switch (e.type) {
        case 'listening':
          setMic('listening');
          setError('');
          break;
        case 'speech_start':
          setMic('hearing');
          break;
        case 'transcribing':
          setMic('transcribing');
          break;
        case 'stopped':
          setMic('idle');
          break;
        case 'error':
          setMic('idle');
          setMuted(true);
          setError(e.kind === 'PermissionDenied' ? 'Microphone permission is off.' : 'Voice input stopped. Tap Resume to try again.');
          break;
        case 'transcript': {
          setMic('idle');
          const text = cleanTranscript(e.text ?? '');
          if (!text) break;
          setLastHeard(text);
          setSending(true);
          void cb.current.onTranscript(text).finally(() => {
            setSending(false);
          });
          break;
        }
      }
    });
    return () => sub.remove();
  }, [active]);

  const listen = shouldListen({
    active,
    muted,
    busy: opts.busy || sending,
    speaking,
    waitingApproval: opts.waitingApproval,
    foreground,
    ready: loaded,
  });

  useEffect(() => {
    if (!active) return;
    if (!listen) {
      VoiceInput.stop();
      return;
    }
    const timer = setTimeout(() => {
      setMic('starting');
      VoiceInput.start().catch(() => {
        setMic('idle');
        setMuted(true);
        setError('Could not start the microphone.');
      });
    }, REARM_DELAY_MS);
    return () => {
      clearTimeout(timer);
      VoiceInput.stop();
    };
  }, [active, listen]);

  const enter = useCallback(async (): Promise<boolean> => {
    if (!supported) {
      showToast('Conversation mode is not available on this phone.');
      return false;
    }
    if (speech.voice.state !== 'ready' || speech.stt.state !== 'ready') {
      showToast('Download the voice and speech recognition in Settings › Voice first.');
      return false;
    }
    let granted = VoiceInput.hasPermission();
    if (!granted) {
      if (Platform.OS === 'android') {
        const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
          title: 'Microphone access',
          message: 'OpenZenBot uses the microphone for hands-free Conversation mode on your phone.',
          buttonPositive: 'Allow',
          buttonNegative: 'Not now',
        });
        granted = res === PermissionsAndroid.RESULTS.GRANTED;
        if (!granted && res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
          showToast('Enable Microphone in Android app settings to use Conversation mode.');
          void Linking.openSettings();
          return false;
        }
      } else {
        granted = await VoiceInput.requestPermission();
      }
    }
    if (!granted) {
      showToast('Allow microphone access to use Conversation mode.');
      return false;
    }
    setError('');
    setLastHeard('');
    setMuted(false);
    setActive(true);
    setMic('starting');
    try {
      await VoiceInput.load(speech.sttDir);
      setLoaded(true);
      return true;
    } catch {
      setActive(false);
      setMic('idle');
      showToast('Could not load speech recognition. Try re-downloading it in Settings › Voice.');
      return false;
    }
  }, [supported, speech.voice.state, speech.stt.state, speech.sttDir, showToast]);

  const toggleMute = useCallback(() => {
    setError('');
    setMuted(m => {
      const next = !m;
      if (next) VoiceInput.stop();
      return next;
    });
  }, []);

  const interrupt = useCallback(() => {
    speech.stop();
    setError('');
    setMuted(false);
  }, [speech]);

  let phase: ConversationPhase = 'off';
  if (active) {
    if (error) phase = 'error';
    else if (speaking) phase = 'speaking';
    else if (sending) phase = 'sending';
    else if (opts.waitingApproval) phase = 'paused';
    else if (opts.busy) phase = 'waiting';
    else if (muted) phase = 'paused';
    else if (mic === 'hearing') phase = 'hearing';
    else if (mic === 'transcribing') phase = 'transcribing';
    else if (mic === 'listening') phase = 'listening';
    else phase = 'starting';
  }

  return {
    supported,
    ready,
    active,
    muted,
    phase,
    error,
    lastHeard,
    enter,
    exit,
    toggleMute,
    interrupt,
  };
}

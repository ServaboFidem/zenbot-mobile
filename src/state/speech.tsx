// Speech made on this phone: one Speaker (src/lib/speaker.ts) for the app, fed the app's state here. Lives inside the
// chat provider (it needs the bots' names) and is made afresh per pairing, like the chat.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState as RNAppState, type AppStateStatus } from 'react-native';
import { usePathname } from 'expo-router';

import * as Phonon from '../../modules/phonon';
import * as VoiceInput from '../../modules/voice-input';
import { botName } from '@/components/names';
import { fileOps } from '@/lib/fileDownload';
import { Speaker } from '@/lib/speaker';
import type { Source } from '@/lib/speech';
import {
  DEFAULT_PREFS, briefingPlayedOn, loadSpeechPrefs, saveSpeechPrefs, setBriefingPlayed, type SpeechPrefs,
} from '@/lib/speechPrefs';
import { checkVoice, downloadVoice as fetchVoice, modelDir, removeVoice as deleteVoice, type Cancel, type VoiceDeps, type VoiceState } from '@/lib/voice';
import { checkStt, downloadStt as fetchStt, removeStt as deleteStt, sttModelDir } from '@/lib/voiceInput';
import type { Client } from '@/lib/http';
import { useApp } from './app';
import { useChat } from './chat';

interface SpeechValue {
  available: boolean;
  sttAvailable: boolean;
  voice: VoiceState;
  stt: VoiceState;
  sttDir: string;
  prefs: SpeechPrefs;
  setPref<K extends keyof SpeechPrefs>(k: K, v: SpeechPrefs[K]): Promise<void>;
  speaking: Source | null;
  busy: 'briefing' | null;
  downloadVoice(): void;
  cancelDownload(): void;
  removeVoice(): Promise<void>;
  downloadStt(): void;
  cancelSttDownload(): void;
  removeStt(): Promise<void>;
  say(source: Source, text: string): void;
  speakRoomPost(speakerName: string, reply: string): Promise<void>;
  stop(): void;
  playBriefing(): Promise<void>;
  /** The bot whose chat is on screen, or null when none is. */
  setViewingBot(id: string | null): void;
  /** The bot currently in Conversation Mode, or null when not in Conversation Mode. */
  setConversationBot(id: string | null): void;
}

const Ctx = createContext<SpeechValue | null>(null);

export function useSpeech(): SpeechValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSpeech outside SpeechProvider');
  return v;
}

const ABSENT: VoiceState = { state: 'absent', done: 0, error: '' };

function voiceDeps(client: Client): VoiceDeps {
  return { client, root: fileOps.root, size: fileOps.size, sha256: uri => Phonon.sha256(uri), move: fileOps.move,
    remove: fileOps.remove, mkdir: fileOps.mkdir, wait: fileOps.wait };
}

export function SpeechProvider({ children }: { children: ReactNode }) {
  const { status, client, approvals, approvalsCheckedAt, showToast } = useApp();
  const { bots, onReplyFinished } = useChat();
  const pathname = usePathname();
  const [speaker] = useState(() => new Speaker({
    phonon: Phonon, dir: modelDir(fileOps.root), toast: text => showToast(text),
    playedOn: briefingPlayedOn, setPlayed: setBriefingPlayed, now: () => Date.now(),
  }));
  const [snap, setSnap] = useState<{ speaking: Source | null; busy: 'briefing' | null }>({ speaking: null, busy: null });
  const [prefs, setPrefs] = useState<SpeechPrefs>(DEFAULT_PREFS);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [voice, setVoice] = useState<VoiceState>(ABSENT);
  const [stt, setStt] = useState<VoiceState>(ABSENT);
  const [openedAt, setOpenedAt] = useState(0); // bumped on each return to the app
  const cancel = useRef<{ c: Cancel; ctrl: AbortController } | null>(null);
  const sttCancel = useRef<{ c: Cancel; ctrl: AbortController } | null>(null);
  const sttAvailable = VoiceInput.available();
  const sttDir = sttModelDir(fileOps.root);

  useEffect(() => speaker.subscribe(() => setSnap({ speaking: speaker.speaking, busy: speaker.busy })), [speaker]);
  useEffect(() => () => {
    cancel.current?.ctrl.abort();
    sttCancel.current?.ctrl.abort();
    speaker.destroy();
  }, [speaker]);

  useEffect(() => {
    loadSpeechPrefs().then(p => {
      speaker.setPrefs(p);
      setPrefs(p);
      setPrefsLoaded(true);
    });
  }, [speaker]);

  useEffect(() => {
    if (!speaker.available || !client) return;
    let live = true;
    checkVoice(voiceDeps(client)).then(ok => {
      if (!live) return;
      speaker.setVoiceReady(ok);
      setVoice(v => (v.state === 'downloading' ? v : ok ? { state: 'ready', done: 0, error: '' } : ABSENT));
    }).catch(() => {});
    return () => { live = false; };
  }, [speaker, client]);

  useEffect(() => {
    if (!sttAvailable || !client) return;
    let live = true;
    checkStt(voiceDeps(client)).then(ok => {
      if (!live) return;
      setStt(v => (v.state === 'downloading' ? v : ok ? { state: 'ready', done: 0, error: '' } : ABSENT));
    }).catch(() => {});
    return () => { live = false; };
  }, [sttAvailable, client]);

  useEffect(() => { speaker.setClient(status === 'ready' ? client : null); }, [speaker, status, client]);

  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (s: AppStateStatus) => {
      if (s === 'active') {
        speaker.foregrounded();
        setOpenedAt(Date.now());
      } else {
        speaker.background();
      }
    });
    return () => sub.remove();
  }, [speaker]);

  // the morning briefing, on opening the app and on each return to it
  useEffect(() => {
    if (prefsLoaded && voice.state === 'ready' && status === 'ready' && client) speaker.briefingOnOpen().catch(() => {});
  }, [speaker, prefsLoaded, voice.state, status, client, openedAt]);

  useEffect(() => {
    speaker.approvals(approvals, approvalsCheckedAt !== null, id => botName(bots, id), pathname);
  }, [speaker, approvals, approvalsCheckedAt, bots, pathname]);

  useEffect(() => onReplyFinished((botId, reply, outcome, startedHere, shown) => {
    speaker.replyFinished(botId, reply, outcome, startedHere && shown, botName(bots, botId)).catch(() => {});
  }), [speaker, onReplyFinished, bots]);

  const setPref = useCallback(async <K extends keyof SpeechPrefs>(k: K, v: SpeechPrefs[K]) => {
    const next = { ...speaker.prefs, [k]: v };
    speaker.setPrefs(next);
    setPrefs(next);
    await saveSpeechPrefs(next);
  }, [speaker]);

  const downloadVoice = useCallback(() => {
    if (!client || cancel.current) return;
    const ctrl = new AbortController();
    const c: Cancel = { cancelled: false, abort: ctrl.signal };
    cancel.current = { c, ctrl };
    fetchVoice(voiceDeps(client), setVoice, c).then(end => {
      speaker.setVoiceReady(end.state === 'ready');
    }).finally(() => { cancel.current = null; });
  }, [client, speaker]);

  const cancelDownload = useCallback(() => {
    if (!cancel.current) return;
    cancel.current.c.cancelled = true;
    cancel.current.ctrl.abort();
  }, []);

  const removeVoice = useCallback(async () => {
    if (!client) return;
    speaker.setVoiceReady(false);
    await deleteVoice(voiceDeps(client));
    setVoice(ABSENT);
  }, [client, speaker]);

  const downloadStt = useCallback(() => {
    if (!client || sttCancel.current) return;
    const ctrl = new AbortController();
    const c: Cancel = { cancelled: false, abort: ctrl.signal };
    sttCancel.current = { c, ctrl };
    fetchStt(voiceDeps(client), setStt, c).finally(() => { sttCancel.current = null; });
  }, [client]);

  const cancelSttDownload = useCallback(() => {
    if (!sttCancel.current) return;
    sttCancel.current.c.cancelled = true;
    sttCancel.current.ctrl.abort();
  }, []);

  const removeStt = useCallback(async () => {
    if (!client) return;
    await VoiceInput.unload().catch(() => {});
    await deleteStt(voiceDeps(client));
    setStt(ABSENT);
  }, [client]);

  const value: SpeechValue = {
    available: speaker.available,
    sttAvailable,
    voice, stt, sttDir, prefs, setPref,
    speaking: snap.speaking, busy: snap.busy,
    downloadVoice, cancelDownload, removeVoice,
    downloadStt, cancelSttDownload, removeStt,
    say: (source, text) => speaker.say(source, text),
    speakRoomPost: (name, reply) => speaker.speakRoomPost(name, reply),
    stop: () => speaker.stop(),
    playBriefing: () => speaker.playBriefing(),
    setViewingBot: id => speaker.setViewingBot(id),
    setConversationBot: id => speaker.setConversationBot(id),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// The phone's one speaker: what it says, in what order, and when it may. Plain logic over an injected Phonon and
// client, so it is tested without a phone; src/state/speech.tsx holds one and feeds it the app's state.
//
// Nothing speaks unless Phonon can run here, the voice is downloaded and the app is in the foreground. Going to the
// background stops speech, drops what waits and unloads the model. A slow answer (a narration, the briefing's words)
// starts only if nothing newer was asked for meanwhile (`latest`).
import { describe, newlyPending, type Approval } from './approvals';
import { HttpError, SignedOut, Unreachable, type Client } from './http';
import {
  approvalLine, briefingDate, briefingDue, enqueue, finished, isCurrent, narratedBy, plainForSpeech, shouldReadReply,
  type Queue, type Source, type Today, type Utterance,
} from './speech';
import { DEFAULT_PREFS, type SpeechPrefs } from './speechPrefs';
import { OFFLINE } from './voice';
import type { SpeechEvent } from '../../modules/phonon';

export const IDLE_MS = 10 * 60 * 1000;
export const BRIEFING_TIMEOUT_MS = 45_000;
export const BRIEFING_FAILED = "This morning's briefing could not be played.";
export const NARRATE_TIMEOUT_MS = 30_000;
const NARRATE_MAX = 20_000; // the route's own limit

export interface PhononLike {
  available(): boolean;
  load(dir: string): Promise<void>;
  unload(): Promise<void>;
  speak(id: string, text: string): Promise<void>;
  stop(): void;
  quiet(): boolean;
  addSpeechListener(fn: (e: SpeechEvent) => void): { remove(): void };
}

export interface SpeakerDeps {
  phonon: PhononLike;
  /** The model folder (`voice.ts` `modelDir`). */
  dir: string;
  toast(text: string): void;
  playedOn(host: string): Promise<string | null>;
  setPlayed(host: string, date: string): Promise<void>;
  now(): number;
}

interface BriefingItem { kind: string; enabled: boolean; state?: string; today?: Today }

const IDLE: Queue = { now: null, waiting: [] };

export class Speaker {
  readonly available: boolean;
  speaking: Source | null = null;
  busy: 'briefing' | null = null;
  prefs: SpeechPrefs = DEFAULT_PREFS;
  voiceReady = false;
  foreground = true;

  private q: Queue = IDLE;
  private latest = 0;
  private seq = 0;
  private busyToken = 0;
  private loaded: Promise<void> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private client: Client | null = null;
  private knownApprovals: Approval[] | null = null;
  private checking = false;
  private viewingBot: string | null = null;
  private conversationBot: string | null = null;
  private narrating = 0; // the token of a reply's narration on its way, 0 when none
  private roomEpoch = 0;
  private roomChain: Promise<void> = Promise.resolve();
  private listeners = new Set<() => void>();
  private sub: { remove(): void };

  constructor(private deps: SpeakerDeps) {
    this.available = deps.phonon.available();
    this.sub = deps.phonon.addSpeechListener(e => this.onEvent(e));
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  setClient(client: Client | null) {
    this.client = client;
  }

  setPrefs(p: SpeechPrefs) {
    this.prefs = p;
    if (!p.readReplies && this.speaking === 'reply') this.stop();
  }

  setVoiceReady(ready: boolean) {
    this.voiceReady = ready;
    if (!ready) {
      this.stop();
      this.unload();
    }
  }

  /** Phonon can run, the voice is here and the app is in the foreground. */
  canSpeak(): boolean {
    return this.available && this.voiceReady && this.foreground;
  }

  /** A reply, the briefing or a sample replaces what plays; an approval waits behind it. Room turns queue behind
   *  an active room turn. Every ask except approval/room makes any slow answer still on its way stale. */
  say(source: Source, text: string) {
    if (!this.canSpeak() || !text.trim()) return;
    if (source !== 'approval' && source !== 'room') this.latest += 1;
    const u: Utterance = { id: `${source}-${++this.seq}`, source, text };
    const r = enqueue(this.q, u);
    this.q = r.q;
    if (r.start) this.begin(r.start);
  }

  /** The bot whose chat is on screen, or null. Leaving it stops its reply being read and a narration on its way. */
  setViewingBot(id: string | null) {
    if (id === this.viewingBot) return;
    this.viewingBot = id;
    if (this.speaking === 'reply' || (this.narrating && this.narrating === this.latest)) this.stop();
  }

  /** Marks a 1-to-1 thread as actively in Conversation Mode (replies are always narrated with "<Bot> says."). */
  setConversationBot(id: string | null) {
    this.conversationBot = id;
  }

  private async narrateText(reply: string): Promise<string> {
    const client = this.client;
    if (!client) return plainForSpeech(reply);
    try {
      const r = await client.request<{ text?: string }>('POST', '/speech/narrate', { text: reply.slice(0, NARRATE_MAX) },
        { timeoutMs: NARRATE_TIMEOUT_MS });
      return typeof r?.text === 'string' && r.text.trim() ? r.text : plainForSpeech(reply);
    } catch {
      return plainForSpeech(reply);
    }
  }

  /** A reply that just finished. Read aloud with the switch on (or while in Conversation Mode on this bot), its chat
   *  on screen and the message sent from this phone: in the Narrator's words, else the phone's own plain text. */
  async replyFinished(botId: string, reply: string, outcome: string, startedHere: boolean, speakerName?: string): Promise<void> {
    const client = this.client;
    if (!client || outcome !== 'done' || !reply.trim() || !this.canSpeak()) return;
    const inConversation = this.conversationBot === botId;
    if (!inConversation && !shouldReadReply({ on: this.prefs.readReplies, viewingBot: this.viewingBot, botId, startedHere })) return;
    if (inConversation && this.viewingBot !== botId) return;
    const token = this.take();
    this.narrating = token;
    let text: string;
    try {
      text = await this.narrateText(reply);
    } finally {
      if (this.narrating === token) this.narrating = 0;
    }
    if (inConversation && speakerName) text = narratedBy(speakerName, text);
    if (isCurrent(token, this.latest)) this.say('reply', text);
  }

  /** Narrate and queue a Room post in arrival order, prefixed with "<Bot> says.". */
  speakRoomPost(speakerName: string, reply: string): Promise<void> {
    if (!reply.trim() || !this.canSpeak()) return Promise.resolve();
    const epoch = this.roomEpoch;
    const job = this.roomChain.then(async () => {
      if (epoch !== this.roomEpoch || !this.canSpeak()) return;
      const text = narratedBy(speakerName, await this.narrateText(reply));
      if (epoch !== this.roomEpoch || !this.canSpeak() || !text) return;
      this.say('room', text);
    });
    this.roomChain = job.catch(() => {});
    return job;
  }

  /** A token for a slow answer: `isCurrent(token, speaker.current())` once it lands. */
  take(): number {
    this.latest += 1;
    return this.latest;
  }

  current(): number {
    return this.latest;
  }

  stop() {
    this.latest += 1;
    this.roomEpoch += 1;
    this.q = IDLE;
    this.deps.phonon.stop();
    this.speaking = null;
    this.busy = null;
    this.armIdle();
    this.emit();
  }

  background() {
    this.foreground = false;
    this.stop();
    this.unload();
  }

  foregrounded() {
    this.foreground = true;
    this.emit();
  }

  destroy() {
    this.stop();
    this.unload();
    this.sub.remove();
    this.listeners.clear();
  }

  private async begin(u: Utterance) {
    this.clearIdle();
    this.speaking = u.source;
    this.emit();
    try {
      await this.ensureLoaded();
      if (this.q.now?.id !== u.id || !this.canSpeak()) return;
      await this.deps.phonon.speak(u.id, u.text);
    } catch {
      this.onEvent({ id: u.id, state: 'error' });
    }
  }

  private ensureLoaded(): Promise<void> {
    if (!this.loaded) {
      this.loaded = this.deps.phonon.load(this.deps.dir).catch(e => {
        this.loaded = null;
        throw e;
      });
    }
    return this.loaded;
  }

  private onEvent(e: SpeechEvent) {
    if (e.state === 'start') return;
    if (this.q.now?.id !== e.id) return; // the end of something already replaced or stopped
    const r = finished(this.q, e.id);
    this.q = r.q;
    if (r.start) {
      this.begin(r.start);
      return;
    }
    this.speaking = null;
    this.armIdle();
    this.emit();
  }

  private unload() {
    this.clearIdle();
    if (!this.loaded) return;
    this.loaded = null;
    this.deps.phonon.unload().catch(() => {});
  }

  private clearIdle() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private armIdle() {
    this.clearIdle();
    if (!this.loaded) return;
    this.idleTimer = setTimeout(() => {
      if (!this.q.now) this.unload();
    }, IDLE_MS);
  }

  /** The approvals list as the app holds it. `checked`: it came from a poll, not the cache. The first polled list is
   *  only remembered; a later one says each new pending approval as "<bot> <what it wants>", unless switched off,
   *  the phone is quiet, or that approval's own screen is open. */
  approvals(list: Approval[], checked: boolean, nameOf: (botId: string) => string, openPath: string | null) {
    if (!checked) return;
    const fresh = newlyPending(this.knownApprovals, list);
    this.knownApprovals = list;
    if (!fresh.length || !this.prefs.readApprovals || !this.canSpeak() || this.deps.phonon.quiet()) return;
    for (const a of fresh) {
      if (openPath === `/approval/${a.id}`) continue;
      this.say('approval', approvalLine(nameOf(a.bot_id), describe(a).what));
    }
  }

  /** On opening the app (and each return to it): play the morning briefing when it is due. The date is recorded
   *  before it plays, so it plays automatically once a day at most. */
  async briefingOnOpen(): Promise<void> {
    const client = this.client;
    if (this.checking || !client || !this.prefs.briefingOnOpen || !this.canSpeak()) return;
    this.checking = true;
    try {
      let items: BriefingItem[];
      try {
        const status = await client.request<{ briefings?: BriefingItem[] }>('GET', '/briefings');
        items = Array.isArray(status?.briefings) ? status.briefings : [];
      } catch {
        return; // the computer did not answer: nothing plays
      }
      const item = items.find(b => b.kind === 'morning');
      if (!item?.today) return;
      const playedOn = await this.deps.playedOn(client.host);
      const due = briefingDue({
        onOpen: this.prefs.briefingOnOpen, enabled: item.enabled, state: item.state, today: item.today, nowMs: this.deps.now(),
        playedOn, quiet: this.deps.phonon.quiet(),
      });
      if (!due || !this.canSpeak()) return;
      try {
        await this.deps.setPlayed(client.host, briefingDate(item.today));
      } catch {
        return; // not recorded: it could play again, so it does not play
      }
      await this.playBriefing();
    } finally {
      this.checking = false;
    }
  }

  /** Ask the computer for this morning's words and say them, unless something newer was asked for meanwhile. */
  async playBriefing(): Promise<void> {
    const client = this.client;
    if (!client || !this.canSpeak()) return;
    const token = this.take();
    this.busy = 'briefing';
    this.busyToken = token;
    this.emit();
    try {
      const r = await client.request<{ text?: string }>('POST', '/briefings/morning/text', {}, { timeoutMs: BRIEFING_TIMEOUT_MS });
      if (isCurrent(token, this.latest) && typeof r?.text === 'string') this.say('briefing', r.text);
    } catch (e) {
      if (isCurrent(token, this.latest) && !(e instanceof SignedOut)) {
        this.deps.toast(e instanceof HttpError && e.detail ? e.detail : e instanceof Unreachable ? OFFLINE : BRIEFING_FAILED);
      }
    } finally {
      if (this.busyToken === token && this.busy) {
        this.busy = null;
        this.emit();
      }
    }
  }
}

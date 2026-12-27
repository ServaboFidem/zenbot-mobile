// Pure logic for hands-free walkie-talkie Conversation Mode (shared by 1-to-1 threads and multi-bot rooms).
// Strict half-duplex: the microphone/VAD is only open when Conversation Mode is active, unmuted, in the foreground,
// no bot is working, no approval is blocking, and Phonon is not speaking.

export type ConversationPhase =
  | 'off'
  | 'starting'
  | 'listening'
  | 'hearing'
  | 'transcribing'
  | 'sending'
  | 'waiting'
  | 'speaking'
  | 'paused'
  | 'error';

/** Delay after Phonon finishes speaking before re-arming the mic, so the speaker tail does not trigger VAD. */
export const REARM_DELAY_MS = 180;

const NOISE_TOKEN = /^(\[[^\]]*\]|\([^)]*\)|<[^>]*>|[\s.,!?;:\-–—…]+)+$/;

/** Trims a raw local STT transcript and drops noise-only / blank-audio artifacts. */
export function cleanTranscript(raw: string): string {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed || NOISE_TOKEN.test(trimmed)) return '';
  return trimmed;
}

/** Whether the microphone/VAD should be capturing right now (strict half-duplex). */
export function shouldListen(a: {
  active: boolean;
  muted: boolean;
  busy: boolean;
  speaking: boolean;
  waitingApproval: boolean;
  foreground: boolean;
  ready: boolean;
}): boolean {
  return a.active && !a.muted && !a.busy && !a.speaking && !a.waitingApproval && a.foreground && a.ready;
}

/** Human-readable status line for the Conversation Dock. */
export function conversationStatusLine(phase: ConversationPhase, speakerName: string, error = ''): string {
  const who = speakerName.trim() || 'ZenBot';
  switch (phase) {
    case 'starting':
      return 'Starting microphone…';
    case 'listening':
      return 'Listening…';
    case 'hearing':
      return 'Hearing you…';
    case 'transcribing':
      return 'Transcribing…';
    case 'sending':
      return 'Sending…';
    case 'waiting':
      return `${who} is thinking…`;
    case 'speaking':
      return `${who} is speaking…`;
    case 'paused':
      return 'Paused';
    case 'error':
      return error || 'Voice input stopped.';
    default:
      return '';
  }
}

export interface RoomPostLike {
  id: string;
  author: string;
  text: string;
}

/** Newly arrived bot posts in a room since `seenIds`, excluding user posts, empty posts, and bare `PASS`. */
export function newRoomBotPosts<T extends RoomPostLike>(seenIds: ReadonlySet<string>, posts: readonly T[]): T[] {
  const fresh: T[] = [];
  for (const p of posts) {
    if (seenIds.has(p.id)) continue;
    if (p.author === 'user') continue;
    const text = p.text.trim();
    if (!text || text.toUpperCase() === 'PASS') continue;
    fresh.push(p);
  }
  return fresh;
}

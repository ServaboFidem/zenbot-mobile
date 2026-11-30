import type { Bot } from '@/state/chat';

/** A bot's display name from the bots list, else its id. ZenBot is the assistant's name everywhere on the phone. */
export function botName(bots: Bot[], id: string): string {
  return bots.find(b => b.id === id)?.name || id;
}

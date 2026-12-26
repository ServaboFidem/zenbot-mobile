// A Copy button's logic: writing to the clipboard and the word it shows. The clipboard is passed in, so this tests
// without a phone.

export type CopyState = 'idle' | 'copied' | 'failed';

/** How long a button says what happened before it goes back. */
export const COPIED_MS = 1500;

/** Write `text` with `write` (the phone's clipboard). Returns whether it worked; never throws. */
export async function copyText(text: string, write: (s: string) => Promise<boolean>): Promise<boolean> {
  try {
    return await write(text);
  } catch {
    return false;
  }
}

export function copyWord(state: CopyState, label: string): string {
  return state === 'copied' ? 'Copied' : state === 'failed' ? "Couldn't copy" : label;
}

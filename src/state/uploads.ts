// The files under the message being written: their chips, and their uploads, one at a time. The thread that shows them
// owns them, so they go when it closes. What a chip is and when it changes is decided in src/lib/chatFiles.ts.

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  addChips, afterSend, chipRefused, chipUploaded, NOT_ADDED, removeChip, stillSendable, TOO_LARGE, UNREADABLE, UPLOAD_TIMEOUT_MS,
  type Chip, type Picked,
} from '@/lib/chatFiles';
import { discard, prepare, TooLarge } from '@/lib/files';
import { HttpError } from '@/lib/http';
import { useApp } from './app';

interface Uploads {
  chips: Chip[];
  add(files: Picked[]): void;
  remove(key: string): void;
  /** For one send: the ready ids as of now, kept from deletion until `done`. `still()` answers which of them are
   *  still on a ready chip. `done(true)` clears the chips that went and the refused ones; `done(false)` only
   *  lets go of the ids. */
  take(): { ids: string[]; names: string[]; still(): string[]; done(taken: boolean): void };
}

export function useUploads(): Uploads {
  const { load } = useApp();
  const [chips, setChips] = useState<Chip[]>([]);
  const chipsNow = useRef<Chip[]>([]); // `chips` as last set, for what comes back after a wait
  const queue = useRef<Promise<void>>(Promise.resolve()); // the last upload asked for; never rejects
  // The ids each send on its way took, one array per `take`: two that took the same id each hold it.
  const held = useRef(new Set<string[]>());
  const closed = useRef(false);

  const keep = useCallback((next: Chip[]) => {
    chipsNow.current = next;
    setChips(next);
  }, []);

  /** Deletes an upload on the computer. A failure is ignored: the computer removes one never sent after a day. */
  const drop = useCallback((id: string) => {
    load(c => c.request('DELETE', `/uploads/${encodeURIComponent(id)}`)).catch(() => {});
  }, [load]);

  const isHeld = useCallback((id: string) => [...held.current].some(ids => ids.includes(id)), []);

  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      // Asked again a moment later: in development React runs this cleanup and the effect again on a screen that stays
      // (StrictMode, a hot reload), and a new `load` does the same. The effect has then set `closed` back by now.
      Promise.resolve().then(() => {
        if (!closed.current) return;
        for (const chip of chipsNow.current) {
          // one a send took goes with its message, and one still uploading is deleted when it lands
          if (chip.state === 'ready' && !isHeld(chip.id)) drop(chip.id);
          discard(chip.uri);
        }
      });
    };
  }, [drop, isHeld]);

  /** Uploads one chip's file. Never rejects. */
  const upload = useCallback(async ({ key, name }: Chip, file: Picked) => {
    const wanted = () => !closed.current && chipsNow.current.some(c => c.key === key);
    const refuse = (line: string) => keep(chipRefused(chipsNow.current, key, line));
    if (!wanted()) return; // removed while it waited its turn
    let prepared: Awaited<ReturnType<typeof prepare>>;
    try {
      prepared = await prepare(file);
    } catch (e) {
      refuse(e instanceof TooLarge ? TOO_LARGE : UNREADABLE);
      return;
    }
    try {
      if (!wanted()) return;
      const answer = await load(c => c.request<{ id: string; kind: string }>(
        'POST', '/uploads', { name, data: prepared.data }, { timeoutMs: UPLOAD_TIMEOUT_MS }));
      if (wanted()) keep(chipUploaded(chipsNow.current, key, answer));
      else drop(answer.id);
    } catch (e) {
      // anything but a refusal means it did not get there; an empty `detail` becomes REFUSED in `chipRefused`
      refuse(e instanceof HttpError ? e.detail : NOT_ADDED);
    } finally {
      prepared.cleanup();
    }
  }, [drop, keep, load]);

  const add = useCallback((files: Picked[]) => {
    if (closed.current) { // the picker answered after the screen had closed
      for (const file of files) discard(file.uri);
      return;
    }
    const before = chipsNow.current.length;
    const next = addChips(chipsNow.current, files);
    keep(next);
    // `addChips` puts one chip per file at the end, in order
    next.slice(before).forEach((chip, i) => {
      if (chip.state === 'uploading') queue.current = queue.current.then(() => upload(chip, files[i]));
    });
  }, [keep, upload]);

  const remove = useCallback((key: string) => {
    const chip = chipsNow.current.find(c => c.key === key);
    if (!chip) return;
    keep(removeChip(chipsNow.current, key));
    // one a send took may be on its way with the message
    if (chip.state === 'ready' && !isHeld(chip.id)) drop(chip.id);
    discard(chip.uri);
  }, [drop, isHeld, keep]);

  const take = useCallback(() => {
    const ready = chipsNow.current.filter(c => c.state === 'ready');
    const ids = ready.map(c => c.id);
    held.current.add(ids);
    return {
      ids,
      names: ready.map(c => c.name),
      still: () => stillSendable(ids, chipsNow.current),
      done: (taken: boolean) => {
        held.current.delete(ids);
        if (!taken) return;
        const before = chipsNow.current;
        const next = afterSend(before, ids);
        keep(next);
        for (const chip of before) if (!next.includes(chip)) discard(chip.uri);
      },
    };
  }, [keep]);

  return { chips, add, remove, take };
}

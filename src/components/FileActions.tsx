// Opening, sharing and saving a file that is on the computer: it is fetched into the cache first, then handed to Android.
import { useRef, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { ChoiceSheet } from '@/components/Sheet';
import { T } from '@/components/ui';
import { CANT_GET, CANT_SAVE, downloadLine, NO_APP, SAVED } from '@/lib/attachments';
import { fetchToCache, openFile, saveFile, shareFile } from '@/lib/files';
import { HttpError, type Client } from '@/lib/http';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

type Action = 'open' | 'share' | 'save';

/** Does the action and answers the line to show, '' for none. Never rejects. */
async function perform(client: Client, action: Action, path: string, name: string, onSaved: () => void): Promise<string> {
  let uri: string;
  try {
    uri = await fetchToCache(client, path, name);
  } catch (e) {
    return downloadLine(e instanceof HttpError ? e.status : null);
  }
  if (action === 'open') {
    try {
      return (await openFile(uri)) ? '' : NO_APP;
    } catch {
      return CANT_GET;
    }
  }
  if (action === 'share') {
    // a share that fails is nearly always the owner backing out: nothing to say
    await shareFile(uri).catch(() => {});
    return '';
  }
  try {
    if (await saveFile(uri)) onSaved();
    return '';
  } catch {
    return CANT_SAVE; // the file is here; it is the folder that would not take it
  }
}

/** Fetches a file from the computer, then opens, shares or saves it. `busy` and `line` are for the caller to show. */
export function useFileActions() {
  const { client, showToast } = useApp();
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState('');
  const running = useRef(false); // `busy` as it is now: two quick taps both see the last render's
  const run = async (action: Action, path: string, name: string): Promise<void> => {
    if (running.current || !client) return;
    running.current = true;
    setBusy(true);
    setLine('');
    setLine(await perform(client, action, path, name, () => showToast(SAVED)));
    setBusy(false);
    running.current = false;
  };
  return { busy, line, run };
}

/** The sheet with Open, Share and Save to phone. */
export function FileActionsSheet({ visible, name, onPick, onCancel }: {
  visible: boolean; name: string; onPick: (action: Action) => void; onCancel: () => void;
}) {
  return (
    <ChoiceSheet visible={visible} title={name} onCancel={onCancel} choices={[
      { key: 'open', label: 'Open', icon: 'open', onPress: () => onPick('open') },
      { key: 'share', label: 'Share', icon: 'share_android', onPress: () => onPick('share') },
      { key: 'save', label: 'Save to phone', icon: 'arrow_download', onPress: () => onPick('save') },
    ]} />
  );
}

/** What stands for a file in a thread: a tap opens its sheet, and what went wrong shows under it. */
export function FilePressable({ path, name, children }: {
  /** The file's route on the computer. */
  path: string; name: string; children: (busy: boolean) => ReactNode;
}) {
  const t = useTheme();
  const { busy, line, run } = useFileActions();
  const [choosing, setChoosing] = useState(false);
  return (
    <View style={{ gap: 4 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={busy ? `${name}, getting the file` : `Open ${name}`} accessibilityState={{ disabled: busy, busy }} disabled={busy}
        onPress={() => setChoosing(true)} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
        {children(busy)}
      </Pressable>
      {!!line && <View accessibilityLiveRegion="polite"><T style={{ color: t.dangerText, fontSize: 13 }}>{line}</T></View>}
      {choosing && (
        <FileActionsSheet visible name={name} onCancel={() => setChoosing(false)}
          onPick={action => { setChoosing(false); void run(action, path, name); }} />
      )}
    </View>
  );
}

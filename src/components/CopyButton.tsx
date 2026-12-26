// Copy to the phone's clipboard, saying "Copied" or "Couldn't copy" for a moment. `compact` is the icon alone, with
// the word beside it only while there is something to say.
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Pressable, Text } from 'react-native';

import { Icon } from '@/components/Icon';
import { COPIED_MS, copyText, copyWord, type CopyState } from '@/lib/copy';
import { useTheme } from '@/lib/theme';

export function CopyButton({ text, label, compact }: { text: string; label: string; compact?: boolean }) {
  const t = useTheme();
  // an object, so that a second press that ends the same way starts the time again
  const [said, setSaid] = useState<{ state: CopyState }>({ state: 'idle' });
  const { state } = said;
  useEffect(() => {
    if (said.state === 'idle') return;
    const timer = setTimeout(() => setSaid({ state: 'idle' }), COPIED_MS);
    return () => clearTimeout(timer);
  }, [said]); // only a press restarts the time, not a redraw of a reply that is still arriving
  const word = copyWord(state, label);
  const press = async () => setSaid({ state: (await copyText(text, Clipboard.setStringAsync)) ? 'copied' : 'failed' });
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={word} onPress={() => void press()} hitSlop={4}
      style={({ pressed }) => [
        { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 36, opacity: pressed ? 0.6 : 1 },
        compact ? { minWidth: 36, borderRadius: 18, paddingHorizontal: 8 } : { paddingHorizontal: 12 },
      ]}>
      <Icon name={state === 'copied' ? 'checkmark' : 'copy'} size={compact ? 20 : 16} color={t.muted} />
      {(!compact || state !== 'idle') && <Text style={{ fontSize: 13, color: t.muted }}>{word}</Text>}
    </Pressable>
  );
}

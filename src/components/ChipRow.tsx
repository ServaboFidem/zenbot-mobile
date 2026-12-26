// The files under the message being written, side by side: a picture as its thumbnail, a document as its name and
// size, and a refused file as its name and why. What a chip is and when it changes is decided in src/lib/chatFiles.ts.
import { Image, ScrollView, View } from 'react-native';

import { sizeLabel, type Chip } from '@/lib/chatFiles';
import { useTheme } from '@/lib/theme';
import { Icon } from './Icon';
import { SpinnerRing } from './overlays';
import { IconButton, T } from './ui';

export function ChipRow({ chips, onRemove }: { chips: Chip[]; onRemove: (key: string) => void }) {
  return (
    // taps go through with the keyboard up, so that a file can be taken off while writing
    <ScrollView horizontal keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
      {chips.map(c => <FileChip key={c.key} chip={c} onRemove={() => onRemove(c.key)} />)}
    </ScrollView>
  );
}

function FileChip({ chip, onRemove }: { chip: Chip; onRemove: () => void }) {
  const t = useTheme();
  const uploading = chip.state === 'uploading';
  const refused = chip.state === 'refused';
  // a refused picture may be one that cannot be drawn, so it says which file it was in words
  const thumbnail = chip.picture && !refused;
  const state = chip.state === 'refused' ? chip.error : uploading ? 'uploading' : sizeLabel(chip.size);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, borderRadius: 8, borderWidth: 1,
      borderColor: refused ? t.dangerText : t.line, backgroundColor: t.surface }}>
      <View accessible accessibilityLabel={`${chip.name}, ${state}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: thumbnail ? 0 : 12 }}>
        {thumbnail ? (
          <View style={{ width: 56, height: 56, borderRadius: 8, overflow: 'hidden', backgroundColor: t.surfaceSubtle }}>
            <Image source={{ uri: chip.uri }} style={{ width: 56, height: 56 }} />
            {uploading && (
              <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: t.scrim }}>
                <SpinnerRing color={t.onFill} />
              </View>
            )}
          </View>
        ) : (
          <>
            {uploading ? <SpinnerRing color={t.brandText} /> : !refused && <Icon name="document" color={t.muted} />}
            {/* a refusal is a sentence, so its chip is wider */}
            <View style={{ maxWidth: refused ? 240 : 160, paddingVertical: 6 }}>
              <T style={{ fontSize: 13 }} numberOfLines={1}>{chip.name}</T>
              <T muted style={[{ fontSize: 12 }, refused && { color: t.dangerText }]}>
                {chip.state === 'refused' ? chip.error : sizeLabel(chip.size)}
              </T>
            </View>
          </>
        )}
      </View>
      <IconButton name="dismiss" label={`Remove ${chip.name}`} size={36} color={t.muted} onPress={onRemove} />
    </View>
  );
}

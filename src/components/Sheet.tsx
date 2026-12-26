// The confirmation sheet (handoff, "Global overlays" 4): a bottom sheet over a scrim, a title, a muted body, a
// full-width danger button (brand for a non-destructive confirmation) and Cancel. And a sheet of choices.
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { IconName } from '@/lib/icon-paths';
import { useTheme } from '@/lib/theme';
import { Icon } from './Icon';
import { Button } from './ui';

export function ConfirmSheet({ visible, title, body, confirm, danger = true, busy, cancel = 'Cancel', other, onConfirm, onCancel }: {
  visible: boolean; title: string; body?: string; confirm: string; danger?: boolean; busy?: boolean; cancel?: string;
  /** A third choice between confirm and cancel ("Not for me"). */
  other?: { label: string; onPress: () => void };
  onConfirm: () => void; onCancel: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onCancel}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Cancel" onPress={onCancel} style={{ position: 'absolute', inset: 0, backgroundColor: t.scrim }} />
        <View accessibilityViewIsModal style={{
          backgroundColor: t.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, gap: 12,
          paddingTop: 20, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 16) + 14,
        }}>
          <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '600', color: t.ink }}>{title}</Text>
          {!!body && <Text style={{ fontSize: 15, color: t.muted }}>{body}</Text>}
          <View style={{ gap: 8, paddingTop: 8 }}>
            <Button label={confirm} kind={danger ? 'danger' : 'primary'} busy={busy} onPress={onConfirm} />
            {other && <Button label={other.label} kind="outline" disabled={busy} onPress={other.onPress} />}
            <Button label={cancel} kind="outline" disabled={busy} onPress={onCancel} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** A bottom sheet of choices: each a row (a tick on the current one, red for a destructive one), then Cancel. */
export function ChoiceSheet({ visible, title, choices, oneLine, onCancel }: {
  visible: boolean; title: string;
  /** Cuts each label and note to one line, for words the app did not write. */
  oneLine?: boolean;
  choices: { key: string; label: string; icon?: IconName; note?: string; current?: boolean; danger?: boolean; disabled?: boolean; onPress: () => void }[];
  onCancel: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onCancel}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Cancel" onPress={onCancel} style={{ position: 'absolute', inset: 0, backgroundColor: t.scrim }} />
        <View accessibilityViewIsModal style={{
          backgroundColor: t.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, gap: 4, maxHeight: '80%',
          paddingTop: 20, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 16) + 14,
        }}>
          <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '600', color: t.ink, marginBottom: 8 }}>{title}</Text>
          <ScrollView style={{ flexGrow: 0 }}>
            {choices.map((c, i) => (
              <Pressable key={c.key} accessibilityRole="button" accessibilityState={{ selected: !!c.current, disabled: !!c.disabled }}
                disabled={c.disabled} onPress={c.onPress}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingVertical: 8,
                  borderTopWidth: i ? 1 : 0, borderTopColor: t.line, opacity: c.disabled ? 0.45 : pressed ? 0.7 : 1 })}>
                {c.icon && <Icon name={c.icon} color={c.danger ? t.dangerText : t.ink} />}
                <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={oneLine ? 1 : undefined} style={{ fontSize: 16, color: c.danger ? t.dangerText : t.ink, fontWeight: c.current ? '600' : '400' }}>{c.label}</Text>
                  {!!c.note && <Text numberOfLines={oneLine ? 1 : undefined} style={{ fontSize: 13, color: t.muted }}>{c.note}</Text>}
                </View>
                {c.current && <Icon name="checkmark" size={18} color={t.brandText} />}
              </Pressable>
            ))}
          </ScrollView>
          <View style={{ paddingTop: 8 }}>
            <Button label="Cancel" kind="outline" onPress={onCancel} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

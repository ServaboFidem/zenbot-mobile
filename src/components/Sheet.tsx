// The confirmation sheet (handoff, "Global overlays" 4): a bottom sheet over a scrim, a title, a muted body, a
// full-width danger button (brand for a non-destructive confirmation) and Cancel.
import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/lib/theme';
import { Button } from './ui';

export function ConfirmSheet({ visible, title, body, confirm, danger = true, onConfirm, onCancel }: {
  visible: boolean; title: string; body?: string; confirm: string; danger?: boolean; onConfirm: () => void; onCancel: () => void;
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
            <Button label={confirm} kind={danger ? 'danger' : 'primary'} onPress={onConfirm} />
            <Button label="Cancel" kind="outline" onPress={onCancel} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

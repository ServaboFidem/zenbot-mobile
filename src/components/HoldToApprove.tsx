// Hold to approve: the fill sweeps left to right over 900 ms and approves only when it reaches the end. Letting go,
// a cancelled touch or a long-press menu snaps it back in 180 ms and approves nothing. Haptics on start and finish.
import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { Animated, Easing, Pressable, Text, View } from 'react-native';

import { MOTION_MS, useTheme } from '@/lib/theme';
import { Icon } from './Icon';

export const HOLD_MS = 900;

export function HoldToApprove({ onApproved, disabled }: { onApproved: () => void; disabled?: boolean }) {
  const t = useTheme();
  const [fill] = useState(() => new Animated.Value(0));
  const [holding, setHolding] = useState(false);
  const [width, setWidth] = useState(0);
  const done = useRef(false);

  const start = () => {
    if (disabled) return;
    done.current = false;
    setHolding(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    fill.stopAnimation();
    fill.setValue(0); // every hold is a full 900 ms, whatever a snap-back left
    Animated.timing(fill, { toValue: 1, duration: HOLD_MS, easing: Easing.linear, useNativeDriver: false })
      .start(({ finished }) => {
        if (!finished) return;
        done.current = true;
        setHolding(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        onApproved();
      });
  };

  const release = () => {
    if (done.current) return;
    setHolding(false);
    fill.stopAnimation();
    Animated.timing(fill, { toValue: 0, duration: MOTION_MS, useNativeDriver: false }).start();
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Hold to approve"
      accessibilityHint="Press and hold until the bar fills to approve."
      accessibilityActions={[{ name: 'activate', label: 'Approve' }]}
      onAccessibilityAction={e => { if (e.nativeEvent.actionName === 'activate' && !disabled) onApproved(); }}
      disabled={disabled}
      onPressIn={start}
      onPressOut={release}
      onLongPress={() => {}}
      delayLongPress={60_000}
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={{ flex: 1.5, height: 56, borderRadius: 8, backgroundColor: t.approveFill, overflow: 'hidden', justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}>
      <Animated.View
        pointerEvents="none"
        style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: fill.interpolate({ inputRange: [0, 1], outputRange: [0, width] }), backgroundColor: 'rgba(255,255,255,0.28)' }}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <Icon name="checkmark" color={t.onFill} />
        <Text style={{ color: t.onFill, fontSize: 16, fontWeight: '600' }}>{holding ? 'Keep holding…' : 'Hold to approve'}</Text>
      </View>
    </Pressable>
  );
}

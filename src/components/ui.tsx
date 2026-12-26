// The small building blocks every screen uses, drawn to the design's tokens.
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/lib/theme';
import { Icon } from './Icon';
import type { IconName } from '@/lib/icon-paths';

const ENSO = require('@/assets/images/enso.png');

export function T({ style, muted, children, selectable, numberOfLines }: {
  style?: StyleProp<TextStyle>; muted?: boolean; children: ReactNode; selectable?: boolean; numberOfLines?: number;
}) {
  const t = useTheme();
  return (
    <Text selectable={selectable} numberOfLines={numberOfLines} style={[{ color: muted ? t.muted : t.ink, fontSize: 15 }, style]}>
      {children}
    </Text>
  );
}

export function Screen({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return <View style={[{ flex: 1, backgroundColor: t.canvas, paddingTop: insets.top }, style]}>{children}</View>;
}

export function SectionLabel({ children, right }: { children: string; right?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24 }}>
      <Text style={{ fontSize: 13, fontWeight: '600', letterSpacing: 1, color: t.muted }}>{children.toUpperCase()}</Text>
      {right}
    </View>
  );
}

export function Card({ children, style, onPress, accessibilityLabel }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string;
}) {
  const t = useTheme();
  const base: ViewStyle = { borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, overflow: 'hidden' };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}
      style={({ pressed }) => [base, style, pressed && { opacity: 0.85 }]}>
      {children}
    </Pressable>
  );
}

type Kind = 'primary' | 'outline' | 'danger' | 'dangerOutline';

export function Button({ label, onPress, kind = 'primary', icon, disabled, busy, height = 48, style }: {
  label: string; onPress?: () => void; kind?: Kind; icon?: IconName; disabled?: boolean; busy?: boolean; height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const filled = kind === 'primary' || kind === 'danger';
  const bg = kind === 'primary' ? t.brandFill : kind === 'danger' ? t.dangerFill : t.surface;
  const fg = filled ? t.onFill : kind === 'dangerOutline' ? t.dangerText : t.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled, busy: !!busy }} disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [{
        height, borderRadius: 6, backgroundColor: bg, borderWidth: filled ? 0 : 1, borderColor: t.border,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16,
        opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
      }, style]}>
      {busy ? <ActivityIndicator color={fg} size="small" /> : icon ? <Icon name={icon} color={fg} /> : null}
      <Text style={{ color: fg, fontSize: 15, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function LinkButton({ label, onPress, color, size = 14 }: { label: string; onPress: () => void; color?: string; size?: number }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ color: color ?? t.brandText, fontSize: size }}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ name, onPress, label, color, size = 44, disabled, style }: {
  name: IconName; onPress: () => void; label: string; color?: string; size?: number; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled}
      onPress={onPress} hitSlop={4}
      style={({ pressed }) => [{ width: size, height: size, alignItems: 'center', justifyContent: 'center', borderRadius: size / 2, opacity: disabled ? 0.5 : pressed ? 0.6 : 1 }, style]}>
      <Icon name={name} color={color ?? t.ink} />
    </Pressable>
  );
}

/** The ensō on its plate: transparent in light mode, light in dark mode, since its ink is near black. */
export function Enso({ size, plate }: { size: number; plate: number }) {
  const t = useTheme();
  return (
    <View style={{ width: plate, height: plate, borderRadius: plate / 2, backgroundColor: t.plate, alignItems: 'center', justifyContent: 'center' }}>
      <Image source={ENSO} style={{ width: size, height: size }} accessibilityIgnoresInvertColors />
    </View>
  );
}

export function BotTile({ name, size = 40 }: { name: string; size?: number }) {
  const t = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: 8, backgroundColor: t.brandTint, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: t.brandText, fontWeight: '600', fontSize: size * 0.4 }}>{(name.trim()[0] ?? '?').toUpperCase()}</Text>
    </View>
  );
}

/** A pushed screen's top bar: a 44 px back chevron and a title. */
export function BackHeader({ title, right, muted }: { title?: string; right?: ReactNode; muted?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 4, paddingRight: 16, minHeight: 52, backgroundColor: t.canvas }}>
      <IconButton name="chevron_left" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <Text style={{ flex: 1, fontSize: muted ? 15 : 17, fontWeight: muted ? '400' : '600', color: muted ? t.muted : t.ink }} numberOfLines={1}>{title}</Text>
      {right}
    </View>
  );
}

/** A 72 px round icon for the system and first-run screens. */
export function StateIcon({ name, tone }: { name: IconName; tone: 'ok' | 'warn' | 'neutral' | 'danger' }) {
  const t = useTheme();
  const [bg, fg] = tone === 'ok' ? [t.successTint, t.successText] : tone === 'warn' ? [t.warningTint, t.warningText]
    : tone === 'danger' ? [t.dangerTint, t.dangerText] : [t.surfaceSubtle, t.muted];
  return (
    <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: bg, alignItems: 'center', justifyContent: 'center',
      borderWidth: tone === 'neutral' ? 1 : 0, borderColor: t.line }}>
      <Icon name={name} size={40} color={fg} />
    </View>
  );
}

export function Dot({ color }: { color: string }) {
  return <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />;
}

export function Spinner({ color, size = 14 }: { color: string; size?: number }) {
  return <ActivityIndicator color={color} size={size > 20 ? 'large' : 'small'} style={{ width: size, height: size }} />;
}


/** A row that opens a screen: a 36 px brand-tint icon tile, a title and a one-line description, and a chevron. With no
 *  onPress it is shown dimmed and does nothing (a place that is not on the phone yet). */
export function NavRow({ icon, title, note, onPress }: { icon: IconName; title: string; note: string; onPress?: () => void }) {
  const t = useTheme();
  const body = (
    <>
      <View style={{ width: 36, height: 36, borderRadius: 8, backgroundColor: t.brandTint, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={20} color={t.brandText} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: t.ink }}>{title}</Text>
        <Text style={{ fontSize: 13, color: t.muted }}>{note}</Text>
      </View>
      {onPress && <Icon name="chevron_right" size={16} color={t.muted} />}
    </>
  );
  const style: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 60 };
  if (!onPress) return <View accessible accessibilityLabel={`${title}. ${note}`} style={[style, { opacity: 0.55 }]}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${note}`} onPress={onPress}
      style={({ pressed }) => [style, pressed && { backgroundColor: t.surfaceSubtle }]}>
      {body}
    </Pressable>
  );
}

/** An underline tab (Events, Music): 44 px tall, the chosen one in brand text with a 2 px brand line. */
export function Underline({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={onPress}
      style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderBottomWidth: 2, marginBottom: -1,
        borderBottomColor: on ? t.brandFill : 'transparent' }}>
      <Text style={{ fontSize: 15, color: on ? t.brandText : t.muted, fontWeight: on ? '600' : '400' }}>{label}</Text>
    </Pressable>
  );
}

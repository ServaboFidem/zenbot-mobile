// What sits over the screens: the new-approval and doorbell banners, the toast, the working strip and the offline bar.
import { router, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Linking, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { describe } from '@/lib/approvals';
import { strip } from '@/lib/sessions';
import { ago, clock } from '@/lib/time';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { ASSISTANT_ID, useChat } from '@/state/chat';
import { useUnifi } from '@/state/unifi';
import { Icon } from './Icon';
import { Button, Enso, IconButton, Screen, StateIcon, T } from './ui';
import type { ReactNode } from 'react';
import type { IconName } from '@/lib/icon-paths';
import { SignedOut } from '@/lib/http';
import { botName } from './names';
import { sentenceOf } from './settings';

/** The banners over the ready screens, an approval above a ring, as the approval is waited on. */
export function Banners() {
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 8, right: 8, top: insets.top + 8, zIndex: 20, gap: 8 }}>
      <ApprovalBanner />
      <RingBanner />
    </View>
  );
}

function Banner({ icon, title, line, action, onOpen, onDismiss }: {
  icon: IconName; title: string; line: string; action: string; onOpen: () => void; onDismiss: () => void;
}) {
  const t = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={{
      flexDirection: 'row', alignItems: 'center', gap: 12,
      paddingVertical: 12, paddingLeft: 14, paddingRight: 4, borderRadius: 12, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border,
      shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 8,
    }}>
      <Icon name={icon} color={t.warningText} />
      <Pressable onPress={onOpen} style={{ flex: 1, minWidth: 0 }}>
        <T style={{ fontSize: 14, fontWeight: '600' }}>{title}</T>
        <T muted style={{ fontSize: 13 }} numberOfLines={2}>{line}</T>
      </Pressable>
      <Button label={action} height={36} onPress={onOpen} />
      <IconButton name="dismiss" label="Dismiss" size={36} color={t.muted} onPress={onDismiss} />
    </View>
  );
}

function ApprovalBanner() {
  const { banner, dismissBanner } = useApp();
  const { bots } = useChat();
  if (!banner) return null;
  const open = () => { dismissBanner(); router.push({ pathname: '/approval/[id]', params: { id: banner.id } }); };
  return <Banner icon="shield_checkmark" title="New approval" line={`${botName(bots, banner.bot_id)} ${describe(banner).what}`} action="Review" onOpen={open} onDismiss={dismissBanner} />;
}

/** Someone rang. View shows the cameras and leaves the ring unread; Dismiss marks it read on the computer too. */
function RingBanner() {
  const pathname = usePathname();
  const { showToast } = useApp();
  const { ring, hideRing, markRead } = useUnifi();
  if (!ring) return null;
  const view = () => {
    hideRing();
    if (pathname === '/unifi') router.setParams({ tab: 'cameras' });
    else router.push({ pathname: '/unifi', params: { tab: 'cameras' } });
  };
  const dismiss = () => {
    markRead(ring.id).catch(e => { if (!(e instanceof SignedOut)) showToast(sentenceOf(e, 'The ring could not be marked read.')); });
  };
  return <Banner icon="alert" title={['Doorbell', ago(ring.occurred_at)].filter(Boolean).join(' · ')} line={ring.summary} action="View" onOpen={view} onDismiss={dismiss} />;
}

export function Toast() {
  const t = useTheme();
  const { toast } = useApp();
  if (!toast) return null;
  return (
    <View pointerEvents="none" accessibilityLiveRegion="polite" style={{
      position: 'absolute', left: 16, right: 16, bottom: 96, zIndex: 25, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 8,
      backgroundColor: t.toast, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 20, shadowOffset: { width: 0, height: 6 }, elevation: 6,
    }}>
      <Text style={{ color: '#fff', fontSize: 14 }}>{toast}</Text>
    </View>
  );
}

/** Shown above the tab bar while any followed task runs: what is going on, and the chat a tap opens. */
export function WorkingStrip() {
  const t = useTheme();
  const { running, bots, openChat } = useChat();
  const shown = strip(running, id => (id === ASSISTANT_ID ? 'ZenBot' : bots.find(b => b.id === id)?.name ?? id));
  if (!shown) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => openChat(shown.botId, shown.conversationId || null)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 8, marginBottom: 6, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 8, backgroundColor: t.brandTint }}>
      <Ring color={t.brandText} />
      <Text style={{ flex: 1, fontSize: 14, color: t.ink }} numberOfLines={1}>
        <Text style={{ fontWeight: '600' }}>{shown.line}</Text>
        <Text style={{ color: t.muted }}> · Tap to follow along</Text>
      </Text>
      <Icon name="chevron_right" size={16} color={t.ink} />
    </Pressable>
  );
}

function Ring({ color }: { color: string }) {
  const [spin] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 900, useNativeDriver: true, isInteraction: false }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  return (
    <Animated.View style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: color, borderRightColor: 'transparent',
      transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }} />
  );
}
export { Ring as SpinnerRing };

/** Cached content stays visible under this strip while the computer cannot be reached. */
export function OfflineBar() {
  const t = useTheme();
  const { connection, loadedAt, retry } = useApp();
  if (connection !== 'unreachable') return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingLeft: 16, paddingRight: 12, backgroundColor: t.warningTint }}>
      <Icon name="plug_disconnected" color={t.warningText} />
      <View style={{ flex: 1 }}>
        <T style={{ fontSize: 14, fontWeight: '600' }}>Can't reach ZenBot</T>
        <T muted style={{ fontSize: 13 }}>{loadedAt ? `Showing what loaded at ${clock(new Date(loadedAt))}. It may not be current.` : 'Nothing has loaded yet.'}</T>
      </View>
      <Button label="Retry" kind="outline" height={36} onPress={retry} />
    </View>
  );
}

/** Nothing cached to show: the full screen, calm, with what to check. */
export function UnreachableScreen({ machine }: { machine: string }) {
  const t = useTheme();
  const { retry } = useApp();
  return (
    <View style={{ flex: 1, padding: 24, backgroundColor: t.canvas }}>
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <StateIcon name="plug_disconnected" tone="warn" />
        <T style={{ fontSize: 26, fontWeight: '600' }}>Can't reach ZenBot</T>
        <T muted style={{ fontSize: 16 }}>This phone can't get to {machine} right now. Check these two things:</T>
        <View style={{ borderTopWidth: 1, borderTopColor: t.line }}>
          {['Your computer is on and awake, and ZenBot is running.', 'Tailscale is on on this phone.'].map(line => (
            <View key={line} style={{ flexDirection: 'row', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.line }}>
              <Icon name="checkmark_circle" color={t.ink} />
              <T style={{ flex: 1 }}>{line}</T>
            </View>
          ))}
        </View>
        <T muted style={{ fontSize: 13 }}>Trying again every 30 seconds.</T>
      </View>
      <View style={{ gap: 10 }}>
        <Button label="Try again" onPress={retry} />
        <Button label="Open Tailscale" kind="outline" onPress={() => {
          Linking.openURL('intent://#Intent;package=com.tailscale.ipn;end').catch(() => Linking.openURL('market://details?id=com.tailscale.ipn').catch(() => {}));
        }} />
      </View>
    </View>
  );
}

/** ZenBot answers but its memory is still warming: the ensō turns slowly, the bar follows GET /warmup. */
export function StartingScreen() {
  const t = useTheme();
  const { warm } = useApp();
  const [spin] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 6000, useNativeDriver: true, easing: (x: number) => x }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  const pct = warmPercent(warm);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 24, padding: 24, backgroundColor: t.canvas }}>
      <Animated.View style={{ transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
        <Enso size={110} plate={120} />
      </Animated.View>
      <View style={{ gap: 6, alignItems: 'center' }}>
        <T style={{ fontSize: 22, fontWeight: '600' }}>ZenBot is starting</T>
        <T muted style={{ textAlign: 'center', fontSize: 16 }}>It's warming up its memory. This can take a minute.</T>
      </View>
      <View style={{ width: 220, gap: 6 }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: t.line, overflow: 'hidden' }}>
          <View style={{ width: `${pct}%`, height: '100%', backgroundColor: t.brandText }} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T muted style={{ fontSize: 12 }}>Memory</T>
          <T muted style={{ fontSize: 12 }}>{pct}%</T>
        </View>
      </View>
    </View>
  );
}

/** Steps done, plus the share of the running step's expected time, capped below the next step. */
export function warmPercent(w: { done: number; total: number; stepElapsed: number; stepExpected: number } | null): number {
  if (!w || !w.total) return 0;
  const part = w.stepExpected > 0 ? Math.min(0.95, w.stepElapsed / w.stepExpected) : 0;
  return Math.max(0, Math.min(99, Math.round(((w.done + part) / w.total) * 100)));
}

/** A screen of the paired app: the offline bar sits under the status bar whenever the computer cannot be reached. */
export function MainScreen({ children }: { children: ReactNode }) {
  return (
    <Screen>
      <OfflineBar />
      {children}
    </Screen>
  );
}

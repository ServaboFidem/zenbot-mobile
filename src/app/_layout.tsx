// The root: the app's state, then one stack whose screens depend on where this phone stands: not paired, just
// paired, signed out, or ready. Over the ready screens sit the banners, the toast and the full-screen system states.
import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Banners, StartingScreen, Toast, UnreachableScreen } from '@/components/overlays';
import { useTheme } from '@/lib/theme';
import { machineOf } from '@/lib/pairing';
import { AppProvider, useApp } from '@/state/app';
import { CalendarProvider } from '@/state/calendar';
import { DiscoverProvider } from '@/state/discover';
import { ChatProvider } from '@/state/chat';
import { SpeechProvider } from '@/state/speech';
import { UnifiProvider } from '@/state/unifi';

SplashScreen.preventAutoHideAsync().catch(() => {});

const ENTRY = { unpaired: '/welcome', paired: '/paired', signedOut: '/signed-out', ready: '/' } as const;

function Root() {
  const t = useTheme();
  const { status, connection, loadedAt, pairing } = useApp();
  useEffect(() => {
    if (status === 'loading') return;
    // each state has one first screen; the guards alone would land on whichever screen the router picks
    router.replace(ENTRY[status]);
    SplashScreen.hideAsync().catch(() => {});
  }, [status]);
  if (status === 'loading') return null;
  const ready = status === 'ready';
  const blocking = ready && (connection === 'starting' || (connection === 'unreachable' && !loadedAt));
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.canvas } }}>
        <Stack.Protected guard={status === 'unpaired'}>
          <Stack.Screen name="welcome" />
          <Stack.Screen name="scan" />
          <Stack.Screen name="pair" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'paired'}>
          <Stack.Screen name="paired" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'signedOut'}>
          <Stack.Screen name="signed-out" />
        </Stack.Protected>
        <Stack.Protected guard={ready}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="approval/[id]" />
          <Stack.Screen name="thread" />
          <Stack.Screen name="picture" options={{ animation: 'fade', contentStyle: { backgroundColor: '#000' } }} />
          <Stack.Screen name="event/[id]" />
          <Stack.Screen name="event/edit" />
          <Stack.Screen name="discover/[id]" />
          <Stack.Screen name="knowledge" />
          <Stack.Screen name="music" />
          <Stack.Screen name="unifi" />
          <Stack.Screen name="routines/index" />
          <Stack.Screen name="routines/edit" />
          <Stack.Screen name="rooms/index" />
          <Stack.Screen name="rooms/[id]" />
          <Stack.Screen name="rooms/edit" />
          <Stack.Screen name="settings/index" />
          <Stack.Screen name="settings/phone" />
          <Stack.Screen name="settings/notifications" />
          <Stack.Screen name="settings/voice" />
          <Stack.Screen name="settings/briefing" />
          <Stack.Screen name="settings/speakers" />
          <Stack.Screen name="settings/memory" />
          <Stack.Screen name="settings/skills" />
          <Stack.Screen name="settings/refinements" />
          <Stack.Screen name="settings/calendar" />
          <Stack.Screen name="settings/ledger" />
          <Stack.Screen name="settings/about" />
        </Stack.Protected>
      </Stack>
      {blocking && (
        <View style={{ position: 'absolute', inset: 0, zIndex: 10 }}>
          {connection === 'starting' ? <StartingScreen /> : <UnreachableScreen machine={pairing ? machineOf(pairing.host) : 'your computer'} />}
        </View>
      )}
      {ready && !blocking && <Banners />}
      <Toast />
    </View>
  );
}

/** Chat, speech, calendar and UniFi state belong to one pairing: a new or forgotten pairing starts them afresh, and its stream
 *  stops. Speech sits inside chat: it names an approval's bot from the chat's bots list. */
function PairedChat() {
  const { pairing } = useApp();
  const key = pairing ? `${pairing.host}/${pairing.phoneId}` : 'none';
  return (
    <ChatProvider key={key}>
      <SpeechProvider key={key}>
        <CalendarProvider key={key}>
          <DiscoverProvider key={key}>
            <UnifiProvider key={key}>
              <Root />
            </UnifiProvider>
          </DiscoverProvider>
        </CalendarProvider>
      </SpeechProvider>
    </ChatProvider>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <PairedChat />
      </AppProvider>
    </SafeAreaProvider>
  );
}

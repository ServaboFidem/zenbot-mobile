import { router } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';

import { Button, Enso, Screen, T } from '@/components/ui';
import { MONO, useTheme } from '@/lib/theme';

const STEPS: [string, string, string?, string?, string?][] = [
  ['On your computer, open ', 'Settings > Phone', '.'],
  ['Turn on ', 'Reach ZenBot from your phone', ', then press ', 'Make a pairing code', '.'],
  ['Scan the code with this phone.', ''],
];

export default function Welcome() {
  const t = useTheme();
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, paddingTop: 32, gap: 28 }}>
        <View style={{ flex: 1, justifyContent: 'center', gap: 20 }}>
          <Enso size={80} plate={88} />
          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', letterSpacing: 1.4, color: t.brandText }}>OPENZENBOT</Text>
            <T style={{ fontSize: 30, fontWeight: '600', lineHeight: 35 }}>ZenBot, away from your desk.</T>
            <T muted style={{ fontSize: 16 }}>
              Approve what your bots ask, talk to ZenBot and check your day. This phone reaches your computer over your Tailscale network. Nothing is open to the internet.
            </T>
          </View>
          <View style={{ borderTopWidth: 1, borderTopColor: t.line }}>
            {STEPS.map((parts, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.line }}>
                <Text style={{ fontFamily: MONO, color: t.muted, fontSize: 13, paddingTop: 2 }}>{`0${i + 1}`}</Text>
                <T style={{ flex: 1 }}>
                  {parts.map((p, n) => (p ? <Text key={n} style={n % 2 ? { fontWeight: '700' } : undefined}>{p}</Text> : null))}
                </T>
              </View>
            ))}
          </View>
        </View>
        <View style={{ gap: 10 }}>
          <Button label="Scan pairing code" icon="qr_code" onPress={() => router.push('/scan')} />
          <T muted style={{ fontSize: 13, textAlign: 'center' }}>Tailscale must be on on this phone. Set it up in the Tailscale app.</T>
        </View>
      </ScrollView>
    </Screen>
  );
}

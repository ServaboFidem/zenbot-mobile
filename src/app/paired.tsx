import { View } from 'react-native';

import { Button, Screen, StateIcon, T } from '@/components/ui';
import { machineOf } from '@/lib/pairing';
import { useApp } from '@/state/app';

export default function Paired() {
  const { pairing, continueAfterPairing } = useApp();
  return (
    <Screen style={{ padding: 24 }}>
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <StateIcon name="checkmark" tone="ok" />
        <T style={{ fontSize: 28, fontWeight: '600' }}>Paired</T>
        <T muted style={{ fontSize: 16 }}>
          {pairing?.name} can now reach ZenBot on {pairing ? machineOf(pairing.host) : 'your computer'}. The phone stays signed in. If it goes 90 days unused, you'll pair it again.
        </T>
      </View>
      <Button label="Continue" onPress={continueAfterPairing} />
    </Screen>
  );
}

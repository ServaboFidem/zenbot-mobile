import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button, Screen, StateIcon, T } from '@/components/ui';
import { dropOutbox, unsentCount, unsentLine } from '@/lib/outbox';
import { useApp } from '@/state/app';

export default function SignedOutScreen() {
  const { pairAgain } = useApp();
  const [unsent, setUnsent] = useState(0);
  // the events held on the phone belong to the pairing that ended; they are dropped with it
  useEffect(() => { unsentCount().then(setUnsent, () => {}); }, []);
  const again = async () => {
    await dropOutbox();
    pairAgain();
  };
  return (
    <Screen style={{ padding: 24 }}>
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <StateIcon name="lock_closed" tone="neutral" />
        <T style={{ fontSize: 26, fontWeight: '600' }}>This phone is signed out</T>
        <T muted style={{ fontSize: 16 }}>
          Its sign-in was revoked on your computer, or it went 90 days unused. Pair it again to keep going. Nothing on your computer was changed.
        </T>
        {unsent > 0 && <T style={{ fontSize: 16 }}>{unsentLine(unsent)}</T>}
      </View>
      <Button label="Pair again" onPress={again} />
    </Screen>
  );
}

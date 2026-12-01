// Settings: the panels the phone has. Only Phone so far; the rest are on the computer.
import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { BackHeader, Card, NavRow, T } from '@/components/ui';

export default function Settings() {
  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 20, padding: 16, paddingTop: 0, paddingBottom: 24 }}>
        <View style={{ gap: 4 }}>
          <T muted style={{ fontSize: 13, fontWeight: '600', letterSpacing: 1 }}>YOUR OPENZENBOT WORKSPACE</T>
          <T style={{ fontSize: 28, fontWeight: '600' }}>Settings</T>
          <T muted>Changes here apply to your computer, the same as on the desktop.</T>
        </View>
        <Card>
          <NavRow icon="phone" title="Phone" note="Paired phones, and signing this phone out" onPress={() => router.push('/settings/phone')} />
        </Card>
        <T muted>The other settings are on your computer for now.</T>
      </ScrollView>
    </MainScreen>
  );
}

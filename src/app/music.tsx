// Music: two tabs. This week, the music librarian's newest weekly digest; Sonos, the speakers and Sonos Favorites.
// The taste map, digest history and Music settings stay on the computer.
import { useState } from 'react';
import { View } from 'react-native';

import { MusicWeek } from '@/components/MusicWeek';
import { MainScreen } from '@/components/overlays';
import { SonosPanel } from '@/components/SonosPanel';
import { BackHeader, T, Underline } from '@/components/ui';
import { useTheme } from '@/lib/theme';

type Tab = 'week' | 'sonos';

export default function Music() {
  const t = useTheme();
  const [tab, setTab] = useState<Tab>('week');
  return (
    <MainScreen>
      <BackHeader />
      <View style={{ paddingHorizontal: 16, gap: 8 }}>
        <T style={{ fontSize: 28, fontWeight: '600' }}>Music</T>
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: t.line }}>
          <Underline label="This week" on={tab === 'week'} onPress={() => setTab('week')} />
          <Underline label="Sonos" on={tab === 'sonos'} onPress={() => setTab('sonos')} />
        </View>
      </View>
      {tab === 'week' ? <MusicWeek /> : <SonosPanel />}
    </MainScreen>
  );
}

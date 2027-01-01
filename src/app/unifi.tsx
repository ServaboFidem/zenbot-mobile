// UniFi: the computer's read-only view of the owner's console, in three tabs. Network, Cameras and Alerts. The address
// and key are set on the computer. The tab is in the route, so the doorbell's banner can open the cameras.
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { BackHeader, T, Underline } from '@/components/ui';
import { UnifiAlerts } from '@/components/UnifiAlerts';
import { UnifiCameras } from '@/components/UnifiCameras';
import { UnifiNetwork } from '@/components/UnifiNetwork';
import { useTheme } from '@/lib/theme';
import { NOT_ON } from '@/lib/unifi';
import { useUnifi } from '@/state/unifi';

const TABS = [['network', 'Network'], ['cameras', 'Cameras'], ['alerts', 'Alerts']] as const;

export default function Unifi() {
  const t = useTheme();
  const { tab: asked } = useLocalSearchParams<{ tab?: string }>();
  const { status, unread } = useUnifi();
  const tab = TABS.find(([key]) => key === asked)?.[0] ?? 'network';
  const label = (key: string, text: string) =>
    (key === 'cameras' && status?.cameras.length ? `${text} (${status.cameras.length})` : key === 'alerts' && unread ? `${text} (${unread})` : text);
  return (
    <MainScreen>
      <BackHeader />
      <View style={{ paddingHorizontal: 16, gap: 8 }}>
        <T style={{ fontSize: 28, fontWeight: '600' }}>UniFi</T>
        {status?.active && (
          <View accessibilityRole="tablist" style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: t.line }}>
            {TABS.map(([key, text]) => <Underline key={key} label={label(key, text)} on={tab === key} onPress={() => router.setParams({ tab: key })} />)}
          </View>
        )}
      </View>
      {!status?.active ? <ScrollView contentContainerStyle={{ padding: 16 }}><T muted>{status ? NOT_ON : 'Loading…'}</T></ScrollView>
        : tab === 'network' ? <UnifiNetwork status={status} />
        : tab === 'cameras' ? <UnifiCameras status={status} />
        : <UnifiAlerts />}
    </MainScreen>
  );
}

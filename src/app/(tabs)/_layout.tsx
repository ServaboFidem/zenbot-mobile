// The bottom tabs: Home, Chat, Approvals, Events and More.
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { WorkingStrip } from '@/components/overlays';
import type { IconName } from '@/lib/icon-paths';
import { useTheme } from '@/lib/theme';
import { usePending } from '@/state/app';

const TABS: Record<string, { label: string; icon: IconName }> = {
  index: { label: 'Home', icon: 'home' },
  chat: { label: 'Chat', icon: 'chat' },
  approvals: { label: 'Approvals', icon: 'shield_checkmark' },
  events: { label: 'Events', icon: 'calendar_ltr' },
  more: { label: 'More', icon: 'more_horizontal' },
};

function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const waiting = usePending().length;
  return (
    <View style={{ backgroundColor: t.canvas }}>
      <WorkingStrip />
      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface, paddingHorizontal: 4, paddingBottom: Math.max(insets.bottom, 8) }}>
        {state.routes.map((route, i) => {
          const tab = TABS[route.name];
          if (!tab) return null;
          const active = state.index === i;
          const color = active ? t.brandText : t.muted;
          const count = route.name === 'approvals' ? waiting : 0;
          return (
            <Pressable key={route.key} accessibilityRole="tab" accessibilityState={{ selected: active }}
              accessibilityLabel={count ? `${tab.label}, ${count} waiting` : tab.label}
              onPress={() => { if (!active) navigateToTab(route.key); }}
              style={{ flex: 1, height: 56, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
              <View>
                <Icon name={tab.icon} size={24} color={color} />
                {count > 0 && (
                  <View style={{ position: 'absolute', top: -6, left: 14, minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9,
                    backgroundColor: t.dangerFill, borderWidth: 2, borderColor: t.surface, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700', lineHeight: 13 }}>{count > 99 ? '99+' : count}</Text>
                  </View>
                )}
              </View>
              <Text style={{ fontSize: 12, color, fontWeight: active ? '600' : '400' }}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={props => <TabBar {...props} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="chat" />
      <Tabs.Screen name="approvals" />
      <Tabs.Screen name="events" />
      <Tabs.Screen name="more" />
    </Tabs>
  );
}

// Approvals: what waits, then what was decided today.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { MainScreen } from '@/components/overlays';
import { botName } from '@/components/names';
import { BotTile, Card, Dot, SectionLabel, StateIcon, T } from '@/components/ui';
import { decidedToday, describe, pendingOf } from '@/lib/approvals';
import { ago } from '@/lib/time';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useChat } from '@/state/chat';

export default function Approvals() {
  const t = useTheme();
  const { approvals, approvalsCheckedAt, refreshApprovals, connection } = useApp();
  const { bots, loadBots } = useChat();
  const [refreshing, setRefreshing] = useState(false);
  useFocusEffect(useCallback(() => { if (!bots.length) loadBots().catch(() => {}); }, [bots.length, loadBots]));
  const pending = pendingOf(approvals);
  const decided = decidedToday(approvals);
  const open = (id: string) => router.push({ pathname: '/approval/[id]', params: { id } });

  return (
    <MainScreen>
      <ScrollView contentContainerStyle={{ gap: 20, padding: 16, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refreshApprovals().catch(() => {}); setRefreshing(false); }} />}>
        <View style={{ gap: 4 }}>
          <T style={{ fontSize: 28, fontWeight: '600' }}>Approvals</T>
          <T muted>Bots stop and ask before anything risky. The task waits for you.</T>
        </View>

        {pending.length > 0 ? (
          <View style={{ gap: 8 }}>
            <SectionLabel>{`Waiting · ${pending.length}`}</SectionLabel>
            {pending.map(a => {
              const name = botName(bots, a.bot_id);
              return (
                <Pressable key={a.id} accessibilityRole="button" onPress={() => open(a.id)}
                  style={{ flexDirection: 'row', gap: 12, padding: 16, paddingLeft: 13, borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderLeftWidth: 3, borderLeftColor: t.warningText }}>
                  <BotTile name={name} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                      <T muted style={{ fontSize: 13 }}>{name}</T>
                      <T muted style={{ fontSize: 13 }}>{ago(a.created_at)}</T>
                    </View>
                    <T style={{ fontSize: 16, fontWeight: '600' }}>{describe(a).kind}</T>
                    <T muted style={{ fontSize: 14 }}>{a.tool}</T>
                  </View>
                  <View style={{ justifyContent: 'center' }}><Icon name="chevron_right" size={16} color={t.ink} /></View>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={{ alignItems: 'center', gap: 12, paddingVertical: 48, paddingHorizontal: 16 }}>
            <StateIcon name="shield_checkmark" tone="ok" />
            <T style={{ fontSize: 20, fontWeight: '600' }}>Nothing is waiting</T>
            <T muted style={{ textAlign: 'center' }}>When a bot wants to do something risky, it stops and asks here. While the app is open, it checks every few seconds.</T>
          </View>
        )}

        {decided.length > 0 && (
          <View style={{ gap: 8 }}>
            <SectionLabel>Decided today</SectionLabel>
            <Card>
              {decided.map((a, i) => {
                const ok = a.state === 'approved';
                return (
                  <Pressable key={a.id} accessibilityRole="button" onPress={() => open(a.id)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderTopWidth: i ? 1 : 0, borderTopColor: t.line }}>
                    <View style={{ flex: 1 }}>
                      <T>{botName(bots, a.bot_id)} · {describe(a).kind}</T>
                      <T muted style={{ fontSize: 13 }}>{ago(a.decided_at)}</T>
                    </View>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: ok ? t.successText : t.dangerText, backgroundColor: ok ? t.successTint : t.dangerTint, paddingVertical: 3, paddingHorizontal: 8, borderRadius: 10, overflow: 'hidden' }}>
                      {ok ? 'Approved' : 'Rejected'}
                    </Text>
                  </Pressable>
                );
              })}
            </Card>
          </View>
        )}

        {connection !== 'unreachable' && approvalsCheckedAt && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Dot color={t.successText} />
            <T muted style={{ fontSize: 12 }}>Checked {ago(new Date(approvalsCheckedAt).toISOString()) === 'just now' ? 'a moment ago' : ago(new Date(approvalsCheckedAt).toISOString())}</T>
          </View>
        )}
      </ScrollView>
    </MainScreen>
  );
}

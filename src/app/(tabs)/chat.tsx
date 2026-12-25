// Chat: ZenBot pinned at the top, then the other bots. Coming into view also follows what runs on the computer.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { MainScreen } from '@/components/overlays';
import { BotTile, Card, Enso, IconButton, SectionLabel, T } from '@/components/ui';
import { useTheme } from '@/lib/theme';
import { usePending } from '@/state/app';
import { ASSISTANT_ID, chattable, useChat } from '@/state/chat';

export default function ChatList() {
  const t = useTheme();
  const { bots, loadBots, conversations, open, syncSessions } = useChat();
  const pending = usePending();
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    await Promise.allSettled([loadBots(), open(ASSISTANT_ID), syncSessions()]);
  }, [loadBots, open, syncSessions]);
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));

  const zen = conversations[ASSISTANT_ID];
  const last = zen?.exchanges.filter(x => x.reply && x.outcome !== 'routed').at(-1);
  const others = bots.filter(b => b.id !== ASSISTANT_ID && chattable(b));
  const go = (bot: string) => router.push({ pathname: '/thread', params: { bot } });

  return (
    <MainScreen>
      <ScrollView contentContainerStyle={{ gap: 20, padding: 16, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T style={{ fontSize: 28, fontWeight: '600' }}>Chat</T>
          <IconButton name="compose" label="Message ZenBot" onPress={() => go(ASSISTANT_ID)}
            style={{ borderWidth: 1, borderColor: t.border, backgroundColor: t.surface }} />
        </View>

        <Card onPress={() => go(ASSISTANT_ID)} accessibilityLabel="ZenBot" style={{ flexDirection: 'row', gap: 14, padding: 16 }}>
          <Enso size={44} plate={48} />
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <T style={{ fontWeight: '600' }}>ZenBot</T>
              {last?.at && <T muted style={{ fontSize: 13 }}>{new Date(last.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</T>}
            </View>
            <T muted style={{ fontSize: 14 }} numberOfLines={2}>{last ? plainLine(last.reply) : 'Ask ZenBot anything. It answers directly, or hands your message to the right bot or room.'}</T>
          </View>
        </Card>

        {others.length > 0 && (
          <View style={{ gap: 8 }}>
            <SectionLabel>Bots</SectionLabel>
            <Card>
              {others.map((b, i) => {
                const waits = pending.some(a => a.bot_id === b.id);
                return (
                  <Pressable key={b.id} accessibilityRole="button" onPress={() => go(b.id)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderTopWidth: i ? 1 : 0, borderTopColor: t.line }}>
                    <BotTile name={b.name} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T style={{ fontWeight: '600' }}>{b.name}</T>
                      {waits
                        ? <Text style={{ fontSize: 14, color: t.warningText, fontWeight: '600' }}>Waiting on your approval.</Text>
                        : <T muted style={{ fontSize: 14 }} numberOfLines={1}>{b.role}</T>}
                    </View>
                    <Icon name="chevron_right" size={16} color={t.ink} />
                  </Pressable>
                );
              })}
            </Card>
          </View>
        )}
      </ScrollView>
    </MainScreen>
  );
}

/** A reply's first lines as plain text for the preview: Markdown marks and fences dropped. */
function plainLine(md: string): string {
  return md.replace(/```[\s\S]*?```/g, ' ').replace(/[#*_`>]+/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
}

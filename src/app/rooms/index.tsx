// More › Rooms: the rooms on the computer, the most recently active first, archived ones below, and New room. A row
// says its members, its topic, whether ZenBot leads it and who is working. Read on focus and every 10 s while open.
import { router, useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { MainScreen } from '@/components/overlays';
import { OFFLINE, sentenceOf } from '@/components/settings';
import { BackHeader, Button, Card, SectionLabel, T } from '@/components/ui';
import { SignedOut } from '@/lib/http';
import { ASSISTANT, POLL_IDLE_MS, groupRooms, membersLine, nameOf, readRooms, type Room } from '@/lib/rooms';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useChat } from '@/state/chat';

export default function Rooms() {
  const t = useTheme();
  const { load, connection } = useApp();
  const { bots, loadBots } = useChat();
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [problem, setProblem] = useState('');
  const [pulling, setPulling] = useState(false);
  const [focused, setFocused] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const seq = useRef(0);
  const online = connection === 'online';

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const list = readRooms(await load(c => c.request<unknown>('GET', '/rooms')));
      if (mine !== seq.current) return;
      setRooms(list);
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      setProblem(sentenceOf(e, 'The rooms could not be loaded.'));
    }
  }, [load]);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    void refresh();
    if (!bots.length) loadBots().catch(() => {});
    return () => setFocused(false);
  }, [refresh, bots.length, loadBots]));

  useEffect(() => {
    if (!focused) return;
    const timer = setInterval(() => { void refresh(); }, POLL_IDLE_MS);
    return () => clearInterval(timer);
  }, [focused, refresh]);

  const groups = groupRooms(rooms ?? []);

  const row = (r: Room, i: number) => (
    <Fragment key={r.id}>
      {i > 0 && <View style={{ height: 1, backgroundColor: t.line, marginLeft: 64 }} />}
      <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/rooms/[id]', params: { id: r.id } })}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 64,
          backgroundColor: pressed ? t.surfaceSubtle : undefined, opacity: r.archived ? 0.7 : 1 })}>
        <View style={{ width: 36, height: 36, borderRadius: 8, backgroundColor: t.brandTint, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="people_community" size={20} color={t.brandText} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T style={{ fontSize: 15, fontWeight: '600' }} numberOfLines={1}>{r.name}</T>
          {!!r.topic && <T muted style={{ fontSize: 13 }} numberOfLines={1}>{r.topic}</T>}
          <T muted style={{ fontSize: 13 }} numberOfLines={2}>
            {[membersLine(r, bots), r.lead === ASSISTANT ? 'Led by ZenBot' : ''].filter(Boolean).join(' · ')}
          </T>
          {!!r.speaking && <T style={{ fontSize: 13, color: t.brandText }}>{`${nameOf(bots, r.speaking)} is working…`}</T>}
        </View>
        <Icon name="chevron_right" size={16} color={t.muted} />
      </Pressable>
    </Fragment>
  );

  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingTop: 0, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
        <View style={{ gap: 4 }}>
          <T style={{ fontSize: 28, fontWeight: '600' }}>Rooms</T>
          <T muted>Bots working together. One bot holds the floor at a time; mention one with @ to ask it.</T>
        </View>
        <Button label="New room" icon="add" kind="outline" height={44} disabled={!online}
          onPress={() => router.push('/rooms/edit')} />
        {!!problem && <T muted>{problem}</T>}
        {!online && !!rooms && <T muted>{OFFLINE}</T>}
        {!rooms ? (!problem && <T muted>Loading…</T>) : !rooms.length ? (
          <T muted>No rooms yet. ZenBot opens one when a message needs several bots, or make one with New room.</T>
        ) : (
          <>
            {groups.active.length ? <Card>{groups.active.map(row)}</Card> : <T muted>No active rooms. Archived rooms are below.</T>}
            {!!groups.archived.length && (
              <View style={{ gap: 8 }}>
                <SectionLabel right={
                  <Pressable accessibilityRole="button" onPress={() => setShowArchived(v => !v)} hitSlop={8}>
                    <T style={{ fontSize: 13, color: t.brandText }}>{showArchived ? 'Hide' : `Show ${groups.archived.length}`}</T>
                  </Pressable>
                }>Archived</SectionLabel>
                {showArchived && <Card>{groups.archived.map(row)}</Card>}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </MainScreen>
  );
}

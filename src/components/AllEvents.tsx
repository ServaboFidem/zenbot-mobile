// All events: every local event the computer last read, from today on, to search and filter. A row opens the event,
// where it can be added to the calendar. The list is the computer's last read: Refresh asks it to read the sources
// again, no sooner than its own 12 hours. Listing text is plain, never linked.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Linking, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';

import { LinkButton, T } from '@/components/ui';
import {
  CREDIT, NOT_SET_UP, canRefresh, categoryChips, categoryOf, countLabel, filterEvents, needsCredit, readLabel, refreshNotice, rowWhen,
  whereLabel, type PoolEvent,
} from '@/lib/discover';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useDiscover } from '@/state/discover';

export function AllEvents() {
  const t = useTheme();
  const { connection } = useApp();
  const d = useDiscover();
  const [text, setText] = useState('');
  const [category, setCategory] = useState('');
  const [pulling, setPulling] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const online = connection === 'online';
  const { reload, loadPool } = d;

  useFocusEffect(useCallback(() => {
    setNow(Date.now());
    reload().catch(() => {});
    loadPool().catch(() => {});
  }, [reload, loadPool]));

  const events = d.pool?.events ?? [];
  const chips = categoryChips(events);
  const picked = category && chips.includes(category) ? category : ''; // a category no longer among the rows filters nothing
  const shownRows = filterEvents(events, text, picked);
  const s = d.status;
  const notice = refreshNotice(s);

  const onPull = async () => {
    setPulling(true);
    setNow(Date.now());
    await Promise.all([reload(), loadPool()]).catch(() => {});
    setPulling(false);
  };

  const doRefresh = async () => {
    setRefreshError('');
    const problem = await d.refreshPool();
    if (problem) setRefreshError(problem);
  };

  const header = (
    <View style={{ gap: 12, paddingTop: 16, paddingBottom: 8 }}>
      <TextInput value={text} onChangeText={setText} placeholder="Name, venue or city" placeholderTextColor={t.muted}
        accessibilityLabel="Search events" autoCorrect={false} returnKeyType="search" clearButtonMode="while-editing"
        style={{ height: 44, borderRadius: 6, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, color: t.ink,
          paddingHorizontal: 12, fontSize: 15 }} />
      {chips.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
          <Chip label="All" on={!picked} onPress={() => setCategory('')} />
          {chips.map(c => <Chip key={c} label={c} on={picked === c} onPress={() => setCategory(picked === c ? '' : c)} />)}
        </ScrollView>
      )}
      {d.pool && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <T muted style={{ fontSize: 13, flex: 1 }}>
            {d.reading ? 'Reading events… this takes a couple of minutes.' : `${countLabel(shownRows.length, events.length)} · ${readLabel(d.pool.read_at, now)}`}
          </T>
          {!d.reading && canRefresh(s, now, online) && <LinkButton label="Refresh" onPress={() => void doRefresh()} />}
        </View>
      )}
      {!!refreshError && <T style={{ color: t.dangerText }}>{refreshError}</T>}
      {!d.reading && !!d.readNotice && <T muted>{d.readNotice}</T>}
      {!!notice && <T muted>{notice}</T>}
    </View>
  );

  const empty = !d.loaded || (!d.pool && !d.poolError && !d.error) ? 'Loading…'
    : s && !s.set_up ? NOT_SET_UP
    : !d.pool ? (d.poolError || d.error || 'The events have not loaded yet.')
    : !events.length ? 'No events yet. Refresh asks your computer to read them.'
    : 'No events match. Try fewer words or another category.';

  return (
    <FlatList
      data={shownRows}
      keyExtractor={e => e.id}
      renderItem={({ item, index }) => <Row e={item} first={index === 0} />}
      ListHeaderComponent={header}
      ListEmptyComponent={<T muted style={{ paddingVertical: 12 }}>{empty}</T>}
      ListFooterComponent={needsCredit(shownRows) ? (
        <LinkButton label={CREDIT.text} size={13} color={t.muted} onPress={() => Linking.openURL(CREDIT.href).catch(() => {})} />
      ) : undefined}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      initialNumToRender={20}
      windowSize={11}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPull} />}
    />
  );
}

function Row({ e, first }: { e: PoolEvent; first: boolean }) {
  const t = useTheme();
  const where = [whereLabel(e), categoryOf(e)].filter(Boolean).join(' · ');
  const mark = e.state === 'added' ? '✓ On your calendar' : e.state === 'recommended' ? '★ Recommended' : '';
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/discover/[id]', params: { id: e.id } })}
      style={({ pressed }) => ({ paddingVertical: 12, gap: 2, borderTopWidth: first ? 0 : 1, borderTopColor: t.line, opacity: pressed ? 0.85 : 1 })}>
      <T muted style={{ fontSize: 13, fontVariant: ['tabular-nums'] }}>{rowWhen(e)}</T>
      <T style={{ fontWeight: '600' }} numberOfLines={2}>{e.name}</T>
      {!!where && <T muted style={{ fontSize: 13 }} numberOfLines={1}>{where}</T>}
      {!!mark && <Text style={{ fontSize: 13, color: e.state === 'added' ? t.successText : t.brandText }}>{mark}</Text>}
    </Pressable>
  );
}

export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} hitSlop={4}
      style={{ height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center', borderWidth: 1,
        borderColor: on ? t.brandFill : t.border, backgroundColor: on ? t.brandTint : t.surface }}>
      <Text style={{ fontSize: 14, color: on ? t.brandText : t.ink, fontWeight: on ? '600' : '400' }}>{label}</Text>
    </Pressable>
  );
}

// Events: My calendar (the built-in calendar on the owner's computer: Agenda and Day), For you (the scout's picks)
// and All events (every local event the computer last read). Calendar and listing text is plain: anyone who invites
// the owner, or posts an event, can write it.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { AllEvents } from '@/components/AllEvents';
import { ForYou } from '@/components/ForYou';
import { Icon } from '@/components/Icon';
import { DayView } from '@/components/DayView';
import { MainScreen } from '@/components/overlays';
import { IconButton, T } from '@/components/ui';
import { agendaDays, rowTimes, shown, syncLine } from '@/lib/calendar';
import { dayHeading, localZone, todayKey, type CalEvent, type DayKey } from '@/lib/dates';
import { asEvent, type HeldState } from '@/lib/outbox';
import { useTheme } from '@/lib/theme';
import { useCalendar } from '@/state/calendar';

type Row = CalEvent & { held?: HeldState };
type Mode = 'agenda' | 'day';
type Tab = 'calendar' | 'foryou' | 'all';
const TABS: { key: Tab; label: string }[] = [
  { key: 'calendar', label: 'My calendar' }, { key: 'foryou', label: 'For you' }, { key: 'all', label: 'All events' },
];

export default function EventsScreen() {
  const t = useTheme();
  const { events, calendars, status, held, loadedAt, refresh, sync, flush } = useCalendar();
  const [tab, setTab] = useState<Tab>('calendar');
  const [view, setView] = useState<Mode>('agenda');
  const [day, setDay] = useState<DayKey>(() => todayKey(new Date(), localZone())); // the Day view's picked day
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(useCallback(() => {
    refresh().catch(() => {});
    flush().catch(() => {}); // anything held on the phone
  }, [refresh, flush]));

  const zone = localZone();
  const today = todayKey(new Date(), zone);
  const rows: Row[] = [...shown(events, calendars), ...held.map(asEvent)];
  const days = agendaDays(rows, today, zone);
  const line = syncLine(status, zone);

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh().catch(() => {});
    setRefreshing(false);
    sync().catch(() => {}); // only when Google is connected; reads the list again when it answers
  };

  return (
    <MainScreen>
      <View style={{ paddingHorizontal: 16, paddingTop: 16, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T style={{ fontSize: 28, fontWeight: '600' }}>Events</T>
          <IconButton name="add" label="Add an event" onPress={() => router.push({ pathname: '/event/edit', params: { day: tab === 'calendar' && view === 'day' ? day : today } })}
            style={{ borderWidth: 1, borderColor: t.border, backgroundColor: t.surface }} />
        </View>
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: t.line }}>
          {TABS.map(x => <Underline key={x.key} label={x.label} on={tab === x.key} onPress={() => setTab(x.key)} />)}
        </View>
      </View>
      {tab === 'foryou' && <ForYou />}
      {tab === 'all' && <AllEvents />}
      {tab === 'calendar' && (
      <ScrollView contentContainerStyle={{ gap: 16, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Chip label="Agenda" on={view === 'agenda'} onPress={() => setView('agenda')} />
          <Chip label="Day" on={view === 'day'} onPress={() => setView('day')} />
          <View style={{ flex: 1 }} />
          {!!line && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
              <Icon name="arrow_sync" size={16} color={t.muted} />
              <T muted style={{ fontSize: 12, flexShrink: 1 }}>{line}</T>
            </View>
          )}
        </View>

        {view === 'agenda' && (
          days.length ? days.map(d => <AgendaDay key={d.key} day={d.key} today={today} zone={zone} events={d.events} />) : (
            <T muted style={{ paddingVertical: 12 }}>
              {loadedAt ? 'Nothing coming up in the next 60 days.' : 'Your calendar has not loaded yet.'}
            </T>
          )
        )}
        {view === 'day' && <DayView rows={rows} day={day} setDay={setDay} />}
      </ScrollView>
      )}
    </MainScreen>
  );
}

function Underline({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={onPress}
      style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderBottomWidth: 2, marginBottom: -1,
        borderBottomColor: on ? t.brandFill : 'transparent' }}>
      <Text style={{ fontSize: 15, color: on ? t.brandText : t.muted, fontWeight: on ? '600' : '400' }}>{label}</Text>
    </Pressable>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={onPress} hitSlop={4}
      style={{ height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center', borderWidth: 1,
        borderColor: on ? t.brandFill : t.border, backgroundColor: on ? t.brandTint : t.surface }}>
      <Text style={{ fontSize: 14, color: on ? t.brandText : t.ink, fontWeight: on ? '600' : '400' }}>{label}</Text>
    </Pressable>
  );
}

function AgendaDay({ day, today, zone, events }: { day: DayKey; today: DayKey; zone: string; events: Row[] }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" style={{ fontSize: 13, fontWeight: '600', color: t.muted }}>{dayHeading(day, today)}</Text>
      <View style={{ borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, overflow: 'hidden' }}>
        {events.map((e, i) => {
          const [top, bottom] = rowTimes(e, day, zone);
          return (
            <Pressable key={e.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/event/[id]', params: { id: e.id } })}
              style={({ pressed }) => ({ flexDirection: 'row', gap: 14, paddingVertical: 12, paddingHorizontal: 16,
                borderTopWidth: i ? 1 : 0, borderTopColor: t.line, opacity: pressed ? 0.85 : 1 })}>
              <View style={{ width: 56 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: t.ink, fontVariant: ['tabular-nums'] }}>{top}</Text>
                {!!bottom && <Text style={{ fontSize: 13, color: t.muted, fontVariant: ['tabular-nums'] }}>{bottom}</Text>}
              </View>
              <View style={{ width: 3, borderRadius: 2, backgroundColor: t.brandFill }} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <T style={{ fontWeight: '600' }}>{e.title}</T>
                {!!e.location && <T muted style={{ fontSize: 13 }} numberOfLines={1}>{e.location}</T>}
                {e.held === 'refused'
                  ? <Text style={{ fontSize: 13, color: t.dangerText }}>Couldn't be added</Text>
                  : e.held ? <T muted style={{ fontSize: 13 }}>Waiting to send</T> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

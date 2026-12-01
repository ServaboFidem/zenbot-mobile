// The Day view: a Mon–Sun week strip, all-day chips and an hour timeline. Calendar text is plain.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { IconButton, T } from '@/components/ui';
import { weekRange } from '@/lib/calendar';
import { addDays, eventDays, instantToParts, localZone, todayKey, weekStart, type CalEvent, type DayKey } from '@/lib/dates';
import { HOUR_PX, columns, hoursFor, minutesOn } from '@/lib/dayLayout';
import type { HeldState } from '@/lib/outbox';
import { useTheme } from '@/lib/theme';
import { useCalendar } from '@/state/calendar';

type Row = CalEvent & { held?: HeldState };
const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MIN_BLOCK = 44;
const GUTTER = 48;

// The picked day belongs to the Events screen: it survives switching to Agenda and back, and its + adds on it.
export function DayView({ rows, day, setDay }: { rows: Row[]; day: DayKey; setDay: (d: DayKey) => void }) {
  const t = useTheme();
  const { refresh } = useCalendar();
  const zone = localZone();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);
  const today = todayKey(now, zone);

  const go = (to: DayKey) => {
    setDay(to);
    refresh(weekRange(to)).catch(() => {});
  };
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart(day), i));

  const onDay = rows.filter(e => eventDays(e, zone).includes(day));
  const allDay = onDay.filter(e => e.all_day);
  const timed = onDay.filter(e => !e.all_day).map(e => ({ e, ...minutesOn(e, day, zone) }));
  const { first, last } = hoursFor(timed);
  const laid = columns(timed);
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const showNow = day === today && nowMin >= first * 60 && nowMin <= last * 60;
  const open = (e: Row) => router.push({ pathname: '/event/[id]', params: { id: e.id } });

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <IconButton name="chevron_left" label="Previous week" onPress={() => go(addDays(day, -7))} />
        <View style={{ flex: 1, flexDirection: 'row' }}>
          {week.map((k, i) => {
            const on = k === day;
            return (
              <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: on }}
                accessibilityLabel={k === today ? `${k}, today` : k} onPress={() => setDay(k)}
                style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 4 }}>
                <Text style={{ fontSize: 12, color: t.muted }}>{LETTERS[i]}</Text>
                <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: on ? t.brandFill : 'transparent', borderWidth: k === today && !on ? 1 : 0, borderColor: t.brandFill }}>
                  <Text style={{ fontSize: 15, fontWeight: '600', color: on ? '#ffffff' : t.ink }}>{Number(k.slice(8))}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
        <IconButton name="chevron_right" label="Next week" onPress={() => go(addDays(day, 7))} />
      </View>

      {allDay.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {allDay.map(e => (
            <Pressable key={e.id} accessibilityRole="button" onPress={() => open(e)}
              style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 18, backgroundColor: t.brandTint }}>
              <Text numberOfLines={1} style={{ fontSize: 14, color: t.brandText }}>{e.title}</Text>
              {e.held === 'refused'
                ? <Text style={{ fontSize: 12, color: t.dangerText }}>Couldn't be added</Text>
                : e.held ? <Text style={{ fontSize: 12, color: t.muted }}>Waiting to send</Text> : null}
            </Pressable>
          ))}
        </View>
      )}

      {!onDay.length && <T muted>Nothing on this day.</T>}

      <View style={{ height: hours.length * HOUR_PX, marginTop: 4 }}>
        {hours.map((h, i) => (
          <Pressable key={h} accessibilityRole="button" accessibilityLabel={`Add an event at ${h}:00`}
            onPress={() => router.push({ pathname: '/event/edit', params: { day, hour: String(h) } })}
            style={{ position: 'absolute', top: i * HOUR_PX, left: 0, right: 0, height: HOUR_PX, flexDirection: 'row',
              borderTopWidth: 1, borderTopColor: t.line }}>
            <Text style={{ width: GUTTER, fontSize: 12, color: t.muted, fontVariant: ['tabular-nums'], marginTop: -8 }}>
              {String(h % 24).padStart(2, '0')}:00
            </Text>
          </Pressable>
        ))}
        <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, bottom: 0, left: GUTTER, right: 0 }}>
          {laid.map(b => {
            const top = ((b.startMin - first * 60) / 60) * HOUR_PX;
            const height = Math.max(MIN_BLOCK, ((b.endMin - b.startMin) / 60) * HOUR_PX);
            return (
              <Pressable key={b.e.id} accessibilityRole="button" onPress={() => open(b.e)}
                style={{ position: 'absolute', top, height, left: `${(b.col / b.cols) * 100}%`, width: `${100 / b.cols}%`, padding: 2 }}>
                <View style={{ flex: 1, borderRadius: 8, padding: 6, backgroundColor: t.brandTint, borderLeftWidth: 3,
                  borderLeftColor: t.brandFill, overflow: 'hidden', opacity: b.e.held ? 0.7 : 1 }}>
                  <Text numberOfLines={2} style={{ fontSize: 13, fontWeight: '600', color: t.brandText }}>{b.e.title}</Text>
                  <Text style={{ fontSize: 12, color: t.muted, fontVariant: ['tabular-nums'] }}>
                    {instantToParts(b.e.start, zone).time}
                  </Text>
                  {b.e.held === 'refused'
                    ? <Text numberOfLines={1} style={{ fontSize: 12, color: t.dangerText }}>Couldn't be added</Text>
                    : b.e.held ? <Text numberOfLines={1} style={{ fontSize: 12, color: t.muted }}>Waiting to send</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
        {showNow && (
          <View pointerEvents="none" style={{ position: 'absolute', left: GUTTER - 4, right: 0, top: ((nowMin - first * 60) / 60) * HOUR_PX,
            flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.dangerFill }} />
            <View style={{ flex: 1, height: 2, backgroundColor: t.dangerFill }} />
          </View>
        )}
      </View>
    </View>
  );
}

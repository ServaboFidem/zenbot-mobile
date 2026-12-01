// The add and edit screen: ✕ to close (asks when the form changed), Save in the header. New events come from
// `?day=&hour=`, an edit from `?id=` (a real id or `held:<id>`). Times are the phone's wall clock; the zone is
// decided in `formToBody`.
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { ConfirmSheet } from '@/components/Sheet';
import { BackHeader, Button, IconButton, T } from '@/components/ui';
import { goesToGoogle } from '@/lib/calendar';
import { eventToForm, localZone, moveStart, newForm, todayKey, type CalEvent, type DayKey, type EventForm } from '@/lib/dates';
import { CHECKING_LINE, DESCRIPTION_MAX, formChanged, formProblem, hourParam, LOCATION_MAX, TITLE_MAX } from '@/lib/editor';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useCalendar } from '@/state/calendar';
import type { Held } from '@/lib/outbox';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const is24Hour = (): boolean => !Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;

const keyDate = (k: DayKey): Date => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const dateKey = (d: Date): DayKey =>
  `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dateLabel = (k: DayKey): string => {
  const d = keyDate(k);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

// the form for a held item or a real event; a held item's times were fixed in the zone it was made in
function initialForm(found: CalEvent | Held | undefined, day: string | undefined, hour: string | undefined): EventForm {
  const zone = localZone();
  if (found && 'body' in found) return eventToForm({ ...found.body, id: '', origin: 'local' } as unknown as CalEvent, zone);
  if (found) return eventToForm(found, zone);
  const today = todayKey();
  const h = hourParam(hour);
  if (h !== null) return newForm(day || today, h);
  const next = (new Date().getHours() + 1) % 24;
  return newForm(day || today, day && day !== today ? 9 : next);
}

export default function EventEditor() {
  const { id, day, hour } = useLocalSearchParams<{ id?: string; day?: string; hour?: string }>();
  const { find } = useCalendar();
  // the event is fixed at mount: if it later leaves the lists the editor keeps what it opened with, and an edit never
  // turns into a new event
  const [editing] = useState(() => (id ? find(String(id)) : undefined));
  if (id && (!editing || ('body' in editing && editing.state === 'checking'))) {
    return (
      <MainScreen>
        <BackHeader />
        <T muted style={{ padding: 16 }}>{editing ? CHECKING_LINE : 'This event is no longer there.'}</T>
      </MainScreen>
    );
  }
  return <Editor editing={editing} day={day} hour={hour} />;
}

function Editor({ editing, day, hour }: { editing?: CalEvent | Held; day?: string; hour?: string }) {
  const t = useTheme();
  const { status, save } = useCalendar();
  const { connection, showToast } = useApp();
  const isHeld = !!editing && 'body' in editing;
  const [start] = useState(() => initialForm(editing, day, hour));
  const [form, setForm] = useState<EventForm>(start);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const inFlight = useRef(false);

  const leave = () => setLeaving(true);
  const set = (patch: Partial<EventForm>) => setForm(f => ({ ...f, ...patch }));
  const changed = formChanged(start, form);
  const close = () => (changed ? setAsking(true) : leave());
  // the back button and gesture ask too
  usePreventRemove(changed && !leaving, () => setAsking(true));
  // after the hook above, so its effect has lifted the block before going back
  useEffect(() => { if (leaving) router.back(); }, [leaving]);

  const pickDate = (key: DayKey, apply: (k: DayKey) => void) => {
    DateTimePickerAndroid.open({
      value: keyDate(key), mode: 'date',
      onChange: (e, d) => { if (e.type === 'set' && d) apply(dateKey(d)); },
    });
  };
  const pickTime = (time: string, apply: (t: string) => void) => {
    const [h, m] = (time || '09:00').split(':').map(Number);
    DateTimePickerAndroid.open({
      value: new Date(2000, 0, 1, h, m), mode: 'time', is24Hour: is24Hour(),
      onChange: (e, d) => {
        if (e.type === 'set' && d) apply(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
      },
    });
  };

  const needsOnline = !!editing && !isHeld;
  const offline = needsOnline && connection !== 'online';

  const onSave = async () => {
    if (inFlight.current) return;
    const p = formProblem(form);
    if (p) { setError(p); return; }
    if (offline) { setError("Your computer can't be reached. Try again when it's back."); return; }
    inFlight.current = true;
    setSaving(true);
    setError('');
    const out = await save(form, editing).finally(() => { inFlight.current = false; });
    setSaving(false);
    if (out) { setError(out); return; }
    showToast(editing ? 'Event saved.' : 'Event added.');
    leave();
  };

  const input = {
    borderRadius: 6, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, color: t.ink, fontSize: 16, paddingHorizontal: 12,
  } as const;

  const row = (label: string, date: DayKey, time: string, onDate: (k: DayKey) => void, onTime: (s: string) => void) => (
    <View style={{ gap: 6 }}>
      <T style={{ fontSize: 14, fontWeight: '600' }}>{label}</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${label} date, ${dateLabel(date)}`} onPress={() => pickDate(date, onDate)}
          style={{ ...input, flex: 1, height: 48, justifyContent: 'center' }}>
          <Text style={{ color: t.ink, fontSize: 16 }}>{dateLabel(date)}</Text>
        </Pressable>
        {!form.all_day && (
          <Pressable accessibilityRole="button" accessibilityLabel={`${label} time, ${time || 'not set'}`} onPress={() => pickTime(time, onTime)}
            style={{ ...input, width: 100, height: 48, justifyContent: 'center' }}>
            <Text style={{ color: time ? t.ink : t.muted, fontSize: 16 }}>{time || 'Set time'}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );

  return (
    <MainScreen>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 4, paddingRight: 16, minHeight: 52, backgroundColor: t.canvas }}>
        <IconButton name="dismiss" label="Close" onPress={close} />
        <Text style={{ flex: 1, fontSize: 17, fontWeight: '600', color: t.ink }} numberOfLines={1}>{editing ? 'Edit event' : 'New event'}</Text>
        <Button label="Save" height={40} busy={saving} disabled={!form.title.trim()} onPress={() => void onSave()} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 16 }}>
          <View style={{ gap: 6 }}>
            <T style={{ fontSize: 14, fontWeight: '600' }}>Title</T>
            <TextInput value={form.title} onChangeText={s => set({ title: s })} maxLength={TITLE_MAX} accessibilityLabel="Title"
              autoFocus={!editing} style={{ ...input, height: 48 }} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
            <T style={{ fontSize: 16 }}>All day</T>
            <Switch value={form.all_day} onValueChange={v => set({ all_day: v })} accessibilityLabel="All day"
              trackColor={{ true: t.brandFill, false: t.border }} thumbColor="#fff" />
          </View>
          {row('Starts', form.startDate, form.startTime,
            k => setForm(f => moveStart(f, k, f.startTime)),
            s => setForm(f => moveStart(f, f.startDate, s)))}
          {row('Ends', form.endDate, form.endTime, k => set({ endDate: k }), s => set({ endTime: s }))}
          <View style={{ gap: 6 }}>
            <T style={{ fontSize: 14, fontWeight: '600' }}>Place</T>
            <TextInput value={form.location} onChangeText={s => set({ location: s })} maxLength={LOCATION_MAX} accessibilityLabel="Place"
              style={{ ...input, height: 48 }} />
          </View>
          <View style={{ gap: 6 }}>
            <T style={{ fontSize: 14, fontWeight: '600' }}>Notes</T>
            <TextInput value={form.description} onChangeText={s => set({ description: s })} maxLength={DESCRIPTION_MAX} multiline
              accessibilityLabel="Notes" textAlignVertical="top" style={{ ...input, minHeight: 110, paddingVertical: 12 }} />
          </View>
          {!!error && <View accessibilityLiveRegion="assertive"><T style={{ color: t.dangerText }}>{error}</T></View>}
          {offline && !error && <T muted>Your computer can't be reached. Try again when it's back.</T>}
          {!isHeld && <T muted>{goesToGoogle(status)}</T>}
        </ScrollView>
      </KeyboardAvoidingView>
      <ConfirmSheet visible={asking} title="Discard changes?" confirm="Discard" danger={false}
        onConfirm={() => { setAsking(false); leave(); }} onCancel={() => setAsking(false)} />
    </MainScreen>
  );
}

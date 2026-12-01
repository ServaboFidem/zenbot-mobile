// The spoken briefing's editor: on or off, its lines (days and a time each; a day has one time), which speakers (every
// one, or those picked) and the volume, held to the Sonos limit while it is on. ✕ asks before dropping changes; Delete
// asks first. The computer checks every save again and its sentence is shown as it comes.
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router, usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { Chip } from '@/components/AllEvents';
import { MainScreen } from '@/components/overlays';
import { ConfirmSheet } from '@/components/Sheet';
import { OFFLINE, Stepper, SwitchRow, sentenceOf } from '@/components/settings';
import { BackHeader, Button, IconButton, LinkButton, T } from '@/components/ui';
import {
  DAY_NAMES, KIND, MAX_SLOTS, VOLUME_MAX, addLine, clock12, defaultForm, pickDay, readBriefingStatus, sameForm, speakerChoices, stepVolume,
  toForm, validate, type BriefingForm, type BriefingStatus,
} from '@/lib/briefings';
import { SignedOut } from '@/lib/http';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

const is24Hour = (): boolean => !Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;

export default function BriefingEdit() {
  const { load } = useApp();
  const [status, setStatus] = useState<BriefingStatus | null>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let stop = false;
    load(c => c.request<unknown>('GET', '/briefings'))
      .then(b => { if (!stop) setStatus(readBriefingStatus(b)); })
      .catch(e => { if (!stop && !(e instanceof SignedOut)) setProblem(sentenceOf(e, 'The briefing could not be loaded.')); });
    return () => { stop = true; };
  }, [load]);

  if (!status) {
    return (
      <MainScreen>
        <BackHeader />
        <T muted style={{ padding: 16 }}>{problem || 'Loading…'}</T>
      </MainScreen>
    );
  }
  return <Editor status={status} />;
}

function Editor({ status }: { status: BriefingStatus }) {
  const t = useTheme();
  const { load, connection, showToast } = useApp();
  const saved = status.briefings.find(b => b.kind === KIND);
  const [start] = useState<BriefingForm>(() => (saved ? toForm(saved) : defaultForm(status.ceiling)));
  const [form, setForm] = useState<BriefingForm>(start);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState<'discard' | 'delete' | null>(null);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const inFlight = useRef(false);
  const online = connection === 'online';
  const changed = !sameForm(start, form);
  const top = form.enabled ? Math.max(1, Math.min(status.ceiling, VOLUME_MAX)) : VOLUME_MAX;
  const set = (patch: Partial<BriefingForm>) => setForm(f => ({ ...f, ...patch }));
  const leave = () => setLeaving(true);

  usePreventRemove(changed && !leaving, () => setAsking('discard'));
  useEffect(() => { if (leaving) router.back(); }, [leaving]);

  const pickTime = (i: number) => {
    const [h, m] = (form.slots[i].time || '06:45').split(':').map(Number);
    DateTimePickerAndroid.open({
      value: new Date(2000, 0, 1, h, m), mode: 'time', is24Hour: is24Hour(),
      onChange: (e, d) => {
        if (e.type !== 'set' || !d) return;
        const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        setForm(f => ({ ...f, slots: f.slots.map((s, j) => (j === i ? { ...s, time } : s)) }));
      },
    });
  };

  const onSave = async () => {
    if (inFlight.current) return;
    const p = validate(form, status.ceiling);
    if (p) { setError(p); return; }
    if (!online) { setError(OFFLINE); return; }
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      await load(c => c.request('PUT', `/briefings/${KIND}`, form));
      showToast('Briefing saved.');
      leave();
    } catch (e) {
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'That did not save. Try again.'));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const onDelete = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      await load(c => c.request('DELETE', `/briefings/${KIND}`));
      setAsking(null);
      showToast('Briefing deleted.');
      leave();
    } catch (e) {
      setAsking(null);
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'That did not delete. Try again.'));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const label = (s: string) => <T style={{ fontSize: 14, fontWeight: '600' }}>{s}</T>;
  const extra = addLine(form.slots);
  const choices = speakerChoices(status.rooms, form.speakers);

  return (
    <MainScreen>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 4, paddingRight: 16, minHeight: 52, backgroundColor: t.canvas }}>
        <IconButton name="dismiss" label="Close" onPress={() => (changed ? setAsking('discard') : leave())} />
        <Text style={{ flex: 1, fontSize: 17, fontWeight: '600', color: t.ink }} numberOfLines={1}>{saved ? 'Morning briefing' : 'New briefing'}</Text>
        <Button label="Save" height={40} busy={saving && asking !== 'delete'} onPress={() => void onSave()} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 32 }}>
        <SwitchRow label="On" value={form.enabled} onChange={v => set({ enabled: v, volume: v ? Math.min(form.volume, Math.max(1, status.ceiling)) : form.volume })} />

        <View style={{ gap: 12 }}>
          {label('When')}
          {form.slots.map((s, i) => (
            <View key={i} style={{ gap: 8, paddingBottom: 8, borderBottomWidth: i < form.slots.length - 1 ? 1 : 0, borderBottomColor: t.line }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {DAY_NAMES.map((d, di) => {
                  const on = s.days.includes(di);
                  return (
                    <Pressable key={d} accessibilityRole="button" accessibilityLabel={`${d}, line ${i + 1}`} accessibilityState={{ selected: on }}
                      onPress={() => set({ slots: pickDay(form.slots, i, di) })}
                      style={{ flex: 1, height: 44, borderRadius: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
                        borderColor: on ? t.brandFill : t.border, backgroundColor: on ? t.brandFill : t.surface }}>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: on ? t.onFill : t.ink }}>{d.slice(0, 2)}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Time, line ${i + 1}, ${clock12(s.time)}`} onPress={() => pickTime(i)}
                  style={{ flex: 1, height: 48, borderRadius: 6, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, paddingHorizontal: 12, justifyContent: 'center' }}>
                  <Text style={{ color: t.ink, fontSize: 17, fontWeight: '600' }}>{clock12(s.time)}</Text>
                </Pressable>
                {form.slots.length > 1 && <IconButton name="delete" label={`Remove line ${i + 1}`} color={t.muted}
                  onPress={() => set({ slots: form.slots.filter((_, j) => j !== i) })} />}
              </View>
            </View>
          ))}
          {extra && form.slots.length < MAX_SLOTS && <LinkButton label="Add another time" onPress={() => set({ slots: extra })} />}
          <T muted style={{ fontSize: 13 }}>Each day has one time. Times are your computer's clock.</T>
        </View>

        <View style={{ gap: 8 }}>
          {label('Speakers')}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip label="Every speaker" on={form.speakers === null} onPress={() => set({ speakers: null })} />
            {choices.map(c => {
              const on = !!form.speakers?.includes(c.name);
              return (
                <Chip key={c.name} label={c.missing ? `${c.name} (not answering)` : c.name} on={on}
                  onPress={() => {
                    const cur = form.speakers ?? [];
                    const next = on ? cur.filter(n => n !== c.name) : [...cur, c.name];
                    set({ speakers: next.length ? next : null });
                  }} />
              );
            })}
          </View>
          {!status.rooms.length && <T muted style={{ fontSize: 13 }}>No Sonos speaker answers right now.</T>}
        </View>

        <View style={{ gap: 4 }}>
          <Stepper label="Volume" value={form.volume} down={stepVolume(form.volume, -5, top)} up={stepVolume(form.volume, 5, top)} onStep={v => set({ volume: v })} />
          <T muted style={{ fontSize: 13 }}>{form.enabled ? `Up to ${top}, the Sonos limit set on your computer.` : 'It plays at no more than the Sonos limit.'}</T>
        </View>

        {!!error && <View accessibilityLiveRegion="assertive"><T style={{ color: t.dangerText }}>{error}</T></View>}
        {!online && !error && <T muted>{OFFLINE}</T>}
        {saved && <Button label="Delete briefing" kind="dangerOutline" disabled={!online || saving} onPress={() => setAsking('delete')} />}
      </ScrollView>
      <ConfirmSheet visible={asking === 'discard'} title="Discard changes?" confirm="Discard" danger={false}
        onConfirm={() => { setAsking(null); leave(); }} onCancel={() => setAsking(null)} />
      <ConfirmSheet visible={asking === 'delete'} title="Delete the morning briefing?" body="It stops playing. You can set it up again later."
        confirm="Delete" busy={saving} onConfirm={() => void onDelete()} onCancel={() => { if (!saving) setAsking(null); }} />
    </MainScreen>
  );
}

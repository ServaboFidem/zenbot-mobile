// New or edit routine: ✕ to close (asks when the form changed), Save in the header. Name, bot, skill (only skills
// attached to that bot), and the schedule: weekly on chosen days, daily, or every N hours, with a sentence that says it.
// A routine another part of ZenBot manages (`managed_by`) keeps its bot and skill. Delete asks first. Every save goes to
// the computer, which checks it again; its refusal is shown as it comes.
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';

import { Chip } from '@/components/AllEvents';
import { MainScreen } from '@/components/overlays';
import { ConfirmSheet } from '@/components/Sheet';
import { BackHeader, Button, IconButton, T } from '@/components/ui';
import { clockText } from '@/lib/discover';
import { HttpError, SignedOut, Unreachable } from '@/lib/http';
import {
  DAYS, MAX_HOURS, MIN_HOURS, botSkills, formChanged, formProblem, formToBody, newForm, readRoutines, routineToForm, scheduleSentence,
  stepHours, toggleDay, type Kind, type Routine, type RoutineForm,
} from '@/lib/routines';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useChat, type Bot } from '@/state/chat';

const OFFLINE = "Your computer can't be reached. Try again when it's back.";
const KINDS: { kind: Kind; label: string }[] = [{ kind: 'weekly', label: 'Weekly' }, { kind: 'daily', label: 'Daily' }, { kind: 'interval', label: 'Every N hours' }];
const is24Hour = (): boolean => !Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;
/** Bots a routine can run on: the computer refuses the narrator, SkillTuner and PromptTuner, which take no task. */
const schedulable = (b: Bot) => !b.narrates && !b.tunes_skills && !b.tunes_prompts;

const sentenceOf = (e: unknown, fallback: string): string =>
  e instanceof Unreachable ? OFFLINE : e instanceof HttpError && e.detail ? e.detail : fallback;

export default function RoutineEdit() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { load } = useApp();
  const { bots, loadBots } = useChat();
  const [routine, setRoutine] = useState<Routine | null | undefined>(id ? undefined : null);
  const [catalog, setCatalog] = useState<unknown>(undefined);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let stop = false;
    loadBots().catch(e => { if (!stop && !(e instanceof SignedOut)) setProblem(sentenceOf(e, 'The bots could not be loaded.')); }); // fresh: each bot's skills
    load(c => c.request<unknown>('GET', '/skills'))
      .then(s => { if (!stop) setCatalog(s); })
      .catch(e => { if (!stop && !(e instanceof SignedOut)) setProblem(sentenceOf(e, 'The skills could not be loaded.')); });
    if (id) {
      load(c => c.request<unknown>('GET', '/routines'))
        .then(list => { if (!stop) setRoutine(readRoutines(list).find(r => r.id === id) ?? null); })
        .catch(e => { if (!stop && !(e instanceof SignedOut)) setProblem(sentenceOf(e, 'This routine could not be loaded.')); });
    }
    return () => { stop = true; };
  }, [id, load, loadBots]);

  if (problem || routine === undefined || catalog === undefined || !bots.length) {
    return (
      <MainScreen>
        <BackHeader />
        <T muted style={{ padding: 16 }}>{problem || 'Loading…'}</T>
      </MainScreen>
    );
  }
  if (id && !routine) {
    return (
      <MainScreen>
        <BackHeader />
        <T muted style={{ padding: 16 }}>This routine is no longer there.</T>
      </MainScreen>
    );
  }
  return <Editor routine={routine} bots={bots.filter(schedulable)} catalog={catalog} />;
}

function Editor({ routine, bots, catalog }: { routine: Routine | null; bots: Bot[]; catalog: unknown }) {
  const t = useTheme();
  const { load, connection, showToast } = useApp();
  const [start] = useState<RoutineForm>(() => {
    if (routine) return routineToForm(routine);
    const first = bots.find(b => botSkills(b, catalog).length) ?? bots[0];
    return newForm(first?.id ?? '', botSkills(first, catalog)[0]?.slug ?? '');
  });
  const [form, setForm] = useState<RoutineForm>(start);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState<'discard' | 'delete' | null>(null);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const inFlight = useRef(false);

  const managed = !!form.managed_by;
  const offered = botSkills(bots.find(b => b.id === form.bot), catalog);
  const online = connection === 'online';
  const changed = formChanged(start, form);
  const set = (patch: Partial<RoutineForm>) => setForm(f => ({ ...f, ...patch }));
  const setSchedule = (patch: Partial<RoutineForm['schedule']>) => setForm(f => ({ ...f, schedule: { ...f.schedule, ...patch } }));
  const leave = () => setLeaving(true);
  const close = () => (changed ? setAsking('discard') : leave());

  usePreventRemove(changed && !leaving, () => setAsking('discard'));
  useEffect(() => { if (leaving) router.back(); }, [leaving]);

  const chooseBot = (b: Bot) => set({ bot: b.id, skill: botSkills(b, catalog)[0]?.slug ?? '' });

  const pickTime = () => {
    const [h, m] = (form.schedule.time || '09:00').split(':').map(Number);
    DateTimePickerAndroid.open({
      value: new Date(2000, 0, 1, h, m), mode: 'time', is24Hour: is24Hour(),
      onChange: (e, d) => {
        if (e.type === 'set' && d) setSchedule({ time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });
      },
    });
  };

  const onSave = async () => {
    if (inFlight.current) return;
    const p = formProblem(form, offered.map(s => s.slug));
    if (p) { setError(p); return; }
    if (!online) { setError(OFFLINE); return; }
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      const body = formToBody(form);
      await load(c => (routine
        ? c.request('PUT', `/routines/${encodeURIComponent(routine.id)}`, body)
        : c.request('POST', '/routines', body)));
      showToast(`${body.name} saved.`);
      leave();
    } catch (e) {
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'That did not save. Try again.'));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const onDelete = async () => {
    if (!routine || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      await load(c => c.request('DELETE', `/routines/${encodeURIComponent(routine.id)}`));
      setAsking(null);
      showToast(`${routine.name} deleted.`);
      leave();
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) { setAsking(null); leave(); return; } // already gone
      if (!(e instanceof SignedOut)) { setAsking(null); setError(sentenceOf(e, 'That did not delete. Try again.')); }
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const input = { borderRadius: 6, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, color: t.ink, fontSize: 16, paddingHorizontal: 12 } as const;
  const label = (s: string) => <T style={{ fontSize: 14, fontWeight: '600' }}>{s}</T>;
  const s = form.schedule;

  return (
    <MainScreen>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 4, paddingRight: 16, minHeight: 52, backgroundColor: t.canvas }}>
        <IconButton name="dismiss" label="Close" onPress={close} />
        <Text style={{ flex: 1, fontSize: 17, fontWeight: '600', color: t.ink }} numberOfLines={1}>{routine ? 'Edit routine' : 'New routine'}</Text>
        <Button label="Save" height={40} busy={saving && asking !== 'delete'} disabled={!form.name.trim()} onPress={() => void onSave()} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 32 }}>
          <View style={{ gap: 6 }}>
            {label('Name')}
            <TextInput value={form.name} onChangeText={v => set({ name: v })} maxLength={64} accessibilityLabel="Name"
              autoFocus={!routine} style={{ ...input, height: 48 }} />
          </View>

          {managed ? (
            <T muted>{`Managed by ${form.managed_by}: its bot and skill are fixed. Delete it to turn it off for good.`}</T>
          ) : (
            <>
              <View style={{ gap: 8 }}>
                {label('Bot')}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
                  {bots.map(b => <Chip key={b.id} label={b.name} on={form.bot === b.id} onPress={() => chooseBot(b)} />)}
                </ScrollView>
              </View>
              <View style={{ gap: 8 }}>
                {label('Skill')}
                {offered.length ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {offered.map(k => <Chip key={k.slug} label={k.name} on={form.skill === k.slug} onPress={() => set({ skill: k.slug })} />)}
                  </View>
                ) : (
                  <T muted>This bot has no skills attached. Attach one on your computer first.</T>
                )}
                {offered.length > 0 && <T muted style={{ fontSize: 13 }}>Only skills attached to this bot can run on a schedule.</T>}
              </View>
            </>
          )}

          <View style={{ gap: 12 }}>
            {label('Schedule')}
            <View style={{ flexDirection: 'row', padding: 3, borderRadius: 8, backgroundColor: t.surfaceSubtle, borderWidth: 1, borderColor: t.line }}>
              {KINDS.map(k => {
                const on = s.kind === k.kind;
                return (
                  <Pressable key={k.kind} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setSchedule({ kind: k.kind })}
                    style={{ flex: 1, height: 40, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? t.surface : 'transparent',
                      elevation: on ? 2 : 0 }}>
                    <Text style={{ fontSize: 14, fontWeight: on ? '600' : '400', color: on ? t.ink : t.muted }}>{k.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {s.kind === 'weekly' && (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {DAYS.map((d, i) => {
                  const on = s.days.includes(i);
                  return (
                    <Pressable key={d} accessibilityRole="button" accessibilityLabel={d} accessibilityState={{ selected: on }}
                      onPress={() => setSchedule({ days: toggleDay(s.days, i) })}
                      style={{ flex: 1, height: 44, borderRadius: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
                        borderColor: on ? t.brandFill : t.border, backgroundColor: on ? t.brandFill : t.surface }}>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: on ? t.onFill : t.ink }}>{d.slice(0, 2)}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {s.kind !== 'interval' ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`Time, ${clockText(s.time)}`} onPress={pickTime}
                style={{ ...input, height: 48, justifyContent: 'center' }}>
                <Text style={{ color: t.ink, fontSize: 17, fontWeight: '600' }}>{clockText(s.time) || s.time}</Text>
              </Pressable>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <T style={{ fontSize: 16 }}>Every</T>
                <IconButton name="subtract" label="Fewer hours" onPress={() => setSchedule({ hours: stepHours(s.hours, -1) })} />
                <T style={{ fontSize: 20, fontWeight: '600', minWidth: 36, textAlign: 'center' }}>{String(s.hours)}</T>
                <IconButton name="add" label="More hours" onPress={() => setSchedule({ hours: stepHours(s.hours, 1) })} />
                <T style={{ fontSize: 16 }}>{s.hours === 1 ? 'hour' : 'hours'}</T>
              </View>
            )}
            {s.kind === 'interval' && <T muted style={{ fontSize: 13 }}>{`${MIN_HOURS} to ${MAX_HOURS} hours.`}</T>}
            <T style={{ color: t.brandText, fontWeight: '600' }}>{scheduleSentence(s)}</T>
            <T muted style={{ fontSize: 13 }}>Times are your computer's clock.</T>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
            <T style={{ fontSize: 16 }}>Enabled</T>
            <Switch value={form.enabled} onValueChange={v => set({ enabled: v })} accessibilityLabel="Enabled"
              trackColor={{ true: t.brandFill, false: t.border }} thumbColor="#fff" />
          </View>

          {!!error && <View accessibilityLiveRegion="assertive"><T style={{ color: t.dangerText }}>{error}</T></View>}
          {!online && !error && <T muted>{OFFLINE}</T>}

          {routine && <Button label="Delete routine" kind="dangerOutline" disabled={!online || saving} onPress={() => setAsking('delete')} />}
        </ScrollView>
      </KeyboardAvoidingView>
      <ConfirmSheet visible={asking === 'discard'} title="Discard changes?" confirm="Discard" danger={false}
        onConfirm={() => { setAsking(null); leave(); }} onCancel={() => setAsking(null)} />
      <ConfirmSheet visible={asking === 'delete'} title={`Delete ${routine?.name ?? 'this routine'}?`}
        body={managed ? 'It stops running. The part of ZenBot that made it may make it again.' : 'It stops running. This cannot be undone.'}
        confirm="Delete" busy={saving} onConfirm={() => void onDelete()} onCancel={() => { if (!saving) setAsking(null); }} />
    </MainScreen>
  );
}

// Routines: what the computer's scheduler runs. Each card has its schedule, bot and skill, next and last run, the
// Enabled switch and Run now. Read from the computer while the screen is open: every 15 s, every 4 s while a run is
// going. Every change needs the computer; nothing is held on the phone.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, Switch, Text, View } from 'react-native';

import { botName } from '@/components/names';
import { MainScreen } from '@/components/overlays';
import { BackHeader, Button, Card, T } from '@/components/ui';
import { HttpError, SignedOut, Unreachable } from '@/lib/http';
import { formToBody, isRunning, lastLine, nextLine, readRoutines, routineToForm, scheduleSentence, type Routine } from '@/lib/routines';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useChat } from '@/state/chat';

const OFFLINE = "Your computer can't be reached. Try again when it's back.";
const EVERY_MS = 15_000;
const RUNNING_EVERY_MS = 4_000;

const sentenceOf = (e: unknown, fallback: string): string =>
  e instanceof Unreachable ? OFFLINE : e instanceof HttpError && e.detail ? e.detail : fallback;

export default function Routines() {
  const t = useTheme();
  const { load, connection, showToast } = useApp();
  const { bots, loadBots } = useChat();
  const [routines, setRoutines] = useState<Routine[] | null>(null);
  const [skillNames, setSkillNames] = useState<Record<string, string>>({});
  const [readOnly, setReadOnly] = useState('');
  const [problem, setProblem] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const [focused, setFocused] = useState(false);
  const seq = useRef(0);
  const online = connection === 'online';

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [list, store, skills] = await Promise.all([
        load(c => c.request<unknown>('GET', '/routines')),
        load(c => c.request<{ read_only?: boolean; errors?: string[] }>('GET', '/routines/store')).catch(() => null),
        load(c => c.request<unknown>('GET', '/skills')).catch(() => null),
      ]);
      if (mine !== seq.current) return; // a newer read or a change answered first
      setRoutines(readRoutines(list));
      setReadOnly(store?.read_only ? `Routines can't be changed right now. ${(store.errors ?? []).join(' ')}`.trim() : '');
      if (Array.isArray(skills)) {
        const names: Record<string, string> = {};
        for (const s of skills) if (s && s.kind === 'skill' && typeof s.ref === 'string') names[s.ref] = typeof s.name === 'string' ? s.name : s.ref;
        setSkillNames(names);
      }
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      setProblem(sentenceOf(e, 'Your routines could not be loaded.'));
    }
  }, [load]);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    void refresh();
    if (!bots.length) loadBots().catch(() => {});
    return () => setFocused(false);
  }, [refresh, bots.length, loadBots]));

  const running = !!routines?.some(isRunning);
  useEffect(() => {
    if (!focused) return;
    const timer = setInterval(() => { void refresh(); }, running ? RUNNING_EVERY_MS : EVERY_MS);
    return () => clearInterval(timer);
  }, [focused, running, refresh]);

  const replace = (r: Routine) => setRoutines(list => list?.map(x => (x.id === r.id ? r : x)) ?? null);

  const toggle = async (r: Routine, enabled: boolean) => {
    if (busy) return;
    setBusy(r.id);
    setErrors(e => ({ ...e, [r.id]: '' }));
    seq.current++;
    try {
      const saved = await load(c => c.request<unknown>('PUT', `/routines/${encodeURIComponent(r.id)}`, formToBody({ ...routineToForm(r), enabled })));
      const [one] = readRoutines([saved]);
      if (one) replace(one);
    } catch (e) {
      if (!(e instanceof SignedOut)) setErrors(x => ({ ...x, [r.id]: sentenceOf(e, 'That did not save. Try again.') }));
    }
    setBusy(null);
  };

  const run = async (r: Routine) => {
    if (busy) return;
    setBusy(r.id);
    setErrors(e => ({ ...e, [r.id]: '' }));
    seq.current++;
    try {
      const out = await load(c => c.request<{ routine?: unknown }>('POST', `/routines/${encodeURIComponent(r.id)}/run`, {}));
      const [one] = readRoutines([out?.routine]);
      if (one) replace(one);
      showToast(`${r.name} started.`);
    } catch (e) {
      if (!(e instanceof SignedOut)) setErrors(x => ({ ...x, [r.id]: sentenceOf(e, 'It did not start. Try again.') }));
    }
    setBusy(null);
  };

  const canChange = online && !readOnly;

  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingTop: 0, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <T style={{ fontSize: 28, fontWeight: '600' }}>Routines</T>
            <T muted>Pair a bot with a skill. Set a schedule. Keep the work moving.</T>
          </View>
          <Button label="New" icon="add" height={40} disabled={!canChange} onPress={() => router.push('/routines/edit')} />
        </View>

        {!!readOnly && <T style={{ color: t.dangerText }}>{readOnly}</T>}
        {!!problem && <T muted>{problem}</T>}
        {!online && !!routines && <T muted>Your computer can't be reached. Showing what loaded last.</T>}

        {!routines ? (!problem && <T muted>Loading…</T>)
          : !routines.length ? <T muted>No routines yet. New makes one: a bot runs one of its skills on a schedule.</T>
          : routines.map(r => {
            const going = isRunning(r);
            return (
              <Card key={r.id} onPress={canChange ? () => router.push({ pathname: '/routines/edit', params: { id: r.id } }) : undefined}
                accessibilityLabel={`${r.name}. ${scheduleSentence(r.schedule)}. Edit`} style={{ padding: 16, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <T style={{ fontSize: 16, fontWeight: '600' }}>{r.name}</T>
                  {!!r.managed_by && (
                    <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: t.brandTint }}>
                      <Text style={{ fontSize: 12, fontWeight: '600', color: t.brandText }}>Managed by {r.managed_by}</Text>
                    </View>
                  )}
                </View>
                <T>{scheduleSentence(r.schedule)}</T>
                <T muted style={{ fontSize: 13 }}>{`${botName(bots, r.bot)} · ${skillNames[r.skill] || r.skill}`}</T>
                <T muted style={{ fontSize: 13 }}>{nextLine(r)}</T>
                <T muted style={{ fontSize: 13 }}>{lastLine(r)}</T>
                {!!r.error && <T style={{ color: t.dangerText, fontSize: 13 }}>{`This schedule is not valid (${r.error}). Edit it to fix it, or delete the routine.`}</T>}
                {!!errors[r.id] && <T style={{ color: t.dangerText, fontSize: 13 }}>{errors[r.id]}</T>}
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Switch value={r.enabled} disabled={!canChange || busy === r.id} onValueChange={v => void toggle(r, v)}
                      accessibilityLabel={`${r.name} enabled`} trackColor={{ true: t.brandFill, false: t.border }} thumbColor="#fff" />
                    <T muted style={{ fontSize: 13 }}>{r.enabled ? 'Enabled' : 'Paused'}</T>
                  </View>
                  {going ? (
                    <Text style={{ fontSize: 15, fontWeight: '600', color: t.brandText }}>Running…</Text>
                  ) : (
                    <Button label="Run now" icon="play" kind="outline" height={40} busy={busy === r.id} disabled={!online} onPress={() => void run(r)} />
                  )}
                </View>
              </Card>
            );
          })}
        {!!routines?.length && <T muted style={{ fontSize: 13 }}>Times are your computer's clock.</T>}
      </ScrollView>
    </MainScreen>
  );
}

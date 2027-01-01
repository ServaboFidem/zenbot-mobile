// Settings › Memory › Dreaming: the switch, how long the computer must be idle, where it stands, Dream now, and the
// facts it learned, each with Forget. The dreaming model is chosen on the computer. Read every 5 s while open, and the
// facts again when a dream ends or the count moves. Fact text is plain text. Then the Obsidian knowledgebase.
import { useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { ObsidianSection } from '@/components/ObsidianSection';
import { MainScreen } from '@/components/overlays';
import { ConfirmSheet } from '@/components/Sheet';
import { OFFLINE, Section, Stepper, SwitchRow, sentenceOf } from '@/components/settings';
import { BackHeader, Button, LinkButton, T } from '@/components/ui';
import {
  NO_MODEL, NO_REPORT, PRIVACY, canEnable, canRunNow, errorLine, needsDesktopNote, readDreamFacts, readDreamStatus, statusLine, stepMinutes, whenText,
  type DreamFact, type DreamStatus,
} from '@/lib/dream';
import { HttpError, SignedOut } from '@/lib/http';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

const EVERY_MS = 5_000;

export default function Memory() {
  const t = useTheme();
  const { load, connection, showToast } = useApp();
  const [status, setStatus] = useState<DreamStatus | null>(null);
  const [facts, setFacts] = useState<DreamFact[] | null>(null);
  const [problem, setProblem] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [forgetting, setForgetting] = useState<DreamFact | null>(null);
  const [pulling, setPulling] = useState(false);
  const [focused, setFocused] = useState(false);
  const seq = useRef(0);
  const shape = useRef(''); // dreaming and the learned count when the facts were last read
  const online = connection === 'online';

  const readFacts = useCallback(async () => {
    try {
      setFacts(readDreamFacts(await load(c => c.request<unknown>('GET', '/dream/facts'))));
    } catch (e) {
      if (!(e instanceof SignedOut)) setProblem(sentenceOf(e, 'The learned facts could not be loaded.'));
    }
  }, [load]);

  const refresh = useCallback(async (withFacts = false) => {
    const mine = ++seq.current;
    try {
      const s = readDreamStatus(await load(c => c.request<unknown>('GET', '/dream/status')));
      if (mine !== seq.current) return;
      setStatus(s);
      setProblem('');
      const now = `${s.dreaming}:${s.learned}`;
      if (withFacts || (shape.current && shape.current !== now)) void readFacts();
      shape.current = now;
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      setProblem(sentenceOf(e, 'Dreaming could not be loaded.'));
    }
  }, [load, readFacts]);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    setError('');
    void refresh(true);
    return () => setFocused(false);
  }, [refresh]));

  useEffect(() => {
    if (!focused) return;
    const timer = setInterval(() => { void refresh(); }, EVERY_MS);
    return () => clearInterval(timer);
  }, [focused, refresh]);

  const act = async (key: string, call: () => Promise<unknown>, done?: string) => {
    if (busy) return;
    setBusy(key);
    setError('');
    seq.current++;
    try {
      const out = await call();
      if (out && typeof out === 'object' && 'enabled' in out) setStatus(readDreamStatus(out));
      if (done) showToast(done);
    } catch (e) {
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'That did not work. Try again.'));
    }
    setBusy(null);
    void refresh();
  };

  const save = (enabled: boolean, minutes: number) =>
    act('settings', () => load(c => c.request('PUT', '/dream/settings', { enabled, idle_minutes: minutes })));

  const forget = async (f: DreamFact) => {
    setBusy('forget');
    try {
      await load(c => c.request('DELETE', `/memory/${encodeURIComponent(f.id)}`));
      setFacts(list => list?.filter(x => x.id !== f.id) ?? null);
      showToast('Forgotten.');
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) setFacts(list => list?.filter(x => x.id !== f.id) ?? null);
      else if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'That fact could not be forgotten. Try again.'));
    }
    setBusy(null);
    setForgetting(null);
  };

  const err = errorLine(status);

  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingTop: 0, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(true); setPulling(false); }} />}>
        <T style={{ fontSize: 28, fontWeight: '600' }}>Memory</T>
        {!!problem && <T muted>{problem}</T>}
        {!online && !!status && <T muted>{OFFLINE}</T>}
        {!status ? (!problem && <T muted>Loading…</T>) : (
          <Section title="Dreaming">
            <T muted>While your computer is idle, ZenBot reads what you typed in your chats and writes down a few lasting facts about you.</T>
            <SwitchRow label="Dream while the computer is idle" value={status.enabled} disabled={!online || !!busy || (!status.enabled && !canEnable(status))}
              onChange={v => void save(v, status.idle_minutes)} />
            {!canEnable(status) && <T muted style={{ fontSize: 13 }}>{NO_MODEL}</T>}
            <Stepper label="Minutes idle first" value={status.idle_minutes} down={stepMinutes(status.idle_minutes, -1)} up={stepMinutes(status.idle_minutes, 1)}
              disabled={!online || !!busy} onStep={m => void save(status.enabled, m)} />
            <T>{statusLine(status)}</T>
            {!!err && <T style={{ color: t.dangerText, fontSize: 13 }}>{err}</T>}
            {needsDesktopNote(status) && <T muted style={{ fontSize: 13 }}>{NO_REPORT}</T>}
            {!!error && <T style={{ color: t.dangerText }}>{error}</T>}
            <Button label={status.dreaming ? 'Dreaming…' : 'Dream now'} kind="outline" height={40} busy={busy === 'run'}
              disabled={!canRunNow(status, online) || !!busy}
              onPress={() => void act('run', () => load(c => c.request('POST', '/dream/run', {})), 'Dreaming started.')} />
            <T muted style={{ fontSize: 13 }}>{PRIVACY}</T>
          </Section>
        )}
        <ObsidianSection />
        {!!facts && (
          <Section title="What dreaming learned">
            {!facts.length ? <T muted>Nothing yet.</T> : facts.map((f, i) => (
              <Fragment key={f.id}>
                {i > 0 && <View style={{ height: 1, backgroundColor: t.line }} />}
                <View style={{ gap: 4 }}>
                  <T selectable>{f.text}</T>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <T muted style={{ fontSize: 12, flex: 1 }}>{[whenText(f.at), f.title ? `from “${f.title}”` : ''].filter(Boolean).join(' · ')}</T>
                    {online && <LinkButton label="Forget" color={t.dangerText} size={13} onPress={() => { if (!busy) setForgetting(f); }} />}
                  </View>
                </View>
              </Fragment>
            ))}
            <T muted style={{ fontSize: 13 }}>Every fact ZenBot remembers is under More › Knowledge.</T>
          </Section>
        )}
      </ScrollView>
      <ConfirmSheet visible={!!forgetting} title="Forget this fact?" body={forgetting?.text} confirm="Forget" busy={busy === 'forget'}
        onConfirm={() => { if (forgetting) void forget(forgetting); }} onCancel={() => { if (busy !== 'forget') setForgetting(null); }} />
    </MainScreen>
  );
}

// Settings › Notifications: the spoken morning briefing (switch, schedule, Play now, Edit), the text reminders (what
// goes out, and a test text) and the morning digest (where it stands). Where texts and the digest email go is set only
// in the desktop app, so the phone shows those and changes nothing there. Read every 15 s while open, every 3 s while a
// briefing is being made or played.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { OFFLINE, Section, SwitchRow, sentenceOf } from '@/components/settings';
import { BackHeader, Button, T } from '@/components/ui';
import {
  KIND, SAYS_LINE, canPlay, hostedNote, lastRunLine, readBriefingStatus, readinessLine, scheduleLabel, toggleBody, type BriefingStatus,
} from '@/lib/briefings';
import { SignedOut } from '@/lib/http';
import { canTest, digestLine, readDigest, readTexts, textsDetail, textsLine, type DigestStatus, type TextsStatus } from '@/lib/notices';
import { whenText } from '@/lib/routines';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

const EVERY_MS = 15_000;
const BUSY_EVERY_MS = 3_000;

export default function Notifications() {
  const t = useTheme();
  const { load, connection, showToast } = useApp();
  const [status, setStatus] = useState<BriefingStatus | null>(null);
  const [texts, setTexts] = useState<TextsStatus | null>(null);
  const [digest, setDigest] = useState<DigestStatus | null>(null);
  const [problem, setProblem] = useState('');
  const [error, setError] = useState<{ where: 'briefing' | 'texts'; text: string } | null>(null);
  const [busy, setBusy] = useState<'switch' | 'play' | 'test' | null>(null);
  const [pulling, setPulling] = useState(false);
  const [focused, setFocused] = useState(false);
  const seq = useRef(0);
  const online = connection === 'online';

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [b, tx, dg] = await Promise.all([
        load(c => c.request<unknown>('GET', '/briefings')),
        load(c => c.request<unknown>('GET', '/telnyx/status')).catch(() => null),
        load(c => c.request<unknown>('GET', '/morning/settings')).catch(() => null),
      ]);
      if (mine !== seq.current) return;
      setStatus(readBriefingStatus(b));
      if (tx) setTexts(readTexts(tx));
      if (dg) setDigest(readDigest(dg));
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      setProblem(sentenceOf(e, 'Your notifications could not be loaded.'));
    }
  }, [load]);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    setError(null);
    void refresh();
    return () => setFocused(false);
  }, [refresh]));

  const b = status?.briefings.find(x => x.kind === KIND);
  const going = !!b && b.state !== 'idle';
  useEffect(() => {
    if (!focused) return;
    const timer = setInterval(() => { void refresh(); }, going ? BUSY_EVERY_MS : EVERY_MS);
    return () => clearInterval(timer);
  }, [focused, going, refresh]);

  const act = async (what: 'switch' | 'play' | 'test', call: () => Promise<unknown>, done?: string) => {
    if (busy) return;
    setBusy(what);
    setError(null);
    seq.current++;
    try {
      const out = await call();
      if (what !== 'test') setStatus(readBriefingStatus(out));
      if (done) showToast(done);
    } catch (e) {
      if (!(e instanceof SignedOut)) setError({ where: what === 'test' ? 'texts' : 'briefing', text: sentenceOf(e, 'That did not work. Try again.') });
    }
    setBusy(null);
    if (what === 'test') void refresh();
  };

  const toggle = (on: boolean) => b && status && act('switch', () => load(c => c.request('PUT', `/briefings/${KIND}`, toggleBody(b, on, status.ceiling))));
  const play = () => act('play', () => load(c => c.request('POST', `/briefings/${KIND}/play`, {})), 'The briefing is starting on your speakers.');
  const test = () => act('test', () => load(c => c.request('POST', '/telnyx/test', {})), 'Test text sent.');

  const notReady = status ? readinessLine(status.reason || (status.ceiling < 1 ? 'ceiling_zero' : '')) : '';
  const errorFor = (w: 'briefing' | 'texts') => (error?.where === w ? <T style={{ color: t.dangerText }}>{error.text}</T> : null);
  const hosted = status ? hostedNote(status.hosted) : '';
  const last = b ? lastRunLine(b.last_run, b.last_skip) : '';

  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingTop: 0, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
        <T style={{ fontSize: 28, fontWeight: '600' }}>Notifications</T>
        {!!problem && <T muted>{problem}</T>}
        {!online && !!status && <T muted>{OFFLINE}</T>}
        {!status ? (!problem && <T muted>Loading…</T>) : (
          <Section title="Spoken briefing">
            <T muted>ZenBot speaks to you on your Sonos speakers.</T>
            {!b ? (
              <>
                <T muted>{SAYS_LINE}</T>
                {!!notReady && <T style={{ color: t.dangerText }}>{notReady}</T>}
                <Button label="Set up a briefing" icon="add" disabled={!online} onPress={() => router.push('/settings/briefing')} />
              </>
            ) : (
              <>
                <SwitchRow label="Morning briefing" value={b.enabled} disabled={!online || !!busy} onChange={v => void toggle(v)} />
                <T>{scheduleLabel(b.slots)}</T>
                <T muted style={{ fontSize: 13 }}>{`${b.speakers ? b.speakers.join(', ') : 'Every speaker'} · volume ${Math.min(b.volume, status.ceiling)}`}</T>
                <T muted style={{ fontSize: 13 }}>{b.enabled ? `Next: ${whenText(b.next_run) || 'none'}` : 'Next: off'}</T>
                {!!last && <T muted style={{ fontSize: 13 }}>{`Last: ${last}`}</T>}
                {!!notReady && <T style={{ color: t.dangerText, fontSize: 13 }}>{notReady}</T>}
                {!!hosted && <T muted style={{ fontSize: 13 }}>{hosted}</T>}
                {errorFor('briefing')}
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Button label="Edit" icon="edit" kind="outline" height={40} disabled={!online} onPress={() => router.push('/settings/briefing')} />
                  {going ? <T style={{ color: t.brandText, fontWeight: '600', alignSelf: 'center' }}>{b.state === 'building' ? 'Getting it ready…' : 'Playing…'}</T>
                    : <Button label="Play now" icon="play" kind="outline" height={40} busy={busy === 'play'} disabled={!online || !canPlay(b)} onPress={() => void play()} />}
                </View>
                <T muted style={{ fontSize: 13 }}>Times are your computer's clock.</T>
              </>
            )}
          </Section>
        )}
        {!!texts && (
          <Section title="Text reminders">
            <T>{textsLine(texts)}</T>
            {!!textsDetail(texts) && <T muted style={{ fontSize: 13 }}>{textsDetail(texts)}</T>}
            {errorFor('texts')}
            {canTest(texts) && <Button label="Send a test text" kind="outline" height={40} busy={busy === 'test'} disabled={!online || !!busy} onPress={() => void test()} />}
            <T muted style={{ fontSize: 13 }}>Where texts go and when are set in the desktop app on your computer.</T>
          </Section>
        )}
        {!!digest && (
          <Section title="Morning digest">
            <T>{digestLine(digest)}</T>
            <T muted style={{ fontSize: 13 }}>The email's address and time are set in the desktop app on your computer.</T>
          </Section>
        )}
      </ScrollView>
    </MainScreen>
  );
}

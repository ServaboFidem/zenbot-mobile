// Settings › Calendar: whether Google is connected and as whom, the last sync with Sync now, and which Google
// calendars are brought in. Connecting, the Google app and sending to Google are set up on the computer. A change here
// reloads the Events tab's calendar too.
import { useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { OFFLINE, Section, SwitchRow, sentenceOf } from '@/components/settings';
import { BackHeader, Button, T } from '@/components/ui';
import { syncLine, type CalStatus } from '@/lib/calendar';
import { CONNECT_NOTE, LOCKED_NOTE, canUnselect, connectionLine, readGoogleCalendars, type CalendarRow } from '@/lib/calendarPanel';
import { SignedOut } from '@/lib/http';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useCalendar } from '@/state/calendar';

type Status = CalStatus & { google: CalStatus['google'] & { account?: string } };

export default function CalendarSettings() {
  const t = useTheme();
  const { load, connection } = useApp();
  const calendar = useCalendar();
  const [status, setStatus] = useState<Status | null>(null);
  const [rows, setRows] = useState<CalendarRow[] | null>(null);
  const [problem, setProblem] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const seq = useRef(0);
  const online = connection === 'online';

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [s, cals] = await Promise.all([
        load(c => c.request<Status>('GET', '/calendar/status')),
        load(c => c.request<unknown>('GET', '/calendar/calendars')),
      ]);
      if (mine !== seq.current) return;
      setStatus(s);
      setRows(readGoogleCalendars(cals));
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      setProblem(sentenceOf(e, 'The calendar settings could not be loaded.'));
    }
  }, [load]);

  useFocusEffect(useCallback(() => {
    setError('');
    void refresh();
  }, [refresh]));

  const bringIn = async (c: CalendarRow, selected: boolean) => {
    if (busy) return;
    setBusy(c.id);
    setError('');
    seq.current++;
    try {
      await load(x => x.request('PUT', `/calendar/calendars/${encodeURIComponent(c.id)}`, { selected }));
      setRows(list => list?.map(r => (r.id === c.id ? { ...r, selected } : r)) ?? null);
      void calendar.refresh();
    } catch (e) {
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'That calendar could not be changed. Try again.'));
    }
    setBusy(null);
    void refresh();
  };

  const syncNow = async () => {
    if (busy) return;
    setBusy('sync');
    setError('');
    await calendar.sync();
    setBusy(null);
    await refresh();
  };

  const state = status?.google.state ?? '';
  const connected = state === 'connected';
  const synced = syncLine(status);

  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingTop: 0, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
        <T style={{ fontSize: 28, fontWeight: '600' }}>Calendar</T>
        {!!problem && <T muted>{problem}</T>}
        {!online && !!status && <T muted>{OFFLINE}</T>}
        {!status ? (!problem && <T muted>Loading…</T>) : (
          <Section title="Google Calendar">
            <T>{connectionLine(state, status.google.account ?? '')}</T>
            {!!synced && <T muted>{synced}</T>}
            {connected && (
              <Button label={busy === 'sync' || status.sync.running ? 'Syncing…' : 'Sync now'} kind="outline" height={40} icon="arrow_sync"
                busy={busy === 'sync'} disabled={!online || !!busy || status.sync.running} onPress={() => void syncNow()} />
            )}
            {!!error && <T style={{ color: t.dangerText }}>{error}</T>}
            <T muted style={{ fontSize: 13 }}>{CONNECT_NOTE}</T>
          </Section>
        )}
        {connected && !!rows && (
          <Section title="Calendars to bring in">
            <T muted>Events from the calendars you turn on show in ZenBot, on the phone and the computer.</T>
            {!rows.length ? <T muted>Google listed no calendars.</T> : rows.map((c, i) => (
              <Fragment key={c.id}>
                {i > 0 && <View style={{ height: 1, backgroundColor: t.line }} />}
                <SwitchRow label={c.name} value={c.selected} note={c.selected && c.locked ? LOCKED_NOTE : undefined}
                  disabled={!online || !!busy || !canUnselect(c)} onChange={v => void bringIn(c, v)} />
              </Fragment>
            ))}
          </Section>
        )}
      </ScrollView>
    </MainScreen>
  );
}

// UniFi › Alerts: the newest 50 doorbell rings and where each was announced. Dismiss marks one read, here and on the
// computer. Read when this opens and whenever the count of unread rings moves.
import { useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { sentenceOf } from '@/components/settings';
import { Card, Dot, LinkButton, T } from '@/components/ui';
import { SignedOut } from '@/lib/http';
import { stampText } from '@/lib/ledger';
import { useTheme } from '@/lib/theme';
import { ALERTS_PATH, channelLabel, readAlerts, type Alert } from '@/lib/unifi';
import { useApp } from '@/state/app';
import { useUnifi } from '@/state/unifi';

export function UnifiAlerts() {
  const t = useTheme();
  const { load, connection, showToast } = useApp();
  const { unread, rangAt, markRead, markAllRead } = useUnifi();
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [problem, setProblem] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pulling, setPulling] = useState(false);
  const seq = useRef(0);
  const online = connection === 'online';

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const got = readAlerts(await load(c => c.request<unknown>('GET', ALERTS_PATH)));
      if (mine !== seq.current) return;
      setAlerts(got.alerts);
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      setProblem(sentenceOf(e, 'The alerts could not be loaded.'));
    }
  }, [load]);

  // `unread` and `rangAt` are not used in it: a change of either means the list on screen is old
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh, unread, rangAt]));

  const act = async (mark: () => Promise<void>, done?: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await mark();
      if (done) showToast(done);
    } catch (e) {
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'That did not work. Try again.'));
    }
    setBusy(false);
    void refresh();
  };

  return (
    <ScrollView contentContainerStyle={{ gap: 12, padding: 16, paddingBottom: 24 }}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
      {!!problem && <T muted>{problem}</T>}
      {!!error && <T style={{ color: t.dangerText }}>{error}</T>}
      {unread > 0 && online && (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <T muted style={{ flex: 1, fontSize: 13 }}>{`${unread} unread`}</T>
          <LinkButton label="Mark all read" onPress={() => void act(markAllRead, 'All UniFi alerts marked read')} />
        </View>
      )}
      {!alerts ? (!problem && <T muted>Loading…</T>) : !alerts.length ? <T muted>No doorbell rings or UniFi alerts recorded yet.</T> : (
        <Card>
          {alerts.map((a, i) => (
            <Fragment key={a.id}>
              {i > 0 && <View style={{ height: 1, backgroundColor: t.line }} />}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {!a.read && <Dot color={t.warningText} />}
                    <T style={{ flex: 1, fontWeight: a.read ? '400' : '600' }}>{a.summary}</T>
                  </View>
                  <T muted style={{ fontSize: 13 }}>{[a.read ? '' : 'New', stampText(a.occurred_at)].filter(Boolean).join(' · ')}</T>
                  {a.channels.length > 0 && <T muted style={{ fontSize: 13 }}>{a.channels.map(channelLabel).join(' · ')}</T>}
                </View>
                {!a.read && online && <LinkButton label="Dismiss" onPress={() => void act(() => markRead(a.id))} />}
              </View>
            </Fragment>
          ))}
        </Card>
      )}
    </ScrollView>
  );
}

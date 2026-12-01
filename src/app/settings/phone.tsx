// Settings › Phone: whether the computer serves ZenBot to the tailnet (shown, never switched here), the paired phones
// with Revoke on every other one, Sign out of this phone, and Sign out all phones. Every sign-out happens on the
// computer first: while it can't be reached, nothing is forgotten on the phone, so no credential is left working there
// that the phone no longer knows about.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { ConfirmSheet } from '@/components/Sheet';
import { BackHeader, Button, Card, Dot, LinkButton, SectionLabel, T } from '@/components/ui';
import { HttpError, SignedOut, Unreachable } from '@/lib/http';
import {
  FOOTNOTE, REACH_NOTE, expiresLine, reachLine, readPhones, readReach, seenLine, type Phone, type Phones, type Reach,
} from '@/lib/phones';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

const OFFLINE = "Your computer can't be reached. Try again when it's back.";

type Asking = { kind: 'one'; phone: Phone } | { kind: 'self' } | { kind: 'all' };

export default function PhoneSettings() {
  const t = useTheme();
  const { load, pairing, signedOut, showToast, connection } = useApp();
  const [phones, setPhones] = useState<Phones | null>(null);
  const [reach, setReach] = useState<Reach | null>(null);
  const [problem, setProblem] = useState('');
  const [pulling, setPulling] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const online = connection === 'online';

  const refresh = useCallback(async () => {
    try {
      const [p, r] = await Promise.all([
        load(c => c.request<unknown>('GET', '/phones')),
        load(c => c.request<unknown>('GET', '/tailscale/status')).catch(() => null),
      ]);
      setPhones(readPhones(p));
      setReach(r === null ? null : readReach(r));
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut) return;
      setProblem(e instanceof Unreachable ? OFFLINE : e instanceof HttpError && e.detail ? e.detail : 'The paired phones could not be loaded.');
    }
  }, [load]);

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const own = phones?.phones.find(p => p.you)?.id || pairing?.phoneId || '';

  /** Run a sign-out on the computer. `self`: this phone's own credential ends with it. */
  const run = async (what: Asking) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (what.kind === 'one') await load(c => c.request('DELETE', `/phones/${encodeURIComponent(what.phone.id)}`));
      else if (what.kind === 'self') await load(c => c.request('DELETE', `/phones/${encodeURIComponent(own)}`));
      else await load(c => c.request('POST', '/phones/revoke-all', {}));
    } catch (e) {
      setBusy(false);
      if (e instanceof SignedOut) return; // this phone's own sign-out answers 401: the app already shows Signed out
      // 500: the sign-out held but the list could not be saved (the computer keeps trying), so it counts as done
      if (e instanceof HttpError && e.status === 500) {
        if (what.kind !== 'one') { await signedOut(); return; }
        setAsking(null);
        setError(e.detail || 'That phone is signed out, but the list of phones could not be saved.');
        void refresh();
        return;
      }
      setError(e instanceof Unreachable ? OFFLINE : e instanceof HttpError && e.detail ? e.detail : 'That did not work. Try again.');
      return;
    }
    setBusy(false);
    setAsking(null);
    if (what.kind !== 'one') { await signedOut(); return; }
    showToast(`Signed out ${what.phone.name}.`);
    void refresh();
  };

  const sheet = asking?.kind === 'one'
    ? { title: `Sign out ${asking.phone.name}?`, body: 'It will need a new pairing code from your computer to use ZenBot again.', confirm: 'Revoke' }
    : asking?.kind === 'self'
      ? { title: 'Sign out this phone?', body: 'You will need a new pairing code from your computer to use ZenBot here again.', confirm: 'Sign out' }
      : { title: 'Sign out all phones?', body: 'Every paired phone, this one too, will need a new pairing code.', confirm: 'Sign out all' };

  return (
    <MainScreen>
      <BackHeader title="Phone" />
      <ScrollView contentContainerStyle={{ gap: 20, padding: 16, paddingTop: 4, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
        <Card style={{ padding: 16, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Dot color={reach?.state === 'on' ? t.successText : t.muted} />
            <T style={{ fontWeight: '600' }}>{reachLine(reach)}</T>
          </View>
          <T muted style={{ fontSize: 13 }}>{REACH_NOTE}</T>
        </Card>

        {!!problem && <T muted>{problem}</T>}
        {!!phones?.error && <T style={{ color: t.dangerText }}>{phones.error}</T>}
        {!!error && !asking && <T style={{ color: t.dangerText }}>{error}</T>}

        {phones && (
          <View style={{ gap: 8 }}>
            <SectionLabel>Paired phones</SectionLabel>
            <Card>
              {phones.phones.map((p, i) => (
                <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderTopWidth: i ? 1 : 0, borderTopColor: t.line }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <T style={{ fontWeight: '600' }}>{p.name}</T>
                      {p.you && (
                        <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: t.brandTint }}>
                          <Text style={{ fontSize: 12, fontWeight: '600', color: t.brandText }}>This phone</Text>
                        </View>
                      )}
                    </View>
                    <T muted style={{ fontSize: 13 }}>{seenLine(p)}</T>
                    {!!expiresLine(p) && <T muted style={{ fontSize: 13 }}>{expiresLine(p)}</T>}
                  </View>
                  {!p.you && online && <LinkButton label="Revoke" color={t.dangerText} onPress={() => { setError(''); setAsking({ kind: 'one', phone: p }); }} />}
                </View>
              ))}
              {!phones.phones.length && <View style={{ padding: 16 }}><T muted>No phones are paired.</T></View>}
            </Card>
          </View>
        )}

        <View style={{ gap: 8 }}>
          <Button label="Sign out of this phone" kind="outline" disabled={!online || !own} onPress={() => { setError(''); setAsking({ kind: 'self' }); }} />
          <Button label="Sign out all phones" kind="dangerOutline" disabled={!online} onPress={() => { setError(''); setAsking({ kind: 'all' }); }} />
          {!online && <T muted style={{ fontSize: 13 }}>Signing out needs your computer, so the sign-in ends there too.</T>}
        </View>
        <T muted style={{ fontSize: 13 }}>{FOOTNOTE}</T>
      </ScrollView>

      <ConfirmSheet visible={!!asking} title={sheet.title} body={error ? `${sheet.body}\n\n${error}` : sheet.body} confirm={sheet.confirm}
        busy={busy} onConfirm={() => { if (asking) void run(asking); }} onCancel={() => { if (!busy) { setAsking(null); setError(''); } }} />
    </MainScreen>
  );
}

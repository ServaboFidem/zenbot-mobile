// Knowledge: what ZenBot remembers in shared memory, grouped and searchable, with Forget after a confirmation. Read
// from the computer each time it opens; Forget needs the computer. Every fact is shown as plain text.
import { useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useState } from 'react';
import { RefreshControl, ScrollView, TextInput, View } from 'react-native';

import { botName } from '@/components/names';
import { MainScreen } from '@/components/overlays';
import { ConfirmSheet } from '@/components/Sheet';
import { BackHeader, Card, LinkButton, SectionLabel, T } from '@/components/ui';
import { HttpError, SignedOut, Unreachable } from '@/lib/http';
import { FORGET_BODY, filterFacts, forgetTitle, groupFacts, readFacts, sourceLine, type Fact } from '@/lib/knowledge';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useChat } from '@/state/chat';

const OFFLINE = "Your computer can't be reached. Try again when it's back.";

export default function Knowledge() {
  const t = useTheme();
  const { load, connection, showToast } = useApp();
  const { bots, loadBots } = useChat();
  const [facts, setFacts] = useState<Fact[] | null>(null);
  const [problem, setProblem] = useState('');
  const [query, setQuery] = useState('');
  const [pulling, setPulling] = useState(false);
  const [asking, setAsking] = useState<Fact | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const online = connection === 'online';

  const refresh = useCallback(async () => {
    try {
      const got = await load(c => c.request<unknown>('GET', '/memory?namespace=shared'));
      setFacts(readFacts(got));
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut) return;
      setProblem(e instanceof Unreachable ? OFFLINE : e instanceof HttpError && e.detail ? e.detail : 'What ZenBot remembers could not be loaded.');
    }
  }, [load]);

  useFocusEffect(useCallback(() => {
    void refresh();
    if (!bots.length) loadBots().catch(() => {});
  }, [refresh, bots.length, loadBots]));

  const forget = async (f: Fact) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await load(c => c.request('DELETE', `/memory/${encodeURIComponent(f.id)}`));
    } catch (e) {
      setBusy(false);
      if (e instanceof SignedOut) return;
      if (e instanceof HttpError && e.status === 404) { // already gone
        setAsking(null);
        setFacts(list => list?.filter(x => x.id !== f.id) ?? null);
        return;
      }
      setError(e instanceof Unreachable ? OFFLINE : e instanceof HttpError && e.detail ? e.detail : 'That could not be forgotten. Try again.');
      return;
    }
    setBusy(false);
    setAsking(null);
    setFacts(list => list?.filter(x => x.id !== f.id) ?? null);
    showToast('Forgotten.');
  };

  const name = (id: string) => botName(bots, id);
  const shown = facts ? filterFacts(facts, query) : [];
  const groups = groupFacts(shown);

  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 20, padding: 16, paddingTop: 0, paddingBottom: 24 }} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
        <View style={{ gap: 4 }}>
          <T style={{ fontSize: 28, fontWeight: '600' }}>Knowledge</T>
          <T muted>What ZenBot remembers about you. Forget anything you'd rather it didn't keep.</T>
        </View>
        <TextInput value={query} onChangeText={setQuery} placeholder="Search what ZenBot remembers" placeholderTextColor={t.muted}
          accessibilityLabel="Search what ZenBot remembers" autoCorrect={false} returnKeyType="search" clearButtonMode="while-editing"
          style={{ height: 44, borderRadius: 6, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, color: t.ink, paddingHorizontal: 12, fontSize: 15 }} />

        {!!problem && <T muted>{problem}</T>}
        {!facts ? (!problem && <T muted>Loading…</T>)
          : !facts.length ? <T muted>ZenBot doesn't remember anything about you yet.</T>
          : !shown.length ? <T muted>Nothing matches. Try fewer words.</T>
          : groups.map(g => (
            <View key={g.title} style={{ gap: 8 }}>
              <SectionLabel>{g.title}</SectionLabel>
              <Card>
                {g.facts.map((f, i) => (
                  <Fragment key={f.id}>
                    {i > 0 && <View style={{ height: 1, backgroundColor: t.line }} />}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 }}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <T selectable>{f.text}</T>
                        <T muted style={{ fontSize: 12 }}>{sourceLine(f, name)}</T>
                      </View>
                      {online && <LinkButton label="Forget" color={t.dangerText} onPress={() => { setError(''); setAsking(f); }} />}
                    </View>
                  </Fragment>
                ))}
              </Card>
            </View>
          ))}
        {!!facts?.length && !online && <T muted style={{ fontSize: 13 }}>Forgetting needs your computer.</T>}
      </ScrollView>

      <ConfirmSheet visible={!!asking} title={asking ? forgetTitle(asking) : ''} body={error ? `${FORGET_BODY}\n\n${error}` : FORGET_BODY}
        confirm="Forget" busy={busy} onConfirm={() => { if (asking) void forget(asking); }}
        onCancel={() => { if (!busy) { setAsking(null); setError(''); } }} />
    </MainScreen>
  );
}

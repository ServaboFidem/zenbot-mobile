// Settings › Ledger: the computer's newest 50 entries, all or of one kind, read only. An entry's data is shown as plain
// text in one line; nothing in it is followed or acted on.
import { useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { Chip } from '@/components/AllEvents';
import { MainScreen } from '@/components/overlays';
import { OFFLINE, sentenceOf } from '@/components/settings';
import { BackHeader, Card, T } from '@/components/ui';
import { SignedOut } from '@/lib/http';
import { KINDS, LIMIT, dataLine, entryTitle, ledgerPath, readLedger, stampText, type LedgerEntry } from '@/lib/ledger';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

export default function Ledger() {
  const t = useTheme();
  const { load, connection } = useApp();
  const [kind, setKind] = useState('');
  const [entries, setEntries] = useState<LedgerEntry[] | null>(null);
  const [problem, setProblem] = useState('');
  const [pulling, setPulling] = useState(false);
  const seq = useRef(0);
  const online = connection === 'online';

  const refresh = useCallback(async (k: string) => {
    const mine = ++seq.current;
    try {
      const list = readLedger(await load(c => c.request<unknown>('GET', ledgerPath(k))));
      if (mine !== seq.current) return;
      setEntries(list);
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      setProblem(sentenceOf(e, 'The ledger could not be loaded.'));
    }
  }, [load]);

  useFocusEffect(useCallback(() => { void refresh(kind); }, [refresh, kind]));

  const choose = (k: string) => {
    if (k === kind) return;
    setKind(k);
    setEntries(null);
  };

  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingTop: 0, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(kind); setPulling(false); }} />}>
        <View style={{ gap: 4 }}>
          <T style={{ fontSize: 28, fontWeight: '600' }}>Ledger</T>
          <T muted>{`What ZenBot did, newest first: the last ${LIMIT} entries. Secrets are masked before anything is written.`}</T>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {KINDS.map(k => <Chip key={k.kind || 'all'} label={k.label} on={k.kind === kind} onPress={() => choose(k.kind)} />)}
        </ScrollView>
        {!!problem && <T muted>{problem}</T>}
        {!online && !!entries && <T muted>{OFFLINE}</T>}
        {!entries ? (!problem && <T muted>Loading…</T>) : !entries.length ? <T muted>Nothing of this kind yet.</T> : (
          <Card style={{ padding: 16, gap: 12 }}>
            {entries.map((e, i) => {
              const line = dataLine(e.data);
              return (
                <Fragment key={e.id}>
                  {i > 0 && <View style={{ height: 1, backgroundColor: t.line }} />}
                  <View style={{ gap: 2 }}>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <T style={{ flex: 1, fontSize: 15, fontWeight: '600' }}>{entryTitle(e.kind)}</T>
                      <T muted style={{ fontSize: 13 }}>{stampText(e.ts)}</T>
                    </View>
                    {!!e.bot_id && <T muted style={{ fontSize: 13 }}>{`Bot: ${e.bot_id}`}</T>}
                    {!!line && <T selectable style={{ fontSize: 13 }}>{line}</T>}
                  </View>
                </Fragment>
              );
            })}
          </Card>
        )}
      </ScrollView>
    </MainScreen>
  );
}

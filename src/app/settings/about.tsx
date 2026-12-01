// Settings › About: this app's version, the computer it is paired with and whether it is ready (GET /health), and the
// licence. The computer's own version and updates are shown on the computer.
import Constants from 'expo-constants';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { RefreshControl, ScrollView } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { Section, sentenceOf } from '@/components/settings';
import { BackHeader, T } from '@/components/ui';
import { healthLines, readHealth, type Health } from '@/lib/about';
import { SignedOut } from '@/lib/http';
import { useApp } from '@/state/app';

export default function About() {
  const { load, connection, pairing } = useApp();
  const [health, setHealth] = useState<Health | null>(null);
  const [problem, setProblem] = useState('');
  const [pulling, setPulling] = useState(false);
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const h = readHealth(await load(c => c.request<unknown>('GET', '/health')));
      if (mine !== seq.current) return;
      setHealth(h);
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      setHealth(null);
      setProblem(sentenceOf(e, 'Your computer did not answer.'));
    }
  }, [load]);

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const version = Constants.expoConfig?.version ?? '';

  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingTop: 0, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
        <T style={{ fontSize: 28, fontWeight: '600' }}>About</T>
        <Section title="This app">
          <T>{version ? `OpenZenBot for Android, version ${version}` : 'OpenZenBot for Android'}</T>
          <T muted>Everything here comes from ZenBot on your computer, over your tailnet. The phone keeps only its sign-in and a few copies to show while the computer is away.</T>
        </Section>
        <Section title="Your computer">
          {!!pairing && <T selectable>{pairing.host}</T>}
          <T>{connection === 'online' && health ? 'Online' : 'Not answering'}</T>
          {!!problem && <T muted>{problem}</T>}
          {health && healthLines(health).map(l => <T key={l} muted>{l}</T>)}
          <T muted style={{ fontSize: 13 }}>The computer's version and updates are shown in Settings › About on the computer.</T>
        </Section>
        <Section title="Open source">
          <T>OpenZenBot is MIT licensed. The source, and the licences of what it uses, are listed in its README.</T>
        </Section>
      </ScrollView>
    </MainScreen>
  );
}

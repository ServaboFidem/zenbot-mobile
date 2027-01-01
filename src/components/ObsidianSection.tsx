// Settings › Memory › Obsidian knowledgebase: the switch, which vault is searched, and Check again. It shows nothing
// until the computer has answered, and nothing at all for one too old to have it.
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';

import { ChoiceSheet } from '@/components/Sheet';
import { Section, SwitchRow, sentenceOf } from '@/components/settings';
import { Button, T } from '@/components/ui';
import { HttpError, SignedOut } from '@/lib/http';
import { ABOUT, ALL_VAULTS, missing, readObsidian, type ObsidianStatus } from '@/lib/obsidian';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useChat } from '@/state/chat';

export function ObsidianSection() {
  const t = useTheme();
  const { load, connection } = useApp();
  const { loadBots } = useChat();
  const [status, setStatus] = useState<ObsidianStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [picking, setPicking] = useState(false);
  const seq = useRef(0);
  const online = connection === 'online';

  useFocusEffect(useCallback(() => {
    const mine = ++seq.current;
    load(c => c.request<unknown>('GET', '/obsidian/status')).then(
      body => { if (mine === seq.current) setStatus(readObsidian(body)); },
      e => {
        if (e instanceof SignedOut || mine !== seq.current) return;
        if (e instanceof HttpError && e.status === 404) setStatus(null);
      },
    );
  }, [load]));

  const change = async (key: string, method: 'PUT' | 'POST', path: string, body: object) => {
    if (busy) return;
    setBusy(key);
    setError('');
    seq.current++;
    try {
      setStatus(readObsidian(await load(c => c.request<unknown>(method, path, body))));
      loadBots().catch(() => {}); // the Librarian comes and goes with it
    } catch (e) {
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'Could not save Obsidian settings.'));
    }
    setBusy('');
  };
  const save = (patch: { enabled?: boolean; vault?: string }) => change('save', 'PUT', '/obsidian/settings', patch);

  if (!status) return null;
  const need = missing(status);
  return (
    <Section title="Obsidian knowledgebase">
      <T muted>{ABOUT}</T>
      <SwitchRow label="Use Obsidian as a local knowledgebase" value={status.active} disabled={!online || !status.available || !!busy}
        note={status.active ? 'The Librarian bot is in your chats.' : undefined} onChange={enabled => void save({ enabled })} />
      {!!need && <T muted style={{ fontSize: 13 }}>{need}</T>}
      {status.vaults.length > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T style={{ fontSize: 16 }}>Obsidian vault</T>
            <T muted style={{ fontSize: 13 }}>{status.vault || ALL_VAULTS}</T>
          </View>
          <Button label="Change" kind="outline" height={40} disabled={!online || !status.available || !!busy} onPress={() => setPicking(true)} />
        </View>
      )}
      {!!error && <T style={{ color: t.dangerText }}>{error}</T>}
      <Button label="Check again" kind="outline" height={40} busy={busy === 'check'} disabled={!online || !!busy}
        onPress={() => void change('check', 'POST', '/obsidian/refresh', {})} />
      <VaultSheet status={status} visible={picking} onClose={() => setPicking(false)} onPick={vault => void save({ vault })} />
    </Section>
  );
}

function VaultSheet({ status, visible, onClose, onPick }: { status: ObsidianStatus; visible: boolean; onClose: () => void; onPick: (vault: string) => void }) {
  const choice = (key: string, vault: string, label: string, note?: string) => ({
    key, label, note, current: vault === status.vault, onPress: () => { onClose(); if (vault !== status.vault) onPick(vault); },
  });
  return (
    <ChoiceSheet visible={visible} title="Obsidian vault" oneLine onCancel={onClose} choices={[
      choice('', '', ALL_VAULTS, 'Searches every vault listed in Obsidian'),
      ...status.vaults.map(v => choice(v.id, v.name, v.name, v.open ? 'Open on your computer' : undefined)),
    ]} />
  );
}

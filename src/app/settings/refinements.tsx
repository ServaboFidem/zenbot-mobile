// Settings › Prompt refinements: what PromptTuner would add to a bot's instructions, or a server it would give a bot,
// each read, edited, then approved or rejected; and its switch. Read every 15 s while open. Nothing changes on the
// computer without an Approve here or there. A suggestion is a model's words: plain text only.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, TextInput, View } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { ConfirmSheet } from '@/components/Sheet';
import { OFFLINE, Section, SwitchRow, sentenceOf } from '@/components/settings';
import { BackHeader, Button, LinkButton, T } from '@/components/ui';
import { HttpError, SignedOut } from '@/lib/http';
import {
  ADDITION_MAX, afterApproval, canApprove, doneText, errorLine, needsDreaming, NEED_DREAMING, NO_BOT, PRIVACY, readPromptTuner, readRefinements,
  serverLine, statusLine, TOO_OLD, type PromptTunerStatus, type Refinement,
} from '@/lib/promptTuner';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

const EVERY_MS = 15_000;

export default function Refinements() {
  const t = useTheme();
  const { load, connection, showToast } = useApp();
  const [status, setStatus] = useState<PromptTunerStatus | null>(null);
  const [list, setList] = useState<Refinement[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({}); // only the edited ones: a read leaves them be
  const [problem, setProblem] = useState('');
  const [error, setError] = useState<{ key: string; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [rejecting, setRejecting] = useState<Refinement | null>(null);
  const [pulling, setPulling] = useState(false);
  const [focused, setFocused] = useState(false);
  const seq = useRef(0);
  const online = connection === 'online';

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [s, rows] = await Promise.all([
        load(c => c.request<unknown>('GET', '/prompttuner/status')),
        load(c => c.request<unknown>('GET', '/prompttuner/suggestions')),
      ]);
      if (mine !== seq.current) return;
      setStatus(readPromptTuner(s));
      setList(readRefinements(rows));
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      setProblem(e instanceof HttpError && e.status === 404 ? TOO_OLD : sentenceOf(e, 'Prompt refinements could not be loaded.'));
    }
  }, [load]);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    setError(null);
    void refresh();
    return () => setFocused(false);
  }, [refresh]));

  useEffect(() => {
    if (!focused) return;
    const timer = setInterval(() => { void refresh(); }, EVERY_MS);
    return () => clearInterval(timer);
  }, [focused, refresh]);

  /** One action at a time. `key` is what it is about, where its refusal shows: a suggestion's id, or 'settings'. */
  const run = async (key: string, doing: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(doing);
    setError(null);
    seq.current++;
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof SignedOut)) setError({ key, text: sentenceOf(e, 'That did not work. Try again.') });
    }
    setBusy('');
    void refresh();
  };

  const setEnabled = (enabled: boolean) => run('settings', 'switch', async () => {
    setStatus(readPromptTuner(await load(c => c.request<unknown>('PUT', '/prompttuner/settings', { enabled }))));
  });
  const check = () => run('settings', 'check', async () => {
    setStatus(readPromptTuner(await load(c => c.request<unknown>('POST', '/prompttuner/run', {}))));
    showToast('Checking quiet conversations for prompt refinements…');
  });
  const approve = (r: Refinement, addition: string, doing: string) => run(r.id, doing, async () => {
    await load(c => c.request('POST', `/prompttuner/suggestions/${encodeURIComponent(r.id)}/approve`, { addition }));
    setList(rows => rows?.filter(x => x.id !== r.id) ?? null);
    showToast(doneText(r));
  });
  const reject = async (r: Refinement) => {
    await run(r.id, `reject:${r.id}`, async () => {
      await load(c => c.request('POST', `/prompttuner/suggestions/${encodeURIComponent(r.id)}/reject`, {}));
      setList(rows => rows?.filter(x => x.id !== r.id) ?? null);
      showToast(`Rejected prompt tweak for ${r.bot_name}`);
    });
    setRejecting(null);
  };

  const failed = status ? errorLine(status) : '';
  const errorFor = (key: string) => error?.key === key && <T style={{ color: t.dangerText }}>{error.text}</T>;

  return (
    <MainScreen>
      <BackHeader />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 16, padding: 16, paddingTop: 0, paddingBottom: 24 }}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
          <T style={{ fontSize: 28, fontWeight: '600' }}>Prompt refinements</T>
          {!!problem && <T muted>{problem}</T>}
          {!online && !!status && <T muted>{OFFLINE}</T>}
          {list?.map(r => (
            <Suggestion key={r.id} item={r} draft={drafts[r.id] ?? r.addition} locked={!online || !!busy} busy={busy}
              onDraft={text => setDrafts(d => ({ ...d, [r.id]: text }))} onApprove={(addition, doing) => void approve(r, addition, doing)}
              onReject={() => setRejecting(r)}>
              {errorFor(r.id)}
            </Suggestion>
          ))}
          {!status ? (!problem && <T muted>Loading…</T>) : (
            <Section title="PromptTuner">
              <SwitchRow label="Propose bot prompt refinements while ZenBot dreams" note="Requires your approval" value={status.enabled}
                disabled={!online || !!busy || needsDreaming(status)} onChange={v => void setEnabled(v)} />
              {needsDreaming(status) && <T muted style={{ fontSize: 13 }}>{NEED_DREAMING}</T>}
              <T>{statusLine(status)}</T>
              {!!failed && <T style={{ color: t.dangerText, fontSize: 13 }}>{failed}</T>}
              {errorFor('settings')}
              <Button label="Check now" kind="outline" height={40} busy={busy === 'check'} disabled={!online || !status.ready || !!busy} onPress={() => void check()} />
              <T muted style={{ fontSize: 13 }}>{PRIVACY}</T>
            </Section>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <ConfirmSheet visible={!!rejecting} title={`Reject this for ${rejecting?.bot_name ?? 'the bot'}?`} body={rejecting?.title} confirm="Reject"
        busy={!!rejecting && busy === `reject:${rejecting.id}`}
        onConfirm={() => { if (rejecting) void reject(rejecting); }} onCancel={() => { if (!busy) setRejecting(null); }} />
    </MainScreen>
  );
}

function Suggestion({ item, draft, locked, busy, onDraft, onApprove, onReject, children }: {
  item: Refinement; draft: string; locked: boolean; busy: string; onDraft: (text: string) => void;
  onApprove: (addition: string, doing: string) => void; onReject: () => void; children: ReactNode;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const server = serverLine(item);
  const block = (title: string, text: string) => (
    <View style={{ gap: 4 }}>
      <T muted style={{ fontSize: 13 }}>{title}</T>
      <View style={{ borderRadius: 6, padding: 12, backgroundColor: t.code }}><T selectable style={{ fontSize: 14 }}>{text}</T></View>
    </View>
  );
  return (
    <Section title={item.title || 'A refinement'}>
      <T muted style={{ fontSize: 13 }}>{[`For ${item.bot_name}`, server].filter(Boolean).join(' · ')}</T>
      {!!item.reason && <T>{item.reason}</T>}
      <View style={{ gap: 4 }}>
        <T muted style={{ fontSize: 13 }}>Proposed addition (editable before approval)</T>
        <TextInput multiline value={draft} onChangeText={onDraft} maxLength={ADDITION_MAX} editable={!locked && item.bot_exists}
          accessibilityLabel={`Proposed addition for ${item.bot_name}`}
          style={{ minHeight: 88, textAlignVertical: 'top', borderRadius: 6, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, color: t.ink, fontSize: 15, padding: 12 }} />
      </View>
      <LinkButton label={open ? 'Hide the instructions' : 'Preview current vs. updated instructions'} onPress={() => setOpen(!open)} />
      {open && block('Current instructions', item.current_instructions || '(none)')}
      {open && block('After approval', afterApproval(item, draft))}
      {!item.bot_exists && <T muted style={{ fontSize: 13 }}>{NO_BOT}</T>}
      {children}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button label="Approve & apply" height={40} busy={busy === `approve:${item.id}`} disabled={locked || !canApprove(item, draft)}
          onPress={() => onApprove(draft, `approve:${item.id}`)} />
        {!!item.mcp && (
          <Button label="Add server only" kind="outline" height={40} busy={busy === `server:${item.id}`} disabled={locked || !item.bot_exists}
            onPress={() => onApprove('', `server:${item.id}`)} />
        )}
        <Button label="Reject" kind="outline" height={40} disabled={locked} onPress={onReject} />
      </View>
    </Section>
  );
}

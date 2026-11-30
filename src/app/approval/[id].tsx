// One approval, shown whole. Reject is one tap; Approve is a 900 ms hold. The command or path is never shortened by
// the phone: it wraps. When the harness itself cut it, the screen says so.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HoldToApprove } from '@/components/HoldToApprove';
import { Icon } from '@/components/Icon';
import { MainScreen } from '@/components/overlays';
import { botName } from '@/components/names';
import { BackHeader, BotTile, Button, T } from '@/components/ui';
import { describe, pendingOf, type Approval } from '@/lib/approvals';
import { HttpError, Unreachable } from '@/lib/http';
import { ago } from '@/lib/time';
import { MONO, useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useChat } from '@/state/chat';

interface Session { id: string; task: string }

export default function ApprovalDetail() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { approvals, decide, load, showToast } = useApp();
  const { bots } = useChat();
  const [task, setTask] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const a = approvals.find(x => x.id === id) as Approval | undefined;
  const pending = pendingOf(approvals);
  const at = pending.findIndex(x => x.id === id);
  const next = pending.find(x => x.id !== id);

  useEffect(() => {
    if (!a?.session_id) return;
    load(c => c.request<Session>('GET', `/sessions/${encodeURIComponent(a.session_id)}`)).then(s => setTask(s?.task ?? '')).catch(() => {});
  }, [a?.session_id, load]);

  if (!a) {
    return (
      <MainScreen>
        <BackHeader title="Approval" />
        <View style={{ padding: 24, gap: 12 }}>
          <T style={{ fontSize: 20, fontWeight: '600' }}>This request is not here any more</T>
          <T muted>It may have been decided on your computer, or ZenBot was restarted.</T>
        </View>
      </MainScreen>
    );
  }

  const d = describe(a);
  const name = botName(bots, a.bot_id);
  const decided = a.state === 'approved' || a.state === 'rejected';

  const send = async (approved: boolean) => {
    setBusy(true);
    setError('');
    try {
      await decide(a.id, approved);
    } catch (e) {
      // a 409 means it was decided elsewhere first; the list is read again and shows that decision
      setError(e instanceof HttpError ? e.detail || e.message : e instanceof Unreachable ? "Can't reach ZenBot. Nothing was decided." : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <MainScreen>
      <BackHeader title={at >= 0 ? `Request ${at + 1} of ${pending.length}` : decided ? 'Decided' : 'Approval'} muted />
      <ScrollView contentContainerStyle={{ gap: 20, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 24 }}>
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <BotTile name={name} />
            <View style={{ flex: 1 }}>
              <T style={{ fontSize: 17, fontWeight: '600' }}>{name}</T>
              <T muted style={{ fontSize: 13 }}>{task ? `${task} · ` : ''}{ago(a.created_at)}</T>
            </View>
          </View>
          <T style={{ fontSize: 24, fontWeight: '600', lineHeight: 30 }}>{name} {d.what}</T>
        </View>

        {!!d.why && (
          <View style={{ gap: 6 }}>
            <T muted style={{ fontSize: 13, fontWeight: '600' }}>Why it asks</T>
            <View style={{ paddingVertical: 12, paddingHorizontal: 14, borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line }}>
              <T selectable>{d.why}</T>
            </View>
          </View>
        )}

        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <T muted style={{ fontSize: 13, fontWeight: '600' }}>{d.label}</T>
            <T muted style={{ fontSize: 12 }}>{d.cut ? 'As the harness sent it' : 'Shown in full'}</T>
          </View>
          <Text selectable style={{ fontFamily: MONO, fontSize: 13.5, lineHeight: 21, color: t.ink, padding: 14, borderRadius: 8, backgroundColor: t.code, borderWidth: 1, borderColor: t.border }}>
            {d.body}
          </Text>
          {d.cut && (
            <View style={{ flexDirection: 'row', gap: 8, padding: 12, borderRadius: 8, backgroundColor: t.warningTint }}>
              <Icon name="warning" size={16} color={t.warningText} />
              <T style={{ flex: 1, fontSize: 14 }}>
                ZenBot cut this at 120 characters before sending it, so part of it may not show here. If it ends abruptly, check the whole request on your computer before approving.
              </T>
            </View>
          )}
        </View>

        <View style={{ borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 12, paddingHorizontal: 14 }}>
            <T muted style={{ fontSize: 14 }}>Tool</T>
            <Text selectable style={{ fontFamily: MONO, fontSize: 14, color: t.ink, flexShrink: 1, textAlign: 'right' }}>{a.tool}</Text>
          </View>
          {!!a.rule && (
            <View style={{ gap: 4, paddingVertical: 12, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: t.line }}>
              <T muted style={{ fontSize: 14 }}>Rule</T>
              <Text selectable style={{ fontFamily: MONO, fontSize: 13, color: t.ink }}>{a.rule}</Text>
            </View>
          )}
        </View>
      </ScrollView>

      <View style={{ borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface, paddingHorizontal: 16, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 8) + 8 }}>
        {!!error && <T style={{ color: t.dangerText, fontSize: 14, paddingBottom: 8 }}>{error}</T>}
        {!decided ? (
          <>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button label="Reject" kind="dangerOutline" icon="dismiss" height={56} disabled={busy} style={{ flex: 1, borderRadius: 8 }} onPress={() => send(false)} />
              <HoldToApprove disabled={busy} onApproved={() => send(true)} />
            </View>
            <T muted style={{ fontSize: 12, textAlign: 'center', paddingTop: 8 }}>Approving lets the task run this exactly as shown.</T>
          </>
        ) : (
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14, borderRadius: 8, backgroundColor: a.state === 'approved' ? t.successTint : t.dangerTint }}>
              <Icon name={a.state === 'approved' ? 'checkmark_circle' : 'dismiss_circle'} color={a.state === 'approved' ? t.successText : t.dangerText} />
              <Text style={{ flex: 1, fontWeight: '600', fontSize: 15, color: a.state === 'approved' ? t.successText : t.dangerText }}>
                {a.state === 'approved' ? `Approved. ${name}'s task is running again.` : `Rejected. ${name}'s task did not run it.`}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button label="Done" kind="outline" style={{ flex: 1 }} onPress={() => { showToast(a.state === 'approved' ? 'Approved.' : 'Rejected.'); router.back(); }} />
              {next && <Button label="Next request" style={{ flex: 1 }} onPress={() => router.replace({ pathname: '/approval/[id]', params: { id: next.id } })} />}
            </View>
          </View>
        )}
      </View>
    </MainScreen>
  );
}

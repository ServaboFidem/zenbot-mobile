// The reply being made, shown live: its tool steps, the approval it waits on, its text as it is written, and why it is
// paused.
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Markdown } from '@/components/Markdown';
import { SpinnerRing } from '@/components/overlays';
import { Button, T } from '@/components/ui';
import { shownText, stepsSummary, type Live } from '@/lib/chat';
import { pauseActions, type PauseAction } from '@/lib/sessions';
import { MONO, useTheme } from '@/lib/theme';

/** What came of a button on a paused task, and the line its card shows for it. */
export interface Acted { ok: boolean; line: string }

function Steps({ live }: { live: Live }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  if (!live.steps.length) return null;
  return (
    <View style={{ borderRadius: 8, borderWidth: 1, borderColor: t.line, backgroundColor: t.surfaceSubtle }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(o => !o)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 12, minHeight: 36 }}>
        <Icon name="wrench" size={16} color={t.muted} />
        <T muted style={{ flex: 1, fontSize: 13 }} numberOfLines={1}>{stepsSummary(live.steps)}</T>
        <Icon name={open ? 'chevron_up' : 'chevron_down'} size={16} color={t.muted} />
      </Pressable>
      {open && (
        <View style={{ borderTopWidth: 1, borderTopColor: t.line, paddingHorizontal: 12, paddingVertical: 6 }}>
          {live.steps.map(s => (
            <View key={s.key} style={{ flexDirection: 'row', gap: 8, paddingVertical: 4 }}>
              {s.done ? <Icon name={s.ok ? 'checkmark' : 'dismiss'} size={16} color={s.ok ? t.successText : t.dangerText} /> : <SpinnerRing color={t.brandText} />}
              <View style={{ flex: 1 }}>
                <T style={{ fontSize: 13 }}>{s.tool}</T>
                {!!s.detail && <Text selectable style={{ fontFamily: MONO, fontSize: 12, color: t.muted }}>{s.detail}</Text>}
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function ApprovalCard({ id, botName, what }: { id: string; botName: string; what: string }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/approval/[id]', params: { id } })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 8, backgroundColor: t.warningTint, borderWidth: 1, borderColor: t.warningText }}>
      <Icon name="shield_checkmark" color={t.warningText} />
      <View style={{ flex: 1 }}>
        <T style={{ fontWeight: '600', fontSize: 14 }}>Waiting on your approval</T>
        <T muted style={{ fontSize: 14 }}>{botName} {what}</T>
      </View>
      <T style={{ fontWeight: '600', fontSize: 14 }}>Review</T>
    </Pressable>
  );
}

/** Why a task is paused, and what the owner can do about it. The reason is the computer's: plain text. */
function PausedCard({ live, reason, onAction }: { live: Live; reason: string; onAction: (key: PauseAction) => Promise<Acted> }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState('');
  // the pause an action ended: its buttons stay off until the `resume` event takes the card away. A new pause that lands
  // together with that event keeps the card, and gets its buttons back.
  const [over, setOver] = useState<Live['paused']>(null);
  const press = async (key: PauseAction) => {
    setBusy(true);
    setLine('');
    const did = await onAction(key);
    if (did.ok) setOver(live.paused);
    setLine(did.line);
    setBusy(false);
  };
  return (
    <View style={{ gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 8, backgroundColor: t.warningTint, borderWidth: 1, borderColor: t.warningText }}>
      <T style={{ fontWeight: '600', fontSize: 14 }}>Paused</T>
      {!!reason && <Text selectable style={{ color: t.ink, fontSize: 14 }}>{reason}</Text>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {pauseActions(live).map(a => (
          <Button key={a.key} label={a.label} kind={a.primary ? 'primary' : 'outline'} height={44} disabled={busy || over === live.paused} onPress={() => void press(a.key)} />
        ))}
      </View>
      {!!line && <T style={{ fontSize: 14 }}>{line}</T>}
    </View>
  );
}

/** One session's: mount it with a `key` for each, since the paused card holds that session's last answer. */
export function LiveView({ live, botName, onAction, what, stopping }: {
  live: Live; botName: string; what: (id: string) => string;
  onAction: (key: PauseAction) => Promise<Acted>;
  stopping?: boolean; // a stop was asked for: no spinner and no paused card
}) {
  const t = useTheme();
  const text = shownText(live);
  return (
    <View style={{ gap: 10 }}>
      <Steps live={live} />
      {live.decided.map(d => (
        <View key={d.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Icon name="shield_checkmark" size={16} color={t.muted} />
          <T muted style={{ fontSize: 13 }}>{d.state === 'approved' ? 'Approved' : 'Rejected'}: {botName}{d.title ? ` · ${d.title}` : ''}</T>
        </View>
      ))}
      {live.approvalId && <ApprovalCard id={live.approvalId} botName={botName} what={what(live.approvalId)} />}
      {!!text && (
        <View>
          <Markdown text={text} />
          {!live.paused && <View style={{ width: 8, height: 16, marginTop: 4, backgroundColor: t.brandText, borderRadius: 1 }} />}
        </View>
      )}
      {stopping ? null : live.paused ? (
        <PausedCard live={live} reason={live.paused.reason} onAction={onAction} />
      ) : !text && !live.approvalId ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <SpinnerRing color={t.brandText} />
          <T muted style={{ fontSize: 14 }}>Working…</T>
        </View>
      ) : null}
      {!!live.error && <T style={{ color: t.dangerText, fontSize: 14 }}>{live.error}</T>}
    </View>
  );
}

// One event, read from the list already loaded (the harness has no single-event read). Edit and Delete only when the
// harness would take them: `editable` and the computer reachable. A held event has Edit and Discard.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { ConfirmSheet } from '@/components/Sheet';
import { BackHeader, Button, Card, IconButton, T } from '@/components/ui';
import { CHECKING_LINE } from '@/lib/editor';
import { googleLine, otherZoneLine, readOnlyReason, whenText } from '@/lib/calendar';
import { localZone, todayKey, type CalEvent } from '@/lib/dates';
import { asEvent } from '@/lib/outbox';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useCalendar } from '@/state/calendar';

const OFFLINE = "Your computer can't be reached. Try again when it's back.";

export default function EventDetail() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { find, status, calendars, remove } = useCalendar();
  const { connection, showToast } = useApp();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const found = find(String(id));
  const left = useRef(false);
  const leave = () => { if (!left.current) { left.current = true; router.back(); } };
  // gone (deleted here or on the computer): leave once
  const there = !!found;
  useEffect(() => { if (!there) leave(); });
  if (!found) return <MainScreen><BackHeader /></MainScreen>;
  const isHeld = 'body' in found;
  const e: CalEvent & { held?: string; heldError?: string } = isHeld ? asEvent(found) : found;
  const online = connection === 'online';
  const editable = isHeld || e.editable;
  const checking = isHeld && found.state === 'checking';
  const canAct = isHeld || (editable && online);
  const zone = localZone();
  const other = otherZoneLine(e, zone);
  const google = isHeld ? null : googleLine(e, status);

  const doRemove = async () => {
    setBusy(true);
    const problem = await remove(found);
    setBusy(false);
    setAsking(false);
    if (problem) { setError(problem); return; }
    showToast(isHeld ? 'Event discarded.' : 'Event deleted.');
    leave();
  };

  return (
    <MainScreen>
      <BackHeader right={canAct && !checking ? <IconButton name="edit" label="Edit event" onPress={() => router.push(`/event/edit?id=${encodeURIComponent(String(id))}`)} /> : undefined} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        <T style={{ fontSize: 26, fontWeight: '600' }}>{e.title || '(No title)'}</T>
        <Card style={{ gap: 8 }}>
          <T>{whenText(e, zone, todayKey())}</T>
          {!!other && <T muted>{other}</T>}
          {!!e.location && <T>{e.location}</T>}
          {!isHeld && !!e.calendar_name && <T muted>{e.calendar_name}</T>}
          {isHeld && <T muted style={e.held === 'refused' ? { color: t.dangerText } : undefined}>
            {e.held === 'refused' ? `Couldn't be added: ${e.heldError}` : 'Waiting to send'}
          </T>}
          {google && <T muted>{google.text}</T>}
          {!!google?.error && <T style={{ color: t.dangerText }}>{google.error}</T>}
        </Card>
        {!!e.description && <T selectable>{e.description}</T>}
        {checking && <T muted>{CHECKING_LINE}</T>}
        {!canAct && <T muted>{editable ? OFFLINE : readOnlyReason(e, status, calendars)}</T>}
        {!!error && <T style={{ color: t.dangerText }}>{error}</T>}
        {canAct && (
          <View>
            <Button label={isHeld ? 'Discard' : 'Delete event'} kind="outline" onPress={() => { setError(''); setAsking(true); }} />
          </View>
        )}
      </ScrollView>
      <ConfirmSheet
        visible={asking}
        title={isHeld ? 'Discard this event?' : 'Delete this event?'}
        body={!isHeld ? "It is deleted from your computer's calendar too, and from Google when it's there."
          : checking ? "It may already be on your computer. Discarding it here won't remove it there."
          : found.state === 'refused' ? "Your computer didn't add it."
          : 'It was never sent to your computer.'}
        confirm={isHeld ? 'Discard' : 'Delete event'}
        onConfirm={() => { if (!busy) void doRemove(); }}
        onCancel={() => setAsking(false)} />
    </MainScreen>
  );
}

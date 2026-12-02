// New room (a name and 2 to 6 bots) or a room's members (`?id=`): ✕ to close (asks when something changed), Save in the
// header. Only bots a room can hold are offered: not a closed bot, the Narrator or SkillTuner. The computer checks
// again; its refusal is shown in the phone's words where it has them. A new room opens once it is made.
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';

import { Chip } from '@/components/AllEvents';
import { MainScreen } from '@/components/overlays';
import { ConfirmSheet } from '@/components/Sheet';
import { OFFLINE } from '@/components/settings';
import { Button, IconButton, T } from '@/components/ui';
import { HttpError, SignedOut, Unreachable } from '@/lib/http';
import { MAX_MEMBERS, MIN_MEMBERS, NAME_MAX, readRoom, refusalText, roomBots, roomProblem, toggleMember, type Room } from '@/lib/rooms';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useChat } from '@/state/chat';

const sentenceOf = (e: unknown, fallback: string): string =>
  e instanceof Unreachable ? OFFLINE : e instanceof HttpError && e.detail ? refusalText(e.detail) : fallback;

export default function RoomEdit() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { load, connection, showToast } = useApp();
  const { bots, loadBots } = useChat();
  const [room, setRoom] = useState<Room | null>(null);
  const [problem, setProblem] = useState('');
  const [name, setName] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [start, setStart] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState<{ to?: string } | null>(null);
  const inFlight = useRef(false);
  const online = connection === 'online';

  useEffect(() => {
    if (!bots.length) loadBots().catch(() => {});
    if (!id) return;
    load(c => c.request<unknown>('GET', `/rooms/${encodeURIComponent(id)}/turn`))
      .then(body => {
        const r = readRoom(body);
        setRoom(r);
        setMembers(r?.members ?? []);
        setStart(r?.members ?? []);
      })
      .catch(e => { if (!(e instanceof SignedOut)) setProblem(sentenceOf(e, 'This room could not be loaded.')); });
  }, [id, load, bots.length, loadBots]);

  const changed = id ? JSON.stringify([...members].sort()) !== JSON.stringify([...start].sort()) : !!name.trim() || members.length > 0;
  usePreventRemove(changed && !leaving, () => setAsking(true));
  useEffect(() => {
    if (!leaving) return;
    if (leaving.to) router.replace({ pathname: '/rooms/[id]', params: { id: leaving.to } });
    else router.back();
  }, [leaving]);

  const offered = roomBots(bots);
  // a member the list no longer offers (renamed away, closed since) stays shown so it can be taken out
  const shown = [...offered, ...members.filter(m => !offered.some(b => b.id === m)).map(m => ({ id: m, name: m }))];

  const onSave = async () => {
    if (inFlight.current) return;
    const p = roomProblem(id ? null : name, members);
    if (p) { setError(p); return; }
    if (!online) { setError(OFFLINE); return; }
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      if (id) {
        await load(c => c.request('PUT', `/rooms/${encodeURIComponent(id)}/members`, { members }));
        showToast('Members saved.');
        setLeaving({});
      } else {
        const made = readRoom(await load(c => c.request<unknown>('POST', '/rooms', { name: name.trim(), members })));
        showToast(`${made?.name ?? name.trim()} is ready.`);
        setLeaving({ to: made?.id });
      }
    } catch (e) {
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'That did not save. Try again.'));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const label = (s: string) => <T style={{ fontSize: 14, fontWeight: '600' }}>{s}</T>;
  const ready = id ? !!room : true;

  return (
    <MainScreen>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 4, paddingRight: 16, minHeight: 52, backgroundColor: t.canvas }}>
        <IconButton name="dismiss" label="Close" onPress={() => (changed ? setAsking(true) : setLeaving({}))} />
        <Text style={{ flex: 1, fontSize: 17, fontWeight: '600', color: t.ink }} numberOfLines={1}>
          {id ? `Members of ${room?.name ?? 'the room'}` : 'New room'}
        </Text>
        <Button label="Save" height={40} busy={saving} disabled={!ready || !changed} onPress={() => void onSave()} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 32 }}>
          {!!problem && <T muted>{problem}</T>}
          {!id && (
            <View style={{ gap: 6 }}>
              {label('Name')}
              <TextInput value={name} onChangeText={setName} maxLength={NAME_MAX} accessibilityLabel="Name" autoFocus
                placeholder="Trip planning" placeholderTextColor={t.muted}
                style={{ height: 48, borderRadius: 6, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, color: t.ink, fontSize: 16, paddingHorizontal: 12 }} />
            </View>
          )}
          {ready && (
            <View style={{ gap: 8 }}>
              {label('Bots')}
              <T muted style={{ fontSize: 13 }}>{`Pick ${MIN_MEMBERS} to ${MAX_MEMBERS}. ${members.length} picked.`}</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {shown.map(b => (
                  <Chip key={b.id} label={b.name} on={members.includes(b.id)} onPress={() => setMembers(m => toggleMember(m, b.id))} />
                ))}
              </View>
              {!offered.length && <T muted>Loading the bots…</T>}
            </View>
          )}
          {!!error && <T style={{ color: t.dangerText }}>{error}</T>}
        </ScrollView>
      </KeyboardAvoidingView>
      <ConfirmSheet visible={asking} title="Discard changes?" confirm="Discard" danger={false}
        onConfirm={() => { setAsking(false); setLeaving({}); }} onCancel={() => setAsking(false)} />
    </MainScreen>
  );
}

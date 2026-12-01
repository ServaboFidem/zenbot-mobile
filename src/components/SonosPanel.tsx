// Music › Sonos: play a Sonos Favorite on chosen speakers, and the groups as they are, each with what plays,
// previous / play-pause / next and each speaker's volume. Read from the computer every 5 s while open. The computer
// keeps the volume ceiling and answers any refusal with a sentence, shown as it comes. Names, titles and artists come
// from the speakers and music services: plain text.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';

import { Chip } from '@/components/AllEvents';
import { Icon } from '@/components/Icon';
import { Button, Card, IconButton, T } from '@/components/ui';
import { HttpError, SignedOut, Unreachable } from '@/lib/http';
import type { IconName } from '@/lib/icon-paths';
import {
  NO_FAVORITES, NO_SPEAKERS, POLL_MS, SONOS_OFF, VOLUME_STEP, groupsOf, initialPick, matchFavorites, nextVolume, nowLine,
  orderPicked, readFavorites, readRooms, toggleAction, togglePick, type Favorite, type Room,
} from '@/lib/sonos';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

const OFFLINE = "Your computer can't be reached. Try again when it's back.";
const sentenceOf = (e: unknown, fallback: string): string =>
  e instanceof Unreachable ? OFFLINE : e instanceof HttpError && e.detail ? e.detail : fallback;
const isOff = (e: unknown) => e instanceof HttpError && e.status === 409 && e.detail === 'Sonos is off.';

export function SonosPanel() {
  const t = useTheme();
  const { load, connection, showToast } = useApp();
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [ceiling, setCeiling] = useState(0);
  const [favorites, setFavorites] = useState<Favorite[] | null>(null);
  const [off, setOff] = useState(false);
  const [problem, setProblem] = useState('');
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<Favorite | null>(null);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // 'play', or a room name
  const [message, setMessage] = useState('');
  const [pulling, setPulling] = useState(false);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const seq = useRef(0);
  const online = connection === 'online';

  const readRoomsNow = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const out = readRooms(await load(c => c.request<unknown>('GET', '/sonos/rooms')));
      if (mine !== seq.current) return;
      setRooms(out.rooms);
      setCeiling(out.ceiling);
      setPicked(p => p ?? initialPick(out.rooms));
      setOff(false);
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      if (isOff(e)) setOff(true);
      else setProblem(sentenceOf(e, 'The speakers could not be read.'));
    }
  }, [load]);

  const readFavoritesNow = useCallback(async () => {
    try {
      setFavorites(readFavorites(await load(c => c.request<unknown>('GET', '/sonos/favorites'))));
    } catch (e) {
      if (e instanceof SignedOut) return;
      if (isOff(e)) setOff(true);
      else setProblem(sentenceOf(e, 'The Favorites could not be read.'));
    }
  }, [load]);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    void readRoomsNow();
    void readFavoritesNow();
    return () => setFocused(false);
  }, [readRoomsNow, readFavoritesNow]));

  useEffect(() => {
    const sub = AppState.addEventListener('change', s => setActive(s === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!focused || !active || off) return;
    const timer = setInterval(() => { void readRoomsNow(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [focused, active, off, readRoomsNow]);

  const command = async (key: string, path: string, body: object) => {
    if (busy) return;
    setBusy(key);
    setMessage('');
    seq.current++;
    try {
      const out = await load(c => c.request<{ message?: string }>('POST', path, body));
      if (out?.message) showToast(out.message);
    } catch (e) {
      if (e instanceof SignedOut) return setBusy(null);
      if (isOff(e)) setOff(true);
      else setMessage(sentenceOf(e, 'The speakers did not take that. Try again.'));
    }
    setBusy(null);
    void readRoomsNow();
  };

  const onPull = async () => {
    setPulling(true);
    await Promise.all([readRoomsNow(), readFavoritesNow()]);
    setPulling(false);
  };

  if (off) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16 }} refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPull} />}>
        <T muted>{SONOS_OFF}</T>
      </ScrollView>
    );
  }

  const list = rooms ?? [];
  const groups = groupsOf(list);
  const order = orderPicked(picked ?? [], list);
  const shown = matchFavorites(favorites ?? [], query);
  const canPlay = online && !!chosen && order.length > 0 && !busy;

  return (
    <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPull} />}>
      {!!problem && <T muted>{problem}</T>}
      {!rooms ? (!problem && <T muted>Loading…</T>) : !list.length ? <T muted>{NO_SPEAKERS}</T> : (
        <>
          <T style={{ fontSize: 17, fontWeight: '600' }}>Play a Favorite</T>
          <TextInput value={query} onChangeText={setQuery} placeholder="Search your Favorites" placeholderTextColor={t.muted}
            accessibilityLabel="Search Favorites" autoCorrect={false} returnKeyType="search"
            style={{ height: 44, borderRadius: 6, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, color: t.ink,
              paddingHorizontal: 12, fontSize: 15 }} />
          {!favorites ? <T muted>Loading…</T> : !favorites.length ? <T muted>{NO_FAVORITES}</T> : (
            <Card>
              {shown.slice(0, 50).map((f, i) => {
                const on = chosen?.title === f.title && chosen.kind === f.kind;
                return (
                  <Pressable key={`${f.kind}:${f.title}`} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => setChosen(f)}
                    style={{ minHeight: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12,
                      borderTopWidth: i ? 1 : 0, borderTopColor: t.line, backgroundColor: on ? t.brandTint : undefined }}>
                    <Icon name={on ? 'checkmark_circle' : 'music_note_2'} size={20} color={on ? t.brandText : t.muted} />
                    <Text style={{ flex: 1, fontSize: 15, color: on ? t.brandText : t.ink, fontWeight: on ? '600' : '400' }}>{f.title}</Text>
                  </Pressable>
                );
              })}
              {!shown.length && <T muted style={{ padding: 16 }}>No Favorite matches that.</T>}
            </Card>
          )}
          <T muted style={{ fontSize: 13 }}>On these speakers</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {list.map(r => <Chip key={r.name} label={r.name} on={order.includes(r.name)} onPress={() => setPicked(p => togglePick(p ?? [], r.name))} />)}
          </View>
          <Button label={chosen ? `Play ${chosen.title}` : 'Pick a Favorite'} icon="play" busy={busy === 'play'} disabled={!canPlay}
            onPress={() => chosen && void command('play', '/sonos/play', { rooms: order, name: chosen.title })} />
          {!!message && <T style={{ color: t.dangerText }}>{message}</T>}

          <T style={{ fontSize: 17, fontWeight: '600', paddingTop: 8 }}>Now playing</T>
          {groups.map(g => (
            <Card key={g.lead} style={{ padding: 16, gap: 10 }}>
              <T style={{ fontSize: 16, fontWeight: '600' }}>{g.rooms.map(r => r.name).join(' + ')}</T>
              <T muted>{nowLine(g)}</T>
              <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 16 }}>
                <Control icon="previous_filled" label={`Previous on ${g.lead}`} disabled={!online || !!busy}
                  onPress={() => void command(g.lead, '/sonos/control', { room: g.lead, action: 'previous' })} />
                <Control icon={g.state === 'playing' ? 'pause_filled' : 'play_filled'} label={g.state === 'playing' ? `Pause ${g.lead}` : `Play ${g.lead}`}
                  big disabled={!online || !!busy}
                  onPress={() => void command(g.lead, '/sonos/control', { room: g.lead, action: toggleAction(g.state) })} />
                <Control icon="next_filled" label={`Next on ${g.lead}`} disabled={!online || !!busy}
                  onPress={() => void command(g.lead, '/sonos/control', { room: g.lead, action: 'next' })} />
              </View>
              {g.rooms.map(r => (
                <View key={r.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Icon name="speaker_2" size={18} color={t.muted} />
                  <T style={{ flex: 1 }}>{r.name}</T>
                  {r.volume === null ? <T muted style={{ fontSize: 13 }}>Volume unknown</T> : (
                    <>
                      <IconButton name="subtract" label={`Turn ${r.name} down`} size={40} color={t.ink}
                        onPress={() => { const v = nextVolume(r.volume, -VOLUME_STEP, ceiling); if (v !== null && online && !busy) void command(r.name, '/sonos/volume', { room: r.name, level: v }); }} />
                      <Text style={{ width: 32, textAlign: 'center', fontSize: 15, color: t.ink, fontVariant: ['tabular-nums'] }}>{r.volume}</Text>
                      <IconButton name="add" label={`Turn ${r.name} up`} size={40} color={nextVolume(r.volume, VOLUME_STEP, ceiling) === null ? t.border : t.ink}
                        onPress={() => { const v = nextVolume(r.volume, VOLUME_STEP, ceiling); if (v !== null && online && !busy) void command(r.name, '/sonos/volume', { room: r.name, level: v }); }} />
                    </>
                  )}
                </View>
              ))}
            </Card>
          ))}
          <T muted style={{ fontSize: 13 }}>{`ZenBot keeps every speaker at ${ceiling} or below. Change the limit in Settings > Speakers on your computer.`}</T>
        </>
      )}
    </ScrollView>
  );
}

function Control({ icon, label, onPress, disabled, big }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean; big?: boolean }) {
  const t = useTheme();
  const size = big ? 56 : 44;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: big ? t.brandFill : t.surfaceSubtle, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 })}>
      <Icon name={icon} size={big ? 28 : 22} color={big ? '#fff' : t.ink} />
    </Pressable>
  );
}

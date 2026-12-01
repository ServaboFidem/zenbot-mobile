// Music › This week: the newest weekly digest, one card per album. Listen opens YouTube Music; Want it adds the album
// to the Discogs wantlist through the computer; Pass and I own this teach next week's picks. Opening the tab marks the
// digest read on the computer. A card's words were written by the music librarian or come from Discogs: plain text.
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Image, Linking, RefreshControl, ScrollView, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Button, Card, LinkButton, T } from '@/components/ui';
import { HttpError, SignedOut, Unreachable } from '@/lib/http';
import {
  currentWeekly, emptyLine, listenUrl, metaLine, readCard, readDigests, readStatus, statusLine, wantNote, weekTitle, withCard,
  type AlbumCard, type Digest, type MusicStatus, type Reaction,
} from '@/lib/music';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

const OFFLINE = "Your computer can't be reached. Try again when it's back.";
const sentenceOf = (e: unknown, fallback: string): string =>
  e instanceof Unreachable ? OFFLINE : e instanceof HttpError && e.detail ? e.detail : fallback;

export function MusicWeek() {
  const t = useTheme();
  const { load, connection } = useApp();
  const [digest, setDigest] = useState<Digest | null>(null);
  const [status, setStatus] = useState<MusicStatus | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState('');
  const [pulling, setPulling] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const marked = useRef(new Set<string>());
  const seq = useRef(0);
  const online = connection === 'online';

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [list, st] = await Promise.all([
        load(c => c.request<unknown>('GET', '/music/digests?limit=20')),
        load(c => c.request<unknown>('GET', '/music/status')).catch(() => null),
      ]);
      if (mine !== seq.current) return;
      const d = currentWeekly(readDigests(list));
      setDigest(d);
      if (st) setStatus(readStatus(st));
      setProblem('');
      setLoaded(true);
      if (d && !d.read_at && !marked.current.has(d.id)) {
        marked.current.add(d.id);
        load(c => c.request('POST', `/music/digests/${encodeURIComponent(d.id)}/read`, {})).catch(() => {});
      }
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      setProblem(sentenceOf(e, 'Your music could not be loaded.'));
      setLoaded(true);
    }
  }, [load]);

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const update = (card: AlbumCard) => setDigest(d => (d ? withCard(d, card) : d));

  const run = async (card: AlbumCard, step: () => Promise<string>) => {
    if (busy) return;
    setBusy(card.id);
    setErrors(e => ({ ...e, [card.id]: '' }));
    seq.current++; // a read already out would put the old card back
    const err = await step().catch(e => (e instanceof SignedOut ? '' : sentenceOf(e, 'That did not save. Try again.')));
    if (err) setErrors(x => ({ ...x, [card.id]: err }));
    setBusy(null);
  };

  const react = (card: AlbumCard, reaction: Reaction | null) => run(card, async () => {
    const out = readCard(await load(c => c.request<unknown>('PUT', `/music/cards/${encodeURIComponent(card.id)}/reaction`, { reaction })));
    if (out) update(out);
    return '';
  });

  const want = (card: AlbumCard, on: boolean) => run(card, async () => {
    const out = await load(c => c.request<{ ok?: boolean; error?: string; card?: unknown }>(on ? 'POST' : 'DELETE', `/music/cards/${encodeURIComponent(card.id)}/want`, {}));
    if (!out?.ok) return wantNote(out?.error ?? '');
    const next = readCard(out.card);
    if (next) update(next);
    return '';
  });

  const listen = (card: AlbumCard) => {
    void Linking.openURL(listenUrl(card));
    if (!card.reaction && online) void react(card, 'listened');
  };

  const onPull = async () => { setPulling(true); await refresh(); setPulling(false); };
  const empty = emptyLine(status, digest);

  return (
    <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingBottom: 24 }} refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPull} />}>
      <View style={{ gap: 4 }}>
        <T style={{ fontSize: 22, fontWeight: '600' }}>{weekTitle(digest)}</T>
        <T muted>{digest?.note || 'A few overlooked albums, picked with your collection in mind.'}</T>
      </View>
      {!!status?.focus.length && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <T muted style={{ fontSize: 13 }}>Your focus:</T>
          {status.focus.map(g => (
            <View key={g} style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: t.brandTint }}>
              <Text style={{ fontSize: 12, color: t.brandText }}>{g}</Text>
            </View>
          ))}
        </View>
      )}
      {!!problem && <T muted>{problem}</T>}
      {!online && !!digest && <T muted>Your computer can't be reached. Showing what loaded last.</T>}
      {!loaded ? <T muted>Loading…</T>
        : !digest ? (!problem && <T muted>{empty}</T>)
        : digest.cards.map(card => (
          <AlbumView key={card.id} card={card} busy={busy === card.id} online={online} error={errors[card.id] ?? ''}
            onListen={() => listen(card)} onWant={() => void want(card, true)} onUnwant={() => void want(card, false)}
            onReact={r => void react(card, r)} />
        ))}
      {!!digest && <T muted style={{ fontSize: 13 }}>Listen opens YouTube Music. Your reactions teach next week's picks.</T>}
    </ScrollView>
  );
}

function AlbumView({ card, busy, online, error, onListen, onWant, onUnwant, onReact }: {
  card: AlbumCard; busy: boolean; online: boolean; error: string;
  onListen: () => void; onWant: () => void; onUnwant: () => void; onReact: (r: Reaction | null) => void;
}) {
  const t = useTheme();
  const { client } = useApp();
  const [failed, setFailed] = useState(false);
  const wanted = card.reaction === 'wanted';
  const meta = metaLine(card);
  return (
    <Card style={{ padding: 16, gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ width: 88, height: 88, borderRadius: 6, overflow: 'hidden', backgroundColor: t.surfaceSubtle, alignItems: 'center', justifyContent: 'center' }}>
          {card.cover && client && !failed ? (
            <Image source={{ uri: client.url(card.cover), headers: client.headers() }} style={{ width: 88, height: 88 }}
              accessibilityLabel={`Cover of ${card.album} by ${card.artist}`} onError={() => setFailed(true)} />
          ) : <Icon name="record" size={32} color={t.muted} />}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T muted style={{ fontSize: 13 }}>{card.artist}</T>
          <T style={{ fontSize: 17, fontWeight: '600' }}>{card.album}</T>
          {!!meta && <T muted style={{ fontSize: 13 }}>{meta}</T>}
          {!!card.era && <T muted style={{ fontSize: 12 }}>{card.era}</T>}
        </View>
      </View>
      {!!card.why && <T>{card.why}</T>}
      {card.tracks.length > 0 && (
        <View style={{ gap: 2 }}>
          <T style={{ fontSize: 13, fontWeight: '600' }}>Start with these</T>
          {card.tracks.map((tr, i) => <T key={`${i}-${tr}`} muted>{`${i + 1}. ${tr}`}</T>)}
        </View>
      )}
      {card.shelf.length > 0 && <T muted style={{ fontSize: 13 }}>{`On your shelf: ${card.shelf.join(' · ')}`}</T>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 4 }}>
        <Button label="Listen" icon="play" height={40} onPress={onListen} />
        <Button label={wanted ? 'Wanted' : error ? 'Try again' : 'Want it'} icon={wanted ? 'checkmark' : 'add'} kind="outline" height={40}
          busy={busy} disabled={!online || wanted} onPress={onWant} />
      </View>
      {!card.reaction && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
          <LinkButton label="Pass" color={t.muted} onPress={() => { if (online && !busy) onReact('passed'); }} />
          <LinkButton label="I own this" color={t.muted} onPress={() => { if (online && !busy) onReact('owned'); }} />
        </View>
      )}
      {error ? <T style={{ color: t.dangerText, fontSize: 13 }}>{error}</T> : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <T muted style={{ fontSize: 13, flex: 1 }}>{statusLine(card)}</T>
          {!!card.reaction && online && (
            <LinkButton label="Undo" size={13} onPress={() => { if (!busy) { if (wanted) onUnwant(); else onReact(null); } }} />
          )}
        </View>
      )}
    </Card>
  );
}

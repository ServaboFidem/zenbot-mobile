// One local event from All events: its picture, time, place and description, the listing's own page, and Add to
// calendar. Read from the computer each time it opens (GET /discover/events/{id}). Opening the listing's page and
// coming back asks "Did you sign up?" once. Every text here was written by whoever posted the event: plain, never linked.
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Image, Linking, ScrollView, Text, View } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { ConfirmSheet } from '@/components/Sheet';
import { BackHeader, Button, Card, LinkButton, T } from '@/components/ui';
import { CREDIT, addTimes, listingLink, signupStep, whenLabel, whereLabel, type PoolEvent } from '@/lib/discover';
import { HttpError, SignedOut, Unreachable } from '@/lib/http';
import { MONO, useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useDiscover } from '@/state/discover';

const OFFLINE = "Your computer can't be reached. Try again when it's back.";

export default function DiscoverEvent() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { load, client, connection, showToast } = useApp();
  const { addEvent, stateOf } = useDiscover();
  const [e, setE] = useState<PoolEvent | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  const [pictureFailed, setPictureFailed] = useState(false);
  const pending = useRef<string | null>(null);
  const online = connection === 'online';
  const eventId = String(id);

  useEffect(() => {
    let stop = false;
    load(c => c.request<PoolEvent>('GET', `/discover/events/${encodeURIComponent(eventId)}`))
      .then(got => { if (!stop) setE(got && typeof got === 'object' ? got : null); })
      .catch(err => {
        if (stop || err instanceof SignedOut) return;
        setProblem(err instanceof Unreachable ? OFFLINE : err instanceof HttpError && err.detail ? err.detail : 'This event could not be loaded.');
      });
    return () => { stop = true; };
  }, [load, eventId]);

  // back from the listing's page: ask once
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      if (s !== 'active') return;
      const step = signupStep(pending.current, { type: 'back' });
      pending.current = step.pending;
      if (step.ask) setAsking(true);
    });
    return () => sub.remove();
  }, []);

  if (!e) {
    return (
      <MainScreen>
        <BackHeader />
        <View style={{ padding: 16 }}><T muted>{problem || 'Loading…'}</T></View>
      </MainScreen>
    );
  }

  const state = stateOf(e.id) === 'added' ? 'added' : e.state; // an add made here since the event was read
  const added = state === 'added';
  const times = addTimes(e);
  const link = listingLink(e);
  const where = whereLabel(e);
  const address = typeof e.address === 'string' ? e.address.trim() : '';

  const add = async () => {
    if (busy) return false;
    setBusy(true);
    setError('');
    const why = await addEvent(e.id, e);
    setBusy(false);
    if (why) { setError(why); return false; }
    setE({ ...e, state: 'added' });
    showToast('Added to your calendar.');
    return true;
  };

  const open = () => {
    if (!link.href) return;
    if (!added) pending.current = signupStep(pending.current, { type: 'opened', id: e.id }).pending;
    Linking.openURL(link.href).catch(() => { pending.current = null; });
  };

  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        {!!e.image && !pictureFailed && client && (
          <View style={{ height: 180, borderRadius: 8, overflow: 'hidden', backgroundColor: t.surfaceSubtle }}>
            <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: MONO, fontSize: 12, color: t.muted }}>picture · loads after text</Text>
            </View>
            <Image source={{ uri: client.url(e.image), headers: client.headers() }} style={{ width: '100%', height: '100%' }}
              resizeMode="cover" accessibilityIgnoresInvertColors onError={() => setPictureFailed(true)} />
          </View>
        )}
        <T style={{ fontSize: 26, fontWeight: '600' }}>{e.name}</T>
        <Card style={{ gap: 8, padding: 16 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: t.brandText }}>{whenLabel(e)}</Text>
          {!!where && <T>{where}</T>}
          {!!address && address !== where && <T muted>{address}</T>}
          {!!e.category_names?.length && <T muted>{e.category_names.join(', ')}</T>}
          {state === 'recommended' && <Text style={{ fontSize: 13, color: t.brandText }}>★ Recommended for you</Text>}
        </Card>
        {!!e.summary && <T selectable>{e.summary}</T>}
        {!!error && <T style={{ color: t.dangerText }}>{error}</T>}
        <View style={{ gap: 8 }}>
          {added ? (
            <View style={{ height: 48, borderRadius: 6, backgroundColor: t.successTint, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: t.successText, fontSize: 15, fontWeight: '600' }}>✓ On your calendar</Text>
            </View>
          ) : (
            <Button label="Add to calendar" busy={busy} disabled={!online || !times} onPress={() => void add()} />
          )}
          {!!link.href && <Button label={link.label} kind="outline" icon="open" onPress={open} />}
          {!added && !times && <T muted>This listing's time can't be read, so it can't go on your calendar.</T>}
          {!added && !!times && !online && <T muted>Adding needs your computer.</T>}
        </View>
        {e.source === 'findlocal' && <LinkButton label={CREDIT.text} size={13} color={t.muted} onPress={() => Linking.openURL(CREDIT.href).catch(() => {})} />}
      </ScrollView>
      <ConfirmSheet
        visible={asking && !added}
        title={`Did you sign up for ${e.name}?`}
        body={times ? 'If you did, it can go on your calendar.' : "This listing's time can't be read, so it can't go on your calendar."}
        confirm="Yes, add it" danger={false} cancel="Not yet" busy={busy}
        onConfirm={() => { if (online && times) void add().then(ok => { if (ok) setAsking(false); }); }}
        onCancel={() => setAsking(false)} />
    </MainScreen>
  );
}

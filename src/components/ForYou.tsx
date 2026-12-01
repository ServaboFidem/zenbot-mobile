// For you: the scout's newest picks, as cards. Each card's picture, time, place and the scout's "Why"; the listing's
// own page; Add to calendar; Not for me. Opening a listing's page and coming back asks "Did you sign up?" once. Every
// text on a card was written by whoever posted the event, or by the scout about it: shown as plain text, never linked.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Image, Linking, RefreshControl, ScrollView, Text, View } from 'react-native';

import { ConfirmSheet } from '@/components/Sheet';
import { Button, Card as Box, LinkButton, T } from '@/components/ui';
import {
  CREDIT, NOT_SET_UP, addTimes, canRun, listingLink, needsCredit, pickedLine, refreshNotice, shownCards, signupStep, whenLabel, whereLabel,
  type Card,
} from '@/lib/discover';
import { MONO, useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useDiscover } from '@/state/discover';

export function ForYou() {
  const t = useTheme();
  const { connection, showToast } = useApp();
  const d = useDiscover();
  const [pulling, setPulling] = useState(false);
  const [runError, setRunError] = useState('');
  const [busy, setBusy] = useState<string | null>(null); // the card an action is running on
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<Card | null>(null);
  const pending = useRef<string | null>(null);
  const online = connection === 'online';
  const { reload } = d;

  useFocusEffect(useCallback(() => { reload().catch(() => {}); }, [reload]));

  const cards = shownCards(d.digest);
  const cardsNow = useRef<Card[]>(cards);
  useEffect(() => { cardsNow.current = cards; });

  // back from a listing's page: ask once about the card whose page was opened, while it is still new
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      if (s !== 'active') return;
      const step = signupStep(pending.current, { type: 'back' });
      pending.current = step.pending;
      const card = step.ask ? cardsNow.current.find(c => c.id === step.ask && c.state === 'new') : undefined;
      if (card) setAsking(card);
    });
    return () => sub.remove();
  }, []);

  const act = async (card: Card, what: 'add' | 'dismiss') => {
    if (busy) return;
    setBusy(card.id);
    setErrors(e => ({ ...e, [card.id]: '' }));
    const problem = what === 'add' ? await d.addCard(card) : await d.dismiss(card);
    setBusy(null);
    if (problem) setErrors(e => ({ ...e, [card.id]: problem }));
    else if (what === 'add') showToast('Added to your calendar.');
    return problem;
  };

  const open = (card: Card) => {
    const link = listingLink(card);
    if (!link.href) return;
    pending.current = signupStep(pending.current, { type: 'opened', id: card.id }).pending;
    Linking.openURL(link.href).catch(() => { pending.current = null; });
  };

  const findNow = async () => {
    setRunError('');
    const problem = await d.run();
    if (problem) setRunError(problem);
  };

  const onPull = async () => {
    setPulling(true);
    await reload().catch(() => {});
    setPulling(false);
  };

  const s = d.status;
  const notice = refreshNotice(s);
  const picked = pickedLine(d.digest);
  const offer = canRun(s, online, d.looking);

  return (
    <ScrollView contentContainerStyle={{ gap: 16, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 24 }}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPull} />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <T style={{ fontSize: 17, fontWeight: '600' }}>Your recommendations</T>
          {!!picked && <T muted style={{ fontSize: 13 }}>{picked}</T>}
        </View>
        {s?.set_up && (
          <Button label={d.looking ? 'Looking…' : 'Find events now'} kind="outline" height={40} busy={d.looking}
            disabled={!offer} onPress={() => void findNow()} />
        )}
      </View>

      {!!runError && <T style={{ color: t.dangerText }}>{runError}</T>}
      {d.looking && <T muted>Looking for events… this can take a few minutes.</T>}
      {!d.looking && !!d.lookNotice && <T muted>{d.lookNotice}</T>}
      {!!notice && <T muted>{notice}</T>}
      {!online && d.loaded && <T muted>Your computer can't be reached. Showing what loaded last.</T>}

      {!d.loaded ? <T muted>Loading…</T>
        : !s ? <T muted>{d.error || 'Your recommendations have not loaded yet.'}</T>
        : !s.set_up ? <T muted>{NOT_SET_UP}</T>
        : !d.digest || !d.digest.cards.length ? (!d.looking && <T muted>No picks yet. Find events now asks the scout for some.</T>)
        : !cards.length ? <T muted>You have dealt with every pick this week.</T>
        : cards.map(c => (
          <PickCard key={c.id} card={c} online={online} busy={busy === c.id} error={errors[c.id] ?? ''}
            onOpen={() => open(c)} onAdd={() => void act(c, 'add')} onDismiss={() => void act(c, 'dismiss')} />
        ))}

      {needsCredit(cards) && <LinkButton label={CREDIT.text} size={13} color={t.muted} onPress={() => Linking.openURL(CREDIT.href).catch(() => {})} />}

      <ConfirmSheet
        visible={!!asking}
        title={asking ? `Did you sign up for ${asking.name}?` : ''}
        body={asking && !addTimes(asking) ? "This listing's time can't be read, so it can't go on your calendar." : 'If you did, it can go on your calendar.'}
        confirm="Yes, add it" danger={false} cancel="Not yet" busy={!!asking && busy === asking.id}
        other={asking ? { label: 'Not for me', onPress: () => { const c = asking; void act(c, 'dismiss').then(p => { if (!p) setAsking(null); }); } } : undefined}
        onConfirm={() => { const c = asking; if (c && online && addTimes(c)) void act(c, 'add').then(p => { if (!p) setAsking(null); }); }}
        onCancel={() => setAsking(null)} />
    </ScrollView>
  );
}

function PickCard({ card, online, busy, error, onOpen, onAdd, onDismiss }: {
  card: Card; online: boolean; busy: boolean; error: string; onOpen: () => void; onAdd: () => void; onDismiss: () => void;
}) {
  const t = useTheme();
  const { client } = useApp();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const link = listingLink(card);
  const where = whereLabel(card);
  const added = card.state === 'added';
  const canAdd = !!addTimes(card);
  return (
    <Box>
      {!!card.image && !failed && client && (
        <View style={{ height: 150, backgroundColor: t.surfaceSubtle }}>
          {!loaded && (
            <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: MONO, fontSize: 12, color: t.muted }}>picture · loads after text</Text>
            </View>
          )}
          <Image source={{ uri: client.url(card.image), headers: client.headers() }} style={{ width: '100%', height: '100%' }}
            resizeMode="cover" accessibilityIgnoresInvertColors onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
        </View>
      )}
      <View style={{ padding: 16, gap: 6 }}>
        <T style={{ fontSize: 17, fontWeight: '600' }}>{card.name}</T>
        <Text style={{ fontSize: 15, fontWeight: '600', color: t.brandText }}>{whenLabel(card)}</Text>
        {!!where && <T muted>{where}</T>}
        {!!card.why && <T><Text style={{ fontWeight: '600' }}>Why: </Text>{card.why}</T>}
        {!!error && <T style={{ color: t.dangerText }}>{error}</T>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 8 }}>
          {!!link.href && <Button label={link.label} kind="outline" icon="open" height={40} onPress={onOpen} />}
          {added ? (
            <View style={{ height: 40, paddingHorizontal: 14, borderRadius: 6, backgroundColor: t.successTint, justifyContent: 'center' }}>
              <Text style={{ color: t.successText, fontSize: 15, fontWeight: '600' }}>✓ Added</Text>
            </View>
          ) : (
            <Button label="Add to calendar" height={40} busy={busy} disabled={!online || !canAdd} onPress={onAdd} />
          )}
        </View>
        {!added && (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <T muted style={{ fontSize: 13, flex: 1 }}>
              {!canAdd ? "This listing's time can't be read." : !online ? 'Adding needs your computer.' : ''}
            </T>
            {online && <LinkButton label="Not for me" color={t.muted} onPress={() => { if (!busy) onDismiss(); }} />}
          </View>
        )}
      </View>
    </Box>
  );
}

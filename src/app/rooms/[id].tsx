// A room: the current conversation's posts (yours on the right, each bot's reply as a chat reply with what it
// attached), who is working, and a Post box with the members as @ chips. Read every 2 s while a bot works and every
// 10 s otherwise. The menu switches or starts a conversation, edits the members, archives and deletes. A bot's
// step-by-step activity stays on the computer; an approval it waits on shows here and opens the approval.
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AttachmentView } from '@/components/AttachmentView';
import { Icon } from '@/components/Icon';
import { Markdown } from '@/components/Markdown';
import { MainScreen, SpinnerRing } from '@/components/overlays';
import { ChoiceSheet, ConfirmSheet } from '@/components/Sheet';
import { OFFLINE } from '@/components/settings';
import { BotTile, IconButton, T } from '@/components/ui';
import { HttpError, SignedOut, Unreachable } from '@/lib/http';
import {
  POLL_BUSY_MS, POLL_IDLE_MS, conversationLabel, floorLine, membersLine, nameOf, postTime, readRoom, refusalText, withMention,
  type Room, type RoomPost,
} from '@/lib/rooms';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useChat } from '@/state/chat';

const sentenceOf = (e: unknown, fallback: string): string =>
  e instanceof Unreachable ? OFFLINE : e instanceof HttpError && e.detail ? refusalText(e.detail) : fallback;

type Sheet = 'menu' | 'conversations' | 'delete' | null;

export default function RoomScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { load, connection, approvals, client, showToast } = useApp();
  const { bots, loadBots } = useChat();
  const [room, setRoom] = useState<Room | null>(null);
  const [gone, setGone] = useState(false);
  const [problem, setProblem] = useState('');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [focused, setFocused] = useState(false);
  const seq = useRef(0);
  const scroll = useRef<ScrollViewInstance>(null);
  const online = connection === 'online';
  const path = `/rooms/${encodeURIComponent(id)}`;

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const r = readRoom(await load(c => c.request<unknown>('GET', `${path}/turn`)));
      if (mine !== seq.current) return;
      setRoom(r);
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      if (e instanceof HttpError && e.status === 404) setGone(true);
      setProblem(sentenceOf(e, 'This room could not be loaded.'));
    }
  }, [load, path]);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    setError('');
    void refresh();
    if (!bots.length) loadBots().catch(() => {});
    return () => setFocused(false);
  }, [refresh, bots.length, loadBots]));

  const working = !!room?.speaking;
  useEffect(() => {
    if (!focused || gone) return;
    const timer = setInterval(() => { void refresh(); }, working ? POLL_BUSY_MS : POLL_IDLE_MS);
    return () => clearInterval(timer);
  }, [focused, gone, working, refresh]);

  const count = room?.posts.length ?? 0;
  useEffect(() => { setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50); }, [count, working]);

  // One change at a time; each answer is the room as it is now, and a read under way is dropped.
  const act = async (fn: () => Promise<unknown>, fallback: string, done?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError('');
    seq.current++;
    let ok = false;
    try {
      const r = readRoom(await fn());
      if (r) setRoom(r);
      if (done) showToast(done);
      ok = true;
    } catch (e) {
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, fallback));
    }
    setBusy(false);
    return ok;
  };

  const post = async () => {
    const text = draft.trim();
    if (!text || posting || !online) return;
    setPosting(true);
    setError('');
    try {
      await load(c => c.request('POST', `${path}/posts`, { text, reply_to: null, author: 'user' }));
      setDraft('');
    } catch (e) {
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'That was not posted. Try again.'));
    }
    setPosting(false);
    void refresh();
  };

  const switchTo = (convId: string | null) => {
    setSheet(null);
    void act(() => load(c => (convId
      ? c.request('POST', `${path}/conversations/${encodeURIComponent(convId)}/current`, {})
      : c.request('POST', `${path}/conversations`, {}))), 'That conversation could not be opened.', convId ? undefined : 'A new conversation started.');
  };

  const archive = () => {
    if (!room) return;
    setSheet(null);
    void act(() => load(c => c.request('PUT', `${path}/archived`, { archived: !room.archived })), 'That did not work. Try again.',
      room.archived ? 'Back with your rooms.' : 'Archived.');
  };

  const remove = async () => {
    if (busy || !room) return;
    setBusy(true);
    try {
      await load(c => c.request('DELETE', path));
      setSheet(null);
      showToast(`${room.name} deleted.`);
      router.back();
    } catch (e) {
      setSheet(null);
      if (e instanceof HttpError && e.status === 404) { router.back(); return; }
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'That did not delete. Try again.'));
    }
    setBusy(false);
  };

  const waiting = room?.session ? approvals.find(a => a.session_id === room.session) : undefined;
  const headers = client?.headers() ?? {};
  const url = (p: string) => client?.url(p) ?? '';
  const convs = room?.conversations ?? [];

  return (
    <MainScreen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 4, paddingRight: 4, minHeight: 56, borderBottomWidth: 1, borderBottomColor: t.line }}>
        <IconButton name="chevron_left" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/rooms'))} />
        <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: t.brandTint, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="people_community" size={18} color={t.brandText} />
        </View>
        <View style={{ flex: 1 }}>
          <T style={{ fontWeight: '600' }} numberOfLines={1}>{room?.name ?? 'Room'}</T>
          <T muted style={{ fontSize: 12 }} numberOfLines={1}>{room ? membersLine(room, bots) : ''}</T>
        </View>
        {!!room && <IconButton name="more_horizontal" label="Room options" onPress={() => setSheet('menu')} />}
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView ref={scroll} contentContainerStyle={{ gap: 16, padding: 16 }} keyboardShouldPersistTaps="handled">
          {!!problem && <T muted>{problem}</T>}
          {!online && !!room && <T muted>{OFFLINE}</T>}
          {!room ? (!problem && <T muted>Loading…</T>) : (
            <>
              {(room.topic || room.archived) && (
                <T muted style={{ fontSize: 13 }}>{[room.archived ? 'Archived' : '', room.topic].filter(Boolean).join(' · ')}</T>
              )}
              {!room.posts.length && !working && (
                <View style={{ gap: 8, paddingVertical: 32, paddingHorizontal: 8, alignItems: 'center' }}>
                  <T style={{ fontSize: 18, fontWeight: '600' }}>Start the conversation</T>
                  <T muted style={{ textAlign: 'center' }}>Post to the room, or mention a bot with @ to ask it. One bot holds the floor at a time.</T>
                </View>
              )}
              {room.posts.map(p => (
                <PostView key={p.id} p={p} roomId={room.id} name={nameOf(bots, p.author)} headers={headers} url={url} />
              ))}
              {working && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <SpinnerRing color={t.brandText} />
                  <T muted style={{ fontSize: 14 }}>{floorLine(room, bots)}</T>
                </View>
              )}
              {waiting && (
                <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/approval/[id]', params: { id: waiting.id } })}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 8, backgroundColor: t.warningTint, borderWidth: 1, borderColor: t.warningText }}>
                  <Icon name="shield_checkmark" color={t.warningText} />
                  <View style={{ flex: 1 }}>
                    <T style={{ fontWeight: '600', fontSize: 14 }}>Waiting on your approval</T>
                    <T muted style={{ fontSize: 14 }} numberOfLines={2}>{`${nameOf(bots, room.speaking)}: ${waiting.title || 'an action'}`}</T>
                  </View>
                  <T style={{ fontWeight: '600', fontSize: 14 }}>Review</T>
                </Pressable>
              )}
            </>
          )}
          {!!error && <T style={{ color: t.dangerText, fontSize: 14 }}>{error}</T>}
        </ScrollView>

        {!!room && !gone && (
          <View style={{ borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.canvas, paddingHorizontal: 12, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 8) + 8, gap: 8 }}>
            {!working && <T muted style={{ fontSize: 12 }}>{floorLine(room, bots)}</T>}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }}>
              {room.members.map(m => (
                <Pressable key={m} accessibilityRole="button" accessibilityLabel={`Mention ${nameOf(bots, m)}`} onPress={() => setDraft(d => withMention(d, m))}
                  style={{ height: 30, paddingHorizontal: 10, borderRadius: 15, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, justifyContent: 'center' }}>
                  <Text style={{ fontSize: 13, color: t.ink }}>{`@${nameOf(bots, m)}`}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
              <TextInput value={draft} onChangeText={setDraft} multiline placeholder={`Post to ${room.name}`} placeholderTextColor={t.muted}
                accessibilityLabel={`Post to ${room.name}`}
                style={{ flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 22, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, color: t.ink, fontSize: 16 }} />
              <IconButton name="send_filled" label="Post" color={draft.trim() && online ? t.onFill : t.muted}
                onPress={() => void post()} style={{ backgroundColor: draft.trim() && online ? t.brandFill : t.surfaceSubtle }} />
            </View>
          </View>
        )}
      </KeyboardAvoidingView>

      <ChoiceSheet visible={sheet === 'menu'} title={room?.name ?? 'Room'} onCancel={() => setSheet(null)} choices={[
        { key: 'convs', label: 'Conversations', note: working ? 'Wait for the bot to finish first.' : `${convs.length} in this room`,
          disabled: working || !online, onPress: () => setSheet('conversations') },
        { key: 'members', label: 'Members', note: room ? membersLine(room, bots) : '', disabled: !online,
          onPress: () => { setSheet(null); router.push({ pathname: '/rooms/edit', params: { id } }); } },
        { key: 'archive', label: room?.archived ? 'Unarchive' : 'Archive', disabled: !online || busy, onPress: archive },
        { key: 'delete', label: 'Delete room', danger: true, disabled: !online || working,
          note: working ? 'Wait for the bot to finish first.' : undefined, onPress: () => setSheet('delete') },
      ]} />
      <ChoiceSheet visible={sheet === 'conversations'} title="Conversations" onCancel={() => setSheet(null)} choices={[
        { key: 'new', label: 'New conversation', note: 'Same bots, no posts yet', onPress: () => switchTo(null) },
        ...convs.map((c, i) => ({
          key: c.id, label: conversationLabel(c, i, convs.length), current: c.id === room?.conversation_id,
          note: `${c.posts} ${c.posts === 1 ? 'post' : 'posts'}${c.updated_at ? ` · ${postTime(c.updated_at)}` : ''}`,
          onPress: () => (c.id === room?.conversation_id ? setSheet(null) : switchTo(c.id)),
        })),
      ]} />
      <ConfirmSheet visible={sheet === 'delete'} title={`Delete ${room?.name ?? 'this room'}?`}
        body="Its posts and conversations go too. This cannot be undone." confirm="Delete" busy={busy}
        onConfirm={() => void remove()} onCancel={() => { if (!busy) setSheet(null); }} />
    </MainScreen>
  );
}

function PostView({ p, roomId, name, headers, url }: {
  p: RoomPost; roomId: string; name: string; headers: Record<string, string>; url: (path: string) => string;
}) {
  const t = useTheme();
  if (p.author === 'user') {
    return (
      <View style={{ alignSelf: 'flex-end', maxWidth: '82%', paddingVertical: 10, paddingHorizontal: 14, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomRightRadius: 4, borderBottomLeftRadius: 18, backgroundColor: t.brandFill }}>
        <Text selectable style={{ color: t.onFill, fontSize: 15 }}>{p.text}</Text>
      </View>
    );
  }
  return (
    <View style={{ gap: 8, maxWidth: '94%' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <BotTile name={name} size={24} />
        <T style={{ fontWeight: '600', fontSize: 14 }}>{name}</T>
        <T muted style={{ fontSize: 12 }}>{postTime(p.at)}</T>
      </View>
      {!!p.text && <Markdown text={p.text} />}
      {p.attachments.map(a => (
        <AttachmentView key={a.id} a={a} who={name} headers={headers} url={url}
          src={`/rooms/${encodeURIComponent(roomId)}/attachments/${encodeURIComponent(a.id)}`} />
      ))}
    </View>
  );
}

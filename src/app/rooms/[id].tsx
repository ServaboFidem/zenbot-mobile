// A room: the current conversation's posts (yours on the right, each bot's reply as a chat reply with what it
// attached), the working bot's turn live (its steps, text, pause and approval), a row with its Stop button above the
// Post box, and the members as @ chips. A bot's post can be replied to and its question form answered. The view keeps
// to the end of a live turn until the owner scrolls up.
// The room is read every 2 s while a bot works and every 10 s otherwise; the turn comes from its session's stream. The
// menu switches or starts a conversation, edits the members, archives and deletes.
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AttachmentView } from '@/components/AttachmentView';
import { ConversationDock } from '@/components/ConversationDock';
import { CopyButton } from '@/components/CopyButton';
import { Icon } from '@/components/Icon';
import { LiveView, type Acted } from '@/components/LiveView';
import { Markdown } from '@/components/Markdown';
import { MainScreen, SpinnerRing } from '@/components/overlays';
import { QuestionFormCard, answeredLine } from '@/components/QuestionFormCard';
import { ChoiceSheet, ConfirmSheet } from '@/components/Sheet';
import { OFFLINE } from '@/components/settings';
import { BotTile, IconButton, T } from '@/components/ui';
import { describe, pendingOf } from '@/lib/approvals';
import { emptyLive, followsEnd, shownText } from '@/lib/chat';
import { newRoomBotPosts } from '@/lib/conversationMode';
import { HttpError, SignedOut, Unreachable } from '@/lib/http';
import {
  NOBODY_ANSWERS, POLL_BUSY_MS, POLL_IDLE_MS, answerers, closedNote, conversationLabel, fallbackApproval, floorLine, formAnswer,
  keptStop, membersLine, nameOf, postText, postTime, readRoom, refusalText, replyBar, replyLine, stopMark, stopPhase, stoppedLine,
  turnLine, withMention,
  type BotLike, type Room, type RoomPost, type StopMark,
} from '@/lib/rooms';
import { quietPass } from '@/lib/roomTurn';
import { pauseActions, type PauseAction } from '@/lib/sessions';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';
import { useChat } from '@/state/chat';
import { useConversationMode } from '@/state/conversationMode';
import { useRoomTurn } from '@/state/roomTurn';
import { useSpeech } from '@/state/speech';

const sentenceOf = (e: unknown, fallback: string): string =>
  e instanceof Unreachable ? OFFLINE : e instanceof HttpError && e.detail ? refusalText(e.detail) : fallback;

type Sheet = 'menu' | 'conversations' | 'delete' | null;

export default function RoomScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { load, connection, approvals, client, showToast } = useApp();
  const { bots, loadBots } = useChat();
  const speech = useSpeech();
  const [room, setRoom] = useState<Room | null>(null);
  const [lastSpokenBot, setLastSpokenBot] = useState('');
  const seenPosts = useRef<Set<string>>(new Set());
  const [gone, setGone] = useState(false);
  const [problem, setProblem] = useState('');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [replyId, setReplyId] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [focused, setFocused] = useState(false);
  const [stopped, setStopped] = useState<StopMark | null>(null);
  const [stopping, setStopping] = useState(false);
  const seq = useRef(0);
  const scroll = useRef<ScrollViewInstance>(null);
  const end = useRef({ follow: true, y: 0 }); // whether new text scrolls the room, and where it was scrolled to last
  const online = connection === 'online';
  const path = `/rooms/${encodeURIComponent(id)}`;

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const r = readRoom(await load(c => c.request<unknown>('GET', `${path}/turn`)));
      if (mine !== seq.current) return;
      setRoom(r);
      if (r) setStopped(s => keptStop(s, r)); // once gone, the line does not come back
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
    // read each time: the line about who answers must not judge by an old list
    loadBots().catch(() => {});
    return () => setFocused(false);
  }, [refresh, loadBots]));

  const working = !!room?.speaking;
  useEffect(() => {
    if (!focused || gone) return;
    const timer = setInterval(() => { void refresh(); }, working ? POLL_BUSY_MS : POLL_IDLE_MS);
    return () => clearInterval(timer);
  }, [focused, gone, working, refresh]);

  // One change at a time; each answer is the room as it is now, and a read under way is dropped.
  const act = async (fn: () => Promise<unknown>, fallback: string, done?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError('');
    seq.current++;
    let ok = false;
    try {
      const r = readRoom(await fn());
      if (r) {
        setRoom(r);
        setStopped(s => keptStop(s, r));
      }
      if (done) showToast(done);
      ok = true;
    } catch (e) {
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, fallback));
    }
    setBusy(false);
    return ok;
  };

  // Throws when the post did not go, so that a form's card can be sent again; the error line says why.
  const post = async (text: string, replyTo: string | null) => {
    setPosting(true);
    setError('');
    end.current.follow = true; // the owner's own post is followed to the end
    try {
      await load(c => c.request('POST', `${path}/posts`, { text, reply_to: replyTo, author: 'user' }));
    } catch (e) {
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'That was not posted. Try again.'));
      setPosting(false);
      void refresh();
      throw e;
    }
    setPosting(false);
    void refresh();
  };

  // The post being replied to, while it is one of the conversation's: another conversation's posts never match.
  const replyTo = room?.posts.find(p => p.id === replyId) ?? null;
  const nobody = !!room && !posting && !!draft.trim() && bots.length > 0 && !answerers(room, bots, draft, replyTo?.id ?? null).length;

  const submit = async () => {
    const text = draft.trim();
    if (!text || posting || !online) return;
    try {
      await post(text, replyTo?.id ?? null);
    } catch {
      return; // the draft and the reply stay
    }
    setDraft('');
    setReplyId(null);
  };

  const switchTo = (convId: string | null) => {
    setSheet(null);
    void act(() => load(c => (convId
      ? c.request('POST', `${path}/conversations/${encodeURIComponent(convId)}/current`, {})
      : c.request('POST', `${path}/conversations`, {}))), 'That conversation could not be opened.', convId ? undefined : 'A new conversation started.')
      .then(ok => { if (ok) setReplyId(null); }); // a reply does not wait for the conversation to come back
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

  const { live, act: turnAction } = useRoomTurn(room?.session ?? '', refresh);
  const speaker = room ? nameOf(bots, room.speaking) : '';
  // Until the turn's stream has shown anything, the approvals list may be the first to know of a request.
  const listed = fallbackApproval(pendingOf(approvals), room?.session ?? '', live);
  const merged = listed ? { ...(live ?? emptyLive()), approvalId: listed.id } : live;
  const shown = merged && room ? quietPass(merged, room.speaking, room.lead) : merged;
  const phase = room ? stopPhase(stopped, room) : null;
  // a paused card with its own Stop leaves no need for the screen's; a stopping turn shows no card
  const cardStops = phase !== 'stopping' && !!live && pauseActions(live).some(a => a.key === 'stop');
  // a turn already stopped stays on screen until its end is read: it is not stopped twice
  const stopOff = stopping || !online || phase === 'stopping';

  const toEnd = () => setTimeout(() => { if (end.current.follow) scroll.current?.scrollToEnd({ animated: true }); }, 50);
  const count = room?.posts.length ?? 0;
  const textLength = shown ? shownText(shown).length : 0;
  useEffect(() => { end.current.follow = true; }, [room?.conversation_id]);
  useEffect(() => { toEnd(); }, [room?.conversation_id, count, working, textLength, shown?.steps.length, shown?.approvalId, shown?.paused, phase]);

  const convo = useConversationMode({
    busy: working || posting,
    waitingApproval: !!shown?.approvalId,
    onTranscript: async text => {
      if (!online) return;
      try {
        await post(text, replyTo?.id ?? null);
        setReplyId(null);
      } catch {
        // error line shows above the dock
      }
    },
  });

  const startConversation = async () => {
    seenPosts.current = new Set((room?.posts ?? []).map(p => p.id));
    setLastSpokenBot('');
    await convo.enter();
  };

  useEffect(() => {
    if (!convo.active || !room) return;
    const fresh = newRoomBotPosts(seenPosts.current, room.posts);
    if (!fresh.length) return;
    for (const p of fresh) {
      seenPosts.current.add(p.id);
      const who = nameOf(bots, p.author);
      setLastSpokenBot(who);
      const text = postText(p, room.lead);
      if (text.trim()) void speech.speakRoomPost(who, text);
    }
  }, [convo.active, room, bots, speech]);

  const onTurn = async (key: PauseAction): Promise<Acted> => {
    const mark = key === 'stop' && room ? stopMark(room, speaker) : null;
    const did = await turnAction(key);
    if (did.ok && mark) setStopped(mark);
    return did;
  };

  const stop = async () => {
    setStopping(true);
    setError('');
    const did = await onTurn('stop');
    if (!did.ok) setError(did.line);
    setStopping(false);
  };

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
        <ScrollView ref={scroll} contentContainerStyle={{ gap: 16, padding: 16 }} keyboardShouldPersistTaps="handled" scrollEventThrottle={16}
          onScroll={({ nativeEvent: { contentOffset: { y }, layoutMeasurement, contentSize } }) => {
            end.current = { follow: followsEnd(end.current.follow, end.current.y, { y, height: layoutMeasurement.height, content: contentSize.height }), y };
          }}>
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
                <PostView key={p.id} p={p} room={room} bots={bots} headers={headers} url={url} live={!working && online}
                  closed={closedNote(working, online, OFFLINE)}
                  onReply={() => setReplyId(p.id)} onAnswer={text => post(text, p.id).then(refresh)} />
              ))}
              {!!stopped && phase === 'stopped' && <T muted style={{ fontSize: 14 }}>{stoppedLine(stopped.name)}</T>}
              {!!room.session && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <BotTile name={speaker} size={24} />
                  <T style={{ fontWeight: '600', fontSize: 14 }}>{speaker}</T>
                </View>
              )}
              {working && !room.session && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <SpinnerRing color={t.brandText} />
                  <T muted style={{ fontSize: 14 }}>{floorLine(room, bots)}</T>
                </View>
              )}
              {!!room.session && !!shown && (
                <LiveView key={room.session} live={shown} botName={speaker} onAction={onTurn} stopping={phase === 'stopping'}
                  what={id => { const a = approvals.find(y => y.id === id); return a ? describe(a).what : 'is waiting on your approval.'; }} />
              )}
            </>
          )}
          {!!error && <T style={{ color: t.dangerText, fontSize: 14 }}>{error}</T>}
        </ScrollView>

        {!!room && !gone && (
          <View style={{ borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.canvas, paddingHorizontal: 12, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 8) + 8, gap: 8 }}>
            {!!room.session && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <T muted style={{ flex: 1, fontSize: 14 }} numberOfLines={1}>{turnLine(room, bots, phase)}</T>
                {!cardStops && (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Stop ${speaker}`} accessibilityState={{ disabled: stopOff }}
                    disabled={stopOff} onPress={() => void stop()}
                    style={{ height: 44, paddingHorizontal: 24, borderRadius: 6, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, alignItems: 'center', justifyContent: 'center', opacity: stopOff ? 0.5 : 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: '600', color: t.ink }}>Stop</Text>
                  </Pressable>
                )}
              </View>
            )}
            {convo.active ? (
              <ConversationDock
                phase={convo.phase}
                speakerName={speaker || lastSpokenBot || room.name}
                error={convo.error}
                lastHeard={convo.lastHeard}
                muted={convo.muted}
                onToggleMute={convo.toggleMute}
                onInterrupt={convo.interrupt}
                onExit={convo.exit}
              />
            ) : (
              <>
                {!working && <T muted style={{ fontSize: 12 }}>{floorLine(room, bots)}</T>}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }}>
                  {room.members.map(m => (
                    <Pressable key={m} accessibilityRole="button" accessibilityLabel={`Mention ${nameOf(bots, m)}`} onPress={() => setDraft(d => withMention(d, m))}
                      style={{ height: 30, paddingHorizontal: 10, borderRadius: 15, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, justifyContent: 'center' }}>
                      <Text style={{ fontSize: 13, color: t.ink }}>{`@${nameOf(bots, m)}`}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                {!!replyTo && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <T muted style={{ flex: 1, fontSize: 13 }} numberOfLines={1}>{replyBar(bots, replyTo)}</T>
                    <IconButton name="dismiss" label="Cancel reply" size={36} color={t.muted} onPress={() => setReplyId(null)} />
                  </View>
                )}
                {nobody && <Text accessibilityLiveRegion="polite" style={{ color: t.muted, fontSize: 13 }}>{NOBODY_ANSWERS}</Text>}
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                  <TextInput value={draft} onChangeText={setDraft} multiline placeholder={`Post to ${room.name}`} placeholderTextColor={t.muted}
                    accessibilityLabel={`Post to ${room.name}`}
                    style={{ flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 22, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, color: t.ink, fontSize: 16 }} />
                  {convo.supported && !draft.trim() && (
                    <IconButton
                      name="mic"
                      label="Start conversation mode"
                      color={convo.ready ? t.ink : t.muted}
                      onPress={() => void startConversation()}
                      style={{ borderWidth: 1, borderColor: t.border, backgroundColor: t.surface }}
                    />
                  )}
                  <IconButton name="send_filled" label="Post" color={draft.trim() && online ? t.onFill : t.muted}
                    onPress={() => void submit()} style={{ backgroundColor: draft.trim() && online ? t.brandFill : t.surfaceSubtle }} />
                </View>
              </>
            )}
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

function PostView({ p, room, bots, headers, url, live, closed, onReply, onAnswer }: {
  p: RoomPost; room: Room; bots: BotLike[]; headers: Record<string, string>; url: (path: string) => string;
  live: boolean; closed?: string; onReply: () => void; onAnswer: (text: string) => Promise<void>;
}) {
  const t = useTheme();
  const name = nameOf(bots, p.author);
  const answering = replyLine(room, bots, p);
  const answeringLine = !!answering && <T muted style={{ fontSize: 13 }} numberOfLines={1}>{answering}</T>;
  if (p.author === 'user') {
    return (
      <View style={{ alignSelf: 'flex-end', alignItems: 'flex-end', maxWidth: '82%', gap: 4 }}>
        {answeringLine}
        <View style={{ paddingVertical: 10, paddingHorizontal: 14, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomRightRadius: 4, borderBottomLeftRadius: 18, backgroundColor: t.brandFill }}>
          <Text selectable style={{ color: t.onFill, fontSize: 15 }}>{p.text}</Text>
        </View>
      </View>
    );
  }
  const text = postText(p, room.lead);
  return (
    <View style={{ gap: 8, maxWidth: '94%' }}>
      {answeringLine}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <BotTile name={name} size={24} />
        <T style={{ fontWeight: '600', fontSize: 14 }}>{name}</T>
        <T muted style={{ fontSize: 12 }}>{postTime(p.at)}</T>
      </View>
      {!!text && (
        <Markdown text={text} renderForm={form => {
          const answer = formAnswer(room, p.id, form.id);
          const answered = answer === null ? null : answeredLine(answer);
          return <QuestionFormCard form={form} live={answered === null && live} answered={answered} onSend={onAnswer} closedNote={closed} />;
        }} />
      )}
      {p.attachments.map(a => (
        <AttachmentView key={a.id} a={a} who={name} headers={headers} url={url}
          src={`/rooms/${encodeURIComponent(room.id)}/attachments/${encodeURIComponent(a.id)}`} />
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Reply to ${name}`} onPress={onReply} hitSlop={8}
          style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, marginLeft: -12 }}>
          <T muted style={{ fontSize: 13, fontWeight: '600' }}>Reply</T>
        </Pressable>
        {!!text && <CopyButton compact text={text} label="Copy reply" />}
      </View>
    </View>
  );
}

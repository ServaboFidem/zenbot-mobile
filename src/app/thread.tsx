// A thread with one bot; ZenBot is the default. The reply being made shows live from the session's events, whether it
// was started here or on the computer: its tool steps, the approval it waits on, its text as it is written, and why it
// is paused. A finished one says how it ended. The header's Conversations button starts a new conversation or goes back
// to an earlier one.
import * as Clipboard from 'expo-clipboard';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { AttachmentView } from '@/components/AttachmentView';
import { ChipRow } from '@/components/ChipRow';
import { Markdown } from '@/components/Markdown';
import { MainScreen, SpinnerRing } from '@/components/overlays';
import { QuestionFormCard, answeredLine } from '@/components/QuestionFormCard';
import { SentFiles } from '@/components/SentFiles';
import { ChoiceSheet } from '@/components/Sheet';
import { BotTile, Button, Enso, IconButton, T } from '@/components/ui';
import {
  canRetry, emptyReplyNote, followsEnd, outcomeLabel, OVERRUN_NOTICE, routedNote, shownText, STOP_NOTE_HEADING,
  stepsSummary, stopNote, type Exchange, type Live,
} from '@/lib/chat';
import { blindLine, holdLine, MAX_FILES, NO_CAMERA, sendable, UNREADABLE, type Picked } from '@/lib/chatFiles';
import { canStartNew, NEW_NOTE, NEW_TITLE, pickerRows, shownTitle } from '@/lib/conversations';
import {
  actionFailure, conversationStatus, elsewhere, pauseActions, refusalFor, runningIn, sessionsIn, statusOf, STILL_DOWN,
  type PauseAction, type SessionRefusal,
} from '@/lib/sessions';
import { pickFiles, pickPhotos, takePhoto } from '@/lib/files';
import { MONO, useTheme } from '@/lib/theme';
import { describe } from '@/lib/approvals';
import { useApp } from '@/state/app';
import { ASSISTANT_ID, useChat, type SendOptions } from '@/state/chat';
import { useSpeech } from '@/state/speech';
import { useUploads } from '@/state/uploads';

const SYNC_MS = 10_000;

/** What came of a button on a paused task, and the line its card shows for it. */
interface Acted { ok: boolean; line: string }

export default function Thread() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { bot: param } = useLocalSearchParams<{ bot?: string }>();
  const botId = param || ASSISTANT_ID;
  const zen = botId === ASSISTANT_ID;
  const {
    bots, conversations, lists, isSwitching, running, sending, errorFor, noticeFor, open, loadList, switchTo, send, syncSessions, stop, resume, retry, wrapUp,
    clearError, loadBots,
  } = useChat();
  const { client, approvals, connection, showToast } = useApp();
  const speech = useSpeech();
  const { setViewingBot, stop: stopSpeech } = speech;
  const canRead = speech.available && speech.voice.state === 'ready';
  const reading = speech.prefs.readReplies;
  const [draft, setDraft] = useState('');
  const [newTopic, setNewTopic] = useState(false);
  // why an action on a session was refused: kept here, not in the paused card, which goes once the sessions are read again
  const [refusal, setRefusal] = useState<SessionRefusal | null>(null);
  const [picking, setPicking] = useState(false); // the Conversations sheet is open
  const [attaching, setAttaching] = useState(false); // the sheet that adds a file is open
  const [attachLine, setAttachLine] = useState(''); // why a picker gave nothing: the camera refused, or it failed
  const { chips, add, remove, take } = useUploads();
  const scroll = useRef<ScrollViewInstance>(null);
  const end = useRef({ follow: true, y: 0 }); // whether new text scrolls the thread, and where it was scrolled to last
  const bot = bots.find(b => b.id === botId);
  const name = zen ? 'ZenBot' : bot?.name ?? botId;
  const conv = conversations[botId] ?? null;
  const error = errorFor(botId);
  const notice = noticeFor(botId);
  const convId = conv?.id ?? null;
  const opening = isSwitching(botId);
  const live = runningIn(running, botId, convId);
  const exchanges = (conv?.exchanges ?? []).filter(x => x.outcome !== 'edit');

  // every reply being made in this conversation: an older one can still be going above the newest
  const lives = sessionsIn(running, botId, convId).map(r => r.live);
  const shownLength = lives.reduce((n, l) => n + shownText(l).length, 0);
  const stepCount = lives.reduce((n, l) => n + l.steps.length, 0);
  const pausedCount = lives.filter(l => l.paused).length;

  useFocusEffect(useCallback(() => {
    open(botId).catch(() => {});
    syncSessions();
    // read each time: the owner may have changed a bot's model, which the line about pictures goes by
    loadBots().catch(() => {});
  }, [botId, open, syncSessions, loadBots]));

  // The bot's error goes when the owner leaves, not when they come: a chat opened at a conversation that could not be
  // opened says so here. Apart from the effect above, which runs again when the bots are read.
  useFocusEffect(useCallback(() => () => clearError(botId), [botId, clearError]));

  // finds a task started on the computer while this thread is on screen
  useFocusEffect(useCallback(() => {
    const timer = setInterval(syncSessions, SYNC_MS);
    return () => clearInterval(timer);
  }, [syncSessions]));

  // replies are read aloud only while their chat is on screen; a refusal goes when the owner leaves it
  useFocusEffect(useCallback(() => {
    setViewingBot(botId);
    return () => { setViewingBot(null); setRefusal(null); };
  }, [botId, setViewingBot]));

  const toEnd = () => setTimeout(() => { if (end.current.follow) scroll.current?.scrollToEnd({ animated: true }); }, 50);
  useEffect(() => { end.current.follow = true; }, [botId, convId]);
  useEffect(() => { toEnd(); }, [convId, opening, exchanges.length, shownLength, stepCount, pausedCount, live?.live.paused, refusal]);

  const beforeSend = () => {
    stopSpeech(); // a new message: the last reply's reading is over
    setRefusal(null);
    end.current.follow = true;
    toEnd();
  };

  /** Sends the message being written, with its files. */
  const submit = async () => {
    beforeSend();
    const files = take();
    const sent = draft;
    let taken = false;
    try {
      await send(botId, sent, {
        newTopic: zen && newTopic, uploads: files.ids, fileNames: files.names, still: files.still,
        // only here: `send` also resolves when nothing was sent, and then the draft and the files stay
        onTaken: () => {
          taken = true;
          setDraft(d => (d === sent ? '' : d)); // what was typed while it was on its way stays
          setNewTopic(false);
          files.done(true);
        },
      });
    } catch {
      // the error line shows under the thread; the draft stays
    } finally {
      if (!taken) files.done(false);
    }
  };

  /** Sends a message that is not the one being written (a form's answer, or one sent again): the draft and the files
   *  under it stay. */
  const sendApart = async (text: string, opts: SendOptions) => {
    beforeSend();
    // New topic is about the next message written: a form's answer takes it, one sent again does not
    const answer = !!opts.answersTo;
    try {
      await send(botId, text, { newTopic: answer && zen && newTopic, ...opts });
      if (answer) setNewTopic(false);
    } catch {
      // the error line shows under the thread
    }
  };

  /** Runs one of the pickers from the sheet. */
  const attach = async (picker: () => Promise<Picked[] | 'denied'>) => {
    setAttaching(false);
    try {
      const picked = await picker();
      if (picked === 'denied') setAttachLine(NO_CAMERA);
      else add(picked);
    } catch {
      setAttachLine(UNREADABLE); // the device could not give the files: nothing is added
    }
  };

  /** Does what a button asks of a session; a refusal shows under its exchange. Never rejects. */
  const act = async (sessionId: string, key: PauseAction): Promise<Acted> => {
    setRefusal(null);
    try {
      if (key === 'retry') {
        const resumed = await retry(sessionId);
        return { ok: resumed, line: resumed ? '' : STILL_DOWN };
      }
      await { resume, wrapUp, stop }[key](sessionId);
      return { ok: true, line: '' };
    } catch (e) {
      setRefusal({ sessionId, line: actionFailure(e, key) });
      return { ok: false, line: '' };
    }
  };

  /** Shows the conversation picked in the sheet; null starts a new one. The draft stays. */
  const pick = async (id: string | null) => {
    setPicking(false);
    if (id && id === convId) return;
    stopSpeech(); // the reply being read, or about to be, is the last conversation's
    await switchTo(botId, id); // never rejects; the error line says when it could not be opened
    setRefusal(null);
    end.current.follow = true;
  };

  // which session's form a later message answered, and with what
  const answers = new Map<string, string>();
  for (const x of exchanges) if (x.answers_to) answers.set(x.answers_to, answeredLine(x.user));
  const busy = !!live || !!sending;
  const subtitle = live ? statusOf(live.live) : shownTitle(conv) || (zen ? 'Main assistant' : bot?.role ?? '');
  const reachable = connection !== 'unreachable';
  const canPick = sending !== botId && !opening && reachable;
  const workingElsewhere = elsewhere(running, botId, convId).length > 0;
  const imageHeaders = client?.headers() ?? {};
  const imageUrl = (path: string) => client?.url(path) ?? '';
  const hold = holdLine(chips);
  const blind = blindLine(bot, chips);
  const canSend = (!!draft.trim() || sendable(chips).ids.length > 0) && !hold && !sending && !opening && reachable;

  return (
    <MainScreen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 4, paddingRight: 8, minHeight: 56, borderBottomWidth: 1, borderBottomColor: t.line }}>
        <IconButton name="chevron_left" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/chat'))} />
        {zen ? <Enso size={30} plate={32} /> : <BotTile name={name} size={32} />}
        <View style={{ flex: 1 }}>
          <T style={{ fontWeight: '600' }}>{name}</T>
          <T muted style={{ fontSize: 12 }} numberOfLines={1}>{subtitle}</T>
        </View>
        <View>
          <IconButton name="chat_multiple" disabled={!canPick}
            label={workingElsewhere ? 'Conversations, a reply is being made in another one' : 'Conversations'}
            onPress={() => {
              setPicking(true);
              void loadList(botId); // the list only: `open` could move the thread to the computer's current conversation
            }} />
          {workingElsewhere && (
            <View pointerEvents="none" style={{ position: 'absolute', top: 8, right: 8, width: 8, height: 8, borderRadius: 4, backgroundColor: t.brandText }} />
          )}
        </View>
        {canRead && (
          <IconButton name={reading ? 'speaker_2' : 'speaker_mute'} label="Read replies aloud"
            color={reading ? t.brandText : t.muted}
            onPress={() => speech.setPref('readReplies', !reading).catch(() => {})} />
        )}
        {zen && (
          <Pressable accessibilityRole="switch" accessibilityState={{ checked: newTopic }} onPress={() => setNewTopic(v => !v)}
            accessibilityHint="The next message starts a new room instead of continuing a matching one"
            style={{ height: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: newTopic ? t.brandFill : t.border, backgroundColor: newTopic ? t.brandFill : t.surface, justifyContent: 'center' }}>
            <Text style={{ fontSize: 13, color: newTopic ? t.onFill : t.ink }}>New topic</Text>
          </Pressable>
        )}
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView ref={scroll} contentContainerStyle={{ gap: 14, padding: 16 }} keyboardShouldPersistTaps="handled" scrollEventThrottle={16}
          onScroll={({ nativeEvent: { contentOffset: { y }, layoutMeasurement, contentSize } }) => {
            end.current = { follow: followsEnd(end.current.follow, end.current.y, { y, height: layoutMeasurement.height, content: contentSize.height }), y };
          }}>
          {opening && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 40 }}>
              <SpinnerRing color={t.brandText} />
              <T muted style={{ fontSize: 14 }}>Opening…</T>
            </View>
          )}
          {!opening && !exchanges.length && !live && (
            <View style={{ gap: 8, paddingVertical: 40, paddingHorizontal: 8, alignItems: 'center' }}>
              <T style={{ fontSize: 18, fontWeight: '600' }}>{zen ? 'Ask ZenBot anything' : `Message ${name}`}</T>
              <T muted style={{ textAlign: 'center' }}>{zen ? 'It answers directly, or hands your message to the right bot or room.' : bot?.role ?? ''}</T>
            </View>
          )}
          {!opening && exchanges.map((x, i) => (
            <ExchangeView key={`${x.session_id || 'x'}-${i}`} x={x} convId={conv?.id ?? ''} botName={name}
              live={running[x.session_id]?.live ?? null} refused={refusalFor(refusal, x.session_id)}
              last={i === exchanges.length - 1} busy={busy} answered={x.session_id ? answers.get(x.session_id) ?? null : null}
              imageHeaders={imageHeaders} imageUrl={imageUrl}
              approvalWhat={id => { const a = approvals.find(y => y.id === id); return a ? describe(a).what : 'is waiting on your approval.'; }}
              onAction={key => act(x.session_id, key)}
              onAnswer={text => sendApart(text, { answersTo: x.session_id })}
              onRetry={() => void sendApart(x.user, { uploads: x.files?.map(f => f.id), fileNames: x.files?.map(f => f.name) })}
              onCopy={async text => { await Clipboard.setStringAsync(text); showToast('Copied.'); }} />
          ))}
          {!opening && live && !exchanges.some(x => x.session_id === live.sessionId) && (
            <Fragment key={live.sessionId}>
              <UserBubble inert imageHeaders={imageHeaders} imageUrl={imageUrl}
                x={{ user: live.text, files: live.files?.map(n => ({ id: n, name: n, kind: '' })) }} />
              <LiveView live={live.live} botName={name} onAction={key => act(live.sessionId, key)} what={() => 'is waiting on your approval.'} />
              <Refused line={refusalFor(refusal, live.sessionId)} />
            </Fragment>
          )}
          {!opening && sending === botId && !live && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <SpinnerRing color={t.brandText} />
              <T muted style={{ fontSize: 14 }}>{zen ? 'Finding the right bot…' : 'Sending…'}</T>
            </View>
          )}
          {!!notice && <Divider text={notice} />}
          {!!error && <T style={{ color: t.dangerText, fontSize: 14 }}>{error}</T>}
        </ScrollView>

        <View style={{ borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.canvas, paddingHorizontal: 12, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 8) + 8, gap: 8 }}>
          {chips.length > 0 && <ChipRow chips={chips} onRemove={remove} />}
          {!!attachLine && <T style={{ color: t.dangerText, fontSize: 13 }}>{attachLine}</T>}
          {!!hold && <T muted style={{ fontSize: 13 }}>{hold}</T>}
          {!!blind && <T muted style={{ fontSize: 13 }}>{blind}</T>}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
            {/* usable while a reply is being made too: what is added then is sent after */}
            <IconButton name="add" label="Add a file" onPress={() => { setAttachLine(''); setAttaching(true); }} />
            <TextInput
              value={draft}
              onChangeText={setDraft}
              multiline
              placeholder={`Message ${name}`}
              placeholderTextColor={t.muted}
              accessibilityLabel={`Message ${name}`}
              style={{ flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 22, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, color: t.ink, fontSize: 16 }}
            />
            {live && !opening ? (
              <IconButton name="stop_filled" label="Stop" onPress={() => void act(live.sessionId, 'stop')} style={{ borderWidth: 1, borderColor: t.border, backgroundColor: t.surface }} />
            ) : (
              <IconButton name="send_filled" label="Send" disabled={!canSend} color={canSend ? t.onFill : t.muted}
                onPress={() => void submit()}
                style={{ backgroundColor: canSend ? t.brandFill : t.surfaceSubtle }} />
            )}
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* mounted only while open, so its rows are not made again for every word of a reply */}
      {picking && (
        <ChoiceSheet visible oneLine title="Conversations" onCancel={() => setPicking(false)} choices={[
          { key: 'new', label: NEW_TITLE, note: NEW_NOTE, disabled: !canStartNew(conv), onPress: () => void pick(null) },
          ...pickerRows(lists[botId]?.conversations ?? [], convId, id => conversationStatus(running, botId, id))
            .map(row => ({ ...row, onPress: () => void pick(row.key) })),
        ]} />
      )}
      {attaching && (
        <ChoiceSheet visible title="Add to your message" onCancel={() => setAttaching(false)} choices={[
          { key: 'camera', label: 'Take a photo', icon: 'camera', onPress: () => void attach(takePhoto) },
          { key: 'photos', label: 'Photos', icon: 'image', onPress: () => void attach(() => pickPhotos(MAX_FILES)) },
          { key: 'files', label: 'Files', icon: 'document', onPress: () => void attach(pickFiles) },
        ]} />
      )}
    </MainScreen>
  );
}

/** Why the computer refused what a button asked of the exchange above it. */
function Refused({ line }: { line: string }) {
  const t = useTheme();
  return line ? <T style={{ color: t.dangerText, fontSize: 14 }}>{line}</T> : null;
}

function Divider({ text }: { text: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: t.line }} />
      <T muted style={{ fontSize: 12, textAlign: 'center', flexShrink: 1 }}>{text}</T>
      <View style={{ flex: 1, height: 1, backgroundColor: t.line }} />
    </View>
  );
}

function UserBubble({ x, inert, imageHeaders, imageUrl }: {
  x: Pick<Exchange, 'user' | 'files'>;
  imageHeaders: Record<string, string>; imageUrl: (path: string) => string;
  /** Its file rows cannot be tapped: a message on its way has their names only, not their ids. */
  inert?: boolean;
}) {
  const t = useTheme();
  return (
    <View style={{ alignSelf: 'flex-end', maxWidth: '82%', gap: 6, alignItems: 'flex-end' }}>
      <SentFiles files={x.files ?? []} inert={inert} headers={imageHeaders} url={imageUrl} />
      {!!x.user && (
        <View style={{ paddingVertical: 10, paddingHorizontal: 14, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomRightRadius: 4, borderBottomLeftRadius: 18, backgroundColor: t.brandFill }}>
          <Text selectable style={{ color: t.onFill, fontSize: 15 }}>{x.user}</Text>
        </View>
      )}
    </View>
  );
}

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
function LiveView({ live, botName, onAction, what }: {
  live: Live; botName: string; what: (id: string) => string;
  onAction: (key: PauseAction) => Promise<Acted>;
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
      {live.paused ? (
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

function ExchangeView({ x, convId, botName, live, refused, last, busy, answered, imageHeaders, imageUrl, approvalWhat, onAction, onAnswer, onRetry, onCopy }: {
  x: Exchange; convId: string; botName: string; live: Live | null; refused: string; last: boolean; busy: boolean; answered: string | null;
  imageHeaders: Record<string, string>; imageUrl: (path: string) => string; approvalWhat: (id: string) => string;
  onAction: (key: PauseAction) => Promise<Acted>; onAnswer: (text: string) => Promise<void>; onRetry: () => void; onCopy: (text: string) => void;
}) {
  const t = useTheme();
  const who = x.bot_name || botName;
  if (x.outcome === 'routed') {
    return (
      <View style={{ gap: 14 }}>
        <UserBubble x={x} imageHeaders={imageHeaders} imageUrl={imageUrl} />
        <Divider text={routedNote(x.reply)} />
      </View>
    );
  }
  const why = stopNote(x);
  const ending = emptyReplyNote(x) || outcomeLabel(x);
  const copies = !!x.reply && (x.outcome === 'done' || x.outcome === 'cut_short');
  return (
    <View style={{ gap: 14 }}>
      <UserBubble x={x} imageHeaders={imageHeaders} imageUrl={imageUrl} />
      {live ? (
        <LiveView live={live} botName={who} onAction={onAction} what={approvalWhat} />
      ) : x.outcome === 'pending' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <SpinnerRing color={t.brandText} />
          <T muted style={{ fontSize: 14 }}>Working…</T>
        </View>
      ) : (
        <View style={{ gap: 8, maxWidth: '94%' }}>
          {!!x.reply && (
            <Markdown text={x.reply} renderForm={form => (
              <QuestionFormCard form={form} live={last && !busy && x.outcome === 'done'} answered={answered} onSend={onAnswer} />
            )} />
          )}
          {(x.attachments ?? []).map(a => (
            <AttachmentView key={a.id} a={a} who={who} headers={imageHeaders} url={imageUrl}
              src={convId ? `/conversations/${encodeURIComponent(convId)}/attachments/${encodeURIComponent(a.id)}` : ''} />
          ))}
          {!!why && (
            <View style={{ gap: 4, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: t.line, backgroundColor: t.surfaceSubtle }}>
              <T style={{ fontWeight: '600', fontSize: 14 }}>{STOP_NOTE_HEADING}</T>
              <Text selectable style={{ color: t.ink, fontSize: 14 }}>{why}</Text>
            </View>
          )}
          {!!ending && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <T muted style={[{ fontSize: 14, flexShrink: 1 }, x.outcome === 'failed' && { color: t.dangerText }]}>{ending}</T>
              {canRetry(x) && last && !busy && (
                <Pressable accessibilityRole="button" onPress={onRetry}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface }}>
                  <Icon name="arrow_clockwise" size={16} color={t.ink} />
                  <T style={{ fontSize: 13 }}>Retry</T>
                </Pressable>
              )}
            </View>
          )}
          {!!x.context_overrun && <T muted style={{ fontSize: 13 }}>{OVERRUN_NOTICE}</T>}
          {(copies || !!x.set_aside) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {copies && <IconButton name="copy" label="Copy reply" size={36} color={t.muted} onPress={() => onCopy(x.reply)} />}
              {!!x.set_aside && <T muted style={{ fontSize: 13 }}>Set aside</T>}
            </View>
          )}
        </View>
      )}
      <Refused line={refused} />
    </View>
  );
}

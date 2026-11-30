// A thread with one bot; ZenBot is the default. The reply being made shows live from the session's events: its tool
// steps, the approval it waits on, and its newest text (the harness sends a step's text whole, not word by word).
import * as Clipboard from 'expo-clipboard';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { Markdown } from '@/components/Markdown';
import { MainScreen, SpinnerRing } from '@/components/overlays';
import { QuestionFormCard, answeredLine } from '@/components/QuestionFormCard';
import { BotTile, Enso, IconButton, T } from '@/components/ui';
import { attachmentShape, routedNote, stepsSummary, type Attachment, type Exchange, type Live } from '@/lib/chat';
import { MONO, useTheme } from '@/lib/theme';
import { describe } from '@/lib/approvals';
import { useApp } from '@/state/app';
import { ASSISTANT_ID, useChat } from '@/state/chat';

export default function Thread() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { bot: param } = useLocalSearchParams<{ bot?: string }>();
  const botId = param || ASSISTANT_ID;
  const zen = botId === ASSISTANT_ID;
  const { bots, conversations, running, sending, error, notice, open, send, stop, clearError, loadBots } = useChat();
  const { client, approvals, connection, showToast } = useApp();
  const [draft, setDraft] = useState('');
  const [newTopic, setNewTopic] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const bot = bots.find(b => b.id === botId);
  const name = zen ? 'ZenBot' : bot?.name ?? botId;
  const conv = conversations[botId] ?? null;
  const live = running?.botId === botId ? running : null;
  const exchanges = (conv?.exchanges ?? []).filter(x => x.outcome !== 'edit');

  useFocusEffect(useCallback(() => {
    clearError();
    open(botId).catch(() => {});
    if (!bots.length) loadBots().catch(() => {});
  }, [botId, open, clearError, bots.length, loadBots]));

  useEffect(() => { setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50); }, [exchanges.length, live?.live.text, live?.live.steps.length]);

  const submit = async (text: string, opts: { answersTo?: string } = {}) => {
    try {
      await send(botId, text, { newTopic: zen && newTopic, ...opts });
      if (!opts.answersTo) setDraft('');
      setNewTopic(false);
    } catch {
      // the error line shows under the thread; the draft stays
    }
  };

  // which session's form a later message answered, and with what
  const answers = new Map<string, string>();
  for (const x of exchanges) if (x.answers_to) answers.set(x.answers_to, answeredLine(x.user));
  const busy = !!live || !!sending;
  const subtitle = live ? (live.live.approvalId ? 'Waiting on your approval' : 'Replying…') : zen ? 'Main assistant' : bot?.role ?? '';

  return (
    <MainScreen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 4, paddingRight: 8, minHeight: 56, borderBottomWidth: 1, borderBottomColor: t.line }}>
        <IconButton name="chevron_left" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/chat'))} />
        {zen ? <Enso size={30} plate={32} /> : <BotTile name={name} size={32} />}
        <View style={{ flex: 1 }}>
          <T style={{ fontWeight: '600' }}>{name}</T>
          <T muted style={{ fontSize: 12 }} numberOfLines={1}>{subtitle}</T>
        </View>
        {zen && (
          <Pressable accessibilityRole="switch" accessibilityState={{ checked: newTopic }} onPress={() => setNewTopic(v => !v)}
            accessibilityHint="The next message starts a new room instead of continuing a matching one"
            style={{ height: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: newTopic ? t.brandFill : t.border, backgroundColor: newTopic ? t.brandFill : t.surface, justifyContent: 'center' }}>
            <Text style={{ fontSize: 13, color: newTopic ? t.onFill : t.ink }}>New topic</Text>
          </Pressable>
        )}
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView ref={scroll} contentContainerStyle={{ gap: 14, padding: 16 }} keyboardShouldPersistTaps="handled">
          {!exchanges.length && !live && (
            <View style={{ gap: 8, paddingVertical: 40, paddingHorizontal: 8, alignItems: 'center' }}>
              <T style={{ fontSize: 18, fontWeight: '600' }}>{zen ? 'Ask ZenBot anything' : `Message ${name}`}</T>
              <T muted style={{ textAlign: 'center' }}>{zen ? 'It answers directly, or hands your message to the right bot or room.' : bot?.role ?? ''}</T>
            </View>
          )}
          {exchanges.map((x, i) => (
            <ExchangeView key={`${x.session_id || 'x'}-${i}`} x={x} convId={conv?.id ?? ''} botName={name}
              live={live && live.sessionId === x.session_id ? live.live : null}
              last={i === exchanges.length - 1} busy={busy} answered={x.session_id ? answers.get(x.session_id) ?? null : null}
              imageHeaders={client?.headers() ?? {}} imageUrl={path => client?.url(path) ?? ''}
              approvalWhat={id => { const a = approvals.find(y => y.id === id); return a ? describe(a).what : 'is waiting on your approval.'; }}
              onAnswer={text => submit(text, { answersTo: x.session_id })}
              onRetry={() => submit(x.user)}
              onCopy={async text => { await Clipboard.setStringAsync(text); showToast('Copied.'); }} />
          ))}
          {live && !exchanges.some(x => x.session_id === live.sessionId) && (
            <LiveView live={live.live} botName={name} onApproval={id => router.push({ pathname: '/approval/[id]', params: { id } })} what={() => 'is waiting on your approval.'} />
          )}
          {sending === botId && !live && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <SpinnerRing color={t.brandText} />
              <T muted style={{ fontSize: 14 }}>{zen ? 'Finding the right bot…' : 'Sending…'}</T>
            </View>
          )}
          {!!notice && <Divider text={notice} />}
          {!!error && <T style={{ color: t.dangerText, fontSize: 14 }}>{error}</T>}
        </ScrollView>

        <View style={{ borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.canvas, paddingHorizontal: 12, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 8) + 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              multiline
              placeholder={`Message ${name}`}
              placeholderTextColor={t.muted}
              accessibilityLabel={`Message ${name}`}
              style={{ flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 22, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, color: t.ink, fontSize: 16 }}
            />
            {live ? (
              <IconButton name="stop_filled" label="Stop" onPress={() => stop().catch(() => {})} style={{ borderWidth: 1, borderColor: t.border, backgroundColor: t.surface }} />
            ) : (
              <IconButton name="send_filled" label="Send" color={draft.trim() ? t.onFill : t.muted}
                onPress={() => { if (draft.trim() && !sending && connection !== 'unreachable') submit(draft); }}
                style={{ backgroundColor: draft.trim() ? t.brandFill : t.surfaceSubtle }} />
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </MainScreen>
  );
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

function UserBubble({ x }: { x: Exchange }) {
  const t = useTheme();
  return (
    <View style={{ alignSelf: 'flex-end', maxWidth: '82%', gap: 6, alignItems: 'flex-end' }}>
      {x.files?.map(f => (
        <View key={f.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line }}>
          <Icon name="attach" size={16} color={t.ink} />
          <T style={{ fontSize: 13 }}>{f.name}</T>
        </View>
      ))}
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

function LiveView({ live, botName, what }: { live: Live; botName: string; onApproval: (id: string) => void; what: (id: string) => string }) {
  const t = useTheme();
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
      {live.text ? (
        <View>
          <Markdown text={live.text} />
          <View style={{ width: 8, height: 16, marginTop: 4, backgroundColor: t.brandText, borderRadius: 1 }} />
        </View>
      ) : !live.approvalId ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <SpinnerRing color={t.brandText} />
          <T muted style={{ fontSize: 14 }}>Working…</T>
        </View>
      ) : null}
      {!!live.error && <T style={{ color: t.dangerText, fontSize: 14 }}>{live.error}</T>}
    </View>
  );
}

function ExchangeView({ x, convId, botName, live, last, busy, answered, imageHeaders, imageUrl, approvalWhat, onAnswer, onRetry, onCopy }: {
  x: Exchange; convId: string; botName: string; live: Live | null; last: boolean; busy: boolean; answered: string | null;
  imageHeaders: Record<string, string>; imageUrl: (path: string) => string; approvalWhat: (id: string) => string;
  onAnswer: (text: string) => Promise<void>; onRetry: () => void; onCopy: (text: string) => void;
}) {
  const t = useTheme();
  const who = x.bot_name || botName;
  if (x.outcome === 'routed') {
    return (
      <View style={{ gap: 14 }}>
        <UserBubble x={x} />
        <Divider text={routedNote(x.reply)} />
      </View>
    );
  }
  return (
    <View style={{ gap: 14 }}>
      <UserBubble x={x} />
      {live ? (
        <LiveView live={live} botName={who} onApproval={() => {}} what={approvalWhat} />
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
          {(x.attachments ?? []).map(a => <AttachmentView key={a.id} a={a} convId={convId} who={who} headers={imageHeaders} url={imageUrl} />)}
          {x.outcome === 'stopped' || x.outcome === 'interrupted' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <T muted style={{ fontSize: 14 }}>{x.outcome === 'stopped' ? 'Stopped.' : 'Interrupted.'}</T>
              {last && !busy && !!x.user && (
                <Pressable accessibilityRole="button" onPress={onRetry}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface }}>
                  <Icon name="arrow_clockwise" size={16} color={t.ink} />
                  <T style={{ fontSize: 13 }}>Retry</T>
                </Pressable>
              )}
            </View>
          ) : x.outcome === 'failed' ? (
            <T style={{ color: t.dangerText, fontSize: 14 }}>This task failed.</T>
          ) : null}
          {x.outcome === 'done' && !!x.reply && (
            <View style={{ flexDirection: 'row', gap: 4 }}>
              <IconButton name="copy" label="Copy reply" size={36} color={t.muted} onPress={() => onCopy(x.reply)} />
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function AttachmentView({ a, convId, who, headers, url }: {
  a: Attachment; convId: string; who: string; headers: Record<string, string>; url: (path: string) => string;
}) {
  const t = useTheme();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const shape = attachmentShape(a);
  const name = a.name || a.title || 'file';
  const card = (icon: 'code' | 'design_ideas' | 'document', line: string) => (
    <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line }}>
      <View style={{ width: 40, height: 40, borderRadius: 8, backgroundColor: t.surfaceSubtle, borderWidth: 1, borderColor: t.line, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} color={t.ink} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T style={{ fontWeight: '600' }}>{a.title || name}</T>
        <T muted style={{ fontSize: 13 }}>{line}</T>
      </View>
    </View>
  );
  if (shape === 'page') return card('code', `A page ${who} made. Pages stay closed on the phone. Open it on your computer.`);
  if (shape === 'design') return card('design_ideas', `Design by ${who}. Edit it on your computer.`);
  if (shape === 'file' || failed || !convId) return card('document', failed ? 'This picture could not be loaded. Open it on your computer.' : 'A file. Open it on your computer.');
  // a picture: fetched with the credential, a copy at most 960 px wide, a striped placeholder until it arrives
  return (
    <View style={{ width: 240, height: 160, borderRadius: 8, borderWidth: 1, borderColor: t.line, backgroundColor: t.surfaceSubtle, overflow: 'hidden' }}>
      {!loaded && (
        <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: MONO, fontSize: 12, color: t.muted, textAlign: 'center' }}>{`picture · loading\n${name}`}</Text>
        </View>
      )}
      <Image
        source={{ uri: url(`/conversations/${encodeURIComponent(convId)}/attachments/${encodeURIComponent(a.id)}?w=960`), headers }}
        style={{ width: '100%', height: '100%' }}
        resizeMode="cover"
        accessibilityLabel={name}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
    </View>
  );
}

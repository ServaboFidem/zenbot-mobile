// Home (Today): what waits on you, what is running, today's agenda, and Ask ZenBot.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { MainScreen } from '@/components/overlays';
import { botName } from '@/components/names';
import { Card, Dot, Enso, LinkButton, SectionLabel, T } from '@/components/ui';
import { describe } from '@/lib/approvals';
import { GETTING_BRIEFING } from '@/lib/speech';
import { readCache, writeCache } from '@/lib/cache';
import { chatTarget } from '@/lib/conversations';
import { machineOf } from '@/lib/pairing';
import { ACTIVE, type SessionBrief } from '@/lib/sessions';
import { ago, longDay } from '@/lib/time';
import { useTheme } from '@/lib/theme';
import { useApp, usePending } from '@/state/app';
import { chattable, useChat } from '@/state/chat';
import { useSpeech } from '@/state/speech';

interface AgendaEvent { title: string; time: string; all_day: boolean; start: string }
interface Agenda { date: string; birthdays: string[]; events: AgendaEvent[]; warnings: string[] }
interface Home { agenda: Agenda | null; weather: string; sessions: SessionBrief[]; morning?: boolean }

const EVERY_MS = 30_000;

export default function HomeScreen() {
  const t = useTheme();
  const { pairing, connection, load } = useApp();
  const pending = usePending();
  const { bots, loadBots, syncSessions, openChat } = useChat();
  const speech = useSpeech();
  const [home, setHome] = useState<Home>({ agenda: null, weather: '', sessions: [] });
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => { readCache<Home>('home').then(c => c && setHome(c.value)); }, []);

  const refresh = useCallback(async () => {
    // each part loads on its own: a calendar or weather failure leaves the rest
    const [agenda, forecast, sessions, briefings] = await Promise.allSettled([
      load(c => c.request<Agenda>('GET', '/morning/agenda')),
      load(c => c.request<{ summary?: string; status?: string }>('GET', '/morning/forecast')),
      syncSessions(), // also starts following what it finds; null when the list could not be read
      load(c => c.request<{ briefings?: { kind: string }[] }>('GET', '/briefings')),
    ]);
    setHome(h => {
      const next: Home = {
        agenda: agenda.status === 'fulfilled' ? agenda.value : h.agenda,
        weather: forecast.status === 'fulfilled' ? forecast.value?.summary ?? '' : h.weather,
        sessions: (sessions.status === 'fulfilled' && sessions.value) || h.sessions,
        morning: briefings.status === 'fulfilled'
          ? Array.isArray(briefings.value?.briefings) && briefings.value.briefings.some(b => b.kind === 'morning')
          : h.morning,
      };
      writeCache('home', next);
      return next;
    });
  }, [load, syncSessions]);

  useFocusEffect(useCallback(() => {
    refresh().catch(() => {});
    if (!bots.length) loadBots().catch(() => {});
    const timer = setInterval(() => refresh().catch(() => {}), EVERY_MS);
    return () => clearInterval(timer);
  }, [refresh, bots.length, loadBots]));

  const openSession = (s: SessionBrief) => {
    if (s.room_id) return router.push({ pathname: '/rooms/[id]', params: { id: s.room_id } });
    const target = chatTarget(s, id => bots.some(b => b.id === id && chattable(b)));
    if (target) return openChat(target.botId, target.conversationId);
    router.push({ pathname: '/thread', params: { bot: s.bot_id } });
  };

  const first = pending[0];
  const running = home.sessions.filter(s => ACTIVE.has(s.state));
  const online = connection !== 'unreachable';
  const briefingCard = !!home.morning && speech.available && speech.voice.state === 'ready';
  const briefingOn = speech.speaking === 'briefing' || speech.busy === 'briefing';

  return (
    <MainScreen>
      <ScrollView contentContainerStyle={{ gap: 24, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh().catch(() => {}); setRefreshing(false); }} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 8 }}>
          <Enso size={36} plate={40} />
          <View style={{ flex: 1 }}>
            <T style={{ fontSize: 28, fontWeight: '600', lineHeight: 32 }}>Today</T>
            <T muted style={{ fontSize: 14 }}>{longDay(new Date())}</T>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 14, backgroundColor: online ? t.successTint : t.warningTint }}>
            <Dot color={online ? t.successText : t.warningText} />
            <Text style={{ fontSize: 12, color: online ? t.successText : t.warningText }}>{online ? (pairing ? machineOf(pairing.host) : '') : 'Not current'}</Text>
          </View>
        </View>

        {first ? (
          <View style={{ gap: 8 }}>
            <SectionLabel right={<LinkButton label="All approvals" onPress={() => router.navigate('/approvals')} />}>Waiting on you</SectionLabel>
            <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/approval/[id]', params: { id: first.id } })}
              style={{ gap: 10, padding: 16, borderRadius: 8, backgroundColor: t.warningTint, borderWidth: 1, borderColor: t.warningText }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="shield_checkmark" color={t.warningText} />
                <Text style={{ color: t.warningText, fontSize: 13, fontWeight: '600', flex: 1 }}>A task is stopped until you decide</Text>
                {pending.length > 1 && <Text style={{ color: t.warningText, fontSize: 13 }}>+{pending.length - 1} more</Text>}
              </View>
              <T style={{ fontSize: 17, lineHeight: 22 }}>
                <Text style={{ fontWeight: '700' }}>{botName(bots, first.bot_id)}</Text> {describe(first).what}
              </T>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <T muted style={{ fontSize: 14, flex: 1 }} numberOfLines={1}>{taskOf(home.sessions, first.session_id)}{ago(first.created_at)}</T>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <T style={{ fontSize: 14, fontWeight: '600' }}>Review</T>
                  <Icon name="chevron_right" size={16} color={t.ink} />
                </View>
              </View>
            </Pressable>
          </View>
        ) : (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 }}>
            <Icon name="shield_checkmark" color={t.successText} />
            <T>Nothing waiting. You're in control.</T>
          </Card>
        )}

        {running.length > 0 && (
          <View style={{ gap: 8 }}>
            <SectionLabel>Running</SectionLabel>
            <Card>
              {running.map((s, i) => (
                <Pressable key={s.id} accessibilityRole="button"
                  onPress={() => openSession(s)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderTopWidth: i ? 1 : 0, borderTopColor: t.line }}>
                  <Icon name="clock" color={t.brandText} />
                  <View style={{ flex: 1 }}>
                    <T style={{ fontWeight: '600' }} numberOfLines={1}>{s.task}</T>
                    <T muted style={{ fontSize: 13 }}>
                      {botName(bots, s.bot_id)} · {s.state === 'waiting_approval' ? 'waiting on your approval' : s.state === 'paused' ? 'paused' : `step ${s.steps + 1}`}
                    </T>
                  </View>
                  <Icon name="chevron_right" size={16} color={t.ink} />
                </Pressable>
              ))}
            </Card>
          </View>
        )}

        <View style={{ gap: 8 }}>
          <SectionLabel right={home.weather ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, marginLeft: 12 }}>
              <Icon name="weather_rain" size={16} color={t.muted} />
              <T muted style={{ fontSize: 13, flexShrink: 1 }} numberOfLines={1}>{home.weather}</T>
            </View>
          ) : undefined}>Today</SectionLabel>
          <Card>
            {home.agenda?.birthdays.map(name => (
              <View key={`b-${name}`} style={{ flexDirection: 'row', gap: 14, paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: t.line }}>
                <Text style={{ width: 48, fontSize: 14, fontWeight: '600', color: t.ink }}>All day</Text>
                <T style={{ flex: 1 }}>{name}'s birthday</T>
              </View>
            ))}
            {home.agenda?.events.map((e, i) => (
              <View key={`${e.start}-${i}`} style={{ flexDirection: 'row', gap: 14, paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: t.line }}>
                <Text style={{ width: 64, fontSize: 14, fontWeight: '600', color: t.ink, fontVariant: ['tabular-nums'] }}>{e.time}</Text>
                <T style={{ flex: 1 }}>{e.title}</T>
              </View>
            ))}
            {home.agenda && !home.agenda.events.length && !home.agenda.birthdays.length && (
              <T muted style={{ paddingVertical: 12, paddingHorizontal: 16 }}>Nothing on the calendar today.</T>
            )}
            {!home.agenda && <T muted style={{ paddingVertical: 12, paddingHorizontal: 16 }}>Today's calendar has not loaded yet.</T>}
            {home.agenda?.warnings.map(w => <T key={w} muted style={{ fontSize: 13, paddingVertical: 8, paddingHorizontal: 16 }}>{w}</T>)}
          </Card>
        </View>

        {briefingCard && (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16 }}>
            <Icon name="speaker_2" color={t.brandText} />
            <View style={{ flex: 1 }}>
              <T style={{ fontWeight: '600' }}>This morning's briefing</T>
              {speech.busy === 'briefing' && <T muted style={{ fontSize: 13 }}>{GETTING_BRIEFING}</T>}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={briefingOn ? 'Stop the briefing' : 'Play the briefing'}
              onPress={() => (briefingOn ? speech.stop() : speech.playBriefing())}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: t.brandFill }}>
              <Icon name={briefingOn ? 'stop_filled' : 'play_filled'} size={16} color={t.onFill} />
              <Text style={{ color: t.onFill, fontWeight: '600' }}>{briefingOn ? 'Stop' : 'Play'}</Text>
            </Pressable>
          </Card>
        )}

        <Pressable accessibilityRole="button" accessibilityLabel="Ask ZenBot" onPress={() => router.push({ pathname: '/thread', params: { bot: 'personal-assistant' } })}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 52, paddingLeft: 16, paddingRight: 8, borderRadius: 26, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border }}>
          <T muted style={{ flex: 1 }}>Ask ZenBot</T>
          <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.brandFill, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="send_filled" size={16} color={t.onFill} />
          </View>
        </Pressable>
      </ScrollView>
    </MainScreen>
  );
}

function taskOf(sessions: SessionBrief[], id: string): string {
  const task = sessions.find(s => s.id === id)?.task;
  return task ? `${task.length > 60 ? `${task.slice(0, 60)}…` : task} · ` : '';
}

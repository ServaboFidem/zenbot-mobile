// Settings › Speakers: Sonos on or off, the highest volume ZenBot may set, and Look again; then the Wi-Fi speakers:
// a switch per type (AirPlay, Chromecast, DLNA), the speakers each found, and the one default. Read every 3 s while a
// look runs, every 30 s otherwise. Names and models come from the devices: plain text.
import { useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { MainScreen } from '@/components/overlays';
import { OFFLINE, Section, Stepper, SwitchRow, sentenceOf } from '@/components/settings';
import { BackHeader, Button, LinkButton, T } from '@/components/ui';
import { SignedOut } from '@/lib/http';
import {
  NETWORK_LINE, POLL_MS, PROTOCOLS, PROTOCOL_NAMES, SONOS_HELP, WIFI_HELP, canLookWifi, defaultLine, protocolLine, readSonosStatus, readWifiStatus,
  sonosLine, speakerDetail, stepLimit, wifiLooking, type Protocol, type SonosStatus, type WifiStatus,
} from '@/lib/speakerSettings';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

const IDLE_MS = 30_000;

export default function Speakers() {
  const t = useTheme();
  const { load, connection } = useApp();
  const [sonos, setSonos] = useState<SonosStatus | null>(null);
  const [wifi, setWifi] = useState<WifiStatus | null>(null);
  const [limit, setLimit] = useState<number | null>(null); // a limit picked and not yet saved
  const [problem, setProblem] = useState('');
  const [error, setError] = useState<{ where: 'sonos' | 'wifi'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const [focused, setFocused] = useState(false);
  const seq = useRef(0);
  const online = connection === 'online';

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [s, w] = await Promise.all([
        load(c => c.request<unknown>('GET', '/sonos/status')),
        load(c => c.request<unknown>('GET', '/speakers/status')).catch(() => null),
      ]);
      if (mine !== seq.current) return;
      setSonos(readSonosStatus(s));
      if (w) setWifi(readWifiStatus(w));
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      setProblem(sentenceOf(e, 'Your speakers could not be loaded.'));
    }
  }, [load]);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    setError(null);
    void refresh();
    return () => setFocused(false);
  }, [refresh]));

  const looking = !!sonos?.looking || wifiLooking(wifi);
  useEffect(() => {
    if (!focused) return;
    const timer = setInterval(() => { void refresh(); }, looking ? POLL_MS : IDLE_MS);
    return () => clearInterval(timer);
  }, [focused, looking, refresh]);

  const act = async (key: string, where: 'sonos' | 'wifi', call: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    seq.current++;
    try {
      const out = await call();
      if (where === 'sonos' && out && typeof out === 'object' && 'enabled' in out) setSonos(readSonosStatus(out));
      if (where === 'wifi' && out && typeof out === 'object' && 'protocols' in out) setWifi(readWifiStatus(out));
      if (key === 'limit') setLimit(null);
    } catch (e) {
      if (!(e instanceof SignedOut)) setError({ where, text: sentenceOf(e, 'That did not save. Try again.') });
    }
    setBusy(null);
    void refresh();
  };

  const saveSonos = (enabled: boolean, max: number) =>
    act(max === sonos?.max_volume ? 'sonos' : 'limit', 'sonos', () => load(c => c.request('PUT', '/sonos/settings', { enabled, max_volume: max })));
  const errorFor = (w: 'sonos' | 'wifi') => (error?.where === w ? <T style={{ color: t.dangerText }}>{error.text}</T> : null);
  const shownLimit = limit ?? sonos?.max_volume ?? 0;

  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingTop: 0, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
        <T style={{ fontSize: 28, fontWeight: '600' }}>Speakers</T>
        {!!problem && <T muted>{problem}</T>}
        {!online && !!sonos && <T muted>{OFFLINE}</T>}
        {!sonos ? (!problem && <T muted>Loading…</T>) : (
          <Section title="Sonos">
            <T muted>{SONOS_HELP}</T>
            <SwitchRow label="Sonos" value={sonos.enabled} disabled={!online || !!busy} onChange={v => void saveSonos(v, sonos.max_volume)} />
            <T>{sonosLine(sonos)}</T>
            <Stepper label="Highest volume ZenBot may set" value={shownLimit} down={stepLimit(shownLimit, -5)} up={stepLimit(shownLimit, 5)}
              disabled={!online || !!busy} onStep={setLimit} />
            {limit !== null && limit !== sonos.max_volume && (
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Button label={`Save limit of ${limit}`} height={40} busy={busy === 'limit'} disabled={!online} onPress={() => void saveSonos(sonos.enabled, limit)} />
                <LinkButton label="Cancel" color={t.muted} onPress={() => setLimit(null)} />
              </View>
            )}
            <T muted style={{ fontSize: 13 }}>The Sonos app and anything else on your network can still go higher.</T>
            {errorFor('sonos')}
            <Button label="Look again" icon="arrow_sync" kind="outline" height={40} busy={busy === 'sonos-look'}
              disabled={!online || !sonos.enabled || sonos.looking || !!busy}
              onPress={() => void act('sonos-look', 'sonos', () => load(c => c.request('POST', '/sonos/discover', {})))} />
          </Section>
        )}
        {!!wifi && (
          <Section title="Wi-Fi speakers">
            <T muted>{WIFI_HELP}</T>
            <T>{defaultLine(wifi)}</T>
            {!!wifi.default && <LinkButton label="Clear the default" onPress={() => {
              if (online && !busy) void act('default', 'wifi', () => load(c => c.request('PUT', '/speakers/default', { key: null })));
            }} />}
            {PROTOCOLS.map((p: Protocol) => {
              const ps = wifi.protocols[p];
              const line = protocolLine(ps, PROTOCOL_NAMES[p]);
              return (
                <View key={p} style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: t.line }}>
                  <SwitchRow label={PROTOCOL_NAMES[p]} value={ps.on} disabled={!online || !!busy}
                    onChange={v => void act(p, 'wifi', () => load(c => c.request('PUT', '/speakers/settings', { [p]: v })))} />
                  {!!line && <T muted style={{ fontSize: 13 }}>{line}</T>}
                  {ps.speakers.map((s, i) => {
                    const on = wifi.default?.key === s.key;
                    const detail = speakerDetail(s);
                    return (
                      <Fragment key={s.key}>
                        {i > 0 && <View style={{ height: 1, backgroundColor: t.line }} />}
                        <Pressable accessibilityRole="radio" accessibilityState={{ selected: on, disabled: !online }} disabled={!online}
                          onPress={() => { if (!on && !busy) void act('default', 'wifi', () => load(c => c.request('PUT', '/speakers/default', { key: s.key }))); }}
                          style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                          <Icon name={on ? 'checkmark_circle' : 'speaker_2'} size={20} color={on ? t.brandText : t.muted} />
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 15, color: on ? t.brandText : t.ink, fontWeight: on ? '600' : '400' }}>{s.name}</Text>
                            {!!detail && <T muted style={{ fontSize: 12 }}>{detail}</T>}
                          </View>
                        </Pressable>
                      </Fragment>
                    );
                  })}
                </View>
              );
            })}
            {errorFor('wifi')}
            <Button label="Look again" icon="arrow_sync" kind="outline" height={40} busy={busy === 'wifi-look'}
              disabled={!online || !canLookWifi(wifi) || !!busy}
              onPress={() => void act('wifi-look', 'wifi', () => load(c => c.request('POST', '/speakers/look', {})))} />
            <T muted style={{ fontSize: 13 }}>{NETWORK_LINE}</T>
          </Section>
        )}
      </ScrollView>
    </MainScreen>
  );
}

// UniFi › Network: the line to the internet with its traffic, the console, who is connected, and the devices. The
// computer asks the console again when this opens and every 15 s while it is on screen, one ask after the other.
import { useIsFocused } from 'expo-router';
import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';

import { Chip } from '@/components/AllEvents';
import { Section, sentenceOf } from '@/components/settings';
import { Button, Dot, T } from '@/components/ui';
import { SignedOut } from '@/lib/http';
import { useTheme } from '@/lib/theme';
import { clock } from '@/lib/time';
import {
  bitrate, bytesText, chartMax, deviceChips, deviceLine, filterDevices, fleetUpdates, LIVE_EVERY_MS, LIVE_WORDS, liveState, monitorsOf,
  NETWORK_ENGINEER_ID, stepPath, totalTraffic, updateText, uptimeText, type DeviceFilter, type Said, type Sample, type UnifiStatus,
} from '@/lib/unifi';
import { useApp } from '@/state/app';
import { useChat } from '@/state/chat';
import { useUnifi } from '@/state/unifi';

const CHART_HEIGHT = 72;

export function UnifiNetwork({ status }: { status: UnifiStatus }) {
  const t = useTheme();
  const { connection } = useApp();
  const { live, refreshLive } = useUnifi();
  const { bots, openChat } = useChat();
  const focused = useIsFocused();
  const [problem, setProblem] = useState('');
  const [read, setRead] = useState(false);
  const [filter, setFilter] = useState<DeviceFilter>('all');
  const [pulling, setPulling] = useState(false);
  const reading = live && focused;

  const refresh = useCallback(async () => {
    try {
      await refreshLive();
      setProblem('');
      setRead(true);
    } catch (e) {
      if (!(e instanceof SignedOut)) setProblem(sentenceOf(e, 'The console could not be read.'));
    }
  }, [refreshLive]);

  useEffect(() => {
    if (!reading) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      await refresh();
      if (!stop) timer = setTimeout(run, LIVE_EVERY_MS);
    };
    void run();
    return () => { stop = true; clearTimeout(timer); setRead(false); };
  }, [reading, refresh]);

  const s = status.snapshot;
  const state = liveState({ online: connection === 'online', failed: !!problem, has: !!s, read });
  const at = new Date(status.last_snapshot_at);
  const when = Number.isNaN(at.getTime()) ? '' : ` · Updated ${clock(at)}`;
  const tone = state === 'live' ? t.successText : state === 'connecting' ? t.muted : t.warningText;

  return (
    <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingBottom: 24 }}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
      <View style={{ gap: 2 }}>
        <T style={{ fontSize: 17, fontWeight: '600' }}>{s?.console.name || s?.site_name || status.host || 'UniFi Console'}</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Dot color={tone} />
          <T muted style={{ fontSize: 13 }}>{`${LIVE_WORDS[state]}${when}`}</T>
        </View>
      </View>
      {!!problem && <T style={{ color: t.dangerText }}>{problem}</T>}
      {s && (
        <>
          <Section title={s.wan.isp_name || 'Internet'}>
            <Throughput history={status.history} rx={s.wan.rx_bps} tx={s.wan.tx_bps} />
            <View>
              {s.wan.availability_pct !== null && <Fact label="Availability">{`${s.wan.availability_pct}%`}</Fact>}
              {monitorsOf(s.wan).map((m, i) => <Fact key={i} label={`Latency, ${m.label}`}>{`${m.latency_ms} ms`}</Fact>)}
              {totalTraffic(s.wan) !== null && <Fact label="Data transferred">{bytesText(totalTraffic(s.wan))}</Fact>}
              {!!s.wan.ipv4 && <Fact label="IPv4 address">{s.wan.ipv4}</Fact>}
            </View>
          </Section>
          <Section title="Console">
            <View>
              <Fact label="Uptime">{uptimeText(s.console.uptime_sec)}</Fact>
              {!!(s.console.gateway_ip || status.host) && <Fact label="Gateway IP">{s.console.gateway_ip || status.host}</Fact>}
              {!!s.console.network_version && <Fact label={`Network ${s.console.network_version}`} said={updateText(s.console.network_up_to_date)} />}
              {!!s.console.os_version && <Fact label={`UniFi OS ${s.console.os_version}`} said={updateText(s.console.os_up_to_date)} />}
              <Fact label="Device firmware" said={fleetUpdates(s)} />
            </View>
            {s.console.cpu_pct !== null && <Meter label="CPU" value={s.console.cpu_pct} />}
            {s.console.memory_pct !== null && <Meter label="Memory" value={s.console.memory_pct} />}
          </Section>
          <Section title={`Connected (${s.client_count})`}>
            <View>
              <Fact label="Wireless">{String(s.topology.clients_wireless)}</Fact>
              <Fact label="Wired">{String(s.topology.clients_wired)}</Fact>
            </View>
          </Section>
          <Section title="Network devices">
            <T muted style={{ fontSize: 13 }}>{`${s.devices_online} of ${s.devices_total} online`}</T>
            <Devices status={status} filter={filter} onFilter={setFilter} />
          </Section>
        </>
      )}
      {!s && state === 'connecting' && <T muted>Reading your console… this can take a few seconds.</T>}
      {bots.some(b => b.id === NETWORK_ENGINEER_ID) && (
        <Button label="Ask NetworkEngineer" kind="outline" icon="chat" onPress={() => openChat(NETWORK_ENGINEER_ID)} />
      )}
    </ScrollView>
  );
}

function Fact({ label, children, said }: { label: string; children?: ReactNode; said?: Said }) {
  const t = useTheme();
  return (
    <View accessible style={{ flexDirection: 'row', gap: 12, minHeight: 32, alignItems: 'center' }}>
      <T muted style={{ flex: 1, fontSize: 14 }}>{label}</T>
      <Text selectable style={{ flexShrink: 1, textAlign: 'right', fontSize: 14, fontVariant: ['tabular-nums'], color: said?.warn ? t.warningText : t.ink, fontWeight: said?.warn ? '600' : '400' }}>
        {said ? said.text : children}
      </Text>
    </View>
  );
}

function Meter({ label, value }: { label: string; value: number }) {
  const t = useTheme();
  const shown = Math.min(100, Math.max(0, value));
  return (
    <View accessible accessibilityLabel={`${label} ${value}%`} style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T muted style={{ fontSize: 14 }}>{label}</T>
        <T style={{ fontSize: 14, fontVariant: ['tabular-nums'] }}>{`${value}%`}</T>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: t.line, overflow: 'hidden' }}>
        <View style={{ width: `${shown}%`, height: '100%', borderRadius: 3, backgroundColor: t.brandText }} />
      </View>
    </View>
  );
}

/** Download and upload on one scale, oldest reading on the left, with what each is now beside its colour. */
function Throughput({ history, rx, tx }: { history: Sample[]; rx: number | null; tx: number | null }) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const max = chartMax(history);
  // the 2 px line stays whole at the top and bottom of the scale
  const path = (key: 'rx' | 'tx') => stepPath(history.map(h => h[key]), max, width, CHART_HEIGHT - 2);
  const drawn = history.some(h => h.rx !== null || h.tx !== null);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 16 }}>
        {([['Download', rx, t.download], ['Upload', tx, t.upload]] as const).map(([label, now, color]) => (
          <View key={label} accessible style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 14, height: 3, borderRadius: 1.5, backgroundColor: color }} />
              <T muted style={{ fontSize: 14 }}>{label}</T>
            </View>
            <T style={{ fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{bitrate(now)}</T>
          </View>
        ))}
      </View>
      {!drawn ? <T muted style={{ fontSize: 13 }}>No traffic readings yet.</T> : (
        <View accessible accessibilityRole="image" accessibilityLabel={`Recent traffic, at most ${bitrate(max)}`} style={{ gap: 4 }}>
          <T muted style={{ fontSize: 12 }}>{bitrate(max)}</T>
          <View style={{ height: CHART_HEIGHT }} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
            {width > 0 && (
              <Svg width={width} height={CHART_HEIGHT} viewBox={`0 -1 ${width} ${CHART_HEIGHT}`}>
                <Line x1={0} x2={width} y1={0} y2={0} stroke={t.line} strokeWidth={1} />
                <Line x1={0} x2={width} y1={CHART_HEIGHT - 2} y2={CHART_HEIGHT - 2} stroke={t.border} strokeWidth={1} />
                <Path d={path('tx')} stroke={t.upload} strokeWidth={2} strokeLinejoin="round" fill="none" />
                <Path d={path('rx')} stroke={t.download} strokeWidth={2} strokeLinejoin="round" fill="none" />
              </Svg>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

function Devices({ status, filter, onFilter }: { status: UnifiStatus; filter: DeviceFilter; onFilter: (f: DeviceFilter) => void }) {
  const t = useTheme();
  const s = status.snapshot!;
  const chips = deviceChips(s.devices);
  const picked = chips.some(c => c.key === filter) ? filter : 'all';
  if (!s.devices.length) return <T muted>No adopted network devices reported yet.</T>;
  return (
    <>
      {chips.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {chips.map(c => <Chip key={c.key} label={c.label} on={picked === c.key} onPress={() => onFilter(c.key)} />)}
        </View>
      )}
      {s.devices.length < s.devices_total && (
        <T muted style={{ fontSize: 13 }}>{`Listing the first ${s.devices.length} of ${s.devices_total} devices. Totals include all of them.`}</T>
      )}
      {filterDevices(s.devices, picked).map((d, i) => (
        <Fragment key={d.id || i}>
          {i > 0 && <View style={{ height: 1, backgroundColor: t.line }} />}
          <View accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <T style={{ fontWeight: '600' }}>{d.name}</T>
              <T muted style={{ fontSize: 13 }}>{deviceLine(d)}</T>
              {d.firmware_updatable && <T style={{ fontSize: 13, color: t.warningText }}>Update available</T>}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Dot color={d.online ? t.successText : t.dangerText} />
              <T style={{ fontSize: 13, color: d.online ? t.successText : t.dangerText }}>{d.online ? 'Online' : 'Offline'}</T>
            </View>
          </View>
        </Fragment>
      ))}
    </>
  );
}

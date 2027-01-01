import {
  bitrate, bytesText, cameraPath, channelLabel, chartMax, deviceChips, deviceLine, doorbellsFirst, filterDevices, fleetUpdates, liveState,
  monitorsOf, moreNote, nextRing, readAlerts, readPath, readStatus, RING_FRESH_MS, stepPath, totalTraffic, updateText, uptimeText, watcherLabel,
} from './unifi';

const device = (o: object) => ({ id: 'd', name: 'Dev', model: 'USW', kind: 'switch', ip: '10.0.0.2', online: true, firmware_version: '7.1', firmware_updatable: false, ...o });
const body = {
  active: true, host: '10.0.0.1', doorbell_watch: true, watcher_state: 'watching', watcher_error: '', unread_alerts: 2,
  cameras: [{ id: 'c1', name: 'Garage', state: 'connected', is_doorbell: false }, { id: 'c2', name: 'Front Door', state: 'connected', is_doorbell: true }],
  last_snapshot_at: '2027-01-01T10:00:00Z',
  throughput_history: [{ rx_bps: 2e6, tx_bps: null }, { rx_bps: 1e6, tx_bps: 5e5 }],
  snapshot: {
    site_name: 'Default', devices_total: 3, devices_online: 2, devices_offline: 1, devices_updatable: 0, devices_update_unknown: 1,
    devices: [device({ id: 'g', kind: 'gateway' }), device({ id: 's' }), device({ id: 'x', kind: 'toaster', model: '', ip: '', firmware_version: '' })],
    client_count: 40, protect_ok: true, console: { name: 'Dream Machine', uptime_sec: 90061, cpu_pct: 0 },
    topology: { clients_wired: 10, clients_wireless: 30 }, wan: { rx_bps: 0, latency_ms: 9, rx_bytes: 5, monitors: [{ label: 'Google' }] },
  },
};

describe('reading the status', () => {
  const s = readStatus(body);
  it('keeps what the console said', () => {
    expect(s).toMatchObject({ active: true, unread: 2, history: [{ rx: 2e6, tx: null }, { rx: 1e6, tx: 5e5 }] });
    expect(s.snapshot!.devices.map(d => d.kind)).toEqual(['gateway', 'switch', 'other']);
  });
  it('tells a number not reported from zero', () => {
    expect(s.snapshot!.console).toMatchObject({ cpu_pct: 0, memory_pct: null, os_up_to_date: null });
    expect(s.snapshot!.wan).toMatchObject({ rx_bps: 0, tx_bps: null });
    expect(totalTraffic(s.snapshot!.wan)).toBeNull();
    expect(totalTraffic({ ...s.snapshot!.wan, tx_bytes: 7 })).toBe(12);
  });
  it('never throws on a body it does not know', () => {
    for (const b of [null, undefined, 'x', [], {}, { cameras: 'x', snapshot: [], throughput_history: [null] }]) {
      expect(readStatus(b)).toMatchObject({ active: false, cameras: [] });
    }
    expect(readStatus({}).snapshot).toBeNull();
    expect(readAlerts(null)).toEqual({ alerts: [], unread: 0 });
  });
  it('a latency pill needs a number; the line has its own when no address is watched', () => {
    expect(monitorsOf(s.snapshot!.wan)).toEqual([{ label: 'WAN', latency_ms: 9 }]);
  });
});

describe('the doorbell banner', () => {
  const now = Date.parse('2027-01-01T10:10:00Z');
  const at = (ms: number) => new Date(now - ms).toISOString();
  const { alerts } = readAlerts({ unread: 2, events: [
    { id: 'new', summary: 'Doorbell rang at Front Door.', occurred_at: at(60_000), channels: { desktop: 'queued', sms: 'sent', odd: 3 } },
    { id: 'older', device_name: 'Side', occurred_at: at(120_000) }, { summary: 'no id' },
  ] });
  const none = new Set<string>();
  it('shows the newest fresh ring, and the rest count as seen', () => {
    const first = nextRing(none, null, alerts, now);
    expect(first.show?.id).toBe('new');
    expect(nextRing(first.seen, null, alerts, now).show).toBeNull(); // hidden: it does not come back
  });
  it('keeps showing a ring until it is read elsewhere or grows old', () => {
    const { seen, show } = nextRing(none, null, alerts, now);
    expect(nextRing(seen, show, alerts, now).show?.id).toBe('new');
    expect(nextRing(seen, show, alerts.slice(1), now).show).toBeNull();
    expect(nextRing(seen, show, alerts, now + RING_FRESH_MS).show).toBeNull();
  });
  it('a newer ring takes the place of the one shown', () => {
    const { seen, show } = nextRing(none, null, alerts.slice(1), now);
    expect(nextRing(seen, show, alerts, now).show?.id).toBe('new');
  });
  it('leaves an old or a read ring to the count', () => {
    expect(nextRing(none, null, [{ ...alerts[0], occurred_at: at(RING_FRESH_MS + 1) }], now).show).toBeNull();
    expect(nextRing(none, null, [{ ...alerts[0], read: true }], now).show).toBeNull();
    expect(nextRing(none, null, [{ ...alerts[0], occurred_at: '' }], now).show?.id).toBe('new');
  });
  it('says what rang and where the alert went', () => {
    expect(alerts.map(a => a.summary)).toEqual(['Doorbell rang at Front Door.', 'Doorbell rang at Side.']);
    expect(alerts[0].channels.map(channelLabel)).toEqual(['Desktop: notified', 'SMS: sent']);
    expect([moreNote(0), moreNote(1), moreNote(3)]).toEqual(['Your network, cameras and doorbell', '1 new doorbell ring', '3 new doorbell rings']);
  });
});

describe('words', () => {
  const s = readStatus(body);
  it('the watcher', () => {
    expect(watcherLabel(null)).toBe('Inactive');
    expect(watcherLabel(s)).toBe('Watching');
    expect(watcherLabel({ ...s, doorbell_watch: false })).toBe('Paused');
    expect(watcherLabel({ ...s, watcher_state: 'error', watcher_error: 'auth' })).toBe('Error (auth)');
  });
  it('sizes, rates and times', () => {
    expect([null, 0, 1500, 2.5e6, 1.5e8, 2e9].map(bitrate)).toEqual(['—', '0 bps', '1.5 Kbps', '2.50 Mbps', '150.0 Mbps', '2.00 Gbps']);
    expect([null, 10, 2e6, 3e9, 4e12].map(bytesText)).toEqual(['—', '10 B', '2.0 MB', '3.00 GB', '4.00 TB']);
    expect([null, 5, 120, 3700, 90061].map(uptimeText)).toEqual(['—', '5s', '2m', '1h 1m', '1d 1h']);
  });
  it('an unknown update is not up to date', () => {
    expect([true, false, null].map(u => updateText(u).text)).toEqual(['Up to date', 'Update available', 'Unknown']);
    expect(fleetUpdates(s.snapshot!)).toEqual({ text: 'Unknown', warn: false });
    expect(fleetUpdates({ ...s.snapshot!, devices_updatable: 1 })).toEqual({ text: '1 update', warn: true });
    expect(fleetUpdates({ ...s.snapshot!, devices_total: 0 }).text).toBe('—');
  });
  it('old numbers are never called live', () => {
    const now = { online: true, failed: false, has: true, read: true };
    expect(liveState(now)).toBe('live');
    expect(liveState({ ...now, read: false })).toBe('connecting'); // what the computer kept from earlier
    expect(liveState({ ...now, has: false })).toBe('connecting');
    expect(liveState({ ...now, failed: true })).toBe('stale');
    expect(liveState({ ...now, online: false })).toBe('stale');
    expect(liveState({ ...now, online: false, has: false })).toBe('none');
  });
});

describe('lists', () => {
  const { devices } = readStatus(body).snapshot!;
  it('filters devices by the kinds there are', () => {
    expect(deviceChips(devices).map(c => c.label)).toEqual(['All (3)', 'Gateways (1)', 'Switches (1)']);
    expect(filterDevices(devices, 'switch').map(d => d.id)).toEqual(['s']);
    expect(filterDevices(devices, 'ap')).toHaveLength(3); // its chip has gone
    expect(deviceChips(devices.slice(0, 2))).toEqual([]);
    expect(devices.map(deviceLine)).toEqual(['USW · 10.0.0.2 · v7.1', 'USW · 10.0.0.2 · v7.1', 'Device']);
  });
  it('puts doorbells first', () => {
    expect(doorbellsFirst(readStatus(body).cameras).map(c => c.name)).toEqual(['Front Door', 'Garage']);
  });
});

describe('paths', () => {
  it('encodes ids', () => {
    expect(readPath('a/b')).toBe('/unifi/events/a%2Fb/read');
    expect(cameraPath('a b', 3)).toBe('/unifi/cameras/a%20b/snapshot?high_quality=false&t=3');
    expect(cameraPath('a', 3, true)).toBe('/unifi/cameras/a/snapshot?high_quality=true&t=3');
  });
});

describe('the throughput chart', () => {
  it('draws a step a sample and leaves a gap for one not reported', () => {
    expect(stepPath([100, 50, null, 0], 100, 40, 10)).toBe('M 0 0 H 10 V 5 H 20 M 30 10 H 40');
    expect(stepPath([100], 100, 40, 10)).toBe('M 0 0 H 20 V 0 H 40');
    expect(stepPath([], 100, 40, 10)).toBe('');
    expect(stepPath([null, null], 100, 40, 10)).toBe('');
  });
  it('has one scale with a floor', () => {
    expect(chartMax([])).toBe(1000);
    expect(chartMax([{ rx: 2e6, tx: null }, { rx: null, tx: 3e6 }])).toBe(3e6);
  });
});

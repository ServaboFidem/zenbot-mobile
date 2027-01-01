// UniFi: the computer's read-only view of the owner's network, cameras and doorbell (GET /unifi/status, POST
// /unifi/refresh, GET /unifi/events and its read routes, GET /unifi/cameras/{id}/snapshot). A port in part of the
// desktop's `src/gui/unifi.js`: keep the sentences equal. Names of devices, cameras and networks are plain text.
// A number the console did not report is null, which is not zero, and an unknown update is not "up to date".

export interface Camera { id: string; name: string; model: string; state: string; is_doorbell: boolean }
export type DeviceKind = 'gateway' | 'switch' | 'ap' | 'other';
export interface Device {
  id: string; name: string; model: string; kind: DeviceKind; ip: string; online: boolean; firmware_version: string;
  firmware_updatable: boolean | null;
}
export interface Monitor { label: string; latency_ms: number }
export interface Wan {
  isp_name: string; availability_pct: number | null; ipv4: string; rx_bps: number | null; tx_bps: number | null;
  rx_bytes: number | null; tx_bytes: number | null; latency_ms: number | null; monitors: Monitor[];
}
export interface ConsoleInfo {
  name: string; gateway_ip: string; uptime_sec: number | null; network_version: string; network_up_to_date: boolean | null;
  os_version: string; os_up_to_date: boolean | null; cpu_pct: number | null; memory_pct: number | null;
}
export interface Topology {
  gateways: number; switches: number; aps: number; cameras: number; clients: number; clients_wired: number; clients_wireless: number;
}
export interface Snapshot {
  site_name: string; devices_total: number; devices_online: number; devices_offline: number; devices_updatable: number;
  devices_update_unknown: number; devices: Device[]; client_count: number; protect_ok: boolean; console: ConsoleInfo;
  topology: Topology; wan: Wan;
}
export interface Sample { rx: number | null; tx: number | null }
export interface UnifiStatus {
  active: boolean; host: string; doorbell_watch: boolean; watcher_state: string; watcher_error: string; unread: number;
  cameras: Camera[]; snapshot: Snapshot | null; last_snapshot_at: string; history: Sample[];
}
export interface Alert {
  id: string; kind: string; device_name: string; summary: string; occurred_at: string; read: boolean; channels: [string, string][];
}

export const NETWORK_ENGINEER_ID = 'network-engineer';
export const LIVE_EVERY_MS = 15_000;
export const PICTURE_EVERY_MS = 30_000;
/** The computer asks the console for several things in turn before it answers. */
export const REFRESH_TIMEOUT_MS = 60_000;
/** A ring older than this is only counted, not shown as a banner. */
export const RING_FRESH_MS = 5 * 60_000;
/** The filter chips only show for lists at least this long, and only for kinds in the list. */
export const DEVICE_FILTER_MIN = 3;

export const NOT_ON = 'UniFi is not on. Set it up on your computer in Settings > Connected apps > UniFi.';
export const RINGS_PATH = '/unifi/events?unread=true&kind=doorbell_ring&limit=5';
export const ALERTS_PATH = '/unifi/events?limit=50';
export const readPath = (id: string) => `/unifi/events/${encodeURIComponent(id)}/read`;

/** A camera's picture as it is now. `tick` makes each ask its own address, so a picture kept by the phone is never
 *  shown as a new one. */
export const cameraPath = (id: string, tick: number, large = false) =>
  `/unifi/cameras/${encodeURIComponent(id)}/snapshot?high_quality=${large}&t=${tick}`;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const count = (v: unknown): number => Math.max(0, num(v) ?? 0);
const flag = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(obj) : []);

const KINDS = new Set<string>(['gateway', 'switch', 'ap']);

const readCameras = (v: unknown): Camera[] => rows(v).map(c => ({
  id: str(c.id), name: str(c.name) || 'Camera', model: str(c.model), state: str(c.state), is_doorbell: c.is_doorbell === true,
}));

function readSnapshot(v: unknown): Snapshot | null {
  if (!v || typeof v !== 'object') return null;
  const s = obj(v);
  const c = obj(s.console);
  const p = obj(s.topology);
  const w = obj(s.wan);
  return {
    site_name: str(s.site_name), devices_total: count(s.devices_total), devices_online: count(s.devices_online),
    devices_offline: count(s.devices_offline), devices_updatable: count(s.devices_updatable),
    devices_update_unknown: count(s.devices_update_unknown), client_count: count(s.client_count), protect_ok: s.protect_ok !== false,
    devices: rows(s.devices).map(d => ({
      id: str(d.id), name: str(d.name) || 'UniFi device', model: str(d.model), ip: str(d.ip), online: d.online === true,
      kind: KINDS.has(str(d.kind)) ? (d.kind as DeviceKind) : 'other', firmware_version: str(d.firmware_version),
      firmware_updatable: flag(d.firmware_updatable),
    })),
    console: {
      name: str(c.name), gateway_ip: str(c.gateway_ip), uptime_sec: num(c.uptime_sec), network_version: str(c.network_version),
      network_up_to_date: flag(c.network_up_to_date), os_version: str(c.os_version), os_up_to_date: flag(c.os_up_to_date),
      cpu_pct: num(c.cpu_pct), memory_pct: num(c.memory_pct),
    },
    topology: {
      gateways: count(p.gateways), switches: count(p.switches), aps: count(p.aps), cameras: count(p.cameras), clients: count(p.clients),
      clients_wired: count(p.clients_wired), clients_wireless: count(p.clients_wireless),
    },
    wan: {
      isp_name: str(w.isp_name), availability_pct: num(w.availability_pct), ipv4: str(w.ipv4), rx_bps: num(w.rx_bps), tx_bps: num(w.tx_bps),
      rx_bytes: num(w.rx_bytes), tx_bytes: num(w.tx_bytes), latency_ms: num(w.latency_ms),
      monitors: rows(w.monitors).flatMap(m => {
        const ms = num(m.latency_ms);
        return ms === null ? [] : [{ label: str(m.label) || 'WAN', latency_ms: ms }];
      }),
    },
  };
}

export function readStatus(body: unknown): UnifiStatus {
  const b = obj(body);
  return {
    active: b.active === true, host: str(b.host), doorbell_watch: b.doorbell_watch === true, watcher_state: str(b.watcher_state),
    watcher_error: str(b.watcher_error), unread: count(b.unread_alerts), cameras: readCameras(b.cameras), snapshot: readSnapshot(b.snapshot),
    last_snapshot_at: str(b.last_snapshot_at), history: rows(b.throughput_history).map(s => ({ rx: num(s.rx_bps), tx: num(s.tx_bps) })),
  };
}

/** The alerts as the computer sends them, newest first, and how many rings are unread in all. */
export function readAlerts(body: unknown): { alerts: Alert[]; unread: number } {
  const b = obj(body);
  return {
    unread: count(b.unread),
    alerts: rows(b.events).filter(e => str(e.id)).map(e => ({
      id: str(e.id), kind: str(e.kind), device_name: str(e.device_name), occurred_at: str(e.occurred_at), read: !!e.read_at,
      summary: str(e.summary) || `Doorbell rang at ${str(e.device_name) || 'your door'}.`,
      channels: Object.entries(obj(e.channels)).filter((c): c is [string, string] => typeof c[1] === 'string'),
    })),
  };
}

/** The ring the banner should show now: the newest not seen before and still fresh, else the one it shows while that is
 *  still unread and fresh. `rings` is the computer's newest unread ones, newest first; all count as seen afterwards. */
export function nextRing(seen: ReadonlySet<string>, current: Alert | null, rings: Alert[], now: number): { show: Alert | null; seen: Set<string> } {
  const fresh = (a: Alert) => {
    const at = Date.parse(a.occurred_at);
    return Number.isNaN(at) || now - at <= RING_FRESH_MS;
  };
  const open = rings.filter(a => !a.read && fresh(a));
  return {
    show: open.find(a => !seen.has(a.id)) ?? open.find(a => a.id === current?.id) ?? null,
    seen: new Set([...seen, ...rings.map(a => a.id)]),
  };
}

/** The note on More's UniFi row. */
export const moreNote = (unread: number): string =>
  (unread > 0 ? `${unread} new doorbell ${unread === 1 ? 'ring' : 'rings'}` : 'Your network, cameras and doorbell');

export const isConnected = (c: Camera): boolean => c.state === 'connected' || c.state === 'online';
/** Doorbells first: on a phone the front door is what is looked for. */
export const doorbellsFirst = (cams: Camera[]): Camera[] => [...cams.filter(c => c.is_doorbell), ...cams.filter(c => !c.is_doorbell)];

export function watcherLabel(s: UnifiStatus | null): string {
  if (!s?.active) return 'Inactive';
  if (!s.doorbell_watch) return 'Paused';
  switch (s.watcher_state) {
    case 'watching': return 'Watching';
    case 'connecting': return 'Connecting…';
    case 'unavailable': return 'Protect unavailable';
    case 'error': return s.watcher_error ? `Error (${s.watcher_error})` : 'Error';
    default: return 'Off';
  }
}

const CHANNELS = new Map([['desktop', 'Desktop'], ['sonos', 'Sonos'], ['sms', 'SMS']]);
const OUTCOMES = new Map([
  ['sent', 'sent'], ['queued', 'notified'], ['off', 'off'], ['unavailable', 'unavailable'], ['not_configured', 'not set up'],
  ['capped', 'daily limit'], ['volume_zero', 'volume 0'], ['duplicate', 'skipped (duplicate)'], ['failed', 'failed'],
]);
export const channelLabel = ([channel, outcome]: [string, string]): string =>
  `${CHANNELS.get(channel) ?? channel}: ${OUTCOMES.get(outcome) ?? outcome}`;

const DASH = '—';

export function uptimeText(seconds: number | null): string {
  if (seconds === null) return DASH;
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : m ? `${m}m` : `${s}s`;
}

export function bitrate(bps: number | null): string {
  if (bps === null) return DASH;
  const n = Math.max(0, bps);
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} Gbps`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e8 ? 1 : 2)} Mbps`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)} Kbps`;
  return `${Math.round(n)} bps`;
}

export function bytesText(bytes: number | null): string {
  if (bytes === null) return DASH;
  const n = Math.max(0, bytes);
  if (n >= 1e12) return `${(n / 1e12).toFixed(2)} TB`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e11 ? 1 : 2)} GB`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} KB`;
  return `${Math.round(n)} B`;
}

export const totalTraffic = (w: Wan): number | null => (w.rx_bytes === null || w.tx_bytes === null ? null : w.rx_bytes + w.tx_bytes);

/** The latency pills: each monitored address, else the line's own latency. */
export const monitorsOf = (w: Wan): Monitor[] =>
  (w.monitors.length ? w.monitors : w.latency_ms === null ? [] : [{ label: 'WAN', latency_ms: w.latency_ms }]);

export interface Said { text: string; warn: boolean }

export const updateText = (upToDate: boolean | null): Said =>
  (upToDate === null ? { text: 'Unknown', warn: false } : upToDate ? { text: 'Up to date', warn: false } : { text: 'Update available', warn: true });

export function fleetUpdates(s: Snapshot): Said {
  if (!s.devices_total) return { text: DASH, warn: false };
  const n = s.devices_updatable;
  return n > 0 ? { text: `${n} update${n === 1 ? '' : 's'}`, warn: true } : updateText(s.devices_update_unknown > 0 ? null : true);
}

export const LIVE_WORDS = { live: 'Live', connecting: 'Connecting…', stale: 'Not current', none: 'Unavailable' } as const;

/** Whether the numbers on screen are current. `read`: the console has answered since this came on screen. Before that,
 *  and after a failed read, the numbers are the last ones known, which can be hours old. */
export function liveState(s: { online: boolean; failed: boolean; has: boolean; read: boolean }): keyof typeof LIVE_WORDS {
  if (s.online && !s.failed) return s.has && s.read ? 'live' : 'connecting';
  return s.has ? 'stale' : 'none';
}

const KIND_LABEL: Record<DeviceKind, string> = { gateway: 'Gateway', switch: 'Switch', ap: 'Access point', other: 'Device' };
const KIND_MANY: Record<Exclude<DeviceKind, 'other'>, string> = { gateway: 'Gateways', switch: 'Switches', ap: 'Access points' };
export type DeviceFilter = 'all' | Exclude<DeviceKind, 'other'>;

/** The chips over the device list, none for a short one. The counts are of the devices listed. */
export function deviceChips(devices: Device[]): { key: DeviceFilter; label: string }[] {
  if (devices.length < DEVICE_FILTER_MIN) return [];
  const kinds = (Object.keys(KIND_MANY) as (keyof typeof KIND_MANY)[])
    .map(k => ({ key: k, n: devices.filter(d => d.kind === k).length })).filter(k => k.n > 0);
  return [{ key: 'all', label: `All (${devices.length})` }, ...kinds.map(k => ({ key: k.key, label: `${KIND_MANY[k.key]} (${k.n})` }))];
}

/** The devices a chip shows; all of them when the chosen chip has gone from the row. */
export const filterDevices = (devices: Device[], filter: DeviceFilter): Device[] =>
  (filter === 'all' || !deviceChips(devices).some(c => c.key === filter) ? devices : devices.filter(d => d.kind === filter));

export const deviceLine = (d: Device): string =>
  [d.model || KIND_LABEL[d.kind], d.ip, d.firmware_version && `v${d.firmware_version}`].filter(Boolean).join(' · ');

/** One series of the throughput chart as an SVG path, a step a sample. A sample not reported leaves a gap. */
export function stepPath(values: (number | null)[], max: number, width: number, height: number): string {
  const list = values.length === 1 ? [values[0], values[0]] : values;
  const step = width / (list.length || 1);
  const at = (n: number) => Number(n.toFixed(1));
  let path = '';
  let open = false;
  list.forEach((v, i) => {
    if (v === null) { open = false; return; }
    const y = at(height - (Math.max(0, v) / max) * height);
    path += `${open ? ` V ${y}` : `${path ? ' ' : ''}M ${at(i * step)} ${y}`} H ${at((i + 1) * step)}`;
    open = true;
  });
  return path;
}

/** The top of the chart's one scale: the fastest sample either way, and never so low that an idle line looks busy. */
export const chartMax = (history: Sample[]): number => Math.max(1000, ...history.flatMap(s => [s.rx ?? 0, s.tx ?? 0]));

// Settings › Speakers: Sonos (GET /sonos/status, PUT /sonos/settings, POST /sonos/discover) and the Wi-Fi speakers
// (GET /speakers/status, PUT /speakers/settings, PUT /speakers/default, POST /speakers/look). Speaker names and models
// come from the devices: plain text. A port in part of the desktop's `src/gui/sonos.js` and `wifi-speakers.js`.

export interface SonosStatus {
  enabled: boolean;
  max_volume: number;
  rooms: string[];
  looking: boolean;
  last_look_at: string;
  error: string;
}

export type Protocol = 'airplay' | 'chromecast' | 'dlna';

export interface WifiSpeaker {
  key: string;
  name: string;
  model: string;
  also_sonos: boolean;
}

export interface ProtocolStatus {
  on: boolean;
  looking: boolean;
  last_look_at: string;
  error: string;
  speakers: WifiSpeaker[];
}

export interface WifiStatus {
  default: { key: string; name: string; protocol: string; found: boolean; protocol_on: boolean } | null;
  protocols: Record<Protocol, ProtocolStatus>;
}

export const PROTOCOLS: Protocol[] = ['airplay', 'chromecast', 'dlna'];
export const PROTOCOL_NAMES: Record<Protocol, string> = { airplay: 'AirPlay', chromecast: 'Chromecast', dlna: 'DLNA' };
export const SONOS_HELP = 'ZenBot can play your Sonos Favorites and playlists. Add music to Favorites in the Sonos app to make it playable.';
export const WIFI_HELP = 'Speakers ZenBot can find on your home network, and the one it will use by default. Nothing plays on them yet.';
export const NETWORK_LINE = 'Turning a speaker type on makes your computer listen on your home network.';
export const POLL_MS = 3000;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export function readSonosStatus(body: unknown): SonosStatus {
  const b = obj(body);
  return {
    enabled: b.enabled === true, max_volume: typeof b.max_volume === 'number' ? b.max_volume : 0,
    rooms: (Array.isArray(b.rooms) ? b.rooms : []).map(r => str(obj(r).name)).filter(Boolean),
    looking: b.looking === true, last_look_at: str(b.last_look_at), error: str(b.error),
  };
}

export function readWifiStatus(body: unknown): WifiStatus {
  const b = obj(body);
  const d = obj(b.default);
  const ps = obj(b.protocols);
  const protocols = {} as Record<Protocol, ProtocolStatus>;
  for (const p of PROTOCOLS) {
    const x = obj(ps[p]);
    protocols[p] = {
      on: x.on === true, looking: x.looking === true, last_look_at: str(x.last_look_at), error: str(x.error),
      speakers: (Array.isArray(x.speakers) ? x.speakers : []).map(obj).filter(s => str(s.key))
        .map(s => ({ key: str(s.key), name: str(s.name) || 'A speaker', model: str(s.model), also_sonos: s.also_sonos === true })),
    };
  }
  return {
    default: str(d.key) ? { key: str(d.key), name: str(d.name), protocol: str(d.protocol), found: d.found === true, protocol_on: d.protocol_on === true } : null,
    protocols,
  };
}

/** The line under the Sonos heading: off, looking, the speakers found, or why there are none. */
export function sonosLine(s: SonosStatus | null): string {
  if (!s) return '';
  if (!s.enabled) return 'Sonos is off. ZenBot will not look for speakers or control them.';
  if (s.looking) return 'Looking for speakers…';
  if (s.rooms.length) return `Found ${s.rooms.length} ${s.rooms.length === 1 ? 'speaker' : 'speakers'}: ${s.rooms.join(', ')}`;
  if (s.error) return 'Could not look for speakers. Try Look again.';
  return 'No Sonos found on your network. If you have one, check that your computer is on the same network, then press Look again.';
}

/** The limit a − or + press asks for, 0 to 100. */
export const stepLimit = (v: number, by: number): number => Math.min(100, Math.max(0, v + by));

/** The line about the default Wi-Fi speaker. */
export function defaultLine(s: WifiStatus | null): string {
  const d = s?.default;
  if (!d) return 'No default speaker.';
  const type = PROTOCOL_NAMES[d.protocol as Protocol] || d.protocol;
  const line = `Default speaker: ${d.name || 'a speaker no longer listed'} (${type})`;
  if (!d.protocol_on) return `${line} · ${type} is off`;
  if (!d.found) return `${line} · Not found on the last look`;
  return line;
}

/** The line under one speaker type, or '' when it lists speakers. */
export function protocolLine(p: ProtocolStatus, name: string): string {
  if (!p.on) return `Off. Turn on to look for ${name} speakers.`;
  if (p.looking) return 'Looking for speakers…';
  if (p.error) return 'Could not look for speakers. Try Look again.';
  if (!p.speakers.length) return `No ${name} speakers found.`;
  return '';
}

export const speakerDetail = (s: WifiSpeaker): string => [s.model, s.also_sonos ? 'Also in Sonos' : ''].filter(Boolean).join(' · ');

export const wifiLooking = (s: WifiStatus | null): boolean => !!s && PROTOCOLS.some(p => s.protocols[p].looking);
export const canLookWifi = (s: WifiStatus | null): boolean => !!s && PROTOCOLS.some(p => s.protocols[p].on && !s.protocols[p].looking);

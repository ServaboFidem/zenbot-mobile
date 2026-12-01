// Pairing: reading the QR's link, checking the address and the name, and the harness's own sentences.
// Pure, so it tests without a phone.

export const NAME_MAX = 60;

// The harness's sentences, word for word (src/harness/phone_routes.py, src/harness/phones.py). Code matches them.
export const BAD_CODE = 'That pairing code is not valid. Make a new one in Settings.';
export const BAD_BODY = 'Send a pairing code and a name.';
export const BAD_NAME = "A phone's name must be 1 to 60 characters.";
export const FULL = 'At most 10 phones. Revoke one first.';
export const DAMAGED = 'The list of paired phones could not be read. No phone can sign in until it is fixed.';

/** A tailnet machine name, `<machine>.<tailnet>.ts.net`: `a-z 0-9 -` labels, as the harness requires of its own name. */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** A port after the name: 1 to 65535, digits only, no leading zero. */
const PORT = /^[1-9][0-9]{0,4}$/;

/**
 * The host as the harness serves it, or null when it is not a tailnet name: lower case, no trailing dot, and the port
 * the computer serves ZenBot on (`name:8443`) unless it is 443, which is dropped.
 */
export function cleanHost(raw: string): string | null {
  let host = raw.trim().toLowerCase();
  host = host.replace(/^https:\/\//, '').replace(/\/+$/, '');
  let port = '';
  const colon = host.indexOf(':');
  if (colon >= 0) {
    port = host.slice(colon + 1);
    host = host.slice(0, colon);
    if (!PORT.test(port) || Number(port) > 65535) return null;
    if (port === '443') port = '';
  }
  host = host.replace(/\.$/, '');
  if (host.length > 253 || !host.endsWith('.ts.net')) return null;
  const labels = host.split('.');
  if (labels.length < 4 || !labels.every(l => LABEL.test(l))) return null;
  return port ? `${host}:${port}` : host;
}

/** The machine's own name, for "Pairing with sam-desktop". */
export const machineOf = (host: string) => host.split('.')[0];

export interface PairLink {
  host: string;
  code: string;
}

/** `openzenbot-pair:v1?host=<name>&code=<code>` (src/gui/phone.js `pairLink`), or null for anything else. */
export function parsePairLink(text: string): PairLink | null {
  const prefix = 'openzenbot-pair:v1?';
  if (typeof text !== 'string' || !text.startsWith(prefix) || text.length > 1000) return null;
  const params: Record<string, string> = {};
  for (const part of text.slice(prefix.length).split('&')) {
    const eq = part.indexOf('=');
    if (eq < 1) return null;
    const key = part.slice(0, eq);
    if (key in params) return null; // a key twice is not a link the desktop makes
    try {
      params[key] = decodeURIComponent(part.slice(eq + 1));
    } catch {
      return null;
    }
  }
  const host = cleanHost(params.host ?? '');
  const code = cleanCode(params.code ?? '');
  return host && code ? { host, code } : null;
}

/** A pairing code as typed or scanned: `secrets.token_urlsafe(32)` is URL-safe base64, so spaces are dropped. */
export function cleanCode(raw: string): string | null {
  const code = raw.replace(/\s+/g, '');
  return /^[A-Za-z0-9_-]{1,200}$/.test(code) ? code : null;
}

// Control and format characters, U+2028 and U+2029 included: the harness removes them before counting.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;

/** The name as the harness will store it. */
export const cleanName = (raw: string) => raw.replace(CONTROL, '').trim();

/** The sentence a name is refused with before it is sent, or null when the harness will take it. */
export function nameProblem(raw: string): string | null {
  const name = cleanName(raw);
  if (!name) return BAD_BODY;
  if (name.length > NAME_MAX) return BAD_NAME;
  return null;
}

/** A pairing refusal is shown as the harness's own sentence; a code refusal gets the five-tries line and a rescan. */
export const isCodeRefusal = (sentence: string) => sentence === BAD_CODE;

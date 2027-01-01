// Settings › Memory › Obsidian: whether the computer searches the owner's Obsidian vaults (GET /obsidian/status, PUT
// /obsidian/settings, POST /obsidian/refresh). A port in part of the desktop's `src/gui/ObsidianSettings.jsx`: keep the
// sentences equal. Obsidian and its command line are installed on the computer. Vault names are plain text.

export interface Vault { id: string; name: string; open: boolean }
export interface ObsidianStatus {
  installed: boolean; cli_enabled: boolean; available: boolean; active: boolean;
  /** The one vault searched, '' for all of them. */
  vault: string;
  vaults: Vault[];
}

export const ALL_VAULTS = 'All detected vaults';
export const ABOUT = 'Search your local Obsidian vault alongside Hindsight memory, and enable the Librarian bot with Obsidian skills.';

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function readObsidian(body: unknown): ObsidianStatus {
  const b = obj(body);
  return {
    installed: b.installed === true, cli_enabled: b.cli_enabled === true, available: b.available === true, active: b.active === true,
    vault: str(b.vault),
    vaults: (Array.isArray(b.vaults) ? b.vaults : []).map(obj).filter(v => str(v.name))
      .map(v => ({ id: str(v.id) || str(v.name), name: str(v.name), open: v.open === true })),
  };
}

/** What is missing on the computer, '' when nothing is. */
export function missing(s: ObsidianStatus): string {
  if (s.available) return '';
  return s.installed
    ? 'Obsidian is installed, but Obsidian CLI is off. Turn on Command line interface in Obsidian Settings > General, then click Check again.'
    : 'Install Obsidian and turn on Obsidian CLI in Obsidian Settings > General to enable Obsidian as a local knowledgebase.';
}

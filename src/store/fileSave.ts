// Save targets: where the app mirrors its data as a JSON file (same format as "Save backup").
//  - Desktop app (Electron): a real file path via the preload bridge. Linked automatically on
//    first launch to Documents\D2 Armor Planner\d2-armor-save.json; no permission prompts.
//  - Browser (Edge/Chrome): File System Access API handle the user picks.
//  - Anything else: not supported; the manual backup still works.

export interface DesktopBridge {
  isDesktop: true;
  defaultSavePath(): Promise<string>;
  readFile(path: string): Promise<string | null>;
  writeFile(path: string, text: string): Promise<void>;
  chooseSavePath(suggestedName: string): Promise<string | null>;
  chooseOpenPath(): Promise<string | null>;
  saveAs(suggestedName: string, text: string): Promise<'saved' | 'cancelled'>;
  /** Binary files (e.g. .xlsx). Older desktop builds don't have it. */
  saveAsBytes?(suggestedName: string, bytes: Uint8Array): Promise<'saved' | 'cancelled'>;
  showInFolder(path: string): Promise<void>;
  version(): Promise<string>;
  // automatic updates (older builds may not have these)
  updateState?(): Promise<UpdateState>;
  checkForUpdates?(): Promise<UpdateState>;
  installUpdate?(): Promise<void>;
  postponeUpdate?(): Promise<UpdateState>;
  setAutoUpdate?(on: boolean): Promise<UpdateState>;
  onUpdate?(cb: (s: UpdateState) => void): () => void;
}

export interface UpdateState {
  status: 'unsupported' | 'idle' | 'checking' | 'latest' | 'downloading' | 'downloaded' | 'error';
  /** Why updates are unavailable: portable build or running from source. */
  reason?: 'portable' | 'dev';
  enabled: boolean;
  current: string;
  version?: string;
  percent?: number;
  lastChecked?: number;
  error?: string;
  notes?: string;
  /** When set, the app restarts into the downloaded update at this time (ms since epoch). */
  restartAt?: number;
}

export const desktop = (): DesktopBridge | null => {
  try { return (window as unknown as { desktop?: DesktopBridge }).desktop ?? null; } catch { return null; }
};

export interface SaveTarget {
  kind: 'desktop' | 'browser';
  name: string;
  /** Full path for desktop targets. */
  path?: string;
  write(text: string): Promise<void>;
  permission(ask: boolean): Promise<PermissionState>;
  /** What gets stored in IndexedDB to restore the link next launch. */
  persisted: unknown;
}

type PickerWindow = Window & {
  showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (o: unknown) => Promise<FileSystemFileHandle[]>;
};
type PermHandle = FileSystemFileHandle & {
  queryPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>;
};
const TYPES = [{ description: 'D2 Armor Planner save', accept: { 'application/json': ['.json'] } }];
const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

export function fileSaveSupported(): boolean {
  if (desktop()) return true;
  try {
    const w = window as PickerWindow;
    return typeof w.showSaveFilePicker === 'function' && window.self === window.top;
  } catch { return false; }
}

export function desktopTarget(path: string): SaveTarget {
  const d = desktop()!;
  return { kind: 'desktop', name: baseName(path), path, persisted: { desktopPath: path }, write: (t) => d.writeFile(path, t), permission: async () => 'granted' };
}

function browserTarget(handle: FileSystemFileHandle): SaveTarget {
  return {
    kind: 'browser', name: handle.name, persisted: handle,
    write: async (text) => { const w = await handle.createWritable(); await w.write(text); await w.close(); },
    permission: async (ask) => {
      const h = handle as PermHandle;
      try {
        const q = (await h.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
        if (q === 'granted' || !ask) return q;
        return (await h.requestPermission?.({ mode: 'readwrite' })) ?? 'denied';
      } catch { return 'denied'; }
    },
  };
}

/** Rebuild a target from what was stored in IndexedDB. */
export function restoreTarget(persisted: unknown): SaveTarget | null {
  if (!persisted) return null;
  const p = persisted as { desktopPath?: string };
  if (p.desktopPath) return desktop() ? desktopTarget(p.desktopPath) : null;
  if (desktop()) return null;
  return typeof (persisted as FileSystemFileHandle).createWritable === 'function' ? browserTarget(persisted as FileSystemFileHandle) : null;
}

export async function pickNewTarget(): Promise<SaveTarget | null> {
  const d = desktop();
  if (d) { const p = await d.chooseSavePath('d2-armor-save.json'); return p ? desktopTarget(p) : null; }
  const h = await (window as PickerWindow).showSaveFilePicker!({ suggestedName: 'd2-armor-save.json', types: TYPES });
  return browserTarget(h);
}

export async function pickExistingTarget(): Promise<{ target: SaveTarget; text: string } | null> {
  const d = desktop();
  if (d) {
    const p = await d.chooseOpenPath();
    if (!p) return null;
    const text = await d.readFile(p);
    return text == null ? null : { target: desktopTarget(p), text };
  }
  const [h] = await (window as PickerWindow).showOpenFilePicker!({ types: TYPES, multiple: false });
  return { target: browserTarget(h), text: await (await h.getFile()).text() };
}

// App state: inventory, builds, presets and settings, persisted to IndexedDB on every change.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { idb } from './db';
import { ArmorItem, Build, ClassId, OptimizeResult, StatGoal, StatId, SubclassConfig } from '../engine/types';
import { exampleInventory, exampleBuild } from './examples';
import { desktop, desktopTarget, fileSaveSupported, pickExistingTarget, pickNewTarget, restoreTarget, SaveTarget } from './fileSave';
import { makeBackup, parseBackup } from './io';

export interface SaveFileState {
  supported: boolean;
  status: 'none' | 'linked' | 'needsPermission' | 'error';
  /** 'desktop' when running as the Windows app. */
  kind: 'desktop' | 'browser' | null;
  name: string | null;
  path: string | null;
  lastSaved: number | null;
  error: string | null;
}

export interface Preset {
  id: string;
  kind: 'priorities' | 'subclass';
  name: string;
  classType?: ClassId;
  stats?: Record<StatId, StatGoal>;
  subclass?: SubclassConfig;
}

export interface Settings {
  activeClass: ClassId;
  activeBuildId: string | null;
  favoriteSets: number[];
  maxSearchSeconds: number;
  examplesLoaded: boolean;
  firstRunDone: boolean;
  bungieApiKey: string;
}

const DEFAULT_SETTINGS: Settings = {
  activeClass: 'warlock', activeBuildId: null, favoriteSets: [], maxSearchSeconds: 45,
  examplesLoaded: false, firstRunDone: false, bungieApiKey: '',
};

interface StoreValue {
  ready: boolean;
  storageOk: boolean;
  items: ArmorItem[];
  builds: Build[];
  presets: Preset[];
  settings: Settings;
  results: Record<string, OptimizeResult>;
  setSettings: (p: Partial<Settings>) => void;
  saveItem: (it: ArmorItem) => void;
  saveItems: (its: ArmorItem[]) => void;
  deleteItems: (ids: string[]) => void;
  saveBuild: (b: Build) => void;
  deleteBuild: (id: string) => void;
  savePreset: (p: Preset) => void;
  deletePreset: (id: string) => void;
  setResult: (r: OptimizeResult) => void;
  replaceAll: (items: ArmorItem[], builds: Build[], presets: Preset[], settings?: Partial<Settings>) => Promise<void>;
  removeExamples: () => void;
  /** Delete pieces and clear any build references to them. Returns names of builds that changed. */
  removeItemsEverywhere: (ids: string[]) => string[];
  saveFile: SaveFileState;
  linkNewSaveFile: () => Promise<string>;
  openSaveFile: () => Promise<string>;
  reconnectSaveFile: () => Promise<string>;
  unlinkSaveFile: () => void;
  showSaveFileInFolder: () => void;
}

const Ctx = createContext<StoreValue | null>(null);
export const useStore = () => useContext(Ctx)!;

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [storageOk, setStorageOk] = useState(true);
  const [items, setItems] = useState<ArmorItem[]>([]);
  const [builds, setBuilds] = useState<Build[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [results, setResults] = useState<Record<string, OptimizeResult>>({});
  const persist = useRef(true);
  const handleRef = useRef<SaveTarget | null>(null);
  const [saveFile, setSaveFile] = useState<SaveFileState>({ supported: false, status: 'none', kind: null, name: null, path: null, lastSaved: null, error: null });

  useEffect(() => {
    (async () => {
      try {
        const [its, bs, ps, kv] = await Promise.all([idb.all<ArmorItem>('items'), idb.all<Build>('builds'), idb.all<Preset>('presets'), idb.all<{ key: string; value: unknown }>('kv')]);
        let s: Settings = { ...DEFAULT_SETTINGS, ...((kv.find((x) => x.key === 'settings')?.value as Partial<Settings>) ?? {}) };
        // Desktop app: the save file is the durable copy. Link it automatically, and if this
        // install has no data yet (first launch or reinstall), load from it.
        const d = desktop();
        let target = restoreTarget(kv.find((x) => x.key === 'saveFileHandle')?.value);
        if (d && !target) target = desktopTarget(await d.defaultSavePath());
        if (d && target && !its.length && !bs.length) {
          const text = await d.readFile(target.path!);
          if (text) {
            try {
              const b = parseBackup(text);
              its.push(...b.items); bs.push(...b.builds); ps.push(...(b.presets as Preset[]));
              const st = (b.kv.find((x) => (x as { key: string }).key === 'settings') as { value?: Partial<Settings> } | undefined)?.value ?? {};
              s = { ...s, ...st, firstRunDone: true, bungieApiKey: s.bungieApiKey };
              await idb.putMany('items', b.items); await idb.putMany('builds', b.builds); await idb.putMany('presets', b.presets);
              await idb.put('kv', { key: 'settings', value: s });
            } catch { /* unreadable save file: keep going with an empty app */ }
          }
        }
        if (!s.firstRunDone && !its.length && !bs.length) {
          const ex = exampleInventory();
          const b = exampleBuild();
          its.push(...ex); bs.push(b);
          s.examplesLoaded = true; s.firstRunDone = true; s.activeBuildId = b.id; s.activeClass = 'warlock';
          await idb.putMany('items', ex); await idb.put('builds', b); await idb.put('kv', { key: 'settings', value: s });
        }
        setItems(its); setBuilds(bs); setPresets(ps); setSettingsState(s);
        const supported = fileSaveSupported();
        if (supported && target) {
          handleRef.current = target;
          if (target.kind === 'desktop') { try { await idb.put('kv', { key: 'saveFileHandle', value: target.persisted }); } catch { /* ignore */ } }
          const perm = await target.permission(false);
          setSaveFile({ supported, status: perm === 'granted' ? 'linked' : 'needsPermission', kind: target.kind, name: target.name, path: target.path ?? null, lastSaved: null, error: null });
        } else setSaveFile((p) => ({ ...p, supported, kind: d ? 'desktop' : supported ? 'browser' : null }));
      } catch {
        setStorageOk(false);
        persist.current = false;
        const ex = exampleInventory(); const b = exampleBuild();
        setItems(ex); setBuilds([b]); setSettingsState({ ...DEFAULT_SETTINGS, examplesLoaded: true, firstRunDone: true, activeBuildId: b.id });
      }
      setReady(true);
    })();
  }, []);

  const write = useCallback((fn: () => Promise<void>) => { if (persist.current) fn().catch(() => setStorageOk(false)); }, []);

  const setSettings = useCallback((p: Partial<Settings>) => {
    setSettingsState((prev) => { const next = { ...prev, ...p }; write(() => idb.put('kv', { key: 'settings', value: next })); return next; });
  }, [write]);

  const saveItems = useCallback((its: ArmorItem[]) => {
    const stamped = its.map((i) => ({ ...i, updatedAt: Date.now() }));
    setItems((prev) => { const m = new Map(prev.map((i) => [i.id, i])); for (const i of stamped) m.set(i.id, i); return [...m.values()]; });
    write(() => idb.putMany('items', stamped));
  }, [write]);
  const saveItem = useCallback((it: ArmorItem) => saveItems([it]), [saveItems]);
  const deleteItems = useCallback((ids: string[]) => {
    setItems((prev) => prev.filter((i) => !ids.includes(i.id)));
    write(async () => { for (const id of ids) await idb.del('items', id); });
  }, [write]);

  const saveBuild = useCallback((b: Build) => {
    const s = { ...b, updatedAt: Date.now() };
    setBuilds((prev) => [...prev.filter((x) => x.id !== b.id), s]);
    write(() => idb.put('builds', s));
  }, [write]);
  const deleteBuild = useCallback((id: string) => {
    setBuilds((prev) => prev.filter((b) => b.id !== id));
    write(() => idb.del('builds', id));
  }, [write]);
  const savePreset = useCallback((p: Preset) => { setPresets((prev) => [...prev.filter((x) => x.id !== p.id), p]); write(() => idb.put('presets', p)); }, [write]);
  const deletePreset = useCallback((id: string) => { setPresets((prev) => prev.filter((x) => x.id !== id)); write(() => idb.del('presets', id)); }, [write]);
  const setResult = useCallback((r: OptimizeResult) => setResults((prev) => ({ ...prev, [`${r.buildId}:${r.mode}`]: r, [`${r.buildId}:last`]: r })), []);

  const replaceAll = useCallback(async (its: ArmorItem[], bs: Build[], ps: Preset[], st?: Partial<Settings>) => {
    setItems(its); setBuilds(bs); setPresets(ps);
    const next = { ...settings, ...(st ?? {}), examplesLoaded: false, firstRunDone: true };
    setSettingsState(next);
    if (persist.current) {
      await idb.clear('items'); await idb.clear('builds'); await idb.clear('presets');
      await idb.putMany('items', its); await idb.putMany('builds', bs); await idb.putMany('presets', ps);
      await idb.put('kv', { key: 'settings', value: next });
    }
  }, [settings]);

  const removeExamples = useCallback(() => {
    const exIds = items.filter((i) => i.notes === EXAMPLE_NOTE).map((i) => i.id);
    deleteItems(exIds);
    for (const b of builds) if (b.notes === EXAMPLE_NOTE) deleteBuild(b.id);
    setSettings({ examplesLoaded: false, activeBuildId: null });
  }, [items, builds, deleteItems, deleteBuild, setSettings]);

  const removeItemsEverywhere = useCallback((ids: string[]) => {
    const gone = new Set(ids);
    const changed: string[] = [];
    for (const b of builds) {
      const pinned = Object.fromEntries(Object.entries(b.pinned).filter(([, v]) => !v || !gone.has(v)));
      let exotic = b.exotic;
      if (exotic.kind === 'exotic' && ((exotic.pinnedItemId && gone.has(exotic.pinnedItemId)) || (exotic.excludedItemIds ?? []).some((x) => gone.has(x)))) {
        exotic = { ...exotic, pinnedItemId: exotic.pinnedItemId && gone.has(exotic.pinnedItemId) ? null : exotic.pinnedItemId, excludedItemIds: (exotic.excludedItemIds ?? []).filter((x) => !gone.has(x)) };
      }
      if (Object.values(b.pinned).some((v) => v && gone.has(v)) || exotic !== b.exotic) {
        saveBuild({ ...b, pinned, exotic });
        changed.push(b.name);
      }
    }
    deleteItems(ids);
    return changed;
  }, [builds, saveBuild, deleteItems]);

  // ---------- linked save file ----------
  const snapshot = useCallback(() => JSON.stringify(makeBackup(items, builds, presets, [{ key: 'settings', value: { ...settings, bungieApiKey: '' } }]), null, 1), [items, builds, presets, settings]);
  const writeNow = useCallback(async (t: SaveTarget, text: string) => {
    try { await t.write(text); setSaveFile((p) => ({ ...p, status: 'linked', kind: t.kind, name: t.name, path: t.path ?? null, lastSaved: Date.now(), error: null })); }
    catch (e) { setSaveFile((p) => ({ ...p, status: 'error', error: (e as Error).message || 'Could not write the save file.' })); }
  }, []);
  // auto-save shortly after any change
  useEffect(() => {
    if (!ready || saveFile.status !== 'linked' || !handleRef.current) return;
    const t = handleRef.current; const text = snapshot();
    const timer = setTimeout(() => { void writeNow(t, text); }, 1200);
    return () => clearTimeout(timer);
  }, [ready, items, builds, presets, settings, saveFile.status, snapshot, writeNow]);

  const remember = useCallback(async (t: SaveTarget | null) => {
    handleRef.current = t;
    if (!persist.current) return;
    try { if (t) await idb.put('kv', { key: 'saveFileHandle', value: t.persisted }); else await idb.del('kv', 'saveFileHandle'); } catch { /* handle not storable in this browser */ }
  }, []);

  const linkNewSaveFile = useCallback(async () => {
    try {
      const t = await pickNewTarget();
      if (!t) return 'No file chosen.';
      await remember(t);
      await writeNow(t, snapshot());
      return `Saving to ${t.path ?? t.name}.`;
    } catch (e) { return (e as Error).name === 'AbortError' ? 'No file chosen.' : `Could not link the file: ${(e as Error).message}`; }
  }, [remember, writeNow, snapshot]);

  const openSaveFile = useCallback(async () => {
    try {
      const picked = await pickExistingTarget();
      if (!picked) return 'No file chosen.';
      const b = parseBackup(picked.text);
      await replaceAll(b.items, b.builds, b.presets as Preset[], (b.kv.find((x) => (x as { key: string }).key === 'settings') as { value?: Partial<Settings> } | undefined)?.value);
      await remember(picked.target);
      setSaveFile((p) => ({ ...p, status: 'linked', kind: picked.target.kind, name: picked.target.name, path: picked.target.path ?? null, lastSaved: Date.now(), error: null }));
      return `Loaded ${b.items.length} armor pieces and ${b.builds.length} builds from ${picked.target.name}. Changes now save to it.`;
    } catch (e) { return (e as Error).name === 'AbortError' ? 'No file chosen.' : (e as Error).message; }
  }, [replaceAll, remember]);

  const reconnectSaveFile = useCallback(async () => {
    const t = handleRef.current;
    if (!t) return 'No save file linked.';
    const perm = await t.permission(true);
    if (perm !== 'granted') { setSaveFile((p) => ({ ...p, status: 'needsPermission' })); return 'Permission was not granted.'; }
    await writeNow(t, snapshot());
    return `Saving to ${t.name} again.`;
  }, [writeNow, snapshot]);

  const unlinkSaveFile = useCallback(() => {
    void remember(null);
    setSaveFile((p) => ({ ...p, status: 'none', name: null, path: null, lastSaved: null, error: null }));
  }, [remember]);

  const showSaveFileInFolder = useCallback(() => { const p = handleRef.current?.path; if (p) void desktop()?.showInFolder(p); }, []);

  const value = useMemo<StoreValue>(() => ({
    ready, storageOk, items, builds, presets, settings, results, setSettings, saveItem, saveItems, deleteItems,
    saveBuild, deleteBuild, savePreset, deletePreset, setResult, replaceAll, removeExamples,
    removeItemsEverywhere, saveFile, linkNewSaveFile, openSaveFile, reconnectSaveFile, unlinkSaveFile, showSaveFileInFolder,
  }), [ready, storageOk, items, builds, presets, settings, results, setSettings, saveItem, saveItems, deleteItems, saveBuild, deleteBuild, savePreset, deletePreset, setResult, replaceAll, removeExamples,
    removeItemsEverywhere, saveFile, linkNewSaveFile, openSaveFile, reconnectSaveFile, unlinkSaveFile, showSaveFileInFolder]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const EXAMPLE_NOTE = 'Example item — remove when you add your own armor';

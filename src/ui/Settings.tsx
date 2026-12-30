import { useState } from 'react';
import { DATA_VERSIONS, EXOTICS, FRAGMENTS, rules, SET_META } from '../engine/gameData';
import { csvToItems, itemsToCsv, makeBackup, mergeItems, parseBackup, saveFile } from '../store/io';
import { armorWorkbook } from '../store/armorExport';
import { useStore } from '../store/store';
import { ConfirmButton, useToast } from './common';
import { DimImport } from './DimImport';
import { useUpdates } from './useUpdates';

export function SettingsPage() {
  const S = useStore();
  const { toast, node } = useToast();
  const [text, setText] = useState('');
  const [report, setReport] = useState<string[]>([]);
  const [dim, setDim] = useState(false);
  const upd = useUpdates();

  const backupText = () => JSON.stringify(makeBackup(S.items, S.builds, S.presets, [{ key: 'settings', value: S.settings }]), null, 1);
  const readFile = (f: File | undefined, cb: (t: string) => void) => { if (!f) return; const r = new FileReader(); r.onload = () => cb(String(r.result)); r.readAsText(f); };

  const restore = async (t: string) => {
    try {
      const b = parseBackup(t);
      await S.replaceAll(b.items, b.builds, b.presets as never[], (b.kv.find((x) => (x as { key: string }).key === 'settings') as { value?: object } | undefined)?.value);
      setReport([`Restored ${b.items.length} armor pieces and ${b.builds.length} builds from ${b.exportedAt.slice(0, 10)}.`]);
    } catch (e) { setReport([(e as Error).message]); }
  };
  const importCsv = (t: string) => {
    const { items, errors } = csvToItems(t);
    const m = mergeItems(S.items, items);
    S.saveItems(m.merged);
    setReport([`Added ${m.added}, updated ${m.updated}, skipped ${m.skipped} locked.`, ...errors]);
  };

  return (
    <div className="page">
      <div className="page-head"><div><span className="eyebrow">Settings</span><h1>Data & integrations</h1></div></div>
      {!S.storageOk && <div className="notice bad">This browser is blocking local storage, so changes will be lost when you close the page. Export a backup to keep your data.</div>}

      <div className="grid grid-2">
        {upd.state && (
          <section className="panel">
            <div className="panel-head"><h3>App updates</h3>
              <span className={`chip ${upd.state.status === 'downloaded' ? 'accent' : upd.state.status === 'error' ? 'warn' : upd.state.status === 'latest' ? 'good' : ''}`}>
                {{ unsupported: 'Manual', idle: 'Automatic', checking: 'Checking…', latest: 'Up to date', downloading: `Downloading ${upd.state.percent ?? 0}%`, downloaded: `v${upd.state.version} ready`, error: 'Check failed' }[upd.state.status]}
              </span></div>
            <span className="small muted">You're on <b>v{upd.state.current}</b>. {upd.state.status === 'unsupported'
              ? upd.state.reason === 'portable' ? 'The portable version can’t update itself — use the installer for automatic updates, or download new versions from GitHub Releases.' : 'Updates are only checked in the installed app.'
              : 'Every time the app opens it checks GitHub for a new version. If there is one, it downloads it and restarts into it after a 10-second countdown (click Later to wait until you close the app). It also checks every few hours while open; those updates install when you close the app. Your armor, builds and save file are kept.'}</span>
            {upd.state.lastChecked && <span className="small faint">Last checked {new Date(upd.state.lastChecked).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>}
            {upd.state.status === 'error' && <div className="notice warn small">{upd.state.error}</div>}
            {upd.state.status !== 'unsupported' && (
              <>
                <label className="check"><input id="set-autoupdate" type="checkbox" checked={upd.state.enabled} onChange={(e) => upd.setEnabled(e.target.checked)} /> Update automatically</label>
                <div className="row">
                  {upd.state.status === 'downloaded'
                    ? <button className="btn primary" onClick={upd.install}>Restart to update to v{upd.state.version}</button>
                    : <button className="btn" disabled={upd.state.status === 'checking' || upd.state.status === 'downloading'} onClick={upd.check}>Check for updates now</button>}
                </div>
              </>
            )}
          </section>
        )}
        <section className="panel">
          <div className="panel-head"><h3>Save file</h3>
            <span className={`chip ${S.saveFile.status === 'linked' ? 'good' : S.saveFile.status === 'none' ? '' : 'warn'}`}>{S.saveFile.status === 'linked' ? 'Auto-saving' : S.saveFile.status === 'needsPermission' ? 'Needs permission' : S.saveFile.status === 'error' ? 'Error' : 'Not linked'}</span></div>
          {S.saveFile.supported ? (
            <>
              <span className="small muted">{S.saveFile.kind === 'desktop'
                ? 'The desktop app writes your armor, builds and presets to this file about a second after every change, including each DIM import. If you reinstall, it loads from this file automatically.'
                : 'Link a file on your PC (for example in C:\\Destiny 2 Armor Tracker) and the app writes your armor, builds and presets to it about a second after every change, including each DIM import. Open the same file later, in this or another browser, to pick up where you left off.'}</span>
              {S.saveFile.name && <span className="small" style={{ overflowWrap: 'anywhere' }}>File: <b>{S.saveFile.path ?? S.saveFile.name}</b>{S.saveFile.lastSaved ? <span className="muted"> · last saved {new Date(S.saveFile.lastSaved).toLocaleTimeString()}</span> : null}</span>}
              {S.saveFile.error && <div className="notice bad small">{S.saveFile.error}</div>}
              <div className="row">
                {S.saveFile.status === 'needsPermission' && <button className="btn primary" onClick={async () => toast(await S.reconnectSaveFile())}>Reconnect save file</button>}
                <button className={`btn${S.saveFile.status === 'none' ? ' primary' : ''}`} onClick={async () => toast(await S.linkNewSaveFile())}>{S.saveFile.status === 'none' ? 'Create save file…' : 'Save to a new file…'}</button>
                <button className="btn" onClick={async () => toast(await S.openSaveFile())}>Open save file…</button>
                {S.saveFile.path && <button className="btn" onClick={S.showSaveFileInFolder}>Show in folder</button>}
                {S.saveFile.status !== 'none' && S.saveFile.kind !== 'desktop' && <button className="btn ghost" onClick={S.unlinkSaveFile}>Stop auto-saving</button>}
              </div>
              <span className="small faint">Opening a save file replaces what's in the app with the file's contents.{S.saveFile.kind === 'desktop' ? '' : ' After a browser restart you may be asked once to allow access to the file again.'}</span>
            </>
          ) : (
            <span className="small muted">This browser can't write to a file automatically (that needs Edge or Chrome, opening D2 Armor Planner.html directly). Your data is kept in the browser; use Save backup below to store a file copy.</span>
          )}
        </section>

        <section className="panel">
          <h3>Backup & restore</h3>
          <span className="small muted">Your armor and builds are stored only in this browser. Back them up to move between devices or keep a copy.</span>
          <div className="row">
            <button className="btn primary" onClick={async () => toast(await saveFile(`d2-armor-backup-${new Date().toISOString().slice(0, 10)}.json`, backupText()))}>Save backup (JSON)</button>
            <button className="btn" onClick={async () => toast(await saveFile('d2-armor-inventory.csv', itemsToCsv(S.items)))}>Export inventory (CSV)</button>
            <button className="btn" disabled={!S.items.length} onClick={async () => toast(await saveFile(`d2-armor-by-set-${new Date().toLocaleDateString('en-CA')}.xlsx`, armorWorkbook(S.items)))}>Export spreadsheet by set (Excel)</button>
            <button className="btn" onClick={() => setText(backupText())}>Show backup text</button>
          </div>
          <div className="row">
            <label className="btn">Restore backup…<input id="st-restore" type="file" accept=".json,application/json" hidden onChange={(e) => readFile(e.target.files?.[0], restore)} /></label>
            <button className="btn primary" onClick={() => setDim(true)}>Import DIM armor CSV…</button>
            <label className="btn">Import planner CSV…<input id="st-csv" type="file" accept=".csv,text/csv" hidden onChange={(e) => readFile(e.target.files?.[0], importCsv)} /></label>
          </div>
          <label className="field">Backup text (copy, or paste a backup here)
            <textarea id="st-text" rows={5} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="row">
            <button className="btn small" disabled={!text} onClick={() => { navigator.clipboard?.writeText(text).then(() => toast('Copied.'), () => toast('Select the text and copy it manually.')); }}>Copy</button>
            <button className="btn small" disabled={!text} onClick={() => restore(text)}>Restore from text</button>
          </div>
          {report.length > 0 && <div className="notice"><ul className="plain small">{report.map((r, i) => <li key={i}>{r}</li>)}</ul></div>}
          <span className="small faint">Restoring replaces everything stored here. Imports merge by record id and Bungie instance id, so the same piece is never added twice; locked pieces are left untouched.</span>
        </section>

        <section className="panel">
          <h3>Optimizer</h3>
          <label className="field" style={{ maxWidth: 260 }}>Search time limit (seconds)
            <input id="st-maxs" type="number" min={5} max={300} value={S.settings.maxSearchSeconds} onChange={(e) => S.setSettings({ maxSearchSeconds: Math.max(5, Math.min(300, Number(e.target.value) || 45)) })} />
          </label>
          <span className="small muted">Results reached within the limit are proven optimal. If the limit is hit, the result is labelled as not proven.</span>
          <hr className="divider" />
          <h3>Game data</h3>
          <table><tbody>
            <tr><td className="muted small">Rules version</td><td className="num small">{DATA_VERSIONS.rules}</td></tr>
            <tr><td className="muted small">Bungie manifest</td><td className="num small">{SET_META.manifestVersion}</td></tr>
            <tr><td className="muted small">Armor sets</td><td className="num small">{SET_META.setCount} (manifest count {SET_META.setCount}, complete)</td></tr>
            <tr><td className="muted small">Armor 3.0 Exotics</td><td className="num small">{EXOTICS.length}</td></tr>
            <tr><td className="muted small">Fragments</td><td className="num small">{FRAGMENTS.length}</td></tr>
          </tbody></table>
          <details><summary>Verified rules and sources</summary>
            <ul className="plain small" style={{ marginTop: 6 }}>
              <li>Masterwork: {rules.masterwork.source}</li>
              <li>Stat mods: +{rules.statMods.major.value} for {rules.statMods.major.cost} energy, +{rules.statMods.minor.value} for {rules.statMods.minor.cost}. {rules.statMods.source}.</li>
              <li>Energy: Tier 5 = {rules.energy.tier5Capacity}, other tiers = {rules.energy.otherCapacity}. {rules.energy.source}</li>
              <li>Tuning: {rules.tuning.source}</li>
              <li>Exotics: {rules.exotics.source}</li>
              <li>Lower-tier stat totals: {rules.tiers.lowerTierTotals.status} ({rules.tiers.lowerTierTotals.source}).</li>
              <li>{rules.tuning.negativeClampNote}</li>
            </ul>
          </details>
        </section>

        <section className="panel">
          <h3>Bungie.net sync</h3>
          <span className="small muted">Automatic inventory import is designed but not switched on. It will use Bungie's official sign-in (you approve on bungie.net; this app never sees your password), read your characters and vault read-only, and show every imported piece for review before merging. Pieces are matched by Bungie instance id, so nothing is duplicated.</span>
          <label className="field">Bungie API key (optional, stored only in this browser)
            <input id="st-key" type="password" value={S.settings.bungieApiKey} onChange={(e) => S.setSettings({ bungieApiKey: e.target.value })} placeholder="From bungie.net/en/Application" />
          </label>
          <span className="small faint">Until sync is live, add armor manually or import a CSV. DIM community insights are not read automatically; there is no documented public API for them.</span>
        </section>

        <section className="panel">
          <h3>Reset</h3>
          <span className="small muted">Deletes all armor, builds and presets stored in this browser. Save a backup first.</span>
          <ConfirmButton className="btn danger" label="Delete all local data" confirmLabel="Click again to delete everything" onConfirm={async () => { await S.replaceAll([], [], []); toast('All local data deleted.'); }} />
        </section>
      </div>
      {dim && <DimImport onClose={() => setDim(false)} onDone={(m) => { setDim(false); toast(m); }} />}
      {node}
    </div>
  );
}

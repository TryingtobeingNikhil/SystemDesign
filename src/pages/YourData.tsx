import { Download, HardDrive, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from '../router';
import { site } from '../site';
import { allAttempts, deleteAllAttempts, download, exportBackup, importAttempts, parseBackup } from '../storage/attempts';
import { allProgress, clearAllProgress, restoreProgress } from '../storage/guideProgress';
import { clearSaved, replaceSaved, useSaved } from '../storage/saved';

interface Counts { attempts: number; drawn: number; questions: number; guides: number; bytes: number | null; quota: number | null }
const mb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** What Sketchbook keeps, where, and how to take it with you. */
export function YourData() {
  const saved = useSaved();
  const [counts, setCounts] = useState<Counts | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function refresh() {
    const list = await allAttempts().catch(() => []);
    const est = await navigator.storage?.estimate?.().catch(() => null);
    setCounts({
      attempts: list.length, drawn: list.filter((a) => a.elements > 0).length, questions: new Set(list.map((a) => a.slug)).size,
      guides: Object.keys(allProgress()).length, bytes: est?.usage ?? null, quota: est?.quota ?? null,
    });
  }
  useEffect(() => { refresh(); }, []);

  async function backup() {
    const data = await exportBackup({ saved, guides: allProgress() });
    download(`sketchbook-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data));
    setMessage({ text: `Downloaded a backup with ${data.attempts.length} ${data.attempts.length === 1 ? 'attempt' : 'attempts'}, ${saved.length} saved and ${Object.keys(data.guides ?? {}).length} guide progress records.`, tone: 'ok' });
  }

  async function restore(file: File) {
    try {
      const data = parseBackup(await file.text());
      const n = await importAttempts(data);
      if (data.saved?.length) {
        const merged = new Map([...saved, ...data.saved].map((s) => [s.slug, s]));
        replaceSaved([...merged.values()]);
      }
      if (data.guides) restoreProgress(data.guides);
      setMessage({ text: `Restored ${n} ${n === 1 ? 'attempt' : 'attempts'}${data.saved?.length ? `, ${data.saved.length} saved` : ''}${data.guides ? `, ${Object.keys(data.guides).length} guide progress` : ''}. Nothing you already had was deleted.`, tone: 'ok' });
      refresh();
    } catch (err) { setMessage({ text: (err as Error).message, tone: 'error' }); }
  }

  function erase(what: 'attempts' | 'saved' | 'guides') {
    const label = { attempts: `all ${counts?.attempts ?? ''} sketch attempts`, saved: `your ${saved.length} saved questions`, guides: 'progress for every Visual Guide' }[what];
    if (!window.confirm(`Erase ${label} from this browser? This can’t be undone. Download a backup first if you might want them.`)) return;
    const done = what === 'attempts' ? deleteAllAttempts() : Promise.resolve(what === 'saved' ? clearSaved() : clearAllProgress());
    done.then(() => { setMessage({ text: `Erased ${label}.`, tone: 'ok' }); refresh(); });
  }

  return <main className="info wrap data-page" id="main-content" tabIndex={-1}>
    <header className="page-intro"><p className="eyebrow"><HardDrive size={13} /> YOUR DATA</p><h1>Your sketches stay here.</h1>
      <p className="lede">Sketchbook has no accounts and no server that stores your work. Everything you draw or save lives in this browser, on this device. You can take it with you as a file at any time.</p></header>

    <section className="learn-section">
      <h2 className="section-title">What is stored, and where</h2>
      <div className="table-wrap"><table className="ledger data-table">
        <thead><tr><th scope="col">What</th><th scope="col">Where in the browser</th><th scope="col">On this device now</th></tr></thead>
        <tbody>
          <tr><td>Sketch attempts (your drawings, names, times)</td><td>IndexedDB, falling back to local storage if blocked</td><td>{counts ? `${counts.attempts} attempts (${counts.drawn} with shapes) on ${counts.questions} questions` : '…'}</td></tr>
          <tr><td>Saved questions (your practice list)</td><td>Local storage</td><td>{saved.length} saved</td></tr>
          <tr><td>Visual Guide progress (last step, steps seen)</td><td>Local storage</td><td>{counts ? `${counts.guides} guides` : '…'}</td></tr>
          <tr><td>Appearance (follows your device until you switch)</td><td>Local storage</td><td>One setting</td></tr>
        </tbody>
      </table></div>
      <p className="notes-small">{counts?.bytes != null ? `This site is using about ${mb(counts.bytes)} of browser storage${counts.quota ? ` (the browser allows up to roughly ${mb(counts.quota)})` : ''}. ` : ''}Your search text, filters and what you open are not recorded anywhere except the page address.</p>
    </section>

    <section className="learn-section">
      <h2 className="section-title">What that means</h2>
      <ul className="plain-facts">
        <li><strong>No sync.</strong> A sketch made on your laptop won’t appear on your phone, or in a different browser or private window.</li>
        <li><strong>Clearing site data deletes it.</strong> So does some browsers’ automatic cleanup of sites you haven’t visited in a while. Download a backup if a sketch matters to you.</li>
        <li><strong>Nothing is uploaded.</strong> The site loads its own code, fonts and content from the server that hosts it. Your drawings are never sent anywhere. Reading links open other sites, which have their own policies.</li>
        <li><strong>Not offline.</strong> Sketchbook doesn’t install an offline copy, so it needs a connection to open pages. Print a sheet before a flight; paper works anywhere.</li>
      </ul>
    </section>

    <section className="learn-section">
      <h2 className="section-title">Back up or move to another browser</h2>
      <p className="notes-intro">A backup is one JSON file with every attempt, your saved list and guide progress. Restoring merges: it adds what’s missing and keeps whichever copy of an attempt is newer. For a single drawing, use “Export sketch” on its question; that file also opens on excalidraw.com.</p>
      <div className="hero-actions">
        <button type="button" className="button primary" onClick={backup}><Download size={16} /> Download backup</button>
        <button type="button" className="button secondary" onClick={() => input.current?.click()}><Upload size={16} /> Restore from a backup file</button>
        <input ref={input} type="file" accept=".json,application/json" hidden aria-label="Backup file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) restore(f); }} />
      </div>
      <p role="status" className={`data-message${message ? ` ${message.tone}` : ''}`}>{message?.text}</p>
    </section>

    <section className="learn-section danger-zone" aria-labelledby="erase-title">
      <h2 className="section-title" id="erase-title">Erase from this browser</h2>
      <p className="notes-intro">Each button erases only what it names, after you confirm. To delete one attempt, use <Link to="/sketches">My sketches</Link>.</p>
      <div className="erase-row">
        <button type="button" className="button secondary danger" disabled={!counts?.attempts} onClick={() => erase('attempts')}><Trash2 size={15} /> Erase all sketch attempts</button>
        <button type="button" className="button secondary danger" disabled={!saved.length} onClick={() => erase('saved')}><Trash2 size={15} /> Clear saved questions</button>
        <button type="button" className="button secondary danger" disabled={!counts?.guides} onClick={() => erase('guides')}><Trash2 size={15} /> Reset guide progress</button>
      </div>
    </section>
    <p className="notes-small">Questions about this? The code is open: <a href={site.repo}>read it on GitHub</a>.</p>
  </main>;
}

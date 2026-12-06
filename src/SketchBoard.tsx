import { Excalidraw, serializeAsJSON } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState, ExcalidrawProps } from '@excalidraw/excalidraw/types';
import { Download } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import '@excalidraw/excalidraw/index.css';

type Scene = Parameters<NonNullable<ExcalidrawProps['onChange']>>;
const storageKey = (slug: string) => `sd-sketchbook:v1:${slug}`;
const boardOptions = { canvasActions: { saveToActiveFile: false, loadScene: false, changeViewBackgroundColor: false } } as const;

function readDraft(key: string): { scene: ExcalidrawInitialDataState; raw: string | null; warning?: string } {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const data = JSON.parse(raw);
      if (!Array.isArray(data?.elements) || data.type !== 'excalidraw') throw new Error('Invalid draft');
      return { raw, scene: { ...data, scrollToContent: true } };
    }
    return { raw: null, scene: { elements: [] } };
  } catch {
    return { raw: null, scene: { elements: [] }, warning: 'Could not read a local draft. Export a copy to keep this sketch.' };
  }
}

export default function SketchBoard({ slug }: { slug: string }) {
  const key = storageKey(slug);
  const [initial] = useState(() => readDraft(key));
  const [status, setStatus] = useState(initial.warning ?? (initial.raw ? 'Draft restored from this browser' : 'Drafts stay in this browser'));
  const editor = useRef<ExcalidrawImperativeAPI | null>(null);
  const pending = useRef<Scene | null>(null);
  const timer = useRef<number | undefined>();
  const lastSaved = useRef(initial.raw);

  function flush(report: boolean) {
    window.clearTimeout(timer.current);
    const scene = pending.current;
    pending.current = null;
    if (!scene || (!scene[0].length && !lastSaved.current)) return;
    try {
      const next = serializeAsJSON(...scene, 'local');
      if (next === lastSaved.current) return;
      localStorage.setItem(key, next);
      lastSaved.current = next;
      if (report) setStatus('Saved in this browser');
    } catch {
      if (report) setStatus('Could not autosave. Export a copy to keep this sketch.');
    }
  }

  useEffect(() => {
    const onPageHide = () => flush(false);
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(false); };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      flush(false);
    };
    // `slug` is fixed for the lifetime of this workspace; the draft refs are read at flush time.
  }, [key]);

  function exportDraft() {
    if (!editor.current) return;
    const { getSceneElements, getAppState, getFiles } = editor.current;
    const blob = new Blob([serializeAsJSON(getSceneElements(), getAppState(), getFiles(), 'local')], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slug}.excalidraw`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="board" aria-label="Drawing board">
    <div className="editor"><Excalidraw initialData={initial.scene} excalidrawAPI={(api) => { editor.current = api; }} UIOptions={boardOptions}
      onChange={(...scene) => {
        pending.current = scene;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => flush(true), 350);
      }} /></div>
    <div className="board-footer"><span role="status">{status}</span><button className="text-link" onClick={exportDraft}><Download size={15} /> Export sketch</button></div>
  </section>;
}

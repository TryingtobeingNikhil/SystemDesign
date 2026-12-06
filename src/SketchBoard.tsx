import { Excalidraw, serializeAsJSON } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState, ExcalidrawProps } from '@excalidraw/excalidraw/types';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from './appearance';
import '@excalidraw/excalidraw/index.css';

type Scene = Parameters<NonNullable<ExcalidrawProps['onChange']>>;
const boardOptions = { canvasActions: { saveToActiveFile: false, loadScene: false, changeViewBackgroundColor: false } } as const;

function readScene(raw: string): { scene: ExcalidrawInitialDataState; ok: boolean } {
  if (!raw) return { scene: { elements: [] }, ok: true };
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data?.elements) || data.type !== 'excalidraw') throw new Error('Invalid draft');
    return { scene: { ...data, scrollToContent: true }, ok: true };
  } catch {
    return { scene: { elements: [] }, ok: false };
  }
}

export interface BoardHandle { serialize: () => string | null }

/**
 * The blank board. It never receives example content: it only loads the learner's own saved attempt.
 * Saving is debounced and flushed on page hide, route change, and attempt switch.
 */
export default function SketchBoard({ attemptKey, initialScene, onSave, onStatus, handle }: {
  attemptKey: string;
  initialScene: string;
  onSave: (scene: string) => Promise<void>;
  onStatus: (status: string) => void;
  handle?: (h: BoardHandle | null) => void;
}) {
  const theme = useTheme();
  const [initial] = useState(() => readScene(initialScene));
  const editor = useRef<ExcalidrawImperativeAPI | null>(null);
  const pending = useRef<Scene | null>(null);
  const timer = useRef<number | undefined>();
  const lastSaved = useRef(initialScene);
  const save = useRef(onSave);
  save.current = onSave;

  useEffect(() => {
    onStatus(!initial.ok ? 'Could not read this draft. Export a copy to keep this sketch.' : initialScene ? 'Draft restored from this browser' : 'Drafts stay in this browser');
  }, []);

  function flush(report: boolean) {
    window.clearTimeout(timer.current);
    const scene = pending.current;
    pending.current = null;
    if (!scene || (!scene[0].some((el) => !el.isDeleted) && !lastSaved.current)) return;
    const next = serializeAsJSON(...scene, 'local');
    if (next === lastSaved.current) return;
    lastSaved.current = next;
    save.current(next).then(
      () => { if (report) onStatus('Saved in this browser'); },
      () => { if (report) onStatus('Could not autosave. Export a copy to keep this sketch.'); },
    );
  }

  useEffect(() => {
    const onPageHide = () => flush(false);
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(false); };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    handle?.({
      serialize: () => {
        flush(false);
        if (!editor.current) return lastSaved.current || null;
        const { getSceneElements, getAppState, getFiles } = editor.current;
        return serializeAsJSON(getSceneElements(), getAppState(), getFiles(), 'local');
      },
    });
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      flush(false);
      handle?.(null);
    };
  }, [attemptKey]);

  return <div className="editor"><Excalidraw theme={theme} initialData={initial.scene} excalidrawAPI={(api) => { editor.current = api; }} UIOptions={boardOptions}
    onChange={(...scene) => {
      pending.current = scene;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => flush(true), 350);
    }} /></div>;
}

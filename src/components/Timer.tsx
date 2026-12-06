import { Pause, Play, RotateCcw, Timer as TimerIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

const fmt = (s: number) => `${String(Math.floor(Math.abs(s) / 60)).padStart(2, '0')}:${String(Math.abs(s) % 60).padStart(2, '0')}`;

/** Optional practice timer. Counts down from the question's time box, then keeps counting overtime. */
export function Timer({ minutes }: { minutes: number }) {
  const [left, setLeft] = useState(minutes * 60);
  const [running, setRunning] = useState(false);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setLeft((s) => s - 1), 1000);
    return () => window.clearInterval(t);
  }, [running]);
  if (!started) return <button type="button" className="button secondary" onClick={() => { setStarted(true); setRunning(true); }}><TimerIcon size={16} /> {minutes}-minute timer</button>;
  return <div className={`timer${left < 0 ? ' over' : ''}`} role="group" aria-label="Practice timer">
    <span className="timer-face" role="timer" aria-live="off">{left < 0 ? '+' : ''}{fmt(left)}</span>
    <button type="button" className="icon-button" aria-label={running ? 'Pause timer' : 'Resume timer'} onClick={() => setRunning(!running)}>{running ? <Pause size={16} /> : <Play size={16} />}</button>
    <button type="button" className="icon-button" aria-label="Reset timer" onClick={() => { setRunning(false); setStarted(false); setLeft(minutes * 60); }}><RotateCcw size={16} /></button>
  </div>;
}

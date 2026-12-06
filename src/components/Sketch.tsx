import { useId } from 'react';
import type { GuideStep, SketchEdge, SketchNode, SketchSpec } from '../content/schema';

/** Per-step state for Visual Guides. Worked approaches render with no state (everything visible). */
export type SketchState = Pick<GuideStep, 'show' | 'focus' | 'edges' | 'motion' | 'notes' | 'marks'>;
export const edgeKey = (e: { from: string; to: string }) => `${e.from}>${e.to}`;

/**
 * Renders a worked-approach diagram in the same hand-drawn style as the homepage figure.
 * Layout is a simple grid (col,row) so contributors can write diagrams as data.
 * Wobble is seeded from ids, so a diagram renders identically on the server and the client.
 */

const CELL_W = 238;
const CELL_H = 138;
const NODE_W = 142;
const NODE_H = 56;
const PAD = 26;
const INK = 'var(--diagram-ink)';
const ACCENT = 'var(--diagram-accent)';
const READ = 'var(--diagram-read)';

function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const r = (n: number) => Math.round(n * 10) / 10;

function wrap(label: string, max = 16) {
  const out: string[] = [];
  for (const part of label.split('\n')) {
    let line = '';
    for (const word of part.split(' ')) {
      if (line && (line + ' ' + word).length > max) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    }
    out.push(line);
  }
  return out.slice(0, 3);
}

function center(node: SketchNode) {
  return { x: PAD + node.col * CELL_W + NODE_W / 2, y: PAD + node.row * CELL_H + NODE_H / 2 + 6 };
}

function wobblyRect(x: number, y: number, w: number, h: number, rand: () => number, j = 2.4) {
  const d = () => (rand() - 0.5) * j * 2;
  return `M${r(x + d())} ${r(y + d())}Q${r(x + w / 2)} ${r(y + d() - 1.5)} ${r(x + w + d())} ${r(y + d())}L${r(x + w + d())} ${r(y + h + d())}Q${r(x + w / 2)} ${r(y + h + d() + 1.5)} ${r(x + d())} ${r(y + h + d())}Z`;
}

function Node({ node, hidden = false, focus = false, mark, annotation }: { node: SketchNode; hidden?: boolean; focus?: boolean; mark?: 'ok' | 'warn' | 'fail'; annotation?: string }) {
  const rand = seeded(node.id + node.label);
  const { x: cx, y: cy } = center(node);
  const x = cx - NODE_W / 2;
  const y = cy - NODE_H / 2;
  const fill = mark ? `var(--diagram-${mark})` : focus || node.accent ? 'var(--diagram-focus)' : node.kind === 'cache' ? 'var(--diagram-cache)' : node.kind === 'edge' ? 'var(--diagram-edge)' : 'var(--diagram-node)';
  const lines = wrap(node.label);
  const text = <text x={cx} y={cy - (lines.length - 1) * 8 + 6} textAnchor="middle" className="sketch-label" fill={INK}>
    {lines.map((line, i) => <tspan key={i} x={cx} dy={i ? 17 : 0}>{line}</tspan>)}
  </text>;
  const noteY = cy + NODE_H / 2 + (node.kind === 'store' ? 27 : 16);
  const note = node.note ? <g>
    <rect x={r(cx - node.note.length * 3.4 - 4)} y={noteY - 10} width={r(node.note.length * 6.8 + 8)} height={14} rx={3} fill="var(--diagram-paper)" fillOpacity={0.92} stroke="none" />
    <text x={cx} y={noteY} textAnchor="middle" className="sketch-note">{node.note}</text>
  </g> : null;
  let shape;
  switch (node.kind) {
    case 'store': {
      const top = y + 4;
      const bottom = y + NODE_H + 2;
      const ry = 9;
      shape = <g>
        <path d={`M${x} ${top}L${x} ${bottom}C${x} ${bottom + ry * 1.4} ${x + NODE_W} ${bottom + ry * 1.4} ${x + NODE_W} ${bottom}L${x + NODE_W} ${top}`} fill={fill} />
        <ellipse cx={cx} cy={top} rx={NODE_W / 2} ry={ry} fill={fill} transform={`rotate(${r((rand() - 0.5) * 2)} ${cx} ${top})`} />
      </g>;
      break;
    }
    case 'queue': {
      shape = <g>
        <path d={wobblyRect(x, y, NODE_W, NODE_H, rand)} fill={fill} />
        {[0, 1, 2].map((i) => <path key={i} d={`M${x + NODE_W - 12 - i * 9} ${y + 6}L${x + NODE_W - 12 - i * 9 + (rand() - 0.5) * 2} ${y + NODE_H - 6}`} strokeWidth={1.4} />)}
      </g>;
      break;
    }
    case 'worker': {
      shape = <g>
        <path d={wobblyRect(x + 6, y - 6, NODE_W, NODE_H, rand)} fill={fill} strokeWidth={1.4} />
        <path d={wobblyRect(x, y, NODE_W, NODE_H, rand)} fill={fill} />
      </g>;
      break;
    }
    case 'blob': {
      const f = 14;
      shape = <path d={`M${x} ${y}L${x + NODE_W - f} ${y + (rand() - 0.5) * 2}L${x + NODE_W} ${y + f}L${x + NODE_W + (rand() - 0.5) * 2} ${y + NODE_H}L${x} ${y + NODE_H}Z M${x + NODE_W - f} ${y}L${x + NODE_W - f} ${y + f}L${x + NODE_W} ${y + f}`} fill={fill} />;
      break;
    }
    case 'client':
      shape = <rect x={x} y={y} width={NODE_W} height={NODE_H} rx={13} fill={fill} transform={`rotate(${r((rand() - 0.5) * 2.2)} ${cx} ${cy})`} />;
      break;
    case 'external':
      shape = <path d={wobblyRect(x, y, NODE_W, NODE_H, rand)} fill="var(--subtle)" strokeDasharray="5 5" />;
      break;
    case 'note':
      return <g className={`sketch-node${hidden ? ' is-hidden' : ''}`} data-kind="note" aria-hidden={hidden || undefined}>
        <text x={cx} y={cy} textAnchor="middle" className="sketch-annotation" transform={`rotate(-4 ${cx} ${cy})`}>
          {lines.map((line, i) => <tspan key={i} x={cx} dy={i ? 18 : 0}>{line}</tspan>)}
        </text>
      </g>;
    default:
      shape = <path d={wobblyRect(x, y, NODE_W, NODE_H, rand)} fill={fill} />;
  }
  const markGlyph = mark === 'fail' ? <path d={`M${x + NODE_W - 16} ${y - 10}l14 14m0 -14l-14 14`} stroke={ACCENT} strokeWidth={2.6} />
    : mark === 'warn' ? <text x={x + NODE_W - 8} y={y + 2} className="sketch-annotation" textAnchor="middle">!</text>
    : mark === 'ok' ? <path d={`M${x + NODE_W - 18} ${y - 2}l5 6 10 -12`} stroke={READ} strokeWidth={2.4} /> : null;
  const annotationText = annotation ? <text x={cx} y={y - 12} textAnchor="middle" className="sketch-annotation" transform={`rotate(-3 ${cx} ${y - 12})`}>{annotation}</text> : null;
  return <g className={`sketch-node${hidden ? ' is-hidden' : ''}${focus ? ' is-focus' : ''}`} data-kind={node.kind} data-node={node.id} aria-hidden={hidden || undefined}>{shape}{text}{note}{markGlyph}{annotationText}</g>;
}

function clip(from: { x: number; y: number }, to: { x: number; y: number }, kind: SketchNode['kind']) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (!dx && !dy) return from;
  const hw = (kind === 'note' ? 46 : NODE_W / 2) + 7;
  const hh = (kind === 'note' ? 16 : NODE_H / 2) + (kind === 'store' ? 12 : 7);
  const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  return { x: from.x + dx * t, y: from.y + dy * t };
}

function edgeGeometry(edge: SketchEdge, nodes: Map<string, SketchNode>) {
  const a = nodes.get(edge.from)!;
  const b = nodes.get(edge.to)!;
  const rand = seeded(`${edge.from}>${edge.to}`);
  const ca = center(a);
  const cb = center(b);
  const p0 = clip(ca, cb, a.kind);
  const p2 = clip(cb, ca, b.kind);
  const len = Math.hypot(p2.x - p0.x, p2.y - p0.y) || 1;
  const nx = -(p2.y - p0.y) / len;
  const ny = (p2.x - p0.x) / len;
  const bend = (edge.bend ?? 0) * 40 + (rand() - 0.5) * 10;
  const c = { x: (p0.x + p2.x) / 2 + nx * bend, y: (p0.y + p2.y) / 2 + ny * bend };
  return { p0, p2, c };
}

function edgePath(edge: SketchEdge, nodes: Map<string, SketchNode>) {
  const { p0, p2, c } = edgeGeometry(edge, nodes);
  return `M${r(p0.x)} ${r(p0.y)}Q${r(c.x)} ${r(c.y)} ${r(p2.x)} ${r(p2.y)}`;
}

/** A packet that travels along a sequence of edges. Restarts when `replay` changes (the parent re-keys it). */
function Packets({ keys, edges, nodes }: { keys: string[]; edges: SketchEdge[]; nodes: Map<string, SketchNode> }) {
  const dur = 0.9;
  return <g className="packets" aria-hidden="true">
    {keys.map((key, i) => {
      const edge = edges.find((e) => edgeKey(e) === key);
      if (!edge || !nodes.has(edge.from) || !nodes.has(edge.to)) return null;
      const begin = `${(i * dur).toFixed(2)}s`;
      const last = i === keys.length - 1;
      return <circle key={key + i} r={6.5} fill={ACCENT} stroke="var(--diagram-paper)" strokeWidth={2} opacity={0} className="packet">
        <set attributeName="opacity" to="1" begin={begin} />
        <animateMotion begin={begin} dur={`${dur}s`} fill="freeze" path={edgePath(edge, nodes)} />
        {!last && <set attributeName="opacity" to="0" begin={`${((i + 1) * dur).toFixed(2)}s`} />}
      </circle>;
    })}
  </g>;
}

function Edge({ edge, nodes, markerId, hidden = false, active = false }: { edge: SketchEdge; nodes: Map<string, SketchNode>; markerId: string; hidden?: boolean; active?: boolean }) {
  if (!nodes.has(edge.from) || !nodes.has(edge.to)) return null;
  const { p0, p2, c } = edgeGeometry(edge, nodes);
  const at = (t: number) => ({
    x: (1 - t) ** 2 * p0.x + 2 * (1 - t) * t * c.x + t ** 2 * p2.x,
    y: (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * c.y + t ** 2 * p2.y,
  });
  const color = active ? ACCENT : edge.style === 'read' ? READ : INK;
  const dash = edge.style === 'async' ? '6 6' : edge.style === 'read' ? '2 5' : undefined;
  const mid = at(0.5);
  const label = edge.label ?? '';
  const width = label.length * 6.3 + 8;
  const horizontal = Math.abs(p2.x - p0.x) >= Math.abs(p2.y - p0.y);
  const hasStep = edge.step !== undefined;
  // Horizontal edges: label sits above the line. Vertical edges: label sits to the right.
  const lx = horizontal ? mid.x : mid.x + (hasStep ? 16 : 8);
  const ly = horizontal ? mid.y - (hasStep ? 17 : 10) : mid.y + 4;
  const anchor = horizontal ? 'middle' : 'start';
  const bx = anchor === 'middle' ? lx - width / 2 : lx - 4;
  return <g className={`sketch-edge${hidden ? ' is-hidden' : ''}${active ? ' is-active' : ''}`} data-style={edge.style ?? 'sync'} data-edge={edgeKey(edge)} aria-hidden={hidden || undefined}>
    <path d={edgePath(edge, nodes)} stroke={color} strokeWidth={active ? 2.6 : undefined} fill="none" strokeDasharray={dash} markerEnd={`url(#${markerId}-${active ? 'active' : edge.style === 'read' ? 'read' : 'ink'})`} />
    {label && <g>
      <rect x={r(bx)} y={r(ly - 12.5)} width={r(width)} height={17} rx={4} fill="var(--diagram-paper)" fillOpacity={0.92} stroke="none" />
      <text x={r(lx)} y={r(ly)} textAnchor={anchor} className="sketch-edge-label" fill={color}>{label}</text>
    </g>}
    {hasStep && <g>
      <circle cx={r(mid.x)} cy={r(mid.y)} r={9.5} fill={ACCENT} stroke="none" />
      <text x={r(mid.x)} y={r(mid.y + 4)} textAnchor="middle" className="sketch-step" fill="var(--on-accent)">{edge.step}</text>
    </g>}
  </g>;
}

export function Sketch({ spec, figure, compact = false, state, animate = false, replay = 0 }: { spec: SketchSpec; figure?: string; compact?: boolean; state?: SketchState; animate?: boolean; replay?: number }) {
  const rawId = useId();
  const markerId = `sk${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const nodes = new Map(spec.nodes.map((node) => [node.id, node]));
  const cols = Math.max(...spec.nodes.map((n) => n.col)) + 1;
  const rows = Math.max(...spec.nodes.map((n) => n.row)) + 1;
  const width = PAD * 2 + (cols - 1) * CELL_W + NODE_W + 8;
  const height = PAD * 2 + (rows - 1) * CELL_H + NODE_H + 30;
  const styles = new Set(spec.edges.map((e) => e.style ?? 'sync'));
  const visible = (id: string) => !state?.show || state.show.includes(id);
  const motion = state?.motion ?? [];
  const edgeVisible = (e: SketchEdge) => visible(e.from) && visible(e.to) && (!state?.edges || state.edges.includes(edgeKey(e)) || motion.includes(edgeKey(e)));
  const marks = new Map((state?.marks ?? []).map((m) => [m.node, m.state]));
  const notes = new Map((state?.notes ?? []).map((n) => [n.node, n.text]));
  return <figure className={`sketch${compact ? ' compact' : ''}`}>
    {figure && <div className="blueprint-label"><span>{figure}</span><span>ORIGINAL SKETCH</span></div>}
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={spec.caption} fill="none" stroke={INK} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" style={{ maxWidth: `${width * 1.15}px` }}>
      <defs>
        {(['ink', 'read', 'active'] as const).map((kind) => <marker key={kind} id={`${markerId}-${kind}`} markerWidth="9" markerHeight="9" refX="6.5" refY="4.5" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M1 1L7 4.5 1 8" fill="none" stroke={kind === 'read' ? READ : kind === 'active' ? ACCENT : INK} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </marker>)}
      </defs>
      {spec.edges.map((edge, i) => <Edge key={i} edge={edge} nodes={nodes} markerId={markerId} hidden={!edgeVisible(edge)} active={motion.includes(edgeKey(edge))} />)}
      {spec.nodes.map((node) => <Node key={node.id} node={node} hidden={!visible(node.id)} focus={state?.focus?.includes(node.id)} mark={marks.get(node.id)} annotation={notes.get(node.id)} />)}
      {animate && motion.length > 0 && <Packets key={`${replay}:${motion.join()}`} keys={motion} edges={spec.edges} nodes={nodes} />}
    </svg>
    <figcaption>
      <span>{spec.caption}</span>
      <span className="sketch-legend" aria-hidden="true">
        <span><i className="legend-line" /> request</span>
        {styles.has('async') && <span><i className="legend-line async" /> async</span>}
        {styles.has('read') && <span><i className="legend-line read" /> read path</span>}
      </span>
    </figcaption>
  </figure>;
}

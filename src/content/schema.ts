/**
 * Content schema for System Design Sketchbook.
 *
 * Content lives in plain TypeScript records, separate from rendering:
 *   - questions/<slug>.ts     one prompt per question (default export: QuestionRecord)
 *   - approaches/<slug>.ts    worked approaches, loaded only after an explicit reveal
 *   - curation/<batch>.ts     reviewed resources, per-question reading lists,
 *                             reference-audit decisions and interview-report evidence
 *   - articles/<slug>.tsx     original Learn articles (export `meta` + default component)
 *   - ledger.ts               the 55-topic coverage ledger
 *
 * `npm run content:check` validates everything here and fails on real omissions.
 */

export const difficulties = ['Foundations', 'Intermediate', 'Advanced', 'Expert'] as const;
export type Difficulty = (typeof difficulties)[number];

/** One primary area per question. Shown on cards and used as the Topic facet. */
export const topics = [
  'Storage & data modeling',
  'Caching & read paths',
  'Real-time delivery',
  'Feeds & social graphs',
  'Transactions & inventory',
  'Payments & ledgers',
  'Queues & streams',
  'Data pipelines & analytics',
  'Observability',
  'Geospatial & marketplaces',
  'Distributed infrastructure',
  'Search & ranking',
  'Client & library design',
  'Security & reliability',
  'Scheduling & coordination',
] as const;
export type Topic = (typeof topics)[number];

/** Finer-grained skills a question exercises. Several per question. */
export const skills = [
  'API design',
  'Data modeling',
  'Estimation',
  'Caching',
  'Hot keys',
  'Sharding & partitioning',
  'Replication & consensus',
  'Consistency models',
  'Idempotency',
  'Transactions',
  'Concurrency control',
  'Fan-out',
  'Push & WebSockets',
  'Message queues',
  'Stream processing',
  'Batch processing',
  'Counting & aggregation',
  'Time windows',
  'Ranking',
  'Search indexing',
  'Geospatial indexing',
  'Blob storage & CDN',
  'Rate limiting',
  'Back-pressure',
  'Failure detection',
  'Alerting',
  'Scheduling',
  'Experimentation',
  'Security',
  'Client design',
  'Data migration',
  'Peer-to-peer',
] as const;
export type Skill = (typeof skills)[number];

export interface FollowUp {
  /** The interviewer's question. Never contains the answer. */
  question: string;
}

export interface QuestionRecord {
  /** Stable kebab-case slug. Part of the public URL and the local draft key. Never rename. */
  slug: string;
  title: string;
  /** One sentence for cards and search results. */
  summary: string;
  difficulty: Difficulty;
  /** Suggested time box for a first sketch, in minutes. */
  minutes: number;
  topic: Topic;
  skills: Skill[];
  prompt: {
    /** One short paragraph that sets the scene. */
    context: string;
    /** Functional requirements the sketch must satisfy. */
    requirements: string[];
    /** Concrete numbers and starting assumptions. Enough to sketch without guessing. */
    constraints: string[];
    /** What is deliberately left out of the first design. */
    outOfScope: string[];
  };
  /** Progressive follow-ups, simplest first. Usually 3-5. */
  followUps: FollowUp[];
  /** Hand-picked related questions by slug. More are derived from shared skills. */
  related: string[];
}

/* ---------- Worked approaches (loaded on reveal) ---------- */

export const nodeKinds = ['client', 'edge', 'service', 'worker', 'store', 'cache', 'queue', 'blob', 'external', 'note'] as const;
export type NodeKind = (typeof nodeKinds)[number];

export interface SketchNode {
  id: string;
  /** Short label, 1-3 words. Use \n for a manual line break. */
  label: string;
  kind: NodeKind;
  /** Grid column, 0-based. Columns are ~170px apart. Max 5. */
  col: number;
  /** Grid row, 0-based. Rows are ~120px apart. Max 4. */
  row: number;
  /** Optional tiny annotation under the node, e.g. "per conversation". */
  note?: string;
  /** Highlight the component the design hinges on. Use for at most two nodes. */
  accent?: boolean;
}

export interface SketchEdge {
  from: string;
  to: string;
  /** Short label, 1-4 words. */
  label?: string;
  /** sync = request/response, async = queued or background, read = read path */
  style?: 'sync' | 'async' | 'read';
  /** Step number that matches an entry in `flow`. */
  step?: number;
  /** Bend the curve; positive bends one way, negative the other. Default 0. */
  bend?: number;
}

export interface SketchSpec {
  nodes: SketchNode[];
  edges: SketchEdge[];
  /** One sentence describing what the sketch shows, used as alt text. */
  caption: string;
}

export interface Approach {
  id: string;
  name: string;
  /** Exactly one approach per question is `recommended` (under the stated assumptions). */
  stance: 'recommended' | 'alternative';
  summary: string;
  /** Required for the recommended approach; optional for alternatives. */
  sketch?: SketchSpec;
  /** Request and data flow, in order. Step numbers in the sketch refer to these (1-based). */
  flow: { title: string; detail: string }[];
  /** Key component choices and why. */
  components: { name: string; choice: string; why: string }[];
  /** Bottlenecks and failure modes, and how the design handles them. */
  failures: { scenario: string; response: string }[];
  /** When this design is the better choice. */
  winsWhen: string;
  /** What it costs you. */
  costs: string;
}

export interface WorkedApproach {
  slug: string;
  review: {
    /**
     * draft    = written, not yet checked.
     * checked  = passed the maintainer technical checklist (invariants hold, failure cases addressed,
     *            numbers consistent, alternatives fair). Not an expert sign-off.
     * expert   = reviewed by a named practitioner; set `reviewer`.
     */
    status: 'draft' | 'checked' | 'expert';
    date: string;
    reviewer?: string;
    notes?: string;
  };
  /** What the question is really testing, in 2-4 sentences. */
  framing: string;
  assumptions: string[];
  /** Properties that must always hold. */
  invariants: string[];
  /** Estimates that change a decision. Each says which decision it drives. */
  estimates: { quantity: string; value: string; decision: string }[];
  approaches: Approach[];
  /** One note per follow-up, same order as the question's followUps: what a strong answer covers. */
  followUpNotes: string[];
  /** Common mistakes in interviews. */
  pitfalls: string[];
}

/* ---------- Curation: resources, reading lists, reference audit, attribution ---------- */

export const resourceTypes = ['article', 'engineering-blog', 'video', 'paper', 'documentation', 'course', 'mock-interview', 'discussion', 'book'] as const;
export const resourceDepths = ['full-walkthrough', 'partial', 'background', 'paper', 'mock-interview', 'interview-report'] as const;
export const resourceAccess = ['free', 'signup', 'paid', 'unknown'] as const;

export interface Resource {
  /** Stable kebab-case id, unique across all curation files. */
  id: string;
  url: string;
  title: string;
  /** Site, publication, channel, or organization. */
  publisher: string;
  author?: string;
  type: (typeof resourceTypes)[number];
  /**
   * full-walkthrough  = covers the problem end to end, including trade-offs
   * partial           = covers part of the design well
   * background        = teaches an underlying concept, not this problem
   * paper             = primary research or system paper
   * mock-interview    = recorded or written mock interview
   * interview-report  = a candidate's account of being asked; evidence, not a solution
   */
  depth: (typeof resourceDepths)[number];
  access: (typeof resourceAccess)[number];
  /** vetted = a maintainer opened and read/watched enough to judge it. unreviewed = listed but not judged. */
  review: 'vetted' | 'unreviewed';
  /** ISO date the link was last checked. */
  checked: string;
  /** HTTP-level outcome at `checked`. */
  linkStatus: 'ok' | 'redirected' | 'blocked-to-checker' | 'broken';
  /** reference-audit = carried over from the audited catalog; added = found during curation. */
  origin: 'reference-audit' | 'added';
}

export interface ReadingEntry {
  resource: string;
  /** Original note: what the learner gets out of this resource for THIS question. */
  note: string;
}

export interface ReadingList {
  slug: string;
  entries: ReadingEntry[];
  /** Honest summary when coverage is thin, e.g. "No public end-to-end walkthrough found." */
  gapNote?: string;
}

export interface ReferenceAuditDecision {
  /** Ledger number (1-55). */
  ledger: number;
  url: string;
  decision: 'kept' | 'dropped';
  /** Resource id when kept. */
  resource?: string;
  reason: string;
}

export const evidenceStatuses = ['catalog-tag', 'candidate-report', 'multiple-reports'] as const;

/**
 * A candidate's public account of being asked this question at a company.
 * Never inferred from product names, video titles, vague "FAANG" labels, or guesses.
 */
export interface InterviewReport {
  slug: string;
  company: string; // normalized company id from companies.ts
  url: string;
  /** Date of the post if visible, ISO yyyy-mm or yyyy-mm-dd. */
  date?: string;
  /** What the report actually says, paraphrased, including role/level if stated. */
  note: string;
  checked: string;
}

export interface CurationBatch {
  resources: Resource[];
  reading: ReadingList[];
  audit: ReferenceAuditDecision[];
  reports: InterviewReport[];
}

/* ---------- Articles ---------- */

export interface ArticleMeta {
  slug: string;
  title: string;
  /** One or two sentences for the index card. */
  summary: string;
  kind: 'guide' | 'pattern' | 'case-study';
  minutes: number;
  published: string;
  updated?: string;
  skills: Skill[];
  /** Question slugs this article genuinely helps with. Question pages link back automatically. */
  practice: string[];
  /** Off-site reading, rendered in a separately labeled section. Resource ids from curation or inline. */
  furtherReading?: { title: string; publisher: string; url: string; note: string }[];
}

/* ---------- Visual Guides: follow it, redraw it, apply it ---------- */

export const guideModules = [
  'Foundations & estimation',
  'Scaling & caching',
  'Data & consistency',
  'APIs & queues',
  'Reliability & observability',
  'Architecture',
  'Defensive security',
  'Testing & delivery',
  'Applied system design',
] as const;
export type GuideModule = (typeof guideModules)[number];

/** One state of the guide diagram. Change one thing at a time between steps. */
export interface GuideStep {
  /** kebab-case, used in deep links: /learn/visual/<guide>/<step-id> */
  id: string;
  /** Timeline label, 1-3 words. */
  label: string;
  title: string;
  /** Explanation, one paragraph per entry. Plain text. */
  body: string[];
  /** Why this step matters, one or two sentences. */
  why: string;
  /** Node ids visible in this step. Omit to show every node. Hidden nodes keep their place so nothing jumps. */
  show?: string[];
  /** Nodes to highlight. */
  focus?: string[];
  /** Edge keys "from>to" drawn in this step. Omit to draw every edge between visible nodes. */
  edges?: string[];
  /** Edge keys "from>to" that carry a moving packet, played in order. Shown as highlighted edges with reduced motion. */
  motion?: string[];
  /** Handwritten annotations placed above a node. */
  notes?: { node: string; text: string }[];
  /** Mark a node as healthy, suspicious or failed in this step. */
  marks?: { node: string; state: 'ok' | 'warn' | 'fail' }[];
  /** Illustrative timing bars, always labeled as illustrative in the UI. */
  timing?: { label: string; ms: number; tone?: 'normal' | 'slow' | 'saved' }[];
}

export interface GuideSource {
  title: string;
  publisher: string;
  url: string;
  /** What the learner gets from it, in our words. */
  note: string;
  access: 'free' | 'signup' | 'paid';
  kind: 'paper' | 'docs' | 'rfc' | 'article' | 'book' | 'video';
}

export interface VisualGuide {
  slug: string;
  title: string;
  summary: string;
  module: GuideModule;
  minutes: number;
  published: string;
  /** The concrete problem the guide opens with. */
  problem: string;
  objectives: string[];
  /** Every node and edge used anywhere in the guide. Steps reveal and highlight parts of it. */
  diagram: SketchSpec;
  /** Assumptions behind any illustrative numbers. Required when steps show timing. */
  assumptions: string[];
  steps: GuideStep[];
  recap: string[];
  redraw: { prompt: string; checklist: string[] };
  /** Practice questions that apply the idea. First one is the main "apply it" exercise. */
  practice: { slug: string; why: string }[];
  /** Related Learn articles by slug. */
  articles: string[];
  sources: GuideSource[];
}

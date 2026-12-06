/**
 * Validate all content and (with --write) generate the small catalog manifest the app loads up front.
 *
 *   npx tsx scripts/content.ts            validate, print coverage summary
 *   npx tsx scripts/content.ts --strict   also fail on missing approaches / reading lists / audit gaps
 *   npx tsx scripts/content.ts --write    validate (strict) and write src/generated/*.json
 *   npx tsx scripts/content.ts --only url-shortener,chat-app   validate a subset (for contributors)
 */
import { readdirSync, readFileSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  difficulties, topics, skills, nodeKinds, resourceTypes, resourceDepths, resourceAccess, guideModules,
  type QuestionRecord, type VisualGuide, type WorkedApproach, type CurationBatch, type ArticleMeta, type Resource,
} from '../src/content/schema';
import { ledger } from '../src/content/ledger';
import { companies, companyByAlias, vagueLabels } from '../src/content/companies';
import { paths } from '../src/content/paths';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const contentDir = join(root, 'src/content');
const args = process.argv.slice(2);
const write = args.includes('--write');
const partial = args.includes('--partial');
const strict = (write && !partial) || args.includes('--strict');
const onlyArg = args.find((a) => a.startsWith('--only'));
const only = onlyArg ? (onlyArg.includes('=') ? onlyArg.split('=')[1] : args[args.indexOf(onlyArg) + 1]).split(',') : null;

const errors: string[] = [];
const warnings: string[] = [];
const err = (where: string, msg: string) => errors.push(`${where}: ${msg}`);
const warn = (where: string, msg: string) => warnings.push(`${where}: ${msg}`);

const placeholder = /\b(TODO|TBD|FIXME|lorem ipsum|placeholder)\b/i;
function text(where: string, value: unknown, min = 1, field = 'text') {
  if (typeof value !== 'string' || value.trim().length < min) { err(where, `${field} must be a string of at least ${min} characters`); return; }
  if (placeholder.test(value)) err(where, `${field} contains placeholder text: "${value.slice(0, 60)}"`);
  if (value.includes('—')) warn(where, `${field} uses an em dash; prefer a comma, colon or period`);
}
function list(where: string, value: unknown, min: number, field: string, minLen = 8) {
  if (!Array.isArray(value) || value.length < min) { err(where, `${field} needs at least ${min} item(s)`); return; }
  value.forEach((v, i) => text(where, v, minLen, `${field}[${i}]`));
}
const isoDate = /^\d{4}-\d{2}(-\d{2})?$/;

async function loadDir<T>(dir: string, ext = /\.tsx?$/): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  const full = join(contentDir, dir);
  if (!existsSync(full)) return out;
  for (const file of readdirSync(full).filter((f) => ext.test(f) && !f.startsWith('_')).sort()) {
    const name = basename(file).replace(/\.tsx?$/, '');
    try {
      const mod = await import(pathToFileURL(join(full, file)).href);
      out.set(name, (dir === 'articles' ? mod.meta : mod.default) as T);
    } catch (e) {
      err(`${dir}/${file}`, `failed to import: ${(e as Error).message}`);
    }
  }
  return out;
}

const inventory = JSON.parse(readFileSync(join(root, 'docs/systemdesign-reference-inventory.json'), 'utf8')) as {
  checked_utc: string;
  questions: { reference_row: number; reference_slug: string; reference_url: string; reference_difficulty: string; reference_company_claims: string[]; reference_categories: string[]; resources: { url: string; reference_label: string | null }[] }[];
};

const questions = await loadDir<QuestionRecord>('questions');
const approaches = await loadDir<WorkedApproach>('approaches');
const curation = await loadDir<CurationBatch>('curation');
const articles = await loadDir<ArticleMeta>('articles');
const inScope = (slug: string) => !only || only.includes(slug);

/* ---------- ledger ---------- */
const ledgerSlugs = new Set<string>();
if (ledger.length !== 55) err('ledger', `expected 55 rows, found ${ledger.length}`);
ledger.forEach((row, i) => {
  if (row.n !== i + 1) err('ledger', `row ${i + 1} has n=${row.n}`);
  if (ledgerSlugs.has(row.slug)) err('ledger', `duplicate slug ${row.slug}`);
  ledgerSlugs.add(row.slug);
  const ref = inventory.questions.find((q) => q.reference_row === row.n);
  if (!ref || ref.reference_slug !== row.referenceSlug) err('ledger', `row ${row.n} reference slug does not match the inventory`);
  if (!questions.has(row.slug) && inScope(row.slug)) (strict || only ? err : warn)('ledger', `row ${row.n} (${row.topic}) has no question page: src/content/questions/${row.slug}.ts`);
});

/* ---------- questions ---------- */
const titles = new Set<string>();
for (const [file, q] of questions) {
  if (!inScope(file)) continue;
  const where = `questions/${file}`;
  if (!q || typeof q !== 'object') { err(where, 'missing default export'); continue; }
  if (q.slug !== file) err(where, `slug "${q.slug}" must match the file name`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(q.slug)) err(where, 'slug must be kebab-case');
  if (!ledgerSlugs.has(q.slug)) warn(where, 'not in the coverage ledger (extra question)');
  text(where, q.title, 8, 'title');
  if (titles.has(q.title)) err(where, `duplicate title "${q.title}"`);
  titles.add(q.title);
  text(where, q.summary, 30, 'summary');
  if (q.summary?.length > 140) warn(where, 'summary is long for a card (>140 chars)');
  if (!difficulties.includes(q.difficulty)) err(where, `difficulty must be one of ${difficulties.join(', ')}`);
  if (!Number.isInteger(q.minutes) || q.minutes < 15 || q.minutes > 75) err(where, 'minutes must be an integer 15-75');
  if (!topics.includes(q.topic)) err(where, `unknown topic "${q.topic}"`);
  if (!Array.isArray(q.skills) || q.skills.length < 2 || q.skills.length > 7) err(where, 'skills needs 2-7 entries');
  q.skills?.forEach((s) => { if (!skills.includes(s)) err(where, `unknown skill "${s}"`); });
  if (new Set(q.skills).size !== q.skills?.length) err(where, 'duplicate skills');
  text(where, q.prompt?.context, 60, 'prompt.context');
  list(where, q.prompt?.requirements, 2, 'prompt.requirements', 15);
  list(where, q.prompt?.constraints, 2, 'prompt.constraints', 15);
  list(where, q.prompt?.outOfScope, 1, 'prompt.outOfScope', 3);
  if (!Array.isArray(q.followUps) || q.followUps.length < 3 || q.followUps.length > 6) err(where, 'followUps needs 3-6 entries');
  q.followUps?.forEach((f, i) => text(where, f.question, 25, `followUps[${i}].question`));
  q.related?.forEach((slug) => { if (!ledgerSlugs.has(slug) && !questions.has(slug)) err(where, `related slug "${slug}" does not exist`); if (slug === q.slug) err(where, 'related lists itself'); });
}

/* ---------- approaches ---------- */
for (const [file, a] of approaches) {
  if (!inScope(file)) continue;
  const where = `approaches/${file}`;
  const q = questions.get(file);
  if (!q) { err(where, 'no matching question file'); continue; }
  if (a.slug !== file) err(where, 'slug must match the file name');
  if (!['draft', 'checked', 'expert'].includes(a.review?.status)) err(where, 'review.status must be draft, checked or expert');
  if (!isoDate.test(a.review?.date ?? '')) err(where, 'review.date must be ISO');
  if (a.review?.status === 'expert' && !a.review.reviewer) err(where, 'expert review needs a reviewer');
  text(where, a.framing, 120, 'framing');
  list(where, a.assumptions, 2, 'assumptions', 20);
  list(where, a.invariants, 1, 'invariants', 20);
  if (!Array.isArray(a.estimates)) err(where, 'estimates must be an array');
  a.estimates?.forEach((e, i) => { text(where, e.quantity, 3, `estimates[${i}].quantity`); text(where, e.value, 2, `estimates[${i}].value`); text(where, e.decision, 25, `estimates[${i}].decision`); });
  if (!Array.isArray(a.approaches) || a.approaches.length < 1 || a.approaches.length > 3) err(where, 'approaches needs 1-3 entries');
  if (a.approaches?.filter((x) => x.stance === 'recommended').length !== 1) err(where, 'exactly one approach must be recommended');
  const ids = new Set<string>();
  a.approaches?.forEach((ap, i) => {
    const w = `${where} approach[${i}]`;
    if (ids.has(ap.id)) err(w, 'duplicate approach id');
    ids.add(ap.id);
    text(w, ap.name, 6, 'name');
    text(w, ap.summary, 80, 'summary');
    const rec = ap.stance === 'recommended';
    if (!Array.isArray(ap.flow) || ap.flow.length < (rec ? 3 : 2)) err(w, `flow needs at least ${rec ? 3 : 2} steps`);
    ap.flow?.forEach((s, j) => { text(w, s.title, 4, `flow[${j}].title`); text(w, s.detail, 30, `flow[${j}].detail`); });
    if (!Array.isArray(ap.components) || ap.components.length < 1) err(w, 'components needs at least 1 entry');
    ap.components?.forEach((c, j) => { text(w, c.name, 2, `components[${j}].name`); text(w, c.choice, 3, `components[${j}].choice`); text(w, c.why, 25, `components[${j}].why`); });
    if (!Array.isArray(ap.failures) || ap.failures.length < (rec ? 3 : 1)) err(w, `failures needs at least ${rec ? 3 : 1} entries`);
    ap.failures?.forEach((f, j) => { text(w, f.scenario, 8, `failures[${j}].scenario`); text(w, f.response, 30, `failures[${j}].response`); });
    text(w, ap.winsWhen, 40, 'winsWhen');
    text(w, ap.costs, 40, 'costs');
    if (rec && !ap.sketch) err(w, 'recommended approach needs a sketch');
    if (ap.sketch) {
      const s = ap.sketch;
      text(w, s.caption, 30, 'sketch.caption');
      const nodeIds = new Set<string>();
      const cells = new Set<string>();
      if (!Array.isArray(s.nodes) || s.nodes.length < 3 || s.nodes.length > 12) err(w, 'sketch needs 3-12 nodes');
      s.nodes?.forEach((n) => {
        if (nodeIds.has(n.id)) err(w, `sketch node id "${n.id}" duplicated`);
        nodeIds.add(n.id);
        if (!nodeKinds.includes(n.kind)) err(w, `sketch node "${n.id}" has unknown kind "${n.kind}"`);
        if (!Number.isInteger(n.col) || n.col < 0 || n.col > 5 || !Number.isInteger(n.row) || n.row < 0 || n.row > 4) err(w, `sketch node "${n.id}" must sit on the grid (col 0-5, row 0-4)`);
        const cell = `${n.col},${n.row}`;
        if (cells.has(cell)) err(w, `sketch nodes overlap at col ${n.col}, row ${n.row}`);
        cells.add(cell);
        if (n.label.replace(/\n/g, ' ').length > 28) warn(w, `sketch label "${n.label}" is long`);
      });
      const steps = new Set<number>();
      s.edges?.forEach((e) => {
        if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) err(w, `sketch edge ${e.from}→${e.to} references a missing node`);
        if (e.step !== undefined) {
          if (e.step < 1 || e.step > (ap.flow?.length ?? 0)) err(w, `sketch edge step ${e.step} has no matching flow entry`);
          steps.add(e.step);
        }
        if (e.label && e.label.length > 18) warn(w, `edge label "${e.label}" is long (keep edge labels under 18 characters)`);
      });
      if (s.nodes?.length && s.edges?.length < s.nodes.length - 1) warn(w, 'sketch has disconnected nodes');
    }
  });
  if (q.followUps && a.followUpNotes?.length !== q.followUps.length) err(where, `followUpNotes has ${a.followUpNotes?.length} entries but the question has ${q.followUps.length} follow-ups`);
  a.followUpNotes?.forEach((n, i) => text(where, n, 60, `followUpNotes[${i}]`));
  list(where, a.pitfalls, 2, 'pitfalls', 30);
}
for (const slug of questions.keys()) if (inScope(slug) && !approaches.has(slug)) (strict ? err : warn)(`questions/${slug}`, 'no worked approach yet (src/content/approaches/<slug>.ts)');

/* ---------- curation ---------- */
const resources = new Map<string, Resource>();
const resourceUrls = new Map<string, string>();
const reading = new Map<string, CurationBatch['reading'][number]>();
const audit = new Map<string, CurationBatch['audit'][number]>();
const reports: CurationBatch['reports'] = [];
for (const [file, batch] of curation) {
  const where = `curation/${file}`;
  for (const r of batch.resources ?? []) {
    const w = `${where} resource ${r.id}`;
    // The same resource may be curated by several batches. Identical id + URL merges (first definition wins).
    if (resources.has(r.id) && resources.get(r.id)!.url === r.url) continue;
    if (resources.has(r.id)) err(w, 'duplicate resource id with a different URL');
    if (resourceUrls.has(r.url)) err(w, `same URL as resource ${resourceUrls.get(r.url)}; reuse that id`);
    resources.set(r.id, r);
    resourceUrls.set(r.url, r.id);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.id)) err(w, 'id must be kebab-case');
    if (!/^https?:\/\//.test(r.url)) err(w, 'url must be absolute');
    text(w, r.title, 4, 'title');
    text(w, r.publisher, 2, 'publisher');
    if (!resourceTypes.includes(r.type)) err(w, `type must be one of ${resourceTypes.join(', ')}`);
    if (!resourceDepths.includes(r.depth)) err(w, `depth must be one of ${resourceDepths.join(', ')}`);
    if (!resourceAccess.includes(r.access)) err(w, `access must be one of ${resourceAccess.join(', ')}`);
    if (!['vetted', 'unreviewed'].includes(r.review)) err(w, 'review must be vetted or unreviewed');
    if (!['ok', 'redirected', 'blocked-to-checker', 'broken'].includes(r.linkStatus)) err(w, 'invalid linkStatus');
    if (r.linkStatus === 'broken') err(w, 'broken links must not be published; drop them in the audit instead');
    if (!['reference-audit', 'added'].includes(r.origin)) err(w, 'invalid origin');
    if (!isoDate.test(r.checked)) err(w, 'checked must be an ISO date');
  }
  for (const list of batch.reading ?? []) {
    if (reading.has(list.slug)) err(where, `reading list for ${list.slug} defined twice`);
    reading.set(list.slug, list);
  }
  for (const d of batch.audit ?? []) audit.set(`${d.ledger} ${d.url}`, d);
  reports.push(...(batch.reports ?? []));
}
for (const [slug, list] of reading) {
  const where = `reading ${slug}`;
  if (!ledgerSlugs.has(slug) && !questions.has(slug)) err(where, 'unknown question slug');
  const seen = new Set<string>();
  for (const e of list.entries) {
    if (!resources.has(e.resource)) err(where, `unknown resource "${e.resource}"`);
    if (seen.has(e.resource)) err(where, `resource "${e.resource}" listed twice`);
    seen.add(e.resource);
    text(where, e.note, 40, `note for ${e.resource}`);
  }
  if (!list.entries.length && !list.gapNote) err(where, 'an empty reading list needs a gapNote');
  if (list.gapNote) text(where, list.gapNote, 30, 'gapNote');
}
for (const row of ledger) {
  if (!inScope(row.slug) || !questions.has(row.slug) && !strict) continue;
  if (!reading.has(row.slug)) (strict ? err : warn)(`ledger ${row.n}`, `no reading list for ${row.slug}`);
  const ref = inventory.questions.find((q) => q.reference_row === row.n)!;
  for (const r of ref.resources) {
    const d = audit.get(`${row.n} ${r.url}`);
    if (!d) { (strict ? err : warn)(`audit ${row.n}`, `no keep/drop decision for ${r.url}`); continue; }
    if (d.decision === 'kept' && (!d.resource || !resources.has(d.resource))) err(`audit ${row.n}`, `kept ${r.url} but resource "${d.resource}" does not exist`);
    if (d.decision === 'kept' && d.resource && !reading.get(row.slug)?.entries.some((e) => e.resource === d.resource)) err(`audit ${row.n}`, `kept ${d.resource} but it is not in the reading list for ${row.slug}`);
    text(`audit ${row.n}`, d.reason, 10, 'reason');
  }
}
const companyIds = new Set(companies.map((c) => c.id));
for (const rep of reports) {
  const where = `report ${rep.slug}/${rep.company}`;
  if (!companyIds.has(rep.company)) err(where, 'unknown company id');
  if (!ledgerSlugs.has(rep.slug)) err(where, 'unknown question slug');
  if (!/^https?:\/\//.test(rep.url)) err(where, 'url must be absolute');
  if (rep.date && !isoDate.test(rep.date)) err(where, 'date must be ISO');
  if (!isoDate.test(rep.checked)) err(where, 'checked must be ISO');
  text(where, rep.note, 20, 'note');
}

/* ---------- articles ---------- */
const articleSlugs = new Set<string>();
for (const [file, m] of articles) {
  const where = `articles/${file}`;
  if (!m) { err(where, 'missing `export const meta`'); continue; }
  if (m.slug !== file) err(where, 'meta.slug must match the file name');
  articleSlugs.add(m.slug);
  text(where, m.title, 8, 'title');
  text(where, m.summary, 40, 'summary');
  if (!['guide', 'pattern', 'case-study'].includes(m.kind)) err(where, 'kind must be guide, pattern or case-study');
  if (!isoDate.test(m.published)) err(where, 'published must be ISO');
  m.skills?.forEach((s) => { if (!skills.includes(s)) err(where, `unknown skill "${s}"`); });
  if (!m.practice?.length) err(where, 'practice must list at least one question');
  m.practice?.forEach((slug) => { if (!ledgerSlugs.has(slug)) err(where, `practice slug "${slug}" is not in the ledger`); });
  const source = readFileSync(join(contentDir, 'articles', `${file}.tsx`), 'utf8');
  for (const match of source.matchAll(/<Q slug="([^"]+)"/g)) if (!ledgerSlugs.has(match[1])) err(where, `<Q slug="${match[1]}"> is not a question`);
  for (const match of source.matchAll(/<ArticleLink slug="([^"]+)"/g)) if (!articles.has(match[1])) err(where, `<ArticleLink slug="${match[1]}"> is not an article`);
}

/* ---------- visual guides, curriculum, reading shelf ---------- */
const guides = new Map<string, VisualGuide>();
const guideDir = join(contentDir, 'guides');
const reserved = ['finish', 'all', 'print', 'redraw'];
type Curriculum = { module: string; guides: { slug: string; title: string; summary: string; status: string; practice: string[] }[] }[];
let curriculum: Curriculum = [];
if (existsSync(join(guideDir, 'curriculum.ts'))) curriculum = (await import(pathToFileURL(join(guideDir, 'curriculum.ts')).href)).curriculum;
else (strict ? err : warn)('guides', 'missing src/content/guides/curriculum.ts');
for (const file of existsSync(guideDir) ? readdirSync(guideDir).filter((f) => f.endsWith('.ts') && f !== 'curriculum.ts' && !f.startsWith('_')) : []) {
  const slug = file.replace(/\.ts$/, '');
  const where = `guides/${slug}`;
  let g: VisualGuide;
  try { g = (await import(pathToFileURL(join(guideDir, file)).href)).default; } catch (e) { err(where, `failed to import: ${(e as Error).message}`); continue; }
  guides.set(slug, g);
  if (g.slug !== slug) err(where, 'slug must match the file name');
  if (!guideModules.includes(g.module)) err(where, `unknown module "${g.module}"`);
  text(where, g.title, 8, 'title'); text(where, g.summary, 30, 'summary'); text(where, g.problem, 80, 'problem');
  if (!isoDate.test(g.published)) err(where, 'published must be ISO');
  list(where, g.objectives, 3, 'objectives', 15);
  list(where, g.recap, 3, 'recap', 15);
  text(where, g.redraw?.prompt, 30, 'redraw.prompt');
  list(where, g.redraw?.checklist, 3, 'redraw.checklist', 10);
  if (!g.practice?.length) err(where, 'practice needs at least one question');
  g.practice?.forEach((p) => { if (!ledgerSlugs.has(p.slug)) err(where, `practice slug "${p.slug}" is not in the ledger`); text(where, p.why, 15, `practice ${p.slug}.why`); });
  g.articles?.forEach((a) => { if (articles.size && !articles.has(a)) err(where, `unknown article "${a}"`); });
  if (!g.sources?.length) err(where, 'needs at least one source');
  g.sources?.forEach((src, i) => { if (!/^https?:\/\//.test(src.url)) err(where, `sources[${i}] url`); text(where, src.note, 20, `sources[${i}].note`); });
  const nodeIds = new Set(g.diagram?.nodes.map((n) => n.id));
  const edgeKeys = new Set(g.diagram?.edges.map((e) => `${e.from}>${e.to}`));
  g.diagram?.edges.forEach((e) => { if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) err(where, `diagram edge ${e.from}>${e.to} references a missing node`); });
  const cells = new Set<string>();
  g.diagram?.nodes.forEach((n) => { const c = `${n.col},${n.row}`; if (cells.has(c)) err(where, `diagram nodes overlap at ${c}`); cells.add(c); });
  if (!g.steps || g.steps.length < 4) err(where, 'needs at least 4 steps');
  const stepIds = new Set<string>();
  const hasTiming = g.steps?.some((st) => st.timing?.length);
  if (hasTiming && !g.assumptions?.length) err(where, 'steps show timing, so assumptions must explain the illustrative numbers');
  g.steps?.forEach((st, i) => {
    const w = `${where} step ${i + 1}`;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(st.id)) err(w, 'id must be kebab-case');
    if (reserved.includes(st.id)) err(w, `id "${st.id}" is reserved`);
    if (stepIds.has(st.id)) err(w, 'duplicate step id');
    stepIds.add(st.id);
    text(w, st.label, 2, 'label'); text(w, st.title, 6, 'title'); text(w, st.why, 20, 'why');
    list(w, st.body, 1, 'body', 30);
    for (const id of [...(st.show ?? []), ...(st.focus ?? []), ...(st.marks ?? []).map((m) => m.node), ...(st.notes ?? []).map((n) => n.node)]) if (!nodeIds.has(id)) err(w, `references missing node "${id}"`);
    for (const k of [...(st.edges ?? []), ...(st.motion ?? [])]) if (!edgeKeys.has(k)) err(w, `references missing edge "${k}"`);
  });
}
const curriculumSlugs = new Set(curriculum.flatMap((m) => m.guides.map((g) => g.slug)));
for (const m of curriculum) {
  if (!guideModules.includes(m.module as never)) err('curriculum', `unknown module "${m.module}"`);
  for (const g of m.guides) {
    if (g.status === 'published' && !guides.has(g.slug)) err('curriculum', `"${g.slug}" is published but has no guide file`);
    g.practice.forEach((p) => { if (!ledgerSlugs.has(p)) err('curriculum', `${g.slug}: practice slug "${p}" is not in the ledger`); });
  }
}
for (const slug of guides.keys()) if (!curriculum.some((m) => m.guides.some((g) => g.slug === slug && g.status === 'published'))) err(`guides/${slug}`, 'not listed as published in curriculum.ts');
if (existsSync(join(contentDir, 'shelf.ts'))) {
  const { shelf } = await import(pathToFileURL(join(contentDir, 'shelf.ts')).href) as { shelf: { id: string; url: string; access: string; optional: boolean; note: string; pairs: { guides: string[]; articles: string[]; questions: string[] } }[] };
  const ids = new Set<string>();
  for (const s of shelf) {
    const where = `shelf ${s.id}`;
    if (ids.has(s.id)) err(where, 'duplicate id');
    ids.add(s.id);
    if (s.access === 'paid' && !s.optional) err(where, 'paid resources must be marked optional');
    text(where, s.note, 20, 'note');
    s.pairs.guides.forEach((g) => { if (!curriculumSlugs.has(g)) err(where, `unknown guide "${g}"`); });
    s.pairs.articles.forEach((a) => { if (articles.size && !articles.has(a)) err(where, `unknown article "${a}"`); });
    s.pairs.questions.forEach((q) => { if (!ledgerSlugs.has(q)) err(where, `unknown question "${q}"`); });
  }
} else (strict ? err : warn)('shelf', 'missing src/content/shelf.ts');

/* ---------- study paths ---------- */
for (const path of paths) {
  const where = `paths ${path.slug}`;
  text(where, path.title, 6, 'title');
  text(where, path.summary, 30, 'summary');
  for (const step of path.steps) {
    if (step.kind === 'question' && !ledgerSlugs.has(step.slug)) err(where, `unknown question "${step.slug}"`);
    if (step.kind === 'article' && articles.size && !articles.has(step.slug)) (strict ? err : warn)(where, `unknown article "${step.slug}"`);
  }
}

/* ---------- derived manifest ---------- */
type ReadingStatus = 'walkthrough' | 'partial' | 'background' | 'unreviewed' | 'none';
function readingStatus(slug: string): ReadingStatus {
  const entries = reading.get(slug)?.entries ?? [];
  const rs = entries.map((e) => resources.get(e.resource)).filter(Boolean) as Resource[];
  const vetted = rs.filter((r) => r.review === 'vetted');
  if (!rs.length) return 'none';
  if (!vetted.length) return 'unreviewed';
  if (vetted.some((r) => r.depth === 'full-walkthrough' || r.depth === 'mock-interview')) return 'walkthrough';
  if (vetted.some((r) => r.depth === 'partial' || r.depth === 'paper')) return 'partial';
  return 'background';
}

const crawlDate = inventory.checked_utc.slice(0, 10);
function companyClaims(n: number, slug: string) {
  const ref = inventory.questions.find((q) => q.reference_row === n)!;
  const claims = new Map<string, { id: string; status: 'catalog-tag' | 'candidate-report' | 'multiple-reports'; tag: boolean; reports: number }>();
  let vague = 0;
  for (const label of ref.reference_company_claims) {
    if (vagueLabels.includes(label)) { vague++; continue; }
    const company = companyByAlias(label);
    if (!company) { err(`inventory row ${n}`, `company label "${label}" is not normalized in companies.ts`); continue; }
    claims.set(company.id, { id: company.id, status: 'catalog-tag', tag: true, reports: 0 });
  }
  for (const rep of reports.filter((r) => r.slug === slug)) {
    const c = claims.get(rep.company) ?? { id: rep.company, status: 'catalog-tag' as const, tag: false, reports: 0 };
    c.reports++;
    claims.set(rep.company, c);
  }
  for (const c of claims.values()) {
    const distinct = new Set(reports.filter((r) => r.slug === slug && r.company === c.id).map((r) => r.url)).size;
    c.status = distinct >= 2 ? 'multiple-reports' : distinct === 1 ? 'candidate-report' : 'catalog-tag';
  }
  return { claims: [...claims.values()], vague };
}

const guidesFor = new Map<string, string[]>();
for (const m of articles.values()) m?.practice?.forEach((slug) => guidesFor.set(slug, [...(guidesFor.get(slug) ?? []), m.slug]));

const manifest = ledger.filter((row) => questions.has(row.slug)).map((row) => {
  const q = questions.get(row.slug)!;
  const a = approaches.get(row.slug);
  const { claims, vague } = companyClaims(row.n, row.slug);
  const ref = inventory.questions.find((x) => x.reference_row === row.n)!;
  return {
    n: row.n, slug: q.slug, title: q.title, summary: q.summary, difficulty: q.difficulty, minutes: q.minutes,
    topic: q.topic, skills: q.skills, ledgerTopic: row.topic,
    companies: claims, vagueCompanyTags: vague,
    reading: readingStatus(q.slug), readingCount: reading.get(q.slug)?.entries.length ?? 0,
    approach: a ? { status: a.review.status, count: a.approaches.length } : null,
    related: q.related, guides: guidesFor.get(q.slug) ?? [],
    reference: {
      url: ref.reference_url, difficulty: ref.reference_difficulty, links: ref.resources.length,
      kept: ref.resources.filter((r) => audit.get(`${row.n} ${r.url}`)?.decision === 'kept').length,
      dropped: ref.resources.filter((r) => audit.get(`${row.n} ${r.url}`)?.decision === 'dropped').length,
    },
  };
});

// Related questions: hand-picked first, then by shared skills (deterministic).
for (const item of manifest) {
  const picked = item.related.filter((s) => manifest.some((m) => m.slug === s));
  const scored = manifest.filter((m) => m.slug !== item.slug && !picked.includes(m.slug))
    .map((m) => ({ slug: m.slug, score: m.skills.filter((s) => item.skills.includes(s)).length * 2 + (m.topic === item.topic ? 3 : 0) }))
    .filter((x) => x.score >= 4).sort((x, y) => y.score - x.score || x.slug.localeCompare(y.slug));
  item.related = [...picked, ...scored.map((x) => x.slug)].slice(0, 5);
}

/* ---------- report ---------- */
const published = ledger.filter((r) => questions.has(r.slug)).length;
const statusCount = (s: string) => [...approaches.values()].filter((a) => a.review?.status === s).length;
const auditDecisions = [...audit.values()];
const summary = {
  generated: new Date().toISOString().slice(0, 10),
  questionsPublished: published,
  ledgerRows: ledger.length,
  approaches: { total: approaches.size, draft: statusCount('draft'), checked: statusCount('checked'), expert: statusCount('expert'), alternatives: [...approaches.values()].reduce((n, a) => n + a.approaches.length - 1, 0) },
  readingLists: reading.size,
  readingStatus: Object.fromEntries(['walkthrough', 'partial', 'background', 'unreviewed', 'none'].map((s) => [s, manifest.filter((m) => m.reading === s).length])),
  resources: { total: resources.size, vetted: [...resources.values()].filter((r) => r.review === 'vetted').length, added: [...resources.values()].filter((r) => r.origin === 'added').length },
  referenceAudit: { links: inventory.questions.reduce((n, q) => n + q.resources.length, 0), decided: auditDecisions.length, kept: auditDecisions.filter((d) => d.decision === 'kept').length, dropped: auditDecisions.filter((d) => d.decision === 'dropped').length },
  companyEvidence: {
    questionsWithCandidateReports: manifest.filter((m) => m.companies.some((c) => c.status !== 'catalog-tag')).length,
    reports: reports.length,
    questionsWithOnlyCatalogTags: manifest.filter((m) => m.companies.length && m.companies.every((c) => c.status === 'catalog-tag')).length,
    questionsWithUnknownCompany: manifest.filter((m) => !m.companies.length).length,
  },
  articles: articles.size,
  visualGuides: { published: guides.size, planned: curriculum.reduce((n, m) => n + m.guides.filter((g) => g.status !== 'published').length, 0) },
};

for (const w of warnings) console.warn(`warn  ${w}`);
for (const e of errors) console.error(`ERROR ${e}`);
console.log(JSON.stringify(summary, null, 2));
if (errors.length) { console.error(`\n${errors.length} error(s).`); process.exit(1); }

if (write) {
  const out = join(root, 'src/generated');
  mkdirSync(out, { recursive: true });
  const companyIndex = companies.map((c) => ({
    id: c.id, name: c.name,
    tagged: manifest.filter((m) => m.companies.some((x) => x.id === c.id && x.tag)).length,
    reported: manifest.filter((m) => m.companies.some((x) => x.id === c.id && x.status !== 'catalog-tag')).length,
  })).filter((c) => c.tagged || c.reported);
  const articleIndex = [...articles.values()].sort((a, b) => b.published.localeCompare(a.published) || a.title.localeCompare(b.title));
  writeFileSync(join(out, 'catalog.json'), JSON.stringify({ questions: manifest, companies: companyIndex, articles: articleIndex, summary, crawlDate }) + '\n');
  // Per-question study material, loaded only on that question's page.
  rmSync(join(out, 'reading'), { recursive: true, force: true });
  mkdirSync(join(out, 'reading'), { recursive: true });
  for (const item of manifest) {
    const list = reading.get(item.slug);
    const ref = inventory.questions.find((x) => x.reference_row === item.n)!;
    writeFileSync(join(out, 'reading', `${item.slug}.json`), JSON.stringify({
      entries: (list?.entries ?? []).map((e) => ({ ...resources.get(e.resource)!, note: e.note })),
      gapNote: list?.gapNote ?? null,
      reports: reports.filter((r) => r.slug === item.slug),
      audit: ref.resources.map((r) => { const d = audit.get(`${item.n} ${r.url}`); return { url: r.url, decision: d?.decision ?? 'pending', reason: d?.reason ?? null, resource: d?.resource ?? null }; }),
    }) + '\n');
  }
  const routes = ['/', '/questions', '/learn', '/learn/shelf', '/coverage', '/companies', '/sketches', '/your-data',
    ...manifest.flatMap((m) => [`/questions/${m.slug}`, `/questions/${m.slug}/print`, `/questions/${m.slug}/review`]),
    ...articleIndex.map((a) => `/learn/${a.slug}`),
    ...[...guides.values()].flatMap((g) => [`/learn/visual/${g.slug}`, ...g.steps.map((st) => `/learn/visual/${g.slug}/${st.id}`), ...reserved.map((r) => `/learn/visual/${g.slug}/${r}`)]),
  ];
  writeFileSync(join(out, 'routes.json'), JSON.stringify(routes) + '\n');
  console.log(`wrote src/generated/catalog.json (${manifest.length} questions, ${articleIndex.length} articles)`);
}

import data from '../generated/catalog.json';
import type { ArticleMeta, Difficulty, Resource, Skill, Topic } from '../content/schema';

export type EvidenceStatus = 'catalog-tag' | 'candidate-report' | 'multiple-reports';
export type ReadingStatus = 'walkthrough' | 'partial' | 'background' | 'unreviewed' | 'none';

export interface CatalogQuestion {
  n: number; slug: string; title: string; summary: string; difficulty: Difficulty; minutes: number;
  topic: Topic; skills: Skill[]; ledgerTopic: string;
  companies: { id: string; status: EvidenceStatus; tag: boolean; reports: number }[];
  vagueCompanyTags: number;
  reading: ReadingStatus; readingCount: number;
  approach: { status: 'draft' | 'checked' | 'expert'; count: number } | null;
  related: string[]; guides: string[];
  reference: { url: string; difficulty: string; links: number; kept: number; dropped: number };
}

export interface ReadingData {
  entries: (Resource & { note: string })[];
  gapNote: string | null;
  reports: { slug: string; company: string; url: string; date?: string; note: string; checked: string }[];
  audit: { url: string; decision: 'kept' | 'dropped' | 'pending'; reason: string | null; resource: string | null }[];
}

interface CatalogFile {
  questions: CatalogQuestion[];
  companies: { id: string; name: string; tagged: number; reported: number }[];
  articles: ArticleMeta[];
  summary: {
    questionsPublished: number; ledgerRows: number;
    approaches: { total: number; draft: number; checked: number; expert: number; alternatives: number };
    readingStatus: Record<ReadingStatus, number>;
    resources: { total: number; vetted: number; added: number };
    referenceAudit: { links: number; decided: number; kept: number; dropped: number };
    companyEvidence: { questionsWithCandidateReports: number; reports: number; questionsWithOnlyCatalogTags: number; questionsWithUnknownCompany: number };
    articles: number;
  };
  crawlDate: string;
}

const catalog = data as unknown as CatalogFile;
export const questions = catalog.questions;
export const companyIndex = catalog.companies;
export const articles = catalog.articles;
export const summary = catalog.summary;
export const crawlDate = catalog.crawlDate;
export const questionBySlug = new Map(questions.map((q) => [q.slug, q]));
export const articleBySlug = new Map(articles.map((a) => [a.slug, a]));
export const companyName = (id: string) => companyIndex.find((c) => c.id === id)?.name ?? id;

export const readingLabels: Record<ReadingStatus, { short: string; long: string }> = {
  walkthrough: { short: 'Walkthrough reading', long: 'At least one vetted end-to-end walkthrough or mock interview is linked.' },
  partial: { short: 'Partial reading', long: 'Vetted reading covers part of the design or the underlying paper, not the whole problem.' },
  background: { short: 'Background reading', long: 'Only background reading is linked. Our worked approach is the main reference.' },
  unreviewed: { short: 'Unreviewed links', long: 'Links are listed but nobody has vetted them yet.' },
  none: { short: 'No public walkthrough', long: 'We found no useful public material. Our worked approach is the reference.' },
};

export const evidenceLabels: Record<EvidenceStatus, { short: string; long: string }> = {
  'catalog-tag': { short: 'Catalog tag', long: 'Listed by the audited reference catalog. Source-reported and unverified.' },
  'candidate-report': { short: 'Candidate report', long: 'One public post by a candidate says they were asked this here. Anecdotal.' },
  'multiple-reports': { short: 'Multiple reports', long: 'Two or more independent public candidate posts. Still anecdotal, but corroborated.' },
};

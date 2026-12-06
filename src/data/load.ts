import type { ComponentType } from 'react';
import type { ArticleMeta, QuestionRecord, WorkedApproach } from '../content/schema';
import type { ReadingData } from './catalog';
import type { VisualGuide } from '../content/schema';
import { loadGuide } from './guides';

/**
 * Content is split per slug so the catalog stays small:
 * prompts, worked approaches, reading lists and articles are separate lazy chunks.
 * `suspend` lets pages read them synchronously inside <Suspense>, which also works for pre-rendering.
 */
const questionModules = import.meta.glob<{ default: QuestionRecord }>('../content/questions/*.ts');
const approachModules = import.meta.glob<{ default: WorkedApproach }>('../content/approaches/*.ts');
const readingModules = import.meta.glob<{ default: ReadingData }>('../generated/reading/*.json');
const articleModules = import.meta.glob<{ default: ComponentType; meta: ArticleMeta }>(['../content/articles/*.tsx', '!../content/articles/_*.tsx']);

const pick = <T,>(modules: Record<string, () => Promise<T>>, dir: string, slug: string, ext: string) => modules[`../${dir}/${slug}.${ext}`];

type Entry = { status: 'pending' | 'done' | 'error'; promise: Promise<unknown>; value?: unknown; error?: unknown };
const cache = new Map<string, Entry>();

function load<T>(key: string, loader: (() => Promise<T>) | undefined): Entry {
  let entry = cache.get(key);
  if (!entry) {
    if (!loader) {
      entry = { status: 'error', promise: Promise.resolve(), error: new Error(`Missing content: ${key}`) };
    } else {
      const e: Entry = { status: 'pending', promise: Promise.resolve() };
      e.promise = loader().then((value) => { e.status = 'done'; e.value = value; }, (error) => { e.status = 'error'; e.error = error; });
      entry = e;
    }
    cache.set(key, entry);
  }
  return entry;
}

function suspend<T>(key: string, loader: (() => Promise<T>) | undefined): T {
  const entry = load(key, loader);
  if (entry.status === 'done') return entry.value as T;
  if (entry.status === 'error') throw entry.error;
  throw entry.promise;
}

export const hasQuestion = (slug: string) => Boolean(pick(questionModules, 'content/questions', slug, 'ts'));
export const hasApproach = (slug: string) => Boolean(pick(approachModules, 'content/approaches', slug, 'ts'));
export const hasArticle = (slug: string) => Boolean(pick(articleModules, 'content/articles', slug, 'tsx'));

export const useQuestion = (slug: string) => suspend(`q:${slug}`, pick(questionModules, 'content/questions', slug, 'ts')).default;
export const useApproach = (slug: string) => suspend(`a:${slug}`, pick(approachModules, 'content/approaches', slug, 'ts')).default;
export const useReading = (slug: string) => suspend(`r:${slug}`, pick(readingModules, 'generated/reading', slug, 'json')).default;
export const useArticle = (slug: string) => suspend(`art:${slug}`, pick(articleModules, 'content/articles', slug, 'tsx'));

export const useGuide = (slug: string) => suspend(`g:${slug}`, loadGuide(slug) as (() => Promise<{ default: VisualGuide }>) | undefined).default;

/** Start loading everything a route needs, so hydration never has to wait. */
export async function preload(path: string) {
  const question = /^\/questions\/([a-z0-9-]+)(?:\/(print|review))?$/.exec(path);
  const article = /^\/learn\/([a-z0-9-]+)$/.exec(path);
  const tasks: Promise<unknown>[] = [];
  if (question) {
    const slug = question[1];
    tasks.push(load(`q:${slug}`, pick(questionModules, 'content/questions', slug, 'ts')).promise);
    if (question[2] !== 'print') tasks.push(load(`r:${slug}`, pick(readingModules, 'generated/reading', slug, 'json')).promise);
  }
  const guide = /^\/learn\/visual\/([a-z0-9-]+)/.exec(path);
  if (guide) tasks.push(load(`g:${guide[1]}`, loadGuide(guide[1])).promise);
  if (article) tasks.push(load(`art:${article[1]}`, pick(articleModules, 'content/articles', article[1], 'tsx')).promise);
  await Promise.all(tasks);
}

export const preloadApproach = (slug: string) => load(`a:${slug}`, pick(approachModules, 'content/approaches', slug, 'ts')).promise;

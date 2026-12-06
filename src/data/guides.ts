import type { ComponentType } from 'react';
import type { VisualGuide } from '../content/schema';
import { curriculum } from '../content/guides/curriculum';

/**
 * Visual Guides are small enough to keep the index eager (titles, practice links) while each
 * guide's full steps load per page.
 */
const guideModules = import.meta.glob<{ default: VisualGuide }>(['../content/guides/*.ts', '!../content/guides/curriculum.ts']);

export const guideIndex = curriculum.flatMap((m) => m.guides.map((g) => ({ ...g, module: m.module })));
export const publishedGuides = guideIndex.filter((g) => g.status === 'published' && guideModules[`../content/guides/${g.slug}.ts`]);
export const guidesForQuestion = (slug: string) => publishedGuides.filter((g) => g.practice.includes(slug));
export const loadGuide = (slug: string) => guideModules[`../content/guides/${slug}.ts`];
export type { ComponentType };

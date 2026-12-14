import type { HeroContent } from '@/types/cms';

export type HeroContentInput = HeroContent | { data?: HeroContent | null } | null | undefined;

export function unwrapHeroContent(value: HeroContentInput): HeroContent | undefined {
  if (!value || typeof value !== 'object') return undefined;
  if ('data' in value) return value.data || undefined;
  return value as HeroContent;
}

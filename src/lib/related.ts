// Which posts to point a reader at next: posts that share tags, and the other
// parts of a series. Pure functions over the post list so they can be tested
// without the content layer.

export interface PostLike {
  id: string;
  data: {
    date: Date;
    tags?: string[];
    draft?: boolean;
    series?: string;
    seriesOrder?: number;
  };
}

/**
 * Up to `limit` other posts, most shared tags first, newest first among equals.
 * Drafts and posts with no tag in common are never returned.
 */
export function relatedPosts<T extends PostLike>(all: T[], current: T, limit = 3): T[] {
  const tags = new Set(current.data.tags ?? []);
  return all
    .filter((p) => p.id !== current.id && !p.data.draft)
    .map((p) => ({ p, shared: (p.data.tags ?? []).filter((t) => tags.has(t)).length }))
    .filter((x) => x.shared > 0)
    .sort((a, b) => b.shared - a.shared || b.p.data.date.getTime() - a.p.data.date.getTime())
    .slice(0, limit)
    .map((x) => x.p);
}

export interface SeriesPosition<T extends PostLike> {
  name: string;
  /** The author's `seriesOrder`, or the place in date order when it is absent. */
  part: number;
  previous: T | null;
  next: T | null;
}

/**
 * Where `current` sits in its series, or null when it has none. Parts are ordered
 * by `seriesOrder`, then by date; a part with no `seriesOrder` is numbered by its
 * place in that order.
 */
export function seriesPosition<T extends PostLike>(all: T[], current: T): SeriesPosition<T> | null {
  const name = current.data.series;
  if (!name) return null;
  const parts = all
    .filter((p) => p.data.series === name)
    .sort(
      (a, b) =>
        (a.data.seriesOrder ?? 0) - (b.data.seriesOrder ?? 0) ||
        a.data.date.getTime() - b.data.date.getTime(),
    );
  const at = parts.findIndex((p) => p.id === current.id);
  if (at < 0) return null;
  return {
    name,
    part: current.data.seriesOrder ?? at + 1,
    previous: parts[at - 1] ?? null,
    next: parts[at + 1] ?? null,
  };
}

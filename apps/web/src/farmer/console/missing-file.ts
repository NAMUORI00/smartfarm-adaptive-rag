/**
 * A screen's own file did not arrive: a new version went out while this one
 * was open, or the line dropped. Each browser says it in its own words, and
 * the build says it another way when the screen's styles are what is gone.
 */
export const isMissingFile = (error: unknown): boolean =>
  error instanceof Error && /dynamically imported module|module script failed|error loading|ChunkLoadError|Failed to fetch|Unable to preload CSS/i.test(error.message);

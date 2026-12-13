export interface HeroWatchOptions {
  glbUrl?: string;
  spriteUrl?: string;
  enableZoom?: boolean;
  fillRatio?: number;
  viewOffsetX?: number;
}

export interface HeroWatchHandle {
  resetView: () => void;
  dispose: () => void;
}

export function mountHeroWatches(
  container: HTMLElement,
  options?: HeroWatchOptions,
): Promise<HeroWatchHandle | null>;

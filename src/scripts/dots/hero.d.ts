export interface HeroWatchOptions {
  glbUrl?: string;
  dracoDecoderPath?: string;
  drawableBase?: string;
  themeId?: string;
  enableZoom?: boolean;
  fillRatio?: number;
  viewOffsetX?: number;
}

export interface HeroWatchHandle {
  resetView: () => void;
  dispose: () => void;
  setTheme: (themeId: string) => void;
}

export function mountHeroWatches(
  container: HTMLElement,
  options?: HeroWatchOptions,
): Promise<HeroWatchHandle | null>;

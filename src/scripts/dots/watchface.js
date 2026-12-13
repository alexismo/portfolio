const DEFAULT_DRAWABLE_BASE = "/dots/drawable/";

export const THEMES = [
  { id: "0", name: "Mono", colors: ["#FFFFFF", "#FFFFFF", "#FFFFFF"] },
  { id: "6", name: "Mono lite", colors: ["#8c979c", "#9cafb8", "#616c71"] },
  { id: "1", name: "Toxic", colors: ["#56A902", "#75D701", "#56A902"] },
  { id: "2", name: "Unicorn", colors: ["#58C9B9", "#D1B6E1", "#9055A2"] },
  { id: "3", name: "Cappuccino", colors: ["#D09E88", "#9B8281", "#534847"] },
  { id: "4", name: "Sunset", colors: ["#f6ea8c", "#c03546", "#f26d5b"] },
  { id: "5", name: "Icy", colors: ["#00dffc", "#008c9e", "#005f6b"] },
];

export const STYLES = [
  { id: "minimal", label: "Minimal" },
  { id: "string", label: "String" },
  { id: "digital", label: "Digital" },
];

const DIGIT_TENS_MAP = [
  "digit0",
  "digit_tens_1",
  "digit_tens_2",
  "digit_tens_3",
  "digit_tens_4",
  "digit_tens_5",
  "digit_units_6",
  "digit_units_7",
  "digit8",
  "digit_units_9",
];

const DIGIT_UNITS_MAP = [
  "digit0",
  "digit_units_1",
  "digit_units_2",
  "digit_units_3",
  "digit_units_4",
  "digit_units_5",
  "digit_units_6",
  "digit_units_7",
  "digit8",
  "digit_units_9",
];

const ASSET_NAMES = Array.from(
  new Set([
    "minutes_track",
    "hours_track",
    "minutes_hand",
    "hours_hand",
    "min_full_rotation",
    "hr_full_rotation",
    ...DIGIT_TENS_MAP,
    ...DIGIT_UNITS_MAP,
  ])
);

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

export class FigmadotsWatchFace {
  constructor(options = {}) {
    const {
      drawableBase = DEFAULT_DRAWABLE_BASE,
      style = "minimal",
      themeId = "4",
    } = options;

    this.drawableBase = drawableBase.endsWith("/") ? drawableBase : `${drawableBase}/`;
    this.canvas = document.createElement("canvas");
    this.canvas.width = 900;
    this.canvas.height = 900;
    this.ctx = this.canvas.getContext("2d");

    this.images = new Map();
    this.tintCache = new Map();
    this.style = STYLES.some((s) => s.id === style) ? style : "minimal";
    this.theme = THEMES.find((t) => t.id === themeId) || THEMES[0];
    this.lastRenderKey = null;
  }

  async loadAssets() {
    const entries = await Promise.all(
      ASSET_NAMES.map(async (name) => {
        const img = await loadImage(`${this.drawableBase}${name}.png`);
        return [name, img];
      })
    );
    for (const [name, img] of entries) {
      this.images.set(name, img);
    }
  }

  setStyle(styleId) {
    if (STYLES.some((s) => s.id === styleId) && this.style !== styleId) {
      this.style = styleId;
      this.lastRenderKey = null;
    }
  }

  setTheme(themeId) {
    const found = THEMES.find((t) => t.id === themeId);
    if (found && this.theme.id !== found.id) {
      this.theme = found;
      this.lastRenderKey = null;
    }
  }

  getTinted(name, hex) {
    const cacheKey = `${name}:${hex}`;
    const cached = this.tintCache.get(cacheKey);
    if (cached) return cached;

    const img = this.images.get(name);
    if (!img) return null;

    const off = document.createElement("canvas");
    off.width = img.naturalWidth || img.width;
    off.height = img.naturalHeight || img.height;
    const octx = off.getContext("2d");
    octx.drawImage(img, 0, 0);
    octx.globalCompositeOperation = "source-in";
    octx.fillStyle = hex;
    octx.fillRect(0, 0, off.width, off.height);

    this.tintCache.set(cacheKey, off);
    return off;
  }

  drawRotated(sprite, x, y, w, h, angleDeg) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(225, 225);
    ctx.rotate((angleDeg * Math.PI) / 180);
    ctx.translate(-225, -225);
    ctx.drawImage(sprite, x, y, w, h);
    ctx.restore();
  }

  render(date = new Date()) {
    if (this.images.size === 0) return false;

    const hour24 = date.getHours();
    const hour12 = hour24 % 12;
    const minute = date.getMinutes();
    const renderKey = `${this.style}:${this.theme.id}:${hour24}:${minute}`;
    if (renderKey === this.lastRenderKey) {
      return false;
    }
    this.lastRenderKey = renderKey;

    const ctx = this.ctx;
    const [c0, c1, c2] = this.theme.colors;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 900, 900);
    ctx.scale(2, 2);

    // Outer 60-dot minute track (always present in watchface.xml)
    const minTrack = this.getTinted("minutes_track", c1);
    if (minTrack) {
      ctx.drawImage(minTrack, 8, 8, 434, 434);
    }

    if (this.style === "minimal" || this.style === "string") {
      const hrTrack = this.getTinted("hours_track", c2);
      if (hrTrack) {
        ctx.drawImage(hrTrack, 35, 35, 380, 380);
      }

      const minRes = this.style === "minimal" ? "minutes_hand" : "min_full_rotation";
      const hrRes = this.style === "minimal" ? "hours_hand" : "hr_full_rotation";

      const minHand = this.getTinted(minRes, c0);
      if (minHand) {
        this.drawRotated(minHand, 216, 8, 19, 434, minute * 6);
      }

      const hrHand = this.getTinted(hrRes, c0);
      if (hrHand) {
        this.drawRotated(hrHand, 201, 35, 48, 380, hour12 * 30);
      }
    } else if (this.style === "digital") {
      const hT = this.getTinted(DIGIT_TENS_MAP[Math.floor(hour24 / 10)], c0);
      const hU = this.getTinted(DIGIT_UNITS_MAP[hour24 % 10], c0);
      const mT = this.getTinted(DIGIT_TENS_MAP[Math.floor(minute / 10)], c0);
      const mU = this.getTinted(DIGIT_UNITS_MAP[minute % 10], c0);

      if (hT) ctx.drawImage(hT, 120, 83, 95, 133);
      if (hU) ctx.drawImage(hU, 235, 83, 95, 133);
      if (mT) ctx.drawImage(mT, 120, 235, 95, 133);
      if (mU) ctx.drawImage(mU, 235, 235, 95, 133);
    }

    ctx.restore();
    return true;
  }
}

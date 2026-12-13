import SPRITE_MAP from "./drawable-sprite.json";

const DEFAULT_SPRITE_URL = "/dots/drawable-sprite.webp";
const CANVAS_SIZE = 512;
const BASE_SIZE = 450;
const CANVAS_SCALE = CANVAS_SIZE / BASE_SIZE;

const MONO_LITE_COLORS = ["#8c979c", "#9cafb8", "#616c71"];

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

const spriteLoadCache = new Map();
const sharedTintCache = new Map();

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

function loadSpriteImage(src) {
  let promise = spriteLoadCache.get(src);
  if (!promise) {
    promise = loadImage(src).catch((err) => {
      spriteLoadCache.delete(src);
      throw err;
    });
    spriteLoadCache.set(src, promise);
  }
  return promise;
}

export class FigmadotsWatchFace {
  constructor(options = {}) {
    const {
      spriteUrl = DEFAULT_SPRITE_URL,
      spriteMap = SPRITE_MAP,
      style = "minimal",
    } = options;

    this.spriteUrl = spriteUrl;
    this.spriteMap = spriteMap;
    this.spriteImage = null;
    this.canvas = document.createElement("canvas");
    this.canvas.width = CANVAS_SIZE;
    this.canvas.height = CANVAS_SIZE;
    this.ctx = this.canvas.getContext("2d");

    this.style = STYLES.some((s) => s.id === style) ? style : "minimal";
    this.lastRenderKey = null;
  }

  async loadAssets() {
    this.spriteImage = await loadSpriteImage(this.spriteUrl);
  }

  setStyle(styleId) {
    if (STYLES.some((s) => s.id === styleId) && this.style !== styleId) {
      this.style = styleId;
      this.lastRenderKey = null;
    }
  }

  getTinted(name, hex) {
    const cached = sharedTintCache.get(name);
    if (cached) return cached;

    const frame = this.spriteMap[name];
    if (!frame || !this.spriteImage) return null;

    const off = document.createElement("canvas");
    off.width = frame.w;
    off.height = frame.h;
    const octx = off.getContext("2d");
    octx.drawImage(
      this.spriteImage,
      frame.x,
      frame.y,
      frame.w,
      frame.h,
      0,
      0,
      frame.w,
      frame.h
    );
    octx.globalCompositeOperation = "source-in";
    octx.fillStyle = hex;
    octx.fillRect(0, 0, frame.w, frame.h);

    sharedTintCache.set(name, off);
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
    if (!this.spriteImage) return false;

    const hour24 = date.getHours();
    const hour12 = hour24 % 12;
    const minute = date.getMinutes();
    const renderKey = `${this.style}:${hour24}:${minute}`;
    if (renderKey === this.lastRenderKey) {
      return false;
    }
    this.lastRenderKey = renderKey;

    const ctx = this.ctx;
    const [c0, c1, c2] = MONO_LITE_COLORS;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    ctx.scale(CANVAS_SCALE, CANVAS_SCALE);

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

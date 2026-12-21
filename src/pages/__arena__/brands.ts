import type { ImageMetadata } from "astro";
import audi from "../../images/about/audi.svg";
import autodesk from "../../images/about/autodesk.svg";
import ba from "../../images/about/ba.svg";
import compass from "../../images/about/compass.svg";
import designit from "../../images/about/designit.svg";
import ef from "../../images/about/ef.svg";
import ford from "../../images/about/ford.svg";
import hk from "../../images/about/hk.png";
import imagination from "../../images/about/imagination.png";
import jbl from "../../images/about/jbl.png";
import lightspeed from "../../images/about/lightspeed.svg";
import lincoln from "../../images/about/lincoln.svg";
import mastercard from "../../images/about/mastercard.svg";
import ubisoft from "../../images/about/ubisoft.svg";

export type BrandKind = "mono" | "mixed" | "badge" | "boxed";

export interface Brand {
  id: string;
  name: string;
  logo: ImageMetadata;
  kind: BrandKind;
  scale: number;
}

export const BRANDS: Brand[] = [
  { id: "audi", name: "Audi", logo: audi, kind: "mono", scale: 0.92 },
  { id: "autodesk", name: "Autodesk", logo: autodesk, kind: "mono", scale: 1.16 },
  { id: "ba", name: "Bombardier", logo: ba, kind: "mono", scale: 1.12 },
  { id: "compass", name: "Compass", logo: compass, kind: "mono", scale: 1.14 },
  { id: "designit", name: "Designit", logo: designit, kind: "mono", scale: 0.98 },
  { id: "ef", name: "EF Education First", logo: ef, kind: "mono", scale: 0.78 },
  { id: "ford", name: "Ford", logo: ford, kind: "mono", scale: 0.92 },
  { id: "hk", name: "Harman Kardon", logo: hk, kind: "mono", scale: 1.14 },
  { id: "imagination", name: "Imagination", logo: imagination, kind: "boxed", scale: 0.94 },
  { id: "jbl", name: "JBL", logo: jbl, kind: "badge", scale: 0.62 },
  { id: "lightspeed", name: "Lightspeed", logo: lightspeed, kind: "mixed", scale: 1.04 },
  { id: "lincoln", name: "Lincoln", logo: lincoln, kind: "mono", scale: 0.94 },
  { id: "mastercard", name: "Mastercard", logo: mastercard, kind: "badge", scale: 0.74 },
  { id: "ubisoft", name: "Ubisoft", logo: ubisoft, kind: "mono", scale: 0.72 },
];

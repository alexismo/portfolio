import { MONTREAL_LEVEL } from "./level-montreal.js";
import { UMEA_LEVEL } from "./level-umea.js";
import { SHANGHAI_LEVEL } from "./level-shanghai.js";

export const LEVELS = [MONTREAL_LEVEL, UMEA_LEVEL, SHANGHAI_LEVEL];

export const LEVEL_BY_ID = Object.fromEntries(LEVELS.map((lvl) => [lvl.id, lvl]));

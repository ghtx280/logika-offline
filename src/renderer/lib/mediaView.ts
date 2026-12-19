// Параметри відображення зображень для кожного типу завдання (механіки).
// У кожної механіки свій лейаут, тому розміри картинок задаються окремо.
export interface MediaViewConfig {
  /** Максимальна висота зображень у блоці умови (MediaBlock) */
  blockMaxH: number;
  /** Картинки-варіанти у CHOICE (вибір варіанта) */
  choiceImgMaxW: number;
  choiceImgMaxH: number;
  /** Картинки в елементах пар / drag&drop (PairLabel) */
  pairImgH: number;
  /** Картинки у блоці досягнень/матеріалів */
  achievementImgMaxH: number;
}

const DEFAULTS: MediaViewConfig = {
  blockMaxH: 340,
  choiceImgMaxW: 204,
  choiceImgMaxH: 64,
  pairImgH: 72,
  achievementImgMaxH: 360,
};

const BY_MECHANIC: Record<string, Partial<MediaViewConfig>> = {
  CHOICE: { blockMaxH: 340, choiceImgMaxW: 204, choiceImgMaxH: 64 },
  MATCH: { blockMaxH: 340, pairImgH: 72 },
  DND: { blockMaxH: 340, pairImgH: 72 },
  SEQUENCE: { blockMaxH: 340 },
  GAP_TEXT: { blockMaxH: 340 },
  ESSAY: { blockMaxH: 340 },
  ACHIEVEMENT: { blockMaxH: 360, achievementImgMaxH: 360 },
  KEYBOARD: { blockMaxH: 340 },
  CHOOSE_SELECTED_WORD: { blockMaxH: 340 },
  FRAME: { blockMaxH: 340 },
  PYTHON: { blockMaxH: 340 },
};

export function mediaViewFor(mechanicType?: string | null): MediaViewConfig {
  return { ...DEFAULTS, ...(BY_MECHANIC[String(mechanicType || '')] || {}) };
}

/** The flat colours a cut-out photo can stand on. A recipe stores the name. */
export const BACKGROUNDS = {
  orange: '#F26B1F',
  red: '#EC4C18',
  brick: '#8E2A0E',
  amber: '#F4B400',
  yellow: '#FFD10A',
  cream: '#DDE0C8',
  sage: '#A9BAAE',
  ice: '#9CC3C4',
  teal: '#5C7A7B',
  night: '#2B3F44',
} as const
export type Background = keyof typeof BACKGROUNDS
export const BACKGROUND_NAMES = Object.keys(BACKGROUNDS) as Background[]

/** The colour each Built-in recipe's cut-out stands on until the user changes it. */
export const BUILT_IN_BACKGROUNDS: Readonly<Record<string, Background>> = {
  'kasuya-46-balanced': 'orange',
  'kasuya-46-iced': 'ice',
  'kasuya-10-pour': 'amber',
  'hoffmann-ultimate-v60': 'cream',
  'hoffmann-better-1-cup-v60': 'red',
  'hedrick-1-2-1-v60': 'sage',
  'hedrick-one-and-done-v60': 'yellow',
  'hedrick-aeropress-1': 'night',
  'hedrick-aeropress-2': 'brick',
  'wac-2025-nemo-pop': 'teal',
}

/**
 * Bundled photos were once flat JPEGs with the colour baked in. A recipe saved then gets the same picture as a
 * cut-out on the same colour, so the app need not ship both.
 */
export function asCutOut<R extends { photo?: string; background?: Background }>(recipe: R): R {
  const id = /^photos\/recipes\/([a-z0-9-]+)\.jpg$/.exec(recipe.photo ?? '')?.[1]
  return id ? { ...recipe, photo: `photos/recipes/${id}.webp`, background: BUILT_IN_BACKGROUNDS[id] } : recipe
}

/** A photo the user added, carried in the recipe itself. */
export const isAddedPhoto = (photo: string | undefined): photo is string => !!photo?.startsWith('data:')
/** The id of an added photo that is kept in the photo storage. It reaches a screen only if that photo could not be read. */
export const isStoredPhoto = (photo: string | undefined): photo is string => !!photo?.startsWith('stored:')

/** Recipe photos are portrait 4:5, the shape every card, hero and circle crops from. */
export const PHOTO_W = 640
export const PHOTO_H = 800

/**
 * The centred source rectangle that fills a `outW` x `outH` frame without
 * stretching, the same crop CSS `object-fit: cover` makes.
 */
export function coverCrop(srcW: number, srcH: number, outW = PHOTO_W, outH = PHOTO_H) {
  const scale = Math.max(outW / srcW, outH / srcH)
  const w = outW / scale
  const h = outH / scale
  return { x: (srcW - w) / 2, y: (srcH - h) / 2, w, h }
}

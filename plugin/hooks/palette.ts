// The map's colors: the dark and the light palette, the rules that turn one into the other, and the names a person writes for them.

export type Palette = {
  ground: string
  raised: string
  line: string
  spoke: string
  bone: string
  ash: string
  dim: string
  accent: string
  hot: string
  red: string
  mem: string
  memHot: string
  /** The route between stations: as light as the words on a dark ground, a soft grey on a light one, where a thin dark line weighs much more. */
  trail: string
}

export const DARK: Palette = {
  // iOS dark: the system grouped backgrounds, grays and tints.
  ground: '#1c1c1e',
  raised: '#2c2c2e',
  line: '#3a3a3c',
  spoke: '#2c2c2f',
  bone: '#ffffff',
  ash: '#98989f',
  dim: '#636366',
  accent: '#0a84ff',
  hot: '#64d2ff',
  red: '#ff453a',
  mem: '#30d158',
  memHot: '#7ee2a0',
  // One step away from `bone`, so that the light rules can give the route a color of its own.
  trail: '#ebebf0',
}

export const LIGHT: Palette = {
  // iOS light.
  ground: '#f2f2f7',
  raised: '#ffffff',
  line: '#d1d1d6',
  spoke: '#e5e5ea',
  bone: '#000000',
  ash: '#6c6c70',
  dim: '#aeaeb2',
  accent: '#007aff',
  hot: '#0040dd',
  red: '#ff3b30',
  mem: '#34c759',
  memHot: '#248a3d',
  trail: '#a2a2a7',
}

/**
 * For `auto`: the drawing is made in the dark palette, and these rules repaint it where the surface around it is light.
 * Every color on the map is one of the palette's, written as a plain attribute, so a rule per color reaches all of it;
 * a surface that drops the rules shows the dark map, whole.
 */
export const lightRules = (own: Partial<Palette> = {}): string =>
  `<style>@media (prefers-color-scheme: light){${(Object.keys(DARK) as (keyof Palette)[])
    // A color the person set stays as it is, and so does anything that shares its value with one.
    .filter(k => own[k] === undefined && !Object.values(own).includes(DARK[k]))
    .map(k => `[fill="${DARK[k]}"]{fill:${LIGHT[k]}}[stroke="${DARK[k]}"]{stroke:${LIGHT[k]}}`)
    .join('')}}</style>`

/** The names a person writes for the places of the palette. */
// No prototype: a name looked up here comes from outside, and `toString` or `constructor` must find nothing.
export const COLOR_NAMES: Record<string, keyof Palette> = Object.assign(Object.create(null), {
  background: 'ground',
  node: 'raised',
  line: 'line',
  spoke: 'spoke',
  text: 'bone',
  label: 'ash',
  faint: 'dim',
  accent: 'accent',
  active: 'hot',
  error: 'red',
  memory: 'mem',
  memoryActive: 'memHot',
  route: 'trail',
})

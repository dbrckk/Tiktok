export const stages = ['Neon City', 'Volcano Core', 'Space Station']
export const fighters = ['Volt', 'Inferno', 'Venom', 'Titan']
export const signatures = ['Thunder Strike', 'Meteor Punch', 'Acid Storm', 'Earthquake']
export const hazards = ['Double damage', 'Meteor shower', 'Energy rush', 'Shield overload']
export const formats = ['Classic Duel', 'Boss Battle', 'Survival', 'Tournament']
export const defaults = {
  format: 0,
  rotate: true,
  challenges: true,
  breakEvery: 0,
  breakSeconds: 30,
  adaptive: true,
  duration: 60,
  margin: 8,
  fps: 60,
  contrast: false,
  stage: -1,
  blue: -1,
  orange: -1,
  power: 100,
  end: 0,
  sessionMinutes: 0,
  retention: 90,
  hiddenNames: '',
}
export type Options = typeof defaults
export function validate(value: unknown): Options | undefined {
  if (!value || typeof value !== 'object') return
  const o = { ...defaults, ...value } as Options
  const within = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max
  if (
    !within(o.format, 0, 3) ||
    typeof o.challenges !== 'boolean' ||
    typeof o.rotate !== 'boolean' ||
    typeof o.adaptive !== 'boolean' ||
    !within(o.breakEvery, 0, 100) ||
    !within(o.breakSeconds, 5, 600) ||
    ![30, 60, 90].includes(o.duration) ||
    ![30, 60].includes(o.fps) ||
    !within(o.margin, 0, 12) ||
    !within(o.stage, -1, 2) ||
    !within(o.blue, -1, 3) ||
    !within(o.orange, -1, 3) ||
    (o.blue >= 0 && o.blue === o.orange) ||
    !within(o.power, 75, 125) ||
    !within(o.retention, 1, 365) ||
    !within(o.sessionMinutes, 0, 1440) ||
    !within(o.end, 0, 8640000000000000) ||
    typeof o.contrast !== 'boolean' ||
    typeof o.hiddenNames !== 'string' ||
    o.hiddenNames.length > 1024
  )
    return
  return Object.fromEntries(Object.keys(defaults).map((key) => [key, o[key as keyof Options]])) as Options
}

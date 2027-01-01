import { statuses, type Layout, type Stall, type Line } from '../types'
export const defaults: Layout = {
  mood: 3,
  motion: 60,
  fov: 40,
  promo: '',
  stalls: [
    [
      'Kumo Ramen',
      'Tonkotsu Ramen',
      349,
      12,
      'Pork · Contains egg',
      'Ajitama egg',
    ],
    [
      'Smash Club',
      'Double Smash',
      299,
      8,
      'Beef · Contains dairy',
      'Cheddar slice',
    ],
    ['Forno Pizza', 'Margherita', 399, 15, 'Vegetarian', 'Fresh mozzarella'],
    ['Calle Tacos', 'Chicken Tacos', 249, 10, 'Chicken', 'Guacamole'],
    ['Boba Lab', 'Brown Sugar Boba', 179, 5, 'Vegetarian', 'Tapioca pearls'],
    [
      'Bella Gelato',
      'Strawberry Gelato',
      159,
      3,
      'Vegetarian',
      'Waffle crisps',
    ],
  ].map(
    ([name, dish, price, minutes, diet, extra], i) =>
      ({
        name,
        dish,
        price,
        minutes,
        diet,
        extra,
        id: String(i),
        status: i === 1 ? 'Busy' : 'Open',
        style: i,
        zone: (i < 3 ? 'A' : 'B') + ((i % 3) + 1),
      }) as Stall,
  ),
}
const range = (n: number, min: number, max: number) =>
  Number.isInteger(n) && n >= min && n <= max
const label = (v: unknown) =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= 80
export function parseLayout(raw: string): Layout {
  const l: Layout = JSON.parse(raw)
  if (
    !l ||
    !range(l.mood, 0, 3) ||
    !range(l.motion, 0, 100) ||
    !range(l.fov, 30, 55) ||
    typeof l.promo !== 'string' ||
    l.promo.length > 120 ||
    !Array.isArray(l.stalls) ||
    !range(l.stalls.length, 1, 30) ||
    new Set(l.stalls.map((s) => s.id)).size !== l.stalls.length ||
    !l.stalls.every(
      (s) =>
        [s.id, s.name, s.zone, s.dish, s.diet, s.extra].every(label) &&
        statuses.includes(s.status) &&
        range(s.style, 0, 5) &&
        range(s.price, 1, 99999) &&
        range(s.minutes, 1, 180),
    )
  )
    throw Error('Invalid layout')
  return l
}
export function load() {
  try {
    return parseLayout(localStorage.getItem('court.layout') || '')
  } catch {
    return defaults
  }
}
export const total = (lines: Line[]) =>
  lines.reduce((v, l) => v + (l.stall.price + (l.extra ? 40 : 0)) * l.qty, 0)
export function groups(lines: Line[]) {
  return [...new Set(lines.map((l) => l.stall.id))].map((id) =>
    lines.filter((l) => l.stall.id === id),
  )
}
export function phase(created: number, minutes: number, now: number) {
  return now - created < 5000
    ? 0
    : now - created < 5000 + minutes * 1000
      ? 1
      : 2
}

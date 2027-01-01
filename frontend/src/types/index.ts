export const moods = [
  'Morning Coffee',
  'Lunch Rush',
  'Golden Hour',
  'Night Market',
]
export const shots = [
  'Establishing Shot',
  'Stall Close-Up',
  'Table Fly-Through',
  'Order Radar',
]
export const styles = [
  'Ramen house',
  'Chrome diner',
  'Pizzeria',
  'Taqueria',
  'Tea bar',
  'Gelateria',
]
export const statuses = ['Open', 'Busy', 'Sold out']
export type Stall = {
  id: string
  name: string
  style: number
  status: string
  zone: string
  dish: string
  price: number
  minutes: number
  diet: string
  extra: string
}
export type Layout = {
  stalls: Stall[]
  mood: number
  motion: number
  fov: number
  promo: string
}
export type Line = { stall: Stall; extra: boolean; qty: number; note: string }
export type Ticket = { number: number; created: number; lines: Line[] }
export type Panel =
  'Builder' | 'My tray' | 'Orders' | 'All stalls' | 'Menu' | ''

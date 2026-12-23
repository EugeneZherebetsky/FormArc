// Safety check, warm-up and cool-down of a workout, matched to the equipment it uses.
// The lists keep one entry per WARM_UP / COOL_DOWN move, because a workout in progress stores its ticks by position.

import type { ExerciseLog } from '../lib/types'
import { getAnyExercise } from './catalog'
import { COOL_DOWN_RU, SAFETY_RU, WARM_UP_RU } from './exercises.ru'
import { COOL_DOWN, SAFETY, WARM_UP } from './program'
import type { RoutineItem } from './program'

export interface Gear {
  bands: boolean
  weights: boolean
  /** A band exercise that is fixed to a door or post. */
  anchor: boolean
}

export function sessionGear(exercises: Pick<ExerciseLog, 'exerciseId' | 'sets'>[]): Gear {
  const gear: Gear = { bands: false, weights: false, anchor: false }
  for (const e of exercises) {
    let band = false
    for (const s of e.sets) {
      const load = s.loadType ?? (s.weight && s.weight > 0 ? 'weight' : 'band')
      if (load === 'band') band = true
      if (load === 'weight') gear.weights = true
    }
    if (band) {
      gear.bands = true
      if (getAnyExercise(e.exerciseId).needsAnchor) gear.anchor = true
    }
  }
  return gear
}

type Text = [en: string, ru: string]
interface Rule {
  title: string
  text: string
}

const rule = (ru: boolean, title: Text, text: Text): Rule => ({ title: title[+ru], text: text[+ru] })

export function safetyRules(gear: Gear, ru: boolean): Rule[] {
  const [checkBand, anchor, feet, wrists, control, breathe] = ru ? SAFETY_RU : SAFETY
  const rules: Rule[] = []
  if (gear.bands) rules.push(checkBand)
  if (gear.anchor) rules.push(anchor)
  if (gear.bands) rules.push(feet)
  if (gear.weights) {
    rules.push(
      rule(ru, ['Check the weights', 'Проверьте веса'], [
        'Make sure plates and collars are tight, and that you can put the weight down safely at any moment.',
        'Убедитесь, что диски и замки закреплены и что вес можно безопасно опустить в любой момент.',
      ]),
    )
  }
  if (!gear.bands) {
    rules.push(
      rule(ru, ['Clear the space', 'Освободите место'], [
        'Leave room to move in every direction, on a floor or mat that doesn’t slip.',
        'Оставьте место для движения во все стороны, пол или коврик не должны скользить.',
      ]),
    )
  }
  if (gear.bands || gear.weights) rules.push(wrists)
  rules.push(control)
  rules.push(
    gear.bands
      ? breathe
      : rule(ru, ['Breathe', 'Дышите'], [
          'Breathe out on the effort and in on the return. Don’t hold your breath.',
          'Выдыхайте на усилии и вдыхайте на возврате. Не задерживайте дыхание.',
        ]),
  )
  return rules
}

function localized(items: RoutineItem[], ruItems: { name: string; amount: string }[], ru: boolean): RoutineItem[] {
  return ru ? items.map((item, i) => ({ ...item, ...ruItems[i] })) : [...items]
}

export function warmUpFor(gear: Gear, ru: boolean): RoutineItem[] {
  const items = localized(WARM_UP, WARM_UP_RU, ru)
  if (gear.bands) return items
  items[2] = ru ? { name: 'Сведение лопаток, руки в стороны', amount: '15' } : { name: 'Shoulder blade squeezes, arms out to the sides', amount: '15' }
  items[5] = ru ? { name: 'Боковые выпады', amount: 'по 8 на сторону' } : { name: 'Side lunges', amount: '8 each side' }
  items[6] = gear.weights
    ? { name: ru ? 'Первое упражнение дня, лёгкий вес' : 'First exercise of the day, light weight', amount: '1 × 10' }
    : { name: ru ? 'Первое упражнение дня, в лёгком варианте' : 'First exercise of the day, easy version', amount: '1 × 10' }
  return items
}

export function coolDownFor(gear: Gear, ru: boolean): RoutineItem[] {
  const items = localized(COOL_DOWN, COOL_DOWN_RU, ru)
  if (gear.bands) return items
  items[2] = {
    ...items[2],
    name: ru ? 'Растяжка задней поверхности бедра лёжа с полотенцем' : 'Lying hamstring stretch, towel around foot',
  }
  return items
}

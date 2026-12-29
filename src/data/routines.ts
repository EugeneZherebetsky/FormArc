// Safety check, warm-up and cool-down of a workout, matched to the equipment it uses.
// The lists keep one entry per move, because a workout in progress stores its ticks by position.

import type { RoutineId, RoutineMove } from '../lib/tracking'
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

function warmUpFor(gear: Gear, ru: boolean): RoutineItem[] {
  const items = localized(WARM_UP, WARM_UP_RU, ru)
  if (gear.bands) return items
  items[2] = ru ? { id: 'pull-aparts', name: 'Сведение лопаток, руки в стороны', amount: '15' } : { id: 'pull-aparts', name: 'Shoulder blade squeezes, arms out to the sides', amount: '15' }
  items[5] = ru ? { id: 'lateral-walk', name: 'Боковые выпады', amount: 'по 8 на сторону' } : { id: 'lateral-walk', name: 'Side lunges', amount: '8 each side' }
  items[6] = gear.weights
    ? { id: 'first-exercise', name: ru ? 'Первое упражнение дня, лёгкий вес' : 'First exercise of the day, light weight', amount: '1 × 10' }
    : { id: 'first-exercise', name: ru ? 'Первое упражнение дня, в лёгком варианте' : 'First exercise of the day, easy version', amount: '1 × 10' }
  return items
}

function coolDownFor(gear: Gear, ru: boolean): RoutineItem[] {
  const items = localized(COOL_DOWN, COOL_DOWN_RU, ru)
  if (gear.bands) return items
  items[2] = {
    ...items[2],
    // The library shows this stretch only with a band.
    exerciseId: undefined,
    name: ru ? 'Растяжка задней поверхности бедра лёжа с полотенцем' : 'Lying hamstring stretch, towel around foot',
  }
  return items
}

const BANDS: Gear = { bands: true, weights: false, anchor: true }

/** The moves to show. Without [moves] it is the standard list, without [gear] the version with bands. */
export function routineFor(id: RoutineId, moves: RoutineMove[] | undefined, ru: boolean, gear: Gear = BANDS): RoutineItem[] {
  if (!moves) return id === 'warmup' ? warmUpFor(gear, ru) : coolDownFor(gear, ru)
  const standard = [...warmUpFor(gear, ru), ...coolDownFor(gear, ru)]
  return moves.map((m) => {
    const base = standard.find((x) => x.id === m.base)
    if (base && !m.reps && !m.seconds) return base
    return {
      ...(m.base ? { id: m.base } : {}),
      name: base?.name ?? m.name ?? (m.exerciseId ? getAnyExercise(m.exerciseId, ru ? 'ru' : 'en').name : (m.base ?? '')),
      amount: amountText(m, ru),
      ...(m.seconds ? { seconds: m.seconds } : {}),
      ...(m.seconds && m.sides ? { sides: true } : {}),
      ...((base?.exerciseId ?? m.exerciseId) ? { exerciseId: base?.exerciseId ?? m.exerciseId } : {}),
    }
  })
}

function amountText({ reps, seconds, sides }: RoutineMove, ru: boolean): string {
  if (seconds) return `${seconds} ${ru ? 'с' : 's'}${sides ? (ru ? ' / сторону' : ' / side') : ''}`
  if (!reps) return ''
  return sides ? (ru ? `по ${reps} на сторону` : `${reps} each side`) : String(reps)
}

/** A standard list as moves to edit. */
export function standardMoves(id: RoutineId): RoutineMove[] {
  return (id === 'warmup' ? WARM_UP : COOL_DOWN).map((x) => ({ base: x.id }))
}

/** Numbers, for the same [gear] as in routineFor, to start from when the amount of a standard move is changed. "30–45 s" has a timer of 40 s. */
export function standardAmount(base: string, gear: Gear = BANDS): Pick<RoutineMove, 'reps' | 'seconds' | 'sides'> {
  const item = [...warmUpFor(gear, false), ...coolDownFor(gear, false)].find((x) => x.id === base)
  if (item?.seconds) return { seconds: item.seconds, ...(item.sides ? { sides: true } : {}) }
  const reps = base === 'first-exercise' ? 10 : parseInt(item?.amount ?? '', 10) || 10
  return { reps, ...(/each/.test(item?.amount ?? '') ? { sides: true } : {}) }
}

/** The standard list is saved as null, so that later improvements to it still arrive. */
export function isStandard(id: RoutineId, moves: RoutineMove[]): boolean {
  return JSON.stringify(moves) === JSON.stringify(standardMoves(id))
}

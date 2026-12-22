import {
  BAND_LEVELS_RU,
  EXERCISES_RU,
  MUSCLE_GROUPS_RU,
  PHASES_RU,
  TARGETS_RU,
} from '../data/exercises.ru'
import type { Exercise, MuscleGroup } from '../data/exercises'
import type { Phase, Slot } from '../data/program'
import { parseISODate } from './schedule'
import { useStore } from './store'
import { BAND_LEVELS } from './types'
import type { Language, SetLog, Settings, WeightUnit } from './types'

export function ruPlural(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n) % 100
  const last = abs % 10
  if (abs >= 11 && abs <= 19) return many
  if (last === 1) return one
  if (last >= 2 && last <= 4) return few
  return many
}

export function pluralSets(n: number, lang: Language): string {
  return lang === 'ru' ? `${n} ${ruPlural(n, 'подход', 'подхода', 'подходов')}` : `${n} ${n === 1 ? 'set' : 'sets'}`
}

export function pluralReps(n: number, lang: Language): string {
  return lang === 'ru' ? `${n} ${ruPlural(n, 'повтор', 'повтора', 'повторов')}` : `${n} ${n === 1 ? 'rep' : 'reps'}`
}

export function pluralExercises(n: number, lang: Language): string {
  return lang === 'ru'
    ? `${n} ${ruPlural(n, 'упражнение', 'упражнения', 'упражнений')}`
    : `${n} ${n === 1 ? 'exercise' : 'exercises'}`
}

export function pluralSessions(n: number, lang: Language): string {
  return lang === 'ru'
    ? `${n} ${ruPlural(n, 'тренировка', 'тренировки', 'тренировок')}`
    : `${n} ${n === 1 ? 'session' : 'sessions'}`
}

export function localizeExercise(ex: Exercise, lang: Language): Exercise {
  if (lang !== 'ru') return ex
  const ru = EXERCISES_RU[ex.id]
  if (!ru) return ex
  return { ...ex, ...ru }
}

export function localizeGroup(group: MuscleGroup, lang: Language, fallbackTitle: string, fallbackSub: string) {
  if (lang !== 'ru') return { title: fallbackTitle, subtitle: fallbackSub }
  return MUSCLE_GROUPS_RU[group]
}

export function localizeTarget(target: string, lang: Language): string {
  if (lang !== 'ru') return target
  return TARGETS_RU[target] ?? MUSCLE_GROUPS_RU[target as MuscleGroup]?.title ?? target
}

export function localizePhase(phase: Phase, lang: Language): Phase {
  if (lang !== 'ru') return phase
  return { ...phase, ...PHASES_RU[phase.id] }
}

/** Shown while a signed-in user has no connection to the server. */
export function offlineText(t: (en: string, ru: string) => string): string {
  return t(
    'Can’t reach the server. Your changes are saved on this device and will sync when the connection is back.',
    'Нет связи с сервером. Изменения сохраняются на этом устройстве и синхронизируются, когда связь появится.',
  )
}

export function bandLabelL(b: number, lang: Language): string {
  if (lang === 'ru') return BAND_LEVELS_RU[b]?.label ?? '—'
  return BAND_LEVELS[b]?.label ?? '—'
}

export function bandShortL(b: number, lang: Language): string {
  if (lang === 'ru') return BAND_LEVELS_RU[b]?.short ?? '—'
  return BAND_LEVELS[b]?.short ?? '—'
}

export function unitLabel(unit: WeightUnit, lang: Language): string {
  if (lang === 'ru') return unit === 'kg' ? 'кг' : 'фунт'
  return unit
}

export function formatLoadL(set: Pick<SetLog, 'loadType' | 'band' | 'weight' | 'weightUnit'>, lang: Language): string {
  if (set.loadType === 'bodyweight') return lang === 'ru' ? 'Свой вес' : 'Bodyweight'
  if (typeof set.weight === 'number' && Number.isFinite(set.weight) && set.weight > 0) {
    const num = Number.isInteger(set.weight) ? String(set.weight) : set.weight.toFixed(1).replace(/\.0$/, '')
    return `${num} ${unitLabel(set.weightUnit ?? 'kg', lang)}`
  }
  return bandLabelL(set.band, lang)
}

/** Loads of an exercise's sets, each different one once: "20 kg / 30 kg". */
export function formatLoadsL(sets: Pick<SetLog, 'loadType' | 'band' | 'weight' | 'weightUnit'>[], lang: Language): string {
  return [...new Set(sets.map((s) => formatLoadL(s, lang)))].join(' / ')
}

export function repsLabelL(slot: Pick<Slot, 'repMin' | 'repMax' | 'per' | 'timed'>, lang: Language): string {
  const r = slot.repMin === slot.repMax ? `${slot.repMin}` : `${slot.repMin}–${slot.repMax}`
  const base = slot.timed ? `${r} ${lang === 'ru' ? 'с' : 's'}` : r
  if (!slot.per) return base
  if (lang === 'ru') return `${base} / ${slot.per === 'side' ? 'сторону' : 'ногу'}`
  return `${base} / ${slot.per}`
}

export function anchorNoteL(exerciseId: number | string, settings: Settings, lang: Language): string | null {
  if (settings.hasDoorAnchor) return null
  if (exerciseId === 22 || exerciseId === 'banded-pallof-press') {
    return lang === 'ru'
      ? 'Без якоря: оберните ленту вокруг прочной опоры или тяжёлой ножки стола.'
      : 'No anchor: loop the band around a sturdy post or a heavy table leg.'
  }
  if (exerciseId === 24) {
    return lang === 'ru' ? 'Без якоря: выполняйте без ленты.' : 'No anchor: do it without the band.'
  }
  return null
}

export function fmtDateL(
  ts: number,
  lang: Language,
  opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' },
): string {
  return new Date(ts).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', opts)
}

export function fmtDurationL(totalSec: number, lang: Language): string {
  const m = Math.round(totalSec / 60)
  if (lang === 'ru') {
    if (m < 60) return `${m} мин`
    return `${Math.floor(m / 60)} ч ${m % 60} мин`
  }
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${m % 60} min`
}

const localeOf = (lang: Language) => (lang === 'ru' ? 'ru-RU' : 'en-US')

/** A calendar date (yyyy-mm-dd) such as "Mon, Jan 4". */
export function fmtDay(iso: string, lang: Language, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }): string {
  return parseISODate(iso).toLocaleDateString(localeOf(lang), opts)
}

/** Two calendar dates such as "Jan 4 – 10". */
export function fmtRange(from: string, to: string, lang: Language): string {
  return new Intl.DateTimeFormat(localeOf(lang), { month: 'short', day: 'numeric' }).formatRange(parseISODate(from), parseISODate(to))
}

export function useI18n() {
  const { settings } = useStore()
  const lang: Language = settings.lang ?? 'en'
  const t = (en: string, ru: string) => (lang === 'ru' ? ru : en)
  return { lang, ru: lang === 'ru', t }
}

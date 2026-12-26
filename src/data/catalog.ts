import { useEffect, useState } from 'react'
import { REPDB_SLUGS_RU } from './catalog.ru'
import { REPLACED_CORE_TO_REPDB, canonicalExerciseId } from './exerciseIds'
import { EXERCISES, exerciseImage, exerciseImages, getExercise } from './exercises'
import type { Exercise, MuscleGroup } from './exercises'
import { localizeExercise } from '../lib/i18n'
import type { ExerciseId, ExerciseLog, Language } from '../lib/types'

export interface RepDbExercise {
  id: string
  name_en: string
  description_en?: string
  category: string
  force_type?: string
  mechanic?: string
  difficulty?: string
  equipment?: string
  body_part: string
  primary_muscles: string[]
  secondary_muscles?: string[]
  goals?: string[]
  tags?: string[]
  is_unilateral?: boolean
  is_bodyweight?: boolean
  instructions_en?: string[]
  tips_en?: string[]
  met?: number
  images?: {
    flat?: {
      start?: string
      peak?: string
      main?: string
      animation?: string
    }
  }
}

const DATA_URL = `${import.meta.env.BASE_URL}repdb/exercises.json`
const DATA_RU_URL = `${import.meta.env.BASE_URL}repdb/exercises.ru.json`
const REPDB_BASE = `${import.meta.env.BASE_URL}repdb/`

interface RepDbRuEntry {
  name: string
  description?: string
  instructions?: string[]
  tips?: string[]
}

/** Muscle slugs in exercises.json that do not have a dedicated .webp icon file. */
const MISSING_MUSCLE_ICONS = new Set(['forearms', 'quadratus_lumborum', 'subscapularis', 'supraspinatus'])

export function muscleIconUrl(slug: string): string | null {
  if (!slug || MISSING_MUSCLE_ICONS.has(slug)) return null
  return `${REPDB_BASE}images/muscles/${slug.replace(/_/g, '-')}.webp`
}

export function equipmentIconUrl(slug?: string | null): string | null {
  if (!slug) return null
  return `${REPDB_BASE}images/equipment/${slug.replace(/_/g, '-')}.webp`
}

export function formatSlug(slug: string): string {
  if (slug === 'resistance_band') return 'Bands & Expanders'
  return slug
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

export function formatSlugL(slug: string, lang: Language): string {
  if (lang === 'ru' && REPDB_SLUGS_RU[slug]) return REPDB_SLUGS_RU[slug]
  return formatSlug(slug)
}

export function normalizeEquipmentSlug(slug?: string | null): string {
  if (!slug) return 'bodyweight'
  if (slug === 'resistance_band' || slug === 'loop_band' || slug === 'core') {
    return 'resistance_band'
  }
  return slug
}

export const MIN_EQUIPMENT_GROUP_SIZE = 10

export interface EquipmentGroups {
  /** Equipment slugs with >= MIN_EQUIPMENT_GROUP_SIZE exercises, sorted by count descending. */
  options: [string, number][]
  /** Set of major equipment slugs for fast 'other' filtering. */
  majorSlugs: Set<string>
  /** Combined exercise count across all minor (< MIN_EQUIPMENT_GROUP_SIZE) equipment types. */
  otherCount: number
}

export function buildEquipmentGroups(
  catalogItems: RepDbExercise[],
  minCount = MIN_EQUIPMENT_GROUP_SIZE,
): EquipmentGroups {
  const counts = new Map<string, number>()
  counts.set('resistance_band', CORE_COUNT)
  for (const c of catalogItems) {
    const slug = normalizeEquipmentSlug(c.equipment)
    counts.set(slug, (counts.get(slug) ?? 0) + 1)
  }
  const options: [string, number][] = []
  const majorSlugs = new Set<string>()
  let otherCount = 0
  for (const [slug, n] of counts.entries()) {
    if (n >= minCount) {
      options.push([slug, n])
      majorSlugs.add(slug)
    } else {
      otherCount += n
    }
  }
  options.sort((a, b) => b[1] - a[1])
  return { options, majorSlugs, otherCount }
}

export function matchesEquipmentFilter(
  e: UnifiedExercise,
  equip: string,
  majorSlugs: Set<string>,
): boolean {
  if (equip === 'all') return true
  if (equip === 'bands' || equip === 'resistance_band') return e.equipmentSlug === 'resistance_band'
  if (equip === 'stretching') return e.category === 'stretching'
  if (equip === 'other') return !majorSlugs.has(e.equipmentSlug)
  return e.equipmentSlug === equip
}

function mapBodyPartToGroup(e: RepDbExercise): MuscleGroup {
  const bp = e.body_part
  const prim = new Set(e.primary_muscles ?? [])
  if (bp === 'upper_legs' || bp === 'lower_legs') return 'Legs'
  if (bp === 'chest') return 'Chest'
  if (bp === 'back') return 'Back'
  if (bp === 'shoulders') return 'Shoulders'
  if (bp === 'core') return 'Core'
  if (bp === 'upper_arms' || bp === 'lower_arms') {
    if ([...prim].some((m) => m.includes('tricep'))) return 'Triceps'
    return 'Biceps'
  }
  if ([...prim].some((m) => ['quadriceps', 'glutes', 'hamstrings', 'calves', 'adductors', 'abductors', 'hip_flexors'].includes(m))) {
    return 'Legs'
  }
  if ([...prim].some((m) => m.includes('chest') || m.includes('pectoral'))) return 'Chest'
  if ([...prim].some((m) => ['lats', 'latissimus_dorsi', 'upper_back', 'lower_back', 'traps', 'rhomboids', 'erector_spinae'].includes(m))) {
    return 'Back'
  }
  if ([...prim].some((m) => m.includes('delt') || m.includes('shoulder'))) return 'Shoulders'
  if ([...prim].some((m) => m.includes('tricep'))) return 'Triceps'
  if ([...prim].some((m) => m.includes('bicep'))) return 'Biceps'
  return 'Core'
}

let cached: RepDbExercise[] | null = null
let byId = new Map<string, RepDbExercise>()
let inflight: Promise<RepDbExercise[]> | null = null
let cachedRu: Record<string, RepDbRuEntry> | null = null
let inflightRu: Promise<Record<string, RepDbRuEntry>> | null = null
const listeners = new Set<() => void>()

export function loadCatalog(): Promise<RepDbExercise[]> {
  if (cached) return Promise.resolve(cached)
  if (!inflight) {
    inflight = fetch(DATA_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<RepDbExercise[]>
      })
      .then((list) => {
        cached = list
        byId = new Map(list.map((e) => [e.id, e]))
        listeners.forEach((fn) => fn())
        return list
      })
      .catch(() => {
        inflight = null
        return []
      })
  }
  return inflight
}

export function loadCatalogRu(): Promise<Record<string, RepDbRuEntry>> {
  if (cachedRu) return Promise.resolve(cachedRu)
  if (!inflightRu) {
    inflightRu = fetch(DATA_RU_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<Record<string, RepDbRuEntry>>
      })
      .then((map) => {
        cachedRu = map
        if (cached) cached = [...cached]
        listeners.forEach((fn) => fn())
        return map
      })
      .catch(() => {
        inflightRu = null
        return {}
      })
  }
  return inflightRu
}

/** Reactive hook that lazy-loads all 728 bundled RepDB exercises once (and Russian text when needed). */
export function useCatalog(): { items: RepDbExercise[]; loading: boolean } {
  const [items, setItems] = useState<RepDbExercise[]>(() => cached ?? [])
  const [loading, setLoading] = useState(() => cached === null)

  useEffect(() => {
    let active = true
    if (!cached) {
      void loadCatalog().then((list) => {
        if (!active) return
        setItems(list)
        setLoading(false)
      })
    }
    const onUpdate = () => {
      if (active && cached) {
        setItems(cached)
        setLoading(false)
      }
    }
    listeners.add(onUpdate)
    return () => {
      active = false
      listeners.delete(onUpdate)
    }
  }, [])

  return { items, loading }
}

export interface UnifiedExercise {
  id: ExerciseId
  isCore: boolean
  name: string
  searchText: string
  description?: string
  group: MuscleGroup
  bodyPart?: string
  category: string
  difficulty?: string
  mechanic?: string
  forceType?: string
  equipmentSlug: string // 'core' | 'bodyweight' | any of the 64 RepDB equipment slugs
  equipmentIcon: string | null
  primaryMuscles: string[]
  secondaryMuscles: string[]
  setup: string
  focus: string
  instructions: string[]
  tip?: string
  tips?: string[]
  usage?: string
  bandLabel: string
  band: Exercise['band']
  needsAnchor: boolean
  isNew: boolean
  unilateral?: boolean
  met: number
  images: string[]
  motionUrl?: string
}

function flatImagesFor(c: RepDbExercise): string[] {
  const flat = c.images?.flat
  if (!flat) return []
  const list: string[] = []
  if (flat.start) list.push(`${REPDB_BASE}${flat.start}`)
  if (flat.peak) list.push(`${REPDB_BASE}${flat.peak}`)
  if (list.length === 0 && flat.main) list.push(`${REPDB_BASE}${flat.main}`)
  return list
}

function flatMotionFor(c: RepDbExercise): string | undefined {
  const anim = c.images?.flat?.animation
  return anim ? `${REPDB_BASE}${anim}` : undefined
}

const ANCHOR_CUE_RE = /\b(anchor|door|attach|loop.{0,20}(bar|post|pole|rack|rig|overhead|frame|fixed point))\b/i

function repdbNeedsAnchor(c: RepDbExercise): boolean {
  if (c.equipment === 'suspension_trainer') return true
  if (c.equipment !== 'resistance_band' && c.equipment !== 'loop_band') return false
  const text = [c.description_en ?? '', ...(c.instructions_en ?? []), ...(c.tips_en ?? [])].join(' ')
  return ANCHOR_CUE_RE.test(text)
}

function repdbToUnified(c: RepDbExercise, lang: Language): UnifiedExercise {
  const rawEq = c.equipment ?? 'bodyweight'
  const eqSlug = normalizeEquipmentSlug(c.equipment)
  const eqLabel = formatSlugL(eqSlug, lang)
  const prim = c.primary_muscles ?? []
  const sec = c.secondary_muscles ?? []
  const focus = prim.map((m) => formatSlugL(m, lang)).join(', ')
  if (lang === 'ru' && !cachedRu) void loadCatalogRu()
  const ru = lang === 'ru' ? cachedRu?.[c.id] : undefined
  const name = ru?.name || c.name_en
  const description = ru?.description || c.description_en || undefined
  const instructions = (ru?.instructions && ru.instructions.length > 0 ? ru.instructions : c.instructions_en) ?? []
  const tips = (ru?.tips && ru.tips.length > 0 ? ru.tips : c.tips_en) ?? []

  const searchText = [
    c.name_en,
    ru?.name ?? '',
    rawEq,
    eqSlug,
    formatSlug(eqSlug),
    REPDB_SLUGS_RU[rawEq] ?? '',
    REPDB_SLUGS_RU[eqSlug] ?? '',
    c.body_part,
    REPDB_SLUGS_RU[c.body_part] ?? '',
    c.category,
    REPDB_SLUGS_RU[c.category] ?? '',
    ...prim,
    ...prim.map((m) => REPDB_SLUGS_RU[m] ?? ''),
    ...sec,
    ...sec.map((m) => REPDB_SLUGS_RU[m] ?? ''),
  ]
    .join(' ')
    .toLowerCase()

  return {
    id: c.id,
    isCore: false,
    name,
    searchText,
    description,
    group: mapBodyPartToGroup(c),
    bodyPart: c.body_part,
    category: c.category || 'strength',
    difficulty: c.difficulty,
    mechanic: c.mechanic,
    forceType: c.force_type,
    equipmentSlug: eqSlug,
    equipmentIcon: equipmentIconUrl(eqSlug),
    primaryMuscles: prim,
    secondaryMuscles: sec,
    setup: eqLabel,
    focus,
    instructions,
    tip: tips[0],
    tips,
    bandLabel: eqLabel,
    band: eqSlug === 'resistance_band' ? 2 : 0,
    needsAnchor: repdbNeedsAnchor(c),
    isNew: false,
    unilateral: c.is_unilateral,
    met: typeof c.met === 'number' && Number.isFinite(c.met) ? c.met : 4.0,
    images: flatImagesFor(c),
    motionUrl: flatMotionFor(c),
  }
}

/** Main and helping muscles of the core exercises, with the slugs of exercises.json. They follow each exercise's `focus`. */
const CORE_MUSCLES: Record<number, [main: string[], helping: string[]]> = {
  1: [['pectoralis_major'], ['anterior_deltoid', 'triceps_brachii']],
  2: [['pectoralis_major'], ['anterior_deltoid']],
  4: [['latissimus_dorsi', 'rhomboids'], ['posterior_deltoid', 'biceps_brachii']],
  6: [['latissimus_dorsi', 'rhomboids'], ['posterior_deltoid', 'biceps_brachii']],
  8: [['lateral_deltoid'], []],
  9: [['posterior_deltoid'], ['trapezius', 'rhomboids', 'infraspinatus_teres_minor']],
  10: [['biceps_brachii'], ['brachialis']],
  11: [['brachialis', 'brachioradialis'], ['biceps_brachii']],
  12: [['biceps_brachii'], ['brachialis']],
  13: [['triceps_brachii'], []],
  14: [['triceps_brachii'], []],
  15: [['triceps_brachii'], []],
  17: [['quadriceps', 'gluteus_maximus'], ['hamstrings']],
  21: [['gastrocnemius'], ['soleus']],
  23: [['obliques'], ['rectus_abdominis', 'anterior_deltoid']],
  24: [['transverse_abdominis', 'rectus_abdominis'], ['hip_flexors']],
}

function coreToUnified(ex: Exercise, lang: Language): UnifiedExercise {
  const loc = localizeExercise(ex, lang)
  const [mainMuscles, helpingMuscles] = CORE_MUSCLES[ex.id] ?? [[], []]
  return {
    id: loc.id,
    isCore: true,
    name: loc.name,
    searchText: `${ex.name} ${loc.name} ${loc.focus} ${ex.group} ${loc.bandLabel} resistance_band bands expanders ленты эспандеры`.toLowerCase(),
    group: loc.group,
    category: 'strength',
    equipmentSlug: 'resistance_band',
    equipmentIcon: equipmentIconUrl('resistance_band'),
    primaryMuscles: mainMuscles,
    secondaryMuscles: helpingMuscles,
    setup: loc.setup,
    focus: loc.focus,
    instructions: loc.instructions.split(/(?<=\.)\s+(?=[A-ZА-ЯЁ])/).filter(Boolean),
    tip: loc.tip,
    usage: loc.usage,
    bandLabel: loc.bandLabel,
    band: loc.band,
    needsAnchor: loc.needsAnchor,
    isNew: loc.isNew,
    met: 4.5,
    images: exerciseImages(loc.id),
  }
}

export const CORE_COUNT = EXERCISES.length - Object.keys(REPLACED_CORE_TO_REPDB).length

export function getAnyExercise(id: ExerciseId, lang: Language = 'en'): UnifiedExercise {
  const canon = canonicalExerciseId(id)
  if (typeof canon === 'number') {
    return coreToUnified(getExercise(canon), lang)
  }
  const found = byId.get(canon)
  if (found) return repdbToUnified(found, lang)
  void loadCatalog()
  if (lang === 'ru' && !cachedRu) void loadCatalogRu()
  const ruFallback = lang === 'ru' ? cachedRu?.[canon] : undefined
  return {
    id: canon,
    isCore: false,
    name: ruFallback?.name || canon.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
    searchText: canon.toLowerCase(),
    group: 'Core',
    category: 'strength',
    equipmentSlug: 'bodyweight',
    equipmentIcon: null,
    primaryMuscles: [],
    secondaryMuscles: [],
    setup: lang === 'ru' ? 'Собственный вес' : 'Bodyweight',
    focus: '',
    instructions: [],
    bandLabel: lang === 'ru' ? 'Собственный вес' : 'Bodyweight',
    band: 0,
    needsAnchor: false,
    isNew: false,
    met: 4.0,
    images: [`${REPDB_BASE}images/flat/${canon}-start.webp`],
  }
}

export function allCoreUnified(lang: Language): UnifiedExercise[] {
  return EXERCISES.filter((ex) => !REPLACED_CORE_TO_REPDB[ex.id]).map((ex) => coreToUnified(ex, lang))
}

export function allCatalogUnified(items: RepDbExercise[], lang: Language): UnifiedExercise[] {
  return items.map((c) => repdbToUnified(c, lang))
}

export function exerciseThumb(id: ExerciseId): string {
  const canon = canonicalExerciseId(id)
  if (typeof canon === 'number') return exerciseImage(canon)
  const found = byId.get(canon)
  if (found) {
    const imgs = flatImagesFor(found)
    if (imgs[0]) return imgs[0]
  }
  return `${REPDB_BASE}images/flat/${canon}-start.webp`
}

/** Standard MET calorie estimate: kcal = MET × bodyWeightKg × hours (default 70 kg). */
export function estimateExerciseKcal(met: number, minutes: number, weightKg = 70): number {
  return Math.round(met * weightKg * (minutes / 60))
}

/** Weighted calorie estimate for a completed or active session using each exercise's MET value. */
export function estimateSessionCalories(
  exercises: ExerciseLog[],
  durationSec: number,
  weightKg = 70,
): number {
  if (durationSec <= 0) return 0
  let totalWeight = 0
  let metSum = 0
  for (const log of exercises) {
    const doneCount = log.sets.filter((s) => s.done).length
    if (doneCount === 0) continue
    const ex = getAnyExercise(log.exerciseId)
    metSum += ex.met * doneCount
    totalWeight += doneCount
  }
  const avgMet = totalWeight > 0 ? metSum / totalWeight : 4.0
  return Math.round(avgMet * weightKg * (durationSec / 3600))
}

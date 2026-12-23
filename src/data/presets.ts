import type { CustomPlanItem } from '../lib/types'
import presets from './presets.json'

export interface PlanPreset {
  id: string
  nameEn: string
  nameRu: string
  notesEn: string
  notesRu: string
  items: CustomPlanItem[]
}

/** Kept as JSON because the Android app copies the file. Checked in test/lib/presets.test.ts. */
export const PLAN_PRESETS = presets as PlanPreset[]

import type { CustomPlanItem } from '../lib/types'

export interface PlanPreset {
  id: string
  nameEn: string
  nameRu: string
  notesEn: string
  notesRu: string
  items: CustomPlanItem[]
}

export const PLAN_PRESETS: PlanPreset[] = [
  {
    id: 'core-fullbody-bands',
    nameEn: 'Core Full-Body 6/6 (Bands)',
    nameRu: 'Базовая фулбоди 6/6 (ленты)',
    notesEn: 'One exercise per muscle group · legs, back, chest, shoulders, biceps & triceps (no anchor)',
    notesRu: 'По одному упражнению на группу мышц · ноги, спина, грудь, плечи, бицепс и трицепс (без крепления)',
    items: [
      { exerciseId: 17, sets: 3, repMin: 10, repMax: 12, per: 'leg', rest: 60, loadType: 'band', band: 2 },
      { exerciseId: 4, sets: 3, repMin: 12, repMax: 15, per: '', rest: 60, loadType: 'band', band: 2 },
      { exerciseId: 1, sets: 3, repMin: 12, repMax: 15, per: '', rest: 60, loadType: 'band', band: 2 },
      { exerciseId: 8, sets: 3, repMin: 12, repMax: 15, per: '', rest: 45, loadType: 'band', band: 0 },
      { exerciseId: 10, sets: 3, repMin: 12, repMax: 15, per: '', rest: 45, loadType: 'band', band: 1 },
      { exerciseId: 13, sets: 3, repMin: 12, repMax: 15, per: '', rest: 45, loadType: 'band', band: 1 },
    ],
  },
  {
    id: 'full-bands',
    nameEn: 'Full Resistance Band',
    nameRu: 'Полная с лентами',
    notesEn: 'Long & loop bands · full body + posture & core',
    notesRu: 'Длинная и петлевая ленты · всё тело, осанка и кор',
    items: [
      { exerciseId: 'banded-squat', sets: 3, repMin: 12, repMax: 15, per: '', rest: 60, loadType: 'band', band: 2 },
      { exerciseId: 'banded-push-up', sets: 3, repMin: 10, repMax: 15, per: '', rest: 60, loadType: 'band', band: 1 },
      { exerciseId: 'banded-standing-row', sets: 3, repMin: 12, repMax: 15, per: '', rest: 60, loadType: 'band', band: 2 },
      { exerciseId: 'banded-romanian-deadlift', sets: 3, repMin: 12, repMax: 15, per: '', rest: 60, loadType: 'band', band: 3 },
      { exerciseId: 'banded-overhead-press', sets: 3, repMin: 10, repMax: 12, per: '', rest: 60, loadType: 'band', band: 1 },
      { exerciseId: 'banded-hip-thrust', sets: 3, repMin: 15, repMax: 20, per: '', rest: 45, loadType: 'band', band: 3 },
      { exerciseId: 'banded-lateral-walk', sets: 2, repMin: 12, repMax: 15, per: 'side', rest: 45, loadType: 'band', band: 1 },
      { exerciseId: 'band-pull-apart', sets: 3, repMin: 15, repMax: 20, per: '', rest: 0, loadType: 'band', band: 0 },
      { exerciseId: 'banded-pallof-press', sets: 3, repMin: 10, repMax: 12, per: 'side', rest: 45, loadType: 'band', band: 2 },
    ],
  },
  {
    id: 'lower-back-mobility',
    nameEn: 'Lower Back Mobility & Core',
    nameRu: 'Мобильность поясницы и кор',
    notesEn: 'Bodyweight & mat · spine decompression, hip mobility & core stability',
    notesRu: 'Свой вес и коврик · разгрузка поясницы, мобильность таза и кор',
    items: [
      { exerciseId: 'cat-cow', sets: 2, repMin: 10, repMax: 12, per: '', rest: 30, loadType: 'bodyweight' },
      { exerciseId: 'thread-the-needle-flow', sets: 2, repMin: 8, repMax: 10, per: 'side', rest: 30, loadType: 'bodyweight' },
      { exerciseId: '90-90-switch', sets: 2, repMin: 8, repMax: 10, per: 'side', rest: 30, loadType: 'bodyweight' },
      { exerciseId: 'worlds-greatest-stretch', sets: 2, repMin: 6, repMax: 8, per: 'side', rest: 30, loadType: 'bodyweight' },
      { exerciseId: 'glute-bridge', sets: 3, repMin: 12, repMax: 15, per: '', rest: 45, loadType: 'bodyweight' },
      { exerciseId: 'bird-dog', sets: 3, repMin: 8, repMax: 10, per: 'side', rest: 45, loadType: 'bodyweight' },
      { exerciseId: 'dead-bug', sets: 3, repMin: 8, repMax: 10, per: 'side', rest: 45, loadType: 'bodyweight' },
      { exerciseId: 'supine-windshield-wipers', sets: 2, repMin: 10, repMax: 12, per: '', rest: 30, loadType: 'bodyweight' },
      { exerciseId: 'supine-spinal-twist', sets: 2, repMin: 30, repMax: 45, timed: true, per: 'side', rest: 30, loadType: 'bodyweight' },
      { exerciseId: 'childs-pose', sets: 2, repMin: 45, repMax: 60, timed: true, per: '', rest: 30, loadType: 'bodyweight' },
    ],
  },
  {
    id: 'bodyweight-full',
    nameEn: 'Bodyweight Full Body',
    nameRu: 'Свой вес — всё тело',
    notesEn: 'No equipment · strength & core anywhere',
    notesRu: 'Без оборудования · сила и кор в любом месте',
    items: [
      { exerciseId: 'bodyweight-squat', sets: 3, repMin: 15, repMax: 20, per: '', rest: 60, loadType: 'bodyweight' },
      { exerciseId: 'push-up', sets: 3, repMin: 10, repMax: 15, per: '', rest: 60, loadType: 'bodyweight' },
      { exerciseId: 'bodyweight-reverse-lunge', sets: 3, repMin: 10, repMax: 12, per: 'leg', rest: 60, loadType: 'bodyweight' },
      { exerciseId: 'glute-bridge', sets: 3, repMin: 15, repMax: 20, per: '', rest: 45, loadType: 'bodyweight' },
      { exerciseId: 'superman', sets: 3, repMin: 12, repMax: 15, per: '', rest: 45, loadType: 'bodyweight' },
      { exerciseId: 'plank', sets: 3, repMin: 30, repMax: 45, timed: true, per: '', rest: 45, loadType: 'bodyweight' },
      { exerciseId: 'dead-bug', sets: 3, repMin: 10, repMax: 12, per: 'side', rest: 45, loadType: 'bodyweight' },
    ],
  },
  {
    id: 'dumbbell-full',
    nameEn: 'Dumbbell Full Body',
    nameRu: 'Гантели — всё тело',
    notesEn: 'Dumbbells only · balanced hypertrophy',
    notesRu: 'Только гантели · сбалансированная тренировка',
    items: [
      { exerciseId: 'db-goblet-squat', sets: 3, repMin: 10, repMax: 12, per: '', rest: 60, loadType: 'weight', weight: 12 },
      { exerciseId: 'db-bench-press', sets: 3, repMin: 8, repMax: 12, per: '', rest: 60, loadType: 'weight', weight: 12 },
      { exerciseId: 'single-arm-db-row', sets: 3, repMin: 10, repMax: 12, per: 'side', rest: 60, loadType: 'weight', weight: 12 },
      { exerciseId: 'dumbbell-romanian-deadlift', sets: 3, repMin: 10, repMax: 12, per: '', rest: 60, loadType: 'weight', weight: 12 },
      { exerciseId: 'dumbbell-shoulder-press', sets: 3, repMin: 8, repMax: 12, per: '', rest: 60, loadType: 'weight', weight: 8 },
      { exerciseId: 'bicep-curl', sets: 3, repMin: 12, repMax: 15, per: '', rest: 0, loadType: 'weight', weight: 8 },
      { exerciseId: 'overhead-tricep-extension', sets: 3, repMin: 12, repMax: 15, per: '', rest: 45, loadType: 'weight', weight: 10 },
    ],
  },
  {
    id: 'barbell-strength',
    nameEn: 'Barbell Strength',
    nameRu: 'Штанга — сила',
    notesEn: 'Compound barbell lifts · 4×6–8 strength focus',
    notesRu: 'Базовые упражнения со штангой · сила 4×6–8',
    items: [
      { exerciseId: 'squat', sets: 4, repMin: 6, repMax: 8, per: '', rest: 90, loadType: 'weight', weight: 40 },
      { exerciseId: 'bench-press', sets: 4, repMin: 6, repMax: 8, per: '', rest: 90, loadType: 'weight', weight: 40 },
      { exerciseId: 'barbell-row', sets: 4, repMin: 6, repMax: 8, per: '', rest: 90, loadType: 'weight', weight: 35 },
      { exerciseId: 'romanian-deadlift', sets: 3, repMin: 8, repMax: 10, per: '', rest: 90, loadType: 'weight', weight: 40 },
      { exerciseId: 'ohp', sets: 3, repMin: 6, repMax: 8, per: '', rest: 90, loadType: 'weight', weight: 25 },
    ],
  },
  {
    id: 'kettlebell-conditioning',
    nameEn: 'Kettlebell Conditioning',
    nameRu: 'Гиря — сила и кардио',
    notesEn: 'Kettlebell power, hinge & core stability',
    notesRu: 'Взрывная сила, наклон и стабильность кора с гирей',
    items: [
      { exerciseId: 'kettlebell-swing', sets: 4, repMin: 15, repMax: 20, per: '', rest: 60, loadType: 'weight', weight: 16 },
      { exerciseId: 'goblet-squat', sets: 3, repMin: 10, repMax: 12, per: '', rest: 60, loadType: 'weight', weight: 16 },
      { exerciseId: 'double-kettlebell-clean-and-press', sets: 3, repMin: 8, repMax: 10, per: '', rest: 60, loadType: 'weight', weight: 12 },
      { exerciseId: 'double-kettlebell-row', sets: 3, repMin: 10, repMax: 12, per: '', rest: 60, loadType: 'weight', weight: 12 },
      { exerciseId: 'kettlebell-deadlift', sets: 3, repMin: 10, repMax: 12, per: '', rest: 60, loadType: 'weight', weight: 16 },
      { exerciseId: 'side-plank', sets: 2, repMin: 30, repMax: 45, timed: true, per: 'side', rest: 45, loadType: 'bodyweight' },
    ],
  },
]

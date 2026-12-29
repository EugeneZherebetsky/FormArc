import type { ExerciseId, WorkoutId } from '../lib/types'

export interface Slot {
  /** Position label from the program table: "1", "6a", "6b"… */
  label: string
  exerciseId: ExerciseId
  target: string
  /** Max sets as prescribed (Build phase). "2–3" is stored as minSets 2, maxSets 3. */
  minSets: number
  maxSets: number
  repMin: number
  repMax: number
  /** When true, repMin/repMax represent hold duration in seconds instead of reps. */
  timed?: boolean
  /** "/ side", "/ leg" or "" */
  per: '' | 'side' | 'leg'
  /** Rest after this exercise, in seconds. 0 = go straight into the next one (superset). */
  rest: number
  /** Swap-in exercise ids allowed for this slot. */
  swaps?: ExerciseId[]
}

export interface Workout {
  id: WorkoutId
  name: string
  slots: Slot[]
}

export const WORKOUTS: Record<WorkoutId, Workout> = {
  A: {
    id: 'A',
    name: 'Workout A',
    slots: [
      { label: '1', exerciseId: 'banded-squat', target: 'Legs', minSets: 3, maxSets: 3, repMin: 12, repMax: 15, per: '', rest: 60 },
      { label: '2', exerciseId: 1, target: 'Chest', minSets: 3, maxSets: 3, repMin: 12, repMax: 15, per: '', rest: 60, swaps: [2] },
      { label: '3', exerciseId: 4, target: 'Back', minSets: 3, maxSets: 3, repMin: 12, repMax: 15, per: '', rest: 60 },
      { label: '4', exerciseId: 'banded-romanian-deadlift', target: 'Hamstrings, glutes', minSets: 3, maxSets: 3, repMin: 12, repMax: 15, per: '', rest: 60 },
      { label: '5', exerciseId: 'banded-overhead-press', target: 'Shoulders', minSets: 3, maxSets: 3, repMin: 10, repMax: 12, per: '', rest: 60 },
      { label: '6a', exerciseId: 10, target: 'Biceps', minSets: 2, maxSets: 3, repMin: 12, repMax: 15, per: '', rest: 0, swaps: [12] },
      { label: '6b', exerciseId: 13, target: 'Triceps', minSets: 2, maxSets: 3, repMin: 12, repMax: 15, per: '', rest: 45, swaps: [15] },
      { label: '7', exerciseId: 'banded-pallof-press', target: 'Core', minSets: 3, maxSets: 3, repMin: 10, repMax: 10, per: 'side', rest: 30 },
      { label: '8', exerciseId: 24, target: 'Core', minSets: 2, maxSets: 2, repMin: 8, repMax: 8, per: 'side', rest: 30 },
    ],
  },
  B: {
    id: 'B',
    name: 'Workout B',
    slots: [
      { label: '1', exerciseId: 17, target: 'Legs', minSets: 3, maxSets: 3, repMin: 10, repMax: 12, per: 'leg', rest: 60, swaps: ['banded-squat'] },
      { label: '2', exerciseId: 'banded-push-up', target: 'Chest', minSets: 3, maxSets: 3, repMin: 8, repMax: 15, per: '', rest: 60 },
      { label: '3', exerciseId: 6, target: 'Back', minSets: 3, maxSets: 3, repMin: 10, repMax: 12, per: 'side', rest: 60 },
      { label: '4', exerciseId: 'banded-glute-bridge', target: 'Glutes', minSets: 3, maxSets: 3, repMin: 15, repMax: 20, per: '', rest: 45 },
      { label: '5a', exerciseId: 8, target: 'Shoulders', minSets: 3, maxSets: 3, repMin: 12, repMax: 15, per: '', rest: 0 },
      { label: '5b', exerciseId: 9, target: 'Rear shoulders', minSets: 3, maxSets: 3, repMin: 15, repMax: 15, per: '', rest: 45, swaps: ['band-pull-apart'] },
      { label: '6a', exerciseId: 11, target: 'Biceps, forearms', minSets: 2, maxSets: 3, repMin: 12, repMax: 15, per: '', rest: 0 },
      { label: '6b', exerciseId: 14, target: 'Triceps', minSets: 2, maxSets: 3, repMin: 12, repMax: 15, per: '', rest: 45 },
      { label: '7', exerciseId: 23, target: 'Core', minSets: 3, maxSets: 3, repMin: 10, repMax: 10, per: 'side', rest: 30 },
      { label: '8', exerciseId: 21, target: 'Calves', minSets: 2, maxSets: 2, repMin: 15, repMax: 20, per: '', rest: 30 },
    ],
  },
}

export function slotKey(workout: WorkoutId, slot: Slot): string {
  return `${workout}-${slot.label}`
}

export function repsLabel(slot: Pick<Slot, 'repMin' | 'repMax' | 'per' | 'timed'>): string {
  const r = slot.repMin === slot.repMax ? `${slot.repMin}` : `${slot.repMin}–${slot.repMax}`
  const base = slot.timed ? `${r} s` : r
  return slot.per ? `${base} / ${slot.per}` : base
}

/** Groups consecutive superset slots (6a + 6b) into blocks. */
export function toBlocks(slots: Slot[]): Slot[][] {
  const blocks: Slot[][] = []
  for (const s of slots) {
    const last = blocks[blocks.length - 1]
    const prev = last?.[last.length - 1]
    if (prev && prev.rest === 0) last.push(s)
    else blocks.push([s])
  }
  return blocks
}

/* ---------- Week, warm-up, cool-down ---------- */

export const WEEK_PLAN: { day: string; label: string; kind: 'train' | 'walk' | 'active' | 'rest' }[] = [
  { day: 'Mon', label: 'A', kind: 'train' },
  { day: 'Tue', label: 'Walk', kind: 'walk' },
  { day: 'Wed', label: 'B', kind: 'train' },
  { day: 'Thu', label: 'Rest', kind: 'rest' },
  { day: 'Fri', label: 'A', kind: 'train' },
  { day: 'Sat', label: 'Active', kind: 'active' },
  { day: 'Sun', label: 'Rest', kind: 'rest' },
]

export interface RoutineItem {
  /** Names a standard move in saved lists, so it must never change. */
  id?: string
  name: string
  amount: string
  /** Seconds for a hold/timer, if timed. */
  seconds?: number
  /** Timed per side → run the timer twice. */
  sides?: boolean
  exerciseId?: ExerciseId
}

export const WARM_UP: RoutineItem[] = [
  { id: 'march', name: 'March in place or skip', amount: '60 s', seconds: 60 },
  { id: 'arm-circles', name: 'Arm circles, forward and back', amount: '10 each' },
  { id: 'pull-aparts', name: 'Band Pull-Aparts, light band', amount: '15', exerciseId: 'band-pull-apart' },
  { id: 'squats', name: 'Bodyweight squats', amount: '10', exerciseId: 'bodyweight-squat' },
  { id: 'hip-hinges', name: 'Hip hinges, hands on hips', amount: '10' },
  { id: 'lateral-walk', name: 'Lateral Band Walk', amount: '10 steps each way', exerciseId: 'banded-lateral-walk' },
  { id: 'first-exercise', name: 'First exercise of the day, very light band', amount: '1 × 10' },
]

export const COOL_DOWN: RoutineItem[] = [
  { id: 'chest-stretch', name: 'Doorway chest stretch', amount: '30–45 s', seconds: 40, exerciseId: 'doorway-chest-stretch' },
  { id: 'hip-flexor-stretch', name: 'Kneeling hip-flexor stretch', amount: '30 s / side', seconds: 30, sides: true, exerciseId: 'kneeling-hip-flexor-stretch' },
  { id: 'hamstring-stretch', name: 'Lying hamstring stretch, band around foot', amount: '30 s / side', seconds: 30, sides: true, exerciseId: 'banded-hamstring-stretch' },
  { id: 'triceps-stretch', name: 'Overhead triceps stretch', amount: '30 s / side', seconds: 30, sides: true, exerciseId: 'overhead-triceps-stretch' },
  { id: 'childs-pose', name: 'Child’s pose, arms reaching forward', amount: '45 s', seconds: 45, exerciseId: 'childs-pose' },
  { id: 'breathing', name: 'Slow nasal breathing', amount: '5 breaths', seconds: 40 },
]

/* ---------- 8-week progression ---------- */

export type PhaseId = 'learn' | 'build' | 'push' | 'recover'

export interface Phase {
  id: PhaseId
  name: string
  weeks: string
  what: string
  cue: string
}

export const PHASES: Record<PhaseId, Phase> = {
  learn: {
    id: 'learn',
    name: 'Learn',
    weeks: '1–2',
    what: '2 sets per exercise. Use a band that leaves 3–4 reps in reserve. Focus on form and a 3-second return.',
    cue: '2 sets · 3–4 reps in reserve · 3 s return',
  },
  build: {
    id: 'build',
    name: 'Build',
    weeks: '3–6',
    what: '3 sets. End each set with 1–2 reps in reserve. Once you hit the top of the rep range on every set, make it harder.',
    cue: '3 sets · 1–2 reps in reserve',
  },
  push: {
    id: 'push',
    name: 'Push',
    weeks: '7',
    what: 'Same sets. Add a 2-second pause at the hardest point, or slow the return to 4 seconds.',
    cue: 'Add a 2 s pause at the hardest point, or a 4 s return',
  },
  recover: {
    id: 'recover',
    name: 'Recover',
    weeks: '8',
    what: '2 sets with a lighter band. Then restart at week 3 with heavier bands.',
    cue: '2 sets · lighter band',
  },
}

export const HARDER_STEPS: { title: string; text: string }[] = [
  { title: 'Shorten', text: 'Stand wider on the band or grip it closer to the anchor' },
  { title: 'Slow down', text: 'Use a 3–4 s return or a pause at the end of the movement' },
  { title: 'Stronger band', text: 'Double the band or move up one band strength' },
  { title: 'Add a set', text: 'Only once the first three are maxed out' },
]

export const SAFETY: { title: string; text: string }[] = [
  { title: 'Check the band', text: 'Inspect it for small tears, nicks or dry spots before every session, and replace it at the first sign of wear.' },
  { title: 'Anchor safely', text: 'Fit the door anchor on the hinge side of a door that closes away from you, and lock it so nobody opens it mid-set.' },
  { title: 'Secure your feet', text: 'Wear shoes and center the band under the middle of your foot so it can’t slip out and snap up.' },
  { title: 'Keep wrists neutral', text: 'Keep your wrists straight and firm in presses and curls, so the tension stays on the muscle, not the joint.' },
  { title: 'Control the return', text: 'Take 2–3 seconds to return to the start of every rep. This half builds strength too.' },
  { title: 'Breathe', text: 'Breathe out as you work against the band and in as you return. Don’t hold your breath.' },
]

export const SWAP_TABLE: { situation: string; swap: string; forThis: string }[] = [
  { situation: 'New chest stimulus (every 4 weeks)', swap: '#1 Standing Chest Press', forThis: '#2 Banded Chest Flyes' },
  { situation: 'New arm stimulus (every 4 weeks)', swap: '#10 Biceps Curl · #13 OH Extension', forThis: '#12 Concentration Curl · #15 Cross-Body Pressdown' },
  { situation: 'No door anchor', swap: '#9 Face Pull', forThis: '#5 Rear Delt Pull-Aparts' },
  { situation: 'No door anchor', swap: '#22 Pallof Press · #24 Dead Bug', forThis: 'Band around a post or table leg; Dead Bug without the band' },
  { situation: 'Push-ups too hard', swap: '#3 Banded Push-Ups', forThis: 'Knee or incline push-ups, then add the band' },
  { situation: 'Knee discomfort in split squats', swap: '#17 Split Squat', forThis: 'Shorter stance, or #16 Band Squat' },
]

export const EQUIPMENT = [
  'One long loop band (about 2 m) or a tube band with handles',
  'Door anchor (optional): only for Face Pull, Pallof Press and Dead Bug, and each has a no-anchor option',
  'Mini loop band (optional): for the Lateral Band Walk',
  'A mat or towel, and shoes with grip',
]

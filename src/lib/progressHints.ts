// Kept apart from progression.ts, which the Worker uses too: starting a session needs the exercise library.
import { canonicalExerciseId } from '../data/exerciseIds'
import { sessionProgression } from './progression'
import type { Load } from './progression'
import { createCustomSession } from './session'
import type { CustomPlan, ExerciseId, Session, Settings } from './types'

export interface ProgressHint {
  exerciseId: ExerciseId
  planName: string
  /** Loads of each set. */
  from: Load[]
  to: Load[] | null
}

/** Exercises the next workout of a plan will suggest to make harder. */
export function progressHints(sessions: Session[], customPlans: CustomPlan[], settings: Settings): ProgressHint[] {
  const out: ProgressHint[] = []
  for (const plan of customPlans) {
    const start = createCustomSession(plan, sessions, settings, 0, 0)
    plan.items.forEach((item, i) => {
      const id = canonicalExerciseId(item.exerciseId)
      const p = sessionProgression(start, sessions, i)
      if (!p || p.accepted || out.some((h) => h.exerciseId === id)) return
      out.push({ exerciseId: id, planName: plan.name, from: p.from, to: p.to })
    })
  }
  return out
}

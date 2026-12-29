import { useCallback, useState } from 'react'
import { estimateSessionCalories, getAnyExercise, useCatalog } from '../data/catalog'
import { toBlocks } from '../data/program'
import { routineFor, safetyRules, sessionGear } from '../data/routines'
import { ExerciseSheet } from '../components/ExerciseSheet'
import { Icon } from '../components/Icon'
import { NumberInput } from '../components/NumberInput'
import { RoutineSheet } from '../components/RoutineSheet'
import { BandPicker, Stepper, Switch } from '../components/ui'
import {
  anchorNoteL,
  bandLabelL,
  fmtDurationL,
  formatLoadL,
  formatLoadsL,
  localizePhase,
  localizeTarget,
  pluralExercises,
  repsLabelL,
  unitLabel,
  useI18n,
} from '../lib/i18n'
import { hitTopOfRange, isRecoverWeek, lastLogFor, weekInfo } from '../lib/progress'
import { nextLoads, sessionProgression, takeLastLoad, takeSuggestedLoad } from '../lib/progression'
import type { Progression } from '../lib/progression'
import { changeRoutine, elapsedMs, nextOpenStep, restAfter, setCustomRest, toSession } from '../lib/session'
import type { ActiveSession, Stage } from '../lib/session'
import { useStore } from '../lib/store'
import type { RoutineId } from '../lib/tracking'
import { fmtClock, sounds, useNow, useWakeLock } from '../lib/timer'
import { convertWeight } from '../lib/types'
import type { BandLevel, ExerciseId, Language, LoadType, Session, Settings, WeightUnit } from '../lib/types'
import { RestScreen } from './RestScreen'
import { Routine } from './Routine'
import { SessionOverview } from './SessionOverview'

export function SessionView({ onMinimize }: { onMinimize: () => void }) {
  const { active, setActive, settings, sessions, saveSession, updateSettings } = useStore()
  const { lang, ru, t } = useI18n()
  useCatalog()
  const [overview, setOverview] = useState(false)
  const [editing, setEditing] = useState<RoutineId | null>(null)
  const [detail, setDetail] = useState<ExerciseId | null>(null)
  const now = useNow(250, !!active && active.pausedAt === null && active.stage !== 'finish')
  useWakeLock(settings.keepAwake && !!active)

  const stageTitles: Record<Stage, string> = {
    safety: t('Before you start', 'Перед стартом'),
    warmup: t('Warm-up', 'Разминка'),
    main: '',
    cooldown: t('Cool-down', 'Заминка'),
    finish: t('Done', 'Готово'),
  }

  const update = useCallback(
    (fn: (s: ActiveSession) => void) =>
      setActive((prev) => {
        if (!prev) return prev
        const next = structuredClone(prev)
        fn(next)
        return next
      }),
    [setActive],
  )

  const skipRest = useCallback(() => update((s) => void (s.rest = null)), [update])

  if (!active) return null
  const s = active
  const paused = s.pausedAt !== null
  const totalSets = s.queue.length
  const doneSetsCount = s.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0)
  const progress =
    s.stage === 'finish' ? 1 : s.stage === 'cooldown' ? 0.95 : s.stage === 'main' ? 0.08 + 0.85 * (doneSetsCount / Math.max(1, totalSets)) : s.stage === 'warmup' ? 0.04 : 0
  const info = weekInfo(settings.programStart, new Date(s.startedAt))
  const phase = localizePhase(info.phase, lang)
  const sessionTitle = s.planName ?? t(`Workout ${s.workout}`, `Тренировка ${s.workout}`)

  const gear = sessionGear(s.exercises)
  const warmupItems = routineFor('warmup', s.warmupMoves, ru, gear)

  const togglePause = () =>
    update((x) => {
      const tNow = Date.now()
      if (x.pausedAt === null) {
        x.pausedAt = tNow
        if (x.rest && x.rest.pausedRemaining === null) x.rest.pausedRemaining = Math.max(0, x.rest.endsAt - tNow)
      } else {
        x.pausedMs += tNow - x.pausedAt
        x.pausedAt = null
        if (x.rest && x.rest.pausedRemaining !== null) {
          x.rest.endsAt = tNow + x.rest.pausedRemaining
          x.rest.pausedRemaining = null
        }
      }
    })

  const goStage = (stage: Stage) =>
    update((x) => {
      if (stage === 'finish' && x.pausedAt === null) x.pausedAt = Date.now()
      x.stage = stage
      x.rest = null
      if (stage === 'main') {
        const n = nextOpenStep(x, 0)
        x.cursor = n === -1 ? 0 : n
      }
    })

  const finishAndSave = () => {
    const tNow = Date.now()
    saveSession(toSession(s, tNow))
    setActive(null)
  }

  const discard = () => {
    if (window.confirm(t('Discard this workout? Nothing will be saved.', 'Отменить эту тренировку? Данные не сохранятся.'))) setActive(null)
  }

  /* ---------- Main stage helpers ---------- */
  const step = s.queue[s.cursor]
  const completeSet = () =>
    update((x) => {
      const st = x.queue[x.cursor]
      const log = x.exercises[st.ex]
      const set = log.sets[st.set]
      set.done = true
      for (let j = st.set + 1; j < log.sets.length; j++) {
        if (!log.sets[j].done) {
          log.sets[j].loadType = set.loadType
          log.sets[j].band = set.band
          log.sets[j].weight = set.weight
          log.sets[j].weightUnit = set.weightUnit
        }
      }
      const next = nextOpenStep(x, x.cursor + 1)
      if (next === -1) {
        x.stage = 'cooldown'
        x.rest = null
        if (settings.sound) sounds.finish()
        return
      }
      const restSec = restAfter(x.slots[st.ex].rest, settings.restOffset, x.customRest)
      x.cursor = next
      x.rest = restSec ? { endsAt: Date.now() + restSec * 1000, total: restSec, pausedRemaining: null } : null
      if (settings.sound && !restSec) sounds.tick()
    })

  const skipSet = () =>
    update((x) => {
      const next = nextOpenStep(x, x.cursor + 1)
      if (next === -1 || next === x.cursor) x.stage = 'cooldown'
      else x.cursor = next
    })

  const setField = (patch: {
    reps?: number
    loadType?: LoadType | undefined
    band?: BandLevel
    weight?: number | undefined
    weightUnit?: WeightUnit
  }) =>
    update((x) => {
      const st = x.queue[x.cursor]
      Object.assign(x.exercises[st.ex].sets[st.set], patch)
    })

  const chooseLoad = (p: Progression, heavier: boolean) =>
    update((x) => {
      const { ex } = x.queue[x.cursor]
      if (heavier && p.to) takeSuggestedLoad(x.exercises[ex], p.to, x.slots[ex].repMin)
      else takeLastLoad(x.exercises[ex], p.from)
    })

  const jumpTo = (exIndex: number) => {
    update((x) => {
      const firstOpen = x.queue.findIndex((q) => q.ex === exIndex && !x.exercises[q.ex].sets[q.set].done)
      const first = firstOpen === -1 ? x.queue.findIndex((q) => q.ex === exIndex) : firstOpen
      if (firstOpen === -1) {
        const log = x.exercises[exIndex]
        log.sets.push({ ...log.sets[log.sets.length - 1], done: false })
        const lastIdx = x.queue.reduce((acc, q, i) => (q.ex === exIndex ? i : acc), -1)
        x.queue.splice(lastIdx + 1, 0, { ex: exIndex, set: log.sets.length - 1 })
        x.cursor = lastIdx + 1
      } else x.cursor = first
      x.stage = 'main'
      x.rest = null
    })
    setOverview(false)
  }

  const addSet = (exIndex: number) =>
    update((x) => {
      const log = x.exercises[exIndex]
      log.sets.push({ ...log.sets[log.sets.length - 1], done: false })
      const lastIdx = x.queue.reduce((acc, q, i) => (q.ex === exIndex ? i : acc), -1)
      x.queue.splice(lastIdx + 1, 0, { ex: exIndex, set: log.sets.length - 1 })
      if (x.cursor > lastIdx) x.cursor++
    })

  const toggleSet = (exIndex: number, setIndex: number) =>
    update((x) => {
      const set = x.exercises[exIndex].sets[setIndex]
      set.done = !set.done
    })

  const elapsed = elapsedMs(s, now) / 1000

  return (
    <div className="session" id="session">
      <header className="session-top">
        <button
          type="button"
          className="btn btn-quiet btn-icon"
          onClick={onMinimize}
          aria-label={t('Minimize workout', 'Свернуть тренировку')}
          id="session-minimize"
          title={t('Back to app (workout keeps running)', 'Назад в приложение (таймер продолжает идти)')}
        >
          <Icon name="left" />
        </button>
        <div className="session-clock">
          <span className="eyebrow">
            {sessionTitle}
            {stageTitles[s.stage] ? ` · ${stageTitles[s.stage]}` : ''}
          </span>
          <b className="num" id="session-elapsed">
            {fmtClock(elapsed)}
          </b>
        </div>
        {s.stage !== 'finish' && (
          <button type="button" className="btn btn-quiet btn-icon" onClick={togglePause} aria-label={paused ? t('Resume', 'Продолжить') : t('Pause', 'Пауза')} id="session-pause">
            <Icon name={paused ? 'play' : 'pause'} />
          </button>
        )}
        <button type="button" className="btn btn-quiet btn-icon" onClick={() => setOverview(true)} aria-label={t('Workout overview', 'План тренировки')} id="session-overview-btn">
          <Icon name="list" />
        </button>
      </header>
      <div className="session-progress">
        <i style={{ width: `${progress * 100}%` }} />
      </div>

      {paused && s.stage !== 'finish' && (
        <div className="callout callout-warn" style={{ borderRadius: 0, border: 0, justifyContent: 'center' }}>
          <Icon name="pause" />
          <span>
            {t('Paused.', 'Пауза.')}{' '}
            <button type="button" className="btn btn-quiet" style={{ minHeight: 0, padding: '0 6px', textDecoration: 'underline' }} onClick={togglePause}>
              {t('Resume', 'Продолжить')}
            </button>
          </span>
        </div>
      )}

      <div className="session-body">
        <div className="session-inner">
          {s.stage === 'safety' && (
            <>
              <div className="set-title">
                <span className="eyebrow">{t('Quick safety check', 'Быстрая проверка')}</span>
                <h1>{t('Ready your setup', 'Проверьте снаряжение')}</h1>
              </div>
              <div className="card list">
                {safetyRules(gear, ru).map((rule) => (
                  <div className="list-item" key={rule.title} style={{ alignItems: 'flex-start' }}>
                    <Icon name="shield" style={{ color: 'var(--band)', flex: 'none', marginTop: 2 }} />
                    <div>
                      <div style={{ fontWeight: 700 }}>{rule.title}</div>
                      <div className="small muted">{rule.text}</div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="callout callout-warn">
                <Icon name="alert" />
                <span>
                  {t(
                    'A burning feeling in the muscle is normal. Sharp or joint pain is not: stop that exercise and use a swap-in.',
                    'Жжение в мышцах — нормально. Острая боль или боль в суставах — нет: остановитесь и выберите замену.',
                  )}
                </span>
              </div>
              <label className="row between card card-pad" htmlFor="safety-toggle">
                <span className="small">{t('Show this check before every workout', 'Показывать эту проверку перед каждой тренировкой')}</span>
                <Switch
                  id="safety-toggle"
                  checked={settings.showSafetyCheck}
                  onChange={(v) => updateSettings({ showSafetyCheck: v })}
                  label={t('Show safety check', 'Показывать проверку безопасности')}
                />
              </label>
            </>
          )}

          {s.stage === 'warmup' && (
            <>
              <div className="set-title">
                <span className="eyebrow">{s.warmupMoves ? pluralExercises(warmupItems.length, lang) : t('5 minutes', '5 минут')}</span>
                <div className="row between">
                  <h1>{t('Warm-up', 'Разминка')}</h1>
                  <button type="button" className="btn btn-ghost" onClick={() => setEditing('warmup')} id="warmup-edit">
                    <Icon name="edit" /> {t('Edit', 'Изменить')}
                  </button>
                </div>
                <p className="muted small">{t('Tick off each move. Timed moves have a built-in timer.', 'Отмечайте упражнения. Для движений на время есть встроенный таймер.')}</p>
              </div>
              <Routine
                items={warmupItems}
                checked={s.warmup}
                idPrefix="warmup"
                onToggle={(i, v) => update((x) => void (x.warmup[i] = v))}
                onOpenExercise={setDetail}
              />
              {s.exercises[0] && warmupItems.some((x) => x.id === 'first-exercise') && (
                <p className="small muted">
                  {s.warmupMoves
                    ? t('First exercise of the day: one light set of', 'Первое упражнение дня: один лёгкий подход —')
                    : t('Last move: one light set of', 'Последний шаг: один лёгкий подход —')}{' '}
                  <b>{getAnyExercise(s.exercises[0].exerciseId, lang).name}</b>.
                </p>
              )}
            </>
          )}

          {s.stage === 'main' && step && (
            <MainStep
              s={s}
              lang={lang}
              sessions={sessions}
              settings={settings}
              onOpen={setDetail}
              onField={setField}
              onChooseLoad={chooseLoad}
              phaseCue={info.phase.id === 'push' || info.phase.id === 'recover' ? phase.cue : null}
            />
          )}

          {s.stage === 'cooldown' && (
            <>
              <div className="set-title">
                <span className="eyebrow">{s.cooldownMoves ? pluralExercises(s.cooldown.length, lang) : t('5 minutes', '5 минут')}</span>
                <div className="row between">
                  <h1>{t('Cool-down', 'Заминка')}</h1>
                  <button type="button" className="btn btn-ghost" onClick={() => setEditing('cooldown')} id="cooldown-edit">
                    <Icon name="edit" /> {t('Edit', 'Изменить')}
                  </button>
                </div>
                <p className="muted small">
                  {t('Ease into each stretch until you feel mild tension. It should never feel painful.', 'Входите в растяжку плавно до лёгкого натяжения — боли быть не должно.')}
                </p>
              </div>
              <Routine
                items={routineFor('cooldown', s.cooldownMoves, ru, gear)}
                checked={s.cooldown}
                idPrefix="cooldown"
                onToggle={(i, v) => update((x) => void (x.cooldown[i] = v))}
                onOpenExercise={setDetail}
              />
            </>
          )}

          {s.stage === 'finish' && (
            <FinishSummary
              s={s}
              lang={lang}
              now={now}
              doneSetsCount={doneSetsCount}
              totalSets={totalSets}
              effort={s.effort}
              setEffort={(n) => update((x) => void (x.effort = n))}
              notes={s.notes ?? ''}
              setNotes={(v) => update((x) => void (x.notes = v))}
            />
          )}
        </div>
      </div>

      <footer className="session-foot">
        <div className="session-foot-inner">
          {s.stage === 'safety' && (
            <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => goStage('warmup')} id="safety-continue">
              {t('I’m ready', 'Я готов')} <Icon name="right" />
            </button>
          )}
          {s.stage === 'warmup' && (
            <>
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => goStage('main')} id="warmup-skip">
                {t('Skip', 'Пропустить')}
              </button>
              <button type="button" className="btn btn-primary btn-lg grow" onClick={() => goStage('main')} id="warmup-done">
                {t('Start workout', 'Начать тренировку')} <Icon name="right" />
              </button>
            </>
          )}
          {s.stage === 'main' && step && (
            <>
              <button type="button" className="btn btn-ghost btn-lg" onClick={skipSet} id="set-skip">
                {t('Skip', 'Пропустить')}
              </button>
              <button type="button" className="btn btn-primary btn-lg grow" onClick={completeSet} id="set-complete">
                <Icon name="check" strokeWidth={3} /> {t('Set done', 'Подход готов')}
              </button>
            </>
          )}
          {s.stage === 'cooldown' && (
            <>
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => goStage('main')} id="cooldown-back">
                {t('Back', 'Назад')}
              </button>
              <button type="button" className="btn btn-primary btn-lg grow" onClick={() => goStage('finish')} id="cooldown-done">
                {t('Finish workout', 'Завершить')} <Icon name="right" />
              </button>
            </>
          )}
          {s.stage === 'finish' && (
            <>
              <button type="button" className="btn btn-danger btn-lg" onClick={discard} id="finish-discard">
                {t('Discard', 'Отменить')}
              </button>
              <button type="button" className="btn btn-primary btn-lg grow" onClick={finishAndSave} id="finish-save">
                {t('Save workout', 'Сохранить тренировку')}
              </button>
            </>
          )}
        </div>
      </footer>

      {s.stage === 'main' && s.rest && (
        <RestScreen
          session={s}
          now={now}
          onSkip={skipRest}
          onTogglePause={() =>
            update((x) => {
              if (!x.rest) return
              if (x.rest.pausedRemaining === null) x.rest.pausedRemaining = Math.max(0, x.rest.endsAt - Date.now())
              else {
                x.rest.endsAt = Date.now() + x.rest.pausedRemaining
                x.rest.pausedRemaining = null
              }
            })
          }
          onAdjust={(d) =>
            update((x) => {
              if (!x.rest) return
              if (x.rest.pausedRemaining !== null) x.rest.pausedRemaining = Math.max(0, x.rest.pausedRemaining + d * 1000)
              else x.rest.endsAt = Math.max(Date.now(), x.rest.endsAt + d * 1000)
              x.rest.total = Math.max(1, x.rest.total + d)
            })
          }
          onCustom={(sec) => update((x) => setCustomRest(x, sec, Date.now()))}
          onUsePlan={() => update((x) => void delete x.customRest)}
        />
      )}

      {overview && (
        <SessionOverview
          session={s}
          onClose={() => setOverview(false)}
          onJump={jumpTo}
          onToggleSet={toggleSet}
          onAddSet={addSet}
          onEnd={() => {
            goStage('cooldown')
            setOverview(false)
          }}
        />
      )}
      {editing && (
        <RoutineSheet
          id={editing}
          moves={editing === 'warmup' ? s.warmupMoves : s.cooldownMoves}
          gear={gear}
          onClose={() => setEditing(null)}
          onSaved={(moves) => update((x) => changeRoutine(x, editing, moves))}
        />
      )}
      {detail !== null && <ExerciseSheet id={detail} onClose={() => setDetail(null)} />}
    </div>
  )
}

function MainStep({
  s,
  lang,
  sessions,
  settings,
  onOpen,
  onField,
  onChooseLoad,
  phaseCue,
}: {
  s: ActiveSession
  lang: Language
  sessions: Session[]
  settings: Settings
  onOpen: (id: ExerciseId) => void
  onField: (p: {
    reps?: number
    loadType?: LoadType | undefined
    band?: BandLevel
    weight?: number | undefined
    weightUnit?: WeightUnit
  }) => void
  onChooseLoad: (p: Progression, heavier: boolean) => void
  phaseCue: string | null
}) {
  const t = (en: string, ru: string) => (lang === 'ru' ? ru : en)
  const st = s.queue[s.cursor]
  const slot = s.slots[st.ex]
  const log = s.exercises[st.ex]
  const set = log.sets[st.set]
  const ex = getAnyExercise(log.exerciseId, lang)
  const block = toBlocks(s.slots).find((b) => b.some((x) => x.label === slot.label)) ?? [slot]
  const last = lastLogFor(sessions, ex.id)
  const progression = sessionProgression(s, sessions, st.ex)
  const note = anchorNoteL(ex.id, settings, lang)
  const restSec = restAfter(slot.rest, settings.restOffset, s.customRest)
  const isTimed = !!slot.timed
  const unit = slot.per
    ? lang === 'ru'
      ? `${isTimed ? 'сек.' : 'повт.'} / ${slot.per === 'side' ? 'сторону' : 'ногу'}`
      : `${isTimed ? 'sec' : 'reps'} / ${slot.per}`
    : isTimed
      ? t('sec', 'сек.')
      : t('reps', 'повт.')
  const loadMode: LoadType = set.loadType ?? (typeof set.weight === 'number' && set.weight > 0 ? 'weight' : 'band')
  const weightUnit = set.weightUnit ?? settings.weightUnit
  const weightStep = weightUnit === 'kg' ? 2.5 : 5
  const [typeOpenFor, setTypeOpenFor] = useState<number | null>(null)
  const typeOpen = typeOpenFor === st.ex
  const chooseType = (patch: Parameters<typeof onField>[0]) => {
    onField(patch)
    setTypeOpenFor(null)
  }

  return (
    <div className="set-step">
      <div className="set-hero">
        <button type="button" className="set-thumb" onClick={() => onOpen(ex.id)} id="set-figure" aria-label={t(`How to: ${ex.name}`, `Техника: ${ex.name}`)}>
          {ex.motionUrl && /\.(mp4|webm)(\?|#|$)/i.test(ex.motionUrl) ? (
            <video src={ex.motionUrl} poster={ex.images[0]} autoPlay loop muted playsInline />
          ) : ex.motionUrl ? (
            <img src={ex.motionUrl} alt="" />
          ) : (
            ex.images.slice(0, 2).map((src) => <img key={src} src={src} alt="" />)
          )}
        </button>
        <div className="set-title grow">
          <div className="row between">
            <span className="eyebrow">
              {slot.label} · {localizeTarget(slot.target, lang)}
            </span>
            <div className="set-dots" aria-label={t(`Set ${st.set + 1} of ${log.sets.length}`, `Подход ${st.set + 1} из ${log.sets.length}`)}>
              {log.sets.map((x, j) => (
                <i key={j} data-state={j === st.set ? 'current' : x.done ? 'done' : 'todo'} />
              ))}
            </div>
          </div>
          <h1>{ex.name}</h1>
          <p className="small set-target">
            <span>{t(`Set ${st.set + 1} of ${log.sets.length}`, `Подход ${st.set + 1} из ${log.sets.length}`)}</span>
            <span>
              {t('target', 'цель')} <b className="num">{repsLabelL(slot, lang)}</b>
            </span>
            <span>{restSec ? `${t('rest', 'отдых')} ${restSec} ${t('s', 'с')}` : t('no rest', 'без паузы')}</span>
          </p>
        </div>
      </div>
      {(block.length > 1 || ex.isCore) && (
        <p className="muted small set-setup">
          {block.length > 1 && (
            <span className="tag tag-accent">
              {t('Superset', 'Суперсет')} {block.map((b) => b.label).join(' + ')}
            </span>
          )}
          {/* For library exercises, this is only the equipment, which the picture already shows. */}
          {ex.isCore && ex.setup}
        </p>
      )}

      {progression && (
        <ProgressionCard progression={progression} set={st.set} slot={slot} lang={lang} onChoose={onChooseLoad} />
      )}
      {phaseCue && (
        <p className="small set-cue">
          <Icon name="info" />
          <span>{phaseCue}</span>
        </p>
      )}
      {note && (
        <div className="callout callout-info">
          <Icon name="anchor" />
          <span>{note}</span>
        </div>
      )}

      <div className="stack">
        <div className="row between">
          <span className="label">{isTimed ? t('Hold time', 'Время удержания') : t('Reps done', 'Выполнено повторов')}</span>
          {last && (
            <span className="tiny muted">
              {t('Last:', 'Прошлый раз:')}{' '}
              {last.log.sets
                .filter((x) => x.done)
                .map((x) => (isTimed ? `${x.reps}${t('s', 'с')}` : String(x.reps)))
                .join(', ')}{' '}
              · {formatLoadL(last.log.sets[0], lang)}
            </span>
          )}
        </div>
        <Stepper
          value={set.reps}
          onChange={(v) => onField({ reps: v })}
          unit={unit}
          max={isTimed ? 600 : 99}
          step={isTimed ? 5 : 1}
        />
      </div>

      <div className="stack">
        <div className="row between">
          <span className="label">
            {loadMode === 'bodyweight'
              ? t('Bodyweight', 'Свой вес')
              : loadMode === 'weight'
                ? t('Weight', 'Вес')
                : `${t('Band', 'Лента')}: ${bandLabelL(set.band, lang)}`}
            {loadMode === 'band' && ex.isCore && (
              <span className="tiny muted">
                {' '}
                · {t('suggested', 'реком.')} {ex.bandLabel}
              </span>
            )}
          </span>
          <button
            type="button"
            className="btn btn-quiet load-change"
            id="load-type-change"
            aria-expanded={typeOpen}
            onClick={() => setTypeOpenFor(typeOpen ? null : st.ex)}
          >
            {t('Change type', 'Сменить тип')}
          </button>
        </div>
        {typeOpen && (
            <div className="seg" role="group" aria-label={t('Load type', 'Тип нагрузки')}>
              <button
                type="button"
                id="load-mode-bodyweight"
                style={{ padding: '5px 10px', fontSize: '0.82rem' }}
                aria-pressed={loadMode === 'bodyweight'}
                onClick={() => chooseType({ loadType: 'bodyweight', weight: undefined })}
              >
                {t('Bodyweight', 'Свой вес')}
              </button>
              <button
                type="button"
                id="load-mode-band"
                style={{ padding: '5px 10px', fontSize: '0.82rem' }}
                aria-pressed={loadMode === 'band'}
                onClick={() => chooseType({ loadType: 'band', weight: undefined })}
              >
                {t('Band', 'Лента')}
              </button>
              <button
                type="button"
                id="load-mode-weight"
                style={{ padding: '5px 10px', fontSize: '0.82rem' }}
                aria-pressed={loadMode === 'weight'}
                onClick={() =>
                  chooseType({ loadType: 'weight', weight: set.weight && set.weight > 0 ? set.weight : 10, weightUnit })
                }
              >
                {t('Weight', 'Вес')}
              </button>
            </div>
        )}

        {loadMode === 'bodyweight' ? null : loadMode === 'weight' ? (
          <div className="stepper">
            <button
              type="button"
              id="weight-minus"
              aria-label={t('Less weight', 'Меньше вес')}
              onClick={() =>
                onField({ loadType: 'weight', weight: Math.max(0.5, Math.round(((set.weight ?? 10) - weightStep) * 10) / 10), weightUnit })
              }
            >
              <Icon name="minus" />
            </button>
            <div className="row" style={{ gap: 6 }}>
              <NumberInput
                key={`${st.ex}-${st.set}`}
                decimal
                id="weight-input"
                min={0.5}
                max={1000}
                className="input input-lg num"
                style={{ width: 92, textAlign: 'center', fontSize: '1.35rem', fontWeight: 800, padding: '6px 8px' }}
                aria-label={t('Weight value', 'Вес')}
                value={set.weight ?? 10}
                onChange={(weight) => onField({ loadType: 'weight', weight, weightUnit })}
              />
              <button
                type="button"
                className="btn btn-ghost"
                id="weight-unit-toggle"
                style={{ minHeight: 40, padding: '0 12px', fontSize: '0.85rem' }}
                onClick={() => {
                  const nextUnit: WeightUnit = weightUnit === 'kg' ? 'lb' : 'kg'
                  onField({ loadType: 'weight', weight: convertWeight(set.weight ?? 10, weightUnit, nextUnit), weightUnit: nextUnit })
                }}
              >
                {unitLabel(weightUnit, lang)}
              </button>
            </div>
            <button
              type="button"
              id="weight-plus"
              aria-label={t('More weight', 'Больше вес')}
              onClick={() =>
                onField({ loadType: 'weight', weight: Math.min(1000, Math.round(((set.weight ?? 10) + weightStep) * 10) / 10), weightUnit })
              }
            >
              <Icon name="plus" />
            </button>
          </div>
        ) : (
          <BandPicker value={set.band} onChange={(b) => onField({ loadType: 'band', band: b, weight: undefined })} />
        )}
      </div>

      {ex.tip && (
        <div className="callout">
          <Icon name="info" />
          <span>{ex.tip}</span>
        </div>
      )}
    </div>
  )
}

function ProgressionCard({
  progression,
  set,
  slot,
  lang,
  onChoose,
}: {
  progression: Progression
  set: number
  slot: ActiveSession['slots'][number]
  lang: Language
  onChoose: (p: Progression, heavier: boolean) => void
}) {
  const t = (en: string, ru: string) => (lang === 'ru' ? ru : en)
  const from = formatLoadL(progression.from[set], lang)
  const to = progression.to && formatLoadL(progression.to[set], lang)
  return (
    <div className="callout callout-band progression" id="progression-card">
      <div className="grow">
        <b>{progression.accepted ? t(`Level up: ${to}`, `Усложнение: ${to}`) : `${t('Level up', 'Пора усложнять')}${to ? `: ${to}` : ''}`}</b>
        <div className="small">
          {progression.accepted
            ? t(`Last time: ${from}`, `В прошлый раз: ${from}`)
            : to
              ? t(
                  `${slot.repMax} on every set with ${from}. Start from ${slot.repMin}.`,
                  `По ${slot.repMax} во всех подходах (${from}). Начните с ${slot.repMin}.`,
                )
              : t(
                  `${slot.repMax} on every set. Slow the return or pause at the hardest point.`,
                  `По ${slot.repMax} во всех подходах. Замедлите возврат или сделайте паузу в самой тяжёлой точке.`,
                )}
        </div>
      </div>
      {to && (
        <button
          type="button"
          className={progression.accepted ? 'btn btn-ghost' : 'btn btn-primary'}
          aria-label={progression.accepted ? t(`Back to ${from}`, `Вернуть: ${from}`) : t(`Use ${to}`, `Взять: ${to}`)}
          id={progression.accepted ? 'progression-undo' : 'progression-accept'}
          onClick={() => onChoose(progression, !progression.accepted)}
        >
          {progression.accepted ? t('Undo', 'Вернуть') : t('Use', 'Взять')}
        </button>
      )}
    </div>
  )
}

function FinishSummary({
  s,
  lang,
  now,
  doneSetsCount,
  totalSets,
  effort,
  setEffort,
  notes,
  setNotes,
}: {
  s: ActiveSession
  lang: Language
  now: number
  doneSetsCount: number
  totalSets: number
  effort?: number
  setEffort: (n: number) => void
  notes: string
  setNotes: (v: string) => void
}) {
  const t = (en: string, ru: string) => (lang === 'ru' ? ru : en)
  const reps = s.exercises.reduce(
    (a, e) => (e.timed ? a : a + e.sets.filter((x) => x.done).reduce((b, x) => b + x.reps, 0)),
    0,
  )
  const durSec = elapsedMs(s, now) / 1000
  const kcal = estimateSessionCalories(s.exercises, durSec)
  const levelUps = s.exercises
    .map((e, i) => ({ e, slot: s.slots[i] }))
    .filter(({ e, slot }) => !isRecoverWeek(s.week) && hitTopOfRange(e, slot.repMax))
  const title = s.planName ?? t(`Workout ${s.workout}`, `Тренировка ${s.workout}`)

  return (
    <>
      <div className="finish-hero">
        <div className="finish-badge">
          <Icon name="trophy" />
        </div>
        <h1>
          {title} — {t('complete', 'завершена')}
        </h1>
        <p className="muted" style={{ marginTop: 6 }}>
          {t(`Week ${s.week}`, `Неделя ${s.week}`)} ·{' '}
          {new Date(s.startedAt).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
          })}
        </p>
      </div>
      <div className="stats" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <div className="card stat">
          <b className="num">{fmtDurationL(durSec, lang)}</b>
          <span>{t('Time', 'Время')}</span>
        </div>
        <div className="card stat">
          <b className="num">
            {doneSetsCount}/{totalSets}
          </b>
          <span>{t('Sets', 'Подходы')}</span>
        </div>
        <div className="card stat">
          <b className="num">{reps}</b>
          <span>{t('Reps', 'Повторы')}</span>
        </div>
        <div className="card stat" id="finish-kcal">
          <b className="num">~{kcal}</b>
          <span>{t('kcal', 'ккал')}</span>
        </div>
      </div>
      {levelUps.length > 0 && (
        <div className="callout callout-band">
          <Icon name="up" />
          <span>
            <b>{t('Ready to progress:', 'Можно усложнять:')}</b>{' '}
            {levelUps
              .map(({ e }) => {
                const next = nextLoads(e.sets)
                return getAnyExercise(e.exerciseId, lang).name + (next ? ` → ${formatLoadsL(next, lang)}` : '')
              })
              .join(', ')}
            .{' '}
            {t('You hit the top of the range on every set. The next workout will suggest this step.', 'Вы достигли верха диапазона во всех подходах. Следующая тренировка предложит этот шаг.')}
          </span>
        </div>
      )}
      <div className="stack">
        <span className="label">{t('How hard was it? (1 easy · 10 max)', 'Насколько тяжело было? (1 легко · 10 максимум)')}</span>
        <div className="effort" role="group" aria-label={t('Effort', 'Нагрузка')}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button type="button" key={n} aria-pressed={effort === n} onClick={() => setEffort(n)} id={`effort-${n}`}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor="finish-notes">{t('Notes', 'Заметки')}</label>
        <textarea
          id="finish-notes"
          className="input"
          placeholder={t('How did it feel? Anything to change next time?', 'Как прошло? Что поменять в следующий раз?')}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>
    </>
  )
}

import { useMemo, useState } from 'react'
import { exerciseThumb, getAnyExercise, useCatalog } from '../data/catalog'
import { WORKOUTS, type PhaseId } from '../data/program'
import { AuthSheet } from '../components/AuthSheet'
import { CustomPlanSheet } from '../components/CustomPlanSheet'
import { ExerciseSheet } from '../components/ExerciseSheet'
import { GoogleButton } from '../components/GoogleButton'
import { Icon } from '../components/Icon'
import { Menu } from '../components/Menu'
import { BodySection, ProgramSection } from '../components/ProgressSections'
import { ScheduleSheet } from '../components/ScheduleSheet'
import { addDaysISO, dateToISO, formatScheduleDate, scheduledLabel } from '../lib/schedule'
import {
  fmtDurationL,
  formatLoadsL,
  localizePhase,
  pluralExercises,
  pluralSets,
  offlineText,
  useI18n,
} from '../lib/i18n'
import {
  estimateCustomMinutes,
  phaseForPlanWeek,
  resolveExercise,
  setsFor,
  todayISO,
  weekInfo,
  weekStreak,
  withCarriedLoads,
} from '../lib/progress'
import { progressHints } from '../lib/progressHints'
import { elapsedMs } from '../lib/session'
import { useStore } from '../lib/store'
import { fmtClock, useNow } from '../lib/timer'
import type { CustomPlan, ExerciseId, ScheduledWorkout, Settings, WorkoutId } from '../lib/types'

/** Exercise pictures on the card of today's workout. */
const TODAY_PICTURES = 5

/** The exercises and sets a built-in workout starts with: saved swaps, no anchor and lighter weeks included. */
function builtInItems(workout: WorkoutId, settings: Settings, phase: PhaseId) {
  return WORKOUTS[workout].slots.map((slot) => ({
    exerciseId: resolveExercise(workout, slot, settings),
    sets: setsFor(slot, phase),
  }))
}

export function HomeView({
  onStart,
  onStartCustom,
  onResume,
  onToast,
  onReport,
}: {
  onStart: (w: WorkoutId) => void
  onStartCustom: (plan: CustomPlan) => void
  onResume: () => void
  onToast: (msg: string) => void
  onReport: (programId: string | null) => void
}) {
  const { user, authLoading, googleAuthEnabled, settings, sessions, customPlans, active, syncStatus, savePlan, deletePlan, updateSettings } =
    useStore()
  const { lang, t } = useI18n()
  useCatalog()
  const [detail, setDetail] = useState<ExerciseId | null>(null)
  const [editingPlan, setEditingPlan] = useState<CustomPlan | 'new' | null>(null)
  const [schedulingDate, setSchedulingDate] = useState<string | null>(null)
  const [authModal, setAuthModal] = useState<'login' | 'register' | null>(null)
  const [today] = useState(() => new Date())
  const [showUpcoming, setShowUpcoming] = useState(false)
  const now = useNow(1000, !!active && active.pausedAt === null)

  const info = weekInfo(settings.programStart, today)
  const phase = localizePhase(info.phase, lang)

  const streak = weekStreak(sessions, 3, today)
  const hints = useMemo(() => progressHints(sessions, customPlans, settings), [sessions, customPlans, settings])

  const todayStr = dateToISO(today)
  const completedDates = new Set(sessions.map((s) => dateToISO(new Date(s.startedAt))))
  const schedule = settings.schedule ?? {}

  const next7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)
    const iso = dateToISO(d)
    const dow = d.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', { weekday: 'short' })
    return { d, iso, dow, dayNum: d.getDate(), isToday: i === 0 }
  })

  const upcomingScheduled = Object.values(schedule)
    .filter((item) => item.date >= todayStr)
    .sort((a, b) => a.date.localeCompare(b.date))

  const plannedToday = schedule[todayStr]
  const doneToday = completedDates.has(todayStr)
  const nextScheduled = upcomingScheduled.find((item) => item.date > todayStr)
  const todayPlan = plannedToday?.kind === 'Custom' ? customPlans.find((p) => p.id === plannedToday.planId) : undefined
  // Exercises and sets of today's workout. Null when its plan was deleted.
  const todayItems =
    plannedToday && plannedToday.kind !== 'Custom'
      ? builtInItems(plannedToday.kind, settings, info.phase.id)
      : (todayPlan?.items ?? null)

  const saveScheduled = (item: ScheduledWorkout, previousDate?: string) => {
    const next = { ...schedule }
    if (previousDate && previousDate !== item.date) delete next[previousDate]
    next[item.date] = item
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    updateSettings({ schedule: next, ...(tz ? { timeZone: tz } : {}) })
    setSchedulingDate(null)
    onToast(t('Workout scheduled', 'Тренировка запланирована'))
  }

  const removeScheduled = (dateKey: string) => {
    const next = { ...schedule }
    delete next[dateKey]
    updateSettings({ schedule: next })
    setSchedulingDate(null)
    onToast(t('Removed from schedule', 'Удалено из расписания'))
  }

  const removePlan = (plan: CustomPlan) => {
    if (!window.confirm(t(`Delete custom plan "${plan.name}"?`, `Удалить план «${plan.name}»?`))) return
    deletePlan(plan.id)
    onToast(t('Plan deleted', 'План удалён'))
  }

  const startScheduled = (item: ScheduledWorkout) => {
    if (item.kind === 'Custom') {
      const plan = item.planId ? customPlans.find((p) => p.id === item.planId) : undefined
      if (!plan) {
        onToast(t('That custom plan was deleted. Edit the scheduled day to pick another.', 'Этот план удалён. Выберите другой в расписании.'))
        return
      }
      setSchedulingDate(null)
      onStartCustom(plan)
      return
    }
    setSchedulingDate(null)
    onStart(item.kind)
  }

  const plansSection = (
    <section className="section">
      <div className="section-head">
        <div className="row" style={{ gap: 8 }}>
          <h2>{t('My plans', 'Мои планы')}</h2>
          <span className="tag num" id="custom-plans-count">
            {customPlans.length} / 10
          </span>
        </div>
        <button
          type="button"
          className="btn btn-ghost"
          style={{ minHeight: 36, fontSize: '0.86rem', padding: '0 14px' }}
          id="new-custom-plan"
          disabled={customPlans.length >= 10}
          title={
            customPlans.length >= 10
              ? t('Maximum of 10 custom plans reached', 'Достигнут лимит в 10 планов')
              : t('Build a new custom plan', 'Создать новый план')
          }
          onClick={() => setEditingPlan('new')}
        >
          <Icon name="plus" /> {t('Build plan', 'Создать план')}
        </button>
      </div>

      {customPlans.length >= 10 && (
        <p className="tiny muted" id="plan-limit-note">
          {t('You’ve reached the 10-plan limit. Edit or delete a plan to create a new one.', 'Достигнут лимит в 10 планов. Отредактируйте или удалите один, чтобы добавить новый.')}
        </p>
      )}

      {customPlans.length === 0 ? (
        <div className="card card-pad row between wrap" style={{ gap: 12 }}>
          <div>
            <div style={{ fontWeight: 700 }}>{t('Build your own workout day', 'Соберите свою тренировку дня')}</div>
            <p className="small muted">
              {t(
                'Build a routine from 744 exercises (bodyweight, bands, weights & mobility) or start from a preset template.',
                'Соберите тренировку из 744 упражнений (свой вес, ленты, веса и мобильность) или начните с готового шаблона.',
              )}
            </p>
          </div>
          <button type="button" className="btn btn-dark" onClick={() => setEditingPlan('new')} id="empty-new-plan">
            <Icon name="plus" /> {t('Create plan', 'Создать план')}
          </button>
        </div>
      ) : (
        <div className="card list">
          {customPlans.map((plan) => (
            <div className="list-item" key={plan.id} style={{ gap: 12 }}>
              <span className="w-badge" data-w="Custom">
                {plan.name.slice(0, 1).toUpperCase()}
              </span>
              <div className="grow">
                <div style={{ fontWeight: 750 }}>{plan.name}</div>
                <div className="small muted">
                  {pluralExercises(plan.items.length, lang)} · ~{estimateCustomMinutes(plan.items)}{'\u00a0'}{t('min', 'мин')}
                  {plan.notes ? ` · ${plan.notes}` : ''}
                </div>
              </div>
                <div className="row" style={{ gap: 2 }}>
                  <button
                    type="button"
                    className="btn btn-ghost plan-start"
                    id={`start-plan-${plan.id}`}
                    aria-label={t(`Start ${plan.name}`, `Начать «${plan.name}»`)}
                    onClick={() => onStartCustom(plan)}
                  >
                    <Icon name="play" /> <span>{t('Start', 'Начать')}</span>
                  </button>
                  <Menu
                    label={t(`More for ${plan.name}`, `Ещё для «${plan.name}»`)}
                    actions={[
                      { label: t('Edit', 'Изменить'), icon: 'edit', onSelect: () => setEditingPlan(plan) },
                      { label: t('Delete', 'Удалить'), icon: 'trash', danger: true, onSelect: () => removePlan(plan) },
                    ]}
                  />
                </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )

  const scheduleSection = user && (
    <section className="section" id="home-schedule">
      <div className="section-head">
        <h2>{t('Schedule', 'Расписание')}</h2>
        <button
          type="button"
          className="btn btn-ghost"
          style={{ minHeight: 36, fontSize: '0.86rem', padding: '0 14px' }}
          id="new-schedule-btn"
          onClick={() => setSchedulingDate(schedule[todayStr] ? addDaysISO(today, 1) : todayStr)}
        >
          <Icon name="plus" /> {t('Plan workout', 'Запланировать')}
        </button>
      </div>

      <div className="card card-pad stack" style={{ gap: 14 }}>
        <div className="week-strip schedule-strip" role="group" aria-label={t('Next 7 days', 'Ближайшие 7 дней')}>
          {next7Days.map(({ iso, dow, dayNum, isToday }) => {
            const planned = schedule[iso]
            const done = completedDates.has(iso)
            const label = planned ? scheduledLabel(planned, customPlans, lang) : t('Tap to plan', 'Нажмите, чтобы запланировать')
            const badgeText = planned
              ? planned.kind === 'Custom'
                ? label.slice(0, 1).toUpperCase()
                : planned.kind
              : null
            return (
              <button
                key={iso}
                type="button"
                className="day day-btn"
                id={`schedule-day-${iso}`}
                data-done={done}
                data-planned={!!planned}
                data-today={isToday}
                onClick={() => setSchedulingDate(iso)}
                title={`${dow} ${dayNum} · ${label}`}
              >
                <span style={{ textTransform: 'capitalize' }}>{dow}</span>
                <span className="day-num num">{dayNum}</span>
                <span className="day-dot" data-w={planned?.kind}>
                  {done ? (
                    <Icon name="check" strokeWidth={3} />
                  ) : badgeText ? (
                    badgeText
                  ) : (
                    <Icon name="plus" />
                  )}
                </span>
              </button>
            )
          })}
        </div>

        {upcomingScheduled.length === 0 ? (
          <p className="tiny muted">
            {t(
              'Tap any day above or “Plan workout” to schedule your next trainings.',
              'Нажмите на любой день выше или «Запланировать», чтобы составить график тренировок.',
            )}
          </p>
        ) : showUpcoming && (
          <div className="list" style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 6 }}>
            {upcomingScheduled.map((item) => {
              const label = scheduledLabel(item, customPlans, lang)
              const done = completedDates.has(item.date)
              const isCustomMissing =
                item.kind === 'Custom' && !(item.planId && customPlans.some((p) => p.id === item.planId))
              return (
                <div className="list-item" key={item.date} style={{ padding: '10px 0', gap: 10 }}>
                  <span className="w-badge" data-w={item.kind}>
                    {item.kind === 'Custom' ? label.slice(0, 1).toUpperCase() : item.kind}
                  </span>
                  <div className="grow">
                    <div className="row wrap" style={{ gap: 6 }}>
                      <span style={{ fontWeight: 750 }}>{label}</span>
                      <span className="tag">{formatScheduleDate(item.date, today, lang)}</span>
                      {done && <span className="tag tag-band">{t('Done', 'Выполнено')}</span>}
                    </div>
                    {item.note && <div className="small muted">{item.note}</div>}
                  </div>
                  <div className="row" style={{ gap: 2 }}>
                    {!isCustomMissing && (
                      <button
                        type="button"
                        className="btn btn-ghost plan-start"
                        id={`start-scheduled-${item.date}`}
                        aria-label={t(`Start ${label}`, `Начать «${label}»`)}
                        onClick={() => startScheduled(item)}
                      >
                        <Icon name="play" /> <span>{t('Start', 'Начать')}</span>
                      </button>
                    )}
                    <Menu
                      label={t(`More for ${label}`, `Ещё для «${label}»`)}
                      actions={[
                        { label: t('Edit', 'Изменить'), icon: 'edit', onSelect: () => setSchedulingDate(item.date) },
                        { label: t('Remove', 'Убрать'), icon: 'trash', danger: true, onSelect: () => removeScheduled(item.date) },
                      ]}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        )}
        {upcomingScheduled.length > 0 && (
          <button
            type="button"
            className="btn btn-quiet"
            id="schedule-toggle"
            aria-expanded={showUpcoming}
            onClick={() => setShowUpcoming((v) => !v)}
          >
            {showUpcoming
              ? t('Hide the list', 'Скрыть список')
              : t(`All planned workouts (${upcomingScheduled.length})`, `Все запланированные (${upcomingScheduled.length})`)}
          </button>
        )}
      </div>
    </section>
  )

  return (
    <div className="page" id="page-home">
      <header className="page-head home-head">
        <div>
          <span className="eyebrow">{t(`Week ${info.week} · ${phase.name}`, `Неделя ${info.week} · ${phase.name}`)}</span>
          <h1>{today.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</h1>
        </div>
      </header>

      {user && syncStatus === 'offline' && (
        <div className="callout callout-warn" id="offline-banner" role="status">
          <Icon name="cloud" />
          <span>{offlineText(t)}</span>
        </div>
      )}

      {!authLoading && !user && (
        <div className="card card-pad row between wrap" style={{ gap: 12 }} id="guest-banner">
          <div className="row">
            <Icon name="user" style={{ color: 'var(--accent)', flex: 'none' }} />
            <div>
              <div style={{ fontWeight: 700 }}>{t('Sign in to keep your plans & history private', 'Войдите, чтобы сохранять планы и историю приватно')}</div>
              <div className="tiny muted">
                {t(
                  'Each account has its own workout log and custom plans synced to the server.',
                  'У каждого аккаунта свой журнал тренировок и личные планы в облаке.',
                )}
              </div>
            </div>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            {googleAuthEnabled && (
              <GoogleButton
                id="home-google-sign-in"
                compact
                label={t('Google', 'Google')}
              />
            )}
            <button
              type="button"
              className="btn btn-primary"
              style={{ minHeight: 36, padding: '0 14px', fontSize: '0.86rem' }}
              id="home-sign-in"
              onClick={() => setAuthModal('login')}
            >
              {t('Sign in', 'Войти')}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ minHeight: 36, padding: '0 14px', fontSize: '0.86rem' }}
              id="home-register"
              onClick={() => setAuthModal('register')}
            >
              {t('Create account', 'Создать аккаунт')}
            </button>
          </div>
        </div>
      )}

      {active && (
        <button
          type="button"
          className="card card-pad card-link row between"
          style={{ width: '100%', textAlign: 'left', borderColor: 'var(--accent)' }}
          onClick={onResume}
          id="resume-session"
        >
          <div className="row">
            <span className="w-badge" data-w={active.workout}>
              {active.workout === 'Custom' ? 'C' : active.workout}
            </span>
            <div>
              <div style={{ fontWeight: 800 }}>
                {active.planName ?? t(`Workout ${active.workout}`, `Тренировка ${active.workout}`)} · {t('in progress', 'в процессе')}
              </div>
              <div className="small muted num">
                {fmtClock(elapsedMs(active, now) / 1000)} · {active.pausedAt ? t('Paused', 'На паузе') : t('Tap to resume', 'Нажмите, чтобы продолжить')}
              </div>
            </div>
          </div>
          <span className="btn btn-primary">
            <Icon name="play" /> {t('Resume', 'Продолжить')}
          </span>
        </button>
      )}

      {!active && plannedToday && todayItems && !doneToday && (
        <section className="hero" id="today-card">
          <span className="eyebrow">{t('Today', 'Сегодня')}</span>
          <h2>{scheduledLabel(plannedToday, customPlans, lang)}</h2>
          <p className="small">
            {pluralExercises(todayItems.length, lang)} · {pluralSets(todayItems.reduce((a, x) => a + x.sets, 0), lang)}
            {todayPlan ? ` · ~${estimateCustomMinutes(todayPlan.items)}\u00a0${t('min', 'мин')}` : ''}
          </p>
          {plannedToday.note && <p className="small">{plannedToday.note}</p>}
          <div className="hero-pictures">
            {todayItems.slice(0, TODAY_PICTURES).map((x, i) => (
              <img key={i} src={exerciseThumb(x.exerciseId)} alt="" />
            ))}
            {todayItems.length > TODAY_PICTURES && <span className="num">+{todayItems.length - TODAY_PICTURES}</span>}
          </div>
          <button type="button" className="btn btn-primary btn-lg btn-block" id="start-today" onClick={() => startScheduled(plannedToday)}>
            <Icon name="play" /> {t('Start workout', 'Начать тренировку')}
          </button>
        </section>
      )}

      {!active && (doneToday || (!plannedToday && nextScheduled)) && (
        <div className="card card-pad row" id="today-note">
          <Icon name={doneToday ? 'check' : 'calendar'} style={{ color: 'var(--band)', flex: 'none' }} />
          <div>
            <div style={{ fontWeight: 750 }}>
              {doneToday ? t('Today’s workout is done', 'Сегодня тренировка выполнена') : t('No workout planned today', 'Сегодня тренировки нет')}
            </div>
            {nextScheduled && (
              <div className="small muted">
                {t('Next:', 'Следующая:')} {scheduledLabel(nextScheduled, customPlans, lang)} · {formatScheduleDate(nextScheduled.date, today, lang)}
              </div>
            )}
          </div>
        </div>
      )}

      {customPlans.length === 0 ? (
        <>
          {plansSection}
          {scheduleSection}
        </>
      ) : (
        <>
          {scheduleSection}
          {plansSection}
        </>
      )}

      <ProgramSection onReport={onReport} onToast={onToast} />
      <BodySection />

      <section className="stats" aria-label={t('Training summary', 'Сводка тренировок')}>
        <div className="card stat">
          <b className="num">{sessions.length}</b>
          <span>{t('Sessions', 'Тренировок')}</span>
        </div>
        <div className="card stat">
          <b className="num">
            {streak} {t('wk', 'нед.')}
          </b>
          <span>{t('3×/wk streak', 'Серия 3×/нед.')}</span>
        </div>
        <div className="card stat">
          <b className="num">
            {sessions.length ? fmtDurationL(sessions.reduce((a, s) => a + s.durationSec, 0), lang) : fmtDurationL(0, lang)}
          </b>
          <span>{t('Total time', 'Всего времени')}</span>
        </div>
      </section>

      {user && (
        <section className="card card-pad" id="home-progression">
          <div className="row between">
            <div>
              <div className="eyebrow">{t('8-week progression', '8-недельная прогрессия')}</div>
              <h3 style={{ marginTop: 2 }}>
                {t(`Week ${info.planWeek} of 8 · ${phase.name}`, `Неделя ${info.planWeek} из 8 · ${phase.name}`)}
                {info.cycle > 1 ? t(` (Cycle ${info.cycle})`, ` (Цикл ${info.cycle})`) : ''}
              </h3>
            </div>
            <span className="tag tag-accent">
              {t('Wk', 'Нед.')} {info.phase.weeks}
            </span>
          </div>
          <p className="small muted" style={{ marginTop: 6 }}>
            {phase.what}
          </p>
          <div className="phase-bar" aria-label={t(`Week ${info.planWeek} of 8`, `Неделя ${info.planWeek} из 8`)}>
            {Array.from({ length: 8 }, (_, i) => {
              const wk = i + 1
              return (
                <i
                  key={wk}
                  data-phase={phaseForPlanWeek(wk)}
                  data-current={wk === info.planWeek}
                  data-past={wk < info.planWeek}
                  title={t(`Week ${wk}`, `Неделя ${wk}`)}
                />
              )
            })}
          </div>
          {!settings.programStart && (
            <p className="tiny muted" style={{ marginTop: 10 }}>
              {t(`Starts automatically on your first saved workout (${todayISO()}).`, `Стартует автоматически после первой сохранённой тренировки (${todayISO()}).`)}
            </p>
          )}
        </section>
      )}

      {hints.length > 0 && (
        <section className="callout callout-band">
          <Icon name="up" />
          <div>
            <div style={{ fontWeight: 750 }}>{t('Ready to make harder', 'Пора усложнять нагрузку')}</div>
            <p className="small" style={{ marginTop: 2 }}>
              {t(
                'You hit the top of the rep range on every set. The next workout will suggest:',
                'Вы дошли до верха диапазона во всех подходах. Следующая тренировка предложит:',
              )}
            </p>
            <ul className="small" style={{ margin: '4px 0 0', padding: 0, listStyle: 'none' }}>
              {hints.slice(0, 3).map((h) => (
                <li key={h.exerciseId}>
                  <button
                    type="button"
                    className="btn btn-quiet"
                    style={{ minHeight: 0, padding: 0, textDecoration: 'underline', fontSize: 'inherit', whiteSpace: 'normal', textAlign: 'left' }}
                    onClick={() => setDetail(h.exerciseId)}
                  >
                    {getAnyExercise(h.exerciseId, lang).name}
                  </button>
                  : {h.to ? `${formatLoadsL(h.from, lang)} → ${formatLoadsL(h.to, lang)}` : t('a harder variation', 'более сложный вариант')} ·{' '}
                  <span className="muted">{h.planName}</span>
                </li>
              ))}
              {hints.length > 3 && <li className="muted">+{hints.length - 3}</li>}
            </ul>
          </div>
        </section>
      )}

      {editingPlan && (
        <CustomPlanSheet
          initial={editingPlan === 'new' ? null : withCarriedLoads(editingPlan, sessions)}
          onClose={() => setEditingPlan(null)}
          onSave={(plan) => {
            savePlan(plan)
            setEditingPlan(null)
            onToast(t(`Saved "${plan.name}"`, `План «${plan.name}» сохранён`))
          }}
          onSaveAndStart={(plan) => {
            savePlan(plan)
            setEditingPlan(null)
            onStartCustom(plan)
          }}
          onDelete={(plan) => {
            deletePlan(plan.id)
            setEditingPlan(null)
            onToast(t('Plan deleted', 'План удалён'))
          }}
        />
      )}
      {schedulingDate && (
        <ScheduleSheet
          initialDate={schedulingDate}
          existing={schedule[schedulingDate] ?? null}
          customPlans={customPlans}
          onSave={saveScheduled}
          onRemove={removeScheduled}
          onStart={startScheduled}
          onClose={() => setSchedulingDate(null)}
        />
      )}
      {authModal && <AuthSheet initialMode={authModal} onClose={() => setAuthModal(null)} onSuccess={onToast} />}
      {detail !== null && <ExerciseSheet id={detail} onClose={() => setDetail(null)} />}
    </div>
  )
}

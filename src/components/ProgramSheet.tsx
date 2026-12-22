import { useState } from 'react'
import { PLAN_PRESETS } from '../data/presets'
import { fmtRange, useI18n, unitLabel } from '../lib/i18n'
import { plannedDates, walkTarget, weeksBetween, weightTarget } from '../lib/programs'
import { showWeight, storeWeight } from '../lib/report'
import { addDaysISO, parseISODate } from '../lib/schedule'
import { startOfWeek } from '../lib/progress'
import { useStore } from '../lib/store'
import { MAX_PROGRAM_DAYS, isDateISO } from '../lib/tracking'
import type { Program, ProgramWeek } from '../lib/tracking'
import { MAX_CUSTOM_PLANS } from '../lib/types'
import type { CustomPlan } from '../lib/types'
import { Icon } from './Icon'
import { OptionalNumber } from './OptionalNumber'
import { Sheet } from './ui'

const CORE_FULLBODY_PRESET = PLAN_PRESETS.find((x) => x.id === 'core-fullbody-bands')

const DAYS = [
  ['Monday', 'Понедельник'],
  ['Tuesday', 'Вторник'],
  ['Wednesday', 'Среда'],
  ['Thursday', 'Четверг'],
  ['Friday', 'Пятница'],
  ['Saturday', 'Суббота'],
  ['Sunday', 'Воскресенье'],
] as const

function newProgram(): Program {
  const now = new Date()
  const monday = startOfWeek(now)
  const startDate = now.getDay() === 1 ? addDaysISO(now, 0) : addDaysISO(monday, 7)
  return {
    id: crypto.randomUUID(),
    name: '',
    startDate,
    endDate: addDaysISO(parseISODate(startDate), 6 * 7 - 1),
    days: Array.from({ length: 7 }, () => null),
    weeks: [],
    breaks: [],
  }
}

export function ProgramSheet({
  initial,
  onSave,
  onDelete,
  onClose,
}: {
  initial: Program | null
  onSave: (p: Program) => void
  onDelete: (p: Program) => void
  onClose: () => void
}) {
  const { customPlans, settings, savePlan } = useStore()
  const { lang, t } = useI18n()
  const [p, setP] = useState<Program>(() => initial ?? newProgram())
  const [pendingPlan, setPendingPlan] = useState<CustomPlan | null>(null)
  const [templateNotice, setTemplateNotice] = useState<string | null>(null)
  const patch = (next: Partial<Program>) => setP((cur) => ({ ...cur, ...next }))
  const unit = settings.weightUnit
  const kg = unitLabel(unit, lang)
  const km = t('km', 'км')

  const availablePlans = pendingPlan && !customPlans.some((x) => x.id === pendingPlan.id) ? [pendingPlan, ...customPlans] : customPlans

  const applyCoreFullBodyTemplate = () => {
    if (!CORE_FULLBODY_PRESET) return
    const targetNames = new Set([CORE_FULLBODY_PRESET.nameEn.toLowerCase(), CORE_FULLBODY_PRESET.nameRu.toLowerCase()])
    let plan: CustomPlan | undefined =
      customPlans.find((x) => targetNames.has(x.name.trim().toLowerCase())) ??
      (pendingPlan && targetNames.has(pendingPlan.name.trim().toLowerCase()) ? pendingPlan : undefined)

    if (!plan) {
      if (customPlans.length >= MAX_CUSTOM_PLANS) {
        setTemplateNotice(
          t(
            `You already have ${MAX_CUSTOM_PLANS} plans. Delete one first or assign an existing plan below.`,
            `У вас уже ${MAX_CUSTOM_PLANS} планов. Удалите один из них или выберите существующий план ниже.`,
          ),
        )
        return
      }
      const now = Date.now()
      plan = {
        id: crypto.randomUUID(),
        name: lang === 'ru' ? CORE_FULLBODY_PRESET.nameRu : CORE_FULLBODY_PRESET.nameEn,
        notes: lang === 'ru' ? CORE_FULLBODY_PRESET.notesRu : CORE_FULLBODY_PRESET.notesEn,
        items: CORE_FULLBODY_PRESET.items.map((item) => ({ ...item })),
        createdAt: now,
        updatedAt: now,
      }
      setPendingPlan(plan)
    }
    setTemplateNotice(null)
    const dayRef = { planId: plan.id, planName: plan.name }
    patch({
      name: lang === 'ru' ? CORE_FULLBODY_PRESET.nameRu : CORE_FULLBODY_PRESET.nameEn,
      goal: lang === 'ru' ? CORE_FULLBODY_PRESET.notesRu : CORE_FULLBODY_PRESET.notesEn,
      days: [dayRef, null, dayRef, null, dayRef, null, null],
    })
  }

  const validDates = isDateISO(p.startDate) && isDateISO(p.endDate) && p.startDate <= p.endDate
  const tooLong = validDates && addDaysISO(parseISODate(p.startDate), MAX_PROGRAM_DAYS) <= p.endDate
  const weeks = validDates && !tooLong ? weeksBetween(p.startDate, p.endDate) : []
  const badBreak = p.breaks.some((b) => !isDateISO(b.from) || !isDateISO(b.to) || b.from > b.to)
  const error = !p.name.trim()
    ? t('Give the program a name.', 'Укажите название программы.')
    : !validDates
      ? t('The end date must be on or after the start date.', 'Дата окончания должна быть не раньше даты начала.')
      : tooLong
        ? t('A program can last up to one year.', 'Программа может длиться не больше года.')
        : badBreak
          ? t('Check the dates of the breaks.', 'Проверьте даты перерывов.')
          : null

  const setWeek = (i: number, change: Partial<ProgramWeek>) =>
    setP((cur) => ({
      ...cur,
      weeks: Array.from({ length: Math.max(cur.weeks.length, i + 1) }, (_, k) => (k === i ? { ...cur.weeks[k], ...change } : (cur.weeks[k] ?? {}))),
    }))

  const number = (
    id: string,
    label: string,
    value: number | undefined,
    onChange: (v: number | undefined) => void,
    max: number,
    decimal = true,
  ) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <OptionalNumber id={id} className="input num" value={value} onChange={onChange} min={0} max={max} decimal={decimal} />
    </div>
  )
  const weight = (id: string, label: string, key: 'startWeightKg' | 'targetWeightKg') =>
    number(
      id,
      `${label}, ${kg}`,
      p[key] === undefined ? undefined : showWeight(p[key], unit),
      (v) => patch({ [key]: v === undefined ? undefined : Math.min(400, Math.max(20, storeWeight(v, unit))) }),
      unit === 'lb' ? 880 : 400,
    )

  return (
    <Sheet
      title={initial ? t('Edit program', 'Изменить программу') : t('New program', 'Новая программа')}
      eyebrow={weeks.length > 0 ? `${weeks.length} ${t('wk', 'нед.')} · ${plannedDates(p).length} ${t('workouts', 'трен.')}` : undefined}
      onClose={onClose}
      id="program-sheet"
    >
      {!initial && CORE_FULLBODY_PRESET && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="eyebrow">{t('Quick-start template', 'Быстрый шаблон')}</span>
          <div className="chips">
            <button
              type="button"
              className="chip"
              id="program-template-core-fullbody"
              onClick={applyCoreFullBodyTemplate}
            >
              {lang === 'ru' ? CORE_FULLBODY_PRESET.nameRu : CORE_FULLBODY_PRESET.nameEn} · {t('Mon / Wed / Fri', 'Пн / Ср / Пт')}
            </button>
          </div>
          {templateNotice && <p className="tiny muted">{templateNotice}</p>}
        </div>
      )}
      <div className="field">
        <label htmlFor="program-name">{t('Name', 'Название')}</label>
        <input
          id="program-name"
          className="input"
          maxLength={80}
          value={p.name}
          placeholder={t('e.g. Winter strength', 'Например: Зимняя сила')}
          onChange={(e) => patch({ name: e.target.value })}
        />
      </div>
      <div className="field">
        <label htmlFor="program-goal">{t('Goal', 'Цель')}</label>
        <textarea
          id="program-goal"
          className="input"
          maxLength={300}
          rows={2}
          style={{ minHeight: 64 }}
          value={p.goal ?? ''}
          placeholder={t('e.g. Lose fat and keep my strength', 'Например: снизить жировую массу и сохранить силу')}
          onChange={(e) => patch({ goal: e.target.value })}
        />
      </div>

      <div className="stack" style={{ gap: 8 }}>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="program-start">{t('Start', 'Начало')}</label>
            <input id="program-start" type="date" className="input" value={p.startDate} onChange={(e) => patch({ startDate: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="program-end">{t('End', 'Окончание')}</label>
            <input id="program-end" type="date" className="input" value={p.endDate} onChange={(e) => patch({ endDate: e.target.value })} />
          </div>
        </div>
        {isDateISO(p.startDate) && (
          <div className="chips" role="group" aria-label={t('Length', 'Длительность')}>
            {[4, 6, 8, 12].map((n) => {
              const end = addDaysISO(parseISODate(p.startDate), n * 7 - 1)
              return (
                <button key={n} type="button" className="chip" aria-pressed={p.endDate === end} onClick={() => patch({ endDate: end })}>
                  {t(`${n} weeks`, `${n} нед.`)}
                </button>
              )
            })}
          </div>
        )}
      </div>

      <div className="stack" style={{ gap: 8 }}>
        <h3>{t('Training days', 'Дни тренировок')}</h3>
        {availablePlans.length === 0 && (
          <p className="small muted">
            {t('Create a day plan on the Train tab first, then choose it here.', 'Сначала создайте план на день на вкладке «Тренировка», затем выберите его здесь.')}
          </p>
        )}
        {DAYS.map(([en, ru], i) => {
          const day = p.days[i]
          const missing = day && !availablePlans.some((x) => x.id === day.planId)
          return (
            <div className="day-plan" key={en}>
              <label htmlFor={`program-day-${i}`}>{t(en, ru)}</label>
              <select
                id={`program-day-${i}`}
                className="input"
                value={day?.planId ?? ''}
                onChange={(e) => {
                  const plan = availablePlans.find((x) => x.id === e.target.value)
                  patch({ days: p.days.map((d, k) => (k !== i ? d : plan ? { planId: plan.id, planName: plan.name } : null)) })
                }}
              >
                <option value="">{t('Rest', 'Отдых')}</option>
                {missing && (
                  <option value={day.planId}>
                    {day.planName} ({t('deleted', 'удалён')})
                  </option>
                )}
                {availablePlans.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </div>
          )
        })}
        <p className="tiny muted">
          {t(
            'Saving adds these workouts to your schedule from today on. Days that already have another workout stay as they are.',
            'После сохранения эти тренировки появятся в расписании начиная с сегодняшнего дня. Дни с другой тренировкой не изменятся.',
          )}
        </p>
      </div>

      <div className="stack" style={{ gap: 8 }}>
        <div className="row between">
          <h3>{t('Breaks', 'Перерывы')}</h3>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ minHeight: 34, padding: '0 12px', fontSize: '0.84rem' }}
            id="program-add-break"
            onClick={() => patch({ breaks: [...p.breaks, { from: p.startDate, to: p.startDate, label: '' }] })}
          >
            <Icon name="plus" /> {t('Add break', 'Добавить')}
          </button>
        </div>
        {p.breaks.length === 0 && (
          <p className="small muted">{t('Holidays or trips without planned workouts.', 'Отпуск или поездки без запланированных тренировок.')}</p>
        )}
        {p.breaks.map((b, i) => {
          const set = (change: Partial<typeof b>) => patch({ breaks: p.breaks.map((x, k) => (k === i ? { ...x, ...change } : x)) })
          return (
            <div className="break-row" key={i}>
              <input
                className="input"
                aria-label={t('Reason', 'Причина')}
                placeholder={t('e.g. Vacation', 'Например: отпуск')}
                maxLength={80}
                value={b.label}
                onChange={(e) => set({ label: e.target.value })}
              />
              <button
                type="button"
                className="btn btn-quiet btn-icon"
                aria-label={t('Remove break', 'Удалить перерыв')}
                onClick={() => patch({ breaks: p.breaks.filter((_, k) => k !== i) })}
              >
                <Icon name="trash" />
              </button>
              <div className="form-grid">
                <input
                  type="date"
                  className="input"
                  aria-label={t('First day', 'Первый день')}
                  value={b.from}
                  onChange={(e) => set({ from: e.target.value, ...(b.to < e.target.value ? { to: e.target.value } : {}) })}
                />
                <input type="date" className="input" aria-label={t('Last day', 'Последний день')} value={b.to} onChange={(e) => set({ to: e.target.value })} />
              </div>
            </div>
          )
        })}
      </div>

      <div className="stack" style={{ gap: 8 }}>
        <h3>{t('Weight and walking targets', 'Цели по весу и ходьбе')}</h3>
        <div className="form-grid">
          {weight('program-start-weight', t('Start weight', 'Стартовый вес'), 'startWeightKg')}
          {weight('program-target-weight', t('Target weight', 'Целевой вес'), 'targetWeightKg')}
          {number('program-walk-training', `${t('Training day', 'День тренировки')}, ${km}`, p.walkTrainingKm, (v) => patch({ walkTrainingKm: v }), 200)}
          {number('program-walk-rest', `${t('Rest day', 'День отдыха')}, ${km}`, p.walkRestKm, (v) => patch({ walkRestKm: v }), 200)}
        </div>
      </div>

      {weeks.length > 0 && (
        <details className="fold">
          <summary>{t('Weekly targets', 'Цели по неделям')}</summary>
          <p className="small muted">
            {t(
              'Grey numbers are worked out from the targets above. Type over one to change that week.',
              'Серые числа рассчитаны по целям выше. Введите своё значение, чтобы изменить неделю.',
            )}
          </p>
          {weeks.map((w, i) => {
            const own = p.weeks[i] ?? {}
            const rest = { ...p, weeks: [] }
            const autoWeight = weightTarget(rest, i, weeks.length)
            return (
              <div className="week-target" key={w.from}>
                <div className="small" style={{ fontWeight: 700 }}>
                  {i + 1}. {fmtRange(w.from, w.to, lang)}{' '}
                  <span className="muted">
                    · {plannedDates(p, w).length} {t('workouts', 'трен.')}
                  </span>
                </div>
                <input
                  className="input"
                  id={`week-focus-${i}`}
                  maxLength={200}
                  aria-label={t(`Week ${i + 1} focus`, `Задача недели ${i + 1}`)}
                  placeholder={t('Focus of the week', 'Задача недели')}
                  value={own.focus ?? ''}
                  onChange={(e) => setWeek(i, { focus: e.target.value })}
                />
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor={`week-weight-${i}`}>{`${t('Weight', 'Вес')}, ${kg}`}</label>
                    <OptionalNumber
                      id={`week-weight-${i}`}
                      className="input num"
                      min={20}
                      max={unit === 'lb' ? 880 : 400}
                      decimal
                      placeholder={autoWeight === undefined ? '' : String(showWeight(autoWeight, unit))}
                      value={own.weightKg === undefined ? undefined : showWeight(own.weightKg, unit)}
                      onChange={(v) => setWeek(i, { weightKg: v === undefined ? undefined : Math.min(400, Math.max(20, storeWeight(v, unit))) })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`week-walk-${i}`}>{`${t('Walking', 'Ходьба')}, ${km}`}</label>
                    <OptionalNumber
                      id={`week-walk-${i}`}
                      className="input num"
                      min={0}
                      max={1000}
                      decimal
                      placeholder={String(walkTarget(rest, i, w) ?? '')}
                      value={own.walkKm}
                      onChange={(v) => setWeek(i, { walkKm: v })}
                    />
                  </div>
                </div>
              </div>
            )
          })}
        </details>
      )}

      <details className="fold">
        <summary>{t('Daily nutrition targets (optional)', 'Питание в день (необязательно)')}</summary>
        <div className="form-grid">
          {number('program-kcal', t('Calories, kcal', 'Калории, ккал'), p.kcal, (v) => patch({ kcal: v }), 20_000, false)}
          {number('program-protein', t('Protein, g', 'Белки, г'), p.proteinG, (v) => patch({ proteinG: v }), 2_000, false)}
          {number('program-fat', t('Fat, g', 'Жиры, г'), p.fatG, (v) => patch({ fatG: v }), 2_000, false)}
          {number('program-carbs', t('Carbs, g', 'Углеводы, г'), p.carbsG, (v) => patch({ carbsG: v }), 2_000, false)}
        </div>
      </details>

      {error && (
        <p className="small muted" role="status" id="program-error">
          {error}
        </p>
      )}
      <div className="row wrap" style={{ gap: 8 }}>
        {initial && (
          <button type="button" className="btn btn-danger" id="program-delete" onClick={() => onDelete(initial)}>
            <Icon name="trash" /> {t('Delete', 'Удалить')}
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary grow"
          id="program-save"
          disabled={error !== null}
          onClick={() => {
            if (pendingPlan && p.days.some((d) => d?.planId === pendingPlan.id) && !customPlans.some((x) => x.id === pendingPlan.id)) {
              savePlan(pendingPlan)
            }
            const goal = p.goal?.trim()
            onSave({
              ...p,
              name: p.name.trim(),
              goal: goal || undefined,
              // Targets of weeks that are no longer part of the program.
              weeks: p.weeks.slice(0, weeks.length).map((w) => ({ ...w, focus: w.focus?.trim() || undefined })),
              breaks: p.breaks.map((b) => ({ ...b, label: b.label.trim() })).sort((a, b) => a.from.localeCompare(b.from)),
            })
          }}
        >
          <Icon name="check" /> {t('Save program', 'Сохранить программу')}
        </button>
      </div>
    </Sheet>
  )
}

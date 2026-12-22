import { useState } from 'react'
import { fmtRange, unitLabel, useI18n } from '../lib/i18n'
import { breakOn, currentProgram, weeksBetween } from '../lib/programs'
import { buildReport, showWeight } from '../lib/report'
import { dateToISO } from '../lib/schedule'
import { useStore } from '../lib/store'
import type { Program } from '../lib/tracking'
import { BodyField, BodySheet } from './BodySheet'
import { Icon } from './Icon'
import { ProgramSheet } from './ProgramSheet'

const smallButton = { minHeight: 36, padding: '0 14px', fontSize: '0.86rem' }

/** The running program with this week's targets, and the other programs. */
export function ProgramSection({ onReport, onToast }: { onReport: (programId: string | null) => void; onToast: (msg: string) => void }) {
  const { programs, sessions, customPlans, body, settings, saveProgram, deleteProgram } = useStore()
  const { lang, t } = useI18n()
  const [editing, setEditing] = useState<Program | 'new' | null>(null)
  const [today] = useState(() => dateToISO(new Date()))
  const current = currentProgram(programs, today)
  const others = programs.filter((p) => p.id !== current?.id)
  const unit = settings.weightUnit

  let card = null
  if (current) {
    const report = buildReport({
      from: current.startDate,
      to: current.endDate,
      program: current,
      sessions,
      plans: customPlans,
      body,
      today,
      groupOf: () => null,
    })
    const started = current.startDate <= today
    const index = started ? weeksBetween(current.startDate, current.endDate).findIndex((w) => w.from <= today && today <= w.to) : 0
    const week = report.weeks[index]
    const pause = breakOn(current, today)
    const kg = unitLabel(unit, lang)
    const show = (v: number | undefined) => (v === undefined ? '—' : showWeight(v, unit))
    card = (
      <div className="card card-pad stack" style={{ gap: 14 }} id="program-card">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="eyebrow">
              {started
                ? t(`Week ${index + 1} of ${report.weeks.length}`, `Неделя ${index + 1} из ${report.weeks.length}`)
                : t('Starts soon', 'Скоро начнётся')}{' '}
              · {fmtRange(current.startDate, current.endDate, lang)}
            </div>
            <h3 style={{ marginTop: 2 }}>{current.name}</h3>
            {current.goal && <p className="small muted">{current.goal}</p>}
          </div>
          <button
            type="button"
            className="btn btn-quiet btn-icon"
            aria-label={t('Edit program', 'Изменить программу')}
            id="program-edit"
            onClick={() => setEditing(current)}
          >
            <Icon name="edit" />
          </button>
        </div>
        {pause && (
          <div className="callout callout-info">
            <Icon name="calendar" />
            <span>
              {t('Break', 'Перерыв')}
              {pause.label ? `: ${pause.label}` : ''} · {fmtRange(pause.from, pause.to, lang)}
            </span>
          </div>
        )}
        {week?.focus && (
          <p className="small">
            <b>{t('Focus:', 'Задача:')}</b> {week.focus}
          </p>
        )}
        {week && (
          <div className="stats">
            <div className="stat-flat">
              <b className="num">
                {week.done} / {week.planned}
              </b>
              <span>{t('Workouts', 'Тренировки')}</span>
            </div>
            <div className="stat-flat">
              <b className="num">
                {week.walkKm ?? 0}
                {week.walkTargetKm !== undefined ? ` / ${week.walkTargetKm}` : ''}
              </b>
              <span>{t('Walking, km', 'Ходьба, км')}</span>
            </div>
            <div className="stat-flat">
              <b className="num">
                {show(week.weightKg)}
                {week.weightTargetKg !== undefined ? ` / ${show(week.weightTargetKg)}` : ''}
              </b>
              <span>
                {t('Weight', 'Вес')}, {kg}
              </span>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <section className="section" id="home-program">
      <div className="section-head">
        <h2>{t('Program', 'Программа')}</h2>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn-ghost" style={smallButton} id="open-report" onClick={() => onReport(current?.id ?? null)}>
            <Icon name="download" /> {t('Report', 'Отчёт')}
          </button>
          <button type="button" className="btn btn-ghost" style={smallButton} id="new-program" onClick={() => setEditing('new')}>
            <Icon name="plus" /> {t('New', 'Создать')}
          </button>
        </div>
      </div>
      {card ?? (
        <div className="card card-pad">
          <div style={{ fontWeight: 700 }}>{t('Plan several weeks ahead', 'Спланируйте несколько недель вперёд')}</div>
          <p className="small muted">
            {t(
              'Set dates, a goal, weekly targets and breaks. Your day plans then fill the schedule.',
              'Укажите даты, цель, задачи по неделям и перерывы. Расписание заполнится вашими планами на день.',
            )}
          </p>
        </div>
      )}
      {others.length > 0 && (
        <div className="card list">
          {others.map((p) => (
            <div className="list-item" key={p.id}>
              <div className="grow">
                <div style={{ fontWeight: 700 }}>{p.name}</div>
                <div className="small muted">{fmtRange(p.startDate, p.endDate, lang)}</div>
              </div>
              <button
                type="button"
                className="btn btn-quiet btn-icon"
                aria-label={t(`Report for ${p.name}`, `Отчёт: ${p.name}`)}
                onClick={() => onReport(p.id)}
              >
                <Icon name="download" />
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-icon"
                aria-label={t(`Edit ${p.name}`, `Изменить «${p.name}»`)}
                onClick={() => setEditing(p)}
              >
                <Icon name="edit" />
              </button>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <ProgramSheet
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={(p) => {
            const { occupied } = saveProgram(p)
            setEditing(null)
            onToast(
              occupied > 0
                ? t(`Program saved. ${occupied} days kept another workout.`, `Программа сохранена. Дней с другой тренировкой: ${occupied}.`)
                : t('Program saved', 'Программа сохранена'),
            )
          }}
          onDelete={(p) => {
            if (
              window.confirm(
                t(
                  `Delete "${p.name}" and its upcoming workouts from the schedule? Finished workouts stay.`,
                  `Удалить «${p.name}» и её будущие тренировки из расписания? Выполненные тренировки останутся.`,
                ),
              )
            ) {
              deleteProgram(p.id)
              setEditing(null)
              onToast(t('Program deleted', 'Программа удалена'))
            }
          }}
        />
      )}
    </section>
  )
}

/** Quick entry of today's weight and walking, and the way to all measurements. */
export function BodySection() {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [today] = useState(() => dateToISO(new Date()))
  return (
    <section className="section" id="home-body">
      <div className="section-head">
        <h2>{t('Body and walking', 'Замеры и ходьба')}</h2>
        <button type="button" className="btn btn-ghost" style={smallButton} id="open-body" onClick={() => setOpen(true)}>
          <Icon name="list" /> {t('All measurements', 'Все замеры')}
        </button>
      </div>
      <div className="card card-pad stack" style={{ gap: 8 }}>
        <span className="eyebrow">{t('Today', 'Сегодня')}</span>
        <div className="form-grid">
          <BodyField date={today} metric="weight" id="today-weight" />
          <BodyField date={today} metric="walk" id="today-walk" />
        </div>
      </div>
      {open && <BodySheet onClose={() => setOpen(false)} />}
    </section>
  )
}

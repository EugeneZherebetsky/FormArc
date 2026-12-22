import { useState } from 'react'
import { fmtDay, unitLabel, useI18n } from '../lib/i18n'
import { showWeight, storeWeight } from '../lib/report'
import { dateToISO } from '../lib/schedule'
import { useStore } from '../lib/store'
import { BODY_METRICS, isDateISO } from '../lib/tracking'
import type { BodyMetric } from '../lib/tracking'
import { OptionalNumber } from './OptionalNumber'
import { LineChart, Sheet } from './ui'

/** One body value for one day. Saved when the person leaves the field. */
export function BodyField({ date, metric, id }: { date: string; metric: BodyMetric; id: string }) {
  const { body, saveBody, settings } = useStore()
  const { lang, t } = useI18n()
  const m = BODY_METRICS.find((x) => x.id === metric)!
  const unit = settings.weightUnit
  const isWeight = metric === 'weight'
  const stored = body[date]?.[metric]
  const label = isWeight ? unitLabel(unit, lang) : m.unit === 'km' ? t('km', 'км') : t('cm', 'см')
  return (
    <div className="field">
      <label htmlFor={id}>
        {t(m.en, m.ru)}, {label}
      </label>
      <OptionalNumber
        key={date}
        id={id}
        className="input num"
        min={isWeight ? showWeight(m.min, unit) : m.min}
        max={isWeight && unit === 'lb' ? 880 : m.max}
        decimal
        placeholder="—"
        value={stored !== undefined && isWeight ? showWeight(stored, unit) : stored}
        onChange={(v) => saveBody(date, { [metric]: v === undefined ? null : isWeight ? storeWeight(v, unit) : v })}
      />
    </div>
  )
}

export function BodySheet({ onClose }: { onClose: () => void }) {
  const { body, settings } = useStore()
  const { lang, t } = useI18n()
  const [today] = useState(() => dateToISO(new Date()))
  const [date, setDate] = useState(today)
  const unit = settings.weightUnit
  const dates = Object.keys(body).sort()
  const weights = dates.flatMap((d) => (body[d].weight === undefined ? [] : [{ d, v: showWeight(body[d].weight, unit) }])).slice(-60)

  return (
    <Sheet title={t('Body and walking', 'Замеры и ходьба')} eyebrow={fmtDay(date, lang)} onClose={onClose} id="body-sheet">
      <div className="field">
        <label htmlFor="body-date">{t('Date', 'Дата')}</label>
        <input
          id="body-date"
          type="date"
          className="input"
          max={today}
          value={date}
          onChange={(e) => {
            if (isDateISO(e.target.value) && e.target.value <= today) setDate(e.target.value)
          }}
        />
      </div>
      <div className="form-grid">
        {BODY_METRICS.map((m) => (
          <BodyField key={m.id} date={date} metric={m.id} id={`body-${m.id}`} />
        ))}
      </div>
      <p className="tiny muted">
        {t(
          'Saved as soon as you leave a field. Clear a field to delete its value. Weigh yourself in the morning, and measure once a week with the same tape.',
          'Значение сохраняется, когда вы выходите из поля. Чтобы удалить его, очистите поле. Взвешивайтесь утром, а замеры делайте раз в неделю одной и той же лентой.',
        )}
      </p>
      {weights.length > 1 && (
        <div className="stack" style={{ gap: 6 }}>
          <h3>
            {t('Weight', 'Вес')}, {unitLabel(unit, lang)}
          </h3>
          <LineChart values={weights.map((w) => w.v)} labels={weights.map((w) => `${fmtDay(w.d, lang)}: ${w.v}`)} />
          <div className="row between tiny muted num">
            <span>
              {fmtDay(weights[0].d, lang)}: {weights[0].v}
            </span>
            <span>
              {fmtDay(weights[weights.length - 1].d, lang)}: {weights[weights.length - 1].v}
            </span>
          </div>
        </div>
      )}
      {dates.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <h3>{t('Recent entries', 'Последние записи')}</h3>
          <div className="card list">
            {dates
              .slice(-14)
              .reverse()
              .map((d) => (
                <button type="button" className="list-item" key={d} onClick={() => setDate(d)} aria-pressed={d === date}>
                  <div className="grow">
                    <div style={{ fontWeight: 700 }}>{fmtDay(d, lang)}</div>
                    <div className="small muted num">
                      {BODY_METRICS.filter((m) => body[d][m.id] !== undefined)
                        .map((m) => {
                          const v = body[d][m.id]!
                          const u = m.id === 'weight' ? unitLabel(unit, lang) : m.unit === 'km' ? t('km', 'км') : t('cm', 'см')
                          return `${t(m.en, m.ru)} ${m.id === 'weight' ? showWeight(v, unit) : v} ${u}`
                        })
                        .join(' · ')}
                    </div>
                  </div>
                </button>
              ))}
          </div>
        </div>
      )}
    </Sheet>
  )
}

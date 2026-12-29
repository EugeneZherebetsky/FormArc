import {
  EQUIPMENT_RU,
  HARDER_STEPS_RU,
  SAFETY_RU,
  SWAP_TABLE_RU,
} from '../data/exercises.ru'
import { EQUIPMENT, HARDER_STEPS, PHASES, SAFETY, SWAP_TABLE } from '../data/program'
import { RoutineCards } from '../components/RoutineSheet'
import { Icon } from '../components/Icon'
import { localizePhase, useI18n } from '../lib/i18n'
import { weekInfo } from '../lib/progress'
import { useStore } from '../lib/store'

export function GuideView() {
  const { settings } = useStore()
  const { lang, ru, t } = useI18n()
  const info = weekInfo(settings.programStart)

  const equipment = ru ? EQUIPMENT_RU : EQUIPMENT
  const harder = ru ? HARDER_STEPS_RU : HARDER_STEPS
  const swaps = ru ? SWAP_TABLE_RU : SWAP_TABLE
  const safety = ru ? SAFETY_RU : SAFETY

  return (
    <div className="page" id="page-guide">
      <header className="page-head">
        <div>
          <span className="eyebrow">{t('Reference', 'Справочник')}</span>
          <h1>{t('Training guide', 'Руководство')}</h1>
          <p>{t('Training principles, progression, warm-up, cool-down, and resistance band technique.', 'Принципы тренировок, прогрессия, разминка, заминка и техника работы с лентами.')}</p>
        </div>
      </header>

      <section className="card card-pad stack">
        <h2>{t('How bands work', 'Как работают ленты')}</h2>
        <p className="prose">
          {t(
            'Free weights rely on gravity. A band’s tension grows as it stretches, so each rep is hardest at the end of the movement. Control both halves of every rep: lift with intent, return over 2–3 seconds, and never let the band snap back.',
            'Свободные веса работают за счёт гравитации, а натяжение ленты растёт по мере растяжения — поэтому пик нагрузки приходится на конечную точку. Контролируйте обе фазы каждого повтора: работайте с усилием, возвращайтесь за 2–3 секунды и не давайте ленте резко стягиваться обратно.',
          )}
        </p>
        <div className="callout callout-info">
          <Icon name="info" />
          <span>
            <b>{t('Reading the cards:', 'Как читать карточки:')}</b>{' '}
            {t(
              'dark orange = main muscles worked · light orange = supporting muscles · circles 1 and 2 = start and finish · blue arrow = direction · green line = the band.',
              'тёмно-оранжевый = основные мышцы · светло-оранжевый = вспомогательные · 1 и 2 = старт и финиш · синяя стрелка = направление движения · зелёная линия = лента.',
            )}
          </span>
        </div>
      </section>

      <section className="section">
        <h2>{t('What you need', 'Что понадобится')}</h2>
        <div className="card list">
          {equipment.map((item) => (
            <div className="list-item" key={item}>
              <Icon name="check" style={{ color: 'var(--band)', flex: 'none' }} />
              <span className="small">{item}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <h2>{t('8-week progression', '8-недельная прогрессия')}</h2>
        <div className="card">
          {Object.values(PHASES).map((raw) => {
            const p = localizePhase(raw, lang)
            return (
              <div className="phase-tile" key={p.id} data-current={info.phase.id === p.id}>
                <div>
                  <b>
                    {t('Wk', 'Нед.')} {p.weeks}
                  </b>
                  <div style={{ fontWeight: 800 }}>{p.name}</div>
                </div>
                <p className="small" style={{ color: 'var(--ink-2)' }}>
                  {p.what}
                </p>
              </div>
            )
          })}
        </div>

        <div className="card card-pad stack">
          <h3>{t('Making an exercise harder', 'Как усложнять упражнения')}</h3>
          <p className="tiny muted">{t('From the smallest change to the biggest:', 'От самого мягкого шага к самому значительному:')}</p>
          <ol className="steps-list">
            {harder.map((s) => (
              <li key={s.title}>
                <span>
                  <b>{s.title}:</b> {s.text}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section">
        <h2>{t('Swap-ins', 'Замены упражнений')}</h2>
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>{t('Situation', 'Ситуация')}</th>
                <th>{t('Swap this', 'Что заменить')}</th>
                <th>{t('For this', 'На что')}</th>
              </tr>
            </thead>
            <tbody>
              {swaps.map((row, i) => (
                <tr key={i}>
                  <td style={{ fontWeight: 650 }}>{row.situation}</td>
                  <td className="muted">{row.swap}</td>
                  <td>{row.forThis}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <h2>{t('Warm-up & cool-down', 'Разминка и заминка')}</h2>
        <RoutineCards />
        <p className="tiny muted">
          {t('Ease into each stretch until you feel mild tension. It should never feel painful.', 'Входите в растяжку плавно до лёгкого натяжения — боли быть не должно.')}
        </p>
      </section>

      <section className="section">
        <h2>{t('Form & safety', 'Техника и безопасность')}</h2>
        <div className="card list">
          {safety.map((rule) => (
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
              'A burning feeling in the muscle is normal. Sharp or joint pain is not: stop that exercise and use a swap-in. If you have an injury, a health condition or are returning after a long break, check with a doctor or physiotherapist before starting.',
              'Жжение в мышцах — это нормально. Острая боль или боль в суставах — нет: остановитесь и выберите замену. При травмах, хронических состояниях или долгом перерыве проконсультируйтесь с врачом или физиотерапевтом.',
            )}
          </span>
        </div>
      </section>
    </div>
  )
}

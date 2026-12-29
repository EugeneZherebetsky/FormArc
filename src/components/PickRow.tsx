import { localizeGroup, useI18n } from '../lib/i18n'
import type { UnifiedExercise } from '../data/catalog'
import { Icon } from './Icon'

/** A library exercise to add to a list. The row adds it, the button at its end shows the details first. */
export function PickRow({
  id,
  exercise: ex,
  count,
  disabled,
  onAdd,
  onDetails,
}: {
  id: string
  exercise: UnifiedExercise
  /** How many times the list already has it. */
  count: number
  disabled?: boolean
  onAdd: () => void
  onDetails: () => void
}) {
  const { lang, t } = useI18n()
  return (
    <div className="list-item pick-row">
      <button type="button" className="pick-add" id={id} disabled={disabled} onClick={onAdd}>
        <img className="thumb" src={ex.images[0]} alt="" loading="lazy" />
        <div className="grow">
          <div style={{ fontWeight: 700 }}>
            {ex.isCore ? `#${ex.id} ` : ''}
            {ex.name}
          </div>
          <div className="tiny muted">
            {localizeGroup(ex.group, lang, ex.group, '').title} · {ex.bandLabel}
          </div>
        </div>
        {count > 0 && (
          <span className="tag tag-band" aria-label={t(`Added ×${count}`, `Добавлено ×${count}`)}>
            ×{count}
          </span>
        )}
        <Icon name="plus" style={{ color: 'var(--accent)' }} />
      </button>
      <DetailsButton name={ex.name} onClick={onDetails} />
    </div>
  )
}

export function DetailsButton({ name, onClick }: { name: string; onClick: () => void }) {
  const { t } = useI18n()
  return (
    <button type="button" className="btn btn-quiet btn-icon details-btn" onClick={onClick} aria-label={t(`Details: ${name}`, `Подробнее: ${name}`)}>
      <Icon name="info" />
    </button>
  )
}

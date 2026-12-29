import { useMemo, useState } from 'react'
import { allCatalogUnified, allCoreUnified, exerciseThumb, getAnyExercise, matchesEquipmentFilter, useCatalog } from '../data/catalog'
import { isStandard, routineFor, standardAmount, standardMoves } from '../data/routines'
import type { Gear } from '../data/routines'
import { pluralExercises, useI18n } from '../lib/i18n'
import { useStore } from '../lib/store'
import { MAX_MOVE_NAME, MAX_MOVE_REPS, MAX_MOVE_SECONDS, MAX_ROUTINE_MOVES } from '../lib/tracking'
import type { RoutineId, RoutineMove } from '../lib/tracking'
import type { ExerciseId } from '../lib/types'
import { ExerciseSheet } from './ExerciseSheet'
import { Icon } from './Icon'
import { NumberInput } from './NumberInput'
import { PickRow } from './PickRow'
import { Sheet } from './ui'

const PICKER_PAGE = 30
const NO_MAJORS = new Set<string>()

interface Row {
  key: number
  move: RoutineMove
}

let lastKey = 0
const toRows = (list: RoutineMove[]): Row[] => list.map((move) => ({ key: ++lastKey, move }))

function moveFor(exerciseId: ExerciseId): RoutineMove {
  const ex = getAnyExercise(exerciseId)
  const timed = !ex.isCore && (ex.forceType === 'static' || ex.category === 'stretching')
  return { exerciseId, ...(timed ? { seconds: 30 } : { reps: 10 }), ...(ex.unilateral ? { sides: true } : {}) }
}

/** Editor of the warm-up or cool-down that every workout uses. */
export function RoutineSheet({
  id,
  moves,
  gear,
  onClose,
  onSaved,
}: {
  id: RoutineId
  moves: RoutineMove[] | undefined
  /** Equipment of the running workout, so that standard moves have the names shown there. */
  gear?: Gear
  onClose: () => void
  onSaved?: (moves: RoutineMove[] | null) => void
}) {
  const { saveRoutine } = useStore()
  const { lang, ru, t } = useI18n()
  const { items: catalogItems } = useCatalog()
  const [rows, setRows] = useState<Row[]>(() => toRows(moves ?? standardMoves(id)))
  const [newKey, setNewKey] = useState<number | null>(null)
  const [filter, setFilter] = useState(id === 'cooldown' ? 'stretching' : 'all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PICKER_PAGE)
  const [detail, setDetail] = useState<{ id: ExerciseId; adding: boolean } | null>(null)

  const draft = rows.map((r) => r.move)
  const shown = routineFor(id, draft, ru, gear)
  const full = rows.length >= MAX_ROUTINE_MOVES

  const found = useMemo(() => {
    const q = query.trim().toLowerCase()
    return [...allCoreUnified(lang), ...allCatalogUnified(catalogItems, lang)].filter(
      (e) => matchesEquipmentFilter(e, filter, NO_MAJORS) && (!q || e.searchText.includes(q)),
    )
  }, [catalogItems, lang, filter, query])

  const change = (key: number, move: RoutineMove) => setRows((list) => list.map((r) => (r.key === key ? { ...r, move } : r)))
  const add = (move: RoutineMove) => {
    const key = ++lastKey
    setRows((list) => [...list, { key, move }])
    return key
  }
  const shift = (i: number, dir: -1 | 1) =>
    setRows((list) => {
      const next = [...list]
      ;[next[i], next[i + dir]] = [next[i + dir], next[i]]
      return next
    })

  const nameless = draft.some((m) => !m.base && !m.exerciseId && !m.name?.trim())
  const save = () => {
    const clean = draft.map((m) => (m.name === undefined ? m : { ...m, name: m.name.trim() }))
    const next = isStandard(id, clean) ? null : clean
    saveRoutine(id, next)
    onSaved?.(next)
    onClose()
  }

  return (
    <Sheet
      title={id === 'warmup' ? t('Edit warm-up', 'Изменить разминку') : t('Edit cool-down', 'Изменить заминку')}
      eyebrow={`${pluralExercises(rows.length, lang)} · ${t('for every workout', 'для всех тренировок')}`}
      onClose={onClose}
      id="routine-sheet"
      over={
        detail && (
          <ExerciseSheet
            id={detail.id}
            onClose={() => setDetail(null)}
            add={
              detail.adding
                ? {
                    label: id === 'warmup' ? t('Add to warm-up', 'Добавить в разминку') : t('Add to cool-down', 'Добавить в заминку'),
                    disabled: full,
                    onAdd: () => {
                      add(moveFor(detail.id))
                      setDetail(null)
                    },
                  }
                : undefined
            }
          />
        )
      }
    >
      {rows.length === 0 ? (
        <div className="callout">
          <Icon name="info" />
          <span>{t('Add at least one exercise below.', 'Добавьте ниже хотя бы одно упражнение.')}</span>
        </div>
      ) : (
        <div className="card list" id="routine-moves">
          {rows.map(({ key, move }, i) => {
            const item = shown[i]
            const own = !move.base && !move.exerciseId
            const amount = move.reps || move.seconds ? move : standardAmount(move.base ?? '', gear)
            const timed = !!amount.seconds
            const setAmount = (a: Pick<RoutineMove, 'reps' | 'seconds' | 'sides'>) =>
              change(key, {
                ...(move.base ? { base: move.base } : {}),
                ...(move.exerciseId ? { exerciseId: move.exerciseId } : {}),
                ...(own ? { name: move.name } : {}),
                ...(a.seconds ? { seconds: a.seconds } : { reps: a.reps ?? 10 }),
                ...(a.sides ? { sides: true } : {}),
              })
            return (
              <div className="list-item plan-item" key={key}>
                <div className="row" style={{ gap: 8 }}>
                  {item.exerciseId && (
                    <button
                      type="button"
                      className="thumb-details"
                      onClick={() => setDetail({ id: item.exerciseId!, adding: false })}
                      aria-label={t(`Details: ${item.name}`, `Подробнее: ${item.name}`)}
                    >
                      <img className="thumb" style={{ width: 48, height: 32 }} src={exerciseThumb(item.exerciseId)} alt="" loading="lazy" />
                      <Icon name="info" />
                    </button>
                  )}
                  {own ? (
                    <input
                      type="text"
                      className="input grow"
                      maxLength={MAX_MOVE_NAME}
                      autoFocus={key === newKey}
                      placeholder={t('Exercise name', 'Название упражнения')}
                      aria-label={t('Exercise name', 'Название упражнения')}
                      value={move.name ?? ''}
                      onChange={(e) => change(key, { ...move, name: e.target.value })}
                    />
                  ) : (
                    <div className="grow" style={{ fontWeight: 700, lineHeight: 1.25, overflowWrap: 'anywhere', hyphens: 'auto' }}>
                      {item.name}
                    </div>
                  )}
                  <div className="row routine-order">
                    <button type="button" className="btn btn-quiet btn-icon" disabled={i === 0} onClick={() => shift(i, -1)} aria-label={t('Move up', 'Выше')}>
                      <Icon name="up" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-quiet btn-icon"
                      disabled={i === rows.length - 1}
                      onClick={() => shift(i, 1)}
                      aria-label={t('Move down', 'Ниже')}
                    >
                      <Icon name="down" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-quiet btn-icon"
                      style={{ color: 'var(--danger)' }}
                      onClick={() => setRows((list) => list.filter((r) => r.key !== key))}
                      aria-label={t('Remove exercise', 'Удалить упражнение')}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                </div>
                <div className="row wrap routine-edit">
                  <select
                    className="input"
                    aria-label={t('Reps or time', 'Повторы или время')}
                    value={timed ? 'time' : 'reps'}
                    onChange={(e) => setAmount(e.target.value === 'time' ? { seconds: 30, sides: amount.sides } : { reps: 10, sides: amount.sides })}
                  >
                    <option value="reps">{t('Reps', 'Повторы')}</option>
                    <option value="time">{t('Seconds', 'Секунды')}</option>
                  </select>
                  <NumberInput
                    min={1}
                    max={timed ? MAX_MOVE_SECONDS : MAX_MOVE_REPS}
                    className="input num"
                    aria-label={timed ? t('Seconds', 'Секунды') : t('Reps', 'Повторы')}
                    value={amount.seconds ?? amount.reps ?? 10}
                    onChange={(n) => setAmount(timed ? { seconds: n, sides: amount.sides } : { reps: n, sides: amount.sides })}
                  />
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={!!amount.sides}
                    onClick={() => setAmount({ ...amount, sides: !amount.sides })}
                  >
                    {t('Each side', 'На сторону')}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn btn-ghost" id="routine-own" disabled={full} onClick={() => setNewKey(add({ name: '', reps: 10 }))}>
          <Icon name="plus" /> {t('Your own exercise', 'Своё упражнение')}
        </button>
        {!isStandard(id, draft) && (
          <button type="button" className="btn btn-quiet" id="routine-reset" onClick={() => setRows(toRows(standardMoves(id)))}>
            {t('Standard list', 'Стандартный список')}
          </button>
        )}
      </div>

      <section className="stack">
        <h3>{t('Add from the library', 'Добавить из библиотеки')}</h3>
        <div className="search">
          <Icon name="search" />
          <input
            type="search"
            id="routine-search"
            className="input"
            placeholder={t('Search exercises…', 'Поиск упражнений…')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(PICKER_PAGE)
            }}
          />
        </div>
        <div className="chips" role="group" aria-label={t('Filter exercises', 'Фильтр упражнений')}>
          {(
            [
              ['all', t('All', 'Все')],
              ['stretching', t('Stretching', 'Растяжка')],
              ['bodyweight', t('Bodyweight', 'Свой вес')],
              ['resistance_band', t('Bands & Expanders', 'Ленты и эспандеры')],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="chip"
              aria-pressed={filter === value}
              onClick={() => {
                setFilter(value)
                setLimit(PICKER_PAGE)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="card list" style={{ maxHeight: 280, overflowY: 'auto' }}>
          {found.length === 0 && <p className="list-item small muted">{t('Nothing found.', 'Ничего не найдено.')}</p>}
          {found.slice(0, limit).map((ex) => {
            const count = draft.filter((m) => m.exerciseId === ex.id).length
            return (
              <PickRow
                key={String(ex.id)}
                id={`routine-add-${ex.id}`}
                exercise={ex}
                count={count}
                disabled={full}
                onAdd={() => add(moveFor(ex.id))}
                onDetails={() => setDetail({ id: ex.id, adding: true })}
              />
            )
          })}
          {found.length > limit && (
            <button
              type="button"
              className="list-item"
              style={{ justifyContent: 'center', fontWeight: 600, color: 'var(--accent)' }}
              onClick={() => setLimit((n) => n + PICKER_PAGE)}
            >
              {t('Show more', 'Показать ещё')}
            </button>
          )}
        </div>
      </section>

      <button type="button" className="btn btn-primary btn-lg btn-block sheet-action" id="routine-save" disabled={rows.length === 0 || nameless} onClick={save}>
        {nameless ? t('Name your exercise to save', 'Введите название упражнения') : t('Save', 'Сохранить')}
      </button>
    </Sheet>
  )
}

/** Both lists with a button to edit each. */
export function RoutineCards() {
  const { routines } = useStore()
  const { ru, t } = useI18n()
  useCatalog()
  const [editing, setEditing] = useState<RoutineId | null>(null)
  const titles: Record<RoutineId, string> = { warmup: t('Warm-up', 'Разминка'), cooldown: t('Cool-down', 'Заминка') }
  return (
    <>
      {(['warmup', 'cooldown'] as const).map((id) => (
        <div className="card card-pad stack" key={id}>
          <div className="row between">
            <h3>{routines[id] ? titles[id] : `${titles[id]} · ${t('5 min', '5 мин')}`}</h3>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(id)} id={`edit-${id}`}>
              <Icon name="edit" /> {t('Edit', 'Изменить')}
            </button>
          </div>
          <table className="set-table">
            <tbody>
              {routineFor(id, routines[id], ru).map((x, i) => (
                <tr key={i}>
                  <td>{x.name}</td>
                  <td className="muted num">{x.amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {editing && <RoutineSheet id={editing} moves={routines[editing]} onClose={() => setEditing(null)} />}
    </>
  )
}

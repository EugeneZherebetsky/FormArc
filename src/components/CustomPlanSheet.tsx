import { useMemo, useState } from 'react'
import {
  allCatalogUnified,
  allCoreUnified,
  buildEquipmentGroups,
  exerciseThumb,
  formatSlugL,
  getAnyExercise,
  matchesEquipmentFilter,
  useCatalog,
} from '../data/catalog'
import { MUSCLE_GROUPS } from '../data/exercises'
import type { MuscleGroup } from '../data/exercises'
import { PLAN_PRESETS } from '../data/presets'
import { WORKOUTS } from '../data/program'
import { bandLabelL, localizeGroup, pluralExercises, unitLabel, useI18n } from '../lib/i18n'
import { estimateCustomMinutes } from '../lib/progress'
import { MAX_REST, MIN_REST } from '../lib/session'
import { useStore } from '../lib/store'
import { BAND_LEVELS, convertWeight } from '../lib/types'
import type { BandLevel, CustomPlan, CustomPlanItem, ExerciseId, WeightUnit, WorkoutId } from '../lib/types'
import { ExerciseSheet } from './ExerciseSheet'
import { Icon } from './Icon'
import { NumberInput } from './NumberInput'
import { DetailsButton, PickRow } from './PickRow'
import { Sheet } from './ui'

const WEIGHTED_EQUIPMENT = new Set([
  'dumbbell',
  'barbell',
  'kettlebell',
  'ez_bar',
  'cable',
  'smith_machine',
  'plates',
  'trap_bar',
  'leg_press',
])

function defaultItemFor(exerciseId: ExerciseId): CustomPlanItem {
  const ex = getAnyExercise(exerciseId)
  if (typeof exerciseId === 'number') {
    for (const w of ['A', 'B'] as WorkoutId[]) {
      const slot = WORKOUTS[w].slots.find((s) => s.exerciseId === exerciseId)
      if (slot) {
        return {
          exerciseId,
          sets: slot.maxSets,
          repMin: slot.repMin,
          repMax: slot.repMax,
          per: slot.per,
          rest: slot.rest || 45,
          loadType: 'band',
          band: ex.band,
        }
      }
    }
  }
  const preferWeight = WEIGHTED_EQUIPMENT.has(ex.equipmentSlug)
  const preferBodyweight = !ex.isCore && ex.equipmentSlug === 'bodyweight'
  const isTimed = !ex.isCore && ex.forceType === 'static'
  return {
    exerciseId,
    sets: isTimed && ex.category === 'stretching' ? 2 : 3,
    repMin: isTimed ? 30 : 10,
    repMax: isTimed ? 45 : 15,
    ...(isTimed ? { timed: true } : {}),
    per: ex.unilateral ? 'side' : '',
    rest: isTimed ? 30 : 60,
    loadType: preferBodyweight ? 'bodyweight' : preferWeight ? 'weight' : 'band',
    ...(preferBodyweight ? {} : { band: ex.band }),
    ...(preferWeight ? { weight: 10 } : {}),
  }
}

const withOrderedReps = (item: CustomPlanItem): CustomPlanItem =>
  item.repMax < item.repMin ? { ...item, repMax: item.repMin } : item

const REST_OPTIONS = [0, 30, 45, 60, 90]
const PICKER_PAGE = 40

/** Rest presets plus "Custom", which opens a field for any other time. */
function RestField({ value, onChange }: { value: number; onChange: (rest: number) => void }) {
  const { t } = useI18n()
  const [picked, setPicked] = useState(false)
  const custom = picked || !REST_OPTIONS.includes(value)
  return (
    <div className="plan-ctrl">
      <span>{custom ? t('Rest (s)', 'Отдых (с)') : t('Rest', 'Отдых')}</span>
      <div className="plan-rest">
        <select
          className="input"
          aria-label={t('Rest', 'Отдых')}
          value={custom ? 'custom' : value}
          onChange={(e) => {
            const isCustom = e.target.value === 'custom'
            setPicked(isCustom)
            // A typed time can't be 0, so leaving "superset" starts from the usual rest.
            if (!isCustom) onChange(Number(e.target.value))
            else if (value === 0) onChange(60)
          }}
        >
          {REST_OPTIONS.map((r) => (
            <option key={r} value={r}>
              {r === 0 ? t('0 s (Superset)', '0 с (суперсет)') : `${r} ${t('s', 'с')}`}
            </option>
          ))}
          <option value="custom">{t('Custom', 'Своё')}</option>
        </select>
        {custom && (
          <NumberInput
            min={MIN_REST}
            max={MAX_REST}
            className="input num"
            aria-label={t('Rest time in seconds', 'Время отдыха в секундах')}
            value={value}
            onChange={onChange}
          />
        )}
      </div>
    </div>
  )
}

export function CustomPlanSheet({
  initial,
  onClose,
  onSave,
  onSaveAndStart,
  onDelete,
}: {
  initial?: CustomPlan | null
  onClose: () => void
  onSave: (plan: CustomPlan) => void
  onSaveAndStart: (plan: CustomPlan) => void
  onDelete?: (plan: CustomPlan) => void
}) {
  const { settings } = useStore()
  const { lang, t } = useI18n()
  const { items: catalogItems } = useCatalog()
  const [name, setName] = useState(initial?.name ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [items, setItems] = useState<CustomPlanItem[]>(() => initial?.items.map((x) => ({ ...x })) ?? [])
  const [equip, setEquip] = useState<string>('all')
  const [group, setGroup] = useState<'All' | MuscleGroup>('All')
  const [query, setQuery] = useState('')
  const [pickerLimit, setPickerLimit] = useState(PICKER_PAGE)
  const [detail, setDetail] = useState<{ id: ExerciseId; adding: boolean } | null>(null)

  const allExercises = useMemo(
    () => [...allCoreUnified(lang), ...allCatalogUnified(catalogItems, lang)],
    [catalogItems, lang],
  )

  const equipmentGroups = useMemo(() => buildEquipmentGroups(catalogItems), [catalogItems])

  const catalog = useMemo(() => {
    const q = query.trim().toLowerCase()
    const numQ = q.replace('#', '').replace('№', '')
    return allExercises.filter((e) => {
      if (!matchesEquipmentFilter(e, equip, equipmentGroups.majorSlugs)) return false
      if (group !== 'All' && e.group !== group) return false
      if (!q) return true
      return e.searchText.includes(q) || (typeof e.id === 'number' && String(e.id) === numQ)
    })
  }, [allExercises, equip, equipmentGroups.majorSlugs, group, query])

  const addExercise = (exerciseId: ExerciseId) => setItems((list) => [...list, defaultItemFor(exerciseId)])

  const updateItem = (index: number, patch: Partial<CustomPlanItem>) =>
    setItems((list) => list.map((item, i) => (i === index ? { ...item, ...patch } : item)))

  /** Runs when a reps field is left, not on each keystroke, so a half-typed number can't move the other end. */
  const orderReps = (index: number) =>
    setItems((list) => list.map((item, i) => (i === index ? withOrderedReps(item) : item)))

  const moveItem = (index: number, dir: -1 | 1) =>
    setItems((list) => {
      const target = index + dir
      if (target < 0 || target >= list.length) return list
      const next = [...list]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })

  const removeItem = (index: number) => setItems((list) => list.filter((_, i) => i !== index))

  const buildPlan = (): CustomPlan => {
    const now = Date.now()
    return {
      id: initial?.id ?? crypto.randomUUID(),
      name: name.trim() || t('Custom Workout', 'Своя тренировка'),
      notes: notes.trim() || undefined,
      items: items.map(withOrderedReps),
      createdAt: initial?.createdAt ?? now,
      updatedAt: now,
    }
  }

  const canSave = items.length > 0

  return (
    <Sheet
      title={initial ? t('Edit custom plan', 'Редактировать план') : t('Build custom plan', 'Создать свой план')}
      eyebrow={
        items.length > 0
          ? `${pluralExercises(items.length, lang)} · ~${estimateCustomMinutes(items)} ${t('min', 'мин')}`
          : t('Custom daily workout', 'Своя тренировка дня')
      }
      onClose={onClose}
      id="custom-plan-sheet"
      over={
        detail && (
          <ExerciseSheet
            id={detail.id}
            onClose={() => setDetail(null)}
            add={
              detail.adding
                ? {
                    label: t('Add to plan', 'Добавить в план'),
                    onAdd: () => {
                      addExercise(detail.id)
                      setDetail(null)
                    },
                  }
                : undefined
            }
          />
        )
      }
    >
      <div className="field">
        <label htmlFor="plan-name">{t('Plan name', 'Название плана')}</label>
        <input
          id="plan-name"
          type="text"
          className="input"
          placeholder={t('e.g. Upper Body Pump, Quick Travel 20m, Legs & Core', 'например: Верх тела, Быстрая 20 мин, Ноги и кор')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      <div className="field">
        <label htmlFor="plan-notes">{t('Notes (optional)', 'Заметка (необязательно)')}</label>
        <input
          id="plan-notes"
          type="text"
          className="input"
          placeholder={t('Focus, travel gear, or target tempo…', 'Акцент, инвентарь или темп…')}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>

      {!initial && (
        <div className="row wrap" style={{ gap: 8 }}>
          <span className="tiny muted" style={{ width: '100%' }}>
            {t('Quick start from a preset template:', 'Быстрый старт из готового шаблона:')}
          </span>
          {PLAN_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="btn btn-ghost"
              style={{ minHeight: 36, fontSize: '0.84rem', padding: '0 13px' }}
              id={`plan-preset-${preset.id}`}
              onClick={() => {
                setItems(
                  preset.items.map((item) => ({
                    ...item,
                    ...(item.loadType === 'weight' && item.weight !== undefined
                      ? {
                          weight: convertWeight(item.weight, 'kg', settings.weightUnit),
                          weightUnit: settings.weightUnit,
                        }
                      : {}),
                  })),
                )
                setName(lang === 'ru' ? preset.nameRu : preset.nameEn)
                setNotes(lang === 'ru' ? preset.notesRu : preset.notesEn)
              }}
            >
              {lang === 'ru' ? preset.nameRu : preset.nameEn}
            </button>
          ))}
          {items.length > 0 && (
            <button
              type="button"
              className="btn btn-quiet"
              style={{ minHeight: 36, fontSize: '0.84rem' }}
              onClick={() => setItems([])}
            >
              {t('Clear', 'Очистить')}
            </button>
          )}
        </div>
      )}

      <section className="stack">
        <div className="section-head">
          <h3>
            {t('Selected exercises', 'Выбранные упражнения')} ({items.length})
          </h3>
          {items.length > 0 && <span className="tiny muted">{t('Rest 0 s = superset with next', 'Отдых 0 с = суперсет со следующим')}</span>}
        </div>
        {items.length === 0 ? (
          <div className="callout">
            <Icon name="info" />
            <span>{t('Pick exercises below to build your day, or choose a preset template above.', 'Выберите упражнения ниже или загрузите готовый шаблон выше.')}</span>
          </div>
        ) : (
          <div className="card list">
            {items.map((item, i) => {
              const ex = getAnyExercise(item.exerciseId, lang)
              const loadType = item.loadType ?? (item.weight ? 'weight' : 'band')
              const unit = item.weightUnit ?? settings.weightUnit
              return (
                <div className="list-item plan-item" key={`${item.exerciseId}-${i}`}>
                  <div className="row" style={{ width: '100%' }}>
                    <span className="slot-label">{i + 1}</span>
                    <img className="thumb" src={exerciseThumb(item.exerciseId)} alt="" loading="lazy" />
                    <div className="grow">
                      <div style={{ fontWeight: 700, lineHeight: 1.25 }}>{ex.name}</div>
                      <div className="row between">
                        <div className="tiny muted">{localizeGroup(ex.group, lang, ex.group, '').title}</div>
                        <div className="row" style={{ gap: 2, ['--h' as string]: '34px' }}>
                          <DetailsButton name={ex.name} onClick={() => setDetail({ id: item.exerciseId, adding: false })} />
                          <button
                            type="button"
                            className="btn btn-quiet btn-icon"
                            style={{ ['--h' as string]: '34px' }}
                            disabled={i === 0}
                            onClick={() => moveItem(i, -1)}
                            aria-label={t('Move up', 'Выше')}
                          >
                            <Icon name="up" />
                          </button>
                          <button
                            type="button"
                            className="btn btn-quiet btn-icon"
                            style={{ ['--h' as string]: '34px' }}
                            disabled={i === items.length - 1}
                            onClick={() => moveItem(i, 1)}
                            aria-label={t('Move down', 'Ниже')}
                          >
                            <Icon name="down" />
                          </button>
                          <button
                            type="button"
                            className="btn btn-quiet btn-icon"
                            style={{ ['--h' as string]: '34px', color: 'var(--danger)' }}
                            onClick={() => removeItem(i)}
                            aria-label={t('Remove exercise', 'Удалить упражнение')}
                          >
                            <Icon name="trash" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="plan-controls">
                    <label className="plan-ctrl">
                      <span>{t('Sets', 'Подходы')}</span>
                      <select
                        className="input"
                        value={item.sets}
                        onChange={(e) => updateItem(i, { sets: Number(e.target.value) })}
                      >
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="plan-ctrl">
                      <span className="row between" style={{ gap: 4 }}>
                        <span>{item.timed ? t('Hold (s)', 'Сек.') : t('Reps', 'Повторы')}</span>
                        <button
                          type="button"
                          style={{
                            border: 0,
                            background: 'none',
                            padding: 0,
                            fontSize: '0.72rem',
                            color: 'var(--accent)',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                          onClick={(e) => {
                            e.preventDefault()
                            const nextTimed = !item.timed
                            updateItem(i, {
                              timed: nextTimed || undefined,
                              repMin: nextTimed ? 30 : 10,
                              repMax: nextTimed ? 45 : 15,
                            })
                          }}
                        >
                          {item.timed ? t('→ reps', '→ повт.') : t('→ sec', '→ сек.')}
                        </button>
                      </span>
                      <div className="row" style={{ gap: 4 }}>
                        <NumberInput
                          min={1}
                          max={item.timed ? 600 : 100}
                          className="input num"
                          aria-label={item.timed ? t('Minimum seconds', 'Минимум секунд') : t('Minimum reps', 'Минимум повторов')}
                          value={item.repMin}
                          onChange={(repMin) => updateItem(i, { repMin })}
                          onBlur={() => orderReps(i)}
                        />
                        <span className="muted">–</span>
                        <NumberInput
                          min={1}
                          max={item.timed ? 600 : 100}
                          className="input num"
                          aria-label={item.timed ? t('Maximum seconds', 'Максимум секунд') : t('Maximum reps', 'Максимум повторов')}
                          value={item.repMax}
                          onChange={(repMax) => updateItem(i, { repMax })}
                          onBlur={() => orderReps(i)}
                        />
                      </div>
                    </div>
                    <label className="plan-ctrl">
                      <span>{t('Per', 'Режим')}</span>
                      <select
                        className="input"
                        value={item.per}
                        onChange={(e) => updateItem(i, { per: e.target.value as CustomPlanItem['per'] })}
                      >
                        <option value="">{t('Total', 'Всего')}</option>
                        <option value="side">{t('/ side', '/ сторону')}</option>
                        <option value="leg">{t('/ leg', '/ ногу')}</option>
                      </select>
                    </label>
                    <RestField value={item.rest} onChange={(rest) => updateItem(i, { rest })} />
                  </div>

                  <div className="row wrap" style={{ gap: 8 }}>
                    <div className="seg" role="group" aria-label={t('Load type', 'Тип нагрузки')}>
                      <button
                        type="button"
                        style={{ padding: '5px 10px', fontSize: '0.8rem' }}
                        aria-pressed={loadType === 'bodyweight'}
                        onClick={() => updateItem(i, { loadType: 'bodyweight', weight: undefined })}
                      >
                        {t('Bodyweight', 'Свой вес')}
                      </button>
                      <button
                        type="button"
                        style={{ padding: '5px 10px', fontSize: '0.8rem' }}
                        aria-pressed={loadType === 'band'}
                        onClick={() => updateItem(i, { loadType: 'band', weight: undefined, band: item.band ?? ex.band })}
                      >
                        {t('Band', 'Лента')}
                      </button>
                      <button
                        type="button"
                        style={{ padding: '5px 10px', fontSize: '0.8rem' }}
                        aria-pressed={loadType === 'weight'}
                        onClick={() => updateItem(i, { loadType: 'weight', weight: item.weight ?? 10, weightUnit: unit })}
                      >
                        {t('Weight', 'Вес')}
                      </button>
                    </div>
                    {loadType === 'bodyweight' ? (
                      <span className="tiny muted">{t('No external load', 'Без отягощения')}</span>
                    ) : loadType === 'band' ? (
                      <select
                        className="input plan-load"
                        style={{ padding: '6px 10px', fontSize: '0.85rem', borderRadius: 10 }}
                        aria-label={t('Band resistance', 'Жёсткость ленты')}
                        value={item.band ?? ex.band}
                        onChange={(e) => updateItem(i, { band: Number(e.target.value) as BandLevel })}
                      >
                        {BAND_LEVELS.map((b) => (
                          <option key={b.level} value={b.level}>
                            {bandLabelL(b.level, lang)} {t('band', 'лента')}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="row plan-load" style={{ gap: 6 }}>
                        <NumberInput
                          decimal
                          min={0.5}
                          max={1000}
                          className="input num grow"
                          style={{ padding: '6px 10px', fontSize: '0.85rem', borderRadius: 10 }}
                          aria-label={t('Target weight', 'Целевой вес')}
                          value={item.weight ?? 10}
                          onChange={(weight) => updateItem(i, { weight, weightUnit: unit })}
                        />
                        <select
                          className="input"
                          style={{ width: 82, padding: '6px 8px', fontSize: '0.85rem', borderRadius: 10 }}
                          aria-label={t('Weight unit', 'Единицы веса')}
                          value={unit}
                          onChange={(e) => {
                            const nextUnit = e.target.value as WeightUnit
                            updateItem(i, { weight: convertWeight(item.weight ?? 10, unit, nextUnit), weightUnit: nextUnit })
                          }}
                        >
                          <option value="kg">{unitLabel('kg', lang)}</option>
                          <option value="lb">{unitLabel('lb', lang)}</option>
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="stack">
        <h3>{t('Add exercises', 'Добавить упражнения')}</h3>
        <div className="search">
          <Icon name="search" />
          <input
            type="search"
            id="plan-ex-search"
            className="input"
            placeholder={t(
              `Search ${allExercises.length} exercises…`,
              `Поиск по ${allExercises.length} упражнениям…`,
            )}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPickerLimit(PICKER_PAGE)
            }}
          />
        </div>
        <div className="chips" role="group" aria-label={t('Filter by equipment', 'Фильтр по оборудованию')}>
          {(
            [
              ['all', t('All', 'Все')],
              ['resistance_band', t('Bands & Expanders', 'Ленты и эспандеры')],
              ['bodyweight', t('Bodyweight', 'Свой вес')],
              ['dumbbell', t('Dumbbell', 'Гантели')],
              ['barbell', t('Barbell', 'Штанга')],
              ['kettlebell', t('Kettlebell', 'Гиря')],
              ['stretching', t('Stretching', 'Растяжка')],
              ...(equipmentGroups.otherCount > 0 ? ([['other', t('Others', 'Другое')]] as const) : []),
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="chip"
              aria-pressed={equip === id}
              onClick={() => {
                setEquip(id)
                setPickerLimit(PICKER_PAGE)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          className="input"
          style={{ padding: '7px 10px', fontSize: '0.84rem' }}
          aria-label={t('Filter by equipment', 'Фильтр по оборудованию')}
          value={equip === 'stretching' ? 'all' : equip}
          onChange={(e) => {
            setEquip(e.target.value)
            setPickerLimit(PICKER_PAGE)
          }}
        >
          <option value="all">{t('All equipment', 'Всё оборудование')}</option>
          {equipmentGroups.options.map(([slug, n]) => (
            <option key={slug} value={slug}>
              {formatSlugL(slug, lang)} ({n})
            </option>
          ))}
          {equipmentGroups.otherCount > 0 && (
            <option value="other">{t(`Others (${equipmentGroups.otherCount})`, `Другое (${equipmentGroups.otherCount})`)}</option>
          )}
        </select>
        <div className="chips" role="group" aria-label={t('Filter exercises', 'Фильтр упражнений')}>
          <button
            type="button"
            className="chip"
            aria-pressed={group === 'All'}
            onClick={() => {
              setGroup('All')
              setPickerLimit(PICKER_PAGE)
            }}
          >
            {t('All muscles', 'Все мышцы')}
          </button>
          {MUSCLE_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              className="chip"
              aria-pressed={group === g.id}
              onClick={() => {
                setGroup(g.id)
                setPickerLimit(PICKER_PAGE)
              }}
            >
              {localizeGroup(g.id, lang, g.title, g.subtitle).title}
            </button>
          ))}
        </div>
        <div className="card list" style={{ maxHeight: 280, overflowY: 'auto' }}>
          {catalog.slice(0, pickerLimit).map((ex) => {
            const count = items.filter((x) => x.exerciseId === ex.id).length
            return (
              <PickRow
                key={String(ex.id)}
                id={`plan-add-${ex.id}`}
                exercise={ex}
                count={count}
                onAdd={() => addExercise(ex.id)}
                onDetails={() => setDetail({ id: ex.id, adding: true })}
              />
            )
          })}
          {catalog.length > pickerLimit && (
            <button
              type="button"
              className="list-item"
              style={{ justifyContent: 'center', fontWeight: 600, color: 'var(--accent)' }}
              onClick={() => setPickerLimit((n) => n + PICKER_PAGE)}
            >
              {t(
                `Show more (${pickerLimit} of ${catalog.length})`,
                `Показать ещё (${pickerLimit} из ${catalog.length})`,
              )}
            </button>
          )}
        </div>
      </section>

      <div className="row wrap" style={{ gap: 10 }}>
        <button
          type="button"
          className="btn btn-ghost btn-lg grow"
          id="plan-save"
          disabled={!canSave}
          onClick={() => onSave(buildPlan())}
        >
          {t('Save plan', 'Сохранить план')}
        </button>
        <button
          type="button"
          className="btn btn-primary btn-lg grow"
          id="plan-save-start"
          disabled={!canSave}
          onClick={() => onSaveAndStart(buildPlan())}
        >
          <Icon name="play" /> {t('Save & start', 'Сохранить и начать')}
        </button>
      </div>
      {initial && onDelete && (
        <button
          type="button"
          className="btn btn-danger btn-block"
          id="plan-delete"
          onClick={() => {
            if (window.confirm(t(`Delete custom plan "${initial.name}"?`, `Удалить план «${initial.name}»?`))) {
              onDelete(initial)
            }
          }}
        >
          <Icon name="trash" /> {t('Delete plan', 'Удалить план')}
        </button>
      )}
    </Sheet>
  )
}

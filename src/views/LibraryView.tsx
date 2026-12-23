import { useMemo, useState } from 'react'
import {
  CORE_COUNT,
  allCatalogUnified,
  allCoreUnified,
  buildEquipmentGroups,
  formatSlugL,
  matchesEquipmentFilter,
  useCatalog,
} from '../data/catalog'
import type { UnifiedExercise } from '../data/catalog'
import { MUSCLE_GROUPS } from '../data/exercises'
import type { MuscleGroup } from '../data/exercises'
import { ExerciseSheet } from '../components/ExerciseSheet'
import { Icon } from '../components/Icon'
import { localizeGroup, pluralExercises, useI18n } from '../lib/i18n'
import type { ExerciseId } from '../lib/types'

type GroupFilter = 'All' | MuscleGroup | 'NoAnchor'

const PAGE_SIZE = 30

export function LibraryView() {
  const { lang, t } = useI18n()
  const { items: catalogItems, loading } = useCatalog()
  const [equip, setEquip] = useState<string>('all')
  const [category, setCategory] = useState<string>('all')
  const [difficulty, setDifficulty] = useState<string>('all')
  const [filter, setFilter] = useState<GroupFilter>('All')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [detail, setDetail] = useState<ExerciseId | null>(null)

  const allExercises = useMemo<UnifiedExercise[]>(
    () => [...allCoreUnified(lang), ...allCatalogUnified(catalogItems, lang)],
    [catalogItems, lang],
  )

  const equipmentGroups = useMemo(() => buildEquipmentGroups(catalogItems), [catalogItems])

  const counts = useMemo(() => {
    let bodyweight = 0
    let bands = CORE_COUNT
    let dumbbell = 0
    let barbell = 0
    let kettlebell = 0
    let stretching = 0
    for (const c of catalogItems) {
      if (!c.equipment) bodyweight += 1
      if (c.equipment === 'resistance_band' || c.equipment === 'loop_band') bands += 1
      if (c.equipment === 'dumbbell') dumbbell += 1
      if (c.equipment === 'barbell') barbell += 1
      if (c.equipment === 'kettlebell') kettlebell += 1
      if (c.category === 'stretching') stretching += 1
    }
    return {
      total: CORE_COUNT + catalogItems.length,
      bodyweight,
      bands,
      dumbbell,
      barbell,
      kettlebell,
      stretching,
    }
  }, [catalogItems])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const numQ = q.replace('#', '').replace('№', '')
    return allExercises.filter((e) => {
      if (!matchesEquipmentFilter(e, equip, equipmentGroups.majorSlugs)) return false
      if (category !== 'all' && e.category !== category) return false
      if (difficulty !== 'all' && e.difficulty !== difficulty) return false
      if (filter === 'NoAnchor' && e.needsAnchor) return false
      if (filter !== 'All' && filter !== 'NoAnchor' && e.group !== filter) return false
      if (!q) return true
      return e.searchText.includes(q) || (typeof e.id === 'number' && String(e.id) === numQ)
    })
  }, [allExercises, equip, equipmentGroups.majorSlugs, category, difficulty, filter, query])

  const visible = useMemo(() => filtered.slice(0, limit), [filtered, limit])

  const grouped = useMemo(() => {
    return MUSCLE_GROUPS.map((g) => ({
      ...g,
      ...localizeGroup(g.id, lang, g.title, g.subtitle),
      items: visible.filter((e) => e.group === g.id),
    })).filter((g) => g.items.length > 0)
  }, [visible, lang])

  const selectEquip = (next: string) => {
    setEquip(next)
    setLimit(PAGE_SIZE)
  }

  const selectGroup = (next: GroupFilter) => {
    setFilter(next)
    setLimit(PAGE_SIZE)
  }

  return (
    <div className="page" id="page-library">
      <header className="page-head">
        <div>
          <span className="eyebrow">
            {loading ? t('Loading catalog…', 'Загрузка каталога…') : pluralExercises(counts.total, lang)}
          </span>
          <h1>{t('Exercise library', 'Каталог упражнений')}</h1>
        </div>
      </header>

      <div className="search">
        <Icon name="search" />
        <input
          type="search"
          id="library-search"
          className="input"
          placeholder={t(
            'Search exercise, muscle, equipment, or #number…',
            'Поиск по названию, мышце, оборудованию или номеру…',
          )}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(PAGE_SIZE)
          }}
        />
      </div>

      <div className="chips" role="group" aria-label={t('Quick equipment filter', 'Быстрый фильтр по оборудованию')}>
        <button type="button" className="chip" id="equip-all" aria-pressed={equip === 'all'} onClick={() => selectEquip('all')}>
          {t(`All (${counts.total})`, `Все (${counts.total})`)}
        </button>
        <button type="button" className="chip" id="equip-bands" aria-pressed={equip === 'resistance_band'} onClick={() => selectEquip('resistance_band')}>
          {t(`Bands & Expanders (${counts.bands})`, `Ленты и эспандеры (${counts.bands})`)}
        </button>
        <button type="button" className="chip" id="equip-bodyweight" aria-pressed={equip === 'bodyweight'} onClick={() => selectEquip('bodyweight')}>
          {t(`Bodyweight (${counts.bodyweight})`, `Свой вес (${counts.bodyweight})`)}
        </button>
        <button type="button" className="chip" id="equip-dumbbell" aria-pressed={equip === 'dumbbell'} onClick={() => selectEquip('dumbbell')}>
          {t(`Dumbbell (${counts.dumbbell})`, `Гантели (${counts.dumbbell})`)}
        </button>
        <button type="button" className="chip" id="equip-barbell" aria-pressed={equip === 'barbell'} onClick={() => selectEquip('barbell')}>
          {t(`Barbell (${counts.barbell})`, `Штанга (${counts.barbell})`)}
        </button>
        <button type="button" className="chip" id="equip-kettlebell" aria-pressed={equip === 'kettlebell'} onClick={() => selectEquip('kettlebell')}>
          {t(`Kettlebell (${counts.kettlebell})`, `Гиря (${counts.kettlebell})`)}
        </button>
        {equipmentGroups.otherCount > 0 && (
          <button type="button" className="chip" id="equip-other" aria-pressed={equip === 'other'} onClick={() => selectEquip('other')}>
            {t(`Others (${equipmentGroups.otherCount})`, `Другое (${equipmentGroups.otherCount})`)}
          </button>
        )}
      </div>

      <div className="library-selects">
        <select
          className="input"
          id="library-equipment-select"
          style={{ width: 'auto', minWidth: 165, padding: '7px 10px', fontSize: '0.84rem' }}
          aria-label={t('Filter by equipment', 'Фильтр по оборудованию')}
          value={equip}
          onChange={(e) => selectEquip(e.target.value)}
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

        <select
          className="input"
          id="library-category-select"
          style={{ width: 'auto', minWidth: 140, padding: '7px 10px', fontSize: '0.84rem' }}
          aria-label={t('Filter by category', 'Фильтр по категории')}
          value={category}
          onChange={(e) => {
            setCategory(e.target.value)
            setLimit(PAGE_SIZE)
          }}
        >
          <option value="all">{t('All categories', 'Все категории')}</option>
          <option value="strength">{t('Strength', 'Силовые')}</option>
          <option value="stretching">{t(`Stretching (${counts.stretching})`, `Растяжка (${counts.stretching})`)}</option>
          <option value="cardio">{t('Cardio', 'Кардио')}</option>
          <option value="olympic">{t('Olympic', 'Олимпийские')}</option>
          <option value="plyometrics">{t('Plyometrics', 'Плиометрика')}</option>
        </select>

        <select
          className="input"
          id="library-difficulty-select"
          style={{ width: 'auto', minWidth: 135, padding: '7px 10px', fontSize: '0.84rem' }}
          aria-label={t('Filter by difficulty', 'Фильтр по сложности')}
          value={difficulty}
          onChange={(e) => {
            setDifficulty(e.target.value)
            setLimit(PAGE_SIZE)
          }}
        >
          <option value="all">{t('Any difficulty', 'Любая сложность')}</option>
          <option value="beginner">{t('Beginner', 'Начинающий')}</option>
          <option value="intermediate">{t('Intermediate', 'Средний')}</option>
          <option value="advanced">{t('Advanced', 'Продвинутый')}</option>
        </select>
      </div>

      <div className="chips" role="group" aria-label={t('Filter by muscle group', 'Фильтр по группе мышц')}>
        <button type="button" className="chip" aria-pressed={filter === 'All'} onClick={() => selectGroup('All')}>
          {t('All muscles', 'Все мышцы')}
        </button>
        {MUSCLE_GROUPS.map((g) => {
          const lg = localizeGroup(g.id, lang, g.title, g.subtitle)
          return (
            <button
              key={g.id}
              type="button"
              className="chip"
              id={`filter-${g.id.toLowerCase()}`}
              aria-pressed={filter === g.id}
              onClick={() => selectGroup(g.id)}
            >
              {lg.title}
            </button>
          )
        })}
        <button
          type="button"
          className="chip"
          id="filter-no-anchor"
          aria-pressed={filter === 'NoAnchor'}
          onClick={() => selectGroup('NoAnchor')}
        >
          {t('No door anchor', 'Без якоря')}
        </button>
      </div>

      {grouped.length === 0 ? (
        <div className="card empty">
          <Icon name="search" />
          <p>
            {query
              ? t(`No exercises match “${query}”.`, `По запросу «${query}» ничего не найдено.`)
              : t('No exercises match this filter.', 'Нет упражнений по выбранному фильтру.')}
          </p>
        </div>
      ) : (
        <>
          {grouped.map((g) => (
            <section className="section" key={g.id}>
              <div className="group-title">
                <h2>{g.title}</h2>
                <span className="small muted">{g.subtitle}</span>
              </div>
              <div className="ex-grid">
                {g.items.map((ex) => (
                  <button
                    type="button"
                    key={String(ex.id)}
                    className="card card-link ex-card"
                    id={`ex-card-${ex.id}`}
                    onClick={() => setDetail(ex.id)}
                  >
                    <div className="ex-card-img">
                      <img src={ex.images[0]} alt={ex.name} loading="lazy" width={512} height={512} />
                      <span className="ex-num" data-core={ex.isCore}>{ex.isCore ? `#${ex.id}` : `MET ${ex.met.toFixed(1)}`}</span>
                    </div>
                    <div className="ex-card-body">
                      <h3>{ex.name}</h3>
                      {ex.focus && <div className="tiny muted">{ex.focus}</div>}
                      <div className="row wrap" style={{ gap: 5, marginTop: 2 }}>
                        <span className="tag tag-band">
                          {ex.equipmentIcon && <img src={ex.equipmentIcon} alt="" className="meta-icon" loading="lazy" />}
                          {ex.bandLabel}
                        </span>
                        {ex.needsAnchor && (
                          <span className="tag tag-info">
                            <Icon name="anchor" /> {t('Anchor', 'Якорь')}
                          </span>
                        )}
                        {ex.isNew && <span className="tag tag-accent">{t('New', 'Новое')}</span>}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ))}

          {filtered.length > visible.length && (
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <button
                type="button"
                className="btn btn-ghost"
                id="library-load-more"
                onClick={() => setLimit((n) => n + PAGE_SIZE)}
              >
                {t(
                  `Show more (${visible.length} of ${filtered.length})`,
                  `Показать ещё (${visible.length} из ${filtered.length})`,
                )}
              </button>
            </div>
          )}
        </>
      )}

      <p className="tiny muted" style={{ textAlign: 'center', marginTop: 8 }} id="repdb-attribution">
        {t('Exercise data by ', 'База упражнений: ')}
        <a href="https://repdb.co" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>
          RepDB (repdb.co)
        </a>
      </p>

      {detail !== null && <ExerciseSheet id={detail} onClose={() => setDetail(null)} />}
    </div>
  )
}

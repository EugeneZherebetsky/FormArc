import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { AuthSheet } from '../components/AuthSheet'
import { GoogleButton } from '../components/GoogleButton'
import { Icon } from '../components/Icon'
import { McpAccessCard } from '../components/McpAccessCard'
import { RoutineCards } from '../components/RoutineSheet'
import { Switch } from '../components/ui'
import { localizePhase, offlineText, unitLabel, useI18n } from '../lib/i18n'
import { todayISO, weekInfo } from '../lib/progress'
import { useStore } from '../lib/store'
import { syncApi } from '../lib/sync'
import { sounds, unlockAudio } from '../lib/timer'
import type { Language, SyncStatus, Theme } from '../lib/types'

const SYNC_LABELS: Record<SyncStatus, { en: string; ru: string; cls: string }> = {
  idle: { en: 'Local only', ru: 'Локально', cls: '' },
  syncing: { en: 'Syncing…', ru: 'Синхронизация…', cls: 'tag-info' },
  synced: { en: 'Synced', ru: 'Синхронизировано', cls: 'tag-band' },
  unauthorized: { en: 'Sign in needed', ru: 'Нужен вход', cls: 'tag-warn' },
  offline: { en: 'No connection', ru: 'Нет связи', cls: 'tag-warn' },
  error: { en: 'Sync error', ru: 'Ошибка синхр.', cls: 'tag-accent' },
}

export function SettingsView({ onToast }: { onToast: (msg: string) => void }) {
  const {
    user,
    googleAuthEnabled,
    settings,
    sessions,
    customPlans,
    tracking,
    syncStatus,
    syncError,
    lastSyncedAt,
    updateSettings,
    logout,
    guestWorkouts,
    addGuestWorkouts,
    syncNow,
    importData,
    resetAll,
    deleteAllData,
  } = useStore()
  const { lang, t } = useI18n()
  const [authModal, setAuthModal] = useState<'login' | 'register' | null>(null)
  const [legacy, setLegacy] = useState<{
    available: boolean
    sessions: number
    customPlans: number
    hasSettings: boolean
    requiresPassphrase: boolean
  } | null>(null)
  const [legacyPass, setLegacyPass] = useState('')
  const [claiming, setClaiming] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const info = weekInfo(settings.programStart)
  const phase = localizePhase(info.phase, lang)
  const badge = SYNC_LABELS[syncStatus]

  useEffect(() => {
    if (!user) return
    let cancelled = false
    void syncApi
      .legacyStatus()
      .then((res) => {
        if (!cancelled) setLegacy(res.available ? res : null)
      })
      .catch(() => {
        if (!cancelled) setLegacy(null)
      })
    return () => {
      cancelled = true
    }
  }, [user])

  const claimLegacy = async () => {
    setClaiming(true)
    try {
      const res = await syncApi.claimLegacy(legacyPass)
      setLegacy(null)
      setLegacyPass('')
      await syncNow()
      onToast(
        t(
          `Claimed ${res.claimedSessions} sessions & ${res.claimedPlans} plans into your account`,
          `Перенесено в аккаунт: ${res.claimedSessions} тренировок и ${res.claimedPlans} планов`,
        ),
      )
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('Could not claim legacy data', 'Не удалось перенести старые данные'))
    } finally {
      setClaiming(false)
    }
  }

  const exportJSON = () => {
    const payload = { version: 2, exportedAt: new Date().toISOString(), settings, sessions, customPlans, tracking: tracking.filter((x) => x.value !== null) }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `formarc-backup-${todayISO()}.json`
    a.click()
    URL.revokeObjectURL(url)
    onToast(t('Backup downloaded', 'Резервная копия скачана'))
  }

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const parsed = JSON.parse(await file.text())
      const { imported, dropped } = importData(parsed)
      onToast(
        dropped
          ? t(`Imported ${imported} workouts, skipped ${dropped} unreadable`, `Импортировано ${imported} тренировок, пропущено ${dropped}`)
          : t(`Imported ${imported} workouts`, `Импортировано тренировок: ${imported}`),
      )
    } catch (err) {
      onToast(
        err instanceof SyntaxError
          ? t('This file is not valid JSON.', 'Файл не является корректным JSON.')
          : err instanceof Error
            ? err.message
            : t('Could not read backup file', 'Не удалось прочитать файл копии'),
      )
    }
  }

  return (
    <div className="page" id="page-settings">
      <header className="page-head">
        <div>
          <span className="eyebrow">{t('Preferences', 'Параметры')}</span>
          <h1>{t('Settings', 'Настройки')}</h1>
        </div>
      </header>

      <section className="section">
        <h2>{t('Appearance & language', 'Оформление и язык')}</h2>
        <div className="card list">
          <div className="list-item between wrap">
            <div>
              <div style={{ fontWeight: 700 }}>{t('Language', 'Язык')}</div>
              <div className="small muted">{t('Interface, exercises, and training guide', 'Интерфейс, упражнения и руководство')}</div>
            </div>
            <div className="seg" role="group" aria-label={t('Language', 'Язык')}>
              {([
                { id: 'en', label: 'English' },
                { id: 'ru', label: 'Русский' },
              ] as { id: Language; label: string }[]).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  id={`setting-lang-${l.id}`}
                  aria-pressed={lang === l.id}
                  onClick={() => updateSettings({ lang: l.id })}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          <div className="list-item between wrap">
            <div>
              <div style={{ fontWeight: 700 }}>{t('Theme', 'Тема оформления')}</div>
              <div className="small muted">{t('Light, dark, or match your device', 'Светлая, тёмная или как на устройстве')}</div>
            </div>
            <div className="seg" role="group" aria-label={t('Theme', 'Тема оформления')}>
              {([
                { id: 'light', en: 'Light', ru: 'Светлая' },
                { id: 'dark', en: 'Dark', ru: 'Тёмная' },
                { id: 'system', en: 'Auto', ru: 'Авто' },
              ] as { id: Theme; en: string; ru: string }[]).map((th) => (
                <button
                  key={th.id}
                  type="button"
                  id={`setting-theme-${th.id}`}
                  aria-pressed={settings.theme === th.id}
                  onClick={() => updateSettings({ theme: th.id })}
                >
                  {lang === 'ru' ? th.ru : th.en}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>{t('Account & cloud sync', 'Аккаунт и облачная синхронизация')}</h2>
          <span className={`tag ${badge.cls}`} id="sync-status-badge">
            <Icon name="cloud" /> {lang === 'ru' ? badge.ru : badge.en}
          </span>
        </div>

        <div className="card card-pad stack">
          {user ? (
            <>
              <div className="row between wrap" style={{ gap: 12 }}>
                <div className="row">
                  <span className="w-badge" data-w="Custom">
                    {user.displayName.slice(0, 1).toUpperCase()}
                  </span>
                  <div>
                    <div className="row wrap" style={{ gap: 6 }}>
                      <span style={{ fontWeight: 750 }} id="account-display-name">
                        {user.displayName}
                      </span>
                      {user.hasGoogle && <span className="tag tag-info">Google</span>}
                    </div>
                    <div className="small muted" id="account-username">
                      @{user.username}
                      {user.email ? ` · ${user.email}` : ''}
                    </div>
                  </div>
                </div>
                <div className="row wrap" style={{ gap: 8 }}>
                  {googleAuthEnabled && !user.hasGoogle && (
                    <GoogleButton
                      id="settings-link-google"
                      compact
                      label={t('Link Google', 'Привязать Google')}
                    />
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    id="sync-now"
                    disabled={syncStatus === 'syncing'}
                    onClick={() => void syncNow().then((r) => onToast(r.message))}
                  >
                    {t('Sync now', 'Синхронизировать')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    id="auth-logout"
                    onClick={() =>
                      void logout().then(() => {
                        onToast(t('Signed out', 'Вы вышли из аккаунта'))
                      })
                    }
                  >
                    {t('Sign out', 'Выйти')}
                  </button>
                </div>
              </div>
              {syncStatus === 'offline' && <div className="tiny muted">{offlineText(t)}</div>}
              {guestWorkouts.length > 0 && (
                <div className="callout callout-info" style={{ flexDirection: 'column', gap: 10 }} id="guest-workouts-box">
                  <span>
                    {t(
                      `Workouts on this device that are not in your account: ${guestWorkouts.length}. They were saved while you were signed out or had no connection.`,
                      `Тренировки на этом устройстве, которых нет в аккаунте: ${guestWorkouts.length}. Они сохранены без входа или без связи.`,
                    )}
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    id="add-guest-workouts"
                    disabled={syncStatus === 'syncing'}
                    onClick={() =>
                      void addGuestWorkouts().then((r) => onToast(r.ok ? t('Added to your account', 'Добавлено в аккаунт') : r.message))
                    }
                  >
                    {t('Add to my account', 'Добавить в мой аккаунт')}
                  </button>
                </div>
              )}
              {syncError && (
                <div className="tiny" style={{ color: 'var(--danger)', fontWeight: 600 }} id="sync-error">
                  {syncError}
                </div>
              )}
              {lastSyncedAt && (
                <div className="tiny muted">
                  {t('Last synced at', 'Последняя синхронизация:')} {new Date(lastSyncedAt).toLocaleTimeString(lang === 'ru' ? 'ru-RU' : 'en-US')}
                </div>
              )}
              {legacy && (
                <div className="callout callout-info" style={{ flexDirection: 'column', gap: 10 }} id="legacy-claim-box">
                  <div className="row">
                    <Icon name="download" />
                    <span>
                      <b>{t('Previous cloud data found:', 'Найдены прежние облачные данные:')}</b>{' '}
                      {t(
                        `${legacy.sessions} sessions, ${legacy.customPlans} custom plans${legacy.hasSettings ? ', and saved settings' : ''} from before multi-user accounts.`,
                        `${legacy.sessions} тренировок, ${legacy.customPlans} планов${legacy.hasSettings ? ' и настройки' : ''} до перехода на аккаунты.`,
                      )}
                    </span>
                  </div>
                  <div className="row wrap" style={{ gap: 8 }}>
                    {legacy.requiresPassphrase && (
                      <input
                        type="password"
                        id="legacy-passphrase"
                        className="input grow"
                        placeholder={t('Enter previous SYNC_SECRET passphrase…', 'Введите прежний пароль SYNC_SECRET…')}
                        value={legacyPass}
                        onChange={(e) => setLegacyPass(e.target.value)}
                      />
                    )}
                    <button
                      type="button"
                      className="btn btn-primary"
                      id="claim-legacy"
                      disabled={claiming || (legacy.requiresPassphrase && !legacyPass.trim())}
                      onClick={() => void claimLegacy()}
                    >
                      {claiming ? t('Claiming…', 'Переносим…') : t('Claim into my account', 'Перенести в мой аккаунт')}
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <p className="small muted">
                {t(
                  'Sign in or create a free personal account to save your workout history and custom plans privately in the cloud, separate from other users.',
                  'Войдите или создайте личный аккаунт, чтобы приватно хранить историю тренировок и свои планы в облаке отдельно от других пользователей.',
                )}
              </p>
              <div className="row wrap">
                {googleAuthEnabled && (
                  <GoogleButton
                    id="settings-google-sign-in"
                    label={t('Continue with Google', 'Войти через Google')}
                  />
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  id="settings-sign-in"
                  onClick={() => setAuthModal('login')}
                >
                  <Icon name="user" /> {t('Sign in', 'Войти')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  id="settings-register"
                  onClick={() => setAuthModal('register')}
                >
                  {t('Create account', 'Создать аккаунт')}
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      {user && <McpAccessCard onToast={onToast} />}

      <section className="section">
        <h2>{t('Program & gear', 'Программа и инвентарь')}</h2>
        <div className="card list">
          <div className="list-item between">
            <div>
              <div style={{ fontWeight: 700 }}>{t('Door anchor', 'Дверной якорь')}</div>
              <div className="small muted">
                {t(
                  'Turn off to auto-swap Face Pull (#9 → #5) and show no-anchor tips',
                  'Выключите, чтобы заменить тягу к лицу (№9 → №5) и показывать варианты без якоря',
                )}
              </div>
            </div>
            <Switch
              id="setting-anchor"
              checked={settings.hasDoorAnchor}
              onChange={(v) => updateSettings({ hasDoorAnchor: v })}
              label={t('I have a door anchor', 'У меня есть дверной якорь')}
            />
          </div>

          <div className="list-item between wrap">
            <div>
              <div style={{ fontWeight: 700 }}>{t('Program start date', 'Дата старта программы')}</div>
              <div className="small muted">
                {t(`Currently Week ${info.week} (${phase.name} phase)`, `Сейчас неделя ${info.week} (фаза «${phase.name}»)`)}
              </div>
            </div>
            <input
              type="date"
              id="setting-start"
              className="input"
              style={{ width: 'auto' }}
              value={settings.programStart ?? ''}
              onChange={(e) => updateSettings({ programStart: e.target.value || null })}
            />
          </div>

          <div className="list-item between wrap">
            <div>
              <div style={{ fontWeight: 700 }}>{t('Default rest adjustment', 'Поправка времени отдыха')}</div>
              <div className="small muted">
                {t(
                  `Added to every rest timer (${settings.restOffset >= 0 ? `+${settings.restOffset}` : settings.restOffset} s)`,
                  `Добавляется к каждому таймеру отдыха (${settings.restOffset >= 0 ? `+${settings.restOffset}` : settings.restOffset} с)`,
                )}
              </div>
            </div>
            <div className="seg" role="group" aria-label={t('Rest adjustment', 'Поправка отдыха')}>
              {[-15, 0, 15, 30].map((v) => (
                <button
                  key={v}
                  type="button"
                  id={`rest-offset-${v}`}
                  aria-pressed={settings.restOffset === v}
                  onClick={() => updateSettings({ restOffset: v })}
                >
                  {v === 0 ? t('Std', 'Станд.') : v > 0 ? `+${v}${t('s', 'с')}` : `${v}${t('s', 'с')}`}
                </button>
              ))}
            </div>
          </div>

          <div className="list-item between wrap">
            <div>
              <div style={{ fontWeight: 700 }}>{t('Weight unit', 'Единицы веса')}</div>
              <div className="small muted">
                {t('Default unit when logging weights instead of band resistance', 'Единицы по умолчанию при записи весов вместо ленты')}
              </div>
            </div>
            <div className="seg" role="group" aria-label={t('Weight unit', 'Единицы веса')}>
              {(['kg', 'lb'] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  id={`weight-unit-${u}`}
                  aria-pressed={settings.weightUnit === u}
                  onClick={() => updateSettings({ weightUnit: u })}
                >
                  {unitLabel(u, lang)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <h2>{t('Timers & workout', 'Таймеры и тренировка')}</h2>
        <div className="card list">
          <div className="list-item between">
            <div>
              <div style={{ fontWeight: 700 }}>{t('Sound cues', 'Звуковые сигналы')}</div>
              <div className="small muted">{t('3-2-1 countdown beeps and finish chime', 'Отсчёт 3-2-1 и сигнал окончания отдыха')}</div>
            </div>
            <div className="row">
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => {
                  unlockAudio()
                  sounds.done()
                }}
                id="test-sound"
              >
                <Icon name="sound" /> {t('Test', 'Тест')}
              </button>
              <Switch id="setting-sound" checked={settings.sound} onChange={(v) => updateSettings({ sound: v })} label={t('Sound cues', 'Звуковые сигналы')} />
            </div>
          </div>

          <div className="list-item between">
            <div>
              <div style={{ fontWeight: 700 }}>{t('Vibration', 'Вибрация')}</div>
              <div className="small muted">{t('Haptic buzz when rest ends (on supported devices)', 'Вибросигнал по окончании отдыха (если поддерживается)')}</div>
            </div>
            <Switch id="setting-vibe" checked={settings.vibration} onChange={(v) => updateSettings({ vibration: v })} label={t('Vibration', 'Вибрация')} />
          </div>

          <div className="list-item between">
            <div>
              <div style={{ fontWeight: 700 }}>{t('Keep screen awake', 'Не выключать экран')}</div>
              <div className="small muted">{t('Prevent screen lock while a session is running', 'Экран не гаснет во время тренировки')}</div>
            </div>
            <Switch id="setting-awake" checked={settings.keepAwake} onChange={(v) => updateSettings({ keepAwake: v })} label={t('Keep screen awake', 'Не выключать экран')} />
          </div>

          <div className="list-item between">
            <div>
              <div style={{ fontWeight: 700 }}>{t('Pre-workout safety check', 'Проверка безопасности')}</div>
              <div className="small muted">{t('Quick band inspection reminder before warm-up', 'Краткая памятка перед разминкой')}</div>
            </div>
            <Switch
              id="setting-safety"
              checked={settings.showSafetyCheck}
              onChange={(v) => updateSettings({ showSafetyCheck: v })}
              label={t('Pre-workout safety check', 'Проверка безопасности')}
            />
          </div>
        </div>
      </section>

      <section className="section">
        <h2>{t('Warm-up & cool-down', 'Разминка и заминка')}</h2>
        <p className="small muted">{t('Used in every workout.', 'Используются в каждой тренировке.')}</p>
        <RoutineCards />
      </section>

      <section className="section">
        <h2>{t('Your data', 'Ваши данные')}</h2>
        <p className="small muted">
          {t(
            'Data is cached locally for offline use and synced privately to your account when signed in. Export a JSON backup anytime.',
            'Данные сохраняются локально для офлайн-работы и синхронизируются с аккаунтом при входе. Вы всегда можете скачать JSON-копию.',
          )}
        </p>
        <div className="row wrap">
          <button type="button" className="btn btn-ghost" onClick={exportJSON} id="export-data">
            <Icon name="download" /> {t('Export JSON', 'Экспорт JSON')}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()} id="import-data">
            <Icon name="upload" /> {t('Import JSON', 'Импорт JSON')}
          </button>
          <input ref={fileRef} type="file" accept="application/json" className="sr-only" onChange={onFile} />
        </div>
        <div>
          <button
            type="button"
            className="btn btn-danger"
            id="reset-data"
            onClick={() => {
              if (
                window.confirm(
                  t(
                    'Erase all local workouts, custom plans, programs and body data, and reset settings on this device?',
                    'Удалить все локальные тренировки, свои планы, программы и замеры и сбросить настройки на этом устройстве?',
                  ),
                )
              ) {
                resetAll()
                onToast(t('Local data cleared', 'Локальные данные очищены'))
              }
            }}
          >
            <Icon name="trash" /> {user ? t('Clear this device only', 'Очистить только это устройство') : t('Clear local data', 'Очистить локальные данные')}
          </button>
          {user && (
            <>
              <p className="small muted" style={{ margin: '8px 0' }}>
                {t(
                  'Clearing this device keeps your account data, and it comes back at the next sync.',
                  'При очистке устройства данные аккаунта сохраняются и вернутся при следующей синхронизации.',
                )}
              </p>
              <button
                type="button"
                className="btn btn-danger"
                id="delete-account-data"
                onClick={() => {
                  if (
                    window.confirm(
                      t(
                        'Permanently delete all workouts, custom plans, programs, body data and your schedule, and reset settings, in your account and on every synced device? Only your language and theme are kept. This cannot be undone.',
                        'Навсегда удалить все тренировки, планы, программы, замеры и расписание и сбросить настройки в аккаунте и на всех устройствах? Сохранятся только язык и тема. Это нельзя отменить.',
                      ),
                    )
                  ) {
                    void deleteAllData().then((ok) =>
                      onToast(
                        ok
                          ? t('All workout data deleted', 'Все данные тренировок удалены')
                          : t('Could not delete your data. Nothing was changed on this device.', 'Не удалось удалить данные. На этом устройстве ничего не изменено.'),
                      ),
                    )
                  }
                }}
              >
                <Icon name="trash" /> {t('Delete all my data', 'Удалить все мои данные')}
              </button>
            </>
          )}
        </div>
      </section>

      <section className="card card-pad stack" id="about-credits">
        <h3>{t('About & credits', 'О приложении')}</h3>
        <p className="small muted">
          {t('Exercise data by ', 'База упражнений: ')}
          <a href="https://repdb.co" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)', fontWeight: 600 }}>
            RepDB (repdb.co)
          </a>
          {t(
            ' (Free Tier: 728 exercises, 1,231 flat WebP illustrations, 29 muscle icons, 64 equipment icons, and MET values — 100% self-hosted) alongside 16 unique Full-Body Resistance Band Guide exercises.',
            ' (бесплатная редакция: 728 упражнений, 1 231 иллюстрация WebP, 29 иконок мышц, 64 иконки оборудования и MET для расчёта калорий — полностью локально) вместе с 16 уникальными базовыми упражнениями с резиновой лентой.',
          )}
        </p>
      </section>

      {authModal && <AuthSheet initialMode={authModal} onClose={() => setAuthModal(null)} onSuccess={onToast} />}
    </div>
  )
}

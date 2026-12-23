import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { COOL_DOWN, WARM_UP } from './data/program'
import { Icon } from './components/Icon'
import type { IconName } from './components/Icon'
import { StoreProvider } from './lib/StoreProvider'
import { reloadApp, useUpdateReady } from './lib/appUpdate'
import { useI18n } from './lib/i18n'
import { useOfflinePictures } from './lib/offlinePictures'
import { createCustomSession, createSession } from './lib/session'
import { useStore } from './lib/store'
import { unlockAudio } from './lib/timer'
import type { CustomPlan, WorkoutId } from './lib/types'
import { SessionView } from './session/SessionView'
import { HomeView } from './views/HomeView'

// The first screen and a workout open at once. The other screens load right after them.
const screens = {
  guide: () => import('./views/GuideView').then((m) => ({ default: m.GuideView })),
  history: () => import('./views/HistoryView').then((m) => ({ default: m.HistoryView })),
  library: () => import('./views/LibraryView').then((m) => ({ default: m.LibraryView })),
  report: () => import('./views/ReportView').then((m) => ({ default: m.ReportView })),
  settings: () => import('./views/SettingsView').then((m) => ({ default: m.SettingsView })),
}
const GuideView = lazy(screens.guide)
const HistoryView = lazy(screens.history)
const LibraryView = lazy(screens.library)
const ReportView = lazy(screens.report)
const SettingsView = lazy(screens.settings)

type Tab = 'home' | 'library' | 'history' | 'guide' | 'settings'

const NAV: { id: Tab; en: string; ru: string; icon: IconName }[] = [
  { id: 'home', en: 'Train', ru: 'Тренировка', icon: 'home' },
  { id: 'library', en: 'Exercises', ru: 'Упражнения', icon: 'library' },
  { id: 'history', en: 'History', ru: 'История', icon: 'calendar' },
  { id: 'guide', en: 'Guide', ru: 'Гид', icon: 'book' },
  { id: 'settings', en: 'Settings', ru: 'Настройки', icon: 'settings' },
]

function resolveTheme(pref: 'light' | 'dark' | 'system'): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function initialAuthToast(lang: 'en' | 'ru'): string | null {
  const params = new URLSearchParams(window.location.search)
  const authError = params.get('auth_error')
  const authStatus = params.get('auth')
  if (!authError && !authStatus) return null
  const messages: Record<string, [string, string]> = {
    google_created: ['Welcome! Signed in with Google', 'Добро пожаловать! Вход через Google выполнен'],
    google_linked: ['Google account linked', 'Аккаунт Google привязан'],
    google_cancelled: ['Google sign-in cancelled', 'Вход через Google отменён'],
    google_already_linked: ['That Google account is already linked to another user.', 'Этот аккаунт Google уже привязан к другому пользователю.'],
    google_state_invalid: ['Sign-in session expired. Please try again.', 'Сессия входа истекла. Попробуйте ещё раз.'],
    google_not_configured: ['Google sign-in is not configured on this server.', 'Вход через Google не настроен на сервере.'],
  }
  const pair = messages[authError ?? authStatus ?? '']
  if (pair) return lang === 'ru' ? pair[1] : pair[0]
  return lang === 'ru' ? 'Не удалось войти через Google. Попробуйте ещё раз.' : 'Google sign-in failed. Please try again.'
}

function AppShell() {
  const { authLoading, settings, sessions, customPlans, active, setActive, updateSettings } = useStore()
  const { lang, t } = useI18n()
  const [tab, setTab] = useState<Tab>('home')
  const [sessionOpen, setSessionOpen] = useState(false)
  const [report, setReport] = useState<{ programId: string | null } | null>(null)
  const [toast, setToast] = useState<string | null>(() => initialAuthToast(lang))
  const [effectiveTheme, setEffectiveTheme] = useState<'light' | 'dark'>(() => resolveTheme(settings.theme))

  // Sync theme attribute, meta theme-color, and html lang attribute
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const next = resolveTheme(settings.theme)
      setEffectiveTheme(next)
      document.documentElement.dataset.theme = next
      const meta = document.querySelector('meta[name="theme-color"]')
      if (meta) meta.setAttribute('content', next === 'dark' ? '#12161e' : '#f2f4f8')
    }
    apply()
    if (settings.theme !== 'system') return
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [settings.theme])

  useEffect(() => {
    document.documentElement.lang = lang
    document.title = lang === 'ru' ? 'FormArc — Тренировки, сила и мобильность' : 'FormArc — Strength, Mobility & Workout Tracker'
  }, [lang])

  const updateReady = useUpdateReady()
  useOfflinePictures(customPlans, settings)

  // Load the other screens before they are needed, so that a lost connection can't keep one from opening.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const load of Object.values(screens)) void load().catch(() => undefined)
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [])

  // Every tab opens at its top, not at the scroll position of the tab before it.
  // The braces matter: newer browsers return a promise here, which React would call as a cleanup function.
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [tab])

  const showToast = useCallback((msg: string) => {
    setToast(msg)
  }, [])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(id)
  }, [toast])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (!params.has('auth_error') && !params.has('auth')) return
    params.delete('auth_error')
    params.delete('auth')
    const clean = params.toString()
    window.history.replaceState({}, '', `${window.location.pathname}${clean ? `?${clean}` : ''}${window.location.hash}`)
  }, [])

  const toggleLanguage = () => updateSettings({ lang: lang === 'en' ? 'ru' : 'en' })
  const toggleTheme = () => updateSettings({ theme: effectiveTheme === 'dark' ? 'light' : 'dark' })

  const startWorkout = (w: WorkoutId) => {
    unlockAudio()
    if (active && active.workout !== w) {
      const label = active.planName ?? t(`Workout ${active.workout}`, `Тренировка ${active.workout}`)
      if (
        !window.confirm(
          t(
            `You already have ${label} in progress. Replace it with Workout ${w}?`,
            `У вас уже идёт «${label}». Заменить её на тренировку ${w}?`,
          ),
        )
      ) {
        return
      }
    }
    if (!active || active.workout !== w) {
      setActive(createSession(w, sessions, settings, WARM_UP.length, COOL_DOWN.length))
    }
    setSessionOpen(true)
  }

  const startCustomPlan = (plan: CustomPlan) => {
    unlockAudio()
    if (active && active.planId !== plan.id) {
      const label = active.planName ?? t(`Workout ${active.workout}`, `Тренировка ${active.workout}`)
      if (
        !window.confirm(
          t(
            `You already have ${label} in progress. Replace it with ${plan.name}?`,
            `У вас уже идёт «${label}». Заменить её на «${plan.name}»?`,
          ),
        )
      ) {
        return
      }
    }
    if (!active || active.planId !== plan.id) {
      setActive(createCustomSession(plan, sessions, settings, WARM_UP.length, COOL_DOWN.length))
    }
    setSessionOpen(true)
  }

  // The report replaces the whole app, so that printing the page prints only the report.
  if (report) {
    return (
      <Suspense fallback={null}>
        <ReportView programId={report.programId} onClose={() => setReport(null)} />
      </Suspense>
    )
  }

  return (
    <div className="app">
      <nav className="nav" aria-label={t('Main navigation', 'Основная навигация')}>
        <div className="nav-brand">
          <span className="logo">
            <Icon name="band" />
          </span>
          <span>FormArc</span>
        </div>
        {NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            className="nav-btn"
            id={`nav-${item.id}`}
            aria-current={tab === item.id ? 'page' : undefined}
            onClick={() => setTab(item.id)}
          >
            <Icon name={item.icon} />
            <span>{lang === 'ru' ? item.ru : item.en}</span>
          </button>
        ))}

        <div className="nav-tools">
          <button
            type="button"
            className="tool-pill"
            id="quick-lang"
            onClick={toggleLanguage}
            title={t('Switch language', 'Сменить язык')}
            aria-label={t('Switch language', 'Сменить язык')}
          >
            {lang === 'en' ? 'RU' : 'EN'}
          </button>
          <button
            type="button"
            className="tool-pill"
            id="quick-theme"
            onClick={toggleTheme}
            title={effectiveTheme === 'dark' ? t('Switch to light theme', 'Светлая тема') : t('Switch to dark theme', 'Тёмная тема')}
            aria-label={effectiveTheme === 'dark' ? t('Switch to light theme', 'Светлая тема') : t('Switch to dark theme', 'Тёмная тема')}
          >
            <Icon name={effectiveTheme === 'dark' ? 'sun' : 'moon'} />
            <span>{effectiveTheme === 'dark' ? t('Light', 'Светлая') : t('Dark', 'Тёмная')}</span>
          </button>
        </div>
      </nav>

      <main className="main">
        <div className="mobile-tools">
          <button
            type="button"
            className="tool-pill"
            id="mobile-lang"
            onClick={toggleLanguage}
            aria-label={t('Switch language', 'Сменить язык')}
          >
            {lang === 'en' ? 'RU' : 'EN'}
          </button>
          <button
            type="button"
            className="tool-pill"
            id="mobile-theme"
            onClick={toggleTheme}
            aria-label={effectiveTheme === 'dark' ? t('Switch to light theme', 'Светлая тема') : t('Switch to dark theme', 'Тёмная тема')}
          >
            <Icon name={effectiveTheme === 'dark' ? 'sun' : 'moon'} />
          </button>
        </div>

        {updateReady && !sessionOpen && (
          <div className="card card-pad row between wrap" id="update-ready" role="status" style={{ gap: 8, marginBottom: 12 }}>
            <span>{t('A new version of FormArc is ready.', 'Готова новая версия FormArc.')}</span>
            <button type="button" className="btn btn-primary" id="update-now" onClick={reloadApp}>
              {t('Update', 'Обновить')}
            </button>
          </div>
        )}

        {authLoading ? (
          <div className="page" style={{ paddingTop: 40, textAlign: 'center' }} id="auth-loading">
            <p className="muted">{t('Loading your account…', 'Загружаем аккаунт…')}</p>
          </div>
        ) : (
          <Suspense fallback={null}>
            {tab === 'home' && (
              <HomeView
                onStart={startWorkout}
                onStartCustom={startCustomPlan}
                onResume={() => setSessionOpen(true)}
                onToast={showToast}
                onReport={(programId) => setReport({ programId })}
              />
            )}
            {tab === 'library' && <LibraryView />}
            {tab === 'history' && <HistoryView onReport={() => setReport({ programId: null })} />}
            {tab === 'guide' && <GuideView />}
            {tab === 'settings' && <SettingsView onToast={showToast} />}
          </Suspense>
        )}
      </main>

      {!authLoading && active && sessionOpen && <SessionView onMinimize={() => setSessionOpen(false)} />}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <AppShell />
    </StoreProvider>
  )
}

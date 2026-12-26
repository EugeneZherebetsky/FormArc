import { useEffect, useState } from 'react'
import { useI18n } from '../lib/i18n'
import { syncApi } from '../lib/sync'
import type { ApiTokenItem } from '../lib/sync'
import { Icon } from './Icon'

export function McpAccessCard({ onToast }: { onToast: (msg: string) => void }) {
  const { lang, t } = useI18n()
  const [tokens, setTokens] = useState<ApiTokenItem[]>([])
  const [loading, setLoading] = useState(true)
  const [label, setLabel] = useState('')
  const [scope, setScope] = useState<'read' | 'read,write'>('read')
  const [creating, setCreating] = useState(false)
  const [createdToken, setCreatedToken] = useState<string | null>(null)

  // The iPhone app opens these screens from the phone, so its own address is not the server's.
  const origin = window.location.protocol.startsWith('http') ? window.location.origin : 'https://fit.ezherebetskii.com'
  const mcpUrl = `${origin}/mcp`

  useEffect(() => {
    let cancelled = false
    void syncApi
      .listTokens()
      .then((res) => {
        if (!cancelled) {
          setTokens(res.tokens)
          setLoading(false)
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const copyText = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text)
      onToast(msg)
    } catch {
      onToast(t('Could not copy to clipboard', 'Не удалось скопировать'))
    }
  }

  const create = async () => {
    setCreating(true)
    try {
      const res = await syncApi.createToken(label.trim() || t('AI Assistant', 'ИИ-ассистент'), scope)
      setTokens((prev) => [res.item, ...prev])
      setCreatedToken(res.token)
      setLabel('')
      onToast(t('API token created', 'Токен создан'))
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('Could not create token', 'Не удалось создать токен'))
    } finally {
      setCreating(false)
    }
  }

  const revoke = async (item: ApiTokenItem) => {
    if (!window.confirm(t(`Revoke token "${item.label}"? Bots using it will lose access immediately.`, `Отозвать токен «${item.label}»? Боты с этим токеном сразу потеряют доступ.`))) {
      return
    }
    try {
      await syncApi.revokeToken(item.id)
      setTokens((prev) => prev.filter((x) => x.id !== item.id))
      onToast(t('Token revoked', 'Токен отозван'))
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('Could not revoke token', 'Не удалось отозвать токен'))
    }
  }

  const mcpConfigSnippet = (token: string) =>
    JSON.stringify(
      {
        mcpServers: {
          formarc: {
            url: mcpUrl,
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        },
      },
      null,
      2,
    )

  return (
    <section className="section" id="settings-mcp">
      <div className="section-head">
        <h2>{t('MCP & bot access', 'Доступ для ИИ и ботов (MCP)')}</h2>
        <span className="tag num">{tokens.length} / 10</span>
      </div>

      <div className="card card-pad stack">
        <p className="small muted">
          {t(
            'Connect AI assistants or bots (Claude, Antigravity, Cursor, Telegram) to read your workout history, progress, plans, programs, body data, and schedule — or optionally build plans, schedule workouts, and log body data for you.',
            'Подключите ИИ-ассистентов или ботов (Claude, Antigravity, Cursor, Telegram) для чтения истории тренировок, прогресса, планов, программ, данных тела и расписания — или создания планов, расписания и записи данных тела.',
          )}
        </p>

        <div className="row between wrap" style={{ gap: 8, background: 'var(--bg-deep)', padding: '8px 12px', borderRadius: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div className="tiny muted">{t('MCP Endpoint (Streamable HTTP)', 'Адрес MCP (Streamable HTTP)')}</div>
            <code style={{ fontSize: '0.82rem', wordBreak: 'break-all' }} id="mcp-endpoint-url">
              {mcpUrl}
            </code>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ minHeight: 32, padding: '0 10px', fontSize: '0.8rem' }}
            onClick={() => void copyText(mcpUrl, t('MCP URL copied', 'Адрес MCP скопирован'))}
          >
            {t('Copy URL', 'Копировать')}
          </button>
        </div>

        <div className="row wrap" style={{ gap: 8 }}>
          <input
            type="text"
            className="input grow"
            id="mcp-token-label"
            maxLength={48}
            placeholder={t('Token label (e.g. Claude Desktop, Coach Bot)', 'Название токена (напр. Claude, Бот-тренер)')}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <div className="seg" role="group" aria-label={t('Token permissions', 'Права токена')}>
            <button
              type="button"
              id="mcp-scope-read"
              aria-pressed={scope === 'read'}
              onClick={() => setScope('read')}
            >
              {t('Read-only', 'Только чтение')}
            </button>
            <button
              type="button"
              id="mcp-scope-write"
              aria-pressed={scope === 'read,write'}
              onClick={() => setScope('read,write')}
            >
              {t('Read & Write', 'Чтение и запись')}
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            id="mcp-token-create"
            disabled={creating || tokens.length >= 10}
            onClick={() => void create()}
          >
            <Icon name="plus" /> {creating ? t('Creating…', 'Создаём…') : t('Create token', 'Создать токен')}
          </button>
        </div>

        {createdToken && (
          <div className="callout callout-band" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }} id="mcp-created-token">
            <div className="small">
              <b>{t('Copy your token now — it won’t be shown again:', 'Скопируйте токен сейчас — повторно он не покажется:')}</b>
            </div>
            <code style={{ fontSize: '0.82rem', wordBreak: 'break-all', background: 'var(--surface)', padding: '8px 10px', borderRadius: 8 }}>
              {createdToken}
            </code>
            <div className="row wrap" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ minHeight: 34, padding: '0 12px', fontSize: '0.82rem' }}
                onClick={() => void copyText(createdToken, t('Token copied', 'Токен скопирован'))}
              >
                {t('Copy token', 'Копировать токен')}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ minHeight: 34, padding: '0 12px', fontSize: '0.82rem' }}
                onClick={() => void copyText(mcpConfigSnippet(createdToken), t('MCP JSON config copied', 'Конфиг MCP скопирован'))}
              >
                {t('Copy MCP JSON config', 'Копировать MCP JSON')}
              </button>
              <button
                type="button"
                className="btn btn-quiet"
                style={{ minHeight: 34, padding: '0 10px', fontSize: '0.82rem' }}
                onClick={() => setCreatedToken(null)}
              >
                {t('Dismiss', 'Скрыть')}
              </button>
            </div>
          </div>
        )}

        {!loading && tokens.length > 0 && (
          <div className="list" style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 6 }}>
            {tokens.map((tok) => {
              const hasWrite = tok.scopes.includes('write')
              return (
                <div className="list-item wrap" key={tok.id} style={{ padding: '10px 0', gap: 10 }}>
                  <div className="grow">
                    <div className="row wrap" style={{ gap: 6 }}>
                      <span style={{ fontWeight: 700 }}>{tok.label}</span>
                      <span className={`tag ${hasWrite ? 'tag-warn' : 'tag-info'}`}>
                        {hasWrite ? t('Read & Write', 'Чтение и запись') : t('Read-only', 'Только чтение')}
                      </span>
                    </div>
                    <div className="tiny muted num">
                      {tok.tokenPrefix} · {t('Created', 'Создан')}{' '}
                      {new Date(tok.createdAt).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US')}
                      {tok.lastUsedAt
                        ? ` · ${t('Last used', 'Использован')} ${new Date(tok.lastUsedAt).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US')}`
                        : ` · ${t('Never used', 'Не использовался')}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-quiet btn-icon"
                    style={{ ['--h' as string]: '34px', color: 'var(--danger)' }}
                    aria-label={t(`Revoke ${tok.label}`, `Отозвать «${tok.label}»`)}
                    onClick={() => void revoke(tok)}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}

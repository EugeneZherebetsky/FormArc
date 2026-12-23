import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import type { IconName } from './Icon'

export interface MenuAction {
  label: string
  icon: IconName
  danger?: boolean
  onSelect: () => void
}

/** A "⋯" button that opens a short list of actions. */
export function Menu({ label, actions }: { label: string; actions: MenuAction[] }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    list.current?.scrollIntoView({ block: 'nearest' })
    list.current?.querySelector('button')?.focus({ preventScroll: true })
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  const close = () => {
    setOpen(false)
    root.current?.querySelector('button')?.focus()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return
    if (e.key === 'Escape') close()
    else if (e.key === 'Tab') setOpen(false)
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const items = [...(list.current?.querySelectorAll('button') ?? [])]
      const step = e.key === 'ArrowDown' ? 1 : -1
      const at = items.indexOf(document.activeElement as HTMLButtonElement)
      items[(at + step + items.length) % items.length]?.focus()
    }
  }

  return (
    <div className="menu" ref={root} onKeyDown={onKeyDown}>
      <button
        type="button"
        className="btn btn-quiet btn-icon"
        style={{ ['--h' as string]: '44px' }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="more" strokeWidth={3} />
      </button>
      {open && (
        <div className="menu-list" role="menu" ref={list}>
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              role="menuitem"
              data-danger={a.danger}
              onClick={() => {
                close()
                a.onSelect()
              }}
            >
              <Icon name={a.icon} /> {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

import { t, language, selectLanguage } from '../customer/messages'
import React from 'react'
import { ConciergeBell, LogOut } from 'lucide-react'

export default function Header({
  title = 'Food Court',
  links,
  active,
  onSelect,
  busy,
  exitLabel,
  onExit,
  error,
  onDismiss,
}) {
  return (
    <>
      <header>
        <div className="wrap bar">
          <div className="brand">
            <ConciergeBell aria-hidden="true" />
            {title}
          </div>
          {links && (
            <>
              <nav aria-label="Main navigation">
                {links.map(([label, Icon, count]) => (
                  <button
                    key={t(label)}
                    disabled={busy}
                    aria-current={active === label ? 'page' : undefined}
                    onClick={() => onSelect(label)}
                  >
                    <Icon aria-hidden="true" />
                    {label}
                    {count > 0 && <b aria-live="polite">{count}</b>}
                  </button>
                ))}
              </nav>
              <button
                disabled={busy}
                title={exitLabel}
                aria-label={t(exitLabel)}
                onClick={onExit}
              >
                <LogOut />
              </button>
            </>
          )}
        </div>
      </header>
      {error && (
        <div role="alert" className="wrap alert">
          {error}
          <button onClick={onDismiss}> {t('Dismiss')} </button>
        </div>
      )}
    </>
  )
}

import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  LANGUAGE_NATIVE_NAMES,
  SUPPORTED_LANGS,
  useI18n,
} from '../../lib/i18n'

interface SettingsDialogProps {
  onClose: () => void
}

export default function SettingsDialog({ onClose }: SettingsDialogProps) {
  const { lang, setLang, t } = useI18n()
  const panelRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  // 打开时自动聚焦关闭按钮。
  useEffect(() => {
    closeButtonRef.current?.focus()
  }, [])

  // 外部关闭只以「按下起点」为准：仅当 pointerdown 发生在面板之外（backdrop）时关闭。
  // 面板内按下后拖到外部松开不会关闭。
  const handleBackdropPointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (!panelRef.current?.contains(event.target as Node)) {
      onClose()
    }
  }

  return (
    <div
      className="popover-backdrop settings-backdrop"
      onPointerDown={handleBackdropPointerDown}
    >
      <div
        ref={panelRef}
        className="settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <div className="settings-header">
          <h2 id="settings-title" className="settings-title">
            {t('settings.title')}
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            className="settings-close"
            aria-label={t('common.close')}
            onClick={onClose}
          >
            <svg
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="settings-body">
          <nav className="settings-nav" aria-label={t('settings.title')}>
            <button
              type="button"
              className="settings-nav-item is-active"
              aria-current="page"
            >
              <svg
                viewBox="0 0 24 24"
                width="15"
                height="15"
                fill="currentColor"
                aria-hidden="true"
                focusable="false"
              >
                <path
                  fillRule="evenodd"
                  clipRule="evenodd"
                  d="M11.078 2.25c-.917 0-1.699.663-1.85 1.567L9.05 4.889c-.02.12-.115.26-.297.348a7.493 7.493 0 0 0-.986.57c-.166.115-.334.126-.45.083L6.3 5.508a1.875 1.875 0 0 0-2.282.819l-.922 1.597a1.875 1.875 0 0 0 .432 2.385l.84.692c.095.078.17.229.154.43a7.598 7.598 0 0 0 0 1.139c.015.2-.059.352-.153.43l-.841.692a1.875 1.875 0 0 0-.432 2.385l.922 1.597a1.875 1.875 0 0 0 2.282.818l1.019-.382c.115-.043.283-.031.45.082.312.214.641.405.985.57.182.088.277.228.297.35l.178 1.071c.151.904.933 1.567 1.85 1.567h1.844c.916 0 1.699-.663 1.85-1.567l.178-1.072c.02-.12.114-.26.297-.349.344-.165.673-.356.985-.57.167-.114.335-.125.45-.082l1.02.382a1.875 1.875 0 0 0 2.28-.819l.923-1.597a1.875 1.875 0 0 0-.432-2.385l-.84-.692c-.095-.078-.17-.229-.154-.43a7.614 7.614 0 0 0 0-1.139c-.016-.2.059-.352.153-.43l.84-.692c.708-.582.891-1.59.433-2.385l-.922-1.597a1.875 1.875 0 0 0-2.282-.818l-1.02.382c-.114.043-.282.031-.449-.083a7.49 7.49 0 0 0-.985-.57c-.183-.087-.277-.227-.297-.348l-.179-1.072a1.875 1.875 0 0 0-1.85-1.567h-1.843ZM12 15.75a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5Z"
                />
              </svg>
              {t('settings.general')}
            </button>
          </nav>

          <div className="settings-content">
            <h3 id="settings-language-heading" className="settings-field-title">
              {t('settings.language')}
            </h3>
            <p className="settings-field-desc">{t('settings.languageDesc')}</p>

            <div
              className="settings-language-list"
              role="radiogroup"
              aria-labelledby="settings-language-heading"
            >
              {SUPPORTED_LANGS.map((code) => {
                const selected = lang === code
                return (
                  <label
                    key={code}
                    className={`settings-language-option${selected ? ' is-selected' : ''}`}
                  >
                    <input
                      type="radio"
                      className="settings-language-radio"
                      name="settings-language"
                      value={code}
                      checked={selected}
                      onChange={() => setLang(code)}
                    />
                    <span className="settings-language-name">
                      {LANGUAGE_NATIVE_NAMES[code]}
                    </span>
                    <span
                      className="settings-language-indicator"
                      aria-hidden="true"
                    >
                      {selected && (
                        <svg
                          viewBox="0 0 24 24"
                          width="11"
                          height="11"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          focusable="false"
                        >
                          <path d="M5 12.5l4.5 4.5L19 7" />
                        </svg>
                      )}
                    </span>
                  </label>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

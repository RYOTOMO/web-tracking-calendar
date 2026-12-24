import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { Scale } from '../../lib/color'
import { useI18n, type TKey } from '../../lib/i18n'

interface TrackerFormValues {
  title: string
  color: string
  scale: Scale
}

interface NewTrackerPopoverProps {
  /** create：新建 tracker；edit：右键编辑既有 tracker（预填 initialValues）。 */
  mode: 'create' | 'edit'
  initialValues?: TrackerFormValues
  onClose: () => void
  onSubmit: (title: string, color: string, scale: Scale) => void
}

/** 可选的 14 个 Catppuccin Latte 彩色（不含中性色）。 */
const TRACKER_COLORS = [
  { name: 'Rosewater', value: '#dc8a78' },
  { name: 'Flamingo', value: '#dd7878' },
  { name: 'Pink', value: '#ea76cb' },
  { name: 'Mauve', value: '#8839ef' },
  { name: 'Red', value: '#d20f39' },
  { name: 'Maroon', value: '#e64553' },
  { name: 'Peach', value: '#fe640b' },
  { name: 'Yellow', value: '#df8e1d' },
  { name: 'Green', value: '#40a02b' },
  { name: 'Teal', value: '#179299' },
  { name: 'Sky', value: '#04a5e5' },
  { name: 'Sapphire', value: '#209fb5' },
  { name: 'Blue', value: '#1e66f5' },
  { name: 'Lavender', value: '#7287fd' },
] as const

const SCALE_OPTIONS: ReadonlyArray<{ value: Scale; nameKey: TKey }> = [
  { value: 'light', nameKey: 'scale.light' },
  { value: 'standard', nameKey: 'scale.standard' },
  { value: 'frequent', nameKey: 'scale.frequent' },
]

const DEFAULT_COLOR = '#1e66f5'
const DEFAULT_SCALE: Scale = 'standard'

export default function NewTrackerPopover({
  mode,
  initialValues,
  onClose,
  onSubmit,
}: NewTrackerPopoverProps) {
  const { t } = useI18n()
  const [title, setTitle] = useState(initialValues?.title ?? '')
  const [selectedColor, setSelectedColor] = useState(
    initialValues?.color ?? DEFAULT_COLOR,
  )
  const [scale, setScale] = useState<Scale>(
    initialValues?.scale ?? DEFAULT_SCALE,
  )
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const trimmedTitle = title.trim()
  const isEdit = mode === 'edit'

  // 打开时自动聚焦标题输入框。
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!trimmedTitle) return
    onSubmit(trimmedTitle, selectedColor, scale)
  }

  // 外部关闭只以「按下起点」为准：仅当 pointerdown 发生在面板之外（backdrop）时关闭。
  // 在输入框内拖选文本、或面板内按下后拖到外部松开时，即使后续 click 落到 backdrop 上也不会关闭。
  const handleBackdropPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!panelRef.current?.contains(event.target as Node)) {
      onClose()
    }
  }

  return (
    <div className="popover-backdrop" onPointerDown={handleBackdropPointerDown}>
      <div
        ref={panelRef}
        className="new-tracker-popover"
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? t('popover.editTracker') : t('popover.newTracker')}
      >
        <form onSubmit={handleSubmit}>
          <div className="popover-field">
            <label className="popover-label" htmlFor="new-tracker-title">
              {t('popover.title')}
            </label>
            <input
              ref={inputRef}
              id="new-tracker-title"
              className="popover-input"
              type="text"
              name="title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              autoComplete="off"
            />
          </div>

          <div className="popover-field">
            <span className="popover-label" id="new-tracker-color-label">
              {t('popover.color')}
            </span>
            <div
              className="color-picker"
              role="group"
              aria-labelledby="new-tracker-color-label"
            >
              {TRACKER_COLORS.map((color) => (
                <button
                  key={color.value}
                  type="button"
                  className="color-swatch"
                  style={{ backgroundColor: color.value }}
                  onClick={() => setSelectedColor(color.value)}
                  aria-label={color.name}
                  aria-pressed={selectedColor === color.value}
                />
              ))}
            </div>
          </div>

          <div className="popover-field">
            <span className="popover-label" id="new-tracker-scale-label">
              {t('popover.dailyScale')}
            </span>
            <div
              className="scale-options"
              role="radiogroup"
              aria-labelledby="new-tracker-scale-label"
            >
              {SCALE_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  htmlFor={`new-tracker-scale-${option.value}`}
                  className={`scale-option${scale === option.value ? ' is-selected' : ''}`}
                >
                  <input
                    id={`new-tracker-scale-${option.value}`}
                    className="scale-radio"
                    type="radio"
                    name="daily-scale"
                    value={option.value}
                    checked={scale === option.value}
                    onChange={() => setScale(option.value)}
                  />
                  <span className="scale-name">{t(option.nameKey)}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="popover-actions">
            <button
              type="button"
              className="popover-button popover-button--ghost"
              onClick={onClose}
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              className="popover-button popover-button--primary"
              disabled={!trimmedTitle}
            >
              {isEdit ? t('common.save') : t('common.create')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

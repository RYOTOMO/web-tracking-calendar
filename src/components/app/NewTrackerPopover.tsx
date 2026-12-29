import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { TRACKER_COLORS } from '../../lib/color'
import { useI18n } from '../../lib/i18n'

interface TrackerFormValues {
  title: string
  color: string
}

interface NewTrackerPopoverProps {
  /** create：新建 tracker；edit：右键编辑既有 tracker（预填 initialValues）。 */
  mode: 'create' | 'edit'
  /** 点击的加号或 tab 在打开时的视口坐标，用于把气泡卡片定位在它旁边。 */
  anchorRect: DOMRect
  initialValues?: TrackerFormValues
  onClose: () => void
  onSubmit: (title: string, color: string) => void
}

interface PopoverPosition {
  top: number
  left: number
  placement: 'right' | 'left' | 'bottom' | 'top'
  transformOrigin: string
  /** 气泡小角沿卡片边缘的偏移，使其对准触发按钮 / tab 的中心。 */
  arrowOffset: number
}

interface PopoverStyle extends CSSProperties {
  '--popover-arrow-offset'?: string
}

const DEFAULT_COLOR = '#1e66f5'
const VIEWPORT_MARGIN_PX = 8
/** 窄屏顶部栏下方 / 上方间距。 */
const STACK_GAP_PX = 12
/** 桌面端侧边栏右侧 / 左侧间距：为卡片边缘留出与侧边栏分割线的呼吸空间。 */
const SIDE_GAP_PX = 24
const ARROW_INSET_PX = 20
const COMPACT_QUERY = '(max-width: 680px)'

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/**
 * 根据触发器位置与卡片尺寸，把卡片放在加号 / tab 旁边并限制在视口内。
 * 桌面端优先放在侧边栏右侧，窄屏优先放在顶部栏下方。
 */
function computePosition(
  anchorRect: DOMRect,
  panelRect: DOMRect,
): PopoverPosition {
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const panelWidth = panelRect.width
  const panelHeight = panelRect.height
  const maxLeft = viewportWidth - VIEWPORT_MARGIN_PX - panelWidth
  const maxTop = viewportHeight - VIEWPORT_MARGIN_PX - panelHeight
  const horizontalGap = SIDE_GAP_PX
  const verticalGap = STACK_GAP_PX

  let placement: PopoverPosition['placement']
  if (window.matchMedia(COMPACT_QUERY).matches) {
    const spaceBelow = viewportHeight - anchorRect.bottom - VIEWPORT_MARGIN_PX
    const spaceAbove = anchorRect.top - VIEWPORT_MARGIN_PX
    placement =
      spaceBelow >= panelHeight + verticalGap || spaceBelow >= spaceAbove
        ? 'bottom'
        : 'top'
  } else {
    const spaceRight = viewportWidth - anchorRect.right - VIEWPORT_MARGIN_PX
    const spaceLeft = anchorRect.left - VIEWPORT_MARGIN_PX
    placement =
      spaceRight >= panelWidth + horizontalGap || spaceRight >= spaceLeft
        ? 'right'
        : 'left'
  }

  let left: number
  let top: number
  let transformOrigin: string

  if (placement === 'right' || placement === 'left') {
    left =
      placement === 'right'
        ? anchorRect.right + horizontalGap
        : anchorRect.left - horizontalGap - panelWidth
    top = anchorRect.top + anchorRect.height / 2 - panelHeight / 2
    transformOrigin =
      placement === 'right' ? 'left center' : 'right center'
  } else {
    top =
      placement === 'bottom'
        ? anchorRect.bottom + verticalGap
        : anchorRect.top - verticalGap - panelHeight
    left = anchorRect.left + anchorRect.width / 2 - panelWidth / 2
    transformOrigin =
      placement === 'bottom' ? 'top center' : 'bottom center'
  }

  const clampedTop = clamp(top, VIEWPORT_MARGIN_PX, maxTop)
  const clampedLeft = clamp(left, VIEWPORT_MARGIN_PX, maxLeft)
  // 小角始终对准触发按钮 / tab 的中心，同时避开卡片圆角。
  const arrowOffset =
    placement === 'right' || placement === 'left'
      ? clamp(
          anchorRect.top + anchorRect.height / 2 - clampedTop,
          ARROW_INSET_PX,
          panelHeight - ARROW_INSET_PX,
        )
      : clamp(
          anchorRect.left + anchorRect.width / 2 - clampedLeft,
          ARROW_INSET_PX,
          panelWidth - ARROW_INSET_PX,
        )

  return {
    top: clampedTop,
    left: clampedLeft,
    placement,
    transformOrigin,
    arrowOffset,
  }
}

export default function NewTrackerPopover({
  mode,
  anchorRect,
  initialValues,
  onClose,
  onSubmit,
}: NewTrackerPopoverProps) {
  const { t } = useI18n()
  const [title, setTitle] = useState(initialValues?.title ?? '')
  const [selectedColor, setSelectedColor] = useState(
    initialValues?.color ?? DEFAULT_COLOR,
  )
  const [position, setPosition] = useState<PopoverPosition | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const trimmedTitle = title.trim()
  const isEdit = mode === 'edit'

  // 打开时自动聚焦标题输入框。
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // 在首次绘制前测量卡片尺寸并定位，避免从屏幕左上角闪一下。
  useLayoutEffect(() => {
    const updatePosition = () => {
      if (!panelRef.current) return
      setPosition(
        computePosition(anchorRect, panelRef.current.getBoundingClientRect()),
      )
    }

    updatePosition()
    window.addEventListener('resize', updatePosition)
    return () => window.removeEventListener('resize', updatePosition)
  }, [anchorRect])

  // 外部关闭以 pointerdown 起点判断：按下发生在卡片内（包括拖选文字）不关闭，
  // 只有按下起点在卡片之外才关闭。
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) {
        onClose()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [onClose])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!trimmedTitle) return
    onSubmit(trimmedTitle, selectedColor)
  }

  const panelStyle: PopoverStyle = position
    ? {
        top: position.top,
        left: position.left,
        transformOrigin: position.transformOrigin,
        '--popover-arrow-offset': `${position.arrowOffset}px`,
      }
    : { top: 0, left: 0, visibility: 'hidden' }

  return createPortal(
    <div
      ref={panelRef}
      className={`new-tracker-popover${position ? ' is-positioned' : ''}`}
      style={panelStyle}
      data-placement={position?.placement}
      role="dialog"
      aria-label={isEdit ? t('popover.editTracker') : t('popover.newTracker')}
    >
      <span className="new-tracker-popover-arrow" aria-hidden="true" />
      <div className="new-tracker-popover-content">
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
    </div>,
    document.body,
  )
}

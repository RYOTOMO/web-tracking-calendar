import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from 'react'
import { createPortal } from 'react-dom'
import type { Tracker } from '../../lib/trackerStore'
import { useI18n } from '../../lib/i18n'

interface SidebarProps {
  trackers: Tracker[]
  activeTrackerId: string | null
  manageMode: boolean
  onSelectTracker: (id: string) => void
  onDeleteTracker: (id: string) => void
  onEditTracker: (id: string, anchorRect: DOMRect) => void
  onToggleManage: () => void
  onOpenNewTracker: (anchorRect: DOMRect) => void
}

interface TooltipState {
  text: string
  top: number
  left: number
}

const REMOVE_ANIMATION_MS = 160
const TOOLTIP_DELAY_MS = 300
const TOOLTIP_GAP_PX = 12

export default function Sidebar({
  trackers,
  activeTrackerId,
  manageMode,
  onSelectTracker,
  onDeleteTracker,
  onEditTracker,
  onToggleManage,
  onOpenNewTracker,
}: SidebarProps) {
  const { t } = useI18n()
  const [removingId, setRemovingId] = useState<string | null>(null)
  const removeTimerRef = useRef<number | null>(null)
  const onDeleteRef = useRef(onDeleteTracker)
  onDeleteRef.current = onDeleteTracker

  // 单个全局 tooltip：fixed 定位到 body，同一时间最多一个；manage 抖动模式下不显示。
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)
  const tooltipTimerRef = useRef<number | null>(null)
  const manageModeRef = useRef(manageMode)

  const clearTooltipTimer = useCallback(() => {
    if (tooltipTimerRef.current !== null) {
      window.clearTimeout(tooltipTimerRef.current)
      tooltipTimerRef.current = null
    }
  }, [])

  const hideTooltip = useCallback(() => {
    clearTooltipTimer()
    setTooltip(null)
  }, [clearTooltipTimer])

  useEffect(() => {
    manageModeRef.current = manageMode
    if (manageMode) hideTooltip()
  }, [manageMode, hideTooltip])

  // 卸载（例如登出）时清理尚未触发的定时器。
  useEffect(() => {
    return () => {
      if (removeTimerRef.current !== null) {
        window.clearTimeout(removeTimerRef.current)
        removeTimerRef.current = null
      }
      if (tooltipTimerRef.current !== null) {
        window.clearTimeout(tooltipTimerRef.current)
        tooltipTimerRef.current = null
      }
    }
  }, [])

  const scheduleTooltip = (text: string, anchor: HTMLElement) => {
    if (manageModeRef.current) {
      hideTooltip()
      return
    }

    clearTooltipTimer()
    tooltipTimerRef.current = window.setTimeout(() => {
      tooltipTimerRef.current = null
      if (manageModeRef.current || !anchor.isConnected) return

      // 悬停约 300ms 后，按 tab 的实时位置把 tooltip 放到其右侧并垂直居中。
      const rect = anchor.getBoundingClientRect()
      setTooltip({
        text,
        top: rect.top + rect.height / 2,
        left: rect.right + TOOLTIP_GAP_PX,
      })
    }, TOOLTIP_DELAY_MS)
  }

  const requestDelete = (id: string) => {
    // 同一时间只处理一个删除，保证 160ms 动画结束后再修改数据。
    if (removingId !== null) return

    setRemovingId(id)
    removeTimerRef.current = window.setTimeout(() => {
      removeTimerRef.current = null
      onDeleteRef.current(id)
      setRemovingId(null)
    }, REMOVE_ANIMATION_MS)
  }

  const handleTabContextMenu = (
    event: MouseEvent<HTMLButtonElement>,
    id: string,
    isRemoving: boolean,
  ) => {
    // 右键直接打开同一个编辑弹层，不弹出浏览器原生菜单。
    // Manage 模式下仅删除徽章可用，tab 不响应右键编辑。
    event.preventDefault()
    if (isRemoving || manageModeRef.current) return
    hideTooltip()
    onEditTracker(id, event.currentTarget.getBoundingClientRect())
  }

  return (
    <>
      <aside className="app-sidebar" aria-label={t('app.trackers')}>
        <div className="sidebar-tabs">
          {trackers.map((tracker, index) => {
            const isActive = tracker.id === activeTrackerId
            const isRemoving = tracker.id === removingId
            const wrapClassName = [
              'sidebar-tab-wrap',
              manageMode ? 'is-managing' : '',
              isRemoving ? 'is-removing' : '',
            ]
              .filter(Boolean)
              .join(' ')

            return (
              <div
                key={tracker.id}
                className={wrapClassName}
                style={{ '--tab-index': index } as CSSProperties}
              >
                <button
                  type="button"
                  className={`sidebar-tab${isActive ? ' is-active' : ''}`}
                  aria-label={tracker.title}
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => {
                    // Manage 模式下点击 tab chip 本身不切换，只有删除徽章与 Done 可用。
                    if (!isRemoving && !manageModeRef.current) {
                      onSelectTracker(tracker.id)
                    }
                  }}
                  onMouseEnter={(event) =>
                    scheduleTooltip(tracker.title, event.currentTarget)
                  }
                  onMouseLeave={hideTooltip}
                  onContextMenu={(event) =>
                    handleTabContextMenu(event, tracker.id, isRemoving)
                  }
                >
                  <span
                    className="sidebar-tab-dot"
                    style={{ backgroundColor: tracker.color }}
                    aria-hidden="true"
                  />
                </button>

                {manageMode && (
                  <button
                    type="button"
                    className="tab-delete-badge"
                    aria-label={t('app.deleteTracker')}
                    onClick={() => requestDelete(tracker.id)}
                  >
                    {/* 徽章是 wrapper 的绝对定位子元素，抖动动画只作用于 chip，因此徽章保持不动。 */}
                    <svg
                      viewBox="0 0 10 10"
                      width="10"
                      height="10"
                      aria-hidden="true"
                      focusable="false"
                    >
                      <path
                        d="M2 2l6 6M8 2L2 8"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                )}
              </div>
            )
          })}
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-action sidebar-action--new"
            onClick={(event) =>
              onOpenNewTracker(event.currentTarget.getBoundingClientRect())
            }
            aria-label={t('app.newTracker')}
            disabled={manageMode}
          >
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>

          <button
            type="button"
            className={`sidebar-action sidebar-action--manage${manageMode ? ' is-active' : ''}`}
            onClick={onToggleManage}
            aria-label={manageMode ? t('app.done') : t('app.manageTrackers')}
            aria-pressed={manageMode}
          >
            {manageMode ? (
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M4.5 12.5l5 5 10-11" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M16.862 4.487l1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L6.832 19.82a4.5 4.5 0 0 1-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 0 1 1.13-1.897L16.862 4.487zm0 0L19.5 7.125" />
              </svg>
            )}
          </button>
        </div>
      </aside>

      {tooltip &&
        createPortal(
          <div
            className="sidebar-tooltip"
            role="tooltip"
            style={{ top: tooltip.top, left: tooltip.left }}
          >
            {tooltip.text}
          </div>,
          document.body,
        )}
    </>
  )
}

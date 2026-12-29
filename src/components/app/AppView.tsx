import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  loadTrackers,
  saveTrackers,
  type Tracker,
} from '../../lib/trackerStore'
import Sidebar from './Sidebar'
import NewTrackerPopover from './NewTrackerPopover'
import Calendar, {
  getTodayKey,
  type CalendarViewMode,
} from './Calendar'
import AvatarMenu from './AvatarMenu'
import SettingsDialog from './SettingsDialog'
import { useI18n } from '../../lib/i18n'

interface AppViewProps {
  username: string
  /** 当前登录用户头像（来自 authMe / 登录响应），无头像时为 null。 */
  avatarUrl: string | null
  onSignOut: () => void
  /** 切换用户成功后更新顶层会话用户与头像。 */
  onSignedIn: (username: string, avatarUrl: string | null) => void
}

interface AppMainStyle extends CSSProperties {
  '--tab-color'?: string
}

/** 同一个 NewTrackerPopover 的两种打开模式：新建 / 右键编辑既有 tracker。 */
type TrackerDialogState =
  | { mode: 'create'; anchorRect: DOMRect }
  | { mode: 'edit'; tracker: Tracker; anchorRect: DOMRect }
  | null

type SlideDirection = 'next' | 'prev'

/** 触摸横向滑动切换 tracker 的判定参数。 */
const SWIPE_MIN_DISTANCE_PX = 70
const SWIPE_DIRECTION_RATIO = 1.5

interface SwipeGesture {
  pointerId: number
  startX: number
  startY: number
  /** pointerdown 时激活 tracker 在列表中的索引。 */
  startIndex: number
}

/**
 * 滑动过渡动画仅在手机端（≤680px）且未开启「减少动态效果」时启用；
 * 桌面端返回 false，保持即时切换且不加动画类。
 */
function shouldAnimateTrackerSwitch(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return (
    window.matchMedia('(max-width: 680px)').matches &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function createTrackerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `tracker-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export default function AppView({
  username,
  avatarUrl,
  onSignOut,
  onSignedIn,
}: AppViewProps) {
  // 鉴权已切换为真实后端 Cookie 会话；tracker 数据本轮仍留在 localStorage。
  // TODO(Go API)：切换为 GET/POST /api/trackers、DELETE /api/trackers/:id、
  // PUT /api/trackers/:id/records，统一走 lib/api.ts 的 apiFetch。
  const { t } = useI18n()
  const [trackers, setTrackers] = useState<Tracker[]>(() =>
    loadTrackers(username),
  )
  const [activeTrackerId, setActiveTrackerId] = useState<string | null>(
    () => loadTrackers(username)[0]?.id ?? null,
  )
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayKey())
  // 日历 / 内嵌热图视图状态放在 AppView：切换 tracker 时保留当前视图，不随 Calendar 重挂载重置。
  const [viewMode, setViewMode] = useState<CalendarViewMode>('calendar')
  const [manageMode, setManageMode] = useState(false)
  const [trackerDialog, setTrackerDialog] = useState<TrackerDialogState>(null)
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // 切换方向：滑动 / 点击 tab 切换时决定新内容的入场动画方向；null 表示不做动画。
  const [slideDirection, setSlideDirection] = useState<SlideDirection | null>(null)

  // 异步删除回调与连续点击需要读取最新状态，用 ref 同步最新 trackers / active id。
  const trackersRef = useRef(trackers)
  const activeTrackerIdRef = useRef(activeTrackerId)
  // 当前进行中的触摸滑动手势（只响应 pointerType === 'touch'）。
  const swipeGestureRef = useRef<SwipeGesture | null>(null)

  useEffect(() => {
    trackersRef.current = trackers
  }, [trackers])

  useEffect(() => {
    activeTrackerIdRef.current = activeTrackerId
  }, [activeTrackerId])

  useEffect(() => {
    document.title = t('app.name')
  }, [t])

  const activeTracker = useMemo(
    () => trackers.find((tracker) => tracker.id === activeTrackerId) ?? null,
    [trackers, activeTrackerId],
  )

  useEffect(() => {
    if (manageMode) swipeGestureRef.current = null
  }, [manageMode])

  // Esc：优先关闭最上层浮层；没有浮层时退出 manage 模式。
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return

      if (trackerDialog) {
        setTrackerDialog(null)
        return
      }
      if (settingsOpen) {
        setSettingsOpen(false)
        return
      }
      if (avatarMenuOpen) {
        setAvatarMenuOpen(false)
        return
      }
      if (manageMode) setManageMode(false)
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [trackerDialog, settingsOpen, avatarMenuOpen, manageMode])

  const handleToggleViewMode = useCallback(() => {
    setViewMode((previous) =>
      previous === 'calendar' ? 'heatmap' : 'calendar',
    )
  }, [])

  const handleOpenNewTracker = useCallback((anchorRect: DOMRect) => {
    setAvatarMenuOpen(false)
    setTrackerDialog({ mode: 'create', anchorRect })
  }, [])

  const handleCloseTrackerDialog = useCallback(() => {
    setTrackerDialog(null)
  }, [])

  const handleEditTracker = useCallback((id: string, anchorRect: DOMRect) => {
    const tracker = trackersRef.current.find((item) => item.id === id)
    if (!tracker) return
    setAvatarMenuOpen(false)
    setTrackerDialog({ mode: 'edit', tracker, anchorRect })
  }, [])

  const handleToggleAvatarMenu = useCallback(() => {
    setAvatarMenuOpen((open) => !open)
  }, [])

  const handleCloseAvatarMenu = useCallback(() => {
    setAvatarMenuOpen(false)
  }, [])

  const handleManageTabsFromMenu = useCallback(() => {
    setAvatarMenuOpen(false)
    setManageMode(true)
  }, [])

  const handleOpenSettings = useCallback(() => {
    setAvatarMenuOpen(false)
    setSettingsOpen(true)
  }, [])

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false)
  }, [])

  const handleToggleManage = useCallback(() => {
    setAvatarMenuOpen(false)
    setManageMode((previous) => !previous)
  }, [])

  const handleSignOut = useCallback(() => {
    setTrackerDialog(null)
    setAvatarMenuOpen(false)
    setSettingsOpen(false)
    setManageMode(false)
    onSignOut()
  }, [onSignOut])

  const handleSelectTracker = useCallback((id: string) => {
    const currentId = activeTrackerIdRef.current
    if (id === currentId) return

    const list = trackersRef.current
    const oldIndex = list.findIndex((tracker) => tracker.id === currentId)
    const newIndex = list.findIndex((tracker) => tracker.id === id)
    if (newIndex < 0) return

    // 点击顶部 tab 切换：新索引大 = next（从右滑入），新索引小 = prev（从左滑入）。
    const direction: SlideDirection =
      oldIndex >= 0 && newIndex > oldIndex ? 'next' : 'prev'
    activeTrackerIdRef.current = id
    setSlideDirection(shouldAnimateTrackerSwitch() ? direction : null)
    setActiveTrackerId(id)
  }, [])

  const handleCreateTracker = (title: string, color: string) => {
    const trimmedTitle = title.trim()
    if (!trimmedTitle) return

    const tracker: Tracker = {
      id: createTrackerId(),
      title: trimmedTitle,
      color,
      records: {},
    }
    const next = [...trackersRef.current, tracker]

    // TODO(Go API)：POST /api/trackers；失败时保持弹层打开，不修改本地状态。
    if (!saveTrackers(username, next).ok) return

    trackersRef.current = next
    activeTrackerIdRef.current = tracker.id
    setTrackers(next)
    setSlideDirection(null)
    setActiveTrackerId(tracker.id)
    setManageMode(false)
    setTrackerDialog(null)
    setAvatarMenuOpen(false)
  }

  const handleUpdateTracker = (title: string, color: string) => {
    if (!trackerDialog || trackerDialog.mode !== 'edit') return
    const trimmedTitle = title.trim()
    if (!trimmedTitle) return

    const targetId = trackerDialog.tracker.id
    const current = trackersRef.current
    if (!current.some((tracker) => tracker.id === targetId)) {
      setTrackerDialog(null)
      return
    }

    // 编辑只更新 title / color；id 与 records 原样保留。
    const next = current.map((tracker) =>
      tracker.id === targetId
        ? { ...tracker, title: trimmedTitle, color }
        : tracker,
    )

    // TODO(Go API)：PATCH /api/trackers/:id；失败时保持弹层打开，不修改本地状态。
    if (!saveTrackers(username, next).ok) return

    trackersRef.current = next
    setTrackers(next)
    setTrackerDialog(null)
  }

  const handleDeleteTracker = useCallback(
    (id: string) => {
      const current = trackersRef.current
      const remaining = current.filter((tracker) => tracker.id !== id)
      if (remaining.length === current.length) return

      // TODO(Go API)：DELETE /api/trackers/:id。
      if (!saveTrackers(username, remaining).ok) return

      trackersRef.current = remaining
      setTrackers(remaining)

      // 删除的是激活 tab 时，激活权交给剩余第一个 tab；全部删完则为 null（空状态）。
      if (activeTrackerIdRef.current === id) {
        const nextActiveId = remaining[0]?.id ?? null
        activeTrackerIdRef.current = nextActiveId
        setSlideDirection(null)
        setActiveTrackerId(nextActiveId)
      }
    },
    [username],
  )

  const handleAdjust = (delta: 1 | -1): boolean => {
    const currentTrackers = trackersRef.current
    const tracker =
      currentTrackers.find(
        (item) => item.id === activeTrackerIdRef.current,
      ) ?? null
    if (!tracker) return false

    const currentCount = tracker.records[selectedDate] ?? 0
    const nextCount = Math.max(0, currentCount + delta)
    if (nextCount === currentCount) return false

    const nextRecords = { ...tracker.records }
    if (nextCount === 0) {
      delete nextRecords[selectedDate]
    } else {
      nextRecords[selectedDate] = nextCount
    }

    const next = currentTrackers.map((item) =>
      item.id === tracker.id ? { ...item, records: nextRecords } : item,
    )

    // TODO(Go API)：PUT /api/trackers/:id/records，提交 { date: selectedDate, count: nextCount }。
    if (!saveTrackers(username, next).ok) return false

    trackersRef.current = next
    setTrackers(next)
    return true
  }

  // ---------- 手机端触摸横向滑动切换 tracker ----------

  const handleMainPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    // 只响应触摸；鼠标与桌面拖拽不参与。manage 模式由遮罩 / inert 拦截，这里再兜底一次。
    if (event.pointerType !== 'touch' || manageMode || !event.isPrimary) return
    if (swipeGestureRef.current) return
    // 内嵌热图横向滚动区域内的手势交给它自己，避免触发切换 tracker。
    if (
      event.target instanceof Element &&
      event.target.closest('.heatmap-scroll')
    ) {
      return
    }

    const list = trackersRef.current
    if (list.length <= 1) return

    const startIndex = list.findIndex(
      (tracker) => tracker.id === activeTrackerIdRef.current,
    )
    if (startIndex < 0) return

    swipeGestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startIndex,
    }
  }

  const handleMainPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = swipeGestureRef.current
    if (!gesture || event.pointerId !== gesture.pointerId) return
    if (event.pointerType !== 'touch') return

    const dx = event.clientX - gesture.startX
    const dy = event.clientY - gesture.startY
    // 纵向位移超过横向：判定为页面 / 列表滚动，取消本次手势。
    if (Math.abs(dy) > Math.abs(dx)) {
      swipeGestureRef.current = null
    }
  }

  const handleMainPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = swipeGestureRef.current
    if (!gesture || event.pointerId !== gesture.pointerId) return
    swipeGestureRef.current = null
    if (event.pointerType !== 'touch') return

    const dx = event.clientX - gesture.startX
    const dy = event.clientY - gesture.startY
    const absX = Math.abs(dx)
    const absY = Math.abs(dy)

    // 横向位移 ≥ 70px 且明显以横向为主（|dx| > 1.5×|dy|）才触发切换。
    if (absX < SWIPE_MIN_DISTANCE_PX) return
    if (absX <= SWIPE_DIRECTION_RATIO * absY) return

    const list = trackersRef.current
    if (list.length <= 1) return

    // 向左滑 → 下一个（索引 +1，入场方向 next）；向右滑 → 上一个（索引 -1，入场方向 prev）。
    const step = dx < 0 ? 1 : -1
    const targetIndex = gesture.startIndex + step
    const target = list[targetIndex]
    // 两端不循环：越界直接忽略，不切换也不播放动画。
    if (!target || target.id === activeTrackerIdRef.current) return

    activeTrackerIdRef.current = target.id
    setSlideDirection(
      shouldAnimateTrackerSwitch() ? (step === 1 ? 'next' : 'prev') : null,
    )
    setActiveTrackerId(target.id)
  }

  const handleMainPointerCancel = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = swipeGestureRef.current
    if (gesture && event.pointerId === gesture.pointerId) {
      swipeGestureRef.current = null
    }
  }

  const mainStyle: AppMainStyle | undefined = activeTracker
    ? { '--tab-color': activeTracker.color }
    : undefined

  // 仅手机端且非 reduced-motion 时会设置 slideDirection，从而给 key 重新挂载的新内容加入场动画类。
  const mainContentClass = `app-main-content${
    activeTracker && slideDirection
      ? ` slide-in-${slideDirection === 'next' ? 'right' : 'left'}`
      : ''
  }`

  return (
    <main className="page app-page">
      <section className="app-card" aria-label={t('app.trackerDashboard')}>
        <Sidebar
          trackers={trackers}
          activeTrackerId={activeTrackerId}
          manageMode={manageMode}
          onSelectTracker={handleSelectTracker}
          onDeleteTracker={handleDeleteTracker}
          onEditTracker={handleEditTracker}
          onToggleManage={handleToggleManage}
          onOpenNewTracker={handleOpenNewTracker}
        />

        <section
          className="app-main"
          style={mainStyle}
          inert={manageMode}
          onPointerDown={handleMainPointerDown}
          onPointerMove={handleMainPointerMove}
          onPointerUp={handleMainPointerUp}
          onPointerCancel={handleMainPointerCancel}
        >
          {/* key={activeTrackerId}：切换 tracker 时旧内容直接卸载，新内容在手机端按方向播放入场动画 */}
          <div key={activeTrackerId ?? 'empty'} className={mainContentClass}>
            {activeTracker ? (
              <Calendar
                tracker={activeTracker}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                onAdjust={handleAdjust}
                viewMode={viewMode}
                onToggleViewMode={handleToggleViewMode}
              />
            ) : (
              <div className="app-empty">
                <p className="app-empty-text">{t('app.noTrackers')}</p>
                <button
                  type="button"
                  className="app-empty-button"
                  onClick={(event) =>
                    handleOpenNewTracker(
                      event.currentTarget.getBoundingClientRect(),
                    )
                  }
                >
                  {t('app.createOne')}
                </button>
              </div>
            )}
          </div>

          <AvatarMenu
            username={username}
            avatar={avatarUrl}
            open={avatarMenuOpen}
            onToggle={handleToggleAvatarMenu}
            onClose={handleCloseAvatarMenu}
            onSignOut={handleSignOut}
            onSwitched={onSignedIn}
            onSessionExpired={handleSignOut}
            onManageTabs={handleManageTabsFromMenu}
            onOpenSettings={handleOpenSettings}
          />
        </section>

        {/* Manage 模式全局遮罩：覆盖整卡并拦截点击；tab chip、删除徽章与 Done 按钮通过更高 z-index 浮在其上。 */}
        <div
          className={`manage-overlay${manageMode ? ' is-visible' : ''}`}
          aria-hidden="true"
        />
      </section>

      {trackerDialog && (
        <NewTrackerPopover
          key={
            trackerDialog.mode === 'edit'
              ? `edit-${trackerDialog.tracker.id}`
              : 'create'
          }
          mode={trackerDialog.mode}
          anchorRect={trackerDialog.anchorRect}
          initialValues={
            trackerDialog.mode === 'edit' ? trackerDialog.tracker : undefined
          }
          onClose={handleCloseTrackerDialog}
          onSubmit={
            trackerDialog.mode === 'edit'
              ? handleUpdateTracker
              : handleCreateTracker
          }
        />
      )}

      {settingsOpen && <SettingsDialog onClose={handleCloseSettings} />}
    </main>
  )
}

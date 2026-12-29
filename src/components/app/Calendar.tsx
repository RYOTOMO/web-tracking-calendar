import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import {
  analyzeHistory,
  levelColor,
  levelForCount,
  pairedAccentColor,
  textColorForLevel,
} from '../../lib/color'
import { useI18n } from '../../lib/i18n'
import type { Tracker } from '../../lib/trackerStore'
import { HeatmapView } from './HeatmapView'

export type CalendarViewMode = 'calendar' | 'heatmap'

interface CalendarProps {
  tracker: Tracker
  /** 当前选中日期，格式 YYYY-MM-DD（本地日期）。 */
  selectedDate: string
  onSelectDate: (dateKey: string) => void
  /** 应用一次打卡增减；仅在数据真实变化并保存成功时返回 true。 */
  onAdjust: (delta: 1 | -1) => boolean
  /** 当前主视图：日历或内嵌热图。状态提升到 AppView，切换 tracker 不重置。 */
  viewMode: CalendarViewMode
  /** 在日历与热图视图之间切换。 */
  onToggleViewMode: () => void
}

interface VisibleMonth {
  year: number
  month: number
}

/** 填充状态与「选中」正交：选中由额外的 calendar-cell--selected 类表达；今日由独立点缀小点标识。 */
type CellState = 'blank' | 'heat' | 'past' | 'future'

const GRID_CELL_COUNT = 42

interface AdjustFloatItem {
  id: number
  delta: 1 | -1
}

interface CountTransition {
  id: number
  dateKey: string
  from: number
  to: number
  /** up = +1（旧数字向上出、新数字从下方入）；down = −1 反向。 */
  dir: 'up' | 'down'
}

interface CellPulse {
  id: number
  dateKey: string
  delta: 1 | -1
}

/** +1 / −1 浮字：独立节点自回收，连续点击可并发多个。 */
function AdjustFloat({
  id,
  delta,
  onDone,
}: {
  id: number
  delta: 1 | -1
  onDone: (id: number) => void
}) {
  useEffect(() => {
    // reduced-motion 下没有 animationend，用超时兜底释放节点。
    const timer = window.setTimeout(() => onDone(id), 600)
    return () => window.clearTimeout(timer)
  }, [id, onDone])

  return (
    <span
      className={`calendar-adjust-float calendar-adjust-float--${
        delta === 1 ? 'add' : 'subtract'
      }`}
      aria-hidden="true"
      onAnimationEnd={() => onDone(id)}
    >
      {delta === 1 ? '+1' : '−1'}
    </span>
  )
}

/** 生成稳定的本地日期键 YYYY-MM-DD（不使用 toISOString，避免 UTC 偏移跨天）。 */
export function formatDateKey(year: number, monthIndex: number, day: number): string {
  const month = String(monthIndex + 1).padStart(2, '0')
  const date = String(day).padStart(2, '0')
  return `${year}-${month}-${date}`
}

/** 今天的本地日期键 YYYY-MM-DD。 */
export function getTodayKey(): string {
  const now = new Date()
  return formatDateKey(now.getFullYear(), now.getMonth(), now.getDate())
}

function parseDateKey(dateKey: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey)
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2]) - 1
  const day = Number(match[3])
  const date = new Date(year, month, day)

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) {
    return null
  }
  return date
}

export default function Calendar({
  tracker,
  selectedDate,
  onSelectDate,
  onAdjust,
  viewMode,
  onToggleViewMode,
}: CalendarProps) {
  const { t, locale } = useI18n()
  const { monthFormatter, dayFormatter, weekdays } = useMemo(() => {
    // 2024-01-01 是周一，依次取 7 天生成周一起始的星期标签。
    const weekdayFormatter = new Intl.DateTimeFormat(locale, {
      weekday: 'short',
    })
    return {
      monthFormatter: new Intl.DateTimeFormat(locale, {
        month: 'long',
        year: 'numeric',
      }),
      dayFormatter: new Intl.DateTimeFormat(locale, {
        month: 'long',
        day: 'numeric',
      }),
      weekdays: Array.from({ length: 7 }, (_, i) =>
        weekdayFormatter.format(new Date(2024, 0, 1 + i)),
      ),
    }
  }, [locale])

  const [visibleMonth, setVisibleMonth] = useState<VisibleMonth>(() => {
    const base = parseDateKey(selectedDate) ?? new Date()
    return { year: base.getFullYear(), month: base.getMonth() }
  })

  // ---------- +1 / −1 反馈动画状态（只影响表现，不参与数据持久化） ----------

  const feedbackIdRef = useRef(0)
  const [adjustFeedback, setAdjustFeedback] = useState<{
    id: number
    delta: 1 | -1
  } | null>(null)
  const [floats, setFloats] = useState<AdjustFloatItem[]>([])
  const [countTransition, setCountTransition] =
    useState<CountTransition | null>(null)
  const [cellPulse, setCellPulse] = useState<CellPulse | null>(null)

  const dismissFloat = useCallback((id: number) => {
    setFloats((prev) => prev.filter((item) => item.id !== id))
  }, [])

  // 每次点击都会生成新对象，effect 重跑即重置清理定时器。
  useEffect(() => {
    if (!adjustFeedback) return
    const timer = window.setTimeout(() => setAdjustFeedback(null), 240)
    return () => window.clearTimeout(timer)
  }, [adjustFeedback])

  useEffect(() => {
    if (!countTransition) return
    const timer = window.setTimeout(() => setCountTransition(null), 240)
    return () => window.clearTimeout(timer)
  }, [countTransition])

  useEffect(() => {
    if (!cellPulse) return
    const timer = window.setTimeout(() => setCellPulse(null), 360)
    return () => window.clearTimeout(timer)
  }, [cellPulse])

  const todayKey = getTodayKey()
  const historyStats = useMemo(
    () => analyzeHistory(tracker.records, todayKey),
    [tracker.records, todayKey],
  )
  const { year, month } = visibleMonth
  const firstWeekdayOffset = (new Date(year, month, 1).getDay() + 6) % 7
  const label = monthFormatter.format(new Date(year, month, 1))
  const selectedCount = tracker.records[selectedDate] ?? 0

  // 切换日期后旧滚动不得复用到新日期上。
  const activeTransition =
    countTransition &&
    countTransition.dateKey === selectedDate &&
    countTransition.to === selectedCount
      ? countTransition
      : null

  const handleAdjustClick = (delta: 1 | -1) => {
    if (viewMode !== 'calendar') return
    const from = selectedCount
    const to = Math.max(0, from + delta)
    if (to === from) return

    // 保存失败 / 未实际写入时不播放动画，保持数字与反馈同步。
    if (!onAdjust(delta)) return

    const id = feedbackIdRef.current + 1
    feedbackIdRef.current = id
    setAdjustFeedback({ id, delta })
    // 限制并发浮字数量，超出的丢弃最旧节点。
    setFloats((prev) => [...prev.slice(-4), { id, delta }])
    setCountTransition({
      id,
      dateKey: selectedDate,
      from,
      to,
      dir: delta === 1 ? 'up' : 'down',
    })
    setCellPulse({ id, dateKey: selectedDate, delta })
  }

  const handleShiftMonth = (delta: -1 | 1) => {
    const target = new Date(year, month + delta, 1)
    const nextYear = target.getFullYear()
    const nextMonth = target.getMonth()
    setVisibleMonth({ year: nextYear, month: nextMonth })

    // 切换月份：目标月份包含今天则选中今天，否则选中该月 1 号。
    const now = new Date()
    const containsToday =
      now.getFullYear() === nextYear && now.getMonth() === nextMonth
    onSelectDate(
      containsToday ? getTodayKey() : formatDateKey(nextYear, nextMonth, 1),
    )
  }

  return (
    <div className="calendar">
      <div className="calendar-header">
        <div
          className={`calendar-header-side calendar-header-side--month${
            viewMode === 'heatmap' ? ' is-hidden' : ''
          }`}
          aria-hidden={viewMode === 'heatmap'}
          inert={viewMode === 'heatmap'}
        >
          <h2 className="calendar-title">{label}</h2>
        </div>
        <button
          type="button"
          className={`calendar-tracker-toggle${
            viewMode === 'heatmap' ? ' is-active' : ''
          }`}
          onClick={onToggleViewMode}
          aria-pressed={viewMode === 'heatmap'}
          aria-label={`${tracker.title}: ${t(
            viewMode === 'calendar' ? 'app.showHeatmap' : 'app.showCalendar',
          )}`}
        >
          <span className="calendar-tracker-toggle-label">{tracker.title}</span>
        </button>
        <div
          className={`calendar-header-side calendar-header-side--nav${
            viewMode === 'heatmap' ? ' is-hidden' : ''
          }`}
          aria-hidden={viewMode === 'heatmap'}
          inert={viewMode === 'heatmap'}
        >
          <div className="calendar-nav">
            <button
              type="button"
              className="calendar-nav-button"
              onClick={() => handleShiftMonth(-1)}
              aria-label={t('app.prevMonth')}
            >
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
            <button
              type="button"
              className="calendar-nav-button"
              onClick={() => handleShiftMonth(1)}
              aria-label={t('app.nextMonth')}
            >
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <div className="calendar-panes">
        <div
          className={`calendar-pane calendar-pane--calendar${
            viewMode === 'calendar' ? ' is-active' : ''
          }`}
          aria-hidden={viewMode !== 'calendar'}
          inert={viewMode !== 'calendar'}
        >
          <div className="calendar-weekdays" aria-hidden="true">
            {weekdays.map((weekday, index) => (
              <span key={index} className="calendar-weekday">
                {weekday}
              </span>
            ))}
          </div>

          <div className="calendar-grid" role="group" aria-label={label}>
            {Array.from({ length: GRID_CELL_COUNT }, (_, index) => {
              const date = new Date(year, month, 1 - firstWeekdayOffset + index)
              const inMonth =
                date.getFullYear() === year && date.getMonth() === month

              if (!inMonth) {
                return (
                  <div
                    key={`outside-${index}`}
                    className="calendar-cell calendar-cell--blank"
                    aria-hidden="true"
                  />
                )
              }

              const day = date.getDate()
              const dateKey = formatDateKey(year, month, day)
              const isToday = dateKey === todayKey
              const isSelected = dateKey === selectedDate
              const isFuture = dateKey > todayKey
              const count = tracker.records[dateKey] ?? 0
              const level = levelForCount(count, historyStats.maxCount)
              // 无障碍名称与 tooltip 始终展示原始次数，不展示档位号。
              const countLabel = `${dayFormatter.format(date)}: ${count} ${count === 1 ? t('app.checkIn') : t('app.checkIns')}`

              let state: CellState
              if (isFuture) state = 'future'
              else if (count > 0) state = 'heat'
              else state = 'past'

              // 今天与普通格使用同一套热力填充与文字对比色逻辑。
              const heatStyle: CSSProperties | undefined =
                state === 'heat'
                  ? {
                      backgroundColor: levelColor(tracker.color, level),
                      color: textColorForLevel(level),
                    }
                  : undefined

              const pulse =
                cellPulse && cellPulse.dateKey === dateKey && isSelected
                  ? cellPulse
                  : null

              return (
                <button
                  key={dateKey}
                  type="button"
                  className={`calendar-cell calendar-cell--${state}${isToday ? ' calendar-cell--today' : ''}${isSelected ? ' calendar-cell--selected' : ''}`}
                  data-date={dateKey}
                  disabled={isFuture}
                  onClick={() => onSelectDate(dateKey)}
                  aria-label={countLabel}
                  aria-pressed={isSelected ? true : undefined}
                  aria-current={isToday ? 'date' : undefined}
                  style={heatStyle}
                >
                  <span
                    key={pulse ? `day-${pulse.id}` : 'day'}
                    className={`calendar-cell-day${pulse ? ' calendar-cell-day--pulse' : ''}`}
                  >
                    {day}
                  </span>
                  {isToday ? (
                    <span
                      className="calendar-cell-today-dot"
                      style={{ backgroundColor: pairedAccentColor(tracker.color) }}
                      aria-hidden="true"
                    />
                  ) : null}
                  {pulse ? (
                    <span
                      key={`ripple-${pulse.id}`}
                      className={`calendar-cell-ripple calendar-cell-ripple--${
                        pulse.delta === 1 ? 'add' : 'subtract'
                      }`}
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>

        <div
          className={`calendar-pane calendar-pane--heatmap${
            viewMode === 'heatmap' ? ' is-active' : ''
          }`}
          aria-hidden={viewMode !== 'heatmap'}
          inert={viewMode !== 'heatmap'}
        >
          <HeatmapView tracker={tracker} className="heatmap-view--embedded" />
        </div>
      </div>

      <div className="calendar-count-area">
        <span className="calendar-count" aria-live="polite" aria-atomic="true">
          {activeTransition ? (
            <>
              <span
                key={`out-${activeTransition.id}`}
                className={`calendar-count-digit calendar-count-digit--out calendar-count-digit--${activeTransition.dir}`}
                aria-hidden="true"
              >
                {activeTransition.from}
              </span>
              <span
                key={`in-${activeTransition.id}`}
                className={`calendar-count-digit calendar-count-digit--in calendar-count-digit--${activeTransition.dir}`}
              >
                {selectedCount}
              </span>
            </>
          ) : (
            <span key="static" className="calendar-count-digit">
              {selectedCount}
            </span>
          )}
        </span>
      </div>

      <div className="calendar-controls">
        <button
          type="button"
          className="calendar-adjust calendar-adjust--add"
          onClick={() => handleAdjustClick(1)}
          disabled={viewMode !== 'calendar'}
          aria-label={t('app.addCheckIn')}
        >
          <span
            key={
              adjustFeedback?.delta === 1
                ? `add-${adjustFeedback.id}`
                : 'add-idle'
            }
            className={`calendar-adjust-label${
              adjustFeedback?.delta === 1 ? ' calendar-adjust-label--tap' : ''
            }`}
          >
            +1
          </span>
        </button>
        <button
          type="button"
          className="calendar-adjust calendar-adjust--subtract"
          onClick={() => handleAdjustClick(-1)}
          disabled={viewMode !== 'calendar' || selectedCount <= 0}
          aria-label={t('app.removeCheckIn')}
        >
          <span
            key={
              adjustFeedback?.delta === -1
                ? `subtract-${adjustFeedback.id}`
                : 'subtract-idle'
            }
            className={`calendar-adjust-label${
              adjustFeedback?.delta === -1
                ? ' calendar-adjust-label--tap'
                : ''
            }`}
          >
            −1
          </span>
        </button>
        <div className="calendar-adjust-floats" aria-hidden="true">
          {floats.map((item) => (
            <AdjustFloat
              key={item.id}
              id={item.id}
              delta={item.delta}
              onDone={dismissFloat}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

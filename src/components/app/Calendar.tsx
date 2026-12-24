import { useMemo, useState, type CSSProperties } from 'react'
import {
  levelColor,
  levelForCount,
  levelTextColor,
  textColorForLevel,
} from '../../lib/color'
import { useI18n } from '../../lib/i18n'
import type { Tracker } from '../../lib/trackerStore'

interface CalendarProps {
  tracker: Tracker
  /** 当前选中日期，格式 YYYY-MM-DD（本地日期）。 */
  selectedDate: string
  onSelectDate: (dateKey: string) => void
  onAdjust: (delta: 1 | -1) => void
}

interface VisibleMonth {
  year: number
  month: number
}

/** 填充状态与「选中」正交：选中由额外的 calendar-cell--selected 类表达。 */
type CellState = 'blank' | 'today' | 'heat' | 'past' | 'future'

const GRID_CELL_COUNT = 42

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

  const todayKey = getTodayKey()
  const { year, month } = visibleMonth
  const firstWeekdayOffset = (new Date(year, month, 1).getDay() + 6) % 7
  const label = monthFormatter.format(new Date(year, month, 1))
  const selectedCount = tracker.records[selectedDate] ?? 0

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
        <h2 className="calendar-title">{label}</h2>
        <span className="calendar-tracker-title">{tracker.title}</span>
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
          const level = levelForCount(count, tracker.scale)
          // 无障碍名称与 tooltip 始终展示原始次数，不展示档位号。
          const countLabel = `${dayFormatter.format(date)}: ${count} ${count === 1 ? t('app.checkIn') : t('app.checkIns')}`

          let state: CellState
          if (isToday) state = 'today'
          else if (isFuture) state = 'future'
          else if (count > 0) state = 'heat'
          else state = 'past'

          const heatStyle: CSSProperties | undefined =
            state === 'heat'
              ? {
                  backgroundColor: levelColor(tracker.color, level),
                  color: textColorForLevel(level),
                }
              : undefined

          // 今天格：字体加粗 + 用字体颜色表示今天的频次（0 次保持原色 text）。
          const todayStyle: CSSProperties | undefined =
            state === 'today' && count > 0
              ? { color: levelTextColor(tracker.color, level) }
              : undefined

          return (
            <button
              key={dateKey}
              type="button"
              className={`calendar-cell calendar-cell--${state}${isSelected ? ' calendar-cell--selected' : ''}`}
              data-date={dateKey}
              disabled={isFuture}
              onClick={() => onSelectDate(dateKey)}
              aria-label={countLabel}
              aria-pressed={isSelected ? true : undefined}
              aria-current={isToday ? 'date' : undefined}
              style={heatStyle ?? todayStyle}
            >
              {day}
            </button>
          )
        })}
      </div>

      <div className="calendar-count-area">
        <span className="calendar-count">{selectedCount}</span>
      </div>

      <div className="calendar-controls">
        <button
          type="button"
          className="calendar-adjust calendar-adjust--add"
          onClick={() => onAdjust(1)}
          aria-label={t('app.addCheckIn')}
        >
          +1
        </button>
        <button
          type="button"
          className="calendar-adjust calendar-adjust--subtract"
          onClick={() => onAdjust(-1)}
          disabled={selectedCount <= 0}
          aria-label={t('app.removeCheckIn')}
        >
          −1
        </button>
      </div>
    </div>
  )
}

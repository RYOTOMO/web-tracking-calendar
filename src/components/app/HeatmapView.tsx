import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  analyzeHistory,
  levelColor,
  levelForCount,
  type HeatLevel,
} from '../../lib/color'
import { useI18n } from '../../lib/i18n'
import type { Tracker } from '../../lib/trackerStore'

export interface HeatmapViewProps {
  tracker: Tracker | null
  className?: string
}

interface HeatmapStyle extends CSSProperties {
  '--heat-color'?: string
}

/** 最少展示 53 周（一年）；真实记录更早时继续向左延伸。 */
const MIN_WEEKS = 53
/** 单列步进：10px 单元格 + 3px 列间距，月份标签按此定位。 */
const WEEK_STEP_PX = 13
const FALLBACK_COLOR = '#1e66f5'

interface HeatDay {
  key: string
  count: number
  level: HeatLevel
  future: boolean
}

interface HeatWeek {
  days: HeatDay[]
}

interface MonthLabel {
  week: number
  label: string
}

interface HeatmapData {
  weeks: HeatWeek[]
  yearLabels: MonthLabel[]
  monthLabels: MonthLabel[]
  weekdayLabels: string[]
  total: number
  rangeLabel: string
}

interface HeatmapTooltip {
  dateKey: string
  count: number
  x: number
  y: number
  placement: 'above' | 'below'
}

interface SmoothScrollState {
  rafId: number | null
  target: number | null
  /** 本轮缓动的起始位置与起始时间，用于避免读取被浏览器取整的 scrollLeft 造成漂移。 */
  from: number
  startedAt: number
}

/** 立即取消正在进行的平滑滚动（切换 tracker、用户接管滚动时调用）。 */
function cancelSmoothScroll(state: SmoothScrollState) {
  if (state.rafId !== null) {
    window.cancelAnimationFrame(state.rafId)
    state.rafId = null
  }
  state.target = null
  state.from = 0
  state.startedAt = 0
}

/** 生成稳定的本地日期键 YYYY-MM-DD（不使用 toISOString，避免 UTC 偏移跨天）。 */
function formatDateKey(year: number, monthIndex: number, day: number): string {
  const month = String(monthIndex + 1).padStart(2, '0')
  const date = String(day).padStart(2, '0')
  return `${year}-${month}-${date}`
}

/** 返回给定日期所在周的周一（本地日期）。 */
function getWeekMonday(date: Date): Date {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const offset = (monday.getDay() + 6) % 7
  monday.setDate(monday.getDate() - offset)
  return monday
}

/** 估算月份标签像素宽度（用于多月份相邻时避免重叠与越界）。 */
function createLabelMeasurer(): (label: string) => number {
  if (typeof document === 'undefined') {
    return (label) => Array.from(label).length * 7
  }
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) return (label) => Array.from(label).length * 7
  context.font = '500 11px "Inter Variable", "Noto Sans SC Variable", sans-serif'
  return (label) => context.measureText(label).width
}

/** 替换 `{name}` 占位符。 */
function formatMessage(
  template: string,
  params: Record<string, string>,
): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? params[name] : match,
  )
}

/**
 * 可复用热图主体：展示当前 tracker 从最早真实记录至今的全部历史（允许横向滚动），
 * 最少保留近 53 周；配色沿用站点颜色系统（主题色与 base 的 4 档混色）。
 */
export function HeatmapView({ tracker, className }: HeatmapViewProps) {
  const { t, locale } = useI18n()
  const today = new Date()
  const todayKey = formatDateKey(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  )
  const heatColor = tracker?.color ?? FALLBACK_COLOR
  const historyStats = useMemo(
    () => analyzeHistory(tracker?.records ?? {}, todayKey),
    [tracker, todayKey],
  )

  const {
    weeks,
    yearLabels,
    monthLabels,
    weekdayLabels,
    total,
    rangeLabel,
  } = useMemo<HeatmapData>(() => {
      const [todayYear, todayMonth, todayDay] = todayKey.split('-').map(Number)
      const dayToday = new Date(todayYear, todayMonth - 1, todayDay)
      // 周一起始：0 = 周一 … 6 = 周日
      const currentWeekMonday = getWeekMonday(dayToday)
      const minStart = new Date(currentWeekMonday)
      minStart.setDate(currentWeekMonday.getDate() - (MIN_WEEKS - 1) * 7)

      // 当前 tracker 截至“今天”的全部真实记录（不设时间上限）。
      const validRecords: Record<string, number> = {}
      let earliestKey: string | null = null
      if (tracker) {
        for (const [dateKey, rawCount] of Object.entries(tracker.records)) {
          if (dateKey > todayKey) continue
          if (!Number.isFinite(rawCount) || rawCount <= 0) continue
          validRecords[dateKey] = rawCount
          if (earliestKey === null || dateKey < earliestKey) earliestKey = dateKey
        }
      }

      let startDate = minStart
      if (earliestKey) {
        const [year, month, day] = earliestKey.split('-').map(Number)
        const earliestMonday = getWeekMonday(new Date(year, month - 1, day))
        // 有更早的真实记录时无限向左扩展，最少保证一年窗口。
        if (earliestMonday < minStart) startDate = earliestMonday
      }

      const startUtc = Date.UTC(
        startDate.getFullYear(),
        startDate.getMonth(),
        startDate.getDate(),
      )
      const endUtc = Date.UTC(
        currentWeekMonday.getFullYear(),
        currentWeekMonday.getMonth(),
        currentWeekMonday.getDate(),
      )
      const weekCount =
        Math.round((endUtc - startUtc) / (7 * 86400000)) + 1

      const heatWeeks: HeatWeek[] = []
      let totalCheckIns = 0

      for (let weekIndex = 0; weekIndex < weekCount; weekIndex += 1) {
        const days: HeatDay[] = []
        for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
          const date = new Date(startDate)
          date.setDate(startDate.getDate() + weekIndex * 7 + dayIndex)
          const key = formatDateKey(
            date.getFullYear(),
            date.getMonth(),
            date.getDate(),
          )
          const future = key > todayKey
          let count = 0
          if (!future) {
            count = validRecords[key] ?? 0
            totalCheckIns += count
          }
          days.push({
            key,
            count,
            level: levelForCount(count, historyStats.maxCount),
            future,
          })
        }
        heatWeeks.push({ days })
      }

      // 年份与月份分两行：年份标在每年 1 月所在列（首列兜底），月份按实际宽度避免重叠/越界。
      const monthFormatter = new Intl.DateTimeFormat(locale, {
        month: 'short',
      })
      const measureLabel = createLabelMeasurer()
      const gridWidth = weekCount * WEEK_STEP_PX - 3
      const yearLabels: MonthLabel[] = []
      const labels: MonthLabel[] = []

      for (let weekIndex = 0; weekIndex < weekCount; weekIndex += 1) {
        let marker: Date | null = null
        for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
          const date = new Date(startDate)
          date.setDate(startDate.getDate() + weekIndex * 7 + dayIndex)
          if (date.getDate() === 1) {
            marker = date
            break
          }
        }
        if (!marker && weekIndex === 0) marker = startDate
        if (!marker) continue

        const left = weekIndex * WEEK_STEP_PX

        // 年份行：首周或任意包含 1 月 1 日的周标出年份
        const weekHasNewYear = marker.getMonth() === 0 && marker.getDate() === 1
        if (weekIndex === 0 || weekHasNewYear) {
          const yearLabel = String(marker.getFullYear())
          const yearWidth = measureLabel(yearLabel) + 2
          if (left + yearWidth <= gridWidth) {
            const previousYear = yearLabels[yearLabels.length - 1]
            if (
              !previousYear ||
              left >=
                previousYear.week * WEEK_STEP_PX +
                  measureLabel(previousYear.label) +
                  4
            ) {
              yearLabels.push({ week: weekIndex, label: yearLabel })
            }
          }
        }

        // 月份行：全部使用短月份名，与年份行配合阅读
        const label = monthFormatter.format(marker)
        const width = measureLabel(label) + 2
        if (left + width > gridWidth) continue

        const previous = labels[labels.length - 1]
        if (previous) {
          const previousWidth = measureLabel(previous.label) + 2
          const previousLeft = previous.week * WEEK_STEP_PX
          if (left < previousLeft + previousWidth + 2) {
            // 过近时：起始残缺月份被后一个更完整的月份替换，其余情况跳过当前标签。
            if (previous.week === 0) {
              labels[labels.length - 1] = { week: weekIndex, label }
            }
            continue
          }
        }
        labels.push({ week: weekIndex, label })
      }

      const weekdayFormatter = new Intl.DateTimeFormat(locale, {
        weekday: 'short',
      })
      // 2024-01-01 是周一，依次生成周一起始的 7 个星期缩写。
      const weekdayLabels = Array.from({ length: 7 }, (_, index) =>
        weekdayFormatter.format(new Date(2024, 0, 1 + index)),
      )

      const rangeFormatter = new Intl.DateTimeFormat(locale, {
        month: 'short',
        year: 'numeric',
      })

      return {
        weeks: heatWeeks,
        yearLabels,
        monthLabels: labels,
        weekdayLabels,
        total: totalCheckIns,
        rangeLabel: `${rangeFormatter.format(startDate)} – ${rangeFormatter.format(dayToday)}`,
      }
    }, [tracker, locale, todayKey, historyStats.maxCount])

  const numberFormatter = useMemo(
    () => new Intl.NumberFormat(locale),
    [locale],
  )
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
    [locale],
  )

  const totalText = numberFormatter.format(total)
  const summaryText =
    total === 0
      ? t('heatmap.summaryZero')
      : total === 1
        ? t('heatmap.summaryOne')
        : formatMessage(t('heatmap.summaryOther'), { count: totalText })

  const [tooltip, setTooltip] = useState<HeatmapTooltip | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const smoothScrollRef = useRef<SmoothScrollState>({
    rafId: null,
    target: null,
    from: 0,
    startedAt: 0,
  })
  const weekCount = weeks.length
  const trackerId = tracker?.id ?? null

  // 默认滚动到最右侧（最新记录）；切换 tracker 或历史范围变化时也回到最新端。
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    cancelSmoothScroll(smoothScrollRef.current)
    // 首次定位直接跳到最新端，不播平滑动画。
    scroller.scrollLeft = scroller.scrollWidth
  }, [weekCount, trackerId])

  // 鼠标滚轮在热图上转换为平滑的横向滚动；到达两端后把滚动交还页面。
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const state = smoothScrollRef.current

    const animate = (now: number) => {
      if (state.target === null) {
        state.rafId = null
        return
      }
      const elapsed = Math.max(0, now - state.startedAt)
      // 基础指数阻尼缓动（与帧率无关）：按起始位置与经过时间直接求值，避免被取整的 scrollLeft 累积误差。
      const progress = 1 - Math.exp(-elapsed / 80)
      const remaining = Math.abs(state.target - state.from) * (1 - progress)
      if (remaining < 0.5) {
        scroller.scrollLeft = state.target
        state.target = null
        state.rafId = null
        return
      }
      scroller.scrollLeft =
        state.from + (state.target - state.from) * progress
      state.rafId = window.requestAnimationFrame(animate)
    }

    const startSmoothScroll = (next: number) => {
      state.from = scroller.scrollLeft
      state.target = next
      state.startedAt = performance.now()
      if (state.rafId === null) {
        state.rafId = window.requestAnimationFrame(animate)
      }
    }

    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return
      if (event.deltaX === 0 && event.deltaY === 0) return
      // 横向滚轮/触控板交给浏览器原生滚动（触控板本身平滑），并停止自定义缓动。
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
        cancelSmoothScroll(state)
        return
      }
      if (scroller.scrollWidth <= scroller.clientWidth) return

      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? scroller.clientWidth
            : 1
      const delta = event.deltaY * unit
      const maxScroll = scroller.scrollWidth - scroller.clientWidth
      // 以缓动目标为基准判断边界：到达两端后不再拦截，让页面继续纵向滚动。
      const base = state.target ?? scroller.scrollLeft
      if ((delta < 0 && base <= 0) || (delta > 0 && base >= maxScroll - 0.5)) {
        return
      }

      event.preventDefault()
      const next = Math.max(0, Math.min(maxScroll, base + delta))

      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        cancelSmoothScroll(state)
        scroller.scrollLeft = next
        return
      }

      startSmoothScroll(next)
    }

    // 用户拖动滚动条、触摸或键盘接管时停止缓动，避免与原生输入争抢。
    const handleUserScroll = () => cancelSmoothScroll(state)

    scroller.addEventListener('wheel', handleWheel, { passive: false })
    scroller.addEventListener('pointerdown', handleUserScroll)
    scroller.addEventListener('touchstart', handleUserScroll, { passive: true })
    scroller.addEventListener('keydown', handleUserScroll)

    return () => {
      cancelSmoothScroll(state)
      scroller.removeEventListener('wheel', handleWheel)
      scroller.removeEventListener('pointerdown', handleUserScroll)
      scroller.removeEventListener('touchstart', handleUserScroll)
      scroller.removeEventListener('keydown', handleUserScroll)
    }
  }, [])

  // 滚动或窗口尺寸变化时立即收起提示，避免 fixed 定位与格子脱节。
  useEffect(() => {
    if (!tooltip) return
    const hideTooltip = () => setTooltip(null)
    window.addEventListener('scroll', hideTooltip, true)
    window.addEventListener('resize', hideTooltip)
    return () => {
      window.removeEventListener('scroll', hideTooltip, true)
      window.removeEventListener('resize', hideTooltip)
    }
  }, [tooltip])

  const handleCellEnter = (
    event: ReactPointerEvent<HTMLSpanElement>,
    day: HeatDay,
  ) => {
    // 触摸端不弹悬浮提示，避免点按后残留。
    if (event.pointerType === 'touch') return
    const rect = event.currentTarget.getBoundingClientRect()
    const viewportWidth = window.innerWidth
    const halfTooltip = Math.min(132, viewportWidth / 2 - 8)
    const centerX = rect.left + rect.width / 2
    const x = Math.min(Math.max(centerX, halfTooltip), viewportWidth - halfTooltip)
    const showBelow = rect.top < 56

    setTooltip({
      dateKey: day.key,
      count: day.count,
      x,
      y: showBelow ? rect.bottom + 8 : rect.top - 8,
      placement: showBelow ? 'below' : 'above',
    })
  }

  const handleCellLeave = () => {
    setTooltip(null)
  }

  let tooltipDate = ''
  let tooltipCountText = ''
  if (tooltip) {
    const [year, month, day] = tooltip.dateKey.split('-').map(Number)
    tooltipDate = dateFormatter.format(new Date(year, month - 1, day))
    const countText = numberFormatter.format(tooltip.count)
    tooltipCountText =
      tooltip.count === 0
        ? t('heatmap.countZero')
        : tooltip.count === 1
          ? t('heatmap.countOne')
          : formatMessage(t('heatmap.countOther'), { count: countText })
  }

  const viewStyle: HeatmapStyle = { '--heat-color': heatColor }

  return (
    <div
      className={`heatmap-view${className ? ` ${className}` : ''}`}
      style={viewStyle}
    >
      <div className="heatmap-header">
        <h2 className="heatmap-summary">{summaryText}</h2>
      </div>

      <div className="heatmap-body">
        {/* 星期标签固定在左侧，不随热图横向滚动移出视野 */}
        <div className="heatmap-weekdays" aria-hidden="true">
          {weekdayLabels.map((label, index) => (
            <span key={label} className="heatmap-weekday">
              {index === 0 || index === 2 || index === 4 ? label : ''}
            </span>
          ))}
        </div>

        <div
          ref={scrollRef}
          className="heatmap-scroll"
          role="region"
          tabIndex={0}
          aria-label={t('heatmap.scrollLabel')}
          onScroll={() => setTooltip(null)}
        >
          <div className="heatmap-canvas">
            <div
              className="heatmap-years"
              aria-hidden="true"
              style={{ width: weekCount * WEEK_STEP_PX - 3 }}
            >
              {yearLabels.map(({ week, label }) => (
                <span
                  key={`${week}-${label}`}
                  className="heatmap-year"
                  style={{ left: week * WEEK_STEP_PX }}
                >
                  {label}
                </span>
              ))}
            </div>
            <div
              className="heatmap-months"
              aria-hidden="true"
              style={{ width: weekCount * WEEK_STEP_PX - 3 }}
            >
              {monthLabels.map(({ week, label }) => (
                <span
                  key={`${week}-${label}`}
                  className="heatmap-month"
                  style={{ left: week * WEEK_STEP_PX }}
                >
                  {label}
                </span>
              ))}
            </div>

            <div
              className="heatmap-grid"
              role="img"
              aria-label={`${t('heatmap.title')}: ${summaryText}`}
            >
              {weeks.flatMap((week) =>
                week.days.map((day) => (
                  <span
                    key={day.key}
                    data-date={day.key}
                    className={`heatmap-cell heatmap-cell--level-${day.level}${
                      day.future ? ' heatmap-cell--future' : ''
                    }`}
                    style={
                      !day.future && day.level > 0
                        ? { backgroundColor: levelColor(heatColor, day.level) }
                        : undefined
                    }
                    aria-hidden="true"
                    onPointerEnter={
                      day.future
                        ? undefined
                        : (event) => handleCellEnter(event, day)
                    }
                    onPointerLeave={day.future ? undefined : handleCellLeave}
                  />
                )),
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="heatmap-footer">
        <span className="heatmap-range">{rangeLabel}</span>
        <div className="heatmap-legend" aria-hidden="true">
          <span>{t('heatmap.less')}</span>
          {[0, 1, 2, 3, 4].map((level) => (
            <span
              key={level}
              className={`heatmap-legend-cell heatmap-cell--level-${level}`}
              style={
                level > 0
                  ? { backgroundColor: levelColor(heatColor, level) }
                  : undefined
              }
            />
          ))}
          <span>{t('heatmap.more')}</span>
        </div>
      </div>

      {tooltip && (
        <div
          className={`heatmap-tooltip${
            tooltip.placement === 'below' ? ' heatmap-tooltip--below' : ''
          }`}
          role="tooltip"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          <span className="heatmap-tooltip-date">{tooltipDate}</span>
          <span className="heatmap-tooltip-count">{tooltipCountText}</span>
        </div>
      )}
    </div>
  )
}

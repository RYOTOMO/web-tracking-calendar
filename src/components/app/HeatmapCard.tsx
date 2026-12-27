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
  SCALE_THRESHOLDS,
  levelColor,
  levelForCount,
  type HeatLevel,
  type Scale,
} from '../../lib/color'
import { useI18n } from '../../lib/i18n'
import type { Tracker } from '../../lib/trackerStore'
import { formatDateKey } from './Calendar'

interface HeatmapCardProps {
  /** 当前激活的 tracker；不存在时展示默认蓝色的演示数据。 */
  tracker: Tracker | null
}

interface HeatmapStyle extends CSSProperties {
  '--heat-color'?: string
}

/**
 * 独立热图卡片：展示当前 tracker 从最早记录至今的全部历史（允许横向滚动），
 * 最少保留近 53 周；配色沿用站点颜色系统（主题色与 base 的 4 档混色）。
 */

/**
 * 仅用于预览热图在不同月份下的布局：覆盖本容器的「今天」，不影响主日历与其他 UI。
 * 设为 null 即恢复真实日期；月份按 1–12 填写。
 */
const PREVIEW_TODAY: { year: number; month: number; day: number } | null = {
  year: 2026,
  month: 5,
  day: 15,
}

/** 无记录 / 无 tracker 时的演示数据起点：固定 2024-01-01（周一），用于展示多年横向滚动。 */
const DEMO_START = { year: 2024, month: 1, day: 1 }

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
  isPreview: boolean
  rangeLabel: string
}

interface HeatmapTooltip {
  dateKey: string
  count: number
  x: number
  y: number
  placement: 'above' | 'below'
}

function resolveTodayDate(): Date {
  if (PREVIEW_TODAY) {
    return new Date(
      PREVIEW_TODAY.year,
      PREVIEW_TODAY.month - 1,
      PREVIEW_TODAY.day,
    )
  }
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

/** 返回给定日期所在周的周一（本地日期）。 */
function getWeekMonday(date: Date): Date {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const offset = (monday.getDay() + 6) % 7
  monday.setDate(monday.getDate() - offset)
  return monday
}

/** 确定性字符串哈希（FNV-1a + 末尾扰动），保证演示数据每次刷新一致。 */
function hashDateKey(dateKey: string): number {
  let hash = 2166136261
  for (let index = 0; index < dateKey.length; index += 1) {
    hash ^= dateKey.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  hash ^= hash >>> 15
  hash = Math.imul(hash, 2246822507)
  hash ^= hash >>> 13
  return hash >>> 0
}

/** 演示数据按当前 tracker 的 Daily scale 生成落在各档区间内的原始次数。 */
function demoCountForDate(
  dateKey: string,
  todayKey: string,
  scale: Scale,
): number {
  const thresholds = SCALE_THRESHOLDS[scale]
  const hash = hashDateKey(dateKey)
  let count = 0

  if (hash % 100 < 62) {
    const intensity = Math.floor(hash / 100) % 100
    let level: 1 | 2 | 3 | 4
    if (intensity < 34) level = 1
    else if (intensity < 62) level = 2
    else if (intensity < 84) level = 3
    else level = 4

    const lower = thresholds[level - 1]
    let upper: number
    if (level === 1) upper = thresholds[1] - 1
    else if (level === 2) upper = thresholds[2] - 1
    else if (level === 3) upper = thresholds[3] - 1
    else upper = lower + Math.max(1, Math.round(lower * 0.15))
    const span = Math.max(1, upper - lower + 1)
    count = lower + (Math.floor(hash / 10000) % span)
  }

  // 保证今天在演示数据里也有可见记录（第 2 档）
  if (dateKey === todayKey && count === 0) count = thresholds[1]
  return count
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

export default function HeatmapCard({ tracker }: HeatmapCardProps) {
  const { t, locale } = useI18n()
  const todayDate = resolveTodayDate()
  const todayKey = formatDateKey(
    todayDate.getFullYear(),
    todayDate.getMonth(),
    todayDate.getDate(),
  )
  const heatColor = tracker?.color ?? FALLBACK_COLOR

  const {
    weeks,
    yearLabels,
    monthLabels,
    weekdayLabels,
    total,
    isPreview,
    rangeLabel,
  } = useMemo<HeatmapData>(() => {
      const [todayYear, todayMonth, todayDay] = todayKey.split('-').map(Number)
      const today = new Date(todayYear, todayMonth - 1, todayDay)
      // 周一起始：0 = 周一 … 6 = 周日
      const currentWeekMonday = getWeekMonday(today)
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

      const preview = earliestKey === null
      let startDate = minStart
      if (earliestKey) {
        const [year, month, day] = earliestKey.split('-').map(Number)
        const earliestMonday = getWeekMonday(new Date(year, month - 1, day))
        // 有更早的真实记录时无限向左扩展，最少保证一年窗口。
        if (earliestMonday < minStart) startDate = earliestMonday
      } else {
        const demoStart = new Date(
          DEMO_START.year,
          DEMO_START.month - 1,
          DEMO_START.day,
        )
        // 演示数据从 2024-01-01 开始（若比最小窗口更早），展示多年横向滚动。
        if (demoStart < startDate) startDate = demoStart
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

      const scale: Scale = tracker?.scale ?? 'standard'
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
            count = preview
              ? demoCountForDate(key, todayKey, scale)
              : (validRecords[key] ?? 0)
            totalCheckIns += count
          }
          days.push({
            key,
            count,
            level: levelForCount(count, scale),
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
        isPreview: preview,
        rangeLabel: `${rangeFormatter.format(startDate)} – ${rangeFormatter.format(today)}`,
      }
    }, [tracker, locale, todayKey])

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
  const weekCount = weeks.length
  const trackerId = tracker?.id ?? null

  // 默认滚动到最右侧（最新记录）；切换 tracker 或历史范围变化时也回到最新端。
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    scroller.scrollLeft = scroller.scrollWidth
  }, [weekCount, trackerId])

  // 鼠标滚轮在热图上转换为横向滚动；到达两端后把滚动交还页面。
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return

    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      if (scroller.scrollWidth <= scroller.clientWidth) return

      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
      const maxScroll = scroller.scrollWidth - scroller.clientWidth
      const atStart = scroller.scrollLeft <= 0
      const atEnd = scroller.scrollLeft >= maxScroll - 1
      if ((delta < 0 && atStart) || (delta > 0 && atEnd)) return

      event.preventDefault()
      scroller.scrollLeft = Math.max(
        0,
        Math.min(maxScroll, scroller.scrollLeft + delta),
      )
    }

    scroller.addEventListener('wheel', handleWheel, { passive: false })
    return () => scroller.removeEventListener('wheel', handleWheel)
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

  const cardStyle: HeatmapStyle = { '--heat-color': heatColor }

  return (
    <section
      className="heatmap-card"
      style={cardStyle}
      aria-label={t('heatmap.title')}
    >
      <div className="heatmap-header">
        <h2 className="heatmap-summary">{summaryText}</h2>
        {isPreview && (
          <span className="heatmap-preview-badge">{t('heatmap.preview')}</span>
        )}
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

          <div className="heatmap-body">
            <div className="heatmap-weekdays" aria-hidden="true">
              {weekdayLabels.map((label, index) => (
                <span key={label} className="heatmap-weekday">
                  {index === 0 || index === 2 || index === 4 ? label : ''}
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
    </section>
  )
}

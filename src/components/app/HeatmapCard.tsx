import {
  useEffect,
  useMemo,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { HeatLevel } from '../../lib/color'
import { useI18n } from '../../lib/i18n'
import type { Tracker } from '../../lib/trackerStore'
import { formatDateKey } from './Calendar'

interface HeatmapCardProps {
  /** 当前用户的全部 trackers；热图按天聚合所有 tracker 的原始次数。 */
  trackers: Tracker[]
}

/**
 * GitHub 风格贡献热图：固定 53 周 × 7 天（周一起始），
 * 默认聚合当前用户近一年所有 tracker 的打卡次数；
 * 若近一年没有任何真实记录，则使用确定性演示数据，并标注 Preview data。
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

const WEEKS = 53
/** 单列步进：10px 单元格 + 3px 列间距，月份标签按此定位。 */
const WEEK_STEP_PX = 13
/** 末列放不下月份文字时跳过标签，避免溢出卡片。 */
const LAST_LABEL_WEEK = 50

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
  monthLabels: MonthLabel[]
  weekdayLabels: string[]
  total: number
  isPreview: boolean
}

interface HeatmapTooltip {
  dateKey: string
  count: number
  x: number
  y: number
  placement: 'above' | 'below'
}

/** 聚合后的每日次数 → 4 档热力：1、2–3、4–6、7+。 */
function heatLevelForCount(count: number): HeatLevel {
  if (!Number.isFinite(count) || count <= 0) return 0
  if (count >= 7) return 4
  if (count >= 4) return 3
  if (count >= 2) return 2
  return 1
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

function demoCountForDate(dateKey: string, todayKey: string): number {
  const hash = hashDateKey(dateKey)
  let count = 0

  if (hash % 100 < 62) {
    const intensity = Math.floor(hash / 100) % 100
    if (intensity < 34) count = 1
    else if (intensity < 58) count = 2 + (intensity % 2)
    else if (intensity < 82) count = 4 + (intensity % 2)
    else count = 7 + (intensity % 3)
  }

  // 保证今天在演示数据里也有可见记录
  if (dateKey === todayKey && count === 0) count = 3
  return count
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

export default function HeatmapCard({ trackers }: HeatmapCardProps) {
  const { t, locale } = useI18n()
  const todayDate = resolveTodayDate()
  const todayKey = formatDateKey(
    todayDate.getFullYear(),
    todayDate.getMonth(),
    todayDate.getDate(),
  )

  const { weeks, monthLabels, weekdayLabels, total, isPreview } =
    useMemo<HeatmapData>(() => {
      const [todayYear, todayMonth, todayDay] = todayKey.split('-').map(Number)
      const today = new Date(todayYear, todayMonth - 1, todayDay)
      // 周一起始：0 = 周一 … 6 = 周日
      const mondayOffset = (today.getDay() + 6) % 7
      const currentWeekMonday = new Date(today)
      currentWeekMonday.setDate(today.getDate() - mondayOffset)
      const startDate = new Date(currentWeekMonday)
      startDate.setDate(currentWeekMonday.getDate() - (WEEKS - 1) * 7)

      const startKey = formatDateKey(
        startDate.getFullYear(),
        startDate.getMonth(),
        startDate.getDate(),
      )

      // 汇总所有 tracker 在展示区间内的原始次数（同一天多 tracker 直接相加）。
      const realCounts: Record<string, number> = {}
      let realTotal = 0
      for (const tracker of trackers) {
        for (const [dateKey, count] of Object.entries(tracker.records)) {
          if (dateKey < startKey || dateKey > todayKey) continue
          if (!Number.isFinite(count) || count <= 0) continue
          realCounts[dateKey] = (realCounts[dateKey] ?? 0) + count
          realTotal += count
        }
      }

      const preview = realTotal === 0
      const heatWeeks: HeatWeek[] = []
      let totalContributions = 0

      for (let weekIndex = 0; weekIndex < WEEKS; weekIndex += 1) {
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
              ? demoCountForDate(key, todayKey)
              : (realCounts[key] ?? 0)
            totalContributions += count
          }
          days.push({
            key,
            count,
            level: heatLevelForCount(count),
            future,
          })
        }
        heatWeeks.push({ days })
      }

      // 月份标签放在包含每月 1 号的周列；首周若没有 1 号则标出起始月份。
      const monthFormatter = new Intl.DateTimeFormat(locale, {
        month: 'short',
      })
      const labels: MonthLabel[] = []
      for (let weekIndex = 0; weekIndex < WEEKS; weekIndex += 1) {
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
        if (!marker || weekIndex > LAST_LABEL_WEEK) continue

        const label = monthFormatter.format(marker)
        const previous = labels[labels.length - 1]
        // 起始残缺月份与下个月只隔 1–2 周时，保留更完整的后一个月份，避免标签重叠。
        if (previous && weekIndex - previous.week < 3) {
          labels[labels.length - 1] = { week: weekIndex, label }
        } else {
          labels.push({ week: weekIndex, label })
        }
      }

      const weekdayFormatter = new Intl.DateTimeFormat(locale, {
        weekday: 'short',
      })
      // 2024-01-01 是周一，依次生成周一起始的 7 个星期缩写。
      const weekdayLabels = Array.from({ length: 7 }, (_, index) =>
        weekdayFormatter.format(new Date(2024, 0, 1 + index)),
      )

      return {
        weeks: heatWeeks,
        monthLabels: labels,
        weekdayLabels,
        total: totalContributions,
        isPreview: preview,
      }
    }, [trackers, locale, todayKey])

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

  return (
    <section className="heatmap-card" aria-label={t('heatmap.title')}>
      <div className="heatmap-header">
        <h2 className="heatmap-summary">{summaryText}</h2>
        {isPreview && (
          <span className="heatmap-preview-badge">{t('heatmap.preview')}</span>
        )}
      </div>

      <div className="heatmap-scroll">
        <div className="heatmap-canvas">
          <div className="heatmap-months" aria-hidden="true">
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
        <div className="heatmap-legend" aria-hidden="true">
          <span>{t('heatmap.less')}</span>
          {[0, 1, 2, 3, 4].map((level) => (
            <span
              key={level}
              className={`heatmap-legend-cell heatmap-cell--level-${level}`}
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

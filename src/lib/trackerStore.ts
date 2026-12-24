/**
 * Tracker 数据层 —— 当前为纯前端模拟（localStorage）。
 *
 * 存储键：`wt_trackers`
 * 结构：{ [username: string]: Tracker[] }
 *   Tracker = { id, title, color, records: { 'YYYY-MM-DD': count } }
 * 每个用户只读写自己的 key，实现按用户名隔离。
 *
 * TODO(真实后端 / Go API 接入)：本文件整体替换为 API 调用：
 *   - GET    /api/trackers                    读取当前登录用户的 tracker 列表
 *   - POST   /api/trackers                    新建 tracker
 *   - DELETE /api/trackers/:id                删除 tracker
 *   - PUT    /api/trackers/:id/records        更新某天打卡次数（或 POST /api/trackers/:id/records）
 * 会话通过 HttpOnly Cookie 携带，前端不再直接保存或拼接用户数据。
 */

import type { Scale } from './color'

export const TRACKERS_STORAGE_KEY = 'wt_trackers'

export interface Tracker {
  id: string
  title: string
  color: string
  /** 频率刻度（Daily scale）；旧数据缺少该字段时在 normalize 中回退为 'standard'。 */
  scale: Scale
  /** 键为本地日期 YYYY-MM-DD，值为正整数打卡次数。 */
  records: Record<string, number>
}

export type SaveTrackersResult =
  | { ok: true }
  | { ok: false; reason: 'quota' | 'storage' }

type TrackerMap = Record<string, Tracker[]>

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/
const FALLBACK_COLOR = '#1e66f5'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeRecords(value: unknown): Record<string, number> {
  const records: Record<string, number> = {}
  if (!isRecord(value)) return records

  for (const [dateKey, rawCount] of Object.entries(value)) {
    if (!DATE_KEY_PATTERN.test(dateKey)) continue
    if (typeof rawCount !== 'number' || !Number.isFinite(rawCount)) continue
    const count = Math.floor(rawCount)
    if (count > 0) records[dateKey] = count
  }

  return records
}

function normalizeScale(value: unknown): Scale {
  // 旧版本 localStorage 数据没有 scale 字段（或值不合法）时统一回退为 standard。
  return value === 'light' || value === 'standard' || value === 'frequent'
    ? value
    : 'standard'
}

function normalizeTracker(value: unknown): Tracker | null {
  if (!isRecord(value)) return null

  const { id, title, color, scale, records } = value
  if (typeof id !== 'string' || !id.trim()) return null
  if (typeof title !== 'string' || !title.trim()) return null

  return {
    id,
    title,
    // 数据损坏或旧版本色值不合法时回退到默认 blue，避免日历混色崩溃。
    color:
      typeof color === 'string' && HEX_COLOR_PATTERN.test(color)
        ? color
        : FALLBACK_COLOR,
    scale: normalizeScale(scale),
    records: normalizeRecords(records),
  }
}

function normalizeTrackerList(value: unknown): Tracker[] {
  if (!Array.isArray(value)) return []

  return value
    .map(normalizeTracker)
    .filter((tracker): tracker is Tracker => tracker !== null)
}

/** 读取整个存储对象；数据损坏或 localStorage 不可用时安全降级为空对象。 */
function loadTrackerMap(): TrackerMap {
  try {
    const raw = window.localStorage.getItem(TRACKERS_STORAGE_KEY)
    if (!raw) return {}

    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return {}

    const map: TrackerMap = {}
    for (const [username, value] of Object.entries(parsed)) {
      if (!username.trim()) continue
      map[username] = normalizeTrackerList(value)
    }
    return map
  } catch {
    return {}
  }
}

function isQuotaError(error: unknown): boolean {
  const name =
    error instanceof DOMException || error instanceof Error ? error.name : ''
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED'
}

/** 读取指定用户的 trackers；不存在、数据损坏或存储不可用时返回空数组。 */
export function loadTrackers(username: string): Tracker[] {
  const normalizedUsername = username.trim()
  if (!normalizedUsername) return []

  // TODO(Go API)：替换为 GET /api/trackers。
  const all = loadTrackerMap()
  return all[normalizedUsername] ?? []
}

/**
 * 保存指定用户的完整 tracker 列表（新建 / 删除 / 打卡次数变更后立即调用）。
 * 写入前重新读取整个映射，保留其他用户的数据。
 */
export function saveTrackers(
  username: string,
  trackers: Tracker[],
): SaveTrackersResult {
  const normalizedUsername = username.trim()
  if (!normalizedUsername) return { ok: false, reason: 'storage' }

  // TODO(Go API)：新建 → POST /api/trackers；删除 → DELETE /api/trackers/:id；
  // 打卡次数 → PUT /api/trackers/:id/records。接入后由后端按会话用户隔离数据。
  const all = loadTrackerMap()
  all[normalizedUsername] = trackers.map((tracker) => ({
    ...tracker,
    records: { ...tracker.records },
  }))

  try {
    window.localStorage.setItem(TRACKERS_STORAGE_KEY, JSON.stringify(all))
    return { ok: true }
  } catch (error) {
    // localStorage 被禁用，或写入超出存储配额。
    return { ok: false, reason: isQuotaError(error) ? 'quota' : 'storage' }
  }
}

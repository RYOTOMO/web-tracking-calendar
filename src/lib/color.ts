/**
 * Catppuccin Latte 混色与日历热力档工具。
 * 所有颜色以 6 位十六进制字符串表示。
 */

export interface RGB {
  r: number
  g: number
  b: number
}

/** Catppuccin Latte 的 base 与 text，用于热力混色与文字对比色。 */
export const LATTE_BASE = '#eff1f5'
export const LATTE_TEXT = '#4c4f69'

/** 容错色值：非法输入回退为 Latte blue，避免日历渲染中断。 */
const FALLBACK_HEX = '#1e66f5'

/** 解析 #rgb / #rrggbb 为整数 RGB；非法值回退到 Latte blue。 */
export function hexToRgb(hex: string): RGB {
  let value = hex.trim().replace(/^#/, '')

  if (value.length === 3) {
    value = value
      .split('')
      .map((char) => char + char)
      .join('')
  }

  if (!/^[0-9a-fA-F]{6}$/.test(value)) {
    value = FALLBACK_HEX.slice(1)
  }

  return {
    r: Number.parseInt(value.slice(0, 2), 16),
    g: Number.parseInt(value.slice(2, 4), 16),
    b: Number.parseInt(value.slice(4, 6), 16),
  }
}

function channelToHex(channel: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(channel)))
  return clamped.toString(16).padStart(2, '0')
}

/**
 * 按比例混合两种十六进制颜色。
 * ratio 表示 fromHex 的占比：0 返回 toHex，1 返回 fromHex；各通道四舍五入为整数。
 */
export function mix(fromHex: string, toHex: string, ratio: number): string {
  const weight = Math.max(0, Math.min(1, ratio))
  const from = hexToRgb(fromHex)
  const to = hexToRgb(toHex)

  return `#${channelToHex(from.r * weight + to.r * (1 - weight))}${channelToHex(
    from.g * weight + to.g * (1 - weight),
  )}${channelToHex(from.b * weight + to.b * (1 - weight))}`
}

/** 热力档位：0 = 无记录，1-4 对应由浅到深的四档。 */
export type HeatLevel = 0 | 1 | 2 | 3 | 4

/** 每个 tracker 的频率刻度（Daily scale）。 */
export type Scale = 'light' | 'standard' | 'frequent'

/** 刻度阈值表：数组为进入第 1~4 档的最小原始次数。 */
const SCALE_THRESHOLDS: Record<Scale, readonly [number, number, number, number]> = {
  light: [1, 2, 3, 4],
  standard: [1, 4, 8, 12],
  frequent: [1, 6, 12, 20],
}

/**
 * 原始打卡次数 + 频率刻度 → 热力档位。
 * count <= 0 → 0；超过最高阈值 → 4。只影响显示档位，不截断存储的原始次数。
 */
export function levelForCount(count: number, scale: Scale): HeatLevel {
  if (!Number.isFinite(count) || count <= 0) return 0

  const thresholds = SCALE_THRESHOLDS[scale] ?? SCALE_THRESHOLDS.standard
  if (count >= thresholds[3]) return 4
  if (count >= thresholds[2]) return 3
  if (count >= thresholds[1]) return 2
  if (count >= thresholds[0]) return 1
  return 0
}

/** 默认旧档位映射（保留导出，日历已改用 levelForCount(count, scale)）。 */
export function countToLevel(count: number): HeatLevel {
  if (!Number.isFinite(count) || count <= 0) return 0
  if (count === 1) return 1
  if (count <= 3) return 2
  if (count <= 6) return 3
  return 4
}

const LEVEL_RATIO: Record<HeatLevel, number> = {
  0: 0,
  1: 0.25,
  2: 0.5,
  3: 0.75,
  4: 1,
}

function normalizeLevel(level: number): HeatLevel {
  return Math.max(0, Math.min(4, Math.round(level))) as HeatLevel
}

/**
 * 热力档位 → 填充色：主题色与 base 混色。
 * 0 = base（无填充，由日历决定不绘制背景）；1 = 主题色 25%；2 = 50%；3 = 75%；4 = 100% 主题色。
 */
export function levelColor(color: string, level: number): string {
  return mix(color, LATTE_BASE, LEVEL_RATIO[normalizeLevel(level)])
}

/** 热力格文字色：档位 3-4 用 base，档位 0-2 用 text。 */
export function textColorForLevel(level: number): string {
  return normalizeLevel(level) >= 3 ? LATTE_BASE : LATTE_TEXT
}

/**
 * 今天格数字的文字色：0 次由调用方保持原色（text）；
 * 有记录时按档位向主题色过渡——低档混入较多 text 保证可读，
 * 高档接近纯主题色。ratio：1=45%、2=65%、3=85%、4=100%。
 */
const LEVEL_TEXT_RATIO: Record<1 | 2 | 3 | 4, number> = {
  1: 0.45,
  2: 0.65,
  3: 0.85,
  4: 1,
}

export function levelTextColor(color: string, level: number): string {
  const normalized = normalizeLevel(level)
  if (normalized === 0) return LATTE_TEXT
  return mix(color, LATTE_TEXT, LEVEL_TEXT_RATIO[normalized as 1 | 2 | 3 | 4])
}

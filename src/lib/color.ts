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

/**
 * 可选 Catppuccin Latte 彩色（14 色，不含中性色）。
 * 顺序即选择器 7 列 × 2 行的排布顺序；今日点缀色按“同列另一行”配对。
 */
export const TRACKER_COLORS = [
  { name: 'Rosewater', value: '#dc8a78' },
  { name: 'Flamingo', value: '#dd7878' },
  { name: 'Pink', value: '#ea76cb' },
  { name: 'Mauve', value: '#8839ef' },
  { name: 'Red', value: '#d20f39' },
  { name: 'Maroon', value: '#e64553' },
  { name: 'Peach', value: '#fe640b' },
  { name: 'Yellow', value: '#df8e1d' },
  { name: 'Green', value: '#40a02b' },
  { name: 'Teal', value: '#179299' },
  { name: 'Sky', value: '#04a5e5' },
  { name: 'Sapphire', value: '#209fb5' },
  { name: 'Blue', value: '#1e66f5' },
  { name: 'Lavender', value: '#7287fd' },
] as const

const PALETTE_COLUMNS = 7

/**
 * 今日日期点缀色（撞色）：在 7×2 色板中取与主题色同列另一行的颜色。
 * 配对是对称的（A ↔ B）；色板外的自定义色值按 RGB 距离取最近色板的配对色。
 */
export function pairedAccentColor(color: string): string {
  const target = hexToRgb(color)
  const normalized = color.trim().toLowerCase()
  let index = TRACKER_COLORS.findIndex((item) => item.value === normalized)

  if (index === -1) {
    let nearestDistance = Number.POSITIVE_INFINITY
    TRACKER_COLORS.forEach((item, itemIndex) => {
      const rgb = hexToRgb(item.value)
      const distance =
        (rgb.r - target.r) ** 2 + (rgb.g - target.g) ** 2 + (rgb.b - target.b) ** 2
      if (distance < nearestDistance) {
        nearestDistance = distance
        index = itemIndex
      }
    })
  }

  return TRACKER_COLORS[(index + PALETTE_COLUMNS) % TRACKER_COLORS.length].value
}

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
export const SCALE_THRESHOLDS: Record<
  Scale,
  readonly [number, number, number, number]
> = {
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

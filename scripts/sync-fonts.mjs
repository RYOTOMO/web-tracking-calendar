#!/usr/bin/env node
/**
 * 同步自托管字体资产：public/fonts/*.woff2、许可证文件、src/fonts.css
 *
 * 数据源：Fontsource（npm 包，优先走 npmmirror 淘宝镜像，失败时回退 npmjs）
 *   - @fontsource-variable/inter@5.3.2         → Inter Variable（西文 / 数字），OFL-1.1
 *   - @fontsource-variable/noto-sans-sc@5.3.2  → Noto Sans SC Variable（中文），OFL-1.1
 *
 * 用法（在项目根目录执行，不需要先 npm install）：
 *   node scripts/sync-fonts.mjs
 *
 * 更新字体：修改下方 SOURCES 里的 version，然后重新运行本脚本即可。
 * 更多说明见 docs/fonts.md。
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FONT_DIR = path.join(ROOT, 'public', 'fonts')
const CSS_FILE = path.join(ROOT, 'src', 'fonts.css')

// 大陆可直连的 npm 镜像优先；境外或镜像异常时回退官方源
const REGISTRIES = ['https://registry.npmmirror.com', 'https://registry.npmjs.org']

const SOURCES = {
  inter: {
    pkg: '@fontsource-variable/inter',
    version: '5.3.2',
    family: 'Inter Variable',
    // 只保留拉丁基础区与拉丁扩展区；不引入西里尔 / 希腊 / 越南语分片
    slices: new Set(['latin-ext', 'latin']),
    licenseUrls: ['https://raw.githubusercontent.com/rsms/inter/master/LICENSE.txt'],
    licenseName: 'LICENSE-Inter-OFL.txt',
  },
  noto: {
    pkg: '@fontsource-variable/noto-sans-sc',
    version: '5.3.2',
    family: 'Noto Sans SC Variable',
    // null 表示保留官方全部分区（97 个数字分片 + latin / latin-ext / cyrillic / vietnamese）
    slices: null,
    licenseUrls: [
      'https://raw.githubusercontent.com/google/fonts/main/ofl/notosanssc/OFL.txt',
      'https://raw.githubusercontent.com/notofonts/noto-cjk/main/Sans/LICENSE',
    ],
    licenseName: 'LICENSE-NotoSansSC-OFL.txt',
  },
}

const INTER_COMMENTS = {
  'latin-ext':
    'Inter 西文扩展区：带变音符号的拉丁字母（é ü ñ ł ž 等）、货币与排版符号；页面出现这些字符时才按需加载',
  latin:
    'Inter 西文基础区：A–Z、a–z、0–9、英文标点与常用符号（U+0000–00FF、U+2000–206F 等）；首屏必载（约 48 KB）',
}

const NOTO_NAMED_COMMENTS = {
  latin: '西文基础字符兜底（正常情况下由前面的 Inter Variable 渲染，仅当 Inter 缺字时生效）',
  'latin-ext': '西文扩展字符兜底（正常情况下由前面的 Inter Variable 渲染）',
  cyrillic: '西里尔字母兜底（俄文等）',
  vietnamese: '越南语拉丁字母兜底',
}

// 分区描述用：码位归类与中文标签（按此顺序输出）
const CATEGORY_ORDER = ['han', 'punct', 'kana', 'hangul', 'bopomofo', 'latin', 'symbol']
const CATEGORY_LABELS = {
  han: '汉字',
  punct: '中文标点/全角符号',
  kana: '日文假名',
  hangul: '韩文谚文',
  bopomofo: '注音符号',
  latin: '西文字符',
  symbol: '符号/表情/兼容字符',
}

function categoryOf(cp) {
  if (
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x20000 && cp <= 0x3ffff)
  ) {
    return 'han'
  }
  if (
    (cp >= 0x3000 && cp <= 0x303f) ||
    (cp >= 0xfe10 && cp <= 0xfe1f) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xffef)
  ) {
    return 'punct'
  }
  if ((cp >= 0x3040 && cp <= 0x30ff) || (cp >= 0x31f0 && cp <= 0x31ff)) return 'kana'
  if (
    (cp >= 0x1100 && cp <= 0x11ff) ||
    (cp >= 0x3130 && cp <= 0x318f) ||
    (cp >= 0xa960 && cp <= 0xa97f) ||
    (cp >= 0xac00 && cp <= 0xd7ff)
  ) {
    return 'hangul'
  }
  if ((cp >= 0x3100 && cp <= 0x312f) || (cp >= 0x31a0 && cp <= 0x31bf)) return 'bopomofo'
  if (
    cp <= 0x02ff ||
    (cp >= 0x0370 && cp <= 0x052f) ||
    (cp >= 0x1e00 && cp <= 0x1eff) ||
    (cp >= 0x2c60 && cp <= 0x2c7f) ||
    (cp >= 0xa720 && cp <= 0xa7ff)
  ) {
    return 'latin'
  }
  return 'symbol'
}

async function fetchBuffer(url, timeout = 60000) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(timeout) })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
  return Buffer.from(await res.arrayBuffer())
}

async function downloadPackage({ pkg, version }, workDir) {
  const errors = []
  for (const registry of REGISTRIES) {
    try {
      const metaUrl = `${registry}/${encodeURIComponent(pkg)}/${version}`
      const meta = JSON.parse((await fetchBuffer(metaUrl, 20000)).toString('utf8'))
      const tarballUrl = meta?.dist?.tarball
      if (!tarballUrl) throw new Error('元数据缺少 dist.tarball')

      const tarball = await fetchBuffer(tarballUrl, 180000)
      if (tarball[0] !== 0x1f || tarball[1] !== 0x8b) throw new Error('下载内容不是 gzip 压缩包')

      const tarPath = path.join(workDir, 'package.tgz')
      const extractDir = path.join(workDir, 'extract')
      fs.writeFileSync(tarPath, tarball)
      fs.mkdirSync(extractDir, { recursive: true })
      execFileSync('tar', ['-xzf', tarPath, '-C', extractDir])

      const pkgDir = path.join(extractDir, 'package')
      if (!fs.existsSync(path.join(pkgDir, 'index.css')) || !fs.existsSync(path.join(pkgDir, 'files'))) {
        throw new Error('npm 包结构异常，缺少 index.css 或 files/')
      }
      console.log(`  ✓ ${pkg}@${version} ← ${registry}（${(tarball.length / 1024 / 1024).toFixed(2)} MB）`)
      return pkgDir
    } catch (err) {
      errors.push(`${registry}：${err.message}`)
    }
  }
  throw new Error(`下载 ${pkg}@${version} 失败：\n    ${errors.join('\n    ')}`)
}

async function loadLicense(source, pkgDir) {
  const errors = []
  for (const url of source.licenseUrls) {
    try {
      const text = (await fetchBuffer(url, 45000)).toString('utf8')
      if (!/SIL OPEN FONT LICENSE/i.test(text)) throw new Error('内容不是 OFL 许可证文本')
      return text.replace(/\r\n/g, '\n')
    } catch (err) {
      errors.push(`${url}：${err.message}`)
    }
  }
  console.warn(`  ! 在线获取 ${source.licenseName} 失败（${errors.join('；')}），改用 npm 包内 LICENSE`)
  return fs.readFileSync(path.join(pkgDir, 'LICENSE'), 'utf8')
}

function parseFontFaces(css) {
  const faces = []
  const re = /\/\*\s*([^*]+?)\s*\*\/\s*@font-face\s*\{([\s\S]*?)\}/g
  let match
  while ((match = re.exec(css))) {
    const name = match[1].trim()
    const body = match[2]
    const file = /url\(\.\/files\/([^)]+)\)/.exec(body)?.[1]
    const weight = /font-weight:\s*([^;]+);/.exec(body)?.[1].trim()
    const style = /font-style:\s*([^;]+);/.exec(body)?.[1].trim()
    const range = /unicode-range:\s*([^;]+);/.exec(body)?.[1].trim()
    if (file && weight && style && range) faces.push({ name, file, weight, style, range })
  }
  return faces
}

function parseUnicodeRange(range) {
  const cps = []
  for (const part of range.split(',')) {
    const hex = part.trim().replace(/^U\+/i, '')
    const [startHex, endHex] = hex.split('-')
    const start = parseInt(startHex, 16)
    const end = endHex ? parseInt(endHex, 16) : start
    for (let cp = start; cp <= end; cp++) cps.push(cp)
  }
  return cps
}

/** 收集项目源码中出现的 CJK / 全角字符（按出现频次降序），用于给分片写更有用的中文注释 */
function collectProjectChars() {
  const freq = new Map()
  const addText = (text) => {
    for (const ch of text) {
      const cp = ch.codePointAt(0)
      if (cp >= 0x2e80) freq.set(ch, (freq.get(ch) ?? 0) + 1)
    }
  }
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) visit(full)
      else if (/\.(tsx?|jsx?|html|css)$/.test(entry.name) && entry.name !== 'fonts.css') {
        addText(fs.readFileSync(full, 'utf8'))
      }
    }
  }
  visit(path.join(ROOT, 'src'))
  addText(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'))
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].codePointAt(0) - b[0].codePointAt(0))
    .map(([ch]) => ch)
}

function describeNotoFace(face, projectChars) {
  const numeric = /^noto-sans-sc-(\d+)-wght-normal\.woff2$/.exec(face.file)
  if (!numeric) {
    const key = /^noto-sans-sc-([a-z-]+)-wght-normal\.woff2$/.exec(face.file)?.[1] ?? face.name
    return `[${key}] ${NOTO_NAMED_COMMENTS[key] ?? '官方分区兜底'}`
  }

  const cps = parseUnicodeRange(face.range)
  const counts = {}
  for (const cp of cps) {
    const cat = categoryOf(cp)
    counts[cat] = (counts[cat] ?? 0) + 1
  }
  const parts = CATEGORY_ORDER.filter((cat) => counts[cat]).map(
    (cat) => `${CATEGORY_LABELS[cat]} ${counts[cat]} 个`,
  )
  const cpSet = new Set(cps)
  const samples = projectChars.filter((ch) => cpSet.has(ch.codePointAt(0))).slice(0, 8)

  let text = `[分片 ${numeric[1]}] ${parts.join(' + ')}`
  if (samples.length > 0) {
    text += `；含项目源码用字「${samples.join(' ')}」等，按 unicode-range 按需加载`
  } else {
    text += '；当前项目未用到，出现对应字符时才按需加载'
  }
  return text
}

function sliceKeyOf(sourceKey, face) {
  return face.name
    .replace(new RegExp(`^${sourceKey}-`), '')
    .replace(/-wght-normal$/, '')
}

function renderFace(family, face, comment) {
  return [
    `/* ${comment} */`,
    '@font-face {',
    `  font-family: "${family}";`,
    `  font-style: ${face.style};`,
    '  font-display: swap;',
    `  font-weight: ${face.weight};`,
    `  src: url("/fonts/${face.file}") format("woff2");`,
    `  unicode-range: ${face.range};`,
    '}',
  ].join('\n')
}

function assertWoff2(filePath) {
  const fd = fs.openSync(filePath, 'r')
  const head = Buffer.alloc(4)
  fs.readSync(fd, head, 0, 4, 0)
  fs.closeSync(fd)
  const size = fs.statSync(filePath).size
  if (head.toString('latin1') !== 'wOF2' || size < 1024) {
    throw new Error(`不是有效的 woff2 文件：${filePath}（${size} 字节）`)
  }
}

async function main() {
  console.log('同步字体资产（Fontsource → public/fonts + src/fonts.css）')
  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-fonts-'))
  const projectChars = collectProjectChars()

  try {
    const collected = []

    for (const [key, source] of Object.entries(SOURCES)) {
      console.log(`\n[${key}] ${source.pkg}@${source.version}`)
      const workDir = path.join(workRoot, key)
      fs.mkdirSync(workDir, { recursive: true })
      const pkgDir = await downloadPackage(source, workDir)
      const license = await loadLicense(source, pkgDir)

      const allFaces = parseFontFaces(fs.readFileSync(path.join(pkgDir, 'index.css'), 'utf8'))
      const faces = allFaces.filter((face) => {
        if (source.slices === null) return true
        return source.slices.has(sliceKeyOf(key, face))
      })
      if (faces.length === 0) throw new Error(`${source.pkg} 中没有匹配的 @font-face`)

      collected.push({ key, source, pkgDir, faces, license })
    }

    // 1) 落盘字体文件与许可证
    fs.mkdirSync(FONT_DIR, { recursive: true })
    const expected = new Set()
    for (const { source, pkgDir, faces, license } of collected) {
      for (const face of faces) {
        if (face.weight !== '100 900' || face.style !== 'normal') {
          throw new Error(`意外的字体描述符：${face.file}（weight=${face.weight}, style=${face.style}）`)
        }
        const from = path.join(pkgDir, 'files', face.file)
        assertWoff2(from)
        const to = path.join(FONT_DIR, face.file)
        fs.copyFileSync(from, to)
        expected.add(face.file)
      }
      fs.writeFileSync(path.join(FONT_DIR, source.licenseName), license, 'utf8')
    }

    // 清理旧版本残留的 woff2（只动 public/fonts 下的 .woff2）
    let removed = 0
    for (const name of fs.readdirSync(FONT_DIR)) {
      if (name.endsWith('.woff2') && !expected.has(name)) {
        fs.unlinkSync(path.join(FONT_DIR, name))
        removed++
      }
    }

    // 2) 生成 src/fonts.css
    const date = new Date().toISOString().slice(0, 10)
    const [inter, noto] = [collected.find((c) => c.key === 'inter'), collected.find((c) => c.key === 'noto')]

    const chunks = []
    chunks.push(`/* ==========================================================================
   Web Tracking 字体样式（自托管，运行时不依赖任何外部 CDN）
   --------------------------------------------------------------------------
   本文件由 scripts/sync-fonts.mjs 自动生成，请勿手工编辑；更新方法见 docs/fonts.md。

   方案：Inter Variable（西文 / 数字） + Noto Sans SC Variable（汉字 / 中文标点）
   来源：Fontsource npm 包（经 npmmirror 镜像获取，上游为 google/fonts）
     - ${inter.source.pkg}@${inter.source.version}   （Inter v21）
     - ${noto.source.pkg}@${noto.source.version}   （Noto Sans SC v41）
   许可：SIL Open Font License 1.1（免费可商用；许可证全文见 public/fonts/LICENSE-*.txt）
   文件：public/fonts/*.woff2 → 构建后随产物发布到 /fonts/*.woff2
   策略：两套字体均为可变字重（wght 100–900），一个分片即可服务全部字重；
         CJK 按官方 unicode-range 拆成 ${noto.faces.length} 个分片，浏览器只下载页面实际
         用到的字符所在分片；font-display: swap 保证字体加载期间先用系统字体显示。
   生成日期：${date}
   ========================================================================== */`)

    chunks.push(`/* ==========================================================================
   1. 西文字体：Inter Variable（wght 100–900，正体）
   -------------------------------------------------------------------------- */
${inter.faces.map((face) => renderFace(inter.source.family, face, INTER_COMMENTS[sliceKeyOf('inter', face)] ?? face.name)).join('\n\n')}`)

    const notoNumeric = noto.faces.filter((f) => /^noto-sans-sc-\d+-/.test(f.file)).length
    chunks.push(`/* ==========================================================================
   2. 中文字体：Noto Sans SC Variable（wght 100–900，正体）
   --------------------------------------------------------------------------
   前 ${notoNumeric} 个数字分片覆盖汉字与中文符号，末尾 ${noto.faces.length - notoNumeric} 个命名分片为
   西文 / 西里尔 / 越南语兜底。所有分片共享同一可变字体文件集的字重轴（100–900），
   因此 400 / 500 / 600 / 700 等字重都无需额外下载文件。 */
${noto.faces.map((face) => renderFace(noto.source.family, face, describeNotoFace(face, projectChars))).join('\n\n')}`)

    chunks.push(`/* ==========================================================================
   3. 最终字体栈（在 :root 上声明，并导出 --font-sans 变量）
   --------------------------------------------------------------------------
   顺序即优先级：
     1) "Inter Variable"        拉丁字母、数字、英文标点（自托管，约 48 KB 基础片）
     2) "Noto Sans SC Variable" 汉字、中文标点、全角符号（自托管，按 unicode-range 按需分片）
     3) 系统字体回退链          分片未收录的生僻字 / 首屏字体到达前 / 字体加载失败时使用
   接线提示：请让本文件在 index.css 之后加载（例如 main.tsx 中先 import './index.css'
   再 import './fonts.css'），或把 index.css 中 :root 的 font-family 改为 var(--font-sans)。
   ========================================================================== */
:root {
  --font-sans:
    "Inter Variable",
    "Noto Sans SC Variable",
    -apple-system,
    BlinkMacSystemFont,
    "Segoe UI",
    "PingFang SC",
    "Hiragino Sans GB",
    "Microsoft YaHei",
    "Noto Sans CJK SC",
    "Helvetica Neue",
    Arial,
    "Apple Color Emoji",
    "Segoe UI Emoji",
    "Noto Color Emoji",
    sans-serif;

  /* 语义别名：正文、标签、按钮、输入框共用同一套无衬线字体 */
  --font-family-sans: var(--font-sans);

  font-family: var(--font-sans);
}
`)

    fs.writeFileSync(CSS_FILE, `${chunks.join('\n\n')}\n`, 'utf8')

    // 3) 汇总输出
    const totals = { inter: { files: 0, bytes: 0 }, noto: { files: 0, bytes: 0 } }
    for (const { key, faces } of collected) {
      for (const face of faces) {
        totals[key].files++
        totals[key].bytes += fs.statSync(path.join(FONT_DIR, face.file)).size
      }
    }
    const allBytes = totals.inter.bytes + totals.noto.bytes
    const kb = (n) => `${(n / 1024).toFixed(1)} KB`
    console.log('\n完成：')
    console.log(`  Inter Variable：${totals.inter.files} 个 woff2，共 ${kb(totals.inter.bytes)}`)
    console.log(`  Noto Sans SC Variable：${totals.noto.files} 个 woff2，共 ${kb(totals.noto.bytes)}`)
    console.log(`  字体合计：${totals.inter.files + totals.noto.files} 个 woff2，共 ${kb(allBytes)}（${(allBytes / 1024 / 1024).toFixed(2)} MiB）`)
    console.log(`  已写入：${path.relative(ROOT, CSS_FILE)}（${collected.reduce((n, c) => n + c.faces.length, 0)} 条 @font-face）`)
    console.log(`  已清理旧分片：${removed} 个`)
    fs.rmSync(workRoot, { recursive: true, force: true })
  } catch (err) {
    console.error(`\n同步失败：${err.message}`)
    process.exitCode = 1
  }
}

main()

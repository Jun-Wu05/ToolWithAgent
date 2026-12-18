// U1 #533：设计令牌核对，只用 Node 标准库。
// 1) 令牌名：src/styles.css 的 :root 与 html[data-theme="dark"] 里定义的令牌，
//    与 docs/design/v2-visual-baseline.md §3 各表行首的令牌名双向一一对应；
//    §3.3、§3.4 各行的「代码值」还须与样式表原值一致（§3.3 对 :root，§3.4 对深色块）。
// 2) 对比度：文字令牌 × 背景令牌在浅、深两套下均 ≥ 4.5:1（WCAG 相对亮度公式）。
//    欠账清单 CONTRAST_DEBTS 是棘轮：未登记的低值判失败；登记后已达标的也判失败，清单只能变短。
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const CSS_PATH = resolve(HERE, '../src/styles.css')
const DOC_PATH = resolve(HERE, '../../../docs/design/v2-visual-baseline.md')
const THRESHOLD = 4.5
const THEMES = { light: ':root', dark: 'html[data-theme="dark"]' }

const TEXT_TOKENS = ['--foreground', '--muted-foreground', '--faint', '--primary', '--success', '--warning', '--danger', '--info']
const BACKGROUND_TOKENS = [
  '--surface-base', '--surface-card', '--surface-inset', '--surface-modal', '--surface-navigation',
  '--tint-primary', '--tint-success', '--tint-warning', '--tint-danger', '--tint-info',
]
// --primary-foreground 是主色底上的文字；--accent 只用于文件图标与焦点框描边，不作文字色，不计入。
const EXTRA_PAIRS = [['--primary-foreground', '--primary']]
// 现配色（80a584c8）的不达标组合；应用 U1 选定配色（PR-1b）后清空。
const CONTRAST_DEBTS = [
  ...['--surface-inset', '--tint-primary', '--tint-success', '--tint-danger', '--tint-info']
    .flatMap(background => [`light --muted-foreground on ${background}`, `light --faint on ${background}`]),
  'dark --danger on --tint-primary',
  'dark --info on --tint-primary',
]

/** 取选择器对应的全部顶层块（:root 可能出现多次），块内去掉注释。 */
function blocks(css, selector) {
  const found = []
  const needle = selector + ' {'
  let from = 0
  for (;;) {
    const start = css.indexOf(needle, from)
    if (start < 0) return found
    const lineStart = css.lastIndexOf('\n', start) + 1
    if (css.slice(lineStart, start).trim() !== '') {
      from = start + needle.length
      continue
    }
    let depth = 0
    let end = start + selector.length
    for (; end < css.length; end++) {
      if (css[end] === '{') depth += 1
      else if (css[end] === '}' && --depth === 0) break
    }
    found.push(css.slice(start, end + 1).replace(/\/\*[\s\S]*?\*\//g, ''))
    from = end
  }
}

function declarations(text) {
  const tokens = {}
  for (const match of text.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)[;}]/g)) tokens[match[1]] = match[2].trim()
  return tokens
}

function oklchToSrgb(lightness, chroma, hue) {
  const a = chroma * Math.cos((hue * Math.PI) / 180)
  const b = chroma * Math.sin((hue * Math.PI) / 180)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return linear.map(value => {
    const clipped = Math.min(1, Math.max(0, value))
    return clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055
  })
}

function parseColor(value, name) {
  const text = value?.trim() ?? ''
  if (/^#[0-9a-f]{6}$/i.test(text)) return [1, 3, 5].map(index => parseInt(text.slice(index, index + 2), 16) / 255)
  const oklch = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/i.exec(text)
  if (oklch) {
    const channels = oklch.slice(1, 4).map(Number)
    // 分量写错（如单独一个「.」）会得到 NaN，而 NaN 的比较恒为假，必须在换算前拦下。
    if (channels.some(channel => !Number.isFinite(channel))) throw new Error(`OKLCH 分量无效：${name} = ${text}`)
    return oklchToSrgb(...channels)
  }
  throw new Error(`无法解析颜色：${name} = ${text || '(未定义)'}`)
}

function luminance([red, green, blue]) {
  const channel = value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)
}

function contrast(foreground, background) {
  const first = luminance(foreground)
  const second = luminance(background)
  const ratio = (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
  if (!Number.isFinite(ratio)) throw new Error('对比度不是有限数')
  return ratio
}

const css = readFileSync(CSS_PATH, 'utf8')
const doc = readFileSync(DOC_PATH, 'utf8')
const declared = Object.fromEntries(
  Object.entries(THEMES).map(([theme, selector]) => [theme, declarations(blocks(css, selector).join('\n'))]),
)
const resolved = { light: declared.light, dark: { ...declared.light, ...declared.dark } }

const defined = new Set([...Object.keys(declared.light), ...Object.keys(declared.dark)])
const documented = new Set([...doc.matchAll(/^\|\s*`(--[a-z0-9-]+)`\s*\|/gm)].map(match => match[1]))
const problems = []
for (const name of defined) if (!documented.has(name)) problems.push(`文档缺少令牌 ${name}`)
for (const name of documented) if (!defined.has(name)) problems.push(`代码缺少令牌 ${name}`)

// 取值核对：§3.3 各表对应 :root，§3.4 各表对应深色块。文档「代码值」须与样式表原值一致（空白归一）；
// §3.4 列出的令牌必须真的在深色块里定义，少写一个覆盖不会因为按并集查名字而漏掉。
const normalize = text => text.trim().replace(/\s+/g, ' ')
let valueRows = 0
for (const section of doc.split(/^### /m)) {
  const number = section.slice(0, 3)
  if (number !== '3.3' && number !== '3.4') continue
  const declaredHere = number === '3.3' ? declared.light : declared.dark
  for (const match of section.matchAll(/^\| `(--[a-z0-9-]+)` \| `([^`]*)` \|/gm)) {
    valueRows += 1
    const [, name, documentedValue] = match
    if (!(name in declaredHere)) {
      problems.push(`§${number} 列出的 ${name} 未在${number === '3.3' ? ':root' : '深色块'}定义`)
    } else if (normalize(declaredHere[name]) !== normalize(documentedValue)) {
      problems.push(`§${number} 的 ${name} 取值不一致：文档 ${documentedValue}，样式表 ${declaredHere[name]}`)
    }
  }
}

const failing = new Set()
for (const [theme, values] of Object.entries(resolved)) {
  const pairs = TEXT_TOKENS.flatMap(text => BACKGROUND_TOKENS.map(background => [text, background])).concat(EXTRA_PAIRS)
  const debts = []
  for (const [text, background] of pairs) {
    const ratio = contrast(parseColor(values[text], text), parseColor(values[background], background))
    if (ratio < THRESHOLD) {
      const key = `${theme} ${text} on ${background}`
      failing.add(key)
      debts.push(`${key} ${ratio.toFixed(2)}`)
    }
  }
  console.log(`${theme}: ${pairs.length} 对组合，达标 ${pairs.length - debts.length}，欠账 ${debts.length}`)
  for (const debt of debts) console.log(`  欠账 ${debt}`)
}
for (const key of failing) if (!CONTRAST_DEBTS.includes(key)) problems.push(`对比度不足且未登记欠账：${key}`)
for (const key of CONTRAST_DEBTS) if (!failing.has(key)) problems.push(`欠账已还，请从 CONTRAST_DEBTS 移除：${key}`)

console.log(`令牌名：代码 ${defined.size} 个，文档 ${documented.size} 个，${problems.length ? '存在差异' : '一一对应'}；取值核对 ${valueRows} 行`)
if (problems.length) {
  for (const problem of problems) console.error(`FAIL ${problem}`)
  process.exit(1)
}
console.log('check-tokens 通过')

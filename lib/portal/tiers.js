import { analyzeNikoBillingExpression } from '../billing-expression.js'

// Read structure from the existing bounded AST, not the usage ledger: the
// latter intentionally applies local zero-cost policies and merges cache TTLs.
const fields = {
  p: ['input', '输入'], c: ['output', '输出'], cr: ['cacheHit', '缓存读取'], cc: ['cacheWrite', '缓存写入'],
  cc1h: ['cacheWrite1h', '缓存写入 1h'], cc12h: ['cacheWrite12h', '缓存写入 12h'],
  img: ['image', '图片输入'], img_cr: ['imageCache', '图片缓存'], img_o: ['imageOutput', '图片输出'],
  ai: ['audioInput', '音频输入'], ao: ['audioOutput', '音频输出'],
}
const amount = node => node?.type === 'literal' && Number.isFinite(node.value) && node.value >= 0 && node.value <= 1e12

function terms(node, rates) {
  if (node.type !== 'binary') return false
  if (node.op === '+') return terms(node.left, rates) && terms(node.right, rates)
  if (node.op !== '*' || node.left.type !== 'variable' || !amount(node.right)) return false
  const key = node.left.name
  if (!Object.hasOwn(fields, key) || Object.hasOwn(rates, key)) return false
  rates[key] = node.right.value
  return true
}

/** Only complete, literal prices and ordered length conditions are comparable.
 * Never discard an outer multiplier, request rule, task unit or provider. */
export function catalogTiers(row) {
  if (!row.billingExpr || row.imagePriceExpr || row.variants.length || row.usageSchema) return null
  const parsed = analyzeNikoBillingExpression(row.billingExpr)
  if (!parsed.supported || parsed.zeroByPolicy || parsed.rules) return null
  const tiers = []
  const conditions = new Set()
  let node = parsed.tree
  while (node) {
    let condition = tiers.length ? '其他' : ''
    const conditional = node.type === 'conditional'
    if (conditional) {
      const { test } = node
      if (test.type !== 'binary' || !['<', '<=', '==', '>', '>='].includes(test.op) ||
          test.left.type !== 'variable' || test.left.name !== 'len' || !amount(test.right) ||
          !Number.isSafeInteger(test.right.value)) return null
      condition = `len ${test.op} ${test.right.value}`
      if (conditions.has(condition)) return null
      conditions.add(condition)
    }
    const branch = conditional ? node.yes : node
    if (branch.type !== 'call' || branch.name !== 'tier' || branch.args.length !== 2) return null
    const [name, body] = branch.args
    if (name.type !== 'literal' || typeof name.value !== 'string' || !name.value.trim()) return null
    const rates = {}
    if (body.type === 'call' && body.name === 'fixed' && body.args.length === 1 && amount(body.args[0])) {
      rates.perCall = body.args[0].value
    } else {
      const prices = {}
      if (!terms(body, prices)) return null
      for (const [key, [field]] of Object.entries(fields)) {
        if (Object.hasOwn(prices, key)) rates[field] = prices[key]
      }
    }
    tiers.push({ label: name.value, condition, rates })
    node = conditional ? node.no : null
  }
  return tiers.length ? tiers : null
}

export function displayTiers(tiers, factor) {
  if (!tiers || !Number.isFinite(factor) || factor < 0) return null
  const output = []
  for (const { label, condition, rates } of tiers) {
    const quote = { label, condition, kind: Object.hasOwn(rates, 'perCall') ? 'perCall' : 'perMillion' }
    for (const [field, unit] of Object.entries(rates)) {
      const value = unit * factor
      if (!Number.isFinite(value) || (value === 0 && unit > 0 && factor > 0)) return null
      quote[field] = Number(value.toPrecision(9))
    }
    output.push(quote)
  }
  return output
}

/** Compare amounts by condition, not by translated labels or field order. */
export function noticeTiers(tiers) {
  const rates = {}
  for (const { condition, rates: tier } of tiers) {
    const prefix = condition ? `${condition} · ` : ''
    if (Object.hasOwn(tier, 'perCall')) rates[prefix + '次'] = tier.perCall
    for (const [field, label] of Object.values(fields)) {
      if (Object.hasOwn(tier, field)) rates[prefix + label + ' / 1M Token'] = tier[field]
    }
  }
  return rates
}

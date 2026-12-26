import { launch, scenarios, watch } from './browser.js'
import { openDb } from './db.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|0\.0\.0\.0|.*\.(localhost|test))$/i

export const scenarioNames = Object.keys(scenarios).filter((n) => n !== 'once')

function assertLocal(address, what) {
  // A postgres or mongo address may list several hosts, which URL() rejects.
  const hosts = address.replace(/^[a-z+]+:\/\//i, '').split(/[/?]/)[0].split('@').pop().split(',')
  const remote = hosts.map((h) => h.replace(/:\d+$/, '')).find((h) => h && !LOCAL.test(h))
  if (remote) throw new Error(`${what} is on ${remote}, not on this computer. clicktwice creates real records, so it only runs against local apps. Use --allow-remote if this is a test server you own.`)
}

// Waits for background work: the counts must be the same twice in a row.
async function settled(count) {
  let a = await count()
  for (let i = 0; i < 20; i++) {
    await sleep(400)
    const b = await count()
    if (JSON.stringify(a) === JSON.stringify(b)) return b
    a = b
  }
  return a
}

function difference(before, after, ignore) {
  const out = {}
  for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const change = (after[name] ?? 0) - (before[name] ?? 0)
    if (change && !ignore.includes(name)) out[name] = change
  }
  return out
}

/**
 * Runs the click once, then again in every impatient way, and compares what was saved.
 * @returns {Promise<{verdict: 'ok'|'duplicate'|'unknown', baseline: object, results: object[]}>}
 */
export async function run(config) {
  const { url, click, fill = {}, prepare, request, beforeRetry, ignore = [], storageState, timeout = 10000, headed, allowRemote, onResult = () => {} } = config
  if (!url) throw new Error('Missing "url": the page with the button')
  if (!click) throw new Error('Missing "click": the button to press')
  if (!config.db && !config.count) throw new Error('Missing "db" or "count": without it clicktwice cannot see what was saved')
  if (!allowRemote) {
    assertLocal(url, 'The app')
    if (config.db) assertLocal(config.db, 'The database')
  }
  const names = config.scenarios ?? scenarioNames.filter((n) => !scenarios[n].optional)
  const wrong = names.find((n) => !scenarios[n] || n === 'once')
  if (wrong) throw new Error(`Unknown scenario "${wrong}". Choose from: ${scenarioNames.join(', ')}`)

  const retry = typeof beforeRetry === 'string' ? ({ page }) => page.locator(beforeRetry).filter({ visible: true }).first().click() : beforeRetry

  const db = config.db ? await openDb(config.db) : null
  const count = async () => {
    if (!config.count) return db.count()
    const value = await config.count()
    return typeof value === 'number' ? { records: value } : value
  }
  let browser
  const stamp = Date.now().toString(36)
  let serial = 0

  async function attempt(name) {
    const scenario = scenarios[name]
    const id = `${stamp}${++serial}`
    const context = await browser.newContext({ storageState, serviceWorkers: 'block' })
    context.setDefaultTimeout(timeout)
    try {
      const open = async () => {
        const page = await context.newPage()
        page.on('dialog', (d) => d.accept().catch(() => {}))
        await page.goto(url)
        for (const [selector, value] of Object.entries(fill)) await page.fill(selector, String(value).replaceAll('{id}', id))
        if (prepare) await prepare({ page, context, id, scenario: name })
        const net = watch(page, request)
        return { page, net, button: page.locator(click).filter({ visible: true }).first() }
      }
      const main = await open()
      const second = scenario.tabs === 2 ? await open() : null
      await main.button.waitFor({ state: 'visible' }).catch(() => {
        throw new Error(`Could not find the button "${click}" on ${main.page.url()}`)
      })
      await main.net.quiet()
      const before = await settled(count)
      main.net.writes.length = 0
      const outcome = await scenario.act({ ...main, second, only: request, beforeRetry: retry })
      await main.net.quiet()
      await second?.net.quiet()
      const saved = difference(before, await settled(count), ignore)
      return {
        name,
        title: scenario.title,
        saved,
        requests: [...main.net.writes, ...(second?.net.writes ?? [])],
        skip: outcome?.skip,
        note: typeof outcome === 'string' ? outcome : undefined
      }
    } finally {
      await context.close().catch(() => {})
    }
  }

  try {
    browser = await launch({ headed })
    const baseline = await attempt('once')
    onResult({ ...baseline, verdict: 'baseline' })
    if (!Object.keys(baseline.saved).length) {
      const sent = baseline.requests.length ? `It sent ${baseline.requests.join(', ')}.` : 'It sent no write request.'
      throw new Error(`One normal click on "${click}" saved nothing, so there is nothing to compare. ${sent} Check the button, the form values and the database address.`)
    }
    const results = []
    for (const name of names) {
      let result
      for (let i = 0; i < (scenarios[name].tries ?? 1); i++) {
        result = await attempt(name)
        // Only tables the normal click also touched count. Others are usually logs or background jobs.
        const extra = Object.entries(result.saved).filter(([t, n]) => baseline.saved[t] && Math.abs(n) > Math.abs(baseline.saved[t]))
        const missing = Object.keys(baseline.saved).every((t) => !result.saved[t])
        result.duplicates = Object.fromEntries(extra.map(([t, n]) => [t, { expected: baseline.saved[t], got: n }]))
        result.verdict = result.skip ? 'skipped' : extra.length ? 'duplicate' : missing ? 'nothing-saved' : 'ok'
        if (result.verdict !== 'ok') break
      }
      results.push(result)
      onResult(result)
    }
    const verdict = results.some((r) => r.verdict === 'duplicate') ? 'duplicate' : results.every((r) => r.verdict === 'ok') ? 'ok' : 'unknown'
    return { verdict, baseline, results }
  } finally {
    await browser?.close()
    await db?.close()
  }
}

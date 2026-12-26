#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { run, scenarioNames } from './index.js'

const HELP = `clicktwice: find double orders before your users do

  clicktwice <page> --click <button> --db <address> [options]
  clicktwice --config clicktwice.config.js

Options
  --click <selector>      Button to press, like "#pay" or "text=Place order"
  --db <address>          mongodb://... or postgres://... of your LOCAL test database
  --fill <selector=value> Fill a field first. Repeat it for more fields.
                          {id} in a value becomes a new id for every try
  --request <text>        Only look at requests whose address contains this text
  --before-retry <selector>
                          Click this before trying again, like "text=Dismiss"
  --ignore <table>        Leave out a table or collection. Repeatable
  --scenario <name>       ${scenarioNames.join(', ')}
                          Repeatable. Default: all except two-tabs
  --storage-state <file>  Playwright login state, for pages behind a login
  --config <file>         Read everything from a file (needed for longer steps)
  --headed                Show the browser
  --json                  Print the result as JSON
  --allow-remote          Allow an app or database that is not on this computer
  --version, --help

Exit code: 0 no duplicates, 1 duplicates found, 2 could not tell`

async function main() {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      click: { type: 'string' }, db: { type: 'string' }, fill: { type: 'string', multiple: true },
      request: { type: 'string' }, 'before-retry': { type: 'string' }, ignore: { type: 'string', multiple: true }, scenario: { type: 'string', multiple: true },
      'storage-state': { type: 'string' }, config: { type: 'string' }, headed: { type: 'boolean' }, json: { type: 'boolean' },
      'allow-remote': { type: 'boolean' }, version: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }
    }
  })
  if (v.version) return console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version)
  if (v.help || (!positionals.length && !v.config)) return console.log(HELP)

  let config = {}
  if (v.config) {
    const file = resolve(v.config)
    if (!existsSync(file)) throw new Error(`Config file not found: ${file}`)
    config = { ...(await import(pathToFileURL(file))).default }
  }
  if (positionals[0]) config.url = positionals[0]
  for (const key of ['click', 'db', 'request', 'ignore', 'headed']) if (v[key] !== undefined) config[key] = v[key]
  if (v['before-retry']) config.beforeRetry = v['before-retry']
  if (v.scenario) config.scenarios = v.scenario
  if (v['storage-state']) config.storageState = v['storage-state']
  if (v['allow-remote']) config.allowRemote = true
  if (v.fill) {
    config.fill = { ...config.fill }
    for (const pair of v.fill) {
      // Split at the first "=" that is not inside [name=value].
      const m = pair.match(/^((?:\[[^\]]*\]|[^=[])+)=(.*)$/s)
      if (!m) throw new Error(`--fill needs selector=value, got "${pair}"`)
      config.fill[m[1]] = m[2]
    }
  }

  const colour = process.stdout.isTTY && !process.env.NO_COLOR
  const paint = (code, s) => (colour ? `\x1b[${code}m${s}\x1b[0m` : s)
  const list = (o) => Object.entries(o).map(([t, n]) => `${t} ${n > 0 ? '+' : ''}${n}`).join(', ') || 'nothing'
  if (!v.json) {
    console.log(`\nPage: ${config.url}\nButton: ${config.click}\n`)
    config.onResult = (r) => {
      if (r.verdict === 'baseline') return console.log(`  One normal click saves: ${list(r.saved)}\n`)
      const label = { ok: paint(32, 'OK       '), duplicate: paint(31, 'DUPLICATE'), skipped: paint(33, 'SKIPPED  '), 'nothing-saved': paint(33, 'UNCLEAR  ') }[r.verdict]
      console.log(`  ${label}  ${r.title}`)
      if (r.verdict === 'duplicate') {
        for (const [t, d] of Object.entries(r.duplicates)) console.log(`             ${t}: ${d.got} instead of ${d.expected}`)
        if (r.requests.length) console.log(`             sent: ${r.requests.join(', ')}`)
      } else if (r.verdict === 'nothing-saved') console.log('             Nothing was saved this time. If your app blocks repeated values,\n             make every try different by putting {id} in a field.')
      else if (r.skip || r.note) console.log(`             ${r.skip ?? r.note}`)
    }
  }
  const report = await run(config)
  if (v.json) console.log(JSON.stringify(report, null, 2))
  else console.log({ ok: '\nNo duplicates found.', duplicate: '\nDuplicates found. How to fix them: https://github.com/naimatullah32/clicktwice#fix-it', unknown: '\nSome checks could not give an answer. See above.' }[report.verdict])
  process.exitCode = { ok: 0, duplicate: 1, unknown: 2 }[report.verdict]
}

main().catch((error) => {
  console.error(`clicktwice: ${error.message}`)
  process.exitCode = 2
})

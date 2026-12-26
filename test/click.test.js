import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { run } from '../src/index.js'
import { startShop } from './shop.js'

let shop
before(async () => (shop = await startShop()))
after(() => shop.close())

const check = async (path, extra) => {
  const report = await run({ url: shop.url + path, click: '#buy', count: () => shop.orders.length, ...extra })
  return [report.verdict, Object.fromEntries(report.results.map((r) => [r.name, r.verdict]))]
}
const D = 'duplicate'

test('unprotected button: every repeated click saves again', async () => {
  assert.deepEqual(await check('/plain'), [D, { 'double-click': D, 'slow-network': D, 'lost-reply': D, refresh: 'ok' }])
})
test('disabling the button does not help when the reply is lost', async () => {
  assert.deepEqual(await check('/disabled'), [D, { 'double-click': 'ok', 'slow-network': 'ok', 'lost-reply': D, refresh: 'ok' }])
})
test('the guard stops all of them, also from two tabs', async () => {
  const scenarios = ['double-click', 'slow-network', 'lost-reply', 'refresh', 'two-tabs']
  assert.deepEqual(await check('/guarded', { scenarios }), ['ok', Object.fromEntries(scenarios.map((s) => [s, 'ok']))])
})
test('classic form without redirect: refresh and reload send it again', async () => {
  const [verdict, r] = await check('/form', { scenarios: ['slow-network', 'lost-reply', 'refresh'] })
  assert.deepEqual([verdict, r], [D, { 'slow-network': D, 'lost-reply': D, refresh: D }])
})
test('classic form with redirect: refresh is safe', async () => {
  assert.deepEqual(await check('/form-redirect', { scenarios: ['refresh'] }), ['ok', { refresh: 'ok' }])
})
test('an error popup in the way is reported, never called safe', async () => {
  const scenarios = ['lost-reply']
  assert.deepEqual(await check('/popup', { scenarios }), ['unknown', { 'lost-reply': 'skipped' }])
  assert.deepEqual(await check('/popup', { scenarios, beforeRetry: '#close' }), [D, { 'lost-reply': D }])
})
test('a click that saves nothing is an error, not a pass', async () => {
  await assert.rejects(check('/dead'), /saved nothing/)
})
test('refuses apps and databases on other computers', async () => {
  await assert.rejects(run({ url: 'https://example.com', click: 'x', count: () => 0 }), /not on this computer/)
  await assert.rejects(run({ url: 'http://localhost:1', click: 'x', db: 'postgres://u:p@localhost,db.example.com:5432/x' }), /db\.example\.com/)
  await assert.rejects(run({ url: 'http://localhost:1', click: 'x', db: 'mongodb+srv://u:p@cluster.mongodb.net/x' }), /cluster\.mongodb\.net/)
})
test('falling numbers count too, like a wallet charged twice', async () => {
  let wallet = 1000
  const s = await startShop({ saveOrder: () => (wallet -= 100) })
  try {
    const r = await run({ url: s.url + '/plain', click: '#buy', count: () => ({ wallet }), scenarios: ['double-click'] })
    assert.deepEqual(r.results[0].duplicates, { wallet: { expected: -100, got: -200 } })
  } finally {
    await s.close()
  }
})

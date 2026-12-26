// npm run demo: the same shop, tested without and with the guard.
import { run } from '../../src/index.js'
import { createShop } from './shop.js'

for (const guarded of [false, true]) {
  const { app, orders } = createShop({ guarded })
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)) })
  console.log(guarded ? '\nWith the guard' : '\nThe button is disabled while saving, so this shop looks safe')
  await run({
    url: `http://127.0.0.1:${server.address().port}`,
    fill: { '#note': 'test {id}' },
    click: '#order',
    count: () => ({ orders: orders.length }),
    onResult: (r) => r.verdict !== 'baseline' && console.log(`  ${r.verdict.toUpperCase().padEnd(9)}  ${r.title}: ${r.saved.orders ?? 0} saved`)
  })
  server.close()
  server.closeAllConnections()
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import express from 'express'
import { MongoClient } from 'mongodb'
import { guard, memoryStore, mongoStore } from '../src/guard.js'

const user = (req) => req.headers['x-user']
async function serve(options, handler, { parse = true } = {}) {
  const app = express()
  if (parse) app.use(express.json())
  app.post('/o', guard({ user, ...options }), handler)
  app.use((err, req, res, next) => res.status(500).send(err.message))
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)) })
  const send = (body, who = 'ali', extra = {}) => fetch(`http://127.0.0.1:${server.address().port}/o`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who && { 'x-user': who }), ...extra.headers }, body: extra.raw ?? JSON.stringify(body), signal: extra.signal })
  return { send, close: () => { server.close(); server.closeAllConnections() } }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const stores = { memory: async () => ({ store: memoryStore(), done() {} }) }
if (process.env.TEST_MONGO) {
  stores.mongo = async () => {
    const client = await new MongoClient(process.env.TEST_MONGO).connect()
    const c = client.db('clicktwice_test').collection('replies' + Math.random().toString(36).slice(2))
    return { store: mongoStore(c), done: async () => { await c.drop().catch(() => {}); await client.close() } }
  }
}
for (const [name, make] of Object.entries(stores)) {
  test(`${name}: 20 identical requests at once run once and get the same reply`, async () => {
    const { store, done } = await make()
    let n = 0
    const s = await serve({ store }, async (req, res) => { const id = ++n; await wait(100); res.status(201).json({ id }) })
    const replies = await Promise.all(Array.from({ length: 20 }, () => s.send({ item: 1 })))
    assert.equal(n, 1)
    for (const r of replies) { assert.equal(r.status, 201); assert.deepEqual(await r.json(), { id: 1 }) }
    assert.equal(replies.filter((r) => r.headers.get('x-clicktwice') === 'repeat').length, 19)
    s.close(); await done()
  })
  test(`${name}: other users, other bodies and later orders still go through`, async () => {
    const { store, done } = await make()
    let n = 0
    const s = await serve({ store, window: 200 }, (req, res) => res.json({ id: ++n }))
    await s.send({ item: 1 }); await s.send({ item: 2 }); await s.send({ item: 1 }, 'sara')
    assert.equal(n, 3)
    await wait(300); await s.send({ item: 1 })
    assert.equal(n, 4)
    s.close(); await done()
  })
  test(`${name}: after a server error the user can try again`, async () => {
    const { store, done } = await make()
    let n = 0
    const s = await serve({ store }, (req, res) => (++n === 1 ? res.status(503).end('busy') : res.json({ ok: true })))
    assert.equal((await s.send({ a: 1 })).status, 503)
    assert.equal((await s.send({ a: 1 })).status, 200)
    s.close(); await done()
  })
  test(`${name}: user disconnects before the reply, then retries`, async () => {
    const { store, done } = await make()
    let n = 0
    const s = await serve({ store }, async (req, res) => { ++n; await wait(300); res.json({ order: n }) })
    await assert.rejects(s.send({ a: 1 }, 'ali', { signal: AbortSignal.timeout(100) }))
    assert.deepEqual(await (await s.send({ a: 1 })).json(), { order: 1 })
    assert.equal(n, 1)
    s.close(); await done()
  })
}
test('never replays cookies', async () => {
  const s = await serve({}, (req, res) => res.cookie('sid', 'secret').json({}))
  assert.ok((await s.send({})).headers.get('set-cookie'))
  assert.equal((await s.send({})).headers.get('set-cookie'), null)
  s.close()
})
test('requests without a user are left alone', async () => {
  let n = 0
  const s = await serve({}, (req, res) => res.json({ n: ++n }))
  await s.send({}, ''); await s.send({}, '')
  assert.equal(n, 2)
  s.close()
})
test('wrong setup fails loudly', async () => {
  assert.throws(() => guard(), /needs "user"/)
  const a = await serve({}, (req, res) => res.end(), { parse: false })
  assert.match(await (await a.send({ x: 1 })).text(), /after express\.json/)
  a.close()
  const b = await serve({}, (req, res) => res.end())
  assert.match(await (await b.send(null, 'ali', { headers: { 'content-type': 'multipart/form-data; boundary=x' }, raw: '--x--' })).text(), /Pass "key"/)
  b.close()
})

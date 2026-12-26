import { createHash, randomUUID } from 'node:crypto'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])
const LOCK = 60_000

/** Keeps replies in this process. Fine for one server; use mongoStore for more. */
export function memoryStore() {
  const map = new Map()
  const sweep = () => {
    for (const [k, v] of map) if (v.until < Date.now()) map.delete(k)
  }
  return {
    async claim(key, owner, ms) {
      sweep()
      const found = map.get(key)
      if (found) return { reply: found.reply }
      map.set(key, { owner, until: Date.now() + ms })
      return { mine: true }
    },
    async finish(key, owner, reply, ms) {
      if (map.get(key)?.owner === owner) map.set(key, { owner, reply, until: Date.now() + ms })
    },
    async release(key, owner) {
      if (map.get(key)?.owner === owner) map.delete(key)
    }
  }
}

/** Shares replies between servers. Pass a MongoDB collection used for nothing else. */
export function mongoStore(collection) {
  let index
  const ready = () => (index ??= collection.createIndex({ until: 1 }, { expireAfterSeconds: 0 }))
  return {
    async claim(key, owner, ms) {
      await ready()
      for (;;) {
        try {
          await collection.insertOne({ _id: key, owner, until: new Date(Date.now() + ms) })
          return { mine: true }
        } catch (error) {
          if (error.code !== 11000) throw error
        }
        const found = await collection.findOne({ _id: key })
        if (!found) continue
        if (found.until > new Date()) return { reply: found.reply && { ...found.reply, body: Buffer.from(found.reply.body.buffer) } }
        await collection.deleteOne({ _id: key, owner: found.owner, until: found.until })
      }
    },
    async finish(key, owner, reply, ms) {
      await collection.updateOne({ _id: key, owner }, { $set: { reply, until: new Date(Date.now() + ms) } })
    },
    async release(key, owner) {
      await collection.deleteOne({ _id: key, owner })
    }
  }
}

/**
 * Express middleware. The same user sending the same body to the same address again within
 * `window` ms gets the first reply back, and the handler runs once.
 */
export function guard({ user, window = 10_000, store = memoryStore(), key: customKey } = {}) {
  if (typeof user !== 'function') throw new Error('clicktwice guard needs "user": a function that returns the id of the user or session, like (req) => req.user?.id')

  return async function clicktwiceGuard(req, res, next) {
    try {
      if (SAFE.has(req.method)) return next()
      const who = await user(req)
      if (who === undefined || who === null || who === '') return next()
      let what
      if (customKey) what = await customKey(req)
      else if (/^multipart\//i.test(req.headers['content-type'] ?? '')) throw new Error('clicktwice guard cannot compare uploaded files. Pass "key".')
      else if (req.body === undefined && (Number(req.headers['content-length']) > 0 || req.headers['transfer-encoding'])) throw new Error('clicktwice guard must come after express.json() or express.urlencoded()')
      else what = Buffer.isBuffer(req.body) ? req.body.toString('base64') : (req.body ?? null)
      const key = createHash('sha256').update(JSON.stringify([req.method, req.originalUrl ?? req.url, String(who), what])).digest('hex')
      const owner = randomUUID()

      for (const end = Date.now() + LOCK; ; ) {
        const claim = await store.claim(key, owner, LOCK)
        if (claim.mine) break
        if (claim.reply) {
          res.statusCode = claim.reply.status
          for (const [name, value] of Object.entries(claim.reply.headers)) res.setHeader(name, value)
          res.setHeader('x-clicktwice', 'repeat')
          return res.end(claim.reply.body)
        }
        if (Date.now() > end) throw new Error('clicktwice guard: the first request did not finish in time')
        await sleep(50)
      }

      const chunks = []
      const keep = (chunk, encoding) => {
        if (chunk && typeof chunk !== 'function') chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8') : Buffer.from(chunk))
      }
      const { write, end } = res
      res.write = function (chunk, encoding, done) {
        keep(chunk, encoding)
        return write.call(this, chunk, encoding, done)
      }
      // Hook end(), not "finish": when the user's connection is gone, "finish" never fires.
      res.end = function (chunk, encoding, done) {
        keep(chunk, encoding)
        const headers = { ...res.getHeaders() }
        for (const name of ['set-cookie', 'connection', 'transfer-encoding', 'date']) delete headers[name]
        // After a server error the user must be able to try again.
        const saved = res.statusCode >= 500 ? store.release(key, owner) : store.finish(key, owner, { status: res.statusCode, headers, body: Buffer.concat(chunks) }, window)
        saved.catch((error) => console.error('clicktwice guard could not save the reply:', error.message))
        return end.call(this, chunk, encoding, done)
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}

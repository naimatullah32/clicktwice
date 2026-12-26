// Counts rows in every table or collection, so the user doesn't have to say where orders live.
export async function openDb(url) {
  if (/^mongodb(\+srv)?:/.test(url)) return openMongo(url)
  if (/^postgres(ql)?:/.test(url)) return openPostgres(url)
  throw new Error(`Unsupported database: ${url.split(':')[0]}. Use a mongodb:// or postgres:// address, or "count" in a config file.`)
}

async function openMongo(url) {
  const { MongoClient } = await import('mongodb')
  const client = await new MongoClient(url, { serverSelectionTimeoutMS: 5000 }).connect()
  const db = client.db()
  return {
    async count() {
      const list = await db.listCollections({ type: 'collection' }, { nameOnly: true }).toArray()
      const names = list.map((c) => c.name).filter((n) => !n.startsWith('system.'))
      return Object.fromEntries(await Promise.all(names.map(async (n) => [n, await db.collection(n).countDocuments()])))
    },
    close: () => client.close()
  }
}

async function openPostgres(url) {
  const { default: pg } = await import('pg')
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 })
  await client.connect()
  const quote = (s) => `"${s.replaceAll('"', '""')}"`
  return {
    async count() {
      const { rows } = await client.query(
        `select table_schema s, table_name t from information_schema.tables
         where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')`
      )
      const out = {}
      for (const { s, t } of rows) {
        const r = await client.query(`select count(*)::int n from ${quote(s)}.${quote(t)}`)
        out[s === 'public' ? t : `${s}.${t}`] = r.rows[0].n
      }
      return out
    },
    close: () => client.end()
  }
}

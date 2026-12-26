// Needs real databases: TEST_MONGO=mongodb://... TEST_POSTGRES=postgres://... (CI runs both)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MongoClient } from 'mongodb'
import pg from 'pg'
import { run } from '../src/index.js'
import { startShop } from './shop.js'

const expected = { orders: { expected: 1, got: 2 } }
const { TEST_MONGO, TEST_POSTGRES } = process.env

test('finds the duplicated collection in MongoDB', { skip: !TEST_MONGO }, async () => {
  const client = await new MongoClient(TEST_MONGO).connect()
  const db = client.db('clicktwice_shop')
  await db.dropDatabase()
  const shop = await startShop({ saveOrder: (o) => db.collection('orders').insertOne(o) })
  const address = new URL(TEST_MONGO)
  address.pathname = '/clicktwice_shop'
  const r = await run({ url: shop.url + '/plain', click: '#buy', db: address.href, scenarios: ['double-click'] })
  assert.deepEqual(r.results[0].duplicates, expected)
  await shop.close(); await db.dropDatabase(); await client.close()
})
test('finds the duplicated table in PostgreSQL, also with odd names', { skip: !TEST_POSTGRES }, async () => {
  const pool = new pg.Pool({ connectionString: TEST_POSTGRES })
  await pool.query('drop schema if exists "my shop" cascade; drop table if exists orders; create table orders(item text); create schema "my shop"; create table "my shop"."Order Items"(item text)')
  const shop = await startShop({ saveOrder: async (o) => { await pool.query('insert into orders values($1)', [o.item]); await pool.query('insert into "my shop"."Order Items" values($1)', [o.item]) } })
  const r = await run({ url: shop.url + '/plain', click: '#buy', db: TEST_POSTGRES, ignore: ['my shop.Order Items'], scenarios: ['double-click'] })
  assert.deepEqual(r.results[0].duplicates, expected)
  assert.deepEqual(r.baseline.saved, { orders: 1 })
  await shop.close(); await pool.query('drop schema "my shop" cascade; drop table orders'); await pool.end()
})

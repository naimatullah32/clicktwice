// A small food shop. Start it with GUARD=1 to see the fix.
import express from 'express'
import { guard } from '../../src/guard.js'

export function createShop({ guarded = false } = {}) {
  const orders = []
  const app = express()
  app.use(express.json())
  // Your real app has a login. This demo has one customer.
  app.use((req, res, next) => { req.user = { id: 'ali' }; next() })
  if (guarded) app.use('/orders', guard({ user: (req) => req.user.id }))

  app.get('/', (req, res) => res.send(`<!doctype html><title>Pizza shop</title>
    <h1>1 x Pizza, Rs 1,200</h1><input id="note" placeholder="Note for the kitchen"><button id="order">Place order</button><p id="message"></p>
    <script>
      const button = document.querySelector('#order'), message = document.querySelector('#message')
      button.onclick = async () => {
        button.disabled = true
        message.textContent = 'Placing your order...'
        try {
          await fetch('/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ item: 'pizza', note: document.querySelector('#note').value }) })
          message.textContent = 'Order placed!'
        } catch {
          message.textContent = 'Could not place your order. Please try again.'
          button.disabled = false
        }
      }
    </script>`))
  app.post('/orders', async (req, res) => {
    await new Promise((r) => setTimeout(r, 200)) // talks to the payment company
    orders.push({ item: req.body.item, user: req.user.id })
    res.status(201).json({ number: orders.length })
  })
  return { app, orders }
}

// A tiny shop with one checkout per way of handling (or not handling) repeated clicks.
import express from 'express'
import { guard, memoryStore } from '../src/guard.js'

export async function startShop({ store = memoryStore(), saveOrder } = {}) {
  const orders = []
  const save = saveOrder ?? ((o) => orders.push(o))
  const app = express()
  app.use(express.json(), express.urlencoded({ extended: false }))
  app.use((req, res, next) => {
    req.sid = /sid=(\w+)/.exec(req.headers.cookie ?? '')?.[1]
    if (!req.sid) res.setHeader('set-cookie', `sid=${(req.sid = Math.random().toString(36).slice(2))}; Path=/`)
    next()
  })
  const slow = () => new Promise((r) => setTimeout(r, 150))
  const create = async (req, res) => {
    await slow()
    await save({ item: req.body?.item, user: req.sid })
    res.status(201).json({ ok: true })
  }
  const page = (body) => (req, res) => res.send(`<!doctype html><title>Checkout</title><input id=item value=pizza><button id=buy>Place order</button><p id=msg></p><script>${body}</script>`)
  const send = (path) => `const b=document.querySelector('#buy'),m=document.querySelector('#msg');const post=()=>fetch('${path}',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({item:document.querySelector('#item').value})});`

  app.get('/plain', page(`${send('/orders')}b.onclick=()=>post().then(()=>m.textContent='Done').catch(()=>m.textContent='Error, try again')`))
  app.get('/disabled', page(`${send('/orders')}b.onclick=async()=>{b.disabled=true;try{await post();m.textContent='Done'}catch{m.textContent='Error, try again';b.disabled=false}}`))
  app.get('/guarded', page(`${send('/guarded-orders')}b.onclick=()=>post().then(()=>m.textContent='Done').catch(()=>m.textContent='Error, try again')`))
  app.get('/popup', page(`${send('/orders')}const d=document.createElement('dialog');d.innerHTML='Failed <button id=close>Close</button>';document.body.append(d);d.firstElementChild.onclick=()=>d.close();b.onclick=async()=>{b.disabled=true;try{await post()}catch{d.showModal()}b.disabled=false}`))
  app.get('/dead', page(''))
  app.post('/orders', create)
  app.post('/guarded-orders', guard({ user: (req) => req.sid, store }), create)
  // Old style form. /form answers the POST directly, /form-redirect answers with a redirect.
  const form = (action) => (req, res) => res.send(`<!doctype html><form method=post action="${action}"><input name=item value=pizza><button id=buy>Place order</button></form>`)
  app.get('/form', form('/form'))
  app.post('/form', async (req, res) => {
    await save({ item: req.body.item })
    res.send('<h1>Thank you</h1>')
  })
  app.get('/form-redirect', form('/form-redirect'))
  app.post('/form-redirect', async (req, res) => {
    await save({ item: req.body.item })
    res.redirect(303, '/thanks')
  })
  app.get('/thanks', (req, res) => res.send('<h1>Thank you</h1>'))
  const server = await new Promise((r) => {
    const s = app.listen(0, '127.0.0.1', () => r(s))
  })
  return { orders, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.close(r); server.closeAllConnections() }) }
}

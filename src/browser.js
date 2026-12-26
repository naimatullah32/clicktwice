import { chromium } from 'playwright-core'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])

export async function launch({ headed = false } = {}) {
  const options = { headless: !headed, args: process.getuid?.() === 0 ? ['--no-sandbox'] : [] }
  if (process.env.CHROME) return chromium.launch({ ...options, executablePath: process.env.CHROME })
  for (const channel of ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({ ...options, channel })
    } catch {}
  }
  throw new Error('No browser found. Install Google Chrome, or set CHROME to the path of a Chromium browser.')
}

// Watches the write requests a page sends, and knows when the page has gone quiet.
export function watch(page, only) {
  const writes = []
  let open = 0
  let last = Date.now()
  page.on('request', (r) => {
    open++
    last = Date.now()
    if (!SAFE.has(r.method()) && (!only || r.url().includes(only))) writes.push(`${r.method()} ${new URL(r.url()).pathname}`)
  })
  const done = () => {
    open = Math.max(0, open - 1)
    last = Date.now()
  }
  page.on('requestfinished', done)
  page.on('requestfailed', done)
  return {
    writes,
    async quiet(ms = 800, max = 15000) {
      const start = Date.now()
      while (Date.now() < start + max) {
        // Long polling never finishes, so after a while silence is enough.
        const waited = Date.now() - Math.max(last, start)
        if (waited > ms && (open === 0 || waited > 4000)) return
        await sleep(50)
      }
    }
  }
}

async function centre(page, button) {
  await button.waitFor({ state: 'visible' })
  await button.scrollIntoViewIfNeeded()
  const box = await button.boundingBox()
  if (!box) throw new Error('The button has no size on the page')
  const at = [box.x + box.width / 2, box.y + box.height / 2]
  const cover = await button.evaluate((el, [x, y]) => {
    const top = el.getRootNode().elementFromPoint(x, y)
    return !top || el === top || el.contains(top) || top.contains(el) || top.closest('label')?.control === el ? '' : top.outerHTML.slice(0, 80)
  }, at)
  if (cover) throw new Error(`Something covers the button: ${cover}`)
  return at
}

// A disabled button swallows this click, exactly as it would for a person.
async function clickAgain(page, button) {
  if (!(await button.isVisible().catch(() => false))) return false
  if (!(await button.isEnabled().catch(() => false))) return false
  await page.mouse.click(...(await centre(page, button)))
  return true
}

// Stops the reply to the first write request. The server has already answered at that point,
// so only the browser is kept waiting (or never hears about it).
async function holdFirstWrite(page, only, handle) {
  const cdp = await page.context().newCDPSession(page)
  const home = new URL(page.url()).hostname
  let seen = false
  let finish
  const done = new Promise((r) => (finish = r))
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Response' }] })
  cdp.on('Fetch.requestPaused', ({ requestId, request: { method, url } }) => {
    const reply = (command, extra) => cdp.send(command, { requestId, ...extra }).catch(() => {})
    const mine = only ? url.includes(only) : new URL(url).hostname === home
    if (seen || SAFE.has(method) || !mine) return reply('Fetch.continueRequest')
    seen = true
    handle(reply).then(finish)
  })
  return {
    done,
    async sent() {
      for (let i = 0; i < 200 && !seen; i++) await sleep(50)
      return seen
    }
  }
}

export const scenarios = {
  once: {
    title: 'one click',
    async act({ page, button }) {
      await page.mouse.click(...(await centre(page, button)))
    }
  },

  'double-click': {
    title: 'double click',
    tries: 3,
    async act({ page, button }) {
      const at = await centre(page, button)
      await page.mouse.click(...at)
      await sleep(80)
      await page.mouse.click(...at)
    }
  },

  'slow-network': {
    title: 'slow reply, user clicks again',
    async act({ page, button, only }) {
      const first = await holdFirstWrite(page, only, async (reply) => {
        await sleep(3000)
        await reply('Fetch.continueRequest')
      })
      const at = await centre(page, button)
      await page.mouse.click(...at)
      if (!(await first.sent())) return { skip: 'the click sent no write request' }
      await sleep(1000)
      // Same spot, without asking the page first: while a form is loading, the page can't be asked.
      await page.mouse.click(...at)
      await first.done
    }
  },

  'lost-reply': {
    title: 'reply lost after saving, user tries again',
    async act({ page, button, only, beforeRetry }) {
      const first = await holdFirstWrite(page, only, (reply) => reply('Fetch.failRequest', { errorReason: 'ConnectionReset' }))
      await page.mouse.click(...(await centre(page, button)))
      if (!(await first.sent())) return { skip: 'the click sent no write request that could be lost' }
      await first.done
      await sleep(1500)
      // A classic form lands on the browser's own error page, where people press Reload.
      if (page.url().startsWith('chrome-error:')) {
        await page.reload().catch(() => {})
        return 'retried with the Reload button of the browser'
      }
      await beforeRetry?.({ page })
      try {
        if (!(await clickAgain(page, button))) return 'the button could not be clicked again after the error'
      } catch (error) {
        return { skip: `could not try again, probably an error popup is open. Close it with --before-retry. ${error.message}` }
      }
    }
  },

  refresh: {
    title: 'page refreshed after saving',
    async act({ page, button, net }) {
      await page.mouse.click(...(await centre(page, button)))
      await net.quiet()
      await page.reload().catch(() => {})
    }
  },

  'two-tabs': {
    title: 'same page submitted from two tabs',
    optional: true,
    tabs: 2,
    async act({ page, button, second }) {
      const [a, b] = await Promise.all([centre(page, button), centre(second.page, second.button)])
      await Promise.all([page.mouse.click(...a), second.page.mouse.click(...b)])
    }
  }
}

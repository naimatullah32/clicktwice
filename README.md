<div align="center">

# clicktwice

**Find double orders before your users do.**

Clicks your button like an impatient user in a real browser, then checks your database for duplicates.

[![test](https://github.com/naimatullah32/clicktwice/actions/workflows/test.yml/badge.svg)](https://github.com/naimatullah32/clicktwice/actions/workflows/test.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 20.19 or newer](https://img.shields.io/badge/node-%3E%3D20.19-339933.svg?logo=nodedotjs&logoColor=white)](#quick-start)

[Quick start](#quick-start) · [What it tries](#what-it-tries) · [Fix it](#fix-it) · [Real apps](#tested-on-real-apps) · [Limits](#limits) · [Alternatives](#alternatives)

</div>

---

A customer presses **Place order**. The order is saved, but their mobile connection drops before the reply arrives. The page says "Please try again", so they do. Now there are two orders.

Disabling the button does not stop this. This shop disables its button:

```text
  One normal click saves: orders +1

  OK         double click
  OK         slow reply, user clicks again
  DUPLICATE  reply lost after saving, user tries again
             orders: 2 instead of 1
             sent: POST /orders, POST /orders
  OK         page refreshed after saving
```

## Quick start

You need Node.js 20.19 or newer, Google Chrome, and your app running on your computer with a **test** database.

```bash
npm install --save-dev github:naimatullah32/clicktwice

npx clicktwice http://localhost:3000/checkout \
  --click "text=Place order" \
  --fill "#name=Ali {id}" \
  --db mongodb://localhost:27017/shop
```

PostgreSQL works too: `--db postgres://localhost:5432/shop`.

You don't say where orders are stored. clicktwice counts every table or collection, makes one normal click, and then looks for anything that grows more than that. `{id}` becomes a different value on every try.

**It creates real records.** It refuses to run against another computer unless you pass `--allow-remote`.

### Pages behind a login, or with more steps

```js
// clicktwice.config.js
export default {
  url: 'http://localhost:3000/login',
  db: 'mongodb://localhost:27017/shop',
  click: 'text=Place order',
  beforeRetry: 'text=Dismiss', // closes an error popup before trying again

  // page is a Playwright page
  async prepare({ page, id }) {
    await page.fill('#email', 'test@example.com')
    await page.fill('#password', process.env.TEST_PASSWORD)
    await page.click('text=Log in')
    await page.click('text=Add to cart')
    await page.goto('http://localhost:3000/checkout')
    await page.fill('#note', `test ${id}`)
  }
}
```

```bash
npx clicktwice --config clicktwice.config.js
```

For another database, use `count` instead of `db`: a function that returns a number, or an object such as `{ orders: 12, wallet: 5000 }`. Falling numbers work too, so you can catch a wallet that is charged twice.

### In CI

Exit code `0` means no duplicates, `1` means duplicates, and `2` means it could not tell. `--json` prints the full result. From code: `import { run } from 'clicktwice'`.

## What it tries

| Name | What happens | What usually stops it |
| --- | --- | --- |
| `double-click` | Two clicks, 80 ms apart, up to three tries | Disable the button at once |
| `slow-network` | The reply is held back and the user clicks again | Keep the button disabled |
| `lost-reply` | The server saves, the reply never arrives, the user tries again | Only the server can |
| `refresh` | The page is reloaded after saving | Redirect after a form POST |
| `two-tabs` | The same page is submitted from two tabs at once. Off by default | Only the server can |

Run one with `--scenario lost-reply`. See all options with `npx clicktwice --help`.

## Fix it

The complete fix is an idempotency key: the page makes one random id per order, sends it with every try, and a unique index in the database refuses the second one. Payment companies such as Stripe accept such a key. **Use this for payments.**

For an Express app you can't change that way yet, clicktwice includes a guard. The page stays as it is:

```js
import { guard } from 'clicktwice/guard'

app.use(express.json())
app.use(login)
app.use('/orders', guard({ user: (req) => req.user?.id }))
```

When the same user sends the same body to the same address again within 10 seconds, the guard returns the first reply and your handler does not run. After a server error (5xx) the user can try again.

Know these before you use it:

- Someone who really wants two identical orders within 10 seconds gets one. Change it with `window: 5000`.
- A retry after the window creates a duplicate.
- Requests where `user` returns nothing are not guarded. For guests, return the session id.
- With more than one server, share the memory: `guard({ user, store: mongoStore(db.collection('replies')) })`. Import `mongoStore` from the same place. It stores replies in that collection until the window ends.
- To compare something else than the body, for example for file uploads, pass `key: (req) => ...`.

See both versions side by side: `git clone` this repository, then `npm install` and `npm run demo`.

## Tested on real apps

| App | Action | Result |
| --- | --- | --- |
| Directus 12.5.1 | Save a new item | Duplicate when the reply is lost |
| NodeBB 4.17.3 | Post a topic as admin | Duplicate when the reply is lost |

Both handled double clicks, slow replies and refreshes well. NodeBB's limit of one post every 10 seconds protects normal users from quick retries. [Details](docs/real-apps.md).

## Limits

- It counts rows. An existing row that is changed twice is only seen through `count`.
- Duplicates outside your database, such as two emails or two card charges, are not seen.
- A pass is not a proof. Timing differs on every computer, and only the button you name is tested.
- Other people or jobs writing to the same database during a run can cause wrong results. Use `--ignore` for noisy tables.
- Actions sent over WebSocket can't be delayed or lost, so `slow-network` and `lost-reply` are skipped.
- Tested on Linux with Chrome. Windows and macOS should work but have not been tried.

## Alternatives

- [doubledip](https://github.com/AndreaAcanfora/doubledip) replays requests against apps on PostgreSQL and controls the timing inside the database. Better for finding deep race conditions; it does not test what your page lets a user do.
- [clickdelta](https://github.com/victorbarrera1/clickdelta) compares one click on two builds of your app to catch extra requests.

## Contributing

A false "OK" is the worst bug this project can have. If clicktwice misses a duplicate in your app, please [open an issue](https://github.com/naimatullah32/clicktwice/issues). See [CONTRIBUTING.md](CONTRIBUTING.md).

MIT © [Niamat Ullah](https://github.com/naimatullah32)

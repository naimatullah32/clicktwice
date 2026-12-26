<p align="center"><img src="assets/logo.svg" alt="clicktwice logo" width="88"></p>
<h1 align="center">clicktwice</h1>
<p align="center">
  <a href="#quick-start"><img src="https://img.shields.io/badge/Quick_start-1a1a1a?style=for-the-badge" alt="Quick start"></a>
  <a href="docs/real-apps.md"><img src="https://img.shields.io/badge/Real_app_tests-1a1a1a?style=for-the-badge" alt="Real app tests"></a>
  <a href="#fix-it"><img src="https://img.shields.io/badge/Fix_it-1a1a1a?style=for-the-badge" alt="Fix it"></a>
  <a href="#command-reference"><img src="https://img.shields.io/badge/Commands-1a1a1a?style=for-the-badge" alt="Commands"></a>
</p>
<p align="center">
  <strong>Find double orders before your users do.</strong><br>
  Clicks your button like an impatient user in a real browser, then checks your database for duplicates.
</p>
<p align="center">
  <a href="https://github.com/naimatullah32/clicktwice/actions/workflows/test.yml"><img src="https://github.com/naimatullah32/clicktwice/actions/workflows/test.yml/badge.svg" alt="test status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20.19-339933.svg?logo=nodedotjs&logoColor=white" alt="Node.js 20.19 or newer">
  <img src="https://img.shields.io/badge/MongoDB-supported-47A248.svg?logo=mongodb&logoColor=white" alt="MongoDB supported">
  <img src="https://img.shields.io/badge/PostgreSQL-supported-4169E1.svg?logo=postgresql&logoColor=white" alt="PostgreSQL supported">
</p>

---

A customer presses **Place order**. The order is saved, but their connection drops before the reply arrives. The page says "Please try again", so they do. Now there are two orders.

<p align="center"><img src="assets/lost-reply.svg" width="640" alt="The first order is saved, the reply is lost, the customer tries again and a second order is saved"></p>

Disabling the button does not stop this. The demo shop disables its button, and still saves two orders until the guard is added:

<p align="center"><img src="assets/demo.svg" width="680" alt="Demo output: without the guard, a lost reply saves two orders. With the guard, every scenario saves one"></p>

## Why clicktwice?

| | Clicking by hand | Counting requests in a test | **clicktwice** |
| --- | --- | --- | --- |
| Double click | Yes | Yes | **Yes** |
| Reply lost after the order was saved | Very hard to do | Only if you build it | **Yes** |
| Looks at what was really saved | If you check the database | No | **Yes** |
| Finds the table by itself | No | No | **Yes** |

## See it work in one minute

You need Git, Node.js 20.19 or newer and Google Chrome. No database needed.

```bash
git clone https://github.com/naimatullah32/clicktwice
cd clicktwice
npm install
npm run demo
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

On Windows, write the command on one line without the `\` signs.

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

The code of both demo shops is in [`examples/express-shop`](examples/express-shop).

## Command reference

| Option | What it does |
| --- | --- |
| `--click <selector>` | The button to press, such as `#pay` or `text=Place order` |
| `--db <address>` | Address of your local MongoDB or PostgreSQL test database |
| `--fill <selector=value>` | Fills a field first. Repeatable. `{id}` becomes a new value every try |
| `--before-retry <selector>` | Clicks this before trying again, to close an error popup |
| `--scenario <name>` | Runs only this scenario. Repeatable |
| `--request <text>` | Only looks at requests whose address contains this text |
| `--ignore <table>` | Leaves out a table or collection. Repeatable |
| `--storage-state <file>` | Playwright login state, for pages behind a login |
| `--config <file>` | Reads everything from a file |
| `--headed` | Shows the browser while it works |
| `--json` | Prints the result as JSON |
| `--allow-remote` | Allows an app or database on another computer |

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
- The tests run on Linux, Windows and macOS with Chrome. The MongoDB and PostgreSQL checks run on Linux only.

## Alternatives

- [doubledip](https://github.com/AndreaAcanfora/doubledip) replays requests against apps on PostgreSQL and controls the timing inside the database. Better for finding deep race conditions; it does not test what your page lets a user do.
- [clickdelta](https://github.com/victorbarrera1/clickdelta) compares one click on two builds of your app to catch extra requests.

## Contributing

A false "OK" is the worst bug this project can have. If clicktwice misses a duplicate in your app, please [open an issue](https://github.com/naimatullah32/clicktwice/issues). See [CONTRIBUTING.md](CONTRIBUTING.md).

MIT © [Niamat Ullah](https://github.com/naimatullah32)

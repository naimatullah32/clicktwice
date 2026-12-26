# Tested on real apps

Run on 26 December 2026 against local copies with default settings, on Linux.

| App | Database | Action | Double click | Slow reply | Lost reply | Refresh |
| --- | --- | --- | --- | --- | --- | --- |
| Directus 12.5.1 | PostgreSQL | Save a new item | OK | OK | **2 items** | OK |
| NodeBB 4.17.3 (`00dfc89`) | MongoDB | Post a topic as admin | OK | OK | **2 topics** | OK |

**Directus.** The server saves the item, the connection breaks, and the app shows "Unexpected Error: Failed to fetch". Closing the message and pressing Save again creates a second item. 12.5.1 is not the newest version: 12.8.0 needs Node.js 26 and was not tested.

**NodeBB.** Admins can post twice. We also sent the same topic from a normal account: a retry after 1.5 seconds was refused, because NodeBB allows one post every 10 seconds. A retry after 11.5 seconds was accepted.

Neither app does anything unusual here. Disabling the button is what most apps do, and it stops double clicks. It cannot help when the reply is lost.

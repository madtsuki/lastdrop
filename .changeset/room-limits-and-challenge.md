---
'lastdrop': patch
---

One visitor can no longer take every online room: an address may have 8 rooms open at a time. For people who run a server: set `MAX_ROOMS_PER_ADDRESS` to change that, and set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` to ask Cloudflare Turnstile to check that a person is opening each room.

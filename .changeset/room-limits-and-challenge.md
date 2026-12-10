---
'lastdrop': patch
---

One visitor can no longer take every online room: an address may have 8 rooms open at a time. For people who run a server: set `MAX_ROOMS_PER_ADDRESS` to change that, and set `CHALLENGE_PROVIDER` (`turnstile`, `hcaptcha` or `recaptcha`) with `CHALLENGE_SITE_KEY` and `CHALLENGE_SECRET_KEY` to have that provider check that a person is opening each room.

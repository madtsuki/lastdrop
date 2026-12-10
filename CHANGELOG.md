# lastdrop

## 0.5.2

### Patch Changes

- [#15](https://github.com/madtsuki/lastdrop/pull/15) [`f44cc7a`](https://github.com/madtsuki/lastdrop/commit/f44cc7a5b1b06238d2f1684b26c4c5608839ac5f) Thanks [@dillonstreator](https://github.com/dillonstreator)! - One visitor can no longer take every online room: an address may have 8 rooms open at a time. For people who run a server: set `MAX_ROOMS_PER_ADDRESS` to change that, and set `CHALLENGE_PROVIDER` (`turnstile`, `hcaptcha` or `recaptcha`) with `CHALLENGE_SITE_KEY` and `CHALLENGE_SECRET_KEY` to have that provider check that a person is opening each room.

## 0.5.1

### Patch Changes

- [#12](https://github.com/madtsuki/lastdrop/pull/12) [`1f1cbca`](https://github.com/madtsuki/lastdrop/commit/1f1cbca0472f77a8c44be81eccb1b228575ceba8) Thanks [@dillonstreator](https://github.com/dillonstreator)! - The version at the bottom of the home page is now the release you are playing (the one in the release notes), not an internal number that rarely changed.

## 0.5.0

### Minor Changes

- [#11](https://github.com/madtsuki/lastdrop/pull/11) [`58ed8bf`](https://github.com/madtsuki/lastdrop/commit/58ed8bfaa7b55aab9a8fc6219471f8df41d1ba62) Thanks [@dillonstreator](https://github.com/dillonstreator)! - Refreshing the page in the middle of a match against a bot or a pass-and-play match no longer sends you back to the start: you land at the beginning of the round you were on, with the score and flasks as they were.

### Patch Changes

- [#8](https://github.com/madtsuki/lastdrop/pull/8) [`d8bbe4c`](https://github.com/madtsuki/lastdrop/commit/d8bbe4c9a3ab4584dd242ffe62ce2705b9e9be9e) Thanks [@dillonstreator](https://github.com/dillonstreator)! - The home page now says what people call this game elsewhere (the blind pouring game), so it is easier to find by searching.

- [#10](https://github.com/madtsuki/lastdrop/pull/10) [`62924a0`](https://github.com/madtsuki/lastdrop/commit/62924a088722ed961fa886fbe1d0acac3f7bb789) Thanks [@dillonstreator](https://github.com/dillonstreator)! - Online matches are now silent while you pour, like pass and play: no pour sound, ticks or buzz until you set down, so a friend sitting next to you cannot hear how much you poured.

## 0.4.1

### Patch Changes

- [#6](https://github.com/madtsuki/lastdrop/pull/6) [`2335c08`](https://github.com/madtsuki/lastdrop/commit/2335c08ba960fbffdbcd04a8cd777ea6acbcc51a) Thanks [@dillonstreator](https://github.com/dillonstreator)! - The icon and label in the home page's buttons sit in the middle of the button again; they were
  pushed to the left.

## 0.4.0

### Minor Changes

- [#4](https://github.com/madtsuki/lastdrop/pull/4) [`731b008`](https://github.com/madtsuki/lastdrop/commit/731b008c8572ec2a41d9c04a937fc6fd9652bd8e) Thanks [@dillonstreator](https://github.com/dillonstreator)! - Screens and rooms now have addresses of their own. Refreshing the page keeps you where you were:
  in an online room you come straight back to your seat with the match as it stood, and the room's
  address is its invite link, which now joins without a button to press.

## 0.3.0

### Minor Changes

- [#1](https://github.com/madtsuki/lastdrop/pull/1) [`92cbf2d`](https://github.com/madtsuki/lastdrop/commit/92cbf2dedecfd51756c52275d99fd51ca879a90c) Thanks [@dillonstreator](https://github.com/dillonstreator)! - An online room now shows a QR code for its invite link, so a second device can join by pointing
  its camera at the first.

## 0.2.0

### Minor Changes

- [`91e60bf`](https://github.com/madtsuki/lastdrop/commit/91e60bff1ffc23139f11b50b92f59eda1c07aac8) Thanks [@dillonstreator](https://github.com/dillonstreator)! - Lastdrop is playable. Fill your cup in secret, set it down, and the fuller cup takes the round;
  your flask is never refilled. Drag anywhere to fill or pour back. Play nine bots at three skill
  levels, pass one device between two players, or play online in a room, on three tables.

# Strings

`en.json` is the source: every word a player reads, by key, in the i18next JSON v4 layout (flat
keys, `{{name}}` placeholders, `_one` / `_other` plural suffixes). A translation is a file of the
same shape with the same keys, listed in `locales.json`.

`en-XA.json` is generated (`npm run strings:pseudo`): the source run through pseudo-localization,
longer and accented, to show clipped layouts and text that never went through the strings file.
Open the game with `?lang=en-XA`. Never edit it by hand; a test fails when it is out of date.

## Notes for translators

| Key                              | Note                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| `app.title`                      | The game's name. Not translated.                                                   |
| `seat.tide`, `seat.ember`        | Names of the two seats (blue ring, orange peak). Translate or keep; one word each. |
| `bot.*`                          | Names of bot rivals, each a kind of person at a bar counter. One word.             |
| `hud.lock`, `scene.locked`       | "Set down" is the verb (put the flask down for this round) and then its state.     |
| `scene.mlAbout`, `banner.margin` | "about" marks an amount judged by eye, rounded to 10 ml.                           |
| `reason.*`                       | Why the match ended, shown under the result.                                       |
| `result.score`                   | Two round counts, the viewer's first.                                              |

## Glossary

| Term     | Meaning                                               | Translated? |
| -------- | ----------------------------------------------------- | ----------- |
| Flask    | The opaque bottle a player pours from; never refilled | yes         |
| Cup      | What a player pours into each round                   | yes         |
| Round    | One simultaneous pour and its reveal                  | yes         |
| Set down | End your pour for the round                           | yes         |
| Rival    | The other player                                      | yes         |
| Lastdrop | The game's name                                       | no          |

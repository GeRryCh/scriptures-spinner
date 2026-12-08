![scriptures-spinner: Bible verses while your agent works](assets/logo.jpg)

A Claude Code [mod](https://code.claude.com/docs/en/plugins/mods/overview) that shows a whole Bible verse while Claude works. The spinner line shows the verse's reference in place of the spinner verb, and the verse follows under it:

![scriptures-spinner in a Claude Code session: the spinner line shows a verse reference and the whole verse under it, changing on each step](assets/demo.gif)

```
* Psalm 23:1–3… (12s · ↓ 1.2k tokens)
  The LORD is my shepherd; I shall not want. He makes me lie down in green pastures; He leads
  me beside quiet waters. He restores my soul; He guides me in the paths of righteousness for
  the sake of His name.
```

It runs in Claude Code in the terminal. The desktop app and VS Code keep Claude Code's own verbs.

## Use

Run `/scriptures-spinner` to open the settings pop-up:

| Key | Setting |
|---|---|
| `t` | Turn the verses on or off. Off shows Claude Code's own verbs. |
| `c` | How often the verse changes while Claude works: every turn, on each step (thinking, each tool call, answering), or every 10, 20 (default) or 30 seconds. |
| `d` | Row width: the terminal's width (default), or 100, 80 or 60 characters, for a narrower block. |
| `x` | Remove the downloaded text of every translation except the chosen one. |
| `v` | Check the versions again (see below). |
| Tab, Enter | Pick the translation, and tick or untick books. All 66 books are listed, grouped (Torah, History, Wisdom and poetry, Prophets, Gospels and Acts, Letters and Revelation). Psalms, Proverbs and Matthew are ticked at first. |

The pop-up's Version rows show which build runs where: the one this session loaded, the one in the mod's folder, and the one on GitHub (`main`). Each build is its version and a short code fingerprint, so two copies with the same version but different code tell apart. A line under the rows says what to do: run `/reload-plugins` when the folder holds newer code than the session runs, or update when GitHub is ahead.

The translation can be any that [bible-api.com](https://bible-api.com/) serves: the Berean Standard Bible (the default), the World English Bible and its British Edition, the King James Version, the American Standard Version, the Bible in Basic English, Darby, Douay-Rheims, the Open English Bible, and Bibles in 25 other languages. Book names in references stay English.

## How it works

1. The mod ships a list of about 2,700 verse references across all 66 books: the most cited and best-known verses of each book. It holds references only, no Bible text.
2. For each ticked book, the mod downloads the chapters it needs from bible-api.com in the chosen translation and keeps the text in its own store. Each book is downloaded once per translation.
3. While Claude works, the mod shows one verse or passage at a time, always whole, wrapped to the row width. No verse shows twice until every verse of the ticked books has shown once; then a new round starts. All sessions share this list.

Nothing is written to `settings.json`. No AI model is called.

## Limits

- bible-api.com allows 15 requests every 30 seconds per IP address, and the mod sends one request per chapter, about 2 seconds apart:
  - Psalms, Proverbs and Matthew take about 5 minutes;
  - all 66 books take about an hour, once per translation.

  The download runs in the background, one session at a time; the other sessions pick up its text on their next turn. Until a book's text arrives, the spinner shows Claude Code's own verbs.
- A verse a translation does not have (different numbering, or a partial Bible such as a New Testament) is skipped, and so is a passage that includes it.
- Passages are shown whole, so a long one takes several rows: the longest, Daniel 9:24–27, takes about 11 rows at 100 columns.

## Install

In a Claude Code session (version 2.1.275 or later):

```
/plugin install scriptures-spinner --marketplace GeRryCh/scriptures-spinner
```

From a shell:

```
claude plugin install scriptures-spinner --marketplace GeRryCh/scriptures-spinner
```

Then run `/scriptures-spinner`. Mods are on by default; the [overview](https://code.claude.com/docs/en/plugins/mods/overview#turn-mods-on-or-off) lists the settings that turn them off.

## Credits

Scripture text: the translation you choose, served by [bible-api.com](https://bible-api.com/). The Berean Standard Bible is in the public domain.
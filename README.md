# scriptures-spinner

![scriptures-spinner: Bible phrases while your agent works](assets/logo.jpg)

A Claude Code [mod](https://code.claude.com/docs/en/plugins/mods/overview) that replaces the spinner verbs ("Undulating…") with short Bible phrases and their references, such as `The LORD is my shepherd (Ps 23:1)…`. It runs inside Claude Code only.

## Use

Run `/scriptures-spinner` to open the settings pop-up:

| Key | Setting |
|---|---|
| `t` | Turn the spinner phrases on or off. Off shows Claude Code's own verbs. |
| `f` | How often to fetch new phrases: every session, once a day (default), once a week, or only on Refresh now. |
| `w` | Translation: World English Bible ("Yahweh") or World English Bible, British Edition ("the LORD"). Both are public domain. |
| `c` | How often the phrase changes while Claude works: every turn, on each step (thinking, each tool call, answering), or every 10, 20 (default) or 30 seconds. |
| `r` | Refresh now: fetch new phrases for every ticked book. |
| Tab, Enter | Tick or untick books. All 66 books are listed, grouped (Torah, History, Wisdom and poetry, Prophets, Gospels and Acts, Letters and Revelation). Psalms, Proverbs and Matthew are ticked at first. |

## How it works

1. For each ticked book, Claude Sonnet lists up to 40 of its most quotable verses.
2. The mod fetches the exact text of those verses from [bible-api.com](https://bible-api.com/).
3. Sonnet cuts each verse to a short phrase. The mod keeps a phrase only if it appears word for word in the fetched verse; otherwise it uses the verse's first clause.
4. The phrases are kept in the mod's own store and drawn on the spinner. Nothing is written to `settings.json`.

Fetching starts in the background on the first turn when the phrases are due, so idle sessions and `claude -p` runs fetch nothing. Until a book's phrases arrive, the spinner shows Claude Code's own verbs.

## Costs and limits

- Each book refresh makes two Sonnet calls through your Claude Code session; they count toward your usage.
- bible-api.com allows 15 requests every 30 seconds per IP address. The mod sends one request per chapter, about 2 seconds apart, so a book takes about a minute. Only one session fetches at a time; the others pick up its phrases on their next turn.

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

Scripture text: World English Bible and World English Bible, British Edition, both public domain, served by [bible-api.com](https://bible-api.com/).

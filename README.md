# Split Decision

Pick the winner with your mates. Put your phone down. When the round ends, tap the fighter who took it. After the fight, see which rounds split the room.

Split Decision is an unofficial UFC companion for watch parties. The laptop runs the room. Phones connect over the same local network. No account, API key, or live feed is required.

## Build status

This first checkpoint contains the offline server, score calculations, two cards, and automated tests. The phone and host interfaces are in development. The [build log](BUILD_STATE.md) tracks the next playable checkpoint.

## Fight night

[UFC 335 in Sydney](docs/card.md) starts on Sunday 13 December 2026. The saved card has 13 bouts. The early prelims start at 9 am, prelims at 11 am, and main card at 1 pm AEDT. Both final fights are five rounds.

The demo card has a one-round opener for quick rehearsals. It uses separate data.

## Run the checks

Use Node.js 24.24.0. The server tests need no packages.

```powershell
node --test tests/*.test.mjs
```

The [room protocol](docs/party-api.md) explains when the server shares scores. [Credits](docs/credits.md) lists the bundled fonts and software. Split Decision has no affiliation with UFC.

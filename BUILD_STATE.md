# Split Decision

## Checkpoint

The offline server is playable through the HTTP API on codex/party. The public phone UI is still in progress. Freeze the Windows watch party for UFC 335 before starting the fan app.

## Work log

- [x] Read the Poteto Mode principles, inspect the empty repository, and check the laptop runtime.
- [x] Frame the acceptance checks. A guest must never receive someone else's private answer. A restart must preserve saved entries. Eight separate guests must reach reveal and move to the next fight.
- [x] Compare thumb controls. Both prototypes fit 320 and 390 px. Keep the second layout's explicit score buttons and the first layout's condensed table names.
- [x] Verify the published card. The saved order, 13 bouts, round counts, and Sydney starts passed `node --test tests/card.test.mjs`. See [the sources](docs/card.md).
- [x] Run the first API loop. All 21 tests passed with the bundled Node runtime, including concurrent scores, hidden values, restart, and early finishes. The LAN URL and host controls were checked on this laptop.
- [ ] Play through real browsers, reconnect, change the card, review visual hierarchy twice, and repeat with the Windows launcher.
- [ ] Tag and package the checked build. Verify rollback, share the LAN link, and leave a two-phone guide.
- [ ] Build the fan app separately. Verify data rights, event changes, social privacy, and the full simulated week.
- [ ] Review evidence, fix findings, and check the frozen build remains identical.

## Work split

- Blocking first steps are a browser, offline fonts, a working Windows runtime, and a verified card.
- Independent work covers the published bout list and competing throwaway score layouts. Check each output before integration.
- The laptop owns the room. Each device owns its retry queue. The party build and the next app have separate data stores.
- One owner integrates the guest flow and host controls against one documented API. The state machine and tests can run separately.

## Launch and recovery

The pre-release API starts with `node party/start.mjs --no-open`. On pickup, inspect Git and the decision log, then run `node --test tests/*.test.mjs`. Local history only.

## Open checks

The laptop has a private IPv4 address on an Ethernet profile marked Public. Physical phone access and firewall behaviour are unverified. There are no connected phones available to this session. Do not infer them from browser emulation.

## Next

Wire the guest view, retry queue, and host controls. Run the real browser rehearsal over the LAN address.

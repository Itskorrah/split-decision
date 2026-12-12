# UFC 335 in Sydney

**Sunday 13 December 2026.** These are scheduled broadcast starts. Individual bouts can move.

| Section | Sydney | First bout | Bouts |
| --- | --- | --- | ---: |
| Early prelims | 9:00 am AEDT | Conceição vs Rojas | 4 |
| Prelims | 11:00 am AEDT | Pasley vs Tafa | 4 |
| Main card | 1:00 pm AEDT | Pinas vs Ewert | 5 |

The [official event listing](https://www.ufc.com/event/ufc-335) gives the section starts as 5 pm, 7 pm, and 9 pm EST on Saturday 12 December. Sydney is 16 hours ahead that weekend.

## Card check

Checked 12 December 2026 in Sydney. The [offline card](../party/ufc335.json) lists the opener first. The [UFC weigh-in sheet of 11 December](https://us.ufcespanol.com/news/official-weigh-in-results-ufc-335-oliveira-vs-lopes) lists the same 13 bouts with the headliner first. Pereira vs Pavlovich and Oliveira vs Lopes each have five scheduled rounds. The other 11 bouts have three.

- **Pasley vs Tafa** changed to a 222 lb catchweight at weigh-ins. The event page still listed light heavyweight when checked. [MMA Fighting's report of 11 December](https://www.mmafighting.com/ufc/525702/ufc-335-weigh-in-results-ufc-fighter-accepts-huge-punishment-to-make-catchweight-bout-happen) confirms the change, the 165 lb limit for Green vs Gordon, and the full running order.
- **Pinas vs Ewert** opens the main card at light heavyweight. Chris Ewert replaced Baisangur Susurkaev. The [UFC interview of 11 December](https://www.ufc.com/news/chris-ewert-is-ready-to-take-his-chance-ufc-335) confirms the replacement. The event page uses Chris, and the weigh-in sheet uses Christopher.

The app has no live connection to these sources. The host controls any further changes. Run `node --test tests/card.test.mjs` to check the saved order, sections, divisions, rounds, and local times against this snapshot.

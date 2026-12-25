## What & why

Fixes #345. Every door on a building was painted on, and there was nothing behind it.

Before: in Play a building was one solid box. Its door never moved, and the rooms in its windows were a picture.

After: every door of every kind of building opens and leads into a furnished room: living rooms, kitchens and bedrooms in houses, shops and stairwells in apartment blocks, lobbies in offices and towers, and workshops behind the gates of a hall. Walk into a door or press **E** and it swings in; glass doors slide open by themselves and a gate rolls up. You stop at walls and furniture, the camera stays in the room with you, and from the street you look into the same room through its windows. Lamps light it at night, and no rain or snow falls inside. A saved game remembers which doors are open. It works for buildings added or changed by hand or by chat, for worlds saved before, and in exported games, because it all comes from the building's own recipe.

How: `buildings/frames.ts` says once where the walls, windows and doors of a street floor are, for the outside and the inside. `rooms.ts` divides it, furnishes it, keeps the way from every door free and gives its walls and furniture as boxes. `interior.ts` and `furniture.ts` draw it, with the light worked out once for each corner. `doors.ts` makes each leaf an object of Play, so the engine that already runs doors, saves and sounds runs these too. Shells are made with the building, furniture when the camera comes near.

It also does what doors need around them:

- Signs, street lamps, props and people keep out of doorways in new worlds, and side doors of shops have level ground too.
- Doors have sounds, cut from the CC0 recordings the app already uses.
- Exported models have the rooms, each door as a part that turns around its hinge, and a box to collide with for each wall. The lighter copies stay closed.

Measured in 54 worlds from 18 prompts with 3 seeds each: 621 buildings of six kinds, 787 doors. A simulated player walks through every one of them with the real movement code: 787 of 787 lead inside. Behind 7 of them somebody, a bench or a lamp stands within a metre and a half outside, so you go round it.

Upper floors keep their painted rooms and can't be reached yet (#408). A building narrower than 3 m or lower than about 2.6 m keeps a painted door.

## Testing evidence

| Check | Result |
|---|---|
| `ruff check backend` | All checks passed |
| Backend tests (`scripts/run_backend_tests.py`) | 777 passed, 4 skipped in 161.3 s |
| Studio build (`npm --prefix frontend run build`) | built |
| Studio lint and unit tests (`npm --prefix frontend run lint`, `npm --prefix frontend test`) | no warnings, 743 passed |
| Local-only guard (`scripts/check_local_only.py`) | passed, 467 source files |
| Roadmap check (`scripts/check_roadmap.py`) | not run: it can't read GitHub from this machine, CI runs it |
| Repository hygiene (`scripts/check_repo_hygiene.py --pr-base main --commits origin/main..HEAD`) | passed |
| Demo smoke test (`scripts/smoke_test.py`) | all 7 steps passed |
| Browser end-to-end test (`scripts/e2e_test.py`) | not run: no browser on this machine, CI runs it |

`buildings/doors.test.ts` walks through every door of 24 buildings of every kind, in and out, straight and turned, and on hills; it fails when a door stays shut, leads nowhere or has something in its way. Others check that a closed door and the walls stop you, that the camera stays in the room, that rooms have light and furniture that stands on its own, and that models carry the doors.

Cost, measured in Node: about 40 ms and 5,000 triangles more for each building when a world opens, and 13,000 triangles of furniture for each building near the camera. Not measured on a real graphics card.

## Demo

- [x] `main` stays demoable after this PR: install, start and prompt-to-scene still work.

Drawn from the real viewport on a machine without a graphics card:

![A house and a lobby before and after, a living room and a shop](https://github.com/SamuelPinoP/All-Floors-AI/blob/@SHA@/portfolio/progress/345-doors-and-rooms.jpg?raw=true)

## Cost and privacy

- Cost: None
- New model or dependency: None. Four new sounds from the CC0 collections already listed in docs/MODELS.md
- Data leaving the PC: None

## QA

- [ ] Open any village, press Play, walk to a house and into its door. It swings open, and you stand in a room. *Proves that doors open.*
- [ ] Walk against the sofa and the walls, and turn around. You stop, and the view stays in the room. *Proves that rooms are solid.*
- [ ] Go out and wait a few metres away. The door closes. Save, load, and look again. *Proves that a game remembers its doors.*
- [ ] Type "Add a modern building 10 feet tall with white walls", press Play and go in. *Proves that it works for buildings from the chat.*
- [ ] Make a city, set the clock to 9 PM and look into the lobbies and shops from the street. *Proves that rooms are lit.*
- [ ] Export > Make a game, open it and go into a house there. *Proves that exported games have it.*

---
_Generated by [Claude Code](https://claude.ai/code)_

🤖 Generated with [Claude Code](https://claude.com/claude-code)

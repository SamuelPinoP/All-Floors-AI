## What & why

The owner asked for related, finished interface tickets to share a pull request. Each one is a commit of its own, so one can be undone without the others.

### Search and sort your worlds (#256)

Before: many worlds were one long page of cards, in one order.

After: with more than eight worlds, a box finds them by name or description, and they sort by last change, name or size. A card without a picture says so.

**How:** `lib/worlds.ts` finds and sorts, and the list of projects now sends the start of each prompt.

### World names that fit, and descriptions a person would write (#312)

Before: without the local AI, every natural world was called "Wildland Basin" and every coast "Tidefall Isle", so the home screen filled with cards of one name. The description read "a 800 m hills at day", what the studio assumed was a list of notes for its builders, and adding a house gave "9 of 8 buildings placed".

After: a world gets a name that fits its land, like Swallow Hollow for a village or Cinder Canyon for a desert, and one plain sentence: "A village in the hills, with 8 buildings, a lake, 480 trees and 12 people." What was assumed is about the prompt, like the size when none was given. The same words still make the same world with the same name.

**How:** `orchestrator/naming.py` picks the name from the shape of the land and the seed of the prompt. Names from the local AI are untouched.

### Idea pictures of today's worlds (#322)

Before: 

After: 

**How:** 

### A side panel as wide as you like (#395)

Before: both side panels had one width for good.

After: drag the edge of a side panel to make it as wide as you like. Wider panels show more pictures in a row. A double click brings the usual width back, the arrow keys work too, and each side keeps its width on that PC.

**How:** the width is in rem, so larger text gets a wider panel.

### A fuller Water tool (#316)

Before: Water was the emptiest tool: three plain buttons, and the waters of the world hidden in a closed list.

After: a river, a waterfall and a lake each have a picture, a line says how drawing works, and the waters that are there are a list to pick from with one click.

**How:** the pictures are small drawings in the code, shown by the same picker as the skies and plants.

### Sliders say 10:12 and 38% (#311)

Before: the sky panel said "Time of day 10.2" and "Clouds 0.38", the numbers in the file.

After: it says 10:12 and 38%, and both can be typed that way. The same goes for every slider from nothing to all of it, like roughness and foam.

**How:** `Slider` shows a share as a percentage by itself, and an hour in a time field. What is saved stays the same.

Fixes #256
Fixes #312
Fixes #322
Fixes #395
Fixes #316
Fixes #311

## Testing evidence

| Check | Result |
|---|---|
| `ruff check backend` | All checks passed |
| Backend tests (`scripts/run_backend_tests.py`) | @BE@ |
| Studio build (`npm --prefix frontend run build`) | @BUILD@ |
| Studio lint and unit tests | lint clean; @UNIT@ |
| Local-only guard (`scripts/check_local_only.py`) | @LOCAL@ |
| Roadmap check (`scripts/check_roadmap.py`) | not run here: it needs `gh repo view`, which this machine can't use. CI runs it |
| Repository hygiene | passed |
| Demo smoke test (`scripts/smoke_test.py`) | passed |
| Browser end-to-end test (`scripts/e2e_test.py`) | not run here: no browser. CI runs it |

Unit tests cover the search and the orders. I searched 16 worlds in the real studio.

`test_naming.py` checks that 20 different prompts give more than 8 names, that a name fits its land, and that the description is a sentence. I read the names of the six worlds the picture job makes.

The four files come to 167,550 bytes together (176,299 before).

Unit tests cover the limits, what is kept and the keys. The browser test drags the edge and double-clicks it.

I looked at it in the real studio on a village. The browser test still draws a river with three clicks.

Unit tests cover the clock both ways. I looked at the sky and ground panels in the real studio.

## Demo

- [x] `main` stays demoable after this PR: install, start and prompt-to-scene still work.

- Make more than eight worlds to see the box.
- The picture bot shows a new name at the top of every screen.
- The pictures are the picture job's own shots of the four prompts, taken in Chrome for #318 and cut to the card's shape. `screen-new-world` on the `look` branch shows them on the home screen.
- Open **Add** and drag its right edge.
- Open Water.
- Open Sky.

## Cost and privacy

- Cost: None
- New model or dependency: None
- Data leaving the PC: None

## QA

- [x] With nine worlds, type part of a name. Only the ones that match stay. *Proves the search.*
- [ ] Sort by name, then by size. *Proves the orders.*
- [ ] Without the local AI, start the four ideas on the home screen. Four different names that fit. *Proves worlds can be told apart.*
- [ ] Open Details on one. The description reads like a person wrote it. *Proves the sentence.*
- [ ] Add a house and look at the count. *Proves it never says 9 of 8.*
- [ ] Open the studio and look at **Start from an idea**. Each picture shows the world its idea makes. *Proves the pictures are true.*
- [ ] Press **Neon city**. The world that opens looks like its picture: lit towers, a park and a skyline. *Proves the picture matches today's world.*
- [x] Make **Add** wider with the arrow keys. *Proves it works by keyboard.*
- [ ] Close the studio and open it again. The panel is as wide as you left it. *Proves it remembers.*
- [x] Open Water. Three pictures and what to do with them. *Proves it explains itself.*
- [ ] Pick River, click three times on the ground and press Finish. It shows in the list, picked. *Proves drawing still works.*
- [ ] Click it in the list again. Its sliders close. *Proves picking.*
- [x] Open Sky. The time reads like a clock and the rest in percent. *Proves the numbers are plain.*
- [ ] Type 18:30 as the time. The sun goes down. *Proves typing works.*
- [ ] Type 50 for Clouds and reload. It still says 50%. *Proves it is saved.*

🤖 Generated with [Claude Code](https://claude.com/claude-code)

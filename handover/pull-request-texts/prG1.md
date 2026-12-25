## What & why

The owner asked for related, finished interface tickets to share a pull request. Each one is a commit of its own, so one can be undone without the others.

### The tools say their names (#339)

Before: the tools on the left were pictures only, and a mountain doesn't say "Ground".

After: every tool has its name under its picture. The strip is 8 pixels wider.

**How:** the buttons hold their words instead of a hint that shows on hover, so a small window keeps the names too.

### Turn the view with an axis ball (#338)

Before: three buttons with nearly the same cube looked from above, the front and the side, and nothing said which way the view faced.

After: a ball with X, Y and Z turns with the view. Click an axis to look along it, also from the back and the left, or drag the ball to turn the view. Ctrl K finds each side by name.

**How:** `SceneView` tells the ball each new direction, and the ball moves its ends itself, so React draws nothing again while the view turns.

### A new person sees how to get around (#340)

Before: a new person had to guess that the right button flies.

After: the first time a world opens, a small card shows how to turn the view, fly, and click something to change it. It ticks each one off, then says that Ctrl K finds the rest and goes away for good. **Settings > Shortcuts** brings it back.

**How:** the card listens to the same mouse and keys as the 3D view.

### The world says that it is saved (#342)

Before: every change was saved at once, but nothing said so.

After: beside the world's name it says **Saved**, **Saving…** when that takes a moment, or **Not saved** with **Try again** when the change didn't reach the disk. Ctrl S says that everything is saved.

**How:** a change that the studio refuses, such as a spot past the edge of the world, is told apart from one that got lost, because sending it again would not help.

### See a world as clay, without light, or as a wireframe (#341)

Before: one button drew a wireframe, and only of some things: buildings, trees and the ground stayed as they were.

After: a list draws the whole world as **Finished**, **Clay**, **Colors only** or **Wireframe**. Clay shows shapes and light without color, colors only shows textures without light. Play, pictures and exports always use the finished look.

**How:** a few lines in the shader pieces that every built-in material shares, switched on by a name that a material defines. Nothing is loaded again to go back.

### What you ask for is never hidden behind a tree (#337)

Before: after "Add three streetlights" the view went to the first one only, and could end behind a tree with leaves filling the screen.

After: the view shows everything that was added, from the nearest side where no tree, house or hill is in the way. Clicking the words of the answer, or a row of several things, does the same.

**How:** the camera tries more sides and heights, counts how much of the picture is covered and not only the line to the thing, and knows a tree as a round crown instead of a box.

### Play's key hints fit a narrow window (#336)

Before: in a narrow window the row of keys at the bottom of Play could run past its edges, and "W A S D" broke over two lines.

After: every hint stays inside the window on a line of its own, in Play, the paused menu, Settings and the exported game.

**How:** the row is never wider than the window, and a key and its word don't break.

Fixes #339
Fixes #338
Fixes #340
Fixes #342
Fixes #341
Fixes #337
Fixes #336

## Testing evidence

| Check | Result |
|---|---|
| `ruff check backend` | All checks passed |
| Backend tests (`scripts/run_backend_tests.py`) | 691 passed, 4 skipped in 239.2 s |
| Studio build (`npm --prefix frontend run build`) | built in 11.89 s |
| Studio lint and unit tests | lint clean; 552 passed in 88 files |
| Local-only guard (`scripts/check_local_only.py`) | passed: 417 source files |
| Roadmap check (`scripts/check_roadmap.py`) | not run here: it needs `gh repo view`, which this machine can't use. CI runs it |
| Repository hygiene | passed |
| Demo smoke test (`scripts/smoke_test.py`) | passed |
| Browser end-to-end test (`scripts/e2e_test.py`) | not run here: no browser. CI runs it |

The accessibility test still finds every tool in reach at 200% zoom and with 200% text.

Unit tests cover where each axis lies. The browser test looks from above and measures that the green end is in the middle.

I clicked an axis in the real studio and the view and the ball turned together.

Unit tests cover what counts as turning and flying. A new browser test does all three as a person would.

A unit test covers the three states. In the real studio I cut the connection, changed the sky, saw **Not saved**, connected again and pressed **Try again**: it was saved.

Unit tests check that every material changes and changes back, and that three.js still has the places where the lines go. The browser test switches through the looks.

I looked at a village in all four in the real studio.

Unit tests cover a lamp beside a big tree, a row of trees in front, and three things with trees between them. I also worked it out for the village and its three streetlights from the picture job: one was hidden before, none is now.

The browser test plays the world in a window 390 pixels wide and measures every hint.

## Demo

- [x] `main` stays demoable after this PR: install, start and prompt-to-scene still work.

- Open any world.
- Open any world and look at the top right.
- Open the studio for the first time, or press **Show the first steps** in Settings.
- Open any world and look beside its name.
- Open a world and press the last button at the top right.
- `Create a small village in green hills on a clear day with 8 cottages, a forest of broadleaf trees, a lake, benches and a road.`, then `Add three streetlights.`
- Press **Play world** in a narrow window.

## Cost and privacy

- Cost: None
- New model or dependency: None
- Data leaving the PC: None

## QA

- [x] Look at the left edge. Every tool says its name. *Proves nobody has to guess.*
- [x] Click **X**. The view glides to that side and the red end comes to the middle. *Proves the axes.*
- [ ] Drag the ball. The world turns with it. *Proves dragging.*
- [ ] Select a house and click **Y**. It looks at the house from above. *Proves it goes around what is selected.*
- [ ] Drag, fly with the right button and W, and click a house. Each is ticked off and the card goes away. *Proves it teaches by doing.*
- [ ] Open another world. The card isn't there. *Proves it greets once.*
- [x] Press **Ctrl S**. It says that everything is saved. *Proves nobody needs a Save button.*
- [ ] Pick another sky. It still says **Saved**. *Proves changes are kept.*
- [x] Pick each look. Houses, trees, people, ground and water all change. *Proves it covers the world.*
- [ ] Pick **Clay**, then press **Play world**. It looks finished. *Proves Play isn't changed.*
- [ ] Make that village and ask for three streetlights. All three are in sight. *Proves the view shows what was added.*
- [ ] Click **3 streetlights** in the answer. They are selected and still in sight. *Proves the link does the same.*
- [ ] Make the window narrow and press **Play world**. Every key and its word can be read. *Proves the hints fit.*
- [ ] Press **Esc**. The same goes for the list in the menu. *Proves the menu fits.*

🤖 Generated with [Claude Code](https://claude.com/claude-code)

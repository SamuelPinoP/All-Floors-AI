# Help and limits

## Install

1. Download [All-Floors-AI-Setup.exe](https://github.com/SamuelPinoP/All-Floors-AI/releases/latest/download/All-Floors-AI-Setup.exe). This link always gives the newest version.
2. Open it. It installs for your Windows user, puts an icon on the desktop and in the Start menu, and opens the studio.

The installer isn't signed yet, so Windows may say it protected your PC. If you downloaded it from the page above, choose **More info**, then **Run anyway**.

You need Windows 11 and nothing else: Python and everything the studio needs are inside. The studio window uses Microsoft Edge WebView2, which Windows 11 normally has; if it's missing, install the [Evergreen Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) from Microsoft.

**Update:** it updates by itself. Each time the studio opens, it asks GitHub for the newest version. When there is one, the start screen says so and shows how far the download is, then the studio closes, updates and opens again. **Open the studio meanwhile** lets you work while it comes, and the top bar then says **Restart to update**. On a connection that costs money for each megabyte it only offers. **Settings > About** shows where it stands, looks again when you ask, and has the switch to turn this off. You can also open a newer setup file. Your worlds and the local AI stay.

**Remove:** open Windows **Settings > Apps > Installed apps**. It asks whether to keep your worlds.

### Objects from a picture

**Add > Make something new with AI** turns a picture of one thing into a 3D object with its own colours and surfaces. It runs on your PC, free and offline, and needs an NVIDIA card with 8 GB of memory. The first time, it downloads 12 GB. To start from words instead of a picture, it needs 12 GB more. A clear picture of one whole thing, seen a little from above, works best. While it works, the local AI rests: both need the whole graphics card.

### Local AI

The studio works without it: a built-in planner reads the prompt with fixed rules, and the studio says **Built without AI**. The local model (Qwen3-VL 8B, more than 6 GB) understands much more. It needs an NVIDIA card with 8 GB of memory. On a PC with such a card, the studio offers the download after your first world. You can pause it and carry on later. **Local AI** in the window's menu opens the offer again, and **Details > AI** shows its state.

### From the source code

With Python 3.11+ and Node.js 20+, from the repository folder in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File setup.ps1
powershell -ExecutionPolicy Bypass -File start.ps1
```

The studio opens at http://127.0.0.1:8000. [CONTRIBUTING.md](../CONTRIBUTING.md) has the rest.

## Prompts to try

- `Create an 800m cyberpunk city at night called Neon Vertigo with a dense skyline of 18 towers of different heights, a river through the district, magenta and cyan neon signs, wet streets, 12 vehicles, 36 streetlights, vending machines and a few planters. Use a neon palette with magenta and cyan accents.`
- `Generate a remote alpine research valley at dawn with steep snow-capped peaks, a clear river, a dense pine forest, one small research pavilion with antennas, wooden crates and no roads or vehicles. Use a cinematic palette with cool glacier accents.`
- `Generate a Mediterranean harbor town on a clear late afternoon on lush green coastal hills with 20 whitewashed residential buildings 12-24 m tall with balconies, a curved waterfront road, 90 palm trees, benches, planters, streetlights, a few vehicles and a turquoise bay. Use a natural palette with white walls and turquoise accents.`
- `Generate a dramatic alpine mountain range at dawn with steep snow-capped peaks, deep eroded valleys, a winding river and no buildings or roads.`
- `Generate a wide desert canyon at dusk with layered rock walls, a meandering river on the canyon floor, sparse dry vegetation and no buildings or roads.`
- `Generate a tropical island with a central freshwater lake, a river, sandy beaches, palm trees and no buildings or roads.`

Then type a change under **Change this world**, such as `Add a modern building 10 feet tall with white walls.` One sentence can ask for several things: `Create an ocean with a bridge that goes to a horror mansion.`

Everyday changes happen at once, and the local AI isn't asked:

- `Add three benches by the road.` `Add a small red car here.` `Put a car and two crates in front of the house.`
- `Add an old oak by the lake and a row of birches.` `Plant a row of ten poplars along the road.` `Add an orchard.` `Add three young willows here.`
- `Add a red car.` `Add a van by the house.` `Turn the car into an off-roader.` `Give the oak another shape.`
- `Make it bigger.` `Make the house twice as tall.` `Make the bench 3 m wide.` `Make all the cars blue.`
- `Move it 10 meters north.` `Move the bench a bit to the left.` `Move the car to the lake.` `Turn it around.`
- `Delete the bench.` `Remove all the trees.` `Undo that.`
- `Make it rain.` `Stop the snow.` `Set the time to midnight.` `Make it darker.`

"It" is what you selected, or what the last message was about. Left and right are yours, as you look at the world. When there are several benches and you say "the bench", it takes the selected one, the one you just talked about, or else the one nearest to the middle of your view, and says so. A sentence with anything else in it goes to the local AI, which takes longer.

Ask for a house and it stands there at once, with or without the local AI:

- `Bring another house with something interesting inside.`
- `Create a creepy, scary mansion so I can explore it.`
- `Add a small red wooden cabin.` or `Make a bigger house.`

**Conversation > See the designs** shows it beside three others that differ in shape, walls and roof. **Pick** puts another one in its place, and one **Ctrl Z** brings the first one back. **More like this** and **Others** make four more. Select a house to change it by hand: under **Building**, **Mood** makes it friendly or scary, and **In the front room** sets what waits there: a treasure chest, a glowing crystal, a telescope, a gramophone or an old book. Press **E** beside it in Play.

**A tree or a car** stands at once too, and **Conversation > See the designs** has three others: other kinds of tree, or an old, a young and an autumn one of the kind you named, and for a car a sedan, a small car, an off-roader, a sports car or a van. **Pick** puts another one in its place. By hand, select a tree and change its **Age** and **Shape**, or a car and change its **Kind**.

Walls work the same way, as long, high and thick as you like:

- `Add a stone wall 10 m long and 3 m high with a gate.`
- `Build a castle wall.`
- `Make the wall taller`, `Make the wall 60 cm thick` or `Put a door in the wall.`

**Add** begins with a line for what you want, such as `a small brick house` or `stone wall 5 m long`: the chat makes it, and shows other designs to pick from where it has some. Whatever you make or bring in, in any world, is kept under **Created**, the newest first, to use in all your worlds. The three dots on a card rename it or take it off that list; your worlds keep it. **Library** has what comes with the app. A search looks through both.

**Add > Walls** has nine to start from. Select a wall and its panel sets length, height and thickness, what it is made of, its top, and a door, window or gate in it, wherever you want it. Press **R** to pull one side in the world. **Draw it further** builds on from its end, corner by corner, over hills too. Doors and gates open in Play, and a castle's wall can be walked on.

Water works that way too, and digs its own bed:

- `Add a river 20 m wide and 3 m deep.`
- `Add a small stream`, `Add a lake`, `Dig a pond` or `Add a waterfall.` (a waterfall needs a steep hillside near where you look)
- `Make the river wider`, `Make the lake 2 m deeper`, `Make the river clearer` or `Remove the pond.`

To draw it yourself, open **Water**, pick a river, a waterfall or a lake, and click where it goes. A river finds its way down by itself: it gets banks, and is shallow at the edge and as deep in the middle as you set it. You can wade in up to your waist, which slows you down, and from there on you swim. Take the water away and the ground is as it was.

In **Play** you swim in every sea, lake and river that is deeper than your waist, faster with **Shift**. **C** dives, and under water you go where you look. **Space** swims up, and at the surface it jumps, for example onto a raft. A bar shows your air while you are under water. When it's used up you come up by yourself, and nothing else happens. A low bank lets you out by walking on, and rivers and waterfalls take you along.

- `Make swimming faster`, `Swim twice as fast` or `Set the swimming speed to 150%.`
- `Let people dive 10 m deep`, `Let people dive to the bottom` or `No diving.`
- `Let me hold my breath for 2 minutes.`

The same three are sliders under **Water > Swimming**.

Click the **grass** to change it: a ready look such as Dry, Autumn or Red, or a color of your own, how high, thick and dry it is, and its flowers. **Everywhere** changes all of it, far hills too. **Brush** paints a part, and **Eraser** rubs that out again. The chat does it as well:

- `Make the grass red`, `Make the grass taller with more flowers`, `Mow the grass` or `Dead grass everywhere.`
- `Dry yellow grass by the river` or `Make the grass blue around the lake.`
- `Remove the grass` or `Put the grass back.`

People do what you tell them, with or without the local AI:

- `Add a guard named Tom by the door who walks to the plaza and back.`
- `Add two children playing by the lake.`
- `Tom, sit on the bench.` and then `Give him a red coat.`
- `Make everyone wave.`

Describe somebody and you get four designs side by side, with other bodies, clothes, hair and faces, from realistic to more drawn. Drag one to turn it, or press **Face** to look closely. **Pick** puts it in the world, and one **Ctrl Z** takes it out again.

- **More like this** makes four that differ from it in one thing each: clothes, hair, face or colors. **Others** makes four new ones.
- The question under them, such as "More realistic" or "More drawn", shapes the next four.
- Right after designs were shown you can answer in the chat too: `the second one`, `others`, `more like the lean one`, `more realistic`, `older ones`.
- Designs you don't pick stay with your message: **Conversation > See the designs** opens them again.

Then change whoever you picked until they are right:

- `Make an old fisherman with a grey beard, a yellow raincoat and a big nose by the house.`
- `Create a tall teenager with curly black hair, freckles, round glasses and a green T-shirt.`
- `Make him older.` `Give him a scar on his cheek.` `His coat green.` for whoever is selected.
- `Make a different one` shows four others from the same words, to take their place.

You can name age, height, build, skin, every part of the face, hair and beard, clothes, shoes, hats, glasses, make-up, freckles, wrinkles and scars, and about 80 kinds of work. The reply says what can't be made yet, such as armour, a cloak or a sword, and robots and animals.

To shape somebody by hand, select them. **Body**, **Face**, **Hair**, **Clothes** and **Skin** have a slider or a list for everything above, and **Life** is what they do and who they are. The world shows each change while you make it, and **Ctrl Z** takes it back. Nothing you set by hand changes when you ask for something else in words.

A place is a thing in the world (the house, the bench, the big tree, Residence 03), the plaza, the lake, the river, the road, or `here` for what you selected. Walking starts when you press Play. To draw a route yourself, select somebody and pick **Doing > Walking a route**.

### From a photo or a sketch

On the home screen, press the picture button beside the prompt, or drop or paste a picture there. The studio says what it sees and writes a request that you can change before you press **Generate**. Words you typed yourself stay in front.

With the local AI, the model looks at the picture. It loads again with its picture part first, which takes as long as loading the model, and the picture part needs about 1.2 GB of the PC's own memory. Without the local AI, the studio reads only the colours: land or mountains, snow, water, trees, time of day and two accent colours. That can't tell a house from a rock, and it can't read a line drawing. The picture stays on this PC and isn't kept.

## Moving around a world

It works like Unreal, Unity and other game engines.

| Mouse | What it does |
|---|---|
| Drag with the left button | Turn around what you look at |
| Drag with the middle button | Move sideways, up and down |
| Wheel | Come closer to what is under the pointer, or go away |
| Hold the right button | Look around from where you are |
| Click with **Ctrl** | Select one more thing, or let go of one |
| Click with **Alt** | Select one thing of a named group; a click without it selects the group |
| Drag with **Shift** | Select everything in the frame you draw; with **Ctrl** too, add to what is selected |
| Right-click | See what you can do with a thing, or with the ground there |
| Hold the right button with **W A S D** | Fly. **Q** goes down, **E** up, **Shift** goes faster, and the wheel changes the speed |

When a world opens, a bar says what it still waits for, such as textures and shapes. The world shows once all of it is there. The first time after an update takes longest, because the graphics card prepares every surface anew.

The first time a world opens, a small card shows how to get around. **Settings > Shortcuts** brings it back.

The ball at the top right turns with the view. Drag it to turn the view, or click an axis to look along it: at what is selected, or at the whole world. The first button under it frames the world. The last one draws the world as clay, as colors without light, or as a wireframe while you build; Play and exports always use the finished look.

**Views**, the eye under the ball, keeps places to look from: type a name, press **Keep this view**, and click the name later to fly back. A name that is taken already gets the view you see now. Views are saved with the world, and Ctrl+K finds them too. The clearing comes with six.

## Build a big world from floors

A **master** is a world with other worlds under it. Each of those is a **floor**: a map with a place of its own on the master's land. You work on one floor at a time, as on any world, and bring it into the master when you like it.

1. Make the land of the master, for example `Green hills with a river, 2 km across`.
2. Open **Maps**, the first tool on the left, and pick **New floor**. Start it from words, from the master's own land at that place, or from a world you made before. Drag the square on the map to its place.
3. Work on the floor. The bar over the picture says which floor of which master you are on, and leads back.
4. Pick **Bring in**, or type `Bring floor 1 into the master`. The land, rivers and roads of the two are joined, and the floor keeps its own ground, rocks and plants.

When you change the floor later, **Maps** says so, and **Update master** brings the new work in. What you changed on it in the master stays: if both changed the same thing, the master keeps its version, and **Use the floor's version** in the floor's menu does the opposite. Something you deleted on the floor goes from the master too. Every one of these steps can be undone. **Take out of the master** brings back the land that was there.

**Put worlds together** on the home screen does it the other way round: pick two saved worlds or more, drag them where they belong, and say what lies between them. The studio makes that land, up to 2 km wide, and joins the worlds in it. A harbor whose sea has no other sea to meet becomes a town on a lake.

You can also type `Bring all the floors in`, `Update Mill Village in the master` or `Take floor 2 out of the master`, on the master or on a floor. Floors can touch, but not lie on each other, and a floor has no floors of its own.

## Keep and share a world

**Export > World file** saves the whole world in one `.allfloors` file, with its undo steps and chat, and with all its floors when it is a master. **Open a world file** on the home screen opens it again, here or on another PC; you can also drop the file there. It always becomes a world of its own and never replaces one. The [format](WORLD_FORMAT.md) is open.

## Talk to people

In Play, walk up to somebody and press **E**. They stop, turn to you and answer what you type: who they are, what there is to see, where something is, who else lives here. They know the world as it is now, and they remember what you told them the next time, also after a restart. **Forget what I said** clears it.

Ask them to go somewhere, sit down, wave or wait, and they do it. That is a change to the world like any other, so **Ctrl Z** takes it back after Play.

They speak out loud, each with a voice of their own from the ones that Windows has. The loudspeaker in the window turns that off, and **Character** lets you choose a voice and hear it first. Only voices that work on this PC are used, never the ones that send your words to a server.

With the local AI they answer in their own words. Without it, simple rules answer from the same facts, and the window says which of the two it was. To write a character yourself, select a person and fill in **Character**: who they are, what they want and how they talk.

## Change a model

Every model can be changed right here: what the studio made, what you brought and what the AI made. Select a thing and press **Edit**, or right-click it and choose **Edit the model**. Click a part in the picture or in the list, then:

- **Move**, **Turn** and **Resize** it with the handles (**W**, **E**, **R**), or type its position, size and turn. A car door turns at its hinge.
- **Look** gives it another color, roughness, metal, glow, or makes it see-through. With **On every part with this surface**, everything of the same material changes.
- **Sculpt** (**T**) shapes it with a brush: grab, pull, push, smooth or flatten. **Shape** makes the whole part thicker, narrower at one end, twisted, bent or smoother.
- **Cut out** (**C**) marks an area with a brush and makes it a part of its own, so a stripe, a panel or a roof can have its own color. The mark stops at edges and where another surface begins: **Stops at edges of** says how sharp an edge has to be, and **Stop at another surface** can be turned off.
- **Turning point** (**O**) chooses where a part turns and grows from, like the hinge of a lid: click on the part, pull the handles, or choose one of its sides. The part stays where it is, and the point is saved with it. In the chat, "hinge the hood at its front edge" does the same.
- **Duplicate**, **Mirror** and **Delete** it, **Take apart** a part whose pieces don't touch, or **Add a shape**: a box, ball, cylinder, cone, ring or plate.
- **Ctrl Z** and **Ctrl Y** go back and forth, and the eye hides a part while you work behind it.

Or say it. With a car selected, type `Make the roof of this car red`, `Make the doors black`, `Open the bonnet`, `Make the wheels bigger` or `Take off the front left door`. The words are the names of its parts in the list. When there is no such part, the answer says which ones there are.

**Save** puts the changed model where the old one stands, with its name and what it does in Play. **Save as a new model** keeps it in **Add > Created**, to place as often as you like in any world. A changed house, car or tree is a model of your own from then on: the panel no longer offers floors, windows or paint for it. A changed tree still moves in the wind. **Ctrl Z** in the world brings the old one back. People move with a skeleton, so they have an editor of their own.

## Make things do something

Things can open, move, fall, light up, speak, be picked up or end the game when somebody plays the world.

- Drag the edge of a side panel to make it wider. A double click brings the usual width back.
- **Add** starts with pieces for games: a door, a lift, a moving platform, a coin, a button, a finish flag, a sign, a lamp, a stone block, a loose crate, a barrel, a ball and a stone golem to fight. They work as soon as they are in the world.
- Point at a thing in **Add** and press the magnifier to see it by itself: turn it around, go closer, compare its levels of detail and its collision shape, and save it for a game engine. For something in the world, right-click it and choose **Look at the model**.
- Select anything else and open **In Play** in its panel. **What it does** makes a crate a lift or a bench speak. Below it are the numbers, such as how far and how fast.
- **Falls and can be pushed** gives a thing weight. It falls, rolls, stacks, swims when it's lighter than water, and gives way when you lean on it or run into it, unless it's too heavy: a person can push about 140 kg.
- **Add a rule** says it yourself: when the player comes near, touches it, presses **E**, has picked up everything or hears a signal, then open, light, hide, say or finish something, now or a few seconds later. A rule can be about another object, so a button can open a door across the street.
- **Add a sound** gives anything a sound of its own: a crackling fire, a fountain, a stream, a machine, wind, leaves or crickets, as loud and as far as you like. It gets louder as the player comes near. **Listen** plays it. A rule can start and stop it, or play a bell, a splash or something else once. Doors creak and shut, and lifts hum, by themselves.
- Or type it: `Add five coins`, `Make the crate spin`, `Make the bench say "Sit down, stranger"`, `Make the crate a button that opens the door`, `Make the barrel sound like a fire`, `Add a stack of 50 crates`, `Let me push the bench`.

### Enemies and spells

Say what a spell should do, and several designs of it come up side by side, each cast at a stone golem again and again. Pick one, and it's on its key the next time you press Play:

- `Create an ice spell that with Q lands 20 ice shards on the target enemy`
- `Add a frost spell on R that rains 40 icicles on the enemy every 8 seconds`
- `Create a fire spell that throws 5 fireballs with R`
- `A lightning spell on F that strikes the enemy three times`
- `Create a stone spell that throws 6 rocks with T`, then `Make the rocks black` or `Make it one huge boulder`
- `A field of dark glass on C that covers 200 meters in a straight line, enemies inside can't see but allies can`
- `A ring of fire around the enemy on R, 20 meters across`, `Create a spell with a wall of ice in front of me`, `A dome of mist that hides us`, `Create a spell that breathes fire`, `Create a spell that leaves a path of fire where I walk`, then `Make it a dome`, `Make it of ice` or `Make it twice as high`
- `A spell on G that sends a ghost ship 20 feet tall at the enemy`, then `Make the ghost ship 40 feet tall`, `Make the ghost ship red` or `Make the ship faster`
- `Make the ice spell stronger`, `Put the ice spell on F`, `Make it 30 shards`, `Copy the ice spell`, `Remove the ice spell`
- `Create an ice and fire spell with Q`, `An ice spell on Q, then 5 fireballs fall from the sky`, `Make the ice spell also raise a field of dark glass`, `Take the fire out of the ice spell`
- `Create a fire spell that heals me 30 when it hits`, `Make it push enemies away`, `Create a lightning spell that stuns the enemy for 4 seconds`, `An ice spell that pulls the enemy closer`, `A fire spell that puts enemies to sleep for 8 seconds`, `Remove the healing from the fire spell`
- `Create a spell on F that summons a wolf`, `A spell that calls two ice wolves with curved horns to my side for 30 seconds`, `A spell that summons three skeleton archers`, then `Make the wolf bigger`, `Give the helper 300 health`, `Turn the wolf into a bear`, `Call three of them`
- `Create a spell that teleports me where I look`, `A lightning spell that hits the enemy and takes me to it`, then `Make it jump 25 meters`
- `A giant anvil falls on the enemy`, `Create a spell on R that throws three barrels at the enemy`, `A spell where a ghostly car drives through the enemy`, `A spell where a stone tree rises under the enemy`, `My dragon flies at the golem`, then `Make it 6 meters tall`, `Make it of ice` or `Use a bell instead`
- `Create a fire spell that bursts out of the ground`, `An ice spell from all around the enemy`, `Make it go in a spiral`, `Make them fly in a high arc`, `Let them come one after the other`
- `Make it green`, `Make it slower and heavier`, `Give it a longer trail`, `Make the fire spell quieter`, `Set the brightness of the ice spell to 150%`

You choose the key, how many shards, balls, bolts or rocks (60 at most), whether they fly from your hands or fall from the sky, whether they go for the enemy or for the spot you look at, what each one takes, how far they reach and how often you can cast. What you don't say gets a sensible value, and the answer says what the spell does. These sentences are read exactly, with or without the local AI. Ice slows an enemy down, and enough of it freezes it over. Fire keeps burning on it, and melts ice. Lightning stops it for a moment, even in the middle of a blow. Rocks tear out of the ground around you, hang there for a moment and break where they hit, and the pieces lie there for a while. Whoever they hit staggers back, and a blow that it had begun is over.

The designs differ in how many there are, how large they are and how they get to the enemy, never only in color: a fan from your hands, a rain from the sky, one huge spear, teeth out of the ground, a ring that closes in, a spiral, a stream, wide curves, a high arc or a row. What you said stays the same in all of them: the key, the number, the size, how hard it hits and whom. **More like this** makes more of one, **Others** brings new ones, and **Calmer**, **Wilder** and **Heavier** make four more of that kind. You can also type it: `the second one`, `others`, `make them green`, `heavier`. The one you pick opens in the **Spells** panel, and one Undo takes it out again. The designs are put together by rules, with or without the local AI.

A spell can call somebody to your side for a while: any of the animals and monsters, a stone golem or a wraith, up to four at once. They come up where the spell lands, go for enemies within 24 meters of you, follow you when there is nobody to fight, and are gone when their time is over or an enemy beats them. One with a bow shoots, a dragon breathes fire, and the others run up and strike. The four designs differ in how they come (between rocks, in a ball of fire, where a bolt strikes, in a ring of ice) and in who comes: the one you asked for, a pack of small ones, a giant. Say only "a helper" and each design has another kind. Casting the spell again sends the old ones away.

A spell can also take you to the spot you look at, as far as it says, or to the enemy you aim at. A wall stops you in front of it.

A spell can send any model: one under **Add**, one of your own or one you made, or something that stands in the world. Name it, and it's thrown, falls from the sky, breaks out of the ground or drives and runs straight ahead, over whoever is in its way. Say `ghostly`, `of ice`, `burning` or `of stone` and it's made of that: ice slows, fire burns on, and what is heavy makes whoever it hits stagger back. It can be up to 40 meters long, and up to twelve can come at once. The spell keeps a copy of how the model looks, so it still works when the thing itself is gone from the world. When there is no such model, the answer says so, names the nearest one, and how to get yours: from a picture, or brought from your PC. Eight things for this are new under **Add**, **Made of iron**: an anvil, a war hammer, a battle axe, a sword, a spear, an anchor, a bell and a cannonball.

What a spell can't do yet is named in the answer, with the nearest thing that works. Ask for ice shards that make you invincible, and you get the shards and a word about the rest.

One press can send out up to four things, at once or one after the other: ice shards, and a field of dark glass two seconds later. Each of them can take health, burn, slow, freeze, stop, blind, push, pull, put to sleep, heal, shield, call a helper or take you there, and you say whom: enemies, you or everyone. Each can be seen on whoever it touches: health winds up around them as light, a shield stands around them as a shell and flashes when it holds a blow back, a push is a gust, and a pull is threads of light. An enemy that sleeps hangs its head under slow lights until a blow wakes it. A field does it to whoever stands inside, again every second. A shield holds back the next harm for some seconds, and shows as a bright line over your health.

**Spells**, the wand on the left, lists what the player can cast. Pick one to change its key, kind, name, number, strength, reach and wait by hand, or add another. **Comes** and **Moves** say where its shards, balls, bolts or rocks come from and how they get there, and **Glass** how a line or a wall of dark glass stands: one straight wall, single shards, higher towards the end, or a hall with a high middle. **Comes: Fills a space** turns ice, fire and lightning into a field. For a spell that sends a model, **Choose another model** shows pictures of all of them, and **Longest side**, **Comes**, **Made of** and **Color** change it; an animal or a monster has all its looks there as well. Keys that already do something are struck through. **What it sends out** adds a second, third and fourth thing to the same press, and everything under it changes the one you chose there. **What it does, and to whom** takes the effects over from its kind, one by one. **Calls a helper** opens who comes: how many, how large, how they fight, and every part of their looks, as for a creature in the world.

**Look and sound** in the same panel holds what a spell looks and sounds like: its color, how bright and large it is, how fast it flies, its trail, the light it throws on what is around it, how loud it is and how high it sounds. 100% is how it comes, and none of it changes how hard it hits. Its ice on the ground, the frost and embers on an enemy and its smallest sparks take the color too. Light can't be black, and a spell shines in one color at a time. Rocks don't shine: they are painted in their color, which can be black. **Back to how it comes** undoes all of it.

While a spell is chosen, a small practice ground at the top of the panel casts it at a stone golem again and again, so every change shows at once, also in what flies already. The golem can't be beaten, and nothing of it is part of your world. Two buttons hold it still and turn its sound on.

**Copy** makes the same spell once more on a free key. **Keep for other worlds** puts it under **Your spells**, at the end of the panel in every world. The spells there are on this PC only.

A field throws nothing. It fills a space for a while: a line ahead of you, a wall across, a ring, a dome, a cone, or a path that grows wherever you walk. A wall, a ring and a dome stand around you or where you aim. It can be of five things:

- **Dark glass:** less light gets in, and an enemy inside can't see you until it leaves or bumps into you. You and the people of the world see well.
- **Mist:** hides you in the same way, in white or in a color you choose.
- **Ice:** crystals take health every second and slow whoever stands between them until they freeze. Enemies that walk don't get through a wall, a ring or a dome of it, and rocks that are thrown break on it.
- **Fire:** burns whoever is in it, and for a while after they get out.
- **Lightning:** bolts strike the enemies in it, one after the other.

While it's chosen in Spells, it stands in the world, so you can judge its size. Pull its three golden knobs to make it longer, wider and higher, or smaller. **Shape** makes it another one, and **Stands** says where. For dark glass and mist, two pictures show what an enemy and what an ally sees inside, and **Darkness intensity** or **How thick it is** changes them while you move it. No field is of stone yet, and darkness can't be thrown at anybody.

People can fight at your side. Say `Make Mara my ally`, `Let Mara guard the gate` or `Stop Mara from fighting`, or choose a person and open **Life**: **At your side** lets them follow you or guard their place, with their own health and strength. They go for enemies near you or near their place, and an enemy goes for whoever is nearest. Your spells never hurt them, and `heals my allies 30` or `shields my allies` helps them. Somebody whose health is gone sits down, and gets up again after a while. They have no weapons yet: they strike with a bare hand.

A spell needs somebody to aim at. When a world has no enemy, a new spell brings a **stone golem**, a little ahead of where Play begins. `Add two golems` brings more, and so does **Add > For games**; for one of your own, see below. A golem walks up to you when it sees you and strikes the ground, so step back in time. Its health, blow, pace and eyes are in its **In Play** panel. In Play the ring marks who you aim at: the enemy nearest to the middle of the view, or the next one with **Tab**. When your health is gone you're back at the start.

Ask for a new enemy and four designs of it come up side by side, each moving and attacking again and again: `Add an enemy`, `Create a fast enemy that throws fire`, `Create a blind monster that hears me`. They differ in body, in how they get about, in what they do to you and in how they look, and what you said is the same in all of them. Pick one and click where it should stand. **More like this** and **Others** make more, and so do the answers **Close by**, **From afar**, **Small and quick** and **Large and heavy**. You can type too: `the second one`, `make them fly`, `make them red`. Their health, strength and everything else can be changed afterwards, as below. The designs are put together by rules, with or without the local AI. Say `three golems`, or where one should stand, and it comes at once.

**Animals and monsters.** Name one, and say what it looks like and how it fights:

- `Add a knight made of rusted iron who is slow but hits hard`
- `Three wolves that circle me`, `Five bats`
- `Make a red dragon that flies and breathes fire`
- `Add a skeleton archer that keeps its distance`
- `An ice scorpion that is weak to fire`

There are fifty bodies: wolves, big cats, bears, dragons, griffins, spiders, scorpions, snakes, slimes, goblins, orcs, trolls, knights, skeletons, robots, living trees and more. All of them are in **In Play** under **Creature** > **Kind**, and a few wait under **Add > Creatures**. Any of them can be made of ice, stone, metal or wood, get horns, wings, spikes, stripes, armor or another weapon, and be longer, heavier or smaller in each of its parts. Several of a kind come as a group: they stand apart, and keep apart while they chase you.

Change one the same way, whenever you like: `Give the wolves curved horns`, `Make the ogre's axe bigger`, `Turn the wolf into a bear`, `Make them twice as big and faster`. Or choose it and use the lists and sliders under **Creature** and **Look**; each change shows at once.

Ask for something that has no body yet, such as a kraken, and the answer says so, names the two closest, and says how to bring a model of your own instead. They don't look as good as the ones in a large studio's game yet.

**Trees, grass and flowers** go into **Game-ready models** too. Each tree has three levels of detail, a picture of itself for far away and a trunk to bump into. Grass comes in three sorts and flowers in their colours, as bunches to scatter with your program's foliage tools. The `Wind` folder in the ZIP says how to make them move in Unreal, Unity and Godot, with the weights that the models carry.

**Unreal project** in the export window is a whole project for Unreal Engine 5.4 or newer. Unpack it and open the `.uproject` file: the first time, it brings in the models, puts everything in its place, adds Unreal's own sun, sky, clouds, mist and grass, and saves the level. It does that once, so what you change there stays. People, animals, monsters, wind, waves and sounds don't come along yet, and the land is a mesh, not a landscape to sculpt. This one is new and nobody has opened it in Unreal yet: `World/what-happened.txt` in the project says what worked and what didn't.

An animal or a monster leaves the studio ready for a game: a GLB with its skeleton, its skin as pictures and a clip for every movement, which are Stand, Walk, Run, Wait, Roar, each of its attacks, Hit, Sleep and Fall, and Hover, Fly and the attacks in the air for one with wings. Its hair goes along as eight layers around the body, which every program can show. Right-click one, choose **Look at the model** and pick a **Movement** to see it as the file has it. It faces the same way in every clip and stays in its place, so your game moves it; the file says how fast each walk goes. Take it with **Save for a game**, with the world as GLB or a Godot project, or with **Game-ready models**. In a world with more than six creatures the world's own file gives each one only Stand and Walk and smaller pictures, so that it stays small enough to open.

Anything in a world can be an enemy, apart from trees, buildings, walls and bridges. Say what it should do:

- `Make the chest an enemy that flies and throws stones`
- `Make the vending machine a blind enemy that hears me from 20 meters`
- `Make Mara attack me`, `Add a floating monster that casts three ice shards in a high arc`
- `Make the golem also throw stones`, `The golem is weak to fire`, `Make the chest faster`
- `Stop the chest from attacking me`

A **wraith** (`Add a wraith`, or **Add > For games**) fights from afar. It floats, keeps about 9 metres away, circles you and throws cold fire where you were. Ice hardly touches it. When its health is gone, the iron ring behind its head falls down and its cloak sinks to the ground. `Add a wraith that casts ice and keeps 15 meters away` makes another one.

Or choose something, open **In Play** and pick **Is an enemy**. There you set how it gets about (it walks, crawls, floats or flies), what it does to you (strike, run at you, throw stones, shoot arrows, cast fire, ice or lightning), from how far away it sees and hears you, how far away it stays, its health, speed and strength, and which spells hurt it twice as much or hardly at all. Something without legs hops. A run, a stone and a spell go to where you were, so step aside. A blind enemy only finds you by your steps: stand still and it loses you. Somebody who can only fight from afar backs away when you come close.

**Meet it in Play** begins the world right in front of it, so you don't have to look for it. **Try it here** in the same place lets it fight right in the panel, against somebody you don't see, without starting the world. What you change shows at once. Two buttons hold it still and turn its sound on. There too you choose what it sounds like, how deep its voice is, and, for a golem and a wraith, what it glows in under **Look** > **Glows**. The chat does it as well: `Give the golem a deeper voice`, `Make the golem glow blue`, `Make the chest silent`. **Edit** at the top changes its model. A golem or a wraith whose model you changed has no joints any more, so it moves as one piece.

Enemies strike, throw and cast with the body they have. They hold no weapons, and they don't work together yet.

Rules are choices, not program code, so a world from somebody else can't do anything to your PC. A rule that can't work is switched off and says why; the rest of the world goes on.

## Hear a world

Ask the chat for "an office building", "a skyscraper with 30 floors" or "an apartment building with a lift", and it shows four designs to pick from, as it does for houses.

The air has small life in it: on a dry day leaves come loose in a gust, butterflies go from flower to flower, birds cross the sky and rest in the trees, and seeds and dust float in the light of a low sun. Come close and they fly up. Rain, snow and the night send them home.

Buildings have doors that open. Walk into one, or press **E** in front of it, and it opens into a furnished room: a home, a shop, a lobby or a workshop. It closes when you are gone. Glass doors slide open by themselves. No door goes through anybody: it opens to the side where nobody stands, and waits to close until its way is free. In a house or villa with more than one floor, stairs go up to a landing with bedrooms, a bath and more. Just walk up: you don't need to jump. A villa with a lower roof has a door upstairs onto it, as a terrace.

Blocks of flats have stairs too, with a flat or two on every floor and a door onto the roof at the top. A block with more than six floors over the street has a lift at the end of its hallway. Offices and towers have one in the lobby: walk in, press **E**, and it takes you to a floor with desks, then to the roof, then back to the street. Their other floors stay closed, and so do those above the sixth in a block of flats. A building without a door stays closed.

A new world is quiet: you hear your steps, your landings, and what doors, coins and spells do. The rest comes when you ask for it: `Add wind`, `Add birds`, `Add the sound of rain`, `Add nature sounds` or `Add music`. **Sound > What you hear of nature** has a switch for each. A prompt such as `A beach with the sound of waves` brings it from the start. Worlds you made before keep the sounds they have.

Wind, leaves, water, rain, birds by day, crickets at night and your own steps are each heard where they belong: a river is louder beside it and comes from its side. Thunder follows lightning, coins and endings chime, and what falls lands the way wood, metal, stone or a ball does. Every ground has its own steps, and wading, swimming, diving and falling into water sound like water. **Volume in Play** in Settings goes from 0, which is off, to 100. Games have the same sounds and their own volume.

**Sound** in the tools says how loud everything is in this world, in Play and in the games you make from it:

- **How loud** has a slider each for **Steps**, **Nature**, **Things** (doors, coins, crates, fires), **Fights** where there are any, and **Music**. Let go, and you hear what it's like now. All the way to the left is silence.
- **One sound > Running** has three sets under **Which shoes**: **Running shoes**, **Boots** and **Bare feet**. `Use the boots for running` does the same in the chat.
- **One sound > Wind** has three under **Which wind**: **Soft breeze**, **Open land** and **Gusts around a house**. Say `Use the gusty wind sound` for the last one.
- **One sound > Wading, swimming and splashes** has three sets under **Which water**: **Clear**, **Soft** and **Deep**. `Use the soft water sounds` does the same in the chat.
- **Music** gives the world one of five pieces: a calm morning, an old forest, a journey, a city at night or snow. A world has none until you choose one.
- **One sound** changes a single one, such as steps on grass or doors: its volume, and its pitch, lower for deeper.
- **Use a recording** puts a WAV, MP3, OGG, FLAC or M4A file from your PC in place of that sound, and **Bring in music** does so for the music. Drag the two edges on the picture of the sound to choose which part is heard, set how it fades in and out, and listen before you save. Bring in several for one sound, and they take turns. The file stays on your PC, and world files and games take it along, so use only what you may.
- **Save as a file** gives you any sound or piece as a WAV file, with everything you changed, to work on it in another program and bring it back.
- **Take it further** suggests programs that can do more with a sound or the music, and says which one it recommends, which ones are popular, and why. It puts the files into a folder on your PC and opens it. When Audacity, REAPER or iZotope RX is installed, **Open in** starts it with the files. Export the better sound into that folder under the same name, and come back: **Before** and **After** play both equally loud, and **Keep as a new version** adds it to the list. **Use** chooses which version is heard, and the first one always stays. You can come back days later. The chat opens the way there too: "improve the footsteps", "open the door sound in Audacity" or "use the first version of the bell".
- **Take it further**, for a model, is under **Details** when you select something. It puts the model as GLB into a folder on your PC. When Blender is installed, **Open in Blender** brings the model up there by itself, and every save with Ctrl S writes it for the studio too, with lighter copies and a shape to bump into that follow what you changed. Any other program can import the file and export it as GLB under the same name. Come back, and both stand side by side and turn together. The studio says what got lost on the way, such as bumps or the names of parts, and puts back what it can: a model that comes back in centimeters gets its size again. **Keep as a new version** puts it in the same place, with its name and what it does in Play. The first model stays in the list, and **Use** brings it back. With several copies you choose whether all of them change.
- **Take it further**, for a surface, is under **Details > Surface** and in the **Ground** panel once you picked one. Its color, bumps, roughness and shade go out as pictures with the names that game engines look for, 1024 pixels wide for the studio's own ones, plus one lit picture that shows how it should look. Paint over any of them, in Krita for example, which **Open in Krita** starts when it is installed. Then save them under the same names, and come back. The studio shows the changed surface on a ball and a wall beside the first. It says when a picture has a seam, and turns the bumps round when your program saved them the way Unreal wants them. **Use it** puts it on this thing, or on everything with the same surface. From then on it is in the list as **Yours**, for other things in the same world.
- **Back to how it came** brings the studio's own sound back.
- Or say it: `Make the steps quieter`, `The birds are too loud`, `Mute the wind`, `Set the music to 30%`, `Add music`, `Play mysterious music`, `Stop the music`. **Undo** takes any of it back.

The two volumes in Settings are yours alone: they turn all sounds, or the music, down on this PC and don't change the world.

## Make a game

**Export > Make a game** turns a world into a game of its own: a title screen, one thing to find with an arrow that shows the way, or everything there is to pick up, a menu, settings, sound, saves and an ending. Unzip the download and double-click `index.html`. It plays in Edge, Chrome, Firefox or Safari with a mouse and keyboard, a gamepad or a touch screen, and needs no studio and no internet.

In the installed studio, **Play it** also offers **As a Windows app**: the download then holds a program with the title of your game, which opens in a window of its own and fills the screen with **F11**. The program isn't signed, so Windows may ask your friend the first time whether to run it.

To share it, send the ZIP to a friend, or upload it as it is to a site that hosts browser games. On itch.io, choose **HTML** as the kind of project for a game in the browser. The game holds the world, its picture and the words you typed for it, never your prompts or chat.

## Keyboard

Everything works without a mouse. **Tab** and **Shift Tab** move between controls, and a gold ring shows where you are.

| Key | What it does |
|---|---|
| **Ctrl K** | Find any action, sky, thing or world by typing its name |
| **/** | Go to the prompt |
| **Ctrl S** | Check that everything is saved. Every change is saved by itself, and the top bar says so |
| **Ctrl Z**, **Ctrl Y** | Undo, redo |
| **Up**, **Down** in Objects | Move through the list; **Enter** selects, **Left** and **Right** close and open a row, **F2** renames |
| **H** | Hide what is selected while you work. **Show all** is at the bottom of Objects; Play and exports still have it |
| **W**, **E**, **R** | Move, turn or resize what is selected, with handles; its panel takes exact numbers, typed or pulled sideways by the letter beside them (**Shift** is slower, **Ctrl** faster) |
| **F**, **F2**, **Ctrl D**, **Delete** | Look at it, name it, copy it beside itself, delete it |
| **Ctrl C**, **Ctrl V** | Copy it, and paste where the pointer is, also in another world |
| **Menu** key, **Shift F10** | Open the right-click menu |
| **Arrow keys** in the world | Turn the view; with **Shift**, move it |
| **+**, **-** in the world | Come closer, go away |
| **M** | See the whole world from outside, with the names of its places. A click goes there, **M** or **Esc** goes back. In Play it opens the map |
| **Enter** in the world | Select what is in the middle, or use the brush there |
| **W A S D**, **Left**, **Right** in Play | Walk, and turn without a mouse |
| **Esc** | Open the menu in Play, where the mouse speed is too, close a menu, clear the selection |
| Your spells' keys, **Tab** in Play | Cast, and aim at the next enemy |
| **Mouse**, **Space**, **Shift**, **E**, **V** in Play | Look around, jump, run, talk or look closer, see through your eyes |
| **C** and **Space** in deep water | Dive, and swim up again |
| **?** | Show every shortcut |
| **Ctrl ,** | Open Settings: field of view, mouse speed for building and for Play, sound and snapping steps |

If Windows is set to show fewer animations, a new world shows at once and panels don't slide.

## If something goes wrong

- **It says Built without AI.** The local model isn't installed or didn't start. **Details > AI** shows which; the log is `.runtime/logs/llama-server.log`.
- **Out of graphics memory.** Unload the model in **Details > AI**, and close other programs that use the graphics card.
- **The view is empty or looks wrong.** Open **Details > Steps** and press **Rebuild**.
- **A world is slow.** Look at the slow spot, open **Details**, then **Speed**, and press **Find what's slow**. It says how long each part of the picture takes, lists the heaviest things, and what to do about each. Press a thing in the list to select it. The same place names the graphics card that **draws the world**. A laptop often has two; if the slower one draws, it says how to change that in Windows.
- **Port 8000 is busy** (source code only). Start on another one: `powershell -ExecutionPolicy Bypass -File start.ps1 -Port 8001`.
- **The model files are missing** (source code only). Run `powershell -ExecutionPolicy Bypass -File setup.ps1 -Model`.
- **Your changes to the studio don't show** (source code only). Run `setup.ps1` again.

Anything else: [open an issue](https://github.com/SamuelPinoP/All-Floors-AI/issues/new/choose).

## What stays on your PC

Everything you make. The studio's server and the model listen on `127.0.0.1` only, and no prompt, project or picture is sent anywhere. The internet is used for two things: downloading the local model or an update when you ask for it, and a check of GitHub's public releases when the studio opens, which sends nothing about you or your projects.

## What it can't do yet

- The studio makes objects from a fixed catalogue. An unusual request gets the nearest type. For anything else, open **Add**, then **Bring in your own model**: it takes a GLB file with its pictures from Blender or any other 3D program, up to 120 MB, or a plain OBJ shape.
- A world is one piece of land without caves or overhangs, not an endless one.
- A picture guides a new world through words, not spot by spot, and no pictures can be used in the chat yet.
- People answer only in the studio, not in a game you export, and their voices are the ones that Windows has, which sound like a computer.
- The local model can misread a request. Its answer is checked and asked for again once; if that fails, the built-in planner steps in and says so. In a [test of 50 chat edits](../portfolio/benchmarks/m4-chat.md) on 18 December 2026, all 50 did what was asked.
- Windows only.

What comes next is on the [roadmap](ROADMAP.md).

## Licences

The app is [MIT](../LICENSE). [MODELS.md](MODELS.md) lists the model, the tools and their licences.

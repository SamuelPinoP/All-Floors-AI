# The quality standard

What everything you can see has to pass before it counts as finished. Trees, ground, buildings, people, props, spells and the studio's own windows are all held to this page.

The goal is a picture that stands next to a current Unreal Engine game without looking like the cheaper one. Nothing here says we are there. Each ticket shows where its subject stands.

## How we work

Studios don't make a whole world a little better at a time. They finish one small place completely, learn what that takes, and then spread it.

1. **Reference first.** Pick a photo of the real thing and one game that does it well. Link them in the ticket, never copy them into the repository. Write down three things that make the reference look real.
2. **Shape, then surface, then light, then motion.** A better texture never saves a wrong shape. Look at the shape in plain grey before adding colour.
3. **Look from three distances:** 1 m, 10 m and 100 m, at noon and in low sun, standing still and walking.
4. **Compare side by side.** Put our picture beside the reference and write what still gives ours away. That list is the next work.
5. **Someone else decides.** Whoever made it doesn't pass it. A second reviewer goes through the table below, and the owner has the last word.
6. **Finish the showcase first.** A new look is finished in the showcase place before it spreads to whole worlds.
7. **Editable both ways.** Nothing the app makes is finished until people can change it with the AI, in words, and by hand in the studio.
8. **Show only what passes.** Nobody is asked to choose between designs until each one holds up next to finished work from top games. Then the app shows several, never one.

A thing passes when every line that applies to it says yes. "Better than before" is progress, not a pass.

## What everything must pass

| | Passes when |
|---|---|
| **Shape at 1 m** | The outline is round where the real thing is round. No flat cards, straight tubes, open edges or parts that cut through each other |
| **Shape at 10 m** | You can tell what it is from its outline alone, and two of a kind side by side don't look like copies |
| **Far away, 100 m** | Same colour, size and brightness as up close. Nothing pops, flickers or crawls as you walk towards it |
| **Material** | It looks like what it's made of with the colour taken away: bark is rough, a wet stone shines, cloth doesn't look like plastic. Detail holds at 1 m without a visible repeat |
| **Wear** | Edges, corners, feet and undersides tell its age: chipped paint, dust, moss, damp, scratches where hands go |
| **Contact with the ground** | It stands in the world, not on it: soil, leaves or grass meet its foot, a soft shade lies where it touches, and nothing floats or sinks |
| **Movement** | What would move in reality moves, with weight: slow big parts, quick small ones, all pushed by the same wind |
| **Light** | It looks right at dawn, noon, sunset, under clouds and at night. Shaded sides have colour and shape, never flat grey or black. Thin things let light through |
| **Up close in play** | You can walk up to it, around it and into it where it promises to be open |
| **Editing** | Every part can be changed by hand in the studio and in words with the AI, and undone |
| **For a game maker** | It exports with its parts named, clean geometry, full material maps, lighter copies for the distance and a simple shape to bump into |

## What each kind must also pass

The game named is the level to compare with, and the picture is ours today.

| Kind | Must also pass | Compare with | Ours |
|---|---|---|---|
| **Tree** | Roots flare into the soil, bark has depth you can see from the side, branches fork at least twice, single leaves are visible at 1 m, sky shows through the crown | Kingdom Come: Deliverance II | [firs](../portfolio/progress/380-firs.jpg), [leafy tree](../portfolio/progress/377-tree.jpg), [trunks at 1 m](../portfolio/progress/267-bark.jpg): crowns close, bark stands out at the edge |
| **Grass, flowers, small plants** | At least four kinds in clumps, dark at the root and lit at the tip, a gust crosses it as a wave, the ground never shows as one flat colour | Ghost of Tsushima | [meadow](../portfolio/progress/383-flowers.jpg), [low sun](../portfolio/progress/459-shade.jpg): close |
| **Ground** | Its small stones, leaves and twigs are real shapes near your feet, two materials meet in a ragged edge and not a blur, nothing repeats within 20 m | Unreal Engine's Electric Dreams sample | [banks and paths](../portfolio/progress/377-field.jpg): not yet |
| **Rock** | Big planes, medium cracks and small grain all at once, layers run the same way through neighbours, moss and dirt gather where water would | Unreal Engine's Electric Dreams sample | [rocks](../portfolio/progress/264-close.jpg): not yet |
| **Building** | Walls have thickness, windows sit in them, roof and gutters are parts and not a picture, every door opens into a room, plaster and wood show age | The Last of Us Part II | [house](../portfolio/progress/156-village-house.jpg), [at the door](../portfolio/progress/274-at-the-door.jpg): not yet |
| **Person** | A designed outline you recognize in black, skin with pores that lets light through, hair in strands, cloth with folds and seams, eyes that look at things, weight in every step | Nier: Automata | [people](../portfolio/progress/184-lifelike.jpg): not yet, see #466 |
| **Animal or monster** | An outline that says what it is, muscles that run into each other, fur and scales with depth, feet that stay where they step, a wind-up you can read before it strikes | Elden Ring | [ten of them](../portfolio/progress/442-creatures.jpg): not yet |
| **Prop** | Bevelled edges, screws, seams and labels at 1 m, wear where hands touch it | The Last of Us Part II | [props](../portfolio/progress/265-props.jpg): not yet |
| **Spell or effect** | Wind-up, strike and fade each read on their own, it lights what's around it, it leaves a trace, and it still reads with ten others on screen | Elden Ring | [ice](../portfolio/progress/332-ice-spell.jpg): not yet |
| **A window of the studio** | One clear action, text you can read at arm's length, an answer to every click within a tenth of a second, every state designed: empty, loading, failed, done | Unreal Editor and Blender for power, Linear for calm | see #147 |

## What it may cost

The frame budget is in [ARCHITECTURE.md](ARCHITECTURE.md#speed): 60 pictures a second at 1920 × 1080 on High, on an RTX 4070 Laptop with 8 GB. The numbers below are starting targets to share that budget. They haven't been measured on a real card yet. #159 does that and corrects them here.

| | At 1 m | At 10 m | At 100 m |
|---|---|---|---|
| Tree | 60,000 triangles | 15,000 | 1,000 |
| Bush or large plant | 8,000 | 2,000 | 200 |
| Person | 80,000, plus hair | 20,000 | 2,000 |
| Rock, 2 m | 20,000 | 4,000 | 300 |
| Prop | 15,000 | 3,000 | 200 |
| House, outside | 120,000 | 40,000 | 4,000 |

- **Whole picture:** at most 5 million triangles in view and 1,500 draws on High.
- **Texture detail:** 512 dots a metre on anything you can walk up to, 1,024 on people and things you hold. A set holds colour, bumps, roughness, metal and shade.
- **Memory of the card:** at most 3 GB for the world, so the local model fits beside it.
- **Anything above the budget** goes behind the picture quality setting, with a cheaper version on Medium and Low.

## What a browser can't do yet

The studio draws with WebGL 2, inside a browser engine. Three things that Unreal does are out of its reach:

- **Geometry without limits.** Unreal's Nanite draws only the triangles that a picture's dots can show, from models with millions of them. We need lighter copies for the distance, so very dense rock becomes a bump picture, and bark stands out only on the trunk you're next to.
- **Light that bounces everywhere, live.** Unreal's Lumen follows light around corners while the world changes. We estimate it from what is on screen and from a few stored views, so a closed room lights up less truly.
- **Work the graphics card gives itself.** Without compute shaders the processor still decides which plants and trees to draw.

**WebGPU** would bring the third one, and through it more plants, softer light and better hiding. In Three.js it's still marked experimental, and every shader of ours would have to be written again for it (#389). It doesn't bring Nanite or Lumen.

**A whole world handed over to Unreal** (#474) gets both, because Unreal then draws it. That's the way to the very top for a finished game. The studio stays the place where the world is made, and what it makes has to be good enough to hand over: that's the last line of the table above.

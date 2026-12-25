Things fall, roll, stack and can be pushed

A crate, a barrel and a ball for games, and "Falls and can be pushed" for any
object. Chat understands stacks and walls of things. engine/physics.ts runs
Rapier in fixed steps, so the same push gives the same fall on every PC. A game
takes the library along only when something in it falls.

Fixes #200

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>

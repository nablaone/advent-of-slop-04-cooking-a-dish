# Modern Time Eggs

**Play:** https://nablaone.github.io/advent-of-slop-04-cooking-a-dish/

Day 4 of [Advent of AI Slop](https://advent-of-slop.quesma.com), "Cooking a dish". A silent-film factory game: one
worker against a scrambled-egg conveyor belt that never stops and keeps getting faster.

- Click the pan stack (or press Space) to put a frying pan on the belt.
- Drag eggs from the crate into the pans, up to three per pan.
- The belt carries the pans over a row of torches. Click a pan when its eggs are golden to serve it.
- Raw or burnt dishes, and full pans falling off the end, earn a warning. Three warnings, or an empty patience bar,
  and you are fired. Every 20 seconds the belt shifts up a gear.
- M toggles the sound.

## Sources

None. All graphics are drawn on a canvas in code, and all sounds are made with the Web Audio API.

## How it was made

Built by Claude Opus 5.5 (`claude-opus-5-5`) in Claude Code, from a short brief: a factory-line game in the spirit
of the classic silent-film conveyor-belt gag. TypeScript, Vite, no libraries. Tokens used: not measured.

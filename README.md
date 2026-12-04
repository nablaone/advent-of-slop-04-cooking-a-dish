# Modern Time Eggs

**Play:** https://nablaone.github.io/advent-of-slop-04-cooking-a-dish/

Day 4 of [Advent of AI Slop](https://advent-of-slop.quesma.com), "Cooking a dish". A silent-film factory game: one
worker against a scrambled-egg conveyor belt that never stops and keeps getting faster.

- Empty frying pans roll onto the belt by themselves, and the belt carries them over a row of torches.
- Click one of the three egg dispensers above the line (or press 1, 2, 3) to drop an egg. Time it so the egg lands in
  a pan: up to three eggs per pan.
- When a golden pan reaches the striped pick-up zone, hit the red PICK UP button on the right (or press Space).
- Pans with eggs that fall off the end earn a warning. Three warnings, or an empty patience bar, and you are fired.
  Every 25 seconds the belt shifts up a gear.
- M toggles the sound.

## Sources

None. All graphics are drawn on a canvas in code, and all sounds are made with the Web Audio API.

## How it was made

Built by Claude Opus 5.5 (`claude-opus-5-5`) in Claude Code, from a short brief: a factory-line game in the spirit
of the classic silent-film conveyor-belt gag. TypeScript, Vite, no libraries. Tokens used: not measured.

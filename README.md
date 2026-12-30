[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/Nine123yl/makefun-thawline-curling-20261230/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/Nine123yl/makefun-thawline-curling-20261230/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

# THAWLINE — sweep-melt a channel and curl before the lake takes the house

**8 ends · 16 stones an end · 5 weathers · 3 rival skips · 1 sinking house**

Curling on a frozen lake that is melting under you. Your brush does not just
polish the ice — it **melts a glowing channel** into it, and a sliding stone is
pulled along the channel you sweep. It is the only steering you get. Every end
the thaw creeps one ring closer: melt pools grow, thin ice cracks, and a stone
that stops on deep melt **sinks before scoring**. Curl fast — the lake is
taking the house back, one end at a time.

![Cover](screenshots/1-cover.jpg)

## How to play

- **Aim** — mouse. The dashed line is your throw; the white ring is where a
  draw-weight stone would stop with no sweeping.
- **Throw** — hold CLICK or SPACE to charge power, release to let go. The
  white tick on the power bar is draw weight to the button; harder = takeout.
- **Curl** — A / D (or ← / →) before throwing. Stones bend more as they slow,
  exactly like real curling.
- **Sweep-melt** — while your stone slides, HOLD to sweep. Friction drops and
  the stone chases your mouse line along the melt channel.
- **P** pause · **H** help · **M** mute. Touch works too.

## The curling underneath

Full rules: 8 stones a side per end, alternating throws, hammer to the team
that did not score, free-guard zone for the first four stones, hog-line
violations removed, closest stone scores one per stone inside the rival's
best, blank ends keep the hammer, extra end if tied. Guards, draws, freezes
and takeouts all emerge from the physics: stone-stone collisions, curl that
grows as speed dies, sweeping that cuts friction.

Three rival skips with distinct brains: Old Fenwick builds guards, Sister Alba
draws to the button, CAPTAIN RIME hits everything. Five weathers change the
ice — snowfall grabs, lake wind pushes sideways, warm sun makes fast ice and
races the thaw, freezing fog slows everything down.

## The thaw

Melt pools slow stones hard. Deep thin ice (⚠) can swallow a resting stone
before scoring. The thaw percentage rises every end, so late ends are played
on a lake that is actively coming apart — protect your counting stones, and
mind where you leave them.

## Run it

Static files, no build step, no network: serve this folder with any static
server (`node serve.ts`, then http://localhost:8080) and open `game/`.
All art is canvas-drawn, all sound is WebAudio-generated. `main.ts` hands the
game in: it copies `game/` and `screenshots/` to `/output` and writes
`dossier.json` with the vendored make.fun library.

Screenshot scenes are reproducible: `game/?shot=cover|aim|sweep|house&seed=7`.

MIT licensed. An original game: own idea, art, sounds and names.

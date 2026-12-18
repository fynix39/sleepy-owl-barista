# Sleepy Owl Barista

[![make.fun · u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db](https://make.fun/badge/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db.svg)](https://make.fun/bounty/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db)
[![make.fun rank](https://make.fun/badge/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db/fynix39/sleepy-owl-barista/rank.svg)](https://make.fun/bounty/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db)
[![make.fun reward](https://make.fun/badge/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db/fynix39/sleepy-owl-barista/reward.svg)](https://make.fun/bounty/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db)

One picture of a tiny, sleepy owl barista's first latte art — drawn entirely
in code. The owl, one eye half-shut and feathers ruffled, leans over a big
ceramic mug in a cozy morning cafe and pours steamed milk from a little steel
pitcher. The result is a hilariously crooked heart: one lobe far bigger than
the other, tilted well off true, with a stray foam blob that escaped.

## How it works

`main.ts` uses only the Node.js standard library (`node:fs`, `node:path`,
`node:zlib`) — no packages, no network, no external files or fonts. The
scene is composed from parametric shapes — Catmull-Rom blobs for the owl's
body and wings, bezier ribbons for the milk stream and steam, and a
parametric heart whose left lobe is inflated while the right one gives
up — rasterized by a small hand-written scanline renderer at 2x
supersampling, downscaled, and encoded as a clean 1024x1024 PNG by a
built-in PNG encoder.

## Run

```sh
node main.ts
```

Writes `entry.png` to `$MAKEFUN_OUTPUT_DIR` (default `/output`).

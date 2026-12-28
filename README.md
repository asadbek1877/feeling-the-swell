<div align="center">

<img src="docs/media/logo-small.png" width="300" alt="Feeling the Swell logo: a surfer on a turquoise wave at sunset" />

# Feeling the Swell

**The ocean breathes. You ride the exhale.**

An open-water 3D surfing game that runs right in the browser.
Chase 18-metre walls of water, launch off the crest, and land it before the sea changes its mind.

![Three.js](https://img.shields.io/badge/Three.js-WebGL2-000?logo=threedotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)
![Languages](https://img.shields.io/badge/game-English%20%7C%20Русский-ffc53d)

<img src="docs/media/gameplay.gif" width="100%" alt="Gameplay: riding, jumping off the crest and spinning at midday and sunset" />

[▶ Watch the video with music](docs/media/gameplay.mp4) · [🎮 Download for Windows](../../raw/windows-build/FeelingTheSwell.exe) · [🇺🇿 O'zbekcha](docs/README.uz.md)

</div>

## One bay, every mood

| | |
|:---:|:---:|
| ![Midday](docs/media/day.jpg) **Midday.** Glass-green water, long lines | ![Sunset](docs/media/sunset.jpg) **Sunset.** Light through the lip |
| ![Night](docs/media/night.jpg) **Night.** The wake glows | ![Storm](docs/media/storm.jpg) **Storm.** Rain on the lens |

## What's in the water

- 🌊 **Waves you can read.** Sets from 1 to 18 metres roll through a 6 × 6 km bay. The water you see is the water you ride: the picture and the physics share one formula.
- 🤸 **Air that counts.** Spins, flips, four grabs, kickflips, shove-its, and holding the board at arm's length. Land clean and the combo lives.
- 🌀 **Barrels.** Crouch, stay high, come out the other end.
- 🏁 **12 missions and a rival.** Kai is waiting. So are coins, new boards and a shop.
- 🏄 **Company.** Eight other surfers share the line-up.
- 🎧 **Sound that surrounds you.** Music follows the action; with headphones you hear the wave behind you.

## Play

**Windows:** download [`FeelingTheSwell.exe`](../../raw/windows-build/FeelingTheSwell.exe). One file, no installation, works offline. It needs Chrome or Edge.

**From source** (Node.js):

```bash
npm install
npm run dev      # http://localhost:5173
```

| Key | On the water | In the air |
|---|---|---|
| `W A S D` / arrows | Move; press towards the wall to climb it | `A` `D` spin, `W` `S` flip |
| `Shift` | Faster | |
| `Space` | Jump | |
| `C` | Hold to dive, or to crouch on the wave | |
| `E` | | Grab; the direction picks which one |
| `Q` | | Tap: board spin, kickflip, shove-it. Hold: board in hand |

`Esc` pause · `R` back to the waves · `M` sound. Gamepads work too.

## Under the surface

```
src/
  ocean/      wave shapes, spawning, water shaders
  player/     surfing physics and control
  character/  skeleton, poses, IK, ragdoll
  game/       missions, rival, score, career
  camera/     one camera that directs itself
  world/      bay, weather, sky, plants, birds
  audio/      adaptive soundtrack, spatial sound
  vfx/ post/  spray, rain, lens and film look
  ui/ i18n/   menus and texts
data/         every number worth tuning, as JSON
public/       baked models, textures and sound
music/        original tracks
tools/        asset baking, benchmarks, Windows app
tests/        unit and browser tests
docs/         design, architecture, plans
```

| Command | What it does |
|---|---|
| `npm test` | Unit tests |
| `npm run test:browser` | Browser tests, including water picture against water physics |
| `npm run lint` · `npm run build` | Checks and production build |
| `npm run app` | Builds `release/FeelingTheSwell.exe` |

More: [game design](docs/GAME_DESIGN_DOCUMENT.md) · [architecture](docs/TECHNICAL_ARCHITECTURE.md) · [testing](docs/TESTING_PLAN.md) (in Uzbek)

## Credits

Models, textures and sound effects are CC0, from MakeHuman, Poly Haven, Freesound and OpenGameArt. Music was made with Suno. Every author is listed in [CREDITS.md](CREDITS.md).

<div align="center"><sub>Paddle out. The next set is yours.</sub></div>

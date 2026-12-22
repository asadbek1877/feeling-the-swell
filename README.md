# Ko'k Devor

Browser uchun 3D arcade sörfing o'yini. Holat: M5 (personaj va animatsiya). Hujjatlar: [`docs/`](docs/).

| Buyruq | Vazifa |
|---|---|
| `npm install` | Paketlarni o'rnatish |
| `npm run dev` | O'yin: http://localhost:5173 |
| `npm test` | Unit testlar |
| `npm run test:browser` | Brauzer va CPU/GPU parity testlari (Chrome kerak) |
| `npm run lint`, `npm run build` | Tekshiruv va yig'ish |
| `node tools/bench.mjs` | Kadr vaqtini o'lchash (dev server ishlab turganda) |
| `node tools/live.mjs` | Bot o'ynayotganda haqiqiy FPS (dev server ishlab turganda) |
| `node tools/bake/coast.mjs`, `node tools/bake/clouds.mjs` | Tog' va bulutlarni qayta hisoblash (`public/world/`) |
| `node tools/bake/rider.mjs` | Sörfer tanasini qayta hisoblash (`public/world/rider.bin`) |

| Tugma | Suvda | Havoda |
|---|---|---|
| `D` / `→` | To'lqin tepasiga; labdan uchadi | O'ngga aylanish |
| `A` / `←` | Pastga, tezlik yig'ish | Chapga aylanish |
| `W` / `↑` | Oldinga | Oldinga salto |
| `S` / `↓` | Orqaga, barrel ichiga | Orqaga salto |
| `Space` | Bosib turib, tepada qo'yib yuborish: balandroq uchish | Taxtani ushlash (grab): o'zi — Indy, `W` bilan — Nose, `S` bilan — Tail, `A`/`D` bilan — Method |
| `K` | — | Taxtani oyoq ostida aylantirish |
| `L` | — | Bosib turish: taxtani qo'lda ushlash. Suvga tushishdan oldin qo'yib yuboring |

`R` qayta boshlash, `P` pauza, `M` ovoz, `H` yordam, `C` kamera, `F1` sozlash paneli. Gamepad: chap stik, `A` (Space), `Y` (K), `B` (L).

**Musiqa.** `public/audio/music.m4a` Git'ga kirmaydi (tijoriy qo'shiq). Fayl bo'lmasa, o'yin musiqasiz ishlaydi. Boshqa ovozlar `src/audio/engine.ts` da sintez qilinadi.

URL parametrlari: `?cam=chase|barrel|sunface|side|above|free&t=60&q=low|medium|high|ultra&paused=1&ui=0&bot=1&skip=8` (`bot` o'zi o'ynaydi, `skip` shuncha soniya oldinga o'tkazadi). Personajni yaqindan ko'rish: `?cam=rider&look=0.9&near=4` (`look` — burchak, `near` — metr)

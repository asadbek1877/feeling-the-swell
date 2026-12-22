# Ko'k Devor

Browser uchun 3D arcade sörfing o'yini. Holat: M2 (yurish va kamera). Hujjatlar: [`docs/`](docs/).

| Buyruq | Vazifa |
|---|---|
| `npm install` | Paketlarni o'rnatish |
| `npm run dev` | O'yin: http://localhost:5173 |
| `npm test` | Unit testlar |
| `npm run test:browser` | Brauzer va CPU/GPU parity testlari (Chrome kerak) |
| `npm run lint`, `npm run build` | Tekshiruv va yig'ish |
| `node tools/bench.mjs` | Kadr vaqtini o'lchash (dev server ishlab turganda) |
| `node tools/live.mjs` | Bot o'ynayotganda haqiqiy FPS (dev server ishlab turganda) |

| Tugma | Vazifa |
|---|---|
| `A` / `D` yoki `←` / `→` | Burilish (carve) |
| `W` / `S` yoki `↑` / `↓` | Tezlashish / tormoz (barrelga kirish uchun) |
| `Space` | Pump: bosib turing, to'lqinga ko'tarilayotganda qo'yib yuboring |
| `R` | Qayta boshlash |
| `C`, `P`, `F1` | Kamera, pauza, sozlash paneli |

Gamepad: chap stik va `A`. Erkin kamerada: `WASD`, `Q/E`, sichqoncha, `Shift`.

URL parametrlari: `?cam=chase|barrel|sunface|side|above|free&t=60&q=low|medium|high|ultra&paused=1&ui=0&bot=1&skip=8` (`bot` o'zi o'ynaydi, `skip` shuncha soniya oldinga o'tkazadi)

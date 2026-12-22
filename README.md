# Ko'k Devor

Browser uchun 3D arcade sörfing o'yini. Holat: M1 (to'lqin). Hujjatlar: [`docs/`](docs/).

| Buyruq | Vazifa |
|---|---|
| `npm install` | Paketlarni o'rnatish |
| `npm run dev` | O'yin: http://localhost:5173 |
| `npm test` | Unit testlar |
| `npm run test:browser` | Brauzer va CPU/GPU parity testlari (Chrome kerak) |
| `npm run lint`, `npm run build` | Tekshiruv va yig'ish |
| `node tools/bench.mjs` | Kadr vaqtini o'lchash (dev server ishlab turganda) |

Boshqaruv: `C` kamera, `P` pauza, `F1` panel; erkin kamerada `WASD`, `Q/E`, sichqoncha, `Shift`.

URL parametrlari: `?cam=barrel|sunface|side|above|free&t=60&q=low|medium|high|ultra&paused=1&ui=0`

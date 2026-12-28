# ASSET LIST

**Manba turlari:** `KOD` — protsedural, o'zimiz yozamiz. `CC0` — ochiq litsenziyali. `YARATISH` — modellash yoki generatsiya. Tashqi fayl yuklab olishdan oldin nomi, manbasi, hajmi va litsenziyasi sizga aytiladi va ruxsat so'raladi; hammasi `CREDITS.md` ga yoziladi.

**Ustuvorlik:** P0 — M1–M3 uchun shart, P1 — to'liq o'yin, P2 — sayqal.

> **Holat (2026-12-22):** ro'yxatdagi sörfer, taxta, tog', orol, palma, daraxt, buta, qoya, qush, suv, ko'pik, bulut, ovoz va musiqa tayyor. Qaysi fayl qayerdan olingani va litsenziyasi: [`CREDITS.md`](../CREDITS.md). Quyidagi jadvallar boshlang'ich reja sifatida qoldirilgan; animatsiya kodi endi `src/character/` da.

## 3D modellar

| Asset | Manba | Byudjet | P |
|---|---|---|---|
| Okean mesh va to'lqin | KOD | 300–500k uchburchak | P0 |
| Vaqtinchalik sörfer va taxta | KOD | < 1k | P0 |
| Sörfer (rigged, original dizayn) | ✅ KOD: `tools/bake/rider.mjs` (SDF → skinned mesh, 25 suyak) | 58k, teksturasiz, 1 MB | P1 |
| Taxta, 6 rang/shakl varianti | KOD / YARATISH | 2k | P1 |
| Yashil qirrali tog'lar | KOD (heightmap + eroziya) | LOD 200k → 10k | P1 |
| Past tepalik, 3 uzoq orolcha | KOD (orolchalar tayyor, M4) | 5–20k | P1 |
| Palma, daraxt, buta (instanced) | CC0 / YARATISH | 0.2–2k + billboard | P1 |
| Rif va qoyalar | KOD / CC0 | 5k | P1 |
| 3 NPC portreti (2D) | YARATISH | 1024 px | P1 |
| Qayiq, buy, qushlar | CC0 / YARATISH | 1–5k | P2 |

## Teksturalar

| Asset | Manba | O'lcham | P |
|---|---|---|---|
| Suv normal xaritalari (2) | KOD | 1K | P0 |
| Ko'pik (to'r va zich) | KOD / CC0 | 1K | P0 |
| Sepki atlas (8–16 kadr) | KOD: atlas kerak bo'lmadi, shovqin teksturasi ishlatildi (M4) | — | — |
| Bulut qatlamlari | KOD (oldindan render) | 4K × 2 | P1 |
| Tog' materiali: o't, tosh, tuproq | KOD: shaderda (M4) | — | — |
| Linza tomchilari | KOD | 1K | P1 |
| Color grading LUT, har spot uchun | KOD | 32³ | P1 |

Format: KTX2 siqilgan.

## Animatsiyalar

| Guruh | Kliplar | Asos | P |
|---|---|---|---|
| Yurish | Stoyka, chapga/o'ngga egilish, past stoyka, pump | Reference | P1 |
| Burilish | Bottom turn, cutback, qo'l suvda | Reference | P1 |
| Havo | Uchish, tuck, qo'l yoyish, tushish | Reference | P1 |
| Trik | 3 xil grab, flip, board spin, board hold + catch | Reference | P1 |
| Qo'nish | Perfect, clean, sketchy | Reference / yangi | P1 |
| Boshqa | Wipeout, qayta turish, paddling, menyu idle | Yangi | P1 |

M5 da zaxira yechim tanlandi va bajarildi: tayyor kliplar o'rniga kalit pozalar + kodda blending, inersiya va IK (`src/surfer/rig/`). Cutback, paddling va menyu idle hali yo'q.

## Ovoz

| Guruh | Asset | P |
|---|---|---|
| Okean | Uzoq fon loop, yaqin to'lqin gumburi, barrel ichi, qirg'oq | P1 |
| Taxta | Sirpanish loop ×3 tezlik, carve ×6 | P1 |
| Zarba | Qo'nish ×6 (yengil/kuchli), wipeout ×3, suv osti | P1 |
| Havo | Shamol loop, whoosh ×6, taxta aylanishi ×3 | P1 |
| UI | Hover, tanlash, orqaga, kombo ×5, natija, ochilish | P1 |
| Tabiat | Qushlar, shamol, yomg'ir, momaqaldiroq | P2 |
| Musiqa | Menyu, 3 ta qatlamli trek, final | P1 |
| Nutq | Radio replikalar (ixtiyoriy, subtitr asosiy) | P2 |

## UI

Logo, HUD ikonkalari, tugma ikonkalari (klaviatura/gamepad), spot kartalari, rus va ingliz belgilarini qo'llaydigan ochiq litsenziyali shrift (tanlangan: Sofia Sans, OFL 1.1).

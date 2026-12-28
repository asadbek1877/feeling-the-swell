# Feeling the Swell

Browser uchun ochiq dunyoli 3D sörfing o'yini: 6 × 6 km ko'rfaz, ketma-ket keladigan 1–18 m to'lqinlar, cho'qqidan cho'qqiga uchish, havodagi triklar, barrel, qoya darvozalari, atrofda 8 ta boshqa sörfer, 12 ta missiya, raqib Kai, tanga va do'kon, kun va tun, bo'ron. O'yin tili: ingliz va rus. Hujjatlar: [`docs/`](.), fayllar litsenziyasi: [`CREDITS.md`](../CREDITS.md).

**Windows'da ishga tushirish:** ish stolidagi **Feeling the Swell** yorlig'i yoki [`release/FeelingTheSwell.exe`](../release/FeelingTheSwell.exe). Hammasi shu bitta faylda: internet, Node va o'rnatish kerak emas, faqat Chrome yoki Edge bo'lsa bas. O'yin o'z oynasida, kuchli videokartada ochiladi. Kod o'zgargach `npm run app` faylni yangilaydi.

| Tugma | Suvda va to'lqinda | Havoda |
|---|---|---|
| `W A S D` / strelkalar | Harakat. To'lqinda: devor tomonga bosilsa tepaga, teskarisiga pastga | `A` `D` aylanish, `W` `S` salto |
| `Shift` | Tezroq | |
| `Space` | Sakrash (yotganda: turib sakrash) | |
| `C` | Bosib turish: sho'ng'ish; to'lqin devorida cho'kkalash | |
| `E` | | Taxtani ushlash; yo'nalish tugmasi turini tanlaydi |
| `Q` | | Bosish: taxtani aylantirish; `W`/`S` bilan kikflip, `A`/`D` bilan shove-it; ushlab turish: qo'lga olish |

Sörfer tezlik olganda va to'lqin ko'targanda o'zi turadi, yiqilsa taxtaga o'zi chiqadi. `Esc` pauza, `R` to'lqinlar oldiga qaytish, `M` ovoz, `F1` sozlash paneli. Geympad ham ishlaydi. Kamera bitta va o'zi boshqariladi.

| Buyruq | Vazifa |
|---|---|
| `npm install`, `npm run dev` | O'yin: http://localhost:5173 |
| `npm test` | Unit testlar (o'yin qoidalari, rasmsiz) |
| `npm run test:browser` | Brauzer va CPU/GPU parity testlari (Chrome kerak) |
| `npm run lint`, `npm run build` | Tekshiruv va yig'ish |
| `npm run app` | Yig'ish va `release/FeelingTheSwell.exe` ni yasash (Windows'ning o'z C# kompilyatori bilan) |
| `node tools/bench.mjs fast` yoki `slow` | Kadr narxi: kuchli yoki integratsiyalangan videokarta |
| `node tools/live.mjs 20 fast` yoki `integrated` | Bot o'ynayotganda haqiqiy FPS |
| `node tools/bake/*.mjs` | `public/` dagi fayllarni qayta yaratish: `world`, `clouds`, `character`, `nature`, `plants`, `audio`, `voices`, `surround`, `icon` |

**Grafika:** Settings → Graphics: videokarta («Powerful» o'yinni kuchli kartada yangi oynada ochadi), V-Sync (o'chiq: kadrlar cheklanmaydi; yoqiq: ekran chastotasida, chiziqsiz), to'liq ekran, boshqa sörferlar. **Ovoz:** Settings → Sound → «Listening on»: quloqchinda tovush boshning atrofidan, orqadan ham eshitiladi; kolonkada chap va o'ngga ajraladi.

Missiyalar `data/missions.json` da, do'kon `data/shop.json` da. Low Sun tahlili va reja: [`LOW_SUN_STUDY.md`](LOW_SUN_STUDY.md).

Musiqa: menyuda va avj paytida (kombo ×4, barrel, 8 m dan katta to'lqin) Island Swagger, suzib yurganda Surf Currents, to'lqinda Surfing the Wave. Asl fayllar `music/` da, o'yindagilari `public/audio/track-*.mp3`, taktlar vaqti `data/music.json` da, qoidalar `src/audio/soundtrack.ts` da.

`nature`, `plants` va `character` uchun manba fayllar (Poly Haven, MakeHuman), `audio` uchun yozuvlar papkasi argument sifatida beriladi.

URL parametrlari: `?q=low|medium|high|ultra`, `t=60` (vaqt), `sun=8` (quyosh balandligi), `hour=0.6` (kun vaqti 0–1: 0 tong, 0.33 tush, 0.62 shom, 0.8 tun), `storm=1` (bo'ron), `at=x,z` (joy), `spot=reef&since=3` (to'g'ridan-to'g'ri to'lqinda), `eye=x,y,z&to=x,y,z` (erkin kamera), `bot=1`, `crew=0` (boshqa sörferlarsiz), `who=3` (ulardan biriga qarash), `paused=1`, `ui=0`, `stats=1`, `skip=8`.

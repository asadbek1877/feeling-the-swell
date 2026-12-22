# TECHNICAL ARCHITECTURE (Browser)

Papkada mavjud kod yo'q, stack noldan tanlandi.

## 1. Stack qarori

| Texnologiya | Qaror | Sabab |
|---|---|---|
| TypeScript (strict) | ✅ | Fizika va shader parametrlarida xatolarni erta topadi |
| Vite | ✅ | Tez dev server, code splitting |
| Three.js | ✅ | Maxsus okean shaderi uchun past darajadagi nazorat |
| WebGL2 + GLSL | ✅ asosiy | Keng qo'llab-quvvatlanadi, oson debug. Yuzamiz analitik, compute shart emas |
| WebGPU | ⏳ keyin | M9 da faqat o'lchangan foyda bo'lsa |
| React Three Fiber | ❌ | Sahna deyarli to'liq imperativ va har kadr yangilanadi; qo'shimcha qatlam foyda bermaydi |
| React | ✅ faqat UI | Menyu, sozlamalar, dialog. O'yin sikliga aralashmaydi |
| Zustand | ✅ | UI va o'yin orasidagi kichik ko'prik; React'siz ham o'qiladi |
| Rapier | ⏳ shartli | Asosiy harakat maxsus kontroller. Kerak bo'lmadi: ragdoll o'zimizning Verlet kodimizda (`surfer/ragdoll.ts`) |
| GSAP | ❌ | Kamera uchun spring, cutscene uchun kichik timeline yetarli |
| Vitest + Playwright | ✅ | Unit va brauzer testlari |

O'rnatilgan versiyalar `package-lock.json` da qotirilgan (three 0.188, vite 8, typescript 6).

## 2. Asosiy g'oya: bitta to'lqin funksiyasi

Eng katta texnik xavf — ko'rinadigan suv va fizika suvining farqlanishi. Yechim: **to'lqin bitta parametrik funksiya**, u TypeScript va GLSL'da bir xil yoziladi va test bilan solishtiriladi.

Koordinata: `X` — cho'qqi bo'ylab, `Z` — qirg'oqqa, `Y` — yuqoriga.

```
surface(s, x, t) -> { position, normal, velocity }
  s = profil bo'ylab parametr (orqa -> cho'qqi -> lab -> yuza -> tekislik)
  b(x, t) = sinish fazasi 0..1 (0 = silliq, 0.6 = tik, 1 = barrel)
  position = lerp(profile[b0](s), profile[b1](s)) * H(x, t) + kichik to'lqinlar
```

- Profil **egri chiziq**, heightfield emas: shu sababli barrel overhang'i mumkin.
- `b(x, t)` cho'qqi bo'ylab siljiydi — to'lqin chapga yoki o'ngga "yoyiladi".
- Bir vaqtda 3–4 ta asosiy to'lqin; orasida Gerstner mayda to'lqinlar.
- Fizika lab ostidagi yuzani `s` orqali kuzatadi, noaniqlik bo'lmaydi.

**Amalga oshirilishi (M1).** Yuza *tinch holat koordinatasi* `(x, q)` orqali beriladi: bu suvning moddiy nuqtasi. Dunyoda yuza ustma-ust tushishi mumkin (barrel), lekin `(x, q)` da har doim bir qiymatli. Profil — `src/ocean/profile.ts` dagi 9 ta kalit shakldan yig'ilgan bikubik B-spline to'ri; CPU uni massivdan, GPU float teksturadan o'qiydi. `src/ocean/waveField.ts` va `shaders/surface.glsl` doim birga o'zgartiriladi. Sahna kameraning X koordinatasiga nisbatan chiziladi (floating origin), shu sababli uzoq masofada aniqlik yo'qolmaydi.

**Sörfer (M3).** `src/surfer/controller.ts` suvda taxtani `(x, q)` da saqlaydi va ikki tezlikni boshqaradi: `along` (cho'qqi bo'ylab) va `climb` (devor bo'ylab yuqoriga), ikkisi ham to'lqinga nisbatan. Havoda u ballistik jism; qirg'oq tomonga tezligi o'sha to'lqinga qo'nadigan qilib yumshoq to'g'rilanadi. Noto'g'ri qo'nishda yoki barrel yopilganda `ragdoll.ts` (Verlet zarrachalar, suzuvchanlik yuzaga tik yo'nalishda) ishga tushadi. Pozani `rig/` hisoblaydi, `riderMesh.ts` chizadi. Kontroller `events` chiqaradi; ball (`game/score.ts`), ovoz (`audio/engine.ts`), sepki va HUD faqat shu voqealarga tayanadi. Sozlamalar: `data/surfer.json`, `data/tricks.json`.

**Personaj (M5).** Tana `tools/bake/rider.mjs` da signed distance field sifatida yasaladi, surface nets bilan mesh qilinadi va `public/world/rider.bin` ga yoziladi (`data/rider.json` — bo'g'imlar). `src/surfer/rig/`:

- `skeleton.ts`: har bir suyak holati 19 ta bo'g'im nuqtasidan hisoblanadi, shuning uchun animatsiya va ragdoll bitta kod bilan chiziladi.
- `poses.ts`: kalit pozalar (kanallar bo'yicha sonlar). O'qlar: x — taxta burni, y — yuqoriga, z — oyoq uchi tomoni.
- `animator.ts`: pozalar qatlam bo'lib qo'shiladi → har kanal so'nuvchi prujina orqali yuradi (inersiya) → IK oyoqni taxtaga, qo'lni ushlagich, suv yoki barrel devoriga qo'yadi. Tizza va tirsak yo'nalishi eslab qolinadi, shu sababli ular bir zumda ag'darilmaydi. Qo'l yangi joyni ushlashdan oldin eskisini qo'yib yuboradi.
- `boardPath.ts`: taxta ajraladigan triklarda taxtaning oyoqqa nisbatan yo'li.

`tests/unit/rig.test.ts` bot va tasodifiy tugmalar bilan har bir fizika qadamida suyak uzunligi va bo'g'im tezligini tekshiradi (chegara 30 m/s; yiqilish bundan mustasno).

## 3. Modullar

```
src/
  core/      game loop, vaqt, input, event bus, seeded random
  ocean/     profile.ts, waveField.ts, oceanMesh, shaders/, foam
  surfer/    controller, states/, landing, wipeout
  tricks/    aniqlash, kombo, ball
  camera/    chase, air, cinematic, effektlar
  character/ model, animatsiya, IK, taxta
  world/     osmon, bulut, orol, spot konfiguratsiyasi
  vfx/       sepki, tuman, linza tomchilari, izlar
  audio/     mixer, qatlamlar, spatial
  story/     missiya, dialog, timeline
  ui/        React ekranlar, HUD
  save/      sxema, migratsiya
  quality/   preset, dinamik resolution, profiler
data/        spotlar, taxtalar, triklar, missiyalar, matnlar (JSON)
```

Qoida: `ocean`, `surfer`, `tricks` Three.js sahnasiga bog'liq emas — testlanadi va UE5 C++ ga ko'chiriladi. Sozlanadigan sonlar faqat `data/` da.

## 4. Game loop

Fizika **120 Hz fixed step**, render interpolatsiya bilan. Bir kadrda maksimal 5 qadam. Tartib: input → to'lqin → sörfer → trik → kamera → animatsiya → VFX → audio → render. Bir xil input + seed = bir xil natija (replay va testlar uchun).

## 5. Sörfer kontrolleri

Holatlar: `Ride → Launch → Air ⇄ Trick → Land → Ride`, hamda `Wipeout → Recover`.

- **Ride:** gravitatsiyaning yuzaga urinma qismi + to'lqin tezligi − ishqalanish − egilish qarshiligi. Burilish tezligi = f(egilish, tezlik).
- **Launch:** yuzadan ajralish tezligi va qiyalik chegaradan oshsa. 100 ms coyote va buffer oynasi.
- **Air:** ballistik, `airGravity` alohida; aylanish — burchak tezligi nazorati.
- **Land:** taxta "yuqori" vektori va yuza normali orasidagi burchak.

## 6. Render

| Element | Usul |
|---|---|
| Suv | Kamera atrofida zich, uzoqda siyrak mesh; Fresnel + osmon aksi, qalinlikka bog'liq yashil yorug'lik, sinish fazasidan ko'pik |
| Iz va ko'pik | `surfer/wake.ts`: tinch koordinatalardagi lenta, to'lqin bilan ko'tariladi va cho'ziladi |
| Sepki | `surfer/spray.ts` (CPU, 3000 tagacha) va `vfx/mist.ts` (to'liq GPU: cho'qqi tumani, lab zarbasi, oq suv); umumiy ko'rinish `vfx/sprite.ts` |
| Osmon | Atmosfera gradienti + `tools/bake/clouds.mjs` ray marching bilan hisoblagan 360° bulut panoramasi (quyosh nuri, osmon nuri, shaffoflik alohida) |
| Orol | `world/coast.ts`: `tools/bake/coast.mjs` eroziya bilan hisoblagan heightmap, X bo'ylab cheksiz takrorlanadi, masofaviy tuman; UE5 uchun ham shu heightmap yaraydi |
| Soyalar | Sörfer: suv shaderida ikki kapsula (tana, taxta); to'lqin soyasi `ocean/sunlight.ts`; tog': yuklashda heightmap bo'yicha |
| Post | `post/post.ts`: HDR + MSAA → bloom → motion blur (depth va oldingi kamera) → linza tomchilari → color grade. HDR alfasi 0 = sörfer, u blur qilinmaydi |

## 7. Byudjet (1080p, High, 16.6 ms)

| Qism | ms |
|---|---|
| Okean | 4.0 |
| Orol + osmon | 2.5 |
| Personaj + soya | 1.5 |
| VFX | 2.5 |
| Post | 2.5 |
| CPU (fizika, animatsiya, audio, JS) | 3.0, parallel |
| Zaxira | ~3.6 GPU |

Draw call < 200, uchburchak < 1.5 mln, GPU xotira < 600 MB, birinchi yuklash < 25 MB. Bular dastlabki maqsadlar; M1 o'lchovlaridan keyin yangilanadi.

## 8. Sifat presetlari

| | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Render scale | 0.6–0.75 | 0.85 | 1.0 | 1.0+ |
| Okean zichligi | 25% | 50% | 100% | 150% |
| Zarrachalar | 25% | 50% | 100% | 150% |
| Motion blur / soya | yo'q / oddiy | past | to'liq | to'liq |

Avtomatik tanlash: 3 soniyalik benchmark; o'yin paytida faqat resolution o'zgaradi. Shu kompyuterda ikkala chekka bor: **RTX 3060 Laptop** (High maqsad) va **Intel UHD** (Low maqsad).

## 9. Save

IndexedDB, versiyalangan JSON sxema, migratsiya funksiyalari, nazorat yig'indisi va oldingi nusxa. Buzilgan save o'yinni to'xtatmaydi.

## 10. Xavflar

| Xavf | Yechim |
|---|---|
| To'lqin ishonarli chiqmaydi | M1 butunlay shunga bag'ishlanadi; undan o'tmasdan davom etilmaydi |
| TS/GLSL farqi | Parity test, umumiy konstantalar generatsiyasi |
| Animatsiya sifati | Kod bilan boshqariladigan pozalar + IK; tayyor klip topilmasa ham ishlaydi |
| Sepki fill-rate'ni yeydi | Yarim resolution render, ekran qoplamasi chegarasi |
| Doira kengayishi | Har milestone chiqish mezoni bilan yopiladi |

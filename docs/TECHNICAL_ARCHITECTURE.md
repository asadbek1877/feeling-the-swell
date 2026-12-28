# TECHNICAL ARCHITECTURE (Browser)

## 1. Stack

TypeScript (strict), Vite, Three.js 0.188 (WebGL2 + GLSL), lil-gui (faqat sozlash paneli), Vitest, Playwright. React, Zustand, Rapier va GSAP kerak bo'lmadi: menyu va HUD oddiy DOM, fizika va ragdoll o'zimizniki. WebGPU ga o'tish uchun hozircha o'lchangan sabab yo'q.

## 2. Asosiy g'oya: bitta suv funksiyasi

Ko'rinadigan suv va fizika suvi bitta formuladan chiqadi. Yuza *tinch holat nuqtasi* `(x, z)` va vaqtning funksiyasi: nuqta qayerga siljiganini aytadi. Barrelda yuza ustma-ust tushadi, lekin tinch koordinatada har doim bir qiymatli.

- CPU: `src/ocean/oceanSimulation.ts`. GPU: `src/ocean/shaders/surface.glsl`. **Ikkalasi doim birga o'zgartiriladi**; `parity.html` va brauzer testi farqni o'lchaydi (hozir eng ko'pi 2.1 mm, chegara 2 cm).
- Fon: 10 ta Gerstner to'lqini (`data/ocean.json`), chuqurlik va joyga qarab kuchayadi yoki so'nadi. Mayda to'lqinlar: GPU da hisoblanadigan 3 ta normal xarita (`ripples.ts`).
- Surf to'lqinlari: 9 ta kalit shakldan yig'ilgan B-spline profil (`profile.ts`), silliq to'lqindan barrelgacha.

Koordinatalar: `x` — sohil bo'ylab, `+z` — sohil tomon, `y` — yuqoriga. Dunyo ±3072 m.

## 3. Modullar

| Modul | Fayl | Vazifa |
|---|---|---|
| OceanSimulation | `ocean/oceanSimulation.ts` | Balandlik, normal, tezlik, ko'pik, eng yaqin suv |
| WaveManager | `ocean/waveManager.ts` | Faol to'lqinlar holati: joy, balandlik, bosqich (yaqinlashish, sinish, oq suv, ko'pik) |
| WaveSpawner | `ocean/waveSpawner.ts`, `data/spots.json` | Har joy uchun to'plamlar: bir xil vaqt va seed doim bir xil to'lqin beradi |
| SurfPhysics | `player/surfPhysics.ts` | Taxtaga ta'sir qiluvchi kuchlar, qirra, burilish |
| PlayerController | `player/playerController.ts`, `data/player.json` | Holatlar: paddle, dive, ride, air, wipeout, swim, mount |
| CharacterAnimationController | `character/characterAnimationController.ts` | Kalit pozalar → prujinalar → IK; ragdoll bilan almashish |
| DynamicCamera | `camera/dynamicCamera.ts` | Yagona kamera: to'lqin ustidagi kompozitsiya, barrel, suv osti, to'siqlar; sörfer hech qachon kadrdan chiqmaydi |
| AudioManager | `audio/audioManager.ts` | Okean qatlamlari, fazoviy zarbalar, holatlar |
| Soundtrack | `audio/soundtrack.ts`, `data/music.json` | Uchta trekni vaziyatga qarab, keyingi takt ustida almashtirish |
| EnvironmentManager | `world/environmentManager.ts` | Osmon, bulut, yer, qoya, o'simlik, qush, okean mesh |
| Climate | `world/climate.ts` | O'yin vaqtining sof funksiyalari: kun 28 daqiqa (birinchi kunda ~16 daqiqa yorug'), tun, quyosh va oyning o'rni, shamol, bo'ron, chaqmoq, to'lqin balandligi. Suv, yorug'lik va ovoz shundan oladi |
| WeatherSystem | `world/weather.ts` | Quyosh va oy yo'li, ranglar, bo'ron pardasi, chaqmoq yorug'i |
| Crew, CrewView | `game/crew.ts`, `character/crewView.ts`, `data/crew.json` | Sakkizta sörfer (qizlar va yigitlar): o'yinchi bilan bir xil fizika va animatsiya, har ikkinchi qadamda hisoblanadi. Atrofda yuradi, to'lqin ushlaydi, trik qiladi, qoyani aylanib o'tadi, yo'l beradi; orqada qolsa ko'rinmay turgan joyda qaytadi. O'yinchi hisobiga ta'sir qilmaydi |
| Rogue | `game/rogue.ts` | Dengiz o'rtasida o'yinchiga chapdan yoki o'ngdan keladigan to'lqin: hali yassi paytida nishonga olinadi, bo'ronda tez-tez va balandroq |
| Gardens, Gates | `world/gardens.ts`, `game/gates.ts`, `data/gardens.json` | 11 ta qoya bog'i (arka, darvoza, ustunlar); arka ostidan yoki qoya yonidan o'tganga ball |
| Space | `audio/space.ts` | Har tovushning joyi bor: quloqchinda HRTF, kolonkada chap/o'ng ajratish |
| Pacer | `core/pacer.ts` | Videokarta navbatini qisqa ushlaydi va kadrlar orasidagi vaqtni tekislaydi |
| Glance | `world/glance.ts` | Ko'rinadigan qoya, o'simlik va yer ro'yxati faqat kamera siljiganda yangilanadi |
| FeelingTheSwell.exe | `tools/app/` | O'yin fayllari ichiga joylangan kichik mahalliy server; Chrome yoki Edge'ni alohida oynada ochadi |
| Career, Attempt | `game/career.ts`, `data/missions.json`, `data/shop.json` | Missiya, yulduz, tanga, do'kon |
| Rival, RivalView | `game/rival.ts`, `character/rivalView.ts` | Ikkinchi PlayerController + Bot; tanasi, izi va purkovi. Birinchi kerak bo'lganda yuklanadi |
| Temporal | `post/temporal.ts` | Kichik o'lchamda chizilgan kadrlardan to'liq rasm yig'ish; past sifatda yengil varianti (`LEAN`) |
| LensWater | `post/lens.ts` | Linzadagi suv: zarba tomonidan yopiriladigan parda va 180 tagacha tomchi; tezlik ularni yon tomonga suradi va tez quritadi; miqdori zarba kuchidan |
| Portrait | `post/portrait.ts` | Sörfer alohida, ekranning to'liq aniqligida chiziladi |
| Operator | `camera/operator.ts` | Kamerani ushlab turgan odam: kechikadi, keyin buriladi, chap yoki o'ng yelkadan o'tadi |
| Emotion | `game/emotion.ts` | Qo'rquv, quvonch, charchoq, larza → ovoz, titroq, yurak urishi |
| Card | `quality/card.ts`, `tools/play/cardWindow.ts` | Videokarta tanlovi |
| VFXManager | `vfx/vfxManager.ts` | Purkov, tuman, iz, pufak, qoyaga urilish, linza tomchilari |
| GameHUD, Menu | `ui/`, `i18n/` | HUD, bosh menyu, pauza, sozlamalar, ikki til |
| Save, LineUp | `game/save.ts`, `game/lineUp.ts` | Saqlash; keyingi yaxshi to'lqin oldidagi joyni topish |

`main.ts` faqat ularni ulaydi. `ocean`, `player`, `game` sahnaga bog'liq emas, shu sababli testlarda rasmsiz ishlaydi.

## 4. Game loop

Fizika 120 Hz qat'iy qadam, rasm interpolatsiya bilan. Tartib: input → suv → o'yinchi → voqealar (ball, ovoz, effekt, HUD) → kamera → rasm → ovoz. O'yin holatini faqat `simulate()` o'zgartiradi. O'yinchi `events` chiqaradi, qolgan tizimlar faqat shularga tayanadi.

## 5. O'yinchi

- **Paddle:** kameraga nisbatan istalgan yo'nalish. `Shift` tezlatadi. Tezlik olganda yoki to'lqin ko'targanda sörfer o'zi turadi.
- **Dive:** `C` bosib turilganda 2–3.4 m ga tushadi (ustidagi to'lqin qancha katta bo'lsa, shuncha chuqur). To'lqin girdobi balandligining bir qismigacha yetadi: sayoz sho'ng'isa, kuchli to'lqin baribir olib ketadi.
- **Ride:** tugmalar to'lqinga bog'langan. Hech narsa bosilmasa, sörfer chiziqni o'zi ushlaydi. Muvozanat keskin burilish, oq suv, og'ir qo'nishda kamayadi.
- **Air:** ballistik; qo'nish shu to'lqin yuzasiga moslanadi.
- **Wipeout → swim → mount:** Verlet ragdoll (toshlarga ham uriladi), keyin suzish va taxtaga o'zi chiqish.
- **Chegaralar:** dunyo cheti oqim bilan qaytaradi; qoyalar yo'nalish bo'yicha radius jadvali bilan to'qnashadi (32 × 16).

## 6. Render

| Element | Usul |
|---|---|
| Suv | Kamera atrofidagi halqalar + har surf to'lqini uchun zich bo'lak: to'rt xil zichlikdan masofaga qarab tanlanadi, ustunlar ekranda bir xil kenglikda; kadrdan tashqaridagi nuqtalarda to'lqin hisoblanmaydi. Fresnel, muhit xaritasi aksi, chuqurlikka qarab yutilish, tub, kaustika, yupqa joydan o'tgan yorug'lik, ko'pik |
| Suvdagi quyosh aksi | Har mayda qirra alohida chaqnaydi: qirralar qiyaligi dengizdagi o'lchovlarga yaqin (Cox–Munk), qirra o'lchami piksel bilan birga o'zgaradi (`facets`, `water.frag.glsl`). Zaif kartada bitta qatlam |
| Suv ostidagi narsalar | Yarim o'lchamli alohida pass (sörfer, qoyalar), suv uni sindirib ko'rsatadi |
| Osmon | Ray marching bilan chiziladigan bulut panoramasi; yangisi kadrlarga bo'lib, orqa fonda chiziladi |
| Yer | `tools/bake/world.mjs` heightmap + eroziya; foto teksturalar |
| Qoyalar | 6 ta skaner model, 3 LOD, 2700 nusxa; ular atrofidagi ko'pik uchun alohida xarita |
| O'simliklar | 130 m gacha palma mesh, keyin rasm (billboard), `alphaToCoverage` |
| Sörfer | Skinned mesh, o'z soya xaritasi, ho'llik |
| Purkov | Har tomchi kichik linza: ichida teskari osmon va quyosh uchquni. Quyosh orqada bo'lsa, purkov ustida 42° yoyda kamalak |
| Quyosh | Nur ustunlari, linzadagi yulduz va xira halqalar (faqat quyosh kadrda va suv ustida bo'lsa) |
| Qushlar | 7 ta gala va o'yinchi bilan birga V shaklida uchadigan 9 ta chag'alay |
| Tuman (mist) | To'liq GPU: har zarra o'z to'lqinida qachon va qayerda tug'ilganini o'zi hisoblaydi |
| Post | HDR (kichik o'lchamda) → bloom → quyosh ustunlari → temporal yig'ish → ekspozitsiya (ko'z moslashuvi) → chetdagi motion blur → suv osti → linza → rang. HDR alfasi 0 = sörfer, blur qilinmaydi |

Shaderlar yuklash paytida bir marta chizib tayyorlanadi (`Post.warmUp`, `Clouds.load`): aks holda birinchi sho'ng'ish yoki yangi osmon o'yinni 3 soniyagacha to'xtatardi.

## 7. Unumdorlik

**2026-12-24 (oltinchi yangilanish), 1920 × 1080, RTX 3060 Laptop, sakkizta sörfer bilan, kadr cheklovisiz:**

| Sifat | Oldin | Hozir | GPU | p99 |
|---|---|---|---|---|
| High | 190 FPS | 226 FPS | 3.6 ms | 12 ms |
| Ultra | 154 FPS | 205–210 FPS | 6.5 → 4.2 ms | 21 → 14 ms |

`FeelingTheSwell.exe` oynasida (1920 × 988, Intel chipga ulangan ekran): High 197–226, Ultra 190–216 FPS, p99 6–8 ms.

V-Sync yoqilganda ikkalasi ham 144 FPS (ekran chegarasi). Birinchi yuklanish (shader keshi bo'sh) 10.9 → 5.9 s.

Nima qilindi: to'lqin to'ri masofaga qarab; ko'rinmaydigan suv nuqtalari hisoblanmaydi; bulut va mayda to'lqinlar kadr soniga emas, vaqtga bog'liq; to'lqin jadvali, qoya, o'simlik va yer ro'yxatlari har kadrda emas; sahna matritsalari bir marta. Bulut shaderi ichidagi sikllar kompilyator yoya olmaydigan qilingan va qolganlari bilan yonma-yon tayyorlanadi.

**Kadrlar navbati.** V-Sync'siz Chrome 13 tagacha kadrni yig'ib, keyin 25 ms kutib qolardi: FPS baland, lekin harakat titraydi va boshqaruv kechikadi. `Pacer` navbatni 6 kadrda ushlaydi va o'yin vaqtini bir tekis taqsimlaydi.

**Avtomatik sifat:** kuchli kartada High'dan boshlaydi; V-Sync o'chiq bo'lsa Ultra faqat u 5 ms ga (200 FPS), yoqiq bo'lsa 6 ms ga sig'sa tanlanadi. Zaif kartada mo'ljal 60 FPS.

**2026-12-24 (beshinchi yangilanish), 1920 × 1080, 144 Hz ekran, har karta alohida:** RTX 3060, avtomatik Ultra: 143 FPS, p99 7.2 ms. Intel UHD Low: 64 FPS, p99 21 ms, kechikkan (> 25 ms) kadr yo'q. Kai bilan poygada 144 va 62 FPS. 144 Hz ekranda kadr 13.9 ms ga sig'masa 20.8 ms kutadi, shuning uchun Intel 72 va 48 orasida yuradi.

Zaif kartada (`lean`): soch 7 qatlam va faqat portretda to'liq; ko'zgu to'lqinlari, osmon bo'lagi va suv aksi kadrlarga navbat bilan bo'linadi; bulut nuri kam qadam bilan; portret 512² va 2× MSAA. Bulut narxi piksellar soniga emas, eng uzun nur yo'liga bog'liq.

**Videokarta va V-Sync.** Windows'dagi Chrome `powerPreference` ga quloq solmaydi: sahifa odatda integratsiyalangan kartani oladi va buni o'zi o'zgartira olmaydi. Protsessorni ham sahifa tanlay olmaydi. Shuning uchun `npm run dev` va `npm run preview` serveri tanlangan kartada (`--force_high_performance_gpu` yoki `--force_low_power_gpu`) yangi brauzer oynasi ochadi; profili `.play/` da, saqlangan o'yin manzil orqali o'tadi. Faqat shu kompyuterdagi o'yin sahifasi so'ray oladi, buyruq o'zgarmas. Internetga qo'yilgan nusxada buning o'rniga Windows sozlamasiga yo'l ko'rsatiladi.

Quyidagi jadval 2026-12-22 dagi, temporal yig'ishdan oldingi o'lchov.

`node tools/bench.mjs`: bitta to'liq kadr, GPU kutib olinadi.

| Joy | RTX 3060 High | RTX 3060 Ultra | Intel UHD Low | Intel UHD Medium |
|---|---|---|---|---|
| Ko'rfaz | 10.6 ms | 12.8 ms | 22.9 ms | 51 ms |
| Katta to'lqin ustida | 9.6 ms | 11.3 ms | 21.5 ms | 42 ms |
| Qoyalar | 8.5 ms | 11.7 ms | 16.9 ms | 39 ms |
| O'rmon sohili | 8.4 ms | 11.9 ms | 17.3 ms | 42 ms |

`node tools/live.mjs 12 fast` va `integrated`, 1080p oyna, avtomatik sifat, har karta alohida: RTX 3060 (High) 136 FPS, p99 14 ms, eng yomon kadr 28 ms. Intel UHD (Low, kengligi 933 px) 60–66 FPS, p99 21–28 ms. Boshqa dastur (masalan ochiq brauzer) Intel kartani band qilsa, natija keskin tushadi: avval uning bo'shligini tekshiring. Ikkala karta bir vaqtda ishlasa protsessorni bo'lishadi va natija pasayadi, shuning uchun alohida o'lchang.

High: ~1 mln uchburchak, 55–80 draw call, CPU 1–2 ms. Fayllar jami ~17 MB.

Sifat: birinchi preset videokarta nomidan taxmin qilinadi, keyin kadr vaqtiga qarab o'zgaradi: avval piksellar 0.92, 0.84, 0.76 (Low'da 0.7) gacha kamayadi, shundan keyingina pastroq preset tanlanadi. Zaxira paydo bo'lsa, asta Ultra gacha ko'tariladi. Bir marta og'ir kelgan preset qayta sinalmaydi.

## 8. Xavflar

| Xavf | Yechim |
|---|---|
| TS/GLSL farqi | Parity testi |
| Yangi material o'yin o'rtasida kompilyatsiya bo'lishi | Yuklashda `warmUp`; `__game.programs()` soni o'zgarmasligi kerak |
| MSAA da varying chegaradan chiqishi (NaN) | `pow` ga kiradigan varying'lar `clamp` qilinadi |
| Integratsiyalangan karta | Doimiy ish ~8 ms; Low presetida ripples va muhit aksi navbatma-navbat yangilanadi |

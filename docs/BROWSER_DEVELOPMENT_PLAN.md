# BROWSER DEVELOPMENT PLAN (Roadmap)

Tartib qoidasi: **eng xavfli narsa birinchi.** Har milestone: Git checkpoint → ish → test → reference bilan taqqoslash → sizning ko'rigingiz → keyingisi. Chiqish mezoni bajarilmasa, keyingisiga o'tilmaydi.

| # | Milestone | Natija | Chiqish mezoni |
|---|---|---|---|
| M0 | Poydevor | Vite + TS + Three.js, 120 Hz loop, debug panel, testlar | Bo'sh sahna 60 FPS, testlar yashil |
| M1 | **To'lqin** | Parametrik to'lqin, barrel, harakatlanuvchi sinish, bazaviy suv shaderi | 17.0 s kadri bilan yonma-yon shakl tanib olinadi; parity test < 2 cm; High byudjetida |
| M2 | **Yurish va kamera** | Kontroller, carve, pump, chase kamera (kapsula-personaj) | 5 daqiqa yurish yoqimli, yuzadan "tushib ketish" yo'q |
| M3 | **Uchish va triklar** | Launch, air, qo'nish, wipeout, ball, kombo | ~5 s sikl va 1.8–2.0 s uchish takrorlanadi |
| M4 | Vizual | SSS, ko'pik, sepki, osmon, orol, post-processing | "7 sehr" ro'yxatidan vizual bandlar bajarilgan |
| M5 | Personaj | Rigged model, blending, IK, taxta ajraladigan triklar | Pozalar orasida keskin sakrash yo'q |
| M6 | Audio | Adaptiv qatlamlar, havodagi filtr, zarbalar, musiqa | Ko'z yumib havo/suv holati farqlanadi |
| M7 | O'yin qobig'i | Menyu, HUD, sozlamalar, save, kvadrat, tutorial, Session/Free Surf | Yangi o'yinchi yordamsiz boshidan natijagacha boradi |
| M8 | Hikoya | Intro, 5 spot, 15 missiya, dialog, final | Boshidan oxirigacha o'tish mumkin |
| M9 | Optimizatsiya | Presetlar, streaming, profiling, xotira | High: RTX 3060 da barqaror 60 FPS; Low: Intel UHD da o'ynash mumkin |
| M10 | QA va reliz | To'liq regressiya, playtest, tuzatish | TESTING_PLAN'dagi reliz ro'yxati yopilgan |

**M3 oxiri — birinchi haqiqiy qaror nuqtasi:** o'yin kulrang grafikada ham zavqli bo'lishi shart. Zavqli bo'lmasa, vizualga o'tmasdan boshqaruv qayta sozlanadi.

## Holat

**M0 — bajarildi (2026-12-22).** Vite, TypeScript, Three.js; 120 Hz loop; klaviatura, sichqoncha va gamepad input; debug panel; unit va brauzer testlari.

**M1 — bajarildi (2026-12-22).** Taqqoslash: [`reference/compare_m1.jpg`](reference/compare_m1.jpg)

| Mezon | Talab | Natija |
|---|---|---|
| CPU/GPU parity | < 2 cm | eng ko'pi 0.45 cm, 16 000 nuqta |
| Profil o'zini kesmaydi | barcha fazalar | test bilan tasdiqlangan |
| RTX 3060, High, 1080p | ≤ 16.6 ms | mediana 1.3 ms, p99 1.8 ms |
| Intel UHD, Low, 1080p oyna | ≤ 33 ms | mediana 5.9 ms, p99 7.1 ms |

Vaqtlar faqat okean, osmon va vaqtinchalik sörfer uchun; M4 da sepki, orol va post-processing qo'shilgach qayta o'lchanadi (`node tools/bench.mjs`).

M4 ga qoldirilgan farqlar: sepki va tuman, labning yirtiq ko'pikli cheti, hajmli bulutlar, tog'lar, motion blur, iliqroq rang.

**M2 — qayta ishlandi (2026-12-22).** Birinchi variantni foydalanuvchi o'ynab ko'rib rad etdi: "personajni umuman boshqarib bo'lmayapti". Sabablar va yechimlar:

| Sabab | Yechim |
|---|---|
| Tugma burilish *tezligini* boshqarardi; `D` 1 soniyada to'lqindan tushirib yuborardi | Tugma to'lqinga nisbatan yo'nalishni boshqaradi; qo'yib yuborilsa, sörfer chiziqda qoladi |
| Kamera barrelda 100° gacha burilib, chap va o'ngni almashtirardi | Kamera to'lqin yo'nalishiga bog'langan |
| 24 FPS dan pastda o'yin vaqti sekinlashardi | Chegara 10 FPS ga tushirildi |
| Kuchsiz videokartada High sifat kechikish berardi | Sifat avtomatik tanlanadi |

**M3 — kod va testlar tayyor, "zavqli" mezonini foydalanuvchi baholaydi (2026-12-22).** Uchish, aylanish, salto, grab, qo'nish bahosi, ragdoll bilan yiqilish, ball va kombo, bosh ekran, sepki.

| Mezon | Talab | Natija (bot, 10 daqiqa) |
|---|---|---|
| Uchish vaqti | 1.8–2.0 s [REF] | o'rtacha 2.21 s (pump bilan); pumpsiz birinchi uchish 1.8 s |
| Sikl | ~5 s [REF] | 4.86 s |
| Bitta tugmani 25 s ushlab turish | to'lqin yo'qolmaydi | `A`, `D`, `W` va hech narsa: 0 marta |
| Kameraning kadrlararo burilishi | silliq | eng ko'pi 1.3° (oldin 19°) |

**M6 dan oldinga olindi:** fon musiqasi va sintez qilingan ovozlar (okean, sinish gumburi, taxta, sepki, shamol, qo'nish, yiqilish, barrel aks-sadosi). Havoda suv ovozi bo'g'iladi, yiqilganda hammasi suv ostidagidek eshitiladi. Balans o'lchab sozlangan (musiqa va effektlar ~ -24 dB), quloq bilan tekshirilmagan.

GDD dan farqlar: keyingi to'lqinga o'tish (transfer) va cutback hali yo'q (taxta triklari M5 da qo'shildi). To'lqin uzaytirildi: `peakSpacing` 1600; bitta to'lqin 35–46 soniya davom etadi. CPU/GPU farqi shu sababli 0.94 cm (talab: 2 cm).

**M4 — kod va testlar tayyor, ko'rinishni foydalanuvchi baholaydi (2026-12-22).** Taqqoslash: [`reference/compare_m4.jpg`](reference/compare_m4.jpg)

| "7 sehr" bandi | Holat |
|---|---|
| 1. Devordek yuza, kichik odam | M1 dan beri bor |
| 2. Labdan o'tayotgan yashil yorug'lik | tolali, quyosh tomonda kuchliroq |
| 3. Siqilish → ochiq ufq | tog'lar, bulutlar va orolchalar bilan kuchaydi |
| 5. Hajmli sepki va cho'qqidagi tuman | taxta sepkisi, cho'qqi tumani, lab zarbasi, oq suv bug'i |
| 7. Past iliq quyosh, motion blur | HDR, bloom, motion blur, iliq rang, linzada tomchilar |

(4 va 6-bandlar ritm va ovozga tegishli, ular M3 da bajarilgan.) Qo'shimcha: sörfer soyasi suvda, qirg'oq ko'pigi, yangi sörfer va taxta shakli.

| Mezon | Talab | Natija |
|---|---|---|
| RTX 3060, High, 1080p | ≤ 16.6 ms | mediana 2.8 ms, p99 3.5 ms; jonli o'yinda 130 FPS |
| Intel UHD, Low, 1080p oyna | ≤ 33 ms | mediana 7.1 ms, p99 8.5 ms; jonli o'yinda 75 FPS |
| Intel UHD, Medium | — | mediana 17.3 ms |
| Yangi yuklanadigan fayllar | jami < 25 MB | 1.3 MB |

Topilgan eski xato: uchishdan keyin iz lentasi (0,0,0) nuqtaga cho'zilib, ekranda oq chiziq chiqarardi; tuzatildi va test yozildi.

Reference'dan qolgan farqlar: sörfer hali rig qilinmagan (M5); motion blur kamera harakatidan hisoblanadi, suvning o'z tezligi hisobga olinmaydi; bulutlar va soyalar bitta quyosh holati uchun oldindan hisoblangan, boshqa kun vaqti uchun `tools/bake` ni qayta ishlatish kerak; tog' xaritasi har 6.1 km da takrorlanadi.

**M5 — kod va testlar tayyor, animatsiyani foydalanuvchi baholaydi (2026-12-22).** Suratlar: [`reference/animations_m5.jpg`](reference/animations_m5.jpg)

Yangi skinned sörfer (25 suyak), kalit pozalar + inersiya + IK, 4 xil grab, taxtani aylantirish (`K`) va qo'lda ushlash (`L`), barrelda qo'l devorda, yangi tana bilan ragdoll. Kamera yaqinlashdi, uchishda yon tomondan ko'rsatadi. Iz lentasi endi botiq devorga yopishadi.

| Mezon | Talab | Natija |
|---|---|---|
| Pozalar orasida keskin sakrash yo'q | bo'g'im tezligi < 30 m/s, yiqilishdan tashqari | bot va 2 xil tasodifiy tugmalar, har biri 75 s: o'tdi (tuzatishdan oldin 149 m/s gacha) |
| Suyak uzunligi | o'zgarmaydi | farq 0.02% |
| RTX 3060, High, 1080p | ≤ 16.6 ms | mediana 3.0 ms, p99 3.5 ms; jonli o'yinda 127 FPS |
| Intel UHD, Low, 1080p oyna | ≤ 33 ms | mediana 7.8 ms, p99 8.8 ms; jonli o'yinda 75 FPS |

Qolgan farqlar: yuz mimikasi va barmoqlar harakati yo'q; suvdan qayta turish alohida animatsiya emas (taxtada yotgan holatdan sakrab turadi); cutback va transfer hali yo'q.

**Katta yangilanish: ochiq dunyo va realizm — kod va testlar tayyor, tuyg'usini foydalanuvchi baholaydi (2026-12-22).** M6 to'liq, M7 ning HUD, menyu va sozlamalar qismi, M9 ning preset va profiling qismi shu ishga kirdi.

| Soha | Oldin | Endi |
|---|---|---|
| Harakat | Bitta cheksiz to'lqin ustida | 6 × 6 km ko'rfaz, istalgan yo'nalishda eshish, suzish, sho'ng'ish |
| To'lqinlar | Bitta shakl | 6 surf joyi va ochiq suv, 1–13 m, to'plamlar, turli yo'nalish va bosqichlar |
| Sörfer | Protsedural tana | MakeHuman (CC0) tanasi, soch, teri, short; suzish va sho'ng'ish pozalari |
| Dunyo | Takrorlanuvchi tog' | Eroziyali orol, orolchalar, 2700 skaner qoya, palma va o'rmon, chag'alaylar |
| Yorug'lik | Bitta quyosh holati | Harakatlanuvchi quyosh, yangilanib turadigan bulutlar, tuman |
| Ovoz | Sintez + bitta trek | CC0 yozuvlar, fazoviy zarbalar, holatga qarab aralashadigan 6 qatlamli original musiqa |
| HUD | Ball va tezlik | Kompas (to'lqin va joylar), muvozanat, nafas, dengiz holati, maslahatlar |

**Ikkinchi yangilanish: o'yin jarayoni, tasvir va interfeys (2026-12-22).** Kod va testlar tayyor, tuyg'usini foydalanuvchi baholaydi.

| Soha | Oldin | Endi |
|---|---|---|
| Harakat | Turish, pump va nafas qo'lda | O'zi turadi, bitta tugma bilan sakraydi, `Shift` tezlatadi, nafas yo'q |
| To'lqinlar | 6 joy, uzoq kutish | 20 joy, markazda ko'proq; ketma-ket, 1–14 m balandlikda; xarita o'lchami o'zgarmagan |
| Ko'pik | Devorda oq chiziqlar, keskin chekkalar | O'rtacha 2 baravar kam, dog'-dog' bo'lib so'nadi |
| Kamera | Bir nechta ko'rinish, g'ildirak | Bitta avtomatik kamera |
| Interfeys | O'zbekcha sarlavha, kompas, nafas | Bosh menyu, pauza, sozlamalar, saqlash; ingliz va rus |
| Unumdorlik (jonli) | 114 / 57 FPS | 144 / 64–66 FPS (RTX 3060 / Intel UHD) |

**Uchinchi yangilanish: tezlik, adrenalin va uzluksiz sörfing (2026-12-23).** Kod va testlar tayyor, tuyg'usini foydalanuvchi baholaydi.

| Soha | Oldin | Endi |
|---|---|---|
| To'lqinlar | Markazda 350 m ichida o'rtacha 1.7 qator (> 3 m) | 3.2–3.3 qator; bo'sh payt 13–18 % dan 1–2 % ga tushdi; gigantlar 18.5 m gacha; xarita o'lchami o'zgarmagan |
| Ritm | Uzoq suzish | O'rtacha har 3.4–3.8 s da sakrash, 2.1–2.2 s havoda |
| Triklar | Spin, salto, grab, board spin, board hold | + kikflip, shove-it, Big Air; katta to'lqinda ball bonusi |
| Barrel | Deyarli o'tib bo'lmasdi | Lab yonidan kirilsa 5 tadan 5 tasida chiqiladi, 2–3 s ichkarida |
| Vaqt va ob-havo | Bitta kunduz | 12 daqiqalik kun: tong, kunduz, shom, oydin tun, bioluminessensiya; bo'ron, yomg'ir, chaqmoq |
| Interfeys | km/h, bitta maslahat | Tezlik raqami yo'q; vaziyatga mos tugmalar, katta to'lqin strelkasi |
| Nom | Eski nom | Overcrest (28-dekabrdan: Feeling the Swell) |

**To'rtinchi yangilanish: Low Sun darajasi (2026-12-24).** Tahlil va reja: `LOW_SUN_STUDY.md`. Temporal upscaling, ko'z moslashuvi, yaqin kamera, past quyosh va oy kompozitsiyasi, 28 daqiqalik kun, 12 missiya, raqib, tanga, do'kon.

**Beshinchi yangilanish (2026-12-24).** Aniq personaj (portret qatlami), kechikuvchi jonli kamera, kuchli va ko'ndalang to'lqinlar, uzoq parvoz, linzadagi suv, odam ovozi va hissiyot, do'konda tasdiqlash va ko'nikmalar, videokarta tanlovi, suvdagi chaqnoq quyosh aksi, yaxshiroq past grafika. Keyinga qoldirildi: yangi musiqa.

Hali yo'q: hikoya, onlayn o'yin, sörferning yuz mimikasi.

## Birinchi uch bosqich tafsiloti

### M0
1. Git, `.gitignore`, paketlar, lint, test.
2. Fixed-step loop va interpolatsiya; input (klaviatura + gamepad).
3. Debug: FPS, ms grafigi, erkin kamera, vaqtni to'xtatish, parametr sliderlari.

### M1
1. Profil egri chiziqlari: silliq → tik → lab → barrel.
2. `b(x, t)` bilan sinishning cho'qqi bo'ylab siljishi.
3. GLSL nusxasi va parity test.
4. To'lqinlar seriyasi, Gerstner detallar, uzoq suv.
5. Bazaviy rang, Fresnel, qalinlik yorug'ligi.
6. Reference kadrlari bilan bir xil burchakdan taqqoslash.

### M2
1. Yuza bo'ylab harakat, egilish, tezlik modeli.
2. Pump va power zone.
3. Kamera: kechikish, FOV, ufq qiyshayishi, yuzaga kirib ketmaslik.
4. Avtomatik "bot" yurishi — regressiya testi uchun.

## Tayyor hisoblash (Definition of Done)

Kod modulli va tiplangan · testlar o'tgan · konsolda xato yo'q · FPS byudjetda · mexanika GDD'da yangilangan · Git commit qilingan.

## Browser fazasidan UE5'ga o'tish sharti

M10 yopilgan, barcha sozlangan qiymatlar `data/` dan eksport qilingan, har spot uchun etalon video va skrinshotlar olingan.

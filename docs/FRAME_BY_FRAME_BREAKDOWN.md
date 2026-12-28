# FRAME BY FRAME BREAKDOWN

Belgilar: ✅ ko'rinadi, 🔶 xulosa, ❓ noma'lum. Vaqt aniqligi: 1, 4, 6, 8-sakrashlar ±0.1 s (0.1 s qadamda ko'rilgan), qolganlari ±0.5 s. Trik nomlari — bizning talqinimiz.

Kadrlar (boshqa o'yinniki, shuning uchun repozitoriyga kiritilmagan): `sheet00–09.jpg` (0.5 s qadam) va `dense_a–d.jpg` (0.1 s qadam).

## 1. Gameplay segmentlari

Har segmentda umumiy obyektlar: sörfer, qizil-oq taxta, okean, osmon, bulutlar. Ustunda faqat qo'shimchalari yozilgan. Ovoz ustuni spektr o'lchoviga asoslangan 🔶.

| # | Vaqt | Sahna | Voqea va o'yinchi harakati | Kamera | Animatsiya | Obyektlar | Ovoz | VFX | Kod |
|---|---|---|---|---|---|---|---|---|---|
| 1a | 0.0–1.7 | Ulkan yuza, quyosh qarshida | Yuzadan pastga tushib, burilib labga chiqadi | Past, orqada | Yotib burilish → cho'kkalash | Chapda tog', uzoqda barrel | Kuchli suv shovqini | Ko'pik yo'li, uzun soya | R, B |
| 1b | 1.8–3.6 | Transfer | Labdan uchadi, vertikal aylanadi | Ko'tariladi, ufq ochiladi | Aylanish + grab | Uzoq orol | Yuqori chastota pasayadi | Lab portlashi, tuman | L, A |
| 2a | 3.7–7.6 | Keyingi to'lqin | Qo'nadi, tezlanadi, bottom turn | Qayta pasayadi, o'ngga buriladi | Amortizatsiya, qo'l suvda | O'ngda tepalik | Zarba, keyin shovqin | Katta sepki, linza tomchilari | D, R, B |
| 2b | ~7.8–10.0 | Transfer | Uchish, aylanish, tik qo'nish | Ufq markazda | Oyoq cho'zilgan → qo'l yoyish | Orolchalar | Pasayish | Lab ustida uzun tuman | L, A |
| 3a | 10.0–12.0 | Quyosh yo'li | Qisqa tezlanish, tik yuzaga | Quyoshga qaraydi | Chuqur egilish | — | Zarba (−15 dB) | Yaltiroq yo'l | D, R |
| 3b | ~12.2–14.0 | Transfer | Kompakt aylanish | Orqada | Tuck | 3 orolcha | Pasayish | Tomchilar izi | L, A |
| 4a | 14.0–17.3 | Barrel yonida | Uzoq bottom turn, qulayotgan labga yo'naladi | To'lqin bo'ylab | Qo'l bilan muvozanat | Ochiq barrel | O'sib boradi | Ichki yashil yorug'lik | D, B, W |
| 4b | 17.4–19.4 | Air-to-face | Qulayotgan lab ustidan old tomonga qaytadi | Yuqoridan, qirg'oqqa buriladi | Tekis aylanish + grab | To'lqin tepadan | Past chastota saqlanadi (barrel) | Lab "sharshara", portlash | L, A, W |
| 5a | 19.5–21.7 | Qirg'oq oldi | 180° burilib to'lqinga qaytadi | Yon tomondan | Yotib carve | Yashil tog'lar | Zarba, sepki | Sepkida kamalak rangi | D, B |
| 5b | ~21.8–23.9 | Transfer | Teskari holatda aylanadi | Orqada | Flip (taxta boshdan yuqori) | Orolchalar | Pasayish | Shamol tumani | L, A |
| 6a | 24.0–26.7 | Quyoshga qarshi | Zig-zag carve, tik chiqish | Past | Chap/o'ng carve | Tog' chapda | Shovqin | Ikki tomonlama sepki | D, R, B |
| 6b | 26.8–28.7 | Signature trik | Taxtani qo'lda ushlab uchadi, oyoq ostiga qaytaradi | Siluet quyosh oldida | Board hold (27.4–28.1) → catch (28.2–28.3) | Taxta alohida | Pasayish, so'ng zarba | Quyosh nurlari | L, A, T |
| 7a | 28.8–32.1 | O'sayotgan to'lqin | Uzoq tezlanish, barrel chetiga | To'lqin devordek | Past stoyka | Yupqa yorug' lab | Shovqin | Eng yorqin SSS | D, R, W |
| 7b | ~32.2–34.0 | Transfer | Aylanib ko'pikli suvga qo'nadi | Yuqori | Grab | Ko'pik maydoni | Pasayish | Zich ko'pik | L, A |
| 8a | 34.0–38.1 | Ko'pik → to'lqin | Ikki marta kuchli carve | Yaqinroq | Carve | Barrel ichi | Zarba | Ulkan sepki | D, B, W |
| 8b | 38.2–40.2 | Board spin | Taxta oyoq ostida aylanadi va ushlanadi | Orqada | Sakrash → spin (38.7–39.5) → catch (39.6) | Taxta alohida | Pasayish | Linza tomchilari | L, A, T |
| 9a | 40.3–43.2 | Barrel tomonga | Uzoq bottom turn, barrel oldidan ko'tariladi | To'lqin bo'ylab | Egilish | Barrel, tog'lar | O'sadi | Ko'pik to'rlari | D, B, W |
| 9b | ~43.3–44.8 | Air-to-face | Past uchish, old tomonga qaytish | Lab ustidan | Grab | Lab tepadan | Past chastota kuchli | Labning eng yaqin plani | L, A, W |
| 10a | 45.0–48.7 | Qirg'oq bo'ylab | Uzun carve, tog' yonidan to'lqinga | Yon, ufq qiyshaygan | Qo'l suvda | Tog' panoramasi | Keng polosali | Sepki "devor" | D, R, B |
| 10b | ~48.8–50.9 | Transfer | Quyosh oldida aylanish | Siluet | Vertikal aylanish | Orol | Pasayish | Tuman | L, A |
| 11a | 51.0–53.2 | Tez sikl | Zarbli qo'nish, tik chiqish | Past | Cho'kkalash | — | Eng kuchli zarba (−15.1 dB) | Sepki | D, B |
| 11b | ~53.3–55.3 | Transfer | Teskari aylanish, qo'l yoyib qo'nish | Orqada | Flip | Orolchalar | Pasayish | Tuman | L, A |
| 12 | 55.3–56.2 | Yakun | Ko'pikda tekis yurish, video tugaydi | Orqada-tepada | Bo'sh stoyka | Tog', qirg'oq to'lqini | Zarba | Ko'pik to'ri | D, R |

## 2. Har bir kodni qanday yaratamiz

| Kod | Moment | Browser versiya | Unreal Engine 5 |
|---|---|---|---|
| R | Yuzada yurish | Analitik yuza + tangent tezlik; ko'pik izi uchun ribbon mesh | C++ MovementComponent, xuddi shu yuza funksiyasi; Niagara ribbon |
| B | Bottom turn | Egilish → burilish radiusi; egilish × tezlik bo'yicha instanced sepki | Animation Blueprint lean BlendSpace; Niagara GPU sepki |
| L | Labdan uchish | Yuza normalidan ajralish tekshiruvi, "pop", zarrachalar portlashi, FOV +8° | Xuddi shu qoida C++ da; Niagara burst, Camera Modifier |
| A | Havo | Ballistik harakat + burchak tezligi boshqaruvi; audio low-pass | Custom movement mode; MetaSounds filtr parametri |
| T | Taxta ajraladigan trik | Taxta egri chiziq bo'ylab harakatlanadi, qo'l/oyoqqa IK bilan qaytadi | Montage + socket almashinuvi, Control Rig IK |
| D | Qo'nish | Burchak bo'yicha baholash, halqa sepki, kamera zarbasi, past zarba ovozi | Niagara burst, Camera Shake, MetaSounds |
| W | Barrel va lab | Parametrik profil (overhang bilan) vertex shader'da; qalinlikka bog'liq yorug'lik | World Position Offset yoki Vertex Animation; Single Layer Water / subsurface material |

## 3. O'lchangan ritm

| Uchish boshlanishi (s) | 1.8 | 7.8 | 12.2 | 17.4 | 21.8 | 26.8 | 32.2 | 38.2 | 43.3 | 48.8 | 53.3 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Oraliq (s) | — | 6.0 | 4.4 | 5.2 | 4.4 | 5.0 | 5.4 | 6.0 | 5.1 | 5.5 | 4.5 |

O'rtacha oraliq **~5.1 s**, eng aniq o'lchangan uchishlar **1.8–2.0 s**. Demak vaqtning taxminan 35–40% qismi havoda o'tadi. Bular gameplay sozlash uchun boshlang'ich maqsad qiymatlari.

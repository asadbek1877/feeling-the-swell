# UNREAL ENGINE 5 PLAN

Boshlanish sharti: browser versiyasi M10 dan o'tgan. Browser versiyasi — gameplay etaloni: **avval bir xil his, keyin yaxshiroq grafika.**

## 1. Texnologiyalar bahosi

| Texnologiya | Qaror | Qayerda / nega |
|---|---|---|
| Nanite | ✅ | Tog', qoya, o'simlik. Deformatsiyalanuvchi okean uchun emas |
| Lumen | ✅ | Orol, personaj, umumiy yorug'lik. Suv yorug'ligi materialda |
| Virtual Shadow Maps | ✅ | Tog' va sörfer soyasi |
| World Partition | ❌ boshida | Bitta ko'rfaz; spotlar uchun oddiy level streaming yetarli |
| Chaos Physics | ✅ cheklangan | Wipeout ragdoll va taxta; yurish — maxsus C++ |
| Animation Blueprints | ✅ | Yurish BlendSpace, trik montajlari |
| Control Rig | ✅ | Oyoq–taxta, qo'l–taxta va qo'l–suv IK |
| MetaHuman | ❌ standart holatda | Personaj ekranda kichik va stilizatsiyalangan; faqat yaqin cutscene kerak bo'lsa |
| Behavior Trees | ⏳ | Faqat raqib sörfer suvda paydo bo'lsa |
| Enhanced Input | ✅ | Klaviatura va gamepad |
| Niagara | ✅ | Sepki, tuman, lab portlashi, tomchilar |
| MetaSounds | ✅ | Tezlik/egilish/havo parametrlariga bog'liq audio |
| Sequencer | ✅ | Intro, bob oralig'i, final |

## 2. Eng muhim qism: okean

1. To'lqin profili va `b(x, t)` TypeScript'dan C++ ga ko'chiriladi; browser'dan eksport qilingan namuna nuqtalar bilan avtomatik test.
2. Material xuddi shu funksiyani World Position Offset'da ishlatadi; normallar analitik.
3. Engine'ning Water tizimi uzoq okean uchun baholanadi, barrel uchun maxsus mesh.
4. Suv materiali: Single Layer Water va subsurface variantlari yonma-yon sinovdan o'tadi.

## 3. Bosqichlar

| # | Ish | Chiqish mezoni |
|---|---|---|
| U0 | Loyiha, source control (LFS), versiyani qotirish | Bo'sh build yig'iladi |
| U1 | Okean funksiyasi va materiali | Parity test o'tadi |
| U2 | Movement component, kamera | Yozilgan bir xil input'da traektoriya browser'ga yaqin |
| U3 | Uchish, trik, ball | Barcha trik va qo'nish chegaralari mos |
| U4 | Personaj, Control Rig, animatsiya | Browser'dan yaxshiroq, input kechikishi oshmagan |
| U5 | Orol, osmon, yorug'lik, Niagara | Etalon kadrlar bilan taqqoslash |
| U6 | MetaSounds, UI (UMG), save | Funksional tenglik |
| U7 | Missiya, dialog, Sequencer | To'liq o'tish |
| U8 | Optimizatsiya, QA, paket | Maqsad FPS, crash yo'q |

## 4. Tenglik nazorat ro'yxati

Har element uchun: `Boshlanmagan → Ko'chirildi → Browser bilan solishtirildi → Yaxshilandi → Qabul qilindi`

- [ ] 5 spot · [ ] Personajlar · [ ] Yurish · [ ] Uchish · [ ] Barcha triklar · [ ] Qo'nish · [ ] Wipeout
- [ ] Kamera · [ ] Animatsiyalar · [ ] VFX · [ ] Audio · [ ] Musiqa
- [ ] Missiyalar · [ ] Dialog · [ ] Intro/final · [ ] UI/menyular · [ ] Save/load · [ ] Sozlamalar · [ ] Tillar

## 5. Uskuna haqida eslatma

Hozirgi kompyuter: i7-11800H, RTX 3060 Laptop, ~16 GB RAM. UE5'da ishlash mumkin, lekin RAM asosiy cheklov bo'lishi ehtimoli katta: shader kompilyatsiyasi va katta sahnalar uchun **32 GB tavsiya qilinadi**. U0 oldidan rasmiy talablar va diskdagi bo'sh joy tekshiriladi.

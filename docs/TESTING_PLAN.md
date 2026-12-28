# TESTING PLAN

## 1. Avtomatik testlar (`npm test`, ~10 s)

| Fayl | Tekshiruv |
|---|---|
| `ocean.test.ts` | Yuza uzluksiz, NaN yo'q, to'plamlar va seed takrorlanadi |
| `player.test.ts` | Hamma yo'nalishda eshish, `Shift`, o'zi turishi va o'tirishi, sakrash, sho'ng'ish, chegaralar, qoyalar (yiqilganda ham), taxtaga chiqish |
| `ride.test.ts` | To'lqin ustida yurish, uchish, to'lqindan to'lqinga o'tish, yiqilish; sörfer hech qachon kadrdan chiqmaydi |
| `character.test.ts` | Bo'g'imlar sakramaydi, suyak uzunligi o'zgarmaydi |
| `rules.test.ts` | Ball, kombo, takror jarimasi, to'lqin kelish vaqti, sifatni avtomatik tanlash |
| `texts.test.ts` | Ikki tilda matnlar to'liq; boshlash joyi har doim topiladi |
| `soundtrack.test.ts` | Vaziyatga mos trek, avj cheksiz davom etmasligi, taktlar tartibi |
| `loop.test.ts` | Qat'iy qadam har xil FPS da bir xil |
| `soak.test.ts` | Bot 6 ta surf joyining har birida 3 daqiqa: to'lqin tutadi, hech qayerda tiqilib qolmaydi |

| `career.test.ts` | Har missiyani bot yutadi, birinchisidan boshqasini hech narsa qilmasdan yutib bo'lmaydi; raqib, tanga, do'kon, ko'nikmalar |
| `emotion.test.ts` | Yiqilganda qichqiradi, bo'rondan keyin titraydi va tinchlanadi, tinmay gapirmaydi |
| `company.test.ts` | Boshqa sörferlar: yaqinda yuradi, turib qolmaydi, trik qiladi, urilmaydi; yon to'lqinlar ikki tomondan kelib o'yinchiga yetadi, qirg'oqda bezovta qilmaydi; arkalar ochiq |
| `space.test.ts` | Tovush chapdami, o'ngdami; bosh burilganda ham |
| `quality.test.ts`, `pacer.test.ts` | Avtomatik sifat 200 yoki 60 FPS ni saqlaydi; kadr vaqti tekis va yo'qolmaydi |
| `climate.test.ts` | Kun uzunligi, past quyosh vaqti, quyosh va oy sakramasligi |

## 2. Brauzer testlari (`npx playwright test`)

Chrome'da haqiqiy klaviatura bilan: GPU va CPU suvi farqi < 2 cm; menyu → harakat → sho'ng'ish → pauza → Restart → bosh menyu; til va sozlamalar qayta yuklashdan keyin saqlanadi, sahifalar 1280 × 720 ga sig'adi; to'lqinda uchish, taxtani aylantirish, qo'nish, ball va Restart; missiya, natija oynasi, tanga, do'kon (bosish sotib olmaydi, tugma oladi); Kai bilan poyga; sozlamalar qatorlari «Назад» tugmasini yopmaydi; ovoz bor va buzilmaydi; menyudan o'yinga o'tganda trek takt ustida almashadi; to'rtala grafika preseti xatosiz chizadi. Qo'lda tekshirilmagan: Edge, Firefox, Safari va gamepad.

## 3. Vizual taqqoslash

Bir xil burchakdan reference kadri va o'yin skrinshoti yonma-yon: **1.0, 17.0, 27.5, 32.0, 43.5, 46.0, 56.0 s**. Baho 1–5: masshtab, rang, yorug'lik, ko'pik, sepki, kompozitsiya. Maqsad: har biri ≥ 4.

## 4. Unumdorlik

| Profil | Uskuna | Maqsad |
|---|---|---|
| High, 1080p, V-Sync'siz | RTX 3060 Laptop | O'rtacha ≥ 200 FPS, p99 ≤ 12 ms |
| Ultra, 1080p | RTX 3060 Laptop | V-Sync'siz ~200 FPS, V-Sync bilan 144 |
| Low, 720–900p | Intel UHD | ≥ 30 FPS, imkon qadar 60 |

- 60 soniyalik takrorlanuvchi bot yurishi, bir xil seed.
- Xotira: 30 daqiqa sessiyada o'sish < 5%.
- Birinchi yuklash, spot almashtirish vaqti, kadr sakrashlari (> 33 ms) soni.
- FPS tushsa: avval profiler bilan sabab, keyin tuzatish, keyin qayta o'lchov.

## 5. Qo'lda tekshiruv

**Boshqaruv:** kechikish sezilmaydi; kamera yuzaga kirmaydi; ko'ngil aynitmaydi.
**Animatsiya:** oyoq taxtadan sirpanmaydi; trikdan keyin taxta joyiga qaytadi.
**Audio:** loop choklari eshitilmaydi; clipping yo'q; havoga o'tish silliq.
**Yorug'lik:** soya titramaydi; ko'pik takrorlanishi ko'zga tashlanmaydi.
**UI:** barcha ekranlar faqat klaviatura va faqat gamepad bilan boshqariladi; ikki tilda matn sig'adi.

## 6. Zavq testi (M3, M7, M10)

Kamida 3 kishi, yordamsiz 10 daqiqa. O'lchaymiz: birinchi toza uchishgacha vaqt (≤ 60 s), o'z xohishi bilan qayta boshlashlar soni, qaysi joyda chalg'igani. Savol: "Yana o'ynaysizmi, nega?"

## 7. Xato darajalari

| Daraja | Misol | Qoida |
|---|---|---|
| S1 | Crash, save yo'qolishi | Darhol, milestone yopilmaydi |
| S2 | O'tib bo'lmaydigan missiya, FPS qulashi | Milestone ichida |
| S3 | Vizual nuqson | Relizgacha |
| S4 | Mayda sayqal | Ro'yxatda |

## 8. Reliz ro'yxati

- [ ] S1 va S2 yo'q · [ ] Barcha testlar yashil · [ ] Hikoya to'liq o'tildi
- [ ] Unumdorlik maqsadlari o'lchandi · [ ] Asset litsenziyalari tekshirildi · [ ] Zavq testi o'tkazildi

UE5 versiyasi uchun shu reja + `UNREAL_ENGINE_PLAN.md` dagi tenglik ro'yxati qo'llanadi.

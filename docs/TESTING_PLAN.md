# TESTING PLAN

## 1. Avtomatik testlar (har commit)

| Soha | Tekshiruv |
|---|---|
| To'lqin | TS va GLSL natijasi farqi < 2 cm; NaN yo'q; profil uzluksiz |
| Fizika | 30/60/144 FPS da bir xil input → bir xil traektoriya; energiya portlamaydi |
| Yuza | Bot 10 daqiqa yuradi, suv ostiga tushmaydi |
| Uchish | Etalon inputda 1.8–2.0 s |
| Qo'nish | 12° / 30° / 50° chegaralari |
| Ball | Kombo, takror jarimasi, chekka holatlar |
| Save | Yozish/o'qish, eski versiya migratsiyasi, buzilgan fayl |
| Ma'lumot | Barcha missiya, trik va tarjima kalitlari mavjud |

Testlar bir-biridan mustaqil guruhlarga bo'linadi va parallel ishlaydi. Uzoq soak test alohida ishga tushiriladi.

## 2. Brauzer testlari (har milestone)

Yuklanish → menyu → sessiya → natija → qayta yuklash; pauza va tab almashtirish; oynani o'lchamini o'zgartirish; gamepad ulash/uzish; konsolda xato yo'qligi. Brauzerlar: Chrome, Edge, Firefox; Safari — imkon bo'lsa.

## 3. Vizual taqqoslash

Bir xil burchakdan reference kadri va o'yin skrinshoti yonma-yon: **1.0, 17.0, 27.5, 32.0, 43.5, 46.0, 56.0 s**. Baho 1–5: masshtab, rang, yorug'lik, ko'pik, sepki, kompozitsiya. Maqsad: har biri ≥ 4.

## 4. Unumdorlik

| Profil | Uskuna | Maqsad |
|---|---|---|
| High, 1080p | RTX 3060 Laptop | O'rtacha 60 FPS, 1% low ≥ 50 |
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
**UI:** barcha ekranlar faqat klaviatura va faqat gamepad bilan boshqariladi; uch tilda matn sig'adi.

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

# REFERENCE ANALYSIS

**Manba:** loyiha papkasidagi yagona `.mp4` fayl. 56.2 s, 1920×1072, 60 FPS, H.264 (~6.6 Mbit/s), ovozi bor.

**Usul:** butun video 0.5 s qadam bilan (113 kadr), 4 ta sakrash 0.1 s qadam bilan yaqin planda ko'rildi. Ovoz quloq bilan eshitilmagan: faqat balandlik va chastota spektri o'lchandi.

**Belgilar**

| Belgi | Ma'nosi |
|---|---|
| ✅ | Kadrda ko'rinadi yoki o'lchangan |
| 🔶 | Kadrlardan chiqarilgan xulosa, ehtimoli yuqori |
| ❓ | Taxmin yoki reference'da umuman ko'rinmaydi |

## Qisqa xulosa

Bu — tropik orol yonidagi ochiq okeanda o'tadigan **uchinchi shaxs arcade sörfing o'yini**. O'yinchi ulkan to'lqin yuzasida tezlik oladi, labidan (lip) uchib chiqadi, havoda trik qiladi, suvga qo'nadi va to'xtamasdan keyingi to'lqinga boradi. 56 soniyada **11 ta sakrash** bor, ular orasida o'rtacha **~5.1 s** o'tadi. Yiqilish yoki to'xtash yo'q: asosiy tuyg'u — uzluksiz oqim (flow).

### Reference'da YO'Q narsalar

Menyu, HUD, ball, matn, dialog, NPC, missiya, inventar, interyer, piyoda yurish, save, yuklash ekrani, cutscene va syujet videoda **ko'rinmaydi** ❓. Bu bo'limlar bo'yicha `GAME_DESIGN_DOCUMENT.md` dagi hamma narsa reference tahlili emas, **bizning original taklifimiz**. O'yin nomi ham videoda ko'rsatilmagan.

## 1. Graphics & visual quality

| Yo'nalish | Kuzatuv | Holat |
|---|---|---|
| Uslub | Stilizatsiyalangan realizm: shakl va yorug'lik realistik, tekstura "bo'yoq bilan chizilgandek" yumshoq | ✅ |
| Suv rangi | Yuzada to'q ko'k-yashil, labga yaqin yupqa joyda yorqin firuza/yashil | ✅ |
| Subsurface scattering | Quyosh ortidan urganda lab ichidan yorishadi (31.5, 37.5, 43.5 s) | 🔶 haqiqiy SSS yoki qalinlikka bog'liq soxta rang |
| Ko'pik | To'lqin yuzasida vertikal ko'pik yo'llari, sayoz joyda to'rsimon ko'pik, qirg'oqda uzluksiz oq chiziq | ✅ |
| Sepki (spray) | Taxta ortida katta bulutsimon sepki; to'lqin cho'qqisidan shamolda uchayotgan tuman | ✅ |
| Quyosh | Past, iliq, bitta yo'nalishli manba. Suvda keng yaltiroq yo'l | ✅ |
| Soyalar | Sörfer va taxta soyasi suvga aniq tushadi; to'lqin o'z ostini qoraytiradi; bulut soyasiga o'xshash dog'lar | ✅ / bulut soyasi 🔶 |
| Reflections | Osmon rangining Fresnel aksi; aniq SSR belgisi ko'rinmaydi | 🔶 |
| Ambient occlusion | Tog' burmalarida qorong'ilik; texnikasi noma'lum | ❓ |
| Atmosfera | Ufqda iliq tuman, uzoq orollar och rangda | ✅ |
| Bulutlar | Hajmli ko'rinadigan "cauliflower" bulutlar; shakli video davomida deyarli o'zgarmaydi | ✅ / volumetrik ekani ❓ |
| Motion blur | Kuchli, ayniqsa kadr chetlaridagi suvda | ✅ |
| Lens effektlari | Kamera linzasida suv tomchilari, quyosh atrofida nurli porlash | ✅ |
| Depth of field | Aniq belgi yo'q | ❓ |
| Anti-aliasing | Yumshoq kontur, TAA'ga o'xshash; video siqilishi aniqlashga xalaqit beradi | ❓ |
| Color grading | Iliq yorug'lik + sovuq firuza soyalar; yuqori to'yinganlik | ✅ |

**Dvigatel:** kadrlardan ishonchli aniqlab bo'lmaydi ❓.

## 2. Gameplay & mechanics

Kuzatilgan sikl ✅:

1. **Tezlanish** — to'lqin oldidagi tekis suvda yoki yuzadan pastga.
2. **Bottom turn** — chuqur egilib burilish, katta sepki.
3. **Ko'tarilish** — yuza bo'ylab labga qarab.
4. **Uchish** — labdan otilib chiqish.
5. **Trik** — aylanish, flip, grab, taxtani qo'yib yuborish/aylantirish.
6. **Qo'nish** — zarba, sepki, tezlik saqlanadi.
7. Keyingi to'lqin.

Ikki xil uchish bor 🔶:

- **Transfer** (ko'pchiligi): to'lqin ustidan ochiq dengiz tomonga oshib o'tib, keyingi to'lqin oldiga qo'nish (masalan 1.8–3.6 s).
- **Air-to-face:** yana shu to'lqinning old tomoniga qaytib qo'nish (17.4–19.4 va 43.3–44.8 s).

O'rtacha 1.8–2.0 s uchish vaqti triklar uchun yetarli oyna beradi. Kontrollar, ball tizimi, muvaffaqiyatsizlik shartlari va checkpoint ko'rinmaydi ❓.

## 3. Physics & movement

| Element | Kuzatuv | Browser'da yechim |
|---|---|---|
| Harakat | Taxta suv yuzasiga yopishib yuradi, yo'nalish egilishga bog'liq | Analitik to'lqin yuzasida maxsus kontroller |
| Tezlik | Juda yuqori; taxminan 15–25 m/s 🔶 | Sozlanadigan max tezlik |
| Gravitatsiya | Uchish 1.8–2.0 s. Realistik g bilan bu ~5 m ko'tarilish; arcade'ga yaqin 🔶 | Uchishda alohida `airGravity` |
| Impuls | Lab qanchalik tik bo'lsa, uchish shunchalik baland | Tezlik vektori saqlanadi + kichik "pop" |
| Collision | Faqat suv ko'rinadi | Yuza funksiyasi bilan tekshiruv, to'liq fizika dvigateli shart emas |
| Taxta | Havoda tanadan ajralishi mumkin (27.4–28.2, 38.7–39.5 s) | Taxta alohida obyekt, trik paytida suyakdan ajraladi |
| Yurish / yugurish / cho'kkalash | Yo'q ❓ | Doiradan tashqarida (GDD'da qaror) |

To'lqin balandligi sörferga nisbatan taxminan **6–12 m** 🔶.

## 4. Characters & NPC

- Bitta personaj ✅: sportchi qomatli erkak, kalta sarg'ish soch, qora shorti, yalang'och yelka. Proporsiya realistik, biroz stilizatsiya.
- Taxta ✅: oq, uchlari qizil shortboard.
- Animatsiyalar ✅: chuqur cho'kkalash, qo'l bilan suvga tegish, muvozanat uchun qo'l yoyish, grab, flip, taxtani qo'lda ushlash, qo'nishda amortizatsiya.
- Pozalar orasida keskin sakrash ko'rinmaydi; blending sifatli 🔶.
- Yuz ifodasi ko'rinmaydi (personaj ekranda kichik). NPC va AI yo'q ❓.

## 5. Locations & environment

Bitta ochiq joy: **tropik ko'rfaz** ✅.

| Yo'nalish | Nima ko'rinadi | Vazifasi |
|---|---|---|
| Qirg'oq (chap/orqa) | Tik, qirrali yashil tog'lar, zich o'simlik, oq to'lqin chizig'i | Asosiy landmark |
| Qirg'oq (o'ng) | Past jigarrang tepalik, orqasida yashil tizma | Ikkinchi landmark |
| Ochiq dengiz | Ufq, 3 ta kichik uzoq orolcha, quyosh | "Dengiz tomon" belgisi |

Navigatsiya markersiz ishlaydi: tog' = qirg'oq, quyosh = ochiq dengiz, yorqin firuza lab = uchish joyi 🔶. Xona, mebel va interaktiv obyektlar yo'q ❓.

## 6. Camera & cinematography

- Uchinchi shaxs, sörfer orqasi va biroz tepasidan ✅. Personaj kadr balandligining ~8–12% qismi: **to'lqin bosh qahramon**.
- Keng FOV, taxminan 80–95° 🔶.
- Yuzada kamera pastda — to'lqin devordek ko'rinadi; uchishda ufq ochiladi ✅. Bu kontrast har siklda "siqilish → ozodlik" hissini beradi.
- Kamera sörferdan kechikib ergashadi, ufq burilishlarda biroz qiyshayadi ✅.
- Montaj kesimi topilmadi: 0.5 s qadamda harakat uzluksiz ✅.

## 7. Sound design & music

O'lchov natijalari (eshitilmagan):

| Holat | O'lchov | Talqin |
|---|---|---|
| Suvda | Keng polosali shovqin; 2–16 kHz kuchli | Taxta shovqini, sepki 🔶 |
| Havoda | 6–16 kHz har safar 10–20 dB pasayadi | Suv ovozi o'chib, shamol/bo'shliq qoladi 🔶 |
| Qo'nish | 20–500 Hz da keskin sakrash (10.0, 14.0, 28.5, 40.0, 51.0 s) | Past chastotali zarba 🔶 |

Bu ovozning gameplay bilan bevosita bog'langanini ko'rsatadi. Musiqa yoki ovozli replika bor-yo'qligini o'lchov bilan aniqlab bo'lmaydi ❓.

## 8. User experience

HUD butunlay yo'q ✅ — o'yinda yo'qmi yoki yozib olish uchun yashirilganmi, noma'lum ❓. Saboq: ekran toza bo'lishi kerak; HUD minimal va o'chiriladigan bo'ladi.

## Reference'ning "sehri": saqlab qolish shart bo'lgan 7 narsa

1. To'lqin masshtabi: devordek yuza, kichik odam.
2. Labdan o'tayotgan yashil yorug'lik.
3. Yuzadagi siqilish → uchishdagi ochiq ufq.
4. ~5 soniyalik uzluksiz ritm.
5. Ulkan, hajmli sepki va cho'qqidagi tuman.
6. Havoda jimlik, qo'nishda zarba.
7. Past iliq quyosh va motion blur.

## Mualliflik

Biz sifat va tuyg'uga yaqinlashamiz. O'yin nomi, personaj, model, tekstura va ovozlar original yoki tegishli litsenziyali bo'ladi; reference'dan asset olinmaydi.

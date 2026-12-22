# GAME DESIGN DOCUMENT

**Ishchi nom:** *Ko'k Devor* (vaqtincha, original).
**Janr:** uchinchi shaxs arcade sörfing, trik va flow.
**Platforma:** desktop browser → Unreal Engine 5 (Windows).

> **[REF]** — reference'dan olingan. **[YANGI]** — reference'da yo'q, bizning taklif; tasdiqlashingiz yoki o'zgartirishingiz mumkin.

## 1. Vision

O'yinchi har 5 soniyada bir marta ulkan devordan osmonga otilib chiqadi. Boshlash oson, mahorat chuqur. Ustunlar:

1. **To'lqin — bosh qahramon.** Kamera, yorug'lik va ovoz unga xizmat qiladi.
2. **Oqim uzilmaydi.** Xato jazosi qisqa, qayta boshlash 2 soniyadan kam.
3. **O'yinchi mahorati ko'rinadi.** Tezlik, vaqt va burchak natijani belgilaydi, tasodif emas.

## 2. Core loop

**Mikro (~5 s) [REF]:** tezlan → bottom turn → labga chiq → uch → trik → toza qo'n.
**Mezo (2–4 min) [YANGI]:** sessiya = to'lqinlar seriyasi, 3 ta vazifa, yakuniy baho.
**Makro [YANGI]:** spot ochish → yangi taxta va triklar → hikoya bobi → Katta To'lqin.

## 3. Boshqaruv [YANGI]

| Harakat | Klaviatura | Gamepad |
|---|---|---|
| Egilish / burilish | A D | Chap stik X |
| Tezlanish / sekinlash (vazn) | W S | Chap stik Y |
| Pump va uchish "pop"i | Space (bosib turib qo'yib yuborish) | A |
| Havoda aylanish | A D / W S | Chap stik |
| Grab (Indy; W — Nose, S — Tail, A/D — Method) | Space (havoda) | A |
| Board spin | K | Y |
| Board hold (signature) | L (bosib turish) | B |
| Kamera | Sichqoncha | O'ng stik |
| Pauza / tez qayta boshlash | Esc / R | Start / Select |

Tugmalar qayta sozlanadi.

## 4. Mexanikalar

### 4.1 Yurish
- Tezlik yuzadan tushishda ortadi, ko'tarilishda kamayadi. Maqsad oralig'i 12–25 m/s.
- Egilish burilish radiusini kamaytiradi, lekin ortiq egilish tezlikni yeydi.
- **Pump:** pastki nuqtada bosib, ko'tarilishda qo'yib yuborish tezlik beradi.
- **Power zone:** labga va barrelga yaqin joy kuchliroq, xavfliroq.

### 4.2 Uchish
- Balandlik = labdagi vertikal tezlik + pop aniqligi. Maqsad: 1.8–2.0 s [REF].
- **Transfer** — keyingi to'lqin oldiga; **air-to-face** — shu to'lqinga qaytish [REF].
- Uchishda yumshoq yordam: qo'nish nuqtasi suvga yaroqli joyga tortiladi (sozlamada o'chiriladi).

### 4.3 Triklar

| Trik | Asos | Baza ball |
|---|---|---|
| Spin 180/360/540/720 | [REF] aylanishlar | 100 har 180° |
| Flip | [REF] 22.5, 54.0 s | 300 |
| Grab (ushlab turish vaqti) | [REF] | 80/s |
| Board spin | [REF] 38.7–39.5 s | 400 |
| Board hold (signature) | [REF] 27.4–28.1 s | 600 |
| Barrel ride | [YANGI], barrel [REF] | 150/s |
| Cutback, floater | [YANGI] | 120 |

**Ball** = (baza × aylanish + uslub) × kombo × qo'nish sifati. Kombo tekis suvda 3 s dan ko'p sust yurilsa tugaydi. Bir xil trik takrorlansa qiymati kamayadi.

### 4.4 Qo'nish

| Natija | Taxta va yuza orasidagi burchak | Oqibat |
|---|---|---|
| Perfect | < 12° | ×1.5, tezlik +10% |
| Clean | 12–30° | ×1.0 |
| Sketchy | 30–50° | ×0.5, tezlik −30% |
| Wipeout | > 50° yoki trik tugamagan | Kombo yo'qoladi |

### 4.5 Yiqilish [YANGI]
Suv ostiga tushish → 1.5 s qisqa effekt → keyingi to'lqinga qaytish. Sessiyada 3 ta yiqilish = tugash (Free Surf rejimida cheksiz).

## 5. Rejimlar [YANGI]

- **Story** — boblar va missiyalar.
- **Free Surf** — cheksiz, reference tajribasiga eng yaqin.
- **Session** — 2 daqiqa, eng yuqori ball.
- **Tutorial** — 5 qadam, har biri amalda bajariladi.

## 6. Dunyo

Bitta uzluksiz ko'rfaz; spotlar vaqt, to'lqin va kamera yo'nalishi bilan farqlanadi.

| Spot | To'lqin | Yorug'lik | Vazifasi |
|---|---|---|---|
| 1. Sokin ko'rfaz | 2–3 m, sekin | Ertalab | Tutorial |
| 2. Yashil devorlar | 6–8 m, o'ng/chap | Past iliq quyosh | Reference sahnasi [REF] |
| 3. Rif | 5–7 m, uzun barrel | Tushki, tiniq suv | Barrel |
| 4. Bo'ron | 8–10 m, notekis | Kulrang, yomg'ir | Qiyinlik |
| 5. Katta To'lqin | 12–15 m | Quyosh botishi | Final |

## 7. Hikoya va personajlar [YANGI]

**Asosiy g'oya:** Sörfer bolaligida bobosi bilan ko'rgan, har necha yilda bir keladigan ulkan to'lqin — "Ko'k Devor" — yana yaqinlashmoqda. Orolga qaytib, unga tayyorlanadi.

| Personaj | Vazifa |
|---|---|
| Bosh qahramon | O'yinchi. Tashqi ko'rinishi original, reference personajining nusxasi emas |
| Murabbiy | Tutorial, radio orqali maslahat |
| Raqib | Session rekordlari, keyin ittifoqchi |
| Taxta ustasi | Taxta ochish va sozlash |

**Boblar:** 1. Qaytish → 2. Devorlar → 3. Rif → 4. Bo'ron → 5. Ko'k Devor. Har bobda 3 ta missiya, jami 15.

**Cinematic intro (~40 s):** tong, orol panoramasi → suv ostidan ko'tarilgan taxta → to'lqin cho'qqisi → kamera sörfer orqasiga silliq o'tadi va boshqaruv o'yinchiga beriladi (kesimsiz).

**Dialog:** sessiya oldidan qisqa portretli matn; o'yin paytida radio replika. Hech qachon o'yinni to'xtatmaydi.

## 8. Progressiya va inventar

- **Inventar = kvadrat (taxtalar to'plami):** 6 ta taxta; tezlik, burilish, barqarorlik ko'rsatkichlari.
- Missiya yulduzlari yangi taxta va triklarni ochadi. Pullik mexanika yo'q.
- **Save:** har sessiya oxirida avtomatik, 3 slot, eksport/import.

## 9. Doira qarori: piyoda yurish

Topshiriqdagi yurish, yugurish, sakrash, xonalar va mebel reference'da yo'q. **Tavsiya:** birinchi versiyada piyoda hub qilinmaydi; spot tanlash — kinematik 3D menyu. Sabab: piyoda hub alohida kontroller, interyerlar va NPC AI talab qiladi, reference tuyg'usiga esa hissa qo'shmaydi. Kerak bo'lsa, asosiy o'yin tayyor bo'lgach qo'shiladi.

## 10. UI/UX

- **HUD:** kombo va ball (faqat trik vaqtida), vazifa (kichik), tezlik chizig'i. To'liq o'chirish mumkin.
- **Ekranlar:** Title → Main menu → Spot tanlash → Kvadrat → Sessiya → Natija; Pause; Settings (grafika, ovoz, boshqaruv, qulaylik).
- **Qulaylik:** kamera silkinishi, motion blur va linza tomchilarini o'chirish; subtitr; rang ko'rlik uchun ranglar.
- **Tillar:** o'zbek, rus, ingliz (matnlar alohida fayllarda).

## 11. Audio

Qatlamlar: okean foni → taxta (tezlik va egilish) → sepki → to'lqin gumburi (masofa) → shamol (havoda) → zarba. Havoda suv qatlamlari low-pass orqali 200 ms da o'chadi [REF]. Musiqa kombo darajasiga qarab qatlam qo'shadi [YANGI].

## 12. Muvaffaqiyat mezonlari

- Yangi o'yinchi 60 soniyada birinchi toza uchishni bajaradi.
- Tajribali o'yinchi reference ritmini (~5 s sikl) 1 daqiqa ushlab tura oladi.
- 7 ta "sehr" elementi (REFERENCE_ANALYSIS) yonma-yon taqqoslashda mavjud.

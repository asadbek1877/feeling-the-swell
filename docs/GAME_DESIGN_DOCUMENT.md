# GAME DESIGN DOCUMENT

**Nom:** *Overcrest* — "cho'qqi ustidan": o'yinning asosiy harakati. Boshqa variantlar: Crestfire, Swellrush, Tidebolt.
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
| Harakat; to'lqinda devorga (tepaga) va pastga | W A S D | Chap stik |
| Tezroq | Shift | RT |
| Sakrash | Space | A |
| Sho'ng'ish; to'lqin devorida cho'kkalash | C (bosib turish) | B |
| Havoda aylanish, salto | A D, W S | Chap stik |
| Grab (Indy; W — Nose, S — Tail, A/D — Method) | E | X |
| Board spin / board hold | Q (bosish / ushlab turish) | Y |
| Kikflip / shove-it | Q + W yoki S / Q + A yoki D | Y + stik |
| Pauza / to'lqinlar oldiga qaytish / ovoz | Esc / R / M | Menu / View / — |

Oyoqqa turish va yiqilgandan keyin taxtaga chiqish avtomatik. Kamera bitta va avtomatik: ko'rinish almashtirish va masofani o'zgartirish yo'q.

## 4. Mexanikalar

### 4.1 Yurish
- Tezlik yuzadan tushishda ortadi, ko'tarilishda kamayadi. Ochiq suvda ~16.5 m/s, `Shift` bilan ~22 m/s, to'lqin devorida 30 m/s dan ortiq.
- Egilish burilish radiusini kamaytiradi, lekin ortiq egilish tezlikni yeydi.
- **Shift:** tezroq yuradi va tikroq ko'tariladi. Charchash va nafas yo'q.
- **Barrel:** labga yaqin joyda `S` bosib to'lqin yopguncha kutiladi, tugmalar qo'yib yuborilsa sörfer ichkarida o'zi turadi (2–3 s), `W` chiqaradi.

- **Hech qachon qotib turmaydi:** bo'sh turganda qo'lini suvga tekkizadi, sochini silkitadi, atrofga qaraydi, taxtada muvozanat o'ynaydi; `Shift` bilan pastga egilib, oyog'i va qo'li bilan taxtani haydaydi.

### 4.2 Uchish
- `Space` istalgan joyda sakratadi. Balandlik = labdagi vertikal tezlik + sakrash; to'lqin cho'qqisidan eng uzun parvozlar ~3.4 s. «Прыжок» ko'nikmasi uni yanada uzaytiradi.
- **Katta to'lqin tortadi:** gigant yaqinlashganda suv taxtani unga qarab sudraydi; ko'ndalang keladigan to'lqinlar tekis joyda ham tramplin beradi.
- **Transfer** — to'lqin cho'qqisidan oshib, keyingi to'lqin oldiga (qo'shimcha ball); **air-to-face** — shu to'lqinga qaytish [REF].
- Uchishda yumshoq yordam: qo'nish nuqtasi suvga yaroqli joyga tortiladi (sozlamada o'chiriladi).

### 4.3 Triklar

| Trik | Asos | Baza ball |
|---|---|---|
| Uchish | [REF] | 50 + 60 har soniya |
| Transfer | [REF] | 120 |
| Spin 180/360/540/720 | [REF] aylanishlar | 100 har 180° |
| Flip | [REF] 22.5, 54.0 s | 300 |
| Grab (ushlab turish vaqti) | [REF] | 80/s |
| Board spin | [REF] 38.7–39.5 s | 400 |
| Kikflip / shove-it | [YANGI] | 350 / 250 |
| Big Air (2.3 s dan uzoq uchish) | [YANGI] | 150 |
| Board hold (signature) | [REF] 27.4–28.1 s | 600 |
| Barrel ride | [YANGI], barrel [REF] | 150/s |
| Carve / cutback / snap | [YANGI] | 60 / 90 / 120 |
| To'lqinda yurish | [YANGI] | 1.2 har metr |

**Ball** = (baza × aylanish + uslub) × to'lqin bonusi × kombo × qo'nish sifati. To'lqin bonusi: 3 m gacha ×1, 11 m da ×2, eng ko'pi ×2.5. Kombo 9 s ichida yangi harakat bo'lmasa yoki yiqilganda tugaydi, eng ko'pi ×10. Bir xil trik takrorlansa qiymati kamayadi.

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

- **Missions** — 12 ta, har biri 60–80 s, 1–3 yulduz. Bitta yulduz keyingisini ochadi. Maqsadlar: to'lqinlar soni, ball, havodagi vaqt, sinish chetida yurish, triklar, barrel, kombo, raqib. Har missiyaning o'z joyi, soati va ob-havosi bor va u nurga qarab boshlanadi.
- **Raqib (Kai)** — o'yinchi bilan bir xil fizika va qoidada yuradi, yiqiladi ham. Uning triklari ballining bir qismigina hisoblanadi (`level`); har mag'lubiyatdan keyin bu ulush 12 % kamayadi, yutilgach tiklanadi.
- **Free ride** — cheksiz, reference tajribasiga eng yaqin. Atrofda sakkizta sörfer (qizlar va yigitlar) birga yuradi, trik qiladi, katta harakatingizni ko'rsa qichqiradi. Sozlamada o'chiriladi.
- **Keyinroq:** hikoya, 2–4 kishilik onlayn (server kerak).

## 6. Dunyo

Bitta uzluksiz ko'rfaz (6 × 6 km). Joylar orasida erkin eshib o'tiladi, chegara — tabiiy oqim va qirg'oq. Sonlar `data/spots.json` da.

| Spot | Turi | To'lqin |
|---|---|---|
| Oltin qum | qumli sohil | 1.3–2.4 m, yumshoq |
| Yashil burchak | qumli sohil | 1.5–2.8 m |
| Sharqiy burun | burun | 2.8–4.4 m, uzun yurish |
| G'arbiy rif | rif | 3.4–5.6 m, barrel |
| Bosh rif | rif | 5–8 m, uzun barrel [REF] |
| Gigantlar | ochiq dengiz | 14–18.5 m |
| Ochiq ko'rfaz, orollar orasi | sinmaydigan mavj | 0.9–3.6 m, turli yo'nalish |

## 7. Hikoya va personajlar [YANGI]

**Asosiy g'oya:** Sörfer bolaligida bobosi bilan ko'rgan, har necha yilda bir keladigan ulkan to'lqin yana yaqinlashmoqda. Orolga qaytib, unga tayyorlanadi.

| Personaj | Vazifa |
|---|---|
| Bosh qahramon | O'yinchi. Tashqi ko'rinishi original, reference personajining nusxasi emas |
| Murabbiy | Tutorial, radio orqali maslahat |
| Raqib | Session rekordlari, keyin ittifoqchi |
| Taxta ustasi | Taxta ochish va sozlash |

**Boblar:** 1. Qaytish → 2. Devorlar → 3. Rif → 4. Bo'ron → 5. Katta To'lqin. Har bobda 3 ta missiya, jami 15.

**Cinematic intro (~40 s):** tong, orol panoramasi → suv ostidan ko'tarilgan taxta → to'lqin cho'qqisi → kamera sörfer orqasiga silliq o'tadi va boshqaruv o'yinchiga beriladi (kesimsiz).

**Dialog:** sessiya oldidan qisqa portretli matn; o'yin paytida radio replika. Hech qachon o'yinni to'xtatmaydi.

## 8. Progressiya va inventar

- **Tanga:** har yangi yulduz uchun 60–300, takror bajarilsa beshdan biri, har 1000 ball uchun 1. Haqiqiy pul yo'q.
- **Do'kon:** bosish faqat tanlaydi va ko'rsatadi; pul yonidagi «Купить» yoki «Улучшить» tugmasi bosilgandagina yechiladi.
  - *Ko'rinish:* 6 ta taxta, 6 ta shorti; o'yinga ta'sir qilmaydi.
  - *Sörferning o'zi:* tezlik, muvozanat, sakrash, chaqqonlik; har biri 5 daraja (`data/shop.json`, `skills`). Har daraja `data/player.json` qiymatlarini foizga oshiradi.
- **Chet (edge):** sinayotgan joyga taxta uzunligicha yaqin yurilsa, vaqt sayin ball o'sadi; yiqilsa kuyadi.

## 9. Doira qarori: piyoda yurish

Topshiriqdagi yurish, yugurish, sakrash, xonalar va mebel reference'da yo'q. **Tavsiya:** birinchi versiyada piyoda hub qilinmaydi; spot tanlash — kinematik 3D menyu. Sabab: piyoda hub alohida kontroller, interyerlar va NPC AI talab qiladi, reference tuyg'usiga esa hissa qo'shmaydi. Kerak bo'lsa, asosiy o'yin tayyor bo'lgach qo'shiladi.

**Dengiz o'rtasi.** Qirg'oqdan uzoqda vaqti-vaqti bilan chapdan yoki o'ngdan yon to'lqin keladi va o'yinchini nishonga oladi: ustidan sakrash, tagidan sho'ng'ish yoki unga minish mumkin, qarab turgan suv ostida qoladi. Strelka uning tomonini ko'rsatadi, ovozi ham o'sha tomondan keladi.

**Qoya bog'lari.** 11 joyda arka, darvoza va ustunlar turibdi. Arka ostidan yoki qoya yonidan yaqin o'tish ball beradi, urilish yiqitadi.

**Barrelga yo'l.** To'lqin yopila boshlaganda «lazeyka» belgisi qayerdan kirishni ko'rsatadi. Ichkarida sörfer cho'kkalaydi va qo'lini suv devoriga tiqib boradi.

## 10. UI/UX

- **HUD:** ball va kombo; trik nomi; katta to'lqin strelkasi (balandligi va ball bonusi); pastda hozir ishlaydigan tugmalar (bosilgani yonadi, bir necha marta ishlatilgach yo'qoladi); vaziyatga mos bitta maslahat; barrelda va havoda qisqa holat. Tezlik, kompas, muvozanat va nafas ko'rsatkichi yo'q.
- **Ekranlar:** Main menu (Missions, Free ride, Surf shop, Settings, Controls, til) → o'yin; missiya oxirida natija oynasi (Next mission, Try again, All missions); Pause (Resume, Restart, Settings, Controls, Main menu); Settings (grafika, ovoz, o'yin).
- **Qulaylik:** kamera silkinishi, motion blur va linza tomchilarini o'chirish; subtitr; rang ko'rlik uchun ranglar.
- **Tillar:** faqat ingliz va rus (`src/i18n/strings.ts`). Tarjimasi yo'q matn kompilyatsiya bo'lmaydi.
- **Saqlash:** sozlamalar, rekordlar va oxirgi o'yin brauzer xotirasida (`src/game/save.ts`).

## 11. Audio

**Fazoviy ovoz.** Har tovushning dunyoda o'z joyi bor: to'lqin, chag'alay, boshqa sörfer va qoyadagi ko'pik qayerda bo'lsa, o'sha tomondan eshitiladi va kamera burilganda joyida qoladi. Quloqchin uchun HRTF; bu Dolby Atmos litsenziyasi emas, lekin vazifasi o'sha. Shamol tezlik bilan kuchayadi va shamolga qaragan quloqda balandroq. Barrel ichida dengiz, ovoz va musiqa birga g'or aks-sadosini oladi; qichqiriq, zarba va gigant to'lqin paytida musiqa pasayadi; olqish va qo'ng'iroqlar takt ustiga tushadi.

**Sörferning ovozi** (`game/emotion.ts`): qo'rquv, quvonch, charchoq va larza hodisalardan ko'tariladi va o'zi so'nadi. Ulardan ovoz (qichqiriq, «no!», kulgi, hansirash, yo'tal, chuqur nafas), kamera titrashi va ekran chetidagi yurak urishi birga chiqadi. Bo'rondan chiqqanda titroq va chuqur nafas. Bir xil trik har safar qichqirtirmaydi: kattaroq bo'lishi yoki vaqt o'tishi kerak. Har ovozning bir necha yozuvi bor, ketma-ket takrorlanmaydi.

Bo'ronda shamol, yomg'ir va chaqmoqdan keyin momaqaldiroq. Gigant to'lqin oldida past gumbur kuchayadi, musiqaning basi yig'iladi va qo'nishda qaytadi; og'ir zarbada musiqa bir lahza pasayadi.

Qatlamlar: okean foni → taxta (tezlik va egilish) → sepki → to'lqin gumburi (masofa) → shamol (havoda) → zarba. Havoda suv qatlamlari low-pass orqali 200 ms da o'chadi [REF]. Musiqa kombo darajasiga qarab qatlam qo'shadi [YANGI].

## 12. Muvaffaqiyat mezonlari

- Yangi o'yinchi 60 soniyada birinchi toza uchishni bajaradi.
- Tajribali o'yinchi reference ritmini (~5 s sikl) 1 daqiqa ushlab tura oladi.
- 7 ta "sehr" elementi (REFERENCE_ANALYSIS) yonma-yon taqqoslashda mavjud.

# Low Sun tahlili va Feeling the Swell rejasi

Manba: foydalanuvchi bergan o'yin videosi (24 s, 1920 × 1080) va o'yinning ochiq sahifasidagi kod. Kod va fayllar ko'chirilmagan, faqat usullar o'rganilgan.

## 1. U qanday yasalgan

| Soha | Low Sun | Feeling the Swell (24-dekabrgacha) |
|---|---|---|
| Texnologiya | WebGPU, o'z dvigateli, kutubxonasiz | WebGL2, Three.js |
| Tiniqlik | Kichikroq chizadi, har kadr piksel ichida suriladi, oldingi kadrlar bilan yig'iladi (temporal upscaling) | To'liq o'lcham + MSAA |
| Yorug'lik | Bitta vaqt: past quyosh ro'parada. Yumshoq yorug'lik oldindan hisoblangan | Baland quyosh, to'yingan ranglar |
| Harakat xiraligi | Kuchi ekran chetida, o'rta qism tiniq | Butun ekran bo'ylab |
| Kamera | 3.1 m orqada, 1 m balandda, FOV 62–72°; burilishda yo'lga qaraydi | 7–11 m orqada, FOV 62–79° |
| Tana | Tayyor kliplar ustida prujinalar: avval bel, keyin yelka, oxirida qo'l | Kalit pozalar + prujinalar + IK |
| Dunyo | Tor yo'l, shuning uchun har metr batafsil | 6 × 6 km ochiq dengiz |
| Maqsad | 45 soniyalik poyga, ko'rinib turadigan raqib, taymer, rekord | Maqsadsiz erkin yurish |
| Raqib | O'yinchi bilan bir xil qoidada yuradi, tezligi o'yinchining eng yaxshi natijasiga moslanadi, ko'p yutqizilsa yengillashadi | Yo'q |
| Ball | Xavf uchun: yaqin o'tish, sirpanish; ketma-ketlik ko'paytiradi | Triklar, kombo |
| Qayta boshlash | Bitta tugma, darhol | R tugmasi |

## 2. Nega u yaxshiroq seziladi

1. Odam ekranning 40 foizini egallaydi, harakati va kiyimi ko'rinadi.
2. Yaqin yer tez oqadi: tezlik hissi raqamdan emas, shundan keladi.
3. Har soniyada qaror bor: burilish, mashina, raqib.
4. Yurish qisqa va natijasi aniq, shuning uchun "yana bir marta" degisi keladi.

## 3. OpenGame SDK

Brauzer o'yinlari uchun bepul joylashtirish, reyting jadvali, yutuqlar va taklif havolasi beradi (Apache-2.0). Grafika yoki fizikaga ta'siri yo'q, onlayn o'yin serverini ham bermaydi. Shuning uchun hozir ulanmadi; o'yin nashr qilinganda reyting va taklif uchun foydali.

## 4. Reja

Holat 2026-12-24: 1–6 bajarildi, 7 keyingi bosqich. Rejadan tashqari: kun 12 daqiqadan 28 daqiqaga uzaydi, quyosh va oy to'lqin bo'ylab, sörferning oldida turadi.

| # | Ish | Tekshirish |
|---|---|---|
| 1 | Temporal upscaling, MSAA o'rniga | Kadr narxi, etalon rasm bilan farq |
| 2 | Past iliq quyosh, bosiq ranglar, soyada ko'proq yorug'lik | Yonma-yon rasm |
| 3 | Yaqin kamera, xiralik faqat chetda | Kamera testlari, kadrdagi odam balandligi |
| 4 | Missiyalar: vaqt, maqsad, yulduz, natija oynasi | Har missiya bajariladigan bo'lishi |
| 5 | Raqib sörfer, kuchi o'yinchiga moslashadi | Botlar bilan yutish ulushi |
| 6 | Tanga, do'kon: taxta va shorti dizaynlari | Saqlash va qayta yuklash |
| 7 | Keyin: 2–4 kishilik onlayn (server kerak), WebGPU | Alohida bosqich |

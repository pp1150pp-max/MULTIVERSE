# ไอคอนเควสรายวัน: prompt เจนภาพกระดาษ (ก๊อปวางได้เลย)

เจ้าของเจนเองใน GPT (2026-11-29) ตอนนี้ปุ่มเมนู "เควสรายวัน" ใช้พื้นเปล่า + 📋 และหีบคะแนนใช้ 📦 / 🎁 เป็นของชั่วคราว

## วิธีเจน

- เปิดแชทใหม่ แนบ 3 ภาพเป็นตัวอย่างสไตล์:
  1. `public/assets/sprites/paper/ui/ico_daily.png` (กรอบไอคอนเมนูที่ต้องการ)
  2. `public/assets/sprites/paper/treasure/chest_closed.png`
  3. `art_templates/papercraft_maps/raw/ref/A1_heroes.png`
- เจนทีละภาพตามลำดับ **ในแชทเดียวกัน**
- เซฟไว้ที่ `art_templates/daily_quests/raw/` ตามชื่อไฟล์ของแต่ละข้อ
- เจนเสร็จบอกผม ผมจะตัดเข้าเกม

## ข้อ 1: ไอคอนเมนู → `ico_dquests.png`

```
The attached images show the papercraft art style of my game. The first image is a menu icon: use EXACTLY its round frame, its size inside the picture and its style.
Draw ONE new menu icon for DAILY QUESTS: inside the same round frame, a paper quest board: a small parchment checklist of layered cream paper with three rows, each row a little square with a green paper check mark (the last square still empty), a red paper ribbon pinned at the top and a small golden paper star at the lower right corner. Built from layered cut coloured paper and card with visible paper fibre, slightly uneven scissor-cut edges, small drop shadows between the layers, warm soft light from the upper left.
ONE single icon, centred, nothing cut off. Bold simple shapes that read at very small size. No text, no letters, no numbers, no hands, no character. Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadow on it, and no magenta or pink anywhere on the icon. Square image, at least 1024 x 1024.
```

## ข้อ 2: หีบ 100 คะแนน → `quest_chest_1.png`

```
Same papercraft style, but NO round frame. Draw ONE small closed reward chest of light brown card with simple BRONZE paper trims and a round bronze clasp, one small paper star on the front, in a slight three-quarter view like the attached treasure chest. ONE single object, centred, filling about 80 percent of the image. Bold simple shapes that read at very small size. No text, no numbers, no shadow on the ground. Background solid pure bright green (#00FF00), no bright green on the chest. Square image, at least 1024 x 1024.
```

## ข้อ 3: หีบ 200 คะแนน → `quest_chest_2.png`

```
Now the second reward chest, same style, same size, same view and same framing as the previous one, but clearly richer: deep blue card with SILVER paper trims, a blue paper gem on the clasp, two small paper stars. No text, no numbers. Background solid pure bright green (#00FF00), no bright green on the chest.
```

## ข้อ 4: หีบ 300 คะแนน → `quest_chest_3.png`

```
Now the third and best reward chest, same style, same view and same framing: dark red card with ornate GOLD paper trims and gold corner pieces, a golden paper star emblem on the lid, the lid slightly lifted with warm golden paper rays and tiny paper sparkles. Keep it compact so it still reads at very small size. No text, no numbers. Background solid pure bright green (#00FF00), no bright green on the chest.
```

---

## สำหรับผม: ตัดเข้าเกม

- ไอคอนเมนู: ลบพื้นแมเจนตา ย่อ 96×96 เซฟ `public/assets/sprites/paper/ui/ico_dquests.png` และสำเนาที่ `public/assets/sprites/ui/ico_dquests.png` · เพิ่ม `'ico_dquests'` ในรายการภาพกระดาษของ `src/client/img.ts` · เพิ่ม `'dquests'` ใน `ICON_IMAGES` / `ICON_IMAGE_NAME` และเปลี่ยน `CODE_ICON.dquests` เป็น `{ img: 'dquests' }` (`src/shared/menuLayout.ts`)
- หีบ: ตัดพื้นเขียว วางกลาง 128×128 เซฟ `public/assets/sprites/paper/ui/quest_chest_1.png` / `_2` / `_3` แล้วแทน 📦 / 🎁 ใน `src/client/dailyQuests.ts` (`chests`) ด้วย `<img>` ผ่าน `imgUrl()` · หีบที่ได้แล้วทำจางลง

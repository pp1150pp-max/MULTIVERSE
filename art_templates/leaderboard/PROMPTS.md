# อันดับ: prompt ภาพถ้วยรางวัลและเหรียญ (ChatGPT)

เจ้าของเลือกเมื่อ 2026-11-29: เจนเองใน GPT · ระหว่างที่ยังไม่มีภาพ เกมใช้อีโมจิ 🏆 (ปุ่มเมนู) และ 🥇🥈🥉 (อันดับ 1–3) ชั่วคราว

## วิธีเจน

- แนบภาพ 3 ภาพ: `public/assets/sprites/paper/ui/ico_daily.png`, `public/assets/sprites/paper/ui/ico_album.png` (ตัวอย่างปุ่มเมนูของเกม) และ `art_templates/papercraft_maps/raw/ref/A7_hub.png` (ตัวอย่างสไตล์กระดาษ)
- เซฟไฟล์ดิบเป็น `art_templates/leaderboard/raw/rank_icons.png` แล้วบอก Claude ให้ตัดและใส่เข้าเกม

## `rank_icons.png` (4 ชิ้นในแผ่นเดียว)

```
Generate a WIDE image: a sheet of exactly 4 separate game icons in ONE row of 4 equal columns, one icon centred in each cell, generous empty space around each, nothing touching or crossing into another cell. The first two attached images are round menu buttons of my game: copy their style exactly. The third attached image shows the papercraft art style of the game: layered cut coloured paper and card, visible paper fibre, slightly uneven scissor-cut edges, small drop shadows between the paper layers inside each piece, brass and gold paper trims, warm soft light from the upper left.
Icon 1: a round menu button with the SAME brass-framed paper ring, size and background disc as the attached buttons, with a golden paper trophy cup with two handles and a small star on it.
Icon 2: a first-place medal: a gold paper medallion with a laurel wreath and a small crown, hanging from a short red folded-paper ribbon.
Icon 3: a second-place medal of the SAME shape and size as icon 2, in silver paper with a blue ribbon, with a laurel wreath and two small stars.
Icon 4: a third-place medal of the SAME shape and size as icon 2, in bronze copper paper with a green ribbon, with a laurel wreath and one small star.
The medals must stay clear and readable when shrunk to 32 pixels: bold simple shapes, strong contrast. Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no cast shadows on the background. No text, no letters, no numbers, no labels, no grid lines. Do not use pink, magenta or purple on any icon.
```

ลำดับช่อง: `ico_rank` (ปุ่มเมนู), `rank_1`, `rank_2`, `rank_3`

## ตอนใส่เข้าเกม (Claude)

- ตัดเป็น `public/assets/sprites/paper/ui/ico_rank.png` (96 px) และ `rank_1..3.png` (64 px) ใต้ `public/assets/sprites/ui/`
- `src/shared/menuLayout.ts`: เพิ่ม `rank` ใน `ICON_IMAGES` / `ICON_IMAGE_NAME` แล้วเปลี่ยน `CODE_ICON.rank` เป็น `{ img: 'rank' }` · `src/client/img.ts`: เพิ่ม `ico_rank` ใน `PAPER_UI`
- `src/client/leaderboard.ts`: แทน `MEDALS` ด้วยภาพ (ผ่าน `imgUrl`)

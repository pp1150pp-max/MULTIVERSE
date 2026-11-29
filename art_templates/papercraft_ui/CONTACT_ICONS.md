# ไอคอน Facebook + Discord (ปุ่มแถวมุมขวาบน): ภาพกระดาษ

เจ้าของขอ 2026-11-29: ภาพแบบ art เกม · เจนด้วย Codex เฉพาะแผ่นกลมสีแบรนด์ + มาร์กขาว (ไม่มีกรอบ) แล้วเครื่องมือวางให้เต็มช่องในกรอบทอง `ico_blank` พอดี

- ภาพดิบ (ไม่ commit): `art_templates/papercraft_ui/raw/social_facebook.png`, `social_discord.png`
- ภาพอ้างอิงสไตล์: ปุ่ม `ico_news` และ `ico_album` (อย่าแนบกรอบเปล่า ตัวเจนจะวาดกรอบติดมา)
- ตัดเข้าเกม: `node tools/cut_social_icons.cjs [โฟลเดอร์ art_templates]` → `public/assets/sprites/paper/ui/ico_facebook.png`, `ico_discord.png` (96×96)

## Prompt

### STYLE BLOCK (put at the start of every prompt)

```
Style: papercraft. Everything is built from layered cut coloured paper and card, with visible paper fibre texture, slightly uneven scissor-cut edges, small soft drop shadows between the paper layers, and warm soft light from the upper left. NOT pixel art: no pixels, no pixel grid, no 16-bit sprite look. NOT a photo, NOT a glossy 3D render, NOT a flat vector logo, NOT anime painting. The attached images are round menu buttons of the same game. The new picture is only a flat insert that will later be placed inside such a button frame by code: copy ONLY their paper material, fibre texture, light direction and shadow softness. Do NOT draw the brass or gold frame, the four pointed studs, any ring or rim, the dark brown inner disc, or any of the symbols from the references. No text, no words, no numbers, no watermark.
```

### 1. `social_facebook.png`

References: the two listed above.

```
Generate a SQUARE image (1024x1024) containing ONE object only: a perfectly round disc cut from thick paper in Facebook blue (#1877F2), seen straight on with no perspective (a circle, not an oval), centred, its diameter about 85 percent of the image width. Glued flat on the middle of the disc is ONE white cut-paper Facebook logo mark: the bold lowercase letter "f" in the exact recognisable shape of the Facebook logo (rounded hooked top curving to the right, one straight horizontal crossbar, thick straight stem). The "f" is centred on the disc, upright, about 65 percent of the disc's height, completely inside the disc with blue paper all around it. The mark has a small soft drop shadow on the blue paper. Big bold simple shape that still reads at 40 pixels wide, so no small details and no decorations. This single "f" is the one exception to the no-text rule: no other letters. Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadow on the background. Do not use pink, magenta or purple on the disc or the mark.
```

Check: one disc and one white "f" only; no gold frame, ring or studs; the disc is a full circle, not cut off, magenta all around it; the blue is clearly Facebook blue; the "f" is centred and looks like the Facebook mark; background flat magenta; no paper confetti, sparkles or other extras.

### 2. `social_discord.png`

References: the two listed above. Also pass `OUT\papercraft_ui\raw\social_facebook.png` (item 1) as a third reference: both discs must be the same size, paper thickness and edge style. Copy nothing of its colour or "f".

```
Generate a SQUARE image (1024x1024) containing ONE object only: a perfectly round disc cut from thick paper in Discord blurple (#5865F2, a clear blue-indigo), seen straight on with no perspective (a circle, not an oval), centred, its diameter about 85 percent of the image width, the same size and paper edge as the blue disc in the third reference. Glued flat on the middle of the disc is ONE white cut-paper Discord logo mark: the mascot face shaped like a wide rounded game controller, in the exact recognisable shape of the Discord logo (wide rounded head, a shallow notch in the middle of the top edge between two small raised corners, two rounded lower side lobes with the bottom edge curving up between them) with two upright oval eyes cut out of the white paper so the blurple shows through. No mouth. The mark is centred on the disc, upright, about 68 percent of the disc's width, completely inside the disc with blurple paper all around it. The mark has a small soft drop shadow on the disc. Big bold simple shape that still reads at 40 pixels wide, so no small details and no decorations. No text or letters. Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadow on the background. The disc must stay blue-indigo: do not let it drift toward violet, purple, pink or magenta.
```

Check: one disc and one white Discord face with exactly two eyes; no speech bubble; no gold frame, ring or studs; the disc is a full circle with magenta all around it, same size as item 1; colour clearly blue-indigo and easy to tell apart from both the background and the Facebook blue; background flat magenta.

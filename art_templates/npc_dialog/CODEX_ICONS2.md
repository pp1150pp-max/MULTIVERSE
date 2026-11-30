# งานสำหรับ Codex: ไอคอน "ไปมิติอื่น" + "กลับ" (ไฟล์นี้ไฟล์เดียว ไม่ต้องอ่าน PROMPTS.md)

**ทำเฉพาะงานในไฟล์นี้** ห้ามเจนภาพอื่นจาก `PROMPTS.md` (ข้อ 0–3 เจนไปนานแล้ว ไม่ต้องทำซ้ำ)

ผลที่ต้องได้: 2 ไฟล์ในเกม
- `public/assets/sprites/paper/ui/npc_dialog/icon_portal.png`: ประตูมิติวงแหวน (ปุ่ม "ไปมิติอื่น" และแถว "ชั้น 2 — ท่าเรือมิติ" ในหน้าคุย The Seeker)
- `public/assets/sprites/paper/ui/npc_dialog/icon_back.png`: ลูกศรโค้งย้อน (ปุ่ม "กลับ")

## ขั้นตอน

1. เจนภาพ **1 ภาพ** ตาม prompt ข้างล่าง โดยแนบ 2 ไฟล์นี้เป็นแบบสไตล์ (ไอคอนปุ่มที่มีอยู่แล้ว ต้องเข้าชุดกัน):
   - `public/assets/sprites/paper/ui/npc_dialog/icon_story.png`
   - `public/assets/sprites/paper/ui/npc_dialog/icon_key.png`
2. เซฟภาพดิบเป็น `art_templates/npc_dialog/raw/answer_icons_2.png`
3. ตัดเข้าเกม: `node tools/cut_npc_dialog.cjs --icons2`
4. เปิดดู `icon_portal.png` และ `icon_back.png`: พื้นชมพูต้องหายหมด ไม่มีขอบชมพูค้าง วัตถุขนาดพอ ๆ กับ `icon_story.png`
5. commit เฉพาะ 2 ไฟล์ที่ตัดแล้ว (ไม่ commit ภาพดิบ)

## Prompt (ก๊อปทั้งก้อน)

```
Style: papercraft diorama. Everything is built from layered cut coloured paper and card, visible paper fibre, slightly uneven scissor-cut edges, small drop shadows between the paper layers, flat paper pieces joined like paper puppets, warm soft light from the upper left. NOT pixel art, NOT 3D render, NOT anime painting.
The two attached icons are from the same set: match EXACTLY their papercraft style, outline weight, colours and how much of the cell the object fills.
Generate a WIDE image (2:1): exactly 2 small papercraft icons side by side in a strict row of 2 equal cells, each centred in its own cell with clear empty space around it, nothing touching. Each icon is a simple, bold object made of a few layered paper pieces with a thin dark outline, readable when shown very small (32 pixels).
Left: a round magic portal gate: a ring of layered gold and teal paper with a swirling deep blue and violet paper vortex inside and three tiny paper stars flying out of it.
Right: a back arrow: a thick curved paper arrow of warm brown card with a gold paper edge, curving from right to left and pointing to the left.
Background ONE perfectly flat solid magenta (#FF00FF); do not use pink, magenta or purple on the icons (use deep blue and violet-blue only, never pinkish purple). No text, no numbers, no grid lines. No dialog window, no character, no scene.
```

# ไอคอนคำแนะนำตอนตายของโฮชิ: brief ให้ Codex เจน

เจ้าของสั่ง 2026-12-01: ตายแล้วโฮชิแนะนำวิธีเก่งขึ้น 1 ข้อพร้อมไอคอน (`HOSHI_TIPS` ใน `src/shared/hoshi.ts`, รายละเอียด `docs/systems/hoshi.md`)
ตอนนี้เกมใช้ไอคอนที่มีอยู่หรืออีโมจิแทนไปก่อน วางไฟล์จริงแล้วเกมเปลี่ยนให้เอง ไม่ต้องแก้โค้ด

## ที่ต้องได้

ไอคอน 10 ชิ้นใน **แผ่นเดียว** เรียง 5 ชิ้น × 2 แถว ตามลำดับนี้ (ซ้ายไปขวา บนลงล่าง)

| # | key | ความหมาย | ในภาพ |
|---|---|---|---|
| 1 | skills | มีแต้มสกิลเหลือ | ดาวสีทองเรืองแสงมีลูกศรขึ้นเล็ก ๆ |
| 2 | gear | หาอุปกรณ์ใหม่ | โล่กับดาบไขว้กันแบบใหม่เอี่ยม มีประกาย |
| 3 | forge | ตีบวก | ค้อนช่างตีเหล็กกับทั่ง มีประกายไฟ |
| 4 | party | ตั้งปาร์ตี้ | หัวตัวละคร 3 หัวชิดกัน (ไม่มีหน้าคนจริง) |
| 5 | potion | ซื้อยาเลือด | ขวดยาสีแดงมีจุกไม้ |
| 6 | sets | เซ็ตไอเทม | มงกุฎทองกับชิ้นเกราะ 3 ชิ้นเล็ก ๆ |
| 7 | dodge | แดชหลบท่า | รองเท้าบูตมีปีกกับเส้นลมพุ่ง |
| 8 | cards | เสียบการ์ด | การ์ด 2 ใบซ้อนกันมีอัญมณีกลาง |
| 9 | daily | เควสรายวัน | ม้วนกระดาษเควสกับเครื่องหมายถูก |
| 10 | auto | ตั้งค่า Auto | ฟันเฟืองกับคำว่า AUTO สั้น ๆ (หรือสัญลักษณ์เล่นซ้ำ) |

## วิธีเจน (Codex)

- เจน 1 ภาพ แนวนอน **1536×1024 (3:2)**
- **พื้นหลังสีม่วงแดงเรียบ #FF00FF** ห้ามโปร่งใส ห้ามมีเงาบนพื้น · บนไอคอนห้ามมีสีชมพู ม่วงแดง หรือม่วง (จะโดนตัดหาย)
- ไอคอนแต่ละชิ้นแยกกัน มีที่ว่างรอบตัว ไม่แตะกัน ขนาดเท่า ๆ กัน
- เซฟไฟล์ดิบเป็น `art_templates/mascot/raw/hoshi_tips.png` (ไฟล์ใน `raw/` ไม่ commit)

### Prompt

```
Style: papercraft diorama. Each icon is built from layered cut coloured paper and card, visible paper fibre texture, slightly uneven scissor-cut edges, small drop shadows between the paper layers, warm soft light from the upper left. NOT pixel art, NOT 3D render, NOT anime painting. Same style as the attached game art.
Generate a WIDE image (3:2): a sheet of 10 small game UI icons for a fantasy action RPG, in 2 rows of 5, evenly spaced, each icon the same size, simple bold shapes that stay readable when shown at 48 pixels, generous empty space around each icon, nothing overlapping or touching. Left to right, top row: (1) a glowing gold star with a small up arrow, (2) a brand-new shield and sword crossed with a sparkle, (3) a blacksmith hammer on an anvil with sparks, (4) three small round character heads side by side as a team (no detailed faces), (5) a red health potion bottle with a cork. Bottom row: (6) a gold crown with three small armour pieces, (7) a winged boot with speed lines, (8) two stacked game cards with a gem in the middle, (9) a quest scroll with a check mark, (10) a gear cog with a small looping arrow.
Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadows on the background, no text, no labels, no grid lines. Do NOT use pink, magenta or purple anywhere on the icons.
```

แนบภาพสไตล์ `art_templates/style_test/raw/style_5_papercraft.png` และไอคอนในเกมสัก 2 ชิ้น (`public/assets/sprites/paper/ui/ico_skills.png`, `ico_party.png`) ให้สีและความหนาเส้นเข้ากัน

## ตัดเข้าเกม

```
node tools/cut_mascot.cjs
node tools/cut_mascot.cjs game
```

ได้ `public/assets/sprites/paper/mascot/tip_<key>.png` กว้าง 128px (ในเกมแสดงประมาณ 52px หน้าข้อความคำแนะนำ) · ถ้าตัวตัดนับชิ้นผิดลำดับ ให้ดูใน `art_templates/mascot/cut/hoshi_tips_*.png` แล้วแก้ลำดับใน `TIP_ORDER` ของ `tools/cut_mascot.cjs`

# มาสคอต "โฮชิ" (Hoshi) ชุดนักเดินทาง: prompt สำหรับเจนใน ChatGPT

เจ้าของเลือกเมื่อ 2026-11-30: ภูติจิ๋วผู้หญิง **ข้อ 9 โฮชิ** แบบที่ **7 นักเดินทางสวมฮู้ด** (ที่มาดูใน `CONCEPTS.md`)
ใช้เป็นผู้ช่วยสอนเล่นในเกม: เด้งขึ้นตอนสอนเล่น แจ้งเตือน และประกาศกิจกรรม
ตอนนี้เป็นงานเอกสารอย่างเดียว ยังไม่เขียนโค้ด จะใส่ลงเกมหลังเจ้าของส่งภาพกลับมา
(ลูมิภูตแสงที่ทำไว้ก่อนหน้านี้ เจ้าของไม่ชอบ จึงเลิกใช้ ภาพเก่ายังอยู่ใน `raw/lumi_*.png`)

## ตัวละคร

| เรื่อง | รายละเอียด |
|---|---|
| ชื่อ | **โฮชิ (Hoshi)** |
| ชนิด | ภูติจิ๋วผู้หญิง ตัวสูงประมาณ 2–2.5 หัว (chibi) ลอยเหนือพื้นนิดหน่อย |
| ผม | ผมแฝดยาวสีเหลืองทอง (twin-tails) ติดกิ๊บรูปดาว |
| ชุด | ผ้าคลุมมีฮู้ดสีกรมท่า ด้านในผ้าคลุมเป็นท้องฟ้าดาว (ลายประตูมิติ) ปกติเปิดฮู้ดไว้ให้เห็นหน้าและผม |
| ของประจำตัว | โคมไฟดวงเล็ก ด้านในมีวงประตูมิติเรืองแสง |
| ลายประตูมิติ | วงกลมซ้อน 2–3 ชั้น ด้านในเป็นท้องฟ้าดาวสีกรมท่าเข้ม มีจุดดาวสีขาว อยู่ในโคมไฟและที่ซับในผ้าคลุม |
| นิสัย | ขยัน ชอบสอน ใจดี เรียกผู้เล่นว่า "นักเดินทาง" |

## วิธีเจน

- **เปิดแชทใหม่** แล้วเจนทุกข้อต่อกันในแชทนั้นตามลำดับ สไตล์และหน้าตาจะได้ตรงกัน
- **ข้อ 1 แนบ 2 ภาพ:**
  - ภาพโฮชิแบบที่ 7 ตัดมาจาก `raw/concepts/hoshi_variants.png` (ตัดเฉพาะตัวนี้ อย่าแนบทั้งแผ่น ไม่งั้น GPT จะเอาแบบอื่นมาปน)
  - `art_templates/style_test/raw/style_5_papercraft.png`
- **ข้อ 2–3 แนบภาพข้อ 1 ที่ชอบที่สุด** เป็นแบบหน้าตาทุกครั้ง
- ถ้าแชทยาวจนสไตล์เริ่มเพี้ยน ให้เปิดแชทใหม่แล้วแนบภาพข้อ 1 ไป
- เซฟไฟล์ดิบไว้ที่ `art_templates/mascot/raw/<ชื่อไฟล์>.png` (ภาพใน `raw/` ไม่ commit)

### พื้นหลังและความโปร่งใส (สำคัญ)

- **อย่าขอพื้นหลังโปร่งใสจาก GPT** เพราะขอบแสงกับเงาจะเป็นจุดฝ้า ๆ ตัดไม่สะอาด
- ใช้ **พื้นหลังสีม่วงแดงเรียบ #FF00FF** เหมือนงานอื่นในเกม แล้วผมจะตัดพื้นออกเป็น PNG โปร่งใสด้วยเครื่องมือตัดของโปรเจกต์ (แบบเดียวกับ `tools/cut_paper_*.cjs`)
- บนตัวโฮชิ **ห้ามมีสีชมพู ม่วงแดง หรือม่วง** เพราะจะโดนตัดหายไปกับพื้นหลัง แก้มใช้สีพีชเท่านั้น
- แสงโคมไฟต้องวาดเป็น **ชั้นกระดาษสีเหลืองอ่อน** ไม่ใช่แสงฟุ้งบนพื้นหลัง ไม่งั้นตัดแล้วจะมีขอบสีเลอะ

### ขนาดภาพ

| ข้อ | ขนาดที่สั่ง GPT | ขนาดที่ผมตัดไปใช้ในเกม |
|---|---|---|
| 1 แผ่นตัวละคร 3 มุม | แนวนอน 1536×1024 (3:2) | 3 ภาพ ภาพละ 512×512 (ต้นแบบ และภาพตัวใหญ่) |
| 2 หน้าอารมณ์ 5 แบบ | แนวนอน 1536×1024 (3:2) | 5 ภาพ ภาพละ 256×256 (ข้างกล่องสอนเล่นและแจ้งเตือน) |
| 2b หน้าอารมณ์เพิ่ม 5 แบบ | แนวนอน 1536×1024 (3:2) | 5 ภาพ ภาพละ 256×256 |
| 3 รูปหน้าในกล่องบทพูด | สี่เหลี่ยมจัตุรัส 1024×1024 (1:1) | 1 ภาพ 256×256 แสดงในเกมขนาดประมาณ 64–128 พิกเซล |
| 4 ท่าชี้ 4 ท่า | แนวนอน 1536×1024 (3:2) | 4 ภาพ ภาพละ 256×256 (ตัวเล็กลอยไปชี้ปุ่ม) |
| 5 ท่าโผล่หัว 3 ท่า | แนวนอน 1536×1024 (3:2) | 3 ภาพ ภาพละ 256×256 ขอบที่ถูกตัดชิดขอบภาพพอดี (ไม่มีขอบโปร่งใสด้านนั้น) |
| 6 ไอคอนปุ่มถามโฮชิ | สี่เหลี่ยมจัตุรัส 1024×1024 (1:1) | 1 ภาพ 128×128 แสดงในเกมขนาดประมาณ 24–32 พิกเซล |
| 7 กรอบคำพูด + ป้ายชื่อ + ปุ่ม + ลูกศร | แนวนอน 1536×1024 (3:2) | ตัดเป็นชิ้น กรอบใช้แบบยืด 9 ส่วน (ขนาดเดิม ไม่ย่อ) |

ทุกภาพที่ตัดแล้วเป็น PNG พื้นโปร่งใส ตัวโฮชิอยู่กลางภาพ และมีขอบโปร่งใสรอบตัวประมาณ 8% ทุกด้าน

### ข้อความสไตล์กลาง (ใส่ต้นทุก prompt)

```
Style: papercraft diorama. The character is built from layered cut coloured paper and card, visible paper fibre texture, slightly uneven scissor-cut edges, small drop shadows between the paper layers, flat paper pieces joined like a paper puppet, warm soft light from the upper left. NOT pixel art, NOT 3D render, NOT anime painting.
```

### ข้อความตัวละครกลาง (ใส่ต่อจากข้อความสไตล์ทุก prompt)

```
The character is HOSHI, a TINY cute fairy girl, the mascot and tutor of a fantasy game about travelling between broken dimensions. Chibi proportions about 2 to 2.5 heads tall, a big round head, big friendly eyes, small peach cheeks, a small smile, small hands, floating in the air with her feet slightly off the ground. Long golden-yellow twin-tails held with small gold star-shaped clips. She wears a hooded navy cloak over a simple cream dress; the hood is down, resting on her shoulders, so her face and hair are fully visible. The inside lining of the cloak is a deep navy starry night sky with tiny white star dots (her DIMENSIONAL PORTAL motif). She holds a small brass lantern; inside the lantern glows a round portal made of 2-3 stacked paper rings (gold, then deep navy) with a starry sky inside. The lantern glow is drawn as layers of pale yellow paper, NOT as a blurry light. Simple bold shapes that stay readable when shown very small. Wholesome, cute, fully clothed, child-friendly.
```

---

## 1. แผ่นตัวละคร 3 มุม → `raw/hoshi_sheet.png`

แนบภาพโฮชิแบบที่ 7 (ตัดมาเฉพาะตัว) กับ `style_5_papercraft.png`

```
The first attached image is Hoshi, the mascot of my game (keep EXACTLY her design). The second attached image shows the papercraft art style of my game. Use EXACTLY this style for everything in this chat.
<ข้อความสไตล์กลาง>
<ข้อความตัวละครกลาง>
Generate a WIDE image (3:2): a character turnaround sheet of Hoshi in ONE row, showing the SAME character in exactly 3 views from left to right: (1) front view facing the viewer, (2) three-quarter view turned toward the LEFT, (3) back view (we see the back of the cloak, the hood resting down, the twin-tails and the lantern held at her side). Calm happy expression, holding the lantern in one hand at her side. Identical size in every view, every view floating at the same height, generous empty space around each view, nothing overlapping or touching.
Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadows on the background, no ground, no text, no labels, no grid lines. Do NOT use pink, magenta or purple anywhere on Hoshi.
```

**เจ้าของดูภาพแล้วบอกผม:** ถ้าหน้าตายังไม่ใช่ (ผมสั้นไป ผ้าคลุมยาวไป โคมใหญ่ไป) ผมจะแก้ข้อความตัวละครกลางก่อนเจนข้อ 2–3

---

## 2. หน้าอารมณ์ 5 แบบ → `raw/hoshi_expressions.png`

แนบภาพ `hoshi_sheet.png` ที่ชอบที่สุด

```
The attached image is Hoshi, the mascot of my game. Keep EXACTLY the same character, the same colours, the same cloak, lantern and hair, and the same papercraft style.
<ข้อความสไตล์กลาง>
<ข้อความตัวละครกลาง>
Generate a WIDE image (3:2): an expression sheet of Hoshi in ONE row of exactly 5 poses, every pose in front view facing the viewer, the same size, floating at the same height, generous empty space around each, nothing overlapping or touching. From left to right:
(1) HAPPY: big warm smile, eyes curved into happy arcs, waving hello with her free hand, lantern in the other hand.
(2) THINKING: small closed mouth pushed to one side, a finger touching her chin, eyes looking up to the side, a tiny gold paper question mark floating above her head.
(3) SURPRISED: small round open mouth, eyes wide open, free hand raised, twin-tails flicking up, lantern swinging.
(4) CHEERING: huge open smile, lantern raised high above her head, free arm raised too, three tiny gold paper stars bursting around her.
(5) SAD: small downturned mouth, a single small light-blue paper tear, eyes drooping, twin-tails drooping, hood pulled slightly up, lantern held low and dimmer.
Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadows on the background, no ground, no text, no labels, no grid lines. Do NOT use pink, magenta or purple anywhere on Hoshi.
```

---

## 2b. หน้าอารมณ์เพิ่มอีก 5 แบบ → `raw/hoshi_expressions2.png`

เจ้าของขอเมื่อ 2026-11-30: เวลาโฮชิตอบสนองเหตุการณ์ในเกม อยากให้มีหลายอารมณ์ (รวมเป็น 10 แบบ)
แนบภาพ `hoshi_sheet.png` กับ `hoshi_expressions.png` (ให้ขนาดและสไตล์ตรงกับ 5 แบบแรก)

```
The attached images are Hoshi, the mascot of my game, and her first expression sheet. Keep EXACTLY the same character, the same colours, the same cloak, lantern and hair, the same size and the same papercraft style as the expression sheet.
<ข้อความสไตล์กลาง>
<ข้อความตัวละครกลาง>
Generate a WIDE image (3:2): a second expression sheet of Hoshi in ONE row of exactly 5 poses, every pose in front view facing the viewer, the same size as in the first expression sheet, floating at the same height, generous empty space around each, nothing overlapping or touching. From left to right:
(1) WORRIED: eyebrows raised in the middle, small wobbly mouth, both hands clutching the lantern close to her chest, twin-tails pulled in, a small light-blue paper sweat drop on her forehead.
(2) STARRY-EYED: her eyes turned into big shining gold paper stars, mouth wide open in amazement, both hands pressed to her cheeks, tiny gold paper sparkles around her head.
(3) PROUD: eyes closed with a confident smug smile, chin up, free hand on her hip, lantern held up proudly, a small gold paper star badge shining on her cloak.
(4) CRYING HARD: mouth wide open wailing, two streams of light-blue paper tears flying out from her eyes, arms flailing, twin-tails flying, lantern swinging wildly (comic, not tragic).
(5) POUTING: puffed cheeks, small pouting mouth, eyes half-closed looking to the side, arms crossed with the lantern hanging from one hand, a tiny grey paper storm cloud above her head.
Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadows on the background, no ground, no text, no labels, no grid lines. Do NOT use pink, magenta or purple anywhere on Hoshi.
```

ในเกมจะใช้อารมณ์เหล่านี้ประมาณนี้ (ร่าง รอเจ้าของตรวจในแผน): กังวล = HP ต่ำหรือบอสโผล่ · ตาเป็นประกาย = ได้ของหายาก · ภูมิใจ = ฆ่าบอส · ร้องไห้โฮ = ตีบวกแตกหรือระดับลด · งอน = กระเป๋าเต็ม

---

## 3. รูปหน้าในกล่องบทพูด → `raw/hoshi_portrait.png`

แนบภาพ `hoshi_sheet.png` ที่ชอบที่สุด

```
The attached image is Hoshi, the mascot of my game. Keep EXACTLY the same character, the same colours, the same cloak, lantern and hair, and the same papercraft style.
<ข้อความสไตล์กลาง>
<ข้อความตัวละครกลาง>
Generate a SQUARE image (1:1): a close-up portrait of Hoshi for a small dialogue-box icon. Head and shoulders, slightly turned toward the RIGHT (toward the text), her face filling about 70% of the square, the star clips and the tops of the twin-tails fully inside the picture, the top of the lantern glowing at the bottom corner, nothing cut off at the top or sides. Friendly gentle smile. Bold, simple, high-contrast shapes so it stays readable when shown at 64 pixels.
Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadows on the background, no frame, no border, no circle behind her, no text. Do NOT use pink, magenta or purple anywhere on Hoshi.
```

---

## 4. ท่าชี้ (ตัวเล็กลอยไปชี้ปุ่มบนจอ) → `raw/hoshi_point.png`

แนบภาพ `hoshi_sheet.png` ที่ชอบที่สุด · ในเกมใช้ภาพละ 256×256 แล้วพลิกซ้ายขวาเอง จึงเจนแค่ชี้ไปทางขวา

```
The attached image is Hoshi, the mascot of my game. Keep EXACTLY the same character, the same colours, the same cloak, lantern and hair, and the same papercraft style.
<ข้อความสไตล์กลาง>
<ข้อความตัวละครกลาง>
Generate a WIDE image (3:2): a sheet of Hoshi in ONE row of exactly 4 full-body poses, each floating, the same size, generous empty space around each, nothing overlapping or touching. From left to right:
(1) POINT RIGHT: body in three-quarter view turned to the RIGHT, her free arm stretched out pointing straight to the RIGHT with one finger, lantern in the other hand, happy face looking toward where she points.
(2) POINT UP: facing the viewer, free arm raised pointing straight UP, looking up, cheerful.
(3) POINT DOWN: facing the viewer, leaning slightly forward, free arm pointing DOWN, looking down, smiling.
(4) TALKING: facing the viewer, free hand open beside her face as if explaining something, mouth open mid-word, friendly.
Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadows on the background, no ground, no text, no labels, no grid lines. Do NOT use pink, magenta or purple anywhere on Hoshi.
```

---

## 5. ท่าโผล่หัวจากขอบหน้าต่าง → `raw/hoshi_peek.png`

แนบภาพ `hoshi_sheet.png` ที่ชอบที่สุด · ในเกมตัวโฮชิจะอยู่หลังขอบหน้าต่าง ส่วนที่ถูกตัดจึงต้องเป็น **เส้นตรงเรียบ** ตามขอบ · ท่าโผล่จากขอบซ้ายได้จากการพลิกท่าโผล่จากขอบขวา

```
The attached image is Hoshi, the mascot of my game. Keep EXACTLY the same character, the same colours, the same cloak, lantern and hair, and the same papercraft style.
<ข้อความสไตล์กลาง>
<ข้อความตัวละครกลาง>
Generate a WIDE image (3:2): a sheet of exactly 3 "peeking" poses of Hoshi, as if she is hiding behind the edge of a window and peeking out. Each pose is cut off by a perfectly STRAIGHT clean edge (the hidden part is simply not drawn), generous empty space between the poses, nothing overlapping or touching. No window, no frame, no wall is drawn, only Hoshi.
(1) PEEK FROM BELOW, HAPPY: only her head, the star clips, the top of her twin-tails and her two small hands are visible above a straight horizontal cut line, both hands gripping that line, big happy smile, eyes looking up and to the side.
(2) PEEK FROM BELOW, THINKING: the same crop as (1), one hand gripping the line and the other hand touching her chin, curious thinking face, a tiny gold paper question mark above her head.
(3) PEEK FROM THE RIGHT: her head, one shoulder and one hand visible to the LEFT of a straight vertical cut line on the right side, the hand gripping that line, her head tilted to the left, cheerful smile, one twin-tail hanging down.
Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadows on the background, no ground, no text, no labels, no grid lines. Do NOT use pink, magenta or purple anywhere on Hoshi.
```

---

## 6. ไอคอนปุ่มถามโฮชิ → `raw/hoshi_help_icon.png`

แนบภาพ `hoshi_portrait.png` ที่ชอบที่สุด · ในเกมเป็นปุ่มกลมเล็กที่หัวหน้าต่างแต่ละระบบ ขนาดประมาณ 24–32 พิกเซล จึงต้องเรียบและหนามาก ๆ ตัดไปใช้ 128×128

```
The attached image is Hoshi, the mascot of my game. Keep the same face, hair colour and papercraft style.
<ข้อความสไตล์กลาง>
Generate a SQUARE image (1:1): ONE small round help-button icon. A round dark navy card disc with a thin gold paper rim; on it, Hoshi's head only (front view, golden-yellow hair with a star clip, big eyes, small smile), simplified into very few bold paper shapes. In the lower-right of the disc, a small round gold paper badge with a bold cream question mark "?" overlapping the rim. The icon fills about 85% of the square. It must stay readable at 24 pixels: thick shapes, strong contrast, no tiny details.
Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadows on the background, no other text. Do NOT use pink, magenta or purple on the icon.
```

---

## 7. กรอบคำพูดของโฮชิ → `raw/hoshi_frame.png`

เจ้าของเลือกเมื่อ 2026-11-30: ใช้กรอบคำพูดของโฮชิเอง โดยโฮชิโผล่หัวออกมาจากหลังขอบบนของกรอบ (ดูหน้าตัวอย่าง `art_templates/mascot/preview/`)
แนบ `hoshi_sheet.png` (ให้สีเข้ากับโฮชิ) และภาพต้นแบบ UI กระดาษในเกม `art_templates/papercraft_maps/raw/ref/A7_hub.png` ถ้ามี

- ในเกม กรอบจะ **ยืดได้ทั้งกว้างและสูง** (ตัดแบบ 9 ส่วน: มุม 4 มุมคงที่ ขอบยืด กลางยืด) ขอบและพื้นด้านในจึงต้อง **เรียบ สม่ำเสมอ** ลายตกแต่งให้อยู่ที่มุมเท่านั้น
- ช่องด้านในต้อง **ว่างเปล่า** เพราะเกมจะเขียนข้อความไทยลงไปเอง
- ขอบบนต้องเรียบตรง เพราะโฮชิจะเกาะขอบนี้

```
The attached image shows Hoshi, the mascot of my game, and the papercraft art style of my game.
Style: papercraft. Every piece is built from layered cut coloured paper and card, visible paper fibre texture, slightly uneven scissor-cut edges, small drop shadows between the paper layers, brass and gold paper trims, warm soft light from the upper left. NOT pixel art, NOT 3D render.
Generate a WIDE image (3:2): a sheet of user-interface pieces for Hoshi's speech window, matching her colours (deep navy, gold, cream). Every piece separate, flat and facing the viewer straight on (no perspective), generous empty space around each piece, nothing touching. No text, no letters, no numbers anywhere.
(1) Top, large: the SPEECH FRAME, a wide rectangle about 3 times wider than tall. A deep navy card border about 6% of the height thick with a thin gold paper trim on its outer and inner edge, rounded corners. Inside it, a plain cream paper text area filling the frame, completely EMPTY and flat. Small gold paper star ornaments ONLY at the four corners. The top edge must be a clean straight line. The border must look the same all along each side (it will be stretched), no decorations in the middle of any side.
(2) Bottom left: a NAME PLATE, a short horizontal gold paper ribbon with folded ends, its middle EMPTY and plain (a name will be written on it).
(3) Bottom middle: a small rounded rectangle BUTTON of dark navy card with a gold paper trim, its middle EMPTY and plain.
(4) Bottom middle-right: the SAME button, highlighted (brighter gold trim, slightly lighter navy).
(5) Bottom right: a small gold paper ARROW pointing DOWN (the "next" marker).
Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadows on the background, no grid lines. Do NOT use pink, magenta or purple on the pieces.
```

ในเกมใช้: กรอบยืดตามความยาวข้อความ · ป้ายชื่อเขียน "โฮชิ" · ปุ่ม "ต่อไป" "ข้าม" "ปิด" (ปุ่มปกติ/ตอนชี้เมาส์) · ลูกศรเด้งเบา ๆ ที่มุมล่างขวาเมื่อมีหน้าถัดไป

---

## ส่งภาพกลับมา

เซฟไว้ที่ `art_templates/mascot/raw/` แล้วบอกผมใน session นี้:

- `hoshi_sheet.png`
- `hoshi_expressions.png`
- `hoshi_expressions2.png`
- `hoshi_portrait.png`
- `hoshi_point.png`
- `hoshi_peek.png`
- `hoshi_help_icon.png`
- `hoshi_frame.png`

ผมจะตัดพื้นหลังออก แล้วถามด้วยการ์ดก่อนว่าจะให้โฮชิโผล่ตรงไหนและพูดอะไร จากนั้นค่อยเขียนโค้ดและเพิ่มตั้งค่าใน /admin

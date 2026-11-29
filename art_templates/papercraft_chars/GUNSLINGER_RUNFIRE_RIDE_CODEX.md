# งานสำหรับ Codex: นักปืนกระดาษ ท่าวิ่งยิงมุมข้าง + ท่าขี่สัตว์มุมหลัง (2026-11-29)

ส่งไฟล์นี้ให้ Codex ทั้งไฟล์ได้เลย รายการมี **3 ภาพ** (ภาพละ 8 เฟรม) แก้ภาพเดิมที่มี 3 มือและปืนไม่อยู่ในมือ · มุมพลิก (ขวา) เกมกลับภาพเอง ไม่ต้องเจน

---

## Instructions for Codex

Work through the list below **one image at a time**, in order, from 1 to 3. For each item:

1. If the output file already exists, skip the item.
2. Open every reference image listed for the item and pass them to the image generator as references, in the listed order. Do NOT attach any other picture of these moves: the old versions have a third arm and must not be copied.
3. Generate ONE new image. The full prompt is the **COMMON BLOCK** followed by the item's own prompt text.
4. Save it as a PNG at the exact output path (create the folder if it is missing).
5. Check the result **frame by frame**: zoom into each of the 8 figures separately (to look only: never save crops, previews or any other file). For every figure COUNT the hands one by one and write the number down, then note which arm holds the pistol and whether the fingers are wrapped around its grip. If any check fails in any frame, generate the image again, at most 4 more tries, then keep the best one and move on.
6. Go on to the next item. Do not stop after the first image.

Shared checks (every image):
- ONE horizontal row of EXACTLY 8 figures, all facing the same direction.
- The number of visible hands in each figure is exactly what the item says. Never a third arm.
- EXACTLY one pistol per figure, complete (barrel, body and grip), with the fingers wrapped around its grip: never floating, never just beside the hand, never hidden.
- The pistol is in the same arm in all 8 frames.
- Costume and colours the same as the references: spiky silver-white hair, brass goggles, long red scarf, long dark brown coat with gold trim, brown gloves and boots, big brass steampunk pistol.
- The figures do not touch or overlap each other; clear empty space between them.
- Background is ONE perfectly flat solid magenta (#FF00FF): no shadows, no ground, no animal, no saddle, no text, no numbers, no grid lines, no effects.

Rules:
- Only create the three output files listed here. Do not change, delete or commit any other file. Never run `git add` on anything under a `raw` folder.
- Do not resize, crop, cut out or remove the background, and do not paste, mirror or composite parts of the reference images into the result. Another step does that.
- At the end, report which files were saved, which were skipped because they existed, and for each saved file every frame that still fails a check.

Folders used below:
- References: `D:\Claude\Game\codex_art_refs\` (called `REF` below)
- Outputs: `D:\Claude\Game\MULTIVERSE\art_templates\papercraft_chars\raw\gunslinger\` (called `OUT` below)

Shape of every image: **wide 3:1, 2172×724**. If the generator cannot make that size, use the widest size it offers (at least 1536 wide), still with one single row of 8 figures.

### COMMON BLOCK (put at the start of every prompt)

```
Style: papercraft. A handmade look: layered cut coloured paper and card, visible paper fibre texture, slightly uneven scissor-cut edges, small soft drop shadows between the paper layers, characters built from paper pieces joined at the joints like paper puppets, warm soft light from the upper left. NOT pixel art, NOT a photo, NOT a glossy 3D render, NOT anime painting.

The character is the gunslinger of my game, shown in the attached reference images. Keep him EXACTLY the same: spiky silver-white paper hair, brass goggles on the forehead, a long flowing red scarf, a long dark brown coat with gold trim and buckles, brown gloves and boots, one big chunky brass steampunk pistol, slightly chibi proportions about 3.5 heads tall.

Generate an image: ONE single horizontal row of EXACTLY 8 frames of an animation, in 8 equal-width cells, the SAME gunslinger in every frame, all frames facing the SAME direction. Head and body keep the same size in every frame, and his head is drawn at the same size as in the standing reference image. Every figure is fully inside its own cell with clear empty space around it; the scarf and the pistol never reach into the next cell; nothing touches or overlaps. Background ONE perfectly flat solid magenta (#FF00FF). No shadows, no ground, no text, no labels, no numbers, no grid lines, no muzzle flash, no bullets, no smoke, no motion lines, no dust, no effects. Do not use pink, magenta or purple on the character.

VERY IMPORTANT, in EVERY one of the 8 frames: he has only TWO arms and holds exactly ONE pistol. The pistol never changes hands. His fingers are wrapped tightly around the pistol grip, and that hand and the whole pistol are clearly visible. Never draw a third arm or hand, never a second pistol, never a pistol floating beside the hand.
```

---

## List

| # | what | output (under `OUT`) |
|--:|---|---|
| 1 | run and shoot, side profile | `run_attack_side.png` |
| 2 | riding, back view | `ride_up.png` |
| 3 | riding, three-quarter back | `ride_up_side.png` |

---

### 1. `run_attack_side.png`

References, in this order: `REF\gsrun_design.png`, `REF\gsrun_idle_side.png`, `REF\gsrun_attack_side.png`, `REF\gsrun2_run_side.png`

```
The first image shows the character design. The second shows him standing in exactly the view I want. The third shows him aiming in the same view: copy how the pistol arm reaches forward, and notice that it is the arm on the far side of his body. The fourth shows him running in the same view: copy its leg poses, up-and-down bounce and frame spacing, but NOT its low pistol arm.

The move: running while aiming. Side profile, facing and running toward the LEFT. A smooth 8-frame running loop: frame 1 right foot forward touching the ground; frame 2 body lowest; frame 3 left leg passing under the body; frame 4 body highest, both feet off the ground; frame 5 left foot forward touching the ground; frame 6 body lowest; frame 7 right leg passing under the body; frame 8 body highest, leading back into frame 1.

He has a NEAR arm (closest to the viewer, drawn on top of the coat, with the round brass button on its shoulder) and a FAR arm (his right arm, on the other side of his body).
- The FAR arm holds the pistol, stretched straight forward toward the LEFT at shoulder height, aiming, the same in all 8 frames.
- The NEAR arm is empty. It hangs and swings beside his body and behind him. It never reaches forward past the front of his chest and never touches or supports the pistol.
So every figure has exactly two hands: one aiming the pistol far in front, one empty by his side. There is NO other hand anywhere, in particular nothing sticking out behind his back.
```

Check: exactly 2 hands in every frame; nothing hand-like behind his back; the near arm never reaches forward.

### 2. `ride_up.png`

References, in this order: `REF\gsrun_design.png`, `REF\gsrun_idle_up.png`, `REF\gsrun2_ride_down.png`

```
The first image shows the character design. The second shows him standing in exactly the view I want, and which hand holds the pistol. The third shows the riding crouch seen from the FRONT: copy only how deep he crouches and how wide his knees are; draw him from the BACK.

The move: sitting astride an invisible riding animal (do NOT draw the animal, only the gunslinger), a gentle 8-frame riding loop: a low seated crouch, knees bent wide apart as if around a saddle, leaning slightly forward. The body bobs gently up and down twice over the 8 frames, the scarf and coat tails bounce a little, so frame 8 leads smoothly into frame 1.

Direction: back view, facing away from the viewer: we see his back, the back of his head and his coat, never his face.
- His left arm, on the LEFT side of the picture, hangs down and a little out from the body and holds the pistol low beside the hip: one continuous arm from the shoulder to the gripping hand.
- His other arm holds the reins IN FRONT of his body, so from behind its hand is completely hidden. On the RIGHT side of the picture we see only that arm's upper arm and elbow.
So in every figure exactly ONE hand is visible: the one gripping the pistol. No raised fist, no second hand on either side.
```

Check: exactly 1 visible hand per frame (the pistol hand, picture left); only one arm on the left side of the picture.

### 3. `ride_up_side.png`

References, in this order: `REF\gsrun_design.png`, `REF\gsrun_idle_up_side.png`, `REF\gsrun2_ride_down_side.png`

```
The first image shows the character design. The second shows him standing in exactly the view I want, and which arm holds the pistol. The third shows the riding crouch seen from the front: copy only how deep he crouches and how wide his knees are; draw him from the BACK.

The move: sitting astride an invisible riding animal (do NOT draw the animal, only the gunslinger), a gentle 8-frame riding loop: a low seated crouch, knees bent wide apart as if around a saddle, leaning slightly forward. The body bobs gently up and down twice over the 8 frames, the scarf and coat tails bounce a little, so frame 8 leads smoothly into frame 1.

Direction: three-quarter BACK view, turned toward the LEFT: we mostly see his back, the back of his head and his coat; only a sliver of his cheek, the eyes are NOT visible.
- The NEAR arm (with the round brass button on its shoulder), on the LEFT side of the picture, hangs down and a little forward and holds the pistol low beside the hip, in front of the knee so the whole hand and pistol are visible: one continuous arm from the shoulder to the gripping hand.
- The other arm holds the reins in front of his body and is completely hidden behind him: do not draw its hand at all.
So in every figure exactly ONE hand is visible: the one gripping the pistol. No fist reaching forward above the pistol, no hand behind his back.
```

Check: exactly 1 visible hand per frame (the pistol hand); no second fist above or beside the pistol; the knee does not hide the pistol hand.

---

## สำหรับ session ที่จะใส่เข้าเกม (Codex ไม่ต้องทำ)

- ตัดเหมือนท่าวิ่ง (ดู [GUNSLINGER_RUN_CODEX.md](GUNSLINGER_RUN_CODEX.md)) แล้วคัดลอกเฉพาะ `run_attack.png` และ `ride.png` · แถวอื่นในสองชีตนี้ต้องตรงกับของเดิมทุกพิกเซล
- `ride` ไม่ได้ปรับขนาดอัตโนมัติ (ใช้สเกลของ `idle`) ถ้าภาพใหม่ตัวใหญ่หรือเล็กกว่าแถวเดิม ให้ย่อ/ขยายไฟล์ดิบในโฟลเดอร์ชั่วคราวก่อนตัด โดยเทียบความกว้างหัวกับ `idle_up` / `idle_up_side`
- ผล (2026-11-29): ถูกทั้ง 3 ภาพในรอบเดียว · `ride_up.png` ตัวใหญ่กว่า `idle_up` ราว 13% จึงย่อไฟล์ดิบเหลือ **90%** (lanczos3) ในโฟลเดอร์ชั่วคราวก่อนตัด อีก 2 ภาพใช้ขนาดเดิม · ดิบอยู่ที่ `MULTIVERSE\art_templates\papercraft_chars\raw\gunslinger\` (ไม่ commit)
- ตัดแล้วตรวจจำนวนมือทีละเฟรมเอง อย่าเชื่อรายงานของ Codex อย่างเดียว (รอบท่าวิ่ง `run_up` เฟรม 2 ลอกความผิดจากภาพอ้างอิงเดิมมา)
- ภาพอ้างอิง `gsrun_*.png` / `gsrun2_*.png` อยู่ที่ `D:\Claude\Game\codex_art_refs\`

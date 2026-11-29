# งานสำหรับ Codex: ท่าวิ่งนักปืนกระดาษ วาดใหม่ 5 มุม (2026-11-29)

ส่งไฟล์นี้ให้ Codex ทั้งไฟล์ได้เลย รายการมี **5 ภาพ** (ท่าวิ่งมุมละ 1 ภาพ ภาพละ 8 เฟรม) ใช้แทนท่าวิ่งเดิมที่ปืนหลุดมือ (มุมหลัง เฟรม 2) มี 3 มือ (มุมข้าง เฟรม 3) และปืนสลับแขน/ไม่อยู่ในมือ (มุมข้าง) · ท่าอื่นทั้งหมดคงเดิม · มุมพลิก (ขวา) เกมกลับภาพเอง ไม่ต้องเจน

| มุม | แขนที่ถือปืน (ตรงกับท่ายืนมุมนั้น) |
|---|---|
| `down` หน้าตรง | แขนฝั่ง**ซ้ายของภาพ** (มือขวาของตัวละคร) |
| `down_side` เฉียงหน้า | แขนฝั่ง**ซ้ายของภาพ** (มือขวา) |
| `side` ข้าง หันซ้าย | แขน**ด้านหลังลำตัว** (มือขวา) แขนด้านหน้ามือว่าง |
| `up_side` เฉียงหลัง | แขน**ด้านหน้า** ฝั่งซ้ายของภาพ |
| `up` หลัง | แขนฝั่ง**ซ้ายของภาพ** |

---

## Instructions for Codex

Work through the list below **one image at a time**, in order, from 1 to 5. For each item:

1. If the output file already exists, skip the item.
2. Open every reference image listed for the item and pass them to the image generator as references, in the listed order.
3. Generate ONE new image. The full prompt is the **COMMON BLOCK** followed by the item's own prompt text.
4. Save it as a PNG at the exact output path (create the folder if it is missing).
5. Check the result **frame by frame**: zoom into each of the 8 figures separately (to look only: never save crops, previews or any other file), and for every figure note (a) how many hands and arms you can see, (b) which arm holds the pistol, (c) whether the fingers are wrapped around the pistol grip. A glance at the whole row is not enough: extra hands and floating pistols hide easily. If any **shared check** or the item's own check fails in any frame, generate the image again, at most 4 more tries, then keep the best one and move on.
6. Go on to the next item. Do not stop after the first image.

Shared checks (every image):
- ONE horizontal row of EXACTLY 8 figures, all facing the same direction as the item says.
- No figure has more than two arms and two hands (one may be partly hidden behind the body; never a third one).
- EXACTLY one pistol per figure, complete (barrel, body and grip), with the fingers wrapped around its grip: never floating, never just beside the hand, never hidden.
- The pistol is in the SAME arm in all 8 frames, the arm the item names. The other hand is always empty.
- Head, body size, costume and colours identical in all 8 frames and the same as the references: spiky silver-white hair, brass goggles, long red scarf, long dark brown coat with gold trim, brown gloves and boots, big brass steampunk pistol.
- The legs form a real running cycle (not the same pose repeated, and not the standing pose).
- The figures do not touch or overlap each other; clear empty space between them.
- Background is ONE perfectly flat solid magenta (#FF00FF): no shadows, no ground, no text, no numbers, no grid lines, no effects.

Rules:
- Only create the five output files listed here. Do not change, delete or commit any other file. Never run `git add` on anything under a `raw` folder.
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

Generate an image: ONE single horizontal row of EXACTLY 8 frames of a running animation, in 8 equal-width cells, the SAME gunslinger in every frame, all frames facing the SAME direction. Head and body keep the same size in every frame. Every figure is fully inside its own cell with clear empty space around it; the scarf and the pistol never reach into the next cell; nothing touches or overlaps. Background ONE perfectly flat solid magenta (#FF00FF). No shadows, no ground, no text, no labels, no numbers, no grid lines, no muzzle flash, no smoke, no motion lines, no dust, no effects. Do not use pink, magenta or purple on the character.

The move: a smooth 8-frame running loop. Frame 1 right foot forward touching the ground, left foot back; frame 2 body lowest, weight on the right foot; frame 3 left leg passing under the body; frame 4 body highest, pushing off, both feet off the ground; frame 5 left foot forward touching the ground, right foot back; frame 6 body lowest, weight on the left foot; frame 7 right leg passing under the body; frame 8 body highest, pushing off, leading back into frame 1. The coat tails swing and the long red scarf trails behind.

VERY IMPORTANT, in EVERY one of the 8 frames: he has exactly TWO arms and TWO hands and holds exactly ONE pistol. The pistol never changes hands. His fingers are wrapped tightly around the pistol grip, and the hand and the whole pistol are clearly visible. His other hand is empty. Never draw a third arm or hand, never a second pistol, never a pistol floating beside the hand. The gun arm stays almost still, holding the pistol low beside the hip; only the empty arm swings.
```

---

## List

| # | what | output (under `OUT`) |
|--:|---|---|
| 1 | run, front view | `run_down.png` |
| 2 | run, three-quarter front | `run_down_side.png` |
| 3 | run, side profile | `run_side.png` |
| 4 | run, three-quarter back | `run_up_side.png` |
| 5 | run, back view | `run_up.png` |

---

### 1. `run_down.png`

References, in this order: `REF\gsrun_design.png`, `REF\gsrun_idle_down.png`, `REF\gsrun_oldrun_down.png`

```
The first image shows the character design. The second shows him standing in exactly the view I want, and which hand holds the pistol. The third is the current running animation in this view: use it for the leg poses, the up-and-down bounce and the spacing of the 8 frames.

Direction: front view, running toward the viewer.
The pistol is in his right hand, which is on the LEFT side of the picture, held low beside the hip, in all 8 frames. The empty hand on the RIGHT side of the picture swings as he runs.
```

### 2. `run_down_side.png`

References, in this order: `REF\gsrun_design.png`, `REF\gsrun_idle_down_side.png`, `REF\gsrun_oldrun_down_side.png`

```
The first image shows the character design. The second shows him standing in exactly the view I want, and which hand holds the pistol. The third is the current running animation in this view: use it for the leg poses, the up-and-down bounce and the spacing of the 8 frames.

Direction: three-quarter front view, turned toward the LEFT, running toward the lower left.
The pistol is in his right hand, which is on the LEFT side of the picture, held low in front of the hip, in all 8 frames. The empty hand on the RIGHT side of the picture swings as he runs.
```

### 3. `run_side.png` (the most important one: look very carefully)

References, in this order: `REF\gsrun_design.png`, `REF\gsrun_idle_side.png`, `REF\gsrun_attack_side.png`

```
The first image shows the character design. The second shows him standing in exactly the view I want. The third shows him shooting in the same view: look at WHICH ARM holds the pistol, it is the arm on the far side of his body. Do not copy their standing legs: this is a running animation.

Direction: side profile, facing and running toward the LEFT.
Seen from this side he has a NEAR arm (closest to the viewer, drawn on top of the coat, with the round brass button on its shoulder) and a FAR arm (his right arm, on the other side of his body, mostly hidden behind the chest).
- The pistol is ALWAYS in the FAR arm. In all 8 frames that forearm and hand come out past the front of his chest and coat toward the LEFT, low at hip height, the fingers wrapped around the grip, the whole pistol visible in front of his body, pointing down and forward.
- The NEAR arm is ALWAYS empty. It swings between hanging straight beside his body and swinging back behind him. It never reaches forward past the front of his chest, never holds or touches the pistol and never covers the gun hand.
- The raised front knee must never hide the gun hand or the pistol: in the frames where a knee comes up, keep the pistol above or in front of the knee.
Check each frame: one near arm with an empty hand, one far arm with the pistol, and nothing else that looks like a hand.
```

Check: in all 8 frames the near arm (shoulder button) ends in an empty hand, and the pistol is held by the arm behind the chest. No frame where the near arm holds the pistol. No frame with a third hand.

### 4. `run_up_side.png`

References, in this order: `REF\gsrun_design.png`, `REF\gsrun_idle_up_side.png`, `REF\gsrun_oldrun_up_side.png`

```
The first image shows the character design. The second shows him standing in exactly the view I want, and which arm holds the pistol. The third is the current running animation in this view: use it for the leg poses, the up-and-down bounce, the arms and the spacing of the 8 frames.

Direction: three-quarter BACK view, turned toward the LEFT, running toward the upper left: we mostly see his back, the back of his head and his coat; only a sliver of his cheek, the eyes are NOT visible.
The pistol is in the NEAR arm, on the LEFT side of the picture (the arm with the round brass button on its shoulder), held low beside the hip, in all 8 frames. The other arm swings behind him on the RIGHT side of the picture with an empty hand.
```

### 5. `run_up.png`

References, in this order: `REF\gsrun_design.png`, `REF\gsrun_idle_up.png`, `REF\gsrun_oldrun_up.png`

```
The first image shows the character design. The second shows him standing in exactly the view I want, and which hand holds the pistol. The third is the current running animation in this view: use it for the leg poses, the up-and-down bounce and the spacing of the 8 frames. It has ONE mistake you must not copy: in its second frame the hand is raised and the pistol floats below it.

Direction: back view, running away from the viewer: we see his back, the back of his head and his coat, never his face.
The pistol is in the hand on the LEFT side of the picture, held low beside the hip with the arm stretched down exactly the same way in all 8 frames. The empty hand on the RIGHT side of the picture swings as he runs.
```

Check: in frame 2 as well as all others the left arm reaches down to the pistol and grips it.

---

## สำหรับ session ที่จะใส่เข้าเกม (Codex ไม่ต้องทำ)

- ดิบของท่าอื่นไม่ได้ commit อยู่ที่ `MULTIVERSE\.claude\worktrees\papercraft-maps\art_templates\papercraft_chars\raw\gunslinger\` (32 ไฟล์ ตัดซ้ำแล้วได้ `idle` `run` `attack` `run_attack` `ride` `ride_board` ตรงกับในเกมทุกพิกเซล ตรวจ 2026-11-29) ส่วน `death.png` ตัวใหม่ (#439) อยู่ใน `MULTIVERSE\art_templates\papercraft_chars\raw\gunslinger\` · **อย่าลบ worktree นั้นก่อนสำรองไฟล์**
- `tools/cut_paper_char.cjs gunslinger` เขียนทับทุกชีตและ `sprite.json` ให้ตัดในโฟลเดอร์ชั่วคราว (สคริปต์ + ดิบครบชุด + `run_*` ใหม่) แล้วคัดลอก **เฉพาะ `run.png`** เข้า `public/assets/sprites/paper/player/gunslinger/`
- มุมหลังใช้ `run_up_fix2.png` แทน `run_up.png` (ดู [GUNSLINGER_UP_FRAME2_CODEX.md](GUNSLINGER_UP_FRAME2_CODEX.md)) ดิบใหม่ทั้งหมดอยู่ที่ `MULTIVERSE\art_templates\papercraft_chars\raw\gunslinger\` (ไม่ commit)
- ตรวจทีละเฟรมซ้ำเอง (มือ แขน ปืน) และดูคำเตือน `figures touch` / `cut off` ของสคริปต์ · มุมที่ภาพใหม่แย่กว่าของเดิม (หน้า เฉียงหน้า เฉียงหลัง เดิมไม่มีปัญหา) ให้ถามเจ้าของก่อนว่าจะเจนใหม่หรือคงของเดิม
- งานถัดไป ยังไม่อยู่ใน brief นี้ (เจ้าของสั่ง 2026-11-29 ให้ทำหลังท่าวิ่งปกติเข้าเกมแล้ว เป็น brief เดียว 3 ภาพ): `run_attack_side` มี 3 มือในเฟรม 2, 3, 5, 6, 7 · `ride_up` และ `ride_up_side` มี 3 มือและปืนไม่อยู่ในมือทั้ง 8 เฟรม
- ภาพอ้างอิง `gsrun_*.png` เป็นสำเนาของดิบชุดข้างบน อยู่ที่ `D:\Claude\Game\codex_art_refs\`

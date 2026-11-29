# งานสำหรับ Codex: ท่าวิ่งนักดาบกระดาษ ให้มือกำดาบทุกเฟรม (2026-11-29)

ส่งไฟล์นี้ให้ Codex ทั้งไฟล์ได้เลย รายการมี **5 ภาพ** (ภาพละทิศ) เป็นการ**แก้ภาพเดิม** ไม่ใช่เจนใหม่

ปัญหา: ในท่าวิ่ง (`public/assets/sprites/paper/player/sword/run.png`) ด้ามดาบลอยอยู่ข้างเข่า มือไม่ได้กำ เจ้าของเห็นชัดในมุมหลัง ข้าง และเฉียงหน้า
เจ้าของเลือก (2026-11-29): ให้ Codex แก้ · แก้ทั้ง 5 แถว ครบ 8 เฟรม

ภาพตั้งต้นสร้างจาก `run.png` ในเกมด้วย `node tools/sword_run_grip.cjs inputs` (ไฟล์ดิบของท่าวิ่งไม่ได้เก็บไว้) ฝั่งขวา (→ ↘ ↗) เกมกลับภาพจากฝั่งซ้ายเอง จึงไม่ต้องทำ
ได้ภาพกลับมาแล้ว: `node tools/sword_run_grip.cjs splice --preview` ดูก่อน แล้ว `splice` เขียนลง `run.png`

---

## Instructions for Codex

1. If an output file already exists, skip that item and say so.
2. Do the 5 items one at a time. For each item, attach ONLY that item's one input image to the image generator and ask it to EDIT that image with the prompt (the **STYLE BLOCK** followed by the item's prompt).
3. Save the result as a PNG at the exact output path (create the folder if it is missing).
4. Look at the result and go through every line of **Checks**, comparing it with the input image. If a check fails, edit again from the ORIGINAL input image, at most 3 more tries, then keep the best one.
5. At the end, report every saved file and every check that still fails.

Rules:
- Only create the 5 output files listed here. Do not change, delete or commit any other file. Never run `git add` on anything under a `raw` folder.
- The output must be **1536x1024**, the same size as the input. Do not resize, crop, pad or re-arrange it: another step cuts the frames out by their position.
- Attach only the one listed input per item. No other references.
- Never draw right-facing versions: the game mirrors the left-facing ones itself.

Folders:
- Inputs: `D:\Claude\Game\codex_art_refs\` (called `REF` below)
- Outputs: `D:\Claude\Game\MULTIVERSE\art_templates\papercraft_chars\raw\sword\` (called `OUT` below)

### The input pictures

Each input is 1536x1024 with a flat magenta (#FF00FF) background. It holds the 8 frames of one direction of the knight's running loop in a grid of 4 columns and 2 rows: frames 1 to 4 on the top row from left to right, frames 5 to 8 on the bottom row from left to right. Each frame sits in the middle of its own 384x512 cell.

### STYLE BLOCK (put at the start of every prompt)

```
Style: papercraft. The knight is built from layered cut coloured paper and card, with visible paper fibre texture, slightly uneven scissor-cut edges, small soft drop shadows between the paper layers, and warm soft light from the upper left. NOT pixel art, NOT a photo, NOT a glossy 3D render, NOT anime painting. No text, no letters, no numbers, no watermark.
```

### The shared edit text (goes after the STYLE BLOCK, before the item's own lines)

```
Edit the attached image. It is a 4 x 2 grid of the 8 frames of a running animation of the SAME papercraft knight (frames 1-4 on the top row, 5-8 on the bottom row, left to right), on a flat solid magenta (#FF00FF) background.
Keep everything EXACTLY as it is: the image size, the grid, where each knight stands in its cell, his size, head, hair, face, armour, cape, legs, feet and running pose, all colours, and the flat magenta background.
Change ONLY the sword and the hand that holds it, in ALL 8 frames: right now the sword floats beside his leg and no hand is holding it. In every frame the SWORD HAND (named in the Direction line at the end) must hold the sword: the fingers wrap firmly around the sword's grip, the hilt sits inside that closed fist, and the blade comes straight out of the fist with no gap. The sword stays on the same side of the picture as now, low, held at his side and angled back, never pointing up, never crossing his face. Use the SAME sword in every frame: the same length, the same gold guard and pommel, the same glowing amber blade with only its own soft glow. The sword arm and hand move with the run, swinging a little forward and back opposite to the legs, so the sword moves with the hand. The OTHER hand stays an empty fist swinging opposite to the sword arm.
Exactly ONE sword per frame, exactly TWO arms and TWO hands per frame. No extra sword, no extra hand, no sword left floating on its own.
No slash trails, no motion lines, no sparks, no dust, no shadows on the background, no ground. Do not use pink, magenta or purple on the knight. Keep every knight fully inside its own cell; the sword never reaches into another cell.
```

### Checks (for every item)

- The picture is 1536x1024, still a 4 x 2 grid, each knight in the same place and the same size as in the input.
- In all 8 frames the sword hand's fingers are closed around the grip and the blade starts at the fist. No gap between hand and hilt.
- Exactly one sword and exactly two hands in every frame. No loose sword.
- Same sword (length, gold guard, amber glowing blade) in every frame, held low and angled back.
- Head, face, hair, armour, cape, legs and feet look the same as in the input. Still papercraft, not pixel art.
- Flat magenta background everywhere, no ground, no shadow, no effects, no text.

---

## 1. Back (facing away) → `OUT\run_grip_up.png`

Input: `REF\knight_run_up.png`

Prompt = STYLE BLOCK + shared edit text + this line:

```
Direction: back view, facing away from the viewer. The sword hand is the hand on the LEFT side of the picture: keep the sword on the left side exactly as now, do not move it to the other hand. The fist around the grip is seen from behind, the blade points down and outward to the lower left, just like now, but now held in that fist. The hand on the right side of the picture stays empty.
```

## 2. Side (facing left) → `OUT\run_grip_side.png`

Input: `REF\knight_run_side.png`

Prompt = STYLE BLOCK + shared edit text + this line:

```
Direction: side profile, facing LEFT. The sword hand is his RIGHT hand, the FAR hand, partly behind his body: the visible fist swinging in front of his chest is his empty LEFT hand. Show the far right hand holding the grip low beside his hip, the fist and hilt just visible behind or below his body, the blade pointing down and forward to the lower left from that fist, like now, but now gripped. Do NOT put the sword into the empty left fist.
```

## 3. Three-quarter front (turned to the left) → `OUT\run_grip_down_side.png`

Input: `REF\knight_run_down_side.png`

Prompt = STYLE BLOCK + shared edit text + this line:

```
Direction: three-quarter front view, turned toward the LEFT. The sword hand is his RIGHT hand, on the LEFT side of the picture, low beside his right hip; the empty left fist is the one swinging on the right side of his chest. The fist closes around the grip and the blade points down and out to the lower left, like now, but now gripped.
```

## 4. Front (facing the viewer) → `OUT\run_grip_down.png`

Input: `REF\knight_run_down.png`

Prompt = STYLE BLOCK + shared edit text + this line:

```
Direction: front view, facing the viewer. The sword hand is his RIGHT hand, on the LEFT side of the picture, low beside his hip. In most frames the grip already looks almost right: make sure in every frame the fist is closed around the grip with no gap, and change as little as possible.
```

## 5. Three-quarter back (turned to the left) → `OUT\run_grip_up_side.png`

Input: `REF\knight_run_up_side.png`

Prompt = STYLE BLOCK + shared edit text + this line:

```
Direction: three-quarter BACK view, turned toward the LEFT: we mostly see his back, the back of his head and the cape. The sword hand is his RIGHT hand, on the RIGHT side of the picture, low beside the cape, and the blade points down and out to the lower right, like now. The sword may be partly hidden by the cape, but where the hilt shows, the fist is closed around it with no gap. Change as little as possible.
```

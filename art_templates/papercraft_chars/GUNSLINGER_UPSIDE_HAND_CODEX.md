# งานสำหรับ Codex: นักปืนกระดาษ ท่าวิ่งมุมเฉียงหลัง มือว่างเหมือนถือด้ามปืน (2026-11-29)

ส่งไฟล์นี้ให้ Codex ทั้งไฟล์ได้เลย รายการมี **1 ภาพ** แก้ภาพเดิมเฉพาะมือว่างข้างหลัง

## Instructions for Codex

1. If the output file already exists, stop and say so.
2. EDIT the attached reference image `D:\Claude\Game\codex_art_refs\gsrun4_run_up_side.png` with the image editor, using the prompt below. It has 8 figures in one row; count them from the left starting at 1.
3. Save the result as `D:\Claude\Game\MULTIVERSE\art_templates\papercraft_chars\raw\gunslinger\run_up_side_fix2.png`.
4. Zoom into the swinging hand on the RIGHT side of every figure, one figure at a time (to look only: save no other file). In figures 2, 3, 4, 6, 7 and 8 there must be NO gold or orange ring, loop, buckle or handle on or around the hand or fingers: only a plain brown glove closed in a loose empty fist, like figure 5. The gold cuff around the WRIST stays. If any loop is still there, try again, at most 5 more tries, then keep the best one and report which figures still fail.

Rules:
- Only create that one output file. Do not change, delete or commit any other file. Never run `git add` on anything under a `raw` folder.
- Do not resize, crop or remove the background.

Prompt:

```
Edit the attached image. Keep everything EXACTLY as it is: the same 8 figures, poses, positions, sizes, colours, papercraft style and the flat magenta (#FF00FF) background. Change ONLY one small detail in figures 2, 3, 4, 6, 7 and 8 (counting from the left): the EMPTY hand that swings behind him, on the RIGHT side of each figure. In those figures there is a thin gold-orange loop around the fingers, so it looks like he is holding a pistol grip or a trigger guard. This is wrong: that hand holds nothing. Remove the loop completely and redraw the hand as a plain brown glove closed in a loose empty fist, exactly like the same hand in figure 5. Keep the gold cuff band around the wrist. Do not add anything to the hand. Do not touch the other hand, which holds the pistol on the left side. Do not change figures 1 and 5.
```

## สำหรับ session ที่จะใส่เข้าเกม (Codex ไม่ต้องทำ)

- ผล (2026-11-29): **ไม่สำเร็จ** ภาพ `run_up_side_fix2.png` ที่ได้ยังมีห่วงครบทุกเฟรม ไม่ได้ใช้
- เจ้าของเลือกแก้ด้วยสคริปต์แทน: `node tools/gunner_back_hand.cjs` เอากำปั้นเฟรม 5 ไปใส่เฟรม 2, 3, 4, 6, 7, 8 ของ `run.png` (ตัด `run.png` ใหม่ครั้งไหน ต้องรันสคริปต์นี้ซ้ำ)
- 2026-12-02: มุมข้างของ `run.png` ภาพดิบหัวอยู่ระดับเดียวทุกเฟรม (ไม่ย่อขึ้นลง) เจ้าของเลือกเลื่อนเฟรมด้วยสคริปต์: `node tools/gunner_side_bob.cjs` (รันหลัง `gunner_back_hand.cjs` ทุกครั้งที่ตัด `run.png` ใหม่ รันซ้ำแล้วไม่เลื่อนซ้ำ)

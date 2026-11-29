# งานสำหรับ Codex: นักปืนกระดาษ ท่าวิ่งมุมหลัง แก้เฟรม 2 (2026-11-29)

ส่งไฟล์นี้ให้ Codex ทั้งไฟล์ได้เลย รายการมี **1 ภาพ** แก้ภาพเดิมเฉพาะตัวที่ 2 ที่ปืนหลุดมือ

## Instructions for Codex

1. If the output file already exists, stop and say so.
2. EDIT the attached reference image `D:\Claude\Game\codex_art_refs\gsrun3_run_up.png` with the image editor, using the prompt below. It has 8 figures in one row; count them from the left starting at 1.
3. Save the result as `D:\Claude\Game\MULTIVERSE\art_templates\papercraft_chars\raw\gunslinger\run_up_fix2.png`.
4. Zoom into figure 2 and figure 6 (to look only: save no other file). In figure 2 the left arm must be ONE continuous arm going down from the shoulder, ending in a hand whose fingers wrap around the pistol grip, with no gap between hand and pistol, like figure 6. If it still shows a raised or bent forearm, a gap, or a third hand, try again, at most 5 more tries, then keep the best one and say that it still fails.

Rules:
- Only create that one output file. Do not change, delete or commit any other file. Never run `git add` on anything under a `raw` folder.
- Do not resize, crop or remove the background.

Prompt:

```
Edit the attached image. Keep everything EXACTLY as it is: the same 8 figures, poses, positions, sizes, colours, papercraft style and the flat magenta (#FF00FF) background. Change ONLY the SECOND figure counting from the left, and only its arm on the LEFT side of the picture. In that figure the forearm is bent and raised, ending near the elbow height, and the brass pistol floats below it with a gap: this is wrong. Erase that raised forearm and hand completely, then draw the arm again hanging straight down and slightly outward from the shoulder, exactly like the left arm of the SIXTH figure, with the brown gloved hand wrapped tightly around the grip of the same pistol, no gap between hand and pistol. The figure has exactly two arms and two hands and one pistol. Fill any uncovered area with the coat or the flat magenta background. Do not change any other figure.
```

## สำหรับ session ที่จะใส่เข้าเกม (Codex ไม่ต้องทำ)

- ผล (2026-11-29): เฟรม 2 ถูกแล้ว เฟรมอื่นเหมือนดิบชุดแรก จึงใช้ `run_up_fix2.png` ทั้งแถวแทน `run_up.png` (ขนาดตัวต่อเนื่องกันทั้ง 8 เฟรม)
- ตัดชีตใหม่ครั้งไหนก็ตาม ในโฟลเดอร์ชั่วคราวต้องตั้งชื่อ `run_up_fix2.png` เป็น `run_up.png` ไม่งั้นปืนเฟรม 2 จะกลับมาหลุดมือ

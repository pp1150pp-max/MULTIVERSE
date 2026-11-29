# ไอคอน Facebook + Discord (ปุ่มติดต่อเรา): prompt สำหรับเจนใน ChatGPT

เจ้าของขอ 2026-11-29: ปุ่ม Facebook กับ Discord ในแถวไอคอนมุมขวาบน ภาพแบบ art เกม (กระดาษตัดแปะ ป้ายกลมขอบทองเหมือนปุ่มอื่น)
ใช้ภาพเดียวกันใต้กล่อง Login และในหน้า "ติดต่อเรา" ของเมนูด้วย

## วิธีเจน

- **แนบภาพ 2 ภาพเป็นตัวอย่างสไตล์:** `public/assets/sprites/paper/ui/ico_bag.png` และ `public/assets/sprites/paper/ui/ico_friends.png`
- เจน 1 ภาพที่มีทั้ง 2 ปุ่ม เซฟไฟล์ดิบไว้ที่ **`art_templates/papercraft_ui/raw/contact_icons.png`**
- ผมจะลบพื้นม่วง ตัดเป็น `ico_facebook.png` และ `ico_discord.png` ขนาด 96×96 เท่าปุ่มอื่น

## Prompt

```
Using the two attached round menu buttons as the exact style, size and colour reference, generate a WIDE image (2:1) with TWO matching round menu buttons for my game, side by side, in the same papercraft style: layered cut coloured paper and card, visible paper fibre, slightly uneven scissor-cut edges, small drop shadows between the paper layers, a round brass and gold paper rim exactly like the references, warm soft light from the upper left.
LEFT button: the face is a deep blue paper disc (#1877F2-like blue) with a bold white paper cut-out lowercase letter "f" in the centre (Facebook).
RIGHT button: the face is a blurple / indigo paper disc (#5865F2-like) with a white paper cut-out of a rounded game-controller-shaped mascot face with two small oval eyes, in the centre (Discord).
Both symbols must be simple, bold and readable at 40 pixels wide. Each button is exactly the same size as the other, centred in its half of the image, with wide empty space around it, nothing touching the edges or each other. Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no shadows on the background. No other text, no other letters, no numbers. Do not use pink, magenta or purple anywhere on the buttons.
```

## สำหรับผม: ใส่เข้าเกม

`node tools/cut_contact_icons.cjs` → `public/assets/sprites/paper/ui/ico_facebook.png`, `ico_discord.png` แล้วเพิ่มชื่อเข้า `PAPER_UI` ใน `src/client/img.ts`
และเปลี่ยน `CODE_ICON.facebook/discord` ใน `src/shared/menuLayout.ts` จาก `blank` + อีโมจิ เป็นภาพ

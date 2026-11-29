# อันดับ: prompt ภาพของหน้าต่างอันดับ (ChatGPT)

เจ้าของเลือกเมื่อ 2026-11-29: เจนเองใน GPT · ระหว่างที่ยังไม่มีภาพ เกมใช้รูปชั่วคราว (ปุ่มเมนู 🏆 · อันดับ 1–3 🥇🥈🥉 · หมวดซ้ายใช้ไอคอนเดิมของเกม · รูปบอสใช้เฟรมแรกของภาพบอสในเกม)

มี 3 แผ่น เจนทีละแผ่นในแชทเดียวกัน · เซฟไฟล์ดิบไว้ที่ `art_templates/leaderboard/raw/` แล้วบอก Claude ให้ตัดและใส่เข้าเกม

## แผ่น 1 → `rank_icons.png` (ถ้วยกับเหรียญ)

แนบ 3 ภาพ: `public/assets/sprites/paper/ui/ico_daily.png`, `public/assets/sprites/paper/ui/ico_album.png` และ `art_templates/papercraft_maps/raw/ref/A7_hub.png`

```
Generate a WIDE image: a sheet of exactly 4 separate game icons in ONE row of 4 equal columns, one icon centred in each cell, generous empty space around each, nothing touching or crossing into another cell. The first two attached images are round menu buttons of my game: copy their style exactly. The third attached image shows the papercraft art style of the game: layered cut coloured paper and card, visible paper fibre, slightly uneven scissor-cut edges, small drop shadows between the paper layers inside each piece, brass and gold paper trims, warm soft light from the upper left.
Icon 1: a round menu button with the SAME brass-framed paper ring, size and background disc as the attached buttons, with a golden paper trophy cup with two handles and a small star on it.
Icon 2: a first-place medal: a gold paper medallion with a laurel wreath and a small crown, hanging from a short red folded-paper ribbon.
Icon 3: a second-place medal of the SAME shape and size as icon 2, in silver paper with a blue ribbon, with a laurel wreath and two small stars.
Icon 4: a third-place medal of the SAME shape and size as icon 2, in bronze copper paper with a green ribbon, with a laurel wreath and one small star.
The medals must stay clear and readable when shrunk to 32 pixels: bold simple shapes, strong contrast. Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no cast shadows on the background. No text, no letters, no numbers, no labels, no grid lines. Do not use pink, magenta or purple on any icon.
```

ลำดับช่อง: `ico_rank` (ปุ่มเมนู), `rank_1`, `rank_2`, `rank_3`

## แผ่น 2 → `category_icons.png` (หมวดแถบซ้าย)

แนบ 2 ภาพ: `public/assets/sprites/paper/ui/ico_album.png` และ `art_templates/papercraft_maps/raw/ref/A7_hub.png`

```
Generate a WIDE image: a sheet of exactly 5 separate game icons in ONE row of 5 equal columns, one icon centred in each cell, all the same visual size, generous empty space around each, nothing touching or crossing into another cell. Papercraft style like the attached images: layered cut coloured paper and card, visible paper fibre, slightly uneven scissor-cut edges, small drop shadows between the paper layers inside each piece, brass and gold paper trims, warm soft light from the upper left. These are category icons WITHOUT a round button frame, each a single bold emblem.
Icon 1 (character level): a golden paper star with a thick upward arrow in front of it.
Icon 2 (first floor bosses): a fierce brown paper bear head with a small gold crown, with two green leaves behind it.
Icon 3 (second floor bosses): a white paper pirate skull wearing a small gold crown, with a dark blue anchor and a curling sea wave behind it.
Icon 4 (card collection): three monster cards fanned out, cream paper with gold borders and a small gem on the front card, no writing on them.
Icon 5 (gold): a neat stack of gold paper coins with one coin standing in front.
Every icon must stay clear and readable when shrunk to 32 pixels: bold simple shapes, strong contrast. Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no cast shadows on the background. No text, no letters, no numbers, no labels, no grid lines. Do not use pink, magenta or purple on any icon.
```

ลำดับช่อง: `cat_level`, `cat_boss1`, `cat_boss2`, `cat_cards`, `cat_gold`

## แผ่น 3 → `boss_portraits.png` (รูปบอส 8 ตัว)

แนบ 9 ภาพ: ภาพบอสในเกมจาก `public/assets/sprites/paper/monsters/` ตามลำดับ `forest_bear.png`, `bog_witch.png`, `yeti.png`, `volcano_heart.png`, `giant_crab.png`, `peg_captain.png`, `ghost_captain.png`, `kraken.png` แล้วตามด้วย `art_templates/papercraft_maps/raw/ref/A7_hub.png`

```
Generate a WIDE image: a sheet of exactly 8 boss portraits in a strict grid of 4 columns x 2 rows, one portrait centred in each cell, all the same visual size, generous empty space between them, nothing touching or crossing into another cell. The first eight attached images are the animation sheets of the 8 bosses of my game, in order; use only the design and colours of each character and draw exactly that character. The last attached image shows the papercraft art style: layered cut coloured paper and card, visible paper fibre, slightly uneven scissor-cut edges, small drop shadows between the paper layers, warm soft light from the upper left.
Each portrait: a head-and-shoulders close-up of that boss, facing the viewer slightly turned, filling most of its cell, menacing but readable.
Row 1: the great forest bear, the bog witch, the yeti, the volcano heart.
Row 2: the giant cannon crab, the peg-leg pirate captain, the ghost ship captain, the kraken.
Every face must stay recognisable when shrunk to 64 pixels. Background ONE perfectly flat solid magenta (#FF00FF), no gradient, no cast shadows on the background. No frames, no text, no letters, no numbers, no labels, no grid lines. Do not use pink, magenta or purple on any character.
```

ลำดับช่อง: `forest_bear` `bog_witch` `yeti` `volcano_heart` / `cannon_crab` `pegleg_captain` `ghost_captain` `kraken`

## ตอนใส่เข้าเกม (Claude)

- แผ่น 1: ตัดเป็น `public/assets/sprites/paper/ui/ico_rank.png` (96 px) และ `rank_1..3.png` (64 px) ใต้ `public/assets/sprites/ui/` · `src/shared/menuLayout.ts` เพิ่ม `rank` ใน `ICON_IMAGES` / `ICON_IMAGE_NAME` แล้วเปลี่ยน `CODE_ICON.rank` เป็น `{ img: 'rank' }` · `src/client/img.ts` เพิ่ม `ico_rank` ใน `PAPER_UI` · `src/client/leaderboard.ts` แทน `MEDALS` ด้วยภาพ
- แผ่น 2: ตัดเป็น `public/assets/sprites/ui/lb_cat_*.png` (96 px) แล้วเปลี่ยน `CATEGORY_ART` ใน `src/client/leaderboard.ts` (ไอคอนบอสแยกชั้นละภาพ)
- แผ่น 3: ตัดเป็น `public/assets/sprites/ui/lb_boss_<id>.png` (128 px) แล้วให้ `bossPicture` ใช้ภาพนี้แทนเฟรมจากภาพบอส

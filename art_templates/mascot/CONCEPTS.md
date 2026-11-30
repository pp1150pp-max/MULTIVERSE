# มาสคอตภูติจิ๋ว: prompt ลองเจนทั้ง 10 ตัว

เจ้าของขอเมื่อ 2026-11-30: มาสคอตเป็น **ภูติจิ๋วผู้หญิงน่ารัก ๆ** แล้วสั่ง "ลองเจนทุกตัว" เพื่อเลือกจากภาพ
(ลูมิภูตแสงใน `PROMPTS.md` เจนแล้วเจ้าของไม่ชอบ พักไว้ก่อน)
ภาพแค่ลองดูหน้าตา ยังไม่ใช่ภาพจริงที่ใช้ในเกม พอเลือกตัวได้แล้ว ผมจะเขียน prompt ชุดเต็มให้ใหม่ (แผ่น 3 มุม, หน้าอารมณ์ 5 แบบ, รูปหน้าในกล่องบทพูด)

## วิธีเจน

มี 2 ทาง เลือกทางไหนก็ได้:

- **ทาง A, ภาพเดียวครบ 10 ตัว** (เร็ว เห็นเทียบกันง่าย): ใช้ prompt ข้อ A ภาพเดียว
- **ทาง B, เจนทีละตัว** (ได้รายละเอียดชัดกว่า): ใช้ prompt ข้อ B แล้วเปลี่ยนบรรทัดตัวละครทีละตัวจากตาราง

ทั้ง 2 ทาง:
- **เปิดแชทใหม่** แล้วแนบภาพต้นแบบสไตล์ `art_templates/style_test/raw/style_5_papercraft.png` ในภาพแรก
- ถ้ามีภาพนี้ แนบเพิ่มได้ จะช่วยให้สัดส่วนตัวละครเข้ากับเกม: `art_templates/papercraft_chars/raw/gunslinger/design.png`
- เซฟไว้ที่ `art_templates/mascot/raw/concepts/` ทาง A ชื่อ `all_fairies.png` ทาง B ชื่อ `fairy_<เลข>_<ชื่อ>.png` เช่น `fairy_01_mira.png`
- พื้นหลังสีครีมเรียบ เพราะเป็นภาพลองดูหน้าตา ยังไม่ต้องตัดพื้น (สีชมพูกับม่วงยังใช้บนตัวได้)

### ข้อความสไตล์กลาง

```
Style: papercraft diorama. Every character is built from layered cut coloured paper and card, visible paper fibre texture, slightly uneven scissor-cut edges, small drop shadows between the paper layers, flat paper pieces joined like paper puppets, warm soft light from the upper left. NOT pixel art, NOT 3D render, NOT anime painting.
```

### ข้อความตัวละครกลาง

```
Each character is a TINY cute fairy girl, a mascot and guide in a fantasy game about travelling between broken dimensions. Chibi proportions about 2 to 2.5 heads tall, a big round head, big friendly eyes, a small smile, small hands, floating in the air with her feet slightly off the ground. Each fairy carries one small DIMENSIONAL PORTAL motif: a round portal made of 2-3 stacked paper rings with a deep navy starry night sky inside it, with tiny white star dots. Simple bold shapes that stay readable when shown very small. Wholesome, cute, fully clothed, child-friendly.
```

---

## A. ภาพเดียวครบ 10 ตัว → `raw/concepts/all_fairies.png`

แนบ `style_5_papercraft.png`

```
The attached image shows the papercraft art style of my game. Use EXACTLY this style.
<ข้อความสไตล์กลาง>
<ข้อความตัวละครกลาง>
Generate a WIDE image (3:2): a character lineup of 10 DIFFERENT fairy girls in 2 rows of 5, every fairy in a three-quarter front view facing slightly to the LEFT, all the same height, all floating at the same height in their row, generous empty space around each, nothing overlapping or touching. Under each fairy, a small plain cream paper tag with her number only (1 to 10), no other text.
Row 1, left to right:
(1) <บรรทัดข้อ 1>
(2) <บรรทัดข้อ 2>
(3) <บรรทัดข้อ 3>
(4) <บรรทัดข้อ 4>
(5) <บรรทัดข้อ 5>
Row 2, left to right:
(6) <บรรทัดข้อ 6>
(7) <บรรทัดข้อ 7>
(8) <บรรทัดข้อ 8>
(9) <บรรทัดข้อ 9>
(10) <บรรทัดข้อ 10>
Background one flat plain warm cream colour, no scenery, no ground.
```

ถ้า GPT ใส่ครบ 10 ตัวในภาพเดียวไม่ไหว (ตัวเพี้ยน ซ้ำ หรือขาด) ให้แบ่งเป็น 2 ภาพ ภาพละ 5 ตัวในแถวเดียว (`all_fairies_1-5.png`, `all_fairies_6-10.png`)

---

## B. เจนทีละตัว → `raw/concepts/fairy_<เลข>_<ชื่อ>.png`

ตัวแรกแนบ `style_5_papercraft.png` ตัวต่อไปในแชทเดิมไม่ต้องแนบซ้ำ

```
The attached image shows the papercraft art style of my game. Use EXACTLY this style.
<ข้อความสไตล์กลาง>
<ข้อความตัวละครกลาง>
Generate a SQUARE image (1:1): ONE fairy girl, shown TWICE side by side: on the left a full-body three-quarter front view facing slightly to the LEFT, on the right a close-up of her face and shoulders smiling. Generous empty space, nothing overlapping.
The fairy: <บรรทัดของตัวนั้นจากตาราง>
Background one flat plain warm cream colour, no scenery, no ground, no text.
```

---

## บรรทัดตัวละคร (ใส่แทน `<บรรทัดข้อ …>`)

| # | ชื่อ | บรรทัดที่ใส่ |
|---|---|---|
| 1 | มิร่า (Mira) | `Mira: short fluffy bob hair in golden-white, a short light-blue dress with a puffy flared skirt, clear dragonfly wings with thin gold edges, a gold hairband with a small round portal on it.` |
| 2 | ปิ๊ป (Pip) | `Pip: red-orange hair in two pigtails, a little leaf hat, a leaf-green tunic dress, yellow butterfly wings with one round portal pattern on each wing, a cheeky grin.` |
| 3 | ลูน่า (Luna) | `Luna: very long silver-lavender hair down to her feet, a crescent moon ornament on her head framing a small round portal, a navy dress dotted with tiny stars, a calm gentle smile.` |
| 4 | ซากุ (Saku) | `Saku: peach-pink hair in two buns with flowers, a cream-white dress, wings shaped like cherry blossom petals, a big flower on her head with a small round portal at its centre, shy and sweet.` |
| 5 | โนว่า (Nova) | `Nova: golden hair in a high ponytail, a white and gold outfit with a short light-blue cape, holding a little wand topped with a star that opens a small round portal, confident smile.` |
| 6 | ฟิซซ์ (Fizz) | `Fizz: short spiky sky-blue hair, brass goggles on her forehead whose two lenses are small round portals, a brown and brass outfit with a little tool belt pouch, curious excited face.` |
| 7 | ดิวดิว (Dewdew) | `Dewdew: aqua hair shaped like a water droplet, a white translucent-looking dress with sparkles, wings like soap bubbles, holding a water droplet that is a tiny round portal, playful smile.` |
| 8 | เอมเบอร์ (Ember) | `Ember: long red-orange hair whose tips look like paper flames, a red and gold dress, wings like sparks, little paper sparks swirling around her forming a round portal ring, fiery determined grin.` |
| 9 | โฮชิ (Hoshi) | `Hoshi: golden-yellow hair in two buns shaped like stars, a navy magic-school uniform with gold trim, holding an open book whose pages show a small round portal, studious happy smile.` |
| 10 | ยูกิ (Yuki) | `Yuki: long straight white-blue hair, a light-blue dress, a fluffy white scarf, wings shaped like snowflakes, a snowflake brooch on her chest with a small round portal at its centre, quiet gentle smile.` |

---

## เจนเสร็จแล้ว

บอกผมใน session นี้ว่าชอบตัวไหน หรือจะผสมก็ได้ (เช่น หน้าตาข้อ 1 กับปีกข้อ 2) ถ้าอยากให้ผมเปิดดูภาพใน `raw/concepts/` ด้วยก็บอกได้
แล้วผมจะเขียน prompt ชุดเต็มของตัวนั้นลง `PROMPTS.md` แทนลูมิ

---

# รอบ 2: โฮชิ (ข้อ 9) หลายแบบ → `raw/concepts/hoshi_variants.png`

เจ้าของเลือกเมื่อ 2026-11-30: **ข้อ 9 โฮชิ** ให้ลองดีไซน์หลายแบบในภาพเดียว
เปิดแชทใหม่ แนบ `style_5_papercraft.png` (ถ้ามีภาพ `all_fairies.png` ให้ตัดเฉพาะตัวที่ 9 แนบไปด้วย) แล้ววาง prompt ด้านล่าง

```
The attached image shows the papercraft art style of my game. Use EXACTLY this style.
Style: papercraft diorama. Every character is built from layered cut coloured paper and card, visible paper fibre texture, slightly uneven scissor-cut edges, small drop shadows between the paper layers, flat paper pieces joined like paper puppets, warm soft light from the upper left. NOT pixel art, NOT 3D render, NOT anime painting.
The character is HOSHI, a TINY cute fairy girl, the mascot and tutor of a fantasy game about travelling between broken dimensions. Chibi proportions about 2 to 2.5 heads tall, a big round head, big friendly eyes, a small smile, small hands, floating in the air with her feet slightly off the ground. She ALWAYS has golden-yellow hair with star shapes in it and carries one small DIMENSIONAL PORTAL motif: a round portal made of 2-3 stacked paper rings with a deep navy starry night sky inside it, with tiny white star dots. Simple bold shapes that stay readable when shown very small. Wholesome, cute, fully clothed, child-friendly.
Generate a WIDE image (3:2): a design exploration sheet of 8 DIFFERENT outfit and design versions of Hoshi in 2 rows of 4. The SAME girl in every version (same face, same golden-yellow hair colour), only the hairstyle details, outfit and props change. Every version in a three-quarter front view facing slightly to the LEFT, all the same height, floating at the same height in their row, generous empty space around each, nothing overlapping or touching. Under each version, a small plain cream paper tag with its number only (1 to 8), no other text.
Row 1, left to right:
(1) Classic: two hair buns shaped like stars, a navy magic-school uniform with gold trim, holding an open book whose pages show a small round portal.
(2) Little witch: hair in two short braids with star clips, a small navy pointed witch hat with a gold star, a short navy cape lined with a starry portal sky, a tiny broom-shaped pen.
(3) Librarian: a neat bun with a star pencil stuck in it, big round glasses whose lenses are small portals, a cream cardigan over a navy dress, hugging a small stack of books.
(4) Star wings: long hair with star buns, gold paper wings shaped like five-pointed stars, a short white and gold dress, a small portal floating above her open palm.
Row 2, left to right:
(5) Astronomer: a short bob with a star hairpin, a navy coat with a star-map pattern, a little brass telescope whose lens is a portal.
(6) Messenger: two pigtails tied with star ribbons, a sailor-collar navy uniform with a red bow, a small satchel whose flap is a portal with letters peeking out.
(7) Hooded traveller: long twin-tails with star clips, a hooded navy cloak with a portal-sky lining, holding a little lantern with a portal glowing inside.
(8) Star teacher: a high ponytail with a big star clip, a white blouse and navy skirt with a gold star badge, holding a small pointer wand topped with a portal ring, a tiny chalkboard floating beside her.
Background one flat plain warm cream colour, no scenery, no ground.
```

เซฟไว้ที่ `art_templates/mascot/raw/concepts/hoshi_variants.png` แล้วบอกผมว่าชอบแบบไหน หรือจะผสมก็ได้ (เช่น ชุดแบบ 3 กับปีกแบบ 4)

# ห้องน้ำโมเดิร์น 3D (three.js + WebGPU + SDF)

**เปิดดู: https://chomromsin.github.io/Bathroom3d/** 

- `site/` เว็บที่ build แล้ว อัปโหลดได้ทั้งโฟลเดอร์ (ไม่โหลดอะไรจากภายนอก)
- `source/` โค้ดต้นฉบับ (Vite)

## เปิดบนเครื่องแบบไหนได้บ้าง

เว็บเลือกแบบที่เหมาะกับเครื่องให้เอง:

| แบบ | ใช้เมื่อ | ทำอะไรได้ |
|---|---|---|
| เต็ม | คอมที่มีการ์ดจอแยก | ทุกอย่าง คำนวณแสงสดด้วย WebGPU |
| เต็ม ลดขนาด | มือถือ แท็บเล็ต การ์ดจอออนบอร์ด ที่มี WebGPU | ทุกอย่าง ความละเอียดปรับตามความเร็วเครื่อง |
| เบา | ไม่มี WebGPU, เชดเดอร์ไม่ผ่าน, หรือรอบก่อนเปิดไม่สำเร็จ | มองรอบห้อง 3 มุม เปลี่ยน 6 ช่วงเวลา 4 โคม และสี แต่เดิน ย้ายของ และเปลี่ยนลายกระเบื้องไม่ได้ |

สลับเองได้ใน ตั้งค่า หรือเติมท้ายลิงก์ `?view=light` / `?view=full`

แบบเบาใช้ภาพที่เรนเดอร์ไว้ใน `source/public/pano` ถ้าแก้รูปทรงหรือตำแหน่งของในห้อง ต้องเรนเดอร์ใหม่ (ราว 15 นาทีบนการ์ดจอแรง):

```powershell
npm.cmd run dev                       # หน้าต่างที่ 1
npm.cmd i --no-save puppeteer-core    # หน้าต่างที่ 2
node tools/bake-pano.mjs
```

## เปิดดูในเครื่อง

ดับเบิลคลิก `site/index.html` แล้วเปิดด้วย Chrome หรือ Edge รุ่นล่าสุด (แบบเบาต้องเปิดผ่านเว็บ เพราะเบราว์เซอร์ไม่ยอมให้อ่านภาพจากโฟลเดอร์ตรงๆ)

## อัปเดตเว็บบน GitHub Pages

แก้โค้ดแล้วสั่ง:

```powershell
cd source
npm.cmd run deploy
```

คำสั่งนี้ build, commit, push ขึ้น `main` แล้วส่งโฟลเดอร์ `site` ไปที่ branch `gh-pages` ซึ่ง GitHub เปิดเป็นเว็บ รอราว 1–2 นาทีจึงเห็นของใหม่

ใช้ `npm.cmd` เพราะ PowerShell บน Windows มักบล็อก `npm` ไว้ ส่วน Mac / Linux ใช้ `npm` ตามปกติ

## ฝังใน WordPress

ใช้บล็อก Custom HTML และหน้าที่ฝังต้องเป็น https ด้วย:

```html
<iframe src="https://chomromsin.github.io/Bathroom3d/" style="width:100%;height:85vh;border:0;border-radius:12px" allow="fullscreen" title="ห้องน้ำ 3D"></iframe>
```

## วางบนโฮสต์อื่น

- อัปโหลดทั้งโฟลเดอร์ `site` ไปไว้ที่ไหนก็ได้ ทุก path เป็นแบบ relative
- ต้องเป็น **https** เพราะเบราว์เซอร์ปิด WebGPU บน http (จะได้แค่แบบเบา)

## การควบคุม

| ทำอะไร | เมาส์ / คีย์บอร์ด | จอสัมผัส |
|---|---|---|
| มองรอบห้อง | ลาก | ลาก |
| เดิน | คลิกพื้น, W A S D (Shift = เร็ว) | แตะพื้น |
| ซูม | ล้อเมาส์ | สองนิ้ว |
| มุมมองสำเร็จรูป | 1–6 | ปุ่มรูปตา |
| เปิดปิดโคม | คลิกที่โคม, L = ทุกดวง | แตะที่โคม |
| เปลี่ยนสีของ | คลิกที่ของชิ้นนั้น | แผง “ของในห้อง” |
| โหมดย้ายของ | M | ปุ่มลูกศรสี่ทิศ |
| หมุนของที่เลือก | Q E หรือล้อเมาส์ตอนลาก | ปุ่มหมุน |
| ขยับทีละ 1 ซม. | ลูกศร (Shift = 5 ซม.) | – |
| เลิกทำ / ทำซ้ำ | Ctrl+Z / Ctrl+Y | ปุ่มด้านบน |
| ซ่อนเมนู | H | – |

ค่าทั้งหมดและตำแหน่งของถูกจำไว้ในเบราว์เซอร์ ล้างได้ที่ ตั้งค่า → คืนค่าเริ่มต้นทั้งหมด

## แก้โค้ด

```powershell
cd source
npm.cmd install
npm.cmd run dev      # http://localhost:5188
npm.cmd run build    # เขียนทับ ../site
```

- สีและวัสดุตั้งต้น: `source/src/scene/palette.js`
- ตำแหน่งและขนาดของแต่ละชิ้น: `source/src/scene/objects.js`
- รูปทรง SDF: `source/src/engine/shaders/sdf.wgsl`
- ข้อความไทย/อังกฤษ: `source/src/ui/i18n.js`

## ไลบรารีและแหล่งอ้างอิง

- [three.js](https://threejs.org) r188 (MIT), ฟอนต์ [IBM Plex Sans Thai](https://github.com/IBM/plex) (OFL) ข้อความลิขสิทธิ์อยู่ใน `site/licenses.md` และ `site/licenses-fonts.txt`
- ท้องฟ้า: S. Hillaire, “A Scalable and Production Ready Sky and Atmosphere Rendering Technique”, EGSR 2020
- ลดนอยส์: C. Schied et al., “Spatiotemporal Variance-Guided Filtering”, HPG 2017
- รูปทรง SDF พื้นฐาน: Inigo Quilez, [distance functions](https://iquilezles.org/articles/distfunctions/)

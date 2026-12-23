# ห้องน้ำโมเดิร์น 3D (three.js + WebGPU + SDF)

**เปิดดู: https://chomromsin.github.io/Bathroom3d/** (Chrome หรือ Edge รุ่นล่าสุด)

- `site/` เว็บที่ build แล้ว อัปโหลดได้ทั้งโฟลเดอร์ (1.5 MB ไม่โหลดอะไรจากภายนอก)
- `source/` โค้ดต้นฉบับ (Vite)

## เปิดดูในเครื่อง

ดับเบิลคลิก `site/index.html` แล้วเปิดด้วย Chrome หรือ Edge รุ่นล่าสุด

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
- ต้องเป็น **https** เพราะเบราว์เซอร์ปิด WebGPU บน http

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

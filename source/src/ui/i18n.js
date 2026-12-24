// Interface text, Thai first. Live text nodes are remembered so that switching
// language does not rebuild the interface.
export const TEXT = {
  title: ['ห้องน้ำโมเดิร์น', 'Modern bathroom'],
  // loading and errors
  loading: ['กำลังเตรียมห้อง', 'Getting the room ready'],
  l_shaders: ['คอมไพล์เชดเดอร์ (ครั้งแรกใช้เวลาสักครู่)', 'Compiling shaders (slow the first time only)'],
  l_bake: ['ปลูกต้นไม้และสร้างวิวนอกหน้าต่าง', 'Growing the plant and the garden outside'],
  l_light: ['รอให้แสงในห้องนิ่ง', 'Letting the light settle'],
  no_title: ['เปิดห้องนี้ไม่ได้ เพราะเบราว์เซอร์ใช้ WebGPU ไม่ได้', 'This room needs WebGPU, which this browser cannot use'],
  no_body: ['เปิดด้วย Chrome หรือ Edge รุ่นล่าสุดบนคอมพิวเตอร์ที่มีการ์ดจอ แล้วเช็กว่าเปิด “การเร่งฮาร์ดแวร์” ในการตั้งค่าเบราว์เซอร์ไว้', 'Open it in a recent Chrome or Edge on a computer with a graphics card, and check that hardware acceleration is on in the browser settings.'],
  no_https: ['หน้านี้เปิดผ่าน http ซึ่งเบราว์เซอร์ปิด WebGPU ไว้ ต้องเปิดผ่าน https หรือ localhost', 'This page was opened over http, where browsers switch WebGPU off. Open it over https or on localhost.'],
  err_title: ['เปิดห้องไม่สำเร็จ', 'The room could not start'],
  err_lost: ['การ์ดจอหยุดทำงานกลางคัน โหลดหน้าใหม่เพื่อเริ่มต่อ การตั้งค่าของคุณยังอยู่', 'The graphics card stopped responding. Reload to continue; your settings are kept.'],
  reload: ['โหลดใหม่', 'Reload'],
  // the light version made of pictures
  l_light_v: ['กำลังโหลดภาพห้อง', 'Loading the pictures of the room'],
  slow_open: ['เปิดแบบเบาแทน', 'Open the light version instead'],
  detail: ['รายละเอียดสำหรับแจ้งปัญหา', 'Details for a bug report'],
  hint_simple: ['ลากเพื่อมองรอบห้อง เปลี่ยนเวลา ไฟ และสีได้', 'Drag to look around. Change the time of day, the lamps and the colours.'],
  is_light: ['กำลังดูแบบเบา เป็นภาพที่เรนเดอร์ไว้ก่อน เดินและย้ายของไม่ได้', 'This is the light version, made of pictures rendered beforehand. Walking and moving things need the full one.'],
  is_full: ['ถ้าเครื่องช้าหรือร้อน ใช้แบบเบาได้ แต่จะเดินและย้ายของไม่ได้', 'If this device is slow or runs hot, there is a light version without walking or moving things.'],
  to_full: ['ลองเปิดแบบเต็ม', 'Try the full version'], to_light: ['เปลี่ยนเป็นแบบเบา', 'Switch to the light version'],
  p_auto: ['เครื่องนี้เปิดแบบเต็มไม่ได้ เลยเปิดแบบเบาให้แทน', 'The full version could not start here, so this is the light one.'],
  p_net: ['โหลดภาพไม่สำเร็จ ลองใหม่อีกครั้ง', 'The picture could not be loaded. Please try again.'],
  // modes and hints
  walk: ['เดินดู', 'Look around'], move: ['ย้ายของ', 'Move things'],
  hint_walk: ['ลากเพื่อมองรอบห้อง คลิกพื้นเพื่อเดิน หรือใช้ W A S D คลิกของเพื่อเปลี่ยนสี', 'Drag to look around. Click the floor to walk there, or use W A S D. Click a thing to recolour it.'],
  hint_walk_t: ['ลากเพื่อมองรอบห้อง แตะพื้นเพื่อเดิน แตะของเพื่อเปลี่ยนสี', 'Drag to look around. Tap the floor to walk there. Tap a thing to recolour it.'],
  hint_move: ['ลากของที่อยากย้าย หมุนด้วย Q E หรือล้อเมาส์ ลากที่ว่างเพื่อมองรอบห้อง', 'Drag what you want to move. Turn it with Q E or the wheel. Drag empty space to look around.'],
  hint_move_t: ['ลากของที่อยากย้าย แตะเพื่อเลือกแล้วใช้ปุ่มหมุน ลากที่ว่างเพื่อมองรอบห้อง', 'Drag what you want to move. Tap to select, then use the turn buttons. Drag empty space to look around.'],
  undo: ['เลิกทำ', 'Undo'], redo: ['ทำซ้ำ', 'Redo'], home_all: ['คืนทุกชิ้นกลับที่เดิม', 'Put everything back'],
  turn_l: ['หมุนทวนเข็ม', 'Turn left'], turn_r: ['หมุนตามเข็ม', 'Turn right'], home: ['คืนที่เดิม', 'Put back'], done: ['เสร็จ', 'Done'],
  taken: ['ที่เดิมมีของอื่นวางอยู่ ย้ายชิ้นนั้นออกก่อน', 'Something else stands there now. Move that first.'],
  no_room: ['ตรงนั้นวางไม่ได้ เลยพากลับไปจุดล่าสุดที่วางได้', 'It does not fit there, so it went back to the last free spot.'],
  // panels
  panel: ['สี', 'Colours'], tab_walls: ['ผนังและพื้น', 'Walls and floor'], tab_things: ['ของในห้อง', 'Things'],
  tiles: ['กระเบื้อง', 'Tiles'], other: ['สีอื่น', 'Other colour'], shape: ['รูปทรง', 'Shape'],
  s0: ['เมโทร', 'Metro'], s1: ['จัตุรัส', 'Square'], s2: ['แนวตั้ง', 'Vertical'], s3: ['หกเหลี่ยม', 'Hexagon'], s4: ['ก้างปลา', 'Herringbone'],
  finish: ['ผิวเคลือบ', 'Finish'], f0: ['เงา', 'Gloss'], f1: ['กึ่งเงา', 'Satin'], f2: ['ด้าน', 'Matt'],
  hand: ['งานทำมือ', 'Handmade'], grout: ['ร่องยาแนว', 'Grout'], grout_c: ['สียาแนว', 'Grout colour'],
  plaster: ['ผนังปูน', 'Plaster'], ceiling: ['เพดาน', 'Ceiling'], floor: ['พื้นหินขัด', 'Terrazzo floor'],
  c_green: ['เขียวขวด', 'Bottle green'], c_sage: ['เขียวเสจ', 'Sage'], c_emerald: ['มรกต', 'Emerald'], c_olive: ['มะกอก', 'Olive'], c_teal: ['น้ำเงินเขียว', 'Teal'], c_blue: ['น้ำเงิน', 'Blue'],
  c_terracotta: ['ดินเผา', 'Terracotta'], c_mustard: ['มัสตาร์ด', 'Mustard'], c_pink: ['ชมพู', 'Pink'], c_cream: ['ครีม', 'Cream'], c_white: ['ขาว', 'White'], c_black: ['ดำ', 'Black'],
  // things and their parts
  cabinet: ['ตู้ใต้อ่าง', 'Cabinet'], counter: ['ท็อปหิน', 'Stone top'], basin: ['อ่างล้างหน้า', 'Basin'], tub: ['อ่างอาบน้ำ', 'Bath'], tubOut: ['ด้านนอก', 'Outside'], tubIn: ['ด้านใน', 'Inside'],
  metal: ['โลหะทุกชิ้น', 'All metal'], towelsets: ['ผ้าขนหนู', 'Towels'], towelA: ['ผืนที่ 1', 'First'], towelB: ['ผืนที่ 2', 'Second'], stool: ['สตูลไม้', 'Wooden stool'],
  toilet: ['ชักโครก', 'Toilet'], windows: ['หน้าต่าง', 'Window'], frame: ['วงกบ', 'Frame'], sill: ['ขอบหิน', 'Stone sill'], door: ['ประตู', 'Door'], plants: ['ต้นไม้', 'Plant'], pot: ['กระถาง', 'Pot'], leaf: ['ใบ', 'Leaves'],
  mat: ['พรมเช็ดเท้า', 'Bath mat'], vase: ['แจกัน', 'Vase'], mug: ['แก้วมัค', 'Mug'], bowl: ['ชาม', 'Bowl'], tray: ['ถาดไม้พาดอ่าง', 'Bath board'], bottle: ['ขวดสบู่เหลว', 'Soap bottle'],
  small: ['เทียน สบู่ ถ้วย', 'Candle, soap, cup'], candle: ['เทียน', 'Candle'], soap: ['สบู่', 'Soap'], cup: ['ถ้วยและจานสบู่', 'Cup and soap dish'],
  wood: ['ลายไม้', 'Wood grain'], paint: ['พ่นสี', 'Painted'], veins: ['ลายหิน', 'Veining'],
  m_brass: ['ทองเหลือง', 'Brass'], m_chrome: ['โครเมียม', 'Chrome'], m_copper: ['ทองแดง', 'Copper'], m_black: ['ดำด้าน', 'Matt black'], m_nickel: ['นิกเกิล', 'Nickel'],
  // object names shown while pointing at things
  o_vanity: ['ตู้ใต้อ่าง', 'Vanity unit'], o_basin: ['อ่างล้างหน้า', 'Basin'], o_mirror: ['กระจก', 'Mirror'], o_sconceL: ['โคมกระจกซ้าย', 'Left mirror lamp'], o_sconceR: ['โคมกระจกขวา', 'Right mirror lamp'], o_pendant: ['โคมเพดาน', 'Ceiling lamp'],
  o_tapsBasin: ['ก๊อกอ่างล้างหน้า', 'Basin taps'], o_tub: ['อ่างอาบน้ำ', 'Bath'], o_tapsTub: ['ก๊อกอ่างอาบน้ำ', 'Bath taps'], o_tray: ['ถาดไม้พาดอ่าง', 'Bath board'], o_candle: ['เทียน', 'Candle'], o_soap: ['จานสบู่', 'Soap dish'], o_plant: ['ต้นไม้', 'Plant'],
  o_rail: ['ราวผ้าขนหนู', 'Towel rail'], o_stool: ['สตูลไม้', 'Wooden stool'], o_towels: ['ผ้าขนหนูพับ', 'Folded towels'], o_paper: ['ที่ใส่กระดาษทิชชู', 'Paper holder'], o_flush: ['ปุ่มกดชักโครก', 'Flush plate'], o_toilet: ['ชักโครก', 'Toilet'], o_mat: ['พรมเช็ดเท้า', 'Bath mat'],
  o_bottle: ['ขวดสบู่เหลว', 'Soap bottle'], o_cup: ['ถ้วยแปรงสีฟัน', 'Toothbrush cup'], o_mug: ['แก้วมัค', 'Mug'], o_bowl: ['ชาม', 'Bowl'], o_vase: ['แจกัน', 'Vase'], o_bulb: ['ไฟลอย', 'Floating light'], o_window: ['หน้าต่าง', 'Window'], o_door: ['ประตู', 'Door'], o_trim: ['คิ้วโลหะ', 'Metal trim'],
  tip_on: ['คลิกเพื่อเปิด', 'click to switch on'], tip_off: ['คลิกเพื่อปิด', 'click to switch off'],
  // light
  scenes: ['ช่วงเวลา', 'Time of day'], morning: ['เช้า', 'Morning'], noon: ['เที่ยง', 'Midday'], cloudy: ['ฟ้าครึ้ม', 'Overcast'], sunset: ['เย็น', 'Late sun'], dusk: ['พลบค่ำ', 'Dusk'], night: ['กลางคืน', 'Night'],
  lamps: ['โคมไฟ', 'Lamps'], sconceL: ['กระจกซ้าย', 'Mirror left'], sconceR: ['กระจกขวา', 'Mirror right'], pendant: ['เพดาน', 'Ceiling'], bulb: ['ไฟลอย', 'Floating light'],
  lamp_c: ['สีและความสว่างของ', 'Colour and brightness of'], warm: ['อุ่น', 'Warm'], neutral: ['นวล', 'Neutral'], cool: ['ขาว', 'Cool'], power: ['ความสว่าง', 'Brightness'], all_on: ['เปิดทุกดวง', 'All on'], all_off: ['ปิดทุกดวง', 'All off'],
  time: ['เวลา', 'Time'], clouds: ['เมฆ', 'Clouds'], play: ['เล่นเวลาทั้งวัน', 'Play the day'], pause: ['หยุดเวลา', 'Stop the day'],
  // view
  view: ['มุมมอง', 'Viewpoint'], v_room: ['ทั้งห้อง', 'Whole room'], v_mirror: ['หน้ากระจก', 'At the mirror'], v_window: ['ริมหน้าต่าง', 'By the window'], v_bath: ['นอนในอ่าง', 'In the bath'], v_seat: ['นั่งชักโครก', 'On the toilet'], v_door: ['หันไปทางประตู', 'Towards the door'],
  height: ['ระดับสายตา', 'Eye level'], fov: ['ความกว้างของภาพ', 'Field of view'],
  // settings
  settings: ['ตั้งค่า', 'Settings'], quality: ['คุณภาพภาพ', 'Picture quality'], q_auto: ['อัตโนมัติ', 'Auto'], q_low: ['ต่ำ', 'Low'], q_medium: ['กลาง', 'Medium'], q_high: ['สูง', 'High'], q_ultra: ['สูงสุด', 'Ultra'],
  facing: ['หน้าต่างหันไปทาง', 'Window faces'], ev: ['ความสว่างของภาพ', 'Exposure'], stats: ['แสดงเฟรมเรตและความละเอียด', 'Show frame rate and resolution'], language: ['ภาษา', 'Language'],
  photo: ['บันทึกภาพ', 'Save picture'], hide: ['ซ่อนเมนู', 'Hide menus'], show: ['แสดงเมนู', 'Show menus'], reset: ['คืนค่าเริ่มต้นทั้งหมด', 'Reset everything'], reset_sure: ['กดอีกครั้งเพื่อคืนค่าทั้งหมด', 'Press again to reset everything'],
  still: ['ภาพนิ่งแล้ว', 'settled'], close: ['ปิด', 'Close'],
};
const COMPASS = { th: ['เหนือ', 'ตะวันออกเฉียงเหนือ', 'ตะวันออก', 'ตะวันออกเฉียงใต้', 'ใต้', 'ตะวันตกเฉียงใต้', 'ตะวันตก', 'ตะวันตกเฉียงเหนือ'], en: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] };

let lang = 'th'; const live = [];
export const t = (k) => { const e = TEXT[k]; if (!e) throw new Error('missing text ' + k); return e[lang === 'en' ? 1 : 0]; };
export const compass = (deg) => COMPASS[lang][Math.round(deg / 45) % 8];
// a text node, or an attribute, that follows the language
export const T = (k) => { const n = document.createTextNode(''); const f = () => { n.data = t(typeof k === 'function' ? k() : k); }; live.push(f); f(); return n; };
export const attr = (el, name, k) => { const f = () => el.setAttribute(name, t(typeof k === 'function' ? k() : k)); live.push(f); f(); return el; };
export const relabel = () => live.forEach((f) => f());
export function setLang(l) { lang = l === 'en' ? 'en' : 'th'; document.documentElement.lang = lang; document.title = t('title'); relabel(); }
export const getLang = () => lang;

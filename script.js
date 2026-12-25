/* =========================================================
   S.Flower Bloom - script.js
   ระบบทั้งหมดของหน้าเว็บ: โหลดสินค้าจาก Supabase, ตะกร้าสินค้า,
   ตัวเลือกสินค้า (สี/ไซซ์/ของเสริม), คำนวณราคา และระบบสั่งซื้อ
   ถูกเรียกใช้จาก index.html ผ่าน <script src="script.js" defer><\/script>
   ========================================================= */

/* ---------------- แก้ไขสินค้าตรงนี้ได้เลย ---------------- */
let PRODUCTS = []; // โหลดจาก Supabase ตอนเปิดหน้าเว็บ (ดูฟังก์ชัน loadProducts ด้านล่าง)
const PAGE_LINK = 'https://m.me/S.Flower.Bloom44';

/* ---------- โหมดปิดราคาทั้งร้าน (สวิตช์อยู่ที่หลังบ้าน admin.html) ----------
   ค่าเริ่มต้น = ซ่อนไว้ก่อน เพื่อกันราคาหลุดเมื่ออ่านค่าจาก Supabase ไม่ทัน/ไม่ได้
   จะแสดงราคาก็ต่อเมื่ออ่านข้อมูลจาก Supabase ได้สำเร็จ และหลังบ้านไม่ได้เปิดสวิตช์ซ่อนราคาไว้ */
let PRICES_HIDDEN = true;
let cloudHidePrices = true;   // ค่าที่อ่านได้ล่าสุดจาก Supabase
/* ---------- โหมดปิดระบบสั่งทำ/ตะกร้า (สวิตช์ "ปิดระบบสั่งทำ / ตะกร้า" ที่หลังบ้าน) ----------
   ยังแสดงราคาตามปกติ แต่ปิดตะกร้า/ปุ่มสั่งทำ ให้ลูกค้าแคปหน้าจอแล้วทักเพจ
   ค่าเริ่มต้น = ปิดไว้ก่อน (เหมือนราคา) — จะเปิดสั่งทำ/ตะกร้าก็ต่อเมื่อหลังบ้านตั้ง orderClosed เป็น false ชัดเจนเท่านั้น */
let ORDERS_CLOSED = true;
let cloudOrderClosed = true; // ค่าที่อ่านได้ล่าสุดจาก Supabase (ช่อง orderClosed)
/* ---------- ยอดสั่งซื้อขั้นต่ำที่นัดรับฟรี (ตั้งค่าที่หลังบ้าน ช่อง freePickupMin) ----------
   ค่าเริ่มต้น 399 — อ่านค่าไม่ได้/ค่าผิดปกติจะใช้ 399 */
const DEFAULT_FREE_PICKUP_MIN = 399;
let FREE_PICKUP_MIN = DEFAULT_FREE_PICKUP_MIN;
let cloudFreePickupMin = DEFAULT_FREE_PICKUP_MIN;
function parseFreePickupMin(v){
  const n = Math.round(Number(v));
  return (Number.isFinite(n) && n >= 1 && n <= 100000) ? n : DEFAULT_FREE_PICKUP_MIN;
}
function setFreePickupMin(v){
  FREE_PICKUP_MIN = parseFreePickupMin(v);
  document.querySelectorAll('.js-free-min').forEach(el => { el.textContent = FREE_PICKUP_MIN.toLocaleString('en-US'); });
}
function setOrdersClosed(v){
  ORDERS_CLOSED = !!v;
  document.documentElement.classList.toggle('orders-closed', ORDERS_CLOSED);
}
function ordersBlocked(){ return PRICES_HIDDEN || ORDERS_CLOSED; } // ปิดสั่งซื้อไม่ว่าด้วยเหตุผลใด (ซ่อนราคา หรือ ปิดสั่งทำ)
let REVIEW_HIDDEN = new Set(); // รูปรีวิวที่ร้านลบออกจากเว็บ (ซ่อน) จากหลังบ้าน — ไม่แสดงในแถบรีวิว/รีวิวทั้งหมด/แกลเลอรีสินค้า
let REVIEW_TAGS = {};         // ป้ายสินค้าของรูปรีวิว { 'review12.jpg': ['s13'] } จากหลังบ้าน (ช่อง reviewsJson) — ว่าง = รีวิวไม่ผูกสินค้า
let cloudStamp = null;        // ตราเวลา+สถานะสวิตช์+เวลาแก้ตัวเลือกร้านล่าสุดจาก Supabase
let cloudOptions = null;      // ตัวเลือกร้าน (หมวดหมู่/ชนิดดอกไม้/ขนาด) ที่แก้จากหลังบ้าน null = ใช้ค่าเริ่มต้นในไฟล์นี้
let CATALOG_DOC_STAMP = null; // ตราที่ใช้ตอนโหลดหน้านี้ (null = ไม่ได้ใช้ข้อมูลจาก Supabase)
let SITE_CFG = null;           // ค่า "แต่งหน้าร้าน" จากหลังบ้าน (ช่อง siteJson) — null = ใช้ค่าตั้งต้นในโค้ด/HTML
let SITE_SHOP_NAME = 'S.Flower Bloom';
let _siteReadyRes; const SITE_READY = new Promise(r => { _siteReadyRes = r; }); // แบนเนอร์/ป๊อปอัปรอจนรู้ค่าตั้งก่อนค่อยเริ่ม
const PRICE_ASK_SHORT = 'สอบถามราคาทางเพจ';
const PRICE_LOADING_SHORT = 'กำลังโหลดราคา…';
let PRICES_PENDING = false;   // true = ยังไม่รู้สถานะราคาจาก Supabase (โหลดไม่ทัน/เน็ตช้า) — ยังซ่อนราคาไว้เหมือนเดิม แต่โชว์ว่า "กำลังโหลดราคา…" แทนข้อความให้ไปถามเพจ

/* ---------- ธีมตามเทศกาล (12 เดือน) ----------
   ร้านเลือกเองที่หลังบ้าน: ตั้งค่าร้าน › ธีมหน้าร้านตามเทศกาล → เก็บเป็น siteJson.festival
     '' หรือไม่มีค่า = ปิด · 'auto' = ใช้ธีมของเดือนปัจจุบันเอง (FESTIVAL_MONTHS) · ชื่อธีม (เช่น 'christmas') = ขึ้นธีมนั้นทุกวันจนกว่าจะเปลี่ยน/ปิด
   สีของแต่ละธีมอยู่ท้ายไฟล์ style.css (html[data-theme="ชื่อธีม"]) · ชื่อธีมในตารางนี้ต้องตรงกับ style.css และรายการใน admin.js (FESTIVAL_OPTIONS)
   fx = รูปแบบอนุภาคที่ลอย · fill/stroke = สี "r,g,b" ของอนุภาค
   ลองดูเฉพาะแท็บตัวเอง (ลูกค้าไม่เห็น): เติม ?theme=ชื่อธีม ท้ายลิงก์ · ปิด: ?theme=off (จำไว้ตลอดที่เปิดแท็บนั้น) */
const FESTIVALS = {
  newyear:     { fx:'sparkle', fill:'205,160,40' },
  valentine:   { fx:'heart',   fill:'232,67,122' },
  womens:      { fx:'petal',   fill:'176,128,222' },
  songkran:    { fx:'drop',    fill:'58,160,226' },
  sunflower:   { fx:'petal',   fill:'244,190,30' },
  rainy:       { fx:'rain',    fill:'88,124,196' },
  daisy:       { fx:'bubble',  fill:'70,190,150' },
  mothers:     { fx:'petal',   fill:'255,255,255', stroke:'140,184,218' },
  autumn:      { fx:'leaf',    fill:'190,84,44' },
  halloween:   { fx:'ember',   fill:'235,112,22' },
  loykrathong: { fx:'light',   fill:'236,170,40' },
  christmas:   { fx:'snow',    fill:'214,232,248', stroke:'140,178,212' }
};
const FESTIVAL_MONTHS = ['newyear','valentine','womens','songkran','sunflower','rainy','daisy','mothers','autumn','halloween','loykrathong','christmas']; // ม.ค. → ธ.ค.
let festivalMode = '';       // ค่าจากหลังบ้าน: '' | 'auto' | ชื่อธีม · จำค่าล่าสุดในเครื่องลูกค้า กันหน้าแวบก่อนโหลดข้อมูลเสร็จ
try{
  const c = localStorage.getItem('sfbFest');
  if(c === 'auto' || (c && FESTIVALS[c])) festivalMode = c;
  localStorage.removeItem('sfbFestOff');   // คีย์ของเวอร์ชันแรก (สวิตช์เดียว) เลิกใช้แล้ว
}catch(_){}
let festivalCur = '';
const festivalFx = { stopSeason:null, cv:null, raf:0, rt:0, onResize:null, onVis:null };
function festivalPick(){
  let q = '';
  try{
    q = new URLSearchParams(location.search).get('theme') || '';
    if(q) sessionStorage.setItem('sfbTheme', q); else q = sessionStorage.getItem('sfbTheme') || '';
  }catch(_){}
  if(q === 'off' || q === 'none') return '';
  if(q && FESTIVALS[q]) return q;
  if(festivalMode === 'auto') return FESTIVAL_MONTHS[new Date().getMonth()];   // เดือนตามเวลาเครื่องผู้เข้าชม
  return FESTIVALS[festivalMode] ? festivalMode : '';
}
function festivalFxStop(){
  const f = festivalFx;
  if(f.stopSeason){ f.stopSeason(); f.stopSeason = null; }
  if(f.raf){ cancelAnimationFrame(f.raf); f.raf = 0; }
  clearTimeout(f.rt);
  if(f.onResize){ window.removeEventListener('resize', f.onResize); f.onResize = null; }
  if(f.onVis){ document.removeEventListener('visibilitychange', f.onVis); f.onVis = null; }
  if(f.cv && f.cv.parentNode) f.cv.parentNode.removeChild(f.cv);
  f.cv = null;
}
// อนุภาคลอย — อยู่ใต้แถบบน (1000) และใต้หน้าต่าง/ตะกร้าทั้งหมด · fx: snow heart sparkle petal drop rain bubble leaf ember light
function festivalFxStart(cfg){
  if(festivalCur === 'christmas' || festivalCur === 'valentine'){
    festivalFx.stopSeason = startShopSeason(festivalCur);
    if(festivalFx.stopSeason) return;
  }
  if(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return; // เครื่องตั้งลดแอนิเมชัน → ไม่ขยับ
  const f = festivalFx, fx = cfg.fx, fill = cfg.fill || '255,255,255', stroke = cfg.stroke || '';
  const cv = document.createElement('canvas');
  cv.className = 'sfb-fx';
  cv.setAttribute('aria-hidden', 'true');
  const cx = cv.getContext('2d');
  if(!cx) return;
  document.body.appendChild(cv);
  f.cv = cv;
  const up = fx === 'heart' || fx === 'bubble' || fx === 'ember' || fx === 'light';   // ลอยขึ้น (นอกนั้นตกลง)
  const R = { snow:[1.6,4.4], heart:[6,15], sparkle:[3,7], petal:[4,8], drop:[3,6], rain:[8,16], bubble:[3,8], leaf:[5,9], ember:[1.4,3.4], light:[3,7] }[fx];
  const V = { snow:[14,36], heart:[12,28], sparkle:[10,24], petal:[16,34], drop:[40,80], rain:[220,320], bubble:[14,30], leaf:[16,34], ember:[16,36], light:[8,18] }[fx];
  const A = { snow:[.55,.9], heart:[.25,.55], sparkle:[.5,.95], petal:[.5,.85], drop:[.45,.8], rain:[.3,.5], bubble:[.5,.8], leaf:[.55,.9], ember:[.5,.9], light:[.5,.9] }[fx];
  const N = { snow:[26,46], heart:[12,18], sparkle:[16,30], petal:[14,26], drop:[22,40], rain:[40,80], bubble:[12,22], leaf:[12,20], ember:[14,26], light:[10,18] }[fx];
  const rnd = (r) => r[0] + Math.random() * (r[1] - r[0]);
  const spin = fx === 'petal' || fx === 'leaf';
  let W = 0, H = 0, dpr = 1, items = [], last = 0;
  function size(){
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function make(initial){
    return {
      x: Math.random() * W,
      y: initial ? Math.random() * H : (up ? H + 20 : -20),
      r: rnd(R), v: rnd(V), a: rnd(A),
      ph: Math.random() * 6.28, sw: fx === 'rain' ? 0 : 8 + Math.random() * 16,   // แกว่งซ้ายขวา
      rot: Math.random() * 6.28, vr: (Math.random() - .5) * 2.2
    };
  }
  function reset(){
    size();
    const n = Math.round(W < 860 ? N[0] : N[1]);
    items = [];
    for(let i = 0; i < n; i++) items.push(make(true));
  }
  const rgba = (a) => 'rgba(' + fill + ',' + a + ')';
  function heart(s){
    cx.beginPath();
    cx.moveTo(0, s * .3);
    cx.bezierCurveTo(0, 0, -s * .5, 0, -s * .5, s * .3);
    cx.bezierCurveTo(-s * .5, s * .6, 0, s * .8, 0, s);
    cx.bezierCurveTo(0, s * .8, s * .5, s * .6, s * .5, s * .3);
    cx.bezierCurveTo(s * .5, 0, 0, 0, 0, s * .3);
    cx.fill();
  }
  function draw(p, t){
    cx.save();
    cx.translate(p.x, p.y);
    if(spin) cx.rotate(p.rot);
    const r = p.r;
    if(fx === 'snow'){
      cx.beginPath(); cx.arc(0, 0, r, 0, 6.2832);
      cx.fillStyle = rgba(p.a); cx.fill();
      cx.lineWidth = .8; cx.strokeStyle = 'rgba(' + stroke + ',' + (p.a * .7) + ')'; cx.stroke();
    }else if(fx === 'heart'){
      cx.fillStyle = rgba(p.a); heart(r * 2);
    }else if(fx === 'sparkle'){          // ดาว 4 แฉก กะพริบ
      const tw = p.a * (.6 + .4 * Math.sin(p.ph * 3)), s = r * 1.3, k = s * .3;
      cx.beginPath();
      cx.moveTo(0, -s); cx.lineTo(k, -k); cx.lineTo(s, 0); cx.lineTo(k, k);
      cx.lineTo(0, s); cx.lineTo(-k, k); cx.lineTo(-s, 0); cx.lineTo(-k, -k); cx.closePath();
      cx.fillStyle = rgba(tw); cx.fill();
    }else if(fx === 'petal'){
      cx.beginPath(); cx.ellipse(0, 0, r * .55, r, 0, 0, 6.2832);
      cx.fillStyle = rgba(p.a); cx.fill();
      if(stroke){ cx.lineWidth = .9; cx.strokeStyle = 'rgba(' + stroke + ',' + (p.a * .8) + ')'; cx.stroke(); }
    }else if(fx === 'drop'){
      cx.beginPath();
      cx.moveTo(0, -r * 1.8);
      cx.bezierCurveTo(r * .2, -r * .8, r, -r * .2, r, r * .35);
      cx.arc(0, r * .35, r, 0, Math.PI);
      cx.bezierCurveTo(-r, -r * .2, -r * .2, -r * .8, 0, -r * 1.8);
      cx.fillStyle = rgba(p.a); cx.fill();
    }else if(fx === 'rain'){
      cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(-r * .25, -r);
      cx.lineWidth = 1; cx.strokeStyle = rgba(p.a); cx.stroke();
    }else if(fx === 'bubble'){
      cx.beginPath(); cx.arc(0, 0, r, 0, 6.2832);
      cx.fillStyle = rgba(p.a * .18); cx.fill();
      cx.lineWidth = 1; cx.strokeStyle = rgba(p.a); cx.stroke();
      cx.beginPath(); cx.arc(-r * .35, -r * .35, r * .22, 0, 6.2832);
      cx.fillStyle = 'rgba(255,255,255,' + p.a + ')'; cx.fill();
    }else if(fx === 'leaf'){
      cx.beginPath();
      cx.moveTo(0, -r); cx.quadraticCurveTo(r * .9, -r * .1, 0, r); cx.quadraticCurveTo(-r * .9, -r * .1, 0, -r);
      cx.fillStyle = rgba(p.a); cx.fill();
    }else if(fx === 'ember'){            // ประกายไฟลอยขึ้น กะพริบ
      const fl = p.a * (.65 + .35 * Math.sin(p.ph * 4));
      cx.beginPath(); cx.arc(0, 0, r * 2.4, 0, 6.2832); cx.fillStyle = rgba(fl * .22); cx.fill();
      cx.beginPath(); cx.arc(0, 0, r, 0, 6.2832); cx.fillStyle = rgba(fl); cx.fill();
    }else if(fx === 'light'){            // แสงเทียนนวลๆ ลอยขึ้นช้าๆ
      const g = cx.createRadialGradient(0, 0, 0, 0, 0, r * 3.2);
      g.addColorStop(0, rgba(p.a * .55)); g.addColorStop(1, rgba(0));
      cx.fillStyle = g; cx.beginPath(); cx.arc(0, 0, r * 3.2, 0, 6.2832); cx.fill();
      cx.beginPath(); cx.arc(0, 0, r * .55, 0, 6.2832); cx.fillStyle = rgba(Math.min(1, p.a + .1)); cx.fill();
    }
    cx.restore();
  }
  function frame(t){
    f.raf = requestAnimationFrame(frame);
    const dt = last ? Math.min((t - last) / 1000, 0.05) : 0.016; last = t;
    cx.clearRect(0, 0, W, H);
    for(let i = 0; i < items.length; i++){
      let p = items[i];
      p.ph += dt * 0.9;
      p.rot += p.vr * dt;
      p.x += (fx === 'rain' ? -14 : Math.sin(p.ph) * p.sw) * dt;
      p.y += (up ? -p.v : p.v) * dt;
      if(up ? p.y < -30 : p.y > H + 30){ items[i] = p = make(false); }
      draw(p, t);
    }
  }
  function run(){ if(!f.raf){ last = 0; f.raf = requestAnimationFrame(frame); } }
  function stop(){ if(f.raf){ cancelAnimationFrame(f.raf); f.raf = 0; } }
  reset(); run();
  f.onVis = () => { document.hidden ? stop() : run(); };
  f.onResize = () => { clearTimeout(f.rt); f.rt = setTimeout(reset, 200); };
  document.addEventListener('visibilitychange', f.onVis);
  window.addEventListener('resize', f.onResize);
}
// เฉพาะคริสต์มาสและวาเลนไทน์ แยกของตกแต่งบนสไลด์ออกจากอนุภาคทั่วหน้าร้าน
function startShopSeason(theme) {
  const root = document.documentElement;
  const hero = document.getElementById('dtHero');
  const catalog = document.getElementById('catalog');
  const field = document.createElement('canvas');
  const trim = document.createElement('canvas');
  const rose = theme === 'valentine';
  if (
    !hero ||
    !catalog ||
    !field.getContext('2d') ||
    !trim.getContext('2d') ||
    !window.Path2D ||
    !window.ResizeObserver ||
    !window.IntersectionObserver
  )
    return null;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const copy = hero.querySelector('.dt-hero-copy');
  const visible = new Set();
  const inView = new IntersectionObserver(
    (entries) => {
      for (const item of entries) {
        if (item.isIntersecting) visible.add(item.target);
        else visible.delete(item.target);
      }
    },
    { rootMargin: '40px' }
  );
  function watchCards() {
    inView.disconnect();
    visible.clear();
    catalog.querySelectorAll('.card-body').forEach((el) => inView.observe(el));
  }
  const cards = new MutationObserver(watchCards);
  cards.observe(catalog, { childList: true });
  watchCards();
  field.className = 'sfb-fx';
  // เหนือหน้ารีวิว (1041) และไม่รับการคลิก
  field.style.zIndex = '1042';
  trim.className = 'sfb-hero-fx';
  trim.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:10';
  for (const layer of [field, trim]) layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(field);
  hero.appendChild(trim);

  let raf = 0,
    last = 0,
    time = 1.62,
    onScreen = false,
    disposed = false;
  let drawField, drawTrim, fieldKey, trimKey;
  const heroObserver = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
  });
  heroObserver.observe(hero);

  function resize() {
    const small = window.innerWidth < 860;
    const ratio = Math.min(window.devicePixelRatio || 1, small ? 1.75 : 1.5);
    const w = root.clientWidth,
      h = root.clientHeight;
    const nextField = [w, h, small, ratio].join('/');
    const nextTrim = [hero.clientWidth, hero.clientHeight, small, ratio].join('/');
    if (w && h && fieldKey !== nextField) {
      fieldKey = nextField;
      field.width = Math.round(w * ratio);
      field.height = Math.round(h * ratio);
      field.style.width = w + 'px';
      field.style.height = h + 'px';
      drawField = seasonPainter(field, small, rose, { w, h });
    }
    if (hero.clientWidth && hero.clientHeight && trimKey !== nextTrim) {
      trimKey = nextTrim;
      trim.width = Math.round(hero.clientWidth * ratio);
      trim.height = Math.round(hero.clientHeight * ratio);
      drawTrim = seasonPainter(trim, small, rose);
    }
  }
  // จำกัดอัตราการวาดภาพเพื่อลดงานบนมือถือ ไม่วาดแบนเนอร์เมื่อเลื่อนพ้นจอ
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (last && now - last < 31) return;
    if (last) time += Math.min(0.08, (now - last) / 1000);
    last = now;
    const quiet = Array.from(visible, (el) => el.getBoundingClientRect());
    if (onScreen) {
      const uploaded = root.classList.contains('hcar-up');
      if (copy && !uploaded) quiet.push(copy.getBoundingClientRect());
      if (drawTrim) drawTrim(time, uploaded);
    }
    if (drawField) drawField(time, false, quiet);
  }
  function sync() {
    const hide =
      disposed ||
      reduced.matches ||
      document.hidden ||
      root.classList.contains('pd-open') ||
      root.classList.contains('no-anim');
    if (hide) {
      cancelAnimationFrame(raf);
      raf = last = 0;
      field.hidden = trim.hidden = true;
    } else if (!raf) {
      field.hidden = trim.hidden = false;
      raf = requestAnimationFrame(frame);
    }
  }
  const sizeObserver = new ResizeObserver(resize);
  sizeObserver.observe(hero);
  const state = new MutationObserver(sync);
  state.observe(root, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('resize', resize);
  if (reduced.addEventListener) reduced.addEventListener('change', sync);
  else reduced.addListener(sync);
  resize();
  sync();
  return function stop() {
    disposed = true;
    sync();
    for (const ob of [state, sizeObserver, cards, heroObserver, inView]) ob.disconnect();
    visible.clear();
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', sync);
    if (reduced.removeEventListener) reduced.removeEventListener('change', sync);
    else reduced.removeListener(sync);
    trim.remove();
    field.remove();
  };
}

function seasonPainter(canvas, small, rose, screen = null) {
  const g = canvas.getContext('2d'),
    W = screen ? screen.w : small ? 366 : 1425,
    H = screen ? screen.h : small ? 188.44 : 600,
    pi = Math.PI,
    tau = 2 * pi,
    { sin, cos } = Math;
  let seed = 741;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    clamp = (x) => Math.min(1, Math.max(0, x));
  const particles = Array.from({ length: 154 }, (_, i) => ({
    x: rnd(),
    y: (0.17 + i * 0.61803) % 1,
    d: rnd(),
    a: tau * rnd(),
    v: rnd(),
    b: tau * rnd()
  }));
  const branch = document.createElement('canvas');
  if (!screen && !rose) {
    branch.width = 550;
    branch.height = 458;
  }
  const c = branch.getContext('2d');
  c.scale(2, 2);
  function twig(x, y, l, a, depth) {
    c.save();
    c.translate(x, y);
    c.rotate(a);
    c.lineCap = 'round';
    c.lineWidth = depth ? 2.5 : 1.3;
    c.strokeStyle = '#73522a';
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(l, 0);
    c.stroke();
    for (let i = 0; i < l; i += 1.25) {
      for (let k of [-1, 1]) {
        if (depth && i % 20 === 0 && i < l * 0.83)
          twig(i, 0, (0.32 + rnd() * 0.25) * (l - i * 0.82), k * (0.27 + rnd() * 0.58), 0);
        const n = (7 + 14 * rnd()) * Math.min(1, (l + 8 - i) / 30);
        c.beginPath();
        c.lineWidth = 0.55 + rnd() * 0.85;
        c.strokeStyle = ['#12472e', '#276042', '#173f32', '#50805b', '#91a86c'][Math.floor(rnd() * 4.25)];
        c.moveTo(i, 0);
        c.quadraticCurveTo(i + n * 0.5, n * 0.46 * k, i + n, n * k * (0.3 + rnd() * 0.65));
        c.stroke();
      }
    }
    c.restore();
  }
  if (!screen && !rose) {
    twig(-13, 7, 147, 0.42, 1);
    twig(-10, 8, 173, 0.06, 1);
    twig(0, 0, 123, 1.28, 1);
  }
  function beam(x, y, r, middle, edge) {
    const b = g.createRadialGradient(x, y, 0, x, y, r);
    b.addColorStop(0, middle);
    b.addColorStop(1, edge);
    g.fillStyle = b;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  function lamp(x, y, r, intensity) {
    g.save();
    g.globalAlpha *= intensity;
    beam(x, y, r * 5, '#ffba36e8', '#ffc64700');
    g.fillStyle = '#fffbcf';
    g.beginPath();
    g.arc(x, y, r, 0, tau);
    g.fill();
    g.restore();
  }
  function star(x, y, r, intensity) {
    g.save();
    g.globalAlpha *= intensity;
    g.translate(x, y);
    beam(0, 0, r * 1.65, '#ffd060ea', '#ffbc3200');
    g.beginPath();
    g.moveTo(0, -r);
    for (let j = 0; j < 4; j++) {
      g.quadraticCurveTo(0.075 * r, -0.075 * r, r, 0);
      g.rotate(pi / 2);
    }
    g.fillStyle = '#fffce3';
    g.fill();
    g.restore();
  }
  function ornament(x, len, r, red, t) {
    g.save();
    g.translate(x, 0);
    g.rotate(0.078 * sin(1.66 * t + x));
    g.strokeStyle = '#bc9542';
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, len);
    g.stroke();
    g.translate(0, len + r);
    g.fillStyle = '#bc8e36';
    g.fillRect(-r * 0.25, -1.26 * r, r * 0.5, r * 0.4);
    let b = g.createRadialGradient(-0.42 * r, -0.46 * r, 0.02 * r, 0, 0, r);
    (red
      ? ['#ffe0c3', '#fa5556', '#b1092b', '#680d24', '#d83344']
      : ['#fffdf0', '#ffe7a0', '#e7b559', '#a46623', '#e8b668']
    ).forEach((s, i) => b.addColorStop([0, 0.2, 0.53, 0.89, 1][i], s));
    g.fillStyle = b;
    g.beginPath();
    g.arc(0, 0, r, 0, tau);
    g.fill();
    star(-0.39 * r, -0.48 * r, r * (0.31 + 0.17 * sin(t * 2.8)), 0.99);
    g.restore();
  }
  function fir(t) {
    g.save();
    g.translate(0, H - (small ? 3 : 5));
    g.scale(small ? 0.17 : 1, small ? -0.17 : -1);
    g.drawImage(branch, 0, 0, 275, 229);
    [
      [18, 78],
      [59, 49],
      [17, 24],
      [105, 14],
      [139, 26],
      [81, 31],
      [34, 101]
    ].forEach(([x, y], i) => lamp(x, y, 3.5, 0.72 + 0.27 * sin(2.75 * t + i * 1.6)));
    g.restore();
    if (!small) {
      g.save();
      g.translate(0, 65);
      g.scale(0.55, 0.55);
      ornament(54, 88, 27, true, t);
      ornament(124, 46, 18, false, t);
      g.drawImage(branch, 0, 0, 275, 229);
      lamp(34, 47, 4, 0.84);
      lamp(94, 25, 4, 0.91);
      lamp(141, 14, 3, 0.74);
      g.restore();
    }
    for (let i = 0; i < 2; i++) {
      const k = 0.5 + 0.5 * sin(t * 2.6 + i * pi);
      star(
        small ? 90 + (i ? 55 : -55) : 412 + (i ? 83 : -83),
        small ? 22 : 111,
        (small ? 4 : 9) * (1 + k),
        0.69 + 0.31 * k
      );
    }
  }
  const crystals = new Path2D();
  for (let j = 0; j < 6; j++) {
    const a = (j * pi) / 3;
    function xy(x, y) {
      return [x * cos(a) - y * sin(a), x * sin(a) + y * cos(a)];
    }
    crystals.moveTo(0, 0);
    crystals.lineTo(...xy(0, 1));
    for (let s of [-1, 1]) {
      crystals.moveTo(...xy(0.25 * s, 0.82));
      crystals.lineTo(...xy(0, 0.57));
      crystals.moveTo(...xy(0.14 * s, 0.47));
      crystals.lineTo(...xy(0, 0.32));
    }
  }
  const marks = small
    ? [
        [124, 43],
        [166, 117],
        [124, 145],
        [29, 31],
        [266, 121],
        [358, 95]
      ]
    : [
        [479, 104],
        [560, 397],
        [481, 499],
        [120, 63],
        [1035, 374],
        [1395, 294]
      ];
  const lights = small
    ? [
        [10, 34],
        [31, 9],
        [51, 11],
        [356, 26],
        [336, 7],
        [340, 176],
        [15, 136]
      ]
    : [
        [38, 64],
        [89, 13],
        [127, 13],
        [1400, 171],
        [1360, 22],
        [1328, 558],
        [14, 313]
      ];
  // กลีบโค้งหมุนตามลม สลับผิวด้านสว่างและด้านเข้ม
  function drawRose(p, i, t, size) {
    const tiltAngle = p.a + t * (1.35 + p.d * 0.66) + sin(t * 1.8 + p.b) * 0.65;
    const roll = p.b + 0.82 * sin(t * 1.8 + p.a) + t * (p.v - 0.5) * 1.5;
    const tilt = cos(tiltAngle),
      curl = sin(tiltAngle);
    g.rotate(roll);
    g.scale(size, size);
    function point(u, v) {
      const h = 0.32 * (u * u + v * v) - 0.12 * v + 0.16 * u * v;
      return [u * tilt + h * curl, v * 0.89 + 0.12 * u * curl];
    }
    const edge = new Path2D();
    edge.moveTo(...point(0, 1));
    function curve(a, b, c, d, e, f) {
      edge.bezierCurveTo(...point(a, b), ...point(c, d), ...point(e, f));
    }
    curve(-0.42, 0.89, -1.1, 0.28, -0.92, -0.54);
    curve(-0.84, -1.05, -0.34, -1.11, -0.07, -0.88);
    curve(0.34, -1.14, 0.88, -0.94, 0.9, -0.55);
    curve(1.03, 0.14, 0.5, 0.82, 0, 1);
    edge.closePath();
    const light = i % 3 === 0 || tilt < -0.28;
    const color = g.createLinearGradient(-0.6, -0.83, 0.47, 0.78);
    color.addColorStop(0, light ? '#fff0ed' : '#ff91a8');
    color.addColorStop(0.32, light ? '#ffa7b6' : '#ea375f');
    color.addColorStop(0.85, light ? '#e85a7b' : '#9e0936');
    color.addColorStop(1, light ? '#fee2db' : '#ff8493');
    g.fillStyle = color;
    g.fill(edge);
    g.clip(edge);
    g.lineWidth = 0.045;
    g.strokeStyle = '#ffd5c784';
    g.stroke(edge);
    g.beginPath();
    g.moveTo(...point(0, 1));
    g.quadraticCurveTo(...point(-0.16, 0.12), ...point(0.21, -0.86));
    g.lineTo(...point(0.88, -0.8));
    g.lineTo(...point(0.95, 0.98));
    g.closePath();
    g.fillStyle = 'rgba(255,204,219,' + (0.12 + 0.1 * curl) + ')';
    g.fill();
  }
  function valentines(t, uploaded) {
    const points = small
      ? [
          [14, 42],
          [352, 160],
          [179, 22],
          [289, 151]
        ]
      : [
          [75, 166],
          [740, 479],
          [1310, 142],
          [121, 479],
          [775, 95],
          [1380, 452]
        ];
    points.forEach(([x, y], i) => {
      const k = (0.5 + 0.5 * sin(t * 2.25 + 2.3 * i)) ** 3;
      star(x, y, (small ? 5 : 14) * (0.5 + k), 0.28 + 0.62 * k);
    });
    if (uploaded) return;
    // ปลายริบบิ้นและหัวใจบริเวณมุมล่าง เว้นพื้นที่ป้ายทักทายและปุ่ม
    g.save();
    g.translate(0, H - 5);
    if (small) g.scale(0.21, 0.21);
    const satin = g.createLinearGradient(0, -75, 0, 0);
    ['#9c1845', '#ee6a91', '#ffd2dd', '#c01a52'].forEach((color, i) => satin.addColorStop(i / 3, color));
    g.fillStyle = satin;
    g.beginPath();
    g.moveTo(-2, -76);
    g.bezierCurveTo(51, -113, 51, -8, 160, -22);
    g.bezierCurveTo(107, -27, 114, 4, 64, -6);
    g.bezierCurveTo(24, -14, 21, -69, -2, -29);
    g.fill();
    g.translate(44, -47 + 2 * sin(t * 1.4));
    g.rotate(-0.22 + 0.06 * sin(t * 1.6));
    g.beginPath();
    g.moveTo(0, 25);
    g.bezierCurveTo(-65, -14, -19, -49, 0, -21);
    g.bezierCurveTo(19, -49, 65, -14, 0, 25);
    g.fillStyle = '#be1547';
    g.fill();
    g.strokeStyle = '#ffdfba';
    g.lineWidth = 2;
    g.stroke();
    star(-14, -18, 9, 0.67 + 0.3 * cos(t * 3));
    g.restore();
  }

  function draw(t, uploaded, quiet = []) {
    g.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    g.clearRect(0, 0, W, H);

    if (!screen) {
      g.save();
      g.beginPath();
      g.rect(0, 0, W, H - (small ? 4 : 5));
      g.clip();
      if (rose) valentines(t, uploaded);
      else if (uploaded) {
        lights.forEach(([x, y], i) => lamp(x, y, small ? 2.45 : 6, 0.63 + 0.36 * sin(t * 2.48 + i * 1.55)));
        marks.forEach(([x, y], i) => {
          let p = (0.5 + 0.5 * cos(t * 2.5 + i * 2.4)) ** 4;
          star(x, y, (small ? 11 : 30) * (0.36 + 0.87 * p), 0.4 + 0.59 * p);
        });
        const s = (t % 6) / 3.4;
        if (s < 1) {
          const x = small ? 77 + 146 * s : 289 + 388 * s;
          const y = small ? 123 - 7.6 * sin(s * tau) - 20 * s ** 5 : 405 - 16 * sin(s * tau) - 52 * s ** 6;
          star(x, y, small ? 5 : 13, sin(pi * s) ** 2 * 0.84);
        }
      } else fir(t);
      g.restore();
      return;
    }
    const count = rose ? (small ? 21 : 42) : small ? 66 : 154;
    for (let i = 0; i < count; i++) {
      const p = particles[i],
        d = p.d;
      const rate = ((small ? 1 : 1.3) * (26 + 41 * d + 8 * p.v)) / (H + 40),
        u = (p.y + t * rate) % 1;
      const y = (H + 40) * u - 20 + 4 * sin(t * 1.55 + p.b);
      const x =
        W * p.x +
        (small ? 18 : 39) *
          (sin(t * (0.56 + 0.41 * d) + p.a) + 0.45 * cos(t * 0.92 + p.b) + 0.2 * sin(2.1 * t + p.b));
      const X = x / W;
      let alpha = clamp((y + 7) / 23) * clamp((H + 6 - y) / 22) * (0.68 + 0.23 * d);
      if (y < (small ? 54 : 65)) alpha *= 0.48;
      if (!alpha) continue;
      if (X < 0.09 || X > 0.91) alpha = Math.min(1, alpha * 1.22);
      for (const box of quiet) {
        if (y >= box.top - 5 && y <= box.bottom + 5 && x >= box.left - 3 && x <= box.right + 3) {
          alpha *= 0.16;
          break;
        }
      }
      if (alpha < 0.075) continue;
      const r = (small ? 0.66 : 1) * (1.5 + 3.8 * d);
      g.save();
      g.translate(x, y);
      g.globalAlpha = alpha * (0.59 + 0.41 * d);
      if (rose) {
        if (i % 4 === 0) star(0, 0, r * 2, 0.64 + 0.29 * sin(t * 2.2 + p.a));
        else drawRose(p, i, t, (small ? 0.6 : 1) * (9 + 12 * d));
      } else if (i % 6 === 0) {
        g.rotate(p.a + t * (0.28 + 0.32 * p.v) * (i % 12 ? 1 : -1));
        const size = r * 2.27 + (small ? 1 : 2);
        g.scale(size, size);
        g.lineCap = 'round';
        g.strokeStyle = i % 12 ? '#b37527c4' : '#7095bccc';
        g.lineWidth = 0.25;
        g.stroke(crystals);
        g.strokeStyle = '#fffdf5';
        g.lineWidth = small ? 0.135 : 0.117;
        g.stroke(crystals);
      } else {
        const gold = i % 5 === 0;
        beam(0, 0, r * 1.96, gold ? '#ffb533e8' : '#86a6cfb0', gold ? '#f7ce8100' : '#bddbff00');
        if (i % 4) {
          g.fillStyle = gold ? '#fff1bb' : '#fffefa';
          g.beginPath();
          g.arc(0, 0, 0.66 * r, 0, tau);
          g.fill();
        }
        if (i % 17 === 1) star(0, 0, r * 2, 0.52 + 0.44 * sin(t * 2.4 + p.b));
      }
      g.restore();
    }
  }
  return draw;
}

function festivalApply(){
  const t = festivalPick();
  if(t === festivalCur) return;
  festivalCur = t;
  festivalFxStop();
  const root = document.documentElement;
  if(!t){ root.removeAttribute('data-theme'); return; }
  root.setAttribute('data-theme', t);
  festivalFxStart(FESTIVALS[t]);
}
// เรียกหลังโหลดค่าจาก Supabase: อ่านการตั้งค่าจากหลังบ้านแล้วใช้ทันที
function festivalFromCloud(){
  const m = SITE_CFG && SITE_CFG.festival;
  festivalMode = (m === 'auto' || (typeof m === 'string' && FESTIVALS[m])) ? m : '';
  try{ if(festivalMode) localStorage.setItem('sfbFest', festivalMode); else localStorage.removeItem('sfbFest'); }catch(_){}
  festivalApply();
}
festivalApply();
function setPricesPending(v){
  PRICES_PENDING = !!v;
  document.documentElement.classList.toggle('prices-pending', PRICES_PENDING);
}
function setPricesHidden(v){
  PRICES_HIDDEN = !!v;
  document.documentElement.classList.toggle('prices-hidden', PRICES_HIDDEN);
}
function priceAskHtml(){
  if(PRICES_PENDING) return '<div class="price-ask-text"><svg class="ic" aria-hidden="true"><use href="#i-clock"/></svg> <b>กำลังโหลดราคา…</b> รอสักครู่นะคะ</div>';
  return '<div class="price-ask-text"><svg class="ic" aria-hidden="true"><use href="#i-camera"/></svg> <b>แคปหน้าจอนี้</b> แล้วส่งให้เพจถามราคาได้เลยค่ะ</div>'
    + '<a class="price-ask-btn" href="' + PAGE_LINK + '" target="_blank" rel="noopener"><svg class="ic" aria-hidden="true"><use href="#i-chat"/></svg> ทักเพจสอบถามราคา</a>';
}
// วาง URL ของ Google Apps Script Web App (หลัง Deploy แล้ว) แทนที่ค่าด้านล่างนี้
const GAS_URL = 'https://script.google.com/macros/s/AKfycbwfNGO22TxU0kBqbNbn7eaSIo4W4qlXiqTVPcSo5wyLMWedZmOWLYDKiKzJcfHEW-TdnA/exec';
/* --------------------------------------------------------- */

const ICONS = {
  bouquet: `<svg viewBox="0 0 64 64"><g fill="none" stroke="#E2417C" stroke-width="2.5"><path d="M32 30 L26 56" stroke="#ed1065"/><path d="M32 30 L38 56" stroke="#ed1065"/><path d="M32 30 L32 58" stroke="#ed1065"/></g><circle cx="32" cy="20" r="9" fill="#E2417C"/><circle cx="20" cy="26" r="8" fill="#FFD9E6"/><circle cx="44" cy="26" r="8" fill="#FFD9E6"/><circle cx="26" cy="16" r="6" fill="#ed1065"/><circle cx="38" cy="16" r="6" fill="#ed1065"/></svg>`,
  frame: `<svg viewBox="0 0 64 64"><rect x="10" y="8" width="44" height="48" rx="3" fill="none" stroke="#ed1065" stroke-width="4"/><rect x="18" y="16" width="28" height="32" fill="#FFD9E6" opacity="0.6"/><circle cx="26" cy="26" r="4" fill="#E2417C"/><path d="M18 44 L28 32 L36 40 L46 28 L46 48 L18 48 Z" fill="#ed1065" opacity="0.6"/></svg>`,
  pot: `<svg viewBox="0 0 64 64"><path d="M18 26 H46 L41 54 H23 Z" fill="#E2417C"/><rect x="16" y="20" width="32" height="8" rx="2" fill="#ed1065"/><path d="M32 20 C20 20 20 4 32 8 C44 4 44 20 32 20 Z" fill="#F0568C"/></svg>`,
  other: `<svg viewBox="0 0 64 64"><rect x="12" y="14" width="40" height="36" rx="4" fill="#FFD9E6"/><path d="M12 22 H52" stroke="#ed1065" stroke-width="3"/><circle cx="32" cy="14" r="6" fill="#E2417C"/></svg>`
};

function renderThumb(p, variantLabel){
  let src = null, alt = p.name;
  // variantLabel มาจากตะกร้า — ข้อความรวมที่บันทึกไว้ตอนกดเพิ่ม เช่น "ดอกส้มช่อขาว, ใส่ซองเงิน 5 ใบ"
  // (ถ้าสินค้ามีทั้งสีและตัวเลือกราคา) ต้องแยกส่วนสีกับส่วนตัวเลือกราคาออกจากกันก่อน
  // เพื่อหารูปที่ตรงกับตอนที่ลูกค้าเลือกไว้จริง ไม่ใช่ตัวเลือกปัจจุบันบนหน้าเว็บ
  if(hasNewOptions(p)){
    let v;
    if(variantLabel != null){
      // variantLabel มาจากตะกร้า — สำหรับสินค้าระบบ options ใหม่ จะเป็นค่าที่เลือกทุกมิติคั่นด้วย ", " เรียงตาม p.options เป๊ะ ๆ
      const sel = variantLabel.split(', ');
      v = matchVariant(p, sel);
    } else {
      const initial = currentOptionSelection(p).every(x => x == null);
      if(initial) src = initialPhotosOf(p)[0];
      else v = currentVariant(p);
    }
    src = src || (v && (v.image || (v.images && v.images[0]))) || p.image || (p.images && p.images[0]) || null;
    alt = p.name + (v ? ' ' + v.match.join(' ') : '');
    return src
      ? `<img src="${src}" alt="${alt}" width="600" height="600" loading="lazy" decoding="async" onerror="this.parentElement.innerHTML=window.iconFallbackFor('${p.id}')">`
      : iconFor(p);
  }
  let colorName = null, sizeName = null;
  if(variantLabel != null){
    if(p.colors && p.sizes){
      const idx = variantLabel.lastIndexOf(', ');
      colorName = idx === -1 ? variantLabel : variantLabel.slice(0, idx);
      sizeName = idx === -1 ? null : variantLabel.slice(idx + 2);
    } else if(p.sizes){
      sizeName = variantLabel;
    } else if(p.colors){
      colorName = variantLabel;
    }
  }
  // ตัวเลือกราคา (sizes) มีรูปของตัวเองไหม — ถ้ามี ให้ใช้รูปนี้ก่อนเสมอ (เช่น ใส่ซองเงินแล้วรูปต้องโชว์ซองเงิน
  // ไม่ใช่รูปช่อธรรมดา ไม่ว่าจะเลือกสีอะไรไว้ก็ตาม)
  if(p.sizes && p.sizes.length){
    const sv = sizeName != null
      ? (p.sizes.find(x => x.name === sizeName) || p.sizes[selectedSizeVariant[p.id] || 0])
      : p.sizes[selectedSizeVariant[p.id] || 0];
    if(sv && (sv.image || (sv.images && sv.images.length))){
      src = sv.image || sv.images[0];
      alt = p.name + ' ' + sv.name;
    }
  }
  if(!src && p.colors && p.colors.length){
    // colorName ที่มาจากตะกร้าอาจมีตัวเลือกเสริมต่อท้ายอยู่ (เลือกได้หลายตัว) เช่น
    // "ดอกส้มช่อน้ำเงิน + ผึ้งน้อย 1 ตัว" — ต้องแยกชื่อสีกับชื่อตัวเลือกเสริมออกจากกันก่อน ถึงจะหาสีที่ตรงกันเจอ
    let addonNames = [], lookupColorName = colorName;
    if(colorName != null && colorName.includes(' + ')){
      const parts = colorName.split(' + ');
      lookupColorName = parts[0];
      addonNames = parts.slice(1);
    }
    const c = (lookupColorName != null && p.colors.find(x => x.name === lookupColorName)) || p.colors[resolvedColorIndex(p)];
    const chosenAddon = (addonNames.length && c.addons) ? c.addons.find(a => addonNames.includes(a.name) && a.image) : null;
    src = (chosenAddon && chosenAddon.image) || c.image || (c.images && c.images[0]);
    alt = p.name + ' ' + c.name;
  }
  // สินค้าที่ไม่มีสีเลย (เช่น กรอบรูปบางแบบ) แต่มีตัวเลือกเสริมของตัวเอง (p.addons) — label ในตะกร้า
  // จะเป็นแค่ชื่อตัวเลือกเสริมล้วนๆ (ไม่มีชื่อสีนำหน้า) เช่น "กล่องใส่กรอบรูป"
  if(!src && !p.colors && p.addons && p.addons.length && variantLabel != null){
    const addonNames = variantLabel.split(' + ');
    const chosenAddon = p.addons.find(a => addonNames.includes(a.name) && a.image);
    if(chosenAddon) src = chosenAddon.image;
  }
  if(!src && p.image){
    src = p.image;
  } else if(!src && p.images && p.images.length){
    src = p.images[0];
  }
  if(src){
    return `<img src="${src}" alt="${alt}" width="600" height="600" loading="lazy" decoding="async" onerror="this.parentElement.innerHTML=window.iconFallbackFor('${p.id}')">`;
  }
  return iconFor(p);
}
// เลือกไอคอนสำรอง (SVG) ให้ตรงกับหมวดหมู่สินค้า แทนที่จะโชว์ไอคอน "อื่นๆ" เหมือนกันหมดทุกครั้งที่รูปโหลดไม่ขึ้น
const CAT_ICON_KEY = { 'ช่อดอกไม้':'bouquet', 'กรอบรูป':'frame', 'กระถาง':'pot', 'อื่นๆ':'other' };
function iconFor(p){
  return ICONS[p.icon] || ICONS[CAT_ICON_KEY[p.cat]] || ICONS.other;
}
window.iconFallbackFor = function(id){
  const p = PRODUCTS.find(x => x.id === id);
  return p ? iconFor(p) : ICONS.other;
};

let selectedColor = {}; // productId -> chosen color index
function selectColor(id, idx){
  selectedColor[id] = idx;
  renderCatalog();
}
// Default color index to show before the customer picks one: prefer the first
// พร้อมส่ง (ready) color so the badge/thumbnail/label the customer sees by
// default are never out of sync with a product that has some ready colors.
// Falls back to index 0 if no color is marked ready.
function defaultColorIndex(p){
  if(!p.colors) return 0;
  const idx = p.colors.findIndex(c => c.ready);
  return idx === -1 ? 0 : idx;
}
// Resolves which color index is "currently shown" for a product: the
// customer's explicit pick if they made one, otherwise defaultColorIndex(p).
function resolvedColorIndex(p){
  return (selectedColor[p.id] !== undefined) ? selectedColor[p.id] : defaultColorIndex(p);
}
let selectedSizeVariant = {}; // productId -> chosen size index (for products with own per-size price, e.g. frames/pots)
function selectSizeVariant(id, idx){
  selectedSizeVariant[id] = idx;
  renderCatalog();
}

/* ---------- ระบบตัวเลือกสินค้าแบบ "options/variants" ----------
   สำหรับสินค้าใหม่ที่ซับซ้อน มีตัวเลือกหลายมิติที่ไม่เท่ากันในแต่ละสี/แบบ (เช่น สีดอก × สีช่อ × แบบใส่เงิน)
   สินค้าเก่าที่ใช้ colors/sizes/addons แบบเดิมไม่ต้องแก้อะไร อยู่ร่วมกันได้ปกติ — ระบบนี้ทำงาน
   เฉพาะสินค้าที่มีทั้ง p.options และ p.variants เท่านั้น

   โครงสร้างข้อมูลสินค้า (JSON ในตาราง shop_catalog):
   "options": [
     { "name": "สีดอก", "values": ["ส้ม", "เหลือง"] },
     { "name": "สีช่อ", "values": ["ขาว", "แดง"] },
     { "name": "แบบ",   "values": ["ปกติ", "ใส่เงิน 5 ใบ"] }
   ],
   "variants": [
     { "match": ["ส้ม","ขาว","ปกติ"],        "price": 249, "image": "..." },
     { "match": ["ส้ม","ขาว","ใส่เงิน 5 ใบ"], "price": 274, "image": "...", "ready": true }
   ]
   — "match" ต้องเรียงตามลำดับเดียวกับ "options" เป๊ะ ๆ และควรมีให้ครบทุกชุดค่าผสมที่ขายได้จริง */
function hasNewOptions(p){ return !!(p.options && p.options.length && p.variants && p.variants.length); }
// เดิม matchVariant จะ fallback ไปใช้ p.variants[0] เงียบๆ เมื่อไม่เจอชุดที่ตรงกัน ทำให้ถ้าลูกค้า
// เลือกชุดผสมที่ไม่มีขายจริง (เช่น สีที่ไม่ได้คู่กับสีช่อนั้น) หน้าเว็บจะโชว้ราคา/รูปของอีกชุดหนึ่งไปเลย
// โดยไม่มีการเตือน — ตะกร้า/ใบสั่งซื้อจะได้ label ของชุดที่เลือกจริง (ไม่มีขาย) คู่กับราคาของชุดอื่น
// exactVariantMatch คืนค่าตรงๆ แบบไม่ fallback ไว้ใช้เช็คก่อนยอมให้เลือก/สั่งซื้อ
// ส่วน matchVariant (มี fallback) ยังคงไว้สำหรับจุดที่ต้อง "เดาที่ดีที่สุด" เพื่อไม่ให้พัง เช่น
// เรนเดอร์รูปธัมบ์เนลในตะกร้าเก่าที่อาจมี label ค้างจากก่อนแก้บั๊กนี้
// ตอนเปิดหน้าสินค้าจากการ์ดที่ถูกตัวกรองบีบให้เหลือบางแบบ (เช่น กรอง "ใส่เงิน") ให้ใช้เฉพาะแบบที่ผ่านกรอง
// ไม่งั้นหน้าสินค้าจะโชว์รูป/ปุ่มของช่อปกติปนเข้ามา modalAllowedVariants = Set ของ index ใน p.variants (null = ไม่จำกัด)
let modalAllowedVariants = null;
let cardNarrowSizesByProduct = {}; // productId -> array ของ index ไซซ์ที่ผ่านกรอง (สินค้าโหมด "เลือกไซซ์")
let cardNarrowByProduct = {}; // productId -> array ของ index แบบที่ผ่านกรอง (เฉพาะการ์ดที่ถูกบีบ) รีเซ็ตทุกครั้งที่ renderCatalog
function modalVariantsOf(p){
  if(modalAllowedVariants && modalProductId === p.id){
    const sub = p.variants.filter((v,i) => modalAllowedVariants.has(i));
    if(sub.length) return sub;
  }
  return p.variants;
}
function exactVariantMatch(p, selection){
  return p.variants.find(v => v.match.length===selection.length && v.match.every((val,i)=>val===selection[i])) || null;
}
function matchVariant(p, selection){
  const exact = exactVariantMatch(p, selection);
  if(exact) return exact;
  const pool = modalVariantsOf(p);
  return pool === p.variants ? p.variants[0] : pool.reduce((a,b) => (b.price < a.price ? b : a));
}
// รูปปกการ์ด/รูปค้นหา ตอนลูกค้ายังไม่ได้เลือกอะไร: ใช้แบบที่ราคาถูกสุดและไม่ใช่ "ใส่เงิน" (ถ้าราคาเท่ากันใช้แบบที่อยู่ก่อน)
// ไม่ว่าลำดับตัวแปรในหลังบ้านจะเรียงยังไง ช่อใส่เงินจะไม่ขึ้นเป็นปกเอง (ถ้าสินค้ามีแต่แบบใส่เงินก็ใช้ตัวที่ถูกสุดของทั้งหมด)
function isMoneyVariant(v){
  return v.tag === 'ใส่เงิน' || (v.match || []).some(m => String(m).indexOf('ใส่เงิน') !== -1);
}
function coverVariantOf(p){
  const all = modalVariantsOf(p);
  const plain = all.filter(v => !isMoneyVariant(v));
  const pool = plain.length ? plain : all;
  return pool.reduce((a,b) => (b.price < a.price ? b : a));
}
// เช็คว่าค่านี้ "เลือกได้" ไหมถ้าจะตั้งมิติ optIndex เป็น value โดยพิจารณาจากตัวเลือกมิติอื่นที่เลือกไว้แล้ว
// (มิติที่ยังไม่ได้เลือก sel[i]==null ถือเป็น "อะไรก็ได้" ไม่จำกัด) ใช้ตัดสินว่าปุ่มไหนควรเป็นสีเทา (ปิด)
function optionValueCompatible(p, sel, optIndex, value){
  return modalVariantsOf(p).some(v => v.match[optIndex]===value &&
    v.match.every((val,i)=> i===optIndex || sel[i]==null || sel[i]===val));
}
// ราคาต่ำสุด-สูงสุดของ variant ที่ยังเป็นไปได้ตามตัวเลือกที่เลือกไว้ตอนนี้ (sel เป็น null ทุกช่อง = ยังไม่เลือกอะไรเลย
// จะได้ช่วงราคาเต็มของสินค้าทั้งชิ้น) ใช้ทั้งตอนแสดงราคาในการ์ดสินค้า (min อย่างเดียว "เริ่มต้น...") และในหน้า
// รายละเอียดสินค้าตอนที่ลูกค้ายังเลือกตัวเลือกไม่ครบ (แสดงเป็นช่วง)
function optionPriceRange(p, sel){
  const s = sel || p.options.map(()=>null);
  const pool = modalVariantsOf(p);
  const reachable = pool.filter(v => v.match.every((val,i)=> s[i]==null || s[i]===val));
  const prices = (reachable.length ? reachable : pool).map(v=>v.price);
  return { min: Math.min(...prices), max: Math.max(...prices) };
}
// สินค้าที่มีตัวเลือก แต่ราคาทุกแบบเท่ากัน (เช่น ช่อ R01 ทุกสี 99) ไม่ต้องขึ้น "เริ่มต้น"
function optionPricesVary(p){
  if(!hasNewOptions(p)) return false;
  const r = optionPriceRange(p);
  return r.min !== r.max;
}
function hasFullOptionSelection(p, sel){
  return sel.every(v => v!=null);
}
// ด่านกันเหนียวสุดท้ายก่อนใส่ตะกร้า/สั่งซื้อจริง — เผื่อกรณีเลือกยังไม่ครบทุกมิติ หรือสินค้าถูกแก้ variants
// หลังลูกค้าเปิดหน้าค้างไว้อยู่ก่อนแล้ว
let orderBuildBlockedMsgShown = false; // กันโชว์ toast ซ้อนกับ toast ทั่วไปของ startCheckout
function warnIfInvalidOptionSelection(p){
  if(!hasNewOptions(p)) return false;
  const sel = currentOptionSelection(p);
  if(exactVariantMatch(p, sel)) return false;
  showToast(hasFullOptionSelection(p, sel)
    ? 'ชุดตัวเลือกนี้ยังไม่มีขาย กรุณาเลือกใหม่อีกครั้ง'
    : 'กรุณาเลือกตัวเลือกให้ครบก่อนสั่งซื้อ');
  orderBuildBlockedMsgShown = true;
  return true;
}
// ค่าเริ่มต้นตอนเปิดหน้าสินค้าครั้งแรก: ยังไม่เลือกอะไรเลยสักมิติ (null ทุกช่อง) ให้ลูกค้าเป็นคนกดเลือกเอง
function defaultOptionSelection(p){
  return p.options.map(() => null);
}
let selectedOptions = {}; // productId -> array ของค่าที่เลือกไว้ เรียงตามลำดับ p.options (null = ยังไม่เลือก)
function currentOptionSelection(p){
  if(!selectedOptions[p.id]) selectedOptions[p.id] = defaultOptionSelection(p);
  return selectedOptions[p.id];
}
function currentVariant(p){ return matchVariant(p, currentOptionSelection(p)); }
function selectOption(id, optIndex, value){
  const p = PRODUCTS.find(x=>x.id===id);
  if(!p) return;
  const sel = currentOptionSelection(p).slice();
  if(sel[optIndex] === value){
    // กดปุ่มที่เลือกอยู่แล้วซ้ำอีกครั้ง = ปลดออก กลับไปเป็น "ยังไม่เลือก" มิตินี้ เผื่อลูกค้าอยาก
    // เปลี่ยนไปดูตัวเลือกอื่นที่ตอนนี้เทาอยู่เพราะติดค่าที่เลือกไว้ตัวนี้
    sel[optIndex] = null;
    selectedOptions[id] = sel;
    modalImgIndex = 0;
    renderModal();
    return;
  }
  // ปุ่มที่ไม่ตรงกับตัวเลือกอื่นที่เลือกไว้ถูกปิดไม่ให้กดอยู่แล้ว (ดู renderModal) เช็คซ้ำอีกชั้นกันเหนียว
  if(!optionValueCompatible(p, sel, optIndex, value)) return;
  sel[optIndex] = value;
  selectedOptions[id] = sel;
  modalImgIndex = 0;
  renderModal();
}

function cartKeyOf(id, colorName){ return colorName ? `${id}__${colorName}` : id; }
function parseCartKey(key){
  const i = key.indexOf('__');
  return i === -1 ? { id:key, color:null } : { id:key.slice(0,i), color:key.slice(i+2) };
}

// ค่าเริ่มต้นของหมวดหมู่/ขนาด — ถ้าแก้จากหลังบ้าน (เมนู ⋯ เพิ่มเติม › จัดการหมวดหมู่ / ชนิดดอกไม้ / ขนาด)
// ตอนโหลดจาก Supabase ฟังก์ชัน applyShopOptions ด้านล่างจะเปลี่ยนค่าใน CATS / CATEGORY_SIZES / FLOWER_TYPES ในที่เดิม
const CATS = ['ทั้งหมด','ช่อดอกไม้','กรอบรูป','กระถาง','อื่นๆ'];
const CATEGORY_SIZES = {
  'ช่อดอกไม้': ['ทั้งหมด','เล็ก','กลาง','ใหญ่','ใส่เงิน',],
  'กรอบรูป': ['ทั้งหมด','A5','A4'],
  'กระถาง': ['ทั้งหมด','3 นิ้ว','5 นิ้ว','9 นิ้ว'],
  'อื่นๆ': ['ทั้งหมด','กลิตเตอร์','กล่องดอกไม้','ดอกไม้เจ้าสาว','ตุ๊กตา','มงกุฎ'],
};
// หมวดหมู่ที่เลือกไว้ตอนนี้ — เป็น Set เพื่อให้เลือกได้มากกว่า 1 หมวดพร้อมกัน
// เซตว่าง = "ทั้งหมด" (ไม่กรองหมวด) ปุ่มแท็บบนสุด (quick-nav) กดแล้วจะ "กระโดดไปหมวดนั้นหมวดเดียว"
// (แทนที่ทั้งเซต) ส่วนชิปในแผงตัวกรองสามารถกดติด/ปลดได้ทีละหมวดอิสระ (multi-select จริง)
let activeCats = new Set();
// ใช้แยกต่างหากจาก activeCats — เอาไว้ไฮไลต์แท็บบนสุดตาม scrollspy เฉพาะตอนอยู่ในโหมด "ทั้งหมด"
// (activeCats ว่าง) เท่านั้น ไม่กระทบตัวกรองจริง
let scrollSpyCat = 'ทั้งหมด';
// ตัวกรองขนาด — เลือกได้หลายอันพร้อมกัน (ผลลัพธ์เป็น "หรือ") เซตว่าง = "ทั้งหมด" (ไม่กรองขนาด)
// รายการตัวเลือกจะเป็น "ยูเนียน" ของทุกหมวดที่เลือกไว้อยู่
let activeSizes = new Set();
let showReadyOnly = false;
let showFavoritesOnly = false;
// โหมด "ดูสินค้าทั้งหมด" — แตกสินค้าทุกชิ้นที่มีสี/ตัวเลือก/ไซซ์ออกเป็นการ์ดย่อยรายตัว
// เหมือนที่โซน "สินค้าแนะนำ (พร้อมส่ง)" ทำอยู่แล้ว แต่ไม่จำกัดเฉพาะที่พร้อมส่ง
let showAllVariantsSplit = false;
// เมนู "สินค้า" (จอคอม): โชว์ทุกแบบเป็นกริดเดียว ไม่แยกหัวข้อหมวด (ใช้คู่กับ showAllVariantsSplit)
let dtFlatAll = false;
// คอม: false = หน้าแรก (ซ่อนแถบตัวกรองซ้าย) · true = เข้าโหมดเลือกดูสินค้า (แสดงแถบตัวกรอง)
let dtBrowse = false;

/* ---------- รายการโปรด (บันทึกในเบราว์เซอร์ของลูกค้า เหมือนตะกร้า) ---------- */
const FAVORITES_STORAGE_KEY = 'sfb_favorites_v1';
function loadFavoritesFromStorage(){
  try{
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if(!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch(err){
    console.error('โหลดรายการโปรดที่บันทึกไว้ไม่สำเร็จ:', err);
    return new Set();
  }
}
function saveFavorites(){
  try{
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify([...favorites]));
  } catch(err){
    console.error('บันทึกรายการโปรดไม่สำเร็จ:', err);
  }
}
let favorites = loadFavoritesFromStorage(); // Set ของคีย์รายการโปรด: "id" = ทั้งสินค้า, "id::ป้ายแบบ" = เฉพาะแบบนั้น
// รายการโปรดเก็บได้ 2 ระดับ — ทั้งสินค้า (คีย์ = id เหมือนเดิม จึงใช้กับรายการโปรดเก่าที่บันทึกไว้ได้เลย)
// หรือเฉพาะ "แบบ" ของสินค้า (สี / ตัวเลือก / ขนาด) เพื่อให้กดหัวใจ S08 ดอกเล็ก แล้วดอกใหญ่ไม่ติดไปด้วย
const FAV_SEP = '::';
// v = { colorIndex | optionIndex | sizeIndex } เหมือนที่ allVariantsOf()/readyVariantsOf() คืนมา
function variantLabelOf(p, v){
  if(!v) return null;
  if(v.colorIndex != null && p.colors && p.colors[v.colorIndex]) return p.colors[v.colorIndex].name;
  if(v.optionIndex != null && hasNewOptions(p) && p.variants[v.optionIndex]) return p.variants[v.optionIndex].match.join(', ');
  if(v.sizeIndex != null && p.sizes && p.sizes[v.sizeIndex]) return p.sizes[v.sizeIndex].name;
  return null;
}
function favKeyOf(p, v){
  const label = variantLabelOf(p, v);
  return label ? p.id + FAV_SEP + label : p.id;
}
// แบบนี้ถูกกดหัวใจไว้ไหม (นับทั้งกรณีกดทั้งสินค้าไว้ และกรณีกดเฉพาะแบบนี้)
function isVariantFavorite(p, v){
  return favorites.has(p.id) || favorites.has(favKeyOf(p, v));
}
// สินค้านี้มีอะไรถูกกดหัวใจไว้บ้างไหม (ทั้งสินค้า หรือบางแบบ) — ใช้กับการ์ดใบเดียวต่อสินค้า
function isProductFavorite(p){
  if(favorites.has(p.id)) return true;
  const prefix = p.id + FAV_SEP;
  for(const k of favorites){ if(k.startsWith(prefix)) return true; }
  return false;
}
// colorIndex/optionIndex/sizeIndex ทั้งหมดว่าง = กดหัวใจทั้งสินค้า
function toggleFavorite(id, colorIndex, optionIndex, sizeIndex){
  const p = PRODUCTS.find(x => x.id === id);
  if(!p) return;
  const hasVariant = colorIndex != null || optionIndex != null || sizeIndex != null;
  if(hasVariant){
    const key = favKeyOf(p, { colorIndex, optionIndex, sizeIndex });
    if(key === p.id){
      // ไม่พบแบบนั้นแล้ว (ข้อมูลสินค้าเปลี่ยน) — ถือเป็นการกดทั้งสินค้า
      if(favorites.has(p.id)) favorites.delete(p.id); else favorites.add(p.id);
    } else if(favorites.has(p.id)){
      // เคยกดทั้งสินค้าไว้ (รายการโปรดเก่า) แล้วมาเอาหัวใจออกจากแบบเดียว — แตกเป็นรายแบบ เหลือแบบอื่นไว้ตามเดิม
      favorites.delete(p.id);
      allVariantsOf(p).forEach(x => {
        const k = favKeyOf(p, x);
        if(k !== key && k !== p.id) favorites.add(k);
      });
    } else if(favorites.has(key)){
      favorites.delete(key);
    } else {
      favorites.add(key);
    }
  } else {
    if(isProductFavorite(p)){
      favorites.delete(p.id);
      const prefix = p.id + FAV_SEP;
      [...favorites].forEach(k => { if(k.startsWith(prefix)) favorites.delete(k); });
    } else {
      favorites.add(p.id);
    }
  }
  saveFavorites();
  renderCatalog();
  updateModalHeart();
  if(document.getElementById('productModal').classList.contains('open')) renderRelatedProducts();
  sfbHeartPop(id, colorIndex, optionIndex, sizeIndex);
}
// แบบที่กำลังเลือกอยู่ในหน้าสินค้า (ไว้ผูกหัวใจในหน้าสินค้ากับแบบนั้น) — null = ยังเลือกไม่ครบ/ไม่มีแบบ
function currentVariantRef(p){
  if(p.colors && p.colors.length) return { colorIndex: resolvedColorIndex(p) };
  if(hasNewOptions(p)){
    const sel = currentOptionSelection(p);
    if(hasFullOptionSelection(p, sel)){
      const i = p.variants.findIndex(x => x.match.join(', ') === sel.join(', '));
      if(i >= 0) return { optionIndex: i };
    }
    return null;
  }
  if(p.sizes && p.sizes.length) return { sizeIndex: selectedSizeVariant[p.id] || 0 };
  return null;
}
function toggleModalFavorite(){
  const p = PRODUCTS.find(x => x.id === modalProductId);
  if(!p) return;
  const v = currentVariantRef(p);
  toggleFavorite(p.id, v && v.colorIndex, v && v.optionIndex, v && v.sizeIndex);
}
function updateModalHeart(){
  const hearts = document.querySelectorAll('#modalFavHeart, #modalFavHeartImg');
  if(!hearts.length || !modalProductId) return;
  const p = PRODUCTS.find(x => x.id === modalProductId);
  if(!p) return;
  const v = currentVariantRef(p);
  const fav = v ? isVariantFavorite(p, v) : isProductFavorite(p);
  // มีปุ่มหัวใจ 2 ตัว: ข้างชื่อ (มือถือ) และบนรูป (คอม) — อัพเดทพร้อมกัน
  hearts.forEach(modalHeart => {
    modalHeart.classList.toggle('active', fav);
    modalHeart.textContent = fav ? '♥' : '♡';
    modalHeart.setAttribute('aria-label', fav ? 'เอาออกจากรายการโปรด' : 'บันทึกไว้ในรายการโปรด');
  });
}
// สินค้าบางชิ้น (หรือบางแบบ) อาจถูกลบออกจากระบบไปแล้ว — ตัดรายการโปรดที่ค้างอยู่ทิ้งไปด้วย
function pruneFavoritesAgainstProducts(){
  let changed = false;
  [...favorites].forEach(k => {
    const i = k.indexOf(FAV_SEP);
    const id = i === -1 ? k : k.slice(0, i);
    const p = PRODUCTS.find(x => x.id === id);
    let keep = !!p;
    if(p && i !== -1) keep = allVariantsOf(p).some(v => favKeyOf(p, v) === k);
    if(!keep){ favorites.delete(k); changed = true; }
  });
  if(changed) saveFavorites();
}
/* ---------- เก็บตะกร้าไว้ในเบราว์เซอร์ของลูกค้า ----------
   ถ้าลูกค้าเผลอปิดแท็บ/รีเฟรชหน้าเว็บระหว่างเลือกซื้อ ตะกร้าจะยังอยู่ครบเมื่อเปิดเว็บใหม่
   (เก็บเฉพาะในเบราว์เซอร์เครื่องนั้นๆ ของลูกค้าเอง ไม่ได้ส่งข้อมูลไปที่ไหน) */
const CART_STORAGE_KEY = 'sfb_cart_v1';
function loadCartFromStorage(){
  try{
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if(!raw) return {};
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch(err){
    console.error('โหลดตะกร้าที่บันทึกไว้ไม่สำเร็จ:', err);
    return {};
  }
}
function saveCart(){
  try{
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  } catch(err){
    console.error('บันทึกตะกร้าไม่สำเร็จ:', err);
  }
}
let searchQuery = '';
let scrollSpyObserver = null;
let cart = loadCartFromStorage(); // key -> { qty, unitPrice, label } — restored from the browser if the customer visited before

// สินค้าบางชิ้นอาจถูกลบออกจากระบบไปแล้วตั้งแต่ลูกค้าแวะมาครั้งก่อน —
// ตัดรายการเหล่านั้นออกจากตะกร้าที่กู้คืนมา กันไม่ให้ค้างเป็นรายการผี
function pruneCartAgainstProducts(){
  let changed = false;
  Object.keys(cart).forEach(key => {
    const { id } = parseCartKey(key);
    if(!PRODUCTS.find(p => p.id === id)){ delete cart[key]; changed = true; }
  });
  if(changed) saveCart();
}

function catSectionId(cat){ return 'cat-sec-' + CATS.indexOf(cat); }

function handleSearch(v){
  searchQuery = v.trim();
  const clearBtn = document.getElementById('searchClearBtn');
  if(clearBtn) clearBtn.style.display = searchQuery ? 'flex' : 'none';
  renderCatalog();
  if(searchQuery) revealSearchResults();
}
function clearSearch(){
  searchQuery = '';
  const input = document.getElementById('searchInput');
  if(input) input.value = '';
  const clearBtn = document.getElementById('searchClearBtn');
  if(clearBtn) clearBtn.style.display = 'none';
  renderCatalog();
}
/* ---------- ระบบค้นหา (ระดับ "แบบ") ----------
   หลักการ: สินค้าหนึ่งชิ้นมีหลายแบบ (สี/ตัวเลือก/ไซซ์) — คำค้นต้องครบ "ในแบบเดียวกัน" ไม่ใช่กระจายไปคนละแบบ
   ข้อความที่ใช้เทียบของแต่ละแบบ = ข้อความส่วนกลางของสินค้า (ชื่อ, คำอธิบาย, หมวด, ชนิดดอก ฯลฯ) + ข้อความเฉพาะของแบบนั้น
   เช่น "ใส่เงิน 10 ใบ" จะเจอเฉพาะสินค้าที่มีแบบ "ใส่เงิน 10 ใบ" จริง ไม่เจอสินค้าที่มีแค่ "ใส่เงิน 5 ใบ"
   - ไม่สนตัวพิมพ์เล็ก/ใหญ่ ช่องว่าง (ใส่เงิน10ใบ = ใส่เงิน 10 ใบ) และเลขไทย
   - เลขกับหน่วยที่พิมพ์ติดกัน/เว้นวรรค (10 ใบ, 5 ดอก, 15 ซม.) ถูกมองเป็นก้อนเดียว
   - ตัวเลขต้องตรงเป๊ะ: 10 ไม่ไปเจอ 100 หรือ 5 ใน 15 และไม่ไปติดกับรหัสสินค้า เช่น S10
   - คำพ้องความหมาย (SEARCH_SYNONYMS ด้านล่าง) แก้ไข/เพิ่มได้เอง ใส่เป็นกลุ่ม: คำในกลุ่มเดียวกันค้นแทนกันได้ */
const SEARCH_SYNONYMS = [
  ['ใส่เงิน', 'ช่อเงิน', 'ช่อแบงค์', 'ช่อแบงก์', 'ช่อธนบัตร', 'ช่อใส่แบงค์', 'ช่อใส่แบงก์'],
  ['สตรอว์เบอร์รี่', 'สตรอเบอร์รี่', 'สตรอเบอรี่', 'สตรอว์เบอรี่', 'สตรอเบอร์รี', 'สตอเบอรี่', 'strawberry'],
  ['ไฮเดรนเยีย', 'ไฮเดรนเจีย', 'ไฮเดรนจา', 'ไฮเดรนเยีย', 'hydrangea'],
  ['กุหลาบ', 'rose'],
  ['ทานตะวัน', 'sunflower'],
  ['ทิวลิป', 'tulip'],
  ['แกะ', 'ตุ๊กตาแกะ'],
];
const SEARCH_UNITS = new Set(['ใบ','ดอก','ช่อ','ชิ้น','ก้าน','ชุด','ลูก','กล่อง','อัน','ซม','ซม.','cm','นิ้ว','บาท','฿']);
const SEARCH_SEP = '|'; // คั่นระหว่างฟิลด์ กันคำค้นข้ามฟิลด์ (จะไม่ถูกลบตอนตัดช่องว่าง)

function srchNorm(str){
  return String(str == null ? '' : str).normalize('NFC').toLowerCase()
    .replace(/[\u0E50-\u0E59]/g, d => String.fromCharCode(d.charCodeAt(0) - 0x0E50 + 48)) // เลขไทย → เลขอารบิก
    .replace(/[\u200b-\u200d\ufeff]/g, '');
}
function srchSquash(str){ return srchNorm(str).replace(/\s+/g, ''); }

// ข้อความของสินค้าแบ่งเป็น 3 ชั้น (เก็บแคชไว้ที่ตัวสินค้า)
//  1) ชื่อ/หมวด/ชนิดดอก  — ใช้ร่วมกันทุกแบบ และเชื่อถือได้ (เช่น ชื่อ "...ใส่เงิน - RM01")
//  2) ข้อความเฉพาะของแบบนั้นๆ (สี/ตัวเลือก/ไซซ์ เช่น "ใส่เงิน 10 ใบ")
//  3) คำอธิบาย/ชื่อตัวเลือก — เป็นข้อความอธิบายกว้างๆ ของสินค้า บางทีพูดถึงหลายแบบพร้อมกัน
//     (เช่น "ซองใส่เงิน มี 2 แบบ: 5 ใบ / 10 ใบ") จึงห้ามใช้ตัดสินแทนแบบ ถ้าคำนั้นมีอยู่ในข้อความของแบบอยู่แล้ว
function searchNameText(p){
  if(p._srchName != null) return p._srchName;
  p._srchName = [p.name, p.cat, p.flowerType].filter(Boolean).map(srchSquash).join(SEARCH_SEP);
  return p._srchName;
}
function searchDescText(p){
  if(p._srchDesc != null) return p._srchDesc;
  const parts = [p.desc];
  if(p.options) p.options.forEach(o => parts.push(o.name));
  if(p.addons) p.addons.forEach(a => parts.push(a.name));
  // สินค้าแบบสี: ไซซ์เป็นตัวเลือกร่วมของทุกสี
  if(p.colors && p.colors.length && p.sizes) p.sizes.forEach(z => parts.push(z.name));
  p._srchDesc = parts.filter(Boolean).map(srchSquash).join(SEARCH_SEP);
  return p._srchDesc;
}
// ข้อความเฉพาะของแบบหนึ่งๆ (v = { colorIndex | optionIndex | sizeIndex } หรือไม่มี index = ทั้งสินค้า)
function searchVariantText(p, v){
  const out = [];
  const addColor = c => { if(!c) return; out.push(c.name); (c.addons || []).forEach(a => out.push(a.name)); };
  const addOpt = pv => { if(!pv) return; out.push((pv.match || []).join(' ')); if(pv.tag) out.push(pv.tag); };
  const addSize = z => { if(!z) return; out.push(z.name); if(z.tag) out.push(z.tag); };
  if(v && v.colorIndex != null && p.colors && p.colors[v.colorIndex]) addColor(p.colors[v.colorIndex]);
  else if(v && v.optionIndex != null && hasNewOptions(p)) addOpt(p.variants[v.optionIndex]);
  else if(v && v.sizeIndex != null && p.sizes) addSize(p.sizes[v.sizeIndex]);
  else {
    // ไม่ได้ระบุแบบ = ทั้งสินค้า → รวมทุกแบบเข้าด้วยกัน (ผ่านถ้าแบบไหนก็ตามมีคำนั้น)
    if(p.colors) p.colors.forEach(addColor);
    if(hasNewOptions(p)) p.variants.forEach(addOpt);
    if(p.sizes) p.sizes.forEach(addSize);
  }
  return out.filter(Boolean).map(srchSquash).join(SEARCH_SEP);
}
function searchVarKey(v){
  return v ? (v.colorIndex != null ? 'c' + v.colorIndex : v.optionIndex != null ? 'o' + v.optionIndex : v.sizeIndex != null ? 's' + v.sizeIndex : 'all') : 'all';
}
function searchVarHay(p, v){
  const cache = p._srchVar || (p._srchVar = {});
  const key = searchVarKey(v);
  if(cache[key] == null) cache[key] = searchVariantText(p, v);
  return cache[key];
}
// คำนี้มีอยู่ในข้อความของ "แบบ" ใดแบบหนึ่งของสินค้าไหม (ถ้ามี = ต้องตัดสินที่ระดับแบบ ห้ามไปพึ่งคำอธิบาย)
function tokenInAnyVariant(p, alts){
  const cache = p._srchAny || (p._srchAny = {});
  const key = alts.join('\u0001');
  if(cache[key] == null) cache[key] = allVariantsOf(p).some(v2 => alts.some(a => srchFind(searchVarHay(p, v2), a)));
  return cache[key];
}
// แปลงคำค้นเป็นรายการ "ก้อนคำ" (แต่ละก้อนมีทางเลือกคำพ้อง) — คำนวณใหม่เฉพาะตอนคำค้นเปลี่ยน
let _srchParsedFor = null, _srchParsed = [];
function parseSearchQuery(q){
  if(_srchParsedFor === q) return _srchParsed;
  const raw = srchNorm(q).split(/\s+/).filter(Boolean);
  const toks = [];
  for(let i = 0; i < raw.length; i++){
    const t = raw[i];
    // เลข + หน่วย (เช่น "10" "ใบ") รวมเป็นก้อนเดียว "10ใบ"
    if(/^\d+$/.test(t) && i + 1 < raw.length && SEARCH_UNITS.has(raw[i + 1])){ toks.push(t + raw[i + 1]); i++; }
    else toks.push(t);
  }
  _srchParsed = toks.map(t => {
    const alts = [t];
    SEARCH_SYNONYMS.forEach(g => { if(g.map(srchSquash).includes(t)) g.forEach(w => alts.push(srchSquash(w))); });
    return [...new Set(alts)];
  });
  _srchParsedFor = q;
  return _srchParsed;
}
// หา tok ใน hay โดยตัวเลขต้องตรงเป๊ะ (ไม่ติดเลขอื่น / ไม่ติดตัวอักษรอังกฤษนำหน้า เช่น S10)
function srchFind(hay, tok){
  let from = 0;
  const startsDigit = /\d/.test(tok[0]), endsDigit = /\d/.test(tok[tok.length - 1]);
  for(;;){
    const i = hay.indexOf(tok, from);
    if(i < 0) return false;
    let ok = true;
    if(startsDigit && i > 0 && /[0-9a-z]/.test(hay[i - 1])) ok = false;
    const nx = hay[i + tok.length];
    if(ok && endsDigit && nx && /\d/.test(nx)) ok = false;
    if(ok) return true;
    from = i + 1;
  }
}
// เลข+หน่วยที่เป็น "จำนวนใบเงิน" (เช่น 10ใบ) ใช้เทียบกับชื่อและแบบเท่านั้น ไม่ดูคำอธิบาย
// เพราะคำอธิบายมักเขียนรวมทุกแบบไว้ เช่น "มี 2 แบบ 5 ใบ / 10 ใบ" ทำให้ทุกแบบหลุดเข้าผลค้นหา
const SEARCH_VARIANT_ONLY = /^\d+ใบ$/;
// แบบนี้ตรงกับคำค้นไหม (ไม่มีคำค้น = ผ่านทุกแบบ) — ทุกก้อนคำต้องผ่านพร้อมกันในแบบเดียวกัน
function variantMatchesSearch(p, v){
  if(!searchQuery) return true;
  const toks = parseSearchQuery(searchQuery);
  if(!toks.length) return true;
  const nameHay = searchNameText(p), varHay = searchVarHay(p, v);
  return toks.every(alts => {
    if(alts.some(a => srchFind(nameHay, a) || srchFind(varHay, a))) return true;   // อยู่ในชื่อ หรือในแบบนี้
    if(alts.some(a => SEARCH_VARIANT_ONLY.test(a))) return false;                    // จำนวนใบ: ห้ามพึ่งคำอธิบาย
    if(tokenInAnyVariant(p, alts)) return false;                                      // แบบอื่นมีคำนี้ แต่แบบนี้ไม่มี
    const descHay = searchDescText(p);                                                // คำทั่วไปของสินค้า (เช่น ผ้าซาติน)
    return alts.some(a => srchFind(descHay, a));
  });
}
// สินค้าผ่านเมื่อมีอย่างน้อย 1 แบบที่ตรงทุกคำ
function matchesSearch(p){
  if(!searchQuery) return true;
  return allVariantsOf(p).some(v => variantMatchesSearch(p, v));
}
// ไม่มีรายการดรอปดาวน์แล้ว — ผลอยู่ในรายการสินค้าด้านล่างโดยตรง จึงพาหน้าเลื่อนลงไปให้เห็นผล
// (เลื่อนเฉพาะตอนที่รายการสินค้ายังอยู่ใต้จอ ถ้าลูกค้าเลื่อนอยู่ในรายการแล้วจะไม่ดึงหน้ากลับ)
function revealSearchResults(){
  const el = document.getElementById('catalog');
  if(!el) return;
  if(el.getBoundingClientRect().top > stickyOffset() + 40) scrollToCatalogTop();
}
// กด Enter / ปุ่มค้นหาบนคีย์บอร์ดมือถือ: ปิดคีย์บอร์ดเพื่อให้เห็นผล แล้วเลื่อนไปที่รายการสินค้า
function handleSearchSubmit(){
  const input = document.getElementById('searchInput');
  if(input) input.blur();
  if(searchQuery) scrollToCatalogTop();
}

function toggleReadyOnly(checked){
  showReadyOnly = checked;
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
}
function toggleFavoritesOnly(checked){
  showFavoritesOnly = checked;
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
}
function toggleAllVariantsSplit(checked){
  showAllVariantsSplit = checked;
  if(!checked) dtFlatAll = false;
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
}
function setDraftAllSplit(checked){ filterDraft.allSplit = checked; renderFilterSheetBody(); }

// หนี HTML พิเศษก่อนแทรกข้อความที่ลูกค้าพิมพ์เองลงไปใน innerHTML (เช่น ชื่อ Facebook)
// ป้องกันไม่ให้โค้ด/แท็กที่ลูกค้าพิมพ์ไปถูกตีความเป็น HTML/JS จริงๆ ในหน้าเว็บ
function escapeHtml(str){
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmt(n){ return PRICES_HIDDEN ? 'สอบถามราคา' : '฿' + n.toLocaleString('th-TH'); } // ตอนปิดราคา: ด่านสุดท้ายกันราคาหลุดจากจุดที่ลืมดัก

function unitPriceFor(p, bills){
  if(p.billSelector){
    return p.pricePerBill * (bills != null ? bills : (p.minBills||1)) + (p.wrappingFee||0);
  }
  return p.price;
}
// Current price to display for a card, accounting for a chosen size-variant (frames/pots) or bill count (money bouquet)
function displayPrice(p){
  if(p.billSelector) return unitPriceFor(p);
  if(hasNewOptions(p)) return optionPriceRange(p).min;
  if(p.sizes) return p.sizes[selectedSizeVariant[p.id]||0].price;
  return p.price;
}
// A product can be "พร้อมส่ง" at the whole-product level (p.ready) or per color
// (each entry in p.colors can carry its own `ready` flag, e.g. only the white one is in stock).
// If the selected color defines its own ready flag, that wins; otherwise fall back to p.ready.
// คืนรายการตัวเลือกเสริม (addons) ที่ใช้ได้กับสถานะปัจจุบันของสินค้าชิ้นนี้:
// ถ้าสินค้ามีสี ให้ใช้ addons ที่ผูกกับสีที่กำลังเลือกอยู่ (ถ้ามี)
// ถ้าสินค้าไม่มีสีเลย (เช่นกรอบรูปบางแบบ) ให้ใช้ addons ที่ผูกกับตัวสินค้าโดยตรงแทน
function currentAddonSource(p){
  if(p.colors && p.colors.length){
    const c = p.colors[resolvedColorIndex(p)];
    return (c && c.addons) ? c.addons : null;
  }
  return p.addons || null;
}
function currentReadyState(p){
  // ถ้ากำลังเปิดหน้ารายละเอียดสินค้านี้อยู่ และลูกค้าติ๊กตัวเลือกเสริม (เช่น ผึ้งน้อย) ไว้ ให้เช็คเป็นรายตัว:
  // ต้องติด ready:true ครบทุกตัวเลือกเสริมที่เลือกไว้ ถึงจะยังถือว่าพร้อมส่งได้ (ถ้ามีตัวใดตัวหนึ่งไม่พร้อม ถือว่าไม่พร้อมทั้งช่อ)
  // ถ้าไม่ได้ใส่ ready ไว้ในตัว addon เลย ถือว่าไม่พร้อมส่งตามค่าเดิม (ต้องรอทำเพิ่ม)
  if(p.id === modalProductId && modalSelectedAddons.size){
    const addons = currentAddonSource(p);
    const chosen = addons ? addons.filter(a => modalSelectedAddons.has(a.name)) : [];
    if(chosen.length && !chosen.every(a => a.ready)) return false;
  }
  if(hasNewOptions(p)){
    const sel = currentOptionSelection(p);
    // ยังไม่ถือว่า "พร้อมส่ง" จนกว่าจะเลือกครบทุกมิติและตรงกับ variant ที่พร้อมส่งจริง —
    // ไม่งั้นตอนยังไม่เลือกอะไรเลยจะไปเดาโชว์ป้ายพร้อมส่งจาก variant แรกในลิสต์แบบผิดๆ
    if(!hasFullOptionSelection(p, sel)) return false;
    const v = exactVariantMatch(p, sel);
    return !!(v && v.ready);
  }
  if(p.colors){
    const c = p.colors[resolvedColorIndex(p)];
    if(c && typeof c.ready !== 'undefined') return !!c.ready;
  }
  if(p.sizes){
    const sv = p.sizes[selectedSizeVariant[p.id]||0];
    if(sv && typeof sv.ready !== 'undefined') return !!sv.ready;
  }
  return !!p.ready;
}
// For the "ดูเฉพาะสินค้าพร้อมส่ง" filter: show the product if ANY variant of it is ready,
// so the customer can still find it and pick the ready color specifically.
function productHasAnyReady(p){
  if(p.ready) return true;
  if(p.colors) return p.colors.some(c => c.ready);
  if(hasNewOptions(p)) return p.variants.some(v => v.ready);
  if(p.sizes) return p.sizes.some(s => s.ready);
  return false;
}
// สำหรับโซน "สินค้าแนะนำ (พร้อมส่ง)" เท่านั้น — แตกสินค้าที่มีหลายสี/หลายตัวเลือกออกเป็น
// "การ์ดย่อย" แยกต่อสี/ตัวเลือก/ขนาดที่พร้อมส่งจริง เพื่อให้ลูกค้าเห็นแต่ละแบบชัดๆ โดยไม่กระทบ
// การแสดงผลในหน้าหมวดหมู่ปกติ (ที่ยังคงเป็น renderProductCard(p) การ์ดเดียวต่อสินค้าเหมือนเดิม)
// คืนค่าเป็น array ของ { product, colorIndex|optionIndex|sizeIndex } — ไม่มี index ใดเลย
// แปลว่าไม่ต้องแตก (พร้อมส่งทั้งชิ้น/ไม่มีตัวเลือก)
function readyVariantsOf(p){
  if(p.colors && p.colors.length){
    const readyIdx = [];
    p.colors.forEach((c,i) => { if(c.ready) readyIdx.push(i); });
    if(readyIdx.length) return readyIdx.map(i => ({ product:p, colorIndex:i }));
    // ไม่มีสีไหนติด ready เจาะจงรายสี แต่ทั้งชิ้นติด ready ไว้ (p.ready) — ถือว่าทุกสีพร้อมส่ง แตกทุกสีออกมา
    if(p.ready) return p.colors.map((c,i) => ({ product:p, colorIndex:i }));
    return [];
  }
  if(hasNewOptions(p)){
    const readyIdx = [];
    p.variants.forEach((v,i) => { if(v.ready) readyIdx.push(i); });
    return readyIdx.map(i => ({ product:p, optionIndex:i }));
  }
  if(p.sizes){
    const readyIdx = [];
    p.sizes.forEach((s,i) => { if(s.ready) readyIdx.push(i); });
    return readyIdx.map(i => ({ product:p, sizeIndex:i }));
  }
  return p.ready ? [{ product:p, colorIndex:null }] : [];
}
// สำหรับโหมด "ดูสินค้าทั้งหมด" (ตัวกรอง) — แตกสินค้าทุกชิ้นที่มีสี/ตัวเลือก/ไซซ์ออกเป็นการ์ดย่อย
// รายตัวเหมือน readyVariantsOf() ด้านบน แต่ไม่กรองเฉพาะที่พร้อมส่ง (โชว์ทุกแบบที่มีขายจริง)
// สินค้าที่ไม่มีตัวเลือกอะไรเลยจะได้การ์ดเดียวตามปกติ (isSplit จะเป็น false ใน renderProductCard)
function allVariantsOf(p){
  if(p.colors && p.colors.length) return p.colors.map((c,i) => ({ product:p, colorIndex:i }));
  if(hasNewOptions(p)) return p.variants.map((v,i) => ({ product:p, optionIndex:i }));
  if(p.sizes && p.sizes.length) return p.sizes.map((s,i) => ({ product:p, sizeIndex:i }));
  return [{ product:p }];
}
// ป้ายกำกับขนาด (สำหรับตัวกรอง "ขนาด") ของสินค้าชิ้นหนึ่งอาจมีได้มากกว่า 1 ค่า เช่น สินค้าที่ปกติ
// จัดเป็นไซซ์ "กลาง" แต่ก็มีตัวเลือก "ใส่เงิน" ให้เลือกด้วย — p.size จึงรองรับทั้ง string เดิม
// (สินค้าที่ยังไม่ได้แก้) และ array ของหลายค่า คืนค่าเป็น array เสมอเพื่อให้เช็ค .includes() ได้ตรงๆ
function sizeTagsOf(p){
  if(!p.size) return [];
  return Array.isArray(p.size) ? p.size : [p.size];
}
// ---------- กรองระดับ "แบบ" (variant) ----------
// เดิมตัวกรองตัดสินที่ระดับสินค้า (ใช้ราคาถูกสุดของสินค้า) แล้วค่อยแตกการ์ดย่อยตามมา ทำให้แบบที่ราคาเกินงบ
// หรือเป็นแบบใส่เงินหลุดเข้ามาได้ ตอนนี้ทุกแบบต้องผ่านเงื่อนไขด้วยตัวเอง
// ราคาของ "แบบ" นั้นๆ (v = { colorIndex | optionIndex | sizeIndex } หรือ null = ทั้งสินค้า)
function variantPriceOf(p, v){
  if(v){
    if(v.optionIndex != null && hasNewOptions(p) && p.variants[v.optionIndex]) return p.variants[v.optionIndex].price;
    if(v.sizeIndex != null && p.sizes && p.sizes[v.sizeIndex]) return p.sizes[v.sizeIndex].price;
  }
  return displayPrice(p);
}
// พร้อมส่งของ "แบบ" นั้นๆ — ตรงกับที่ renderProductCard() ใช้โชว์ป้าย พร้อมส่ง บนการ์ดย่อย
function variantIsReadyOf(p, v){
  if(v && v.optionIndex != null && hasNewOptions(p)) return !!(p.variants[v.optionIndex] && p.variants[v.optionIndex].ready);
  if(v && v.sizeIndex != null && p.sizes) return !!(p.sizes[v.sizeIndex] && p.sizes[v.sizeIndex].ready);
  if(v && v.colorIndex != null && p.colors){
    const c = p.colors[v.colorIndex];
    return (c && typeof c.ready !== 'undefined') ? !!c.ready : !!p.ready;
  }
  return productHasAnyReady(p);
}
// ตัวกรองขนาดระดับแบบ: สินค้าที่ติดแท็กทั้ง "ใส่เงิน" และขนาดปกติ (เช่น ["กลาง","ใส่เงิน"]) —
// แบบที่ชื่อมีคำว่า "ใส่เงิน" นับเป็น "ใส่เงิน" ส่วนแบบอื่นนับเป็นขนาดปกติ (กลาง) ไม่ปนกัน
// สินค้าที่ไม่มีแบบย่อยให้แยก (เช่น DM01) ยังขึ้นเป็นการ์ดใบเดียวทั้งสองตัวกรอง
// sizes = Set ของขนาดที่เลือก (เลือกหลายอันได้ ผ่านถ้าตรงกับอันใดอันหนึ่ง) เซตว่าง = ไม่กรองขนาด
function variantMatchesSizeFilter(p, v, sizes){
  if(!sizes || sizes.size === 0) return true;
  return [...sizes].some(sz => variantMatchesOneSize(p, v, sz));
}
// ป้ายตัวกรองขนาดที่แอดมินตั้งไว้ที่ "คู่ผสม" นั้นๆ (variants[i].tag) — ถ้ามีจะใช้ตัดสินตรงๆ ไม่ต้องเดาจากชื่อ
function variantTagOf(p, v){
  if(v && v.optionIndex != null && hasNewOptions(p)){
    const t = p.variants[v.optionIndex];
    if(t && t.tag) return String(t.tag);
  }
  if(v && v.sizeIndex != null && p.sizes && p.sizes[v.sizeIndex]){
    const t = p.sizes[v.sizeIndex];
    if(t && t.tag) return String(t.tag);
  }
  return null;
}
function variantMatchesOneSize(p, v, sizeFilter){
  const explicitTag = variantTagOf(p, v);
  if(explicitTag != null) return explicitTag === sizeFilter;
  const tags = sizeTagsOf(p);
  if(!tags.includes(sizeFilter)) return false;
  if(tags.length > 1 && tags.includes('ใส่เงิน')){
    const label = variantLabelOf(p, v);
    if(label != null){
      const isMoney = label.includes('ใส่เงิน');
      return sizeFilter === 'ใส่เงิน' ? isMoney : !isMoney;
    }
  }
  return true;
}
// opts = { range:{min,max}, sizes:Set, readyOnly, favOnly }
function variantPasses(p, v, opts){
  if(!variantMatchesSearch(p, v)) return false;
  const price = variantPriceOf(p, v);
  if(price < opts.range.min || price > opts.range.max) return false;
  if(!variantMatchesSizeFilter(p, v, opts.sizes)) return false;
  if(!variantMatchesAttrs(p, v, opts.tones || activeTones, opts.occasions || activeOccasions)) return false;
  if(opts.readyOnly && !variantIsReadyOf(p, v)) return false;
  if(opts.favOnly && !isVariantFavorite(p, v)) return false;
  return true;
}
// ยอดขายต่อสินค้า (ฟิลด์ sold กรอกจากหลังบ้าน) — ไม่มี/ไม่ใช่ตัวเลข = 0
function soldOf(p){ const n = Math.floor(Number(p && p.sold)); return n > 0 ? n : 0; }
function sortByPrice(arr, priceFn, prodFn){
  // ค่าเริ่มต้น (ไม่ได้เลือกเรียงราคา) = เรียงตามยอด "ขายไปแล้ว" มาก→น้อยอัตโนมัติ (เท่ากันคงลำดับเดิม)
  // เลือกเรียงราคา น้อย→มาก / มาก→น้อย เมื่อไหร่ ราคาจะมาก่อน · ใช้ prodFn ดึงสินค้าจากแต่ละรายการ
  if(activeSortOrder === 'asc') return arr.slice().sort((a,b)=> priceFn(a)-priceFn(b));
  if(activeSortOrder === 'desc') return arr.slice().sort((a,b)=> priceFn(b)-priceFn(a));
  if(prodFn) return arr.slice().sort((a,b)=> soldOf(prodFn(b)) - soldOf(prodFn(a)));
  return arr;
}
// Readiness of a specific order line (used to decide whether the deposit
// payment option should be offered): falls back to the product's own
// ready flag, but uses the picked color's ready flag when the line has one.
function orderItemIsReady(item){
  const p = PRODUCTS.find(x=>x.id===item.id);
  if(!p) return false;
  if(hasNewOptions(p) && item.label){
    const v = p.variants.find(v => v.match.join(', ') === item.label);
    if(v) return !!v.ready;
  }
  if(p.colors && item.label){
    const colorName = item.label.split(',')[0].trim();
    const c = p.colors.find(cc=>cc.name===colorName);
    if(c && typeof c.ready !== 'undefined') return !!c.ready;
  }
  return !!p.ready;
}
// The deposit option only makes sense when the order needs to be made to
// order — if every line is already พร้อมส่ง (ready to ship), full payment
// or COD covers it and there's nothing to "finish making" later.
function orderNeedsDeposit(items){
  return !!items && items.length > 0 && !items.every(orderItemIsReady);
}

function renderNav(){
  const nav = document.getElementById('catNav');
  const allMode = activeCats.size === 0;
  nav.innerHTML = `
    <button class="cat-filter-btn" onclick="openFilterSheet()" aria-label="ตัวกรอง">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="4 4 20 4 14 12.5 14 19 10 21 10 12.5 4 4"></polygon></svg>
      <span class="cat-filter-label">ตัวกรอง</span>
      <span class="filter-count" id="filterCount" hidden></span>
      <span class="filter-badge-dot" id="filterBadgeDot"></span>
    </button>
    <button type="button" class="cat-quick cat-quick-ready${showReadyOnly ? ' active' : ''}" onclick="quickToggleReady()"><svg class="ic" aria-hidden="true"><use href="#i-bolt"/></svg> พร้อมส่ง</button>` + CATS.map(c => {
    // "ทั้งหมด" ไฮไลต์เมื่อไม่ได้เลือกหมวดเจาะจงไว้เลย ส่วนหมวดอื่นไฮไลต์เมื่ออยู่ใน activeCats จริง
    // หรือ (ตอนอยู่โหมด "ทั้งหมด") เมื่อ scrollspy กำลังเลื่อนผ่านหมวดนั้นอยู่พอดี
    const isActive = c === 'ทั้งหมด' ? allMode : (activeCats.has(c) || (allMode && scrollSpyCat === c));
    return `<button class="cat-btn ${isActive?'active':''}" onclick="selectCategory('${c}')">${c}</button>`;
  }).join('');
  // เลื่อนแถบแท็บแนวนอนให้ปุ่มที่ active อยู่ในมุมมองเสมอ (เผื่อชื่อหมวดยาวจนล้นจอ)
  const activeBtn = nav.querySelector('.cat-btn.active');
  if(activeBtn) activeBtn.scrollIntoView({ behavior:'smooth', inline:'nearest', block:'nearest' });
  paintFilterCount();
  updateBottomNav();
}
// ความสูงรวมของแถบ sticky ด้านบน (แถบค้นหา+ตะกร้า และแถบหมวดหมู่) ใช้คำนวณระยะเลื่อน/scrollspy
function stickyOffset(){
  const bar = document.getElementById('searchCartBar');
  const nav = document.getElementById('catNav');
  return (bar ? bar.offsetHeight : 0) + (nav ? nav.offsetHeight : 0);
}
// ทำให้แถบหมวดหมู่ sticky ต่อท้ายแถบค้นหา (แทนที่จะซ้อนทับกันที่ top:0 เหมือนกัน)
function updateStickyOffsets(){
  const bar = document.getElementById('searchCartBar');
  const nav = document.getElementById('catNav');
  if(bar && nav) nav.style.top = bar.offsetHeight + 'px';
  // ใช้ตรึงแถบตัวกรองด้านข้าง (เดสก์ท็อป) ให้อยู่ใต้แถบค้นหาพอดี
  document.documentElement.style.setProperty('--bar-h', (bar ? bar.offsetHeight : 64) + 'px');
}
window.addEventListener('resize', updateStickyOffsets);
// เลื่อนหน้าไปบนสุดของรายการสินค้า (ใช้ร่วมกันทุกจุดที่เปลี่ยนตัวกรองแล้วอยากเลื่อนให้เห็นผลลัพธ์)
function scrollToCatalogTop(){
  sfbHeaderLock(1100); // เลื่อนด้วยโค้ด: ห้ามแถบบนซ่อน ไม่งั้นจะเหลือที่ว่างเท่าความสูงแถบ (ระยะเลื่อนคำนวณรวมแถบไว้แล้ว)
  const el = document.getElementById('catalog');
  if(el){
    const offset = stickyOffset() + 8;
    const top = el.getBoundingClientRect().top + window.pageYOffset - offset;
    window.scrollTo({ top, behavior: 'smooth' });
  }
}
/* ---------- มือถือ: ปุ่มย้อนกลับของเครื่อง/เบราว์เซอร์ ใช้ย้อนกลับจากหน้า "ดูหมวดเดียว" ได้ ----------
   เปลี่ยนหมวดด้วย selectCategory = เพิ่มประวัติ 1 รายการ (ไม่เปลี่ยน URL) · กดย้อนกลับ = กลับหมวดก่อนหน้า
   และเลื่อนกลับตำแหน่งเดิม · ไม่ไปชนกับหน้าสินค้า (ใช้ state ต่างกัน: productPage) */
function sfbCatKey(){ return activeCats.size === 1 ? [...activeCats][0] : null; }
function sfbCatHistoryPush(c){
  try{
    if(!(window.matchMedia && window.matchMedia('(max-width:859px)').matches)) return;
    const target = c === 'ทั้งหมด' ? null : c;
    if(target === sfbCatKey()) return; // หมวดเดิม ไม่ต้องเพิ่มประวัติ
    const st = history.state;
    if(st && st.productPage) return;
    if(!st || st.sfbCat !== undefined){
      history.replaceState({ sfbCat: sfbCatKey(), y: Math.round(window.pageYOffset) }, ''); // จำหมวด+ตำแหน่งที่เลื่อนอยู่ตอนนี้
    }
    history.pushState({ sfbCat: target, y: 0 }, '');
  }catch(_){}
}
window.addEventListener('popstate', function(e){
  const st = e.state;
  if(!st || st.sfbCat === undefined) return;
  const cat = st.sfbCat;
  if(cat === sfbCatKey()) return; // หมวดตรงกับที่แสดงอยู่แล้ว (เช่น ปิดหน้าสินค้า) — ไม่ต้องวาดใหม่/เลื่อนซ้ำ
  activeCats = cat === null ? new Set() : new Set([cat]);
  activeSizes = new Set();
  activeFlowerTypes = pruneFlowerTypes(activeFlowerTypes, activeCats);
  scrollSpyCat = cat === null ? 'ทั้งหมด' : cat;
  Object.keys(jumpTilePick).forEach(k => { delete jumpTilePick[k]; });
  renderNav();
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
  if(typeof sfbHeaderLock === 'function') sfbHeaderLock(900);
  const y = Number(st.y) || 0;
  // กลับตำแหน่งเดิม: รูปที่โหลดทีหลังทำให้ความสูงหน้าขยับ จึงย้ำตำแหน่งอีกหลายรอบใน ~1 วินาที (หยุดทันทีถ้าลูกค้าเริ่มเลื่อนเอง)
  if(y <= 0){ scrollToCatalogTop(); return; }
  let stop = false;
  const halt = function(){ stop = true; window.removeEventListener('touchstart', halt, true); window.removeEventListener('wheel', halt, true); };
  window.addEventListener('touchstart', halt, { capture:true, passive:true });
  window.addEventListener('wheel', halt, { capture:true, passive:true });
  const restore = () => { if(!stop && Math.abs(window.pageYOffset - y) > 2) window.scrollTo({ top:y, behavior:'instant' }); };
  restore();
  [60, 200, 450, 800].forEach(ms => setTimeout(restore, ms));
  setTimeout(halt, 900);
});
// กดแท็บหมวดหมู่บนแถบ quick-nav ด้านบน = "กระโดดไปหมวดนั้นหมวดเดียว" (แทนที่ตัวเลือกหมวดเดิมทั้งหมด)
// (ชิปหมวดหมู่ในแผงตัวกรองก็เลือกได้ทีละหมวดเช่นกัน — ดู toggleCategory)
function selectCategory(c){
  const prevCat = activeCats.size === 1 ? [...activeCats][0] : null;
  sfbCatHistoryPush(c); // มือถือ: ให้ปุ่มย้อนกลับของเครื่องพากลับมาหน้าเดิม
  Object.keys(jumpTilePick).forEach(k => { delete jumpTilePick[k]; }); // สุ่มรูปบนกล่องหมวดใหม่ทุกครั้ง
  activeCats = c === 'ทั้งหมด' ? new Set() : new Set([c]);
  activeSizes = new Set();
  // ชนิดดอกไม้เลือกแยกจากหมวด — คงไว้เฉพาะชนิดที่ยังมีในหมวดใหม่
  activeFlowerTypes = pruneFlowerTypes(activeFlowerTypes, activeCats);
  scrollSpyCat = c;
  renderNav();
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
  scrollToCatalogTop();
}
// ปุ่มหมวดหมู่ในแผงตัวกรอง (เดสก์ท็อป, live) — กดติด/ปลดได้ทีละหมวด เลือกพร้อมกันได้หลายหมวด
// หมวดหมู่หลักเลือกได้ทีละหมวดเดียว — กดหมวดอื่น = เปลี่ยนไปหมวดนั้น กดหมวดเดิมซ้ำ = กลับเป็น "ทั้งหมด"
// (activeCats ยังเป็น Set เพื่อไม่ต้องแก้โค้ดส่วนอื่น แต่จะมีสมาชิกไม่เกิน 1 ตัว)
function toggleCategory(c){
  activeCats = activeCats.has(c) ? new Set() : new Set([c]);
  activeSizes = new Set();
  activeFlowerTypes = pruneFlowerTypes(activeFlowerTypes, activeCats);
  renderNav();
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
  scrollToCatalogTop();
}
function clearCategorySelection(){
  activeCats = new Set();
  activeSizes = new Set();
  renderNav();
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
}
// Scrollspy: ไล่ดูว่าตอนนี้หมวดไหนอยู่ใต้แถบเมนูพอดี แล้วไฮไลต์แท็บนั้นให้อัตโนมัติ
// ทำงานเฉพาะตอนอยู่โหมด "ทั้งหมด" (ไม่ได้เลือกหมวดเจาะจงไว้) เท่านั้น — ไม่งั้นจะไปเปลี่ยนตัวกรองจริงโดยไม่ตั้งใจ
function setupScrollSpy(){
  if(scrollSpyObserver) scrollSpyObserver.disconnect();
  updateStickyOffsets();
  const totalSticky = stickyOffset();
  const sections = document.querySelectorAll('#catalog .cat-section');
  if(!sections.length) return;
  scrollSpyObserver = new IntersectionObserver((entries) => {
    if(activeCats.size !== 0) return;
    entries.forEach(entry => {
      if(entry.isIntersecting){
        const cat = entry.target.getAttribute('data-cat');
        if(cat && cat !== scrollSpyCat){
          scrollSpyCat = cat;
          renderNav();
        }
      }
    });
  }, { rootMargin: `-${totalSticky + 4}px 0px -65% 0px`, threshold: 0 });
  sections.forEach(s => scrollSpyObserver.observe(s));
}
// กดปุ่มขนาด = ติด/ปลดทีละปุ่ม (เลือกได้หลายอัน) กด "ทั้งหมด" = ล้างขนาดที่เลือกไว้
function toggleSizeIn(set, s){
  if(s === 'ทั้งหมด'){ set.clear(); return; }
  if(set.has(s)) set.delete(s); else set.add(s);
}
function setSize(s){
  toggleSizeIn(activeSizes, s);
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
}

// รายชนิดอ่านจาก window.FLOWER_TYPES ใน supabase-config.js (แหล่งเดียวกับหลังบ้าน) · ปุ่ม "ทั้งหมด" อยู่หน้าสุดเสมอ
const FLOWER_TYPES = ['ทั้งหมด', ...(Array.isArray(window.FLOWER_TYPES) ? window.FLOWER_TYPES : [])];
// โอกาสพิเศษ / โทนสี / ลำดับเมนูคอม — ค่าเริ่มต้นจาก supabase-config.js · หลังบ้านบันทึกทับได้ (ดู applyShopOptions)
const OCCASIONS = Array.isArray(window.OCCASIONS) ? window.OCCASIONS.slice() : [];
const TONES = Array.isArray(window.TONES) ? window.TONES.slice() : [];
const MENU_KEYS = ['home','occasion','tone','all','flower','price','reviews','how','contact'];
const MENU_ORDER = (Array.isArray(window.MENU_ORDER) ? window.MENU_ORDER : MENU_KEYS).slice();
function normMenuOrder(a){
  const seen = new Set(), out = [];
  (Array.isArray(a) ? a : []).forEach(k => { if(MENU_KEYS.includes(k) && !seen.has(k)){ seen.add(k); out.push(k); } });
  MENU_KEYS.forEach(k => { if(!seen.has(k)) out.push(k); }); // คีย์ที่ขาดไปต่อท้ายตามลำดับเดิม
  return out;
}
// ใส่ตัวเลือกร้านจากหลังบ้านทับค่าเริ่มต้น (หมวดหมู่ · ชนิดดอกไม้ · ขนาดของแต่ละหมวด) ปุ่ม "ทั้งหมด" ใส่ให้เองหน้าสุดเสมอ
function applyShopOptions(o){
  if(!o || typeof o !== 'object') return;
  const clean = a => Array.isArray(a)
    ? [...new Set(a.map(x => String(x ?? '').trim()).filter(x => x && x !== 'ทั้งหมด'))]
    : null;
  const cats = clean(o.cats), flowers = clean(o.flowers);
  if(cats && cats.length) CATS.splice(0, CATS.length, 'ทั้งหมด', ...cats);
  if(flowers) FLOWER_TYPES.splice(0, FLOWER_TYPES.length, 'ทั้งหมด', ...flowers);
  const tonesIn = clean(o.tones), occsIn = clean(o.occasions);
  if(tonesIn) TONES.splice(0, TONES.length, ...tonesIn);
  if(occsIn) OCCASIONS.splice(0, OCCASIONS.length, ...occsIn);
  if(Array.isArray(o.menu)) MENU_ORDER.splice(0, MENU_ORDER.length, ...normMenuOrder(o.menu));
  if(o.sizes && typeof o.sizes === 'object'){
    Object.keys(CATEGORY_SIZES).forEach(k => delete CATEGORY_SIZES[k]);
    CATS.slice(1).forEach(c => {
      const s = clean(o.sizes[c]);
      if(s && s.length) CATEGORY_SIZES[c] = ['ทั้งหมด', ...s];
    });
  }
}
// ชนิดดอกไม้ที่เลือก — เลือกได้หลายชนิดพร้อมกัน (Set ว่าง = ทุกชนิด) ใช้ได้ทุกหมวด ไม่ต้องเลือกหมวดก่อน
let activeFlowerTypes = new Set();
// โทนสี / โอกาสพิเศษที่เลือก — เลือกได้หลายค่า (Set ว่าง = ทั้งหมด) สินค้าติดได้หลายค่า (p.tones / p.occasions เป็น array)
let activeTones = new Set();
let activeOccasions = new Set();
function attrMatch(list, set){
  if(!set || set.size === 0) return true;
  return Array.isArray(list) && list.some(x => set.has(x));
}
// ชื่อที่หน้าร้านโชว์ได้ = อยู่ในรายการของร้านและมีสินค้าติดอยู่จริง (ยังไม่มีสินค้าติด = ซ่อนทั้งกลุ่ม/ทั้งเมนู ลูกค้าไม่เห็นตัวเลือกว่าง)
function tonesInUse(){ return TONES.filter(t => PRODUCTS.some(p => productHasAttr(p, 'tones', t))); }
function occasionsInUse(){ return OCCASIONS.filter(t => PRODUCTS.some(p => productHasAttr(p, 'occasions', t))); }
function attrCount(key, v){ return PRODUCTS.filter(p => productHasAttr(p, key, v)).length; }
// โทนสี / โอกาสพิเศษ ระดับ "แบบ" (variant): แบบที่แอดมินติ๊กไว้เองใช้ค่าของแบบนั้นตรงๆ · แบบที่ไม่ได้ติ๊กอะไรเลย
// ใช้ค่าของทั้งสินค้า (p.tones / p.occasions) แทน · ไม่มีทั้งสองระดับ = ไม่ติดโทน/โอกาสใดๆ (ไม่ผ่านตัวกรองที่เลือก)
function variantAttrOf(p, v, key){
  let src = null;
  if(v){
    if(v.optionIndex != null && hasNewOptions(p)) src = p.variants[v.optionIndex];
    else if(v.sizeIndex != null && p.sizes) src = p.sizes[v.sizeIndex];
    else if(v.colorIndex != null && p.colors) src = p.colors[v.colorIndex];
  }
  if(src && Array.isArray(src[key]) && src[key].length) return src[key];
  return Array.isArray(p[key]) ? p[key] : [];
}
function variantMatchesAttrs(p, v, tones, occs){
  return attrMatch(variantAttrOf(p, v, 'tones'), tones) && attrMatch(variantAttrOf(p, v, 'occasions'), occs);
}
// สินค้านี้มีอย่างน้อยหนึ่งแบบที่ติดค่านี้ (ใช้ตัดสินว่าจะโชว์ปุ่ม/เมนูโทนสี-โอกาสไหม)
function productHasAttr(p, key, val){
  return allVariantsOf(p).some(v => variantAttrOf(p, v, key).includes(val));
}
function flowerMatches(p, set = activeFlowerTypes, tones = activeTones, occs = activeOccasions){
  if(set && set.size > 0 && !set.has(p.flowerType)) return false;
  if((!tones || tones.size === 0) && (!occs || occs.size === 0)) return true;
  // โทนสี/โอกาสตัดสินรายแบบ — สินค้าผ่านเมื่อมีอย่างน้อยหนึ่งแบบตรง (ตัวตัดสินจริงอยู่ที่ variantPasses)
  return allVariantsOf(p).some(v => variantMatchesAttrs(p, v, tones, occs));
}
function toggleAttrIn(set, v){ if(set.has(v)) set.delete(v); else set.add(v); }
function setTone(i){
  if(i < 0) activeTones = new Set(); else toggleAttrIn(activeTones, TONES[i]);
  renderCatalog(); renderFilterSidebar(); updateFilterBadge();
}
function setOccasion(i){
  if(i < 0) activeOccasions = new Set(); else toggleAttrIn(activeOccasions, OCCASIONS[i]);
  renderCatalog(); renderFilterSidebar(); updateFilterBadge();
}
// ชนิดดอกไม้ที่มีสินค้าอยู่จริงในขอบเขตที่เลือก (ไม่เลือกหมวด = ทั้งร้าน)
function flowerTypesInScope(catsSet){
  const inScope = p => !catsSet || catsSet.size === 0 || catsSet.has(p.cat);
  // เรียงตามจำนวนสินค้าในขอบเขตที่เลือก มากไปน้อย (เท่ากันคงลำดับเดิม)
  return FLOWER_TYPES.slice(1)
    .map(t => [t, PRODUCTS.filter(p => p.flowerType === t && inScope(p)).length])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => t);
}
// จำนวนสินค้าของชนิดดอกไม้หนึ่งในขอบเขตหมวดที่เลือก (โชว์เป็นตัวเลขท้ายปุ่มในแผงตัวกรองมือถือ)
function flowerTypeCount(t, catsSet){
  return PRODUCTS.filter(p => p.flowerType === t && (!catsSet || catsSet.size === 0 || catsSet.has(p.cat))).length;
}
// เปลี่ยนหมวดแล้ว ตัดชนิดที่ไม่มีในหมวดใหม่ทิ้ง (ชนิดที่ยังมีอยู่ในหมวดใหม่จะคงไว้)
function pruneFlowerTypes(flowerSet, catsSet){
  const ok = new Set(flowerTypesInScope(catsSet));
  return new Set([...flowerSet].filter(t => ok.has(t)));
}
function toggleFlowerIn(set, t){
  if(set.has(t)) set.delete(t); else set.add(t);
}
function setFlowerType(t){
  if(t === 'ทั้งหมด') activeFlowerTypes = new Set(); else toggleFlowerIn(activeFlowerTypes, t);
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
}

// ช่วงราคา — ใช้แถบเลื่อน + ช่องกรอกตัวเลขเป็นวิธีเดียวในการกรองราคา (ตัดปุ่มลัดออกแล้วตามคำขอ)
const PRICE_SLIDER_MIN = 0;
const PRICE_SLIDER_MAX = 3000;
const PRICE_SLIDER_STEP = 50;
let customPriceMin = PRICE_SLIDER_MIN;
let customPriceMax = PRICE_SLIDER_MAX;
// เรียงลำดับสินค้าตามราคา — แยกจากการกรองช่วงราคา (เรียงลำดับใหม่ ไม่ได้ซ่อนสินค้า)
let activeSortOrder = 'none'; // 'none' (= เรียงตามขายไปแล้วมาก→น้อยอัตโนมัติ) | 'asc' | 'desc'
function setSortOrder(order){
  activeSortOrder = (activeSortOrder === order) ? 'none' : order;
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
}
function setDraftSortOrder(order){
  filterDraft.sortOrder = (filterDraft.sortOrder === order) ? 'none' : order;
  renderFilterSheetBody();
}
// ลากแถบเลื่อนราคา (ใช้ทั้ง sidebar ที่ apply ทันที และ sheet มือถือที่ staged ไว้ก่อน)
// อัปเดตเฉพาะ DOM ของแถบเลื่อนเอง ไม่ re-render ทั้งแผงตัวกรอง เพื่อไม่ให้การลากสะดุด
function onPriceSliderInput(mode, which, rawVal){
  const idPrefix = mode === 'sidebar' ? 'priceSlideSidebar' : 'priceSlideSheet';
  const minInput = document.getElementById(idPrefix + 'Min');
  const maxInput = document.getElementById(idPrefix + 'Max');
  if(!minInput || !maxInput) return;
  let minVal = parseInt(minInput.value, 10);
  let maxVal = parseInt(maxInput.value, 10);
  const val = parseInt(rawVal, 10);
  if(which === 'min'){
    minVal = Math.min(val, maxVal - PRICE_SLIDER_STEP);
    minInput.value = minVal;
  } else {
    maxVal = Math.max(val, minVal + PRICE_SLIDER_STEP);
    maxInput.value = maxVal;
  }
  applyPriceSliderValues(mode, minVal, maxVal);
}
// ช่องกรอกตัวเลขราคาเอง — ตรวจสอบตอน change/blur (ไม่ตรวจทุกตัวที่พิมพ์ กันกระตุก)
function onPriceNumberChange(mode, which, rawVal){
  const idPrefix = mode === 'sidebar' ? 'priceSlideSidebar' : 'priceSlideSheet';
  const minNum = document.getElementById(idPrefix + 'MinNum');
  const maxNum = document.getElementById(idPrefix + 'MaxNum');
  if(!minNum || !maxNum) return;
  let minVal = parseInt(minNum.value, 10);
  let maxVal = parseInt(maxNum.value, 10);
  if(isNaN(minVal)) minVal = PRICE_SLIDER_MIN;
  if(isNaN(maxVal)) maxVal = PRICE_SLIDER_MAX;
  minVal = Math.min(Math.max(minVal, PRICE_SLIDER_MIN), PRICE_SLIDER_MAX);
  maxVal = Math.min(Math.max(maxVal, PRICE_SLIDER_MIN), PRICE_SLIDER_MAX);
  if(which === 'min' && minVal > maxVal - PRICE_SLIDER_STEP) minVal = maxVal - PRICE_SLIDER_STEP;
  if(which === 'max' && maxVal < minVal + PRICE_SLIDER_STEP) maxVal = minVal + PRICE_SLIDER_STEP;
  minVal = Math.max(minVal, PRICE_SLIDER_MIN);
  maxVal = Math.min(maxVal, PRICE_SLIDER_MAX);
  minNum.value = minVal;
  maxNum.value = maxVal;
  const minInput = document.getElementById(idPrefix + 'Min');
  const maxInput = document.getElementById(idPrefix + 'Max');
  if(minInput) minInput.value = minVal;
  if(maxInput) maxInput.value = maxVal;
  applyPriceSliderValues(mode, minVal, maxVal);
}
// อัปเดตแถบสี + ช่องกรอกตัวเลข + ตัวแปรสถานะ ให้ตรงกันหลังได้ค่าใหม่จากแหล่งไหนก็ตาม (ลากหรือพิมพ์)
function applyPriceSliderValues(mode, minVal, maxVal){
  const idPrefix = mode === 'sidebar' ? 'priceSlideSidebar' : 'priceSlideSheet';
  const span = PRICE_SLIDER_MAX - PRICE_SLIDER_MIN;
  const minPct = (minVal - PRICE_SLIDER_MIN) / span * 100;
  const maxPct = (maxVal - PRICE_SLIDER_MIN) / span * 100;
  const rangeEl = document.getElementById(idPrefix + 'Range');
  if(rangeEl){ rangeEl.style.left = minPct + '%'; rangeEl.style.right = (100 - maxPct) + '%'; }
  const minNum = document.getElementById(idPrefix + 'MinNum');
  const maxNum = document.getElementById(idPrefix + 'MaxNum');
  if(minNum && document.activeElement !== minNum) minNum.value = minVal;
  if(maxNum && document.activeElement !== maxNum) maxNum.value = maxVal;

  if(mode === 'sidebar'){
    customPriceMin = minVal;
    customPriceMax = maxVal;
    renderCatalog();
    updateFilterBadge();
    syncSidebarClear();
  } else {
    filterDraft.customMin = minVal;
    filterDraft.customMax = maxVal;
    updateSheetApplyLabel();
  }
}
function activePriceBounds(){
  return { min: customPriceMin, max: customPriceMax };
}
function renderPriceSliderHtml(state, mode){
  const min = state.customMin ?? PRICE_SLIDER_MIN;
  const max = state.customMax ?? PRICE_SLIDER_MAX;
  const span = PRICE_SLIDER_MAX - PRICE_SLIDER_MIN;
  const minPct = (min - PRICE_SLIDER_MIN) / span * 100;
  const maxPct = (max - PRICE_SLIDER_MIN) / span * 100;
  const idPrefix = mode === 'sidebar' ? 'priceSlideSidebar' : 'priceSlideSheet';
  return `
    <div class="price-slider-wrap">
      <div class="price-slider">
        <div class="price-slider-track"></div>
        <div class="price-slider-range" id="${idPrefix}Range" style="left:${minPct}%; right:${100 - maxPct}%"></div>
        <input type="range" class="price-slider-input price-slider-min" id="${idPrefix}Min"
          min="${PRICE_SLIDER_MIN}" max="${PRICE_SLIDER_MAX}" step="${PRICE_SLIDER_STEP}" value="${min}"
          oninput="onPriceSliderInput('${mode}','min', this.value)" aria-label="ราคาต่ำสุด">
        <input type="range" class="price-slider-input price-slider-max" id="${idPrefix}Max"
          min="${PRICE_SLIDER_MIN}" max="${PRICE_SLIDER_MAX}" step="${PRICE_SLIDER_STEP}" value="${max}"
          oninput="onPriceSliderInput('${mode}','max', this.value)" aria-label="ราคาสูงสุด">
      </div>
      <div class="price-slider-labels">
        <div class="price-num-field">
          <input type="number" class="price-num-input" id="${idPrefix}MinNum"
            min="${PRICE_SLIDER_MIN}" max="${PRICE_SLIDER_MAX}" step="${PRICE_SLIDER_STEP}" value="${min}"
            onchange="onPriceNumberChange('${mode}','min', this.value)" aria-label="ราคาต่ำสุด (พิมพ์เอง)">
        </div>
        <span class="price-num-sep">ถึง</span>
        <div class="price-num-field">
          <input type="number" class="price-num-input" id="${idPrefix}MaxNum"
            min="${PRICE_SLIDER_MIN}" max="${PRICE_SLIDER_MAX}" step="${PRICE_SLIDER_STEP}" value="${max}"
            onchange="onPriceNumberChange('${mode}','max', this.value)" aria-label="ราคาสูงสุด (พิมพ์เอง)">
        </div>
        <span class="price-num-baht">บาท</span>
      </div>
    </div>
  `;
}

/* ---------- Unified filter panel: shared HTML builder for both the desktop
   sidebar (applies changes live) and the mobile bottom sheet (stages changes
   in a draft, only committed when the customer taps "แสดงผลลัพธ์") ---------- */
let filterDraft = null;

// ยูเนียนของตัวเลือกขนาดจากทุกหมวดที่เลือกไว้อยู่ตอนนี้ (คืน null ถ้าไม่ได้เลือกหมวดไหนเลย
// หรือทุกหมวดที่เลือกไม่มีตัวกรองขนาดกำหนดไว้ใน CATEGORY_SIZES เลย)
function unionSizeList(catsSet){
  if(!catsSet || catsSet.size === 0) return null;
  const lists = [...catsSet].map(c => CATEGORY_SIZES[c]).filter(Boolean);
  if(!lists.length) return null;
  const values = new Set();
  lists.forEach(list => list.slice(1).forEach(v => values.add(v)));
  return ['ทั้งหมด', ...values];
}

// สถานะเปิด/ปิดของกลุ่มที่พับได้ในแผงมือถือ (ต้องจำไว้นอกตัว HTML เพราะแผงถูกวาดใหม่ทุกครั้งที่กดเลือก)
let filterGroupOpen = { sort:false, more:false };

// มีตัวกรองใดต่างจากค่าเริ่มต้นหรือไม่ (ใช้โชว์/ซ่อนปุ่ม "ล้างตัวกรอง")
function filtersAreActive(st){
  return st.cats.size > 0 || st.flowerTypes.size > 0 || (st.sizes && st.sizes.size > 0)
    || (st.tones && st.tones.size > 0) || (st.occasions && st.occasions.size > 0)
    || st.customMin !== PRICE_SLIDER_MIN || st.customMax !== PRICE_SLIDER_MAX
    || st.sortOrder !== 'none' || st.ready || st.favorites || st.allSplit;
}
function sidebarState(){
  return {
    cats: activeCats, customMin: customPriceMin, customMax: customPriceMax,
    sortOrder: activeSortOrder, ready: showReadyOnly, favorites: showFavoritesOnly,
    allSplit: showAllVariantsSplit, sizes: activeSizes, flowerTypes: activeFlowerTypes,
    tones: activeTones, occasions: activeOccasions
  };
}
// ซ่อน/โชว์ปุ่มล้างตัวกรองบนแถบข้างโดยไม่วาดแผงใหม่ (ใช้ตอนลากแถบราคา กันแถบกระตุก)
function syncSidebarClear(){
  const btn = document.querySelector('#filterSidebar .filter-sidebar-clear');
  if(btn) btn.hidden = !filtersAreActive(sidebarState());
}
// นับผลลัพธ์ตามตัวกรองในแผงมือถือ (ตรรกะเดียวกับ renderCatalog ส่วนรายหมวด)
function countResultsForState(st){
  const range = { min: st.customMin, max: st.customMax };
  const cats = st.cats.size ? CATS.slice(1).filter(c => st.cats.has(c)) : CATS.slice(1);
  let total = 0;
  cats.forEach(cat => {
    const opts = { range, sizes: CATEGORY_SIZES[cat] ? st.sizes : new Set(), readyOnly: st.ready, favOnly: st.favorites, tones: st.tones, occasions: st.occasions };
    PRODUCTS.filter(p => p.cat === cat && matchesSearch(p) && flowerMatches(p, st.flowerTypes, st.tones, st.occasions)).forEach(p => {
      const passing = allVariantsOf(p).filter(v => variantPasses(p, v, opts));
      total += st.allSplit ? passing.length : (passing.length ? 1 : 0);
    });
  });
  return total;
}
function updateSheetApplyLabel(){
  const btn = document.querySelector('.filter-sheet-footer .filter-apply-btn');
  if(!btn || !filterDraft) return;
  const n = countResultsForState(filterDraft);
  btn.textContent = n ? `ดู ${n} รายการ` : 'ไม่พบสินค้า';
  btn.disabled = !n; // ไม่มีสินค้าตรงเงื่อนไข = กดไม่ได้ ให้ปรับตัวกรองหรือกด "ล้าง" ก่อน
}

function buildFilterPanelHtml(state, mode){
  // mode: 'sidebar' (live — pill click applies immediately) or 'sheet' (draft)
  const setReadyFn = mode === 'sidebar' ? 'toggleReadyOnly' : 'setDraftReady';
  const setFavFn = mode === 'sidebar' ? 'toggleFavoritesOnly' : 'setDraftFavorites';
  const setFlowerFn = mode === 'sidebar' ? 'setFlowerType' : 'setDraftFlowerType';
  const setSortFn = mode === 'sidebar' ? 'setSortOrder' : 'setDraftSortOrder';
  const setAllSplitFn = mode === 'sidebar' ? 'toggleAllVariantsSplit' : 'setDraftAllSplit';
  const toggleCatFn = mode === 'sidebar' ? 'toggleCategory' : 'toggleDraftCategory';
  const clearCatFn = mode === 'sidebar' ? 'clearCategorySelection' : 'clearDraftCategorySelection';

  // กลุ่มตัวกรอง: หัวข้อ + ตัวเลขจำนวนที่เลือก · บนมือถือกลุ่มที่ key ไว้พับได้ (เปิดเองเมื่อมีค่าที่เลือกอยู่)
  const group = (title, count, body, key, forceOpen) => {
    const t = `${title}${count ? `<span class="fg-count">${count}</span>` : ''}`;
    if(!key || mode !== 'sheet') return `<div class="filter-group"><div class="filter-group-title">${t}</div>${body}</div>`;
    const open = filterGroupOpen[key] || forceOpen;
    return `<details class="filter-group fg-details"${open ? ' open' : ''} ontoggle="filterGroupOpen['${key}']=this.open"><summary class="filter-group-title">${t}</summary>${body}</details>`;
  };

  // หมวดหมู่ — เลือกได้ทีละหมวด "ทั้งหมด" คือ "ไม่เลือกหมวดไหนเลย"
  const catHtml = CATS.map(c => {
    const isActive = c === 'ทั้งหมด' ? state.cats.size === 0 : state.cats.has(c);
    const clickFn = c === 'ทั้งหมด' ? clearCatFn + '()' : `${toggleCatFn}('${c}')`;
    return `<button class="filter-pill ${isActive?'active':''}" aria-pressed="${isActive}" onclick="${clickFn}">${c}</button>`;
  }).join('');

  // ตัวเลือกขนาด — เลือกได้หลายค่า ถ้าเลือกหลายหมวดจะรวมตัวเลือกของทุกหมวด
  const sizeList = unionSizeList(state.cats);
  const sizeHtml = sizeList ? group('<svg class="ic" aria-hidden="true"><use href="#i-ruler"/></svg> ขนาด', state.sizes ? state.sizes.size : 0,
    `<div class="filter-pills">${sizeList.map(s => {
      const on = s === 'ทั้งหมด' ? !(state.sizes && state.sizes.size) : !!(state.sizes && state.sizes.has(s));
      return `<button class="filter-pill${s === 'ทั้งหมด' ? '' : ' is-multi'} ${on?'active':''}" aria-pressed="${on}" onclick="${mode==='sidebar' ? `setSize('${s}')` : `setDraftSize('${s}')`}">${s}</button>`;
    }).join('')}</div>`) : '';

  // ชนิดดอกไม้ — แสดงตลอด เลือกได้หลายชนิด ("ทั้งหมด" = ไม่เลือกชนิดไหนเลย)
  // รายการชนิดมาจากสินค้าที่มีจริงในหมวดที่เลือก (ไม่เลือกหมวด = ทั้งร้าน)
  const flowerList = ['ทั้งหมด', ...flowerTypesInScope(state.cats)];
  const flowerHtml = group('<svg class="ic" aria-hidden="true"><use href="#i-flower"/></svg> ชนิดดอกไม้', state.flowerTypes.size,
    `<div class="filter-pills">${flowerList.map(t => {
      const on = t === 'ทั้งหมด' ? state.flowerTypes.size === 0 : state.flowerTypes.has(t);
      const cnt = (mode === 'sheet' && t !== 'ทั้งหมด') ? `<span class="fp-n">${flowerTypeCount(t, state.cats)}</span>` : '';
      return `<button class="filter-pill${t === 'ทั้งหมด' ? '' : ' is-multi'} ${on?'active':''}" aria-pressed="${on}" onclick="${setFlowerFn}('${t}')">${t}${cnt}</button>`;
    }).join('')}</div>`);

  // โอกาสพิเศษ / โทนสี — เลือกได้หลายค่า โชว์เฉพาะค่าที่มีสินค้าติดอยู่จริง (ไม่มีเลย = ไม่โชว์กลุ่ม)
  const attrGroup = (kind) => {
    const isTone = kind === 'tone';
    const full = isTone ? TONES : OCCASIONS;
    const list = isTone ? tonesInUse() : occasionsInUse();
    if(!list.length) return '';
    const set = (isTone ? state.tones : state.occasions) || new Set();
    const fn = mode === 'sidebar' ? (isTone ? 'setTone' : 'setOccasion') : (isTone ? 'setDraftTone' : 'setDraftOccasion');
    const key = isTone ? 'tones' : 'occasions';
    const title = isTone ? '<svg class="ic" aria-hidden="true"><use href="#i-palette"/></svg> โทนสี' : '<svg class="ic" aria-hidden="true"><use href="#i-gift"/></svg> โอกาสพิเศษ';
    const pills = [`<button class="filter-pill ${set.size === 0 ? 'active' : ''}" aria-pressed="${set.size === 0}" onclick="${fn}(-1)">ทั้งหมด</button>`]
      .concat(list.map(t => {
        const on = set.has(t);
        const cnt = mode === 'sheet' ? `<span class="fp-n">${attrCount(key, t)}</span>` : '';
        return `<button class="filter-pill is-multi ${on ? 'active' : ''}" aria-pressed="${on}" onclick="${fn}(${full.indexOf(t)})">${escapeHtml(t)}${cnt}</button>`;
      })).join('');
    return group(title, set.size, `<div class="filter-pills">${pills}</div>`);
  };
  const occHtml = attrGroup('occasion');
  const toneHtml = attrGroup('tone');

  const priceHtml = PRICES_HIDDEN ? '' : group('ช่วงราคา', 0, renderPriceSliderHtml(state, mode));

  const sortHtml = PRICES_HIDDEN ? '' : group('เรียงตามราคา', 0, `
    <div class="fseg" role="group" aria-label="เรียงตามราคา">
      <button class="${state.sortOrder==='asc'?'active':''}" aria-pressed="${state.sortOrder==='asc'}" onclick="${setSortFn}('asc')">น้อย → มาก</button>
      <button class="${state.sortOrder==='desc'?'active':''}" aria-pressed="${state.sortOrder==='desc'}" onclick="${setSortFn}('desc')">มาก → น้อย</button>
    </div>`, 'sort', state.sortOrder !== 'none');

  const isSheet = mode === 'sheet';
  const sw = (label, checked, fn, hint, sub) => `
    <label class="fswitch"${hint ? ` title="${hint}"` : ''}>
      <span>${label}${sub ? `<small>${sub}</small>` : ''}</span>
      <input type="checkbox" class="fswitch-input" ${checked?'checked':''} onchange="${fn}(this.checked)">
    </label>`;
  let moreHtml;
  if(isSheet){
    // มือถือ: กลุ่ม "เพิ่มเติม" เปิดไว้เสมอ (ไม่พับ) — พร้อมส่ง · รายการโปรด · แยกทุกสี/แบบ เป็นปุ่มแถวเดียว + แถบเรียงราคา
    const chip = (on, label, fn) => `<button type="button" class="filter-pill is-multi ${on?'active':''}" aria-pressed="${on}" onclick="${fn}(${!on})">${label}</button>`;
    const sortOn = !PRICES_HIDDEN && (state.sortOrder === 'asc' || state.sortOrder === 'desc');
    const moreCount = (state.ready ? 1 : 0) + (state.favorites ? 1 : 0) + (state.allSplit ? 1 : 0) + (sortOn ? 1 : 0);
    const sortSeg = PRICES_HIDDEN ? '' : `
      <div class="fseg" role="group" aria-label="เรียงตามราคา">
        <button type="button" class="${state.sortOrder==='asc'?'active':''}" aria-pressed="${state.sortOrder==='asc'}" onclick="${setSortFn}('asc')"><svg class="ic" aria-hidden="true"><use href="#i-banknote"/></svg> ราคา ต่ำ → สูง</button>
        <button type="button" class="${state.sortOrder==='desc'?'active':''}" aria-pressed="${state.sortOrder==='desc'}" onclick="${setSortFn}('desc')"><svg class="ic" aria-hidden="true"><use href="#i-banknote"/></svg> ราคา สูง → ต่ำ</button>
      </div>`;
    moreHtml = group('เพิ่มเติม', moreCount,
      `<div class="filter-pills">${chip(state.ready, '<svg class="ic" aria-hidden="true"><use href="#i-bolt"/></svg> พร้อมส่ง', setReadyFn)}${chip(state.favorites, '<svg class="ic" aria-hidden="true"><use href="#i-heart"/></svg> รายการโปรด', setFavFn)}${chip(state.allSplit, '<svg class="ic" aria-hidden="true"><use href="#i-palette"/></svg> แยกทุกสี/แบบ', setAllSplitFn)}</div>${sortSeg}`);
  } else {
    const moreCount = (state.ready ? 1 : 0) + (state.favorites ? 1 : 0) + (state.allSplit ? 1 : 0);
    moreHtml = group('ตัวเลือกอื่น', moreCount,
      sw('<svg class="ic" aria-hidden="true"><use href="#i-bolt"/></svg> พร้อมส่ง', state.ready, setReadyFn) +
      sw('<svg class="ic" aria-hidden="true"><use href="#i-heart"/></svg> รายการโปรด', state.favorites, setFavFn) +
      sw('<svg class="ic" aria-hidden="true"><use href="#i-receipt"/></svg> แยกการ์ดทุกสี/แบบ', state.allSplit, setAllSplitFn, 'แสดงทุกสี/แบบเป็นการ์ดแยกกัน'),
      'more', moreCount > 0);
  }

  const catGroup = group('หมวดหมู่', 0, `<div class="filter-pills fp-cats">${catHtml}</div>`);
  // มือถือ: หมวดหมู่ → ชนิดดอกไม้ → โอกาสพิเศษ → โทนสี → ขนาด → เพิ่มเติม (พร้อมส่ง/โปรด/แยกแบบ/เรียงราคา) → ราคา · คอมคงลำดับเดิม
  // โอกาสพิเศษ → โทนสี วางต่อจากชนิดดอกไม้ (คอมวางต่อจากชนิดดอกไม้เช่นกัน)
  if(isSheet) return catGroup + flowerHtml + occHtml + toneHtml + sizeHtml + moreHtml + priceHtml;
  return catGroup + sizeHtml + flowerHtml + occHtml + toneHtml + priceHtml + sortHtml + moreHtml;
}

// Desktop sidebar — always visible, applies every change immediately (no apply button needed)
function renderFilterSidebar(){
  const el = document.getElementById('filterSidebar');
  if(!el) return;
  const state = sidebarState();
  el.innerHTML = `<div class="filter-sidebar-head">
      <h4 class="filter-sidebar-title">ตัวกรองสินค้า</h4>
      <button class="filter-sidebar-clear" onclick="clearSidebarFilters()"${filtersAreActive(state) ? '' : ' hidden'}>ล้างตัวกรอง</button>
    </div>` + buildFilterPanelHtml(state, 'sidebar');
  if(typeof syncDtNav === 'function') syncDtNav();
}
// ล้างตัวกรองทั้งหมด (ปุ่มบนแถบข้าง — เดสก์ท็อป) แล้วอัปเดตหน้าเว็บทันที
function clearSidebarFilters(){
  activeCats = new Set();
  customPriceMin = PRICE_SLIDER_MIN;
  customPriceMax = PRICE_SLIDER_MAX;
  activeSortOrder = 'none';
  showReadyOnly = false;
  showFavoritesOnly = false;
  showAllVariantsSplit = false;
  dtFlatAll = false;
  activeSizes = new Set();
  activeFlowerTypes = new Set();
  activeTones = new Set();
  activeOccasions = new Set();
  renderNav();
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
}

// Mobile bottom sheet — stages changes in filterDraft until "แสดงผลลัพธ์" is tapped
function renderFilterSheetBody(){
  const body = document.getElementById('filterSheetBody');
  if(body) body.innerHTML = buildFilterPanelHtml(filterDraft, 'sheet');
  updateSheetApplyLabel();
}
function openFilterSheet(){
  filterDraft = {
    cats: new Set(activeCats),
    customMin: customPriceMin,
    customMax: customPriceMax,
    sortOrder: activeSortOrder,
    ready: showReadyOnly,
    favorites: showFavoritesOnly,
    allSplit: showAllVariantsSplit,
    sizes: new Set(activeSizes),
    flowerTypes: new Set(activeFlowerTypes),
    tones: new Set(activeTones),
    occasions: new Set(activeOccasions)
  };
  renderFilterSheetBody();
  const fsb = document.getElementById('filterSheetBody'); if(fsb) fsb.scrollTop = 0; // เปิดใหม่ทุกครั้งเริ่มจากบนสุด (หมวดหมู่)
  // มือถือ: แผงเลื่อนลงจากใต้แถบบน — ดึงแถบบนให้โผล่ก่อน แล้ววัดความสูงเพื่อวางแผงใต้แถบ
  const bar = document.getElementById('searchCartBar');
  if(bar) bar.classList.remove('bar-hidden');
  const sheet = document.getElementById('filterSheet');
  if(bar && sheet) sheet.style.setProperty('--menu-top', bar.offsetHeight + 'px');
  document.documentElement.classList.add('menu-open');
  const mb = document.getElementById('menuBtn'); if(mb) mb.setAttribute('aria-expanded', 'true');
  document.getElementById('filterOverlay').classList.add('open');
  sheet.classList.add('open');
  if(typeof sfbHeaderLock === 'function') sfbHeaderLock(600);
}
function closeFilterSheet(){
  document.documentElement.classList.remove('menu-open');
  const mb = document.getElementById('menuBtn'); if(mb) mb.setAttribute('aria-expanded', 'false');
  document.getElementById('filterOverlay').classList.remove('open');
  document.getElementById('filterSheet').classList.remove('open');
  if(typeof sfbHeaderLock === 'function') sfbHeaderLock(600);
}
function toggleFilterSheet(){
  const sheet = document.getElementById('filterSheet');
  if(sheet && sheet.classList.contains('open')) closeFilterSheet(); else openFilterSheet();
}
function toggleDraftCategory(c){
  filterDraft.cats = filterDraft.cats.has(c) ? new Set() : new Set([c]);
  filterDraft.sizes = new Set();
  filterDraft.flowerTypes = pruneFlowerTypes(filterDraft.flowerTypes, filterDraft.cats);
  renderFilterSheetBody();
}
function clearDraftCategorySelection(){
  filterDraft.cats = new Set();
  filterDraft.sizes = new Set();
  renderFilterSheetBody();
}
function setDraftReady(checked){ filterDraft.ready = checked; renderFilterSheetBody(); }
function setDraftFavorites(checked){ filterDraft.favorites = checked; renderFilterSheetBody(); }
function setDraftSize(s){ toggleSizeIn(filterDraft.sizes, s); renderFilterSheetBody(); }
function setDraftFlowerType(t){
  if(t === 'ทั้งหมด') filterDraft.flowerTypes = new Set(); else toggleFlowerIn(filterDraft.flowerTypes, t);
  renderFilterSheetBody();
}
function setDraftTone(i){
  if(i < 0) filterDraft.tones = new Set(); else toggleAttrIn(filterDraft.tones, TONES[i]);
  renderFilterSheetBody();
}
function setDraftOccasion(i){
  if(i < 0) filterDraft.occasions = new Set(); else toggleAttrIn(filterDraft.occasions, OCCASIONS[i]);
  renderFilterSheetBody();
}
function clearFilterDraft(){
  // "ล้าง" ในแผงล้างทุกอย่างที่เห็นในแผง (รวมพร้อมส่ง/เรียงราคา/รายการโปรด) — ยังไม่มีผลกับหน้าสินค้าจนกว่าจะกด "ดู N รายการ"
  filterDraft = { cats:new Set(), customMin:PRICE_SLIDER_MIN, customMax:PRICE_SLIDER_MAX,
    sortOrder:'none', ready:false, favorites:false, allSplit:false, sizes:new Set(), flowerTypes:new Set(), tones:new Set(), occasions:new Set() };
  renderFilterSheetBody();
}
function applyFilterDraft(){
  activeCats = new Set(filterDraft.cats);
  customPriceMin = filterDraft.customMin;
  customPriceMax = filterDraft.customMax;
  activeSortOrder = filterDraft.sortOrder;
  showReadyOnly = filterDraft.ready;
  showFavoritesOnly = filterDraft.favorites;
  showAllVariantsSplit = filterDraft.allSplit;
  activeSizes = new Set(filterDraft.sizes);
  activeFlowerTypes = new Set(filterDraft.flowerTypes);
  activeTones = new Set(filterDraft.tones);
  activeOccasions = new Set(filterDraft.occasions);
  if(activeCats.size !== 1) scrollSpyCat = 'ทั้งหมด'; else scrollSpyCat = [...activeCats][0];
  renderNav();
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
  closeFilterSheet();
  scrollToCatalogTop();
}
// จุดสีบนปุ่ม "ตัวกรอง" (มือถือ) โชว์เมื่อมีตัวกรองใดๆ ต่างไปจากค่าเริ่มต้น
// วาดเลขจำนวนกลุ่มตัวกรอง + จุดบนปุ่ม "ตัวกรอง" (มือถือ) — renderNav วาดปุ่มนี้ใหม่ทุกครั้ง จึงเรียกซ้ำตอนท้าย renderNav ด้วย เลขจะไม่หายเมื่อแถบหมวดถูกวาดใหม่ทีหลัง
function paintFilterCount(){
  const dot = document.getElementById('filterBadgeDot');
  const priceActive = customPriceMin !== PRICE_SLIDER_MIN || customPriceMax !== PRICE_SLIDER_MAX;
  // นับ "กลุ่มตัวกรอง" ที่เปิดอยู่ (ไม่ใช่จำนวนค่า) เพื่อโชว์เป็นตัวเลขบนปุ่มตัวกรองบนมือถือ
  const n = [activeCats.size > 0, priceActive, activeSortOrder !== 'none', showReadyOnly, showFavoritesOnly,
             showAllVariantsSplit, activeFlowerTypes.size > 0, activeSizes.size > 0, activeTones.size > 0, activeOccasions.size > 0].filter(Boolean).length;
  if(dot) dot.classList.toggle('show', n > 0);
  const cnt = document.getElementById('filterCount');
  if(cnt){ cnt.textContent = n; cnt.hidden = n === 0; }
}
function updateFilterBadge(){
  paintFilterCount();
  // ชิป "พร้อมส่ง" ด่วนบนแถบหมวด ให้สถานะตรงกับตัวกรองเสมอ ไม่ว่าจะเปลี่ยนจากแผงตัวกรองหรือจากชิป
  document.querySelectorAll('.cat-quick-ready').forEach(b => b.classList.toggle('active', showReadyOnly));
  updateBottomNav();
  if(typeof syncDtNav === 'function') syncDtNav();
}
// กดชิป "พร้อมส่ง" บนแถบหมวด (มือถือ) = เปิด/ปิดตัวกรองพร้อมส่งทันที ไม่ต้องเปิดแผงตัวกรอง
function quickToggleReady(){ toggleReadyOnly(!showReadyOnly); }

// A product "มีตัวเลือกสินค้า" if the customer has to pick between colors,
// sizes, or a bill count before the price/line item is final.
function hasProductOptions(p){
  return !!(p.colors || p.sizes || p.billSelector || hasNewOptions(p));
}
// colorIndex/optionIndex/sizeIndex ว่างทั้งหมด = หัวใจของทั้งสินค้า (การ์ดใบเดียวต่อสินค้า)
// มีค่าอย่างใดอย่างหนึ่ง = หัวใจเฉพาะแบบนั้น (การ์ดย่อยที่แตกตามสี/ตัวเลือก/ขนาด)
function favHeartHtml(p, colorIndex, optionIndex, sizeIndex){
  const isVar = colorIndex != null || optionIndex != null || sizeIndex != null;
  const active = isVar ? isVariantFavorite(p, { colorIndex, optionIndex, sizeIndex }) : isProductFavorite(p);
  const args = `'${p.id}', ${colorIndex ?? 'null'}, ${optionIndex ?? 'null'}, ${sizeIndex ?? 'null'}`;
  return `<button type="button" class="fav-heart ${active?'active':''}" onclick="event.stopPropagation(); toggleFavorite(${args})" aria-label="${active?'เอาออกจากรายการโปรด':'บันทึกไว้ในรายการโปรด'}">${active?'♥':'♡'}</button>`;
}
// variant (optional): { colorIndex } หรือ { optionIndex } หรือ { sizeIndex } — ใช้เมื่อการ์ดนี้เป็น
// "การ์ดย่อยที่แตกตามสี/ตัวเลือก/ขนาด" ในโซนสินค้าแนะนำ — จะโชว์รูป/ชื่อ/ราคาของตัวเลือกนั้นๆ ตรงๆ
// (ไม่ผูกกับตัวเลือกที่ลูกค้าเลือกไว้ในสถานะกลาง) และเปิดหน้าสินค้าพร้อม pre-select ตัวเลือกนั้นให้ทันที
// ส่วนการ์ดปกติ (variant เป็น undefined) ทำงานเหมือนเดิมทุกอย่าง
// ---------- เก็บรายการการ์ดที่ผ่านตัวกรอง (ใช้ทำรูปแคตตาล็อก) ----------
// renderCatalog() จะเปิด catalogExportCollect เฉพาะตอนวาดการ์ดในแต่ละหมวด (ไม่รวมโซน "สินค้าแนะนำ" กันสินค้าซ้ำ)
// แล้ว renderProductCard() จะส่งชื่อ/ราคา/รูปของการ์ดนั้นเข้ามาเก็บตามลำดับที่ลูกค้าเห็นบนหน้าเว็บ
let catalogExportItems = [];
let catalogExportCollect = false;
let catalogExporting = false;
/* ---------- แถวรูปจิ๋วบนการ์ดสินค้า (บอกว่ามีหลายสี/แบบ + แตะแล้วรูปหลักเปลี่ยนตาม) ---------- */
function escAttr(s){ return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;'); }
// รวบรวมรูปของแต่ละสี/แบบ/ไซซ์ของสินค้า (ถ้าตัวกรองบีบเหลือบางแบบ ให้โชว์เฉพาะแบบที่ผ่านกรอง)
function cardSwatchItems(p, narrow){
  const narrowed = !!(narrow && narrow.passing.length && narrow.passing.length < narrow.total);
  const only = key => {
    if(!narrowed) return null;
    const s = new Set(narrow.passing.map(x => x[key]).filter(x => x != null));
    return s.size ? s : null;
  };
  const items = [], seen = new Set();
  let total = 0, noun = 'แบบ';
  const add = (src, label, key, idx, ready) => {
    total++;
    if(!src || seen.has(src)) return;
    seen.add(src);
    items.push({ src, label, key, idx, ready });
  };
  if(hasNewOptions(p)){
    const keep = only('optionIndex');
    p.variants.forEach((v, i) => {
      if(keep && !keep.has(i)) return;
      add(v.image || (v.images && v.images[0]), v.match.join(' '), 'o', i, !!v.ready);
    });
    const o = p.options;
    if(o.length === 1 && o[0].name && String(o[0].name).length <= 6) noun = o[0].name;
  } else if(p.colors && p.colors.length){
    const keep = only('colorIndex');
    p.colors.forEach((c, i) => {
      if(keep && !keep.has(i)) return;
      add(c.image || (c.images && c.images[0]), c.name, 'c', i, typeof c.ready !== 'undefined' ? !!c.ready : !!p.ready);
    });
    noun = 'สี';
  } else if(p.sizes && p.sizes.length){
    const keep = only('sizeIndex');
    p.sizes.forEach((z, i) => {
      if(keep && !keep.has(i)) return;
      add(z.image || (z.images && z.images[0]), z.name, 's', i, !!z.ready);
    });
  } else return null;
  return { items, total, noun };
}
function cardSwatchHtml(p, narrow){
  const info = cardSwatchItems(p, narrow);
  if(!info || info.total < 2) return '<span class="option-badge">เลือกแบบ/สีได้</span>';
  const label = escAttr(info.total + ' ' + info.noun);
  if(!info.items.length) return `<span class="option-badge">${label}</span>`;
  const SHOW_D = 4, SHOW_M = 3; // คอมโชว์ 4 รูป มือถือโชว์ 3 รูป (การ์ดสองคอลัมน์แคบ)
  const btns = info.items.slice(0, SHOW_D).map((it, i) =>
    `<button type="button" class="sw-btn${i >= SHOW_M ? ' sw-x' : ''}" data-pid="${escAttr(p.id)}" data-src="${escAttr(it.src)}" data-key="${it.key}" data-idx="${it.idx}" data-ready="${it.ready ? 1 : 0}" aria-pressed="false" aria-label="${escAttr('ดู ' + it.label)}" title="${escAttr(it.label)}" onclick="event.stopPropagation(); cardSwatchPick(this)" onmouseenter="cardSwatchHover(this)"><img src="${escAttr(it.src)}" alt="" loading="lazy" decoding="async" onerror="this.parentElement.style.display='none'"></button>`
  ).join('');
  const nD = info.items.length - SHOW_D, nM = info.items.length - SHOW_M;
  const more = (nD > 0 ? `<span class="sw-more sw-more-d">+${nD}</span>` : '')
             + (nM > 0 ? `<span class="sw-more sw-more-m">+${nM}</span>` : '');
  return `<div class="sw-row"><div class="sw-strip" onmouseleave="cardSwatchLeave(this)">${btns}${more}</div><span class="sw-name" data-def="${label}">${label}</span></div>`;
}
function cardSwatchOrig(card){
  if(!card._swOrig){
    const thumb = card.querySelector('.thumb');
    card._swOrig = { html: thumb ? thumb.innerHTML : '', ready: !!card.querySelector('.badge-ready') };
  }
  return card._swOrig;
}
function cardSwatchBadge(card, ready){
  const thumb = card.querySelector('.thumb'); if(!thumb) return;
  const b = thumb.parentElement.querySelector('.badge-ready');
  if(ready && !b){
    const el = document.createElement('span');
    el.className = 'badge-ready'; el.textContent = 'พร้อมส่ง';
    thumb.insertAdjacentElement('afterend', el);
  } else if(!ready && b){ b.remove(); }
}
function cardSwatchShow(card, btn){
  const thumb = card.querySelector('.thumb'); if(!thumb) return;
  cardSwatchOrig(card);
  const swName = card.querySelector('.sw-name');
  if(swName) swName.textContent = btn.getAttribute('title') || swName.dataset.def;
  const img = document.createElement('img');
  img.className = 'sw-in'; img.decoding = 'async'; img.alt = btn.getAttribute('title') || '';
  img.onerror = () => { thumb.innerHTML = window.iconFallbackFor(btn.dataset.pid); };
  img.src = btn.dataset.src;
  thumb.replaceChildren(img);
  cardSwatchBadge(card, btn.dataset.ready === '1');
}
const cardCanHover = () => window.matchMedia && window.matchMedia('(hover: hover)').matches;
// แตะ/คลิกรูปจิ๋ว: เปลี่ยนรูปหลักค้างไว้ และให้การ์ดนี้เปิดหน้าสินค้าพร้อมเลือกสี/แบบนั้นไว้ให้
function cardSwatchPick(btn){
  const card = btn.closest('.card'); if(!card) return;
  cardSwatchShow(card, btn);
  card._swCur = { html: card.querySelector('.thumb').innerHTML, ready: btn.dataset.ready === '1', label: btn.getAttribute('title') || '' };
  btn.parentElement.querySelectorAll('.sw-btn').forEach(b => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
  const idx = +btn.dataset.idx, key = btn.dataset.key, pid = btn.dataset.pid;
  card.onclick = () => openProductModal(pid, key === 'c' ? idx : null, key === 'o' ? idx : null, key === 's' ? idx : null);
}
// คอมเท่านั้น: เอาเมาส์ชี้ = พรีวิว เอาออก = กลับไปรูปที่เลือกไว้ (หรือรูปเดิม)
function cardSwatchHover(btn){
  if(!cardCanHover()) return;
  const card = btn.closest('.card'); if(card) cardSwatchShow(card, btn);
}
function cardSwatchLeave(strip){
  if(!cardCanHover()) return;
  const card = strip.closest('.card'); if(!card || !card._swOrig) return;
  const st = card._swCur || card._swOrig;
  const thumb = card.querySelector('.thumb'); if(!thumb) return;
  thumb.innerHTML = st.html;
  cardSwatchBadge(card, st.ready);
  const swName = card.querySelector('.sw-name');
  if(swName) swName.textContent = st.label || swName.dataset.def;
}
function renderProductCard(p, variant, narrow){
  const colorIndex = variant && variant.colorIndex != null ? variant.colorIndex : null;
  const optionIndex = variant && variant.optionIndex != null ? variant.optionIndex : null;
  const sizeIndex = variant && variant.sizeIndex != null ? variant.sizeIndex : null;
  const variantColor = (colorIndex != null && p.colors) ? p.colors[colorIndex] : null;
  const variantOption = (optionIndex != null && hasNewOptions(p)) ? p.variants[optionIndex] : null;
  const variantSize = (sizeIndex != null && p.sizes) ? p.sizes[sizeIndex] : null;
  const isSplit = !!(variantColor || variantOption || variantSize);

  let displayName = p.name, thumbHtml, priceHtml;
  if(variantColor){
    displayName = `${p.name} (${variantColor.name})`;
    thumbHtml = renderThumb(p, variantColor.name);
    priceHtml = fmt(displayPrice(p));
  } else if(variantOption){
    displayName = `${p.name} (${variantOption.match.join(', ')})`;
    thumbHtml = renderThumb(p, variantOption.match.join(', '));
    priceHtml = fmt(variantOption.price);
  } else if(variantSize){
    displayName = `${p.name} (${variantSize.name})`;
    thumbHtml = renderThumb(p, variantSize.name);
    priceHtml = fmt(variantSize.price);
  } else {
    thumbHtml = renderThumb(p);
    if(narrow && narrow.passing.length && narrow.passing.length < narrow.total && hasNewOptions(p) && (activeSizes.size || searchQuery)){
      // รูปการ์ด = รูปของแบบที่ผ่านกรองและราคาถูกสุด (ไม่ใช่แบบแรกของสินค้าซึ่งอาจเป็นช่อปกติ)
      const idxs = narrow.passing.filter(x => x.optionIndex != null).map(x => x.optionIndex);
      if(idxs.length){
        const best = idxs.map(i => p.variants[i]).reduce((a,b) => (b.price < a.price ? b : a));
        thumbHtml = renderThumb(p, best.match.join(', '));
      }
    }
    if(narrow && narrow.passing.length && narrow.passing.length < narrow.total && p.sizes && p.sizes.length && !hasNewOptions(p) && !(p.colors && p.colors.length) && (activeSizes.size || searchQuery)){
      const sidx = narrow.passing.filter(x => x.sizeIndex != null).map(x => x.sizeIndex);
      if(sidx.length){
        const bestSize = sidx.map(i => p.sizes[i]).reduce((a,b) => (b.price < a.price ? b : a));
        thumbHtml = renderThumb(p, bestSize.name);
      }
    }
    if(narrow && searchQuery && narrow.passing.length && narrow.passing.length < narrow.total && p.colors && p.colors.length){
      // ค้นหาเจอแค่บางสีของสินค้านี้ — รูปการ์ดใช้รูปสีแรกที่ตรงกับคำค้น
      const cidx = narrow.passing.filter(x => x.colorIndex != null).map(x => x.colorIndex);
      if(cidx.length && p.colors[cidx[0]]) thumbHtml = renderThumb(p, p.colors[cidx[0]].name);
    }
    if(narrow && narrow.passing.length && narrow.passing.length < narrow.total){
      // ตัวกรองเหลือแค่บางแบบของสินค้านี้ — โชว์ราคาจากแบบที่ผ่านกรองเท่านั้น (ไม่ใช่ราคาเริ่มต้นของทั้งสินค้า)
      const prices = narrow.passing.map(x => variantPriceOf(p, x));
      const lo = Math.min(...prices), hi = Math.max(...prices);
      priceHtml = (lo !== hi) ? `เริ่มต้น ${fmt(lo)}` : fmt(lo);
    } else {
      priceHtml = (p.billSelector || optionPricesVary(p)) ? `เริ่มต้น ${fmt(displayPrice(p))}` : fmt(displayPrice(p));
    }
  }
  // เดิมการ์ดย่อย (isSplit) จะถือว่าพร้อมส่งเสมอ เพราะ readyVariantsOf() คัดมาแต่ตัวที่พร้อมส่งอยู่แล้ว
  // แต่ allVariantsOf() (โหมด "ดูสินค้าทั้งหมด") ส่งมาทั้งที่พร้อมส่งและยังไม่พร้อม จึงต้องเช็คสถานะ
  // ของ "ตัวเลือกนั้นๆ" ตรงๆ แทนที่จะเหมารวมเป็น true เสมอ
  if(PRICES_HIDDEN) priceHtml = PRICES_PENDING ? PRICE_LOADING_SHORT : PRICE_ASK_SHORT;
  let isReady;
  if(variantOption) isReady = !!variantOption.ready;
  else if(variantSize) isReady = !!variantSize.ready;
  else if(variantColor) isReady = typeof variantColor.ready !== 'undefined' ? !!variantColor.ready : !!p.ready;
  else isReady = currentReadyState(p);
  const clickHandler = `openProductModal('${p.id}', ${colorIndex}, ${optionIndex}, ${sizeIndex})`;
  if(catalogExportCollect){
    catalogExportItems.push({ name: displayName, price: String(priceHtml), imgSrc: imgSrcFromThumbHtml(thumbHtml), ready: !!isReady, isNew: !!p.isNew });
  }
  return `
    <div class="card" onclick="${clickHandler}">
      <div class="thumb-wrap">
        <div class="thumb">${thumbHtml}</div>
        ${isReady ? '<span class="badge-ready">พร้อมส่ง</span>' : ''}
        ${p.isNew ? '<span class="badge-new">ใหม่</span>' : ''}
        ${favHeartHtml(p, colorIndex, optionIndex, sizeIndex)}
      </div>
      <div class="card-body">
        ${(!isSplit && hasProductOptions(p)) ? cardSwatchHtml(p, narrow) : ''}
        <h4>${displayName}</h4>
        <div class="price-row">
          <span class="price${PRICES_HIDDEN ? ' price-ask' : ''}">${priceHtml}</span>
        </div>
      </div>
    </div>
  `;
}
// ---------- ปุ่มลัดไปหมวด (ใต้โซน Recommended): รูปสุ่มจากสินค้าจริงในหมวด กดแล้วเลื่อนไปหัวข้อหมวดนั้น ----------
const jumpTilePick = {}; // หมวด -> id สินค้าที่สุ่มได้ (สุ่มครั้งเดียวต่อการโหลดหน้า ไม่เปลี่ยนรูปทุกครั้งที่กรอง)
function jumpTileImageOf(p){
  return (hasNewOptions(p) ? initialPhotosOf(p) : photosOf(p))[0] || null;
}
function jumpTilesHtml(){
  const tiles = CATS.slice(1).map(cat => {
    const pool = PRODUCTS.filter(p => p.cat === cat && matchesSearch(p) && flowerMatches(p));
    if(!pool.length) return '';
    const withImg = pool.filter(jumpTileImageOf);
    let pick = withImg.find(p => p.id === jumpTilePick[cat]);
    if(!pick && withImg.length){ pick = withImg[Math.floor(Math.random() * withImg.length)]; jumpTilePick[cat] = pick.id; }
    const src = pick ? jumpTileImageOf(pick) : null;
    return `<button type="button" class="jump-tile" onclick="jumpToCat('${cat}')" aria-label="ไปที่หมวด ${cat}">
      ${src ? `<img src="${src}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}
      <span class="jump-tile-label">${cat}</span>
    </button>`;
  }).join('');
  return tiles ? `<div class="jump-tiles" role="group" aria-label="ไปยังหมวดสินค้า">${tiles}</div>` : '';
}
// กล่องรูปหมวด "ดูหมวดอื่นต่อ" (มือถือ) — ขึ้นบนหัวรายการตอนดูหมวดเดียว ให้ลูกค้ากดสลับหมวด/กลับไปดูทุกหมวดได้ทันที
// รูปบนกล่องสุ่มจากสินค้าทุกชิ้นของหมวดนั้น (สุ่มใหม่ทุกครั้งที่เปลี่ยนหมวด — ดู selectCategory)
function catSwitchTilesHtml(){
  if(activeCats.size !== 1) return '';
  const cur = [...activeCats][0];
  const mk = (key, label, pool, fn) => {
    if(!pool.length) return '';
    const withImg = pool.filter(jumpTileImageOf);
    let pick = withImg.find(p => p.id === jumpTilePick[key]);
    if(!pick && withImg.length){ pick = withImg[Math.floor(Math.random() * withImg.length)]; jumpTilePick[key] = pick.id; }
    const src = pick ? jumpTileImageOf(pick) : null;
    return `<button type="button" class="jump-tile" onclick="${fn}" aria-label="ดู${label}">
      ${src ? `<img src="${src}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}
      <span class="jump-tile-label">${label}</span>
    </button>`;
  };
  const base = PRODUCTS.filter(p => matchesSearch(p) && flowerMatches(p));
  const tiles = CATS.slice(1).filter(c => c !== cur)
      .map(c => mk(c, c, base.filter(p => p.cat === c), `selectCategory('${c}')`)).join('')
    + mk('ทั้งหมด', 'ทุกหมวด', base, `selectCategory('ทั้งหมด')`);
  if(!tiles.trim()) return '';
  return `<div class="cat-switch"><p class="cat-switch-title">ดูหมวดอื่นต่อ</p><div class="cat-switch-tiles" role="group" aria-label="เลือกดูหมวดอื่น">${tiles}</div></div>`;
}
function jumpToCat(cat){
  const el = document.getElementById(catSectionId(cat));
  if(!el) return;
  sfbHeaderLock(1500); // เลื่อนด้วยโค้ด: ห้ามแถบบนซ่อนระหว่างเลื่อน (ระยะคำนวณรวมแถบไว้แล้ว)
  const top = el.getBoundingClientRect().top + window.pageYOffset - (stickyOffset() + 8);
  window.scrollTo({ top, behavior: 'smooth' });
}
const CAT_PREVIEW_MAX = 10; // มือถือ: จำนวนการ์ดสูงสุดต่อหมวดก่อนมีปุ่ม "ดูทั้งหมด"
function catalogPreviewOn(){
  let mobile = false;
  try{ mobile = window.matchMedia('(max-width:859px)').matches; }catch(_){}
  if(!mobile) return false;
  const priceActive = customPriceMin !== PRICE_SLIDER_MIN || customPriceMax !== PRICE_SLIDER_MAX;
  return !searchQuery && activeCats.size === 0 && activeFlowerTypes.size === 0 && activeSizes.size === 0
    && activeTones.size === 0 && activeOccasions.size === 0
    && !priceActive && !showReadyOnly && !showFavoritesOnly && !showAllVariantsSplit;
}
function renderCatalog(){
  const main = document.getElementById('catalog');
  const range = activePriceBounds();
  let totalMatches = 0;
  let html = '';
  cardNarrowByProduct = {};
  cardNarrowSizesByProduct = {};
  catalogExportItems = [];
  catalogExportCollect = false;

  // "ทั้งหมด" (ไม่เลือกหมวดเจาะจง) = เรียกดูทุกอย่างเหมือนเดิม (การ์ดแนะนำ + ทุกหมวดเรียงต่อกัน)
  // เลือกหมวดเจาะจงไว้ (หนึ่งหมวดหรือหลายหมวด) = กรองจริง โชว์เฉพาะหมวดที่เลือก
  // โซน "สินค้าแนะนำ" จะไม่โชว์เมื่อเปิดโหมด "ดูสินค้าทั้งหมด" (การ์ดแยกครบทุกแบบอยู่ในแต่ละหมวดอยู่แล้ว)
  if(activeCats.size === 0 && !showAllVariantsSplit){
    // กรอง/เรียงที่ระดับ "แบบ" — แต่ละการ์ดย่อยต้องผ่านเงื่อนไขราคา/รายการโปรดด้วยตัวเอง
    // (สินค้าที่พร้อมส่งทั้งชิ้น/ไม่มีสี ยังเป็น 1 การ์ดเหมือนเดิม)
    const recOpts = { range, sizes:new Set(), readyOnly:false, favOnly:showFavoritesOnly };
    const recommended = sortByPrice(
      PRODUCTS
        .filter(p => productHasAnyReady(p) && matchesSearch(p) && flowerMatches(p))
        .flatMap(readyVariantsOf)
        .filter(v => variantPasses(v.product, v, recOpts)),
      v => variantPriceOf(v.product, v),
      v => v.product
    );
    totalMatches += recommended.length;
    const recommendedHtml = recommended.length ? `
      <div class="section-title featured"><h3><svg class="ic" aria-hidden="true"><use href="#i-star"/></svg> สินค้าแนะนำ</h3><span>${recommended.length} รายการ</span></div>
      <div class="grid featured-row">
        ${recommended.map(v => renderProductCard(v.product, v)).join('')}
      </div>
      ${jumpTilesHtml()}
    ` : '';
    html += `<div class="cat-section" id="${catSectionId('ทั้งหมด')}" data-cat="ทั้งหมด">${recommendedHtml}</div>`;
  }

  // มือถือ + เลื่อนดูปกติ (ไม่มีค้นหา/ตัวกรอง/เลือกหมวด): แต่ละหมวดโชว์แค่ CAT_PREVIEW_MAX ชิ้นแรก แล้วมีปุ่ม "ดูทั้งหมด"
  // (เรียงตามราคา/ขายดีก่อนตัด จึงได้ชิ้นแรกตามที่เรียง) · ตัวกรอง/ค้นหา/เลือกหมวด = แสดงครบเหมือนเดิม
  const previewOn = catalogPreviewOn();
  const previewLimit = previewOn ? CAT_PREVIEW_MAX : Infinity;
  let previewApplied = false;
  const catsToRender = activeCats.size ? CATS.slice(1).filter(c => activeCats.has(c)) : CATS.slice(1);
  catalogExportCollect = true;
  // เมนู "สินค้า" (จอคอม): ทุกแบบของทุกหมวดรวมเป็นกริดเดียว ไม่แยกหัวข้อหมวด
  let flatHtml = null;
  if(dtFlatAll && showAllVariantsSplit && activeCats.size === 0){
    const flatOpts = { range, sizes: new Set(), readyOnly: showReadyOnly, favOnly: showFavoritesOnly };
    const flatItems = sortByPrice(
      PRODUCTS.filter(p => matchesSearch(p) && flowerMatches(p)).flatMap(allVariantsOf).filter(v => variantPasses(v.product, v, flatOpts)),
      v => variantPriceOf(v.product, v),
      v => v.product
    );
    totalMatches += flatItems.length;
    flatHtml = `<div class="cat-section" id="${catSectionId('ทั้งหมด')}" data-cat="ทั้งหมด">
      <div class="section-title"><h3>${escapeHtml([...activeOccasions, ...activeTones].join(' · ') || 'สินค้าทั้งหมด')}</h3><span>${flatItems.length} รายการ</span></div>
      <div class="grid">${flatItems.map(v => renderProductCard(v.product, v)).join('')}</div>
    </div>`;
  }
  html += flatHtml !== null ? flatHtml : catsToRender.map(cat => {
    const sizeList = CATEGORY_SIZES[cat];
    const catOpts = {
      range,
      sizes: sizeList ? activeSizes : new Set(),
      readyOnly: showReadyOnly,
      favOnly: showFavoritesOnly
    };
    const baseProducts = PRODUCTS.filter(p =>
      p.cat === cat
      && matchesSearch(p)
      && flowerMatches(p)
    );
    let items, cardsHtml;
    if(showAllVariantsSplit){
      // โหมด "ดูสินค้าทั้งหมด": แตกเป็นการ์ดย่อยรายแบบ แล้วกรอง/เรียงตามราคาของแต่ละแบบจริง
      items = sortByPrice(
        baseProducts.flatMap(allVariantsOf).filter(v => variantPasses(v.product, v, catOpts)),
        v => variantPriceOf(v.product, v),
        v => v.product
      );
      cardsHtml = items.slice(0, previewLimit).map(v => renderProductCard(v.product, v)).join('');
    } else {
      // โหมดการ์ดเดียวต่อสินค้า: ขึ้นเมื่อมีอย่างน้อย 1 แบบที่ผ่านเงื่อนไข ราคาบนการ์ดคือราคาของแบบที่ผ่านกรอง
      items = baseProducts.map(p => {
        const all = allVariantsOf(p);
        return { p, total: all.length, passing: all.filter(v => variantPasses(p, v, catOpts)) };
      }).filter(e => e.passing.length);
      items = sortByPrice(items, e => Math.min(...e.passing.map(v => variantPriceOf(e.p, v))), e => e.p);
      cardsHtml = items.slice(0, previewLimit).map(e => {
        // เหลือแบบเดียวที่ผ่านกรอง (เช่น S08 ตอนกรอง ≤300) — โชว์เป็นการ์ดของแบบนั้นตรงๆ
        // รูป/ชื่อ/ราคา/หัวใจ และหน้าสินค้าที่เปิดจะตรงกับแบบนั้น ไม่ใช่แบบอื่นของสินค้าเดียวกัน
        const only = e.passing[0];
        const hasIdx = only && (only.colorIndex != null || only.optionIndex != null || only.sizeIndex != null);
        if(e.passing.length === 1 && e.total > 1 && hasIdx) return renderProductCard(e.p, only);
        // ตัวกรองขนาด (เช่น ใส่เงิน) บีบเหลือบางแบบ — จำไว้ว่าแบบไหนผ่าน เพื่อให้รูปบนการ์ดและหน้าสินค้าตรงกับตัวกรอง
        if((activeSizes.size || activeTones.size || activeOccasions.size || searchQuery) && hasNewOptions(e.p) && e.passing.length < e.total){
          cardNarrowByProduct[e.p.id] = e.passing.filter(x => x.optionIndex != null).map(x => x.optionIndex);
        }
        if((activeSizes.size || activeTones.size || activeOccasions.size || searchQuery) && e.p.sizes && e.p.sizes.length && !hasNewOptions(e.p) && !(e.p.colors && e.p.colors.length) && e.passing.length < e.total){
          cardNarrowSizesByProduct[e.p.id] = e.passing.filter(x => x.sizeIndex != null).map(x => x.sizeIndex);
        }
        return renderProductCard(e.p, undefined, e);
      }).join('');
    }
    totalMatches += items.length;
    // เลือกชนิดดอกไม้ตอนดูทุกหมวด: ซ่อนหมวดที่ไม่มีสินค้าชนิดนั้น ไม่ให้ขึ้น "0 รายการ" เต็มหน้า
    if(!items.length && (activeFlowerTypes.size || activeTones.size || activeOccasions.size) && activeCats.size === 0) return '';
    const capped = previewOn && items.length > CAT_PREVIEW_MAX;
    if(capped) previewApplied = true;
    const moreBtnHtml = capped
      ? `<button type="button" class="cat-more-btn" onclick="selectCategory('${cat}')">ดู${cat}ทั้งหมด (${items.length}) <span aria-hidden="true">›</span></button>`
      : '';
    const body = !items.length ? `
      <div class="section-title"><h3>${cat}</h3><span>0 รายการ</span></div>
    ` : `
      <div class="section-title"><h3>${cat}</h3><span>${items.length} รายการ</span></div>
      <div class="grid">
        ${cardsHtml}
      </div>
      ${moreBtnHtml}
    `;
    return `<div class="cat-section" id="${catSectionId(cat)}" data-cat="${cat}">${body}</div>`;
  }).join('');
  catalogExportCollect = false;

  if(searchQuery && totalMatches === 0){
    main.innerHTML = `
      <div style="text-align:center; padding:60px 20px; color:var(--rose-dark);">
        <p style="font-size:16px; font-weight:400; margin-bottom:6px;">ไม่พบสินค้าที่ตรงกับ "${searchQuery}"</p>
        <p style="font-size:13.5px; color:var(--plum);">ลองค้นหาด้วยคำอื่น หรือกดล้างคำค้นหาเพื่อดูสินค้าทั้งหมด</p>
        <button type="button" class="empty-clear-btn" onclick="clearSearch()">ล้างคำค้นหา</button>
      </div>`;
  } else if(totalMatches === 0){
    const noFav = showFavoritesOnly && favorites.size === 0; // เปิดโปรดแต่ยังไม่เคยกดหัวใจ → บอกวิธีใช้ ไม่ใช่ "ไม่พบสินค้า"
    main.innerHTML = `
      <div style="text-align:center; padding:60px 20px; color:var(--rose-dark);">
        <p style="font-size:16px; font-weight:400; margin-bottom:6px;">${noFav ? 'ยังไม่มีรายการโปรด' : 'ไม่พบสินค้าตามตัวกรองที่เลือก'}</p>
        <p style="font-size:13.5px; color:var(--plum);">${noFav ? 'กดรูปหัวใจที่การ์ดสินค้าเพื่อเก็บไว้ดูทีหลังได้เลยนะ <svg class="ic" aria-hidden="true"><use href="#i-heart"/></svg>' : 'ลองล้างตัวกรอง หรือเลือกเงื่อนไขอื่นดูนะ'}</p>
        <div class="empty-actions">
          <button type="button" class="empty-clear-btn primary" onclick="bnavClearAll()">${noFav ? 'กลับไปดูสินค้า' : 'ล้างตัวกรองทั้งหมด'}</button>
          ${noFav ? '' : '<button type="button" class="empty-clear-btn" onclick="openFilterSheet()">ปรับตัวกรอง</button>'}
        </div>
      </div>`;
  } else {
    // แถบ "พบสินค้า N รายการ" ไว้เหนือกริดสินค้า (จอคอมแสดงตลอด / มือถือแสดงเฉพาะตอนมีปุ่มโหลดแคตตาล็อก)
    // ปุ่ม "โหลดแคตตาล็อก" ขึ้นเฉพาะตอนมีตัวกรอง/คำค้นหาทำงานอยู่ และมีสินค้าให้ทำรูปอย่างน้อย 1 ชิ้น (ทั้งคอมและมือถือ)
    const showDl = !PRICES_HIDDEN && !previewApplied && (filtersAreActive(sidebarState()) || !!searchQuery) && catalogExportItems.length > 0;
    const dlBtnHtml = showDl
      ? `<button type="button" class="catalog-dl-btn" id="catalogDlBtn" onclick="downloadCatalogImages()"${catalogExporting ? ' disabled' : ''}>${catalogBtnLabel()}</button>`
      : '';
    // มือถือ: แถบนี้ขึ้นเฉพาะตอนมีปุ่มโหลด (class has-dl) ส่วนจอคอมขึ้นตลอดเหมือนเดิม
    const resultsBarHtml = `<div class="catalog-results-bar${showDl ? ' has-dl' : ''}"><span>พบสินค้า ${totalMatches} รายการ</span>${dlBtnHtml}</div>`;
    main.innerHTML = catSwitchTilesHtml() + resultsBarHtml + html;
  }
  setupScrollSpy();
  if(typeof updateBottomNav === 'function') updateBottomNav(); // ชิปตัวกรอง/สถานะแถบล่างให้ตรงกับผลที่เพิ่งวาด (คำค้นเปลี่ยนก็ผ่านตรงนี้)
  sfbCatalogEnter(main);
}

/* =========================================================
   โหลดแคตตาล็อกเป็นรูป (เฉพาะสินค้าที่ผ่านตัวกรอง)
   รูป JPG 1800x3200 (9:16) หน้าละ 12 ชิ้น จัด 3 คอลัมน์ x 4 แถว
   วาดด้วย canvas ในเบราว์เซอร์ แล้วโหลดทีละรูปต่อเนื่องกัน
   ========================================================= */
const CATALOG_IMG_W = 1080, CATALOG_IMG_H = 1920; // พิกัดที่ใช้จัดเลย์เอาต์ (9:16)
const CATALOG_OUT_W = 1800, CATALOG_OUT_H = 3200;  // ขนาดไฟล์จริงที่ได้ (9:16 — ขยายจากพิกัดเลย์เอาต์ด้วยตัวคูณเดียวกันทั้งแกน X และ Y จึงไม่บิดภาพ)
const CATALOG_PHOTO_RATIO = 1; // สูง/กว้างของช่องรูป (1 = สี่เหลี่ยมจัตุรัส 1:1)
const CATALOG_COLS = 3, CATALOG_ROWS = 4, CATALOG_PER_PAGE = CATALOG_COLS * CATALOG_ROWS;

// ดึง src ของรูปออกจาก HTML ของ thumbnail (ใช้ DOMParser = เอกสารเปล่า ไม่โหลดรูปจริง และไม่รัน onerror)
function imgSrcFromThumbHtml(html){
  try{
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    const img = doc.querySelector('img');
    return img ? img.getAttribute('src') : null;
  }catch(e){ return null; }
}

// ข้อความสรุปตัวกรองที่ใช้อยู่ แสดงใต้ชื่อร้านบนหัวรูป
function catalogFilterSummary(){
  const parts = [];
  if(activeCats.size) parts.push([...activeCats].join(' + '));
  if(activeOccasions.size) parts.push([...activeOccasions].join(' + '));
  if(activeTones.size) parts.push('โทน' + [...activeTones].join(' + '));
  if(activeFlowerTypes.size) parts.push([...activeFlowerTypes].join(' + '));
  if(activeSizes.size) parts.push('ขนาด ' + [...activeSizes].join(' + '));
  if(customPriceMin !== PRICE_SLIDER_MIN || customPriceMax !== PRICE_SLIDER_MAX){
    const lo = customPriceMin, hi = customPriceMax;
    if(lo > PRICE_SLIDER_MIN && hi < PRICE_SLIDER_MAX) parts.push(`${fmt(lo)} - ${fmt(hi)}`);
    else if(lo > PRICE_SLIDER_MIN) parts.push(`ตั้งแต่ ${fmt(lo)}`);
    else parts.push(`ไม่เกิน ${fmt(hi)}`);
  }
  if(showReadyOnly) parts.push('พร้อมส่ง');
  if(showFavoritesOnly) parts.push('รายการโปรด');
  if(searchQuery) parts.push(`ค้นหา "${searchQuery}"`);
  return parts.length ? parts.join(' · ') : 'สินค้าทั้งหมด';
}

function catalogLoadImage(src, timeoutMs){
  return new Promise(resolve => {
    if(!src) return resolve(null);
    const img = new Image();
    let done = false;
    const finish = v => { if(!done){ done = true; resolve(v); } };
    img.crossOrigin = 'anonymous'; // รูปจากโดเมนอื่นที่ไม่เปิด CORS จะโหลดไม่ขึ้น → ใช้ช่องสำรองแทน (ไม่ให้ไฟล์ทั้งรูปพัง)
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    setTimeout(() => finish(null), timeoutMs || 10000); // มือถือส่งเวลารอยาวกว่า (เน็ตมือถือช้า รูปจะได้ไม่หายจากแคตตาล็อก)
    img.src = src;
  });
}

function catalogRoundRect(ctx, x, y, w, h, r){
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
// ตัดข้อความให้พอดีความกว้าง (ตัดตามตัวอักษร เพราะภาษาไทยไม่มีเว้นวรรคระหว่างคำ) สูงสุด maxLines บรรทัด
function catalogWrapText(ctx, text, maxW, maxLines){
  const chars = Array.from(String(text));
  const lines = [];
  let cur = '', used = 0;
  for(let i = 0; i < chars.length; i++){
    const test = cur + chars[i];
    if(ctx.measureText(test).width > maxW && cur){
      lines.push(cur); used += Array.from(cur).length; cur = chars[i];
      if(lines.length === maxLines){ cur = ''; break; }
    } else cur = test;
  }
  if(cur && lines.length < maxLines){ lines.push(cur); used += Array.from(cur).length; }
  if(used < chars.length && lines.length){
    let last = lines[lines.length - 1];
    while(last.length > 1 && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1);
    lines[lines.length - 1] = last + '…';
  }
  return lines;
}
function catalogFitOneLine(ctx, text, maxW){
  let t = String(text);
  if(ctx.measureText(t).width <= maxW) return t;
  while(t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

function drawCatalogPage(items, pageNo, pageCount, imgs, logo, summary){
  const W = CATALOG_IMG_W, H = CATALOG_IMG_H;
  const cv = document.createElement('canvas');
  cv.width = CATALOG_OUT_W; cv.height = CATALOG_OUT_H;
  const ctx = cv.getContext('2d');
  const K = CATALOG_OUT_W / W; // ตัวคูณขยาย: โค้ดวาดด้านล่างใช้พิกัด 1080x1920
  ctx.scale(K, K); // ตัวคูณเดียวกันทั้งสองแกน (1800/1080 = 3200/1920) รูปสินค้าไม่ถูกยืดหรือบีบ
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const PINK = '#E2417C', PINK_DARK = '#ed1065', PLUM = '#34262E', CREAM = '#FFFDFC';
  ctx.textBaseline = 'alphabetic';

  // พื้นหลัง
  ctx.fillStyle = CREAM; ctx.fillRect(0, 0, W, H);

  // หัวรูป
  const HEAD_H = 110;
  ctx.fillStyle = PINK; ctx.fillRect(0, 0, W, HEAD_H);
  let textX = 44;
  if(logo){
    const d = 72, lx = 44, ly = (HEAD_H - d) / 2;
    ctx.save();
    ctx.beginPath(); ctx.arc(lx + d/2, ly + d/2, d/2, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
    ctx.fillStyle = '#fff'; ctx.fillRect(lx, ly, d, d);
    const r = Math.min(d / logo.width, d / logo.height);
    const lw = logo.width * r, lh = logo.height * r;
    ctx.drawImage(logo, lx + (d - lw)/2, ly + (d - lh)/2, lw, lh);
    ctx.restore();
    textX = lx + d + 20;
  }
  ctx.fillStyle = '#fff';
  ctx.font = '400 42px Kanit, sans-serif';
  ctx.fillText(SITE_SHOP_NAME, textX, 52);
  ctx.font = '400 23px Kanit, sans-serif';
  ctx.fillText(catalogFitOneLine(ctx, summary, W - textX - 44), textX, 88);

  // กริดสินค้า
  const FOOT_H = 58, PAD = 44, GAP = 14, GAP_Y = 10; // GAP = ช่องไฟแนวนอนระหว่างคอลัมน์, GAP_Y = ช่องไฟแนวตั้งระหว่างแถว
  const gridX = PAD, gridY = HEAD_H + 12;
  const gridW = W - PAD * 2;
  // แถบข้อความหมายเหตุ (อยู่นอกการ์ดสินค้า วางใต้ตาราง เหนือแถบท้ายรูป)
  const NOTE_H = 104, NOTE_GAP_TOP = 10, NOTE_GAP_BOTTOM = 10;
  const noteY = H - FOOT_H - NOTE_GAP_BOTTOM - NOTE_H;
  const gridH = noteY - NOTE_GAP_TOP - gridY;
  const cellW = (gridW - GAP * (CATALOG_COLS - 1)) / CATALOG_COLS;
  const cellH = (gridH - GAP_Y * (CATALOG_ROWS - 1)) / CATALOG_ROWS; // ความสูงการ์ด = ช่องรูปจัตุรัส + แถบชื่อ/ราคาที่กระชับขึ้น
  const photo = cellW;                         // ความกว้างช่องรูป
  const photoH = Math.round(cellW * CATALOG_PHOTO_RATIO); // ความสูงช่องรูป

  items.forEach((it, i) => {
    const col = i % CATALOG_COLS, row = Math.floor(i / CATALOG_COLS);
    const x = gridX + col * (cellW + GAP), y = gridY + row * (cellH + GAP_Y);

    // การ์ด
    ctx.save();
    ctx.shadowColor = 'rgba(52,38,46,0.10)'; ctx.shadowBlur = 10 * K; ctx.shadowOffsetY = 2 * K;
    ctx.fillStyle = '#fff';
    catalogRoundRect(ctx, x, y, cellW, cellH, 14); ctx.fill();
    ctx.restore();

    // รูป (ครอปให้เต็มช่องจัตุรัส) หรือช่องสำรองถ้ารูปโหลดไม่ขึ้น
    ctx.save();
    catalogRoundRect(ctx, x, y, cellW, cellH, 14); ctx.clip();
    const img = imgs[i];
    if(img){
      const sc = Math.max(photo / img.width, photoH / img.height);
      const sw = photo / sc, sh = photoH / sc;
      ctx.drawImage(img, (img.width - sw)/2, (img.height - sh)/2, sw, sh, x, y, photo, photoH);
    } else {
      ctx.fillStyle = '#FFD9E6'; ctx.fillRect(x, y, photo, photoH);
      ctx.font = '72px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = PINK;
      ctx.fillText('🌸', x + photo/2, y + photoH/2 + 24);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    // ป้าย พร้อมส่ง / ใหม่
    const drawBadge = (label, bx, by, bg, align, fg = '#fff') => {
      ctx.font = '400 17px Kanit, sans-serif';
      const tw = ctx.measureText(label).width, bw = tw + 20, bh = 29;
      const px = align === 'right' ? bx - bw : bx;
      ctx.fillStyle = bg; catalogRoundRect(ctx, px, by, bw, bh, 13); ctx.fill();
      ctx.fillStyle = fg; ctx.fillText(label, px + 10, by + 21);
    };
    if(it.ready) drawBadge('พร้อมส่ง', x + 8, y + 8, '#2F7A58', 'left');
    if(it.isNew) drawBadge('ใหม่', x + cellW - 8, y + 8, '#E8B84A', 'right', PLUM);

    // ชื่อ + ราคา
    const tx = x + 10, tw2 = cellW - 20;
    ctx.fillStyle = PLUM;
    ctx.font = '400 19px Kanit, sans-serif';
    const lines = catalogWrapText(ctx, it.name, tw2, 2);
    lines.forEach((ln, li) => ctx.fillText(ln, tx, y + photoH + 21 + li * 20));
    ctx.fillStyle = PINK_DARK;
    let ps = 24;
    ctx.font = `400 ${ps}px Kanit, sans-serif`;
    while(ctx.measureText(it.price).width > tw2 && ps > 15){ ps -= 1; ctx.font = `400 ${ps}px Kanit, sans-serif`; }
    ctx.fillText(it.price, tx, y + cellH - 9);
  });

  // แถบข้อความหมายเหตุ
  ctx.save();
  ctx.fillStyle = '#FFF3F7';
  catalogRoundRect(ctx, PAD, noteY, W - PAD * 2, NOTE_H, 18); ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(226,65,124,0.28)';
  catalogRoundRect(ctx, PAD, noteY, W - PAD * 2, NOTE_H, 18); ctx.stroke();
  ctx.restore();
  const noteLines = [
    'ราคาไม่รวมค่าจัดส่ง',
    `ลูกค้านครสวรรค์นัดรับฟรี (สั่งซื้อ ${FREE_PICKUP_MIN.toLocaleString('en-US')} บาทขึ้นไป)`,
    'หมายเหตุ: สามารถแจ้งแอดมินเพื่อปรับสี เพิ่มการ์ด หรือปรับรายละเอียดได้ค่ะ'
  ];
  const noteTextX = PAD + 50, noteMaxW = W - PAD * 2 - 50 - 24;
  ctx.fillStyle = PLUM;
  ctx.font = '300 23px Kanit, sans-serif';
  noteLines.forEach((t, i) => {
    const by = noteY + 34 + i * 31;
    ctx.fillStyle = PINK;
    ctx.beginPath(); ctx.arc(PAD + 30, by - 8, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = PLUM;
    ctx.fillText(catalogFitOneLine(ctx, t, noteMaxW), noteTextX, by);
  });

  // ท้ายรูป
  const fy = H - FOOT_H;
  ctx.fillStyle = PINK_DARK; ctx.fillRect(0, fy, W, FOOT_H);
  ctx.fillStyle = '#fff';
  ctx.font = '400 21px Kanit, sans-serif';
  const chat = (typeof PAGE_LINK === 'string' ? PAGE_LINK.replace(/^https?:\/\//, '') : '');
  ctx.fillText('สั่งซื้อทักแชท Facebook: ' + chat, PAD, fy + 37);
  ctx.textAlign = 'right';
  ctx.font = '400 21px Kanit, sans-serif';
  ctx.fillText(`หน้า ${pageNo}/${pageCount}`, W - PAD, fy + 37);
  ctx.textAlign = 'left';
  return cv;
}

function catalogCanvasToBlob(cv){
  return new Promise(resolve => cv.toBlob(b => resolve(b), 'image/jpeg', 0.95));
}
function catalogSaveBlob(blob, filename){
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const catalogSleep = ms => new Promise(r => setTimeout(r, ms));

// ชื่อไฟล์ตามตัวกรองที่ใช้ เช่น "S.Flower Bloom_ช่อดอกไม้_ไม่เกิน 600_01-12.jpg"
// ตัดอักขระที่ตั้งชื่อไฟล์ไม่ได้ออก (/ \ : * ? " < > | และ ฿) แล้วย่อไม่ให้ชื่อส่วนตัวกรองยาวเกิน 80 ตัวอักษร
function catalogFileName(pageNo, pageCount){
  let base = catalogFilterSummary()
    .replace(/\s·\s/g, '_')
    .replace(/[\\/:*?"<>|฿\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if(base.length > 80) base = base.slice(0, 80).trim();
  base = base.replace(/[ ._]+$/, '');
  if(!base) base = 'สินค้าทั้งหมด';
  const digits = String(pageCount).length;
  const n = String(pageNo).padStart(digits, '0');
  return `S.Flower Bloom_${base}_${n}-${pageCount}.jpg`;
}

// ---- มือถือ: หลังสร้างรูปเสร็จ เปิดหน้าต่างแสดงรูปทุกหน้า ให้บันทึกทีละรูป (หรือกดค้างที่รูป / บันทึกทั้งหมดผ่านเมนูแชร์) ----
// เหตุผล: มือถือ (Chrome/Safari) ยอมให้ 1 การแตะ = 1 ไฟล์ ถ้าสั่งดาวน์โหลดหลายไฟล์ติดกันจะได้แค่ไฟล์แรก
// จอคอมไม่เกี่ยว ยังดาวน์โหลดทีละไฟล์ตามเดิมทุกอย่าง
function catalogIsMobile(){
  try{ return matchMedia('(pointer: coarse)').matches && matchMedia('(max-width: 859px)').matches; }
  catch(_){ return false; }
}
function catalogCanShareFiles(files){
  try{ return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files }); }
  catch(_){ return false; }
}
function catalogBtnLabel(){
  return catalogIsMobile() ? 'โหลดแคตตาล็อก' : `โหลดแคตตาล็อก (${catalogExportItems.length} รายการ)`;
}
let catalogSheetUrls = [];
function closeCatalogSheet(){
  const el = document.getElementById('catalogSheet');
  if(el) el.remove();
  catalogSheetUrls.forEach(u => URL.revokeObjectURL(u));
  catalogSheetUrls = [];
  document.documentElement.classList.remove('catalog-sheet-open');
}
function openCatalogSheet(files){
  closeCatalogSheet();
  const n = files.length;
  catalogSheetUrls = files.map(f => URL.createObjectURL(f));
  const canAll = n > 1 && catalogCanShareFiles(files);
  const wrap = document.createElement('div');
  wrap.id = 'catalogSheet';
  wrap.className = 'catalog-sheet';
  wrap.innerHTML =
    '<div class="catalog-sheet-backdrop" data-close="1"></div>' +
    '<div class="catalog-sheet-panel" role="dialog" aria-label="แคตตาล็อกพร้อมแล้ว">' +
      '<div class="catalog-sheet-head">' +
        '<div><b>แคตตาล็อกพร้อมแล้ว 🌸</b><span>' + n + ' รูป · กด "บันทึกรูปนี้" ทีละรูป หรือกดค้างที่รูปเพื่อบันทึกลงอัลบั้ม</span></div>' +
        '<button type="button" class="catalog-sheet-x" data-close="1" aria-label="ปิด">✕</button>' +
      '</div>' +
      '<div class="catalog-sheet-list">' +
        files.map((f, i) =>
          '<figure class="catalog-sheet-item">' +
            '<figcaption><span>หน้า ' + (i + 1) + '/' + n + '</span>' +
            '<button type="button" class="catalog-sheet-save" data-i="' + i + '"><svg class="ic" aria-hidden="true"><use href="#i-download"/></svg> บันทึกรูปนี้</button></figcaption>' +
            '<img src="' + catalogSheetUrls[i] + '" alt="แคตตาล็อกหน้า ' + (i + 1) + '">' +
          '</figure>').join('') +
      '</div>' +
      (canAll ? '<div class="catalog-sheet-foot"><button type="button" class="catalog-sheet-all"><svg class="ic" aria-hidden="true"><use href="#i-upload"/></svg> บันทึกทั้งหมด (' + n + ' รูป)</button></div>' : '') +
    '</div>';
  wrap.addEventListener('click', async function(e){
    const t = e.target;
    if(t.closest('[data-close]')){ closeCatalogSheet(); return; }
    const saveBtn = t.closest('.catalog-sheet-save');
    if(saveBtn){
      const file = files[+saveBtn.dataset.i];
      // แตะ 1 ครั้ง = 1 ไฟล์ → ทุกเบราว์เซอร์ยอม: ใช้เมนูแชร์ถ้ามี ไม่งั้นดาวน์โหลดตรง
      if(catalogCanShareFiles([file])){
        try{ await navigator.share({ files: [file], title: 'แคตตาล็อก S.Flower Bloom' }); return; }
        catch(err){ if(err && err.name === 'AbortError') return; }
      }
      catalogSaveBlob(file, file.name);
      return;
    }
    if(t.closest('.catalog-sheet-all')){
      try{ await navigator.share({ files, title: 'แคตตาล็อก S.Flower Bloom' }); }
      catch(err){ if(!err || err.name !== 'AbortError') showToast('เครื่องนี้บันทึกพร้อมกันไม่ได้ กด "บันทึกรูปนี้" ทีละรูปนะ'); }
    }
  });
  document.body.appendChild(wrap);
  document.documentElement.classList.add('catalog-sheet-open');
}

async function downloadCatalogImages(){
  if(PRICES_HIDDEN || catalogExporting) return;
  const items = catalogExportItems.slice(); // ถ่ายสำเนา ณ ตอนกดปุ่ม กันตัวกรองเปลี่ยนระหว่างวาด
  if(!items.length) return;
  const mobile = catalogIsMobile();
  catalogExporting = true;
  const setLabel = t => { const b = document.getElementById('catalogDlBtn'); if(b){ b.disabled = true; b.textContent = t; } };
  try{
    setLabel('กำลังเตรียมรูป...');
    // รอให้ฟอนต์ Kanit พร้อมก่อนวาด ไม่งั้น canvas จะใช้ฟอนต์สำรอง
    try{
      await Promise.all(['300','400'].map(w => document.fonts.load(`${w} 24px Kanit`, 'กขค')));
    }catch(e){}
    const logo = await catalogLoadImage('images/logo.png?v=2');
    const summary = catalogFilterSummary();
    const pageCount = Math.ceil(items.length / CATALOG_PER_PAGE);
    const files = [];
    for(let pg = 0; pg < pageCount; pg++){
      setLabel(`กำลังสร้างรูป ${pg + 1}/${pageCount}...`);
      const slice = items.slice(pg * CATALOG_PER_PAGE, (pg + 1) * CATALOG_PER_PAGE);
      const imgs = await Promise.all(slice.map(it => catalogLoadImage(it.imgSrc, mobile ? 30000 : undefined)));
      const cv = drawCatalogPage(slice, pg + 1, pageCount, imgs, logo, summary);
      const blob = await catalogCanvasToBlob(cv);
      if(mobile){
        // iPhone/Safari ไม่คืนหน่วยความจำของ canvas ใหญ่ๆ เอง ถ้าสร้างต่อกันหลายหน้า หน้าหลังๆ จะว่าง/พัง → ย่อ canvas ทิ้งทันทีแล้วรอให้เครื่องเก็บกวาด
        cv.width = 0; cv.height = 0;
        await catalogSleep(120);
      }
      if(!blob) throw new Error('toBlob failed');
      const name = catalogFileName(pg + 1, pageCount);
      if(mobile){
        files.push(new File([blob], name, { type: 'image/jpeg' }));
      }else{
        catalogSaveBlob(blob, name);
        if(pg < pageCount - 1) await catalogSleep(600); // เว้นช่วงให้เบราว์เซอร์รับไฟล์ต่อเนื่องได้
      }
    }
    if(mobile) openCatalogSheet(files);
    else showToast(`โหลดแคตตาล็อกแล้ว ${pageCount} รูป 🌸`);
  }catch(e){
    console.error('catalog export failed', e);
    showToast('สร้างรูปแคตตาล็อกไม่สำเร็จ ลองใหม่อีกครั้งนะ');
  }finally{
    catalogExporting = false;
    const b = document.getElementById('catalogDlBtn');
    if(b){ b.disabled = false; b.textContent = catalogBtnLabel(); }
  }
}

function changeQty(key, delta){
  if(!cart[key]) return;
  // อนิเมชั่นมือถือ: ลดจนเหลือ 0 = ลบสินค้า ให้แถวหุบหายก่อนค่อยลบจริง (ถ้าไม่เข้าเงื่อนไข ฟังก์ชันคืน false แล้วทำงานตามเดิม)
  if(cart[key].qty + delta <= 0 && sfbCartItemLeave(key, function(){ changeQty(key, delta); })) return;
  cart[key].qty += delta;
  if(cart[key].qty <= 0) delete cart[key];
  updateCartUI();
}
function removeItem(key){
  if(sfbCartItemLeave(key, function(){ removeItem(key); })) return;
  delete cart[key]; updateCartUI();
}

function cartCount(){ return Object.values(cart).reduce((a,e)=>a+e.qty,0); }
function cartTotal(){
  return Object.values(cart).reduce((sum,e)=> sum + e.unitPrice*e.qty, 0);
}

function updateCartUI(){
  saveCart();
  document.getElementById('cartBadge').textContent = cartCount();
  document.getElementById('cartBadge').classList.toggle('zero', cartCount() === 0); // มือถือซ่อนเลข 0 (CSS)
  const pdCount = document.getElementById('pdCartCount'); // ตัวเลขบนปุ่มตะกร้าในแถบบนของหน้าสินค้า (จอคอม)
  if(pdCount){ const n = cartCount(); pdCount.textContent = n; pdCount.classList.toggle('is-zero', !n); }
  const wrap = document.getElementById('drawerItems');
  const entries = Object.entries(cart);
  if(!entries.length){
    wrap.innerHTML = `<div class="empty-cart">
      <svg viewBox="0 0 64 64" fill="none"><path d="M18 26 H46 L41 54 H23 Z" stroke="#857079" stroke-width="3"/></svg>
      <div>ยังไม่มีสินค้าในตะกร้า</div>
    </div>`;
  } else {
    wrap.innerHTML = Object.entries(cart).map(([key,entry]) => {
      const { id } = parseCartKey(key);
      const p = PRODUCTS.find(x=>x.id===id);
      if(!p) return '';
      const { qty, unitPrice, label } = entry;
      return `
        <div class="cart-item" data-key="${String(key).replace(/"/g, '&quot;')}">
          <div class="mini-thumb">${renderThumb(p, (p.colors || p.sizes || hasNewOptions(p)) ? label : undefined)}</div>
          <div class="info">
            <h5>${p.name}${label ? ` <span class="variant">(${label})</span>` : ''}</h5>
            <div class="unit">${fmt(unitPrice)} / ชิ้น</div>
          </div>
          <div class="qty-ctrl">
            <button onclick="changeQty('${key}',-1)">−</button>
            <span>${qty}</span>
            <button onclick="changeQty('${key}',1)">+</button>
          </div>
          <button class="remove-btn" onclick="removeItem('${key}')">ลบ</button>
        </div>
      `;
    }).join('');
  }
  document.getElementById('totalAmt').textContent = fmt(cartTotal());
  document.getElementById('checkoutBtn').disabled = entries.length === 0;

  const fab = document.getElementById('fabCart');
  const count = cartCount();
  const nb = document.getElementById('bnavCartBadge');
  if(nb){ nb.textContent = count > 99 ? '99+' : count; nb.hidden = count === 0; }
  // อนิเมชั่นมือถือ: ตัวเลขตะกร้าเด้งเมื่อ "เพิ่ม" สินค้า (ไม่เล่นตอนโหลดหน้า / ตอนลดจำนวน / ตอนเปิดตะกร้าอยู่)
  if(typeof __sfbLastCartCount === 'number' && count > __sfbLastCartCount) sfbCartBump();
  __sfbLastCartCount = count;
  if(count > 0){
    fab.style.display = 'flex';
    document.getElementById('fabCount').textContent = count;
    document.getElementById('fabTotal').textContent = fmt(cartTotal());
  } else {
    fab.style.display = 'none';
  }
}

function openCart(){
  if(ordersBlocked()) return;
  document.getElementById('drawer').classList.add('open');
  document.getElementById('overlay').classList.add('show');
  sfbCartItemsEnter();
}
function closeCart(){
  document.getElementById('drawer').classList.remove('open');
  document.getElementById('overlay').classList.remove('show');
}

/* ---------- อนิเมชั่นมือถือ (เฟส 1) ----------
   ตัวอนิเมชั่นอยู่ท้ายไฟล์ style.css (ทำงานเฉพาะจอ < 860px) ฝั่งนี้มีแค่ตัวช่วยสั่งเล่นกับตัวเช็กเครื่อง
   ปิดทั้งหมด: ตั้ง SFB_MOBILE_ANIMATION เป็น false (หรือใส่ class "no-anim" ที่แท็ก <html>) */
const SFB_MOBILE_ANIMATION = true;
// ใช้ var (ไม่ใช่ let) โดยตั้งใจ: updateCartUI() ถูกเรียกตั้งแต่ตอนโหลดสคริปต์ ก่อนจะวิ่งมาถึงบรรทัดนี้
// ถ้าเป็น let จะเกิด error แบบ TDZ (เหมือนบั๊กตะกร้าที่เคยเจอ) และห้ามใส่ค่าเริ่มต้นที่นี่ ไม่งั้นจะรีเซ็ตค่า
var __sfbLastCartCount;
(function sfbAnimInit(){
  const root = document.documentElement;
  if(!SFB_MOBILE_ANIMATION){ root.classList.add('no-anim'); return; }
  const conn = navigator.connection || {};
  const lowEnd = (navigator.deviceMemory && navigator.deviceMemory <= 2)
    || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2)
    || conn.saveData === true;
  if(lowEnd) root.classList.add('anim-lite'); // ตัดตัวเด้งออก เหลืออนิเมชั่นแบบเบา
  document.addEventListener('touchstart', function(){}, { passive:true }); // ให้ iOS Safari ยอมใช้ :active (แตะแล้วยุบ)
})();
function sfbAnimOk(){
  if(document.documentElement.classList.contains('no-anim')) return false;
  return window.matchMedia('(max-width:859px)').matches
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
// เล่นอนิเมชั่น 1 ครั้งโดยใส่ class ชั่วคราว (รีสตาร์ทได้ถ้ากดซ้ำเร็วๆ) แล้วถอดออกเอง
function sfbAnimPlay(el, cls){
  if(!el || !sfbAnimOk()) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  clearTimeout(el._sfbAnimT);
  el._sfbAnimT = setTimeout(function(){ el.classList.remove(cls); }, 700);
}
// หัวใจเด้งเฉพาะตอน "บันทึก" (ถ้ากดเอาออกจะไม่เด้ง) — หัวใจบนการ์ดถูกสร้างใหม่ทุกครั้งที่กด จึงหาตัวที่เพิ่งกดจาก onclick
function sfbHeartPop(id, colorIndex, optionIndex, sizeIndex){
  const sig = "toggleFavorite('" + id + "', " + (colorIndex ?? 'null') + ", " + (optionIndex ?? 'null') + ", " + (sizeIndex ?? 'null') + ")";
  document.querySelectorAll('.fav-heart.active').forEach(function(b){
    if((b.getAttribute('onclick') || '').indexOf(sig) !== -1) sfbAnimPlay(b, 'fav-pop');
  });
  if(typeof modalProductId !== 'undefined' && modalProductId === id){
    document.querySelectorAll('#modalFavHeart.active, #modalFavHeartImg.active').forEach(function(b){ sfbAnimPlay(b, 'fav-pop'); });
  }
}
// รอ ~0.28 วิ ให้หน้าสินค้าเลื่อนปิดก่อน ไม่งั้นแถบล่างยังถูกบังอยู่ มองไม่เห็นตัวเด้ง
function sfbCartBump(){
  const wait = __sfbBumpDelay || 280;
  __sfbBumpDelay = 0;
  setTimeout(function(){
    const drawer = document.getElementById('drawer');
    if(drawer && drawer.classList.contains('open')) return;
    sfbAnimPlay(document.getElementById('cartBadge'), 'badge-bump');
    sfbAnimPlay(document.querySelector('.cart-btn-top'), 'bnav-bounce');
  }, wait);
}

/* ---------- อนิเมชั่นมือถือ (เฟส 2): รูปจางเข้า + การ์ดเลื่อนขึ้น ----------
   เล่นเฉพาะ "ตอนเปิดหน้า" และ "ตอนเปลี่ยนหมวด" — ไม่เล่นซ้ำเวลากรองราคา/พิมพ์ค้นหา/กดหัวใจ (ไม่งั้นการ์ดกระพริบรำคาญ)
   ถ้ามีอะไรผิดพลาด การ์ด/รูปจะแสดงตามปกติ เพราะ "ซ่อน" จะเกิดขึ้นเมื่อ JS ใส่ class เท่านั้น */
var __sfbLastCatSig;      // var ด้วยเหตุผลเดียวกับ __sfbLastCartCount (กัน TDZ)
var __sfbLastRevealAt = 0;
var __sfbRevealIO = null;
function sfbCatalogEnter(main){
  if(__sfbRevealIO){ __sfbRevealIO.disconnect(); __sfbRevealIO = null; }
  const sig = Array.from(activeCats).sort().join('|');
  const catChanged = sig !== __sfbLastCatSig;
  __sfbLastCatSig = sig;
  // renderCatalog อาจถูกเรียกซ้ำสองรอบติดกันตอนเปิดหน้า — รอบที่สองให้เล่นต่อ ไม่ใช่โชว์การ์ดทันทีจนอนิเมชั่นหาย
  const justRevealed = Date.now() - __sfbLastRevealAt < 700;
  if(!catChanged && !justRevealed) return;
  if(!sfbAnimOk()) return;
  if(catChanged) __sfbLastRevealAt = Date.now();

  // 1) รูปที่ยังโหลดไม่เสร็จ: ซ่อนไว้ก่อนแล้วจางเข้าตอน load (รูปที่มีในแคชแล้วไม่แตะ)
  const pending = [];
  main.querySelectorAll('.card .thumb img').forEach(function(img){
    if(img.complete && img.naturalWidth > 0) return;
    img.classList.add('img-pending');
    const done = function(){ img.classList.remove('img-pending'); };
    img.addEventListener('load', done, { once:true });
    img.addEventListener('error', done, { once:true });
    pending.push(img);
  });
  // กันเหตุไม่คาดคิด: 8 วิแล้วรูปที่โหลดเสร็จแล้วแต่ยังค้างซ่อนอยู่ให้โชว์ (รูปที่ยังไม่ถึงตาโหลดเพราะ lazy ยังรอตามปกติ)
  if(pending.length) setTimeout(function(){
    pending.forEach(function(i){ if(i.complete) i.classList.remove('img-pending'); });
  }, 8000);

  // 2) การ์ด: ที่อยู่ในจอตอนนี้เลื่อนขึ้นไล่ทีละใบ (สูงสุด 8 ใบแรก) ที่อยู่ล่างลงไปรอเลื่อนมาเจอค่อยเลื่อนขึ้น
  if(!sfbRevealOk()) return;
  const vh = window.innerHeight;
  let n = 0;
  const below = [];
  main.querySelectorAll('.card').forEach(function(card){
    if(card.getBoundingClientRect().top < vh){
      card.style.setProperty('--sfb-d', (Math.min(n++, 8) * 45) + 'ms');
      sfbRevealRun(card);
    } else {
      card.classList.add('reveal-pending');
      below.push(card);
    }
  });
  if(!below.length) return;
  __sfbRevealIO = new IntersectionObserver(function(entries){
    entries.forEach(function(en){
      if(!en.isIntersecting) return;
      __sfbRevealIO.unobserve(en.target);
      en.target.classList.remove('reveal-pending');
      sfbRevealRun(en.target);
    });
  }, { rootMargin:'0px 0px -6% 0px' });
  below.forEach(function(c){ __sfbRevealIO.observe(c); });
}
function sfbRevealRun(card){
  card.classList.add('reveal-in');
  setTimeout(function(){ card.classList.remove('reveal-in'); card.style.removeProperty('--sfb-d'); }, 1000);
}
// เครื่องสเปกต่ำ (anim-lite) ข้ามการเลื่อนขึ้นของการ์ด เหลือแค่โครงการ์ดกับรูปจางเข้า
function sfbRevealOk(){
  return 'IntersectionObserver' in window && !document.documentElement.classList.contains('anim-lite');
}

/* ---------- อนิเมชั่นมือถือ (เฟส 3): รูปบินไปตะกร้า + แถวในตะกร้า ----------
   ทั้งหมดเล่นเฉพาะจอ < 860px และข้ามเองเมื่อเปิดโหมดลดการเคลื่อนไหว / no-anim (sfbAnimOk) */
var __sfbBumpDelay;   // var (กัน TDZ เหมือนตัวแปรอื่นในชุดนี้) — ตั้งค่าตอนรูปบิน ให้ตัวเลขตะกร้าเด้งตอนรูปบินถึง
// ก๊อปรูปสินค้าบนหน้าสินค้าเป็นวงกลมเล็กๆ แล้วบินโค้งไปที่ไอคอนตะกร้าที่แถบล่าง (ใช้ transform/opacity ผ่าน Web Animations API)
function sfbFlyToCart(){
  if(!sfbAnimOk() || document.documentElement.classList.contains('anim-lite')) return false;
  const src = document.querySelector('#modalImg img');
  const navBtn = document.querySelector('.cart-btn-top');
  const target = navBtn;
  if(!src || !target || typeof src.animate !== 'function') return false;
  if(getComputedStyle(navBtn).display === 'none') return false;
  const s = src.getBoundingClientRect(), t = target.getBoundingClientRect();
  if(t.bottom <= 0) return false; // แถบบนซ่อนอยู่ (เลื่อนลง) ไม่มีเป้าหมายให้บิน
  if(!s.width || !s.height || !t.width) return false;
  const size = 120;
  const sx = s.left + s.width / 2 - size / 2, sy = s.top + s.height / 2 - size / 2;
  const dx = (t.left + t.width / 2 - size / 2) - sx, dy = (t.top + t.height / 2 - size / 2) - sy;
  const endScale = Math.max(t.width, 20) / size;
  const fly = document.createElement('img');
  fly.src = src.currentSrc || src.src;
  fly.alt = '';
  fly.setAttribute('aria-hidden', 'true');
  fly.style.cssText = 'position:fixed;left:' + sx + 'px;top:' + sy + 'px;width:' + size + 'px;height:' + size + 'px;'
    + 'object-fit:cover;border-radius:50%;pointer-events:none;z-index:2000;'
    + 'box-shadow:0 8px 22px rgba(0,0,0,.25);will-change:transform,opacity;';
  document.body.appendChild(fly);
  const gone = function(){ if(fly.parentNode) fly.parentNode.removeChild(fly); };
  const anim = fly.animate([
    { transform:'translate(0px,0px) scale(1)', opacity:1, easing:'cubic-bezier(.2,.7,.4,1)' },
    { transform:'translate(' + (dx * 0.4) + 'px,' + (dy * 0.12 - 60) + 'px) scale(.72)', opacity:1, offset:.38, easing:'cubic-bezier(.5,0,.8,.5)' },
    { transform:'translate(' + dx + 'px,' + dy + 'px) scale(' + endScale + ')', opacity:.85 }
  ], { duration:620, fill:'forwards' });
  anim.onfinish = gone;
  anim.oncancel = gone;
  setTimeout(gone, 1500); // กันค้างบนจอ
  __sfbBumpDelay = 560;   // ให้ตัวเลขตะกร้าเด้งตอนรูปบินถึงพอดี
  return true;
}
// เปิดตะกร้า: แถวสินค้าเลื่อนเข้าไล่ทีละแถว
function sfbCartItemsEnter(){
  if(!sfbAnimOk()) return;
  document.querySelectorAll('#drawerItems .cart-item').forEach(function(el, i){
    if(i > 7) return;
    el.style.setProperty('--sfb-d', (140 + i * 45) + 'ms');
    el.classList.add('cart-item-in');
    setTimeout(function(){ el.classList.remove('cart-item-in'); el.style.removeProperty('--sfb-d'); }, 1000);
  });
}
// ลบสินค้าในตะกร้า: แถวเลื่อนออก+หุบความสูง แล้วค่อยเรียก done() เพื่อลบจริง
// คืน true = เริ่มเล่นอนิเมชั่นแล้ว (ผู้เรียกต้อง return รอ) / false = ไม่เล่น ให้ลบทันทีตามเดิม
function sfbCartItemLeave(key, done){
  if(!sfbAnimOk()) return false;
  const drawer = document.getElementById('drawer');
  if(!drawer || !drawer.classList.contains('open')) return false;
  const el = Array.prototype.find.call(drawer.querySelectorAll('.cart-item'), function(e){ return e.dataset.key === String(key); });
  if(!el || el.classList.contains('cart-item-out')) return false;
  el.style.height = el.offsetHeight + 'px';
  void el.offsetHeight;
  el.classList.add('cart-item-out');
  setTimeout(done, 300);
  return true;
}

/* ---------- อนิเมชั่นมือถือ (เฟส 4): แถบบนซ่อน/โผล่ตามการเลื่อน + รูปแกลเลอรีเลื่อนตามทิศปัด ---------- */
var __sfbGalleryDir;       // ทิศรูปแกลเลอรีที่เพิ่งเปลี่ยน: 1 = ถัดไป, -1 = ก่อนหน้า (ล้างทุกครั้งหลัง renderModal)
var __sfbHeaderLockUntil;  // เวลา (ms) ที่ห้ามแถบบนซ่อนจนถึง — ใช้ตอนโค้ดสั่งเลื่อนหน้าเอง
function sfbGallerySlide(img){
  const dir = __sfbGalleryDir;
  if(!dir || !sfbAnimOk()) return;
  img.classList.add(dir > 0 ? 'pd-slide-next' : 'pd-slide-prev'); // รูปเลื่อนเข้าจากฝั่งที่ปัด
}
function sfbHeaderLock(ms){
  __sfbHeaderLockUntil = Date.now() + ms;
  const bar = document.getElementById('searchCartBar');
  if(bar) bar.classList.remove('bar-hidden');
}
// เลื่อนลง = แถบค้นหาซ่อนขึ้นไป (ได้พื้นที่ดูสินค้าเพิ่ม) / เลื่อนขึ้นนิดเดียว = กลับมา
// ไม่ซ่อนเมื่อ: อยู่ใกล้บนสุด, กำลังพิมพ์ค้นหา, โค้ดกำลังเลื่อนหน้าให้, หรือเปิดโหมดลดการเคลื่อนไหว/ปิดอนิเมชั่น
(function sfbHeaderAutoHide(){
  const bar = document.getElementById('searchCartBar');
  if(!bar) return;
  let lastY = window.pageYOffset, acc = 0, ticking = false;
  const setHidden = function(h){ if(bar.classList.contains('bar-hidden') !== h) bar.classList.toggle('bar-hidden', h); };
  function update(){
    ticking = false;
    if(!sfbAnimOk()){ setHidden(false); return; }
    if(document.documentElement.classList.contains('menu-open')){ lastY = window.pageYOffset; acc = 0; setHidden(false); return; } // เปิดเมนู ☰ อยู่: แถบบนต้องค้างไว้ ไม่ซ่อน
    const y = Math.max(0, window.pageYOffset);
    if(y > document.documentElement.scrollHeight - window.innerHeight + 1) return; // ดึงเกินขอบล่าง (iOS เด้งกลับ) ไม่นับ
    const dy = y - lastY;
    lastY = y;
    if(dy === 0) return;
    acc = ((dy > 0) === (acc > 0)) ? acc + dy : dy; // สะสมระยะเลื่อนทิศเดียวกัน กลับทิศแล้วเริ่มนับใหม่
    if(y < 80 || bar.contains(document.activeElement) || Date.now() < (__sfbHeaderLockUntil || 0)){ setHidden(false); return; }
    if(acc > 24) setHidden(true);
    else if(acc < -12) setHidden(false);
  }
  window.addEventListener('scroll', function(){ if(!ticking){ ticking = true; requestAnimationFrame(update); } }, { passive:true });
  bar.addEventListener('focusin', function(){ setHidden(false); }); // เลื่อนแท็บด้วยคีย์บอร์ดมาโดนแถบ ต้องโผล่
  window.addEventListener('resize', function(){ if(!sfbAnimOk()) setHidden(false); });
})();

let toastTimer;
function showToast(msg){
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=> t.classList.remove('show'), 1800);
}

/* ---------- Checkout: collect order lines, then straight to price summary ---------- */
function buildCartOrderLines(){
  const entries = Object.entries(cart);
  if(!entries.length) return null;
  let lines = [];
  let items = [];
  entries.forEach(([key,entry])=>{
    const { id } = parseCartKey(key);
    const p = PRODUCTS.find(x=>x.id===id);
    if(p){
      lines.push(`• ${p.name}${entry.label ? ` (${entry.label})` : ''} x${entry.qty} = ${fmt(entry.unitPrice*entry.qty)}`);
      items.push({ id, name:p.name, label:entry.label||'', qty:entry.qty, unitPrice:entry.unitPrice, lineTotal:entry.unitPrice*entry.qty });
    }
  });
  return { lines, items, subtotal: cartTotal() };
}
function buildModalOrderLines(){
  const p = PRODUCTS.find(x=>x.id===modalProductId);
  if(!p) return null;
  if(warnIfInvalidOptionSelection(p)) return null;
  const { label, unitPrice } = currentModalVariant(p);
  const lineTotal = unitPrice * modalQty;
  const lines = [`• ${p.name}${label ? ` (${label})` : ''} x${modalQty} = ${fmt(lineTotal)}`];
  const items = [{ id:p.id, name:p.name, label:label||'', qty:modalQty, unitPrice, lineTotal }];
  const result = { lines, items, subtotal: lineTotal };
  closeProductModal();
  return result;
}
function startCheckout(builderFn){
  if(ordersBlocked()) return;
  orderBuildBlockedMsgShown = false;
  const result = builderFn();
  if(!result){
    if(!orderBuildBlockedMsgShown) showToast('กรุณาเลือกสินค้าก่อน');
    return;
  }
  finalizeOrder(result);
}
const CARD_PRICE = 0; // การ์ดอวยพรฟรี
function finalizeOrder(result){
  let lines = ['สินค้า', ...result.lines];
  lines.push('');
  lines.push(`รวมค่าสินค้า: ${fmt(result.subtotal)}`);
  lines.push('(ยังไม่รวมค่าจัดส่ง ถ้ามี — แอดมินจะแจ้งยอดสุทธิให้อีกครั้ง)');
  lines.push('กดสั่งซื้อแล้ว รอแอดมินตอบกลับ เพื่อสรุปยอดสุทธิและรายละเอียดการจัดส่ง');
  closeCart();
  showOrderSummary(lines.join('\n'), result.subtotal, result.items);
}

/* ---------- Order summary: capture FB name, submit to backend, show success ---------- */
let currentOrderMessage = '';
let currentOrderSubtotal = 0;
let currentOrderItems = [];
let customerFbName = '';

/* ---------- FB name: silently reuse a previously saved name (asked at checkout instead) ---------- */
function loadSavedFbName(){
  let saved = '';
  try { saved = localStorage.getItem('sfb_fbName') || ''; } catch(e) { /* localStorage blocked, ignore */ }
  if(saved){ customerFbName = saved; }
}
function renderFbNameDisplay(editing){
  const wrap = document.getElementById('fbNameDisplay');
  if(editing || !customerFbName){
    const current = customerFbName ? escapeHtml(customerFbName) : '';
    wrap.innerHTML = `<input type="text" id="fbNameEditInput" class="form-input" placeholder="ชื่อ Facebook ที่ทักแชทร้าน" value="${current}" style="margin-bottom:14px;">`;
  } else {
    wrap.innerHTML = `<div class="fb-name-chip"><span><svg class="ic" aria-hidden="true"><use href="#i-user"/></svg> สั่งในนาม: <strong>${escapeHtml(customerFbName)}</strong></span><button type="button" class="fb-name-edit" onclick="renderFbNameDisplay(true)">แก้ไข</button></div>`;
  }
}

function minPickupDateStr(){
  // ใช้วันที่ตามเวลาเครื่องลูกค้า (local time) ไม่ใช่ toISOString() ที่คืนค่าเป็นเวลา UTC —
  // ถ้าใช้ UTC ช่วงเที่ยงคืน-ตี 7 เวลาไทย (เวลาไทย = UTC+7) จะได้ "เมื่อวาน" แทนที่จะเป็นวันนี้จริงๆ
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`; // อนุญาตเลือกวันนี้ได้ (ช่อพร้อมส่ง/งานเร่ง) แอดมินจะแจ้งอีกครั้งถ้าทำไม่ทัน
}
const DELIVERY_HINTS = {
  get pickup(){ return `📍 นัดรับได้ตั้งแต่พยุหะ ถึงตัวเมืองนครสวรรค์และใกล้เคียง สั่งครบ ${FREE_PICKUP_MIN.toLocaleString('en-US')} บาทขึ้นไปนัดรับฟรี ต่ำกว่านั้นคิดค่าส่งตามระยะทางจริง มีบริการเก็บเงินปลายทาง (COD) สำหรับช่อพร้อมส่ง`; },
  parcel: '📦 ค่าส่งพัสดุ ฿100 ต่อออเดอร์ (สำหรับต่างจังหวัด/นอกพื้นที่จัดส่ง)',
  unsure: 'แอดมินจะช่วยแนะนำวิธีรับสินค้าและแจ้งค่าจัดส่ง (ถ้ามี) ให้อีกครั้งค่ะ'
};
function calcShippingFee(deliveryMethod, subtotal){
  // คืนค่าตัวเลข = ยอดที่ทราบแน่นอน, null = ยังไม่ทราบ (รอแอดมินแจ้ง)
  if(deliveryMethod === 'parcel') return 100;
  if(deliveryMethod === 'pickup') return subtotal >= FREE_PICKUP_MIN ? 0 : null; // นัดรับ: ครบยอดขั้นต่ำ (ตั้งที่หลังบ้าน) ส่งฟรี ต่ำกว่านั้นคิดตามระยะทางจริง (แอดมินแจ้ง)
  return null; // unsure หรือยังไม่เลือก
}
function onDeliveryMethodChange(){
  const selected = document.querySelector('input[name="deliveryMethod"]:checked');
  const value = selected ? selected.value : '';
  document.getElementById('pickupInfoGroup').style.display = value === 'pickup' ? 'block' : 'none';
  document.getElementById('deliveryAddressGroup').style.display = value === 'parcel' ? 'block' : 'none';

  // COD (เก็บเงินปลายทาง) มีไว้ "เฉพาะช่อพร้อมส่ง" ตามข้อความในตัวเลือก —
  // ต้องเช็คทั้งวิธีรับสินค้า (ต้องนัดรับ) และสถานะสินค้าในออเดอร์ (ต้องพร้อมส่งทุกชิ้น)
  // ไม่ใช่แค่เช็ควิธีรับสินค้าอย่างเดียว ไม่งั้นออเดอร์ที่ต้องสั่งทำ (ไม่พร้อมส่ง) จะเลือก COD ได้ทั้งที่ไม่ควร
  const codOption = document.getElementById('codPaymentOption');
  const codAllowed = value === 'pickup' && !orderNeedsDeposit(currentOrderItems);
  codOption.style.display = codAllowed ? 'flex' : 'none';
  if(!codAllowed){
    const codInput = codOption.querySelector('input');
    if(codInput.checked) codInput.checked = false;
  }

  const hintEl = document.getElementById('deliveryMethodHint');
  hintEl.textContent = DELIVERY_HINTS[value] || '';

  renderOrderTotalSummary();
}
function renderOrderTotalSummary(){
  const subtotal = currentOrderSubtotal || 0;
  const selected = document.querySelector('input[name="deliveryMethod"]:checked');
  const method = selected ? selected.value : '';
  const fee = calcShippingFee(method, subtotal);

  document.getElementById('totalBoxSubtotal').textContent = fmt(subtotal);

  const shippingEl = document.getElementById('totalBoxShipping');
  const grandEl = document.getElementById('totalBoxGrand');
  const approxEl = document.getElementById('totalBoxApproxNote');

  if(fee === null){
    shippingEl.textContent = method === 'parcel' ? fmt(100) : 'รอแจ้งยอด';
    grandEl.textContent = fmt(subtotal) + '+';
    approxEl.textContent = ' (โดยประมาณ)';
  } else if(fee === 0){
    shippingEl.textContent = method === 'pickup' ? 'ไม่มีค่าจัดส่ง' : 'ฟรี 🎉';
    grandEl.textContent = fmt(subtotal);
    approxEl.textContent = '';
  } else {
    shippingEl.textContent = fmt(fee);
    grandEl.textContent = fmt(subtotal + fee);
    approxEl.textContent = '';
  }
}
function resetOrderDetailFields(){
  const dateInput = document.getElementById('pickupDateInput');
  const minDate = minPickupDateStr();
  dateInput.min = minDate;
  dateInput.value = '';
  document.querySelectorAll('input[name="deliveryMethod"]').forEach(r => r.checked = false);
  document.querySelectorAll('input[name="paymentMethod"]').forEach(r => r.checked = false);
  document.getElementById('deliveryAddressInput').value = '';
  document.getElementById('deliveryAddressGroup').style.display = 'none';
  document.getElementById('pickupLocationInput').value = '';
  document.getElementById('pickupPhoneInput').value = '';
  document.getElementById('pickupInfoGroup').style.display = 'none';
  document.getElementById('codPaymentOption').style.display = 'none';
  document.getElementById('deliveryMethodHint').textContent = '';

  const depositOption = document.getElementById('depositPaymentOption');
  if(depositOption){
    const showDeposit = orderNeedsDeposit(currentOrderItems);
    depositOption.style.display = showDeposit ? 'flex' : 'none';
    if(!showDeposit){
      const depositInput = depositOption.querySelector('input');
      if(depositInput.checked) depositInput.checked = false;
    }
  }

  renderOrderTotalSummary();
}
function renderOrderItemsList(items){
  const wrap = document.getElementById('orderItemsList');
  wrap.innerHTML = (items||[]).map(it => `
    <div class="order-item-row">
      <div class="order-item-info">
        <span class="order-item-name">${it.name}</span>
        <span class="order-item-meta">${it.label ? it.label + ' · ' : ''}x${it.qty}</span>
      </div>
      <span class="order-item-price">${fmt(it.lineTotal)}</span>
    </div>
  `).join('');
}
function showOrderSummary(message, subtotal, items){
  currentOrderMessage = message;
  currentOrderSubtotal = subtotal || 0;
  currentOrderItems = items || [];
  renderOrderItemsList(currentOrderItems);
  renderFbNameDisplay(false);
  resetOrderDetailFields();
  document.getElementById('orderNoteInput').value = '';
  const cardEl = document.getElementById('addCardCart');
  if(cardEl) cardEl.checked = false;
  document.getElementById('messengerLink').href = PAGE_LINK;
  document.getElementById('orderReviewView').style.display = 'flex';
  document.getElementById('orderSuccessView').style.display = 'none';
  const btn = document.getElementById('confirmOrderBtn');
  btn.disabled = false;
  btn.textContent = 'ยืนยันสั่งทำสินค้า';
  document.getElementById('orderSummaryModal').classList.add('open');
  document.getElementById('summaryOverlay').classList.add('show');
  closeCart();
}
function closeOrderSummary(){
  document.getElementById('orderSummaryModal').classList.remove('open');
  document.getElementById('summaryOverlay').classList.remove('show');
}
let lastOrderNo = '';
function copyOrderNo(){
  if(!lastOrderNo) return;
  const text = `เลขที่ออเดอร์ของฉันคือ ${lastOrderNo}`;
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(()=>showToast('คัดลอกเลขออเดอร์แล้ว 📋')).catch(()=>fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
}
function fallbackCopy(text){
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try{ document.execCommand('copy'); showToast('คัดลอกเลขออเดอร์แล้ว 📋'); }catch(e){ /* ignore */ }
  document.body.removeChild(ta);
}
function chatWithOrderNo(e){
  if(e) e.preventDefault();
  // ต้องเปิดแท็บใหม่ (window.open) เป็นคำสั่งแรกสุด ให้ใช้ "สิทธิ์จากการคลิก" ของลูกค้าโดยตรง —
  // ถ้าไปเรียก navigator.clipboard.writeText() (ใน copyOrderNo) ก่อน บางเบราว์เซอร์บนคอม
  // (โดยเฉพาะ Safari/Chrome ที่ตั้งค่าเข้มงวด) จะถือว่าสิทธิ์จากการคลิกถูกใช้ไปแล้ว แล้วบล็อก
  // window.open ที่ตามมาแบบเงียบๆ โดยไม่มี error ให้เห็น (นี่คือสาเหตุที่ปุ่มดูเหมือน "ไม่ทำงาน" บนคอม)
  const chatWin = window.open(PAGE_LINK, '_blank', 'noopener');
  copyOrderNo();
  if(!chatWin){
    showToast('เบราว์เซอร์บล็อกการเปิดหน้าต่างใหม่ กรุณาอนุญาต pop-up ให้เว็บนี้ แล้วลองกดใหม่ค่ะ');
  }
}
function generateOrderNumber(){
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth()+1).padStart(2,'0');
  const dd = String(d.getDate()).padStart(2,'0');
  // เลขสุ่ม 4 หลักอย่างเดียวมีโอกาสชนกันได้ (1 ใน 9000) ถ้าวันนั้นออเดอร์เยอะ —
  // ผูกเวลา ชม:นาที:วินาที เข้าไปด้วย ทำให้แทบเป็นไปไม่ได้ที่จะซ้ำกันในวันเดียวกัน
  const hh = String(d.getHours()).padStart(2,'0');
  const mi = String(d.getMinutes()).padStart(2,'0');
  const ss = String(d.getSeconds()).padStart(2,'0');
  const rand = String(Math.floor(10 + Math.random()*90)); // 2 หลักสุ่มเสริม กันชนกันตอนออเดอร์มาพร้อมกันในวินาทีเดียว
  return `SFB${yy}${mm}${dd}-${hh}${mi}${ss}${rand}`;
}
function formatDateThai(dateStr){
  if(!dateStr) return '';
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('th-TH', { day:'numeric', month:'short', year:'numeric' });
}
const DELIVERY_LABELS = { pickup:'นัดรับสินค้า (พยุหะ–ตัวเมืองนครสวรรค์และใกล้เคียง)', parcel:'ส่งพัสดุ (ต่างจังหวัด)', unsure:'ยังไม่แน่ใจ' };
const PAYMENT_LABELS = { full:'โอนเต็มยอด', deposit:'มัดจำ 50% ส่วนที่เหลือชำระวันทำช่อดอกไม้เสร็จ', cod:'เก็บเงินปลายทาง (COD)' };
async function confirmOrderSubmit(){
  if(ordersBlocked()) return; // ปิดสั่งทำ/ซ่อนราคาไปแล้ว (เช่นหน้ารีโหลดตามสถานะใหม่) — ไม่ส่งออเดอร์ต่อ
  const editInput = document.getElementById('fbNameEditInput');
  const fbName = editInput ? editInput.value.trim() : customerFbName;
  if(!fbName){
    showToast('กรุณากรอกชื่อ Facebook ที่ทักแชทร้านก่อนนะคะ');
    if(editInput) editInput.focus();
    return;
  }

  const pickupDateInput = document.getElementById('pickupDateInput');
  const pickupDate = pickupDateInput.value;
  if(!pickupDate){
    showToast('กรุณาเลือกวันที่ต้องการรับสินค้า');
    pickupDateInput.focus();
    return;
  }
  if(pickupDate < pickupDateInput.min){
    showToast('ไม่สามารถเลือกวันที่ผ่านมาแล้วได้ กรุณาเลือกวันที่ใหม่');
    pickupDateInput.focus();
    return;
  }

  const deliveryMethodEl = document.querySelector('input[name="deliveryMethod"]:checked');
  if(!deliveryMethodEl){
    showToast('กรุณาเลือกวิธีรับสินค้า');
    return;
  }
  const deliveryMethod = deliveryMethodEl.value;
  const needsAddress = deliveryMethod === 'parcel';

  const pickupLocation = document.getElementById('pickupLocationInput').value.trim();
  const pickupPhone = document.getElementById('pickupPhoneInput').value.trim();

  const deliveryAddressInput = document.getElementById('deliveryAddressInput');
  const deliveryAddress = deliveryAddressInput.value.trim();
  if(needsAddress && !deliveryAddress){
    showToast('กรุณากรอกที่อยู่จัดส่ง');
    deliveryAddressInput.focus();
    return;
  }

  const paymentMethodEl = document.querySelector('input[name="paymentMethod"]:checked');
  if(!paymentMethodEl){
    showToast('กรุณาเลือกวิธีชำระเงิน');
    return;
  }
  const paymentMethod = paymentMethodEl.value;

  customerFbName = fbName;
  try { localStorage.setItem('sfb_fbName', fbName); } catch(e) { /* localStorage blocked, ignore */ }

  const shippingFee = calcShippingFee(deliveryMethod, currentOrderSubtotal);
  let detailLines = [
    `📅 วันที่ต้องการรับสินค้า: ${formatDateThai(pickupDate)}`,
    `🚚 วิธีรับสินค้า: ${DELIVERY_LABELS[deliveryMethod]}`
  ];
  if(deliveryMethod === 'pickup' && (pickupLocation || pickupPhone)){
    if(pickupLocation) detailLines.push(`📍 สถานที่นัดรับ: ${pickupLocation}`);
    if(pickupPhone) detailLines.push(`📞 เบอร์โทรวันนัดรับ: ${pickupPhone}`);
  }
  if(needsAddress){
    detailLines.push(`📍 ที่อยู่จัดส่ง: ${deliveryAddress}`);
  }
  if(shippingFee !== null){
    detailLines.push(`🚛 ค่าจัดส่ง: ${shippingFee === 0 ? 'ฟรี' : fmt(shippingFee)}`);
    detailLines.push(`💰 ยอดรวมสุทธิ: ${fmt(currentOrderSubtotal + shippingFee)}`);
  } else {
    detailLines.push('🚛 ค่าจัดส่ง: คิดตามจริง (แอดมินจะแจ้งยอดสุทธิให้อีกครั้ง)');
  }
  detailLines.push(`💳 การชำระเงิน: ${PAYMENT_LABELS[paymentMethod]}`);

  const cardEl = document.getElementById('addCardCart');
  const addCard = !!(cardEl && cardEl.checked);
  const note = document.getElementById('orderNoteInput').value.trim();
  let orderTextWithNote = `${currentOrderMessage}\n\n${detailLines.join('\n')}`;
  if(addCard){ orderTextWithNote += `\n\n🎀 การ์ดอวยพร (ฟรี)`; }
  if(note){ orderTextWithNote += `\n\n📝 หมายเหตุจากลูกค้า: ${note}`; }

  const orderNo = generateOrderNumber();
  const btn = document.getElementById('confirmOrderBtn');
  btn.disabled = true;
  btn.textContent = 'กำลังส่งออเดอร์...';
  try{
    await fetch(GAS_URL, {
      method: 'POST',
      mode: 'no-cors', // Apps Script ไม่ตอบ CORS header ให้ตรงๆ จึงต้องยิงแบบ no-cors (อ่าน response ไม่ได้ แต่ฝั่ง Apps Script ได้รับข้อมูลปกติ)
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // ใช้ text/plain เพื่อเลี่ยง CORS preflight
      body: JSON.stringify({
        orderNo,
        fbName,
        orderText: orderTextWithNote,
        subtotal: currentOrderSubtotal,
        shippingFee: shippingFee,
        grandTotal: shippingFee !== null ? currentOrderSubtotal + shippingFee : null,
        items: currentOrderItems,
        pickupDate,
        deliveryMethod,
        pickupLocation: deliveryMethod === 'pickup' ? pickupLocation : '',
        pickupPhone: deliveryMethod === 'pickup' ? pickupPhone : '',
        deliveryAddress: needsAddress ? deliveryAddress : '',
        paymentMethod,
        addCard,
        note,
        timestamp: new Date().toISOString()
      })
    });
    clearCart();
    lastOrderNo = orderNo;
    document.getElementById('orderNoChip').innerHTML =
      `เลขที่ออเดอร์ของคุณ<br><strong>${orderNo} <button type="button" class="order-no-copy-btn" onclick="copyOrderNo()">คัดลอก</button></strong>`;
    document.getElementById('orderReviewView').style.display = 'none';
    document.getElementById('orderSuccessView').style.display = 'flex';
  } catch(err){
    btn.disabled = false;
    btn.textContent = 'ยืนยันสั่งทำสินค้า';
    showToast('ส่งออเดอร์ไม่สำเร็จ กรุณาลองใหม่ หรือทักแชทเพจโดยตรง');
  }
}
function clearCart(){
  cart = {};
  updateCartUI();
}
function startCustomOrder(){
  window.location.href = PAGE_LINK;
}

/* ---------- Product zoom / quick-order modal ---------- */
let modalProductId = null;
let modalQty = 1;
let modalBills = 1;
let modalImgIndex = 0; // which photo in the gallery is currently shown
let lastModalImgSrc = ''; // used to fade the main photo only when it actually changes (desktop CSS)
let modalSelectedAddons = new Set(); // ชื่อตัวเลือกเสริม (addon) ที่ลูกค้าติ๊กไว้ในหน้ารายละเอียดสินค้า — เลือกได้พร้อมกันหลายตัว, รีเซ็ตทุกครั้งที่เปลี่ยนสีหรือเปิดสินค้าใหม่

// Returns the list of photo URLs to show for the product's current selection.
// A "sizes" variant (e.g. ปกติ vs ใส่ซองเงิน, which also changes the price) can carry
// its own "image"/"images" too — checked FIRST, since a size choice like "ใส่ซองเงิน"
// should always show the money-envelope photo regardless of which color is selected.
// Falls back to the selected color's own image, then the product-level images/image.
// Existing products with just one "image" keep working unchanged — the
// gallery/thumbnails simply don't appear when there's only one photo.
// รวมรูปหลัก (image) + รูปเพิ่มเติม (images) เป็นลิสต์เดียว ตัดค่าว่าง/รูปซ้ำ
// (หลังบ้านเก็บ images ของสินค้า/สี = เฉพาะรูปเพิ่มเติม แต่ของไซซ์/ตัวเลือกคู่ผสม = รวมรูปหลักแล้ว → ตัดซ้ำให้เหลือชุดเดียว)
function photosOf(o){
  const out = [];
  [o && o.image].concat((o && Array.isArray(o.images)) ? o.images : []).forEach(function(s){
    s = String(s == null ? '' : s).trim();
    if(s && out.indexOf(s) < 0) out.push(s);
  });
  return out;
}
function initialPhotosOf(p){
  const common = photosOf(p), pool = modalVariantsOf(p);
  // Keep the matching cover when a filter restricts the available variants.
  if(common.length && pool.length===p.variants.length) return common;
  const cover = photosOf(coverVariantOf(p));
  if(cover.length) return cover;
  const next = pool.find(v=>photosOf(v).length);
  return next ? photosOf(next) : common;
}
function productPhotoList(p){
  if(hasNewOptions(p)){
    // Show the product gallery until a customer selects a variant.
    if(currentOptionSelection(p).every(x => x == null)) return initialPhotosOf(p);
    const v = currentVariant(p);
    if(v){
      const l = photosOf(v);
      if(l.length) return l;
    }
  }
  if(p.sizes && p.sizes.length){
    const sv = p.sizes[selectedSizeVariant[p.id] || 0];
    if(sv){
      const l = photosOf(sv);
      if(l.length) return l;
    }
  }
  if(p.colors && p.colors.length){
    const c = p.colors[resolvedColorIndex(p)];
    if(c){
      // ถ้าลูกค้าติ๊กเพิ่มตัวเลือกเสริม (เช่น ผึ้งน้อย) และตัวที่เลือกมีรูปของตัวเองอยู่ ให้ใช้รูปนั้นก่อน
      // (ถ้าเลือกหลายตัว ใช้รูปของตัวแรกที่มีรูปแนบมา)
      if(c.addons && c.addons.length){
        const chosen = c.addons.find(a => modalSelectedAddons.has(a.name) && a.image);
        if(chosen) return [chosen.image];
      }
      const l = photosOf(c);
      if(l.length) return l;
    }
  }
  // สินค้าที่ไม่มีสีเลยแต่มีตัวเลือกเสริมของตัวเอง (เช่น กรอบรูป + กล่องใส่กรอบรูป)
  if(!p.colors && p.addons && p.addons.length){
    const chosen = p.addons.find(a => modalSelectedAddons.has(a.name) && a.image);
    if(chosen) return [chosen.image];
  }
  return photosOf(p);
}
/* รูปรีวิวลูกค้าที่หลังบ้านผูกกับสินค้านี้ (เรียงรูปล่าสุดก่อน) — ต่อท้ายแกลเลอรีเท่านั้น
   ไม่ใช่รูปปก/รูปในตะกร้า/ภาพแคตตาล็อก เพราะฟังก์ชันเหล่านั้นอ่านจาก image/images ของสินค้าโดยตรง */
function reviewKeyOf(src){
  let s = String(src || '');
  try{ s = decodeURIComponent(s); }catch(_){}
  return s;
}
// คีย์ที่มี / = path เต็มที่เพิ่มจากหลังบ้าน · คีย์ไม่มี / = ชื่อไฟล์ใน images/reviews/
function reviewSrcOf(k){
  return k.includes('/') ? k.replace(/[#?%]/g, c => encodeURIComponent(c)) : 'images/reviews/' + k;
}
// ป้ายสินค้าของรูปรีวิว (ลองทั้ง path เต็ม และชื่อไฟล์เฉยๆ ถ้าอยู่ใน images/reviews/)
function reviewTagIdsOf(src){
  const full = reviewKeyOf(src);
  const plain = full.startsWith('images/reviews/') ? full.slice('images/reviews/'.length) : full;
  return [...new Set([...(REVIEW_TAGS[full] || []), ...(REVIEW_TAGS[plain] || [])])];
}
// รูปนี้ถูกลบออกจากเว็บไหม (ลองทั้ง path เต็ม และชื่อไฟล์เฉยๆ ถ้าอยู่ใน images/reviews/)
function isReviewHidden(srcOrKey){
  if(!REVIEW_HIDDEN.size) return false;
  const full = reviewKeyOf(srcOrKey);
  const plain = full.startsWith('images/reviews/') ? full.slice('images/reviews/'.length) : full;
  return REVIEW_HIDDEN.has(full) || REVIEW_HIDDEN.has(plain);
}
function reviewNumOf(key){ if(key.includes('/')) return 1e9; const m = /(\d+)/.exec(key); return m ? +m[1] : 0; }
function reviewPhotosOf(p){
  if(!p) return [];
  return Object.keys(REVIEW_TAGS)
    .filter(k => REVIEW_TAGS[k].includes(p.id) && !isReviewHidden(k))
    .sort((a, b) => reviewNumOf(b) - reviewNumOf(a))
    .map(reviewSrcOf);
}
function currentGalleryImages(p){
  return [...new Set([...productPhotoList(p), ...reviewPhotosOf(p)])];
}
// Small round preview photo inside a choice chip (desktop only — hidden by CSS on mobile).
// Works for anything with .image / .images[0] (colors, sizes, addons); no photo → no thumbnail.
function chipThumb(o){
  const src = o && (o.image || (o.images && o.images[0]));
  return src ? `<img class="chip-thumb" src="${src}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : '';
}
function renderModalMainImage(p){
  const imgs = currentGalleryImages(p);
  const src = imgs[modalImgIndex];
  if(src){
    return `<img src="${src}" alt="${p.name}" decoding="async" onerror="this.parentElement.innerHTML=window.iconFallbackFor('${p.id}')">`;
  }
  return iconFor(p);
}
function renderModalThumbs(p){
  const wrap = document.getElementById('galleryThumbs');
  if(!wrap) return;
  const imgs = currentGalleryImages(p);
  if(imgs.length < 2){
    wrap.innerHTML = '';
    return;
  }
  const rvSet = new Set(reviewPhotosOf(p));
  wrap.innerHTML = imgs.map((src, i) => `
    <button type="button" class="gallery-thumb ${i===modalImgIndex?'active':''}${rvSet.has(src)?' is-review':''}" onclick="setModalImgIndex(${i})" aria-label="${rvSet.has(src)?'ดูรูปรีวิวลูกค้า':'ดูรูปที่ '+(i+1)}">
      <img src="${src}" alt="${p.name} มุมที่ ${i+1}" width="160" height="160" loading="lazy" decoding="async" onerror="this.closest('.gallery-thumb').style.display='none'">
    </button>
  `).join('');
}
function setModalImgIndex(i){
  __sfbGalleryDir = i > modalImgIndex ? 1 : (i < modalImgIndex ? -1 : 0); // ทิศที่รูปจะเลื่อนเข้า (อนิเมชั่นมือถือ)
  modalImgIndex = i;
  renderModal();
}
function toggleModalAddon(name, checked){
  if(checked) modalSelectedAddons.add(name);
  else modalSelectedAddons.delete(name);
  modalImgIndex = 0;
  renderModal();
}
function changeModalImg(delta){
  const p = PRODUCTS.find(x=>x.id===modalProductId);
  if(!p) return;
  const imgs = currentGalleryImages(p);
  if(imgs.length < 2) return;
  __sfbGalleryDir = delta > 0 ? 1 : -1; // ทิศที่รูปจะเลื่อนเข้า (อนิเมชั่นมือถือ)
  modalImgIndex = (modalImgIndex + delta + imgs.length) % imgs.length;
  renderModal();
}
// Swipe left/right on the main photo to move through the gallery on touch devices.
// Attached once to the persistent #modalImg element (its innerHTML is swapped on
// every render, but the element itself — and this listener — stays put).
(function(){
  let startX = 0, startY = 0;
  const el = document.getElementById('modalImg');
  if(!el) return;
  el.addEventListener('touchstart', function(e){
    const t = e.changedTouches[0];
    startX = t.clientX; startY = t.clientY;
  }, {passive:true});
  el.addEventListener('touchend', function(e){
    const t = e.changedTouches[0];
    const dx = t.clientX - startX, dy = t.clientY - startY;
    if(Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5){
      changeModalImg(dx < 0 ? 1 : -1);
    }
  }, {passive:true});
})();

// Desktop product card: click on the dark area outside the card to close it.
// Only counts when the mouse was pressed AND released on the backdrop, so dragging to
// select text inside the card and letting go outside does not close it by accident.
(function(){
  const page = document.getElementById('productModal');
  if(!page) return;
  let downOnBackdrop = false;
  page.addEventListener('mousedown', function(e){
    downOnBackdrop = (e.target === page);
  });
  page.addEventListener('click', function(e){
    if(e.target === page && downOnBackdrop && window.matchMedia('(min-width:860px)').matches){
      closeProductModal();
    }
    downOnBackdrop = false;
  });
})();

// Keyboard for the product card: Esc closes, ←/→ switch photos (when there are several).
// Skips when typing in a field, using modifier keys, or when another popup is on top.
document.addEventListener('keydown', function(e){
  const page = document.getElementById('productModal');
  if(!page || !page.classList.contains('open')) return;
  if(e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
  const onTop = ['reviewLightbox', 'promoOverlay', 'orderSummaryModal']
    .some(id => { const el = document.getElementById(id); return el && el.classList.contains('open'); });
  if(onTop) return;
  if(e.key === 'Escape'){ closeProductModal(); }
  else if(e.key === 'ArrowLeft'){ changeModalImg(-1); }
  else if(e.key === 'ArrowRight'){ changeModalImg(1); }
});

// Full-page product view (not a floating pop-up) — behaves like a real "page" so the
// device/browser back button closes it and returns to the catalog, like a native app.
// colorIndex/optionIndex/sizeIndex (optional): มาจากการ์ดย่อยที่แตกตามสี/ตัวเลือก/ขนาด
// ในโซน "สินค้าแนะนำ" — เปิดหน้าสินค้าพร้อม pre-select ตัวเลือกนั้นทันที ลูกค้าจะไม่เจอ
// ตัวเลือกอื่นก่อนตัวที่กดเข้ามาจากการ์ดนั้น
// จอคอม: กดการ์ด "สินค้าอื่นๆ ที่คุณอาจชอบ" ในหน้าสินค้า = สลับสินค้าในหน้าเดิม (ไม่ซ้อนประวัติ ปุ่มกลับยังกลับไปหน้ารายการตรงเดิม)
// pdFromRelated: ตั้งโดยตัวดักคลิกด้านล่างก่อน onclick ของการ์ดทำงาน — สินค้าแนะนำไม่ผูกกับตัวกรองหน้ารายการ
let pdFromRelated = false;
function pdIsDesktop(){ return !!(window.matchMedia && window.matchMedia('(min-width:860px)').matches); }
function openProductModal(id, colorIndex, optionIndex, sizeIndex){
  const page = document.getElementById('productModal');
  const wasOpen = page.classList.contains('open');
  const fromRelated = pdFromRelated; pdFromRelated = false;
  modalProductId = id;
  modalQty = 1;
  modalImgIndex = 0;
  modalSelectedAddons = new Set();
  const p = PRODUCTS.find(x=>x.id===id);
  modalAllowedVariants = (!fromRelated && colorIndex == null && optionIndex == null && sizeIndex == null && cardNarrowByProduct[id])
    ? new Set(cardNarrowByProduct[id]) : null;
  modalBills = p && p.billSelector ? (p.minBills||1) : 1;
  if(p && p.colors && colorIndex != null){
    selectedColor[id] = colorIndex;
  }
  if(p && hasNewOptions(p) && optionIndex != null){
    const v = p.variants[optionIndex];
    if(v) selectedOptions[id] = v.match.slice();
  }
  if(p && p.sizes && sizeIndex != null){
    selectedSizeVariant[id] = sizeIndex;
  } else if(p && p.sizes && !fromRelated && colorIndex == null && optionIndex == null && cardNarrowSizesByProduct[id] && cardNarrowSizesByProduct[id].length){
    // เปิดจากการ์ดที่ตัวกรองบีบเหลือบางไซซ์ — เริ่มที่ไซซ์ราคาถูกสุดที่ผ่านกรอง ไม่ใช่ไซซ์แรก (ที่อาจเป็นช่อปกติ)
    selectedSizeVariant[id] = cardNarrowSizesByProduct[id].reduce((best, i) => (p.sizes[i].price < p.sizes[best].price ? i : best));
  }
  renderModal();
  renderRelatedProducts();
  page.classList.add('open');
  const scrollArea = document.getElementById('productPageScroll');
  if(scrollArea) scrollArea.scrollTop = 0;
  document.documentElement.classList.add('pd-open'); // ล็อกการเลื่อนของหน้าด้านหลัง (ต้องล็อกที่ <html> เพราะ html มี overflow-x:hidden)
  if(wasOpen){
    // สลับสินค้าในหน้าเดิม: แทนที่ประวัติเดิม (ไม่ push เพิ่ม) แล้วเล่นแอนิเมชันจางเข้า
    history.replaceState({ productPage:true }, '', '#product');
    const lay = document.getElementById('pdLayout');
    if(lay){ lay.classList.remove('pd-swap'); void lay.offsetWidth; lay.classList.add('pd-swap'); }
  } else {
    history.pushState({ productPage:true }, '', '#product');
  }
}

/* ---------- สินค้าอื่นๆ ที่คุณอาจชอบ (ใต้หน้าสินค้า: จอคอม 8 ชิ้น · มือถือ 6 ชิ้น) ----------
   ลำดับความใกล้เคียง: หมวดเดียวกัน+ชนิดดอกไม้เดียวกัน → หมวดเดียวกัน → หมวดอื่น
   แต่ละกลุ่มเรียงตามราคาที่ใกล้สินค้านี้ที่สุด · เรียงแบบคงที่ ไม่สุ่ม */
function relatedProductsFor(p, limit){
  const price = Number(displayPrice(p)) || 0;
  const diff = x => Math.abs((Number(displayPrice(x)) || 0) - price);
  const byNear = arr => arr.slice().sort((a, b) => diff(a) - diff(b));
  const pool = PRODUCTS.filter(x => x.id !== p.id);
  const sameCat = pool.filter(x => x.cat === p.cat);
  const tier1 = p.flowerType ? sameCat.filter(x => x.flowerType === p.flowerType) : [];
  const t1 = new Set(tier1.map(x => x.id));
  const tier2 = sameCat.filter(x => !t1.has(x.id));
  const tier3 = pool.filter(x => x.cat !== p.cat);
  return [...byNear(tier1), ...byNear(tier2), ...byNear(tier3)].slice(0, limit);
}
function renderRelatedProducts(){
  const sec = document.getElementById('pdRelated');
  const grid = document.getElementById('pdRelatedGrid');
  if(!sec || !grid) return;
  const p = PRODUCTS.find(x => x.id === modalProductId);
  const list = p ? relatedProductsFor(p, pdIsDesktop() ? 8 : 6) : [];
  grid.innerHTML = list.map(x => renderProductCard(x)).join('');
  sec.hidden = !list.length;
}
// ดักคลิกก่อนที่ onclick ของการ์ดจะทำงาน (เฟสดักจับ) แล้วคืนค่าทันทีหลังเหตุการณ์จบ — คลิกหัวใจ/รูปจิ๋วที่ไม่เปิดสินค้าจึงไม่ค้างค่า
document.addEventListener('click', function(e){
  if(e.target && e.target.closest && e.target.closest('#pdRelatedGrid')){
    pdFromRelated = true;
    setTimeout(() => { pdFromRelated = false; }, 0);
  }
}, true);
function closeProductModal(fromPopState){
  const page = document.getElementById('productModal');
  if(!page.classList.contains('open')) return;
  page.classList.remove('open');
  document.documentElement.classList.remove('pd-open');
  modalProductId = null;
  modalAllowedVariants = null;
  if(!fromPopState && history.state && history.state.productPage){
    history.back();
  }
}
window.addEventListener('popstate', function(){
  if(document.getElementById('productModal').classList.contains('open')){
    closeProductModal(true);
  }
});
function changeModalQty(delta){
  modalQty = Math.max(1, modalQty + delta);
  document.getElementById('modalQty').textContent = modalQty;
  updateModalPriceDisplay();
}
function changeModalBills(delta){
  const p = PRODUCTS.find(x=>x.id===modalProductId);
  if(!p) return;
  const min = p.minBills||1, max = p.maxBills||30;
  modalBills = Math.min(max, Math.max(min, modalBills+delta));
  renderModal();
}
function renderModal(){
  const p = PRODUCTS.find(x=>x.id===modalProductId);
  if(!p) return;
  const imgs = currentGalleryImages(p);
  if(modalImgIndex >= imgs.length) modalImgIndex = 0;
  document.getElementById('modalImg').innerHTML = renderModalMainImage(p);
  const mainImgEl = document.querySelector('#modalImg img');
  const mainSrc = imgs[modalImgIndex] || '';
  if(mainImgEl && mainSrc !== lastModalImgSrc){ mainImgEl.classList.add('pd-fade'); sfbGallerySlide(mainImgEl); }
  __sfbGalleryDir = 0;
  lastModalImgSrc = mainSrc;
  const rvTag = document.getElementById('modalReviewTag'); // ป้าย "รีวิวจากลูกค้า" บนรูปหลัก เมื่อกำลังดูรูปรีวิว
  if(rvTag) rvTag.hidden = !(mainSrc && reviewPhotosOf(p).includes(mainSrc));
  renderModalThumbs(p);
  document.getElementById('modalName').textContent = p.name;
  const modalCatEl = document.getElementById('modalCat');
  if(modalCatEl) modalCatEl.textContent = p.cat || '';
  const crumbs = document.getElementById('pdCrumbs'); // แถบบนจอคอม: สินค้า › หมวด › ชื่อสินค้า
  if(crumbs){
    const mk = (tag, text, cls) => { const el = document.createElement(tag); el.textContent = text; if(cls) el.className = cls; return el; };
    const home = mk('button', 'สินค้า'); home.type = 'button'; home.onclick = () => closeProductModal();
    crumbs.textContent = '';
    crumbs.append(home);
    if(p.cat) crumbs.append(mk('span', '›', 'pd-sep'), mk('span', p.cat));
    crumbs.append(mk('span', '›', 'pd-sep'), mk('b', p.name));
  }
  updateModalHeart();
  document.getElementById('modalDesc').textContent = p.desc;
  document.getElementById('modalQty').textContent = modalQty;
  const badgesHtml =
    (currentReadyState(p) ? '<span class="badge-inline ready">พร้อมส่ง</span>' : '') +
    (p.isNew ? '<span class="badge-inline new">ใหม่</span>' : '');
  document.getElementById('modalBadges').innerHTML = badgesHtml;
  const imgBadgesEl = document.getElementById('modalImgBadges'); // desktop: badges sit on the photo
  if(imgBadgesEl) imgBadgesEl.innerHTML = badgesHtml;

  const colorsWrap = document.getElementById('modalColors');
  if(p.colors){
    colorsWrap.innerHTML = p.colors.map((c,i)=>`
      <button class="color-chip ${(resolvedColorIndex(p)===i)?'active':''}" onclick="modalImgIndex=0; modalSelectedAddons=new Set(); selectColor('${p.id}',${i}); renderModal();">${chipThumb(c)}${c.name}</button>
    `).join('');
    const selColor = p.colors[resolvedColorIndex(p)];
    colorsWrap.dataset.sel = selColor ? ': ' + selColor.name : '';
  } else {
    colorsWrap.innerHTML = '';
    delete colorsWrap.dataset.sel;
  }

  const sizesWrap = document.getElementById('modalSizes');
  if(p.sizes){
    sizesWrap.innerHTML = p.sizes.map((s,i)=>`
      <button class="color-chip ${((selectedSizeVariant[p.id]||0)===i)?'active':''}" onclick="modalImgIndex=0; selectSizeVariant('${p.id}',${i}); renderModal();">${chipThumb(s)}${s.name}</button>
    `).join('');
    const selSize = p.sizes[selectedSizeVariant[p.id]||0];
    sizesWrap.dataset.sel = selSize ? ': ' + selSize.name : '';
  } else {
    sizesWrap.innerHTML = '';
    delete sizesWrap.dataset.sel;
  }

  // ตัวเลือกเสริมแบบมีราคา (เช่น "เพิ่มผึ้งน้อย +20 บาท") — โผล่เฉพาะตอนสีที่เลือกอยู่ประกาศ .addons ไว้
  // แสดงเป็นปุ่มชิพเหมือนปุ่มเลือกสี กดติดได้หลายปุ่มพร้อมกัน (เผื่อมี addon มากกว่า 1 ตัวในอนาคต)
  const addonWrap = document.getElementById('modalAddons');
  if(addonWrap){
    const addons = currentAddonSource(p);
    if(addons && addons.length){
      addonWrap.style.display = '';
      addonWrap.innerHTML = addons.map(a => `
        <button type="button" class="color-chip ${modalSelectedAddons.has(a.name)?'active':''}" onclick="toggleModalAddon('${a.name}', ${!modalSelectedAddons.has(a.name)})">${chipThumb(a)}➕ ${a.name}${PRICES_HIDDEN ? '' : ` (+${a.price}฿)`}</button>
      `).join('');
      addonWrap.dataset.sel = modalSelectedAddons.size ? ': ' + [...modalSelectedAddons].join(', ') : '';
    } else {
      addonWrap.style.display = 'none';
      addonWrap.innerHTML = '';
      delete addonWrap.dataset.sel;
      if(modalSelectedAddons.size) modalSelectedAddons = new Set();
    }
  }

  // สินค้าระบบ options ใหม่ (หลายมิติ เช่น สีดอก × สีช่อ × แบบ) — วาดปุ่มเลือกทีละกลุ่ม
  const optionGroupsWrap = document.getElementById('modalOptionGroups');
  if(optionGroupsWrap){
    if(hasNewOptions(p)){
      const sel = currentOptionSelection(p);
      optionGroupsWrap.innerHTML = p.options.map((opt, oi) => `
        <div class="option-group">
          <div style="font-size:12.5px; color:var(--plum); font-weight:400; margin:10px 0 4px;">${opt.name}<span class="pd-selval">${sel[oi] ? ': ' + sel[oi] : ''}</span></div>
          <div class="color-row">
            ${opt.values.map(val => {
              const isActive = sel[oi]===val;
              // เทา (ปิด กดไม่ได้) เฉพาะค่าที่ไม่มีทางเป็นไปได้ตามตัวเลือกมิติอื่นที่เลือกไว้แล้วตอนนี้
              // (มิติที่ยังไม่เลือกไม่จำกัด) เช่น เลือก ส้ม+ขาว ไว้ ปุ่ม "ใส่เงิน 15 ใบ" จะเทาเพราะไม่มีชุดนี้ขาย
              const compatible = isActive || optionValueCompatible(p, sel, oi, val);
              const cls = `color-chip ${isActive ? 'active' : ''} ${compatible ? '' : 'disabled'}`;
              const attrs = compatible
                ? `onclick="selectOption('${p.id}', ${oi}, '${val.replace(/'/g,"\\'")}')" ${isActive ? 'title="กดอีกครั้งเพื่อยกเลิก"' : ''}`
                : `disabled aria-disabled="true" title="ยังไม่มีสินค้าชุดนี้"`;
              return `<button class="${cls}" ${attrs}>${val}</button>`;
            }).join('')}
          </div>
        </div>
      `).join('');
    } else {
      optionGroupsWrap.innerHTML = '';
    }
  }

  const billsRow = document.getElementById('modalBillsRow');
  if(p.billSelector){
    billsRow.style.display = 'flex';
    document.getElementById('modalBills').textContent = modalBills;
  } else {
    billsRow.style.display = 'none';
  }

  updateModalPriceDisplay();
}
// ราคาต่อหน่วยอย่างเดียวไม่พอเมื่อลูกค้าเพิ่ม "จำนวนช่อ" มากกว่า 1 — ต้องโชว์ให้ชัดว่านี่คือราคา/ช่อ
// และคำนวณยอดรวมให้เห็นด้วย ไม่งั้นตัวเลขราคาตัวใหญ่ที่โชว์อยู่จะทำให้เข้าใจผิดว่าเป็นยอดรวมทั้งหมด
function updateModalPriceDisplay(){
  const p = PRODUCTS.find(x=>x.id===modalProductId);
  const priceEl = document.getElementById('modalPrice');
  if(!p || !priceEl) return;
  if(PRICES_HIDDEN){
    priceEl.classList.add('price-ask');
    priceEl.innerHTML = priceAskHtml();
    return;
  }
  priceEl.classList.remove('price-ask');
  // ยังเลือกตัวเลือกไม่ครบทุกมิติ — โชว์เป็นช่วงราคา (ต่ำสุด-สูงสุด) ของชุดที่ยังเป็นไปได้ตามที่เลือกไว้แล้ว
  // แทนที่จะเดาราคาจาก variant ใดตัวหนึ่งไปก่อน เพราะยังไม่รู้ว่าลูกค้าจะเลือกจบที่ชุดไหน
  if(hasNewOptions(p) && !hasFullOptionSelection(p, currentOptionSelection(p))){
    const { min, max } = optionPriceRange(p, currentOptionSelection(p));
    renderModalBar(p);
    priceEl.innerHTML = min === max
      ? `${fmt(min)} <span style="font-size:13px; font-weight:400; color:var(--plum);">/ ช่อ</span>`
      : `${fmt(min)} - ${fmt(max)} <span style="font-size:13px; font-weight:400; color:var(--plum);">/ ช่อ</span>`;
    return;
  }
  const unitPrice = currentModalVariant(p).unitPrice;
  const lineTotal = unitPrice * modalQty;
  // มือถือ: "฿249 / ช่อ × 2 = ฿498" (.pd-mx)   คอม: ราคาต่อช่อซ้าย + "ยอดรวม" ขวา (.pd-total) — CSS สลับให้
  priceEl.innerHTML = `${fmt(unitPrice)} <span style="font-size:13px; font-weight:400; color:var(--plum);">/ ช่อ</span>` +
    (modalQty > 1 ? `<span class="pd-mx"> × ${modalQty} = <strong>${fmt(lineTotal)}</strong></span>` : '') +
    (modalQty > 1 ? `<span class="pd-total"><span class="pd-total-label">ยอดรวม</span><b>${fmt(lineTotal)}</b></span>` : '');
  renderModalBar(p);
}
// แถบสั่งซื้อด้านล่างของหน้าสินค้าบนมือถือ: บอกสิ่งที่เลือกไว้ + ราคารวม ให้เห็นตลอดโดยไม่ต้องเลื่อนกลับขึ้นไปดู
// ถ้ายังเลือกตัวเลือกไม่ครบ จะบอกว่าต้องเลือกอะไรต่อ แทนที่จะรอให้กดปุ่มแล้วค่อยเจอข้อความเตือน
function renderModalBar(p){
  const el = document.getElementById('mabInfo');
  if(!el || !p || ordersBlocked()) return;
  let text = '', total = '', need = false;
  if(hasNewOptions(p) && !hasFullOptionSelection(p, currentOptionSelection(p))){
    const sel = currentOptionSelection(p);
    const missing = (p.options || []).find((o, i) => sel[i] == null);
    const { min, max } = optionPriceRange(p, sel);
    text = 'เลือก' + (missing && missing.name ? missing.name : 'ตัวเลือก') + 'ก่อนนะคะ';
    total = min === max ? fmt(min) : fmt(min) + ' - ' + fmt(max);
    need = true;
  } else {
    const v = currentModalVariant(p);
    text = (v.label || p.name || '') + (modalQty > 1 ? ' × ' + modalQty : '');
    total = fmt(v.unitPrice * modalQty);
  }
  el.classList.toggle('need', need);
  el.textContent = '';
  const a = document.createElement('span'); a.className = 'mab-label'; a.textContent = text;
  const b = document.createElement('span'); b.className = 'mab-total'; b.textContent = total;
  el.append(a, b);
}
function currentModalVariant(p){
  if(p.billSelector) return { label:`ใส่ธนบัตร ${modalBills} ใบ`, unitPrice: unitPriceFor(p, modalBills) };
  if(hasNewOptions(p)){
    const sel = currentOptionSelection(p);
    const v = matchVariant(p, sel);
    // บวกราคา/ชื่อของเสริมที่ลูกค้าติ๊กไว้ (เดิมคืนราคาตัวแปรเฉยๆ ทำให้ราคาไม่เปลี่ยนเมื่อเลือกของเสริม)
    const optAddons = currentAddonSource(p);
    const optChosen = optAddons ? optAddons.filter(a => modalSelectedAddons.has(a.name)) : [];
    return {
      label: [sel.join(', '), ...optChosen.map(a => a.name)].join(' + '),
      unitPrice: v.price + optChosen.reduce((sum,a) => sum + (+a.price || 0), 0)
    };
  }
  let label = null, unitPrice = p.price;
  if(p.colors){
    const c = p.colors[resolvedColorIndex(p)];
    label = c.name;
  }
  let addonSum = 0;
  const addons = currentAddonSource(p);
  if(addons && addons.length){
    const chosen = addons.filter(a => modalSelectedAddons.has(a.name));
    if(chosen.length){
      const names = chosen.map(a => a.name);
      label = label ? [label, ...names].join(' + ') : names.join(' + ');
      addonSum = chosen.reduce((sum,a) => sum + (+a.price || 0), 0);
      unitPrice += addonSum;
    }
  }
  if(p.sizes){
    const sv = p.sizes[selectedSizeVariant[p.id]||0];
    label = label ? `${label}, ${sv.name}` : sv.name;
    unitPrice = sv.price + addonSum; // เดิมใช้ sv.price ทับ ทำให้ราคาของเสริมหาย
  }
  return { label, unitPrice };
}
function addModalToCart(){
  if(ordersBlocked()) return;
  const p = PRODUCTS.find(x=>x.id===modalProductId);
  if(!p) return;
  if(warnIfInvalidOptionSelection(p)) return;
  const { label, unitPrice } = currentModalVariant(p);
  const key = cartKeyOf(p.id, label);
  if(cart[key]) cart[key].qty += modalQty;
  else cart[key] = { qty:modalQty, unitPrice, label };
  sfbFlyToCart(); // ต้องเรียกก่อน updateCartUI/ปิดหน้าสินค้า เพราะต้องอ่านตำแหน่งรูปบนหน้าสินค้าก่อนมันเลื่อนออก
  updateCartUI();
  showToast('เพิ่มลงตะกร้าแล้ว 🌸');
  if(!pdIsDesktop()) closeProductModal(); // จอคอมอยู่หน้าเดิมต่อ จะได้ดูสินค้าแนะนำ/เพิ่มชิ้นอื่นได้ (ตัวเลขตะกร้าบนแถบบนอัปเดตเอง)
}

/* ---------- โหลดข้อมูลสินค้าจาก Supabase ----------
   แก้ไข/เพิ่ม/ลบสินค้าที่หลังบ้าน (admin.html) ข้อมูลเก็บในตาราง shop_catalog ใน Supabase
   ค่าเชื่อมต่ออยู่ที่ supabase-config.js (SUPABASE_URL / SUPABASE_KEY)
   fetchCatalogDocFromSupabase คืนข้อมูลเป็นออบเจ็กต์ (ช่องที่ว่างไม่ใส่ เหมือนไม่มีช่องนั้น) */
async function fetchCatalogDocFromSupabase(){
  const base = String(window.SUPABASE_URL || '').replace(/\/+$/, '');
  if(!base || !window.SUPABASE_KEY) return null;
  const res = await fetch(base + '/rest/v1/shop_catalog?id=eq.1&select=*', { headers: { apikey: window.SUPABASE_KEY, Accept: 'application/json' }, cache: 'no-store' });
  if(!res.ok) throw new Error('supabase ' + res.status);
  const rows = await res.json();
  const r = Array.isArray(rows) ? rows[0] : null;
  if(!r) return null;
  const MAP = { json_data: 'json', item_count: 'count', updated_at: 'updatedAt', hide_prices: 'hidePrices', hide_prices_updated_at: 'hidePricesUpdatedAt',
    order_closed: 'orderClosed', order_closed_updated_at: 'orderClosedUpdatedAt', free_pickup_min: 'freePickupMin', free_pickup_min_updated_at: 'freePickupMinUpdatedAt',
    options_json: 'optionsJson', options_updated_at: 'optionsUpdatedAt', reviews_json: 'reviewsJson', reviews_updated_at: 'reviewsUpdatedAt',
    site_json: 'siteJson', site_updated_at: 'siteUpdatedAt' };
  const d = {};
  Object.keys(MAP).forEach(c => { if(r[c] !== null && r[c] !== undefined) d[MAP[c]] = r[c]; });
  return d;
}
async function fetchProductsFromSupabase(){
  const data = await fetchCatalogDocFromSupabase();
  if(!data) return null;
  cloudHidePrices = data.hidePrices === true;
  cloudOrderClosed = data.orderClosed !== false; // ไม่มีช่องนี้ = ปิดไว้ก่อน เปิดเฉพาะเมื่อหลังบ้านสั่ง false
  cloudFreePickupMin = parseFreePickupMin(data.freePickupMin);
  cloudOptions = null;
  try{ if(typeof data.optionsJson === 'string') cloudOptions = JSON.parse(data.optionsJson); }catch(_){ cloudOptions = null; }
  REVIEW_TAGS = {};
  REVIEW_HIDDEN = new Set();
  try{
    const raw = typeof data.reviewsJson === 'string' ? JSON.parse(data.reviewsJson) : null;
    if(raw && typeof raw === 'object'){
      if(Array.isArray(raw.__hidden)) REVIEW_HIDDEN = new Set(raw.__hidden.map(x => String(x || '').trim()).filter(Boolean));
      Object.keys(raw).forEach(k => {
        if(k === '__hidden') return;
        const ids = (Array.isArray(raw[k]) ? raw[k] : [raw[k]]).map(x => String(x ?? '').trim()).filter(Boolean);
        if(ids.length || k.includes('/')) REVIEW_TAGS[k] = ids; // คีย์ที่เป็น path เต็ม = รูปที่เพิ่มจากหลังบ้านด้วย path (ผูกสินค้าหรือไม่ก็ได้)
      });
    }
  }catch(_){ REVIEW_TAGS = {}; REVIEW_HIDDEN = new Set(); }
  SITE_CFG = null;
  try{ if(typeof data.siteJson === 'string'){ const s = JSON.parse(data.siteJson); if(s && typeof s === 'object') SITE_CFG = s; } }catch(_){ SITE_CFG = null; }
  festivalFromCloud();
  cloudStamp = String(data.updatedAt || '') + '|' + cloudHidePrices + '|' + cloudOrderClosed + '|' + cloudFreePickupMin + '|' + String(data.optionsUpdatedAt || '') + '|' + String(data.reviewsUpdatedAt || '') + '|' + String(data.siteUpdatedAt || '');
  const list = typeof data.json === 'string' ? JSON.parse(data.json) : data.list;
  return (Array.isArray(list) && list.length) ? list : null;
}

/* ---------- แต่งหน้าร้านจากหลังบ้าน (ช่อง siteJson ในเอกสารเดียวกับสินค้า) ----------
   ไม่มีค่า / ค่าเสีย → ไม่แตะอะไร หน้าร้านใช้ข้อความและรูปที่เขียนไว้ใน HTML/โค้ดตามเดิม
   รูปรับเฉพาะ path ที่ขึ้นต้นด้วย images/ หรือลิงก์ Supabase Storage เท่านั้น */
function siteSafeSrc(s){
  s = String(s || '').trim();
  if(/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/[^\s"'<>\\]+$/i.test(s)) return s; // รูปจาก Supabase Storage
  return (/^images\/[^\s"'<>\\]+$/.test(s) && !s.includes('..')) ? s : '';
}
function siteLines(s){ return escapeHtml(String(s)).replace(/\r?\n/g, '<br>'); }
function applySiteSettings(cfg){
  if(!cfg || typeof cfg !== 'object') return;
  const $id = id => document.getElementById(id);
  const setText = (id, v) => { const el = $id(id); if(el && typeof v === 'string' && v.trim()) el.textContent = v.trim(); };
  try{
    // สีธีม
    const th = cfg.theme && cfg.theme.vars;
    if(th && typeof th === 'object'){
      const hex = /^#[0-9a-f]{6}$/i, root = document.documentElement;
      const map = { sage:'--sage', sageDark:'--sage-dark', rose:'--rose', roseDark:'--rose-dark', peach:'--peach', cream:'--cream', sageLight:'--sage-light', tint1:'--tint-1', tint2:'--tint-2', tint3:'--tint-3', tint4:'--tint-4' };
      Object.keys(map).forEach(k => { if(hex.test(String(th[k] || ''))) root.style.setProperty(map[k], th[k]); });
      if(/^\d{1,3},\d{1,3},\d{1,3}$/.test(String(th.rgb || ''))) root.style.setProperty('--sage-rgb', th.rgb);
      const meta = document.querySelector('meta[name="theme-color"]');
      if(meta && hex.test(String(th.sage || ''))) meta.setAttribute('content', th.sage);
    }
    // ชื่อร้าน / ประโยคใต้ชื่อ / โลโก้ / ท้ายเว็บ
    const shop = cfg.shop || {};
    const name = typeof shop.name === 'string' ? shop.name.trim() : '';
    if(name){ SITE_SHOP_NAME = name; setText('brandName', name); setText('brandH1', name); }
    setText('brandTag', shop.tagline);
    const logo = siteSafeSrc(cfg.logo), logoEl = $id('brandLogo');
    if(logo && logoEl) logoEl.src = logo;
    const foot = $id('siteFooter');
    if(foot){
      if(typeof cfg.footer === 'string' && cfg.footer.trim()) foot.textContent = cfg.footer.trim();
      else if(name) foot.textContent = '© ' + name;
    }
    // แถบรีวิว
    const rv = cfg.reviews || {};
    setText('reviewsTitle', rv.title);
    if(rv.on === false && $id('reviewsSection')){ $id('reviewsSection').style.display = 'none'; heroRowFlag('no-reviews', true); }
    // FAQ
    const fq = cfg.faq || {}, fsec = $id('faqSection');
    if(fsec){
      setText('faqTitle', fq.title);
      const items = Array.isArray(fq.items) ? fq.items.filter(i => i && String(i.q || '').trim() && String(i.a || '').trim()) : null;
      if(fq.on === false || (items && !items.length)) fsec.style.display = 'none';
      else if(items){
        fsec.querySelectorAll('.faq-item').forEach(el => el.remove());
        fsec.insertAdjacentHTML('beforeend', items.map(i =>
          '<details class="faq-item"><summary>' + escapeHtml(String(i.q).trim()) + '</summary><p class="faq-answer">' + siteLines(String(i.a).trim()) + '</p></details>').join(''));
      }
    }
    // แบนเนอร์รูปที่อัปโหลด (สไลด์ถัดจากแบนเนอร์เดิม)
    hcarInit();
    // ป๊อปอัปตอนเปิดเว็บ
    const pp = cfg.popup;
    if(pp && typeof pp === 'object'){
      if(pp.on === false) PROMO_SLIDES.length = 0;
      else if(Array.isArray(pp.slides)){
        const slides = pp.slides.filter(s => s && s.on !== false).map(s => ({ image: siteSafeSrc(s.src), alt: 'โปรโมชั่น' })).filter(s => s.image);
        PROMO_SLIDES.splice(0, PROMO_SLIDES.length, ...slides);
      }
    }
  }catch(err){ console.warn('ใช้ค่าแต่งหน้าร้านไม่สำเร็จ ใช้ค่าเดิมต่อ:', err); }
}

// ห่อ loadProducts: ไม่ว่าจะโหลดสำเร็จหรือล้มเหลว ต้องปล่อยให้แบนเนอร์กับป๊อปอัปเริ่มเสมอ
async function loadProducts(){
  try{ await loadProductsInner(); }
  finally{ _siteReadyRes(); }
}
/* ดึงสินค้าจาก Supabase: ลองใหม่เองสูงสุด 4 ครั้ง (รอไม่เกิน 20 วินาทีต่อครั้ง)
   ระหว่างรอ PRICES_HIDDEN ยังเป็น true ตลอด จึงไม่มีทางโชว์ราคาทั้งที่ร้านเปิดสวิตช์ซ่อนไว้
   ถ้าลองครบแล้วยังไม่ได้ จะโชว์ข้อความให้กดลองใหม่ */
async function loadProductsInner(){
  const catalogEl = document.getElementById('catalog');
  const withCap = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  const delays = [0, 3000, 8000, 15000];
  let fromCloud = null;
  for(let i = 0; i < delays.length; i++){
    if(delays[i]) await new Promise(r => setTimeout(r, delays[i]));
    try{
      fromCloud = await withCap(fetchProductsFromSupabase(), 20000);
      break; // ได้คำตอบแล้ว (ได้รายการ หรือ null = ยังไม่มีข้อมูล/ยังไม่ได้ตั้งค่า) ไม่ต้องลองซ้ำ
    }catch(err){
      fromCloud = null;
      console.warn('ดึงสินค้าจาก Supabase ไม่สำเร็จ (ครั้งที่ ' + (i + 1) + '):', err);
    }
  }
  if(fromCloud && fromCloud.length){
    PRODUCTS = fromCloud;
    applyShopOptions(cloudOptions);
    setPricesHidden(cloudHidePrices);
    setOrdersClosed(cloudOrderClosed);
    setFreePickupMin(cloudFreePickupMin);
    applySiteSettings(SITE_CFG);
    CATALOG_DOC_STAMP = cloudStamp;
    setPricesPending(false);
    finishLoadingProducts();
    return;
  }
  catalogEl.innerHTML = `
    <div style="text-align:center; padding:60px 20px; color:var(--rose-dark);">
      <p style="font-size:16px; font-weight:400; margin-bottom:8px;"><svg class="ic" aria-hidden="true"><use href="#i-alert"/></svg> โหลดข้อมูลสินค้าไม่สำเร็จ</p>
      <p style="font-size:13.5px; color:var(--plum); margin-bottom:14px;">อินเทอร์เน็ตอาจช้าหรือหลุด ลองโหลดใหม่อีกครั้งนะคะ</p>
      <button type="button" onclick="location.reload()" style="padding:9px 22px; border-radius:999px; border:1px solid var(--rose-dark); background:#fff; color:var(--rose-dark); font:inherit; cursor:pointer;">ลองใหม่</button>
    </div>`;
}

/* ขั้นตอนหลังได้ข้อมูลสินค้ามาแล้ว ใช้ร่วมกันหลังโหลดจาก Supabase สำเร็จ */
function finishLoadingProducts(){
  // สินค้าที่ซ่อนจากหลังบ้าน (hidden: true) ไม่แสดงบนหน้าร้านเลย — ตัดออกก่อนขั้นตอนอื่นทั้งหมด
  // ตะกร้าและรายการโปรดที่ค้างสินค้านี้อยู่จะถูกเคลียร์ตามโดย prune ด้านล่างเอง
  PRODUCTS = PRODUCTS.filter(p => !(p && p.hidden));
  pruneCartAgainstProducts();
  pruneFavoritesAgainstProducts();
  renderNav();
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
  updateCartUI();
  loadSavedFbName();
}
const PRODUCTS_LOADED = loadProducts().catch(() => {});

/* มือถือ: ปุ่มกลับขึ้นบน (โผล่เมื่อเลื่อนลงมาลึก) + วาดรายการใหม่เมื่อหมุนจอ/ข้ามจุดตัดมือถือ-คอม (จำนวนการ์ดต่อหมวดต่างกัน) */
(function sfbToTop(){
  const btn = document.getElementById('toTopBtn');
  if(btn){
    let raf = 0;
    const upd = function(){ raf = 0; btn.classList.toggle('show', window.pageYOffset > 900); };
    window.addEventListener('scroll', function(){ if(!raf) raf = requestAnimationFrame(upd); }, { passive:true });
    btn.addEventListener('click', function(){
      if(typeof sfbHeaderLock === 'function') sfbHeaderLock(1200); // แถบบนโผล่ให้เห็นแถบหมวดทันที
      const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top:0, behavior: calm ? 'auto' : 'smooth' });
    });
  }
  try{
    const mq = window.matchMedia('(max-width:859px)');
    const onChange = function(){ if(PRODUCTS.length) renderCatalog(); };
    if(mq.addEventListener) mq.addEventListener('change', onChange); else if(mq.addListener) mq.addListener(onChange);
  }catch(_){}
})();

/* ลูกค้ากลับมาที่แท็บ: เช็คว่าหลังบ้านเปิด/ปิดสวิตช์ราคา หรือแก้ข้อมูลสินค้าไปหรือยัง ถ้าเปลี่ยนให้โหลดหน้าใหม่
   (กันลูกค้าที่เปิดหน้าค้างไว้เห็นราคาเก่า) เช็คเฉพาะตอนที่หน้านี้ใช้ข้อมูลจาก Supabase และไม่เช็คถี่เกิน 30 วินาที */
let lastCloudCheck = 0;
document.addEventListener('visibilitychange', async () => {
  if(document.visibilityState !== 'visible' || !CATALOG_DOC_STAMP) return;
  if(Date.now() - lastCloudCheck < 30000) return;
  lastCloudCheck = Date.now();
  try{
    await fetchProductsFromSupabase();
    if(cloudStamp && cloudStamp !== CATALOG_DOC_STAMP) location.reload();
  } catch(err){ /* เน็ตหลุด — ใช้ข้อมูลเดิมต่อ */ }
});

/* ---------- รีวิวจากลูกค้า (รูปภาพล้วน) ----------
   ไม่ต้องแก้โค้ดหรือแก้ไฟล์ JSON — แค่เอารูปรีวิว (แคปแชท/รูปที่ลูกค้าส่งมา) ไปวางใน
   โฟลเดอร์ images/reviews/ แล้วตั้งชื่อไฟล์เรียงเลขเป็น .jpg เสมอ: review1.jpg, review2.jpg,
   review3.jpg, ... ระบบจะยิงเช็คทุกเลขพร้อมกันทีเดียวตอนโหลดหน้าเว็บ (เร็วกว่าเช็คทีละไฟล์มาก)
   เพิ่มรีวิวใหม่ก็แค่เพิ่มไฟล์เลขถัดไปเป็น .jpg ไม่ต้องแตะโค้ดเลย
   (เว็บสถิตแบบนี้ดึงรายชื่อไฟล์ทั้งโฟลเดอร์ตรงๆ ไม่ได้ จึงต้องพึ่งชื่อไฟล์เรียงเลขแทน)
   ถ้าวันไหนมีรีวิวเกิน 60 รูป ให้เพิ่มเลข MAX_REVIEWS ด้านล่างนี้ */
const MAX_REVIEWS = 200;
const REVIEW_BATCH_SIZE = 20; // เช็คทีละ 20 ไฟล์ ไม่ยิงพร้อมกันทั้ง 200 ไฟล์ตั้งแต่แรก
function checkImageExists(src){
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(src);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
// อ่านรายชื่อไฟล์จาก images/reviews/list.json (รูปแบบ ["review1.jpg","review131.jpg", ...])
// คืน null ถ้าไม่มีไฟล์/อ่านไม่ได้ เพื่อให้ถอยไปใช้การสแกนเลขไฟล์แบบเดิม
async function loadReviewList(){
  try{
    const res = await fetch('images/reviews/list.json', { cache: 'no-cache' });
    if(!res.ok) return null;
    const arr = await res.json();
    if(!Array.isArray(arr)) return null;
    const names = arr.map(x => String(x || '').trim()).filter(n => n && !/[\\/]/.test(n));
    if(!names.length) return null;
    names.sort((x, y) => x.localeCompare(y, 'en', { numeric: true })); // เก่า → ใหม่ (เลขน้อย → มาก)
    return [...new Set(names)].map(n => `images/reviews/${encodeURIComponent(n)}`);
  }catch(_){ return null; }
}
// วิธีสำรอง: เดาชื่อ review1.jpg, review2.jpg, … ทีละชุด หยุดเมื่อว่างติดกัน 3 ชุด (60 เลข)
async function scanReviewsFallback(){
  const found = [];
  let emptyStreak = 0;
  for(let start = 1; start <= MAX_REVIEWS; start += REVIEW_BATCH_SIZE){
    const end = Math.min(start + REVIEW_BATCH_SIZE - 1, MAX_REVIEWS);
    const checks = [];
    for(let i = start; i <= end; i++){
      checks.push(checkImageExists(`images/reviews/review${i}.jpg`));
    }
    const batchFound = (await Promise.all(checks)).filter(Boolean);
    found.push(...batchFound);
    emptyStreak = batchFound.length ? 0 : emptyStreak + 1;
    if(emptyStreak >= 3) break;
  }
  return found;
}
async function loadReviews(){
  const found = (await loadReviewList()) || (await scanReviewsFallback());
  // รูปที่เพิ่มจากหลังบ้านด้วย path (เก็บใน REVIEW_TAGS คีย์ที่มี /) — ต้องรอข้อมูลจาก Supabase โหลดเสร็จก่อน
  try{ await PRODUCTS_LOADED; }catch(_){}
  Object.keys(REVIEW_TAGS).filter(k => k.includes('/')).forEach(k => {
    const src = reviewSrcOf(k);
    if(!found.includes(src)) found.push(src); // ต่อท้าย = นับเป็นรูปใหม่สุด
  });
  const shown = found.filter(src => !isReviewHidden(src)); // ตัดรูปที่ร้านลบออกจากเว็บแล้ว
  if(!shown.length){ heroRowFlag('no-reviews', true); dtHeroInit(); return; } // ไม่มีรีวิว → แบนเนอร์กลับมาอยู่กลางหน้า
  renderReviews(shown);
}
let REVIEWS = []; // ลำดับสุ่ม — ใช้กับแถบพรีวิวหน้าแรก
let REVIEWS_ALL_SORTED = []; // เรียงจากรูปล่าสุด (เลขไฟล์มากสุด) ไปเก่าสุด — ใช้กับหน้าดูรีวิวทั้งหมด
function shuffle(arr){
  const a = arr.slice();
  for(let i = a.length - 1; i > 0; i--){
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function reviewCardHTML(src, i, isClone){
  const extra = isClone ? ' review-card-clone" aria-hidden="true" tabindex="-1' : '';
  return `<div class="review-card${extra}" onclick="openReviewLightbox(REVIEWS, ${i})">
      <div class="review-photo">
        <img src="${src}" alt="รีวิวจากลูกค้า" width="400" height="400" loading="lazy" decoding="async" onerror="this.closest('.review-card').style.display='none'">
      </div>
    </div>`;
}
// เปิด/ปิดคลาสของแถวบนสุด (แบนเนอร์ + รีวิว) เช่น no-reviews = ไม่มีรีวิวให้แสดง จึงจัดแบนเนอร์ไว้กลางหน้า
function heroRowFlag(cls, on){ const r = document.getElementById('heroRow'); if(r) r.classList.toggle(cls, !!on); }
function renderReviews(imagesIn){
  REVIEWS = shuffle(imagesIn); // random order each page load, for the homepage strip
  REVIEWS_ALL_SORTED = imagesIn.slice().reverse(); // newest first, for the "view all" grid
  const scrollEl = document.getElementById('reviewsScroll');
  const statEl = document.getElementById('reviewsStat');
  const section = document.getElementById('reviewsSection');
  // โคลนการ์ดแรกๆ ไปต่อท้าย (มองไม่เห็นความต่าง) เพื่อให้วนกลับจุดเริ่มได้แบบไร้รอยต่อ ไม่ต้องกระตุกย้อนยาว
  const cloneCount = Math.min(REVIEWS.length, 12); // เลขคู่ (มือถือ 2 แถว) และพอให้เต็มจอทั้งตอนสายพานวนกลับ
  scrollEl.innerHTML = '<div class="reviews-track" id="reviewsTrack">' +
    REVIEWS.map((src, i) => reviewCardHTML(src, i)).join('') +
    (REVIEWS.length % 2 ? '<div class="review-card-spacer" aria-hidden="true"></div>' : '') + // จำนวนคี่: เติมช่องว่าง 1 ช่องให้ชุดจริงลงตัว 2 แถว (มือถือ) สายพานจะวนต่อกันไม่เหลื่อม
    REVIEWS.slice(0, cloneCount).map((src, i) => reviewCardHTML(src, i, true)).join('') + '</div>';
  if(statEl) statEl.textContent = `${REVIEWS.length}+ รีวิวจากลูกค้าจริง`;
  section.hidden = false;
  initReviewAutoScroll();
  dtHeroInit(); // แบนเนอร์จอคอม (สินค้า+รีวิวของสินค้านั้น)
}

/* ---------- เลื่อนรีวิวอัตโนมัติทีละการ์ด ----------
   เลื่อนเอง ทุก REVIEW_AUTO_INTERVAL ms ด้วยแอนิเมชัน ease-in-out ของเราเอง (นุ่มกว่า native
   scrollBy behavior:'smooth' ซึ่งแต่ละเบราว์เซอร์ทำ easing ไม่เหมือนกัน) หยุดทันทีเมื่อลูกค้า
   แตะ/ลาก/hover เอง แล้วกลับมาเลื่อนต่ออัตโนมัติหลังไม่มีการโต้ตอบ REVIEW_RESUME_DELAY ms
   วนกลับจุดเริ่มแบบไร้รอยต่อ โดยอาศัยการ์ดโคลนท้ายแถว (ดู renderReviews ด้านบน) */
const REVIEW_AUTO_INTERVAL = 3500;
const REVIEW_STEP_DURATION = 650;
const REVIEW_RESUME_DELAY = 4000;
let reviewAutoTimer = null;
let reviewResumeTimer = null;
let reviewJumpTimer = null;
let reviewScrollRAF = null;
let reviewAutoBound = false;

function easeInOutQuad(t){ return t < 0.5 ? 2*t*t : 1 - Math.pow(-2*t+2, 2)/2; }
function animateScrollLeft(el, to, duration){
  cancelAnimationFrame(reviewScrollRAF);
  const from = el.scrollLeft;
  const delta = to - from;
  if(Math.abs(delta) < 1){ el.scrollLeft = to; return; }
  const start = performance.now();
  function tick(now){
    const p = Math.min((now - start) / duration, 1);
    el.scrollLeft = from + delta * easeInOutQuad(p);
    if(p < 1) reviewScrollRAF = requestAnimationFrame(tick);
  }
  reviewScrollRAF = requestAnimationFrame(tick);
}
/* มือถือ (<860px): รีวิวเรียง 2 แถว ไหลต่อเนื่องเป็นสายพาน (ความเร็วคงที่ px/วินาที) แทนการเลื่อนทีละใบ
   ใช้การ์ดโคลนต่อท้ายเหมือนกัน — เลื่อนถึงจุดที่โคลนเริ่ม ก็หักกลับต้นทางแบบไม่เห็นรอยต่อ
   หยุดเมื่อแตะ/ลาก แล้วไหลต่อเองหลังไม่มีการโต้ตอบ · เครื่องที่ตั้ง "ลดการเคลื่อนไหว" จะไม่ไหลเอง */
const REVIEW_BELT_SPEED = 26; // px ต่อวินาที
const REVIEW_BELT_SPEED_DESKTOP = 42; // จอคอม: การ์ดใหญ่กว่า ไหลเร็วขึ้นหน่อยให้ดูเป็นสายพาน
const reviewMobileMQ = window.matchMedia('(max-width:859px)');
let reviewBeltRAF = null;
let reviewBeltX = null; // ตำแหน่งสายพานตอนกำลังไหล (px) — null = ไม่ได้ไหลอยู่
// ไหลด้วย transform (translate3d) บนรางการ์ด แทนการสั่ง scrollLeft ทุกเฟรม:
// scrollLeft ถูกปัดเป็นพิกเซลเต็มและบังคับ layout ทุกเฟรม ที่ 26px/วินาที (~0.4px/เฟรม) จึงเห็นเป็นขั้นๆ กระตุก
// transform ขยับทศนิยมได้ ไหลบน GPU เนียนกว่า · พอลูกค้าแตะ/ลาก จะส่งต่อตำแหน่งให้ scrollLeft (commitReviewBelt)
function commitReviewBelt(){
  const el = document.getElementById('reviewsScroll');
  const track = document.getElementById('reviewsTrack');
  if(reviewBeltX === null) return;
  const x = reviewBeltX; reviewBeltX = null;
  if(track){ track.style.transform = ''; track.style.willChange = ''; }
  if(el) el.scrollLeft = x;
}
function startReviewBelt(){
  const el = document.getElementById('reviewsScroll');
  const track = document.getElementById('reviewsTrack');
  if(!el || !track || !track.children.length) return;
  if(window.matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  let acc = el.scrollLeft, last = performance.now(), loopW = 0, frames = 0;
  el.scrollLeft = 0;
  track.style.willChange = 'transform';
  reviewBeltX = acc;
  track.style.transform = 'translate3d(' + (-acc) + 'px,0,0)';
  function measure(){
    const first = track.querySelector('.review-card');
    const clone = track.querySelector('.review-card-clone');
    loopW = (first && clone) ? clone.offsetLeft - first.offsetLeft : 0; // ความกว้างของชุดการ์ดจริง (ก่อนถึงโคลน)
  }
  function tick(now){
    reviewBeltRAF = requestAnimationFrame(tick);
    const dt = Math.min(now - last, 64); last = now;
    if(document.hidden) return;
    if(document.getElementById('reviewsPage')?.classList.contains('open')) return;
    if(document.getElementById('reviewLightbox')?.classList.contains('open')) return;
    if(!loopW || frames++ % 120 === 0) measure(); // วัดซ้ำทุก ~2 วินาที เผื่อหมุนจอ/เปลี่ยนขนาด ไม่วัดทุกเฟรม
    if(loopW <= 0) return;
    acc += (reviewMobileMQ.matches ? REVIEW_BELT_SPEED : REVIEW_BELT_SPEED_DESKTOP) * dt / 1000;
    while(acc >= loopW) acc -= loopW;
    reviewBeltX = acc;
    track.style.transform = 'translate3d(' + (-acc) + 'px,0,0)';
  }
  reviewBeltRAF = requestAnimationFrame(tick);
}
function startReviewAutoScroll(){
  stopReviewAutoScroll();
  const scrollEl = document.getElementById('reviewsScroll');
  if(!scrollEl || !scrollEl.children.length) return;
  // จอคอมก็ไหลเป็นสายพานต่อเนื่องเหมือนมือถือ (ไม่ขยับทีละใบแล้ว)
  startReviewBelt(); // มือถือและจอคอม ไหลเป็นสายพานต่อเนื่องเหมือนกัน (คอมเลิกใช้ตารางสลับรูปแล้ว)
  return;
  reviewAutoTimer = setInterval(() => {
    if(document.hidden) return;
    if(document.getElementById('reviewsPage')?.classList.contains('open')) return;
    if(document.getElementById('reviewLightbox')?.classList.contains('open')) return;
    const card = scrollEl.querySelector('.review-card');
    const firstClone = scrollEl.querySelector('.review-card-clone');
    if(!card) return;
    const gap = 14; // ต้องตรงกับ gap ของ .reviews-scroll ใน CSS
    const step = card.getBoundingClientRect().width + gap;
    const realWidth = firstClone ? firstClone.offsetLeft : scrollEl.scrollWidth; // ความกว้างรวมของการ์ดจริง (ไม่รวมโคลน)
    const target = scrollEl.scrollLeft + step;
    animateScrollLeft(scrollEl, target, REVIEW_STEP_DURATION);
    if(firstClone && target >= realWidth - 2){
      // เลื่อนเข้าไปในโซนโคลน (หน้าตาเหมือนจุดเริ่มทุกประการ) แล้วค่อยกระโดดกลับจุดเริ่มจริงแบบไม่มีใครสังเกต
      clearTimeout(reviewJumpTimer);
      reviewJumpTimer = setTimeout(() => { scrollEl.scrollLeft -= realWidth; }, REVIEW_STEP_DURATION + 20);
    }
  }, REVIEW_AUTO_INTERVAL);
}
// ปุ่มลูกศรซ้าย/ขวาของแถบรีวิว (จอคอมกว้าง) — เลื่อนทีละการ์ด หยุดเลื่อนอัตโนมัติชั่วคราว และวนกลับจุดเริ่มแบบไร้รอยต่อเหมือนตอนเลื่อนเอง
function reviewManualStep(dir){
  const el = document.getElementById('reviewsScroll');
  const card = el && el.querySelector('.review-card');
  if(!card) return;
  pauseReviewAutoScroll();
  const step = card.getBoundingClientRect().width + 14; // ต้องตรงกับ gap ของ .reviews-scroll
  const firstClone = el.querySelector('.review-card-clone');
  const realWidth = firstClone ? firstClone.offsetLeft : el.scrollWidth;
  // กดรัวๆ ให้นับต่อจากจุดหมายเดิมที่กำลังเลื่อนไปอยู่ (ไม่ใช่ตำแหน่งกลางทาง) จะได้เลื่อนสะสมทีละการ์ดจริง
  const now = performance.now();
  const base = (reviewManualX !== null && now - reviewManualT < 450) ? reviewManualX : el.scrollLeft;
  const target = Math.max(0, base + dir * step);
  reviewManualX = target; reviewManualT = now;
  animateScrollLeft(el, target, 450);
  if(dir > 0 && firstClone && target >= realWidth - 2){
    reviewJumpTimer = setTimeout(() => { el.scrollLeft -= realWidth; reviewManualX = null; }, 470);
  }
}
let reviewManualX = null, reviewManualT = 0;
function stopReviewAutoScroll(){
  if(reviewBeltRAF){ cancelAnimationFrame(reviewBeltRAF); reviewBeltRAF = null; }
  commitReviewBelt();
  if(reviewAutoTimer){ clearInterval(reviewAutoTimer); reviewAutoTimer = null; }
  clearTimeout(reviewJumpTimer);
  cancelAnimationFrame(reviewScrollRAF);
}
function pauseReviewAutoScroll(){
  stopReviewAutoScroll();
  // จอคอม: เมาส์วางอยู่ = หยุดไว้ก่อน แล้วไหลต่อตอนเมาส์ออก (ดู mouseleave ใน initReviewAutoScroll)
  const rs = document.getElementById('reviewsScroll');
  if(!reviewMobileMQ.matches && rs && rs.matches(':hover')){ clearTimeout(reviewResumeTimer); return; }
  clearTimeout(reviewResumeTimer);
  reviewResumeTimer = setTimeout(startReviewAutoScroll, REVIEW_RESUME_DELAY);
}
function initReviewAutoScroll(){
  const scrollEl = document.getElementById('reviewsScroll');
  if(!scrollEl) return;
  if(!reviewAutoBound){
    ['pointerdown','touchstart','wheel','mouseenter'].forEach(evt => {
      scrollEl.addEventListener(evt, pauseReviewAutoScroll, { passive: true });
    });
    scrollEl.addEventListener('mouseleave', () => {
      if(reviewMobileMQ.matches) return;
      clearTimeout(reviewResumeTimer);
      startReviewAutoScroll();
    });
    reviewMobileMQ.addEventListener('change', () => { stopReviewAutoScroll(); scrollEl.scrollLeft = 0; startReviewAutoScroll(); });
    document.addEventListener('visibilitychange', () => {
      if(document.hidden) stopReviewAutoScroll(); else startReviewAutoScroll();
    });
    reviewAutoBound = true;
  }
  startReviewAutoScroll();
}

/* ---------- "ดูรีวิวทั้งหมด": กดที่ตัวเลขจำนวนรีวิว เปิด grid เต็มจอ ---------- */
// สินค้าที่หลังบ้านผูกกับรูปรีวิวนี้ (เฉพาะสินค้าที่ยังแสดงบนหน้าร้าน)
function reviewProductsOf(src){
  return reviewTagIdsOf(src).map(id => PRODUCTS.find(p => p.id === id)).filter(Boolean);
}
function reviewGridTag(src){
  const p = reviewProductsOf(src)[0];
  return p ? `<span class="review-grid-tag">${escapeHtmlText(p.name)}</span>` : '';
}
function escapeHtmlText(t){
  return String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function openProductFromReview(id){
  closeReviewLightbox();
  // หน้ารีวิวเปิดค้างอยู่ใต้หน้าสินค้า — กดย้อนกลับจากหน้าสินค้าแล้วจะกลับมาที่หน้ารีวิวเดิม
  openProductModal(id);
}
/* ---------- หน้ารีวิวจากลูกค้า (เต็มจอ) ----------
   เปิดเป็น "หน้า" เหมือนหน้าสินค้า: ปุ่มย้อนกลับของเครื่อง/เบราว์เซอร์ปิดหน้านี้ได้ (state: reviewsPage, #reviews)
   แกลเลอรีแบ่งเป็น 4 คอลัมน์ (คอม) / 2 คอลัมน์ (มือถือ) รูปคงสัดส่วนจริง แจกรูปวนทีละคอลัมน์เพื่อให้ความสูงใกล้เคียงกัน */
const rvpMQ = window.matchMedia('(min-width:860px)');
function rvpFit(img){
  if(img) img.classList.add('rvp-ld'); // รูปโหลดเสร็จแล้ว → ให้อนิเมชั่นเบลอ→ชัดทำงาน (ดู rvpAnim ด้านล่าง)
  // ตั้งสัดส่วนกรอบตามรูปจริง (จำกัด 0.6–1.6 กันรูปสูง/แบนเกินไป) — ก่อนโหลดเสร็จใช้ 4:5 กันหน้ากระโดด
  if(!img || !img.naturalWidth || !img.naturalHeight) return;
  const r = Math.min(1.6, Math.max(0.6, img.naturalWidth / img.naturalHeight));
  img.parentNode.style.aspectRatio = String(r);
}
function renderReviewsAllGrid(){
  const grid = document.getElementById('reviewsAllGrid');
  const countEl = document.getElementById('reviewsAllCount');
  if(!grid) return;
  // ระหว่างเล่นอนิเมชั่นเปิดหน้า ตัวเลขเริ่มที่ 0 แล้ว rvpCountUp() นับขึ้นให้เอง
  if(countEl) countEl.textContent = (rvpAnim.on && !rvpAnim.counted) ? '0' : REVIEWS_ALL_SORTED.length.toLocaleString('en-US');
  const n = rvpMQ.matches ? 4 : 2;
  const cols = Array.from({ length: n }, () => []);
  REVIEWS_ALL_SORTED.forEach((src, i) => {
    cols[i % n].push(`
    <div class="review-grid-photo" onclick="openReviewLightbox(REVIEWS_ALL_SORTED, ${i})">
      <img src="${src}" alt="รีวิวจากลูกค้า" loading="lazy" decoding="async" onload="rvpFit(this)" onerror="this.closest('.review-grid-photo').style.display='none'">${reviewGridTag(src)}
    </div>`);
  });
  grid.innerHTML = cols.map(c => `<div class="rvp-col">${c.join('')}</div>`).join('');
  if(rvpAnim.on) rvpRegister(grid.querySelectorAll('.review-grid-photo'));
}

/* ---------- อนิเมชั่นหน้ารีวิว (แบบเรียบหรู · ใช้ได้ทั้งมือถือและคอม) ----------
   ใส่ class .rvp-anim ให้ #reviewsPage ตอนเปิดหน้า แล้วให้ IntersectionObserver ค่อยๆ เปิดทีละส่วนเมื่อเลื่อนมาถึง
   - รูปรีวิวเฟดขึ้นไล่ตามลำดับการมองเห็น (บนลงล่าง ซ้ายไปขวา) · ตัวเลขรูปนับขึ้นจาก 0
   - ใช้เฉพาะ transform/opacity เล่นครั้งเดียวต่อชิ้นแล้วเลิกสังเกต (เบาพอสำหรับ 150+ รูป)
   - ข้ามทั้งหมดเมื่อเปิดโหมดลดการเคลื่อนไหว / html.no-anim · เครื่องสเปกต่ำ (anim-lite) เหลือแค่เฟด (ดู CSS)
   ลบบล็อกนี้ + บรรทัด rvpStart()/rvpStop()/rvpRegister() + บล็อก "อนิเมชั่นหน้ารีวิว" ใน style.css เพื่อย้อนกลับ */
const rvpAnim = { on:false, io:null, timer:null, counted:false, raf:0, countTimer:null };
function rvpAnimOk(){
  if(document.documentElement.classList.contains('no-anim')) return false;
  if(!('IntersectionObserver' in window)) return false;
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
function rvpRegister(list){
  if(!rvpAnim.io) return;
  list.forEach(function(el){
    el.classList.add('rvp-rv');
    if(el.classList.contains('review-grid-photo')){
      const img = el.querySelector('img');
      if(img && img.complete && img.naturalWidth) img.classList.add('rvp-ld'); // รูปมาจากแคชแล้ว ไม่ต้องเบลอ
    }
    rvpAnim.io.observe(el);
  });
}
function rvpStart(){
  rvpStop(true);
  const page = document.getElementById('reviewsPage');
  if(!page || !rvpAnimOk()) return;
  rvpAnim.on = true; rvpAnim.counted = false;
  rvpAnim.io = new IntersectionObserver(rvpOnSeen, { root: document.getElementById('reviewsPageScroll'), rootMargin:'0px 0px -6% 0px', threshold:0.06 });
  page.classList.add('rvp-anim');
  page.querySelectorAll('.rvp-trust-list li').forEach(function(li, i){ li.style.setProperty('--d', (i * 110) + 'ms'); });
  rvpRegister(page.querySelectorAll('.rvp-stat-card, .rvp-gallery h3, .rvp-ul, .rvp-trust-list li, .rvp-cta-card'));
}
function rvpOnSeen(entries){
  const seen = entries.filter(function(e){ return e.isIntersecting; });
  if(!seen.length) return;
  // รูปที่โผล่พร้อมกันเรียงจากบนลงล่าง ซ้ายไปขวา แล้วหน่วงทีละนิด → ดูเป็นการไล่ทีละแถว
  seen.sort(function(a, b){
    const ta = Math.round(a.boundingClientRect.top / 12), tb = Math.round(b.boundingClientRect.top / 12);
    return ta - tb || a.boundingClientRect.left - b.boundingClientRect.left;
  });
  let k = 0;
  seen.forEach(function(en){
    const el = en.target;
    rvpAnim.io.unobserve(el);
    let wait = 0;
    if(el.classList.contains('review-grid-photo')){
      wait = Math.min(k++ * 75, 600);
      el.style.setProperty('--d', wait + 'ms');
    } else if(el.style.getPropertyValue('--d')){
      wait = parseInt(el.style.getPropertyValue('--d'), 10) || 0;
    }
    el.classList.add('in');
    if(el.classList.contains('rvp-stat-card')){ el.classList.add('rvp-on'); rvpCountUp(); }
    // เล่นจบแล้วถอด class ออก เพื่อให้ hover/แตะของรูปทำงานปกติ
    setTimeout(function(){ el.classList.remove('rvp-rv', 'in'); el.style.removeProperty('--d'); }, 1200 + wait);
  });
}
function rvpCountUp(){
  const el = document.getElementById('reviewsAllCount');
  if(!el) return;
  const total = REVIEWS_ALL_SORTED.length;
  rvpAnim.counted = true;
  if(document.documentElement.classList.contains('anim-lite') || total < 2){ el.textContent = total.toLocaleString('en-US'); return; }
  const t0 = performance.now() + 320, dur = 1500;
  const step = function(now){
    const p = Math.min(1, Math.max(0, (now - t0) / dur));
    el.textContent = Math.round(total * (1 - Math.pow(1 - p, 3))).toLocaleString('en-US');
    if(p < 1) rvpAnim.raf = requestAnimationFrame(step);
  };
  rvpAnim.raf = requestAnimationFrame(step);
}
function rvpStop(immediate){
  if(rvpAnim.io){ rvpAnim.io.disconnect(); rvpAnim.io = null; }
  cancelAnimationFrame(rvpAnim.raf);
  clearTimeout(rvpAnim.timer);
  rvpAnim.on = false;
  const page = document.getElementById('reviewsPage');
  const clean = function(){
    if(!page) return;
    page.classList.remove('rvp-anim');
    page.querySelectorAll('.rvp-rv, .rvp-on').forEach(function(el){ el.classList.remove('rvp-rv', 'in', 'rvp-on'); el.style.removeProperty('--d'); });
    const c = document.getElementById('reviewsAllCount');
    if(c && REVIEWS_ALL_SORTED.length) c.textContent = REVIEWS_ALL_SORTED.length.toLocaleString('en-US');
  };
  if(immediate) clean(); else rvpAnim.timer = setTimeout(clean, 340); // รอหน้าเฟดออกก่อน ไม่ให้รูปโผล่วาบตอนปิด
}
function openReviewsAll(){
  if(!REVIEWS_ALL_SORTED.length) return;
  const page = document.getElementById('reviewsPage');
  if(!page || page.classList.contains('open')) return;
  stopReviewAutoScroll();
  rvpStart();
  renderReviewsAllGrid();
  page.classList.add('open');
  const sc = document.getElementById('reviewsPageScroll');
  if(sc) sc.scrollTop = 0;
  document.documentElement.classList.add('rv-open'); // ล็อกการเลื่อนของหน้าด้านหลัง (ต้องล็อกที่ <html> เหมือนหน้าสินค้า)
  history.pushState({ reviewsPage:true }, '', '#reviews');
}
function closeReviewsAll(fromPopState){
  const page = document.getElementById('reviewsPage');
  if(!page || !page.classList.contains('open')) return;
  page.classList.remove('open');
  document.documentElement.classList.remove('rv-open');
  if(fromPopState !== true && history.state && history.state.reviewsPage){
    history.back();
  }
  rvpStop(false);
  startReviewAutoScroll();
}
window.addEventListener('popstate', function(){
  const page = document.getElementById('reviewsPage');
  if(page && page.classList.contains('open') && !(history.state && history.state.reviewsPage)){
    closeReviewsAll(true);
  }
});
rvpMQ.addEventListener('change', function(){
  const page = document.getElementById('reviewsPage');
  if(page && page.classList.contains('open')) renderReviewsAllGrid();
});

/* ---------- Lightbox: ดูรูปเต็มจอ เลื่อนซ้าย-ขวาดูรูปถัดไปได้โดยไม่ต้องปิด ----------
   เปิดได้จากทั้งแถบพรีวิวหน้าแรก (REVIEWS) และ grid ดูทั้งหมด (REVIEWS_ALL_SORTED)
   จึงรับ list ที่กำลังดูอยู่เข้ามาด้วย เพื่อให้ปุ่ม/ปัดถัดไปวิ่งอยู่ใน list เดียวกับที่เปิดมา */
let currentLightboxList = [];
let currentLightboxIndex = 0;
function showLightboxImage(){
  const src = currentLightboxList[currentLightboxIndex];
  if(!src) return;
  document.getElementById('reviewLightboxImg').src = src;
  const counter = document.getElementById('reviewLightboxCounter');
  if(counter) counter.textContent = `${currentLightboxIndex + 1} / ${currentLightboxList.length}`;
  const prodBox = document.getElementById('reviewLightboxProd'); // ปุ่ม "ดูสินค้านี้" ของรูปที่ผูกสินค้าไว้
  if(prodBox){
    const prods = reviewProductsOf(src).slice(0, 2);
    prodBox.innerHTML = prods.map(p => `<button type="button" onclick="openProductFromReview(${JSON.stringify(p.id).replace(/"/g, '&quot;')})">ดูสินค้านี้: ${escapeHtmlText(p.name)} ›</button>`).join('');
    prodBox.hidden = !prods.length;
  }
  const showNav = currentLightboxList.length > 1;
  document.querySelectorAll('.review-lightbox-nav').forEach(btn => btn.style.display = showNav ? 'flex' : 'none');
}
function openReviewLightbox(list, i){
  if(!list || !list[i]) return;
  stopReviewAutoScroll();
  currentLightboxList = list;
  currentLightboxIndex = i;
  showLightboxImage();
  document.getElementById('reviewLightbox').classList.add('open');
}
function navReviewLightbox(delta){
  if(!currentLightboxList.length) return;
  currentLightboxIndex = (currentLightboxIndex + delta + currentLightboxList.length) % currentLightboxList.length;
  showLightboxImage();
}
function closeReviewLightbox(){
  document.getElementById('reviewLightbox').classList.remove('open');
  // ถ้าปิด lightbox แล้วยังอยู่ในหน้าต่าง "ดูรีวิวทั้งหมด" ไม่ต้องเลื่อนอัตโนมัติต่อ
  // (openReviewsAll ได้ stopReviewAutoScroll ไว้แล้ว, closeReviewsAll จะ start ให้เองตอนปิดจริง)
  if(!document.getElementById('reviewsPage').classList.contains('open')){
    startReviewAutoScroll();
  }
}
// ปัดซ้าย-ขวาบนรูปเพื่อเลื่อนดูรูปถัดไป (รูปแบบเดียวกับที่ใช้ในแกลเลอรีสินค้า)
(function(){
  let startX = 0, startY = 0;
  const el = document.getElementById('reviewLightboxImg');
  if(!el) return;
  el.addEventListener('touchstart', function(e){
    const t = e.changedTouches[0];
    startX = t.clientX; startY = t.clientY;
  }, {passive:true});
  el.addEventListener('touchend', function(e){
    const t = e.changedTouches[0];
    const dx = t.clientX - startX, dy = t.clientY - startY;
    if(Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5){
      navReviewLightbox(dx < 0 ? 1 : -1);
    }
  }, {passive:true});
})();
// คีย์บอร์ด: Esc ปิด, ลูกศรซ้าย-ขวาเลื่อนรูป (เฉพาะตอน lightbox เปิดอยู่)
document.addEventListener('keydown', function(e){
  const lightboxOpen = document.getElementById('reviewLightbox').classList.contains('open');
  if(e.key === 'Escape'){
    if(lightboxOpen){ closeReviewLightbox(); return; }
    // หน้าสินค้าเปิดทับหน้ารีวิวอยู่ → Esc ปิดแค่หน้าสินค้า (ตัวดักของหน้าสินค้าทำงานเอง)
    if(document.getElementById('reviewsPage').classList.contains('open') && !document.getElementById('productModal').classList.contains('open')){ closeReviewsAll(); return; }
  }
  if(lightboxOpen){
    if(e.key === 'ArrowLeft') navReviewLightbox(-1);
    if(e.key === 'ArrowRight') navReviewLightbox(1);
  }
  const promoOpen = document.getElementById('promoOverlay').classList.contains('open');
  if(promoOpen){
    if(e.key === 'Escape') closePromoPopup();
    if(e.key === 'ArrowLeft') navPromo(-1);
    if(e.key === 'ArrowRight') navPromo(1);
  }
});
loadReviews();

/* ---------- Promo popup: auto-opens on page load ----------
   แก้ไขรายการรูป/ลิงก์ที่ต้องการโปรโมทได้ตรงนี้ — เพิ่ม/ลบ/แก้ path ได้เลย
   ไฟล์ "order process.jpg" อยู่ในโฟลเดอร์ images ตามที่แจ้งไว้ */
const PROMO_SLIDES = [
  { image: 'images/orderprocess.png', alt: 'ขั้นตอนการสั่งซื้อ' }
  // เพิ่มรูปโปรโมชันอื่น ๆ ได้ เช่น:
  // { image: 'images/promo2.jpg', alt: 'โปรโมชันพิเศษ', link: 'https://m.me/yourpage' }
];
let promoIndex = 0;
function renderPromoSlides(){
  const track = document.getElementById('promoTrack');
  const dots = document.getElementById('promoDots');
  if(!track || !dots) return;
  track.innerHTML = PROMO_SLIDES.map(s => {
    const img = `<img src="${s.image}" alt="${s.alt || ''}" width="1080" height="1080" loading="lazy" decoding="async">`;
    return `<div class="promo-slide">${s.link ? `<a href="${s.link}" target="_blank" rel="noopener">${img}</a>` : img}</div>`;
  }).join('');
  dots.innerHTML = PROMO_SLIDES.length > 1
    ? PROMO_SLIDES.map((_, i) => `<span class="promo-dot${i===promoIndex?' active':''}" onclick="event.stopPropagation(); goToPromo(${i});"></span>`).join('')
    : '';
  const nav = document.querySelectorAll('#promoTrackWrap .promo-nav');
  nav.forEach(btn => btn.style.display = PROMO_SLIDES.length > 1 ? 'flex' : 'none');
  updatePromoTrackPosition();
}
function updatePromoTrackPosition(){
  const track = document.getElementById('promoTrack');
  if(!track) return;
  track.style.transform = `translateX(-${promoIndex * 100}%)`;
  document.querySelectorAll('#promoDots .promo-dot').forEach((d,i)=> d.classList.toggle('active', i===promoIndex));
}
function goToPromo(i){
  promoIndex = (i + PROMO_SLIDES.length) % PROMO_SLIDES.length;
  updatePromoTrackPosition();
}
function navPromo(delta){
  if(PROMO_SLIDES.length < 2) return;
  goToPromo(promoIndex + delta);
}
function openPromoPopup(){
  if(!PROMO_SLIDES.length) return;
  promoIndex = 0;
  renderPromoSlides();
  document.getElementById('promoOverlay').classList.add('open');
}
function closePromoPopup(e){
  // ปิดเมื่อกดปุ่ม X หรือคลิกพื้นหลังนอกกล่อง (ไม่ปิดเมื่อคลิกในรูป/การ์ด)
  if(e && e.target !== e.currentTarget) return;
  document.getElementById('promoOverlay').classList.remove('open');
}
// ปัดซ้าย-ขวาเพื่อเลื่อนสไลด์ (รูปแบบเดียวกับแกลเลอรีสินค้า/รีวิว)
(function(){
  let startX = 0, startY = 0;
  const el = document.getElementById('promoTrackWrap');
  if(!el) return;
  el.addEventListener('touchstart', function(ev){
    const t = ev.changedTouches[0];
    startX = t.clientX; startY = t.clientY;
  }, {passive:true});
  el.addEventListener('touchend', function(ev){
    const t = ev.changedTouches[0];
    const dx = t.clientX - startX, dy = t.clientY - startY;
    if(Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5){
      navPromo(dx < 0 ? 1 : -1);
    }
  }, {passive:true});
})();
// เด้งขึ้นทันทีที่เปิดหน้าเว็บ — บนมือถือเด้งแค่ครั้งแรกของแต่ละวัน (เด้งทุกครั้งทำให้ลูกค้าเห็นสินค้าช้าและรำคาญ)
// คอมพิวเตอร์ยังเด้งทุกครั้งเหมือนเดิม
(function(){
  let show = true;
  try{
    if(window.matchMedia('(max-width:859px)').matches){
      const today = new Date().toLocaleDateString('en-CA');
      if(localStorage.getItem('sfb_promo_seen') === today) show = false;
      else localStorage.setItem('sfb_promo_seen', today);
    }
  }catch(e){ show = true; }
  // ปิดป๊อปอัปตอนเปิดเว็บ (ร้านไม่ได้ใช้แล้ว) — อยากให้กลับมาเด้ง ให้ลบ // หน้าบรรทัดล่างนี้ออก
  // SITE_READY.then(() => { if(show) openPromoPopup(); });
})();

/* ---------- แถบเมนูล่าง (มือถือ) ---------- */
const CAT_ICONS = { 'ทั้งหมด':'🌷', 'ช่อดอกไม้':'💐', 'กรอบรูป':'🖼️', 'กระถาง':'🪴', 'อื่นๆ':'🎁' };
// มีตัวกรองหรือคำค้นอะไรเปิดอยู่ไหม
function bnavAnyFilter(){ return filtersAreActive(sidebarState()) || !!searchQuery; }
function bnavRefreshAll(){ renderNav(); renderCatalog(); renderFilterSidebar(); updateFilterBadge(); }
// ล้างทุกอย่าง: ตัวกรองทั้งหมด + คำค้น (วาดรายการใหม่รอบเดียว)
function bnavClearAll(){
  searchQuery = '';
  const input = document.getElementById('searchInput'); if(input) input.value = '';
  const clearBtn = document.getElementById('searchClearBtn'); if(clearBtn) clearBtn.style.display = 'none';
  scrollSpyCat = 'ทั้งหมด';
  clearSidebarFilters();
}
// "หน้าแรก" = กลับสู่หน้าตั้งต้นจริงๆ: ล้างตัวกรอง/คำค้นทั้งหมดแล้วเลื่อนขึ้นบนสุด
function bnavHome(){
  if(bnavAnyFilter()) bnavClearAll();
  window.scrollTo({ top:0, behavior:'smooth' });
}
// พร้อมส่ง / รายการโปรด จากแถบล่าง: เปิดแล้วเลื่อนไปเห็นผลลัพธ์ทันที
function bnavToggle(which){
  const on = which === 'ready' ? !showReadyOnly : !showFavoritesOnly;
  if(which === 'ready') toggleReadyOnly(on); else toggleFavoritesOnly(on);
  if(on) scrollToCatalogTop();
}
// ชิปตัวกรองที่ใช้อยู่ [key, ข้อความ]
function bnavChipList(){
  const c = [];
  if(searchQuery) c.push(['search', '🔍 “' + searchQuery + '”']);
  if(activeCats.size > 0) c.push(['cat', [...activeCats][0]]);
  if(activeOccasions.size > 0){
    const o = [...activeOccasions];
    c.push(['occasion', o.length <= 2 ? o.join(', ') : o.length + ' โอกาส']);
  }
  if(activeTones.size > 0){
    const t = [...activeTones];
    c.push(['tone', 'โทน' + (t.length <= 2 ? t.join(', ') : t.length + ' สี')]);
  }
  if(showReadyOnly) c.push(['ready', '⚡ พร้อมส่ง']);
  if(showFavoritesOnly) c.push(['fav', '♥ รายการโปรด']);
  if(customPriceMin !== PRICE_SLIDER_MIN || customPriceMax !== PRICE_SLIDER_MAX){
    const lo = customPriceMin, hi = customPriceMax;
    c.push(['price', hi >= PRICE_SLIDER_MAX ? '฿' + lo + ' ขึ้นไป' : (lo <= PRICE_SLIDER_MIN ? 'ไม่เกิน ฿' + hi : '฿' + lo + '–' + hi)]);
  }
  if(activeSortOrder !== 'none') c.push(['sort', activeSortOrder === 'sold' ? 'ขายดี' : (activeSortOrder === 'asc' ? 'ราคา ต่ำ→สูง' : 'ราคา สูง→ต่ำ')]);
  if(activeSizes.size > 0) c.push(['sizes', 'ขนาด ' + [...activeSizes].join(', ')]);
  if(activeFlowerTypes.size > 0){
    const f = [...activeFlowerTypes];
    c.push(['flower', f.length <= 2 ? f.join(', ') : f.length + ' ชนิดดอกไม้']);
  }
  if(showAllVariantsSplit) c.push(['split', 'แยกทุกแบบ']);
  return c;
}
function bnavRemoveChip(k){
  switch(k){
    case 'all': bnavClearAll(); break;
    case 'search': clearSearch(); break;
    case 'cat': scrollSpyCat = 'ทั้งหมด'; clearCategorySelection(); break;
    case 'ready': toggleReadyOnly(false); break;
    case 'fav': toggleFavoritesOnly(false); break;
    case 'price': customPriceMin = PRICE_SLIDER_MIN; customPriceMax = PRICE_SLIDER_MAX; bnavRefreshAll(); break;
    case 'sort': activeSortOrder = 'none'; bnavRefreshAll(); break;
    case 'sizes': activeSizes = new Set(); bnavRefreshAll(); break;
    case 'flower': activeFlowerTypes = new Set(); bnavRefreshAll(); break;
    case 'occasion': activeOccasions = new Set(); bnavRefreshAll(); break;
    case 'tone': activeTones = new Set(); bnavRefreshAll(); break;
    case 'split': toggleAllVariantsSplit(false); break;
  }
}
(function(){
  const box = document.getElementById('bnavChips');
  if(box) box.addEventListener('click', function(e){
    const btn = e.target.closest('[data-k]');
    if(btn) bnavRemoveChip(btn.dataset.k);
  });
  // ไฮไลต์ "หน้าแรก" เมื่ออยู่บนสุดและไม่มีตัวกรอง
  let raf = 0;
  window.addEventListener('scroll', function(){
    if(raf) return;
    raf = requestAnimationFrame(function(){ raf = 0; bnavSyncHome(); });
  }, { passive:true });
})();
function bnavSyncHome(){
  const home = document.getElementById('bnavHome');
  if(home) home.classList.toggle('active', window.scrollY < 120 && !bnavAnyFilter());
}
// อัปเดตสถานะทุกช่องในแถบล่างให้ตรงกับตัวกรองจริง (เรียกจาก renderNav / updateFilterBadge / updateCartUI)
function updateBottomNav(){
  syncMenuBadge();
  // ชิปตัวกรองที่ใช้อยู่ (วาดใหม่เฉพาะตอนเนื้อหาเปลี่ยน) — กดชิปเพื่อเอาตัวกรองนั้นออก
  const box = document.getElementById('bnavChips');
  if(box){
    const chips = bnavChipList();
    const html = chips.map(function(c){ return '<button type="button" class="bnav-chip" data-k="' + c[0] + '" aria-label="เอาตัวกรองนี้ออก: ' + escapeHtml(c[1]) + '">' + escapeHtml(c[1]) + ' <i aria-hidden="true">✕</i></button>'; }).join('') +
      (chips.length > 1 ? '<button type="button" class="bnav-chip-clear" data-k="all">ล้างทั้งหมด</button>' : '');
    if(box.dataset.sig !== html){ box.innerHTML = html; box.dataset.sig = html; }
    box.hidden = chips.length === 0;
    document.documentElement.classList.toggle('has-chips', chips.length > 0);
  }
  bnavSyncHome();
}

/* กันหน้าเว็บโยกซ้าย-ขวา: ถ้าหน้าถูกลากไปด้านข้างด้วยเหตุใดก็ตาม ให้ดีดกลับมาที่ซ้ายสุดทันที */
window.addEventListener('scroll', function(){
  if(window.scrollX !== 0) window.scrollTo(0, window.scrollY);
}, { passive:true });

/* ---------- มือถือ: ปุ่ม ☰ เปิดแผงตัวกรองสินค้า — เลขบนปุ่มบอกจำนวนตัวกรองที่ใช้อยู่ ---------- */
function brandTap(){
  if(window.matchMedia('(max-width:859px)').matches) bnavHome();
  else if(typeof dtHome === 'function') dtHome(); // คอม: กดโลโก้ = หน้าแรก
}
function syncMenuBadge(){
  const b = document.getElementById('menuBadge');
  if(!b) return;
  const fc = document.getElementById('filterCount');
  const n = fc && !fc.hidden ? fc.textContent : '';
  b.textContent = n; b.hidden = !n;
}


/* =========================================================
   เมนูหลักส่วนหัว (จอคอม ≥860px เท่านั้น — มือถือซ่อนด้วย CSS ไม่กระทบ)
   หน้าแรก = ล้างตัวกรอง+กลับบนสุด · สินค้า = ทุกแบบรวมเป็นกริดเดียว · ราคา = 5 โซนราคา
   ชนิดดอกไม้ = กรองเฉพาะชนิดนั้น · รีวิวจากลูกค้า = เปิดรูปรีวิวทั้งหมด
   วิธีการสั่งซื้อ / ติดต่อเรา = หน้าต่าง "กำลังปรับปรุงข้อมูล" (รอใส่ข้อมูลจริง)
   ลบบล็อกนี้ + #dtNav ใน index.html + บล็อก "เมนูหลักส่วนหัวคอม" ท้าย style.css เพื่อย้อนกลับ
   ========================================================= */
// ล้างตัวกรอง/คำค้นทั้งหมด แล้วตั้งค่าเฉพาะที่เมนูต้องการ จากนั้นวาดใหม่และเลื่อนไปรายการสินค้า
function dtApply(setter, scrollToList, browse){
  dtBrowse = browse !== false;
  searchQuery = '';
  const input = document.getElementById('searchInput'); if(input) input.value = '';
  const clearBtn = document.getElementById('searchClearBtn'); if(clearBtn) clearBtn.style.display = 'none';
  activeCats = new Set();
  customPriceMin = PRICE_SLIDER_MIN;
  customPriceMax = PRICE_SLIDER_MAX;
  activeSortOrder = 'none';
  showReadyOnly = false;
  showFavoritesOnly = false;
  showAllVariantsSplit = false;
  dtFlatAll = false;
  activeSizes = new Set();
  activeFlowerTypes = new Set();
  activeTones = new Set();
  activeOccasions = new Set();
  scrollSpyCat = 'ทั้งหมด';
  if(setter) setter();
  renderNav();
  renderCatalog();
  renderFilterSidebar();
  updateFilterBadge();
  if(scrollToList) scrollToCatalogTop();
}
function dtHome(){
  dtApply(null, false, false);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function dtAllProducts(){
  dtApply(() => { showAllVariantsSplit = true; dtFlatAll = true; }, true);
}
function dtPrice(min, max){
  dtApply(() => { customPriceMin = min; customPriceMax = max; }, true);
}
function dtCat(cat, size){
  dtApply(() => {
    activeCats = new Set([cat]);
    if(size) activeSizes = new Set([size]);
  }, true);
}
function dtFlower(t){
  dtApply(() => { activeFlowerTypes = new Set([t]); }, true);
}
function dtOccasion(i){
  dtApply(() => { if(OCCASIONS[i]) activeOccasions = new Set([OCCASIONS[i]]); showAllVariantsSplit = true; dtFlatAll = true; }, true); // แยกทุกสี/ทุกแบบเป็นการ์ดเหมือนเมนู "สินค้า"
}
function dtTone(i){
  dtApply(() => { if(TONES[i]) activeTones = new Set([TONES[i]]); showAllVariantsSplit = true; dtFlatAll = true; }, true); // แยกทุกสี/ทุกแบบเป็นการ์ดเหมือนเมนู "สินค้า"
}
// เรียงเมนูหลักคอมตามที่ตั้งไว้ที่หลังบ้าน (ย้าย element เดิมทั้งก้อน ไม่สร้างใหม่ จึงไม่กระทบตัวฟังเหตุการณ์)
function applyDtMenuOrder(){
  const nav = document.getElementById('dtNav');
  if(!nav) return;
  const sig = MENU_ORDER.join('|');
  if(nav.dataset.order === sig) return;
  MENU_ORDER.forEach(k => {
    const el = nav.querySelector(':scope > [data-key="' + k + '"]');
    if(el) nav.appendChild(el);
  });
  nav.dataset.order = sig;
}
function dtOpenInfo(title){
  const m = document.getElementById('dtInfoModal');
  const o = document.getElementById('dtInfoOverlay');
  const h = document.getElementById('dtInfoTitle');
  if(!m || !o || !h) return;
  h.textContent = title;
  const isContact = title === 'ติดต่อเรา';
  const isHow = title === 'วิธีการสั่งซื้อ';
  const txt = document.getElementById('dtInfoText'), ct = document.getElementById('dtContact'), hw = document.getElementById('dtHow');
  if(txt) txt.hidden = isContact || isHow;
  if(ct) ct.hidden = !isContact;
  if(hw) hw.hidden = !isHow;
  m.classList.toggle('wide', isHow);
  if(hw) hw.scrollTop = 0;
  o.classList.add('show');
  m.classList.add('open');
}
function dtCloseInfo(){
  const m = document.getElementById('dtInfoModal');
  const o = document.getElementById('dtInfoOverlay');
  if(m) m.classList.remove('open');
  if(o) o.classList.remove('show');
}
// ไฮไลต์เมนูตามตัวกรองที่ใช้อยู่ + วาดรายชื่อชนิดดอกไม้ (เฉพาะชนิดที่มีสินค้าจริง) ใหม่เมื่อรายการเปลี่ยน
function syncDtNav(){
  const nav = document.getElementById('dtNav');
  if(!nav) return;
  applyDtMenuOrder();
  const none = activeCats.size === 0 && activeFlowerTypes.size === 0 && activeSizes.size === 0
    && activeTones.size === 0 && activeOccasions.size === 0
    && customPriceMin === PRICE_SLIDER_MIN && customPriceMax === PRICE_SLIDER_MAX
    && activeSortOrder === 'none' && !showReadyOnly && !showFavoritesOnly && !showAllVariantsSplit && !searchQuery;
  if(!none) dtBrowse = true; // มีตัวกรองใช้งานอยู่ (เช่นกดไทล์หมวด) = แสดงแถบตัวกรอง
  const layout = document.querySelector('.catalog-layout');
  if(layout) layout.classList.toggle('dt-browse', dtBrowse);
  const mark = (el, on) => { if(el) el.classList.toggle('active', !!on); };
  mark(nav.querySelector('[data-key="home"]'), none);
  mark(nav.querySelector('.dt-item[data-key="all"] > .dt-link'), (dtFlatAll && showAllVariantsSplit && activeTones.size === 0 && activeOccasions.size === 0) || activeCats.size > 0);
  // สินค้า: เมนูย่อย หมวด → ขนาด (วาดใหม่เมื่อรายการหมวด/ขนาดเปลี่ยน เช่น หลังโหลดจากหลังบ้าน)
  const prodSub = document.getElementById('dtProdSub');
  if(prodSub){
    const cats = CATS.slice(1);
    const sig = cats.map(c => c + ':' + (CATEGORY_SIZES[c] || []).join(',')).join('|');
    if(prodSub.dataset.sig !== sig){
      prodSub.innerHTML = `<button type="button" role="menuitem" data-act="all">ทั้งหมด</button>` + cats.map(c => {
        const sizes = (CATEGORY_SIZES[c] || []).filter(x => x !== 'ทั้งหมด');
        const fly = sizes.length
          ? `<div class="dt-fly" role="menu">${sizes.map(x => `<button type="button" role="menuitem" data-act="size" data-cat="${escapeHtml(c)}" data-s="${escapeHtml(x)}">${escapeHtml(x)}</button>`).join('')}</div>`
          : '';
        return `<div class="dt-row${sizes.length ? ' has-fly' : ''}"><button type="button" role="menuitem" data-act="cat" data-cat="${escapeHtml(c)}">${escapeHtml(c)}${sizes.length ? '<span class="dt-arrow" aria-hidden="true"></span>' : ''}</button>${fly}</div>`;
      }).join('');
      prodSub.dataset.sig = sig;
    }
    prodSub.querySelectorAll('[data-act="cat"]').forEach(b => mark(b, activeCats.size === 1 && activeCats.has(b.dataset.cat) && activeSizes.size === 0));
    prodSub.querySelectorAll('[data-act="size"]').forEach(b => mark(b, activeCats.size === 1 && activeCats.has(b.dataset.cat) && activeSizes.has(b.dataset.s)));
  }
  // ราคา: ปุ่มย่อยที่ตรงช่วงที่เลือกอยู่
  const priceOn = customPriceMin !== PRICE_SLIDER_MIN || customPriceMax !== PRICE_SLIDER_MAX;
  nav.querySelectorAll('[data-act="price"]').forEach(b => {
    mark(b, priceOn && Number(b.dataset.min) === customPriceMin && Number(b.dataset.max) === customPriceMax);
  });
  mark(nav.querySelector('.dt-item[data-key="price"] > .dt-link'), priceOn);
  // โอกาสพิเศษ / โทนสี (ซ่อนทั้งเมนูถ้ายังไม่มีสินค้าติดค่านั้นเลย)
  [['dtOccItem','dtOccSub',occasionsInUse,OCCASIONS,'occasion',activeOccasions,false],['dtToneItem','dtToneSub',tonesInUse,TONES,'tone',activeTones,true]].forEach(([itemId, subId, getList, full, act, activeSet, dot]) => {
    const it = document.getElementById(itemId), sb = document.getElementById(subId);
    if(!it || !sb) return;
    const list = getList();
    it.hidden = list.length === 0;
    const sg = list.join('|');
    if(sb.dataset.sig !== sg){
      sb.innerHTML = list.map(t => `<button type="button" role="menuitem" data-act="${act}" data-i="${full.indexOf(t)}" data-t="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('');
      sb.dataset.sig = sg;
    }
    sb.querySelectorAll('[data-act="' + act + '"]').forEach(b => mark(b, activeSet.has(b.dataset.t)));
    mark(it.querySelector(':scope > .dt-link'), activeSet.size > 0);
  });
  // ชนิดดอกไม้
  const item = document.getElementById('dtFlowerItem');
  const sub = document.getElementById('dtFlowerSub');
  if(item && sub){
    const types = (typeof flowerTypesInScope === 'function') ? flowerTypesInScope(null) : [];
    item.hidden = types.length === 0;
    const sig = types.join('|');
    if(sub.dataset.sig !== sig){
      sub.innerHTML = types.map(t => `<button type="button" role="menuitem" data-act="flower" data-t="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('');
      sub.dataset.sig = sig;
    }
    sub.querySelectorAll('[data-act="flower"]').forEach(b => mark(b, activeFlowerTypes.has(b.dataset.t)));
    mark(item.querySelector(':scope > .dt-link'), activeFlowerTypes.size > 0);
  }
}
(function initDtNav(){
  const nav = document.getElementById('dtNav');
  if(!nav) return;
  nav.addEventListener('click', function(e){
    const b = e.target.closest('[data-act]');
    if(!b) return;
    const act = b.dataset.act;
    if(act === 'home') dtHome();
    else if(act === 'all') dtAllProducts();
    else if(act === 'cat') dtCat(b.dataset.cat);
    else if(act === 'size') dtCat(b.dataset.cat, b.dataset.s);
    else if(act === 'price') dtPrice(Number(b.dataset.min), Number(b.dataset.max));
    else if(act === 'flower') dtFlower(b.dataset.t);
    else if(act === 'occasion') dtOccasion(Number(b.dataset.i));
    else if(act === 'tone') dtTone(Number(b.dataset.i));
    else if(act === 'reviews') openReviewsAll();
    else if(act === 'info') dtOpenInfo(b.dataset.title || '');
    // เมนูย่อยค้างเปิดอยู่ใต้เมาส์หลังกด → ซ่อนไว้จนกว่าเมาส์จะออก
    const it = b.closest('.dt-item');
    if(it){
      it.classList.add('dt-shut');
      it.addEventListener('mouseleave', () => it.classList.remove('dt-shut'), { once: true });
      if(document.activeElement && document.activeElement.blur) document.activeElement.blur();
    }
  });
  const ov = document.getElementById('dtInfoOverlay');
  const cl = document.getElementById('dtInfoClose');
  if(ov) ov.addEventListener('click', dtCloseInfo);
  if(cl) cl.addEventListener('click', dtCloseInfo);
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape') dtCloseInfo(); });
  syncDtNav();
})();


/* =========================================================
   ตารางรีวิวหน้าแรก (จอคอม): 2 แถว × 6 คอลัมน์ รูป 1:1 อยู่กลางหน้า
   สลับรูปทีละช่อง ทุก ~4 วินาที ด้วยการเฟดช้าๆ (ไม่เลื่อน ไม่กระพริบทั้งแถว ไม่เอารูปที่โชว์อยู่มาซ้ำ)
   หยุดเมื่อเมาส์วางบนตาราง / แท็บถูกซ่อน / เปิดรูปรีวิวหรือหน้าต่างรีวิวทั้งหมดอยู่ / ตั้งลดการเคลื่อนไหว
   ========================================================= */
const DT_RV_COUNT = 12;
const DT_RV_MIN_MS = 3800, DT_RV_MAX_MS = 5200;
let dtRvShown = [];   // ดัชนีใน REVIEWS ของรูปที่โชว์อยู่ในแต่ละช่อง
let dtRvPtr = 0;      // ตัวชี้รูปถัดไปที่จะหมุนเข้ามา
let dtRvTimer = null;
let dtRvLastSlot = -1;
let dtRvHover = false;
function dtRvDesktop(){ return window.matchMedia('(min-width:860px)').matches; }
function dtRvCanSwap(){
  if(!dtRvDesktop() || document.hidden || dtRvHover) return false;
  if(document.documentElement.classList.contains('no-anim') || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const open = id => { const e = document.getElementById(id); return !!(e && e.classList.contains('open')); };
  return !(open('reviewLightbox') || open('reviewsPage'));
}
function dtRvPickNext(){
  const len = REVIEWS.length;
  for(let k = 0; k < len; k++){
    const idx = dtRvPtr % len; dtRvPtr++;
    if(!dtRvShown.includes(idx)) return idx;
  }
  return -1;
}
// เปลี่ยนรูปในช่อง: วางรูปใหม่ซ้อนด้านบนแล้วเฟดเข้า เสร็จแล้วค่อยเอารูปเก่าออก (ไม่มีจังหวะว่างหรือกะพริบ)
function dtRvApply(slot, idx){
  const grid = document.getElementById('reviewsGridDt');
  const tile = grid && grid.children[slot];
  if(!tile) return;
  const old = tile.querySelector('.rv-img');
  const img = document.createElement('img');
  img.className = 'rv-img rv-in';
  img.alt = 'รีวิวจากลูกค้า'; img.width = 400; img.height = 400; img.decoding = 'async';
  img.src = REVIEWS[idx];
  tile.appendChild(img);
  void img.offsetWidth; // ให้ opacity:0 ถูกวาดก่อน แล้วค่อยเฟดเข้า
  img.classList.add('show');
  dtRvShown[slot] = idx;
  setTimeout(() => { if(old && old.parentNode) old.remove(); img.classList.remove('rv-in', 'show'); }, 1400);
}
function dtRvSwapOnce(){
  if(REVIEWS.length <= dtRvShown.length) return; // รูปไม่เกินจำนวนช่อง = ไม่มีรูปใหม่ให้หมุนเข้า
  let slot;
  do { slot = Math.floor(Math.random() * dtRvShown.length); } while(slot === dtRvLastSlot && dtRvShown.length > 1);
  const idx = dtRvPickNext();
  if(idx < 0) return;
  const pre = new Image();
  pre.onload = () => { dtRvLastSlot = slot; dtRvApply(slot, idx); };
  pre.onerror = () => {}; // รูปเสีย: ข้ามไป รอบหน้าลองรูปถัดไป
  pre.src = REVIEWS[idx];
}
function dtRvSchedule(){
  clearTimeout(dtRvTimer);
  dtRvTimer = setTimeout(() => {
    if(dtRvCanSwap()) dtRvSwapOnce();
    dtRvSchedule();
  }, DT_RV_MIN_MS + Math.random() * (DT_RV_MAX_MS - DT_RV_MIN_MS));
}
function dtOpenReviewTile(slot){
  if(dtRvShown[slot] === undefined) return;
  openReviewLightbox(REVIEWS, dtRvShown[slot]);
}
function dtRenderReviewGrid(){
  const el = document.getElementById('reviewsGridDt');
  if(!el) return;
  const n = Math.min(DT_RV_COUNT, REVIEWS.length);
  dtRvShown = []; for(let i = 0; i < n; i++) dtRvShown.push(i);
  dtRvPtr = n; dtRvLastSlot = -1;
  el.innerHTML = dtRvShown.map((ri, slot) =>
    `<button type="button" class="rv-tile" onclick="dtOpenReviewTile(${slot})" aria-label="ดูรูปรีวิวจากลูกค้า">` +
    `<img class="rv-img" src="${REVIEWS[ri]}" alt="รีวิวจากลูกค้า" width="400" height="400" loading="lazy" decoding="async" onerror="this.closest('.rv-tile').style.visibility='hidden'">` +
    `</button>`).join('');
  if(!el.dataset.bound){
    el.dataset.bound = '1';
    el.addEventListener('mouseenter', () => { dtRvHover = true; });
    el.addEventListener('mouseleave', () => { dtRvHover = false; });
  }
  dtRvSchedule();
}

/* =========================================================
   แบนเนอร์จอคอม (ใต้เมนู เหนือรีวิว): ซ้าย = ข้อความ · ขวา = รูปสินค้า + รูปรีวิวของสินค้านั้น
   เฟดสลับทุก ~5.5 วินาที พร้อมซูมเข้าช้าๆ (ไม่แพน ไม่เด้ง) · มือถือซ่อน (CSS) ไม่ทำงาน
   ข้อมูลมาจากสินค้า + ป้ายสินค้าของรูปรีวิวในหลังบ้านที่มีอยู่แล้ว ไม่ต้องอัปโหลดรูปเพิ่ม
   ลบบล็อกนี้ + #dtHero ใน index.html + บล็อก .dt-hero ท้าย style.css + เรียก dtHeroInit() 2 จุดเพื่อย้อนกลับ
   ========================================================= */
const DT_HERO_MAX = 6, DT_HERO_MIN = 5, DT_HERO_MS = 5500, DT_HERO_FADE = 1500;
let dtHeroSlides = [], dtHeroIdx = 0, dtHeroTimer = null, dtHeroSig = '';
function dtHeroProductSrc(p){
  if(hasNewOptions(p)){
    const l = initialPhotosOf(p);
    if(l.length) return l[0];
  }
  const pools = [p].concat(p.colors || [], p.sizes || [], p.variants || []);
  for(const o of pools){ const l = photosOf(o); if(l.length) return l[0]; }
  return null;
}
function dtHeroPick(){
  const withImg = PRODUCTS.map(p => ({ p, src: dtHeroProductSrc(p) })).filter(x => x.src);
  const withRv = shuffle(withImg.map(x => Object.assign({}, x, { rv: reviewPhotosOf(x.p) })).filter(x => x.rv.length)).slice(0, DT_HERO_MAX);
  if(withRv.length < DT_HERO_MIN){
    const ids = new Set(withRv.map(x => x.p.id));
    const more = shuffle(withImg.filter(x => !ids.has(x.p.id))).slice(0, DT_HERO_MIN - withRv.length).map(x => Object.assign({}, x, { rv: [] }));
    return withRv.concat(more);
  }
  return withRv;
}
function dtHeroShow(i){
  const slides = document.querySelectorAll('#dtHeroSlides .dt-hero-slide');
  if(!slides.length) return;
  const next = (i + slides.length) % slides.length;
  const cur = slides[dtHeroIdx];
  if(cur && next !== dtHeroIdx){
    cur.classList.remove('on'); cur.classList.add('out'); // .out = ค้างขนาดซูมไว้ระหว่างเฟดออก ไม่กระตุกกลับ
    setTimeout(() => cur.classList.remove('out'), DT_HERO_FADE + 150);
  }
  dtHeroIdx = next;
  slides[next].classList.remove('out'); slides[next].classList.add('on');
  document.querySelectorAll('#dtHeroRvs > .dt-hero-rvg').forEach((r, k) => r.classList.toggle('on', k === next));
}
function dtHeroSchedule(){
  clearTimeout(dtHeroTimer);
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('no-anim')) return;
  dtHeroTimer = setTimeout(() => {
    if(!document.hidden && !hcarAway) dtHeroShow(dtHeroIdx + 1); // ระหว่างโชว์รูปแบนเนอร์ที่อัปโหลด ไม่ต้องสลับสินค้าในแบนเนอร์เดิมเปลืองเครื่อง
    dtHeroSchedule();
  }, DT_HERO_MS);
}
function dtHeroInit(){
  const root = document.getElementById('dtHero');
  const box = document.getElementById('dtHeroSlides');
  if(!root || !box || !PRODUCTS.length) return;
  dtHeroSlides = dtHeroPick();
  if(!dtHeroSlides.length) return;
  const sig = dtHeroSlides.map(x => x.p.id).join(',');
  if(sig === dtHeroSig && box.children.length) return; // รายการเดิม ไม่ต้องสร้างใหม่ (กันสไลด์รีเซ็ต)
  dtHeroSig = sig; dtHeroIdx = 0;
  box.innerHTML = dtHeroSlides.map((x, i) =>
    `<div class="dt-hero-slide" data-pid="${escapeHtmlText(x.p.id)}" onclick="openProductModal('${escapeHtmlText(x.p.id)}')">` +
      `<img class="dt-hero-img" src="${x.src}" alt="${escapeHtmlText(x.p.name)}" width="800" height="800" ${i ? 'loading="lazy" ' : 'fetchpriority="high" '}decoding="async">` +
      `<span class="dt-hero-name">${escapeHtmlText(x.p.name)}</span>` +
    `</div>`).join('');
  const rvBox = document.getElementById('dtHeroRvs');
  if(rvBox) rvBox.innerHTML = dtHeroSlides.map(x => x.rv.length
    ? `<div class="dt-hero-rvg">` + x.rv.slice(0, 3).map((src, k) =>
        `<div class="dt-hero-rv rv-${'abc'[k]}"><img src="${src}" alt="รีวิวจากลูกค้า" width="300" height="300" loading="lazy" decoding="async" onerror="this.parentNode.remove()"></div>`).join('') + `</div>`
    : `<div class="dt-hero-rvg dt-hero-rv-none"></div>`).join('');
  root.hidden = false;
  dtHeroShow(0);
  dtHeroSchedule();
}
/* =========================================================
   แบนเนอร์รูปที่อัปโหลดจากหลังบ้าน (แต่งหน้าร้าน › แบนเนอร์) — เลื่อนอัตโนมัติ
   สไลด์ที่ 1 = แบนเนอร์เดิม (#dtHero: ข้อความ + รูปสินค้า + รีวิว) เสมอ ไม่ถูกแก้/ซ่อน/ลบ
   สไลด์ถัดไป = รูปที่อัปโหลด วางซ้อนทับแบนเนอร์เดิมในกรอบเดียวกัน (ความสูงคงที่ตามแบนเนอร์เดิม · รูปตัดขอบแบบ cover)
   ค่าเก็บใน siteJson.banner = { on, sec, slides:[{ src, link, on }] }
   ปิดสวิตช์ / ไม่มีรูปที่เปิดอยู่ / ไม่เคยตั้งค่า → ไม่สร้างอะไร หน้าร้านเหมือนเดิมทุกอย่าง
   ลิงก์รับเฉพาะ https:// เปิดแท็บใหม่ · ไม่มีลิงก์ = กดแล้วไม่เกิดอะไร
   ย้อนกลับ: ลบบล็อกนี้ + #heroCar ใน index.html + บล็อก .hcar ใน style.css + เรียก hcarInit() ใน applySiteSettings
   ========================================================= */
var hcarList = [], hcarIdx = 0, hcarTimer = null, hcarSig = '', hcarMs = 5000, hcarAway = false, hcarHover = false, hcarTone = [];
function hcarReadCfg(){
  const b = SITE_CFG && SITE_CFG.banner;
  if(!b || typeof b !== 'object' || b.on === false || !Array.isArray(b.slides)) return { list: [], ms: 5000 };
  const safeLink = u => { u = String(u || '').trim(); return /^https:\/\/[^\s"'<>\\]+$/i.test(u) ? u : ''; };
  const list = b.slides.filter(x => x && x.on !== false).map(x => ({ src: siteSafeSrc(x.src), link: safeLink(x.link) })).filter(x => x.src);
  const sec = Math.min(30, Math.max(2, Math.round(Number(b.sec)) || 5));
  return { list, ms: sec * 1000 };
}
/* วัดความสว่างของแถบบนสุดของรูป (ส่วนที่อยู่ใต้เมนูโปร่งใส) เพื่อเลือกสีตัวอักษรเมนูอัตโนมัติ (จอคอมเท่านั้น)
   สว่าง → ตัวอักษรชมพูเดิม · เข้ม → ตัวอักษรขาว · อ่านพิกเซลไม่ได้ (CORS) → ชมพู + เฉดขาวจางๆ ที่ขอบบนรูป
   เกณฑ์ 0.455 = จุดที่ตัวอักษรขาวกับชมพูอ่านได้ชัดพอๆ กัน (คำนวณจากค่าความสว่างแบบ WCAG) */
function hcarMeasure(src){
  return new Promise(res => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try{
        const hero = document.getElementById('dtHero');
        const W = (hero && hero.clientWidth) || window.innerWidth;
        const H = (hero && hero.clientHeight) || Math.round(W / 2.4);
        const sc = Math.max(W / im.naturalWidth, H / im.naturalHeight);             // cover
        const sw = Math.min(im.naturalWidth, W / sc);
        const sx = Math.max(0, (im.naturalWidth - sw) / 2), sy = Math.max(0, (im.naturalHeight - H / sc) / 2);
        const sh = Math.min(im.naturalHeight - sy, 68 / sc);                          // 68px = ความสูงแถบเมนู
        const cw = 64, ch = Math.max(4, Math.round(cw * sh / sw));
        const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
        const cx = cv.getContext('2d', { willReadFrequently:true });
        cx.fillStyle = '#FCEEF2'; cx.fillRect(0, 0, cw, ch);                          // รูปโปร่งใสจะเห็นพื้นชมพูอ่อนด้านหลัง
        cx.drawImage(im, sx, sy, sw, sh, 0, 0, cw, ch);
        const d = cx.getImageData(0, 0, cw, ch).data;
        const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
        let sum = 0, n = 0;
        for(let k = 0; k < d.length; k += 4){ sum += 0.2126 * lin(d[k]) + 0.7152 * lin(d[k + 1]) + 0.0722 * lin(d[k + 2]); n++; }
        res(n && sum / n < 0.455 ? 'dark' : (n ? 'light' : 'unk'));
      }catch(_){ res('unk'); }
    };
    im.onerror = () => res('unk');
    im.src = src;
  });
}
function hcarApplyTone(){
  const t = hcarIdx > 0 ? (hcarTone[hcarIdx - 1] || 'unk') : 'light';
  document.documentElement.classList.toggle('hcar-tone-dark', t === 'dark');
}
function hcarMeasureAll(){
  if(!hcarList.length || !window.matchMedia('(min-width:860px)').matches) return;
  const sig = hcarSig;
  hcarList.forEach((x, i) => hcarMeasure(x.src).then(t => {
    if(sig !== hcarSig) return;                 // ตั้งค่าใหม่ไปแล้ว ทิ้งผลเก่า
    hcarTone[i] = t;
    const el = document.querySelectorAll('#heroCarSlides .hcar-slide')[i];
    if(el){ el.classList.remove('tone-dark', 'tone-light', 'tone-unk'); el.classList.add('tone-' + t); }
    if(hcarIdx === i + 1) hcarApplyTone();
  }));
}
function hcarShow(i){
  const root = document.getElementById('heroCar');
  if(!root || root.hidden) return;
  const total = hcarList.length + 1;           // +1 = แบนเนอร์เดิม (ลำดับ 0)
  i = ((i % total) + total) % total;
  hcarIdx = i;
  root.querySelectorAll('.hcar-slide').forEach((el, k) => el.classList.toggle('on', k === i - 1));
  root.querySelectorAll('.hcar-dot').forEach((el, k) => { el.classList.toggle('on', k === i); if(k === i) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current'); });
  hcarAway = i > 0;
  document.documentElement.classList.toggle('hcar-up', hcarAway);
  hcarApplyTone();                                                   // สลับสีตัวอักษรเมนูตามความสว่างของรูปที่โชว์อยู่
  if(window.sfbBarUpdate) window.sfbBarUpdate();
}
function hcarSchedule(){
  clearTimeout(hcarTimer);
  if(!hcarList.length) return;
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('no-anim')) return; // ผู้ใช้ลดแอนิเมชัน: ไม่เลื่อนเอง ใช้จุด/ปัดแทน
  hcarTimer = setTimeout(() => {
    if(!document.hidden && !hcarHover) hcarShow(hcarIdx + 1);
    hcarSchedule();
  }, hcarMs);
}
function hcarInit(){
  const root = document.getElementById('heroCar');
  const box = document.getElementById('heroCarSlides');
  const dots = document.getElementById('heroCarDots');
  if(!root || !box || !dots) return;
  const cfg = hcarReadCfg();
  const sig = cfg.ms + '|' + JSON.stringify(cfg.list);
  if(sig === hcarSig) return;                  // ค่าเดิม ไม่ต้องสร้างใหม่ (กันสไลด์รีเซ็ตเวลาโหลดข้อมูลซ้ำ)
  hcarSig = sig; hcarList = cfg.list; hcarMs = cfg.ms;
  clearTimeout(hcarTimer);
  hcarIdx = 0; hcarAway = false; hcarTone = [];
  document.documentElement.classList.remove('hcar-up', 'hcar-tone-dark');
  if(!hcarList.length){
    root.hidden = true; box.innerHTML = ''; dots.innerHTML = '';
    if(window.sfbBarUpdate) window.sfbBarUpdate();
    return;
  }
  box.innerHTML = hcarList.map((x, i) => {
    const img = `<img src="${escapeHtmlText(x.src)}" alt="แบนเนอร์ ${i + 1}" ${i ? 'loading="lazy" ' : ''}decoding="async" draggable="false">`;
    return x.link
      ? `<a class="hcar-slide tone-unk has-link" href="${escapeHtmlText(x.link)}" target="_blank" rel="noopener noreferrer">${img}</a>`
      : `<div class="hcar-slide tone-unk">${img}</div>`;
  }).join('');
  dots.innerHTML = Array.from({ length: hcarList.length + 1 }, (_, k) =>
    `<button type="button" class="hcar-dot${k ? '' : ' on'}" data-k="${k}" aria-label="${k ? 'แบนเนอร์ ' + k : 'แบนเนอร์หลัก'}"></button>`).join('');
  root.hidden = false;
  hcarShow(0);
  hcarSchedule();
  hcarMeasureAll();
}
(function hcarEvents(){
  const hero = document.getElementById('dtHero');
  const dots = document.getElementById('heroCarDots');
  if(!hero || !dots) return;
  dots.addEventListener('click', e => {
    const b = e.target.closest('.hcar-dot'); if(!b) return;
    hcarShow(+b.dataset.k); hcarSchedule();
  });
  // ย่อ/ขยายหน้าต่าง → กรอบรูปเปลี่ยน ส่วนที่อยู่ใต้เมนูเปลี่ยน วัดความสว่างใหม่
  let rzT = null;
  window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(hcarMeasureAll, 300); });
  // ชี้เมาส์ค้างบนแบนเนอร์ → หยุดเลื่อนชั่วคราว
  hero.addEventListener('mouseenter', () => { hcarHover = true; });
  hero.addEventListener('mouseleave', () => { hcarHover = false; });
  // ปัดซ้าย/ขวาบนมือถือ (เลื่อนหน้าแนวตั้งยังทำงานปกติ)
  let sx = 0, sy = 0, tracking = false;
  hero.addEventListener('touchstart', e => {
    if(!hcarList.length || e.touches.length !== 1){ tracking = false; return; }
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; tracking = true;
  }, { passive:true });
  hero.addEventListener('touchend', e => {
    if(!tracking) return; tracking = false;
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if(Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5){ hcarShow(hcarIdx + (dx < 0 ? 1 : -1)); hcarSchedule(); }
  }, { passive:true });
})();
/* ---------- เมนูบนโปร่งใสตอนอยู่บนแบนเนอร์ (จอคอม) ----------
   โปร่งใส (.bar-clear) เมื่ออยู่บนสุด (เลื่อนไม่เกิน 10px) และแบนเนอร์ยังอยู่ใต้แถบ
   เลื่อนลง หรือแบนเนอร์ซ่อน/เลื่อนพ้นแถบ → พื้นขาวตามปกติ · มือถือไม่ทำงาน
   ย้อนกลับ: ลบบล็อกนี้ (ไม่ใส่คลาสก็เป็นพื้นขาวเหมือนเดิม) */
(function sfbBarOverHero(){
  const bar = document.getElementById('searchCartBar');
  const hero = document.getElementById('dtHero');
  if(!bar || !hero) return;
  const mq = window.matchMedia('(min-width:860px)');
  let ticking = false;
  function update(){
    ticking = false;
    let clear = false;
    if(mq.matches && !hero.hidden && hero.offsetHeight > 0){
      clear = (window.pageYOffset || 0) <= 10 && hero.getBoundingClientRect().bottom > bar.offsetHeight;
    }
    bar.classList.toggle('bar-clear', clear);
  }
  function req(){ if(!ticking){ ticking = true; requestAnimationFrame(update); } }
  window.sfbBarUpdate = req;
  window.addEventListener('scroll', req, { passive:true });
  window.addEventListener('resize', req);
  if('ResizeObserver' in window) new ResizeObserver(req).observe(hero);
  new MutationObserver(req).observe(hero, { attributes:true, attributeFilter:['hidden'] });
  update();
})();

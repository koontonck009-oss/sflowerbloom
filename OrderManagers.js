/* =========================================================
   S.Flower Bloom — ระบบข้อมูลออเดอร์
   ตัวแทน "Firebase" สำหรับระบบออเดอร์ (รอบ 3 ช่วง 4ก) — ทำให้ OrderManagers.js
   ทำงานบน Supabase ได้โดยไม่ต้องแก้โค้ดในไฟล์นั้นเลย

   ส่วนนี้ทำงานก่อนหน้าจอจัดการออเดอร์ และสร้างตัวแปร global "firebase"
   ที่มีหน้าตา API เหมือนเดิม (firestore / auth / batch / runTransaction / onSnapshot)
   แต่ข้างหลังอ่าน-เขียนตาราง orders / transactions ใน Supabase — ไม่มีการเชื่อมต่อ Firebase จริงอีกแล้ว

   - ล็อกอิน: Supabase Auth (อีเมลแอดมินเดียวกับรอบ 2)
   - อัปเดตสดข้ามเครื่อง: Supabase Realtime
   - แคชในเครื่อง (IndexedDB): เปิดครั้งถัดไปเห็นออเดอร์ทันที แล้วโหลดเฉพาะที่เปลี่ยน
   - รูปแนบออเดอร์: ตอนบันทึก รูปใหม่ (base64) จะถูกอัปโหลดเข้า bucket private "order-photos"
     แล้วเก็บแค่พาธ ตอนแสดงจะขอลิงก์ชั่วคราว (signed URL) ให้เอง ไฟล์ที่ไม่มีออเดอร์ไหนใช้แล้วจะถูกลบ
   ========================================================= */
(function () {
    'use strict';
    if (window.__sfbOrdersShim) return; // กันโหลดซ้ำ

    if (!window.supabase || !window.supabase.createClient) {
        alert('โหลดไลบรารี Supabase ไม่สำเร็จ (เช็กอินเทอร์เน็ต แล้วรีเฟรชหน้า)');
        return;
    }

    const sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, storageKey: 'sfb-orders-auth' }
    });

    /* ---------- เครื่องมือเล็กๆ ---------- */
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // ก๊อปแบบลึก (สตริงไม่ถูกก๊อป จึงเร็ว แม้ออเดอร์มีรูป base64)
    function clone(v) {
        if (v === null || typeof v !== 'object') return v;
        if (Array.isArray(v)) return v.map(clone);
        const o = {};
        for (const k in v) o[k] = clone(v[k]);
        return o;
    }
    // ตัดค่า undefined ทิ้ง, NaN/Infinity → null, Date → ข้อความ ISO
    function clean(v) {
        if (v === undefined) return undefined;
        if (v === null) return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        if (typeof v !== 'object') return v;
        if (v instanceof Date) return v.toISOString();
        if (Array.isArray(v)) return v.map((x) => { const c = clean(x); return c === undefined ? null : c; });
        const o = {};
        Object.keys(v).forEach((k) => { const c = clean(v[k]); if (c !== undefined) o[k] = c; });
        return o;
    }
    // รวม patch เข้ากับเอกสารเดิม (เหมือน Firestore update: รองรับ increment / delete / คีย์แบบ a.b)
    function applyPatch(base, patch) {
        const out = clone(base || {});
        Object.keys(patch || {}).forEach((k) => {
            const v = patch[k];
            const path = k.split('.');
            let cur = out;
            for (let i = 0; i < path.length - 1; i++) {
                if (!cur[path[i]] || typeof cur[path[i]] !== 'object') cur[path[i]] = {};
                cur = cur[path[i]];
            }
            const last = path[path.length - 1];
            if (v && v.__sfb === 'inc') cur[last] = (Number(cur[last]) || 0) + v.n;
            else if (v && v.__sfb === 'del') delete cur[last];
            else { const c = clean(v); if (c === undefined) delete cur[last]; else cur[last] = c; }
        });
        return out;
    }
    function wrapErr(e) {
        const err = new Error(e && e.message ? e.message : String(e));
        const c = e && e.code, st = (e && (e.status || Number(e.statusCode))) || 0;
        if (c === '42501' || c === 'PGRST301' || c === 'PGRST303' || st === 401 || st === 403) err.code = 'permission-denied';
        else if (c === 'not-found') err.code = 'not-found';
        else if (c === 'aborted') err.code = 'aborted';
        else err.code = 'unavailable';
        err.cause = e;
        return err;
    }

    /* ---------- รูปแนบออเดอร์ (Supabase Storage แบบ private) ---------- */
    const PHOTO_BUCKET = 'order-photos';
    const PHOTO_PREFIX = 'sbstorage:';        // สิ่งที่เก็บในออเดอร์ = sbstorage:<พาธไฟล์>
    const SIGN_TTL = 7 * 24 * 3600;           // อายุลิงก์ชั่วคราว (วินาที)
    const SIGN_REFRESH_MS = 12 * 3600 * 1000; // เหลือน้อยกว่านี้ → ขอลิงก์ใหม่
    const SIGNED_RE = /\/storage\/v1\/object\/sign\/order-photos\/([^?#]+)/;
    const signed = new Map();                 // พาธ → { url, exp }
    const badSign = new Map();                // พาธที่ขอลิงก์ไม่ได้ (ไฟล์หาย) → เวลาที่ลอง
    const uploaded = new Map();               // ลายนิ้วมือรูป base64 → พาธ (กันอัปโหลดซ้ำ)

    function fnv(s) {
        let h = 0x811c9dc5;
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
        return h.toString(36);
    }
    // แปลง url ของรูปทุกช่องในออเดอร์ (images[] และ imageUrl เดิม) ด้วยฟังก์ชัน fn
    function mapPhotoUrls(d, fn) {
        if (!d || typeof d !== 'object') return d;
        if (Array.isArray(d.images)) {
            d.images = d.images.map((im) => (typeof im === 'string' ? fn(im)
                : (im && typeof im.url === 'string' ? Object.assign(im, { url: fn(im.url) }) : im)));
        }
        if (typeof d.imageUrl === 'string') d.imageUrl = fn(d.imageUrl);
        return d;
    }
    function pathsIn(data) {
        const out = [];
        if (!data || typeof data !== 'object') return out;
        const add = (u) => { if (typeof u === 'string' && u.startsWith(PHOTO_PREFIX)) out.push(u.slice(PHOTO_PREFIX.length)); };
        if (Array.isArray(data.images)) data.images.forEach((im) => add(typeof im === 'string' ? im : (im && im.url)));
        add(data.imageUrl);
        return out;
    }
    // ข้อมูลที่ส่งให้แอป: พาธ → ลิงก์ชั่วคราว (ถ้ายังไม่มีลิงก์ คงพาธเดิมไว้ กันข้อมูลหายถ้าผู้ใช้กดบันทึกตอนนั้น)
    function outData(data) {
        return mapPhotoUrls(clone(data), (u) => {
            if (u.startsWith(PHOTO_PREFIX)) { const s = signed.get(u.slice(PHOTO_PREFIX.length)); return s ? s.url : u; }
            return u;
        });
    }
    async function uploadPhoto(dataUrl) {
        const key = dataUrl.length + ':' + fnv(dataUrl);
        if (uploaded.has(key)) return uploaded.get(key);
        const m = /^data:(image\/[\w.+-]+);base64,/i.exec(dataUrl);
        const type = m ? m[1].toLowerCase() : 'image/jpeg';
        const ext = type.indexOf('png') >= 0 ? 'png' : type.indexOf('webp') >= 0 ? 'webp' : 'jpg';
        const blob = await (await fetch(dataUrl)).blob();
        const rnd = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID()
            : (Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
        const path = new Date().toISOString().slice(0, 7) + '/' + rnd + '.' + ext;
        const { error } = await sb.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: type, upsert: false, cacheControl: '3600' });
        if (error) throw wrapErr(error);
        uploaded.set(key, path);
        return path;
    }
    // ก่อนเขียนลงฐานข้อมูล: รูปใหม่ (base64) → อัปโหลด / ลิงก์ชั่วคราวเดิม → แปลงกลับเป็นพาธ
    async function storeUrl(u) {
        if (typeof u !== 'string') return u;
        if (/^data:image\//i.test(u)) return PHOTO_PREFIX + await uploadPhoto(u);
        const m = SIGNED_RE.exec(u);
        if (m) { try { return PHOTO_PREFIX + decodeURIComponent(m[1]); } catch (e) { return u; } }
        return u;
    }
    async function prepWrite(data) {
        const d = clean(data) || {};
        if (Array.isArray(d.images)) {
            for (let i = 0; i < d.images.length; i++) {
                const im = d.images[i];
                if (typeof im === 'string') d.images[i] = await storeUrl(im);
                else if (im && typeof im.url === 'string') im.url = await storeUrl(im.url);
            }
        }
        if (typeof d.imageUrl === 'string') d.imageUrl = await storeUrl(d.imageUrl);
        return d;
    }
    function missingSigned(st) {
        const need = new Set(), now = Date.now();
        st.map.forEach((v) => pathsIn(v.data).forEach((p) => {
            const s = signed.get(p);
            if ((!s || s.exp - now < SIGN_REFRESH_MS) && !(badSign.get(p) > now - 5 * 60 * 1000)) need.add(p);
        }));
        return Array.from(need);
    }
    async function signPaths(paths) {
        for (let i = 0; i < paths.length; i += 50) {
            const part = paths.slice(i, i + 50);
            const { data, error } = await sb.storage.from(PHOTO_BUCKET).createSignedUrls(part, SIGN_TTL);
            if (error) throw error;
            (data || []).forEach((d) => {
                if (d && d.signedUrl && d.path) { signed.set(d.path, { url: d.signedUrl, exp: Date.now() + SIGN_TTL * 1000 }); badSign.delete(d.path); }
                else if (d && d.path) badSign.set(d.path, Date.now());
            });
        }
    }
    function referenced(name, path) {
        const st = T[name];
        if (!st) return false;
        for (const v of st.map.values()) { if (pathsIn(v.data).indexOf(path) >= 0) return true; }
        return false;
    }
    // ลบไฟล์รูปที่เลิกใช้ (รูปที่ถูกเอาออก / ออเดอร์ที่ถูกลบ) — เว้นแต่ออเดอร์อื่นยังใช้ไฟล์เดียวกันอยู่ (เช่น ออเดอร์ที่คัดลอกมา)
    async function dropUnused(name, prevData, nextData) {
        if (name !== 'orders') return;
        const st = T[name];
        if (!st || !st.loaded) return; // ยังโหลดออเดอร์ไม่ครบ ไม่เสี่ยงลบ
        const keep = new Set(pathsIn(nextData));
        const gone = Array.from(new Set(pathsIn(prevData))).filter((p) => !keep.has(p) && !referenced(name, p));
        if (!gone.length) return;
        try {
            const { error } = await sb.storage.from(PHOTO_BUCKET).remove(gone);
            if (error) throw error;
            gone.forEach((p) => signed.delete(p));
            uploaded.forEach((path, key) => { if (gone.indexOf(path) >= 0) uploaded.delete(key); }); // กันนำพาธของไฟล์ที่ลบไปแล้วมาใช้ซ้ำ
        } catch (e) { console.warn('ลบไฟล์รูปไม่สำเร็จ (ไม่กระทบออเดอร์):', e); }
    }

    /* ---------- แคชในเครื่อง (IndexedDB) ---------- */
    function idb() {
        return new Promise((res, rej) => {
            try {
                const r = indexedDB.open('sfb-orders-cache', 1);
                r.onupgradeneeded = () => r.result.createObjectStore('kv');
                r.onsuccess = () => res(r.result);
                r.onerror = () => rej(r.error);
            } catch (e) { rej(e); }
        });
    }
    const cacheKey = (name) => name + '@' + String(window.SUPABASE_URL || '');
    async function cacheGet(k) {
        try {
            const db = await idb();
            return await new Promise((res) => {
                const q = db.transaction('kv').objectStore('kv').get(k);
                q.onsuccess = () => res(q.result || null);
                q.onerror = () => res(null);
            });
        } catch (e) { return null; }
    }
    async function cacheSet(k, v) {
        try {
            const db = await idb();
            await new Promise((res) => {
                const t = db.transaction('kv', 'readwrite');
                t.objectStore('kv').put(v, k);
                t.oncomplete = res; t.onerror = res; t.onabort = res;
            });
        } catch (e) { /* ไม่มีแคชก็ยังใช้งานได้ */ }
    }

    /* ---------- สถานะต่อ 1 ตาราง ---------- */
    const T = {};
    function tstate(name) {
        return T[name] || (T[name] = {
            name, map: new Map(), listeners: new Set(),
            started: false, ready: false, loaded: false, ch: null, wasSub: false,
            lastSync: 0, syncing: null, saveT: null
        });
    }
    function snap(st, fromCache) {
        const ids = Array.from(st.map.keys()).sort();
        const docs = ids.map((id) => {
            const v = st.map.get(id);
            return { id, exists: true, ref: docRef(st.name, id), data: () => outData(v.data) };
        });
        // empty เป็น false เสมอ: กันโค้ดเดิมที่ "ใส่ออเดอร์ตัวอย่างอัตโนมัติเมื่อฐานข้อมูลว่าง" ไม่ให้เขียนข้อมูลปลอมลงฐานจริง
        return { docs, size: docs.length, empty: false, metadata: { fromCache: !!fromCache, hasPendingWrites: false }, forEach: (f) => docs.forEach(f) };
    }
    function emitNow(st, fromCache) {
        st.listeners.forEach((l) => { try { l.cb(snap(st, fromCache && !st.loaded)); } catch (e) { console.error(e); } });
    }
    function emit(st, fromCache) {
        if (!st.ready) return;
        const need = missingSigned(st);
        if (!need.length) { emitNow(st, fromCache); return; }
        if (fromCache) {
            // ของในเครื่อง: โชว์ออเดอร์ทันที ไม่รอขอลิงก์รูป แล้วค่อยขอลิงก์ตามหลังและส่งให้แอปอีกรอบ (รูปที่ยังไม่มีลิงก์จะโผล่ตามมา)
            emitNow(st, true);
            st.signP = signPaths(need)
                .catch((e) => console.warn('ขอลิงก์รูปไม่สำเร็จ:', e))
                .then(() => { st.signP = null; emitNow(st, true); saveCache(st); });
            return;
        }
        // มีรูปที่ยังไม่มีลิงก์ชั่วคราว → ขอลิงก์ก่อนแล้วค่อยส่งข้อมูลให้แอป (ถ้าขอไม่ได้ก็ส่งไปก่อน)
        // ถ้ากำลังขอลิงก์จากรอบแคชอยู่ ให้รอรอบนั้นก่อน แล้วขอเฉพาะที่ยังขาด (ไม่ยิงซ้ำ)
        (st.signP || Promise.resolve())
            .then(() => { const n2 = missingSigned(st); return n2.length ? signPaths(n2) : null; })
            .catch((e) => console.warn('ขอลิงก์รูปไม่สำเร็จ:', e))
            .then(() => { emitNow(st, fromCache); saveCache(st); });
    }
    // ลิงก์รูปชั่วคราวที่ยังใช้ได้อีกนาน ของแถวในตารางนี้ — เก็บลงแคชด้วย เปิดวันถัดไปรูปจะขึ้นเลยโดยไม่ต้องขอใหม่
    function signedFor(st) {
        const out = [], seen = new Set(), now = Date.now();
        st.map.forEach((v) => pathsIn(v.data).forEach((p) => {
            if (seen.has(p)) return;
            seen.add(p);
            const s = signed.get(p);
            if (s && s.url && s.exp - now > SIGN_REFRESH_MS) out.push([p, s]);
        }));
        return out;
    }
    function saveCache(st) {
        clearTimeout(st.saveT);
        st.saveT = setTimeout(() => cacheSet(cacheKey(st.name), { at: Date.now(), rows: Array.from(st.map.entries()), signed: signedFor(st) }), 800);
    }

    /* ---------- อ่านจาก Supabase ---------- */
    async function fetchIndex(name) {
        const out = [];
        for (let from = 0; ; from += 1000) {
            const { data, error } = await sb.from(name).select('id,updated_at').order('id').range(from, from + 999);
            if (error) throw error;
            out.push(...data);
            if (data.length < 1000) break;
        }
        return out;
    }
    async function fetchRows(name, ids) {
        const out = [];
        for (let i = 0; i < ids.length; i += 8) {
            const { data, error } = await sb.from(name).select('id,data,updated_at').in('id', ids.slice(i, i + 8));
            if (error) throw error;
            out.push(...data);
        }
        return out;
    }
    async function fetchRow(name, id) {
        const { data, error } = await sb.from(name).select('id,data,updated_at').eq('id', id).maybeSingle();
        if (error) throw wrapErr(error);
        return data || null;
    }
    // ซิงก์แบบประหยัด: ดึงรายการ id + เวลาแก้ไขก่อน แล้วโหลดเฉพาะแถวที่ใหม่/เปลี่ยน และลบที่หายไป
    function sync(st) {
        if (st.syncing) return st.syncing;
        st.syncing = (async () => {
            try {
                const idx = await fetchIndex(st.name);
                const seen = new Set(), need = [];
                idx.forEach((r) => {
                    seen.add(r.id);
                    const c = st.map.get(r.id);
                    if (!c || c.updated_at !== r.updated_at) need.push(r.id);
                });
                Array.from(st.map.keys()).forEach((id) => { if (!seen.has(id)) st.map.delete(id); });
                const rows = await fetchRows(st.name, need);
                rows.forEach((r) => st.map.set(r.id, { data: r.data, updated_at: r.updated_at }));
                st.loaded = true; st.ready = true; st.lastSync = Date.now();
                emit(st, false);
                saveCache(st);
            } finally { st.syncing = null; }
        })();
        return st.syncing;
    }

    /* ---------- อัปเดตสด (Realtime) ---------- */
    function onChange(st, p) {
        try {
            if (p.eventType === 'DELETE') {
                const id = p.old && p.old.id;
                if (id !== undefined && st.map.delete(id)) { emit(st, false); saveCache(st); }
                return;
            }
            const n = p.new || {};
            if (n.id === undefined) { sync(st).catch(() => {}); return; }
            const c = st.map.get(n.id);
            if (c && c.updated_at === n.updated_at) return; // เสียงสะท้อนของสิ่งที่เราเพิ่งเขียนเอง
            if (n.data === undefined || (p.errors && p.errors.length)) {
                // แถวใหญ่เกินที่ Realtime ส่งมาให้ได้ → ดึงแถวนั้นเอง
                fetchRow(st.name, n.id).then((r) => {
                    if (r) { st.map.set(r.id, { data: r.data, updated_at: r.updated_at }); emit(st, false); saveCache(st); }
                }).catch(() => {});
                return;
            }
            st.map.set(n.id, { data: n.data, updated_at: n.updated_at });
            emit(st, false); saveCache(st);
        } catch (e) { console.error(e); }
    }
    function startRealtime(st) {
        try {
            st.ch = sb.channel('sfb-' + st.name)
                .on('postgres_changes', { event: '*', schema: 'public', table: st.name }, (p) => onChange(st, p))
                .subscribe((status) => {
                    if (status === 'SUBSCRIBED') {
                        if (st.wasSub) sync(st).catch(() => {}); // เชื่อมต่อใหม่หลังหลุด → เก็บตกสิ่งที่พลาดไป
                        st.wasSub = true;
                    }
                });
        } catch (e) { console.warn('เปิดอัปเดตสดไม่ได้ (ยังใช้งานได้ แต่ต้องรีเฟรชเพื่อเห็นของเครื่องอื่น):', e); }
    }
    async function startTable(st) {
        const cached = await cacheGet(cacheKey(st.name));
        if (cached && Array.isArray(cached.rows) && cached.rows.length && !st.loaded) {
            if (Array.isArray(cached.signed)) {
                const now = Date.now();
                cached.signed.forEach((e) => {
                    const p = e && e[0], s = e && e[1];
                    if (typeof p === 'string' && s && s.url && s.exp - now > SIGN_REFRESH_MS && !signed.has(p)) signed.set(p, s);
                });
            }
            cached.rows.forEach((r) => st.map.set(r[0], r[1]));
            st.ready = true;
            emit(st, true); // โชว์ของในเครื่องก่อน แล้วค่อยอัปเดตจากเซิร์ฟเวอร์
        }
        try { await sync(st); }
        catch (e) {
            console.warn('โหลดข้อมูล ' + st.name + ' จาก Supabase ไม่สำเร็จ:', e);
            if (!st.ready) st.listeners.forEach((l) => { if (l.errCb) { try { l.errCb(wrapErr(e)); } catch (x) { console.error(x); } } });
        }
        startRealtime(st);
    }
    function onSnapshot(name, cb, errCb) {
        const st = tstate(name);
        const l = { cb, errCb };
        st.listeners.add(l);
        if (st.ready) { try { cb(snap(st, !st.loaded)); } catch (e) { console.error(e); } }
        if (!st.started) { st.started = true; startTable(st); }
        return () => st.listeners.delete(l);
    }

    /* ---------- เขียนลง Supabase ---------- */
    function localPut(name, id, data, ts) {
        const st = tstate(name);
        st.map.set(id, { data, updated_at: ts || null });
        emit(st, false); saveCache(st);
    }
    function localDel(name, id) {
        const st = tstate(name);
        if (st.map.delete(id)) { emit(st, false); saveCache(st); }
    }
    function docSnap(name, id, row) {
        return { id, exists: !!row, ref: docRef(name, id), data: () => (row ? outData(row.data) : undefined) };
    }
    async function getDoc(name, id) {
        if (name !== 'orders' && name !== 'transactions') return docSnap(name, id, null); // เช่น catalog (ไม่ได้ใช้ในโหมดนี้)
        return docSnap(name, id, await fetchRow(name, id));
    }
    async function setDoc(name, id, data, opts) {
        const prev = T[name] && T[name].map.get(id);
        if (opts && opts.merge) {
            const row = await fetchRow(name, id);
            data = applyPatch(row ? row.data : {}, data);
        } else {
            data = clean(data) || {};
        }
        data = await prepWrite(data);
        const { data: res, error } = await sb.from(name).upsert({ id, data }, { onConflict: 'id' }).select('id,updated_at');
        if (error) throw wrapErr(error);
        localPut(name, id, data, res && res[0] && res[0].updated_at);
        await dropUnused(name, prev && prev.data, data);
    }
    async function updateDoc(name, id, patch) {
        for (let i = 0; i < 6; i++) {
            const row = await fetchRow(name, id);
            if (!row) { const e = new Error('ไม่พบเอกสาร ' + name + '/' + id); e.code = 'not-found'; throw wrapErr(e); }
            const next = await prepWrite(applyPatch(row.data, patch));
            // เขียนได้ก็ต่อเมื่อแถวยังไม่ถูกเครื่องอื่นแก้ระหว่างนี้ (กันทับกัน)
            const { data: res, error } = await sb.from(name).update({ data: next }).eq('id', id).eq('updated_at', row.updated_at).select('id,updated_at');
            if (error) throw wrapErr(error);
            if (res && res.length) { localPut(name, id, next, res[0].updated_at); await dropUnused(name, row.data, next); return; }
            await sleep(60 * (i + 1));
        }
        const e = new Error('write-conflict'); e.code = 'aborted'; throw wrapErr(e);
    }
    async function deleteDoc(name, id) {
        const prev = T[name] && T[name].map.get(id);
        const { error } = await sb.from(name).delete().eq('id', id);
        if (error) throw wrapErr(error);
        localDel(name, id);
        await dropUnused(name, prev && prev.data, null);
    }
    function docRef(name, id) {
        return {
            __sfbRef: true, id, path: name + '/' + id, name,
            get: () => getDoc(name, id),
            set: (d, o) => setDoc(name, id, d, o),
            update: (p) => updateDoc(name, id, p),
            delete: () => deleteDoc(name, id)
        };
    }
    function chunkBySize(rows, maxRows, maxBytes) {
        const chunks = []; let cur = [], size = 0;
        rows.forEach((r) => {
            const s = JSON.stringify(r).length;
            if (cur.length && (cur.length >= maxRows || size + s > maxBytes)) { chunks.push(cur); cur = []; size = 0; }
            cur.push(r); size += s;
        });
        if (cur.length) chunks.push(cur);
        return chunks;
    }
    async function upsertRows(name, rows) {
        for (const ch of chunkBySize(rows, 100, 2 * 1024 * 1024)) {
            const { data: res, error } = await sb.from(name).upsert(ch, { onConflict: 'id' }).select('id,updated_at');
            if (error) throw wrapErr(error);
            const ts = new Map((res || []).map((r) => [r.id, r.updated_at]));
            for (const r of ch) {
                const prev = tstate(name).map.get(r.id);
                localPut(name, r.id, r.data, ts.get(r.id));
                await dropUnused(name, prev && prev.data, r.data);
            }
        }
    }
    function batch() {
        const ops = [];
        const b = {
            set(r, d, o) { ops.push({ t: 'set', r, d, o }); return b; },
            update(r, p) { ops.push({ t: 'update', r, p }); return b; },
            delete(r) { ops.push({ t: 'del', r }); return b; },
            async commit() {
                const by = {};
                ops.forEach((op) => { (by[op.r.name] = by[op.r.name] || { set: [], update: [], del: [] })[op.t].push(op); });
                for (const name of Object.keys(by)) {
                    const g = by[name];
                    // set
                    const sets = [];
                    for (const op of g.set) {
                        if (op.o && op.o.merge) { await setDoc(name, op.r.id, op.d, op.o); continue; }
                        sets.push({ id: op.r.id, data: await prepWrite(op.d) });
                    }
                    if (sets.length) await upsertRows(name, sets);
                    // update: อ่านแถวเดิมเป็นก้อน → รวม patch → เขียนกลับ
                    if (g.update.length) {
                        const ids = g.update.map((op) => op.r.id);
                        let fetched;
                        try { fetched = await fetchRows(name, ids); } catch (e) { throw wrapErr(e); }
                        const rows = new Map(fetched.map((r) => [r.id, r]));
                        const out = [];
                        for (const op of g.update) {
                            const row = rows.get(op.r.id);
                            if (!row) { console.warn('ข้าม (ไม่พบเอกสาร):', name, op.r.id); continue; }
                            out.push({ id: op.r.id, data: await prepWrite(applyPatch(row.data, op.p)) });
                        }
                        if (out.length) await upsertRows(name, out);
                    }
                    // delete
                    const dids = g.del.map((op) => op.r.id);
                    for (let i = 0; i < dids.length; i += 100) {
                        const part = dids.slice(i, i + 100);
                        const prevs = part.map((id) => T[name] && T[name].map.get(id));
                        const { error } = await sb.from(name).delete().in('id', part);
                        if (error) throw wrapErr(error);
                        part.forEach((id) => localDel(name, id));
                        for (const pv of prevs) await dropUnused(name, pv && pv.data, null);
                    }
                }
            }
        };
        return b;
    }
    // ธุรกรรม: อ่าน → คำนวณ → เขียนแบบมีเงื่อนไขเวลาแก้ไข ถ้าแถวถูกเครื่องอื่นแก้ก่อนก็วนทำใหม่
    async function runTransaction(fn) {
        for (let attempt = 0; attempt < 6; attempt++) {
            const reads = new Map(), writes = [];
            const key = (r) => r.path;
            const tx = {
                async get(r) { const row = await fetchRow(r.name, r.id); reads.set(key(r), row); return docSnap(r.name, r.id, row); },
                update(r, p) { writes.push({ t: 'update', r, p }); return tx; },
                set(r, d, o) { writes.push({ t: 'set', r, d, o }); return tx; },
                delete(r) { writes.push({ t: 'del', r }); return tx; }
            };
            const result = await fn(tx);
            let conflict = false;
            for (const w of writes) {
                const name = w.r.name, id = w.r.id;
                if (w.t === 'del') { await deleteDoc(name, id); continue; }
                if (w.t === 'set') { await setDoc(name, id, w.d, w.o); continue; }
                let row = reads.get(key(w.r));
                if (row === undefined) row = await fetchRow(name, id);
                if (!row) { const e = new Error('ไม่พบเอกสาร ' + name + '/' + id); e.code = 'not-found'; throw wrapErr(e); }
                const next = await prepWrite(applyPatch(row.data, w.p));
                const { data: res, error } = await sb.from(name).update({ data: next }).eq('id', id).eq('updated_at', row.updated_at).select('id,updated_at');
                if (error) throw wrapErr(error);
                if (!res || !res.length) { conflict = true; break; }
                localPut(name, id, next, res[0].updated_at);
                await dropUnused(name, row.data, next);
            }
            if (!conflict) return result;
            await sleep(80 * (attempt + 1));
        }
        const e = new Error('write-conflict'); e.code = 'aborted'; throw wrapErr(e);
    }

    /* ---------- ล็อกอิน (แทน Firebase Auth) ---------- */
    let curUser = null;
    const auth = {
        get currentUser() { return curUser; },
        async signInWithEmailAndPassword(email, password) {
            let r;
            try { r = await sb.auth.signInWithPassword({ email, password }); }
            catch (e) { const er = new Error(e && e.message ? e.message : 'network'); er.code = 'auth/network-request-failed'; throw er; }
            if (r.error) {
                const er = new Error(r.error.message || 'login failed');
                const c = String(r.error.code || ''), st = r.error.status;
                if (c === 'invalid_credentials' || st === 400) er.code = 'auth/invalid-credential';
                else if (st === 429 || /rate_limit/.test(c)) er.code = 'auth/too-many-requests';
                else er.code = 'auth/unknown';
                throw er;
            }
            return { user: curUser };
        },
        async signOut() { await sb.auth.signOut(); },
        onAuthStateChanged(cb) {
            let last;
            const push = (sess) => {
                const uid = sess && sess.user ? sess.user.id : null;
                if (uid === last) return; // เหตุการณ์ซ้ำ (เช่น กลับมาที่แท็บ) ไม่ต้องแจ้งซ้ำ
                last = uid;
                curUser = uid ? { uid, email: sess.user.email || '' } : null;
                cb(curUser);
            };
            sb.auth.getSession().then((r) => push(r && r.data ? r.data.session : null)).catch(() => push(null));
            sb.auth.onAuthStateChange((ev, sess) => { if (ev !== 'INITIAL_SESSION') push(sess); });
        }
    };

    /* ---------- ประกอบเป็น "firebase" ตัวปลอมให้ OrderManagers.js ใช้ ---------- */
    const db = {
        collection(name) { return { doc: (id) => docRef(name, id), onSnapshot: (cb, errCb) => onSnapshot(name, cb, errCb) }; },
        batch, runTransaction,
        settings() {}, enablePersistence() { return Promise.resolve(); }
    };
    const firestoreFn = function () { return db; };
    firestoreFn.FieldValue = {
        increment: (n) => ({ __sfb: 'inc', n: Number(n) || 0 }),
        delete: () => ({ __sfb: 'del' }),
        serverTimestamp: () => new Date().toISOString()
    };
    window.firebase = { initializeApp() {}, firestore: firestoreFn, auth: () => auth };
    window.__sfbOrdersShim = { sb, T };

    /* ---------- เก็บตกตอนกลับมาที่แท็บ / เน็ตกลับมา ---------- */
    function resyncAll(force) {
        Object.keys(T).forEach((k) => {
            const st = T[k];
            if (st.started && st.ready && missingSigned(st).length) emit(st, false); // ต่ออายุลิงก์รูปที่ใกล้หมด
            if (st.started && (force || Date.now() - st.lastSync > 30000)) sync(st).catch(() => {});
        });
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resyncAll(false); });
    }
    window.addEventListener('online', () => resyncAll(true));

    console.info('[OrderData] ระบบออเดอร์ใช้ Supabase');
})();

// ฐานข้อมูลของระบบนี้คือ Supabase — ผ่านตัวแทน window.firebase ที่ ส่วนข้อมูลออเดอร์ด้านบน สร้างไว้ (ไม่ได้เชื่อม Firebase จริง)
        const db = firebase.firestore();
        // แคชข้อมูลไว้ในเครื่อง: เปิดครั้งถัดไปแสดงออเดอร์ทันทีจากเครื่อง แล้วดึงเฉพาะส่วนที่เปลี่ยนจากเซิร์ฟเวอร์ (ทำโดย ส่วนข้อมูลออเดอร์ด้านบน)
        // (ต้องเรียกก่อนใช้ฐานข้อมูลอย่างอื่น) ถ้าเบราว์เซอร์ไม่รองรับ จะทำงานแบบเดิมโดยไม่แคช
        try {
            db.settings({ cacheSizeBytes: 200 * 1024 * 1024 });
            db.enablePersistence({ synchronizeTabs: true })
                .catch((err) => console.warn('Offline cache unavailable:', err && err.code));
        } catch (err) {
            console.warn('Offline cache setup failed:', err);
        }
        const auth = firebase.auth();

        // Login screen accepts a plain "admin" id, but the real password check happens
        // on Supabase's servers (via this fixed account), not in this file's JS —
        // so the password is never sitting in readable page source.
        const ADMIN_LOGIN_EMAIL = 'admin@sflowerbloom.local';

        const { createApp, ref, reactive, computed, onMounted, nextTick, watch } = Vue;

        createApp({
            setup() {
                const orders = ref([]);
                const searchQuery = ref('');
                const filterType = ref('all');
                const statusFilter = ref('active'); // default: hide completed/cancelled orders
                const unpaidOnly = ref(false); // show only orders with an outstanding balance (any status except cancelled)
                const datePreset = ref('all');
                const sortOptions = [
                    { v: 'delivery_asc', t: '🚨 ด่วนสุด (กำหนดส่งใกล้สุด)' },
                    { v: 'order_desc', t: '🆕 วันที่สั่ง (ใหม่ → เก่า)' },
                    { v: 'order_asc', t: '📆 วันที่สั่ง (เก่า → ใหม่)' },
                    { v: 'remaining_desc', t: '💰 ยอดค้างชำระ (มากไปน้อย)' }
                ];
                const SORT_KEY = 'orderManagers.sortBy';
                const sortBy = ref((() => {
                    try { const v = localStorage.getItem(SORT_KEY); if (sortOptions.some(o => o.v === v)) return v; } catch (e) {}
                    return 'delivery_asc';
                })());
                watch(sortBy, v => { try { localStorage.setItem(SORT_KEY, v); } catch (e) {} });
                const currentView = ref('grid');
                const isFilterSheetOpen = ref(false);
                const isMobileMenuOpen = ref(false);
                // Mobile order cards start collapsed; expanded state is per order id (desktop always shows everything via md: classes)
                const expandedIds = ref({});
                function isExpanded(order) { return !!expandedIds.value[order.id]; }
                function toggleExpand(order) { expandedIds.value = { ...expandedIds.value, [order.id]: !expandedIds.value[order.id] }; }
                const cardMenuOrder = ref(null);
                function runCardMenu(action) {
                    const o = cardMenuOrder.value;
                    cardMenuOrder.value = null;
                    if (!o) return;
                    if (action === 'print') printSingleWorkOrder(o);
                    else if (action === 'label') printShippingLabel(o);
                    else if (action === 'tracking') openTrackingModal(o);
                    else if (action === 'delete') confirmDelete(o);
                    else if (action === 'addItem') openQuickEdit('addItem', o);
                    else if (action === 'unpaid') openUnpaidMessage(o);
                }

                // ---------- Quick edit (fill in a single missing detail from the card) ----------
                const quickEdit = ref(null); // { type, id }
                const quickForm = ref({ text: '', date: '', time: '', amount: '', mode: 'add', details: '', price: '', unit: 'ช่อ', image: '', payDate: '', payMethod: 'โอน', payNote: '', payEditId: '' });
                const quickInput = ref(null);
                // เฟส 4: ค้นสินค้า/เลือกแบบ ในหน้าต่างเพิ่มสินค้าแบบด่วน
                const quickSuggest = ref(false);
                const quickSuggestIndex = ref(-1);
                const quickChoiceFor = ref(null);
                const quickSuggestions = computed(() => quickSuggest.value ? searchCatalog(quickForm.value.details) : []);
                function onQuickInput() { quickSuggest.value = true; quickSuggestIndex.value = -1; quickChoiceFor.value = null; }
                function onQuickKeydown(e) {
                    if (e.isComposing || e.ctrlKey || e.metaKey) return;
                    const list = quickSuggestions.value;
                    if (!list.length) return;
                    if (e.key === 'ArrowDown') { e.preventDefault(); quickSuggestIndex.value = (quickSuggestIndex.value + 1) % list.length; }
                    else if (e.key === 'ArrowUp') { e.preventDefault(); quickSuggestIndex.value = quickSuggestIndex.value <= 0 ? list.length - 1 : quickSuggestIndex.value - 1; }
                    else if (e.key === 'Enter' && quickSuggestIndex.value >= 0 && list[quickSuggestIndex.value]) { e.preventDefault(); pickQuickProduct(list[quickSuggestIndex.value]); }
                    else if (e.key === 'Escape') { e.stopPropagation(); quickSuggest.value = false; }
                }
                function pickQuickProduct(p) {
                    const f = quickForm.value;
                    f.details = p.name;
                    f.price = p.price != null ? p.price : (p.samePrice != null ? p.samePrice : '');
                    f.unit = p.unit || f.unit || 'ช่อ';
                    f.image = p.image || '';
                    quickSuggest.value = false; quickSuggestIndex.value = -1;
                    quickChoiceFor.value = (p.choices && p.choices.length) ? p : null;
                }
                function pickQuickChoice(p, v) {
                    const f = quickForm.value;
                    f.details = v.label ? p.name + ' (' + v.label + ')' : p.name;
                    if (v.price != null) f.price = v.price;
                    f.image = v.image || p.image || '';
                    quickChoiceFor.value = null;
                }
                const quickOrder = computed(() => quickEdit.value ? (orders.value.find(o => o.id === quickEdit.value.id) || null) : null);
                const quickTitle = computed(() => {
                    const q = quickEdit.value, o = quickOrder.value;
                    if (!q || !o) return '';
                    return ({ phone: 'เบอร์โทรศัพท์', date: 'กำหนดส่ง / นัดรับ', payment: 'บันทึกการชำระเงิน', addItem: 'เพิ่มสินค้า' })[q.type]
                        || (o.deliveryType === 'shipping' ? 'ที่อยู่จัดส่งพัสดุ' : 'สถานที่นัดรับ');
                });
                const quickPay = computed(() => {
                    const o = quickOrder.value;
                    const total = o ? (Number(o.totalAmount) || 0) : 0;
                    const cur = o ? (Number(o.depositAmount) || 0) : 0;
                    const f = quickForm.value;
                    const editing = o && f.payEditId ? effectivePayments(o).find(p => p.id === f.payEditId) : null;
                    const base = roundMoney(cur - (editing ? (Number(editing.amount) || 0) : 0));
                    const n = Number(f.amount);
                    const hasAmount = f.amount !== '' && f.amount !== null && !isNaN(n);
                    const next = roundMoney(base + (hasAmount ? n : 0));
                    return { total, cur, curRemaining: Math.max(0, total - cur), baseRemaining: Math.max(0, roundMoney(total - base)), next, remaining: Math.max(0, roundMoney(total - next)), hasAmount, valid: hasAmount && n > 0, over: hasAmount && total > 0 && next > total, editing: !!editing };
                });
                const paymentHistory = computed(() => effectivePayments(quickOrder.value)
                    .map(p => ({ ...p }))
                    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || ''))));
                function quickItemsTotalOf(o) {
                    const ship = o.deliveryType === 'shipping' ? (Number(o.shippingFee) || 0) : 0;
                    return (o.items || []).reduce((sum, i) => sum + (Number(i.qty) || 0) * (Number(i.price) || 0), 0) + ship;
                }
                const quickNewTotal = computed(() => {
                    const o = quickOrder.value;
                    if (!o) return 0;
                    const add = Number(quickForm.value.price) || 0;
                    if (o.items && o.items.length) return quickItemsTotalOf({ ...o, items: [...o.items, { qty: 1, price: add }] });
                    return (Number(o.totalAmount) || 0) + add;
                });
                function openQuickEdit(type, order) {
                    quickEdit.value = { type, id: order.id };
                    quickSuggest.value = false; quickSuggestIndex.value = -1; quickChoiceFor.value = null;
                    quickForm.value = {
                        text: type === 'phone' ? (order.customerPhone || '') : (type === 'address' ? (order.location || '') : ''),
                        mapLink: order.mapLink || '',
                        date: order.deliveryDate || '', time: order.deliveryTime || '', amount: '', mode: 'add', details: '', price: '', unit: 'ช่อ', image: '',
                        payDate: localDateString(), payMethod: 'โอน', payNote: '', payEditId: ''
                    };
                    setTimeout(() => { if (quickInput.value && quickInput.value.focus) quickInput.value.focus(); }, 120);
                }
                function closeQuickEdit() { quickEdit.value = null; }
                watch(quickEdit, (v) => { document.body.style.overflow = v ? 'hidden' : ''; });
                function resetPayForm() {
                    Object.assign(quickForm.value, { amount: '', payDate: localDateString(), payMethod: 'โอน', payNote: '', payEditId: '' });
                }
                function quickPayFull() {
                    quickForm.value.amount = String(quickPay.value.baseRemaining);
                }
                function cancelPaymentEdit() { resetPayForm(); }
                function editPaymentEntry(p) {
                    Object.assign(quickForm.value, { amount: String(p.amount), payDate: String(p.date || localDateString()).slice(0, 10), payMethod: p.method || 'โอน', payNote: p.note || '', payEditId: p.id });
                    setTimeout(() => { if (quickInput.value && quickInput.value.focus) quickInput.value.focus(); }, 60);
                }
                function deletePaymentEntry(p) {
                    const o = quickOrder.value;
                    if (!o) return;
                    if (!window.confirm(`ลบรายการรับเงิน ฿${formatNumber(p.amount)} (${formatDate(p.date)}) ?`)) return;
                    if (quickForm.value.payEditId === p.id) resetPayForm();
                    mutatePayments(o.id, list => list.filter(x => x.id !== p.id))
                        .then(() => showToast('ลบรายการรับเงินแล้ว'))
                        .catch(() => showToast('ลบไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                }
                function savePaymentEntry(o) {
                    const p = quickPay.value, f = quickForm.value;
                    if (!p.hasAmount) { showToast('กรุณากรอกจำนวนเงิน'); return; }
                    if (!p.valid) { showToast('จำนวนเงินต้องมากกว่า 0'); return; }
                    if (!f.payDate) { showToast('กรุณาเลือกวันที่รับเงิน'); return; }
                    const editId = f.payEditId;
                    const entry = { id: editId || newPaymentId(), date: f.payDate, amount: roundMoney(f.amount), method: f.payMethod || '', note: (f.payNote || '').trim() };
                    // รับเงินใหม่ (ไม่ใช่แก้รายการเดิม): ออกเลขออเดอร์ที่/คิวที่ที่ยังว่าง + รอดำเนินการ → กำลังทำ
                    const confirmPatch = {}, confirmUndo = {};
                    if (!editId) {
                        Object.assign(confirmPatch, queueFieldsFor(o));
                        if (o.status === 'pending') confirmPatch.status = 'in_progress';
                        if (confirmPatch.orderNo !== undefined) confirmUndo.orderNo = firebase.firestore.FieldValue.delete();
                        if (confirmPatch.queueNo !== undefined) confirmUndo.queueNo = firebase.firestore.FieldValue.delete();
                        if (confirmPatch.status !== undefined) confirmUndo.status = 'pending';
                    }
                    mutatePayments(o.id, list => {
                        const i = editId ? list.findIndex(x => x.id === editId) : -1;
                        if (i >= 0) list[i] = entry; else list.push(entry);
                    }, confirmPatch).then(() => {
                        if (editId) { showToast('แก้ไขรายการรับเงินแล้ว'); return; }
                        const note = (confirmPatch.queueNo ? ' · ยืนยันคิวที่ ' + confirmPatch.queueNo : '') + (confirmPatch.status ? ' · เปลี่ยนเป็นกำลังทำสินค้า' : '');
                        showToast('บันทึกการรับเงินแล้ว' + note, () => {
                            mutatePayments(o.id, list => list.filter(x => x.id !== entry.id), confirmUndo)
                                .then(() => showToast('ยกเลิกรายการรับเงินแล้ว'))
                                .catch(() => showToast('ย้อนกลับไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                        });
                    }).catch(() => showToast('บันทึกไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                    closeQuickEdit();
                }
                function saveQuickEdit() {
                    const q = quickEdit.value, o = quickOrder.value;
                    if (!q || !o) return;
                    const inc = (n) => firebase.firestore.FieldValue.increment(n);
                    let patch = null, msg = 'บันทึกเรียบร้อย';
                    if (q.type === 'phone') { patch = { customerPhone: (quickForm.value.text || '').trim() }; msg = 'บันทึกเบอร์โทรแล้ว'; }
                    else if (q.type === 'address') {
                        patch = { location: (quickForm.value.text || '').trim() };
                        if (o.deliveryType !== 'shipping') {
                            const ml = (quickForm.value.mapLink || '').trim();
                            if (ml && !isGoogleMapsLink(ml)) { showToast('ลิงก์ไม่ใช่ Google Maps'); return; }
                            patch.mapLink = normalizeMapLink(ml);
                        }
                        msg = o.deliveryType === 'shipping' ? 'บันทึกที่อยู่จัดส่งแล้ว' : 'บันทึกสถานที่นัดรับแล้ว';
                    }
                    else if (q.type === 'date') { patch = { deliveryDate: quickForm.value.date || '' }; if (o.deliveryType === 'pickup') patch.deliveryTime = quickForm.value.date ? (quickForm.value.time || '') : ''; msg = quickForm.value.date ? 'บันทึกวันส่งแล้ว' : 'ล้างวันส่งแล้ว'; }
                    else if (q.type === 'payment') { savePaymentEntry(o); return; }
                    else if (q.type === 'addItem') {
                        const details = (quickForm.value.details || '').trim();
                        if (!details) { showToast('กรุณากรอกรายการสินค้าที่เพิ่ม'); return; }
                        const price = Number(quickForm.value.price) || 0;
                        if (o.items && o.items.length) {
                            // itemized order: append a row, then rebuild the product text + total exactly like the full form does
                            const items = [...o.items.map(i => ({ ...i })), { id: Date.now() + Math.random(), details, qty: 1, unit: (quickForm.value.unit || '').trim() || 'ช่อ', price }];
                            const products = items.map(item => {
                                const label = (item.details || '').trim();
                                if (!label) return null;
                                const qty = Number(item.qty) || 0;
                                return qty > 1 ? `${label} (x${qty} ${item.unit || ''})`.trim() : label;
                            }).filter(Boolean).join('\n');
                            patch = { items, products, totalAmount: quickItemsTotalOf({ ...o, items }) };
                        } else {
                            const base = (o.products || '').replace(/\s+$/, '');
                            patch = { products: base ? base + '\n' + details : details };
                            if (price) patch.totalAmount = inc(price);
                        }
                        // ใส่รูปสินค้าที่เลือกเข้ารูปตัวอย่างของออเดอร์ (ไม่ซ้ำ ไม่เกิน MAX_ORDER_IMAGES)
                        const pickedImg = quickForm.value.image;
                        if (pickedImg && patch) {
                            const cur = getOrderImages(o).map(im => ({ ...im }));
                            if (!cur.some(im => im && im.url === pickedImg) && cur.length < MAX_ORDER_IMAGES) patch.images = [...cur, { url: pickedImg, rotation: 0 }];
                        }
                        msg = 'เพิ่มสินค้าเรียบร้อย';
                    }
                    if (!patch) return;
                    db.collection('orders').doc(o.id).update(patch)
                        .then(() => showToast(msg))
                        .catch(() => showToast('บันทึกไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                    closeQuickEdit();
                }
                // Inline tracking-number entry on the order card
                const TRACK_CARRIERS = ['ไปรษณีย์ไทย (EMS)', 'Flash Express', 'J&T Express', 'Kerry Express', 'อื่นๆ'];
                const trackDraft = ref({});
                const trackEditing = ref({});
                function startTrackEdit(o) {
                    trackDraft.value = { ...trackDraft.value, [o.id]: o.trackingNumber || '' };
                    trackEditing.value = { ...trackEditing.value, [o.id]: true };
                }
                function cancelTrackEdit(o) {
                    trackEditing.value = { ...trackEditing.value, [o.id]: false };
                    trackDraft.value = { ...trackDraft.value, [o.id]: '' };
                }
                function saveInlineTracking(o) {
                    const n = String(trackDraft.value[o.id] || '').replace(/\s+/g, '').toUpperCase();
                    if (!n) { showToast('กรุณากรอกเลขพัสดุก่อนนะครับ'); return; }
                    const patch = { trackingNumber: n };
                    if (!o.expressCompany) patch.expressCompany = TRACK_CARRIERS[0];
                    db.collection('orders').doc(o.id).update(patch)
                        .then(() => showToast('บันทึกเลขพัสดุแล้ว ✅'))
                        .catch(() => showToast('บันทึกไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                    cancelTrackEdit(o);
                }
                function saveCarrier(o, company) {
                    if (!company || company === o.expressCompany) return;
                    db.collection('orders').doc(o.id).update({ expressCompany: company })
                        .then(() => showToast('เปลี่ยนขนส่งเป็น ' + company + ' แล้ว'))
                        .catch(() => showToast('บันทึกไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                }
                function urgencyChip(order) {
                    const u = getDeliveryUrgency(order);
                    if (!u.text) return null; // finished orders have no urgency
                    if (u.type === 'overdue') return { text: u.text.replace('!', ''), cls: 'bg-rose-600 text-white' };
                    if (u.type === 'today') return { text: '⚡️ วันนี้', cls: 'bg-amber-400 text-slate-900' };
                    return { text: u.text, cls: 'bg-slate-100 text-slate-600' };
                }
                const activeFilterCount = computed(() =>
                    (filterType.value !== 'all' ? 1 : 0) + (datePreset.value !== 'all' ? 1 : 0) + (sortBy.value !== 'delivery_asc' ? 1 : 0));
                function resetFilters() { filterType.value = 'all'; datePreset.value = 'all'; sortBy.value = 'delivery_asc'; }
                watch(isFilterSheetOpen, (open) => { document.body.style.overflow = open ? 'hidden' : ''; });
                
                const isModalOpen = ref(false);
                const showMoreFields = ref(false);
                const formStep = ref(1);
                const formStepTitles = ['ข้อมูลลูกค้า & สินค้า', 'วันที่ & การจัดส่ง', 'การชำระเงิน'];
                const formScroll = ref(null);
                const isMobileForm = () => window.matchMedia('(max-width: 639px)').matches;
                function goToStep(n) {
                    formStep.value = n;
                    nextTick(() => {
                        if (formScroll.value) formScroll.value.scrollTop = 0;
                    });
                }
                const formErrors = ref({});
                function validateForm(onlyStep) {
                    const e = {};
                    if (!onlyStep || onlyStep === 1) {
                        if (!String(form.value.customerName || '').trim()) e.customerName = 'กรุณากรอกชื่อลูกค้า';
                        if (!(form.value.items || []).some(i => String(i.details || '').trim())) e.items = 'กรุณากรอกรายละเอียดสินค้าอย่างน้อย 1 รายการ';
                    }
                    if (!onlyStep || onlyStep === 2) {
                        if (!form.value.orderDate) e.orderDate = 'กรุณาเลือกวันที่สั่ง';
                        if (form.value.deliveryType === 'pickup' && String(form.value.mapLink || '').trim() && !isGoogleMapsLink(form.value.mapLink)) e.mapLink = 'ลิงก์ไม่ใช่ Google Maps (เช่น maps.app.goo.gl/... หรือ google.com/maps/...)';
                    }
                    formErrors.value = e;
                    const firstKey = ['customerName', 'items', 'orderDate', 'mapLink'].find(k => e[k]);
                    if (!firstKey) return true;
                    const targetStep = (firstKey === 'orderDate' || firstKey === 'mapLink') ? 2 : 1;
                    const targetId = { customerName: 'f-customerName', items: 'f-item-first', orderDate: 'f-orderDate', mapLink: 'f-mapLink' }[firstKey];
                    const focusIt = () => {
                        const el = document.getElementById(targetId);
                        if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus({ preventScroll: true }); }
                    };
                    if (isMobileForm() && formStep.value !== targetStep) { goToStep(targetStep); nextTick(focusIt); } else { focusIt(); }
                    return false;
                }
                function nextStep() {
                    // validate only the fields on the current step (other steps are hidden on mobile)
                    if (!validateForm(formStep.value)) return;
                    if (formStep.value < 3) goToStep(formStep.value + 1);
                }
                function prevStep() { if (formStep.value > 1) goToStep(formStep.value - 1); }
                function onFormSubmit() {
                    // On mobile, pressing Enter / submit before the last step just moves to the next step
                    if (isMobileForm() && formStep.value < 3) { nextStep(); return; }
                    if (!validateForm()) return;
                    saveOrder();
                }
                function focusNextField(el) {
                    const formEl = el.closest('form');
                    if (!formEl) return;
                    const list = Array.from(formEl.querySelectorAll('input, select, textarea')).filter(f =>
                        !f.disabled && !f.readOnly && f.type !== 'hidden' && f.type !== 'file' && f.type !== 'radio' && f.offsetParent !== null);
                    const i = list.indexOf(el);
                    if (i > -1 && list[i + 1]) list[i + 1].focus();
                }
                // Enter = go to next field (never saves by accident); Ctrl/Cmd+Enter = save
                function onFormKeydown(e) {
                    if (e.key !== 'Enter' || e.isComposing) return;
                    const el = e.target;
                    if (e.ctrlKey || e.metaKey) { e.preventDefault(); onFormSubmit(); return; }
                    if (!el || el.tagName !== 'INPUT' || ['button', 'submit', 'checkbox', 'radio', 'file'].includes(el.type)) return;
                    e.preventDefault();
                    const items = form.value.items || [];
                    const last = items[items.length - 1];
                    if (el.dataset.itemPrice !== undefined && last && String(last.id) === el.dataset.itemPrice && String(last.details || '').trim()) {
                        addFormItem();
                        return;
                    }
                    focusNextField(el);
                }
                const isEditing = ref(false);
                const editingId = ref(null);
                const toastMessage = ref('');
                const toastUndo = ref(null);
                let toastTimer = null;
                const deleteTarget = ref(null);
                const receiptTarget = ref(null);
                const galleryTarget = ref(null);
                const galleryIndex = ref(0);
                const selectedForPrint = ref([]);
                const ordersToPrint = ref([]);
                const printScaleMap = ref({});
                const isMeasuringPrint = ref(false);

                // Customer Notification Message Modal
                // Login / Auth
                const authChecked = ref(false);
                const isLoggedIn = ref(false);
                const loginForm = ref({ username: '', password: '' });
                const loginError = ref('');
                const isLoggingIn = ref(false);

                const isMessageModalOpen = ref(false);
                const messageMobileTab = ref('form');

                // Tracking Number Notification Modal
                const trackingTarget = ref(null);
                const trackingNumberInput = ref('');
                const trackingSaveToOrder = ref(true);
                const trackingInputEl = ref(null);
                const messageSourceOrder = ref(null);
                const messageItems = ref([{ id: Date.now(), details: '', qty: 1, unit: 'ช่อ', price: 0 }]);
                const messageForm = ref({
                    shippingMethod: 'shipping',
                    shippingFee: 0,
                    pickupLocation: '',
                    deliveryDateText: '',
                    paymentMode: 'default',
                    fullPay: 0,
                    deposit: 0,
                    includeNote: true
                });


                // ชื่อเดือนไทยเต็ม ใช้สร้างค่า "ประจำเดือน" ให้ตรงกับวันที่จริง
                const THAI_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
                const monthLabelOf = (dateStr) => {
                    const m = /^(\d{4})-(\d{2})/.exec(String(dateStr || ''));
                    if (!m || +m[2] < 1 || +m[2] > 12) return '';
                    return THAI_MONTHS_FULL[+m[2] - 1] + ' ' + m[1];
                };

                const form = ref({
                    customerName: '',
                    customerPhone: '',
                    orderNo: '01',
                    queueNo: '01',
                    orderMonth: monthLabelOf(localDateString()),
                    products: '',
                    items: [],
                    notes: '',
                    images: [],
                    orderDate: localDateString(),
                    deliveryDate: '',
                    deliveryTime: '',
                    deliveryType: 'shipping',
                    expressCompany: 'ไปรษณีย์ไทย (EMS)',
                    trackingNumber: '',
                    shippingFee: 0,
                    location: '',
                    mapLink: '',
                    totalAmount: 1500,
                    depositAmount: 500,
                    paymentMode: 'default',
                    status: 'pending'
                });
                const formItemizedMode = ref(false);
                const imageUrlInput = ref('');
                const MAX_ORDER_IMAGES = 9;
                const PRINT_IMAGES_PER_PAGE = 6; // ใบสั่งงาน: หน้าแรกพิมพ์รูปได้สูงสุด 6 รูป (3 คอลัมน์ x 2 แถว) ที่เหลือล้นไปหน้าที่ 2


                const getTodayString = (offsetDays = 0) => {
                    const d = new Date();
                    d.setDate(d.getDate() + offsetDays);
                    return d.toISOString().split('T')[0];
                };

                const initialOrders = [
                    {
                        id: 'ORD-' + Date.now() + '-1',
                        customerName: 'คุณณัฐมน บุญมา',
                        customerPhone: '089-123-4567',
                        orderNo: '01',
                        queueNo: '01',
                        orderMonth: monthLabelOf(getTodayString(-1)),
                        products: 'ช่อดอกกุหลาบแดงพรีเมียม 9 ดอก โทนกระดาษสีดำขอบทอง',
                        items: [],
                        notes: 'ขอริบบิ้นสีแดงเข้ม',
                        images: [],
                        orderDate: getTodayString(-1),
                        deliveryDate: getTodayString(0),
                        deliveryType: 'shipping',
                        expressCompany: 'Flash Express',
                        trackingNumber: 'TH0192837465',
                        shippingFee: 50,
                        location: '123/45 ถนนสุขุมวิท แขวงคลองเตย เขตวัฒนา กรุงเทพฯ 10110',
                        totalAmount: 1850,
                        depositAmount: 1850,
                        paymentMode: 'transfer_only',
                        status: 'in_progress'
                    },
                    {
                        id: 'ORD-' + Date.now() + '-2',
                        customerName: 'คุณภัทรพล สุขเสริฐ',
                        customerPhone: '081-999-8877',
                        orderNo: '02',
                        queueNo: '02',
                        orderMonth: monthLabelOf(getTodayString(-2)),
                        products: 'ช่อดอกไม้แห้งขนาดใหญ่ โทนสีพาสเทล พร้อมการ์ดอวยพรวันเกิด',
                        items: [],
                        notes: 'ลูกค้ามารับเองหน้าร้าน',
                        images: [],
                        orderDate: getTodayString(-2),
                        deliveryDate: getTodayString(1),
                        deliveryType: 'pickup',
                        expressCompany: '',
                        trackingNumber: '',
                        shippingFee: 0,
                        location: 'หน้าร้านหลัก S.FLOWER BLOOM',
                        totalAmount: 1200,
                        depositAmount: 500,
                        paymentMode: 'default',
                        status: 'ready'
                    }
                ];

                // ---------- ประวัติรับเงิน (payments) ----------
                // ออเดอร์เก็บ payments: [{id, date, amount, method, note}] และ depositAmount = ผลรวมเสมอ
                // ออเดอร์เก่าที่ไม่มี payments จะแสดงเป็นรายการ "ยอดเดิม" โดยอัตโนมัติ (ไม่ต้อง migrate)
                const PAY_METHODS = ['โอน', 'เงินสด', 'อื่นๆ'];
                function newPaymentId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
                function roundMoney(n) { return Math.round((Number(n) || 0) * 100) / 100; }
                function sumPayments(list) { return roundMoney((list || []).reduce((s, p) => s + (Number(p.amount) || 0), 0)); }
                function legacyPaymentsOf(o) {
                    const amt = Number(o && o.depositAmount) || 0;
                    if (amt <= 0) return [];
                    const date = (o.status === 'completed' ? (o.completedAt || o.deliveryDate || o.orderDate) : o.orderDate) || localDateString();
                    return [{ id: 'legacy', date: String(date).slice(0, 10), amount: amt, method: '', note: 'ยอดเดิม' }];
                }
                function effectivePayments(o) {
                    if (!o) return [];
                    return Array.isArray(o.payments) ? o.payments : legacyPaymentsOf(o);
                }
                function paymentDateOf(o, p) { return String((p && p.date) || (o && o.orderDate) || '').slice(0, 10); }
                // แก้ประวัติรับเงินแบบอะตอมิก (ธุรกรรม) กันสองเครื่องบันทึกพร้อมกันแล้วยอดหาย; extra = ฟิลด์อื่นที่ต้องเขียนพร้อมกัน
                function mutatePayments(orderId, mutate, extra) {
                    const ref = db.collection('orders').doc(orderId);
                    return db.runTransaction(async (tx) => {
                        const snap = await tx.get(ref);
                        if (!snap.exists) throw new Error('order-missing');
                        const d = snap.data();
                        const cur = Array.isArray(d.payments) ? d.payments.map(p => ({ ...p })) : legacyPaymentsOf(d);
                        const out = mutate(cur, d);
                        const next = Array.isArray(out) ? out : cur;
                        tx.update(ref, { ...(extra || {}), payments: next, depositAmount: sumPayments(next) });
                    });
                }

                function getRemainingBalance(order) {
                    if (!order || order.status === 'cancelled') return 0; // cancelled orders carry no outstanding balance
                    return Math.max(0, (Number(order.totalAmount) || 0) - (Number(order.depositAmount) || 0));
                }

                function getDeliveryUrgency(order) {
                    if (!order || !order.deliveryDate || order.status === 'completed' || order.status === 'cancelled') {
                        return { type: 'normal', text: '', cardClass: 'bg-white border-slate-300' };
                    }
                    const today = new Date(); today.setHours(0, 0, 0, 0);
                    const delivery = new Date(order.deliveryDate); delivery.setHours(0, 0, 0, 0);
                    const diffDays = Math.round((delivery.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

                    if (diffDays < 0) {
                        return { type: 'overdue', text: `🚨 เกินกำหนด ${Math.abs(diffDays)} วัน!`, cardClass: 'bg-rose-50/80 border-rose-400 border-l-8 border-l-rose-600 oc-overdue' };
                    } else if (diffDays === 0) {
                        return { type: 'today', text: '⚡️ กำหนดจัดส่ง / นัดรับวันนี้!', cardClass: 'bg-amber-50/80 border-amber-400 border-l-8 border-l-amber-500 oc-today' };
                    }
                    return { type: 'normal', text: `อีก ${diffDays} วัน`, cardClass: 'bg-white border-slate-300' };
                }

                function isFinishedStatus(status) { return status === 'completed' || status === 'cancelled'; }
                const activeOrdersCount = computed(() => orders.value.filter(o => !isFinishedStatus(o.status)).length);
                const statusCounts = computed(() => {
                    const c = { pending: 0, in_progress: 0, ready: 0 };
                    orders.value.forEach(o => { if (c[o.status] !== undefined) c[o.status]++; });
                    return c;
                });
                const completedCount = computed(() => orders.value.filter(o => o.status === 'completed').length);
                const cancelledCount = computed(() => orders.value.filter(o => o.status === 'cancelled').length);
                // Order counting: all-time, this month, and a custom month range (by order date; cancelled shown separately)
                const monthKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
                const orderMonthOf = (o) => String(o.orderDate || '').slice(0, 7);
                const fmtMonth = (k) => { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('th-TH', { month: 'short', year: 'numeric' }); };
                const totalOrderCount = computed(() => orders.value.length - cancelledCount.value);
                const thisMonthCount = computed(() => {
                    const k = monthKey(new Date());
                    return orders.value.filter(o => o.status !== 'cancelled' && orderMonthOf(o) === k).length;
                });
                // เลขออเดอร์ใหม่: ออเดอร์ที่ = ลำดับทั้งหมด / คิวที่ = ลำดับในเดือนของวันที่สั่ง
                // ใช้ค่าที่มากกว่าระหว่าง "จำนวนที่มี" กับ "เลขสูงสุดที่มี" แล้ว +1 กันเลขซ้ำเวลามีการลบออเดอร์กลางทาง (ออเดอร์ที่ยกเลิกยังนับรวม)
                const padNo = (n) => String(n).padStart(2, '0');
                const maxNumeric = (list, key) => list.reduce((mx, o) => { const v = String(o[key] == null ? '' : o[key]).trim(); return /^\d+$/.test(v) ? Math.max(mx, Number(v)) : mx; }, 0);
                // ออเดอร์ที่สร้างใหม่ยังไม่มีเลข: ระบบจะออก \"ออเดอร์ที่/คิวที่\" ให้ตอนลูกค้าชำระเงินครั้งแรก (หรือพนักงานกดยืนยันคิวเอง สำหรับ COD)
                // จึงนับเฉพาะใบที่มีเลขแล้ว ไม่นับใบที่ยังรอชำระ
                const hasNoValue = (v) => v !== undefined && v !== null && String(v).trim() !== '';
                const nextOrderNo = () => {
                    const numbered = orders.value.filter(o => hasNoValue(o.orderNo));
                    return padNo(Math.max(numbered.length, maxNumeric(numbered, 'orderNo')) + 1);
                };
                const nextQueueNo = (dateStr) => {
                    const k = String(dateStr || '').slice(0, 7);
                    const inMonth = orders.value.filter(o => orderMonthOf(o) === k && hasNoValue(o.queueNo));
                    return padNo(Math.max(inMonth.length, maxNumeric(inMonth, 'queueNo')) + 1);
                };
                // เลขที่ต้องใส่ให้ออเดอร์ (เฉพาะช่องที่ยังว่าง — ไม่ทับเลขที่มีอยู่/พิมพ์เอง)
                function queueFieldsFor(o) {
                    const f = {};
                    if (!hasNoValue(o.orderNo)) f.orderNo = nextOrderNo();
                    if (!hasNoValue(o.queueNo)) f.queueNo = nextQueueNo(o.orderDate);
                    return f;
                }
                // พนักงานกดยืนยันคิวเอง (ใช้กับ COD ที่ไม่มีการชำระล่วงหน้า): ออกเลข + รอดำเนินการ → กำลังทำ
                function confirmQueue(order) {
                    if (!order || !order.id) return;
                    const patch = queueFieldsFor(order);
                    if (order.status === 'pending') patch.status = 'in_progress';
                    if (!Object.keys(patch).length) return;
                    const undo = {};
                    if (patch.orderNo !== undefined) undo.orderNo = firebase.firestore.FieldValue.delete();
                    if (patch.queueNo !== undefined) undo.queueNo = firebase.firestore.FieldValue.delete();
                    if (patch.status !== undefined) undo.status = 'pending';
                    db.collection('orders').doc(order.id).update(patch)
                        .then(() => showToast('ยืนยันคิวแล้ว' + (patch.queueNo ? ' (คิวที่ ' + patch.queueNo + ')' : '') + (patch.status ? ' → กำลังทำสินค้า' : ''), () => {
                            db.collection('orders').doc(order.id).update(undo)
                                .then(() => showToast('ย้อนการยืนยันคิวแล้ว'))
                                .catch(() => showToast('ย้อนกลับไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                        }))
                        .catch(() => showToast('ยืนยันคิวไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                }
                // ออเดอร์ที่ยังไม่ได้ออกเลข (รอชำระ/รอยืนยัน) และยังไม่จบงาน
                function isQueuePending(o) { return !!o && !hasNoValue(o.orderNo) && !hasNoValue(o.queueNo) && !isFinishedStatus(o.status); }
                const queueManual = ref(false);
                const desktopStatusTabs = computed(() => [
                    { k: 'active', t: 'ที่ต้องทำ', count: activeOrdersCount.value, dot: '' },
                    { k: 'pending', t: 'รอดำเนินการ', count: statusCounts.value.pending, dot: 'bg-amber-400' },
                    { k: 'in_progress', t: 'กำลังทำ', count: statusCounts.value.in_progress, dot: 'bg-sky-500' },
                    { k: 'ready', t: 'พร้อมส่ง/รับ', count: statusCounts.value.ready, dot: 'bg-indigo-500' },
                    { k: 'completed', t: 'ส่งสำเร็จ', count: completedCount.value, dot: 'bg-emerald-500' },
                    { k: 'cancelled', t: 'ยกเลิก', count: cancelledCount.value, dot: 'bg-rose-500' },
                    { k: 'all', t: 'รวมที่ยกเลิก', count: orders.value.length, dot: '' }
                ]);
                const typeTabs = [{ k: 'all', t: 'ทุกประเภท' }, { k: 'shipping', t: 'จัดส่งพัสดุ' }, { k: 'pickup', t: 'นัดรับหน้าร้าน' }];
                const hasActiveFilters = computed(() => filterType.value !== 'all' || datePreset.value !== 'all' || statusFilter.value !== 'active' || searchQuery.value.trim() !== '' || unpaidOnly.value || !!effectiveRange.value);
                function clearAllFilters() { filterType.value = 'all'; datePreset.value = 'all'; statusFilter.value = 'active'; searchQuery.value = ''; unpaidOnly.value = false; clearRange(); }
                function paymentBadge(o) {
                    if (!o || o.status === 'cancelled') return null;
                    const total = Number(o.totalAmount) || 0, paid = Number(o.depositAmount) || 0;
                    if (total <= 0) return null;
                    if (paid >= total) return { text: 'ชำระครบ', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
                    if (o.paymentMode === 'cod') return { text: '🚚 เก็บเงินปลายทาง', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
                    if (paid > 0) return { text: 'มัดจำแล้ว', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
                    return { text: 'ยังไม่ชำระ', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
                }
                // ===== เก็บเงินปลายทาง + หมายเหตุต่อสินค้าแต่ละชิ้น =====
                function isCodOrder(o) { return !!o && o.paymentMode === 'cod'; }
                function itemLabelOf(i) {
                    const label = String((i && i.details) || '').trim();
                    const qty = Number(i && i.qty) || 0;
                    return qty > 1 ? `${label} (x${qty} ${(i && i.unit) || ''})`.trim() : label;
                }
                // รายการที่มีหมายเหตุของตัวเอง (ใช้โชว์บนการ์ด)
                function itemNotesOf(o) {
                    return ((o && o.items) || []).filter(i => String(i.note || '').trim() && String(i.details || '').trim());
                }
                function hasItemNotes(o) { return itemNotesOf(o).length > 0; }
                // รายการสินค้าทีละชิ้นสำหรับใบสั่งงาน
                function printItemsOf(o) { return ((o && o.items) || []).filter(i => String(i.details || '').trim()); }

                // ===== ติ๊กความคืบหน้ารายชิ้น + การ์ดอวยพร (ทำเสร็จ / ทำการ์ดแล้ว) =====
                // เก็บในออเดอร์: items[].done, items[].needCard, items[].cardDone  และ allDone (ออเดอร์แบบไม่แยกรายการ)
                const CHECKLIST_STATUSES = ['pending', 'in_progress', 'ready'];
                function checkItemsOf(o) { return ((o && o.items) || []).filter(i => String(i.details || '').trim()); }
                // 'items' = ติ๊กรายชิ้น · 'whole' = ติ๊กทั้งออเดอร์ (ไม่มีรายการแยก) · null = ไม่แสดงช่องติ๊ก (ส่งสำเร็จ/ยกเลิก)
                function checklistMode(o) {
                    if (!o || CHECKLIST_STATUSES.indexOf(o.status) === -1) return null;
                    return checkItemsOf(o).length ? 'items' : 'whole';
                }
                // มือถือ: ออเดอร์ที่ติ๊กครบแล้วพับรายการสินค้าไว้ (แตะ "ดูรายการสินค้า" เพื่อเปิด) — ถ้าผู้ใช้ติ๊กเองในเครื่องนี้ จะไม่พับให้ทันที
                const doneOpenIds = ref({});
                function listCollapsed(o) { return checklistMode(o) === 'items' && isAllDone(o) && !doneOpenIds.value[o.id] && !isExpanded(o); }
                function openDoneList(o) { doneOpenIds.value = { ...doneOpenIds.value, [o.id]: true }; }
                function keepListOpen(o) { if (!doneOpenIds.value[o.id]) openDoneList(o); }
                function isAllDone(o) {
                    const list = checkItemsOf(o);
                    if (!list.length) return !!(o && o.allDone);
                    return list.every(i => !!i.done && (!i.needCard || !!i.cardDone));
                }
                function progressOf(o) {
                    const list = checkItemsOf(o);
                    const cards = list.filter(i => i.needCard);
                    return { total: list.length, done: list.filter(i => i.done).length, cards: cards.length, cardsDone: cards.filter(i => i.cardDone).length, complete: isAllDone(o) };
                }
                // แก้ค่าติ๊กแบบธุรกรรม: อ่านออเดอร์ล่าสุดก่อน แก้เฉพาะชิ้นนั้น แล้วคำนวณสถานะใหม่ในครั้งเดียว (สองเครื่องติ๊กคนละชิ้นพร้อมกันไม่ทับกัน)
                // ครบทุกอย่าง: รอดำเนินการ/กำลังทำ → พร้อมส่ง/รับ · มีของที่ยังไม่เสร็จ: พร้อมส่ง/รับ → กำลังทำ (ส่งสำเร็จ/ยกเลิก ไม่แตะ)
                function mutateChecklist(orderId, mutate) {
                    const ref = db.collection('orders').doc(orderId);
                    let result = null;
                    return db.runTransaction(async (tx) => {
                        const snap = await tx.get(ref);
                        if (!snap.exists) throw new Error('order-missing');
                        const d = snap.data();
                        const patch = mutate(d);
                        if (!patch) { result = { from: d.status, to: d.status }; return; }
                        const complete = isAllDone({ ...d, ...patch });
                        let status = d.status;
                        if (complete && (status === 'pending' || status === 'in_progress')) status = 'ready';
                        else if (!complete && status === 'ready') status = 'in_progress';
                        const upd = { ...patch };
                        if (status !== d.status) upd.status = status;
                        tx.update(ref, upd);
                        result = { from: d.status, to: status };
                    }).then(() => result);
                }
                function afterChecklistWrite(order, r) {
                    if (!r || r.to === r.from) return;
                    order.status = r.to;
                    const msg = r.to === 'ready'
                        ? 'ครบทุกอย่างแล้ว → เปลี่ยนสถานะเป็น \"พร้อมส่ง/รับ\"'
                        : 'มีรายการที่ยังไม่เสร็จ → ย้อนสถานะเป็น \"กำลังทำ\"';
                    showToast(msg, () => {
                        order.status = r.from;
                        db.collection('orders').doc(order.id).update({ status: r.from })
                            .catch(() => showToast('ย้อนกลับไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                        showToast('ย้อนกลับแล้ว');
                    });
                }
                // ===== เสียงยืนยันการติ๊ก (Web Audio สังเคราะห์เสียงในโค้ด ไม่ใช้ไฟล์เสียง) =====
                // เสียงดังหลัง "บันทึกสำเร็จ" เท่านั้น · บันทึกไม่สำเร็จ = เสียงต่ำสั้นๆ · ตัว AudioContext ต้องปลุกตอนกดจริง (unlockAudio) เบราว์เซอร์ถึงยอมให้เล่นทีหลัง
                let _audioCtx = null;
                function unlockAudio() {
                    try {
                        const AC = window.AudioContext || window.webkitAudioContext;
                        if (!AC) return null;
                        if (!_audioCtx) _audioCtx = new AC();
                        if (_audioCtx.state === 'suspended') _audioCtx.resume();
                        return _audioCtx;
                    } catch (e) { return null; }
                }
                function playCheckSound(kind) {
                    try {
                        const ctx = unlockAudio();
                        if (!ctx) return;
                        const t0 = ctx.currentTime + 0.01;
                        const tone = (freq, at, dur, vol, type) => {
                            const o = ctx.createOscillator(), g = ctx.createGain();
                            o.type = type || 'sine';
                            o.frequency.setValueAtTime(freq, t0 + at);
                            g.gain.setValueAtTime(0.0001, t0 + at);
                            g.gain.exponentialRampToValueAtTime(vol, t0 + at + 0.01);
                            g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
                            o.connect(g); g.connect(ctx.destination);
                            o.start(t0 + at); o.stop(t0 + at + dur + 0.02);
                        };
                        if (kind === 'on') { tone(880, 0, 0.09, 0.22); tone(1320, 0.07, 0.12, 0.2); }          // ติ๊กถูก
                        else if (kind === 'off') { tone(520, 0, 0.1, 0.16); }                                    // ยกเลิกติ๊ก (เบากว่า)
                        else if (kind === 'ready') { tone(660, 0, 0.1, 0.22); tone(880, 0.09, 0.1, 0.22); tone(1320, 0.18, 0.22, 0.24); } // ครบทั้งออเดอร์
                        else if (kind === 'error') { tone(220, 0, 0.16, 0.25, 'square'); tone(165, 0.15, 0.22, 0.25, 'square'); }        // บันทึกไม่สำเร็จ
                    } catch (e) { /* เสียงเป็นส่วนเสริม ห้ามกระทบการบันทึก */ }
                }
                function soundAfterChecklist(r, checked) {
                    playCheckSound(r && r.to === 'ready' && r.from !== 'ready' ? 'ready' : (checked ? 'on' : 'off'));
                }
                function setItemFlag(order, item, field, checked) {
                    unlockAudio(); // เรียกตอนผู้ใช้กดจริง
                    const idx = (order.items || []).indexOf(item);
                    const id = item.id;
                    const prev = !!item[field];
                    let applied = false;
                    item[field] = checked; // อัปเดตหน้าจอทันที ถ้าบันทึกไม่สำเร็จค่อยคืนค่า
                    mutateChecklist(order.id, (d) => {
                        const items = Array.isArray(d.items) ? d.items.map(i => ({ ...i })) : [];
                        const t = (id !== undefined && id !== null) ? items.find(i => i.id === id) : items[idx];
                        if (!t) return null;
                        t[field] = checked;
                        if (field === 'needCard' && !checked) delete t.cardDone;
                        applied = true;
                        return { items };
                    }).then(r => { afterChecklistWrite(order, r); if (applied) soundAfterChecklist(r, checked); })
                      .catch(() => { item[field] = prev; playCheckSound('error'); showToast('บันทึกการติ๊กไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'); });
                }
                function toggleItemDone(order, item, checked) { setItemFlag(order, item, 'done', !!checked); }
                function toggleCardDone(order, item, checked) { setItemFlag(order, item, 'cardDone', !!checked); }
                function toggleOrderAllDone(order, checked) {
                    unlockAudio(); // เรียกตอนผู้ใช้กดจริง
                    const prev = !!order.allDone;
                    order.allDone = !!checked;
                    mutateChecklist(order.id, () => ({ allDone: !!checked }))
                        .then(r => { afterChecklistWrite(order, r); soundAfterChecklist(r, !!checked); })
                        .catch(() => { order.allDone = prev; playCheckSound('error'); showToast('บันทึกการติ๊กไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'); });
                }
                const itemNoteOpen = ref({}); // item.id -> true เมื่อกดเปิดช่องหมายเหตุในฟอร์ม
                function isItemNoteOpen(item) { return !!String(item.note || '').trim() || !!itemNoteOpen.value[item.id]; }
                function openItemNote(item) {
                    itemNoteOpen.value = { ...itemNoteOpen.value, [item.id]: true };
                    nextTick(() => { const el = document.querySelector('[data-item-note="' + item.id + '"]'); if (el) el.focus(); });
                }
                function statusLabelOf(st) { return ({ pending: 'รอดำเนินการ', in_progress: 'กำลังทำ', ready: 'พร้อมส่ง/รับ', completed: 'ส่งสำเร็จ', cancelled: 'ยกเลิก' })[st] || st; }

                // ===== หน้าปกประจำเดือน =====
                const monthlyCover = ref(null);
                const isMonthlyCoverOpen = ref(false);
                const monthlyCoverKey = ref('');
                const monthlyCoverWithOrders = ref(false);
                const monthlyCoverWithFinance = ref(true); // กล่องสรุปการเงิน (รายรับ/รายจ่าย/เหลือสุทธิ) ในหน้าสารบัญ
                const MC_SHORT_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
                const MC_EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
                const MC_ROWS_PER_PAGE = 26;
                const MC_ROWS_FIRST_PAGE = 16;
                const MC_ROWS_FIRST_PAGE_FIN = 12; // หน้าแรกเมื่อมีกล่องสรุปการเงิน (กล่องกินที่ประมาณ 4 แถว)
                const mcBE = (y) => Number(y) + 543;
                const mcShortDate = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); if (!m || +m[2] < 1 || +m[2] > 12) return '-'; return (+m[3]) + ' ' + MC_SHORT_MONTHS[+m[2] - 1] + ' ' + String(mcBE(m[1])).slice(-2); };
                const mcSort = (a, b) => (Number(a.queueNo) || 0) - (Number(b.queueNo) || 0) || String(a.orderDate || '').localeCompare(String(b.orderDate || '')) || String(a.id).localeCompare(String(b.id));
                const monthlyCoverOptions = computed(() => {
                    const map = {};
                    orders.value.forEach(o => { const k = orderMonthOf(o); if (/^\d{4}-\d{2}$/.test(k)) map[k] = (map[k] || 0) + 1; });
                    return Object.keys(map).sort().reverse().map(k => {
                        const [y, m] = k.split('-');
                        return { key: k, count: map[k], short: THAI_MONTHS_FULL[+m - 1] + '/' + String(mcBE(y)).slice(-2), label: 'พ.ศ. ' + mcBE(y) };
                    });
                });
                const monthlyCoverData = computed(() => {
                    const key = monthlyCover.value;
                    if (!key) return null;
                    const [y, m] = key.split('-');
                    const list = orders.value.filter(o => orderMonthOf(o) === key).slice().sort(mcSort);
                    const live = list.filter(o => o.status !== 'cancelled');
                    const sum = (arr, f) => arr.reduce((t, o) => t + (Number(f(o)) || 0), 0);
                    const byStatus = { pending: 0, in_progress: 0, ready: 0, completed: 0, cancelled: 0 };
                    list.forEach(o => { if (byStatus[o.status] !== undefined) byStatus[o.status]++; });
                    const range = (vals) => vals.length ? (Math.min(...vals) === Math.max(...vals) ? padNo(vals[0]) : padNo(Math.min(...vals)) + ' – ' + padNo(Math.max(...vals))) : '-';
                    const nums = (k) => list.map(o => parseInt(o[k], 10)).filter(n => !isNaN(n));
                    const dates = list.map(o => o.orderDate).filter(Boolean).sort();
                    const rows = list.map(o => ({
                        id: o.id, queue: o.queueNo || '-', no: o.orderNo || '-', date: mcShortDate(o.orderDate),
                        customer: o.customerName || '-', type: o.deliveryType === 'shipping' ? 'พัสดุ' : 'หน้าร้าน', due: mcShortDate(o.deliveryDate),
                        total: o.totalAmount, paid: o.depositAmount, remain: getRemainingBalance(o), status: statusLabelOf(o.status), cancelled: o.status === 'cancelled'
                    }));
                    // สรุปการเงินของเดือนนี้ จากแท็บบัญชีรายรับ-รายจ่าย (รายรับ = เงินที่รับจริงตามวันที่รับเงิน ออเดอร์ที่ยกเลิกไม่นับ)
                    let fin = null;
                    if (monthlyCoverWithFinance.value) {
                        const es = accAllEntries.value.filter(e => e.date.slice(0, 7) === key);
                        const income = accSum(es, 'income'), expense = accSum(es, 'expense');
                        const catMap = {};
                        es.filter(e => e.type === 'expense').forEach(e => { const k = e.category || 'อื่นๆ'; catMap[k] = (catMap[k] || 0) + e.amount; });
                        const cats = Object.entries(catMap).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
                        fin = { income, expense, net: income - expense, cats };
                    }
                    const firstN = fin ? MC_ROWS_FIRST_PAGE_FIN : MC_ROWS_FIRST_PAGE;
                    const pages = [];
                    pages.push(rows.slice(0, firstN));
                    for (let i = firstN; i < rows.length; i += MC_ROWS_PER_PAGE) pages.push(rows.slice(i, i + MC_ROWS_PER_PAGE));
                    const mName = THAI_MONTHS_FULL[+m - 1];
                    const adv = mName.replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, '').length;
                    const monthPt = adv <= 5 ? 92 : adv <= 6 ? 84 : adv <= 7 ? 74 : 66;
                    const period = '1 – ' + new Date(+y, +m, 0).getDate() + ' ' + mName + ' ' + mcBE(y);
                    return {
                        monthPt, period,
                        docNo: 'WO-' + mcBE(y) + '-' + m, monthName: THAI_MONTHS_FULL[+m - 1], monthEn: MC_EN_MONTHS[+m - 1],
                        be: mcBE(y), ce: y, yy: String(mcBE(y)).slice(-2), printDate: mcShortDate(localDateString()),
                        total: list.length, byStatus, sales: sum(live, o => o.totalAmount), paid: sum(live, o => o.depositAmount), due: sum(live, o => getRemainingBalance(o)),
                        shipping: list.filter(o => o.deliveryType === 'shipping').length, pickup: list.filter(o => o.deliveryType !== 'shipping').length,
                        noRange: range(nums('orderNo')), queueRange: range(nums('queueNo')),
                        dateRange: dates.length ? (dates[0] === dates[dates.length - 1] ? mcShortDate(dates[0]) : mcShortDate(dates[0]) + ' – ' + mcShortDate(dates[dates.length - 1])) : '-',
                        fin, pages
                    };
                });
                function openMonthlyCoverModal() {
                    const opts = monthlyCoverOptions.value;
                    if (!opts.some(o => o.key === monthlyCoverKey.value)) {
                        const cur = monthKey(new Date());
                        monthlyCoverKey.value = (opts.find(o => o.key === cur) || opts[0] || { key: '' }).key;
                    }
                    isMonthlyCoverOpen.value = true;
                }
                function printMonthlyCover() {
                    const key = monthlyCoverKey.value;
                    if (!key) { showToast('กรุณาเลือกเดือนก่อนครับ'); return; }
                    monthlyCover.value = key;
                    ordersToPrint.value = monthlyCoverWithOrders.value
                        ? orders.value.filter(o => orderMonthOf(o) === key && o.status !== 'cancelled').slice().sort(mcSort)
                        : [];
                    isMonthlyCoverOpen.value = false;
                    computePrintScales().then(() => { printNow(); });
                }
                const queueOpen = ref(true);
                const todayQueue = computed(() => {
                    const t = getTodayString(0);
                    return orders.value
                        .filter(o => !isFinishedStatus(o.status) && o.deliveryDate === t)
                        .sort((a, b) => (a.deliveryTime || '99:99').localeCompare(b.deliveryTime || '99:99') || String(a.queueNo || '').localeCompare(String(b.queueNo || '')));
                });
                const overdueCount = computed(() => orders.value.filter(o => !isFinishedStatus(o.status) && getDeliveryUrgency(o).type === 'overdue').length);
                function jumpToOrder(o) {
                    if (!filteredOrders.value.some(x => x.id === o.id)) clearAllFilters();
                    nextTick(() => {
                        const el = document.getElementById('order-row-' + o.id);
                        if (!el) return;
                        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        el.classList.add('flash-highlight');
                        setTimeout(() => el.classList.remove('flash-highlight'), 1800);
                    });
                }
                const isMoreMenuOpen = ref(false);
                const cardMoreId = ref(null); // which order card's "⋯" menu is open (desktop)
                document.addEventListener('click', () => { isMoreMenuOpen.value = false; cardMoreId.value = null; });
                document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { isMoreMenuOpen.value = false; cardMoreId.value = null; } });
                const isRangeOpen = ref(false);
                watch(isRangeOpen, (open) => { document.body.style.overflow = open ? 'hidden' : ''; });
                const rangeFrom = ref('');
                const rangeTo = ref('');
                const effectiveRange = computed(() => {
                    let a = rangeFrom.value, b = rangeTo.value;
                    if (!a && !b) return null;
                    if (!a) a = b;
                    if (!b) b = a; // only one end picked -> that single month
                    return a <= b ? { from: a, to: b } : { from: b, to: a }; // swapped ends are fixed automatically
                });
                const rangeLabel = computed(() => {
                    const r = effectiveRange.value;
                    if (!r) return '';
                    return r.from === r.to ? fmtMonth(r.from) : fmtMonth(r.from) + ' – ' + fmtMonth(r.to);
                });
                const rangeStats = computed(() => {
                    const r = effectiveRange.value;
                    if (!r) return null;
                    const inRange = orders.value.filter(o => { const m = orderMonthOf(o); return m && m >= r.from && m <= r.to; });
                    const cancelled = inRange.filter(o => o.status === 'cancelled').length;
                    const completed = inRange.filter(o => o.status === 'completed').length;
                    return { count: inRange.length - cancelled, completed, cancelled };
                });
                function setRangePreset(kind) {
                    const now = new Date(), y = now.getFullYear(), m = now.getMonth();
                    if (kind === 'thisMonth') { rangeFrom.value = rangeTo.value = monthKey(now); }
                    else if (kind === 'lastMonth') { rangeFrom.value = rangeTo.value = monthKey(new Date(y, m - 1, 1)); }
                    else if (kind === 'last3') { rangeFrom.value = monthKey(new Date(y, m - 2, 1)); rangeTo.value = monthKey(now); }
                    else if (kind === 'year') { rangeFrom.value = y + '-01'; rangeTo.value = y + '-12'; }
                    else if (kind === 'all') {
                        const ms = orders.value.map(orderMonthOf).filter(Boolean).sort();
                        if (!ms.length) return;
                        rangeFrom.value = ms[0]; rangeTo.value = ms[ms.length - 1];
                    }
                }
                function clearRange() { rangeFrom.value = ''; rangeTo.value = ''; }
                // ปุ่มลัด "เลยกำหนด": กดเพื่อดูเฉพาะที่เลยกำหนด กดอีกครั้งเพื่อกลับมาดูทั้งหมด (ตัวเลือกใน dropdown ถูกเอาออกแล้ว)
                function toggleOverdue() {
                    if (datePreset.value === 'overdue') { datePreset.value = 'all'; return; }
                    statusFilter.value = 'active'; datePreset.value = 'overdue';
                }
                // เลือกช่วงเดือนแล้วสถานะยังเป็น "กำลังดำเนินการ" -> สลับเป็น "ทั้งหมด" ให้เห็นออเดอร์ที่เสร็จ/ยกเลิกของเดือนนั้นด้วย
                watch(effectiveRange, (r, old) => { if (r && !old && statusFilter.value === 'active') statusFilter.value = 'all'; });
                // ตัวเลือกลัด "เดือนที่สั่ง" ในแถบตัวกรอง: all | m:this | m:last | m:custom (ช่วงที่เลือกเอง)
                const monthUi = computed(() => {
                    const r = effectiveRange.value;
                    if (!r) return 'all';
                    const now = new Date();
                    const tm = monthKey(now), lm = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
                    if (r.from === tm && r.to === tm) return 'm:this';
                    if (r.from === lm && r.to === lm) return 'm:last';
                    return 'm:custom';
                });
                function setMonthUi(v) {
                    if (v === 'all') clearRange();
                    else if (v === 'm:this') setRangePreset('thisMonth');
                    else if (v === 'm:last') setRangePreset('lastMonth');
                    else if (v === 'm:pick') { isFilterSheetOpen.value = false; isRangeOpen.value = true; }
                }
                function onMonthChange(e) {
                    setMonthUi(e.target.value);
                    nextTick(() => { e.target.value = monthUi.value; }); // ตัวเลือก "เลือกเอง…" ไม่ใช่ค่าจริง ให้ช่องกลับไปแสดงค่าที่ใช้อยู่
                }
                const pendingCount = computed(() => orders.value.filter(o => o.status === 'pending' || o.status === 'in_progress').length);
                const pickupCount = computed(() => orders.value.filter(o => o.deliveryType === 'pickup' && o.status !== 'cancelled').length);
                const shippingCount = computed(() => orders.value.filter(o => o.deliveryType === 'shipping' && o.status !== 'cancelled').length);
                const totalDepositSum = computed(() => orders.value.reduce((sum, o) => sum + (o.status === 'cancelled' ? 0 : (Number(o.depositAmount) || 0)), 0));
                const totalRemainingSum = computed(() => orders.value.reduce((sum, o) => sum + getRemainingBalance(o), 0));
                const formRemainingAmount = computed(() => {
                    const total = formItemizedMode.value ? formItemsGrandTotal.value : (Number(form.value.totalAmount) || 0);
                    return Math.max(0, total - (Number(form.value.depositAmount) || 0));
                });
                const formHasPayments = computed(() => isEditing.value && Array.isArray(form.value.payments) && form.value.payments.length > 0);

                const formItemsTotal = computed(() => {
                    return (form.value.items || []).reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(item.price) || 0), 0);
                });

                const formItemsGrandTotal = computed(() => {
                    const shippingFee = form.value.deliveryType === 'shipping' ? (Number(form.value.shippingFee) || 0) : 0;
                    return formItemsTotal.value + shippingFee;
                });

                function toggleFormItemizedMode() {
                    formItemizedMode.value = !formItemizedMode.value;
                    if (formItemizedMode.value && (!form.value.items || form.value.items.length === 0)) {
                        // Seed with one row from whatever's already in the free-text products field
                        form.value.items = [{ id: Date.now(), details: form.value.products || '', qty: 1, unit: 'ช่อ', price: form.value.totalAmount || 0 }];
                    }
                }

                // ===== เติมสินค้าจากหน้าร้าน (เฟส 1: ค้นแล้วเลือก เติมชื่อ/ราคา/หน่วยให้) =====
                // สินค้าที่มีหลายแบบ (หลายราคา) เติมแค่ชื่อ แล้วให้กรอกราคาเอง — เฟส 2 จะเพิ่มตัวเลือกแบบ
                const productCatalog = ref([]);
                const suggestForId = ref(null);
                const suggestIndex = ref(-1);
                const UNIT_BY_CAT = { 'ช่อดอกไม้': 'ช่อ', 'กรอบรูป': 'กรอบ', 'กระถาง': 'กระถาง' };

                function toOrderProduct(p) {
                    if (!p || typeof p !== 'object') return null;
                    const name = String(p.name || '').trim();
                    if (!name) return null;
                    const prices = (Array.isArray(p.variants) ? p.variants : []).map(v => Number(v && v.price)).filter(n => n > 0);
                    const single = Number(p.price) > 0 ? Number(p.price) : null;
                    let price = null, priceLabel = 'ใส่ราคาเอง';
                    if (prices.length) {
                        const lo = Math.min(...prices), hi = Math.max(...prices);
                        priceLabel = lo === hi ? '฿' + formatNumber(lo) + ' (หลายแบบ)' : '฿' + formatNumber(lo) + '–' + formatNumber(hi) + ' (หลายแบบ)';
                    } else if (single != null) {
                        price = single; priceLabel = '฿' + formatNumber(single);
                    }
                    // รูปหลักของสินค้า (เฉพาะสินค้าที่มีรูปที่ตัวสินค้าเอง — สินค้าหลายแบบรูปขึ้นกับแบบ ไว้เฟส 2)
                    // หารูปตามลำดับ: image → images[0] → รูปแรกในรายการสี/แบบ (colors) → รูปของตัวเลือกหลายราคา (variants) แบบราคาถูกสุด
                    const imgOf = (o) => !o ? '' : (typeof o.image === 'string' && o.image.trim()) ? o.image.trim()
                        : (Array.isArray(o.images) && typeof o.images[0] === 'string' ? o.images[0].trim() : '');
                    let rawImg = imgOf(p);
                    if (!rawImg && Array.isArray(p.colors)) {
                        for (const c of p.colors) { rawImg = imgOf(c); if (rawImg) break; }
                    }
                    if (!rawImg && Array.isArray(p.variants)) {
                        const withImg = p.variants.filter(v => imgOf(v)).sort((a, b) => (Number(a.price) || 1e12) - (Number(b.price) || 1e12));
                        if (withImg.length) rawImg = imgOf(withImg[0]);
                    }
                    const image = (rawImg && !/^(https?:|data:)/i.test(rawImg)) ? encodeURI(rawImg.replace(/\\/g, '/')) : rawImg; // บางรายการเก็บ path แบบ \\ ต้องแปลงเป็น /
                    const fixPath = (r) => (r && !/^(https?:|data:)/i.test(r)) ? encodeURI(r.replace(/\\/g, '/')) : r;
                    const variants = (Array.isArray(p.variants) ? p.variants : [])
                        .filter(v => v && Number(v.price) > 0)
                        .map(v => ({
                            label: (Array.isArray(v.match) && v.match.length ? v.match.join(', ') : String(v.tag || '')).trim(),
                            price: Number(v.price),
                            image: fixPath(imgOf(v))
                        }))
                        .sort((a, b) => a.price - b.price);
                    const samePrice = variants.length && variants.every(v => v.price === variants[0].price) ? variants[0].price : null;
                    const normAddons = (arr) => (Array.isArray(arr) ? arr : [])
                        .filter(a => a && String(a.name || '').trim())
                        .map(a => ({ name: String(a.name).trim(), price: Number(a.price) || 0 }));
                    // ตัวเลือกให้กดเลือก: แบบหลายราคา (variants) ก่อน ถ้าไม่มีใช้รายการสี/แบบ (colors) ที่ราคาเดียวกัน
                    let choices = variants;
                    if (!choices.length && Array.isArray(p.colors) && p.colors.length > 1) {
                        choices = p.colors.filter(c => c && String(c.name || '').trim()).map(c => ({
                            label: String(c.name).trim(), price: null, image: fixPath(imgOf(c)), addons: normAddons(c.addons)
                        }));
                    }
                    return {
                        id: String(p.id || name), name, price, priceLabel, image, variants, samePrice,
                        choices, addons: normAddons(p.addons), cat: String(p.cat || ''), flowerType: String(p.flowerType || ''),
                        unit: UNIT_BY_CAT[p.cat] || '',
                        hay: [p.id, name, p.flowerType, p.cat].filter(Boolean).join(' ').toLowerCase()
                    };
                }

                async function loadProductCatalog() {
                    let list = null;
                    try {
                        if (window.SUPABASE_URL && window.SUPABASE_KEY) {
                            // อ่านจาก Supabase (ตาราง shop_catalog ใครก็อ่านได้) — ตั้งค่าที่ supabase-config.js
                            const base = String(window.SUPABASE_URL).replace(/\/+$/, '');
                            const res = await fetch(base + '/rest/v1/shop_catalog?id=eq.1&select=json_data', { headers: { apikey: window.SUPABASE_KEY }, cache: 'no-store' });
                            if (!res.ok) throw new Error('supabase ' + res.status);
                            const rows = await res.json();
                            const raw = rows && rows[0] && rows[0].json_data;
                            if (typeof raw === 'string') list = JSON.parse(raw);
                        }
                    } catch (err) { console.warn('โหลดสินค้าจาก Supabase ไม่ได้', err); }
                    const products = (Array.isArray(list) ? list : []).map(toOrderProduct).filter(Boolean);
                    // ของเสริม (เช่น กล่องใส่กรอบรูป) ให้ค้นหา/เลือกได้เองด้วย — รวมชื่อ+ราคาที่ซ้ำกัน
                    const addonSeen = new Set();
                    products.slice().forEach(pr => {
                        const all = [...(pr.addons || [])];
                        (pr.choices || []).forEach(ch => (ch.addons || []).forEach(a => all.push(a)));
                        all.forEach(a => {
                            const key = a.name + '|' + a.price;
                            if (addonSeen.has(key)) return;
                            addonSeen.add(key);
                            products.push({
                                id: 'addon:' + key, name: a.name, price: a.price, priceLabel: '฿' + formatNumber(a.price) + ' (ของเสริม)',
                                image: '', variants: [], samePrice: null, choices: [], addons: [], cat: 'ของเสริม', flowerType: '',
                                unit: 'ชิ้น', hay: (a.name + ' ของเสริม').toLowerCase()
                            });
                        });
                    });
                    productCatalog.value = products;
                }

                function suggestionsFor(item) { return searchCatalog(item.details); }
                function searchCatalog(text) {
                    const q = String(text || '').toLowerCase().trim();
                    if (!q) return [];
                    const tokens = q.split(/\s+/);
                    const all = productCatalog.value;
                    if (all.some(p => p.name.toLowerCase() === q)) return []; // เลือกไปแล้ว ไม่ต้องเสนออีก
                    const score = (p) => (p.id.toLowerCase() === q ? 3 : p.id.toLowerCase().startsWith(q) ? 2 : p.name.toLowerCase().startsWith(q) ? 1 : 0);
                    return all.filter(p => tokens.every(t => p.hay.includes(t)))
                        .sort((a, b) => score(b) - score(a))
                        .slice(0, 8);
                }

                function onItemInput(item) {
                    formErrors.value.items = '';
                    suggestForId.value = item.id;
                    suggestIndex.value = -1;
                }
                function onItemFocus(item) {
                    if (String(item.details || '').trim()) { suggestForId.value = item.id; suggestIndex.value = -1; }
                }
                function onItemKeydown(e, item) {
                    if (e.isComposing || e.ctrlKey || e.metaKey) return;
                    if (suggestForId.value !== item.id) return;
                    const list = suggestionsFor(item);
                    if (!list.length) return;
                    if (e.key === 'ArrowDown') { e.preventDefault(); suggestIndex.value = (suggestIndex.value + 1) % list.length; }
                    else if (e.key === 'ArrowUp') { e.preventDefault(); suggestIndex.value = suggestIndex.value <= 0 ? list.length - 1 : suggestIndex.value - 1; }
                    else if (e.key === 'Enter' && suggestIndex.value >= 0 && list[suggestIndex.value]) {
                        // เลือกรายการที่ไฮไลต์ไว้ (ถ้ายังไม่ได้กดลูกศรลง Enter จะทำงานตามเดิม = ไปช่องถัดไป)
                        e.preventDefault(); e.stopPropagation();
                        pickProduct(item, list[suggestIndex.value]);
                    }
                    else if (e.key === 'Escape') { e.stopPropagation(); suggestForId.value = null; }
                }
                // ใส่รูปสินค้าที่เลือกลงช่อง "รูปภาพตัวอย่าง" (เก็บเป็น path ของรูปบนเว็บ ไม่ซ้ำ ไม่เกิน MAX_ORDER_IMAGES)
                // ===== เฟส 3: ของเสริม + เลือกจากหน้าร้านตามหมวด =====
                const itemMeta = ref({}); // item.id -> { pid, choice } หรือ { addonOf, name } (แถวที่เพิ่มจากของเสริม)
                function setItemMeta(id, meta) { itemMeta.value = { ...itemMeta.value, [id]: meta }; }
                function newFormItemRow(props) {
                    form.value.items.push({ id: Date.now() + Math.random(), details: '', qty: 1, unit: 'ช่อ', price: '', ...props });
                    return form.value.items[form.value.items.length - 1];
                }
                function addonsFor(item) {
                    const m = itemMeta.value[item.id];
                    if (!m || !m.pid) return [];
                    const p = productCatalog.value.find(x => x.id === m.pid);
                    if (!p) return [];
                    let list = p.addons;
                    if (p.choices && p.choices.length) {
                        const c = m.choice ? p.choices.find(x => x.label === m.choice) : null;
                        if (c && c.addons && c.addons.length) list = c.addons;
                        else if (!list.length) { // ยังไม่ได้เลือกสี: ใช้ของเสริมที่พบในสีต่างๆ (ไม่ซ้ำชื่อ)
                            const seen = new Set(); list = [];
                            p.choices.forEach(ch => (ch.addons || []).forEach(a => { if (!seen.has(a.name)) { seen.add(a.name); list.push(a); } }));
                        }
                    }
                    return list.filter(a => !form.value.items.some(r => { const rm = itemMeta.value[r.id]; return rm && rm.addonOf === item.id && rm.name === a.name; }));
                }
                function addAddon(item, a) {
                    const idx = form.value.items.findIndex(r => r.id === item.id);
                    if (idx === -1) return;
                    const id = Date.now() + Math.random();
                    form.value.items.splice(idx + 1, 0, { id, details: a.name, qty: Number(item.qty) > 0 ? item.qty : 1, unit: 'ชิ้น', price: a.price });
                    setItemMeta(id, { addonOf: item.id, name: a.name });
                    formErrors.value.items = '';
                }
                const quick = ref({ cat: '', type: '' });
                const QUICK_CAT_ORDER = ['ช่อดอกไม้', 'กรอบรูป', 'กระถาง', 'อื่นๆ'];
                const quickCats = computed(() => {
                    const have = [...new Set(productCatalog.value.map(p => p.cat).filter(Boolean))];
                    return have.sort((a, b) => {
                        const ia = QUICK_CAT_ORDER.indexOf(a), ib = QUICK_CAT_ORDER.indexOf(b);
                        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
                    });
                });
                const quickTypes = computed(() => {
                    if (!quick.value.cat) return [];
                    const count = {};
                    productCatalog.value.filter(p => p.cat === quick.value.cat && p.flowerType).forEach(p => { count[p.flowerType] = (count[p.flowerType] || 0) + 1; });
                    return Object.keys(count).sort((a, b) => count[b] - count[a]);
                });
                const quickList = computed(() => productCatalog.value.filter(p => p.cat === quick.value.cat && (!quick.value.type || p.flowerType === quick.value.type)));
                function toggleQuickCat(c) { quick.value = quick.value.cat === c ? { cat: '', type: '' } : { cat: c, type: '' }; }
                function pickFromQuick(p) {
                    const last = form.value.items[form.value.items.length - 1];
                    const target = (last && !String(last.details || '').trim() && !(Number(last.price) > 0)) ? last : newFormItemRow({});
                    quick.value = { cat: '', type: '' };
                    pickProduct(target, p);
                    nextTick(() => {
                        const el = document.querySelector('[data-item-details="' + target.id + '"]');
                        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
                    });
                }

                // ===== เฟส 2: เลือกแบบ/ราคา สำหรับสินค้าที่มีหลายแบบ =====
                const variantPanel = ref({ itemId: null, p: null });
                function closeVariantPanel() { variantPanel.value = { itemId: null, p: null }; }
                document.addEventListener('mousedown', (e) => {
                    if (variantPanel.value.itemId && !(e.target.closest && e.target.closest('[data-variant-panel]'))) closeVariantPanel();
                });
                document.addEventListener('keydown', (e) => {
                    if (e.key === 'Escape' && variantPanel.value.itemId) { e.stopPropagation(); closeVariantPanel(); }
                }, true);
                function pickVariant(item, p, v) {
                    item.details = v.label ? p.name + ' (' + v.label + ')' : p.name;
                    if (v.price != null) item.price = v.price;
                    if (p.unit) item.unit = p.unit;
                    setItemMeta(item.id, { pid: p.id, choice: v.label });
                    addProductImageToForm(item, { image: v.image || p.image });
                    closeVariantPanel();
                    formErrors.value.items = '';
                    nextTick(() => {
                        const el = document.querySelector('[data-item-qty="' + item.id + '"]');
                        if (el) { el.focus(); try { el.select(); } catch (_) {} }
                    });
                }

                // จำว่ารูปไหนระบบเติมให้แถวสินค้าแถวไหน (item.id -> url) เพื่อเปลี่ยน/ลบรูปตามเมื่อแถวเปลี่ยนสินค้าหรือถูกลบ
                // รูปที่แนบเอง หรือรูปที่ผู้ใช้หมุนแล้ว จะไม่ถูกแตะ
                const autoImageByItem = new Map();
                function releaseAutoImage(itemId) {
                    const url = autoImageByItem.get(itemId);
                    if (url === undefined) return;
                    autoImageByItem.delete(itemId);
                    for (const u of autoImageByItem.values()) { if (u === url) return; } // แถวอื่นยังใช้รูปนี้อยู่
                    const imgs = form.value.images || [];
                    const idx = imgs.findIndex(im => im && im.url === url && !im.rotation);
                    if (idx !== -1) imgs.splice(idx, 1);
                }
                function addProductImageToForm(item, p) {
                    if (!Array.isArray(form.value.images)) form.value.images = [];
                    const imgs = form.value.images;
                    // เลือกสินค้าเดิมซ้ำ และรูปยังอยู่ — ไม่ต้องทำอะไร
                    if (p && p.image && autoImageByItem.get(item.id) === p.image && imgs.some(im => im && im.url === p.image)) return;
                    releaseAutoImage(item.id); // เปลี่ยนสินค้าในแถวนี้ — เอารูปเก่าที่ระบบเติมให้ออกก่อน
                    if (!p || !p.image) return;
                    if (imgs.some(im => im && im.url === p.image)) {
                        // มีรูปนี้อยู่แล้ว: ถ้าเป็นรูปที่แถวอื่นเติมไว้ ให้ผูกกับแถวนี้ด้วย (ถ้าแนบเอง ไม่ผูก จะได้ไม่ถูกลบ)
                        for (const u of autoImageByItem.values()) { if (u === p.image) { autoImageByItem.set(item.id, p.image); break; } }
                        return;
                    }
                    if (imgs.length >= MAX_ORDER_IMAGES) {
                        showToast(`รูปตัวอย่างเต็ม ${MAX_ORDER_IMAGES} รูปแล้ว ไม่ได้เพิ่มรูปสินค้านี้ให้ครับ`);
                        return;
                    }
                    imgs.push({ url: p.image, rotation: 0 });
                    autoImageByItem.set(item.id, p.image);
                }
                function pickProduct(item, p) {
                    item.details = p.name;
                    const hasChoices = !!(p.choices && p.choices.length);
                    // เปลี่ยนสินค้าในแถวนี้ — แถวของเสริมที่เคยเพิ่มไว้ของสินค้าเก่า ยังอยู่ (ลบเองได้) แต่ไม่ผูกกับแถวนี้แล้ว เพื่อให้ปุ่มของเสริมของสินค้าใหม่ขึ้นครบ
                    if (Object.values(itemMeta.value).some(m => m && m.addonOf === item.id)) {
                        const nm = {};
                        for (const [k, m] of Object.entries(itemMeta.value)) { if (!(m && m.addonOf === item.id)) nm[k] = m; }
                        itemMeta.value = nm;
                    }
                    setItemMeta(item.id, { pid: p.id, choice: '' });
                    if (p.price != null) item.price = p.price;
                    else item.price = (p.samePrice != null) ? p.samePrice : ''; // ไม่ให้ราคาเก่าของสินค้าก่อนหน้าค้างอยู่
                    if (p.unit) item.unit = p.unit;
                    suggestForId.value = null;
                    suggestIndex.value = -1;
                    formErrors.value.items = '';
                    addProductImageToForm(item, p);
                    if (hasChoices) { variantPanel.value = { itemId: item.id, p }; return; } // เปิดตัวเลือกแบบ/สีให้กดเลือก
                    closeVariantPanel();
                    nextTick(() => {
                        const el = document.querySelector('[data-item-' + (p.price != null ? 'qty' : 'price') + '="' + item.id + '"]');
                        if (el) { el.focus(); try { el.select(); } catch (_) {} }
                    });
                }

                function addFormItem() {
                    const id = Date.now() + Math.random();
                    form.value.items.push({ id, details: '', qty: 1, unit: 'ช่อ', price: '' });
                    nextTick(() => {
                        const el = document.querySelector('[data-item-details="' + id + '"]');
                        if (el) el.focus();
                    });
                }

                // Old orders saved as free text (no item rows): split the text into rows and keep the total unchanged
                function seedItemsFromOrder(order) {
                    const ship = order.deliveryType === 'shipping' ? (Number(order.shippingFee) || 0) : 0;
                    const base = Math.max(0, (Number(order.totalAmount) || 0) - ship);
                    const lines = String(order.products || '').split('\n').map(t => t.trim()).filter(Boolean);
                    if (!lines.length) lines.push('');
                    return lines.map((t, idx) => ({ id: Date.now() + idx + Math.random(), details: t, qty: 1, unit: 'ช่อ', price: idx === 0 && base ? base : '' }));
                }

                function removeFormItem(id) {
                    if (form.value.items.length <= 1) return;
                    releaseAutoImage(id);
                    if (variantPanel.value.itemId === id) closeVariantPanel();
                    if (itemMeta.value[id]) { const m = { ...itemMeta.value }; delete m[id]; itemMeta.value = m; }
                    form.value.items = form.value.items.filter(i => i.id !== id);
                }

                const filteredOrders = computed(() => {
                    const todayStr = getTodayString(0);
                    const tomorrowStr = getTodayString(1);
                    const monthRange = effectiveRange.value; // ช่วงเดือนที่สั่ง (ใช้ค่าเดียวกับการ์ดนับออเดอร์)

                    return orders.value.filter(order => {
                        if (monthRange) { const mo = orderMonthOf(order); if (!mo || mo < monthRange.from || mo > monthRange.to) return false; }
                        const q = searchQuery.value.toLowerCase().trim();
                        const matchesSearch = !q || order.customerName.toLowerCase().includes(q) || order.products.toLowerCase().includes(q) || (order.customerPhone && order.customerPhone.includes(q)) || (order.trackingNumber && order.trackingNumber.toLowerCase().includes(q));
                        let matchesFilter = filterType.value === 'all' || order.deliveryType === filterType.value;
                        // 'active' = everything not completed/cancelled. While searching, look across every status
                        // so an older (hidden) order can still be found by name/phone/tracking number.
                        let matchesStatus = statusFilter.value === 'all'
                            || (statusFilter.value === 'active' && unpaidOnly.value && getRemainingBalance(order) > 0) // unpaid view also lists completed-but-unpaid orders
                            || (statusFilter.value === 'active'
                                ? (q !== '' || !isFinishedStatus(order.status))
                                : order.status === statusFilter.value);
                        let matchesDate = datePreset.value === 'all' || (datePreset.value === 'today' && order.deliveryDate === todayStr) || (datePreset.value === 'tomorrow' && order.deliveryDate === tomorrowStr) || (datePreset.value === 'overdue' && getDeliveryUrgency(order).type === 'overdue');
                        return matchesSearch && matchesFilter && matchesStatus && matchesDate && (!unpaidOnly.value || getRemainingBalance(order) > 0);
                    }).sort((a, b) => {
                        // Finished orders (completed/cancelled) always sink to the bottom, regardless of
                        // sort mode, so the active work stays uncluttered at the top of the list.
                        const aDone = (a.status === 'completed' || a.status === 'cancelled') ? 1 : 0;
                        const bDone = (b.status === 'completed' || b.status === 'cancelled') ? 1 : 0;
                        if (aDone !== bDone) return aDone - bDone;

                        if (sortBy.value === 'delivery_asc') {
                            const ad = a.deliveryDate ? new Date(a.deliveryDate).getTime() : Infinity;
                            const bd = b.deliveryDate ? new Date(b.deliveryDate).getTime() : Infinity;
                            if (ad !== bd) return ad < bd ? -1 : 1;
                            const at = a.deliveryTime || '99:99', bt = b.deliveryTime || '99:99';
                            return at === bt ? 0 : (at < bt ? -1 : 1);
                        }
                        if (sortBy.value === 'order_desc' || sortBy.value === 'order_asc') {
                            // เรียงตามวันที่สั่ง (ถ้าวันเดียวกันใช้ id ตัดสิน) ออเดอร์ที่ไม่มีวันที่สั่งไปท้ายสุด
                            const ao = String(a.orderDate || ''), bo = String(b.orderDate || '');
                            if (!ao !== !bo) return ao ? -1 : 1;
                            const dir = sortBy.value === 'order_desc' ? -1 : 1;
                            if (ao !== bo) return (ao < bo ? -1 : 1) * dir;
                            return String(a.id).localeCompare(String(b.id)) * dir;
                        }
                        if (sortBy.value === 'remaining_desc') return getRemainingBalance(b) - getRemainingBalance(a);
                        return 0;
                    });
                });

                // ---------- ลิงก์ Google Maps จุดนัดรับ ----------
                function normalizeMapLink(v) {
                    v = String(v || '').trim();
                    if (!v) return '';
                    if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
                    return v;
                }
                function isGoogleMapsLink(v) {
                    try {
                        const u = new URL(normalizeMapLink(v));
                        const h = u.hostname.toLowerCase();
                        const p = u.pathname.toLowerCase();
                        if (h === 'maps.app.goo.gl' || h === 'maps.google.com') return true;
                        if (h === 'goo.gl' || h === 'www.goo.gl') return p.startsWith('/maps');
                        return /^(www\.)?google\.[a-z.]+$/.test(h) && p.startsWith('/maps');
                    } catch (e) { return false; }
                }
                // ลิงก์ที่ใช้เปิดแผนที่: ใช้ mapLink ก่อน ออเดอร์เก่าที่มีแต่พิกัด lat/lng ยังเปิดได้
                function mapUrlOf(order) {
                    if (!order) return '';
                    const link = normalizeMapLink(order.mapLink);
                    if (link) return link;
                    if (order.lat && order.lng) return `https://www.google.com/maps/dir/?api=1&destination=${order.lat},${order.lng}`;
                    return '';
                }

                function formatNumber(num) { return new Intl.NumberFormat('th-TH').format(num || 0); }
                function deliveryLabel(d) { return d ? formatDate(d) : 'ยังไม่กำหนดวัน'; }
                function timeSuffix(o) { return (o && o.deliveryType === 'pickup' && o.deliveryDate && o.deliveryTime) ? ' · ' + o.deliveryTime + ' น.' : ''; }
                function formatDate(dateStr) {
                    if (!dateStr) return '-';
                    return new Date(dateStr).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
                }

                function getStatusClass(status) {
                    switch (status) {
                        case 'pending': return 'bg-amber-50 text-amber-800 border-amber-300';
                        case 'in_progress': return 'bg-sky-50 text-sky-800 border-sky-300';
                        case 'ready': return 'bg-indigo-50 text-indigo-800 border-indigo-300';
                        case 'completed': return 'bg-emerald-50 text-emerald-800 border-emerald-300';
                        case 'cancelled': return 'bg-slate-100 text-slate-500 border-slate-300';
                        default: return 'bg-slate-50 text-slate-700 border-slate-200';
                    }
                }

                function getProgressWidth(status) {
                    return status === 'pending' ? 0 : status === 'in_progress' ? 33 : status === 'ready' ? 66 : 100;
                }
                function isStepActive(currentStatus, step) {
                    const steps = ['pending', 'in_progress', 'ready', 'completed'];
                    return steps.indexOf(step) <= steps.indexOf(currentStatus);
                }
                function getProgressColor(status) { return status === 'completed' ? 'bg-emerald-400' : 'bg-pink-400'; }
                function getProgressDotColor(status) { return status === 'completed' ? 'bg-emerald-500 border-emerald-500' : 'bg-pink-500 border-pink-500'; }

                const unpaidConfirm = ref(null);
                function handleStatusChange(order, event) {
                    const newStatus = event.target.value;
                    // Marking as completed while money is still owed: ask first, and snap the dropdown back until the user decides
                    if (newStatus === 'completed' && order.status !== 'completed' && getRemainingBalance(order) > 0) {
                        event.target.value = order.status;
                        unpaidConfirm.value = {
                            id: order.id, name: order.customerName || '',
                            total: Number(order.totalAmount) || 0,
                            paid: Number(order.depositAmount) || 0,
                            remaining: getRemainingBalance(order)
                        };
                        return;
                    }
                    applyStatusChange(order, newStatus);
                }
                function resolveUnpaid(choice) {
                    const u = unpaidConfirm.value;
                    unpaidConfirm.value = null;
                    if (!u || choice === 'cancel') return;
                    const order = orders.value.find(o => o.id === u.id);
                    if (!order) return;
                    applyStatusChange(order, 'completed', choice === 'paid' ? { payRemaining: true } : null);
                }
                function applyStatusChange(order, newStatus, opts) {
                    const payRemaining = !!(opts && opts.payRemaining);
                    const prev = { status: order.status, completedAt: order.completedAt || '' };
                    order.status = newStatus;
                    const statusUpdate = { status: newStatus };
                    if (newStatus === 'completed') {
                        statusUpdate.completedAt = localDateString();
                    } else if (order.completedAt) {
                        statusUpdate.completedAt = '';
                    }
                    order.completedAt = statusUpdate.completedAt !== undefined ? statusUpdate.completedAt : order.completedAt;
                    let doneMsg = 'อัปเดตสถานะเรียบร้อย';
                    if (statusFilter.value === 'active' && isFinishedStatus(newStatus)) {
                        // The card is about to leave this view — drop it from the print selection and tell the user where it went
                        selectedForPrint.value = selectedForPrint.value.filter(id => id !== order.id);
                        doneMsg = newStatus === 'completed' ? 'ย้ายไปที่ \"ส่งสำเร็จ\" แล้ว' : 'ย้ายไปที่ \"ยกเลิก\" แล้ว';
                    }
                    const back = { status: prev.status, completedAt: prev.completedAt };
                    let write, undoWrite;
                    if (payRemaining) {
                        // รับชำระส่วนที่เหลือ = เพิ่มรายการรับเงินวันนี้ พร้อมเปลี่ยนสถานะในธุรกรรมเดียว
                        const entryId = newPaymentId(), today = localDateString();
                        write = () => mutatePayments(order.id, (list, d) => {
                            const rest = roundMoney((Number(d.totalAmount) || 0) - sumPayments(list));
                            if (rest > 0) list.push({ id: entryId, date: today, amount: rest, method: '', note: 'ชำระส่วนที่เหลือตอนส่งมอบ' });
                        }, statusUpdate);
                        undoWrite = () => mutatePayments(order.id, list => list.filter(p => p.id !== entryId), back);
                    } else {
                        write = () => db.collection('orders').doc(order.id).update(statusUpdate);
                        undoWrite = () => db.collection('orders').doc(order.id).update(back);
                    }
                    write().catch(() => showToast('อัปเดตสถานะไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                    showToast(doneMsg, () => {
                        Object.assign(order, back);
                        undoWrite().catch(() => showToast('ย้อนกลับไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                        showToast('ย้อนกลับแล้ว');
                    });
                }

                function showToast(msg, undoFn) {
                    clearTimeout(toastTimer);
                    toastMessage.value = msg;
                    toastUndo.value = undoFn || null;
                    toastTimer = setTimeout(() => { toastMessage.value = ''; toastUndo.value = null; }, undoFn ? 6000 : 3000);
                }
                function runToastUndo() {
                    const fn = toastUndo.value;
                    clearTimeout(toastTimer);
                    toastMessage.value = ''; toastUndo.value = null;
                    if (fn) fn();
                }

                // Work Order Print Functions
                //
                // Each work order must fit on exactly one A4 page even when the product list is long.
                // Rather than letting long content get clipped (the old bug), we briefly render the
                // order off-screen at natural size, measure how tall it really is, and — if it's taller
                // than one page's usable area — shrink it down (uniform scale + compensating width, so
                // text/images stay proportional, not squashed) until it fits exactly one page.
                function computePrintScales() {
                    return new Promise((resolve) => {
                        printScaleMap.value = {};
                        isMeasuringPrint.value = true;
                        nextTick(() => waitForPrintImages().then(() => {
                            const PX_PER_MM = 96 / 25.4;
                            const PAGE_PADDING_PX = 64; // Tailwind p-8 (2rem top + 2rem bottom) on .print-page
                            const budgetPx = (272 * PX_PER_MM) - PAGE_PADDING_PX;
                            const newScales = {};
                            ordersToPrint.value.forEach(order => {
                                const el = document.querySelector(`#printable-work-orders [data-print-order-id="${order.id}"]`);
                                if (!el) return;
                                const naturalHeight = el.scrollHeight;
                                if (naturalHeight > budgetPx) {
                                    newScales[order.id] = budgetPx / naturalHeight;
                                }
                            });
                            printScaleMap.value = newScales;
                            isMeasuringPrint.value = false;
                            // wait for the scaled layout to be applied before the caller opens the print dialog
                            nextTick(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                        }));
                    });
                }

                // Wait (max ~3s) until every image in the work-order print area has loaded, so the
                // measured height is the real one even the first time a photo is used.
                function waitForPrintImages() {
                    const imgs = Array.from(document.querySelectorAll('#printable-work-orders img'));
                    const pending = imgs.filter(img => !img.complete);
                    const loaded = Promise.all(pending.map(img => new Promise(res => {
                        img.addEventListener('load', res, { once: true });
                        img.addEventListener('error', res, { once: true });
                    })));
                    const timeout = new Promise(res => setTimeout(res, 3000));
                    return Promise.race([loaded, timeout]).then(() => new Promise(res => requestAnimationFrame(() => res())));
                }

                function getPrintScaleStyle(orderId) {
                    const scale = printScaleMap.value[orderId];
                    if (!scale || scale >= 1) return {};
                    // Widen first, then scale down by the same factor: net width stays 100%,
                    // net height shrinks to fit — content shrinks proportionally, no distortion.
                    return {
                        transform: `scale(${scale})`,
                        width: `${100 / scale}%`
                    };
                }

                function printSingleWorkOrder(order) {
                    monthlyCover.value = null;
                    ordersToPrint.value = [order];
                    computePrintScales().then(() => {
                        printNow();
                    });
                }

                function openBatchPrintModal() {
                    if (selectedForPrint.value.length === 0) {
                        showToast('กรุณาติ๊กเลือกออเดอร์ที่ต้องการพิมพ์ใบสั่งงานก่อนครับ');
                        return;
                    }
                    monthlyCover.value = null;
                    ordersToPrint.value = orders.value.filter(o => selectedForPrint.value.includes(o.id));
                    computePrintScales().then(() => {
                        printNow();
                    });
                }

                function openReceiptModal(order) { receiptTarget.value = order; }
                function triggerPrintReceipt() { printNow(); }

                // Customer Notification Message Functions
                function openMessageModal(order) {
                    messageSourceOrder.value = order;

                    if (order.items && order.items.length > 0) {
                        // Order already has a proper itemized breakdown set at creation time — use it as-is
                        messageItems.value = order.items.map((item, idx) => ({
                            id: Date.now() + idx,
                            details: item.details || '',
                            qty: item.qty || 1,
                            unit: item.unit || 'ช่อ',
                            price: item.price || 0,
                            note: item.note || ''
                        }));
                    } else {
                        const lines = (order.products || '').split('\n').map(l => l.trim()).filter(Boolean);
                        if (lines.length > 1) {
                            // Multiple lines in the order's product description → one item row per line,
                            // price left blank for staff to fill in per item (can't guess how the total splits)
                            messageItems.value = lines.map((line, idx) => ({
                                id: Date.now() + idx,
                                details: line,
                                qty: 1,
                                unit: 'ช่อ',
                                price: 0
                            }));
                        } else {
                            // Single line (or empty) → keep the convenient default of using the order's total as-is
                            messageItems.value = [{
                                id: Date.now(),
                                details: lines[0] || order.products || '',
                                qty: 1,
                                unit: 'ช่อ',
                                price: order.totalAmount || 0
                            }];
                        }
                    }

                    messageForm.value = {
                        shippingMethod: order.deliveryType === 'pickup' ? 'pickup' : 'shipping',
                        shippingFee: order.shippingFee || 0,
                        pickupLocation: order.deliveryType === 'pickup' ? (order.location || '') : '',
                        deliveryDateText: order.deliveryDate ? deliveryLabel(order.deliveryDate) + (order.deliveryType === 'pickup' && order.deliveryTime ? ' เวลา ' + order.deliveryTime + ' น.' : '') : '',
                        paymentMode: order.paymentMode || 'default',
                        fullPay: order.totalAmount || 0,
                        deposit: 0,
                        includeNote: true
                    };
                    messageDepositManual.value = false;
                    messageForm.value.deposit = calcDeposit(messageForm.value.fullPay);
                    loadDepositPercent();
                    isMessageModalOpen.value = true;
                    messageMobileTab.value = 'form';
                }

                // ---------- มัดจำ: คำนวณจาก % คงที่ (ตั้งค่าร่วมกันทุกเครื่อง) ปัดเป็นจำนวนเต็ม ----------
                // เก็บเป็นไฟล์ settings/deposit-percent.json ใน bucket order-photos (แบบเดียวกับรูป QR) · ไม่ได้ก็ใช้ค่าในเครื่องแทน
                const DEP_PATH = 'settings/deposit-percent.json';
                const DEP_LOCAL_KEY = 'sfb-deposit-percent';
                const depositPercent = ref(50);
                const depositPercentSaving = ref(false);
                const messageDepositManual = ref(false); // พิมพ์ยอดมัดจำเองแล้ว → ไม่คำนวณทับ
                let depositPercentLoaded = false;
                function validPercent(n) { n = Number(n); return isFinite(n) && n > 0 && n <= 100 ? n : null; }
                function calcDeposit(full) {
                    const n = Number(full) || 0;
                    return Math.round(n * (Number(depositPercent.value) || 0) / 100);
                }
                try { const lv = validPercent(localStorage.getItem(DEP_LOCAL_KEY)); if (lv) depositPercent.value = lv; } catch (e) {}
                async function loadDepositPercent() {
                    if (depositPercentLoaded) return;
                    const st = qrStorage();
                    if (!st) return;
                    depositPercentLoaded = true;
                    try {
                        const { data, error } = await st.download(DEP_PATH);
                        if (error || !data) return; // ยังไม่เคยตั้งค่า → ใช้ค่าเริ่มต้น 50%
                        const j = JSON.parse(await data.text());
                        const v = validPercent(j && j.percent);
                        if (v) { depositPercent.value = v; try { localStorage.setItem(DEP_LOCAL_KEY, String(v)); } catch (e) {} }
                    } catch (e) { depositPercentLoaded = false; }
                }
                async function saveDepositPercent() {
                    const v = validPercent(depositPercent.value);
                    if (!v) { showToast('ใส่เปอร์เซ็นต์มัดจำ 1–100'); try { depositPercent.value = validPercent(localStorage.getItem(DEP_LOCAL_KEY)) || 50; } catch (e) { depositPercent.value = 50; } return; }
                    depositPercent.value = v;
                    try { localStorage.setItem(DEP_LOCAL_KEY, String(v)); } catch (e) {}
                    const st = qrStorage();
                    if (!st) { showToast('บันทึกมัดจำ ' + v + '% ในเครื่องนี้แล้ว (ยังเชื่อมฐานข้อมูลไม่ได้)'); return; }
                    depositPercentSaving.value = true;
                    try {
                        const blob = new Blob([JSON.stringify({ percent: v })], { type: 'application/json' });
                        const { error } = await st.upload(DEP_PATH, blob, { contentType: 'application/json', upsert: true, cacheControl: '0' });
                        if (error) throw error;
                        showToast('ตั้งค่ามัดจำ ' + v + '% ใช้ร่วมกันทุกเครื่องแล้ว ✅');
                    } catch (e) {
                        console.error('Save deposit percent error:', e);
                        showToast('บันทึกลงฐานข้อมูลไม่สำเร็จ — ใช้ค่านี้ในเครื่องนี้ไปก่อน');
                    } finally { depositPercentSaving.value = false; }
                }
                // ยอดโอนเต็ม / % เปลี่ยน → คำนวณมัดจำใหม่ (ยกเว้นพนักงานพิมพ์ยอดเอง)
                watch([() => messageForm.value.fullPay, depositPercent], () => {
                    if (!isMessageModalOpen.value || messageDepositManual.value) return;
                    messageForm.value.deposit = calcDeposit(messageForm.value.fullPay);
                });
                function resetDepositAuto() {
                    messageDepositManual.value = false;
                    messageForm.value.deposit = calcDeposit(messageForm.value.fullPay);
                }

                function closeMessageModal() {
                    isMessageModalOpen.value = false;
                    messageSourceOrder.value = null;
                }

                function addMessageItem() {
                    messageItems.value.push({ id: Date.now() + Math.random(), details: '', qty: 1, unit: 'ช่อ', price: 0 });
                }

                function removeMessageItem(id) {
                    if (messageItems.value.length <= 1) return;
                    messageItems.value = messageItems.value.filter(i => i.id !== id);
                }

                const messageTotal = computed(() => {
                    const subtotal = messageItems.value.reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(item.price) || 0), 0);
                    const fee = messageForm.value.shippingMethod === 'shipping' ? (Number(messageForm.value.shippingFee) || 0) : 0;
                    return subtotal + fee;
                });

                // Flags a mismatch between the itemized total (items + shipping) and the order's
                // original totalAmount — most often a sign of shipping being double-counted or an
                // item price left unfilled. null when there's nothing to compare or they already match.
                const messageTotalMismatch = computed(() => {
                    if (!messageSourceOrder.value) return null;
                    const orig = Number(messageSourceOrder.value.totalAmount) || 0;
                    const current = messageTotal.value;
                    if (current === orig) return null;
                    return { orig, current };
                });

                function useComputedTotalAsFullPay() {
                    messageForm.value.fullPay = messageTotal.value;
                }

                async function saveMessageTotalsToOrder() {
                    if (!messageSourceOrder.value || !messageSourceOrder.value.id) return;
                    const newProducts = messageItems.value
                        .map(item => {
                            const label = (item.details || '').trim();
                            if (!label) return null;
                            const qty = Number(item.qty) || 0;
                            return qty > 1 ? `${label} (x${qty} ${item.unit || ''})`.trim() : label;
                        })
                        .filter(Boolean)
                        .join('\n');

                    const itemsToSave = messageItems.value
                        .filter(item => (item.details || '').trim())
                        .map(item => {
                            const row = { details: item.details, qty: Number(item.qty) || 0, unit: item.unit || '', price: Number(item.price) || 0 };
                            if (String(item.note || '').trim()) row.note = String(item.note).trim();
                            return row;
                        });

                    try {
                        await db.collection('orders').doc(messageSourceOrder.value.id).update({
                            products: newProducts || messageSourceOrder.value.products,
                            items: itemsToSave,
                            totalAmount: messageTotal.value,
                            shippingFee: messageForm.value.shippingMethod === 'shipping' ? (Number(messageForm.value.shippingFee) || 0) : 0,
                            paymentMode: messageForm.value.paymentMode
                        });
                        showToast('บันทึกรายการ/ยอดรวมกลับเข้าออเดอร์แล้ว ✅');
                    } catch (err) {
                        console.error('Save totals to order error:', err);
                        showToast('บันทึกไม่สำเร็จ ตรวจสอบการเชื่อมต่อ');
                    }
                }

                watch(() => messageForm.value.paymentMode, (mode) => {
                    if (mode === 'cod') {
                        messageForm.value.fullPay = messageTotal.value;
                    }
                });

                const generatedMessage = computed(() => {
                    const totalStr = messageTotal.value.toLocaleString();

                    let itemsText = '';
                    messageItems.value.forEach(item => {
                        const qty = Number(item.qty) || 0;
                        const price = Number(item.price) || 0;
                        const itemTotal = qty * price;
                        itemsText += `🌻💐 ${item.details || ' - '}\n`;
                        if (qty > 1) {
                            itemsText += `จำนวน ${qty} ${item.unit || ''} x ${price.toLocaleString()} บ. = ${itemTotal.toLocaleString()} บาท\n`;
                        } else {
                            itemsText += `จำนวน ${qty} ${item.unit || ''} = ${itemTotal.toLocaleString()} บาท\n`;
                        }
                    });

                    const deliveryDateText = messageForm.value.deliveryDateText || ' - ';
                    let shippingText = '', transportNotice = '', dateText = '';
                    if (messageForm.value.shippingMethod === 'shipping') {
                        const fee = Number(messageForm.value.shippingFee) || 0;
                        const feeText = fee === 0 ? 'ส่งฟรี' : `${fee.toLocaleString()} บาท`;
                        shippingText = `📦 รอบจัดส่งพัสดุ (ค่าส่ง ${feeText})`;
                        dateText = `📅 ${deliveryDateText} (หรืออาจไวกว่านี้ได้ตามคิวค่ะ)`;
                        transportNotice = `⏳ ขนส่งใช้เวลา 2–3 วันในการจัดส่ง ถึงมือลูกค้า`;
                    } else {
                        shippingText = `📦 นัดรับ (นครสวรรค์ส่งฟรี)`;
                        dateText = `📅 ${deliveryDateText}`;
                        transportNotice = `📍 ${messageForm.value.pickupLocation || ' - '}`;
                    }

                    const fullPay = Number(messageForm.value.fullPay);
                    const fullPayStr = isNaN(fullPay) ? ' - ' : fullPay.toLocaleString();
                    const deposit = Number(messageForm.value.deposit);
                    const depositStr = (isNaN(deposit) || deposit === 0) ? ' - ' : deposit.toLocaleString();

                    let paymentMessage = '';
                    if (messageForm.value.paymentMode === 'default') {
                        paymentMessage = `💖 การชำระเงิน 💖\nคุณลูกค้าสามารถเลือกได้ 2 แบบค่ะ \n1.โอนเต็มยอด ${fullPayStr} บาท\n2.มัดจำ ${depositStr} บาท (ส่วนที่เหลือชำระตอนผลงานเสร็จ)\n\nคุณลูกค้าสามารถโอนชำระยอดได้เลยตามรายละเอียดที่ทางร้านแจ้งไว้นะคะ 💖`;
                    } else if (messageForm.value.paymentMode === 'transfer_only') {
                        paymentMessage = `💖 การชำระเงิน 💖\nคุณลูกค้าสามารถโอนชำระยอดเต็มจำนวน ${fullPayStr} บาท\nตามรายละเอียดที่ทางร้านแจ้งไว้นะคะ 💖`;
                    } else {
                        paymentMessage = `🚚 การชำระเงิน 🚚\nรายการนี้เป็นการชำระเงินแบบเก็บเงินปลายทางนะคะ\nยอดรวมที่ต้องชำระคือ ${fullPayStr} บาท ค่ะ 💖`;
                    }

                    let noteContent = '';
                    if (messageForm.value.includeNote) {
                        noteContent = `\n**หมายเหตุ**\nหากลูกค้าอยากใส่การ์ด สามารถแจ้งทางร้านได้เลยค่ะ 💌 จะใส่ข้อความหรือรูปภาพที่ต้องการก็ได้ ไม่มีค่าใช้จ่ายเพิ่มเติมค่ะ 😊`;
                    }

                    return `🌻 ทางร้านขอแจ้งรายละเอียดนะคะ 🌻\n${itemsText}\n${shippingText}\n${dateText} \n${transportNotice} \n\nยอดรวมทั้งสิ้น ${totalStr} บาท\n\n${paymentMessage}\n\nเมื่อเสร็จแล้วทางร้านจะถ่ายรูปให้ดูนะคะ 🥰${noteContent}`;
                });

                function selectMessageText(event) {
                    const range = document.createRange();
                    range.selectNodeContents(event.currentTarget);
                    const selection = window.getSelection();
                    selection.removeAllRanges();
                    selection.addRange(range);
                }

                async function copyMessageToClipboard() {
                    const result = await copyTextWithQr(generatedMessage.value, attachQr.value);
                    toastCopyResult(result);
                }

                // ---------- รูป QR โอนเงิน (เก็บใน Supabase Storage: order-photos/settings/qr-transfer.png) ----------
                // อัปโหลดครั้งเดียวจากเมนู ⋯ มุมขวาบน ใช้ได้ทุกเครื่อง · ตอนคัดลอกจะใส่ข้อความ + รูปลงคลิปบอร์ดพร้อมกัน
                const QR_BUCKET = 'order-photos';
                const QR_PATH = 'settings/qr-transfer.png';
                const QR_MAX_SIDE = 1000;               // ย่อด้านยาวสุดไม่เกินนี้ (ยังสแกนได้ชัด)
                const attachQr = ref(true);             // ติ๊กแนบรูป QR ตอนคัดลอก
                const qrBlob = ref(null);               // รูป QR ปัจจุบัน (แคชในหน้านี้)
                const qrPreviewUrl = ref('');
                const qrLoading = ref(false);
                const isQrModalOpen = ref(false);
                const qrPending = ref(null);            // { blob, url } รูปที่เพิ่งเลือก รอกดบันทึก
                const qrUploading = ref(false);
                let qrLoadPromise = null;

                function qrStorage() {
                    const s = window.__sfbOrdersShim;
                    return s && s.sb && s.sb.storage ? s.sb.storage.from(QR_BUCKET) : null;
                }
                function setQrBlob(blob) {
                    qrBlob.value = blob || null;
                    if (qrPreviewUrl.value) { try { URL.revokeObjectURL(qrPreviewUrl.value); } catch (e) {} }
                    qrPreviewUrl.value = blob ? URL.createObjectURL(blob) : '';
                }
                // โหลดรูป QR จาก Storage (null = ยังไม่เคยอัปโหลด / โหลดไม่ได้)
                function loadQrBlob(force) {
                    if (qrBlob.value && !force) return Promise.resolve(qrBlob.value);
                    if (qrLoadPromise && !force) return qrLoadPromise;
                    const st = qrStorage();
                    if (!st) return Promise.resolve(null);
                    qrLoadPromise = (async () => {
                        try {
                            const { data, error } = await st.download(QR_PATH);
                            if (error || !data) return null;
                            const blob = data.type === 'image/png' ? data : new Blob([data], { type: 'image/png' });
                            setQrBlob(blob);
                            return blob;
                        } catch (e) { return null; }
                        finally { qrLoadPromise = null; }
                    })();
                    return qrLoadPromise;
                }
                async function openQrModal() {
                    isQrModalOpen.value = true;
                    qrPending.value = null;
                    if (!qrBlob.value) {
                        qrLoading.value = true;
                        await loadQrBlob(true);
                        qrLoading.value = false;
                    }
                }
                function closeQrModal() {
                    if (qrUploading.value) return;
                    if (qrPending.value) { try { URL.revokeObjectURL(qrPending.value.url); } catch (e) {} }
                    qrPending.value = null;
                    isQrModalOpen.value = false;
                }
                // แปลงไฟล์รูป (jpg/png/...) เป็น PNG + ย่อขนาด (คลิปบอร์ดของเบราว์เซอร์รับรูปเฉพาะ PNG)
                function fileToPngBlob(file) {
                    return new Promise((resolve, reject) => {
                        const url = URL.createObjectURL(file);
                        const img = new Image();
                        img.onload = () => {
                            try {
                                const scale = Math.min(1, QR_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
                                const w = Math.max(1, Math.round(img.naturalWidth * scale));
                                const hh = Math.max(1, Math.round(img.naturalHeight * scale));
                                const canvas = document.createElement('canvas');
                                canvas.width = w; canvas.height = hh;
                                const ctx = canvas.getContext('2d');
                                ctx.fillStyle = '#ffffff';
                                ctx.fillRect(0, 0, w, hh);
                                ctx.drawImage(img, 0, 0, w, hh);
                                canvas.toBlob((b) => { URL.revokeObjectURL(url); b ? resolve(b) : reject(new Error('toBlob failed')); }, 'image/png');
                            } catch (e) { URL.revokeObjectURL(url); reject(e); }
                        };
                        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('โหลดรูปไม่สำเร็จ')); };
                        img.src = url;
                    });
                }
                async function onQrFileChosen(ev) {
                    const input = ev.target;
                    const file = input.files && input.files[0];
                    input.value = '';
                    if (!file) return;
                    if (!/^image\//i.test(file.type)) { showToast('กรุณาเลือกไฟล์รูปภาพ'); return; }
                    try {
                        const blob = await fileToPngBlob(file);
                        if (qrPending.value) { try { URL.revokeObjectURL(qrPending.value.url); } catch (e) {} }
                        qrPending.value = { blob, url: URL.createObjectURL(blob) };
                    } catch (e) {
                        console.error('QR file error:', e);
                        showToast('อ่านไฟล์รูปไม่สำเร็จ ลองไฟล์อื่นนะครับ');
                    }
                }
                async function saveQr() {
                    const pending = qrPending.value;
                    const st = qrStorage();
                    if (!pending || !st || qrUploading.value) return;
                    qrUploading.value = true;
                    try {
                        const { error } = await st.upload(QR_PATH, pending.blob, { contentType: 'image/png', upsert: true, cacheControl: '0' });
                        if (error) throw error;
                        setQrBlob(pending.blob);
                        try { URL.revokeObjectURL(pending.url); } catch (e) {}
                        qrPending.value = null;
                        showToast('บันทึกรูป QR แล้ว ✅');
                    } catch (e) {
                        console.error('Save QR error:', e);
                        showToast('บันทึกรูป QR ไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่');
                    } finally { qrUploading.value = false; }
                }

                // ---------- ใบจ่าหน้า + ป้ายระวังพัสดุเสียหาย (A4 แนวนอน: ซ้าย = ใบจ่าหน้า, ขวา = ป้าย) ----------
                // ข้อมูลผู้ส่ง: settings/shipping-label.json · รูปป้าย: settings/fragile-label.png (bucket order-photos เดียวกับรูป QR, ใช้ร่วมกันทุกเครื่อง)
                // ยังไม่ได้อัปโหลดรูปป้าย → ใช้ป้ายสำเร็จรูป "ระวังพัสดุเสียหาย" แทน
                const LBL_JSON_PATH = 'settings/shipping-label.json';
                const LBL_IMG_PATH = 'settings/fragile-label.png';          // รูปป้ายแบบเดิม (รูปเดียว) — ยังใช้ต่อเป็นแบบแรกให้อัตโนมัติ
                const LBL_IDX_PATH = 'settings/fragile-labels.json';       // สารบัญรูปป้ายหลายแบบ: { items: [{ id, path }] }
                const LBL_IMG_DIR = 'settings/fragile-labels/';            // รูปป้ายที่เพิ่มใหม่ เก็บเป็น <id>.png
                const LBL_SEL_KEY = 'sfb-label-img-sel';                   // จำป้ายที่เลือกครั้งล่าสุด ('none' = ป้ายสำเร็จรูป)
                const LBL_LOCAL_KEY = 'sfb-shipping-label';
                const LBL_IMG_MAX_SIDE = 1800;          // ด้านยาวสุดของรูปป้าย (ครึ่ง A4 ชัดพอ ไฟล์ไม่ใหญ่เกิน)
                const labelSender = ref({ name: '', phone: '', address: '' });
                const isLabelSettingsOpen = ref(false);
                const labelSaving = ref(false);
                const labelImgs = ref([]);              // รูปป้ายที่บันทึกไว้ [{ id, path, url(blob) }] · ว่าง = ใช้ป้ายสำเร็จรูป
                const labelIdxItems = ref([]);          // สารบัญดิบ [{ id, path }] (ใช้เขียนกลับตอนเพิ่ม/ลบ)
                const labelImgLoading = ref(false);
                const labelImgPending = ref(null);      // { blob, url } รูปที่เพิ่งเลือก รอกดบันทึก
                const labelImgUploading = ref(false);
                const labelDelAsk = ref('');            // id ที่กดลบครั้งแรก → ถามยืนยันในปุ่ม
                const labelOrder = ref(null);           // ข้อมูลที่กำลังพิมพ์บนใบจ่าหน้า (ชื่อ/เบอร์/ที่อยู่ผู้รับ)
                const isLabelPrintOpen = ref(false);    // หน้าต่างตัวอย่างก่อนพิมพ์
                const labelDraft = ref({ customerName: '', customerPhone: '', location: '' });
                const labelSelId = ref('');             // ป้ายที่เลือกพิมพ์ · ว่าง = ป้ายสำเร็จรูป
                const labelPrevBox = ref(null);
                const labelPrevScale = ref(0.4);
                const LBL_SHEET_PX_W = 287 * 96 / 25.4, LBL_SHEET_PX_H = 199 * 96 / 25.4;
                const labelSelUrl = computed(() => { const it = labelImgs.value.find((x) => x.id === labelSelId.value); return it ? it.url : ''; });
                function updateLabelPrevScale() {
                    const el = labelPrevBox.value;
                    if (el && el.clientWidth > 0) labelPrevScale.value = el.clientWidth / LBL_SHEET_PX_W;
                }
                let labelSettingsPromise = null, labelImgsPromise = null, labelDelTimer = null, labelPrintStyle = null;

                function cleanLabelSender(j) {
                    const s = (v, n) => String(v == null ? '' : v).slice(0, n);
                    return { name: s(j && j.name, 80), phone: s(j && j.phone, 40), address: s(j && j.address, 300) };
                }
                try { const raw = localStorage.getItem(LBL_LOCAL_KEY); if (raw) labelSender.value = cleanLabelSender(JSON.parse(raw)); } catch (e) {}

                function loadLabelSettings(force) {
                    if (labelSettingsPromise && !force) return labelSettingsPromise;
                    const st = qrStorage();
                    if (!st) return Promise.resolve();
                    const p = (async () => {
                        try {
                            const { data, error } = await st.download(LBL_JSON_PATH);
                            if (error || !data) return; // ยังไม่เคยตั้งค่า → ใช้ค่าในเครื่อง (ถ้ามี)
                            const j = cleanLabelSender(JSON.parse(await data.text()));
                            labelSender.value = j;
                            try { localStorage.setItem(LBL_LOCAL_KEY, JSON.stringify(j)); } catch (e) {}
                        } catch (e) { labelSettingsPromise = null; }
                    })();
                    labelSettingsPromise = p;
                    return p;
                }
                function revokeLabelImgs() {
                    labelImgs.value.forEach((x) => { try { URL.revokeObjectURL(x.url); } catch (e) {} });
                }
                // โหลดรูปป้ายทุกแบบ: อ่านสารบัญ → ถ้ายังไม่มีสารบัญแต่มีรูปป้ายแบบเดิมอยู่ ใช้รูปเดิมเป็นแบบแรก
                function loadLabelImages(force) {
                    if (labelImgsPromise && !force) return labelImgsPromise;
                    const st = qrStorage();
                    if (!st) return Promise.resolve();
                    const p = (async () => {
                        try {
                            let items = null;
                            const r = await st.download(LBL_IDX_PATH);
                            if (r.error) {
                                const msg = String((r.error && (r.error.message || r.error.error)) || '') + ' ' + String((r.error && (r.error.status || r.error.statusCode)) || '');
                                if (!/not.?found|404/i.test(msg)) throw r.error; // ต่อเน็ตไม่ได้ ไม่ใช่ "ยังไม่มีสารบัญ" → อย่าแตะข้อมูล
                            } else if (r.data) {
                                const j = JSON.parse(await r.data.text());
                                if (j && Array.isArray(j.items)) {
                                    items = j.items
                                        .filter((x) => x && typeof x.id === 'string' && typeof x.path === 'string' && x.path.indexOf('settings/') === 0)
                                        .map((x) => ({ id: x.id, path: x.path }));
                                }
                            }
                            if (!items) {
                                items = [];
                                const o = await st.download(LBL_IMG_PATH);
                                if (!o.error && o.data) items.push({ id: 'legacy', path: LBL_IMG_PATH });
                            }
                            const loaded = await Promise.all(items.map(async (it) => {
                                try {
                                    const { data, error } = await st.download(it.path);
                                    if (error || !data) return null;
                                    const blob = data.type === 'image/png' ? data : new Blob([data], { type: 'image/png' });
                                    return { id: it.id, path: it.path, url: URL.createObjectURL(blob) };
                                } catch (e) { return null; }
                            }));
                            revokeLabelImgs();
                            labelIdxItems.value = items;
                            labelImgs.value = loaded.filter(Boolean);
                            if (labelSelId.value && !labelImgs.value.some((x) => x.id === labelSelId.value)) labelSelId.value = '';
                        } catch (e) { console.error('Load label images error:', e); labelImgsPromise = null; }
                    })();
                    labelImgsPromise = p;
                    return p;
                }
                async function writeLabelIndex(st, items) {
                    const blob = new Blob([JSON.stringify({ items })], { type: 'application/json' });
                    const { error } = await st.upload(LBL_IDX_PATH, blob, { contentType: 'application/json', upsert: true, cacheControl: '0' });
                    if (error) throw error;
                }
async function openLabelSettings() {
                    isLabelSettingsOpen.value = true;
                    labelImgPending.value = null;
                    labelDelAsk.value = '';
                    labelImgLoading.value = true;
                    await Promise.all([loadLabelSettings(true), loadLabelImages(true)]);
                    labelImgLoading.value = false;
                }
                function closeLabelSettings() {
                    if (labelSaving.value || labelImgUploading.value) return;
                    if (labelImgPending.value) { try { URL.revokeObjectURL(labelImgPending.value.url); } catch (e) {} }
                    labelImgPending.value = null;
                    labelDelAsk.value = '';
                    isLabelSettingsOpen.value = false;
                }
                async function saveLabelSender() {
                    const j = cleanLabelSender(labelSender.value);
                    j.name = j.name.trim(); j.phone = j.phone.trim(); j.address = j.address.trim();
                    labelSender.value = j;
                    try { localStorage.setItem(LBL_LOCAL_KEY, JSON.stringify(j)); } catch (e) {}
                    const st = qrStorage();
                    if (!st) { showToast('บันทึกข้อมูลผู้ส่งในเครื่องนี้แล้ว (ยังเชื่อมฐานข้อมูลไม่ได้)'); return; }
                    labelSaving.value = true;
                    try {
                        const blob = new Blob([JSON.stringify(j)], { type: 'application/json' });
                        const { error } = await st.upload(LBL_JSON_PATH, blob, { contentType: 'application/json', upsert: true, cacheControl: '0' });
                        if (error) throw error;
                        showToast('บันทึกข้อมูลผู้ส่งแล้ว ใช้ร่วมกันทุกเครื่อง ✅');
                    } catch (e) {
                        console.error('Save label sender error:', e);
                        showToast('บันทึกลงฐานข้อมูลไม่สำเร็จ (เก็บในเครื่องนี้ไว้แล้ว) ตรวจสอบการเชื่อมต่อแล้วลองใหม่');
                    } finally { labelSaving.value = false; }
                }
                // แปลงรูปที่เลือกเป็น PNG พื้นขาว + ย่อให้ด้านยาวสุดไม่เกิน LBL_IMG_MAX_SIDE
                function fileToLabelBlob(file) {
                    return new Promise((resolve, reject) => {
                        const url = URL.createObjectURL(file);
                        const img = new Image();
                        img.onload = () => {
                            try {
                                const scale = Math.min(1, LBL_IMG_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
                                const w = Math.max(1, Math.round(img.naturalWidth * scale));
                                const hh = Math.max(1, Math.round(img.naturalHeight * scale));
                                const canvas = document.createElement('canvas');
                                canvas.width = w; canvas.height = hh;
                                const ctx = canvas.getContext('2d');
                                ctx.fillStyle = '#ffffff';
                                ctx.fillRect(0, 0, w, hh);
                                ctx.drawImage(img, 0, 0, w, hh);
                                canvas.toBlob((b) => { URL.revokeObjectURL(url); b ? resolve(b) : reject(new Error('toBlob failed')); }, 'image/png');
                            } catch (e) { URL.revokeObjectURL(url); reject(e); }
                        };
                        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('โหลดรูปไม่สำเร็จ')); };
                        img.src = url;
                    });
                }
                async function onLabelImgChosen(ev) {
                    const input = ev.target;
                    const file = input.files && input.files[0];
                    input.value = '';
                    if (!file) return;
                    if (!/^image\//i.test(file.type)) { showToast('กรุณาเลือกไฟล์รูปภาพ'); return; }
                    try {
                        const blob = await fileToLabelBlob(file);
                        if (labelImgPending.value) { try { URL.revokeObjectURL(labelImgPending.value.url); } catch (e) {} }
                        labelImgPending.value = { blob, url: URL.createObjectURL(blob) };
                        labelDelAsk.value = '';
                    } catch (e) {
                        console.error('Label image file error:', e);
                        showToast('อ่านไฟล์รูปไม่สำเร็จ ลองไฟล์อื่นนะครับ');
                    }
                }
                function discardLabelPending() {
                    if (labelImgPending.value) { try { URL.revokeObjectURL(labelImgPending.value.url); } catch (e) {} }
                    labelImgPending.value = null;
                }
                async function saveLabelImg() {
                    const pending = labelImgPending.value;
                    const st = qrStorage();
                    if (!pending || !st || labelImgUploading.value) return;
                    labelImgUploading.value = true;
                    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
                    const path = LBL_IMG_DIR + id + '.png';
                    let uploaded = false;
                    try {
                        const up = await st.upload(path, pending.blob, { contentType: 'image/png', upsert: true, cacheControl: '0' });
                        if (up.error) throw up.error;
                        uploaded = true;
                        const items = labelIdxItems.value.concat([{ id, path }]);
                        await writeLabelIndex(st, items);
                        labelIdxItems.value = items;
                        labelImgs.value = labelImgs.value.concat([{ id, path, url: URL.createObjectURL(pending.blob) }]);
                        try { URL.revokeObjectURL(pending.url); } catch (e) {}
                        labelImgPending.value = null;
                        showToast('เพิ่มรูปป้ายแล้ว ✅');
                    } catch (e) {
                        console.error('Save label image error:', e);
                        if (uploaded) { try { await st.remove([path]); } catch (e2) {} }
                        showToast('บันทึกรูปป้ายไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่');
                    } finally { labelImgUploading.value = false; }
                }
                // ลบรูปป้าย: กดครั้งแรก = ถามยืนยัน (4 วินาที) · กดซ้ำ = ลบจริง
                async function removeLabelImg(id) {
                    if (labelDelAsk.value !== id) {
                        labelDelAsk.value = id;
                        clearTimeout(labelDelTimer);
                        labelDelTimer = setTimeout(() => { labelDelAsk.value = ''; }, 4000);
                        return;
                    }
                    clearTimeout(labelDelTimer);
                    labelDelAsk.value = '';
                    const st = qrStorage();
                    const it = labelIdxItems.value.find((x) => x.id === id);
                    if (!st || !it || labelImgUploading.value) return;
                    labelImgUploading.value = true;
                    try {
                        const items = labelIdxItems.value.filter((x) => x.id !== id);
                        await writeLabelIndex(st, items);
                        labelIdxItems.value = items;
                        const gone = labelImgs.value.find((x) => x.id === id);
                        if (gone) { try { URL.revokeObjectURL(gone.url); } catch (e) {} }
                        labelImgs.value = labelImgs.value.filter((x) => x.id !== id);
                        if (labelSelId.value === id) labelSelId.value = '';
                        try { await st.remove([it.path]); } catch (e) { console.warn('Remove label file failed:', e); }
                        showToast('ลบรูปป้ายแล้ว');
                    } catch (e) {
                        console.error('Remove label image error:', e);
                        showToast('ลบรูปป้ายไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่');
                    } finally { labelImgUploading.value = false; }
                }
                // ขนาดตัวอักษรที่อยู่ผู้รับ: ยิ่งยาวยิ่งย่อ ให้พอดีในกรอบครึ่งแผ่น
                function labelAddrFont(o) {
                    const n = String((o && o.location) || '').length;
                    return n <= 70 ? '26pt' : n <= 120 ? '22pt' : n <= 190 ? '18pt' : n <= 280 ? '15pt' : '12.5pt';
                }
                function waitLabelImages() {
                    return new Promise((resolve) => {
                        const pend = Array.from(document.querySelectorAll('#printable-label img')).filter((im) => !im.complete);
                        if (!pend.length) { resolve(); return; }
                        let left = pend.length;
                        const done = () => { if (--left <= 0) resolve(); };
                        pend.forEach((im) => { im.addEventListener('load', done, { once: true }); im.addEventListener('error', done, { once: true }); });
                        setTimeout(resolve, 3000);
                    });
                }
                function clearLabelPrintStyle() {
                    if (labelPrintStyle) { try { labelPrintStyle.remove(); } catch (e) {} labelPrintStyle = null; }
                }
                // ล้างสถานะ "กำลังพิมพ์ใบจ่าหน้า" (เรียกหลังพิมพ์เสร็จ และก่อนพิมพ์ใบสั่งงาน/ใบเสร็จ/ปกทุกครั้ง)
                function clearLabelPrint() {
                    document.body.classList.remove('printing-label');
                    clearLabelPrintStyle();
                    labelOrder.value = null;
                }
                function printNow() { clearLabelPrint(); window.print(); }
                // กดปุ่ม "ใบจ่าหน้า" → เปิดหน้าต่างตัวอย่างให้แก้ชื่อ/เบอร์/ที่อยู่ผู้รับและเลือกป้ายก่อน (แก้เฉพาะใบนี้ ไม่แก้ออเดอร์)
                async function printShippingLabel(order) {
                    if (!order) return;
                    if (!String(order.location || '').trim()) { showToast('ยังไม่ได้กรอกที่อยู่จัดส่งในออเดอร์นี้'); return; }
                    await loadLabelSettings(true);
                    const s = labelSender.value;
                    if (!(s.name || s.phone || s.address)) {
                        showToast('ตั้งค่าข้อมูลผู้ส่งก่อนนะครับ');
                        openLabelSettings();
                        return;
                    }
                    clearLabelPrint();
                    labelDraft.value = {
                        customerName: String(order.customerName || ''),
                        customerPhone: String(order.customerPhone || ''),
                        location: String(order.location || '')
                    };
                    labelImgLoading.value = true;
                    isLabelPrintOpen.value = true;
                    await loadLabelImages();
                    let saved = '';
                    try { saved = localStorage.getItem(LBL_SEL_KEY) || ''; } catch (e) {}
                    if (saved === 'none') labelSelId.value = '';
                    else if (saved && labelImgs.value.some((x) => x.id === saved)) labelSelId.value = saved;
                    else labelSelId.value = labelImgs.value.length ? labelImgs.value[0].id : '';
                    labelImgLoading.value = false;
                    await nextTick();
                    updateLabelPrevScale();
                }
                function closeLabelPrint() { isLabelPrintOpen.value = false; }
                async function printLabelNow() {
                    const d = labelDraft.value;
                    const o = {
                        customerName: String(d.customerName || '').trim(),
                        customerPhone: String(d.customerPhone || '').trim(),
                        location: String(d.location || '').trim()
                    };
                    if (!o.location) { showToast('ใส่ที่อยู่ผู้รับก่อนนะครับ'); return; }
                    try { localStorage.setItem(LBL_SEL_KEY, labelSelId.value || 'none'); } catch (e) {}
                    labelOrder.value = o;
                    await nextTick();
                    await waitLabelImages();
                    clearLabelPrintStyle();
                    labelPrintStyle = document.createElement('style');
                    labelPrintStyle.textContent = '@page { size: A4 landscape; margin: 5mm; }';
                    document.head.appendChild(labelPrintStyle);
                    document.body.classList.add('printing-label');
                    window.print();
                }

                // คัดลอก "ข้อความ (+ รูป QR)" ลงคลิปบอร์ด → 'both' | 'noqr' | 'text' | 'fail'
                //   both = ข้อความ+รูป · noqr = ติ๊กแนบแต่ยังไม่เคยอัปโหลด QR (ได้แค่ข้อความ)
                //   text = เบราว์เซอร์แนบรูปไม่ได้/ไม่ได้ติ๊กแนบ (ได้แค่ข้อความ) · fail = คัดลอกไม่สำเร็จ
                async function copyTextWithQr(text, withQr) {
                    let noQr = false;
                    const canWriteImage = withQr && window.ClipboardItem && navigator.clipboard && navigator.clipboard.write && window.isSecureContext;
                    if (canWriteImage) {
                        try {
                            // ส่ง Promise เข้า ClipboardItem เพื่อให้เรียก write() ทันทีใน gesture ของการกดปุ่ม (Safari ต้องการแบบนี้)
                            const imgPromise = loadQrBlob().then((b) => { if (!b) throw new Error('no-qr'); return b; });
                            const item = new ClipboardItem({
                                'text/plain': new Blob([text], { type: 'text/plain' }),
                                'image/png': imgPromise
                            });
                            await navigator.clipboard.write([item]);
                            return 'both';
                        } catch (e) {
                            if (e && e.message === 'no-qr') noQr = true;
                            else console.warn('คัดลอกข้อความ+รูปไม่สำเร็จ ลองคัดลอกเฉพาะข้อความ:', e);
                        }
                    }
                    try {
                        if (navigator.clipboard && window.isSecureContext) {
                            await navigator.clipboard.writeText(text);
                        } else {
                            const textArea = document.createElement('textarea');
                            textArea.value = text;
                            textArea.style.position = 'fixed';
                            textArea.style.left = '-9999px';
                            document.body.appendChild(textArea);
                            textArea.select();
                            document.execCommand('copy');
                            document.body.removeChild(textArea);
                        }
                        return noQr ? 'noqr' : 'text';
                    } catch (err) { return 'fail'; }
                }
                function toastCopyResult(r) {
                    if (r === 'both') showToast('คัดลอกข้อความ + รูป QR แล้ว ✅ วางในแชทได้เลย');
                    else if (r === 'noqr') showToast('คัดลอกข้อความแล้ว แต่ยังไม่มีรูป QR — อัปโหลดที่เมนู ⋯ มุมขวาบน');
                    else if (r === 'text') showToast('คัดลอกข้อความสำเร็จแล้ว! ✅');
                    else showToast('คัดลอกไม่สำเร็จ ลองแตะเลือกข้อความแล้วคัดลอกเองครับ');
                }

                // มือถือ: ปุ่มแยก "คัดลอกข้อความ" / "คัดลอกรูป QR" (แอปแชทวางข้อความกับรูปพร้อมกันไม่ได้)
                async function copyQrImageOnly() {
                    if (!(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write && window.isSecureContext)) {
                        showToast('เบราว์เซอร์นี้คัดลอกรูปไม่ได้');
                        return;
                    }
                    try {
                        // ส่ง Promise เข้า ClipboardItem เพื่อให้เรียก write() ทันทีใน gesture ของการกดปุ่ม
                        const imgPromise = loadQrBlob().then((b) => { if (!b) throw new Error('no-qr'); return b; });
                        await navigator.clipboard.write([new ClipboardItem({ 'image/png': imgPromise })]);
                        showToast('คัดลอกรูป QR แล้ว ✅ วางในแชทได้เลย');
                    } catch (e) {
                        if (e && e.message === 'no-qr') showToast('ยังไม่มีรูป QR — อัปโหลดที่เมนู ⋯ มุมขวาบนก่อนนะครับ');
                        else { console.warn('คัดลอกรูป QR ไม่สำเร็จ:', e); showToast('คัดลอกรูป QR ไม่สำเร็จ ลองใหม่อีกครั้งนะครับ'); }
                    }
                }
                async function copyMessageTextOnly() { toastCopyResult(await copyTextWithQr(generatedMessage.value, false)); }
                async function copyUnpaidTextOnly() {
                    const info = unpaidMsgInfo.value;
                    if (info) toastCopyResult(await copyTextWithQr(info.text, false));
                }

                // ---------- แจ้งยอดค้างชำระ ----------
                const unpaidMsgOrder = ref(null);
                function openUnpaidMessage(order) { unpaidMsgOrder.value = order; }
                function closeUnpaidMessage() { unpaidMsgOrder.value = null; }
                const unpaidMsgInfo = computed(() => {
                    const o = unpaidMsgOrder.value;
                    if (!o) return null;
                    const money = (n) => (Number(n) || 0).toLocaleString();
                    let rows;
                    if (Array.isArray(o.items) && o.items.length) {
                        rows = o.items.map(i => ({ details: String(i.details || '').trim(), qty: Number(i.qty) || 0, unit: i.unit || '', price: Number(i.price) || 0 })).filter(r => r.details);
                    } else {
                        rows = String(o.products || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => ({ details: l, qty: 0, unit: '', price: 0 }));
                    }
                    const total = Number(o.totalAmount) || 0;
                    const paid = Number(o.depositAmount) || 0;
                    const remain = getRemainingBalance(o);
                    const priced = rows.some(r => r.price > 0 && r.qty > 0);
                    const itemsSum = rows.reduce((s, r) => s + (r.qty || 0) * (r.price || 0), 0);
                    const fee = o.deliveryType === 'shipping' ? (Number(o.shippingFee) || 0) : 0;
                    const showFeeLine = priced && fee > 0 && Math.abs(itemsSum + fee - total) < 0.01;
                    const mismatch = priced && Math.abs(itemsSum - total) >= 0.01 && !showFeeLine ? { sum: itemsSum, total } : null;

                    let itemsText = '';
                    rows.forEach(r => {
                        if (r.price > 0 && r.qty > 0) {
                            const lineTotal = r.qty * r.price;
                            itemsText += r.qty > 1
                                ? `🌻💐 ${r.details} จำนวน ${r.qty} ${r.unit} x ${money(r.price)} บ. = ${money(lineTotal)} บาท\n`
                                : `🌻💐 ${r.details} จำนวน ${r.qty} ${r.unit} = ${money(lineTotal)} บาท\n`;
                        } else {
                            itemsText += `🌻💐 ${r.details}\n`;
                        }
                    });
                    if (showFeeLine) itemsText += `📦 ค่าส่ง ${money(fee)} บาท\n`;

                    const text =
                        `🌻 แจ้งยอดคงเหลือ 🌻\n\n` +
                        `ทางร้านขอแจ้งยอดคงเหลือสำหรับรายการของคุณลูกค้านะคะ 💐\n` +
                        `${itemsText}\n` +
                        `💰 ยอดสั่งซื้อทั้งหมด : ${money(total)} บาท\n` +
                        `💖 ชำระแล้ว : ${money(paid)} บาท\n` +
                        `🧾 ยอดคงเหลือ : ${money(remain)} บาท\n\n` +
                        `ลูกค้าสามารถชำระยอดคงเหลือได้เลยนะคะ 🥰\n` +
                        `ขอบคุณที่ไว้วางใจให้ S.Flower Bloom ดูแลของขวัญชิ้นพิเศษนะคะ 🌷💗`;
                    return { text, mismatch };
                });
                async function copyUnpaidMessage() {
                    const info = unpaidMsgInfo.value;
                    if (!info) return;
                    toastCopyResult(await copyTextWithQr(info.text, attachQr.value));
                }

                // Tracking Number Notification Functions
                const TRACKING_URL_BASE = 'https://track.thailandpost.co.th/?trackNumber=';

                function trackingUrl(order) {
                    const n = String((order && order.trackingNumber) || '').replace(/\s+/g, '').toUpperCase();
                    return TRACKING_URL_BASE + encodeURIComponent(n);
                }

                function openTrackingModal(order) {
                    trackingTarget.value = order;
                    trackingNumberInput.value = order.trackingNumber || '';
                    trackingSaveToOrder.value = true;
                    nextTick(() => { if (!order.trackingNumber && trackingInputEl.value) trackingInputEl.value.focus(); });
                }

                function closeTrackingModal() {
                    trackingTarget.value = null;
                }

                // Strip whitespace (incl. pasted line breaks) and force upper-case: Thailand Post codes like JC013496084TH
                const cleanTrackingNumber = computed(() => (trackingNumberInput.value || '').replace(/\s+/g, '').toUpperCase());

                const generatedTrackingMessage = computed(() => {
                    const n = cleanTrackingNumber.value || '(เลขพัสดุ)';
                    return `ทางร้านจัดส่งสินค้าเรียบร้อยแล้วนะคะ\n` +
                        `เลขพัสดุ: ${n}\n` +
                        `ติดตามพัสดุได้ที่\n` +
                        `${TRACKING_URL_BASE}${n}\n\n` +
                        `หากได้รับสินค้าแล้ว รบกวนส่งรูปรีวิวให้ทางร้านได้นะคะ\n` +
                        `ทางร้านดีใจมากๆ ที่ได้เป็นส่วนหนึ่งในความสุขของคุณลูกค้าค่ะ\n` +
                        `ขอบพระคุณมากค่ะ`;
                });

                async function copyTrackingMessage() {
                    const number = cleanTrackingNumber.value;
                    if (!number) {
                        showToast('กรุณากรอกเลขพัสดุก่อนคัดลอกนะครับ');
                        if (trackingInputEl.value) trackingInputEl.value.focus();
                        return;
                    }
                    const text = generatedTrackingMessage.value;
                    let copied = false;
                    try {
                        if (navigator.clipboard && window.isSecureContext) {
                            await navigator.clipboard.writeText(text);
                        } else {
                            const textArea = document.createElement('textarea');
                            textArea.value = text;
                            textArea.style.position = 'fixed';
                            textArea.style.left = '-9999px';
                            document.body.appendChild(textArea);
                            textArea.select();
                            document.execCommand('copy');
                            document.body.removeChild(textArea);
                        }
                        copied = true;
                    } catch (err) {
                        showToast('คัดลอกไม่สำเร็จ ลองแตะเลือกข้อความแล้วคัดลอกเองครับ');
                        return;
                    }

                    const order = trackingTarget.value;
                    if (copied && trackingSaveToOrder.value && order && order.trackingNumber !== number) {
                        order.trackingNumber = number;
                        db.collection('orders').doc(order.id).update({ trackingNumber: number })
                            .catch(() => showToast('คัดลอกแล้ว แต่บันทึกเลขพัสดุไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                        showToast('คัดลอกข้อความและบันทึกเลขพัสดุแล้ว! ✅');
                    } else {
                        showToast('คัดลอกข้อความสำเร็จแล้ว! ✅');
                    }
                }

                function copyShippingAddress(order) {
                    const address = (order.location || '').trim();
                    if (!address) {
                        showToast('ยังไม่ได้กรอกที่อยู่จัดส่งในออเดอร์นี้');
                        return;
                    }
                    const dummy = document.createElement("textarea");
                    document.body.appendChild(dummy);
                    dummy.value = address;
                    dummy.select();
                    document.execCommand("copy");
                    document.body.removeChild(dummy);
                    showToast('คัดลอกที่อยู่จัดส่งเรียบร้อย!');
                }

                function openModal(order = null) {
                    if (order) {
                        isEditing.value = true;
                        editingId.value = order.id;
                        form.value = {
                            ...order,
                            expressCompany: order.expressCompany || (order.deliveryType === 'shipping' ? 'ไปรษณีย์ไทย (EMS)' : ''),
                            items: (order.items && order.items.length ? order.items.map(i => ({ ...i })) : seedItemsFromOrder(order)),
                            images: getOrderImages(order).map(img => ({ ...img }))
                        };
                        if (!(order.items && order.items.length) && order.allDone) form.value.items.forEach(i => { i.done = true; });
                        formItemizedMode.value = true;
                        showMoreFields.value = false;
                    } else {
                        showMoreFields.value = false;
                        isEditing.value = false;
                        editingId.value = null;
                        formItemizedMode.value = true;
                        queueManual.value = false;
                        
                        // Remember last customer phone/location or defaults to make entry faster
                        const lastOrder = orders.value.length > 0 ? orders.value[0] : null;

                        form.value = {
                            customerName: '',
                            customerPhone: '',
                            orderNo: '',
                            queueNo: '',
                            orderMonth: monthLabelOf(localDateString()),
                            products: '',
                            items: [{ id: Date.now() + Math.random(), details: '', qty: 1, unit: 'ช่อ', price: '' }],
                            notes: '',
                            images: [],
                            orderDate: localDateString(),
                            deliveryDate: '',
                            deliveryTime: '',
                            deliveryType: lastOrder ? lastOrder.deliveryType : 'shipping',
                            expressCompany: 'ไปรษณีย์ไทย (EMS)',
                            trackingNumber: '',
                            shippingFee: lastOrder ? (lastOrder.shippingFee || 0) : 0,
                            location: lastOrder && lastOrder.deliveryType === 'pickup' ? lastOrder.location : '',
                            mapLink: lastOrder && lastOrder.deliveryType === 'pickup' ? (lastOrder.mapLink || '') : '',
                            totalAmount: '',
                            depositAmount: '',
                            paymentMode: lastOrder ? (lastOrder.paymentMode || 'default') : 'default',
                            status: 'pending'
                        };
                    }
                    formStep.value = 1;
                    formErrors.value = {};
                    isModalOpen.value = true;
                }

                function closeModal() {
                    isModalOpen.value = false;
                }

                const isCompressingImage = ref(false);

                function handleFormImageUpload(event) {
                    const files = Array.from(event.target.files || []);
                    if (!files.length) return;

                    const slotsLeft = MAX_ORDER_IMAGES - form.value.images.length;
                    if (slotsLeft <= 0) {
                        showToast(`แนบรูปได้สูงสุด ${MAX_ORDER_IMAGES} รูปต่อออเดอร์`);
                        event.target.value = '';
                        return;
                    }
                    const filesToProcess = files.slice(0, slotsLeft);
                    if (files.length > slotsLeft) {
                        showToast(`แนบรูปได้สูงสุด ${MAX_ORDER_IMAGES} รูปต่อออเดอร์ — เลือกไว้ให้ ${slotsLeft} รูปแรก`);
                    }

                    const invalidFile = filesToProcess.find(f => !f.type.startsWith('image/'));
                    if (invalidFile) {
                        showToast('กรุณาเลือกไฟล์รูปภาพเท่านั้น');
                        event.target.value = '';
                        return;
                    }
                    // Sanity cap on the raw file only — actual size stored is controlled by compression below
                    const oversizedFile = filesToProcess.find(f => f.size > 25 * 1024 * 1024);
                    if (oversizedFile) {
                        showToast('ไฟล์รูปภาพใหญ่เกินไป (เกิน 25MB) กรุณาเลือกไฟล์อื่น');
                        event.target.value = '';
                        return;
                    }

                    isCompressingImage.value = true;

                    const readAndCompress = (file) => new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = (e) => {
                            const img = new Image();
                            img.onload = () => {
                                compressImageToDataURL(img).then(resolve).catch(reject);
                            };
                            img.onerror = () => reject(new Error('unreadable image'));
                            img.src = e.target.result;
                        };
                        reader.onerror = () => reject(new Error('file read failed'));
                        reader.readAsDataURL(file);
                    });

                    Promise.allSettled(filesToProcess.map(readAndCompress))
                        .then(results => {
                            let failCount = 0;
                            results.forEach(r => {
                                if (r.status === 'fulfilled') {
                                    form.value.images.push({ url: r.value, rotation: 0 });
                                } else {
                                    failCount++;
                                }
                            });
                            if (failCount > 0) {
                                showToast('บางรูปมีรายละเอียดเยอะเกินไปหรืออ่านไม่ได้ ลองรูปอื่นดูครับ');
                            }
                        })
                        .finally(() => {
                            isCompressingImage.value = false;
                            event.target.value = '';
                        });
                }

                function addFormImageFromUrl() {
                    const url = (imageUrlInput.value || '').trim();
                    if (!url) return;
                    if (form.value.images.length >= MAX_ORDER_IMAGES) {
                        showToast(`แนบรูปได้สูงสุด ${MAX_ORDER_IMAGES} รูปต่อออเดอร์`);
                        return;
                    }
                    form.value.images.push({ url, rotation: 0 });
                    imageUrlInput.value = '';
                }

                // Resize + re-encode as JPEG so the stored base64 stays safely under the 1MB/document limit.
                // งบต่อรูปคงที่ ~112KB (9 รูป ≈ 1MB ต่อออเดอร์) ไม่หารตาม MAX_ORDER_IMAGES เพื่อไม่ให้คุณภาพรูปลดลงเมื่อเพิ่มจำนวนรูป
                function compressImageToDataURL(img) {
                    return new Promise((resolve, reject) => {
                        const MAX_DIMENSION = 1280;
                        const TARGET_CHARS = 112 * 1024; // ~112KB/image (9 images ≈ 1MB/order)
                        let width = img.naturalWidth || img.width;
                        let height = img.naturalHeight || img.height;

                        if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
                            if (width >= height) {
                                height = Math.round(height * (MAX_DIMENSION / width));
                                width = MAX_DIMENSION;
                            } else {
                                width = Math.round(width * (MAX_DIMENSION / height));
                                height = MAX_DIMENSION;
                            }
                        }

                        const canvas = document.createElement('canvas');
                        const ctx = canvas.getContext('2d');
                        let quality = 0.85;
                        let dataUrl = '';
                        let attempts = 0;

                        while (attempts < 12) {
                            canvas.width = width;
                            canvas.height = height;
                            ctx.clearRect(0, 0, width, height);
                            ctx.drawImage(img, 0, 0, width, height);
                            dataUrl = canvas.toDataURL('image/jpeg', quality);

                            if (dataUrl.length <= TARGET_CHARS) {
                                resolve(dataUrl);
                                return;
                            }

                            if (quality > 0.45) {
                                quality -= 0.1;
                            } else {
                                // Quality floor reached — shrink dimensions further and reset quality
                                width = Math.round(width * 0.8);
                                height = Math.round(height * 0.8);
                                quality = 0.75;
                            }
                            attempts++;
                        }

                        if (dataUrl && dataUrl.length <= TARGET_CHARS * 1.15) {
                            // Close enough — accept the last attempt rather than fail outright
                            resolve(dataUrl);
                        } else {
                            reject(new Error('Image too large even after compression'));
                        }
                    });
                }

                function rotateFormImage(index) {
                    const img = form.value.images[index];
                    if (!img) return;
                    img.rotation = ((img.rotation || 0) + 90) % 360;
                }

                function removeFormImage(index) {
                    form.value.images.splice(index, 1);
                }

                // Backward-compatible reader: returns an order's photos as an [{url, rotation}] array
                // whether it was saved with the new `images[]` field or the old single `imageUrl` field.
                function getOrderImages(order) {
                    if (!order) return [];
                    if (Array.isArray(order.images) && order.images.length) return order.images;
                    if (order.imageUrl) return [{ url: order.imageUrl, rotation: order.imageRotation || 0 }];
                    return [];
                }

                function openGallery(order, index) {
                    galleryTarget.value = order;
                    galleryIndex.value = index || 0;
                }

                function closeGallery() {
                    galleryTarget.value = null;
                    galleryIndex.value = 0;
                }

                function galleryImages() {
                    return getOrderImages(galleryTarget.value);
                }

                function nextGalleryImage() {
                    const imgs = galleryImages();
                    if (!imgs.length) return;
                    galleryIndex.value = (galleryIndex.value + 1) % imgs.length;
                }

                function prevGalleryImage() {
                    const imgs = galleryImages();
                    if (!imgs.length) return;
                    galleryIndex.value = (galleryIndex.value - 1 + imgs.length) % imgs.length;
                }

                // ใบสั่งงาน: หน้าแรก = รูปที่ 1-6, หน้าที่ 2 = รูปที่ 7 เป็นต้นไป
                function printPageImages(order) { return getOrderImages(order).slice(0, PRINT_IMAGES_PER_PAGE); }
                function printExtraImages(order) { return getOrderImages(order).slice(PRINT_IMAGES_PER_PAGE); }

                function printImageGridClass(count) {
                    if (count <= 1) return 'print-img-grid-1';
                    if (count <= 4) return 'print-img-grid-2';
                    return 'print-img-grid-3';
                }

                function printImageMaxHeightClass(count) {
                    if (count <= 1) return 'print-img-h-1';
                    if (count <= 2) return 'print-img-h-2';
                    if (count <= 4) return 'print-img-h-4';
                    return 'print-img-h-6';
                }

                function saveOrder() {
                    // drop untouched blank rows and make qty/price real numbers
                    form.value.items = (form.value.items || [])
                        .filter(i => String(i.details || '').trim() || Number(i.price))
                        .map(i => {
                            const row = { ...i, qty: Number(i.qty) || 0, price: Number(i.price) || 0 };
                            const n = String(i.note || '').trim();
                            if (n) row.note = n; else delete row.note;
                            if (!row.needCard) { delete row.needCard; delete row.cardDone; }
                            return row;
                        });
                    if (formItemizedMode.value && form.value.items && form.value.items.length > 0) {
                        // Itemized mode: products text + totalAmount are derived from the item rows (+ shipping fee)
                        delete form.value.allDone; // มีรายการแยกแล้ว ใช้ติ๊กรายชิ้นแทน
                        form.value.products = form.value.items
                            .map(item => {
                                const label = (item.details || '').trim();
                                if (!label) return null;
                                const qty = Number(item.qty) || 0;
                                return qty > 1 ? `${label} (x${qty} ${item.unit || ''})`.trim() : label;
                            })
                            .filter(Boolean)
                            .join('\n') || form.value.products;
                        form.value.totalAmount = formItemsGrandTotal.value;
                    } else {
                        form.value.items = [];
                    }

                    // ช่องเงินที่เว้นว่างไว้ ให้บันทึกเป็น 0 (กันค่าว่างไปทำให้การคำนวณที่อื่นพัง)
                    form.value.totalAmount = Number(form.value.totalAmount) || 0;
                    form.value.depositAmount = Number(form.value.depositAmount) || 0;
                    // เงินมัดจำเก็บเป็นประวัติรับเงิน (payments) และ depositAmount ต้องเท่ากับผลรวมเสมอ
                    if (Array.isArray(form.value.payments)) {
                        if (!form.value.payments.length && form.value.depositAmount > 0) {
                            form.value.payments = [{ id: newPaymentId(), date: localDateString(), amount: form.value.depositAmount, method: '', note: '' }];
                        }
                        form.value.depositAmount = sumPayments(form.value.payments);
                    } else if (!isEditing.value && form.value.depositAmount > 0) {
                        form.value.payments = [{ id: newPaymentId(), date: String(form.value.orderDate || localDateString()).slice(0, 10), amount: form.value.depositAmount, method: '', note: 'มัดจำ' }];
                    }

                    form.value.mapLink = form.value.deliveryType === 'pickup' ? normalizeMapLink(form.value.mapLink) : '';
                    if (form.value.deliveryType !== 'pickup' || !form.value.deliveryDate) form.value.deliveryTime = '';
                    if (isEditing.value) {
                        const updated = { ...form.value, id: editingId.value };
                        db.collection('orders').doc(editingId.value).set(updated)
                            .then(() => showToast('อัปเดตข้อมูลออเดอร์เรียบร้อย'))
                            .catch(() => showToast('บันทึกไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                    } else {
                        const newOrder = { ...form.value, id: 'ORD-' + Date.now() };
                        db.collection('orders').doc(newOrder.id).set(newOrder)
                            .then(() => showToast('สร้างออเดอร์ใหม่สำเร็จ'))
                            .catch(() => showToast('บันทึกไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                    }
                    closeModal();
                }

                function confirmDelete(order) { deleteTarget.value = order; }
                function executeDelete() {
                    if (deleteTarget.value) {
                        db.collection('orders').doc(deleteTarget.value.id).delete()
                            .then(() => showToast('ลบออเดอร์เรียบร้อย'))
                            .catch(() => showToast('ลบไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                        deleteTarget.value = null;
                    }
                }

                function exportDataJSON() {
                    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(orders.value, null, 2));
                    const downloadAnchor = document.createElement('a');
                    downloadAnchor.setAttribute("href", dataStr);
                    downloadAnchor.setAttribute("download", `flower_orders_${new Date().toISOString().split('T')[0]}.json`);
                    document.body.appendChild(downloadAnchor);
                    downloadAnchor.click();
                    downloadAnchor.remove();
                    showToast('ส่งออกไฟล์ข้อมูลสำเร็จ');
                }



                // ===== นำเข้าข้อมูลเก่าจาก Excel/CSV =====
                const imp = reactive({ open: false, busy: false, orders: [], errors: [], badRows: [], dupes: 0, delBatch: '' });
                const IMP_COLS = ['เลขออเดอร์', 'คิว', 'วันที่สั่ง', 'วันที่รับ', 'ชื่อลูกค้า', 'เบอร์', 'สินค้า', 'จำนวน', 'ราคาต่อชิ้น', 'ค่าส่ง', 'ยอดรวม', 'รับเงินแล้ว', 'สถานะ', 'วิธีรับ', 'ขนส่ง', 'หมายเหตุ'];
                function openImportModal() { imp.open = true; imp.orders = []; imp.errors = []; imp.badRows = []; imp.dupes = 0; imp.delBatch = ''; }
                function closeImportModal() { if (!imp.busy) imp.open = false; }
                const IMP_TEMPLATE_B64 = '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';
                // โหลดตัวอ่าน/เขียน Excel (xlsx) เฉพาะตอนใช้จริง — ไม่ให้หน้าหลักต้องรอไฟล์ใหญ่ตอนเปิด
                let xlsxLoading = null;
                function loadXLSX() {
                    if (window.XLSX) return Promise.resolve();
                    if (xlsxLoading) return xlsxLoading;
                    xlsxLoading = new Promise((resolve, reject) => {
                        const s = document.createElement('script');
                        s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
                        s.onload = () => resolve();
                        s.onerror = () => { xlsxLoading = null; reject(new Error('โหลดตัวจัดการไฟล์ Excel ไม่สำเร็จ')); };
                        document.head.appendChild(s);
                    });
                    return xlsxLoading;
                }

                async function downloadImportTemplate() {
                    // แม่แบบจริง (มีดรอปดาวน์สถานะ/วิธีรับ + ชีตตัวอย่าง) ฝังอยู่ในหน้านี้เลย ไม่ต้องมีไฟล์แยก
                    try {
                        const bin = atob(IMP_TEMPLATE_B64);
                        const bytes = new Uint8Array(bin.length);
                        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                        const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url; a.download = 'แม่แบบนำเข้าออเดอร์เก่า.xlsx';
                        document.body.appendChild(a); a.click(); a.remove();
                        setTimeout(() => URL.revokeObjectURL(url), 5000);
                        return;
                    } catch (err) { /* ถอดรหัสไม่ได้ → สร้างแบบพื้นฐานให้แทน (ไม่มีดรอปดาวน์) */ }
                    try { await loadXLSX(); } catch (e) { showToast('โหลดตัวสร้างไฟล์ Excel ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'); return; }
                    const ws = XLSX.utils.aoa_to_sheet([IMP_COLS]);
                    ws['!cols'] = IMP_COLS.map(() => ({ wch: 16 }));
                    const wb = XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(wb, ws, 'ออเดอร์เก่า');
                    XLSX.writeFile(wb, 'แม่แบบนำเข้าออเดอร์เก่า.xlsx');
                    showToast('สร้างแม่แบบแบบไม่มีดรอปดาวน์ให้แทน');
                }
                function impDate(v) {
                    if (v instanceof Date && !isNaN(v)) v = localDateString(v);
                    const t = String(v == null ? '' : v).trim();
                    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t), y, mo, d;
                    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
                    else if ((m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/.exec(t))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
                    else return '';
                    if (y > 2400) y -= 543;
                    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
                    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                }
                const impNum = (v) => { const t = String(v == null ? '' : v).replace(/[,฿\s]/g, ''); return t === '' ? null : (isNaN(Number(t)) ? NaN : Number(t)); };
                const IMP_STATUS = { 'เสร็จแล้ว': 'completed', 'เสร็จ': 'completed', 'completed': 'completed', 'ยกเลิก': 'cancelled', 'cancelled': 'cancelled', 'รอดำเนินการ': 'pending', 'รอ': 'pending', 'pending': 'pending', 'กำลังทำ': 'in_progress', 'in_progress': 'in_progress', 'พร้อมส่ง': 'ready', 'ready': 'ready' };
                function onImportFile(event) {
                    const file = event.target.files && event.target.files[0];
                    event.target.value = '';
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = async (e) => {
                        try { await loadXLSX(); } catch (err) { imp.orders = []; imp.errors = ['โหลดตัวอ่านไฟล์ Excel ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่']; return; }
                        try {
                            const wb = XLSX.read(e.target.result, { type: 'array', cellDates: true });
                            const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
                            buildImportPreview(rows);
                        } catch (err) { imp.orders = []; imp.errors = ['อ่านไฟล์ไม่ได้ ตรวจสอบว่าเป็น .xlsx หรือ .csv']; }
                    };
                    reader.readAsArrayBuffer(file);
                }
                function buildImportPreview(rows) {
                    const errors = [], badRows = [], groups = [], byKey = {};
                    rows.forEach((r, i) => {
                        const line = i + 2;
                        const bad = (msg) => { errors.push(msg); badRows.push({ 'แถวที่': line, 'ปัญหา': msg, ...r }); };
                        if (IMP_COLS.every(c => String(r[c] == null ? '' : r[c]).trim() === '')) return;
                        const date = impDate(r['วันที่สั่ง']);
                        const name = String(r['ชื่อลูกค้า'] || '').trim();
                        const detail = String(r['สินค้า'] || '').trim();
                        const price = impNum(r['ราคาต่อชิ้น']), qty = impNum(r['จำนวน']);
                        const recvRaw = String(r['วันที่รับ'] == null ? '' : r['วันที่รับ']).trim();
                        const recv = recvRaw === '' ? '' : impDate(r['วันที่รับ']);
                        if (!date) return bad(`แถว ${line}: วันที่สั่งไม่ถูกต้อง`);
                        if (recvRaw !== '' && !recv) return bad(`แถว ${line}: วันที่รับไม่ถูกต้อง`);
                        if (!name) return bad(`แถว ${line}: ไม่มีชื่อลูกค้า`);
                        if (!detail) return bad(`แถว ${line}: ไม่มีสินค้า`);
                        if (price === null || isNaN(price)) return bad(`แถว ${line}: ราคาต่อชิ้นไม่ใช่ตัวเลข`);
                        if (qty !== null && isNaN(qty)) return bad(`แถว ${line}: จำนวนไม่ใช่ตัวเลข`);
                        const st = String(r['สถานะ'] || '').trim();
                        if (st && !IMP_STATUS[st]) return bad(`แถว ${line}: สถานะ "${st}" ไม่รู้จัก`);
                        const no = String(r['เลขออเดอร์'] || '').trim();
                        const key = no ? no + '|' + date : '';
                        let g = key ? byKey[key] : null;
                        if (!g) { g = { no, date, name, recv, rows: [] }; groups.push(g); if (key) byKey[key] = g; }
                        g.rows.push({ r, detail, price, qty: qty === null ? 1 : qty });
                    });
                    const batch = 'IMP' + Date.now().toString(36);
                    const existing = new Set(orders.value.map(o => [o.customerName, String(o.orderDate || '').slice(0, 10), Number(o.totalAmount) || 0].join('|')));
                    const out = []; let dupes = 0;
                    groups.sort((a, b) => a.date.localeCompare(b.date)).forEach((g, gi) => {
                        const first = g.rows[0].r;
                        const items = g.rows.map((x, k) => ({ id: Date.now() + gi * 100 + k + Math.random(), details: x.detail, qty: x.qty, unit: 'ชิ้น', price: x.price }));
                        const ship = g.rows.map(x => impNum(x.r['ค่าส่ง'])).find(v => v) || 0;
                        const typedTotal = g.rows.map(x => impNum(x.r['ยอดรวม'])).find(v => v);
                        const total = roundMoney(typedTotal || (items.reduce((a, i) => a + i.qty * i.price, 0) + ship));
                        const status = IMP_STATUS[String(first['สถานะ'] || '').trim()] || 'completed';
                        const paidTyped = g.rows.map(x => impNum(x.r['รับเงินแล้ว'])).find(v => v !== null && !isNaN(v));
                        const paid = status === 'cancelled' ? 0 : roundMoney(paidTyped === undefined ? total : paidTyped);
                        if (existing.has([g.name, g.date, total].join('|'))) { dupes++; return; }
                        const numOf = (v) => { const t = String(v == null ? '' : v).trim(); return /^\d+$/.test(t) ? padNo(t) : t; };
                        const pickup = String(first['วิธีรับ'] || '').indexOf('รับ') === 0;
                        const o = {
                            id: `ORD-${batch}-${out.length + 1}`, importBatch: batch,
                            customerName: g.name, customerPhone: String(first['เบอร์'] || '').trim(),
                            orderNo: numOf(first['เลขออเดอร์']), queueNo: numOf(first['คิว']), orderMonth: monthLabelOf(g.date),
                            products: items.map(i => i.qty > 1 ? `${i.details} (x${i.qty} ${i.unit})` : i.details).join('\n'),
                            items, notes: String(first['หมายเหตุ'] || '').trim(), images: [],
                            orderDate: g.date, deliveryDate: g.recv || (status === 'completed' ? g.date : ''), deliveryTime: '',
                            deliveryType: pickup ? 'pickup' : 'shipping',
                            expressCompany: pickup ? '' : String(first['ขนส่ง'] || 'ไปรษณีย์ไทย (EMS)').trim(),
                            trackingNumber: '',
                            shippingFee: ship, location: '', mapLink: '', totalAmount: total, depositAmount: paid,
                            paymentMode: 'default', status,
                            payments: paid > 0 ? [{ id: newPaymentId(), date: g.date, amount: paid, method: '', note: 'นำเข้าข้อมูลเก่า' }] : []
                        };
                        out.push(o);
                    });
                    imp.orders = out; imp.errors = errors; imp.badRows = badRows; imp.dupes = dupes;
                    if (!out.length && !errors.length) imp.errors = [dupes ? 'ออเดอร์ทั้งหมดในไฟล์มีอยู่ในระบบแล้ว' : 'ไม่พบข้อมูลในไฟล์'];
                }

                // ----- เฟส 2: ลบชุดที่นำเข้า + รายงานแถวที่ผิด -----
                const importBatches = computed(() => {
                    const m = {};
                    orders.value.forEach(o => {
                        if (!o.importBatch) return;
                        const b = m[o.importBatch] || (m[o.importBatch] = { id: o.importBatch, count: 0, total: 0, ids: [], at: parseInt(String(o.importBatch).slice(3), 36) || 0 });
                        b.count++; b.total += Number(o.totalAmount) || 0; b.ids.push(o.id);
                    });
                    return Object.values(m).sort((a, b) => b.at - a.at);
                });
                const fmtBatchTime = (at) => at ? new Date(at).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '';
                async function deleteImportBatch(b) {
                    if (imp.busy) return;
                    imp.busy = true;
                    try {
                        for (let i = 0; i < b.ids.length; i += 400) {
                            const batch = db.batch();
                            b.ids.slice(i, i + 400).forEach(id => batch.delete(db.collection('orders').doc(id)));
                            await batch.commit();
                        }
                        showToast(`ลบชุดที่นำเข้า ${b.count} ออเดอร์แล้ว`);
                    } catch (err) { console.error(err); showToast('ลบไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'); }
                    imp.busy = false; imp.delBatch = '';
                }
                async function downloadImportErrors() {
                    if (!imp.badRows.length) return;
                    try { await loadXLSX(); } catch (e) { showToast('โหลดตัวสร้างไฟล์ Excel ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'); return; }
                    const ws = XLSX.utils.json_to_sheet(imp.badRows, { header: ['แถวที่', 'ปัญหา', ...IMP_COLS] });
                    const wb = XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(wb, ws, 'แถวที่ผิด');
                    XLSX.writeFile(wb, 'รายงานแถวที่นำเข้าไม่ได้.xlsx');
                }
                async function confirmImport() {
                    if (!imp.orders.length || imp.busy) return;
                    imp.busy = true;
                    try {
                        for (let i = 0; i < imp.orders.length; i += 400) {
                            const batch = db.batch();
                            imp.orders.slice(i, i + 400).forEach(o => batch.set(db.collection('orders').doc(o.id), o));
                            await batch.commit();
                        }
                        showToast(`นำเข้าข้อมูลเก่า ${imp.orders.length} ออเดอร์สำเร็จ`);
                        imp.orders = []; imp.open = false;
                    } catch (err) { console.error(err); showToast('นำเข้าไม่สำเร็จ ตรวจสอบการเชื่อมต่อ / นโยบาย (RLS) ของ Supabase'); }
                    imp.busy = false;
                }

                let isFirstOrdersLoad = true;
                const ordersLoaded = ref(false);
                // ===== บัญชีรายรับ-รายจ่าย =====
                const ACC_INCOME_CATEGORIES = ['ขายหน้าร้าน', 'รายรับอื่นๆ'];
                const ACC_EXPENSE_CATEGORIES = ['วัสดุ/ดอกไม้', 'บรรจุภัณฑ์', 'ค่าจัดส่ง', 'ค่าโฆษณา', 'ค่าเดินทาง/น้ำมัน', 'ค่าธรรมเนียม', 'อื่นๆ'];
                const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

                function localDateString(d = new Date()) {
                    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                }

                const mainTab = ref('orders');
                const transactions = ref([]);
                const accMonth = ref(localDateString().slice(0, 7));
                const accAllMonths = ref(false);
                const accTypeFilter = ref('all');
                const accDateFrom = ref('');
                const accDateTo = ref('');
                const accRangeActive = computed(() => !!(accDateFrom.value || accDateTo.value));
                const isTxModalOpen = ref(false);
                const editingTxId = ref(null);
                const txForm = ref({ type: 'expense', date: '', category: ACC_EXPENSE_CATEGORIES[0], amount: '', note: '' });

                // รายรับจากออเดอร์ = เงินที่รับจริงแต่ละรายการ ตามวันที่รับเงิน (ออเดอร์ที่ยกเลิกไม่นับ)
                const accOrderEntries = computed(() => orders.value
                    .filter(o => o.status !== 'cancelled')
                    .flatMap(o => {
                        const firstLine = String(o.products || '').split('\n')[0].trim();
                        return effectivePayments(o)
                            .filter(p => (Number(p.amount) || 0) > 0)
                            .map(p => ({
                                key: 'o-' + o.id + '-' + p.id, source: 'order', type: 'income',
                                date: paymentDateOf(o, p),
                                category: 'ออเดอร์', amount: Number(p.amount) || 0,
                                note: [o.customerName, firstLine, [p.note, p.method].filter(Boolean).join(' / ')].filter(Boolean).join(' · ')
                            }));
                    }));
                const accManualEntries = computed(() => transactions.value.map(t => ({
                    key: 't-' + t.id, source: 'manual', id: t.id, type: t.type,
                    date: String(t.date || '').slice(0, 10), category: t.category || '',
                    amount: Number(t.amount) || 0, note: t.note || ''
                })));
                const accAllEntries = computed(() => [...accOrderEntries.value, ...accManualEntries.value]
                    .sort((a, b) => b.date.localeCompare(a.date)));
                const accPeriodEntries = computed(() => {
                    if (accRangeActive.value) {
                        let lo = accDateFrom.value, hi = accDateTo.value;
                        if (lo && hi && lo > hi) { const t = lo; lo = hi; hi = t; }
                        return accAllEntries.value.filter(e => (!lo || e.date >= lo) && (!hi || e.date <= hi));
                    }
                    return accAllMonths.value
                        ? accAllEntries.value
                        : accAllEntries.value.filter(e => e.date.slice(0, 7) === accMonth.value);
                });
                const accLedger = computed(() => accTypeFilter.value === 'all'
                    ? accPeriodEntries.value
                    : accPeriodEntries.value.filter(e => e.type === accTypeFilter.value));

                const THAI_WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
                const accLedgerByDay = computed(() => {
                    const groups = [];
                    const map = {};
                    accLedger.value.forEach(e => {
                        let g = map[e.date];
                        if (!g) { g = map[e.date] = { date: e.date, weekday: THAI_WEEKDAYS[new Date(e.date + 'T00:00:00').getDay()] || '', items: [], income: 0, expense: 0 }; groups.push(g); }
                        g.items.push(e);
                        if (e.type === 'income') g.income += e.amount; else g.expense += e.amount;
                    });
                    return groups;
                });

                function accSum(list, type) {
                    return list.filter(e => e.type === type).reduce((sum, e) => sum + e.amount, 0);
                }
                const accIncome = computed(() => accSum(accPeriodEntries.value, 'income'));
                const accExpense = computed(() => accSum(accPeriodEntries.value, 'expense'));
                const accProfit = computed(() => accIncome.value - accExpense.value);
                const accIncomeFromOrders = computed(() => accPeriodEntries.value
                    .filter(e => e.source === 'order').reduce((sum, e) => sum + e.amount, 0));
                const accExpenseCount = computed(() => accPeriodEntries.value.filter(e => e.type === 'expense').length);


                const accExpenseBreakdown = computed(() => {
                    const map = {};
                    accPeriodEntries.value.filter(e => e.type === 'expense').forEach(e => {
                        const k = e.category || 'อื่นๆ';
                        map[k] = (map[k] || 0) + e.amount;
                    });
                    const total = accExpense.value || 1;
                    return Object.entries(map)
                        .map(([name, amount]) => ({ name, amount, pct: Math.round(amount / total * 100) }))
                        .sort((a, b) => b.amount - a.amount);
                });

                const accChart = computed(() => {
                    // ปักกราฟไว้ที่เดือนปัจจุบัน เลื่อนเฉพาะเมื่อเดือนที่เลือกอยู่นอกช่วง 6 เดือน
                    const idx = (ym) => { const [yy, mm] = ym.split('-').map(Number); return yy * 12 + (mm - 1); };
                    const nowKey = localDateString().slice(0, 7);
                    let endIdx = idx(nowKey);
                    if (!accAllMonths.value && !accRangeActive.value && /^\d{4}-\d{2}$/.test(accMonth.value || '')) {
                        const sel = idx(accMonth.value);
                        if (sel > endIdx) endIdx = sel;
                        else if (sel < endIdx - 5) endIdx = sel + 5;
                    }
                    const base = `${Math.floor(endIdx / 12)}-${String(endIdx % 12 + 1).padStart(2, '0')}`;
                    const [y, m] = base.split('-').map(Number);
                    const months = [];
                    for (let i = 5; i >= 0; i--) {
                        const d = new Date(y, m - 1 - i, 1);
                        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                        const list = accAllEntries.value.filter(e => e.date.slice(0, 7) === key);
                        months.push({
                            key,
                            label: `${THAI_MONTHS_SHORT[d.getMonth()]} ${String((d.getFullYear() + 543) % 100).padStart(2, '0')}`,
                            income: accSum(list, 'income'),
                            expense: accSum(list, 'expense')
                        });
                    }
                    const max = Math.max(1, ...months.flatMap(x => [x.income, x.expense]));
                    const h = v => v > 0 ? Math.max(3, Math.round(v / max * 104)) : 0;
                    return months.map(x => ({ ...x, incomeH: h(x.income), expenseH: h(x.expense) }));
                });

                function shiftAccMonth(delta) {
                    const base = accMonth.value || localDateString().slice(0, 7);
                    const [y, m] = base.split('-').map(Number);
                    const d = new Date(y, m - 1 + delta, 1);
                    accMonth.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                }

                const ACC_PRESETS = [
                    { k: 'today', t: 'วันนี้' },
                    { k: 'yesterday', t: 'เมื่อวาน' },
                    { k: '7d', t: '7 วันล่าสุด' },
                    { k: '30d', t: '30 วันล่าสุด' },
                    { k: 'month', t: 'เดือนนี้' }
                ];
                const accShowCustom = ref(false);
                function accQuickRange(k) {
                    const today = new Date();
                    const day = (offset) => { const d = new Date(today); d.setDate(d.getDate() + offset); return localDateString(d); };
                    if (k === 'today') return [day(0), day(0)];
                    if (k === 'yesterday') return [day(-1), day(-1)];
                    if (k === '30d') return [day(-29), day(0)];
                    if (k === 'month') return [localDateString(new Date(today.getFullYear(), today.getMonth(), 1)), day(0)];
                    return [day(-6), day(0)];
                }
                function accQuickActive(k) {
                    const [f, t] = accQuickRange(k);
                    return accDateFrom.value === f && accDateTo.value === t;
                }
                function accQuick(k) {
                    if (accQuickActive(k)) { clearAccRange(); return; }
                    const [f, t] = accQuickRange(k);
                    accDateFrom.value = f; accDateTo.value = t;
                    accShowCustom.value = false;
                }
                function clearAccRange() { accDateFrom.value = ''; accDateTo.value = ''; accShowCustom.value = false; }
                const accCustomActive = computed(() => accShowCustom.value
                    || (accRangeActive.value && !ACC_PRESETS.some(p => accQuickActive(p.k))));
                function accToggleCustom() { accShowCustom.value = !accShowCustom.value; }
                function accFocusTo() {
                    const el = document.getElementById('acc-date-to');
                    if (!el) return;
                    el.focus();
                    try { if (!accDateTo.value && el.showPicker) el.showPicker(); } catch (e) { /* ignore */ }
                }
                const accRangeLabel = computed(() => {
                    const f = accDateFrom.value, t = accDateTo.value;
                    if (f && t) return f === t ? formatDate(f) : `${formatDate(f)} – ${formatDate(t)}`;
                    if (f) return `ตั้งแต่ ${formatDate(f)}`;
                    if (t) return `ถึง ${formatDate(t)}`;
                    return '';
                });
                function accSelectMonth(key) { clearAccRange(); accAllMonths.value = false; accMonth.value = key; }

                const txCategoryOptions = computed(() =>
                    txForm.value.type === 'income' ? ACC_INCOME_CATEGORIES : ACC_EXPENSE_CATEGORIES);

                function setTxType(type) {
                    txForm.value.type = type;
                    const list = type === 'income' ? ACC_INCOME_CATEGORIES : ACC_EXPENSE_CATEGORIES;
                    if (!list.includes(txForm.value.category)) txForm.value.category = list[0];
                }

                function openTxModal(type = 'expense', entry = null) {
                    if (entry) {
                        editingTxId.value = entry.id;
                        txForm.value = { type: entry.type, date: entry.date, category: entry.category, amount: entry.amount, note: entry.note };
                    } else {
                        editingTxId.value = null;
                        const list = type === 'income' ? ACC_INCOME_CATEGORIES : ACC_EXPENSE_CATEGORIES;
                        txForm.value = { type, date: localDateString(), category: list[0], amount: '', note: '' };
                    }
                    isTxModalOpen.value = true;
                }
                function closeTxModal() { isTxModalOpen.value = false; editingTxId.value = null; }

                function saveTx() {
                    const amount = Number(txForm.value.amount);
                    if (!(amount > 0)) { showToast('กรุณากรอกจำนวนเงินให้มากกว่า 0'); return; }
                    if (!txForm.value.date) { showToast('กรุณาเลือกวันที่'); return; }
                    const id = editingTxId.value || ('TX-' + Date.now());
                    const data = {
                        id, type: txForm.value.type, date: txForm.value.date,
                        category: txForm.value.category, amount,
                        note: (txForm.value.note || '').trim()
                    };
                    db.collection('transactions').doc(id).set(data)
                        .then(() => showToast(editingTxId.value ? 'แก้ไขรายการเรียบร้อย' : 'บันทึกรายการเรียบร้อย'))
                        .catch(() => showToast('บันทึกไม่สำเร็จ ตรวจสอบการเชื่อมต่อ / นโยบาย (RLS) ของ Supabase'));
                    // ย้ายมุมมองไปเดือนของรายการที่เพิ่งบันทึก เพื่อให้เห็นรายการทันที
                    if (accRangeActive.value) {
                        const lo = [accDateFrom.value, accDateTo.value].filter(Boolean).sort()[0];
                        const hi = [accDateFrom.value, accDateTo.value].filter(Boolean).sort().slice(-1)[0];
                        if (data.date < lo || data.date > hi) clearAccRange();
                    }
                    if (!accRangeActive.value && !accAllMonths.value) accMonth.value = data.date.slice(0, 7);
                    closeTxModal();
                }

                function deleteTx(entry) {
                    const label = `${entry.category}${entry.note ? ' - ' + entry.note : ''}`;
                    if (!window.confirm(`ลบรายการ "${label}" จำนวน ฿${formatNumber(entry.amount)} ?`)) return;
                    db.collection('transactions').doc(entry.id).delete()
                        .then(() => showToast('ลบรายการเรียบร้อย'))
                        .catch(() => showToast('ลบไม่สำเร็จ ตรวจสอบการเชื่อมต่อ'));
                }

                function exportAccountingCSV() {
                    const esc = v => '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"';
                    const rows = [['วันที่', 'ประเภท', 'หมวดหมู่', 'รายละเอียด', 'จำนวนเงิน (บาท)']];
                    [...accPeriodEntries.value].sort((a, b) => a.date.localeCompare(b.date)).forEach(e => {
                        rows.push([e.date, e.type === 'income' ? 'รายรับ' : 'รายจ่าย', e.category, e.note, e.amount]);
                    });
                    rows.push([]);
                    rows.push(['', '', '', 'รวมรายรับ', accIncome.value]);
                    rows.push(['', '', '', 'รวมรายจ่าย', accExpense.value]);
                    rows.push(['', '', '', 'กำไรสุทธิ', accProfit.value]);
                    const csv = '\uFEFF' + rows.map(r => r.map(esc).join(',')).join('\r\n');
                    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `accounting_${accRangeActive.value ? ((accDateFrom.value || '') + '_' + (accDateTo.value || '')) : (accAllMonths.value ? 'all' : accMonth.value)}.csv`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(url);
                    showToast('ส่งออกไฟล์บัญชีสำเร็จ');
                }

                // แก้ "ประจำเดือน" ของออเดอร์เก่าให้ตรงกับเดือนของวันที่สั่ง (ทำครั้งเดียวต่อการเปิดหน้า)
                // แตะเฉพาะค่าที่เป็นรูปแบบ "ชื่อเดือน ปี" ที่ไม่ตรง ส่วนข้อความอื่นเช่น "วาเลนไทน์" หรือค่าว่างจะไม่แก้
                let orderMonthFixed = false;
                const STD_MONTH_RE = new RegExp('^(' + THAI_MONTHS_FULL.join('|') + ') \\d{4}$');
                function fixOldOrderMonths(list) {
                    if (orderMonthFixed) return;
                    orderMonthFixed = true;
                    const fixes = [];
                    list.forEach(o => {
                        const want = monthLabelOf(o.orderDate);
                        const cur = String(o.orderMonth || '').trim();
                        if (want && o.id && STD_MONTH_RE.test(cur) && cur !== want) fixes.push({ id: o.id, orderMonth: want });
                    });
                    if (!fixes.length) return;
                    const chunks = [];
                    for (let i = 0; i < fixes.length; i += 400) chunks.push(fixes.slice(i, i + 400));
                    Promise.all(chunks.map(chunk => {
                        const batch = db.batch();
                        chunk.forEach(f => batch.update(db.collection('orders').doc(f.id), { orderMonth: f.orderMonth }));
                        return batch.commit();
                    }))
                        .then(() => showToast('แก้เดือนของออเดอร์เก่า ' + fixes.length + ' ใบให้ตรงแล้ว'))
                        .catch((err) => { orderMonthFixed = false; console.error('fixOldOrderMonths failed:', err); });
                }

                // ใส่ "ออเดอร์ที่" ให้ออเดอร์เก่า (ใช้เลขคิวเดิมที่เป็นตัวเลข ไม่งั้นนับตามลำดับเวลาสร้าง) และคำนวณ "คิวที่" ประจำเดือนใหม่
                // ทำครั้งเดียวต่อการเปิดหน้า เฉพาะออเดอร์ที่ยังไม่มี orderNo เก็บคิวเดิมไว้ใน legacyQueueNo เผื่อย้อนกลับ
                let orderNumbersMigrated = false;
                function migrateOrderNumbers(list) {
                    if (orderNumbersMigrated) return;
                    orderNumbersMigrated = true;
                    const hasNo = (o) => o.orderNo !== undefined && o.orderNo !== null && String(o.orderNo).trim() !== '';
                    // ข้ามใบที่ยังรอยืนยันคิว (สถานะรอดำเนินการ + ยังไม่มีเงินเข้า + ไม่มีเลขคิวเดิม) — ใบพวกนี้จะได้เลขตอนชำระเงิน
                    const awaiting = (o) => o.status === 'pending' && !(Number(o.depositAmount) > 0) && !String(o.queueNo == null ? '' : o.queueNo).trim() && !(Array.isArray(o.payments) && o.payments.length);
                    const missing = list.filter(o => o.id && !hasNo(o) && !awaiting(o));
                    if (!missing.length) return;
                    const tsOf = (o) => { const m = /^ORD-(\d+)/.exec(String(o.id)); return m ? Number(m[1]) : 0; };
                    const sorted = list.filter(o => o.id && !awaiting(o)).sort((a, b) => tsOf(a) - tsOf(b) || String(a.orderDate || '').localeCompare(String(b.orderDate || '')));
                    const seqOf = new Map(); const monthRank = new Map(); const monthCount = {};
                    sorted.forEach((o, i) => {
                        seqOf.set(o.id, i + 1);
                        const k = orderMonthOf(o);
                        monthCount[k] = (monthCount[k] || 0) + 1;
                        monthRank.set(o.id, monthCount[k]);
                    });
                    const fixes = missing.map(o => {
                        const q = String(o.queueNo == null ? '' : o.queueNo).trim();
                        const f = { id: o.id, orderNo: padNo(/^\d+$/.test(q) ? Number(q) : seqOf.get(o.id)), queueNo: padNo(monthRank.get(o.id)) };
                        if (q) f.legacyQueueNo = q;
                        return f;
                    });
                    const chunks = [];
                    for (let i = 0; i < fixes.length; i += 400) chunks.push(fixes.slice(i, i + 400));
                    Promise.all(chunks.map(chunk => {
                        const batch = db.batch();
                        chunk.forEach(f => { const { id, ...data } = f; batch.update(db.collection('orders').doc(id), data); });
                        return batch.commit();
                    }))
                        .then(() => showToast('ใส่ออเดอร์ที่/คิวที่ประจำเดือนให้ออเดอร์เก่า ' + fixes.length + ' ใบแล้ว'))
                        .catch((err) => { orderNumbersMigrated = false; console.error('migrateOrderNumbers failed:', err); });
                }

                let listenersStarted = false;

                function startOrderListeners() {
                    if (listenersStarted) return;
                    listenersStarted = true;

                    // ออเดอร์ทั้งหมด ซิงค์แบบเรียลไทม์ระหว่างทุกเครื่องที่เปิดหน้านี้
                    db.collection('orders').onSnapshot((snapshot) => {
                        // snapshot ที่มาจากแคชในเครื่อง (ยังไม่ได้คุยกับเซิร์ฟเวอร์) อาจว่างเปล่าได้ ห้ามเอาไปตัดสินว่าฐานข้อมูลว่าง
                        const fromCache = !!(snapshot.metadata && snapshot.metadata.fromCache);
                        if (snapshot.empty && isFirstOrdersLoad && !fromCache) {
                            // ฐานข้อมูลว่างในครั้งแรก ใส่ข้อมูลตัวอย่างเริ่มต้นให้
                            initialOrders.forEach(o => db.collection('orders').doc(o.id).set(o));
                        } else {
                            orders.value = snapshot.docs.map(d => d.data());
                            if (!fromCache) { fixOldOrderMonths(orders.value); migrateOrderNumbers(orders.value); }
                        }
                        if (!fromCache) isFirstOrdersLoad = false;
                        if (!fromCache || !snapshot.empty) ordersLoaded.value = true;
                    }, (err) => {
                        ordersLoaded.value = true;
                        console.error('Orders listener error:', err);
                        showToast('เชื่อมต่อฐานข้อมูลไม่สำเร็จ ตรวจสอบการตั้งค่า Supabase (supabase-config.js)');
                    });

                    // รายรับ-รายจ่ายที่กรอกเอง
                    db.collection('transactions').onSnapshot((snapshot) => {
                        transactions.value = snapshot.docs.map(d => d.data());
                    }, (err) => {
                        console.error('Transactions listener error:', err);
                        showToast('โหลดข้อมูลบัญชีไม่สำเร็จ ตรวจสอบนโยบาย (RLS) ของตาราง transactions');
                    });

                }

                function handleLogin() {
                    loginError.value = '';
                    const username = (loginForm.value.username || '').trim().toLowerCase();
                    if (username !== 'admin') {
                        loginError.value = 'ไม่พบชื่อผู้ใช้นี้';
                        return;
                    }
                    if (!loginForm.value.password) {
                        loginError.value = 'กรุณากรอกรหัสผ่าน';
                        return;
                    }
                    isLoggingIn.value = true;
                    auth.signInWithEmailAndPassword(ADMIN_LOGIN_EMAIL, loginForm.value.password)
                        .catch((err) => {
                            if (['auth/wrong-password', 'auth/invalid-credential', 'auth/invalid-login-credentials'].includes(err.code)) {
                                loginError.value = 'รหัสผ่านไม่ถูกต้อง';
                            } else if (err.code === 'auth/user-not-found') {
                                loginError.value = 'ยังไม่ได้สร้างบัญชีผู้ดูแลนี้ใน Supabase Auth';
                            } else if (err.code === 'auth/too-many-requests') {
                                loginError.value = 'ลองผิดพลาดหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่';
                            } else if (err.code === 'auth/operation-not-allowed') {
                                loginError.value = 'ยังไม่ได้เปิดใช้ระบบ Email/Password ใน Supabase Auth';
                            } else {
                                loginError.value = 'เข้าสู่ระบบไม่สำเร็จ: ' + err.message;
                            }
                        })
                        .finally(() => { isLoggingIn.value = false; });
                }

                function handleLogout() {
                    auth.signOut();
                    loginForm.value = { username: '', password: '' };
                    mainTab.value = 'orders';
                }

                onMounted(() => {
                    window.addEventListener('afterprint', () => { monthlyCover.value = null; clearLabelPrint(); });
                    window.addEventListener('resize', updateLabelPrevScale);
                    auth.onAuthStateChanged((user) => {
                        isLoggedIn.value = !!user;
                        authChecked.value = true;
                        if (user) {
                            loadProductCatalog();
                            startOrderListeners();
                        }
                    });

                    window.addEventListener('keydown', (e) => {
                        if (e.key === 'Escape' && isTxModalOpen.value) { closeTxModal(); return; }
                        if (e.key === 'Escape' && trackingTarget.value && !galleryTarget.value) { closeTrackingModal(); return; }
                        if (!galleryTarget.value) return;
                        if (e.key === 'Escape') closeGallery();
                        else if (e.key === 'ArrowRight') nextGalleryImage();
                        else if (e.key === 'ArrowLeft') prevGalleryImage();
                    });
                });

                return {
                    checkItemsOf, checklistMode, progressOf, listCollapsed, openDoneList, keepListOpen, toggleItemDone, toggleCardDone, toggleOrderAllDone,
                    orders, ordersLoaded, searchQuery, filterType, statusFilter, datePreset, sortBy, sortOptions, currentView,
                    isFilterSheetOpen, isMobileMenuOpen, activeFilterCount, resetFilters,
                    TRACK_CARRIERS, trackDraft, trackEditing, startTrackEdit, cancelTrackEdit, saveInlineTracking, saveCarrier,
                    isExpanded, toggleExpand, cardMenuOrder, runCardMenu, urgencyChip, deliveryLabel, timeSuffix, isFinishedStatus,
                    quickEdit, quickForm, quickInput, quickSuggestions, quickSuggestIndex, quickSuggest, quickChoiceFor, onQuickInput, onQuickKeydown, pickQuickProduct, pickQuickChoice, quickOrder, quickTitle, quickPay, quickNewTotal, openQuickEdit, closeQuickEdit, saveQuickEdit, quickPayFull,
                    isModalOpen, showMoreFields, formStep, formStepTitles, formScroll, nextStep, prevStep, onFormSubmit, formErrors, onFormKeydown, isEditing, form, formRemainingAmount,
                    formItemizedMode, formItemsTotal, formItemsGrandTotal, toggleFormItemizedMode, addFormItem, removeFormItem,
                    suggestForId, suggestIndex, suggestionsFor, onItemInput, onItemFocus, onItemKeydown, pickProduct, variantPanel, pickVariant, closeVariantPanel, quick, quickCats, quickTypes, quickList, toggleQuickCat, pickFromQuick, addonsFor, addAddon,
                    filteredOrders, activeOrdersCount, statusCounts, completedCount, cancelledCount, totalOrderCount, thisMonthCount, desktopStatusTabs, typeTabs, hasActiveFilters, clearAllFilters, isMoreMenuOpen, cardMoreId, isRangeOpen, rangeFrom, rangeTo, rangeLabel, rangeStats, setRangePreset, clearRange, toggleOverdue, monthUi, setMonthUi, onMonthChange, pendingCount, pickupCount, shippingCount, totalDepositSum, totalRemainingSum,
                    toastMessage, deleteTarget, receiptTarget, selectedForPrint, ordersToPrint,
                    isCodOrder, itemLabelOf, itemNotesOf, hasItemNotes, printItemsOf, isItemNoteOpen, openItemNote,
                    openModal, closeModal, saveOrder, confirmDelete, executeDelete, queueManual, mcShortDate, confirmQueue, isQueuePending, depositPercent, depositPercentSaving, messageDepositManual, saveDepositPercent, resetDepositAuto, calcDeposit,
                    getRemainingBalance, getDeliveryUrgency, mapUrlOf, formatNumber, formatDate, getStatusClass,
                    getProgressWidth, isStepActive, getProgressColor, getProgressDotColor, handleStatusChange, unpaidConfirm, resolveUnpaid, unpaidOnly, paymentBadge, statusLabelOf, queueOpen, todayQueue, overdueCount, jumpToOrder, toastUndo, runToastUndo,
                    printSingleWorkOrder, openBatchPrintModal, openReceiptModal, triggerPrintReceipt,
                    copyShippingAddress, exportDataJSON, imp, openImportModal, closeImportModal, downloadImportTemplate, onImportFile, confirmImport, importBatches, fmtBatchTime, deleteImportBatch, downloadImportErrors,
                    handleFormImageUpload, rotateFormImage, removeFormImage, isCompressingImage,
                    imageUrlInput, MAX_ORDER_IMAGES, addFormImageFromUrl, getOrderImages,
                    galleryTarget, galleryIndex, openGallery, closeGallery, galleryImages, nextGalleryImage, prevGalleryImage,
                    monthlyCover, monthlyCoverData, monthlyCoverOptions, isMonthlyCoverOpen, monthlyCoverKey, monthlyCoverWithOrders, monthlyCoverWithFinance, openMonthlyCoverModal, printMonthlyCover,
                    printImageGridClass, printImageMaxHeightClass, printPageImages, printExtraImages, printScaleMap, isMeasuringPrint, getPrintScaleStyle,
                    isMessageModalOpen, messageItems, messageForm, generatedMessage, messageMobileTab,
                    messageSourceOrder, messageTotalMismatch, useComputedTotalAsFullPay, saveMessageTotalsToOrder,
                    authChecked, isLoggedIn, loginForm, loginError, isLoggingIn, handleLogin, handleLogout,
                    openMessageModal, closeMessageModal, addMessageItem, removeMessageItem,
                    selectMessageText, copyMessageToClipboard,
                    attachQr, qrBlob, qrPreviewUrl, qrLoading, isQrModalOpen, qrPending, qrUploading, openQrModal, closeQrModal, onQrFileChosen, saveQr,
                    labelSender, isLabelSettingsOpen, labelSaving, labelImgs, labelSelUrl, labelSelId, labelDraft, isLabelPrintOpen, labelPrevBox, labelPrevScale, LBL_SHEET_PX_H, closeLabelPrint, printLabelNow, labelImgLoading, labelImgPending, labelImgUploading, labelDelAsk, labelOrder, openLabelSettings, closeLabelSettings, saveLabelSender, onLabelImgChosen, discardLabelPending, saveLabelImg, removeLabelImg, labelAddrFont, printShippingLabel,
                    unpaidMsgOrder, unpaidMsgInfo, openUnpaidMessage, closeUnpaidMessage, copyUnpaidMessage,
                    copyQrImageOnly, copyMessageTextOnly, copyUnpaidTextOnly,
                    trackingTarget, trackingNumberInput, trackingSaveToOrder, trackingInputEl,
                    openTrackingModal, closeTrackingModal, generatedTrackingMessage, copyTrackingMessage, trackingUrl,
                    mainTab, transactions, accMonth, accAllMonths, accTypeFilter, isTxModalOpen, editingTxId, txForm,
                    accLedger, accLedgerByDay, accDateFrom, accDateTo, accRangeActive, accQuick, accQuickActive, clearAccRange, ACC_PRESETS, accShowCustom, accCustomActive, accToggleCustom, accFocusTo, accRangeLabel, accIncome, accExpense, accProfit, accIncomeFromOrders, accExpenseCount,
                    accExpenseBreakdown, accChart, shiftAccMonth, txCategoryOptions, setTxType,
                    openTxModal, closeTxModal, saveTx, deleteTx, exportAccountingCSV,
                    accSelectMonth,
                    effectivePayments, formHasPayments, paymentHistory, editPaymentEntry, cancelPaymentEdit, deletePaymentEntry, PAY_METHODS
                };
            }
        }).mount('#app');

        // เปิดหน้าจริง: เอาหน้า "กำลังเปิดระบบ" ออก (รอ 2 เฟรมให้สไตล์ Tailwind ทำงานก่อน กันเห็นหน้าไม่มีสไตล์แวบเดียว)
        (function () {
            const app = document.getElementById('app');
            requestAnimationFrame(() => requestAnimationFrame(() => {
                if (app) app.removeAttribute('data-boot');
                const boot = document.getElementById('boot');
                if (boot) boot.remove();
            }));
        })();
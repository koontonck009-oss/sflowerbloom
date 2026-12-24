// Five-step editor. The catalog, media library, reviews and shipping API stay in admin.js.
const productFlow = (() => {
  const titles = ['ข้อมูลทั่วไป','รูปภาพสินค้า','ราคาและแบบ','คุณสมบัติ','ตรวจสอบ'];
  const panels = ['cardMain','cardMedia','cardPrice','edMore','cardCheck'];
  const deliveries = {fee:'กำหนดค่าส่ง', free:'ส่งฟรี', pickup:'นัดรับเท่านั้น'};
  const storageKey = () => 'sfb-editor-v1:' + currentAdminEmail();
  const text = value => String(value ?? '').trim();
  const money = n => Number.isFinite(+n) && +n > 0;
  let step = 0, saved = '', key = '', saving = false, picture = 0, gallery = [];
  let lastChecks = [], lastSummary = '';
  const dirty = () => !!draft && JSON.stringify(draft) !== saved;
  const blocked = () => saving || !!document.querySelector('#editorPage .is-busy');
  const base = i => JSON.stringify(i < 0 ? null : [catalog[i],shipOf(catalog[i].id)]);
  function savedItems(){
    try { return readStorage(); } catch { return []; }
  }
  function readStorage(){
    const items = JSON.parse(localStorage.getItem(storageKey()) || '[]');
    if(!Array.isArray(items)) throw new Error('invalid drafts');
    return items;
  }
  function markSaved(){
    saved = JSON.stringify(draft);
    $('edDirty').hidden = true;
  }
  function keep(){
    if(!draft || blocked()) return;
    try {
      const item = {key, step, id:draftIndex < 0 ? null : catalog[draftIndex].id, base:base(draftIndex),
        value:draft, at:new Date().toLocaleString('th-TH')};
      localStorage.setItem(storageKey(), JSON.stringify([item,...readStorage().filter(d => d.key !== key)]));
      markSaved();
      toast('เก็บแบบร่างในเบราว์เซอร์นี้แล้ว เปิดต่อจาก “แบบร่างในเครื่อง”');
    } catch { toast('เก็บแบบร่างไม่ได้ โปรดตรวจสอบพื้นที่ในเบราว์เซอร์',true); }
  }
  function removeDraft(id){
    const items = readStorage();
    if(items.some(item => item.key === id)) localStorage.setItem(storageKey(),JSON.stringify(items.filter(item => item.key !== id)));
  }
  function showDrafts(){
    const dialog = $('draftList');
    let items;
    try { items = readStorage(); } catch { return toast('ไม่สามารถอ่านแบบร่างในเครื่องได้',true); }
    dialog.innerHTML = `<div class="wf-line"><h3>แบบร่างในเครื่อง</h3><button class="icon-btn" aria-label="ปิด" data-dismiss>✕</button></div>
      <p>เก็บไว้ในเบราว์เซอร์นี้เท่านั้น ยังไม่เผยแพร่บนหน้าร้าน</p>
      ${items.length ? items.map((d,i) => `<div class="wf-line wf-draft"><div><b>${esc(d.value.name || 'ยังไม่ตั้งชื่อ')}</b>
        <small>${esc(d.value.id)} · ${esc(d.at)}</small></div>
        <button class="btn btn-ghost btn-sm" data-resume="${i}">แก้ไขต่อ</button>
        <button class="btn btn-ghost btn-sm" data-delete="${i}">ลบ</button></div>`).join('') : '<p>ยังไม่มีแบบร่าง</p>'}`;
    dialog.onclick = async e => {
      const b = e.target.closest('button');
      if(!b) return;
      dialog.close();
      if(b.hasAttribute('data-dismiss')) return;
      const item = items[Number(b.dataset.resume ?? b.dataset.delete)];
      if(b.hasAttribute('data-delete')){
        if(await askConfirm('ลบแบบร่างในเครื่อง?', 'สินค้าในร้านจะไม่เปลี่ยนแปลง','ลบแบบร่าง')){
          try { removeDraft(item.key); } catch { toast('ลบแบบร่างไม่ได้',true); }
        }
        return showDrafts();
      }
      const i = item.id == null ? -1 : catalog.findIndex(p => p.id === item.id);
      if(item.base !== base(i)){
        if(!await askConfirm('สินค้าเดิมมีการเปลี่ยนแปลง','เปิดแบบร่างเป็นสินค้าใหม่เพื่อป้องกันการเขียนทับ กรุณาตรวจรหัสและยอดขายอีกครั้ง','เปิดเป็นสินค้าใหม่')) return;
        item.value.id = ''; item.value.sold = 0; delete item.value.soldAt;
        return openEditor(-1,{...item,step:0});
      }
      openEditor(i,item);
    };
    dialog.showModal();
  }
  function begin(local){
    step = 0; picture = 0; lastSummary = ''; gallery = [];
    key = local?.key || crypto.randomUUID();
    if(local) draft = clone(local.value);
    else {
      const ship = draftIndex < 0 ? null : shipOf(draft.id);
      draft._delivery = ship?.method || (draft._ship.fee === '' ? '' : +draft._ship.fee === 0 ? 'free' : 'fee');
      draft._noFlower = !draft.flowerType && !!ship?.noFlower;
      draft._noAddons = !draft.addons?.length && !!ship?.noAddons;
    }
    $('cardReviews').open = false;
  }
  async function leave(){
    if(!draft || blocked()) return;
    if(dirty() && !await askConfirm('ออกโดยไม่บันทึก?', 'การแก้ไขล่าสุดจะหายไป หากต้องการเก็บไว้ให้กลับไปกดบันทึกแบบร่าง','ออกโดยไม่บันทึก')) return;
    closeEditor();
  }
  function afterSave(shippingSaved,cleaned){
    if(!shippingSaved){
      draftIndex = catalog.indexOf(cleaned);
      try {
        const entry = {key,step:3,id:cleaned.id,base:base(draftIndex),value:draft,at:new Date().toLocaleString('th-TH')};
        localStorage.setItem(storageKey(), JSON.stringify([entry,...readStorage().filter(d => d.key !== key)]));
        toast('บันทึกสินค้าแล้ว แต่ค่าส่งไม่สำเร็จ เก็บไว้ในแบบร่างเพื่อให้ลองอีกครั้ง',true);
      } catch { toast('บันทึกสินค้าแล้ว แต่ยังไม่ได้บันทึกค่าส่งหรือแบบร่าง',true); }
      return;
    }
    try { removeDraft(key); } catch { toast('บันทึกสินค้าแล้ว แต่ลบแบบร่างในเครื่องไม่ได้',true); }
  }
  function singlePrice(){
    const size = sizeFieldHtml();
    return `<div class="group">
      <div class="main-row main-row-top">
        <label class="field"><span>ราคา (บาท)</span><input type="number" min="0" step="1" data-bind="price" data-type="number" value="${num(draft.price) || ''}"></label>
        ${size.field}
      </div>
      ${size.notes}
      <label class="check"><input type="checkbox" data-bind="ready" data-type="bool" ${draft.ready?'checked':''}>ทำไว้แล้ว พร้อมส่งทันที</label>
    </div>`;
  }
  const swatches = {'ชมพู':'#f296bb','แดง':'#d93749','ส้ม/เหลือง':'linear-gradient(135deg,#ff8228,#ffdf63)',
    'ขาว/ครีม':'#fff9ec','ม่วง':'#ab7cda','ฟ้า/น้ำเงิน':'#508fdc','คละสี':'conic-gradient(#ff769a,#fadc63,#8fe0bd,#a999ff,#ff769a)',
    'ขาว':'white','ดำ':'#292828','น้ำตาล':'#a57553','เขียว':'#69b680','เหลือง':'#ffdb4c','ส้ม':'#ff8228','ฟ้า':'#7bb8f6','น้ำเงิน':'#2252bb'};
  function group(k,title,values){
    const current = draft[k] || [];
    const all = [...new Set([...values,...current])];
    const buttons = all.map(v => {
      const color = k === 'tones' && Object.hasOwn(swatches,v) ? `<i style="background:${swatches[v]}"></i>` : '';
      return `<label class="chip-opt"><input type="checkbox" data-multi="${k}" data-val="${esc(v)}" ${current.includes(v)?'checked':''}><span>${color}${esc(v)}${values.includes(v)?'':' (ค่าเดิม)'}</span></label>`;
    }).join('');
    return `<div class="wf-section" id="wf-${k}"><h4>${title} <small>เลือกได้หลายข้อ</small></h4><div class="chip-multi">${buttons || 'ยังไม่มีรายการ กรุณาเพิ่มในตัวเลือกร้าน'}</div></div>`;
  }
  function mainFields(){
    if(draft._noFlower) document.querySelector('[data-no-flower]').selected = true;
    $('productTags').innerHTML = group('occasions','โอกาสพิเศษ',OCCASION_TAGS) + group('tones','โทนสี',TONE_TAGS) +
      '<p class="field-hint">ทุกแบบใช้ค่าชุดนี้ เว้นแต่จะเลือกไว้เฉพาะแบบในขั้นตอนที่ 3</p>';
    $('addonChoice').innerHTML = '<label class="check"><input type="checkbox" id="wfNone" data-bind="_noAddons" data-type="bool">ไม่มีของเสริม</label>';
    $('wfNone').checked = !!draft._noAddons;
    $('shipChoice').innerHTML = Object.entries(deliveries).map(([value,name]) =>
      `<button type="button" class="btn btn-ghost btn-sm" data-delivery="${value}">${name}</button>`).join('');
  }
  function mediaHint(){
    return mainImageOf(draft)
      ? '<p class="group-note">ใช้รูปของแบบแรกเป็นหน้าปกอยู่ หากต้องการเปลี่ยนปก ให้เพิ่มรูปที่นี่</p>'
      : '<p class="group-note">เพิ่มรูปหน้าปกที่นี่ หรือใส่รูปแยกตามแบบในขั้นตอนที่ 3</p>';
  }
  function settings(){
    const extra = !!(draft.addons?.length || draft.colors?.some(c=>c.addons?.length));
    $('wfNone').disabled = extra;
    if(extra) draft._noAddons = $('wfNone').checked = false;
    $('panelAddons').hidden = !!draft._noAddons;
    $('sumAddons').textContent = extra ? 'มีของเสริม' : draft._noAddons ? 'ไม่มี' : 'ยังไม่ได้เลือก';
    $('shipChoice').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(draft._delivery===b.dataset.delivery)));
    const fee = $('panelShip').querySelector('[data-bind="_ship.fee"]');
    fee.closest('label').hidden = draft._delivery !== 'fee';
    $('sumShip').textContent = draft._delivery==='fee' ? (draft._ship.fee ? baht(+draft._ship.fee)+' บาท' : 'ระบุค่าส่ง') : deliveries[draft._delivery] || 'ยังไม่ได้เลือก';
  }

  // Each check is also a link back to the relevant field.
  function canShow(i){
    const item = clone(catalog[i]);
    const ship = shipOf(item.id);
    item._ship = ship || {};
    item._delivery = ship?.method || (ship?.fee == null ? '' : +ship.fee===0 ? 'free' : 'fee');
    item._noAddons = ship?.noAddons;
    item._noFlower = ship?.noFlower;
    if(!shipReadOk || checksFor(item,i).some(r=>!r.ok)){
      toast('กรุณาเปิดแก้ไข “'+item.name+'” และตรวจสอบข้อมูลให้ครบก่อนเลิกซ่อน',true);
      return false;
    }
    return true;
  }
  function checks(){ return checksFor(draft,draftIndex); }
  function checksFor(draft,draftIndex){
    const rows = [];
    const add = (page,ok,message,selector,ci) => rows.push({page,ok:!!ok,message,selector,ci});
    const id = text(draft.id), mode = priceMode(draft);
    const duplicate = catalog.some((p,i)=>i!==draftIndex && text(p.id).toLowerCase()===id.toLowerCase());
    add(0,id && !/[\s/\\#?]/.test(id) && !duplicate && !['__proto__','constructor','prototype'].includes(id),
      duplicate?'รหัสสินค้าซ้ำ กรุณาเปลี่ยนรหัส':'กรอกรหัสสินค้าให้ถูกต้อง','[data-bind="id"]');
    add(0,text(draft.name),'กรอกชื่อสินค้า','[data-bind="name"]');
    add(0,text(draft.cat),'เลือกหมวดหมู่','[data-bind="cat"]');
    add(0,text(draft.flowerType)||draft._noFlower,'เลือกชนิดดอกไม้ หรือระบุว่าไม่มีดอกไม้','[data-bind="flowerType"]');
    add(0,text(draft.desc),'กรอกรายละเอียดสินค้า','[data-bind="desc"]');
    add(0,Number.isSafeInteger(+(draft.sold ?? 0)) && +(draft.sold ?? 0)>=0,'ตรวจสอบยอดขาย','[data-bind="sold"]');
    add(1,mainImageOf(draft),'เพิ่มรูปหน้าปก หรือใส่รูปของแบบแรก','.pd-drop');
    const sizes = baseSizeTagsFor(draft.cat);
    if(mode === 'single'){
      add(2,money(draft.price),'ใส่ราคามากกว่า 0 บาท','[data-bind="price"]');
      if(sizes.length) add(2,sizeTagsOf(draft).length && sizeTagsOf(draft).every(t=>sizes.includes(t)),'เลือกขนาดตามหมวดหมู่','#sizeSummary');
    } else if(mode === 'options'){
      const combos = comboList(draft.options);
      add(2,draft.variants?.length,'เลือกอย่างน้อยหนึ่งแบบเพื่อเปิดขาย','.wf-paused summary');
      for(const v of draft.variants || []){
        const ci = combos.findIndex(c=>comboKey(c)===comboKey(v.match));
        const label = v.match.join(' · ');
        add(2,ci>=0 && money(v.price),'ตรวจสอบราคา '+label,`[data-combo-price="${ci}"]`);
        if(sizes.length) add(2,sizes.includes(v.tag),'เลือกขนาด '+label,`[data-combo-tag="${ci}"]`,ci);
      }
    } else {
      draft.sizes.forEach((s,i)=>{
        add(2,text(s.name),'ตั้งชื่อไซซ์ที่ '+(i+1),`[data-bind="sizes.${i}.name"]`);
        add(2,money(s.price),'ตรวจสอบราคาไซซ์ที่ '+(i+1),`[data-bind="sizes.${i}.price"]`);
        if(sizes.length) add(2,sizes.includes(s.tag),'เลือกขนาดไซซ์ที่ '+(i+1),`[data-bind="sizes.${i}.tag"]`);
      });
    }
    (draft.colors || []).forEach((c,i)=>add(2,text(c.name),'ตรวจสอบชื่อสีที่ '+(i+1),`[data-bind="colors.${i}.name"]`));
    for(const [k,label,values] of [['occasions','โอกาสพิเศษ',OCCASION_TAGS],['tones','โทนสี',TONE_TAGS]]){
      if(values.length) add(3,draft[k]?.some(x=>values.includes(x)),'เลือก'+label,'#wf-'+k);
    }
    const byColor = (draft.colors || []).flatMap(c=>c.addons||[]);
    add(3,draft._noAddons || draft.addons?.length || byColor.length,'เพิ่มของเสริม หรือเลือกไม่มีของเสริม','#extraSection');
    for(const a of [...(draft.addons||[]),...byColor]){
      const isColor = byColor.includes(a);
      add(isColor?2:3,text(a.name) && Number.isFinite(+(a.price??0)) && +(a.price??0)>=0,
        'ตรวจสอบชื่อและราคาของเสริม',isColor?'#panelPrice':'#panelAddons');
    }
    add(3,Object.hasOwn(deliveries,draft._delivery) && (draft._delivery!=='fee' || money(draft._ship.fee)),
      'เลือกวิธีจัดส่งและระบุค่าส่งให้ครบ',draft._delivery==='fee'?'[data-bind="_ship.fee"]':'#shipSection');
    const other = validateProduct(draft,draftIndex);
    if(other && rows.every(r=>r.ok)) add(2,false,other,'#panelPrice');
    return rows;
  }
  function review(rows){
    const info = [
      [draft.id,draft.name,draft.cat,draft.flowerType|| (draft._noFlower?'ไม่มีดอกไม้':''),draft.desc,'ขายแล้ว '+num(draft.sold)+' ชิ้น',draft.hidden?'ซ่อนจากหน้าร้าน':'แสดงบนหน้าร้าน'],
      [pdAll().length ? 'รูปสินค้า '+pdAll().length+' รูป' : mainImageOf(draft)?'ใช้รูปจากตัวเลือกเป็นปก':'ยังไม่มีรูป', $('sumReviews').textContent],
      priceMode(draft)==='single' ? [priceInfo(draft).text+' บาท',sizeTagText(draft),draft.ready?'พร้อมส่ง':'สั่งทำ'] :
        (priceMode(draft)==='sizes'?draft.sizes:draft.variants||[]).map(v=>[v.name||v.match?.join(' · '),baht(num(v.price))+' บาท',v.tag,v.ready?'พร้อมส่ง':'สั่งทำ',...(v.occasions||[]),...(v.tones||[])].filter(Boolean).join(' · ')),
      [(draft.occasions||[]).join(' · '),(draft.tones||[]).join(' · '),$('sumAddons').textContent,
        ...(draft.addons||[]).map(a=>a.name+' '+baht(num(a.price))+' บาท'),'จัดส่ง · '+$('sumShip').textContent,draft._ship.note]
    ];
    const html = info.map((lines,i)=>{
      const problems = rows.filter(r=>r.page===i && !r.ok);
      return `<section class="wf-section"><div class="wf-line"><b>${problems.length?'': '✓ '}${titles[i]}</b>
        <button type="button" class="btn btn-ghost btn-sm" data-step="${i}">แก้ไข</button></div>
        ${lines.filter(Boolean).map(l=>`<p>${esc(l)}</p>`).join('')}
        ${problems.map(r=>`<button class="wf-alert" data-fix="${rows.indexOf(r)}">${esc(r.message)} →</button>`).join('')}</section>`;
    }).join('');
    if(lastSummary!==html){ $('productCheck').innerHTML = html; lastSummary = html; }
  }
  function photos(){
    const sources = [...new Set([mainImageOf(draft), ...pdAll(), ...[draft.variants,draft.sizes,draft.colors].flatMap(arr=>(arr||[]).flatMap(imgsOf))].filter(Boolean))];
    if(sources.length!==gallery.length || sources.some((s,i)=>s!==gallery[i])){ gallery=sources;picture=0; }
    if(gallery[picture] && $('pvImg').getAttribute('src')!==gallery[picture]){
      $('pvImg').src=gallery[picture]; $('pvImg').classList.remove('is-missing');
    }
    if(!pdAll().length){
      const hint = $('panelMedia').querySelector('.group-note');
      if(hint) hint.outerHTML=mediaHint();
      if(mainImageOf(draft)) $('sumMedia').textContent='ใช้รูปจากแบบสินค้า';
    }
    const html = gallery.length>1 ? gallery.map((s,i)=>`<button type="button" data-picture="${i}" aria-pressed="${picture===i}" aria-label="ดูรูปที่ ${i+1}">${thumbHtml(s,'wf-thumb')}</button>`).join('') : '';
    if($('previewImages').innerHTML!==html) $('previewImages').innerHTML=html;
  }
  function refresh(){
    if(!draft) return;
    settings(); photos();
    const rows = lastChecks = checks(), problems = rows.filter(r=>!r.ok);
    const percent = Math.round((rows.length-problems.length)*100/rows.length);
    const meter = `<div class="wf-line"><b>ความครบถ้วนของข้อมูล</b><strong>${percent}%</strong></div>
      <progress max="100" value="${percent}"></progress>
      ${problems.length?`<button class="wf-alert" data-step="4">เหลืออีก ${problems.length} รายการ · ตรวจสอบ →</button>`:'<span class="wf-ok">✓ กรอกข้อมูลครบแล้ว</span>'}`;
    if($('completeMeter').innerHTML!==meter) $('completeMeter').innerHTML=meter;
    const nav = titles.map((t,i)=>{
      const done = i<4 && !problems.some(r=>r.page===i) && i!==step;
      return `<button type="button" data-step="${i}" ${step===i?'aria-current="step"':''} class="${done?'wf-done':''}"><b>${done?'✓':i+1}</b><span>${t}</span></button>`;
    }).join('');
    if($('editSteps').innerHTML!==nav) $('editSteps').innerHTML=nav;
    $('edDirty').hidden = !dirty();
    $('saveBtn').disabled = saving || problems.length>0;
    $('saveBtn').textContent = saving?'กำลังบันทึก…':draft.hidden?'บันทึกและซ่อนสินค้า':draftIndex<0?'บันทึกและเปิดขาย':'บันทึกการแก้ไข';
    if(step===4) review(rows);
  }
  function show(n){
    step=n;
    panels.forEach((id,i)=>$(id).hidden = i!==step);
    $('cardReviews').hidden=step!==1;
    $('stepBack').hidden=step===0;
    $('stepNext').hidden=step===4;
    $('saveBtn').hidden=step!==4;
    $('editorProblem').hidden=true;
    refresh();
    window.scrollTo(0,0);
  }
  function fix(row){
    if(!row) return;
    show(row.page);
    if(row.ci>=0){
      vOpen.add(comboKey(comboList(draft.options)[row.ci]));
      renderPricePanel();
    }
    const field = document.querySelector('#editorPage '+row.selector) || $(panels[row.page]);
    const fold = field.closest('details');
    if(fold) fold.open=true;
    if(field.tabIndex<0) field.tabIndex=-1;
    field.focus({preventScroll:true});
    field.scrollIntoView({block:'center'});
    field.classList.add('wf-invalid');
    setTimeout(()=>field.classList.remove('wf-invalid'),2600);
    toast(row.message,true);
  }
  async function publish(){
    if(blocked() || step!==4 || !draft) return;
    const problem = checks().find(r=>!r.ok);
    if(problem) return fix(problem);
    if(!shipReadOk) return toast('ยังอ่านข้อมูลค่าส่งไม่ได้ กรุณาเก็บแบบร่างแล้วโหลดหน้าใหม่',true);
    saving=true;
    $('editorPage').inert=true;
    try { refresh(); await saveDraft(); }
    finally { saving=false; $('editorPage').inert=false; if(draft) refresh(); }
  }
  function bind(){
    $('keepDraft').onclick=keep;
    $('localDrafts').onclick=showDrafts;
    $('stepBack').onclick=()=>show(step-1);
    $('stepNext').onclick=()=>{
      const problem=checks().find(r=>r.page===step && !r.ok);
      // A variant image can supply the cover on the following screen.
      if(problem && step!==1) return fix(problem);
      show(step+1);
    };
    $('editorPage').addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b || !draft) return;
      const d=b.dataset;
      if(d.step!=null) show(+d.step);
      if(d.fix!=null) fix(lastChecks[+d.fix]);
      if(d.picture!=null){ picture=+d.picture; photos(); }
      if(d.delivery){
        if(draft._delivery==='fee') draft._previousFee=draft._ship.fee;
        draft._delivery=d.delivery;
        draft._ship.fee=d.delivery==='free'?'0':d.delivery==='pickup'?'':draft._previousFee||'';
        renderShipPanel(); refresh();
        if(d.delivery==='fee') $('panelShip').querySelector('input').focus();
      }
    });
    window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue='';}});
  }
  return {canShow, begin, mainFields, mediaHint, singlePrice, show, refresh, leave, publish, bind, markSaved, savedItems, afterSave};
})();

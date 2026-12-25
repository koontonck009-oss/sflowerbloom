// Five-step editor. The catalog, media library, reviews and shipping API stay in admin.js.
const productFlow = (() => {
  const titles = ['ข้อมูลทั่วไป','รูปภาพสินค้า','ราคาและแบบ','คุณสมบัติ','ตรวจสอบ'];
  const panels = ['cardMain','cardMedia','cardPrice','edMore','cardCheck'];
  const deliveries = {'':'ไม่ระบุ', fee:'กำหนดค่าส่ง', free:'ส่งฟรี', pickup:'นัดรับเท่านั้น'};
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
    return `<div class="wf-section" id="wf-${k}"><h4>${title} <small id="wf-hint-${k}"></small></h4><div class="chip-multi" id="wf-chips-${k}">${buttons || 'ยังไม่มีรายการ กรุณาเพิ่มในตัวเลือกร้าน'}</div></div>`;
  }
  function mainFields(){
    if(draft._noFlower) document.querySelector('[data-no-flower]').selected = true;
    $('productTags').innerHTML = group('occasions','โอกาสพิเศษ',OCCASION_TAGS) + group('tones','โทนสี',TONE_TAGS);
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
    for(const key of ['occasions','tones']){
      const {rows, inherit, stale} = tagCoverage(draft,key);
      const complete = rows.length > 0 && !inherit.length && !stale.length;
      $('wf-chips-'+key).hidden = !!rows.length && !inherit.length;
      $('wf-hint-'+key).textContent = complete ? 'ครบทั้ง '+rows.length+' แบบจากขั้นที่ 3' :
        !rows.length ? 'เลือกได้หลายข้อ' : [
          stale.length ? 'แก้ค่าเดิมในขั้นที่ 3 ของ '+stale.map(variantName).join(', ') : '',
          inherit.length ? 'ค่ากลางใช้เฉพาะ '+inherit.map(variantName).join(', ') : ''
        ].filter(Boolean).join(' · ');
    }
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
      if(!values.length) continue;
      const {inherit,stale,missing} = tagCoverage(draft,k);
      for(const v of stale){
        const ci = comboList(draft.options).findIndex(c=>comboKey(c)===comboKey(v.match));
        add(2,false,'เลือก'+label+'ใหม่สำหรับ '+variantName(v),`[data-cmulti="${k}"][data-ci="${ci}"]`,ci);
      }
      add(3,!missing,'เลือก'+label+(inherit.length?' สำหรับ '+inherit.map(variantName).join(', '):''),'#wf-'+k);
    }
    const byColor = (draft.colors || []).flatMap(c=>c.addons||[]);
    add(3,draft._noAddons || draft.addons?.length || byColor.length,'เพิ่มของเสริม หรือเลือกไม่มีของเสริม','#extraSection');
    for(const a of [...(draft.addons||[]),...byColor]){
      const isColor = byColor.includes(a);
      add(isColor?2:3,text(a.name) && Number.isFinite(+(a.price??0)) && +(a.price??0)>=0,
        'ตรวจสอบชื่อและราคาของเสริม',isColor?'#panelPrice':'#panelAddons');
    }
    if(draft._delivery==='fee'){
      add(3,money(draft._ship.fee),'กรอกค่าส่งมากกว่า 0 บาท หรือเลือก “ไม่ระบุ”','[data-bind="_ship.fee"]');
    }
    const other = validateProduct(draft,draftIndex);
    if(other && rows.every(r=>r.ok)) add(2,false,other,'#panelPrice');
    return rows;
  }
  function review(rows){
    const info = [
      [draft.id,draft.name,draft.cat,draft.flowerType|| (draft._noFlower?'ไม่มีดอกไม้':''),draft.desc,'ขายแล้ว '+num(draft.sold)+' ชิ้น',draft.hidden?'ซ่อนจากหน้าร้าน':'แสดงบนหน้าร้าน'],
      [productPhotos().size ? 'รูปสินค้ารวมทุกแบบ '+productPhotos().size+' รูป' : 'ยังไม่มีรูป', $('sumReviews').textContent],
      priceMode(draft)==='single' ? [priceInfo(draft).text+' บาท',sizeTagText(draft),draft.ready?'พร้อมส่ง':'สั่งทำ'] :
        (priceMode(draft)==='sizes'?draft.sizes:draft.variants||[]).map(v=>[variantName(v),baht(num(v.price))+' บาท',v.tag,v.ready?'พร้อมส่ง':'สั่งทำ',imgsOf(v).length ? imgsOf(v).length+' รูป':'ใช้รูปสินค้า',...(v.occasions?.length?v.occasions:draft.occasions||[]),...(v.tones?.length?v.tones:draft.tones||[])].filter(Boolean).join(' · ')),
      [...['occasions','tones'].map(key=>{
        const {rows,inherit}=tagCoverage(draft,key);
        return rows.length && !inherit.length ? '' : (draft[key]||[]).join(' · ');
      }),$('sumAddons').textContent,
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
    const percent = Math.min(problems.length ? 99 : 100, Math.round((rows.length-problems.length)*100/rows.length));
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
    if(step===1) renderMediaPanel();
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
      if(d.delivery!=null && Object.hasOwn(deliveries,d.delivery)){
        if(draft._delivery==='fee') draft._previousFee=draft._ship.fee;
        draft._delivery=d.delivery;
        draft._ship.fee=d.delivery==='free'?'0':d.delivery==='fee'?(draft._previousFee||''):'';
        renderShipPanel(); refresh();
        if(d.delivery==='fee') $('panelShip').querySelector('input').focus();
      }
    });
    window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue='';}});
  }
  return {canShow, begin, mainFields, mediaHint, singlePrice, show, refresh, leave, publish, bind, markSaved, savedItems, afterSave};
})();

/* =========================================================
   S.Flower Bloom - admin.js
   หลังบ้านจัดการสินค้า: ล็อกอิน, เพิ่ม/แก้ไข/ลบสินค้า, จัดการสี ไซซ์
   ตัวเลือกหลายชั้น และของเสริม แล้วบันทึกขึ้น Supabase

   ข้อมูลทั้งหมดเก็บเป็น "ข้อความ JSON ก้อนเดียว" ในเอกสาร catalog/products
   เหตุผล: หน้าร้านอ่านแค่ครั้งเดียวต่อการเปิดเว็บ 1 ครั้ง (ไม่ใช่ 96 ครั้ง)
   โควต้าฟรีของ Supabase จึงเหลือเฟือ
   ========================================================= */

const CATALOG_SIZE_LIMIT = 1048576; // กันข้อมูลสินค้าก้อนเดียวใหญ่เกินไป (ไม่เกิน ~1 MB)

let catalog = [];        // รายการสินค้าทั้งหมด
let reviewHidden = new Set(); // รูปรีวิวที่ "ลบออกจากเว็บ" (ซ่อน) เก็บในช่อง reviewsJson คีย์ __hidden
let reviewTags = {};      // ป้ายสินค้าของรูปรีวิว { 'review12.jpg': ['s13'] } เก็บในเอกสารเดียวกับสินค้า (ช่อง reviewsJson)
const DEFAULT_FREE_PICKUP_MIN = 399;
let freePickupMin = DEFAULT_FREE_PICKUP_MIN; // ยอดสั่งซื้อขั้นต่ำที่นัดรับฟรี (เก็บในเอกสารเดียวกัน ช่อง freePickupMin) ใช้บนภาพแคตตาล็อกและหน้าร้าน
let ordersClosed = true; // สวิตช์ "ปิดระบบสั่งทำ/ตะกร้า" (เก็บในเอกสารเดียวกัน ช่อง orderClosed) — ยังแสดงราคา แต่ลูกค้าสั่งผ่านเว็บไม่ได้
let pricesHidden = false; // สวิตช์ "ซ่อนราคาบนหน้าร้าน" (เก็บในเอกสาร catalog/products ช่อง hidePrices)
let draft = null;        // สินค้าที่กำลังแก้ไขอยู่
let draftIndex = -1;     // -1 = สินค้าใหม่
let filterCat = 'ทั้งหมด';   // หมวดหมู่ ('ทั้งหมด' หรือชื่อหมวด)
let filterStatus = '', summaryMode = 'all', catalogSort = 'default';
let multiSelect = false;
let filterFlower = '';   // '' = ทุกชนิด · '__none__' = ช่อดอกไม้ที่ยังไม่ระบุชนิด · '__off__' = ชนิดนอกรายการหน้าร้าน · อื่นๆ = ชื่อชนิด
let searchTerm = '';
// มุมมองสินค้า: 'grid' (การ์ดเหมือนหน้าร้าน — ค่าเริ่มต้น) หรือ 'list' (ตาราง) จำค่าที่เลือกไว้ในเบราว์เซอร์
let viewMode = 'grid';
try{ if(localStorage.getItem('sfb_admin_view') === 'list') viewMode = 'list'; }catch(_){}
let confirmResolve = null;
let listScrollY = 0;
const selected = new Set();   // ดัชนีสินค้าที่ติ๊กเลือกในตาราง
const expanded = new Set();   // รหัสสินค้าที่กางดู "แบบทั้งหมด" อยู่ในหน้ารายการ

const $ = id => document.getElementById(id);

/* ───────────────── ตัวช่วยเล็กๆ ───────────────── */

function esc(s){
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}

function clone(o){ return JSON.parse(JSON.stringify(o)); }

function num(v){
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function baht(n){ return Number(n).toLocaleString('th-TH'); }

// p.size ใช้เป็นตัวกรอง "ขนาด" ในหน้าร้าน ตอนนี้รองรับได้ทั้ง string เดี่ยว (สินค้าเก่า) หรือ array
// ของหลายค่า (สินค้าที่ติดได้มากกว่า 1 ป้าย เช่น "กลาง, ใส่เงิน") — สองฟังก์ชันนี้แปลงไปมาให้สม่ำเสมอ
function sizeTagsOf(p){
  if(!p || !p.size) return [];
  return Array.isArray(p.size) ? p.size : [p.size];
}
function sizeTagText(p){ return sizeTagsOf(p).join(', '); }
// ชนิดดอกไม้ที่หน้าร้านกรองได้ — อ่านจาก window.FLOWER_TYPES ใน supabase-config.js (แหล่งเดียวกับหน้าร้าน เพิ่มชนิดใหม่แก้ที่นั่นที่เดียว)
// ใช้ได้กับทุกหมวด — หน้าร้านจะโชว์ตัวกรองชนิดดอกไม้ให้หมวดที่มีสินค้าตั้งค่านี้ไว้ (ช่อดอกไม้โชว์เสมอ)
const FLOWER_TYPE_TAGS = Array.isArray(window.FLOWER_TYPES) ? window.FLOWER_TYPES.slice() : [];
// โอกาสพิเศษ / โทนสี (สินค้าติดได้หลายค่า) และลำดับเมนูหน้าร้านจอคอม — ค่าเริ่มต้นจาก supabase-config.js · แก้ได้ที่ ตัวเลือกร้าน
const OCCASION_TAGS = Array.isArray(window.OCCASIONS) ? window.OCCASIONS.slice() : [];
const TONE_TAGS = Array.isArray(window.TONES) ? window.TONES.slice() : [];
const MENU_LABELS = { home:'หน้าแรก', occasion:'โอกาสพิเศษ', tone:'โทนสี', all:'สินค้า', flower:'ชนิดดอกไม้', price:'ราคา', reviews:'รีวิวจากลูกค้า', how:'วิธีการสั่งซื้อ', contact:'ติดต่อเรา' };
const MENU_KEYS = Object.keys(MENU_LABELS);
function normMenuOrder(a){
  const seen = new Set(), out = [];
  (Array.isArray(a) ? a : []).forEach(k => { if(MENU_KEYS.includes(k) && !seen.has(k)){ seen.add(k); out.push(k); } });
  MENU_KEYS.forEach(k => { if(!seen.has(k)) out.push(k); });
  return out;
}
const MENU_ORDER = normMenuOrder(window.MENU_ORDER);
// สถานะชนิดดอกไม้ของสินค้า: 'ok' | 'none' (ช่อดอกไม้ที่ยังไม่ระบุ) | 'off' (ค่านอกรายการหน้าร้าน) | 'skip' (หมวดอื่นที่ไม่มีค่า)
function flowerStateOf(p){
  const t = String(p.flowerType ?? '').trim();
  if(!t) return p.cat === 'ช่อดอกไม้' && !shipOf(p.id)?.noFlower ? 'none' : 'skip';
  return FLOWER_TYPE_TAGS.includes(t) ? 'ok' : 'off';
}
function flowerMatchesFilter(p, f){
  if(!f) return true;
  if(f === '__none__') return flowerStateOf(p) === 'none';
  if(f === '__off__') return flowerStateOf(p) === 'off';
  return String(p.flowerType ?? '').trim() === f;
}
// ตัวเลือก "ขนาด/ป้ายกำกับ" ของแต่ละหมวด — ค่าด้านล่างเป็นค่าเริ่มต้น ใช้เมื่อยังไม่เคยแก้ในเมนู
// "เมนูซ้าย › หมวดหมู่ / ชนิด / ขนาด" (ถ้าแก้ในเมนูแล้ว ระบบใช้ค่าที่บันทึกใน Supabase แทน
// และหน้าร้านอ่านชุดเดียวกัน ไม่ต้องแก้โค้ดสองฝั่งอีก) ตัวแปรนี้ถูกเปลี่ยนค่าในที่เดิมโดย applyShopOptions
const CATEGORY_SIZE_TAGS = {
  'ช่อดอกไม้': ['เล็ก', 'กลาง', 'ใหญ่', 'ใส่เงิน'],
  'กรอบรูป': ['A5', 'A4'],
  'กระถาง': ['3 นิ้ว', '5 นิ้ว', '9 นิ้ว'],
  'อื่นๆ': ['กลิตเตอร์', 'กล่องดอกไม้', 'ดอกไม้เจ้าสาว', 'ตุ๊กตา', 'มงกุฎ'],
};
// หมวดหมู่ที่หน้าร้านแสดง (เรียงตามลำดับแท็บ ไม่รวม "ทั้งหมด") · หมวดหลักที่โค้ดบางจุดอ้างชื่อตรงๆ ห้ามแก้ชื่อ/ลบ
const CORE_CAT = 'ช่อดอกไม้';
const SHOP_CATS = ['ช่อดอกไม้', 'กรอบรูป', 'กระถาง', 'อื่นๆ'];
const DEFAULT_SHOP_OPTIONS = { cats: SHOP_CATS.slice(), flowers: FLOWER_TYPE_TAGS.slice(), sizes: clone(CATEGORY_SIZE_TAGS), occasions: OCCASION_TAGS.slice(), tones: TONE_TAGS.slice(), menu: MENU_ORDER.slice() };
function cleanNameList(a, fallback){
  if(!Array.isArray(a)) return fallback.slice();
  return [...new Set(a.map(x => String(x ?? '').trim()).filter(x => x && x !== 'ทั้งหมด'))];
}
// ใส่ตัวเลือกร้านที่โหลดจาก Supabase (null = ใช้ค่าเริ่มต้น) โดยเปลี่ยนค่าใน array/object เดิม โค้ดส่วนอื่นอ่านต่อได้เลย
function applyShopOptions(o){
  const d = DEFAULT_SHOP_OPTIONS;
  const src = (o && typeof o === 'object') ? o : {};
  let cats = cleanNameList(src.cats, d.cats);
  if(!cats.length) cats = d.cats.slice();
  const flowers = cleanNameList(src.flowers, d.flowers);
  const sizes = (src.sizes && typeof src.sizes === 'object') ? src.sizes : d.sizes;
  SHOP_CATS.splice(0, SHOP_CATS.length, ...cats);
  FLOWER_TYPE_TAGS.splice(0, FLOWER_TYPE_TAGS.length, ...flowers);
  OCCASION_TAGS.splice(0, OCCASION_TAGS.length, ...cleanNameList(src.occasions, d.occasions));
  TONE_TAGS.splice(0, TONE_TAGS.length, ...cleanNameList(src.tones, d.tones));
  MENU_ORDER.splice(0, MENU_ORDER.length, ...normMenuOrder(Array.isArray(src.menu) ? src.menu : d.menu));
  Object.keys(CATEGORY_SIZE_TAGS).forEach(k => delete CATEGORY_SIZE_TAGS[k]);
  cats.forEach(c => { const s = cleanNameList(sizes[c], []); if(s.length) CATEGORY_SIZE_TAGS[c] = s; });
}
// หมวดที่ให้เลือกในหลังบ้าน: ตามลำดับที่ตั้งไว้ + หมวดเก่าที่มีสินค้าใช้อยู่แต่ไม่อยู่ในรายการ
function catChoices(){
  return [...new Set([...SHOP_CATS, ...catalog.map(p => p.cat).filter(Boolean)])];
}
// ตัวเลือกของหมวดนั้น (หมวดที่หน้าร้านไม่มีตัวกรองขนาด = array ว่าง)
function baseSizeTagsFor(cat){ return CATEGORY_SIZE_TAGS[String(cat ?? '').trim()] || []; }
// ค่านี้หน้าร้านกรองได้จริงในหมวดนี้หรือไม่
function isSizeTagValid(cat, tag){ return baseSizeTagsFor(cat).includes(String(tag ?? '').trim()); }
// ป้ายที่ใช้แสดงใน dropdown — ค่านอกรายการของหมวดจะมีหมายเหตุกำกับให้เห็นชัด
function sizeTagLabel(cat, tag){ return isSizeTagValid(cat, tag) ? tag : `${tag} (ไม่อยู่ในตัวกรองหน้าร้าน)`; }
// ค่าขนาดทุกตัวที่สินค้านี้ตั้งไว้ (ระดับสินค้า + ไซซ์ + คู่ผสม) ที่ไม่อยู่ในตัวเลือกของหมวดปัจจุบัน
function offListSizeTags(p){
  const all = [
    ...sizeTagsOf(p),
    ...(p.sizes || []).map(s => s && s.tag),
    ...(p.variants || []).map(v => v && v.tag),
  ].flatMap(v => String(v ?? '').split(',')).map(v => v.trim()).filter(Boolean);
  return [...new Set(all)].filter(t => !isSizeTagValid(p.cat, t));
}
// ตัวเลือกใน dropdown = ค่ามาตรฐาน + ค่าเดิมของสินค้านี้ที่ไม่อยู่ในรายการมาตรฐาน (กันค่าเก่าหายเงียบๆ)
// สินค้าที่มีไซซ์/คู่ผสม: ขนาดระดับสินค้าสรุปจาก tag ของแต่ละแถวให้เอง (คืน null = สินค้าราคาเดียว ให้ใช้ค่าที่ตั้งไว้ตรงๆ)
// ถ้าทุกแถวตั้ง tag แล้ว ใช้เฉพาะ tag ของแถว ถ้ามีแถว "อัตโนมัติ" ปนอยู่ ยังคงค่าเดิมของสินค้าไว้เป็นตัวสำรองให้แถวนั้น
function derivedSizeTags(p){
  const m = priceMode(p);
  const clean = v => String(v ?? '').trim();
  const rows = m === 'sizes' ? (p.sizes || []).filter(s => clean(s.name))
             : m === 'options' ? (p.variants || []) : null;
  if(!rows) return null;
  const tags = rows.map(r => clean(r.tag)).filter(Boolean);
  const all = (rows.length && tags.length === rows.length) ? tags : [...sizeTagsOf(p), ...tags];
  const uniq = [...new Set(all.flatMap(v => clean(v).split(',')).map(clean).filter(Boolean))];
  const base = baseSizeTagsFor(p.cat);
  return [...base.filter(t => uniq.includes(t)), ...uniq.filter(t => !base.includes(t))];
}
// ตัวเลือกใน dropdown = ตัวเลือกของหมวดนั้น + ค่าเดิมของสินค้าที่ไม่อยู่ในรายการ (กันค่าเก่าหายเงียบๆ — ค่าพวกนี้จะมีหมายเหตุกำกับ)
function sizeChoicesFor(current, cat){
  const base = baseSizeTagsFor(cat);
  const cur = (Array.isArray(current) ? current : [current]).map(v => String(v ?? '').trim()).filter(Boolean);
  return [...base, ...cur.filter(v => !base.includes(v))];
}

function toast(msg, isError){
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('is-error', !!isError);
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, isError ? 5000 : 2600);
}

function setSaveState(text, cls){
  const el = $('saveState');
  el.textContent = text;
  el.className = 'save-state' + (cls ? ' ' + cls : '');
}

let confirmNeedWord = '';
function askConfirm(title, text, yesLabel, needWord){
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  $('confirmYes').textContent = yesLabel || 'ยืนยัน';
  confirmNeedWord = needWord || '';
  const inp = $('confirmType'), hint = $('confirmTypeHint');
  inp.value = '';
  inp.hidden = !confirmNeedWord;
  hint.hidden = !confirmNeedWord;
  hint.textContent = confirmNeedWord ? `เพื่อกันกดพลาด พิมพ์คำว่า “${confirmNeedWord}” ในช่องนี้ก่อน ปุ่มถึงจะกดได้` : '';
  $('confirmYes').disabled = !!confirmNeedWord;
  $('confirmScrim').hidden = false;
  if(confirmNeedWord) setTimeout(() => inp.focus(), 50);
  return new Promise(resolve => { confirmResolve = resolve; });
}

function closeConfirm(answer){
  $('confirmScrim').hidden = true;
  confirmNeedWord = '';
  $('confirmType').hidden = true; $('confirmTypeHint').hidden = true; $('confirmYes').disabled = false;
  if(confirmResolve){ confirmResolve(answer); confirmResolve = null; }
}

/* รูปตัวอย่าง: ถ้าไฟล์ไม่มีจริง จะกลายเป็นกรอบเส้นประแทนไอคอนรูปแตก */
function thumbHtml(src, baseClass){
  const c = baseClass || 'img-preview';
  return `<img class="${c}${src ? '' : ' is-missing'}" ${src ? `src="${esc(src)}"` : ''} alt="" loading="lazy"
    onerror="this.removeAttribute('src'); this.classList.add('is-missing');">`;
}

/* ───────────────── ค่าในเส้นทาง เช่น colors.0.name ───────────────── */

function getPath(obj, path){
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}

function setPath(obj, path, value){
  const keys = path.split('.');
  let cur = obj;
  for(let i = 0; i < keys.length - 1; i++){
    // คีย์ถัดไปเป็นตัวเลข แปลว่าชั้นนี้ต้องเป็น array ไม่ใช่ object
    if(cur[keys[i]] == null) cur[keys[i]] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    cur = cur[keys[i]];
  }
  cur[keys[keys.length - 1]] = value;
}

/* ───────────────── เริ่มระบบ ───────────────── */

async function boot(){
  if(!sbOn()){
    $('bootScreen').innerHTML = '<div class="empty"><p class="empty-title">ยังไม่ได้ตั้งค่า Supabase</p><p>เปิดไฟล์ supabase-config.js แล้วกรอก SUPABASE_URL และ SUPABASE_KEY</p></div>';
    return;
  }
  return bootSupabase();
}

async function doLogin(){
  const user = $('loginUser').value.trim().toLowerCase();
  const pass = $('loginPass').value;
  const errEl = $('loginError');
  errEl.hidden = true;

  if(!user || !pass){
    errEl.textContent = 'กรอกชื่อผู้ใช้และรหัสผ่านให้ครบก่อน';
    errEl.hidden = false;
    return;
  }

  const btn = $('loginBtn');
  btn.disabled = true;
  btn.textContent = 'กำลังเข้าสู่ระบบ…';
  try{
    // หน้าร้านนี้มีบัญชีผู้ดูแลเพียงบัญชีเดียว จึงไม่เปิดให้ป้อนอีเมลอื่น
    const ses = await sbTokenReq('password', { email: sbAdminEmail(), password: pass });
    if(!ses){
      if(/invalid/i.test(SB.lastErr)) throw { code: 'auth/invalid-credential' };
      throw new Error(SB.lastErr || 'ไม่ทราบสาเหตุ');
    }
    if(sbJwtEmail(ses.access_token) !== sbAdminEmail()){ sbSessionSet(null); throw new Error('บัญชีนี้ไม่มีสิทธิ์เข้าระบบจัดการสินค้า'); }
    SB.pass = pass;
    $('loginPass').value = '';
    $('loginScreen').hidden = true; $('app').hidden = false;
    loadCatalog(); loadShipFees();
  } catch(err){
    errEl.textContent = err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password'
      ? 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'
      : 'เข้าสู่ระบบไม่สำเร็จ: ' + (err.code || err.message);
    errEl.hidden = false;
  } finally{
    btn.disabled = false;
    btn.textContent = 'เข้าสู่ระบบ';
  }
}

/* ───────────────── อ่าน/เขียนข้อมูลร้าน (Supabase) ───────────────── */

/* ───────────────── ค่าส่งต่อสินค้า (ข้อมูลภายใน — ลูกค้าไม่เห็น) ─────────────────
   เก็บแยกจาก catalog/products ใน shopPrivate/shipping เป็น { "รหัสสินค้า": { fee, note } }
   Rules ต้องให้ shopPrivate อ่าน-เขียนได้เฉพาะคนล็อกอิน */
let shipFees = {};
let shipReadOk = false; // อ่านเอกสารสำเร็จแล้วเท่านั้นถึงยอมเขียนทับ (กันเขียนข้อมูลว่างทับของเดิมตอนอ่านไม่ได้)


function shipOf(id){ return shipFees[String(id || '')] || null; }

function shipTagHtml(p){
  const s = shipOf(p.id);
  return s && s.fee !== undefined && s.fee !== null && s.fee !== '' ? `<span class="tag tag-ship" title="ค่าส่งที่บันทึกไว้ (ลูกค้าไม่เห็น)">ส่ง ฿${esc(baht(s.fee))}</span>` : '';
}

async function loadShipFees(){
  try{
    const snap = await dataGetDoc('shipping');
    let map = {};
    if(snap.exists()){
      const data = snap.data() || {};
      try{ map = typeof data.json === 'string' ? JSON.parse(data.json) : {}; }catch(_){ map = {}; }
    }
    shipFees = map && typeof map === 'object' ? map : {};
    shipReadOk = true;
  }catch(err){
    shipFees = {};
    shipReadOk = false;
    console.error(err);
    toast('อ่านข้อมูลค่าส่งไม่ได้' + (err.code === 'permission-denied' ? ' — ต้องเพิ่มนโยบาย (RLS) ให้ตาราง shop_private' : ': ' + (err.code || err.message)), true);
  }
  renderList();
}

async function persistShipFees(){
  if(!shipReadOk){
    toast('ยังบันทึกค่าส่งไม่ได้ เพราะอ่านข้อมูลเดิมไม่สำเร็จ (เช็กนโยบาย (RLS) ของ Supabase แล้วรีเฟรชหน้า)', true);
    return false;
  }
  try{
    await dataSetDoc('shipping', {
      json: JSON.stringify(shipFees),
      count: Object.keys(shipFees).length,
      updatedAt: new Date().toISOString()
    });
    return true;
  }catch(err){
    console.error(err);
    toast('บันทึกค่าส่งไม่สำเร็จ: ' + (err.code || err.message), true);
    return false;
  }
}


async function loadCatalog(){
  setSaveState('กำลังโหลดสินค้า…', 'is-saving');
  try{
    const snap = await dataGetDoc('catalog');
    if(snap.exists()){
      const data = snap.data() || {};
      const list = typeof data.json === 'string' ? JSON.parse(data.json) : data.list;
      catalog = Array.isArray(list) ? list : [];
      selected.clear();
      expanded.clear();
      multiSelect = false;
      pricesHidden = data.hidePrices === true;
      ordersClosed = data.orderClosed !== false; // ไม่มีช่องนี้ = ปิดสั่งทำไว้ก่อน (ตรงกับหน้าร้าน)
      freePickupMin = parseFreeMin(data.freePickupMin);
      let opts = null;
      try{ if(typeof data.optionsJson === 'string') opts = JSON.parse(data.optionsJson); }catch(_){ opts = null; }
      applyShopOptions(opts);
      reviewTags = parseReviewTags(data.reviewsJson);
      reviewHidden = parseReviewHidden(data.reviewsJson);
      siteCfgSaved = parseSiteCfg(data.siteJson);
    } else {
      reviewTags = {};
      reviewHidden = new Set();
      siteCfgSaved = null;
      catalog = [];
      pricesHidden = false;
      ordersClosed = false;
      freePickupMin = DEFAULT_FREE_PICKUP_MIN;
      applyShopOptions(null);
    }
    festivalMode = (siteCfgSaved && festivalValid(siteCfgSaved.festival)) ? siteCfgSaved.festival : '';
    applyPricesHiddenUI(true);
    applyFestivalUI(true);
    applyFreeMinUI(true);
    setSaveState(catalog.length ? 'ข้อมูลตรงกับหน้าร้านแล้ว' : 'ยังไม่มีสินค้าในระบบ');
    renderList();
  } catch(err){
    setSaveState('โหลดข้อมูลไม่สำเร็จ', 'is-error');
    toast('โหลดสินค้าไม่สำเร็จ: ' + (err.code || err.message), true);
    console.error(err);
  }
}

async function saveCatalog(successMsg){
  const json = JSON.stringify(catalog);
  const bytes = new Blob([json]).size;
  if(bytes > CATALOG_SIZE_LIMIT * 0.9){
    toast('ข้อมูลสินค้าใหญ่เกินกว่าจะบันทึกในครั้งเดียว ยังบันทึกไม่ได้', true);
    return false;
  }

  setSaveState('กำลังบันทึก…', 'is-saving');
  try{
    // merge:true สำคัญ — ไม่งั้นการบันทึกสินค้าจะเขียนทับและลบช่อง hidePrices ทิ้ง
    await dataSetDoc('catalog', {
      json,
      count: catalog.length,
      updatedAt: new Date().toISOString(),
      updatedBy: currentAdminEmail()
    }, { merge: true });
    setSaveState('บันทึกแล้ว · หน้าร้านอัปเดตทันที');
    if(successMsg) toast(successMsg);
    return true;
  } catch(err){
    setSaveState('บันทึกไม่สำเร็จ', 'is-error');
    toast(err.code === 'permission-denied'
      ? 'บันทึกไม่ได้: นโยบายความปลอดภัย (RLS) ของ Supabase ยังไม่อนุญาต'
      : 'บันทึกไม่สำเร็จ: ' + (err.code || err.message), true);
    console.error(err);
    return false;
  }
}

/* ───────────────── สวิตช์ซ่อนราคาหน้าร้าน ───────────────── */

/* ───── ตั้งค่าร้าน: แถบสถานะบนหน้ารายการ + หน้าต่างตั้งค่า (สวิตช์/ช่องยอดนัดรับฟรีเดิมย้ายเข้าไปอยู่ในหน้าต่างนี้ ทำงานเหมือนเดิมทุกอย่าง) ───── */
function renderSettingsStrip(){
  const el = $('shopAlert');
  if(!el) return;
  let msg = '';
  if(pricesHidden) msg = 'ตอนนี้ซ่อนราคาอยู่ — ลูกค้าเห็น “ทักเพจสอบถามราคา” และสั่งซื้อไม่ได้';
  else if(ordersClosed) msg = 'ตอนนี้ปิดรับออเดอร์อยู่ — ลูกค้ายังเห็นสินค้าและราคา แต่กดสั่งไม่ได้';
  $('shopAlertText').textContent = msg;
  el.hidden = !msg;
  const om = $('ownerMenu'); if(om) om.classList.toggle('has-alert', !!msg);
}
function openSettingsModal(){ $('settingsScrim').hidden = false; }
function closeSettingsModal(){ $('settingsScrim').hidden = true; }

function applyPricesHiddenUI(ready){
  const btn = $('hidePricesBtn');
  $('priceSwitch').classList.toggle('is-on', pricesHidden);
  document.body.classList.toggle('prices-off', pricesHidden);
  btn.setAttribute('aria-checked', String(pricesHidden));
  if(ready) btn.disabled = false;
  $('priceSwitchHint').textContent = pricesHidden
    ? 'เปิดอยู่ — หน้าร้านไม่แสดงราคา และปิดตะกร้า/การสั่งซื้อ ลูกค้าต้องแคปหน้าจอแล้วทักเพจ (ปุ่มภาพแคตตาล็อกถูกซ่อนไว้)'
    : 'ปิดอยู่ — หน้าร้านแสดงราคาตามปกติ';
  applyOrdersClosedUI(ready);
  renderSettingsStrip();
}

/* ───────────────── สวิตช์ปิดระบบสั่งทำ/ตะกร้า (ยังแสดงราคา) ───────────────── */

function applyOrdersClosedUI(ready){
  const btn = $('closeOrdersBtn');
  if(!btn) return;
  $('orderSwitch').classList.toggle('is-on', ordersClosed);
  btn.setAttribute('aria-checked', String(ordersClosed));
  if(ready) btn.disabled = false;
  let hint;
  if(ordersClosed){
    hint = 'เปิดอยู่ — หน้าร้านปิดตะกร้า/ปุ่มสั่งทำ แต่ยังแสดงราคา ลูกค้าแคปหน้าจอแล้วทักเพจเพื่อสอบถามรายละเอียดได้';
    if(pricesHidden) hint += ' (ตอนนี้ซ่อนราคาอยู่ด้วย หน้าร้านจึงยังไม่แสดงราคา จนกว่าจะปิดสวิตช์ซ่อนราคา)';
  } else {
    hint = 'ปิดอยู่ — ลูกค้าใส่ตะกร้าและสั่งทำผ่านหน้าร้านได้ตามปกติ';
    if(pricesHidden) hint += ' (ตอนนี้ซ่อนราคาอยู่ จึงปิดตะกร้า/การสั่งซื้อไปพร้อมกันแล้ว)';
  }
  $('orderSwitchHint').textContent = hint;
  renderSettingsStrip();
}

async function toggleOrdersClosed(){
  const next = !ordersClosed;
  const ok = await askConfirm(
    next ? 'ปิดระบบสั่งทำ/ตะกร้า?' : 'เปิดระบบสั่งทำ/ตะกร้าอีกครั้ง?',
    next
      ? 'ลูกค้าจะยังเห็นราคา แต่ใส่ตะกร้าและสั่งทำผ่านหน้าเว็บไม่ได้ (ต้องแคปหน้าจอแล้วทักเพจ) สินค้าและราคาที่ตั้งไว้ไม่หายไปไหน'
      : 'หน้าร้านจะกลับมาเปิดตะกร้าและปุ่มสั่งทำตามปกติ',
    next ? 'ปิดสั่งทำ' : 'เปิดสั่งทำ'
  );
  if(!ok) return;
  const btn = $('closeOrdersBtn');
  btn.disabled = true;
  setSaveState('กำลังบันทึก…', 'is-saving');
  try{
    await dataSetDoc('catalog', {
      orderClosed: next,
      orderClosedUpdatedAt: new Date().toISOString()
    }, { merge: true });
    ordersClosed = next;
    applyOrdersClosedUI(true);
    setSaveState('บันทึกแล้ว · หน้าร้านอัปเดตทันที');
    toast(next ? 'ปิดระบบสั่งทำ/ตะกร้าแล้ว' : 'เปิดระบบสั่งทำ/ตะกร้าแล้ว');
  } catch(err){
    btn.disabled = false;
    setSaveState('บันทึกไม่สำเร็จ', 'is-error');
    toast(err.code === 'permission-denied'
      ? 'บันทึกไม่ได้: นโยบายความปลอดภัย (RLS) ของ Supabase ยังไม่อนุญาตให้เพิ่มช่อง orderClosed'
      : 'บันทึกไม่สำเร็จ: ' + (err.code || err.message), true);
    console.error(err);
  }
}

/* ───────────────── ธีมหน้าร้านตามเทศกาล (เมนูเลือก: ปิด / อัตโนมัติตามเดือน / ธีมทั้ง 12 เดือน) ─────────────────
   เก็บใน siteJson.festival = '' (ไม่มีค่า = ปิด) | 'auto' | ชื่อธีม · ชื่อธีมต้องตรงกับ FESTIVALS ใน script.js และ html[data-theme] ใน style.css
   ใช้ช่อง siteJson ร่วมกับ "แต่งหน้าร้าน" จึงรวมค่าเดิมเข้าไปด้วยทุกครั้งที่บันทึก */

const FESTIVAL_OPTIONS = [   // เรียง ม.ค. → ธ.ค. (ตำแหน่งในรายการ = เดือน - 1 ใช้กับโหมดอัตโนมัติ)
  ['newyear','ม.ค. · ปีใหม่'], ['valentine','ก.พ. · วาเลนไทน์'], ['womens','มี.ค. · วันสตรี'], ['songkran','เม.ย. · สงกรานต์'],
  ['sunflower','พ.ค. · ทานตะวัน'], ['rainy','มิ.ย. · ฤดูฝน (ไฮเดรนเยีย)'], ['daisy','ก.ค. · เดซี่'], ['mothers','ส.ค. · วันแม่'],
  ['autumn','ก.ย. · กุหลาบฤดูใบไม้ร่วง'], ['halloween','ต.ค. · ฮาโลวีน'], ['loykrathong','พ.ย. · ลอยกระทง'], ['christmas','ธ.ค. · คริสมาส']
];
let festivalMode = '';   // '' = ปิด · 'auto' · ชื่อธีม

function festivalValid(v){ return v === 'auto' || FESTIVAL_OPTIONS.some(o => o[0] === v); }
function festivalLabel(v){
  if(v === 'auto') return 'อัตโนมัติตามเดือน';
  const o = FESTIVAL_OPTIONS.find(x => x[0] === v);
  return o ? o[1] : 'ปิด';
}

function applyFestivalUI(ready){
  const sel = $('festivalSelect');
  if(!sel) return;
  if(!sel.options.length){
    [['', 'ปิด (หน้าตาปกติ)'], ['auto', 'อัตโนมัติตามเดือน']].concat(FESTIVAL_OPTIONS).forEach(o => {
      const op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op);
    });
  }
  sel.value = festivalMode;
  if(ready) sel.disabled = false;
  $('festivalHint').textContent =
    festivalMode === 'auto' ? 'อัตโนมัติ — หน้าร้านใช้ธีมของเดือนปัจจุบันเอง เปลี่ยนทุกต้นเดือน (เดือนนี้: ' + FESTIVAL_OPTIONS[new Date().getMonth()][1] + ')'
    : festivalMode ? 'เปิดอยู่ — หน้าร้านขึ้นธีม ' + festivalLabel(festivalMode) + ' ทุกวัน จนกว่าจะเปลี่ยนหรือปิด'
    : 'ปิดอยู่ — หน้าร้านเป็นหน้าตาปกติ';
}

async function onFestivalChange(){
  const sel = $('festivalSelect');
  const next = sel.value;
  if(next === festivalMode) return;
  const ok = await askConfirm(
    !next ? 'ปิดธีมหน้าร้าน?'
      : next === 'auto' ? 'ใช้ธีมอัตโนมัติตามเดือน?'
      : 'เปลี่ยนเป็นธีม ' + festivalLabel(next) + '?',
    !next ? 'หน้าร้านกลับเป็นหน้าตาปกติ ลูกค้าที่เปิดหน้าค้างไว้จะเห็นการเปลี่ยนเมื่อโหลดหน้าใหม่'
      : next === 'auto' ? 'หน้าร้านจะเปลี่ยนธีมเองตามเดือนปัจจุบัน (เดือนนี้คือ ' + FESTIVAL_OPTIONS[new Date().getMonth()][1] + ') และเปลี่ยนต่อเองทุกต้นเดือน'
      : 'หน้าร้านจะขึ้นธีมนี้ทุกวัน ลูกค้าเห็นตั้งแต่โหลดหน้าใหม่ จนกว่าจะเปลี่ยนหรือปิด',
    !next ? 'ปิดธีม' : 'ใช้ธีมนี้'
  );
  if(!ok){ sel.value = festivalMode; return; }
  sel.disabled = true;
  const cfg = Object.assign({}, siteCfgSaved || {});   // รวมค่า "แต่งหน้าร้าน" เดิมไว้ ไม่ให้หาย
  if(next) cfg.festival = next; else delete cfg.festival;
  setSaveState('กำลังบันทึก…', 'is-saving');
  try{
    await dataSetDoc('catalog', {
      siteJson: JSON.stringify(cfg),
      siteUpdatedAt: new Date().toISOString()
    }, { merge: true });
    siteCfgSaved = cfg;
    festivalMode = next;
    applyFestivalUI(true);
    setSaveState('บันทึกแล้ว · หน้าร้านอัปเดตทันที');
    toast(!next ? 'ปิดธีมหน้าร้านแล้ว' : next === 'auto' ? 'ตั้งธีมอัตโนมัติตามเดือนแล้ว' : 'เปลี่ยนเป็นธีม ' + festivalLabel(next) + ' แล้ว');
  } catch(err){
    sel.value = festivalMode;
    sel.disabled = false;
    setSaveState('บันทึกไม่สำเร็จ', 'is-error');
    toast(err.code === 'permission-denied'
      ? 'บันทึกไม่ได้: นโยบายความปลอดภัย (RLS) ของ Supabase ยังไม่อนุญาตให้เพิ่มช่อง siteJson / siteUpdatedAt'
      : 'บันทึกไม่สำเร็จ: ' + (err.code || err.message), true);
    console.error(err);
  }
}

/* ───────────────── ยอดสั่งซื้อขั้นต่ำที่นัดรับฟรี ───────────────── */

function parseFreeMin(v){
  const n = Math.round(Number(v));
  return (Number.isFinite(n) && n >= 1 && n <= 100000) ? n : DEFAULT_FREE_PICKUP_MIN;
}

function applyFreeMinUI(ready){
  const inp = $('freeMinInput');
  if(!inp) return;
  inp.value = String(freePickupMin);
  if(ready){ inp.disabled = false; $('freeMinSaveBtn').disabled = false; }
  $('freeMinHint').textContent = `ตอนนี้นัดรับฟรีเมื่อสั่งครบ ${freePickupMin.toLocaleString('en-US')} บาทขึ้นไป — ใช้ทั้งในตะกร้าหน้าร้าน การคิดค่าส่ง และภาพแคตตาล็อก`;
  renderSettingsStrip();
}

async function saveFreeMin(){
  const raw = $('freeMinInput').value.trim();
  const n = Math.round(Number(raw));
  if(!raw || !Number.isFinite(n) || n < 1 || n > 100000){
    toast('กรอกยอดเป็นตัวเลข 1 – 100,000 บาท', true);
    return;
  }
  if(n === freePickupMin){ toast('ยอดนี้ตั้งไว้อยู่แล้ว'); return; }
  const ok = await askConfirm(
    'เปลี่ยนยอดนัดรับฟรี?',
    `จาก ${freePickupMin.toLocaleString('en-US')} เป็น ${n.toLocaleString('en-US')} บาท หน้าร้านจะคิดค่าส่งและแสดงข้อความตามยอดใหม่ทันที`,
    'เปลี่ยนยอด'
  );
  if(!ok) return;
  const btn = $('freeMinSaveBtn');
  btn.disabled = true;
  setSaveState('กำลังบันทึก…', 'is-saving');
  try{
    await dataSetDoc('catalog', {
      freePickupMin: n,
      freePickupMinUpdatedAt: new Date().toISOString()
    }, { merge: true });
    freePickupMin = n;
    applyFreeMinUI(true);
    setSaveState('บันทึกแล้ว · หน้าร้านอัปเดตทันที');
    toast('ตั้งยอดนัดรับฟรีเป็น ' + n.toLocaleString('en-US') + ' บาทแล้ว');
  } catch(err){
    setSaveState('บันทึกไม่สำเร็จ', 'is-error');
    toast(err.code === 'permission-denied'
      ? 'บันทึกไม่ได้: นโยบายความปลอดภัย (RLS) ของ Supabase ยังไม่อนุญาตให้เพิ่มช่อง freePickupMin'
      : 'บันทึกไม่สำเร็จ: ' + (err.code || err.message), true);
    console.error(err);
  } finally {
    btn.disabled = false;
  }
}

async function togglePricesHidden(){
  const next = !pricesHidden;
  const ok = await askConfirm(
    next ? 'ซ่อนราคาบนหน้าร้าน?' : 'แสดงราคาบนหน้าร้านอีกครั้ง?',
    next
      ? 'ลูกค้าจะไม่เห็นราคาทุกจุด และสั่งซื้อผ่านหน้าเว็บไม่ได้ (ต้องแคปหน้าจอแล้วทักเพจ) ราคาที่ตั้งไว้ในสินค้าไม่หายไปไหน'
      : 'หน้าร้านจะกลับมาแสดงราคาและเปิดตะกร้า/การสั่งซื้อตามปกติ ตรวจสอบราคาสินค้าให้เรียบร้อยก่อนนะ',
    next ? 'ซ่อนราคา' : 'แสดงราคา'
  );
  if(!ok) return;
  const btn = $('hidePricesBtn');
  btn.disabled = true;
  setSaveState('กำลังบันทึก…', 'is-saving');
  try{
    await dataSetDoc('catalog', {
      hidePrices: next,
      hidePricesUpdatedAt: new Date().toISOString()
    }, { merge: true });
    pricesHidden = next;
    applyPricesHiddenUI(true);
    setSaveState('บันทึกแล้ว · หน้าร้านอัปเดตทันที');
    toast(next ? 'ซ่อนราคาบนหน้าร้านแล้ว' : 'แสดงราคาบนหน้าร้านแล้ว');
  } catch(err){
    btn.disabled = false;
    setSaveState('บันทึกไม่สำเร็จ', 'is-error');
    toast(err.code === 'permission-denied'
      ? 'บันทึกไม่ได้: นโยบายความปลอดภัย (RLS) ของ Supabase ยังไม่อนุญาตให้เพิ่มช่อง hidePrices'
      : 'บันทึกไม่สำเร็จ: ' + (err.code || err.message), true);
    console.error(err);
  }
}

/* ───────────────── รายการสินค้า ───────────────── */

// ราคาทุกแบบเท่ากัน = โชว์ราคาเดียว (ไม่ขึ้นเป็นช่วง 99–99 → "เริ่มต้น 99")
function priceSpan(prices){
  const lo = Math.min(...prices), hi = Math.max(...prices);
  return lo === hi ? baht(lo) : baht(lo) + '–' + baht(hi);
}
function priceInfo(p){
  if(Array.isArray(p.variants) && p.variants.length){
    const prices = p.variants.map(v => num(v.price)).filter(Boolean);
    if(prices.length) return { text: priceSpan(prices), note: 'ตามตัวเลือก' };
  }
  if(Array.isArray(p.sizes) && p.sizes.length){
    const prices = p.sizes.map(s => num(s.price)).filter(Boolean);
    if(prices.length) return { text: priceSpan(prices), note: 'ตามไซซ์' };
  }
  if(num(p.price)) return { text: baht(p.price), note: 'บาท' };
  return { text: '—', note: 'ยังไม่มีราคา' };
}

function mainImageOf(p){
  if(p.image) return p.image;
  if(Array.isArray(p.images) && p.images[0]) return p.images[0];
  const c = (p.colors || [])[0];
  if(c && imgsOf(c).length) return imgsOf(c)[0];
  const s = (p.sizes || [])[0];
  if(s && imgsOf(s).length) return imgsOf(s)[0];
  const v = (p.variants || [])[0];
  if(v && imgsOf(v).length) return imgsOf(v)[0];
  return '';
}

function allCats(includeHidden = false){
  const used = new Set(catalog.filter(p => includeHidden || !p.hidden).map(p => p.cat).filter(Boolean));
  return ['ทั้งหมด', ...SHOP_CATS.filter(c => used.has(c)), ...[...used].filter(c => !SHOP_CATS.includes(c)).sort()];
}

/* ───────────── สินค้าที่มีหลายแบบ (แสดงในหน้ารายการ) ─────────────
   รวมทุกรูปแบบ: คู่ผสมหลายชั้น (variants), ไซซ์ (sizes), สี (colors)
   คืน null ถ้ามีไม่ถึง 2 แบบ = ไม่ต้องขึ้นป้าย */
function variantInfoOf(p){
  const txt = v => String(v ?? '').trim();
  const list = a => Array.isArray(a) ? a : [];

  const vs = list(p.variants);
  if(vs.length >= 2){
    const total = list(p.options).reduce((n,o) => n * list(o.values).length, 1);
    return {
      unit: 'แบบ',
      rows: vs.map(v => ({
        name: list(v.match).map(txt).filter(Boolean).join(' · ') || '(ยังไม่ตั้งชื่อ)',
        price: num(v.price), image: v.image || list(v.images)[0] || '', ready: !!v.ready })),
      summary: list(p.options).filter(o => txt(o.name))
        .map(o => `${txt(o.name)} ${list(o.values).length}`).join(' · '),
      note: total > vs.length ? `เปิดขาย ${vs.length} จาก ${total} คู่ผสม` : ''
    };
  }

  const ss = list(p.sizes).filter(s => txt(s.name));
  const cs = list(p.colors).filter(c => txt(c.name));
  if(ss.length && cs.length && ss.length*cs.length > 1){
    return {
      unit:'แบบ',
      rows:cs.flatMap(c => ss.map(s => ({
        name:`${txt(c.name)} · ${txt(s.name)}`,price:num(s.price),
        image:imgsOf(c)[0] || imgsOf(s)[0] || '', ready:readyForChoice(p,c,s)
      }))),
      summary:`${cs.length} สี · ${ss.length} ไซซ์`, note:''
    };
  }
  if(ss.length >= 2){
    return {
      unit: 'ไซซ์',
      rows: ss.map(s => ({ name: txt(s.name), price: num(s.price), image: imgsOf(s)[0] || '', ready: readyForChoice(p,null,s) })),
      summary: ss.map(s => txt(s.name)).join(' · '),
      note: ''
    };
  }

  if(cs.length >= 2){
    return {
      unit: 'สี',
      rows: cs.map(c => ({ name: txt(c.name), price: num(p.price),
        image: c.image || list(c.images)[0] || '', ready: readyForChoice(p,c) })),
      summary: cs.map(c => txt(c.name)).join(' · '),
      note: ''
    };
  }
  return null;
}

function isMulti(p){ return !!variantInfoOf(p); }

// สถานะโทนสี / โอกาสพิเศษของสินค้า (key = 'tones' | 'occasions')
// 'ok' = ใส่แล้ว (ระดับสินค้า หรือทุกแบบที่ขายอยู่ใส่ครบ) · 'partial' = ใส่แค่บางแบบ ส่วนที่เหลือหน้าร้านจะไม่นับ · 'none' = ยังไม่ใส่เลย
function variantName(v){ return v.match?.join(' · ') || v.name || 'แบบสินค้า'; }
// Match the storefront's per-field fallback. Paused variants are stored separately.
function tagCoverage(p,key){
  const allowed = key==='tones' ? TONE_TAGS : OCCASION_TAGS;
  const valid = o => Array.isArray(o[key]) && o[key].some(x=>allowed.length ? allowed.includes(x) : String(x||'').trim());
  const rows = priceMode(p)==='options' && Array.isArray(p.variants) ? p.variants : [];
  const inherit = rows.filter(v=>!Array.isArray(v[key]) || !v[key].length);
  const stale = rows.filter(v=>Array.isArray(v[key]) && v[key].length && !valid(v));
  const missing = !valid(p) && (!rows.length || inherit.length>0);
  return {rows,inherit,stale,missing};
}
function attrStateOf(p, key){
  const {rows,inherit,stale,missing} = tagCoverage(p,key);
  if(!missing && !stale.length) return 'ok';
  return rows.length > stale.length + (missing ? inherit.length : 0) ? 'partial' : 'none';
}
function attrWarnTags(p){
  const out = [];
  [['tones', 'โทนสี'], ['occasions', 'โอกาส']].forEach(([k, label]) => {
    const st = attrStateOf(p, k);
    if(st === 'none') out.push(`<span class="tag tag-attr">ยังไม่ใส่${label}</span>`);
    else if(st === 'partial') out.push(`<span class="tag tag-attr">${label}ไม่ครบทุกแบบ</span>`);
  });
  return out;
}
const attrMissing = (p, key) => attrStateOf(p, key) !== 'ok';
function expandKey(p, i){ return String(p.id || '') || '#' + i; }

function variantPanelHtml(p, i){
  const info = variantInfoOf(p);
  if(!info) return '';
  return `
    <div class="variant-panel" id="vp-${i}">
      <div class="vp-grid">
        ${info.rows.map(r => `
          <div class="vp-item">
            ${thumbHtml(r.image || mainImageOf(p), 'vp-thumb')}
            <div class="vp-text">
              <p class="vp-name">${esc(r.name)}</p>
              <p class="vp-price">${r.price ? baht(r.price) + ' บาท' : '<span class="vp-nop">ยังไม่มีราคา</span>'}${r.ready ? '<span class="tag tag-ready">พร้อมส่ง</span>' : '<span class="tag tag-order">สั่งทำ</span>'}</p>
            </div>
          </div>`).join('')}
      </div>
      <div class="vp-foot">
        <span>${info.note ? esc(info.note) : ''}</span>
        <button class="btn btn-ghost btn-sm" data-act="edit" data-i="${i}">แก้ไขสินค้านี้</button>
      </div>
    </div>`;
}

/* ───────────── มุมมองการ์ด (หน้าตาเหมือนหน้าร้าน) ───────────── */

// ตรงกับ currentReadyState ของหน้าร้านก่อนเลือกของเสริม
// แบบเดิมใช้ค่าจากสี แล้วไซซ์ แล้วสินค้า เฉพาะเมื่อไม่ได้กำหนดค่าไว้
function readyForChoice(p, color, size){
  if(color && color.ready !== undefined) return !!color.ready;
  if(size && size.ready !== undefined) return !!size.ready;
  return !!p.ready;
}

function readyStateOf(p){
  // แบบใหม่ใช้สถานะของคู่ที่เปิดขายเท่านั้น แม้สินค้าเคยตั้งพร้อมส่งทั้งชิ้นไว้
  if(p.options?.length || p.variants?.length){
    const rows = p.variants || [];
    if(!rows.some(v => v?.ready)) return '';
    return rows.every(v => v?.ready) ? 'all' : 'some';
  }
  const colors = p.colors?.length ? p.colors : [null];
  const sizes = p.sizes?.length ? p.sizes : [null];
  let ready = false, madeToOrder = false;
  for(const color of colors){
    for(const size of sizes){
      if(readyForChoice(p, color, size)) ready = true;
      else madeToOrder = true;
      if(ready && madeToOrder) return 'some';
    }
  }
  return ready ? 'all' : '';
}

function setProductReady(p, enabled){
  // ไม่เปลี่ยนของเสริม หรือคู่ที่ปิดขายไว้ใน pausedVariants
  const options = p.options?.length || p.variants?.length;
  const rows = options ? p.variants || [] : [...(p.colors || []), ...(p.sizes || [])];
  if(enabled && !options) p.ready = true;
  else delete p.ready;
  for(const row of rows){
    if(!row) continue;
    if(enabled) row.ready = true;
    else delete row.ready;
  }
}

function cardHtml(p, i, filtering){
  const pi = priceInfo(p);
  const vinfo = variantInfoOf(p);
  const isOpen = !multiSelect && !!vinfo && expanded.has(expandKey(p, i));
  const rs = readyStateOf(p);
  const state = p.hidden ? 'hidden' : rs === 'all' ? 'ready' : rs === 'some' ? 'partial' : 'order';
  const fs = flowerStateOf(p);
  const warns = [];
  const photo = mainImageOf(p);
  if(!photo) warns.push('<span class="tag tag-warn">ยังไม่มีรูป</span>');
  if(missingPrice(p)) warns.push('<span class="tag tag-warn">ราคาไม่ครบ</span>');
  if(fs === 'off') warns.push(`<span class="tag tag-warn">ตรวจชนิดดอกไม้ ${esc(String(p.flowerType).trim())}</span>`);
  if(fs === 'none') warns.push('<span class="tag tag-warn">ยังไม่ระบุชนิดดอกไม้</span>');
  warns.push(...attrWarnTags(p));
  const price = pi.text === '—' ? '—' : (pi.text.includes('–') ? '<small>เริ่มต้น</small> ' : '') +
    esc(pi.text.split('–')[0]) + ' <small>บาท</small>';
  const label = esc([p.id, p.name].filter(Boolean).join(' '));
  const toggleText = (rs === 'all' ? 'ยกเลิกพร้อมส่ง' : 'ตั้งเป็นพร้อมส่ง') + (vinfo ? 'ทุกแบบ' : '');
  return `
    <div class="pcard${selected.has(i) ? ' is-selected' : ''}${p.hidden ? ' is-hidden' : ''}${isOpen ? ' is-open' : ''}" data-i="${i}">
      <div class="pc-photo">
        ${thumbHtml(photo, 'pc-img')}
        <span class="pc-status pc-status-${state}">${esc(statusLabel(p))}</span>
        <span class="pc-sel sel-cell"><input type="checkbox" class="sel" data-i="${i}" aria-label="เลือก ${label}"${selected.has(i) ? ' checked' : ''}></span>
        ${multiSelect || filtering ? '' : `<span class="drag-handle pc-drag" draggable="true" data-i="${i}" title="ลากเพื่อเรียงลำดับใหม่">⠿</span>`}
      </div>
      <div class="pc-body">
        <p class="pc-meta"><strong>${esc(p.id || '—')}</strong>${p.cat ? `<span>·&nbsp; ${esc(p.cat)}</span>` : ''}${shipTagHtml(p)}</p>
        <p class="pc-name">${esc(p.name || '(ยังไม่ตั้งชื่อ)')}</p>
        <p class="pc-price">${price}</p>
        ${vinfo ? (multiSelect ? `<span class="pc-single">${vinfo.rows.length} ${vinfo.unit}</span>` :
          `<button class="pc-expand" type="button" data-act="toggle-variants" data-i="${i}" aria-expanded="${isOpen}" aria-controls="vp-${i}">
            ดูรายละเอียด ${vinfo.rows.length} ${vinfo.unit}
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
          </button>`) : '<span class="pc-single">แบบเดียว</span>'}
        ${warns.length ? `<p class="pc-warns">${warns.join('')}</p>` : ''}
        ${multiSelect ? '' : `<div class="pc-actions">
          <button class="pc-edit" type="button" data-act="edit" data-i="${i}" aria-label="แก้ไขสินค้า ${label}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4M13 21h8"/></svg>
            แก้ไขสินค้า
          </button>
          <button class="pc-preview" type="button" data-act="preview" data-i="${i}" title="ดูตัวอย่างหน้าร้าน" aria-label="ดูตัวอย่างหน้าร้าน ${label}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 12Q12-4 23 12Q12 28 1 12Z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
          <details class="menu pc-menu">
            <summary class="icon-btn" title="เมนูอื่น ๆ" aria-label="เมนูอื่น ๆ ${label}">⋯</summary>
            <div class="menu-pop">
              <button type="button" data-act="ready-toggle" data-i="${i}">${toggleText}</button>
              <button type="button" data-act="copy" data-i="${i}">ทำสำเนา</button>
              <button type="button" data-act="hide-toggle" data-i="${i}">${p.hidden ? 'แสดงบนหน้าร้าน' : 'ซ่อนจากหน้าร้าน'}</button>
              <button type="button" data-act="up" data-i="${i}" ${filtering || stepVisible(i, -1) < 0 ? 'disabled' : ''}>เลื่อนขึ้น</button>
              <button type="button" data-act="down" data-i="${i}" ${filtering || stepVisible(i, 1) < 0 ? 'disabled' : ''}>เลื่อนลง</button>
              <button type="button" class="is-danger" data-act="del" data-i="${i}">ลบสินค้า</button>
            </div>
          </details>
        </div>`}
      </div>
      ${isOpen ? variantPanelHtml(p, i) : ''}
    </div>`;
}

function applyViewMode(){
  const grid = viewMode === 'grid';
  $('productList').classList.toggle('is-grid', grid);
  $('listCard').classList.toggle('is-grid', grid);
  document.querySelectorAll('.vs-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === viewMode)));
}

function statusLabel(p){
  if(p.hidden) return 'ซ่อนอยู่';
  const rs = readyStateOf(p);
  return rs === 'all' ? 'พร้อมส่ง' : rs === 'some' ? 'พร้อมส่งบางแบบ' : 'สั่งทำ';
}

function missingPrice(p){
  const rows = p.options?.length || p.variants?.length ? p.variants : p.sizes;
  return rows?.length ? rows.some(row => num(row.price) <= 0) : !!p.options?.length || num(p.price) <= 0;
}

function needsFix(p){
  if(p.hidden) return false;
  return missingPrice(p) || !mainImageOf(p) || ['none','off'].includes(flowerStateOf(p))
    || attrMissing(p, 'tones') || attrMissing(p, 'occasions');
}

// นับเป็นสินค้า ไม่ใช่จำนวนแบบ กลุ่มข้อมูลไม่ครบอาจซ้ำกับกลุ่มพร้อมส่งหรือสั่งทำ
function matchesSummary(p, mode){
  switch(mode){
    case 'ready': return !p.hidden && !!readyStateOf(p);
    case 'order': return !p.hidden && !readyStateOf(p);
    case 'hidden': return !!p.hidden;
    case 'fix': return needsFix(p);
    default: return true;
  }
}

const detailFilters = [
  ['', 'ตัวกรองเพิ่มเติม', () => true],
  ['partial', 'พร้อมส่งบางแบบ', p => readyStateOf(p) === 'some'],
  ['multi', 'มีหลายแบบ', isMulti],
  ['notone', 'ยังไม่ใส่โทนสี', p => attrMissing(p, 'tones')],
  ['noocc', 'ยังไม่ใส่โอกาส', p => attrMissing(p, 'occasions')],
  ['missingPrice', 'ราคาไม่ครบ', missingPrice],
  ['missingImage', 'ยังไม่มีรูป', p => !mainImageOf(p)]
];

function minCatalogPrice(p){
  const rows = p.variants?.length ? p.variants : p.sizes;
  return rows?.length ? Math.min(...rows.map(r => num(r.price)).filter(n => n > 0))
    : num(p.price) > 0 ? num(p.price) : Infinity;
}

function visibleProducts(){
  const terms = searchTerm.trim().toLowerCase().split(/\s+/);
  const detail = (detailFilters.find(([value]) => value === filterStatus) || detailFilters[0])[2];
  const rows = catalog.map((p,i) => ({p,i})).filter(({p}) => {
    if(!matchesSummary(p,summaryMode) || !detail(p)) return false;
    if(filterCat !== 'ทั้งหมด' && p.cat !== filterCat) return false;
    if(!flowerMatchesFilter(p,filterFlower)) return false;
    const text = [p.id,p.name,p.flowerType].join(' ').toLowerCase();
    return terms.every(t => text.includes(t));
  });
  // เรียงเฉพาะผลลัพธ์ ทุกปุ่มยังอ้างอิงดัชนีเดิมใน catalog
  if(catalogSort === 'name') rows.sort((a,b) => String(a.p.name || '').localeCompare(String(b.p.name || ''),'th',{numeric:true}));
  if(catalogSort === 'asc' || catalogSort === 'desc'){
    rows.sort((a,b) => {
      const x = minCatalogPrice(a.p), y = minCatalogPrice(b.p);
      if(!Number.isFinite(x) || !Number.isFinite(y)) return Number.isFinite(y) - Number.isFinite(x);
      return catalogSort === 'asc' ? x-y : y-x;
    });
  }
  return rows;
}

function renderBulk(rows){
  const visible = new Set(rows.map(r => r.i));
  for(const i of selected) if(!multiSelect || !visible.has(i)) selected.delete(i);
  const n = selected.size, picks = [...selected].map(i => catalog[i]);
  $('listCard').classList.toggle('is-selecting', multiSelect);
  $('selectMode').textContent = multiSelect ? 'ออกจากโหมดเลือก' : 'เลือกหลายรายการ';
  $('selectMode').setAttribute('aria-pressed',String(multiSelect));
  $('selectMode').disabled = !rows.length && !multiSelect;
  $('gridSelAllWrap').hidden = !multiSelect || !rows.length;
  $('selAll2').checked = n > 0 && n === visible.size;
  $('selAll2').indeterminate = n > 0 && n < visible.size;
  $('bulkBar').hidden = !n;
  $('bulkCount').textContent = `เลือกแล้ว ${n} รายการ`;
  $('bulkReady').hidden = picks.every(p => readyStateOf(p) === 'all');
  $('bulkUnready').hidden = !picks.some(p => readyStateOf(p));
  $('bulkHide').hidden = !picks.some(p => !p.hidden);
  $('bulkUnhide').hidden = !picks.some(p => p.hidden);
  updateCatalogBtn(rows);
}

function renderList(){
  applyViewMode();
  const cats = allCats(true);
  if(!cats.includes(filterCat)) filterCat = 'ทั้งหมด';
  $('catalogSummary').hidden = !catalog.length;
  $('catalogSummary').querySelectorAll('[data-summary]').forEach(btn => {
    const key = btn.dataset.summary;
    btn.setAttribute('aria-pressed',String(key === summaryMode));
    btn.querySelector('b').textContent = catalog.filter(p => matchesSummary(p,key)).length;
  });
  const pool = catalog.filter(p => matchesSummary(p,summaryMode));
  $('catChips').innerHTML = cats.map(c =>
    `<button class="chip${c === filterCat ? ' is-active' : ''}" aria-pressed="${c === filterCat}" data-cat="${esc(c)}">${esc(c)}</button>`
  ).join('');
  $('statusFilter').innerHTML = detailFilters.map(([v,label,test]) =>
    `<option value="${v}"${v === filterStatus ? ' selected' : ''}>${label}${v ? ` (${pool.filter(test).length})` : ''}</option>`
  ).join('');
  $('statusFilter').classList.toggle('is-active',!!filterStatus);
  $('sortProducts').value = catalogSort;
  $('sortProducts').classList.toggle('is-active',catalogSort !== 'default');

  $('bulkCat').innerHTML = '<option value="">เปลี่ยนหมวดหมู่เป็น…</option>' +
    catChoices().map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');

  // ตัวกรองชนิดดอกไม้ — นับจากสินค้าทั้งหมด (ไม่ขึ้นกับแท็บหมวด) ตัวเลือกที่ไม่มีสินค้าเลยจะไม่แสดง
  const fCount = f => catalog.filter(p => flowerMatchesFilter(p, f)).length;
  const noneCount = fCount('__none__'), offCount = fCount('__off__');
  if(filterFlower === '__none__' && !noneCount) filterFlower = '';
  if(filterFlower === '__off__' && !offCount) filterFlower = '';
  if(filterFlower && !['__none__', '__off__'].includes(filterFlower) && !fCount(filterFlower)) filterFlower = '';
  const flowerOpts = [['', 'ชนิดดอกไม้: ทั้งหมด']];
  FLOWER_TYPE_TAGS.map(t => [t, fCount(t)]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]) // มากไปน้อย (จำนวนเท่ากันคงลำดับเดิม)
    .forEach(([t, n]) => flowerOpts.push([t, `${t} (${n})`]));
  if(noneCount) flowerOpts.push(['__none__', `⚠ ยังไม่ระบุชนิด (${noneCount})`]);
  if(offCount) flowerOpts.push(['__off__', `⚠ ชนิดนอกรายการ (${offCount})`]);
  if($('flowerFilter')) $('flowerFilter').innerHTML = flowerOpts.map(([v, l]) => `<option value="${esc(v)}"${v === filterFlower ? ' selected' : ''}>${esc(l)}</option>`).join('');
  if($('flowerFilter')) $('flowerFilter').classList.toggle('is-active', !!filterFlower);

  const rows = visibleProducts();
  const filtering = filterCat !== 'ทั้งหมด' || summaryMode !== 'all' || !!filterStatus ||
    !!searchTerm.trim() || !!filterFlower || catalogSort !== 'default';
  $('clearFilters').hidden = !filtering;
  $('emptyState').hidden = catalog.length > 0;
  $('listCard').hidden = !catalog.length;
  $('listMeta').textContent = `พบ ${rows.length} รายการ`;
  const partial = catalog.filter(p => !p.hidden && readyStateOf(p) === 'some').length;
  $('pageSub').textContent = partial
    ? `ยอดพร้อมส่งรวมสินค้าที่พร้อมส่งบางแบบ ${partial} รายการ`
    : 'เลือกสถานะด้านล่างเพื่อกรองสินค้า';
  if(!rows.length){
    $('productList').innerHTML = catalog.length
      ? '<div class="empty"><p class="empty-title">ไม่พบสินค้าที่ตรงกับตัวกรอง</p><p>ลองเปลี่ยนคำค้นหรือกด “ล้างตัวกรอง”</p></div>' : '';
    renderBulk(rows);
    return;
  }
  if(viewMode === 'grid'){
    $('productList').innerHTML = rows.map(({ p, i }) => cardHtml(p, i, filtering)).join('');
    renderBulk(rows);
    return;
  }

  $('productList').innerHTML = rows.map(({ p, i }) => {
    const pi = priceInfo(p);
    const warns = [];
    if(missingPrice(p)) warns.push('<span class="tag tag-warn">ราคาไม่ครบ</span>');
    if(!mainImageOf(p)) warns.push('<span class="tag tag-warn">ยังไม่มีรูป</span>');
    warns.push(...attrWarnTags(p));
    const fs = flowerStateOf(p);
    const flowerHtml = fs === 'ok' ? `<span class="row-flower">${esc(String(p.flowerType).trim())}</span>`
      : fs === 'off' ? `<span class="tag tag-warn">⚠ ${esc(String(p.flowerType).trim())} (หน้าร้านกรองไม่ได้)</span>`
      : fs === 'none' ? '<span class="tag tag-warn">ยังไม่ระบุชนิดดอกไม้</span>' : '';
    const vinfo = variantInfoOf(p);
    const isOpen = !multiSelect && !!vinfo && expanded.has(expandKey(p, i));
    const rs = readyStateOf(p);
    const state = p.hidden ? 'hidden' : rs === 'all' ? 'ready' : rs === 'some' ? 'partial' : 'order';
    return `
      <div class="tr${selected.has(i) ? ' is-selected' : ''}${isOpen ? ' is-open' : ''}${p.hidden ? ' is-hidden' : ''}" data-i="${i}">
        <span class="sel-cell"><input type="checkbox" class="sel" aria-label="เลือก ${esc(p.id || p.name)}" data-i="${i}"${selected.has(i) ? ' checked' : ''}></span>
        <span class="drag-handle${filtering || multiSelect ? ' is-disabled' : ''}" draggable="${filtering || multiSelect ? 'false' : 'true'}" data-i="${i}" title="ลากเพื่อเรียงลำดับใหม่">⠿</span>
        ${thumbHtml(mainImageOf(p), 'row-thumb')}
        <div class="td-name">
          <p class="row-name">${esc(p.name || '(ยังไม่ตั้งชื่อ)')}${vinfo && !multiSelect ? `<button class="multi-badge" data-act="toggle-variants" data-i="${i}" aria-expanded="${isOpen}" aria-controls="vp-${i}" title="กดเพื่อดูแบบทั้งหมด">ดู ${vinfo.rows.length} ${vinfo.unit}<span class="caret" aria-hidden="true">▾</span></button>` : ''}</p>
          <p class="row-sub"><span>${esc(p.id || '—')}</span>${sizeTagText(p) ? `<span>${esc(sizeTagText(p))}</span>` : ''}${flowerHtml}${shipTagHtml(p)}${warns.join('')}</p>
          ${vinfo && vinfo.summary ? `<p class="row-variants">${esc(vinfo.summary)}</p>` : ''}
        </div>
        <span class="td-status"><button class="list-status pc-status-${state}" data-act="ready-toggle" data-i="${i}" ${multiSelect || p.hidden ? 'disabled' : ''} title="เปลี่ยนสถานะพร้อมส่ง">${esc(statusLabel(p))}</button></span>
        <span class="td-price">${pi.text}<small>${pi.note}</small></span>
        <span class="td-cat">${esc(p.cat || '—')}</span>
        <div class="td-menu td-actions">
        <button class="btn btn-ghost btn-sm td-edit" data-act="edit" data-i="${i}">แก้ไข</button>
        <details class="menu">
          <summary class="icon-btn" title="เมนูอื่นๆ">⋯</summary>
          <div class="menu-pop">
            <button data-act="preview" data-i="${i}">ดูตัวอย่างหน้าร้าน</button>
            <button data-act="ready-toggle" data-i="${i}">${rs === 'all' ? 'ยกเลิกพร้อมส่ง' : 'ตั้งเป็นพร้อมส่ง'}${vinfo ? 'ทุกแบบ' : ''}</button>
            <button data-act="copy" data-i="${i}">ทำสำเนา</button>
            <button data-act="hide-toggle" data-i="${i}">${p.hidden ? 'เลิกซ่อน (กลับมาขาย)' : 'ซ่อนจากหน้าร้าน'}</button>
            <button data-act="up" data-i="${i}" ${filtering || stepVisible(i, -1) < 0 ? 'disabled' : ''}>เลื่อนขึ้น</button>
            <button data-act="down" data-i="${i}" ${filtering || stepVisible(i, 1) < 0 ? 'disabled' : ''}>เลื่อนลง</button>
            <button class="is-danger" data-act="del" data-i="${i}">ลบสินค้า</button>
          </div>
        </details>
        </div>
        ${isOpen ? variantPanelHtml(p, i) : ''}
      </div>`;
  }).join('');
  renderBulk(rows);
}

function openProductPreview(p){
  const price = priceInfo(p);
  const choices = variantInfoOf(p);
  const notices = [];
  if(p.hidden) notices.push('สินค้านี้ซ่อนอยู่ ลูกค้ายังไม่เห็น');
  if(pricesHidden) notices.push('ร้านซ่อนราคาและปิดรับออเดอร์');
  else if(ordersClosed) notices.push('ร้านปิดรับออเดอร์ชั่วคราว');
  const showPrice = n => pricesHidden ? 'ทักเพจสอบถามราคา' : n ? `${baht(n)} บาท` : 'ยังไม่มีราคา';
  $('previewContent').innerHTML = `
    ${notices.length ? `<p class="preview-notice">${notices.join(' · ')}</p>` : ''}
    ${thumbHtml(mainImageOf(p),'preview-cover')}
    <h4>${esc(p.name || p.id)}</h4>
    <strong>${pricesHidden ? 'ทักเพจสอบถามราคา' : price.text === '—' ? 'ยังไม่มีราคา' : esc(price.text)+' บาท'}</strong>
    <p class="preview-description">${esc(p.desc)}</p>
    ${choices ? choices.rows.map(r => `<div class="vp-item">
      ${thumbHtml(r.image || mainImageOf(p),'vp-thumb')}
      <div class="vp-text"><p class="vp-name">${esc(r.name)}</p>
        <p class="vp-price">${showPrice(r.price)} · ${r.ready ? 'พร้อมส่ง' : 'สั่งทำ'}</p></div>
    </div>`).join('') : `<p>${esc(statusLabel(p))}</p>`}`;
  $('productPreview').showModal();
  $('productPreview').scrollTop = 0;
}

// หากบันทึกไม่สำเร็จ คืนรายการก่อนแก้ไขและคงการเลือกไว้ให้ลองใหม่
async function applyCatalogChange(indices, label, change, remove = false){
  if(!indices.length){ toast('ไม่มีรายการที่ต้องเปลี่ยน'); return; }
  const targets = indices.map(i => catalog[i]);
  const ids = targets.map(p => p.id || p.name).join(', ');
  const description = ids + '\n' +
    (remove ? 'ลบถาวร กู้คืนไม่ได้' : 'เมื่อบันทึกแล้ว ข้อมูลหน้าร้านจะเปลี่ยนทันที');
  const ok = await askConfirm(`${label} ${indices.length} รายการ?`, description, remove ? 'ลบสินค้า' : 'ยืนยัน', remove && indices.length > 1 ? 'ลบ' : '');
  if(!ok || !indices.every((i,k) => catalog[i] === targets[k])) return;
  const before = catalog;
  const which = new Set(indices);
  catalog = remove ? before.filter((_,i) => !which.has(i)) : before.map((p,i) => {
    if(!which.has(i)) return p;
    const copy = clone(p);
    change(copy);
    return copy;
  });
  const app = $('app');
  app.inert = true;
  try{
    if(await saveCatalog(`${label} ${indices.length} รายการแล้ว`)){
      selected.clear();
      multiSelect = false;
      if(remove) expanded.clear();
    } else catalog = before;
  } catch(err){
    catalog = before;
    toast('บันทึกไม่สำเร็จ โปรดลองอีกครั้ง',true);
    console.error(err);
  } finally {
    app.inert = false;
    renderList();
  }
}

function bulkApply(fn, msg, test = () => true){
  const indices = visibleProducts().filter(({p,i}) => selected.has(i) && test(p)).map(r => r.i);
  return applyCatalogChange(indices, msg, fn);
}

/* ───────────────── ทำสำเนา / ลบ / เรียงลำดับ ───────────────── */

function uniqueId(base){
  let n = 2;
  let id = base + '-' + n;
  const taken = new Set(catalog.map(p => p.id));
  while(taken.has(id)){ n++; id = base + '-' + n; }
  return id;
}

async function duplicateProduct(i){
  selected.clear();
  const copy = clone(catalog[i]);
  copy.id = uniqueId(copy.id || 'สินค้า');
  copy.name = (copy.name || '') + ' (สำเนา)';
  // A copy has no shipping data of its own yet. Review it before publishing.
  delete copy.sold;
  delete copy.soldAt;
  autoConvertLegacy(copy);
  copy._ship = {fee:'',note:''};
  openEditor(-1,{key:crypto.randomUUID(),step:0,value:copy});
  toast('กำลังแก้ไขสำเนา กรุณาตรวจสอบก่อนบันทึก');
}

async function deleteProduct(i){
  selected.clear();
  const p = catalog[i];
  const ok = await askConfirm('ลบสินค้า', `ลบ “${p.name || p.id}” ออกจากหน้าร้านถาวร กู้คืนไม่ได้`, 'ลบสินค้า');
  if(!ok) return;
  const delId = String(p.id || '');
  catalog.splice(i, 1);
  renderList();
  await saveCatalog('ลบแล้ว');
  if(delId && shipFees[delId] && !catalog.some(x => String(x.id) === delId)){
    const prev = shipFees[delId];
    delete shipFees[delId];
    if(!(await persistShipFees())) shipFees[delId] = prev;
  }
}

// ปุ่มเรียงลำดับเปิดเฉพาะมุมมองทั้งหมด ซึ่งรวมสินค้าที่ซ่อนด้วย
function stepVisible(i, delta){
  const j = i + delta;
  return (j < 0 || j >= catalog.length) ? -1 : j;
}

// ซ่อน/เลิกซ่อนสินค้า — ข้อมูลยังอยู่ครบ แค่หน้าร้านไม่แสดง
async function toggleHidden(i){
  const p = catalog[i];
  if(p.hidden && !productFlow.canShow(i)) return;
  return applyCatalogChange([i], p.hidden ? 'แสดงบนหน้าร้าน' : 'ซ่อนจากหน้าร้าน', item => {
    if(item.hidden) delete item.hidden; else item.hidden = true;
  });
}

async function moveProduct(i, delta){
  selected.clear();
  const j = stepVisible(i, delta);
  if(j < 0) return;
  [catalog[i], catalog[j]] = [catalog[j], catalog[i]];
  renderList();
  await saveCatalog();
}

// ลากการ์ดสินค้าไปวางตรงตำแหน่งใหม่ (คลิกที่ไอคอน ⠿ แล้วลาก — เดสก์ท็อปเท่านั้น มือถือใช้ปุ่ม ↑/↓ แทน)
async function reorderProduct(from, to){
  selected.clear();
  if(from === to || from < 0 || to < 0 || from >= catalog.length || to >= catalog.length) return;
  const [item] = catalog.splice(from, 1);
  catalog.splice(to, 0, item);
  renderList();
  await saveCatalog();
}

/* ───────────────── ตัวแก้ไขสินค้า ───────────────── */

function nextId(){
  const ids = catalog.map(p => String(p.id || ''));
  const last = [...ids].reverse().find(id => /^[A-Za-z]+\d+$/.test(id));
  if(!last) return '';
  const m = last.match(/^([A-Za-z]+)(\d+)$/);
  const width = m[2].length;
  const nums = ids.map(id => id.match(/^([A-Za-z]+)(\d+)$/)).filter(x => x && x[1] === m[1]).map(x => +x[2]);
  return m[1] + String(Math.max(...nums) + 1).padStart(width, '0');
}

function blankProduct(){
  return { id:nextId(), cat: SHOP_CATS[0] || 'ช่อดอกไม้', flowerType:'', size:'', name:'', price:0, desc:'', image:'' };
}

function priceMode(p){
  if(Array.isArray(p.options) && p.options.length) return 'options';
  if(Array.isArray(p.sizes) && p.sizes.length) return 'sizes';
  return 'single';
}

// แปลงสินค้าเดิมที่ใช้ตัวแปรแบบ "สี" หรือ "ไซซ์" แบบเก่า ให้เป็นแบบใหม่ (options + variants) ตอนเปิดแก้
// แปลงเฉพาะกรณีที่ไม่ทำให้ข้อมูลหาย: ถ้ามีของเสริมเฉพาะสี / มีทั้งสีและไซซ์ / มีค่าที่ยังไม่ตั้งชื่อ จะไม่แตะ
// (ยังแสดงตัวแก้ไขแบบเก่าให้ใช้ต่อ) · แปลงใน draft เท่านั้น ยังไม่บันทึกจนกว่าพนักงานจะกดบันทึก
let legacyConvertedNote = false;
function autoConvertLegacy(p){
  const str = v => String(v ?? '').trim();
  const mode = priceMode(p);
  if(mode === 'options') return false;
  if(mode === 'sizes'){
    const sizes = p.sizes || [];
    if((p.colors || []).length) return false;
    if(!sizes.length || sizes.some(s => !str(s.name))) return false;
    p.options = [{ name:'ไซซ์', values: sizes.map(s => str(s.name)) }];
    p.variants = sizes.map(s => {
      const o = { match:[str(s.name)], price: num(s.price), image: s.image || '' };
      if((s.images || []).length) o.images = s.images.slice();
      if(s.tag) o.tag = s.tag;
      if(readyForChoice(p,null,s)) o.ready = true;
      return o;
    });
    delete p.sizes; delete p.price;
    return true;
  }
  const colors = p.colors || [];
  if(!colors.length || colors.some(c => !str(c.name) || (c.addons || []).length)) return false;
  const base = num(p.price);
  p.options = [{ name:'สี', values: colors.map(c => str(c.name)) }];
  p.variants = colors.map(c => {
    const o = { match:[str(c.name)], price: base, image: c.image || '' };
    if((c.images || []).length) o.images = c.images.slice();
    if(readyForChoice(p,c)) o.ready = true;
    return o;
  });
  delete p.colors; delete p.price;
  return true;
}

function openEditor(i, local = null){
  draftIndex = i;
  draft = i < 0 ? blankProduct() : clone(catalog[i]);
  legacyConvertedNote = i >= 0 && autoConvertLegacy(draft);
  vOpen.clear();
  { // ค่าส่ง (ข้อมูลภายใน) — ติดไว้กับ draft เฉพาะตอนแก้ ไม่ถูกเขียนลงข้อมูลสินค้า (cleanProduct ไม่เอาไปด้วย)
    const s = i < 0 ? null : shipOf(draft.id);
    draft._ship = { fee: s && s.fee !== undefined && s.fee !== null ? String(s.fee) : '', note: s && s.note ? String(s.note) : '' };
  }
  productFlow.begin(local);
  $('editorTitle').textContent = i < 0 ? 'เพิ่มสินค้าใหม่' : 'แก้ไขสินค้า';
  $('editorSub').textContent = i < 0 ? 'กรอกข้อมูลแล้วกดบันทึก' : (draft.id || '');
  $('editorProblem').hidden = true;
  renderAllPanels();
  updateSummaries();
  listScrollY = window.scrollY;
  document.querySelector('main.page').hidden = true;
  $('app').classList.add('is-editing');
  $('editorPage').hidden = false;
  productFlow.show(local?.step || 0);
  productFlow.markSaved();
  window.scrollTo(0, 0);
}

function closeEditor(){
  $('editorPage').hidden = true;
  $('app').classList.remove('is-editing');
  document.querySelector('main.page').hidden = false;
  window.scrollTo(0, listScrollY);
  draft = null;
  draftIndex = -1;
}

function updateSummaries(){
  if(!draft) return;
  const mode = priceMode(draft);
  const nc = (draft.colors || []).length;
  let price = '';
  if(mode === 'single') price = nc ? nc + ' สี' : 'ไม่มีตัวเลือก';
  if(mode === 'sizes') price = 'ไซซ์ ' + (draft.sizes || []).length + ' ค่า' + (nc ? ' · ' + nc + ' สี' : '');
  if(mode === 'options') price = (draft.options || []).length + ' ตัวเลือก · เปิดขาย ' + (draft.variants || []).length + ' แบบ';
  const media = (draft.image ? 'มีรูปหลัก' : 'ยังไม่มีรูป') + ((draft.images || []).length ? ' · แกลเลอรี ' + draft.images.length + ' รูป' : '');
  const na = (draft.addons || []).length + (draft.colors || []).reduce((a, c) => a + (c.addons || []).length, 0);
  const auto = $('sizeAutoText');
  if(auto) auto.textContent = (derivedSizeTags(draft) || []).join(', ') || 'ยังไม่ได้ตั้ง';
  $('sumPrice').textContent = price;
  $('sumMedia').textContent = media;
  if(reviewPanelFor !== String(draft.id || '')) renderReviewsPanel();
  $('sumReviews').textContent = draft.id ? (reviewKeysOf(draft.id).length ? reviewKeysOf(draft.id).length + ' รูป' : 'ยังไม่มี (ไม่บังคับ)') : '';
  $('sumAddons').textContent = na ? na + ' รายการ' : 'ไม่มี (ไม่บังคับ)';

  // ตัวอย่างการ์ดที่ลูกค้าเห็น
  const src = mainImageOf(draft);
  const im = $('pvImg');
  if((im.getAttribute('src') || '') !== src){
    if(src){ im.classList.remove('is-missing'); im.src = src; }
    else { im.removeAttribute('src'); im.classList.add('is-missing'); }
  }
  $('pvName').textContent = draft.name || 'ชื่อสินค้า';
  const pi = priceInfo(draft);
  $('pvPrice').textContent = pi.text === '—' ? 'ยังไม่มีราคา' : pi.text + ' บาท';
  $('pvReady').hidden = mode === 'options' ? !draft.variants?.some(v=>v.ready) : !draft.ready;
  productFlow.refresh();
}
$('pvImg').addEventListener('error', e => { e.target.removeAttribute('src'); e.target.classList.add('is-missing'); });

function renderAllPanels(){
  renderMainPanel();
  renderPricePanel();
  renderAddonsPanel();
  renderShipPanel();
  renderMediaPanel();
  renderReviewsPanel();
}

function renderShipPanel(){
  const s = draft._ship || { fee: '', note: '' };
  $('panelShip').innerHTML = `
    <div class="ship-row">
      <label class="field">
        <span>ค่าส่ง (บาท)</span>
        <input type="number" min="0" step="1" inputmode="decimal" data-bind="_ship.fee" value="${esc(s.fee)}" placeholder="ยังไม่ระบุ">
      </label>
      <label class="field">
        <span>หมายเหตุ</span>
        <input type="text" data-bind="_ship.note" value="${esc(s.note)}" placeholder="เช่น กล่องใหญ่ / ห่อกันกระแทกเพิ่ม">
      </label>
    </div>
    <p class="field-hint">เก็บไว้ดูเองในร้านเท่านั้น ลูกค้าไม่เห็น และไม่มีผลกับยอดหรือค่าส่งในตะกร้า</p>`;
  updateShipSummary();
}

function updateShipSummary(){
  const el = $('sumShip');
  if(!el || !draft) return;
  const f = String((draft._ship || {}).fee ?? '').trim();
  el.textContent = f === '' ? 'ยังไม่ระบุ' : '฿' + baht(f);
}

/* --- การ์ด 1: ข้อมูลสินค้า (ชื่อ · หมวด · ชนิด · ขนาด · รายละเอียด · พร้อมส่ง · ราคา · รหัส) --- */

// คืน { field, notes } — field = ช่อง "ขนาด" ที่วางในแถวแรก, notes = ข้อความอธิบาย/คำเตือนที่วางใต้แถว (ไม่ให้ดันความสูงของช่องในแถว)
function sizeFieldHtml(){
  if(!CATEGORY_SIZE_TAGS[String(draft.cat || '').trim()] && !offListSizeTags(draft).length){
    return {
      field: `<div class="field"><span>ขนาด</span><p class="size-auto">หมวดนี้ไม่มีตัวกรองขนาด</p></div>`,
      notes: ''
    };
  }
  if(priceMode(draft) === 'single'){
    return {
      field: `
        <div class="field">
          <span>ขนาด</span>
          <details class="menu size-menu" id="sizeMenu">
            <summary class="size-summary" id="sizeSummary">${esc(sizeTagText(draft)) || 'เลือกขนาด'}</summary>
            <div class="menu-pop size-pop">
              ${sizeChoicesFor(sizeTagsOf(draft), draft.cat).map(t => `<label class="size-opt${isSizeTagValid(draft.cat, t) ? '' : ' is-off'}"><input type="checkbox" data-size-tag value="${esc(t)}"${sizeTagsOf(draft).includes(t) ? ' checked' : ''}><span>${esc(sizeTagLabel(draft.cat, t))}</span></label>`).join('')}
            </div>
          </details>
        </div>`,
      notes: `
        <p class="field-hint">ขนาด: ติ๊กได้มากกว่า 1 ค่า${draft.cat === 'ช่อดอกไม้' ? ' เช่น “กลาง” + “ใส่เงิน” สินค้าจะโผล่ทั้งตอนกรอง “กลาง” และ “ใส่เงิน”' : ' สินค้าจะโผล่ในตัวกรองของทุกค่าที่ติ๊ก'}</p>
        ${offListSizeTags(draft).length ? `<p class="field-hint size-warn">⚠ มีค่า “${esc(offListSizeTags(draft).join(', '))}” ที่หน้าร้านไม่มีให้กรองในหมวดนี้ — ติ๊กออกแล้วเลือกค่าที่ถูกต้อง</p>` : ''}`
    };
  }
  return {
    field: `
      <div class="field">
        <span>ขนาด</span>
        <p class="size-auto">ตั้งในการ์ด “ราคาและตัวเลือก” · <b id="sizeAutoText">${esc((derivedSizeTags(draft) || []).join(', ') || 'ยังไม่ได้ตั้ง')}</b></p>
      </div>`,
    notes: `
      <p class="field-hint">ขนาด: ระบบสรุปให้เองตอนบันทึก ${draft.cat === 'ช่อดอกไม้' ? 'แถวที่เลือก “อัตโนมัติ” จะใช้คำว่า “ใส่เงิน” ในชื่อเป็นตัวตัดสิน' : 'แถวที่ไม่ได้เลือกค่า จะไม่ถูกจัดเข้าตัวกรองขนาดใดๆ ในหน้าร้าน'}</p>
      ${offListSizeTags(draft).length ? `<p class="field-hint size-warn">⚠ มีค่า “${esc(offListSizeTags(draft).join(', '))}” ที่หน้าร้านไม่มีให้กรองในหมวดนี้ — แก้ที่การ์ด “ราคาและตัวเลือก”</p>` : ''}`
  };
}

// ช่องเลือกหลายค่า (โอกาสพิเศษ / โทนสี) — ดรอปดาวน์ติ๊กหลายค่า หน้าตาเหมือนช่อง "ขนาด" · เก็บเป็น array ใน draft[key]
// ค่าเก่าที่ไม่อยู่ในรายการแล้วยังโชว์ให้เห็น จะได้ติ๊กออกได้
function tagMenuHtml(key, label, list, ph){
  const cur = Array.isArray(draft[key]) ? draft[key] : [];
  const all = [...list, ...cur.filter(v => !list.includes(v))];
  const body = all.length
    ? all.map(v => {
        const on = cur.includes(v), off = !list.includes(v);
        return `<label class="size-opt${off ? ' is-off' : ''}"><input type="checkbox" data-multi="${key}" data-val="${esc(v)}"${on ? ' checked' : ''}><span>${esc(v)}${off ? ' (ไม่อยู่ในรายการแล้ว)' : ''}</span></label>`;
      }).join('')
    : '<p class="field-hint" style="padding:8px 12px;margin:0">ยังไม่มีตัวเลือก — เพิ่มได้ที่ ตัวเลือกร้าน</p>';
  return `<div class="field"><span>${label}</span><details class="menu size-menu"><summary class="size-summary" data-ph="${esc(ph)}">${esc(all.filter(v => cur.includes(v)).join(', ')) || esc(ph)}</summary><div class="menu-pop size-pop">${body}</div></details></div>`;
}

function renderMainPanel(){
  const cats = catChoices();
  const curFlower = String(draft.flowerType || '').trim();
  const offFlower = curFlower && !FLOWER_TYPE_TAGS.includes(curFlower);
  const flowers = [...FLOWER_TYPE_TAGS, ...(offFlower ? [curFlower] : [])];
  $('panelMain').innerHTML = `
    <div class="main-rows">

      <div class="main-row main-row-id">
        <label class="field">
          <span>รหัสสินค้า</span>
          <input type="text" data-bind="id" value="${esc(draft.id)}" placeholder="เช่น s16">
        </label>
        <label class="field">
          <span>ชื่อสินค้า</span>
          <input type="text" data-bind="name" value="${esc(draft.name)}" placeholder="เช่น ช่อดอกทานตะวัน - S16">
        </label>
      </div>
      <p class="field-hint">รหัสห้ามซ้ำกับสินค้าอื่น ใช้เป็นตัวอ้างอิงในตะกร้าและใบสั่งซื้อ</p>

      <div class="main-row main-row-top">
        <label class="field">
          <span>หมวดหมู่</span>
          <select data-bind="cat">
            ${cats.map(c => `<option value="${esc(c)}"${c === draft.cat ? ' selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>ชนิด (ดอกไม้)</span>
          <select data-bind="flowerType">
            <option value="">เลือกชนิดดอกไม้</option>
            ${flowers.map(t => `<option value="${esc(t)}"${curFlower === t ? ' selected' : ''}>${esc(FLOWER_TYPE_TAGS.includes(t) ? t : t + ' (ไม่อยู่ในตัวกรองหน้าร้าน)')}</option>`).join('')}
            <option value="" data-no-flower>ไม่มีดอกไม้</option>
          </select>
        </label>
      </div>
      ${offFlower ? '<p class="field-hint size-warn">⚠ ชนิดดอกไม้นี้หน้าร้านไม่มีให้กรอง — เลือกชนิดที่ถูกต้องจากรายการ</p>' : ''}

      <div class="main-row">
        <label class="field">
          <span>รายละเอียด</span>
          <textarea data-bind="desc" placeholder="อธิบายสิ่งที่ลูกค้าจะได้รับ เช่น จำนวนดอก สีกระดาษห่อ">${esc(draft.desc || '')}</textarea>
        </label>
      </div>

      <details class="wf-sales"><summary>การแสดงผลและยอดขาย</summary>
      <div class="main-row">
        <div>
          <label class="field">
            <span>ขายไปแล้ว (ชิ้น)</span>
            <input type="number" min="0" step="1" inputmode="numeric" data-bind="sold" data-type="number" value="${num(draft.sold) || ''}" placeholder="เช่น 12">
          </label>
          <p class="field-hint">ใช้เรียงสินค้า “ขายดี” บนหน้าร้าน (ว่างไว้ = 0) นับรวมทุกแบบของสินค้านี้</p>
        </div>
      </div>

      <div class="main-row">
        <label class="check" style="margin:0">
          <input type="checkbox" data-bind="hidden" data-type="bool"${draft.hidden ? ' checked' : ''}>
          <span>ซ่อนจากหน้าร้าน (เลิกขายแล้ว) — ข้อมูลยังเก็บไว้ เปิดกลับมาขายได้ทุกเมื่อ</span>
        </label>
      </div>
      </details>
    </div>`;
  productFlow.mainFields();
}

/* --- แท็บ 2: รูปภาพและสี --- */

// รูปทั้งหมดของแถว (ไซซ์/คู่ผสม): รูปหลัก (image) ตามด้วยรูปเพิ่มเติม (images) ตัดค่าว่าง/ซ้ำ
function imgsOf(o){
  const out = [];
  [o && o.image, ...((o && o.images) || [])].forEach(v => {
    const t = String(v ?? '').trim();
    if(t && !out.includes(t)) out.push(t);
  });
  return out;
}
// ข้อมูลเก่าอาจมีแต่ images[] (ไม่มี image) → ยกรูปแรกขึ้นเป็นรูปหลัก ส่วน images เก็บเฉพาะรูปเพิ่มเติม (ทำซ้ำกี่รอบก็ได้ผลเท่าเดิม)
function normalizeRowImages(o){
  if(!o || !Array.isArray(o.images)) return;
  const t = v => String(v ?? '').trim();
  if(!t(o.image)){
    const i = o.images.findIndex(x => t(x));
    if(i >= 0){ o.image = t(o.images[i]); o.images.splice(i, 1); }
  }
  const main = t(o.image);
  // ตัดรูปที่ซ้ำกับรูปหลักออก แต่เก็บช่องว่างที่เพิ่งกด "เพิ่มรูป" ไว้ (ผู้ใช้ยังไม่ทันพิมพ์)
  o.images = o.images.filter(x => !t(x) || t(x) !== main);
  if(!o.images.length) delete o.images;
}

function imageListHtml(arr, pathPrefix){
  const list = arr || [];
  return `
    <div data-img-list="${pathPrefix}">
      ${list.map((src, k) => `
        <div class="img-list-row">
          ${src ? `<img src="${esc(src)}" alt="" onerror="this.removeAttribute('src')">` : '<img alt="">'}
          <input type="text" data-bind="${pathPrefix}.${k}" value="${esc(src)}" placeholder="images/…">
          <button class="icon-btn" data-act="rm-img" data-path="${pathPrefix}" data-k="${k}" title="ลบรูปนี้">✕</button>
        </div>`).join('')}
      <button class="add-line" data-act="add-img" data-path="${pathPrefix}">+ เพิ่มรูป</button>
    </div>`;
}

// Reference the existing files. A photo can belong to several rows and the product gallery.
function productPhotos(){
  const photos = new Map(pdAll().map(src=>[src,[]]));
  for(const rows of [draft.variants,draft.colors,draft.sizes]){
    for(const row of rows || []){
      for(const src of imgsOf(row)){
        if(!photos.has(src)) photos.set(src,[]);
        photos.get(src).push(variantName(row));
      }
    }
  }
  return photos;
}
function photoButton(path){
  return `<button type="button" class="btn btn-ghost btn-sm photo-pick" data-act="pick-step2" data-path="${esc(path)}">เลือกรูปจากขั้นที่ 2</button>`;
}
function pickProductPhotos(path){
  const row = getPath(draft,path);
  if(!row) return;
  const pool = productPhotos(), list = [...pool.keys()], selected = imgsOf(row);
  const dlg = $('photoPicker'), grid = $('photoChoices'), apply = $('photoApply');
  $('photoPickerTitle').textContent = 'เลือกรูปให้ '+variantName(row);
  $('photoPickerHelp').hidden = !list.length;
  grid.innerHTML = list.length ? list.map((src,i)=>`<button type="button" data-photo="${i}">
    ${thumbHtml(src,'photo-choice')}<b></b><small>${esc(pool.get(src).join(', ') || 'รูปสินค้า')}</small></button>`).join('')
    : '<p>ยังไม่มีรูป อัปโหลดในขั้นที่ 2 หรือเพิ่มจากเครื่องในรายละเอียดของแบบนี้</p>';
  function sync(){
    grid.querySelectorAll('button').forEach((btn,i)=>{
      const n = selected.indexOf(list[i]);
      btn.setAttribute('aria-pressed',String(n>=0));
      btn.querySelector('b').textContent = n===0 ? '1 · รูปหลัก' : n>0 ? 'ลำดับ '+(n+1) : 'รูปที่ '+(i+1);
    });
    apply.textContent = !list.length ? 'ไปขั้นที่ 2' : selected.length ? 'ใช้ '+selected.length+' รูป' : 'ใช้รูปกลางของสินค้า';
  }
  grid.onclick = e=>{
    const btn = e.target.closest('[data-photo]');
    if(!btn) return;
    const src = list[+btn.dataset.photo], n = selected.indexOf(src);
    if(n<0) selected.push(src); else selected.splice(n,1);
    sync();
  };
  $('photoCancel').onclick = ()=>dlg.close();
  apply.onclick = ()=>{
    dlg.close();
    if(!list.length){ productFlow.show(1); return; }
    if(!draft || getPath(draft,path)!==row) return;
    row.image = selected[0] || '';
    if(selected.length>1) row.images=selected.slice(1); else delete row.images;
    if(row.match) vOpen.add(comboKey(row.match));
    renderPricePanel();
    pdRefresh();
  };
  dlg.onclose = ()=>{ grid.replaceChildren(); grid.onclick = apply.onclick = null; };
  sync();
  dlg.showModal();
}
function renderMediaPanel(){
  const all = pdAll();
  const pool = productPhotos(), other = [...pool.keys()].slice(all.length);
  const tiles = all.map((src, k) => `
      <div class="photo-item">
        <div class="pd-tile${k === 0 ? ' is-main' : ''}">
          ${thumbHtml(src, 'pd-img')}
          ${k === 0 ? '<span class="pd-badge">รูปหลัก</span>' : ''}
          <div class="pd-tools">
            ${k > 0 ? `<button type="button" class="pd-btn" data-act="pd-main" data-k="${k}" title="ตั้งเป็นรูปหลัก">★</button>` : ''}
            ${k > 0 ? `<button type="button" class="pd-btn" data-act="pd-left" data-k="${k}" title="เลื่อนไปก่อนหน้า">◀</button>` : ''}
            ${k < all.length - 1 ? `<button type="button" class="pd-btn" data-act="pd-right" data-k="${k}" title="เลื่อนไปถัดไป">▶</button>` : ''}
            <button type="button" class="pd-btn pd-del" data-act="pd-rm" data-k="${k}" title="เอาออกจากรูปกลาง รูปที่ผูกกับแต่ละแบบจะยังอยู่">✕</button>
          </div>
        </div>
        <small>${esc(pool.get(src).join(', ') || 'รูปกลาง')}</small>
      </div>`).join('');
  $('panelMedia').innerHTML = `
    <div class="group">
      <p class="field-hint">อัปโหลดรูปทุกแบบรวมกันได้ที่นี่ แล้วเลือกรูปให้แต่ละแบบในขั้นที่ 3 ได้โดยไม่ต้องอัปโหลดซ้ำ</p>
      <div class="rv-drop pd-drop" tabindex="0" role="button"><b>ลากรูปสินค้ามาวางที่นี่ หรือคลิกเพื่อเลือกรูป (เลือกได้หลายรูป)</b></div>
      ${sbOn() ? '<div class="rv-adv-row"><button type="button" class="btn btn-ghost btn-sm" data-lib="main">🖼 เลือกจากคลังรูป</button></div>' : ''}
      <input type="file" class="pd-file" accept="image/*" multiple hidden>
      <div id="pdOut"></div>
      ${all.length ? `<div class="pd-grid">${tiles}</div>` : productFlow.mediaHint()}
      ${other.length ? `<h4>รูปที่ใช้เฉพาะแบบ</h4><div class="pd-grid">${other.map((src,i)=>`
        <div class="photo-item"><div class="pd-tile">${thumbHtml(src,'pd-img')}</div>
        <small>${esc(pool.get(src).join(', '))}</small>
        <button type="button" class="btn btn-ghost btn-sm" data-act="photo-cover" data-k="${i}">ใช้เป็นปก</button></div>`).join('')}</div>` : ''}
    </div>`;
}

/* --- แท็บ 3: ราคา --- */

function comboList(options){
  // สร้างทุกคู่ผสมที่เป็นไปได้จากตัวเลือกทุกชั้น
  return (options || []).reduce((acc, opt) => {
    const vals = opt.values && opt.values.length ? opt.values : [];
    const out = [];
    for(const base of acc) for(const v of vals) out.push([...base, v]);
    return out;
  }, [[]]);
}

function variantFor(combo){
  return (draft.variants || []).find(v =>
    Array.isArray(v.match) && v.match.length === combo.length && v.match.every((m, i) => m === combo[i]));
}


/* ───────── รายการแบบของตัวแปร: แถวสรุป (รูป · ชื่อ · ราคา · เปิดขาย) กดแถวเพื่อกางรายละเอียด ───────── */

let vOpen = new Set();   // แถวที่กางอยู่ (key = ค่าตัวเลือกต่อกัน) · ล้างตอนเปิดสินค้าใหม่

function comboKey(c){ return c.join('\u0001'); }

function comboAttrChipsHtml(ci, key, label, list, v){
  const cur = v && Array.isArray(v[key]) ? v[key] : [];
  const all = [...list, ...cur.filter(x => !list.includes(x))];
  const body = all.length
    ? all.map(x => {
        const on = cur.includes(x), off = !list.includes(x);
        return `<label class="chip-opt${on ? ' is-on' : ''}"><input type="checkbox" data-cmulti="${key}" data-ci="${ci}" data-val="${esc(x)}"${on ? ' checked' : ''}><span>${esc(x)}${off ? ' (ไม่อยู่ในรายการแล้ว)' : ''}</span></label>`;
      }).join('')
    : '<p class="field-hint">ยังไม่มีตัวเลือก — เพิ่มได้ที่ ตัวเลือกร้าน</p>';
  return `<div class="vd-field"><span class="vd-label">${label}</span><div class="chip-multi">${body}</div></div>`;
}

// ข้อความสถานะใต้ชื่อแถว
function comboSubText(v){
  if(!v) return 'ปิดขาย — ลูกค้าเลือกแบบนี้ไม่ได้';
  const parts = [];
  if(v.tag) parts.push(v.tag);
  if(!(num(v.price) > 0)) parts.push('ยังไม่ใส่ราคา');
  const extra = (v.images || []).filter(x => String(x || '').trim()).length;
  if(extra) parts.push(`รูปเพิ่มเติม ${extra} รูป`);
  return parts.join(' · ');
}
function refreshComboSub(el){
  const row = el.closest && el.closest('.combo-item');
  if(!row || !draft) return;
  const v = variantFor(comboList(draft.options)[+row.dataset.ci]);
  const sub = row.querySelector('.vrow-sub');
  if(sub){ sub.textContent = comboSubText(v); sub.classList.toggle('is-warn', !!v && !(num(v.price) > 0)); }
}

// ปุ่มที่ใช้บ่อย วางที่แถวหลักเลย ไม่ต้องกางแถว: ติ๊กพร้อมส่ง · ใส่รูปจากเครื่อง · เลือกจากคลังรูป
function comboMainExtrasHtml(ci, v){
  if(!v) return '';
  const vi = draft.variants.indexOf(v);
  return `<label class="vrow-ready" title="ทำไว้แล้ว พร้อมส่ง"><input type="checkbox" data-combo-ready="${ci}"${v.ready ? ' checked' : ''}><span>พร้อมส่ง</span></label>`
    + (vi >= 0 ? photoButton('variants.'+vi) : '')
    + (vi >= 0 ? `<span class="pd-rowdrop vrow-imgzone" data-pd-row="variants.${vi}" tabindex="0" role="button" title="ลากรูปมาวางที่นี่ หรือคลิกเพื่อเลือกรูปจากเครื่อง"><span class="vrow-imgpick">📷 จากเครื่อง</span>${sbOn() ? '<button type="button" class="vrow-imglib" data-lib="row" title="เลือกจากคลังรูป">🖼 คลังรูป</button>' : ''}</span>` : '');
}

function comboDetailHtml(c, ci, v){
  const all = imgsOf(v);
  const vi = draft.variants.indexOf(v);
  const tiles = all.map((src, k) => `
        <div class="pd-tile${k === 0 ? ' is-main' : ''}">
          ${thumbHtml(src, 'pd-img')}
          ${k === 0 ? '<span class="pd-badge">รูปหลัก</span>' : ''}
          <div class="pd-tools">
            ${k > 0 ? `<button type="button" class="pd-btn" data-act="vimg-main" data-ci="${ci}" data-k="${k}" title="ตั้งเป็นรูปหลัก">★</button>` : ''}
            ${k > 0 ? `<button type="button" class="pd-btn" data-act="vimg-left" data-ci="${ci}" data-k="${k}" title="เลื่อนไปก่อนหน้า">◀</button>` : ''}
            ${k < all.length - 1 ? `<button type="button" class="pd-btn" data-act="vimg-right" data-ci="${ci}" data-k="${k}" title="เลื่อนไปถัดไป">▶</button>` : ''}
            <button type="button" class="pd-btn pd-del" data-act="vimg-rm" data-ci="${ci}" data-k="${k}" title="เอารูปนี้ออกจากแบบนี้ (ไฟล์ยังอยู่ในโฟลเดอร์)">✕</button>
          </div>
        </div>`).join('');
  return `
    <div class="vrow-detail">
      <div class="vd-field">
        <span class="vd-label">รูปของแบบนี้ (รูปแรกคือรูปหลัก ลูกค้าเห็นรูปที่เหลือต่อจากนั้น)</span>
        ${all.length ? `<div class="pd-grid">${tiles}</div>` : ''}
        ${vi >= 0 ? pdRowDropHtml(`variants.${vi}`) : ''}
      </div>
      <div class="vd-field">
        <span class="vd-label">ขนาดที่ใช้กรองในหน้าร้าน</span>
        <select data-combo-tag="${ci}">${comboTagChoices(draft.cat, v.tag).map(([val, label]) => `<option value="${esc(val)}"${(v.tag || '') === val ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>
      </div>
      ${comboAttrChipsHtml(ci, 'tones', 'โทนสีของแบบนี้', TONE_TAGS, v)}
      ${comboAttrChipsHtml(ci, 'occasions', 'โอกาสพิเศษของแบบนี้', OCCASION_TAGS, v)}
      <p class="field-hint">โทนสีและโอกาสพิเศษ: ไม่เลือกอะไรเลย = ใช้ค่าของทั้งสินค้า</p>
    </div>`;
}

function comboRowHtml(c, ci){
  const v = variantFor(c);
  const open = !!v && vOpen.has(comboKey(c));
  const first = v ? (imgsOf(v)[0] || '') : '';
  return `
    <div class="vrow combo-item${v ? '' : ' is-off'}${open ? ' is-open' : ''}" data-ci="${ci}">
      <div class="vrow-main">
        <span class="vrow-thumb">${thumbHtml(first, 'vrow-thumb-img')}</span>
        <div class="vrow-name">
          <b>${c.map(esc).join(' · ')}</b>
          <span class="vrow-sub${v && !(num(v.price) > 0) ? ' is-warn' : ''}">${esc(comboSubText(v))}</span>
        </div>
        <div class="vrow-extras">${comboMainExtrasHtml(ci, v)}</div>
        <input type="number" class="vrow-price" min="0" step="1" ${v ? '' : 'disabled'} data-combo-price="${ci}" value="${v ? (num(v.price) || '') : ''}" placeholder="${v ? 'ราคา' : 'ไม่ขาย'}" aria-label="ราคา ${esc(c.join(' '))}">
        <label class="vsw" title="เปิด/ปิดขายแบบนี้">
          <input type="checkbox" data-act="toggle-combo" data-ci="${ci}"${v ? ' checked' : ''} aria-label="เปิดขาย ${esc(c.join(' '))}">
          <span class="vsw-track" aria-hidden="true"></span>
          <span class="vsw-txt">${v ? 'เปิดขาย' : 'ปิดขาย'}</span>
        </label>
        <button type="button" class="vrow-chev" data-vtoggle="${ci}"${v ? '' : ' disabled'} aria-expanded="${open}" aria-label="ดูรายละเอียด ${esc(c.join(' '))}">▾</button>
      </div>
      ${v ? comboDetailHtml(c, ci, v) : ''}
    </div>`;
}

function colorsBlockHtml(){
  const colors = draft.colors || [];
  return `
    <div class="group">
      <div class="group-head">
        <h3>ตัวเลือก: สี</h3>
        <button class="btn btn-ghost btn-sm" data-act="add-color">+ เพิ่มสี</button>
      </div>
      <p class="group-note">ทุกสีใช้ราคาเดียวกันจากการ์ดแรก ลูกค้ากดเลือกสีแล้วรูปจะเปลี่ยนตาม</p>
      ${colors.length ? colors.map((c, k) => `
        <div class="item-card">
          <div class="item-card-head">
            <span class="item-no">สีที่ ${k + 1}</span>
            <span class="spacer"></span>
            <button class="icon-btn" data-act="move-color" data-k="${k}" data-d="-1" ${k === 0 ? 'disabled' : ''} title="เลื่อนขึ้น">↑</button>
            <button class="icon-btn" data-act="move-color" data-k="${k}" data-d="1" ${k === colors.length - 1 ? 'disabled' : ''} title="เลื่อนลง">↓</button>
            <button class="icon-btn" data-act="rm-color" data-k="${k}" title="ลบสีนี้">✕</button>
          </div>
          <label class="check" style="margin:0 0 12px">
            <input type="checkbox" data-bind="colors.${k}.ready" data-type="bool"${c.ready ? ' checked' : ''}>
            <span>สีนี้ทำไว้แล้ว พร้อมส่ง</span>
          </label>
          <label class="field">
            <span>ชื่อสี</span>
            <input type="text" data-bind="colors.${k}.name" value="${esc(c.name || '')}" placeholder="เช่น ขาว, แบบที่ 1">
          </label>
          <div class="img-field">
            <label class="field">
              <span>รูปสินค้าของสีนี้</span>
              <input type="text" data-bind="colors.${k}.image" value="${esc(c.image || '')}" placeholder="images/…">
            </label>
            ${thumbHtml(c.image)}
          </div>
          ${photoButton('colors.'+k)}
          ${pdRowDropHtml(`colors.${k}`)}
          <div style="margin-top:12px">
            <span class="field" style="margin:0"><span>รูปเพิ่มเติมของสีนี้</span></span>
            ${imageListHtml(c.images, `colors.${k}.images`)}
          </div>
          <div style="margin-top:12px">
            <span class="field" style="margin:0"><span>ของเสริมเฉพาะสีนี้</span></span>
            ${addonsEditorHtml(c.addons, `colors.${k}.addons`, 'color-addon', k)}
          </div>
        </div>`).join('') : '<p class="field-hint" style="margin:0">ยังไม่มีสี</p>'}
    </div>`;
}

function renderPricePanel(){
  (draft.variants || []).forEach(normalizeRowImages);
  (draft.sizes || []).forEach(normalizeRowImages);
  const mode = priceMode(draft);
  const hasColors = (draft.colors || []).length > 0;
  let body = '';

  // ---- ไม่มีตัวแปร ----
  if(mode === 'single' && !hasColors){
    body = `
      <div class="group var-empty">
        <p class="var-empty-title">ยังไม่มีตัวเลือก</p>
        <p class="group-note">ถ้าสินค้ามีหลายสีหรือหลายแบบ ให้เพิ่มตัวเลือกเพื่อตั้งราคาและรูปแยกกัน</p>
        <button class="btn btn-ghost" data-act="add-var">+ เพิ่มตัวเลือก (เช่น ปกติ / ใส่เงิน)</button>
      </div>`;
  }

  // ---- สินค้าเดิมที่ใช้ "สี" (ราคาเท่ากันทุกสี) ----
  if(mode === 'single' && hasColors){
    body = colorsBlockHtml() + `
      <div class="group var-foot">
        <button class="btn btn-ghost btn-sm" data-act="to-options">เปลี่ยนเป็นรูปแบบใหม่ (แถวละตัวเลือก ตั้งราคาแยกได้ แนะนำ)</button>
      </div>`;
  }

  // ---- สินค้าเดิมที่ใช้ "ไซซ์" ----
  if(mode === 'sizes'){
    const sizes = draft.sizes || [];
    body = `
      <div class="group">
        <div class="group-head">
          <h3>ตัวเลือก: ไซซ์</h3>
          <button class="btn btn-ghost btn-sm" data-act="add-size">+ เพิ่มค่า</button>
        </div>
        <p class="group-note">ราคาที่ถูกที่สุดจะถูกใช้เป็นราคาเริ่มต้นที่โชว์บนการ์ดสินค้าในหน้าร้าน</p>
        ${sizes.length ? sizes.map((s, k) => `
          <div class="item-card">
            <div class="item-card-head">
              <span class="item-no">ค่าที่ ${k + 1}</span>
              <span class="spacer"></span>
              <button class="icon-btn" data-act="rm-size" data-k="${k}" title="ลบค่านี้">✕</button>
            </div>
            <label class="check" style="margin:0 0 12px">
              <input type="checkbox" data-bind="sizes.${k}.ready" data-type="bool"${s.ready ? ' checked' : ''}>
              <span>ทำไว้แล้ว พร้อมส่ง</span>
            </label>
            <div class="field-row">
              <label class="field">
                <span>ชื่อค่าตัวเลือก</span>
                <input type="text" data-bind="sizes.${k}.name" value="${esc(s.name || '')}" placeholder="เช่น ดอกใหญ่">
              </label>
              <label class="field">
                <span>ราคา (บาท)</span>
                <input type="number" min="0" step="1" data-bind="sizes.${k}.price" data-type="number" value="${num(s.price) || ''}">
              </label>
            </div>
            <div class="img-field">
              <label class="field">
                <span>รูปสินค้า</span>
                <input type="text" data-bind="sizes.${k}.image" value="${esc(s.image || '')}" placeholder="images/…">
              </label>
              ${thumbHtml(s.image)}
            </div>
            ${photoButton('sizes.'+k)}
            ${pdRowDropHtml(`sizes.${k}`)}
            <div style="margin-top:12px">
              <span class="field" style="margin:0"><span>รูปเพิ่มเติมของค่านี้</span></span>
              ${imageListHtml(s.images, `sizes.${k}.images`)}
            </div>
            <label class="field" style="margin-top:12px">
              <span>ตัวกรองขนาด (หน้าร้าน)</span>
              <select data-bind="sizes.${k}.tag">
                <option value="">อัตโนมัติ (ตามชื่อ)</option>
                ${sizeChoicesFor(s.tag, draft.cat).map(t => `<option value="${esc(t)}"${(s.tag || '') === t ? ' selected' : ''}>${esc(sizeTagLabel(draft.cat, t))}</option>`).join('')}
              </select>
            </label>
          </div>`).join('')
        : '<p class="field-hint" style="margin:0">ยังไม่มีค่า กด “เพิ่มค่า” เพื่อเริ่ม</p>'}
      </div>
      ${hasColors ? colorsBlockHtml() : ''}
      <div class="group var-foot">
        <button class="btn btn-ghost btn-sm" data-act="to-options">เปลี่ยนเป็นรูปแบบใหม่ (แถวละตัวเลือก แนะนำ)</button>
        <button class="btn btn-ghost btn-sm is-danger" data-act="clear-vars">เลิกใช้ตัวเลือก</button>
      </div>`;
  }

  // ---- ตัวแปรหลายชั้น (options + variants) ----
  if(mode === 'options'){
    const options = draft.options || [];
    const combos = comboList(options);
    const sellable = combos.filter(c => variantFor(c)).length;
    body = `
      <div class="group">
        <div class="group-head">
          <span></span>
          <button class="btn btn-ghost btn-sm" data-act="edit-vars">เพิ่มหรือแก้ไขตัวเลือก</button>
        </div>
        ${legacyConvertedNote ? '<p class="group-note">ระบบแปลงสินค้านี้เป็นรูปแบบใหม่ให้อัตโนมัติ ราคา รูป และพร้อมส่งยังอยู่ครบ ตรวจดูแล้วกดบันทึกเพื่อใช้งานจริง</p>' : ''}
        <div class="vsum">
          ${options.map(o => `
            <div class="vsum-row">
              <b>${esc(o.name || '(ยังไม่มีชื่อ)')}</b>
              <div class="value-chips">${(o.values || []).map(v => `<span class="value-chip" style="padding:4px 12px">${esc(v)}</span>`).join('')}</div>
            </div>`).join('')}
        </div>
      </div>

      ${combos.length && combos[0].length ? `
      <div class="group">
        <div class="group-head"><h3>ราคา รูป และสถานะของแต่ละค่า</h3></div>
        <p class="group-note">กดชื่อแบบเพื่อตั้งขนาด รูป โทนสี และโอกาสพิเศษ · เปิดขาย <span id="comboCount">${sellable}</span> จาก ${combos.length} แบบ</p>
        <details class="wf-bulk"><summary>ปรับพร้อมกันเฉพาะแบบที่เปิดขาย</summary>
        <div class="vbulk">
          <button type="button" class="btn btn-ghost btn-sm" data-act="ready-all">${sellable && draft.variants.every(v => v.ready) ? 'ยกเลิกพร้อมส่งทั้งหมด' : 'พร้อมส่งทั้งหมด'}</button>
          <span class="vbulk-price"><input type="number" min="0" step="1" id="bulkPrice" placeholder="ราคา" aria-label="ราคาที่จะใส่ทุกแถว"><button type="button" class="btn btn-ghost btn-sm" data-act="price-all">ตั้งราคาเท่ากันทุกแถว</button></span>
        </div>
        </details>
        <div class="vlist">
          ${combos.map((c, ci) => variantFor(c) ? comboRowHtml(c, ci) : '').join('')}
          ${sellable < combos.length ? `<details class="wf-paused" ${sellable ? '' : 'open'}><summary>เพิ่มแบบที่เปิดขาย · ปิดอยู่ ${combos.length - sellable} แบบ</summary>
            <p class="group-note">เปิดสวิตช์เฉพาะแบบที่ต้องการขาย เมื่อปิดชั่วคราว ระบบจะเก็บราคาและรูปไว้</p>
            ${combos.map((c, ci) => !variantFor(c) ? comboRowHtml(c, ci) : '').join('')}</details>` : ''}
        </div>
      </div>` : ''}
      <div class="group var-foot">
        <button class="btn btn-ghost btn-sm is-danger" data-act="clear-vars">เลิกใช้ตัวเลือก</button>
      </div>`;
  }

  $('panelPrice').innerHTML = (mode === 'single' ? productFlow.singlePrice() : '') + body;
}

/* --- แท็บ 4: ของเสริม --- */

// ของเสริมไม่ต้องอัปโหลดรูปใหม่: เลือกจากรูปที่มีอยู่แล้ว → เก็บเป็นพาธเดิม ไม่สร้างไฟล์ซ้ำ
//  แถว 1 = รูปของสินค้านี้ (หลัก/แกลเลอรี/สี/ไซซ์/ตัวแปร/ของเสริมอื่น)
//  แถว 2 = ของเสริมที่เคยใช้ในสินค้าอื่นของร้าน (ชื่อ + รูป ไม่ซ้ำ)
// เว้นว่างได้ — ของเสริมที่ไม่มีรูปจะไม่เปลี่ยนรูปในแกลเลอรีหน้าร้าน
function addonPickerHtml(path, current){
  const cur = String(current || '').trim();
  const seen = new Set(), own = [];
  pdEveryImagePath().forEach(x => { const t = String(x || '').trim(); if(t && !seen.has(t)){ seen.add(t); own.push(t); } });
  if(cur && !seen.has(cur)){ seen.add(cur); own.unshift(cur); }

  const shared = [], sharedSeen = new Set(seen);
  const takeAddon = a => {
    const t = String((a && a.image) || '').trim();
    if(!t || sharedSeen.has(t)) return;
    sharedSeen.add(t);
    shared.push({ src: t, name: String(a.name || '').trim() });
  };
  (Array.isArray(catalog) ? catalog : []).forEach(p => {
    if(!p || p === draft) return;
    (p.addons || []).forEach(takeAddon);
    (p.colors || []).forEach(c => (c.addons || []).forEach(takeAddon));
  });

  const btn = (src, label) => `<button type="button" class="addon-pick-btn${src === cur ? ' is-on' : ''}" data-act="addon-pick" data-path="${esc(path)}" data-src="${esc(src)}" title="${esc(label || src)}">${thumbHtml(src, 'addon-pick-img')}</button>`;
  const ownHtml = own.length
    ? `<div class="addon-pick-grid">${own.map(src => btn(src)).join('')}</div>`
    : '<p class="addon-pick-note">สินค้านี้ยังไม่มีรูป — ใช้รูปจากของเสริมสินค้าอื่นด้านล่าง หรือพิมพ์พาธเองในช่องด้านบน</p>';
  const sharedHtml = shared.length ? `
    <span class="addon-pick-label" style="margin-top:10px">ของเสริมที่เคยใช้ในสินค้าอื่น</span>
    <div class="addon-pick-grid">${shared.map(o => `<span class="addon-pick-item">${btn(o.src, o.name || o.src)}<small>${esc(o.name)}</small></span>`).join('')}</div>` : '';
  return `<div class="addon-pick">
    <span class="addon-pick-label">เลือกจากรูปที่มีอยู่ (ไม่สร้างไฟล์ใหม่ · เว้นว่างได้)</span>
    ${ownHtml}${sharedHtml}
    ${cur ? `<div class="addon-pick-grid" style="margin-top:8px"><button type="button" class="addon-pick-clear" data-act="addon-pick" data-path="${esc(path)}" data-src="">ไม่ใช้รูป</button></div>` : ''}
  </div>`;
}
function addonsEditorHtml(arr, pathPrefix, addAct, colorIndex){
  const list = arr || [];
  return `
    ${list.map((a, k) => `
      <div class="item-card">
        <div class="item-card-head">
          <span class="item-no">ของเสริมที่ ${k + 1}</span>
          <span class="spacer"></span>
          <button class="icon-btn" data-act="rm-addon" data-path="${pathPrefix}" data-k="${k}" title="ลบ">✕</button>
        </div>
        <div class="field-row">
          <label class="field">
            <span>ชื่อของเสริม</span>
            <input type="text" data-bind="${pathPrefix}.${k}.name" value="${esc(a.name || '')}" placeholder="เช่น ผึ้งน้อย">
          </label>
          <label class="field">
            <span>ราคาเพิ่ม (บาท)</span>
            <input type="number" min="0" step="1" data-bind="${pathPrefix}.${k}.price" data-type="number" value="${num(a.price) || ''}">
          </label>
        </div>
        <div class="img-field">
          <label class="field">
            <span>รูปตอนใส่ของเสริมนี้</span>
            <input type="text" data-bind="${pathPrefix}.${k}.image" value="${esc(a.image || '')}" placeholder="images/…">
          </label>
          ${thumbHtml(a.image)}
        </div>
        ${addonPickerHtml(`${pathPrefix}.${k}`, a.image)}
        ${sbOn() ? '<div class="rv-adv-row"><button type="button" class="btn btn-ghost btn-sm" data-lib="addon" data-path="' + esc(pathPrefix + '.' + k) + '">🖼 เลือกรูปจากคลังรูป (Supabase)</button></div>' : ''}
        <label class="check" style="margin:12px 0 0">
          <input type="checkbox" data-bind="${pathPrefix}.${k}.ready" data-type="bool"${a.ready ? ' checked' : ''}>
          <span>ทำแบบใส่ของเสริมนี้ไว้แล้ว พร้อมส่ง</span>
        </label>
      </div>`).join('')}
    <button class="add-line" data-act="${addAct}" data-path="${pathPrefix}"${colorIndex != null ? ` data-k="${colorIndex}"` : ''}>+ เพิ่มของเสริม</button>`;
}

function renderAddonsPanel(){
  const usedOnColors = (draft.colors || []).some(c => (c.addons || []).length);
  $('panelAddons').innerHTML = `
    <div class="group">
      <div class="group-head"><h3>ของเสริมของสินค้าชิ้นนี้</h3></div>
      <p class="group-note">ลูกค้ากดเปิด/ปิดได้เอง เลือกพร้อมกันหลายอย่างได้ ราคาจะบวกเพิ่มจากราคาสินค้า${
        (draft.colors || []).length
          ? ' — สินค้าชิ้นนี้มีสีให้เลือก ถ้าของเสริมมีเฉพาะบางสี ให้ไปใส่ในการ์ด “ราคาและตัวเลือก” แทน'
          : ''}</p>
      ${addonsEditorHtml(draft.addons, 'addons', 'add-addon')}
      ${usedOnColors ? '<p class="field-hint">หมายเหตุ: ตอนนี้มีของเสริมที่ผูกกับสีอยู่แล้วในการ์ด “ราคาและตัวเลือก”</p>' : ''}
    </div>`;
}

/* ───────────────── ผูกค่าจากช่องกรอกเข้ากับ draft ───────────────── */

// ตัวเลือกตัวกรองขนาดต่อ "คู่ผสม" — ค่าว่าง = อัตโนมัติ (หน้าร้านเดาจากคำว่า "ใส่เงิน" ในชื่อแบบ เหมือนเดิม)
// ตัวเลือก "ตัวกรองขนาด" ของแต่ละคู่ผสม ตามหมวดของสินค้า (+ ค่าเดิมที่ตั้งไว้แล้วแต่ไม่อยู่ในหมวด จะมีหมายเหตุกำกับ)
function comboTagChoices(cat, current){
  const auto = ['', cat === 'ช่อดอกไม้' ? 'อัตโนมัติ (ตามชื่อ)' : 'ไม่กำหนด'];
  return [auto, ...sizeChoicesFor(current ? [current] : [], cat).map(t => [t, sizeTagLabel(cat, t)])];
}

function onDraftInput(e){
  const el = e.target;
  if(!draft) return;

  if(el.dataset.cmulti){
    const combo = comboList(draft.options)[+el.dataset.ci];
    const vr = variantFor(combo);
    if(!vr) return;
    const k = el.dataset.cmulti, val = el.dataset.val;
    const arr = Array.isArray(vr[k]) ? vr[k].slice() : [];
    const i = arr.indexOf(val);
    if(el.checked && i < 0) arr.push(val);
    if(!el.checked && i >= 0) arr.splice(i, 1);
    if(arr.length) vr[k] = arr; else delete vr[k];
    const chip = el.closest('.chip-opt'); if(chip) chip.classList.toggle('is-on', el.checked);
    return;
  }

  if(el.dataset.multi){
    const k = el.dataset.multi, v = el.dataset.val;
    const arr = Array.isArray(draft[k]) ? draft[k].slice() : [];
    const i = arr.indexOf(v);
    if(el.checked && i < 0) arr.push(v);
    if(!el.checked && i >= 0) arr.splice(i, 1);
    draft[k] = arr;
    const chip = el.closest('.chip-opt'); if(chip) chip.classList.toggle('is-on', el.checked);
    const mnu = el.closest('details.size-menu');
    if(mnu){
      const sum = mnu.querySelector('summary');
      const txt = [...mnu.querySelectorAll('input[data-multi]')].filter(i => i.checked).map(i => i.dataset.val).join(', ');
      if(sum) sum.textContent = txt || sum.dataset.ph || '';
    }
    return;
  }

  if(el.dataset.bind){
    const type = el.dataset.type;
    let val;
    if(type === 'bool') val = el.checked;
    else if(type === 'number') val = num(el.value);
    else val = el.value;
    setPath(draft, el.dataset.bind, val);
    if(el.dataset.bind === 'flowerType') draft._noFlower = !!el.selectedOptions[0]?.hasAttribute('data-no-flower');
    if(el.dataset.bind.startsWith('_ship.')){ updateShipSummary(); return; }

    // เปลี่ยนหมวด → ตัวเลือกขนาดเปลี่ยนตาม ต้องวาดแผงข้าง/การ์ดราคาใหม่ และเตือนถ้ามีค่าเดิมที่ไม่เข้าหมวดใหม่
    if(el.dataset.bind === 'cat'){
      renderMainPanel();
      renderPricePanel();
      const bad = offListSizeTags(draft);
      if(bad.length) toast(`ค่าขนาด “${bad.join(', ')}” ไม่อยู่ในตัวกรองของหมวด ${val} กรุณาเลือกใหม่`, true);
      return;
    }

    // อัปเดตรูปตัวอย่างข้างช่องทันทีโดยไม่ต้องวาดใหม่ทั้งแท็บ (ไม่งั้นเคอร์เซอร์จะเด้ง)
    if(/(^|\.)image$|(^|\.)images\.\d+$/.test(el.dataset.bind)){
      const box = el.closest('.img-field') || el.closest('.img-list-row');
      const img = box && box.querySelector('img, .img-preview');
      if(img && img.tagName === 'IMG'){
        img.classList.remove('is-missing');
        if(el.value) img.src = el.value; else img.removeAttribute('src');
      }
    }
    return;
  }

  if(el.dataset.comboPrice != null){
    const combo = comboList(draft.options)[+el.dataset.comboPrice];
    const v = variantFor(combo);
    if(v){ v.price = num(el.value); refreshComboSub(el); }
    return;
  }

  if(el.dataset.comboReady != null){
    const combo = comboList(draft.options)[+el.dataset.comboReady];
    const v = variantFor(combo);
    if(v){ v.ready = el.checked; refreshComboSub(el); }
    return;
  }

  if(el.dataset.comboTag != null){
    const combo = comboList(draft.options)[+el.dataset.comboTag];
    const v = variantFor(combo);
    if(v){ if(el.value) v.tag = el.value; else delete v.tag; refreshComboSub(el); }
  }
}

/* ───────────────── ปุ่มทำทุกแถวทีเดียว (ตัวแปร) ───────────────── */
function bulkReady(){
  const vs = (draft && draft.variants) || [];
  if(!vs.length){ toast('ยังไม่มีแบบที่เปิดขาย', true); return; }
  const allOn = vs.every(v => v.ready);
  vs.forEach(v => { v.ready = !allOn; });
  renderPricePanel();
  toast(allOn ? 'เอาพร้อมส่งออกจากทุกแถวแล้ว' : 'ติ๊กพร้อมส่งทุกแถวแล้ว');
}
async function bulkPrice(){
  const inp = $('bulkPrice');
  const p = num(inp && inp.value);
  if(!(p > 0)){ toast('ใส่ราคาในช่องก่อน แล้วกดอีกครั้ง', true); if(inp) inp.focus(); return; }
  const vs = (draft && draft.variants) || [];
  if(!vs.length){ toast('ยังไม่มีแบบที่เปิดขาย', true); return; }
  const diff = vs.filter(v => num(v.price) > 0 && num(v.price) !== p).length;
  if(diff){
    const ok = await askConfirm('ตั้งราคาเท่ากันทุกแถว', `${diff} แถวมีราคาอยู่แล้ว จะถูกเปลี่ยนเป็น ${p} บาท ทำต่อไหม`, 'เปลี่ยนราคา');
    if(!ok) return;
  }
  vs.forEach(v => { v.price = p; });
  renderPricePanel();
  updateSummaries();
  toast(`ตั้งราคา ${p} บาท ให้ ${vs.length} แถวแล้ว`);
}

/* ───────────────── ปุ่มต่างๆ ในตัวแก้ไข ───────────────── */

function onDraftClick(e){
  const btn = e.target.closest('[data-act]');
  if(!btn || !draft) return;
  const act = btn.dataset.act;
  const k = btn.dataset.k != null ? +btn.dataset.k : null;
  const path = btn.dataset.path;

  switch(act){
    case 'pick-step2': pickProductPhotos(path); return;
    case 'photo-cover': {
      const all = pdAll(), src = [...productPhotos().keys()][all.length+k];
      if(src){ pdSetAll([src,...all]); pdRefresh(); }
      return;
    }
    case 'add-var':
    case 'edit-vars':
      openVarModal();
      return;

    case 'to-options':
      convertToOptions();
      return;

    case 'clear-vars':
      clearVariables();
      return;

    case 'ready-all':
      bulkReady();
      return;

    case 'price-all':
      bulkPrice();
      return;

    case 'vimg-main': case 'vimg-left': case 'vimg-right': case 'vimg-rm':
      onVariantImgAction(act, +btn.dataset.ci, +btn.dataset.k);
      return;

    case 'pd-main': case 'pd-left': case 'pd-right': case 'pd-rm': {
      const all = pdAll(), i = +btn.dataset.k;
      if(i < 0 || i >= all.length) return;
      if(act === 'pd-main'){ all.unshift(all.splice(i, 1)[0]); }
      else if(act === 'pd-left' && i > 0){ [all[i - 1], all[i]] = [all[i], all[i - 1]]; }
      else if(act === 'pd-right' && i < all.length - 1){ [all[i + 1], all[i]] = [all[i], all[i + 1]]; }
      else if(act === 'pd-rm'){ all.splice(i, 1); }
      pdSetAll(all);
      pdRefresh();
      return;
    }
    case 'add-img': {
      const arr = getPath(draft, path) || [];
      arr.push('');
      setPath(draft, path, arr);
      if(path.startsWith('colors.') || path.startsWith('sizes.')) renderPricePanel(); else renderMediaPanel();
      return;
    }
    case 'rm-img': {
      const arr = getPath(draft, path) || [];
      arr.splice(+btn.dataset.k, 1);
      if(!arr.length) setPath(draft, path, undefined);
      if(path.startsWith('colors.') || path.startsWith('sizes.')) renderPricePanel(); else renderMediaPanel();
      return;
    }

    case 'add-color':
      draft.colors = draft.colors || [];
      draft.colors.push({ name:'', image:'' });
      renderPricePanel();
      return;
    case 'rm-color':
      draft.colors.splice(k, 1);
      if(!draft.colors.length) delete draft.colors;
      renderMainPanel();
      renderPricePanel();
      renderAddonsPanel();
      return;
    case 'move-color': {
      const d = +btn.dataset.d, j = k + d;
      if(j < 0 || j >= draft.colors.length) return;
      [draft.colors[k], draft.colors[j]] = [draft.colors[j], draft.colors[k]];
      renderPricePanel();
      return;
    }

    case 'add-size':
      draft.sizes = draft.sizes || [];
      draft.sizes.push({ name:'', price:0, image:'' });
      renderPricePanel();
      return;
    case 'rm-size':
      draft.sizes.splice(k, 1);
      renderPricePanel();
      return;

    case 'add-addon':
      draft.addons = draft.addons || [];
      draft.addons.push({ name:'', price:0, image:'' });
      renderAddonsPanel();
      return;
    case 'color-addon':
      draft.colors[k].addons = draft.colors[k].addons || [];
      draft.colors[k].addons.push({ name:'', price:0, image:'' });
      renderPricePanel();
      return;
    case 'addon-pick': {
      const row = getPath(draft, path);
      if(!row) return;
      const src = btn.dataset.src || '';
      if(src && row.image === src) row.image = ''; // กดรูปที่เลือกอยู่ซ้ำ = ยกเลิก
      else row.image = src;
      if(path.startsWith('colors.')) renderPricePanel(); else renderAddonsPanel();
      return;
    }
    case 'rm-addon': {
      const arr = getPath(draft, path) || [];
      arr.splice(k, 1);
      if(!arr.length) setPath(draft, path, undefined);
      if(path.startsWith('colors.')) renderPricePanel(); else renderAddonsPanel();
      return;
    }
  }
}

// แปลง "สี" (ราคาเท่ากันทุกสี) หรือ "ไซซ์" ของสินค้าเดิม ให้เป็นตัวแปรแบบ options เพื่อเพิ่มตัวแปรอื่นหรือตั้งราคาแยกได้
async function convertToOptions(){
  const mode = priceMode(draft);
  const str = v => String(v ?? '').trim();
  if(mode === 'sizes'){
    const sizes = (draft.sizes || []).filter(s => str(s.name));
    if(!sizes.length){ toast('เพิ่มค่าไซซ์ก่อน', true); return; }
    draft.options = [{ name:'ไซซ์', values: sizes.map(s => str(s.name)) }];
    draft.variants = sizes.map(s => {
      const o = { match:[str(s.name)], price: num(s.price), image: s.image || '' };
      if((s.images || []).length) o.images = s.images.slice();
      if(s.tag) o.tag = s.tag;
      if(s.ready) o.ready = true;
      return o;
    });
    delete draft.sizes; delete draft.price;
  }else{
    const colors = (draft.colors || []).filter(c => str(c.name));
    if(!colors.length){ toast('เพิ่มสีก่อน', true); return; }
    const losing = colors.some(c => (c.addons || []).length);
    if(losing){
      const ok = await askConfirm('เปลี่ยนเป็นตัวเลือก', 'ของเสริมเฉพาะสีจะหายไป (ตัวเลือกเก็บของเสริมรายแถวไม่ได้ ส่วนรูปทุกรูปยังติดไปครบ) ทำต่อไหม', 'เปลี่ยน');
      if(!ok) return;
    }
    const base = num(draft.price);
    draft.options = [{ name:'สี', values: colors.map(c => str(c.name)) }];
    draft.variants = colors.map(c => {
      const o = { match:[str(c.name)], price: base, image: c.image || '' };
      if((c.images || []).length) o.images = c.images.slice();
      if(c.ready) o.ready = true;
      return o;
    });
    delete draft.colors; delete draft.price;
  }
  renderMainPanel();
  renderPricePanel();
  renderAddonsPanel();
  updateSummaries();
}

async function clearVariables(){
  const ok = await askConfirm('เลิกใช้ตัวเลือก', 'ราคา รูป และพร้อมส่งของแต่ละค่าจะหายไป สินค้ากลับไปขายราคาเดียว (ตั้งราคาในขั้นตอนที่ 3) ทำต่อไหม', 'เลิกใช้ตัวเลือก');
  if(!ok) return;
  const min = Math.min(...(draft.sizes || []).map(s => num(s.price)).filter(Boolean), Infinity);
  delete draft.sizes; delete draft.options; delete draft.variants; delete draft.pausedVariants;
  draft.price = Number.isFinite(min) ? min : 0;
  renderMainPanel();
  renderPricePanel();
  updateSummaries();
}

/* ───────────────── หน้าต่าง "สร้างตัวเลือก" ───────────────── */

let vm = null;   // { rows:[{name, values:[], orig}], hadVariants } ขณะหน้าต่างเปิดอยู่

function openVarModal(){
  const old = draft.options || [];
  vm = {
    rows: old.length
      ? old.map((o, i) => ({ name: o.name || '', values: (o.values || []).slice(), orig: i, oldVals: (o.values || []).slice(), ren: {} }))
      : [{ name:'แบบ', values:[], orig:null, oldVals:[], ren:{} }],
    dragFrom: null,
    rename: null   // { row, vi, text } ชิปที่กำลังแก้ชื่ออยู่
  };
  $('varTitle').textContent = old.length ? 'แก้ไขตัวเลือก' : 'สร้างตัวเลือก';
  $('varScrim').hidden = false;
  renderVarModal(old.length ? null : { row:0, field:'newval' });
}

function closeVarModal(){
  $('varScrim').hidden = true;
  vm = null;
}

// ชื่อเดิม (ตอนเปิดหน้าต่าง) ของค่านี้ — ใช้ย้ายราคา/รูป/พร้อมส่งตามชื่อใหม่ · null = ค่าที่เพิ่มใหม่
function varOriginOf(r, name){
  const ren = r.ren || {};
  if(Object.prototype.hasOwnProperty.call(ren, name)) return ren[name];
  if(!(r.oldVals || []).includes(name)) return null;
  // ชื่อเดิมนี้ถูกชิปอื่นที่เปลี่ยนชื่อมารับช่วงไปแล้วหรือไม่
  const claimed = Object.keys(ren).some(k => ren[k] === name && k !== name && r.values.includes(k));
  return claimed ? null : name;
}

// อ่านค่าที่ยังพิมพ์ค้างในช่องจากหน้าจอ (ชื่อตัวเลือก + ค่าที่ยังไม่ได้กด Enter)
function readVarModalInputs(){
  if(!vm) return;
  const ri = document.querySelector('#varBody [data-vm-renameinp]');
  if(ri && vm.rename) vm.rename.text = ri.value;
  document.querySelectorAll('#varBody [data-vm-name]').forEach(inp => { vm.rows[+inp.dataset.vmName].name = inp.value; });
  document.querySelectorAll('#varBody [data-vm-newval]').forEach(inp => { vm.rows[+inp.dataset.vmNewval].pending = inp.value; });
}

function renderVarModal(focus){
  $('varAddRow').hidden = false; // ยังมีสินค้าที่ใช้หลายกลุ่ม (เช่น ดอก/ช่อ/แบบ) จึงต้องเพิ่มกลุ่มได้เสมอ
  $('varBody').innerHTML = vm.rows.map((r, i) => `
    <div class="vm-row" data-vm-row="${i}">
      <span class="vm-handle" draggable="true" data-vm-handle="${i}" title="ลากเพื่อเรียงลำดับ">☰</span>
      <label class="vm-name">
        <span class="vm-label">ชื่อกลุ่ม (เช่น แบบ, สี)</span>
        <input type="text" data-vm-name="${i}" value="${esc(r.name)}" placeholder="เช่น สี, แบบ" autocomplete="off">
      </label>
      <div class="vm-vals">
        <span class="vm-label">ตัวเลือกที่ขาย (เช่น ปกติ, ใส่เงิน 10 ใบ)</span>
        <div class="vm-chips">
          ${r.values.map((v, vi) => {
            if(vm.rename && vm.rename.row === i && vm.rename.vi === vi){
              const txt = vm.rename.text != null ? vm.rename.text : v;
              return `<span class="vm-chip is-editing" data-vm-chip="${i}" data-vi="${vi}"><input type="text" class="vm-rename" data-vm-renameinp="${i}" data-vi="${vi}" value="${esc(txt)}" autocomplete="off" aria-label="แก้ชื่อ ${esc(v)}" title="Enter = ยืนยัน · Esc = ยกเลิก"></span>`;
            }
            return `<span class="vm-chip" data-vm-chip="${i}" data-vi="${vi}" title="${r.values.length > 1 ? 'ลากเพื่อเรียงลำดับ (จอสัมผัส: กดค้างแล้วลาก) · ' : ''}ดับเบิลคลิกเพื่อแก้ชื่อ"><span class="vm-chip-txt">${esc(v)}</span><button type="button" class="vm-edit" data-vm-editval="${i}" data-vi="${vi}" aria-label="แก้ชื่อ ${esc(v)}" title="แก้ชื่อ">✎</button><button type="button" data-vm-rmval="${i}" data-vi="${vi}" aria-label="ลบ ${esc(v)}">✕</button></span>`;
          }).join('')}
        </div>
        <input type="text" class="vm-newval" data-vm-newval="${i}" value="${esc(r.pending || '')}" placeholder="${r.values.length ? '' : 'ค่าตัวเลือก'}" autocomplete="off">
        <small>กด Enter เพื่อเพิ่มค่า</small>
      </div>
      <button type="button" class="vm-del" data-vm-delrow="${i}" title="ลบตัวเลือกนี้" ${vm.rows.length === 1 ? 'disabled' : ''}>🗑</button>
    </div>`).join('');
  refreshVarModal();
  if(vm.rename){
    const ri = $('varBody').querySelector('[data-vm-renameinp]');
    if(ri){ ri.focus(); if(vm.rename.fresh){ ri.select(); vm.rename.fresh = false; } }
  }else if(focus){
    const sel = focus.field === 'name' ? `[data-vm-name="${focus.row}"]` : `[data-vm-newval="${focus.row}"]`;
    const el = $('varBody').querySelector(sel);
    if(el) el.focus();
  }
}

// ตัวเลือกที่สมบูรณ์ (รวมค่าที่พิมพ์ค้างไว้แต่ยังไม่ได้กด Enter) + ปัญหาที่ทำให้ยังบันทึกไม่ได้
function collectVarModal(){
  readVarModalInputs();
  const rows = vm.rows.map((r, i) => {
    const pending = r.pending;
    const values = r.values.slice();
    const p = String(pending || '').trim();
    if(p && !values.includes(p)) values.push(p);
    return { name: r.name.trim(), values, orig: r.orig, oldVals: r.oldVals || [], ren: r.ren || {} };
  });
  const filled = rows.filter(r => r.name || r.values.length);
  let problem = '';
  if(!filled.length) problem = 'ใส่ชื่อและค่าตัวเลือกอย่างน้อย 1 อย่าง';
  else{
    const noName = filled.find(r => !r.name);
    const noVals = filled.find(r => !r.values.length);
    const names = filled.map(r => r.name);
    if(noName) problem = 'มีตัวเลือกที่ยังไม่ได้ตั้งชื่อ';
    else if(noVals) problem = `ตัวเลือก “${noVals.name}” ยังไม่มีค่า`;
    else if(new Set(names).size !== names.length) problem = 'ชื่อตัวเลือกซ้ำกัน';
  }
  return { rows: filled, problem };
}

function refreshVarModal(){
  const { problem } = collectVarModal();
  $('varSave').disabled = !!problem;
  $('varHint').textContent = problem && vm.rows.some(r => r.name || r.values.length) ? problem : '';
}

// แก้ชื่อค่า (ชิป) — เริ่มแก้ / ยืนยัน / ยกเลิก
function startRenameVal(i, vi){
  if(!vm) return;
  if(vm.rename && !commitRename()) return;
  readVarModalInputs();
  vm.rename = { row:i, vi, text:vm.rows[i].values[vi], fresh:true };
  renderVarModal();
}
function cancelRename(){
  if(!vm || !vm.rename) return;
  readVarModalInputs();
  vm.rename = null;
  renderVarModal();
}
// คืน true เมื่อปิดโหมดแก้ชื่อได้ (แก้สำเร็จ/ไม่เปลี่ยน) · false เมื่อชื่อไม่ผ่าน (ยังค้างอยู่ในช่อง)
function commitRename(fromBlur){
  if(!vm || !vm.rename) return true;
  readVarModalInputs();
  const { row, vi } = vm.rename;
  const r = vm.rows[row];
  const oldName = r.values[vi];
  const nv = String(vm.rename.text == null ? oldName : vm.rename.text).trim();
  let err = '';
  if(!nv) err = 'ชื่อค่าว่างไม่ได้';
  else if(nv !== oldName && r.values.includes(nv)) err = 'มีค่านี้อยู่แล้วในกลุ่มเดียวกัน';
  if(err){
    toast(err, true);
    if(fromBlur){ vm.rename = null; renderVarModal(); return true; }
    const ri = $('varBody').querySelector('[data-vm-renameinp]');
    if(ri) ri.focus();
    return false;
  }
  if(nv !== oldName){
    const origin = varOriginOf(r, oldName);
    r.ren = r.ren || {};
    delete r.ren[oldName];
    r.ren[nv] = origin;
    r.values[vi] = nv;
  }
  vm.rename = null;
  renderVarModal();
  return true;
}

function addVarValue(i){
  const inp = $('varBody').querySelector(`[data-vm-newval="${i}"]`);
  const v = inp.value.trim();
  if(!v) return;
  if(vm.rows[i].values.includes(v)){ toast('มีค่านี้อยู่แล้ว', true); return; }
  readVarModalInputs();
  vm.rows[i].values.push(v);
  vm.rows[i].pending = '';
  renderVarModal({ row:i, field:'val' });
}

async function saveVarModal(){
  const { rows, problem } = collectVarModal();
  if(problem) return;
  const old = draft.options || [];
  const paused = new Set(draft.pausedVariants || []);
  const oldVariants = [...(draft.variants || []), ...paused];

  // แถวราคา/รูป/พร้อมส่งเดิม เก็บไว้ได้ก็ต่อเมื่อจำนวนตัวเลือกเท่าเดิม (แค่สลับลำดับ/เพิ่มลบค่าได้)
  let kept = [];
  const sameShape = rows.length === old.length && rows.every(r => r.orig != null) && new Set(rows.map(r => r.orig)).size === rows.length;
  if(sameShape){
    // ชื่อเดิม → ชื่อใหม่ ของแต่ละตัวเลือก (รองรับการแก้ชื่อค่า ราคา/รูป/พร้อมส่งจะตามไปกับชื่อใหม่)
    const toNew = rows.map(r => {
      const m = new Map();
      r.values.forEach(val => { const o = varOriginOf(r, val); if(o != null) m.set(o, val); });
      return m;
    });
    kept = oldVariants
      .filter(v => (v.match || []).length === old.length && rows.every((r, i) => toNew[i].has(v.match[r.orig])))
      .map(v => Object.assign({}, v, { _paused: paused.has(v), match: rows.map((r, i) => toNew[i].get(v.match[r.orig])) }));
  }
  const lost = oldVariants.length - kept.length;
  if(lost > 0){
    const ok = await askConfirm('ยืนยันการแก้ไขตัวเลือก', `การเปลี่ยนนี้ทำให้ราคา/รูป/พร้อมส่งของ ${lost} แบบเดิมหายไป ต้องตั้งใหม่ ทำต่อไหม`, 'ทำต่อ');
    if(!ok) return;
  }

  // ตัวเลือกเดียว: ทุกค่าคือแถวขายอยู่แล้ว สร้างแถวให้ครบเลย (ไม่ต้องติ๊ก "ขาย" ทีละแถว)
  if(rows.length === 1){
    rows[0].values.forEach(val => {
      if(!kept.some(v => v.match[0] === val)) kept.push({ match:[val], price:0, image:'' });
    });
    kept.sort((x, y) => rows[0].values.indexOf(x.match[0]) - rows[0].values.indexOf(y.match[0]));
  }

  draft.options = rows.map(r => ({ name: r.name, values: r.values }));
  draft.variants = kept.filter(v => !v._paused);
  draft.pausedVariants = kept.filter(v => v._paused);
  kept.forEach(v => delete v._paused);
  delete draft.sizes;
  delete draft.price;
  closeVarModal();
  renderMainPanel();
  renderPricePanel();
  updateSummaries();
}

$('varBody').addEventListener('input', e => { if(e.target.dataset.vmName != null || e.target.dataset.vmNewval != null) refreshVarModal(); });
$('varBody').addEventListener('keydown', e => {
  const t = e.target;
  if(t.dataset.vmNewval != null){
    if(e.key === 'Enter'){ e.preventDefault(); addVarValue(+t.dataset.vmNewval); }
    // กด Backspace ในช่องว่าง = ลบค่าสุดท้ายของแถวนั้น
    if(e.key === 'Backspace' && !t.value){
      const i = +t.dataset.vmNewval;
      if(vm.rows[i].values.length){ readVarModalInputs(); vm.rows[i].values.pop(); renderVarModal({ row:i, field:'val' }); }
    }
  }else if(t.dataset.vmRenameinp != null){
    if(e.key === 'Enter'){ e.preventDefault(); e.stopPropagation(); commitRename(); }
    else if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); cancelRename(); }
  }else if(t.dataset.vmName != null && e.key === 'Enter'){
    e.preventDefault();
    const nv = $('varBody').querySelector(`[data-vm-newval="${t.dataset.vmName}"]`);
    if(nv) nv.focus();
  }
});
$('varBody').addEventListener('click', e => {
  const ed = e.target.closest('[data-vm-editval]');
  if(ed){ startRenameVal(+ed.dataset.vmEditval, +ed.dataset.vi); return; }
  const rm = e.target.closest('[data-vm-rmval]');
  if(rm){
    readVarModalInputs();
    const i = +rm.dataset.vmRmval;
    vm.rows[i].values.splice(+rm.dataset.vi, 1);
    renderVarModal({ row:i, field:'val' });
    return;
  }
  const del = e.target.closest('[data-vm-delrow]');
  if(del && vm.rows.length > 1){
    readVarModalInputs();
    vm.rows.splice(+del.dataset.vmDelrow, 1);
    renderVarModal();
  }
});
$('varBody').addEventListener('dblclick', e => {
  if(e.target.closest('button') || e.target.closest('input')) return;
  const chip = e.target.closest('.vm-chip[data-vm-chip]');
  if(chip) startRenameVal(+chip.dataset.vmChip, +chip.dataset.vi);
});
// คลิกที่อื่นระหว่างแก้ชื่อ = ยืนยันชื่อที่พิมพ์ (ถ้าไม่ผ่านจะยกเลิกการแก้)
$('varBody').addEventListener('focusout', e => {
  if(e.target.dataset && e.target.dataset.vmRenameinp != null) setTimeout(() => commitRename(true), 0);
});
// ลากเรียงลำดับตัวเลือก (ใช้ที่จับ ☰)
$('varBody').addEventListener('dragstart', e => {
  const h = e.target.closest('[data-vm-handle]');
  if(!h) return;
  vm.dragFrom = +h.dataset.vmHandle;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(vm.dragFrom));
  const row = h.closest('.vm-row');
  if(row && e.dataTransfer.setDragImage) e.dataTransfer.setDragImage(row, 20, 20);
  row.classList.add('is-dragging');
});
$('varBody').addEventListener('dragend', () => { document.querySelectorAll('.vm-row.is-dragging,.vm-row.is-over').forEach(r => r.classList.remove('is-dragging', 'is-over')); });
$('varBody').addEventListener('dragover', e => {
  if(!vm || vm.dragFrom == null) return;
  const row = e.target.closest('.vm-row');
  if(!row) return;
  e.preventDefault();
  document.querySelectorAll('.vm-row.is-over').forEach(r => r.classList.remove('is-over'));
  row.classList.add('is-over');
});
$('varBody').addEventListener('drop', e => {
  if(!vm || vm.dragFrom == null) return;
  const row = e.target.closest('.vm-row');
  if(!row) return;
  e.preventDefault();
  readVarModalInputs();
  const from = vm.dragFrom, to = +row.dataset.vmRow;
  vm.dragFrom = null;
  if(from === to) { renderVarModal(); return; }
  const [moved] = vm.rows.splice(from, 1);
  vm.rows.splice(to, 0, moved);
  renderVarModal();
});

// ลากเรียงลำดับ "ค่า" (ชิป) ภายในตัวเลือกเดียวกัน — เมาส์ลากได้เลย · จอสัมผัสกดค้างแล้วลาก
(function(){
  const body = $('varBody');
  let drag = null;
  const MARKS = ['is-dragging', 'is-over-before', 'is-over-after'];
  function clearMarks(){ body.querySelectorAll('.vm-chip.is-dragging,.vm-chip.is-over-before,.vm-chip.is-over-after').forEach(c => c.classList.remove(...MARKS)); }
  function endDrag(){
    if(drag && drag.timer) clearTimeout(drag.timer);
    clearMarks();
    document.body.classList.remove('vm-chip-dragging');
    drag = null;
  }
  function startDrag(){
    if(!drag || drag.active) return;
    drag.active = true;
    drag.chip.classList.add('is-dragging');
    document.body.classList.add('vm-chip-dragging');
    try{ drag.chip.setPointerCapture(drag.id); }catch(_){}
  }
  function targetAt(x, y){
    const el = document.elementFromPoint(x, y);
    const chip = el && el.closest ? el.closest('.vm-chip[data-vm-chip]') : null;
    if(!chip || +chip.dataset.vmChip !== drag.row) return null;
    const r = chip.getBoundingClientRect();
    return { vi: +chip.dataset.vi, after: x > r.left + r.width / 2, chip };
  }
  body.addEventListener('pointerdown', e => {
    if(!vm) return;
    const chip = e.target.closest('.vm-chip[data-vm-chip]');
    if(!chip || e.target.closest('button') || e.target.closest('input')) return;
    if(e.pointerType === 'mouse' && e.button !== 0) return;
    const row = +chip.dataset.vmChip;
    if(vm.rows[row].values.length < 2) return;
    drag = { row, vi: +chip.dataset.vi, chip, id: e.pointerId, x: e.clientX, y: e.clientY,
             touch: e.pointerType !== 'mouse', active: false, timer: null, target: null };
    if(drag.touch) drag.timer = setTimeout(startDrag, 350);
  });
  document.addEventListener('pointermove', e => {
    if(!drag || e.pointerId !== drag.id) return;
    const moved = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
    if(!drag.active){
      if(drag.touch){ if(moved > 8) endDrag(); return; }   // ขยับก่อนกดค้างครบเวลา = ไม่ใช่การลาก
      if(moved < 4) return;
      startDrag();
    }
    e.preventDefault();
    clearMarks();
    drag.chip.classList.add('is-dragging');
    const t = targetAt(e.clientX, e.clientY);
    drag.target = t;
    if(t && t.vi !== drag.vi) t.chip.classList.add(t.after ? 'is-over-after' : 'is-over-before');
  });
  document.addEventListener('pointerup', e => {
    if(!drag || e.pointerId !== drag.id) return;
    const d = drag, wasActive = d.active, t = d.target;
    endDrag();
    if(!wasActive || !t || !vm) return;
    let to = t.vi + (t.after ? 1 : 0);
    if(to > d.vi) to--;
    if(to === d.vi) return;
    readVarModalInputs();
    const vals = vm.rows[d.row].values;
    const [moved] = vals.splice(d.vi, 1);
    vals.splice(to, 0, moved);
    renderVarModal();
  });
  document.addEventListener('pointercancel', e => { if(drag && e.pointerId === drag.id) endDrag(); });
  // ไม่ให้เลือกข้อความ/เปิดเมนูค้างตอนกดค้างบนชิป
  body.addEventListener('contextmenu', e => { if(drag && drag.active) e.preventDefault(); });
})();

$('varAddRow').addEventListener('click', () => {
  readVarModalInputs();
  vm.rows.push({ name:'', values:[], orig:null, oldVals:[], ren:{} });
  renderVarModal({ row: vm.rows.length - 1, field:'name' });
  const body = $('varBody'); body.scrollTop = body.scrollHeight;
});
$('varCancel').addEventListener('click', closeVarModal);
$('varSave').addEventListener('click', saveVarModal);
$('varScrim').addEventListener('mousedown', e => { if(e.target === $('varScrim')) closeVarModal(); });

/* ───────────────── หน้าต่าง "รูปเพิ่มเติม" ของแต่ละแถวตัวแปร ───────────────── */

let im = null;   // { v: แถวที่กำลังแก้, list: [รูปเพิ่มเติม], main }

function openImgModal(ci){
  const combo = comboList(draft.options)[ci];
  const v = variantFor(combo);
  if(!v) return;
  normalizeRowImages(v);
  im = { v, list: (v.images || []).slice(), main: v.image || '' };
  $('imgSub').textContent = combo.join(' · ');
  $('imgScrim').hidden = false;
  renderImgModal();
}

function closeImgModal(){
  $('imgScrim').hidden = true;
  im = null;
}

function renderImgModal(focusLast){
  $('imgBody').innerHTML = `
    <div class="im-main">
      <span class="vm-label">รูปหลัก</span>
      <div class="im-row">${thumbHtml(im.main, 'im-thumb')}<span class="im-path">${esc(im.main) || '— ยังไม่ได้ใส่ —'}</span></div>
    </div>
    ${pdRowDropHtml('im')}
    <span class="vm-label" style="margin-top:14px">รูปเพิ่มเติม (ลูกค้าเห็นต่อจากรูปหลัก ตามลำดับนี้)</span>
    ${im.list.length ? im.list.map((src, i) => `
      <div class="im-row">
        ${thumbHtml(src, 'im-thumb')}
        <input type="text" data-im-i="${i}" value="${esc(src)}" placeholder="images/…" autocomplete="off">
        <button type="button" class="icon-btn" data-im-main="${i}" title="ตั้งเป็นรูปหลัก (สลับกับรูปหลักเดิม)">★</button>
        <button type="button" class="icon-btn" data-im-move="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} title="เลื่อนขึ้น">↑</button>
        <button type="button" class="icon-btn" data-im-move="${i}" data-d="1" ${i === im.list.length - 1 ? 'disabled' : ''} title="เลื่อนลง">↓</button>
        <button type="button" class="icon-btn" data-im-rm="${i}" title="ลบรูปนี้">✕</button>
      </div>`).join('') : '<p class="field-hint" style="margin:6px 0 0">ยังไม่มีรูปเพิ่มเติม กด “เพิ่มรูป” ด้านล่าง</p>'}`;
  if(focusLast){
    const inputs = $('imgBody').querySelectorAll('[data-im-i]');
    if(inputs.length) inputs[inputs.length - 1].focus();
  }
}

function saveImgModal(){
  const list = [];
  im.list.forEach(x => { const t = String(x || '').trim(); if(t && t !== im.main && !list.includes(t)) list.push(t); });
  if(list.length) im.v.images = list; else delete im.v.images;
  if(im.mainChanged) im.v.image = im.main;
  closeImgModal();
  renderPricePanel();
  updateSummaries();
}

$('imgBody').addEventListener('input', e => {
  if(e.target.dataset.imI == null) return;
  im.list[+e.target.dataset.imI] = e.target.value;
  // อัปเดตรูปตัวอย่างข้างช่อง (ไม่วาดใหม่ทั้งหน้าต่าง กันเสียตำแหน่งที่พิมพ์)
  const th = e.target.previousElementSibling;
  if(th && th.tagName === 'IMG'){ if(e.target.value.trim()){ th.classList.remove('is-missing'); th.src = e.target.value.trim(); } else { th.removeAttribute('src'); th.classList.add('is-missing'); } }
});
$('imgBody').addEventListener('click', e => {
  const rm = e.target.closest('[data-im-rm]');
  if(rm){ im.list.splice(+rm.dataset.imRm, 1); renderImgModal(); return; }
  const mn = e.target.closest('[data-im-main]');
  if(mn){
    const i = +mn.dataset.imMain, t = String(im.list[i] || '').trim();
    if(!t) return;
    if(String(im.main || '').trim()) im.list[i] = im.main; else im.list.splice(i, 1);
    im.main = t; im.mainChanged = true;
    renderImgModal(); return;
  }
  const mv = e.target.closest('[data-im-move]');
  if(mv){
    const i = +mv.dataset.imMove, j = i + +mv.dataset.d;
    if(j < 0 || j >= im.list.length) return;
    [im.list[i], im.list[j]] = [im.list[j], im.list[i]];
    renderImgModal();
  }
});
$('imgBody').addEventListener('keydown', e => {
  if(e.key === 'Enter' && e.target.dataset.imI != null){ e.preventDefault(); $('imgAddRow').click(); }
});
$('imgAddRow').addEventListener('click', () => { im.list.push(''); renderImgModal(true); });
$('imgCancel').addEventListener('click', closeImgModal);
$('imgSave').addEventListener('click', saveImgModal);
$('imgScrim').addEventListener('mousedown', e => { if(e.target === $('imgScrim')) closeImgModal(); });

// ติ๊ก/เอาออกใน dropdown "ขนาด/ป้ายกำกับ" ระดับสินค้า — เก็บเป็น array เรียงตามลำดับตัวเลือก (cleanProduct จะย่อเป็น string ถ้ามีค่าเดียว)
function onSizeTagToggle(){
  if(!draft) return;
  const menu = $('sizeMenu');
  if(!menu) return;
  const picked = [...menu.querySelectorAll('input[data-size-tag]')].filter(i => i.checked).map(i => i.value);
  draft.size = picked;
  const sum = $('sizeSummary');
  if(sum) sum.textContent = picked.join(', ') || 'เลือกขนาด/ป้ายกำกับ';
}

function onComboToggle(e){
  const el = e.target;
  if(!draft || el.dataset.act !== 'toggle-combo') return;
  const ci = +el.dataset.ci;
  const combo = comboList(draft.options)[ci];
  draft.variants = draft.variants || [];
  if(el.checked){
    const saved = (draft.pausedVariants || []).find(v => comboKey(v.match) === comboKey(combo));
    if(!variantFor(combo)) draft.variants.push(saved || { match: combo.slice(), price: 0, image:'' });
    if(saved) draft.pausedVariants = draft.pausedVariants.filter(v => v !== saved);
    vOpen.add(comboKey(combo));
  } else {
    const existing = variantFor(combo);
    if(existing) (draft.pausedVariants ||= []).push(existing);
    draft.variants = draft.variants.filter(v => v !== existing);
    vOpen.delete(comboKey(combo));
  }
  // วาดรายการใหม่ (ลำดับแถวในข้อมูลเปลี่ยน ช่องลากรูปต้องอิงตำแหน่งใหม่) แล้วพาเคอร์เซอร์ไปที่ช่องราคาของแถวนั้น
  renderPricePanel();
  if(el.checked){
    const price = document.querySelector(`#panelPrice .combo-item[data-ci="${ci}"] .vrow-price`);
    if(price) price.focus();
  }
}

// รูปของแบบ (ตัวแปร) ในรายละเอียดที่กางออก: ตั้งรูปหลัก · เลื่อน · เอาออก
function onVariantImgAction(act, ci, k){
  const v = variantFor(comboList(draft.options)[ci]);
  if(!v) return;
  const all = imgsOf(v);
  if(k < 0 || k >= all.length) return;
  if(act === 'vimg-main') all.unshift(all.splice(k, 1)[0]);
  else if(act === 'vimg-left' && k > 0) [all[k - 1], all[k]] = [all[k], all[k - 1]];
  else if(act === 'vimg-right' && k < all.length - 1) [all[k + 1], all[k]] = [all[k], all[k + 1]];
  else if(act === 'vimg-rm') all.splice(k, 1);
  v.image = all[0] || '';
  if(all.length > 1) v.images = all.slice(1); else delete v.images;
  renderPricePanel();
  updateSummaries();
}

/* ───────────────── ตรวจสอบและบันทึกสินค้า ───────────────── */

function validateProduct(draft, draftIndex){
  const id = String(draft.id || '').trim();
  if(!id) return 'ใส่รหัสสินค้าก่อน';
  if(/[\s/\\#?]/.test(id)) return 'รหัสสินค้าห้ามมีช่องว่างหรืออักขระพิเศษ';
  const clash = catalog.findIndex((p, i) => i !== draftIndex && p.id === id);
  if(clash >= 0) return `รหัส ${id} ซ้ำกับ “${catalog[clash].name || catalog[clash].id}”`;
  if(!String(draft.name || '').trim()) return 'ใส่ชื่อสินค้าก่อน';
  if(!String(draft.cat || '').trim()) return 'เลือกหมวดหมู่ก่อน';

  const mode = priceMode(draft);
  if(mode === 'single' && num(draft.price) <= 0) return 'ใส่ราคาก่อน';
  if(mode === 'sizes'){
    const sizes = draft.sizes || [];
    if(!sizes.length) return 'เพิ่มไซซ์อย่างน้อย 1 รายการ หรือเปลี่ยนไปใช้ราคาเดียว';
    if(sizes.some(s => !String(s.name || '').trim())) return 'ตั้งชื่อไซซ์ให้ครบทุกรายการ';
    if(sizes.some(s => num(s.price) <= 0)) return 'ใส่ราคาให้ครบทุกไซซ์';
  }
  if(mode === 'options'){
    const options = draft.options || [];
    if(!options.length) return 'เพิ่มตัวเลือกอย่างน้อย 1 อย่าง เช่น ปกติ';
    if(options.some(o => !String(o.name || '').trim())) return 'ตั้งชื่อชั้นตัวเลือกให้ครบ';
    if(options.some(o => !(o.values || []).length)) return 'ทุกชั้นต้องมีค่าให้เลือกอย่างน้อย 1 ค่า';
    const vs = draft.variants || [];
    if(!vs.length) return 'ติ๊กคู่ผสมที่เปิดขายอย่างน้อย 1 คู่';
    if(vs.some(v => num(v.price) <= 0)) return 'ใส่ราคาให้ครบทุกคู่ผสมที่เปิดขาย';
  }

  const addons = [...(draft.addons || []), ...(draft.colors || []).flatMap(c => c.addons || [])];
  if(addons.some(a => !String(a.name || '').trim())) return 'ตั้งชื่อของเสริมให้ครบทุกรายการ';
  if((draft.colors || []).some(c => !String(c.name || '').trim())) return 'ตั้งชื่อสีให้ครบทุกรายการ';

  return null;
}

/* ตัดช่องว่างและฟิลด์ว่างทิ้ง เพื่อให้ข้อมูลหน้าตาเหมือนรูปแบบเดิมเป๊ะ */
function cleanProduct(p){
  const out = {};
  const str = v => String(v ?? '').trim();

  out.id = str(p.id);
  out.cat = str(p.cat);
  if(str(p.flowerType)) out.flowerType = str(p.flowerType);
  { // โอกาสพิเศษ / โทนสี: เก็บเป็น array เฉพาะที่มีค่า (ไม่มี = ไม่ใส่ฟิลด์ ไฟล์สินค้าเดิมไม่เปลี่ยน)
    const tg = a => [...new Set((Array.isArray(a) ? a : []).map(str).filter(Boolean))];
    const oc = tg(p.occasions), tn = tg(p.tones);
    if(oc.length) out.occasions = oc;
    if(tn.length) out.tones = tn;
  }
  // ช่อง "ขนาด/ป้ายกำกับ" พิมพ์ได้หลายค่าคั่นด้วยจุลภาค (เช่น "กลาง, ใส่เงิน") — เก็บเป็น array ถ้ามี
  // มากกว่า 1 ค่า หรือเก็บเป็น string เดี่ยวเหมือนเดิมถ้ามีค่าเดียว (ไม่เปลี่ยนหน้าตาไฟล์โดยไม่จำเป็น)
  {
    // เติมป้ายที่ตั้งไว้ในไซซ์/คู่ผสมเข้าไปด้วย ให้ขนาดระดับสินค้าไม่หลุดจากที่ตั้งรายแบบ
    const derived = derivedSizeTags(p);
    const sizeParts = (derived || sizeTagsOf(p)).flatMap(v => str(v).split(',')).map(v => v.trim()).filter(Boolean);
    const uniqueSizes = [...new Set(sizeParts)];
    if(uniqueSizes.length === 1) out.size = uniqueSizes[0];
    else if(uniqueSizes.length > 1) out.size = uniqueSizes;
  }
  out.name = str(p.name);
  if(num(p.price) > 0) out.price = num(p.price);
  if(str(p.desc)) out.desc = str(p.desc);
  if(p.ready) out.ready = true;
  if(p.hidden) out.hidden = true;
  if(num(p.sold) > 0) out.sold = Math.floor(num(p.sold));
  if(str(p.soldAt)) out.soldAt = str(p.soldAt);
  if(str(p.image)) out.image = str(p.image);

  const imgs = (p.images || []).map(str).filter(Boolean);
  if(imgs.length) out.images = imgs;

  const cleanAddons = list => (list || [])
    .filter(a => str(a.name))
    .map(a => {
      const o = { name: str(a.name), price: num(a.price) };
      if(str(a.image)) o.image = str(a.image);
      if(a.ready) o.ready = true;
      return o;
    });

  const colors = (p.colors || []).filter(c => str(c.name)).map(c => {
    const o = { name: str(c.name) };
    if(str(c.image)) o.image = str(c.image);
    const ci = (c.images || []).map(str).filter(Boolean);
    if(ci.length) o.images = ci;
    if(c.ready || (c.ready === false && (p.ready || p.sizes?.length))) o.ready = !!c.ready;
    const ca = cleanAddons(c.addons);
    if(ca.length) o.addons = ca;
    return o;
  });
  if(colors.length) out.colors = colors;

  const mode = priceMode(p);
  if(mode === 'sizes'){
    const sizes = (p.sizes || []).filter(s => str(s.name)).map(s => {
      const o = { name: str(s.name), price: num(s.price) };
      { const all = imgsOf(s); if(all.length) o.image = all[0]; if(all.length > 1) o.images = all; }
      if(str(s.tag)) o.tag = str(s.tag);
      if(s.ready || (s.ready === false && p.ready)) o.ready = !!s.ready;
      return o;
    });
    if(sizes.length){
      out.sizes = sizes;
      // ราคาเริ่มต้นบนการ์ดสินค้า = ไซซ์ที่ถูกที่สุด
      out.price = Math.min(...sizes.map(s => s.price));
    }
  }

  if(mode === 'options'){
    delete out.price;
    out.options = (p.options || [])
      .filter(o => str(o.name) && (o.values || []).length)
      .map(o => ({ name: str(o.name), values: o.values.map(str).filter(Boolean) }));
    out.variants = (p.variants || []).filter(v => (v.match || []).length === out.options.length).map(v => {
      const o = { match: (v.match || []).map(str), price: num(v.price) };
      { const all = imgsOf(v).map(s => String(s).replace(/\\/g, '/')); if(all.length) o.image = all[0]; if(all.length > 1) o.images = all; }
      if(str(v.tag)) o.tag = str(v.tag);
      { const tg = a => [...new Set((Array.isArray(a) ? a : []).map(str).filter(Boolean))];
        const vt = tg(v.tones), vo = tg(v.occasions);
        if(vt.length) o.tones = vt;
        if(vo.length) o.occasions = vo; }
      if(v.ready) o.ready = true;
      return o;
    });
    if(!out.variants.length || !out.variants.every(v => v.ready)) delete out.ready;
    // The storefront reads only variants. Keep inactive combinations separate for reopening.
    if(p.pausedVariants?.length) out.pausedVariants = clone(p.pausedVariants);
  }

  const addons = cleanAddons(p.addons);
  if(addons.length) out.addons = addons;

  return out;
}

async function saveDraft(){
  const problem = validateProduct(draft,draftIndex);
  const box = $('editorProblem');
  if(problem){
    box.textContent = problem;
    box.hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  box.hidden = true;

  const cleaned = cleanProduct(draft);
  const previous = catalog.slice();
  const oldId = draftIndex < 0 ? '' : String(catalog[draftIndex].id || '');
  if(draftIndex < 0) catalog.push(cleaned);
  else catalog[draftIndex] = cleaned;

  renderList();
  const shipIn = draft._ship || { fee: '', note: '' };
  const ok = await saveCatalog(draftIndex < 0 ? 'เพิ่มสินค้าแล้ว' : 'บันทึกการแก้ไขแล้ว');
  if(!ok){ catalog = previous; renderList(); return; }
  let shippingSaved = true;
  if(ok){
    // ค่าส่ง (ข้อมูลภายใน) — ย้ายคีย์ตามถ้าเปลี่ยนรหัสสินค้า แล้วเขียนเฉพาะเมื่อมีอะไรเปลี่ยนจริง
    {
      const before = JSON.stringify(shipFees);
      if(oldId && oldId !== cleaned.id) delete shipFees[oldId];
      const feeTxt = String(shipIn.fee ?? '').trim();
      const noteTxt = String(shipIn.note ?? '').trim();
      // The same private entry stores non-shipping choices needed when reopening a product.
      if(!draft._delivery && feeTxt === '' && !noteTxt && !draft._noFlower && !draft._noAddons) delete shipFees[cleaned.id];
      else{
        const entry = {};
        if(draft._delivery) entry.method = draft._delivery;
        if(draft._noFlower) entry.noFlower = true;
        if(draft._noAddons) entry.noAddons = true;
        if(feeTxt !== '' && Number.isFinite(Number(feeTxt)) && Number(feeTxt) >= 0) entry.fee = Number(feeTxt);
        if(noteTxt) entry.note = noteTxt;
        shipFees[cleaned.id] = entry;
      }
      if(JSON.stringify(shipFees) !== before){
        const prev = JSON.parse(before);
        if(!(await persistShipFees())){ shipFees = prev; shippingSaved = false; }
        renderList();
      }
    }
    // เปลี่ยนรหัสสินค้า → ย้ายป้ายรูปรีวิวตามไปด้วย ไม่งั้นรีวิวจะหลุดจากสินค้านี้
    if(oldId && cleaned.id !== oldId && Object.values(reviewTags).some(ids => ids.includes(oldId))){
      const next = clone(reviewTags);
      Object.keys(next).forEach(k => { next[k] = next[k].map(id => id === oldId ? cleaned.id : id); });
      await persistReviewTags(next);
    }
    productFlow.afterSave(shippingSaved, cleaned);
    closeEditor();
    // รูปที่เอาออกจากสินค้านี้ → ส่งกลับคลังรูปให้เอง (ทำเบื้องหลัง ไม่ต้องรอ)
    if(sbOn()) sbSweepUnused([pdSlug(oldId), pdSlug(cleaned.id)]).then(sbSweepToast).catch(() => {});
  }
}

/* ───────────────── นำเข้า / สำรองข้อมูล ───────────────── */

async function importFromFile(file){
  let list;
  try{
    list = JSON.parse(await file.text());
  } catch(err){
    toast('อ่านไฟล์ไม่ได้ ไฟล์อาจไม่ใช่ JSON ที่ถูกต้อง', true);
    return;
  }
  if(!Array.isArray(list) || !list.length){
    toast('ไฟล์นี้ไม่ใช่รายการสินค้า', true);
    return;
  }
  if(!list.every(p => p && typeof p === 'object' && p.id)){
    toast('ไฟล์นี้มีรายการที่ไม่มีรหัสสินค้า ยังนำเข้าไม่ได้', true);
    return;
  }

  const ok = await askConfirm(
    'นำเข้าสินค้า',
    `ไฟล์นี้มีสินค้า ${list.length} รายการ จะเขียนทับข้อมูลสินค้าทั้งหมดที่มีอยู่ตอนนี้ (${catalog.length} รายการ)`,
    'นำเข้าและเขียนทับ',
    'ยืนยัน');
  if(!ok) return;

  selected.clear();
  catalog = list;
  renderList();
  await saveCatalog(`นำเข้าสินค้า ${list.length} รายการแล้ว`);
}

async function downloadBackup(){
  const stamp = new Date().toISOString().slice(0, 10);
  const ok = await askConfirm(
    'ดาวน์โหลดไฟล์สำรอง',
    `ไฟล์สำรองจะมีสินค้าทั้งหมด ${catalog.length} รายการ บันทึกเป็น products-${stamp}.json`,
    'ดาวน์โหลด');
  if(!ok) return;
  const blob = new Blob([JSON.stringify(catalog, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `products-${stamp}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('ดาวน์โหลดไฟล์สำรองแล้ว');
}

/* ───────────────── ภาพแคตตาล็อก (JPG 2:3) ─────────────────
   ภาพละ 1200×1800: ครึ่งบนเป็นรูปสินค้า 1:1 ครึ่งล่างเป็นแผงข้อความพื้นขาว
   สร้างทุกสี/ไซซ์/คู่ผสมของสินค้า โหลดหลายภาพรวมเป็น ZIP ภาพเดียวโหลดเป็น JPG ตรงๆ */

const POSTER = { W: 1200, H: 1800, PHOTO: 1200, PAD: 56, PINK: '#F62188', INK: '#111111', GRAY: '#5A5A5A' };
const posterConditions = () => ['ราคาไม่รวมค่าจัดส่ง', `ลูกค้านครสวรรค์นัดรับฟรี (สั่งซื้อ ${freePickupMin.toLocaleString('en-US')} ขึ้นไป)`];
// ตัดบรรทัดเองตามความหมาย (ตัวตัดคำอัตโนมัติเคยหั่นคำว่า "แอดมิน" ข้ามบรรทัด)
const POSTER_NOTE_LINES = [
  'หมายเหตุ: หากต้องการเปลี่ยนสีดอกไม้ ช่อ ริบบิ้น กระดาษรองช่อ',
  'หรือเพิ่มการ์ดอวยพร สามารถแจ้งแอดมินได้เลยค่ะ'
];

let posterBusy = false;
let posterCancel = false;
const posterImgCache = new Map();

// แตกสินค้า 1 ชิ้นเป็นรายการภาพ: คู่ผสม (variants) > ไซซ์ > สี > ภาพเดียว
function posterEntries(p){
  const txt = v => String(v ?? '').trim();
  const list = a => Array.isArray(a) ? a : [];
  const addonsOf = o => list(o && o.addons).filter(a => txt(a.name));
  const base = mainImageOf(p);
  const basePrice = num(p.price);
  let out = [];

  const vs = list(p.variants).filter(v => list(v.match).some(txt));
  const ss = list(p.sizes).filter(s => txt(s.name));
  const cs = list(p.colors).filter(c => txt(c.name));

  if(vs.length){
    out = vs.map(v => ({ parts: list(v.match).map(txt).filter(Boolean), price: num(v.price) || basePrice, image: v.image || base, addons: addonsOf(p) }));
  }else if(ss.length){
    out = ss.map(s => ({ parts: [txt(s.name)], price: num(s.price) || basePrice, image: s.image || base, addons: addonsOf(s).length ? addonsOf(s) : addonsOf(p) }));
  }else if(cs.length){
    // สินค้ามีสี: ของเสริมอยู่ที่สีนั้น (เหมือนหน้าร้าน)
    out = cs.map(c => ({ parts: [txt(c.name)], price: basePrice, image: c.image || list(c.images)[0] || base, addons: addonsOf(c) }));
  }else{
    out = [{ parts: [], price: basePrice, image: base, addons: addonsOf(p) }];
  }
  if(out.length === 1) out[0].parts = [];   // มีแบบเดียว ไม่ต้องต่อท้ายชื่อ
  return out;
}

function posterFileName(p, e, used){
  // รูปแบบ: หมวดหมู่_ชื่อสินค้า_ราคา_แบบ-สี.jpg (ช่องว่างในชื่อ " - " บีบเหลือ "-")
  const clean = s => String(s ?? '').replace(/[\\/:*?"<>|]/g, '-').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').replace(/-{2,}/g, '-').replace(/^[-\s]+|[-\s]+$/g, '');
  const bits = [
    clean(p.cat),
    clean(p.name || p.id || 'product'),
    e.price ? e.price + '฿' : '',
    e.parts.map(clean).filter(Boolean).join('-')
  ].filter(Boolean);
  const name = bits.join('_');
  let final = name, n = 2;
  while(used.has(final)) final = `${name}-${n++}`;
  used.add(final);
  return final + '.jpg';
}

function posterEncodePath(src){
  if(/^(https?:|data:|blob:)/i.test(src)) return src;
  return src.split('/').map(encodeURIComponent).join('/');
}

function posterLoadImage(src){
  if(!src) return Promise.resolve(null);
  if(posterImgCache.has(src)) return posterImgCache.get(src);
  const pr = new Promise(res => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => res(null);
    if(/^https?:/i.test(src)) im.crossOrigin = 'anonymous'; // รูปจาก Supabase ต้องขอแบบ CORS ไม่งั้นบันทึกโปสเตอร์เป็นไฟล์ไม่ได้
    im.src = posterEncodePath(src);
  });
  posterImgCache.set(src, pr);
  return pr;
}

async function posterEnsureFonts(){
  const specs = ['400 30px Kanit', '600 30px Kanit', '700 60px Kanit', 'italic 400 28px Kanit'];
  await Promise.all(specs.map(f => document.fonts.load(f, 'กขค฿0Aa').catch(() => {})));
  await document.fonts.ready;
}

// ตัดบรรทัดตามความกว้าง (ภาษาไทยไม่มีเว้นวรรค ใช้ Intl.Segmenter ช่วยตัดคำ)
function posterWrap(ctx, text, maxW){
  const lines = [];
  const seg = typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter('th', { granularity: 'word' }) : null;
  String(text || '').split(/\r?\n/).forEach(par => {
    const words = seg ? [...seg.segment(par)].map(s => s.segment) : par.split(/(?<= )/);
    let line = '';
    words.forEach(w => {
      const t = line + w;
      if(line.trim() && ctx.measureText(t.trimEnd()).width > maxW){
        lines.push(line.trimEnd());
        line = w.trimStart();
      }else line = t;
    });
    lines.push(line.trimEnd());
  });
  while(lines.length > 1 && !lines[lines.length - 1]) lines.pop();
  return lines;
}

function posterPillPath(ctx, x, y, w, h){
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// วงกลมรูปของเสริมที่มุมล่างขวาของรูปสินค้า + ป้ายชื่อ/ราคาสีชมพูใต้วงกลม
async function posterDrawAddons(ctx, addons){
  const { W, PHOTO, PINK } = POSTER;
  const list = addons.slice(0, 3);
  if(!list.length) return;
  const R = 150, EDGE = 36, GAP = 28, PILL_H = 54;
  const imgs = await Promise.all(list.map(a => posterLoadImage(a.image)));
  const maxPill = list.length > 1 ? 2 * R + GAP - 10 : 560;

  list.forEach((a, k) => {
    const cx = W - EDGE - R - k * (2 * R + GAP);
    const cy = PHOTO - EDGE - PILL_H - 12 - R;

    // วงกลมขอบขาว + เงา
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.35)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R - 10, 0, Math.PI * 2); ctx.clip();
    const im = imgs[k];
    if(im){
      const s = Math.min(im.naturalWidth, im.naturalHeight);
      ctx.drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, cx - R, cy - R, 2 * R, 2 * R);
    }else{
      ctx.fillStyle = '#FFD9EA';
      ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      ctx.fillStyle = PINK;
      ctx.font = '600 30px Kanit, sans-serif';
      ctx.textAlign = 'center';
      posterWrap(ctx, a.name, 2 * R - 60).slice(0, 3).forEach((l, i, arr) =>
        ctx.fillText(l, cx, cy + 10 + (i - (arr.length - 1) / 2) * 38));
    }
    ctx.restore();

    // ป้ายชื่อ + ราคา
    const price = num(a.price);
    const priceTxt = price ? ` +฿${price.toLocaleString('en-US')}` : '';
    let nm = String(a.name).trim();
    let fs = 28;
    ctx.font = `600 ${fs}px Kanit, sans-serif`;
    while(fs > 20 && ctx.measureText(nm + priceTxt).width + 44 > maxPill){ fs -= 2; ctx.font = `600 ${fs}px Kanit, sans-serif`; }
    // ชื่อยาวเกินให้ตัดที่ชื่อ เก็บราคาไว้ครบเสมอ
    while(nm.length > 1 && ctx.measureText(nm + priceTxt).width + 44 > maxPill) nm = nm.slice(0, -1).trimEnd();
    const text = (nm === String(a.name).trim() ? nm : nm + '…') + priceTxt;
    const pw = ctx.measureText(text).width + 44;
    const px = Math.min(cx - pw / 2, W - 24 - pw);
    const py = cy + R + 12;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.25)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = PINK;
    posterPillPath(ctx, px, py, pw, PILL_H);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(text, px + pw / 2, py + PILL_H / 2 + fs * 0.35);
    ctx.textAlign = 'left';
  });
}

async function posterRender(p, e){
  const { W, H, PHOTO, PAD, PINK, INK, GRAY } = POSTER;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // ── รูปสินค้า 1:1 (ครอบกึ่งกลาง) ──
  const img = await posterLoadImage(e.image);
  if(img){
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - s) / 2, sy = (img.naturalHeight - s) / 2;
    ctx.drawImage(img, sx, sy, s, s, 0, 0, PHOTO, PHOTO);
  }else{
    ctx.fillStyle = '#EFEAEC';
    ctx.fillRect(0, 0, PHOTO, PHOTO);
    ctx.fillStyle = '#9A8F94';
    ctx.font = '600 44px Kanit, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ไม่พบไฟล์รูปสินค้า', W / 2, PHOTO / 2);
    ctx.textAlign = 'left';
  }

  await posterDrawAddons(ctx, e.addons || []);

  const maxW = W - PAD * 2;

  // ── ชื่อสินค้า ──
  const title = String(p.name || p.id || '') + (e.parts.length ? ` (${e.parts.join(' · ')})` : '');
  let fs = 64;
  for(; fs > 34; fs -= 2){
    ctx.font = `700 ${fs}px Kanit, sans-serif`;
    if(ctx.measureText(title).width <= maxW) break;
  }
  ctx.fillStyle = INK;
  ctx.fillText(title, PAD, 1292);

  // ── ราคา + เงื่อนไข ──
  if(e.price){
    ctx.font = '700 128px Kanit, sans-serif';
    ctx.fillStyle = PINK;
    const priceText = '฿' + Number(e.price).toLocaleString('en-US');
    ctx.fillText(priceText, PAD, 1432);
    const pw = ctx.measureText(priceText).width;
    const cx = PAD + pw + 30;
    ctx.font = 'italic 400 28px Kanit, sans-serif';
    ctx.fillStyle = GRAY;
    let cy = 1362;
    posterConditions().forEach((c, i) => {
      posterWrap(ctx, c, W - PAD - cx).forEach(l => { ctx.fillText(l, cx, cy); cy += 36; });
      if(i === 0) cy += 14;
    });
  }

  // ── หมายเหตุด้านล่างสุด ──
  let nfs = 26;
  ctx.font = `italic 400 ${nfs}px Kanit, sans-serif`;
  while(nfs > 18 && POSTER_NOTE_LINES.some(l => ctx.measureText(l).width > maxW)){
    nfs -= 1;
    ctx.font = `italic 400 ${nfs}px Kanit, sans-serif`;
  }
  const noteLines = POSTER_NOTE_LINES;
  const noteLast = 1768;
  const noteFirst = noteLast - (noteLines.length - 1) * 36;
  ctx.fillStyle = GRAY;
  noteLines.forEach((l, i) => ctx.fillText(l, PAD, noteFirst + i * 36));

  // ── รายละเอียดสินค้า ──
  ctx.fillStyle = INK;
  ctx.font = '600 36px Kanit, sans-serif';
  ctx.fillText('รายละเอียดสินค้า', PAD, 1534);

  const descTop = 1552;
  const descBottom = noteFirst - 44;
  let size = 30, lines = [];
  for(; size >= 22; size -= 2){
    ctx.font = `400 ${size}px Kanit, sans-serif`;
    lines = posterWrap(ctx, p.desc || '', maxW);
    if(lines.length * size * 1.5 <= descBottom - descTop) break;
  }
  const lh = size * 1.5;
  const maxLines = Math.max(1, Math.floor((descBottom - descTop) / lh));
  if(lines.length > maxLines){
    lines = lines.slice(0, maxLines);
    let last = lines[maxLines - 1];
    while(last.length > 1 && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1);
    lines[maxLines - 1] = last.trimEnd() + '…';
  }
  ctx.fillStyle = '#222';
  lines.forEach((l, i) => ctx.fillText(l, PAD, descTop + size + i * lh));

  const blob = await new Promise((res, rej) => {
    try{ cv.toBlob(b => b ? res(b) : rej(new Error('toBlob')), 'image/jpeg', 0.92); }
    catch(err){ rej(err); }
  });
  return { blob, hadImage: !!img };
}

function posterProgress(show, text, pct){
  $('progressScrim').hidden = !show;
  if(!show) return;
  $('progressText').textContent = text;
  $('progressBar').style.width = Math.max(0, Math.min(100, pct || 0)) + '%';
}

function posterSave(blob, name){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

async function exportPosters(products, zipBase){
  if(posterBusy) return;
  if(pricesHidden){ toast('ตอนนี้ปิดราคาอยู่ จึงสร้างภาพแคตตาล็อกไม่ได้ (ภาพมีราคา)', true); return; }
  const jobs = [];
  products.forEach(p => posterEntries(p).forEach(e => jobs.push({ p, e })));
  if(!jobs.length){ toast('ไม่มีสินค้าให้สร้างภาพ', true); return; }
  if(jobs.length > 1 && typeof JSZip === 'undefined'){
    toast('โหลดตัวสร้างไฟล์ ZIP ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วรีเฟรชหน้าก่อน', true);
    return;
  }

  posterBusy = true;
  posterCancel = false;
  const used = new Set();
  const files = [];
  let missing = 0;
  try{
    posterProgress(true, 'กำลังเตรียมฟอนต์…', 0);
    await posterEnsureFonts();
    for(let k = 0; k < jobs.length; k++){
      if(posterCancel) break;
      posterProgress(true, `กำลังสร้าง ${k + 1}/${jobs.length}`, (k / jobs.length) * 100);
      await new Promise(r => setTimeout(r, 0));   // ให้เบราว์เซอร์วาดแถบความคืบหน้าก่อน
      const { p, e } = jobs[k];
      const { blob, hadImage } = await posterRender(p, e);
      if(!hadImage) missing++;
      files.push({ name: posterFileName(p, e, used), blob });
    }
    if(posterCancel){ toast('ยกเลิกการสร้างภาพแล้ว'); return; }

    if(files.length === 1){
      posterSave(files[0].blob, files[0].name);
    }else{
      const zip = new JSZip();
      files.forEach(f => zip.file(f.name, f.blob, { binary: true }));
      const zblob = await zip.generateAsync({ type: 'blob', compression: 'STORE' },
        m => posterProgress(true, `กำลังรวมไฟล์ ZIP ${Math.round(m.percent)}%`, m.percent));
      posterSave(zblob, `${zipBase}.zip`);
    }
    toast(missing
      ? `สร้างเสร็จ ${files.length} ภาพ (${missing} ภาพไม่พบไฟล์รูป ตรวจพาธรูปในสินค้า)`
      : `สร้างเสร็จ ${files.length} ภาพ`, !!missing);
  }catch(err){
    console.error(err);
    const tainted = err && (err.name === 'SecurityError' || /tainted|insecure/i.test(String(err.message)));
    toast(tainted
      ? 'สร้างภาพไม่ได้ ต้องเปิดหน้าแอดมินผ่านเว็บไซต์จริง ไม่ใช่เปิดไฟล์ในเครื่อง'
      : 'สร้างภาพไม่สำเร็จ: ' + (err.message || err), true);
  }finally{
    posterProgress(false);
    posterImgCache.clear();
    posterBusy = false;
  }
}

// สินค้าที่จะโหลด: ที่ติ๊กเลือกไว้ ถ้าไม่ได้เลือกใช้ตามตัวกรองที่แสดงอยู่ (ไม่กรองเลย = ทั้งหมด)
function catalogTargets(){
  if(selected.size) return [...selected].sort((a, b) => a - b).map(i => catalog[i]).filter(p => p && !p.hidden);
  return visibleProducts().map(r => r.p).filter(p => !p.hidden);
}

/* ───────────────── แคตตาล็อก PDF (A4) สำหรับพนักงาน ─────────────────
   หน้าปก 1 หน้า + หน้าละ 12 ช่อง (3 คอลัม × 4 แถว) ช่องละ รูป · ชื่อ · ราคา
   ใช้สินค้าทุกชิ้นที่ไม่ได้ซ่อน (ไม่ขึ้นกับตัวกรอง/ที่ติ๊กเลือก) เรียงตามหมวดเหมือนหน้าร้าน
   สินค้าที่มีหลายแบบ/สี/ไซซ์ แยกเป็นช่องของตัวเองพร้อมราคาจริง (ใช้ posterEntries ตัวเดียวกับภาพแคตตาล็อก)
   วาดแต่ละหน้าด้วย canvas (A4 ที่ 200 dpi) แล้วรวมเป็นไฟล์ PDF เองจาก JPEG — ไม่ต้องใช้ไลบรารีเพิ่ม */

const PDFCAT = {
  W: 1654, H: 2339,            // A4 ที่ 200 dpi
  MX: 80, HEAD: 140, BOTTOM: 50,
  COLS: 3, ROWS: 4, GAP_X: 28, GAP_Y: 16,
  TEXT_H: 134,                 // ความสูงส่วนชื่อ + ราคาใต้รูปแต่ละช่อง
  PINK: '#F62188', INK: '#111111', GRAY: '#5A5A5A', LINE: '#EBDDE4', BG: '#FFF7FC'
};
PDFCAT.PER_PAGE = PDFCAT.COLS * PDFCAT.ROWS;

// รายการช่องทั้งหมด: สินค้าที่ไม่ซ่อน เรียงตามหมวด (ลำดับเดียวกับตัวกรองหมวด) แล้วตามลำดับในหลังบ้าน
function pdfCatEntries(){
  const order = allCats().slice(1);
  const rank = p => { const k = order.indexOf(p.cat); return k < 0 ? order.length : k; };
  const prods = catalog.map((p, i) => ({ p, i })).filter(x => !x.p.hidden)
    .sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i);
  const out = [];
  prods.forEach(({ p }) => posterEntries(p).forEach(e => out.push({
    name: String(p.name || p.id || '') + (e.parts.length ? ` (${e.parts.join(' · ')})` : ''),
    price: e.price,
    image: e.image
  })));
  return out;
}

function pdfCatNewCanvas(){
  const cv = document.createElement('canvas');
  cv.width = PDFCAT.W; cv.height = PDFCAT.H;
  const ctx = cv.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { cv, ctx };
}

function pdfCatRoundRect(ctx, x, y, w, h, r){
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ตัดข้อความเป็นไม่เกิน maxLines บรรทัด ถ้าเกินใส่ … ท้ายบรรทัดสุดท้าย
function pdfCatClamp(ctx, text, maxW, maxLines){
  const lines = posterWrap(ctx, text, maxW);
  if(lines.length <= maxLines) return lines;
  const keep = lines.slice(0, maxLines);
  let last = keep[maxLines - 1];
  while(last && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1);
  keep[maxLines - 1] = last.trimEnd() + '…';
  return keep;
}

function pdfCatLogoCircle(ctx, logo, cx, cy, d){
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, d / 2, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
  ctx.fillStyle = '#fff'; ctx.fillRect(cx - d / 2, cy - d / 2, d, d);
  if(logo){
    const r = Math.min(d / logo.naturalWidth, d / logo.naturalHeight);
    const w = logo.naturalWidth * r, h = logo.naturalHeight * r;
    ctx.drawImage(logo, cx - w / 2, cy - h / 2, w, h);
  }
  ctx.restore();
}

function pdfCatDrawCover(logo, itemCount){
  const { W, H, PINK, INK, GRAY, BG } = PDFCAT;
  const { cv, ctx } = pdfCatNewCanvas();
  ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);

  // แถบชมพูด้านล่าง
  const bandY = 1790;
  ctx.fillStyle = PINK; ctx.fillRect(0, bandY, W, H - bandY);

  // โลโก้ในวงแหวนชมพู
  const cx = W / 2, cy = 640;
  ctx.beginPath(); ctx.arc(cx, cy, 252, 0, Math.PI * 2);
  ctx.fillStyle = '#fff'; ctx.fill();
  ctx.lineWidth = 8; ctx.strokeStyle = PINK; ctx.stroke();
  pdfCatLogoCircle(ctx, logo, cx, cy, 460);

  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  ctx.font = '700 132px Kanit, sans-serif';
  ctx.fillText('แคตตาล็อกสินค้า', cx, 1080);
  ctx.fillStyle = PINK;
  ctx.font = '600 68px Kanit, sans-serif';
  ctx.fillText('S.Flower Bloom', cx, 1185);
  ctx.fillStyle = GRAY;
  ctx.font = '400 40px Kanit, sans-serif';
  ctx.fillText(new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' }), cx, 1275);

  ctx.fillStyle = '#fff';
  ctx.font = '700 76px Kanit, sans-serif';
  ctx.fillText(`ทั้งหมด ${itemCount.toLocaleString('th-TH')} รายการ`, cx, bandY + 205);
  ctx.font = '400 42px Kanit, sans-serif';
  ctx.fillText('สำหรับพนักงาน', cx, bandY + 290);
  return cv;
}

function pdfCatDrawPage(cells, imgs, pageNo, pageCount, logo){
  const { W, H, MX, HEAD, BOTTOM, COLS, ROWS, GAP_X, GAP_Y, TEXT_H, PINK, INK, GRAY, LINE } = PDFCAT;
  const { cv, ctx } = pdfCatNewCanvas();
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);

  // หัวกระดาษ: โลโก้ + ชื่อร้าน ซ้าย · เลขหน้า ขวา
  pdfCatLogoCircle(ctx, logo, MX + 32, 58, 64);
  ctx.fillStyle = INK;
  ctx.font = '600 38px Kanit, sans-serif';
  ctx.fillText('S.Flower Bloom', MX + 84, 71);
  ctx.fillStyle = GRAY;
  ctx.font = '400 30px Kanit, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`หน้า ${pageNo} / ${pageCount}`, W - MX, 69);
  ctx.textAlign = 'left';
  ctx.fillStyle = PINK;
  ctx.fillRect(MX, 112, W - MX * 2, 3);

  // กริด 3 × 4
  const cellW = (W - MX * 2 - GAP_X * (COLS - 1)) / COLS;
  const rowH = (H - HEAD - BOTTOM - GAP_Y * (ROWS - 1)) / ROWS;
  const photoH = rowH - TEXT_H;

  cells.forEach((c, i) => {
    const col = i % COLS, row = Math.floor(i / COLS);
    const x = MX + col * (cellW + GAP_X), y = HEAD + row * (rowH + GAP_Y);

    ctx.save();
    pdfCatRoundRect(ctx, x, y, cellW, rowH, 16);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.clip();
    const img = imgs[i];
    if(img){
      const s = Math.max(cellW / img.naturalWidth, photoH / img.naturalHeight);
      const sw = cellW / s, sh = photoH / s;
      ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, cellW, photoH);
    }else{
      ctx.fillStyle = '#EFEAEC'; ctx.fillRect(x, y, cellW, photoH);
      ctx.fillStyle = '#9A8F94';
      ctx.font = '600 30px Kanit, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ไม่มีรูปสินค้า', x + cellW / 2, y + photoH / 2 + 10);
      ctx.textAlign = 'left';
    }
    ctx.restore();
    pdfCatRoundRect(ctx, x, y, cellW, rowH, 16);
    ctx.lineWidth = 2; ctx.strokeStyle = LINE; ctx.stroke();

    // ชื่อ (สูงสุด 2 บรรทัด) + ราคา
    const tx = x + 18, tw = cellW - 36;
    ctx.fillStyle = INK;
    ctx.font = '600 29px Kanit, sans-serif';
    pdfCatClamp(ctx, c.name, tw, 2).forEach((ln, li) => ctx.fillText(ln, tx, y + photoH + 33 + li * 34));
    ctx.fillStyle = PINK;
    ctx.font = '700 38px Kanit, sans-serif';
    ctx.fillText(c.price ? '฿' + Number(c.price).toLocaleString('en-US') : 'สอบถามราคา', tx, y + rowH - 16);
  });
  return cv;
}

async function pdfCatToJpeg(cv){
  const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.9));
  if(!blob) throw new Error('แปลงหน้ากระดาษเป็นภาพไม่สำเร็จ');
  const out = { data: new Uint8Array(await blob.arrayBuffer()), w: cv.width, h: cv.height };
  cv.width = 0; cv.height = 0;   // คืนหน่วยความจำของ canvas ใหญ่ทันที
  return out;
}

// รวม JPEG ทีละหน้าเป็น PDF A4 (595.28 × 841.89 pt) — เขียนโครงสร้างไฟล์ PDF เอง
function pdfCatBuild(pages, title){
  const enc = new TextEncoder();
  const chunks = [], offsets = [];
  let len = 0;
  const put = d => { const u = typeof d === 'string' ? enc.encode(d) : d; chunks.push(u); len += u.length; };
  const begin = n => { offsets[n] = len; put(`${n} 0 obj\n`); };
  const PW = 595.28, PH = 841.89;
  const n = pages.length;
  const info = 3 + n * 3;
  const hex = s => Array.from('\uFEFF' + s).map(ch => ch.charCodeAt(0).toString(16).padStart(4, '0')).join('').toUpperCase();

  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  begin(1); put('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  begin(2);
  put(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${5 + i * 3} 0 R`).join(' ')}] >>\nendobj\n`);
  pages.forEach((pg, i) => {
    const img = 3 + i * 3, con = 4 + i * 3, page = 5 + i * 3;
    begin(img);
    put(`<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.data.length} >>\nstream\n`);
    put(pg.data);
    put('\nendstream\nendobj\n');
    const draw = `q ${PW} 0 0 ${PH} 0 0 cm /Im0 Do Q`;
    begin(con);
    put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream\nendobj\n`);
    begin(page);
    put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${img} 0 R >> >> /Contents ${con} 0 R >>\nendobj\n`);
  });
  begin(info);
  put(`<< /Title <${hex(title)}> /Producer (S.Flower Bloom admin) >>\nendobj\n`);

  const xref = len, total = info + 1;
  put(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for(let k = 1; k < total; k++) put(String(offsets[k]).padStart(10, '0') + ' 00000 n \n');
  put(`trailer\n<< /Size ${total} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

async function exportPdfCatalog(){
  if(posterBusy) return;
  const cells = pdfCatEntries();
  if(!cells.length){ toast('ไม่มีสินค้าให้ทำแคตตาล็อก', true); return; }
  if(pricesHidden){
    const ok = await askConfirm('ตอนนี้ซ่อนราคาบนหน้าร้านอยู่',
      'ไฟล์ PDF นี้จะมีราคาทุกชิ้น ใช้ภายในร้านสำหรับพนักงานเท่านั้น ไม่ควรส่งต่อให้ลูกค้า', 'สร้าง PDF ต่อ');
    if(!ok) return;
  }

  posterBusy = true;
  posterCancel = false;
  const pageCount = Math.ceil(cells.length / PDFCAT.PER_PAGE);
  const pages = [];
  let missing = 0;
  try{
    posterProgress(true, 'กำลังเตรียมฟอนต์…', 0);
    await posterEnsureFonts();
    const logo = await posterLoadImage('images/logo.png');

    pages.push(await pdfCatToJpeg(pdfCatDrawCover(logo, cells.length)));

    for(let pg = 0; pg < pageCount; pg++){
      if(posterCancel) break;
      posterProgress(true, `กำลังสร้างหน้า ${pg + 1}/${pageCount}`, (pg / pageCount) * 100);
      await new Promise(r => setTimeout(r, 0));   // ให้เบราว์เซอร์วาดแถบความคืบหน้าก่อน
      const slice = cells.slice(pg * PDFCAT.PER_PAGE, (pg + 1) * PDFCAT.PER_PAGE);
      const imgs = await Promise.all(slice.map(c => posterLoadImage(c.image)));
      missing += imgs.filter(im => !im).length;
      pages.push(await pdfCatToJpeg(pdfCatDrawPage(slice, imgs, pg + 1, pageCount, logo)));
      posterImgCache.clear();   // ไม่เก็บรูปทั้งร้านไว้ในหน่วยความจำ
    }
    if(posterCancel){ toast('ยกเลิกการสร้าง PDF แล้ว'); return; }

    posterProgress(true, 'กำลังรวมไฟล์ PDF…', 100);
    const stamp = new Date().toISOString().slice(0, 10);
    posterSave(pdfCatBuild(pages, 'แคตตาล็อก S.Flower Bloom'), `catalog-A4-${stamp}.pdf`);
    toast(missing
      ? `สร้าง PDF เสร็จ ${pageCount + 1} หน้า (${missing} ช่องไม่พบไฟล์รูป ตรวจพาธรูปในสินค้า)`
      : `สร้าง PDF เสร็จ ${pageCount + 1} หน้า (${cells.length} รายการ)`, !!missing);
  }catch(err){
    console.error(err);
    const tainted = err && (err.name === 'SecurityError' || /tainted|insecure/i.test(String(err.message)));
    toast(tainted
      ? 'สร้าง PDF ไม่ได้ ต้องเปิดหน้าแอดมินผ่านเว็บไซต์จริง ไม่ใช่เปิดไฟล์ในเครื่อง'
      : 'สร้าง PDF ไม่สำเร็จ: ' + (err.message || err), true);
  }finally{
    posterProgress(false);
    posterImgCache.clear();
    posterBusy = false;
  }
}


function updateCatalogBtn(rows){
  const btn = $('catalogBtn');
  if(!btn) return;
  const n = selected.size ? [...selected].filter(i => catalog[i] && !catalog[i].hidden).length : rows.filter(r => !r.p.hidden).length;
  $('catalogLabel').textContent = `แคตตาล็อก (${selected.size ? 'ที่เลือก ' : ''}${n})`;
  btn.title = n
    ? `ดาวน์โหลดภาพแคตตาล็อก (JPG) ของ ${n} สินค้า ${selected.size ? 'ที่ติ๊กเลือกไว้' : 'ตามที่กรองอยู่'}`
    : 'ไม่มีสินค้าให้ทำแคตตาล็อก';
  btn.disabled = !n;
}

/* ───────────────── รูปรีวิวลูกค้า ─────────────────
   ไฟล์รูปยังอยู่ที่ images/reviews/reviewN.jpg เหมือนเดิม (หน้าร้านหาเองตามเลขไฟล์)
   หลังบ้านเก็บแค่ "ป้ายสินค้า" ของแต่ละรูป ในช่อง reviewsJson ของเอกสารเดียวกับสินค้า
   หน้าร้านเลยได้ป้ายมาพร้อมสินค้า ไม่ต้องอ่านข้อมูลเพิ่ม — รูปที่ไม่ผูกสินค้ายังแสดงในแถบรีวิวเหมือนเดิม */

const REVIEW_DIR = 'images/reviews/';
const REVIEW_MAX = 200, REVIEW_BATCH = 20;
let rvm = null;            // { files, tags, view:'tag'|'all', filter, ctx(รหัสสินค้าที่เปิดมาจากหน้าแก้ไข), cur, back, skipped:Set, history, recent, loading, dirty }
let reviewPanelFor = null; // รหัสสินค้าที่การ์ด "รูปรีวิวลูกค้า" ในหน้าแก้ไขแสดงอยู่

const REVIEW_HIDDEN_KEY = '__hidden';
function parseReviewHidden(raw){
  try{
    const o = typeof raw === 'string' ? JSON.parse(raw) : null;
    const a = o && Array.isArray(o[REVIEW_HIDDEN_KEY]) ? o[REVIEW_HIDDEN_KEY] : [];
    return new Set(a.map(x => String(x || '').trim()).filter(Boolean));
  }catch(_){ return new Set(); }
}
function parseReviewTags(raw){
  const out = {};
  try{
    const o = typeof raw === 'string' ? JSON.parse(raw) : null;
    if(o && typeof o === 'object') Object.keys(o).forEach(k => {
      if(k === REVIEW_HIDDEN_KEY) return; // รายการรูปที่ซ่อน ไม่ใช่ป้ายสินค้า
      const ids = (Array.isArray(o[k]) ? o[k] : [o[k]]).map(x => String(x ?? '').trim()).filter(Boolean);
      if(ids.length || k.includes('/')) out[k] = ids; // คีย์ที่มี / = รูปที่เพิ่มด้วย path (ไม่ผูกสินค้าก็เก็บไว้)
    });
  }catch(_){}
  return out;
}
function reviewNum(k){ if(String(k).includes('/')) return 1e9; const m = /(\d+)/.exec(k); return m ? +m[1] : 0; } // รูปที่เพิ่มด้วย path ถือว่าใหม่สุด
// src ของรูป: คีย์ที่มี / = path เต็ม · ไม่มี = ชื่อไฟล์ใน images/reviews/
function reviewSrc(k){ return String(k).includes('/') ? String(k).replace(/[#?%]/g, c => encodeURIComponent(c)) : REVIEW_DIR + k; }
// ทำ path ที่กรอกให้เป็นรูปแบบเดียวกัน: ตัด ./ และ / หน้าสุด, \ → /, ชื่อไฟล์เฉยๆ = อยู่ใน images/reviews/
function normalizeReviewPath(raw){
  let s = String(raw || '').trim().replace(/^["']+|["']+$/g, '').replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  if(!s) return '';
  if(!s.includes('/')) s = REVIEW_DIR + s;
  return s;
}
function reviewKeysOf(id){
  const t = String(id || '').trim();
  if(!t) return [];
  return Object.keys(reviewTags).filter(k => reviewTags[k].includes(t) && !reviewHidden.has(k)).sort((a, b) => reviewNum(b) - reviewNum(a));
}
function probeImage(src){
  return new Promise(res => { const im = new Image(); im.onload = () => res(true); im.onerror = () => res(false); im.src = src; });
}
// รายชื่อรูปรีวิว = ไฟล์ใน images/reviews/list.json + ไฟล์ที่สแกนเจอ (review1.jpg … ทนช่องว่างได้ 3 ชุด)
async function fetchReviewListNames(){
  try{
    const res = await fetch(REVIEW_DIR + 'list.json', { cache: 'no-store' });
    if(!res.ok) return [];
    const arr = await res.json();
    return Array.isArray(arr) ? arr.map(x => String(x || '').trim()).filter(n => n && !/[\\/]/.test(n)) : [];
  }catch(_){ return []; }
}
let scanListedNames = new Set(); // ชื่อไฟล์ที่อยู่ใน list.json (หน้าร้านเห็นอยู่แล้ว)
async function scanReviewFiles(){
  const found = [];
  let emptyStreak = 0;
  for(let start = 1; start <= REVIEW_MAX; start += REVIEW_BATCH){
    const nums = Array.from({ length: Math.min(REVIEW_BATCH, REVIEW_MAX - start + 1) }, (_, i) => start + i);
    const ok = await Promise.all(nums.map(n => probeImage(`${REVIEW_DIR}review${n}.jpg`)));
    const hit = nums.filter((n, i) => ok[i]);
    found.push(...hit);
    emptyStreak = hit.length ? 0 : emptyStreak + 1;
    if(emptyStreak >= 3) break;
  }
  const scanned = found.map(n => `review${n}.jpg`);
  const listed = await fetchReviewListNames();
  scanListedNames = new Set(listed);
  const custom = Object.keys(reviewTags).filter(k => k.includes('/')).reverse(); // รูปที่เพิ่มด้วย path (เพิ่มล่าสุดก่อน)
  // ไฟล์เดียวกันที่มีทั้งแบบ path เต็ม (เพิ่มจากหลังบ้าน) และแบบชื่อเฉยๆ (สแกนเจอบนเว็บ) ให้เหลือแบบ path เต็มอย่างเดียว ไม่งั้นรูปเดียวขึ้นซ้ำสองใบ
  const customSet = new Set(custom);
  const plainNames = [...listed, ...scanned].filter(n => !customSet.has(REVIEW_DIR + n));
  return [...new Set([...custom, ...plainNames])].sort((a, b) => reviewNum(b) - reviewNum(a)); // ใหม่สุดก่อน
}
const REVIEW_IMG_RE = /\.(jpe?g|png|webp|gif|avif)$/i;
/* ───────────── ที่เก็บรูปบน Supabase Storage + ย่อรูปก่อนอัปโหลด ─────────────
   เปิดใช้เมื่อกรอก SUPABASE_URL / SUPABASE_KEY ใน supabase-config.js (ถ้าเว้นว่าง ระบบเขียนลงโฟลเดอร์เว็บแบบเดิม)
   ล็อกอิน Supabase ด้วยอีเมล/รหัสผ่านแอดมินชุดเดียวกัน (สร้างผู้ใช้ไว้ใน Supabase Auth) → สิทธิ์เขียนรูปเฉพาะแอดมิน
   รูปที่ได้เป็นลิงก์เต็ม https://…supabase.co/storage/v1/object/public/… เก็บลงข้อมูลสินค้า/รีวิวแทนพาธ images/… */
const SB = { pass: null, lastErr: '' };
function sbOn(){ return !!(window.SUPABASE_URL && window.SUPABASE_KEY); }
function sbBucket(){ return window.SUPABASE_BUCKET || 'images'; }
function sbPublicBase(){ return String(window.SUPABASE_URL || '').replace(/\/+$/, '') + '/storage/v1/object/public/' + sbBucket() + '/'; }
function sbPublicUrl(path){ return sbPublicBase() + String(path).split('/').map(encodeURIComponent).join('/'); }
function sbPathOf(url){ const b = sbPublicBase(); const u = String(url || ''); return u.startsWith(b) ? decodeURIComponent(u.slice(b.length)) : null; }
function sbAdminEmail(){ return window.SUPABASE_ADMIN_EMAIL || window.ADMIN_EMAIL || 'admin@sflowerbloom.local'; }
// เรียก Supabase ผ่าน REST (fetch) ตรงๆ ไม่โหลดไลบรารีจาก CDN อื่น
const SB_SESSION_KEY = 'sfb-supabase-session';
function sbApi(path){ return String(window.SUPABASE_URL || '').replace(/\/+$/, '') + path; }
function sbHeaders(extra){ return Object.assign({ apikey: window.SUPABASE_KEY }, extra || {}); }
function sbSessionGet(){ try{ return JSON.parse(localStorage.getItem(SB_SESSION_KEY) || 'null'); }catch(e){ return null; } }
function sbSessionSet(v){ try{ if(v) localStorage.setItem(SB_SESSION_KEY, JSON.stringify(v)); else localStorage.removeItem(SB_SESSION_KEY); }catch(e){} }
async function sbTokenReq(grant, body){
  let res;
  try{ res = await fetch(sbApi('/auth/v1/token?grant_type=' + grant), { method: 'POST', headers: sbHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) }); }
  catch(e){ throw new Error('เชื่อมต่อ Supabase ไม่ได้ (เช็ก SUPABASE_URL ใน supabase-config.js และอินเทอร์เน็ต)'); }
  const j = await res.json().catch(() => ({}));
  if(!res.ok || !j.access_token){ SB.lastErr = String(j.error_description || j.msg || j.message || j.error || ('HTTP ' + res.status)); return null; }
  const ses = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || (Math.floor(Date.now() / 1000) + (j.expires_in || 3600)) };
  sbSessionSet(ses);
  return ses;
}
function sbAskPassword(){
  return new Promise(res => {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px';
    ov.innerHTML = '<form style="background:#fff;border-radius:14px;padding:20px;max-width:340px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.25);font-family:inherit"><b style="display:block;margin-bottom:6px">เชื่อมต่อที่เก็บรูป (Supabase)</b><p style="margin:0 0 10px;font-size:.9em;color:#555">ใส่รหัสผ่านแอดมินอีกครั้งเพื่อเปิดสิทธิ์อัปโหลดรูป</p><input type="password" autocomplete="current-password" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #ccc;border-radius:8px;font:inherit"><label style="display:flex;align-items:center;gap:6px;margin-top:8px;font-size:.85em;color:#555;cursor:pointer"><input type="checkbox" data-show> แสดงรหัสผ่านที่พิมพ์</label><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button type="button" data-x style="padding:8px 14px;border:0;background:#eee;border-radius:8px;font:inherit;cursor:pointer">ยกเลิก</button><button type="submit" style="padding:8px 14px;border:0;background:#F62188;color:#fff;border-radius:8px;font:inherit;cursor:pointer">ตกลง</button></div></form>';
    document.body.appendChild(ov);
    const inp = ov.querySelector('input[type=password]');
    ['keydown', 'keyup', 'keypress'].forEach(ev => ov.addEventListener(ev, e => e.stopPropagation()));
    ov.querySelector('[data-show]').addEventListener('change', e => { inp.type = e.target.checked ? 'text' : 'password'; inp.focus(); });
    ov.addEventListener('mousedown', e => { if(e.target === ov) e.preventDefault(); });
    setTimeout(() => inp.focus(), 50);
    const done = v => { ov.remove(); res(v); };
    ov.querySelector('[data-x]').addEventListener('click', () => done(null));
    ov.querySelector('form').addEventListener('submit', e => { e.preventDefault(); done(inp.value || null); });
  });
}
async function sbToken(){
  const cur = sbSessionGet(), now = Math.floor(Date.now() / 1000);
  if(cur && cur.access_token && cur.expires_at - 60 > now) return cur.access_token;
  if(cur && cur.refresh_token){
    const n = await sbTokenReq('refresh_token', { refresh_token: cur.refresh_token });
    if(n) return n.access_token;
    sbSessionSet(null);
  }
  let pass = SB.pass;
  for(let i = 0; i < 2; i++){
    if(!pass) pass = await sbAskPassword();
    if(!pass) throw new Error('ยังไม่ได้เชื่อมต่อที่เก็บรูป');
    const n = await sbTokenReq('password', { email: sbAdminEmail(), password: pass });
    if(n){ SB.pass = pass; return n.access_token; }
    pass = null;
  }
  throw new Error('ล็อกอิน Supabase ไม่ได้ (อีเมลที่ใช้: ' + sbAdminEmail() + ') — Supabase ตอบว่า: ' + (SB.lastErr || 'ไม่ทราบสาเหตุ'));
}
async function sbEnsureSession(){ await sbToken(); }
function sbErrText(e){
  const m = String((e && e.message) || e || '');
  if(/row-level security|violates|not authorized|Unauthorized|403/i.test(m)) return 'ไม่มีสิทธิ์อัปโหลดรูป — ลองออกจากระบบแล้วเข้าใหม่ ถ้ายังไม่ได้ให้แจ้งผู้ดูแลระบบ';
  if(/Bucket not found|not found/i.test(m)) return 'ที่เก็บรูปยังไม่พร้อมใช้งาน — แจ้งผู้ดูแลระบบ';
  if(/mime|size|too large|exceeded/i.test(m)) return 'ไฟล์รูปนี้ใช้ไม่ได้ (ชนิดหรือขนาดไฟล์ไม่ผ่านเงื่อนไข)';
  return m || 'อัปโหลดไม่สำเร็จ';
}
async function sbUpload(blob, path){
  const token = await sbToken();
  let res;
  try{
    res = await fetch(sbApi('/storage/v1/object/' + sbBucket() + '/' + String(path).split('/').map(encodeURIComponent).join('/')), {
      method: 'POST',
      headers: sbHeaders({ Authorization: 'Bearer ' + token, 'Content-Type': blob.type, 'Cache-Control': 'max-age=31536000', 'x-upsert': 'false' }),
      body: blob
    });
  }catch(e){ throw new Error('เชื่อมต่อ Supabase ไม่ได้ (เช็กอินเทอร์เน็ต)'); }
  if(!res.ok){ const j = await res.json().catch(() => ({})); throw new Error(sbErrText(j.message || j.error || ('HTTP ' + res.status))); }
  return sbPublicUrl(path);
}
async function sbRemove(paths){
  const token = await sbToken();
  let res;
  try{
    res = await fetch(sbApi('/storage/v1/object/' + sbBucket()), {
      method: 'DELETE',
      headers: sbHeaders({ Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: paths })
    });
  }catch(e){ throw new Error('เชื่อมต่อ Supabase ไม่ได้ (เช็กอินเทอร์เน็ต)'); }
  if(!res.ok){ const j = await res.json().catch(() => ({})); throw new Error(sbErrText(j.message || j.error || ('HTTP ' + res.status))); }
}
// ย่อรูป → WebP (เบราว์เซอร์ที่เข้ารหัส WebP ไม่ได้จะใช้ JPEG) · ถ้ายังเกิน targetBytes จะลดคุณภาพ/ขนาดทีละขั้น
async function imgCompress(file, maxSide, quality, targetBytes){
  const bmp = await createImageBitmap(file);
  let scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height)), q = quality, blob = null;
  try{
    for(let i = 0; i < 7; i++){
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(bmp.width * scale)); cv.height = Math.max(1, Math.round(bmp.height * scale));
      const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bmp, 0, 0, cv.width, cv.height);
      blob = await new Promise(res => cv.toBlob(res, 'image/webp', q));
      if(!blob || blob.type !== 'image/webp') blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', q));
      if(!blob) throw new Error('ย่อรูปไม่ได้');
      if(!targetBytes || blob.size <= targetBytes) break;
      if(q > 0.62) q = Math.max(0.6, q - 0.08); else scale *= 0.85;
    }
  } finally { if(bmp.close) bmp.close(); }
  return blob;
}
function sbExt(blob){ return blob.type === 'image/webp' ? 'webp' : (blob.type === 'image/png' ? 'png' : 'jpg'); }

/* ───────────── คลังรูปบน Supabase ─────────────
   อัปรูปสินค้าทีละหลายร้อยรูปเข้า library/ (ย่อ WebP ให้) → ในหน้าแก้ไขสินค้ากด "เลือกจากคลังรูป"
   → ระบบ "ย้าย" ไฟล์ไป products/<รหัสสินค้า>/ ให้เอง (หรือคัดลอกถ้าติ๊ก "เก็บไว้ในคลังด้วย") แล้วใส่ลิงก์ใหม่ลงสินค้า
   ห้ามย้าย/เปลี่ยนชื่อไฟล์เองใน Supabase หลังผูกกับสินค้าแล้ว เพราะลิงก์เก่าจะใช้ไม่ได้ */
const LIB_DIR = 'library';
let lib = null; // { items:[{path,size}], sel:[path], ctx, tab, busy, loading, last, check }
async function sbListRaw(prefix){
  const token = await sbToken(), out = [];
  for(let offset = 0; offset <= 5000; offset += 100){
    let res;
    try{
      res = await fetch(sbApi('/storage/v1/object/list/' + sbBucket()), {
        method: 'POST',
        headers: sbHeaders({ Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: 'created_at', order: 'desc' } })
      });
    }catch(e){ throw new Error('เชื่อมต่อ Supabase ไม่ได้ (เช็กอินเทอร์เน็ต)'); }
    if(!res.ok){ const j = await res.json().catch(() => ({})); throw new Error(sbErrText(j.message || j.error || ('HTTP ' + res.status))); }
    const arr = await res.json();
    arr.forEach(o => { if(o && o.name && !String(o.name).startsWith('.')) out.push(o); });
    if(arr.length < 100) break;
  }
  return out;
}
async function sbList(prefix){
  return (await sbListRaw(prefix)).filter(o => o.id).map(o => ({ path: prefix + '/' + o.name, size: (o.metadata && o.metadata.size) || 0 }));
}
async function sbMoveCopy(src, dst, copy){
  const token = await sbToken();
  let res;
  try{
    res = await fetch(sbApi('/storage/v1/object/' + (copy ? 'copy' : 'move')), {
      method: 'POST',
      headers: sbHeaders({ Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }),
      body: JSON.stringify({ bucketId: sbBucket(), sourceKey: src, destinationKey: dst })
    });
  }catch(e){ throw new Error('เชื่อมต่อ Supabase ไม่ได้ (เช็กอินเทอร์เน็ต)'); }
  if(!res.ok){ const j = await res.json().catch(() => ({})); throw new Error(sbErrText(j.message || j.error || ('HTTP ' + res.status))); }
}
function libStyle(){
  if(document.getElementById('libStyle')) return;
  const st = document.createElement('style'); st.id = 'libStyle';
  st.textContent = `
.lib-scrim{position:fixed;inset:0;background:rgba(40,20,30,.5);z-index:70;display:flex;align-items:center;justify-content:center;padding:10px}
.lib-box{background:#fff;border-radius:16px;width:min(1100px,100%);height:min(92vh,900px);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 12px 50px rgba(0,0,0,.3)}
.lib-head{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid #f0dfe6;flex-wrap:wrap}
.lib-head b{flex:1;min-width:140px}
.lib-tabs{display:flex;gap:6px}
.lib-tabs button{border:0;background:#f6eef1;border-radius:999px;padding:6px 12px;font:inherit;font-size:.9em;cursor:pointer}
.lib-tabs button.is-on{background:#F62188;color:#fff}
.lib-body{padding:14px 16px;overflow:auto;flex:1}
.lib-drop{border:2px dashed #e7a9c2;border-radius:14px;padding:16px;text-align:center;cursor:pointer;color:#8a5a6c;background:#fff7fa}
.lib-drop small{display:block;margin-top:4px;opacity:.85}
.lib-drop.is-over{background:#ffe9f1}
.lib-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:8px;margin-top:12px;user-select:none}
.lib-it{position:relative;aspect-ratio:1;border-radius:10px;overflow:hidden;border:3px solid transparent;cursor:pointer;background:#f6eef1}
.lib-it img{width:100%;height:100%;object-fit:cover;display:block}
.lib-it .ck{position:absolute;top:5px;left:5px;min-width:22px;height:22px;padding:0 4px;box-sizing:border-box;border-radius:11px;background:rgba(255,255,255,.85);border:2px solid #c9a3b3;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#fff}
.lib-it .sz{position:absolute;right:4px;bottom:4px;background:rgba(0,0,0,.55);color:#fff;font-size:10px;padding:1px 5px;border-radius:6px}
.lib-it.is-sel{border-color:#F62188}
.lib-it.is-sel .ck{background:#F62188;border-color:#F62188}
.lib-foot{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 16px;border-top:1px solid #f0dfe6;background:#fffafc}
.lib-foot .grow{flex:1;min-width:120px}
.lib-note{font-size:.9em;color:#7a6470;margin:8px 0 0}
.lib-err{color:#c0262d}
.lib-ok{color:#1b7a3c}
.lib-chk ul{margin:4px 0 12px;padding-left:20px;font-size:.92em}
.lib-th{position:relative;aspect-ratio:1;border-radius:10px;overflow:hidden;background:#f6eef1}
.lib-th img{width:100%;height:100%;object-fit:cover;display:block}
.lib-th .sz{position:absolute;right:4px;bottom:4px;background:rgba(0,0,0,.55);color:#fff;font-size:10px;padding:1px 5px;border-radius:6px}
.lib-box{position:relative}
.lib-it .zm,.lib-th .zm{position:absolute;top:5px;right:5px;width:26px;height:26px;border-radius:50%;border:0;background:rgba(255,255,255,.9);cursor:pointer;font-size:13px;line-height:26px;padding:0;text-align:center}
.lib-th{cursor:pointer;border:3px solid transparent;user-select:none}
.lib-th.is-sel{border-color:#F62188}
.lib-th .ck{position:absolute;top:5px;left:5px;min-width:22px;height:22px;box-sizing:border-box;padding:0 4px;border-radius:11px;background:rgba(255,255,255,.85);border:2px solid #c9a3b3;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#fff}
.lib-th.is-sel .ck{background:#F62188;border-color:#F62188}
.lib-sizes{display:inline-flex;gap:4px;margin-left:8px;vertical-align:middle}
.lib-sizes button{border:0;background:#f6eef1;border-radius:999px;padding:3px 10px;font:inherit;font-size:.85em;cursor:pointer}
.lib-sizes button.is-on{background:#F62188;color:#fff}
.lib-ov{position:absolute;inset:0;z-index:5;background:rgba(20,10,15,.93);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:14px;color:#fff}
.lib-ov img{max-width:100%;max-height:calc(100% - 90px);object-fit:contain;border-radius:8px;background:#222}
.lib-ov .bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center}
.lib-ov .nav{position:absolute;top:50%;transform:translateY(-50%);width:44px;height:64px;border:0;border-radius:10px;background:rgba(255,255,255,.2);color:#fff;font-size:28px;cursor:pointer}
.lib-rv{position:absolute;inset:0;z-index:5;background:#fff;display:flex;flex-direction:column}
.lib-rv .rv-body{flex:1;overflow:auto;padding:14px 16px}
.lib-rv .rv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}
.lib-rv .rv-it{position:relative;aspect-ratio:1;border-radius:12px;overflow:hidden;background:#fff;border:2px solid #f0dfe6}
.lib-rv .rv-it img{width:100%;height:100%;object-fit:contain;display:block}
.lib-rv .no{position:absolute;top:6px;left:6px;background:#F62188;color:#fff;border-radius:12px;min-width:24px;height:24px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;padding:0 6px}
.lib-rv .acts{position:absolute;bottom:6px;left:6px;right:6px;display:flex;gap:6px;justify-content:space-between}
.lib-rv .acts button{border:0;border-radius:8px;background:rgba(255,255,255,.94);box-shadow:0 1px 4px rgba(0,0,0,.2);padding:4px 10px;cursor:pointer;font:inherit;font-size:.85em}
`;
  document.head.appendChild(st);
}
function libStatus(msg, isErr){
  const el = document.getElementById('libStatus');
  if(el){ el.textContent = msg || ''; el.classList.toggle('lib-err', !!isErr); }
}
function libOpen(ctx){
  if(!sbOn()) return;
  libStyle();
  const old = document.getElementById('libScrim'); if(old) old.remove();
  let sz = 'm'; try{ sz = localStorage.getItem('sfb-lib-size') || 'm'; }catch(e){}
  lib = { items: [], sel: [], ctx: ctx || null, tab: 'grid', busy: false, loading: true, last: -1, size: ['s', 'm', 'l'].includes(sz) ? sz : 'm', zoom: null, review: false };
  const sc = document.createElement('div');
  sc.className = 'lib-scrim'; sc.id = 'libScrim';
  sc.innerHTML = `<div class="lib-box">
    <div class="lib-head"><b id="libTitle"></b>
      <button type="button" class="btn btn-ghost btn-sm" data-lib-act="close">ปิด</button></div>
    <div class="lib-body" id="libBody"></div>
    <div class="lib-foot" id="libFoot"></div>
  </div>
  <input type="file" id="libFile" accept="image/*" multiple hidden>`;
  document.body.appendChild(sc);
  sc.addEventListener('click', libOnClick);
  sc.addEventListener('dragover', e => { if(lib && lib.tab === 'grid'){ e.preventDefault(); const d = sc.querySelector('#libDrop'); if(d) d.classList.add('is-over'); } });
  sc.addEventListener('dragleave', e => { if(e.target === sc || e.target.id === 'libDrop'){ const d = sc.querySelector('#libDrop'); if(d) d.classList.remove('is-over'); } });
  sc.addEventListener('drop', e => { e.preventDefault(); const d = sc.querySelector('#libDrop'); if(d) d.classList.remove('is-over'); if(lib && lib.tab === 'grid') libUploadFiles(e.dataTransfer.files); });
  sc.querySelector('#libFile').addEventListener('change', e => { const f = Array.from(e.target.files); e.target.value = ''; libUploadFiles(f); });
  libRender();
  libReload();
  libSweepInBackground();
}
async function libReload(){
  if(!lib) return;
  lib.loading = true; libRender();
  try{ await sbEnsureSession(); const items = await sbList(LIB_DIR); if(!lib) return; lib.items = items; lib.sel = lib.sel.filter(p => items.some(x => x.path === p)); }
  catch(e){ toast(sbErrText(e), true); }
  if(!lib) return;
  lib.loading = false; libRender();
}
function libClose(){
  if(lib && lib.busy){ toast('กำลังทำงานอยู่ รอให้เสร็จก่อนค่อยปิด', true); return; }
  const sc = document.getElementById('libScrim'); if(sc) sc.remove();
  lib = null;
}
function libGridPx(){ return { s: 104, m: 170, l: 260 }[lib.size] || 170; }
function libSizesHtml(){
  return `<span class="lib-sizes">${[['s', 'เล็ก'], ['m', 'กลาง'], ['l', 'ใหญ่']].map(x => `<button type="button" data-lib-act="size" data-v="${x[0]}"${lib.size === x[0] ? ' class="is-on"' : ''}>${x[1]}</button>`).join('')}</span>`;
}
function libRender(){
  if(!lib) return;
  const sc = document.getElementById('libScrim'); if(!sc) return;
  sc.querySelector('#libTitle').textContent = lib.ctx ? ('เลือกรูปเข้า: ' + lib.ctx.label) : 'คลังรูป';
  const body = sc.querySelector('#libBody');
  const grid = lib.items.map((it, k) => `<div class="lib-it" data-p="${esc(it.path)}"><img loading="lazy" decoding="async" alt="" src="${esc(sbPublicUrl(it.path))}"><span class="ck"></span><button type="button" class="zm" data-zm="${k}" title="ขยายดูรูปใหญ่">🔍</button><span class="sz">${Math.max(1, Math.round(it.size / 1024))} KB</span></div>`).join('');
  body.innerHTML = `<div class="lib-drop" id="libDrop" tabindex="0" role="button"><b>ลากรูปมาวางที่นี่</b> หรือคลิกเพื่อเลือกรูป<small>ลากได้ทีละหลายรูป · ระบบย่อรูปให้เอง · รูปจากไอโฟนต้องเป็นไฟล์ JPG · อย่าปิดหน้านี้จนกว่าจะอัปโหลดเสร็จ</small></div>
    <p class="lib-note" id="libStatus">${lib.loading ? 'กำลังโหลดรายการรูป …' : ''}</p>
    <p class="lib-note">${lib.ctx ? 'คลิกรูปเพื่อเลือก (เลขบนรูปคือลำดับ รูปแรกเป็นรูปหลัก)' : 'คลิกรูปเพื่อเลือก'} · กด 🔍 เพื่อดูรูปใหญ่ · ขนาดรูป${libSizesHtml()}</p>
    <div class="lib-grid" id="libGrid" style="grid-template-columns:repeat(auto-fill,minmax(${libGridPx()}px,1fr))">${grid || (lib.loading ? '' : '<p class="lib-note">คลังยังว่างอยู่ — ลากรูปมาวางด้านบนได้เลย</p>')}</div>`;
  const drop = body.querySelector('#libDrop');
  drop.addEventListener('click', () => sc.querySelector('#libFile').click());
  drop.addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); sc.querySelector('#libFile').click(); } });
  libRefreshSel();
}
function libFoot(){
  const f = document.getElementById('libFoot'); if(!f || !lib) return;
  const n = lib.sel.length, dis = (lib.busy || !n) ? ' disabled' : '';
  f.innerHTML = `<span class="lib-note grow">ในคลัง ${lib.items.length} รูป · เลือกอยู่ ${n} รูป</span>
    ${lib.ctx && lib.ctx.single ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-lib-act="all"${lib.busy ? ' disabled' : ''}>เลือกทั้งหมด</button>`}
    <button type="button" class="btn btn-ghost btn-sm" data-lib-act="none"${dis}>ล้างที่เลือก</button>
    <button type="button" class="btn btn-danger btn-sm" data-lib-act="del"${dis}>ลบที่เลือก</button>
    ${lib.ctx ? `<button type="button" class="btn btn-primary" data-lib-act="pick"${dis}>${lib.ctx.single ? 'ใช้รูปนี้' : `ใส่ ${n} รูปในสินค้านี้`}</button>` : ''}`;
}
function libRefreshSel(){
  if(!lib) return;
  document.querySelectorAll('#libGrid .lib-it').forEach(el => {
    const at = lib.sel.indexOf(el.dataset.p);
    el.classList.toggle('is-sel', at >= 0);
    el.querySelector('.ck').textContent = at >= 0 ? String(at + 1) : '';
  });
  libFoot();
}
function libToggle(path, shift){
  const paths = lib.items.map(x => x.path), i = paths.indexOf(path);
  if(i < 0) return;
  if(lib.ctx && lib.ctx.single){ lib.sel = lib.sel[0] === path ? [] : [path]; lib.last = i; libRefreshSel(); return; } // เลือกได้รูปเดียว (เช่น รูปของเสริม)
  if(shift && lib.last >= 0){
    for(let k = Math.min(lib.last, i); k <= Math.max(lib.last, i); k++) if(!lib.sel.includes(paths[k])) lib.sel.push(paths[k]);
  }else{
    const at = lib.sel.indexOf(path);
    if(at >= 0) lib.sel.splice(at, 1); else lib.sel.push(path);
  }
  lib.last = i;
  libRefreshSel();
}
function libOnClick(e){
  if(!lib) return;
  const a = e.target.closest('[data-lib-act]');
  if(a){
    const act = a.dataset.libAct;
    if(act === 'close') libClose();
    else if(act === 'all'){ if(lib.ctx && lib.ctx.single) return; lib.sel = lib.items.map(x => x.path); libRefreshSel(); }
    else if(act === 'none'){ lib.sel = []; libRefreshSel(); }
    else if(act === 'del') libDeleteSel();
    else if(act === 'pick') libReviewOpen();
    else if(act === 'pick-go') libPickSelected();
    else if(act === 'rvback'){ lib.review = false; libReviewRender(); }
    else if(act === 'size'){ lib.size = a.dataset.v; try{ localStorage.setItem('sfb-lib-size', lib.size); }catch(err){} const g = document.getElementById('libGrid'); if(g) g.style.gridTemplateColumns = `repeat(auto-fill,minmax(${libGridPx()}px,1fr))`; document.querySelectorAll('.lib-sizes button').forEach(b => b.classList.toggle('is-on', b.dataset.v === lib.size)); }
    else if(act === 'zprev') libZoomStep(-1);
    else if(act === 'znext') libZoomStep(1);
    else if(act === 'ztoggle') libZoomToggleCur();
    else if(act === 'zclose'){ lib.zoom = null; libZoomRender(); }
    return;
  }
  const rmv = e.target.closest('[data-rv-mv]');
  if(rmv){ const k = +rmv.dataset.rvMv, d = +rmv.dataset.d, j = k + d; if(j >= 0 && j < lib.sel.length){ const t = lib.sel[k]; lib.sel[k] = lib.sel[j]; lib.sel[j] = t; libReviewRender(); libRefreshSel(); } return; }
  const rrm = e.target.closest('[data-rv-rm]');
  if(rrm){ lib.sel.splice(+rrm.dataset.rvRm, 1); if(!lib.sel.length) lib.review = false; libReviewRender(); libRefreshSel(); return; }
  const zm = e.target.closest('[data-zm]');
  if(zm){ lib.zoom = { src: 'grid', i: +zm.dataset.zm }; libZoomRender(); return; }
  const it = e.target.closest('.lib-it');
  if(it && !lib.busy) libToggle(it.dataset.p, e.shiftKey);
}
async function libUploadFiles(list){
  if(!lib || lib.busy) return;
  const all = Array.from(list || []);
  const files = all.filter(f => /^image\//.test(f.type) || REVIEW_IMG_RE.test(f.name));
  if(!files.length){ toast('ไม่พบไฟล์รูป ลากไฟล์ .jpg .png .webp มาวาง', true); return; }
  try{ await sbEnsureSession(); }catch(e){ toast(sbErrText(e), true); return; }
  lib.busy = true; libFoot();
  const lmap = (await rvKvGet('libShaUrl')) || {}, pmap = (await rvKvGet('pdHashMapSb')) || {}; // { sha: ลิงก์ } รูปเดิมไม่อัปซ้ำ
  const tag = Date.now().toString(36);
  let done = 0, ok = 0, idx = 0;
  const dups = [], fails = [];
  const worker = async () => {
    while(idx < files.length){
      const i = idx++, f = files[i];
      let sha = '';
      try{
        sha = await rvSha(f);
        if(lmap[sha] || pmap[sha]){ dups.push(f.name); }
        else{
          lmap[sha] = 'pending';
          const blob = await imgCompress(f, 1200, 0.8, 220 * 1024);
          lmap[sha] = await sbUpload(blob, `${LIB_DIR}/lib-${tag}-${String(i).padStart(4, '0')}.${sbExt(blob)}`);
          ok++;
        }
      }catch(e){ if(sha && lmap[sha] === 'pending') delete lmap[sha]; fails.push(f.name + ' (' + sbErrText(e) + ')'); }
      done++;
      libStatus(`กำลังย่อและอัปโหลด ${done}/${files.length} รูป …`);
    }
  };
  try{ await Promise.all([worker(), worker(), worker()]); }
  finally{
    Object.keys(lmap).forEach(h => { if(lmap[h] === 'pending') delete lmap[h]; });
    await rvKvSet('libShaUrl', lmap);
    if(lib) lib.busy = false;
  }
  if(!lib) return;
  await libReload();
  let msg = `อัปโหลดสำเร็จ ${ok} รูป`;
  if(dups.length) msg += ` · ข้าม ${dups.length} รูปที่เคยอัปแล้ว`;
  if(fails.length) msg += ` · ไม่สำเร็จ ${fails.length} รูป: ` + fails.slice(0, 8).join(', ') + (fails.length > 8 ? ' …' : '');
  libStatus(msg, fails.length > 0);
  if(all.length > files.length) toast('ข้ามไฟล์ที่ไม่ใช่รูป ' + (all.length - files.length) + ' ไฟล์');
}
async function libDeleteSel(){
  if(!lib || lib.busy || !lib.sel.length) return;
  const keys = lib.sel.slice();
  if(!confirm(`ลบ ${keys.length} รูปออกจากคลังถาวร (กู้คืนไม่ได้) ใช่ไหม?`)) return;
  lib.busy = true; libFoot(); libStatus('กำลังลบ …');
  try{
    for(let i = 0; i < keys.length; i += 50) await sbRemove(keys.slice(i, i + 50));
    const lmap = (await rvKvGet('libShaUrl')) || {}, urls = new Set(keys.map(sbPublicUrl));
    Object.keys(lmap).forEach(h => { if(urls.has(lmap[h])) delete lmap[h]; }); // ให้อัปรูปเดิมซ้ำได้อีก
    await rvKvSet('libShaUrl', lmap);
    if(lib){ lib.items = lib.items.filter(x => !keys.includes(x.path)); lib.sel = []; }
  }catch(e){ toast('ลบไม่สำเร็จ: ' + sbErrText(e), true); }
  if(lib){ lib.busy = false; libRender(); }
}
// ย้าย (หรือคัดลอก) รูปที่เลือกไป products/<รหัสสินค้า>/ แล้วส่งลิงก์ใหม่กลับให้หน้าแก้ไขสินค้า
async function libPickSelected(){
  if(!lib || lib.busy || !lib.ctx || !lib.sel.length) return;
  const ctx = lib.ctx, slug = ctx.slug ? ctx.slug() : '';
  if(!slug && !ctx.dest){ toast('กรอกรหัสสินค้า (ตัวอักษรอังกฤษหรือตัวเลข) ในการ์ดข้อมูลสินค้าก่อน แล้วค่อยเลือกรูป', true); return; }
  const keys = lib.sel.slice(), tag = Date.now().toString(36);
  lib.review = false; libReviewRender();
  lib.busy = true; libFoot();
  const lmap = (await rvKvGet('libShaUrl')) || {};
  const urls = [], fails = [];
  for(let i = 0; i < keys.length; i++){
    const src = keys[i], ext = String(src).split('.').pop();
    const dst = ctx.dest ? ctx.dest(tag, i, ext) : `products/${slug}/${slug}-${tag}${i}.${ext}`;
    libStatus(`กำลังย้ายรูป ${i + 1}/${keys.length} …`);
    try{
      await sbMoveCopy(src, dst, false);
      const oldUrl = sbPublicUrl(src), newUrl = sbPublicUrl(dst);
      Object.keys(lmap).forEach(h => { if(lmap[h] === oldUrl) lmap[h] = newUrl; });
      urls.push(newUrl);
    }catch(e){ fails.push(sbErrText(e)); }
  }
  await rvKvSet('libShaUrl', lmap);
  if(lib) lib.busy = false;
  if(urls.length){
    try{ ctx.onPick(urls); }catch(e){ console.error(e); }
    libClose();
    toast(`ใส่รูป ${urls.length} รูปแล้ว — กดบันทึกสินค้าด้วย` + (fails.length ? ` (ไม่สำเร็จ ${fails.length} รูป: ${fails[0]})` : ''), fails.length > 0);
  }else{
    toast('ใส่รูปไม่สำเร็จ: ' + (fails[0] || 'ไม่ทราบสาเหตุ'), true);
    if(lib) libReload();
  }
}
/* ── ดูรูปขยาย (เลื่อนด้วย ← →) และขั้นตรวจรูปที่เลือกก่อนใส่เข้าสินค้า ── */
function libZoomList(){ return lib.items.map(x => x.path); }
function libZoomIsSel(pth){ return lib.sel.includes(pth); }
function libZoomRender(){
  const box = document.querySelector('#libScrim .lib-box'); if(!box) return;
  let ov = document.getElementById('libZoom');
  if(!lib || !lib.zoom){ if(ov) ov.remove(); return; }
  const list = libZoomList(), i = lib.zoom.i, pth = list[i];
  if(!pth){ lib.zoom = null; if(ov) ov.remove(); return; }
  if(!ov){ ov = document.createElement('div'); ov.className = 'lib-ov'; ov.id = 'libZoom'; box.appendChild(ov); }
  const sel = libZoomIsSel(pth), order = lib.sel.indexOf(pth) + 1;
  ov.innerHTML = `<button type="button" class="nav" style="left:10px" data-lib-act="zprev" title="รูปก่อนหน้า (←)">‹</button><button type="button" class="nav" style="right:10px" data-lib-act="znext" title="รูปถัดไป (→)">›</button>
    <img alt="" src="${esc(sbPublicUrl(pth))}">
    <div class="bar"><span>รูปที่ ${i + 1} / ${list.length}</span>
      <button type="button" class="btn ${sel ? 'btn-ghost' : 'btn-primary'}" data-lib-act="ztoggle">${sel ? 'เอาออกจากที่เลือก' + (order ? ' (ลำดับ ' + order + ')' : '') : 'เลือกรูปนี้'}</button>
      <button type="button" class="btn btn-ghost" data-lib-act="zclose">ปิด (Esc)</button></div>`;
}
function libZoomStep(d){
  if(!lib || !lib.zoom) return;
  const n = libZoomList().length; if(!n) return;
  lib.zoom.i = (lib.zoom.i + d + n) % n;
  libZoomRender();
}
function libZoomToggleCur(){
  if(!lib || !lib.zoom || lib.busy) return;
  const pth = libZoomList()[lib.zoom.i]; if(!pth) return;
  libToggle(pth, false);
  libZoomRender();
}
function libReviewOpen(){
  if(!lib || !lib.ctx || !lib.sel.length || lib.busy) return;
  lib.review = true; libReviewRender();
}
function libReviewRender(){
  const box = document.querySelector('#libScrim .lib-box'); if(!box) return;
  let ov = document.getElementById('libReview');
  if(!lib || !lib.review){ if(ov) ov.remove(); return; }
  if(!ov){ ov = document.createElement('div'); ov.className = 'lib-rv'; ov.id = 'libReview'; box.appendChild(ov); }
  const n = lib.sel.length;
  ov.innerHTML = `<div class="lib-head"><b>ตรวจรูปที่เลือกก่อนใส่เข้า: ${esc(lib.ctx.label)}</b></div>
    <div class="rv-body"><p class="lib-note" style="margin-top:0">${lib.ctx.single ? 'รูปนี้จะใช้เป็นรูปของเสริม · ถ้าผิด กด ✕ แล้วกลับไปเลือกใหม่' : 'ลำดับที่ 1 เป็นรูปหลักถ้าสินค้ายังไม่มีรูปหลัก · ปุ่ม ← → เลื่อนลำดับ · ปุ่ม ✕ เอารูปที่เลือกผิดออกจากชุดนี้'}</p>
    <div class="rv-grid">${lib.sel.map((pth, k) => `<div class="rv-it"><img alt="" src="${esc(sbPublicUrl(pth))}"><span class="no">${k + 1}</span><div class="acts"><span><button type="button" data-rv-mv="${k}" data-d="-1"${k === 0 ? ' disabled' : ''}>←</button> <button type="button" data-rv-mv="${k}" data-d="1"${k === n - 1 ? ' disabled' : ''}>→</button></span><button type="button" data-rv-rm="${k}">✕ เอาออก</button></div></div>`).join('')}</div></div>
    <div class="lib-foot"><span class="lib-note grow">${n} รูป · รูปจะย้ายออกจากคลังไปอยู่ในสินค้านี้ (ถ้าภายหลังเอารูปออกจากสินค้าแล้วบันทึก รูปจะกลับมาอยู่ในคลังเอง)</span>
      <button type="button" class="btn btn-ghost" data-lib-act="rvback">กลับไปเลือกต่อ</button>
      <button type="button" class="btn btn-primary" data-lib-act="pick-go"${n ? '' : ' disabled'}>ยืนยัน ใส่ ${n} รูป</button></div>`;
}
document.addEventListener('keydown', e => {
  if(!lib) return;
  const onBtn = e.target && e.target.closest && e.target.closest('button, input, textarea');
  if(lib.zoom){
    if(e.key === 'Escape'){ lib.zoom = null; libZoomRender(); e.preventDefault(); e.stopPropagation(); }
    else if(e.key === 'ArrowLeft'){ libZoomStep(-1); e.preventDefault(); }
    else if(e.key === 'ArrowRight'){ libZoomStep(1); e.preventDefault(); }
    else if((e.key === 'Enter' || e.key === ' ') && !onBtn){ libZoomToggleCur(); e.preventDefault(); }
  }else if(lib.review && e.key === 'Escape'){ lib.review = false; libReviewRender(); e.preventDefault(); e.stopPropagation(); }
}, true);
/* ── รูปที่ไม่ได้ใช้ → ส่งกลับคลังรูปให้เอง ──
   รูปที่ถูกเอาออกจากสินค้า (กด ✕ แล้วบันทึก) จะเหลือค้างในโฟลเดอร์ products/<รหัส>/ ระบบจะย้ายกลับ library/ ให้เองสองจังหวะ:
   1) หลังกดบันทึกสินค้าสำเร็จ (เฉพาะโฟลเดอร์ของสินค้านั้น)  2) ตอนเปิดคลังรูป (ไล่ทุกโฟลเดอร์สินค้า เก็บตกไฟล์ที่ย้ายไม่สำเร็จ)
   นับว่า "ใช้อยู่" จาก: สินค้าในหน้านี้ + หน้าแก้ไขที่เปิดอยู่ + การตั้งค่าหน้าร้าน + ข้อมูลที่บันทึกไว้จริงบนเซิร์ฟเวอร์
   อ่านข้อมูลบนเซิร์ฟเวอร์ไม่ได้ = ไม่ย้ายอะไรเลย · ไม่แตะโฟลเดอร์ addons/ */
let sbSweepBusy = false;
async function sbUsedPaths(){
  const used = new Set();
  const mark = t => { const pth = sbPathOf(t); if(pth) used.add(pth); };
  const walk = (o, cb) => { if(typeof o === 'string') cb(o.trim()); else if(Array.isArray(o)) o.forEach(x => walk(x, cb)); else if(o && typeof o === 'object') Object.keys(o).forEach(k => walk(o[k], cb)); };
  catalog.forEach(pr => walk(pr, mark));
  productFlow.savedItems().forEach(item => walk(item.value, mark));
  if(draft) walk(draft, mark);
  if(typeof im !== 'undefined' && im) walk(im, mark);
  try{ if(siteCfgSaved) walk(siteCfgSaved, mark); if(site && site.cfg) walk(site.cfg, mark); }catch(e){}
  const snap = await dataGetDoc('catalog');
  if(snap.exists()){
    const data = snap.data() || {};
    Object.keys(data).forEach(k => {
      const v = data[k];
      if(typeof v === 'string'){
        const t = v.trim();
        if(t[0] === '{' || t[0] === '['){ let o; try{ o = JSON.parse(t); }catch(e){ throw new Error('อ่านข้อมูลที่บันทึกไว้ไม่ได้'); } walk(o, mark); }
        else mark(t);
      }else walk(v, mark);
    });
  }
  return used;
}
// slugs = รายชื่อโฟลเดอร์สินค้าที่จะตรวจ · null = ทุกโฟลเดอร์ · คืน { moved, fails, firstFail }
async function sbSweepUnused(slugs){
  const none = { moved: 0, fails: 0 };
  if(!sbOn() || sbSweepBusy) return none;
  sbSweepBusy = true;
  try{
    await sbEnsureSession();
    if(!catalog.length) return none;
    const used = await sbUsedPaths();
    const names = slugs ? [...new Set(slugs.filter(Boolean))] : (await sbListRaw('products')).filter(o => !o.id).map(o => o.name);
    const files = [];
    let i = 0;
    const lister = async () => { while(i < names.length){ const sl = names[i++]; (await sbListRaw('products/' + sl)).forEach(o => { if(o.id) files.push('products/' + sl + '/' + o.name); }); } };
    await Promise.all([lister(), lister(), lister(), lister()]);
    if(files.length && !used.size) return none; // ไม่เจอรูปที่สินค้าใช้เลย = ข้อมูลน่าจะยังโหลดไม่ครบ ไม่ย้ายอะไร
    const orphans = files.filter(f => !used.has(f));
    if(!orphans.length) return none;
    const tag = Date.now().toString(36), moved = [], fails = [];
    let k = 0;
    const mover = async () => {
      while(k < orphans.length){
        const n = k++, src = orphans[n], ext = String(src).split('.').pop();
        const dst = `${LIB_DIR}/lib-r${tag}-${String(n).padStart(4, '0')}.${ext}`;
        try{ await sbMoveCopy(src, dst, false); moved.push([src, dst]); }catch(e){ fails.push(sbErrText(e)); }
      }
    };
    await Promise.all([mover(), mover(), mover(), mover()]);
    try{
      const lmap = (await rvKvGet('libShaUrl')) || {}, pmap = (await rvKvGet('pdHashMapSb')) || {};
      moved.forEach(([src, dst]) => {
        const ou = sbPublicUrl(src), nu = sbPublicUrl(dst);
        Object.keys(lmap).forEach(h => { if(lmap[h] === ou) lmap[h] = nu; });
        Object.keys(pmap).forEach(h => { if(pmap[h] === ou){ delete pmap[h]; lmap[h] = nu; } });
      });
      await rvKvSet('libShaUrl', lmap); await rvKvSet('pdHashMapSb', pmap);
    }catch(e){}
    return { moved: moved.length, fails: fails.length, firstFail: fails[0] };
  }finally{
    sbSweepBusy = false;
  }
}
function sbSweepToast(r){
  if(!r) return;
  if(r.moved) toast(`ส่งรูปที่ไม่ได้ใช้กลับคลังรูป ${r.moved} รูปแล้ว` + (r.fails ? ` (ย้ายไม่สำเร็จ ${r.fails} รูป จะลองใหม่ตอนเปิดคลังรูปครั้งหน้า)` : ''));
  else if(r.fails) toast('ส่งรูปที่ไม่ได้ใช้กลับคลังไม่สำเร็จ: ' + (r.firstFail || 'ไม่ทราบสาเหตุ') + ' (จะลองใหม่ตอนเปิดคลังรูปครั้งหน้า)', true);
}
// เปิดคลังรูป: แสดงรายการทันที แล้วเก็บตกรูปที่ไม่ได้ใช้อยู่เบื้องหลัง ถ้าเจอก็โหลดรายการใหม่
async function libSweepInBackground(){
  try{
    const r = await sbSweepUnused(null);
    sbSweepToast(r);
    if(r && r.moved && lib && !lib.busy) libReload();
  }catch(e){ /* ตรวจไม่ได้ก็แสดงคลังตามปกติ ไม่รบกวน */ }
}
// ผลลัพธ์ของการเลือกรูปจากคลัง → ใส่เข้าสินค้า (เหมือนตอนลากรูปอัปโหลด)
function pdApplyToMain(urls){
  if(!draft) return;
  const cur = pdAll();
  urls.forEach(u => { if(!cur.includes(u)) cur.push(u); });
  pdSetAll(cur);
  pdRefresh();
}
function pdApplyToRow(path, urls, single){
  if(!draft) return;
  const row = getPath(draft, path);
  if(!row || !urls.length) return;
  if(single){ row.image = urls[0]; }
  else{
    const cur = imgsOf(row);
    urls.forEach(u => { if(!cur.includes(u)) cur.push(u); });
    row.image = cur[0] || '';
    if(cur.length > 1) row.images = cur.slice(1); else delete row.images;
  }
  if(path.startsWith('addons')) renderAddonsPanel(); else renderPricePanel();
  renderMediaPanel();
  updateSummaries();
}
function pdApplyToModal(urls){
  if(!draft || !im) return;
  im.list = im.list.filter(x => String(x || '').trim());
  urls.forEach(pth => {
    if(!String(im.main || '').trim()){ im.main = pth; im.mainChanged = true; }
    else if(!im.list.includes(pth) && pth !== im.main) im.list.push(pth);
  });
  renderImgModal();
  renderMediaPanel();
}
function libOpenForMain(){
  if(!draft) return;
  libOpen({ label: 'รูปสินค้า ' + (String(draft.id || '').trim() || '(ยังไม่มีรหัส)'), slug: () => pdSlug(draft && draft.id), onPick: pdApplyToMain });
}
function libOpenForAddon(path){
  if(!draft) return;
  const a = getPath(draft, path);
  if(!a) return;
  libOpen({
    label: 'รูปของเสริม' + (String(a.name || '').trim() ? ' “' + String(a.name).trim() + '”' : '') + ' · ' + (String(draft.id || '').trim() || '(ยังไม่มีรหัส)'),
    single: true,
    dest: (tag, i, ext) => `addons/addon-${tag}${i}.${ext}`,
    onPick: urls => { const row = getPath(draft, path); if(!row || !urls.length) return; row.image = urls[0]; if(path.startsWith('colors.')) renderPricePanel(); else renderAddonsPanel(); }
  });
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-lib="addon"]'); if(b) libOpenForAddon(b.dataset.path); });
function libOpenForZone(z){
  if(!draft) return;
  const p = z.dataset.pdRow, single = !!z.dataset.pdSingle;
  const label = p === 'im' ? 'รูปเพิ่มเติมของตัวเลือก' : (p.startsWith('colors') ? 'รูปของสี' : (p.startsWith('sizes') ? 'รูปของไซซ์' : (p.startsWith('variants') ? 'รูปของแบบนี้' : 'รูปของเสริม')));
  libOpen({ label: label + ' · ' + (String(draft.id || '').trim() || '(ยังไม่มีรหัส)'), slug: () => pdSlug(draft && draft.id), onPick: urls => { if(p === 'im') pdApplyToModal(urls); else pdApplyToRow(p, urls, single); } });
}

/* ───────────── ตัวช่วยคุยกับ Supabase (REST) ───────────── */
const SB_CAT_MAP = [
  ['json', 'json_data'], ['count', 'item_count'], ['updatedAt', 'updated_at'],
  ['hidePrices', 'hide_prices'], ['hidePricesUpdatedAt', 'hide_prices_updated_at'],
  ['orderClosed', 'order_closed'], ['orderClosedUpdatedAt', 'order_closed_updated_at'],
  ['freePickupMin', 'free_pickup_min'], ['freePickupMinUpdatedAt', 'free_pickup_min_updated_at'],
  ['optionsJson', 'options_json'], ['optionsUpdatedAt', 'options_updated_at'],
  ['reviewsJson', 'reviews_json'], ['reviewsUpdatedAt', 'reviews_updated_at'],
  ['siteJson', 'site_json'], ['siteUpdatedAt', 'site_updated_at']
];
async function sbRest(method, path, body, extra){
  const token = await sbToken();
  let res;
  try{
    res = await fetch(sbApi('/rest/v1/' + path), {
      method,
      headers: sbHeaders(Object.assign({ Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, extra || {})),
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  }catch(e){ throw new Error('เชื่อมต่อ Supabase ไม่ได้ (เช็กอินเทอร์เน็ต)'); }
  if(!res.ok){ const j = await res.json().catch(() => ({})); throw new Error(sbRestErr(j.message || j.hint || j.error || ('HTTP ' + res.status))); }
  return res.status === 204 ? null : await res.json().catch(() => null);
}
function sbRestErr(e){
  const m = String((e && e.message) || e || '');
  if(/Could not find the table|schema cache|does not exist|PGRST205|42P01/i.test(m)) return 'ยังไม่มีตารางใน Supabase — รันไฟล์ supabase-round2.sql ใน SQL Editor ก่อน';
  if(/row-level security|42501|permission denied/i.test(m)) return 'ไม่มีสิทธิ์เขียน — เช็กว่ารัน supabase-round2.sql แล้ว และอีเมลแอดมินในไฟล์ตรงกับผู้ใช้ใน Supabase Auth';
  return m;
}
function migNorm(v){
  if(v === undefined || v === null) return null;
  if(typeof v === 'object' && typeof v.toDate === 'function') return v.toDate().toISOString();
  return v;
}
/* ───────────── ชั้นข้อมูลหลังบ้าน (Supabase) ─────────────
   ทุกการอ่าน/เขียนเอกสารร้านผ่าน dataGetDoc / dataSetDoc (kind = 'catalog' | 'shipping' | 'soldLog') */
function dsSupabase(){ return sbOn(); }
function currentAdminEmail(){ return sbAdminEmail(); }
function sbJwtEmail(tok){
  try{ return JSON.parse(atob(String(tok).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || ''; }catch(e){ return ''; }
}
// เช็กว่ามีเซสชัน Supabase ที่ใช้ได้ไหม โดยไม่ถามรหัส: true = ใช้ได้ · 'forbidden' = ไม่ใช่บัญชีแอดมิน · false = ต้องล็อกอิน
async function sbSessionSilent(){
  const cur = sbSessionGet();
  if(!cur) return false;
  let tok = null;
  if(cur.access_token && cur.expires_at - 60 > Math.floor(Date.now() / 1000)) tok = cur.access_token;
  else if(cur.refresh_token){ const n = await sbTokenReq('refresh_token', { refresh_token: cur.refresh_token }); if(n) tok = n.access_token; }
  if(!tok){ sbSessionSet(null); return false; }
  if(sbJwtEmail(tok) !== sbAdminEmail()){ sbSessionSet(null); return 'forbidden'; }
  return true;
}
async function bootSupabase(){
  let st = false;
  try{ st = await sbSessionSilent(); }catch(e){ st = false; }
  $('bootScreen').hidden = true;
  if(st === true){
    $('loginScreen').hidden = true; $('app').hidden = false;
    loadCatalog(); loadShipFees();
  }else{
    if(st === 'forbidden'){ $('loginError').textContent = 'บัญชีนี้ไม่มีสิทธิ์เข้าระบบจัดการสินค้า'; $('loginError').hidden = false; }
    $('app').hidden = true; $('loginScreen').hidden = false; $('loginUser').focus();
  }
}
function sbCatVal(c, v){
  v = migNorm(v);
  if(v === null) return null;
  if(c === 'free_pickup_min'){ const n = Number(v); return isFinite(n) ? n : null; }
  if(c === 'item_count'){ const n = Math.round(Number(v)); return isFinite(n) ? n : null; }
  return v;
}
async function dataGetDoc(kind){
  const rows = kind === 'catalog'
    ? await sbRest('GET', 'shop_catalog?id=eq.1&select=*')
    : await sbRest('GET', 'shop_private?key=eq.' + encodeURIComponent(kind) + '&select=*');
  const r = Array.isArray(rows) ? rows[0] : null, d = {};
  if(r){
    if(kind === 'catalog') SB_CAT_MAP.forEach(([f, c]) => { if(r[c] !== null && r[c] !== undefined) d[f] = r[c]; });
    else{
      if(r.json_data !== null && r.json_data !== undefined) d.json = r.json_data;
      if(r.item_count !== null && r.item_count !== undefined) d.count = r.item_count;
      if(r.updated_at !== null && r.updated_at !== undefined) d.updatedAt = r.updated_at;
    }
  }
  return { exists: () => !!r, data: () => d };
}
// opts = { merge: true } → อัปเดตเฉพาะช่องที่ส่งมา (อัปเดตเฉพาะช่อง) · ไม่ส่ง = เขียนทับทั้งเอกสาร
async function dataSetDoc(kind, data, opts){
  try{
    if(kind === 'catalog'){
      const row = { id: 1 };
      SB_CAT_MAP.forEach(([f, c]) => { if(Object.prototype.hasOwnProperty.call(data, f)) row[c] = sbCatVal(c, data[f]); }); // ช่องอื่น (เช่น updatedBy) ไม่เก็บ
      await sbRest('POST', 'shop_catalog?on_conflict=id', row, { Prefer: 'resolution=merge-duplicates,return=minimal' });
    }else{
      await sbRest('POST', 'shop_private?on_conflict=key', { key: kind, json_data: migNorm(data.json), item_count: sbCatVal('item_count', data.count), updated_at: migNorm(data.updatedAt) }, { Prefer: 'resolution=merge-duplicates,return=minimal' });
    }
  }catch(e){
    if(/ไม่มีสิทธิ์/.test(String(e && e.message))) e.code = 'permission-denied';
    throw e;
  }
}
/* ───────────── อัปโหลดรูปรีวิวลงโฟลเดอร์เว็บในเครื่อง (Chrome / Edge บนคอมพิวเตอร์) ─────────────
   ลากรูปมาวาง → ย่อเป็น JPG → ตั้งชื่อ reviewN.jpg ต่อจากเลขล่าสุด → เขียนลง images/reviews/ ในโฟลเดอร์เว็บ
   → ผูกเข้ารายการแบบ path เต็ม (หน้าร้านเห็นโดยไม่ต้องแก้ list.json) · แล้วให้ลากโฟลเดอร์ขึ้น GitHub ต่อเอง */
const RV_MAX_SIDE = 1600, RV_QUALITY = 0.85, RV_PENDING_KEY = 'sfb_review_pending';
let rvDirHandle = null;
function rvDb(){ return new Promise((res, rej) => { const r = indexedDB.open('sfb-admin', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function rvKvGet(k){ try{ const db = await rvDb(); return await new Promise(res => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); }catch(e){ return null; } }
async function rvKvSet(k, v){ try{ const db = await rvDb(); await new Promise(res => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => res(); }); }catch(e){} }
function rvPendingGet(){ try{ return JSON.parse(localStorage.getItem(RV_PENDING_KEY) || '[]'); }catch(e){ return []; } }
function rvPendingSet(a){ try{ localStorage.setItem(RV_PENDING_KEY, JSON.stringify(a)); }catch(e){} }
const RV_PENDING_DEL_KEY = 'sfb_review_pending_del';
function rvPendingDelGet(){ try{ return JSON.parse(localStorage.getItem(RV_PENDING_DEL_KEY) || '[]'); }catch(e){ return []; } }
function rvPendingDelSet(a){ try{ localStorage.setItem(RV_PENDING_DEL_KEY, JSON.stringify(a)); }catch(e){} }
// โฟลเดอร์ images/reviews ในโฟลเดอร์เว็บ — ครั้งแรกให้เลือกโฟลเดอร์เว็บ ครั้งต่อไปจำไว้ (ขออนุญาตใหม่ทุกครั้งที่เปิดหลังบ้าน)
async function rvGetRoot(forcePick){
  if(!window.showDirectoryPicker){ toast('ฟีเจอร์นี้ใช้ได้เฉพาะ Chrome หรือ Edge บนคอมพิวเตอร์', true); return null; }
  let h = forcePick ? null : (rvDirHandle || await rvKvGet('webDir'));
  if(h){
    try{
      let p = await h.queryPermission({ mode: 'readwrite' });
      if(p !== 'granted') p = await h.requestPermission({ mode: 'readwrite' });
      if(p !== 'granted') h = null;
    }catch(e){ toast('กดปุ่ม "เลือกโฟลเดอร์เว็บ" ก่อน แล้วลองลากรูปอีกครั้ง', true); return null; }
  }
  if(!h){
    try{ h = await window.showDirectoryPicker({ mode: 'readwrite', id: 'sfb-web' }); }catch(e){ return null; }
    try{ await h.getFileHandle('index.html'); }catch(e){ toast('โฟลเดอร์นี้ไม่ใช่โฟลเดอร์เว็บ (ไม่พบ index.html) — เลือกโฟลเดอร์ที่มี index.html อยู่ข้างใน', true); return null; }
    await rvKvSet('webDir', h);
  }
  rvDirHandle = h;
  const n1 = $('revDirName'); if(n1) n1.textContent = '✓ โฟลเดอร์เว็บ: ' + h.name;
  const n2 = $('pdDirName'); if(n2) n2.textContent = '✓ โฟลเดอร์เว็บ: ' + h.name;
  return h;
}
async function rvGetDir(forcePick){
  const h = await rvGetRoot(forcePick);
  if(!h) return null;
  const imgs = await h.getDirectoryHandle('images', { create: true });
  return imgs.getDirectoryHandle('reviews', { create: true });
}
/* ───────────── อัปโหลดรูปสินค้า (ลากมาวาง) ─────────────
   ใช้โฟลเดอร์เว็บและการย่อรูปชุดเดียวกับรูปรีวิว → ย่อเป็น JPG → ตั้งชื่อ <รหัสสินค้า>-N.jpg
   → เขียนลง images/products/<รหัสสินค้า>/ → ใส่พาธเข้ารูปหลัก/แกลเลอรี · ต้องลากโฟลเดอร์ขึ้น GitHub ต่อเอง
   ชื่อโฟลเดอร์/ไฟล์เป็นอังกฤษ-ตัวเลขล้วน กันปัญหาภาษาไทยในพาธ */
const PD_DIR = 'images/products/', PD_PENDING_KEY = 'sfb_product_pending';
function pdPendingGet(){ try{ return JSON.parse(localStorage.getItem(PD_PENDING_KEY) || '[]'); }catch(e){ return []; } }
function pdPendingSet(a){ try{ localStorage.setItem(PD_PENDING_KEY, JSON.stringify(a)); }catch(e){} }
function pdSlug(id){ return String(id || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, ''); }
// ชุดรูปทั้งหมดของสินค้า (รูปหลักก่อน) / เขียนกลับเป็น image + images
function pdAll(){ return imgsOf(draft); }
function pdSetAll(all){
  draft.image = all[0] || '';
  if(all.length > 1) draft.images = all.slice(1); else delete draft.images;
}
function pdRefresh(){ renderMediaPanel(); updateSummaries(); }
async function pdFileExists(root, path){
  try{
    const seg = String(path).split('/').filter(Boolean);
    let d = root;
    for(let i = 0; i < seg.length - 1; i++) d = await d.getDirectoryHandle(seg[i]);
    await d.getFileHandle(seg[seg.length - 1]);
    return true;
  }catch(e){ return false; }
}
// แกนอัปโหลด: ย่อรูป → เขียนลง images/products/<รหัส>/ → คืนรายการพาธ (ไม่แตะข้อมูลสินค้า) · have = พาธที่ปลายทางมีอยู่แล้ว
async function pdProcess(all, have, onProgress){
  if(sbOn()) return pdProcessSb(all, have, onProgress);
  const slug = pdSlug(draft && draft.id);
  if(!slug){ toast('กรอกรหัสสินค้า (ตัวอักษรอังกฤษหรือตัวเลข) ในการ์ดข้อมูลสินค้าก่อน แล้วค่อยลากรูป', true); return null; }
  const files = all.filter(f => /^image\//.test(f.type) || REVIEW_IMG_RE.test(f.name));
  if(!files.length){ toast('ไม่พบไฟล์รูป ลากไฟล์ .jpg .png .webp มาวาง', true); return null; }
  const root = await rvGetRoot(false);
  if(!root) return null;
  const imgs = await root.getDirectoryHandle('images', { create: true });
  const prods = await imgs.getDirectoryHandle('products', { create: true });
  const dir = await prods.getDirectoryHandle(slug, { create: true });
  // เลขถัดไป = เลขสูงสุดของ <รหัส>-N ที่มีทั้งในโฟลเดอร์และในสินค้านี้ (ทุกแถว) + 1
  let next = 0;
  const re = new RegExp('^' + slug.replace(/[-_]/g, '\\$&') + '-(\\d+)\\.', 'i');
  const bump = n => { const m = re.exec(String(n).split('/').pop()); if(m) next = Math.max(next, +m[1]); };
  for await (const name of dir.keys()) bump(name);
  pdEveryImagePath().forEach(bump);
  const hmap = (await rvKvGet('pdHashMap')) || {}; // { sha: พาธ } รูปเดียวกัน → ใช้พาธเดิม ไม่เขียนไฟล์ซ้ำ
  const added = [], reused = [], already = [], fails = [];
  have = new Set(have);
  for(let i = 0; i < files.length; i++){
    const f = files[i];
    if(onProgress) onProgress(i + 1, files.length);
    try{
      const sha = await rvSha(f);
      const known = hmap[sha];
      if(known && await pdFileExists(root, known)){
        if(have.has(known)){ already.push(f.name); continue; }
        have.add(known); added.push(known); reused.push(f.name); continue;
      }
      const blob = await rvResize(f);
      if(!blob) throw new Error('resize');
      const name = `${slug}-${++next}.jpg`;
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(blob); await w.close();
      const path = PD_DIR + slug + '/' + name;
      hmap[sha] = path; have.add(path); added.push(path);
      pdPendingSet([...new Set([...pdPendingGet(), path])]);
    }catch(e){ fails.push(f.name); }
  }
  await rvKvSet('pdHashMap', hmap);
  return { added, reused, already, fails, nonImage: all.length - files.length };
}
// แบบ Supabase: ย่อรูป (ด้านยาวไม่เกิน 1200px, WebP, เป้าหมายไม่เกิน ~220KB) → อัปขึ้น products/<รหัส>/ → คืนลิงก์เต็ม
async function pdProcessSb(all, have, onProgress){
  const slug = pdSlug(draft && draft.id);
  if(!slug){ toast('กรอกรหัสสินค้า (ตัวอักษรอังกฤษหรือตัวเลข) ในการ์ดข้อมูลสินค้าก่อน แล้วค่อยลากรูป', true); return null; }
  const files = all.filter(f => /^image\//.test(f.type) || REVIEW_IMG_RE.test(f.name));
  if(!files.length){ toast('ไม่พบไฟล์รูป ลากไฟล์ .jpg .png .webp มาวาง', true); return null; }
  try{ await sbEnsureSession(); }catch(e){ toast(sbErrText(e), true); return null; }
  const hmap = (await rvKvGet('pdHashMapSb')) || {}; // { sha: ลิงก์ } รูปเดียวกัน → ใช้ลิงก์เดิม ไม่อัปซ้ำ
  const added = [], reused = [], already = [], fails = [];
  have = new Set(have);
  const tag = Date.now().toString(36);
  for(let i = 0; i < files.length; i++){
    const f = files[i];
    if(onProgress) onProgress(i + 1, files.length);
    try{
      const sha = await rvSha(f);
      const known = hmap[sha];
      if(known){
        if(have.has(known)){ already.push(f.name); continue; }
        have.add(known); added.push(known); reused.push(f.name); continue;
      }
      const blob = await imgCompress(f, 1200, 0.8, 220 * 1024);
      const url = await sbUpload(blob, `products/${slug}/${slug}-${tag}${i}.${sbExt(blob)}`);
      hmap[sha] = url; have.add(url); added.push(url);
    }catch(e){ fails.push(f.name + ' (' + sbErrText(e) + ')'); }
  }
  await rvKvSet('pdHashMapSb', hmap);
  return { added, reused, already, fails, nonImage: all.length - files.length };
}
// ทุกพาธรูปในสินค้านี้ (หลัก/แกลเลอรี/สี/ไซซ์/ตัวแปร/ของเสริม) ไว้นับเลขไฟล์ถัดไป ไม่ให้ชื่อชนกัน
function pdEveryImagePath(){
  const out = [];
  const row = o => { if(o){ if(o.image) out.push(String(o.image)); (o.images || []).forEach(x => x && out.push(String(x))); } };
  row(draft);
  [draft.colors, draft.sizes, draft.variants, draft.addons].forEach(arr => (arr || []).forEach(o => { row(o); (o.addons || []).forEach(row); }));
  return out;
}
function pdReportHtml(r, total){
  const rows = [];
  if(r.added.length) rows.push(`<p class="rv-add-ok">✓ เพิ่มแล้ว ${r.added.length} รูป — บันทึกในขั้นตอนที่ 5เพื่อให้หน้าร้านเห็น${sbOn() ? '' : ' แล้วอย่าลืมลากโฟลเดอร์ <b>images/products</b> ขึ้น GitHub'}</p>`);
  if(r.reused.length) rows.push(`<p class="rv-add-note">${r.reused.length} รูปเคยอัปโหลดแล้ว ใช้ไฟล์เดิมให้: ${r.reused.map(esc).join(', ')}</p>`);
  if(r.already.length) rows.push(`<p class="rv-add-note">ข้าม ${r.already.length} รูปที่มีอยู่แล้ว: ${r.already.map(esc).join(', ')}</p>`);
  if(r.fails.length) rows.push(`<p class="rv-add-err">อ่านรูปไม่ได้ ${r.fails.length} รูป: ${r.fails.map(esc).join(', ')}</p>`);
  if(r.nonImage) rows.push(`<p class="rv-add-note">ข้ามไฟล์ที่ไม่ใช่รูป ${r.nonImage} ไฟล์</p>`);
  return rows.join('');
}
// สรุปสั้นๆ ด้วย toast สำหรับจุดที่วาดใหม่ทั้งแผง (สี/ไซซ์/ของเสริม/หน้าต่างรูปเพิ่มเติม)
function pdToastResult(r, extra){
  if(r.added.length) toast(`เพิ่มแล้ว ${r.added.length} รูป${extra || ''} — กดบันทึกสินค้า${sbOn() ? '' : ' และลากโฟลเดอร์ images/products ขึ้น GitHub'}`);
  else if(r.already.length) toast('รูปนี้มีอยู่แล้ว ไม่ได้เพิ่มซ้ำ');
  if(r.fails.length) toast('อ่านรูปไม่ได้: ' + r.fails.join(', '), true);
}
async function pdUploadFiles(list){
  const all = Array.from(list || []);
  if(!draft || !all.length) return;
  const drop = document.querySelector('#panelMedia .pd-drop'), out = $('pdOut');
  if(drop) drop.classList.add('is-busy');
  try{
    const r = await pdProcess(all, pdAll(), (i, n) => { if(out) out.innerHTML = `<p class="rv-add-note">กำลังจัดการรูป ${i}/${n} …</p>`; });
    if(!r) return;
    if(r.added.length){
      const cur = pdAll();
      r.added.forEach(pth => { if(!cur.includes(pth)) cur.push(pth); });
      pdSetAll(cur);
    }
    pdRefresh();
    const o2 = $('pdOut'); if(o2) o2.innerHTML = pdReportHtml(r);
  }catch(e){
    toast('เพิ่มรูปไม่สำเร็จ: ' + (e.message || e), true);
  }finally{
    const d2 = document.querySelector('#panelMedia .pd-drop'); if(d2) d2.classList.remove('is-busy');
  }
}
/* ── รอบ 2: ช่องลากรูปของแต่ละสี / ไซซ์ / ของเสริม (data-pd-row = เส้นทางในสินค้า เช่น colors.0, sizes.1, addons.0) ── */
function pdRowDropHtml(path, single){
  return `<div class="pd-rowdrop" tabindex="0" role="button" data-pd-row="${esc(path)}"${single ? ' data-pd-single="1"' : ''}>📷 ลากรูปมาวาง หรือคลิกเลือกรูป<small>${single ? 'ใช้เป็นรูปของเสริมนี้ (ถ้าเลือกหลายรูปจะใช้รูปแรก)' : 'รูปแรกเป็นรูปหลักถ้ายังว่าง ที่เหลือเข้ารูปเพิ่มเติม'}</small>${sbOn() ? '<button type="button" class="btn btn-ghost btn-sm" data-lib="row" style="margin-top:6px">🖼 เลือกจากคลังรูป</button>' : ''}</div>`;
}
async function pdUploadToRow(path, list, single){
  if(!draft) return;
  const row = getPath(draft, path);
  if(!row) return;
  const zoneSel = `.pd-rowdrop[data-pd-row="${path}"]`;
  const zone = document.querySelector(zoneSel);
  if(zone) zone.classList.add('is-busy');
  try{
    const r = await pdProcess(Array.from(list || []), imgsOf(row), null);
    if(!r) return;
    if(r.added.length){
      if(single){
        row.image = r.added[0];
      }else{
        const cur = imgsOf(row);
        r.added.forEach(pth => { if(!cur.includes(pth)) cur.push(pth); });
        row.image = cur[0] || '';
        if(cur.length > 1) row.images = cur.slice(1); else delete row.images;
      }
      if(path.startsWith('addons')) renderAddonsPanel(); else renderPricePanel();
      renderMediaPanel(); // ให้กล่องเตือน "ยังไม่ได้อัปโหลดขึ้น GitHub" อัปเดต
      updateSummaries();
    }
    pdToastResult(r, single && r.added.length > 1 ? ' (ใช้รูปแรกเป็นรูปของเสริม)' : '');
  }catch(e){
    toast('เพิ่มรูปไม่สำเร็จ: ' + (e.message || e), true);
  }finally{
    const z2 = document.querySelector(zoneSel); if(z2) z2.classList.remove('is-busy');
  }
}
// หน้าต่าง "รูปเพิ่มเติม" ของตัวแปร: รูปแรกเป็นรูปหลักถ้ายังว่าง ที่เหลือต่อท้ายรูปเพิ่มเติม
async function pdUploadToModal(list){
  if(!draft || !im) return;
  const zone = document.querySelector('#imgBody .pd-rowdrop');
  if(zone) zone.classList.add('is-busy');
  try{
    const have = [im.main, ...im.list].map(x => String(x || '').trim()).filter(Boolean);
    const r = await pdProcess(Array.from(list || []), have, null);
    if(!r || !im) return;
    im.list = im.list.filter(x => String(x || '').trim());
    r.added.forEach(pth => {
      if(!String(im.main || '').trim()){ im.main = pth; im.mainChanged = true; }
      else if(!im.list.includes(pth) && pth !== im.main) im.list.push(pth);
    });
    renderImgModal();
    renderMediaPanel();
    pdToastResult(r);
  }catch(e){
    toast('เพิ่มรูปไม่สำเร็จ: ' + (e.message || e), true);
  }finally{
    const z2 = document.querySelector('#imgBody .pd-rowdrop'); if(z2) z2.classList.remove('is-busy');
  }
}
async function rvSha(file){
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function rvResize(file){
  const bmp = await createImageBitmap(file);
  const sc = Math.min(1, RV_MAX_SIDE / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * sc); cv.height = Math.round(bmp.height * sc);
  const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bmp, 0, 0, cv.width, cv.height);
  if(bmp.close) bmp.close();
  return new Promise(res => cv.toBlob(res, 'image/jpeg', RV_QUALITY));
}
async function rvUploadFiles(list){
  const all = Array.from(list || []);
  if(!rvm || !all.length) return;
  const files = all.filter(f => /^image\//.test(f.type) || REVIEW_IMG_RE.test(f.name));
  if(!files.length){ toast('ไม่พบไฟล์รูป ลากไฟล์ .jpg .png .webp มาวาง', true); return; }
  if(sbOn()) return rvUploadFilesSb(all, files);
  const drop = $('revDrop'), out = $('revAddOut');
  drop.classList.add('is-busy');
  try{
    const dir = await rvGetDir(false);
    if(!dir) return;
    // เลขถัดไป = เลขสูงสุดที่มีอยู่ทั้งในโฟลเดอร์และในรายการ + 1
    let next = 0;
    const bump = n => { const m = /review(\d+)/i.exec(String(n)); if(m) next = Math.max(next, +m[1]); };
    for await (const name of dir.keys()) bump(name);
    [...rvm.files, ...Object.keys(rvm.tags)].forEach(bump);
    const seen = new Set((await rvKvGet('rvHashes')) || []);
    const hmap = (await rvKvGet('rvHashMap')) || {};
    const added = [], dups = [], fails = [];
    for(let i = 0; i < files.length; i++){
      const f = files[i];
      out.innerHTML = `<p class="rv-add-note">กำลังจัดการรูป ${i + 1}/${files.length} …</p>`;
      try{
        const sha = await rvSha(f);
        if(seen.has(sha)){ dups.push(f.name); continue; }
        const blob = await rvResize(f);
        if(!blob) throw new Error('resize');
        const name = `review${++next}.jpg`;
        const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await w.write(blob); await w.close();
        seen.add(sha); hmap[name] = sha; added.push(name);
      }catch(e){ fails.push(f.name); }
    }
    await rvKvSet('rvHashes', [...seen]); await rvKvSet('rvHashMap', hmap);
    added.forEach(name => { const key = REVIEW_DIR + name; rvm.tags[key] = rvm.tags[key] || []; rvm.hidden.delete(key); rvm.files = rvm.files.filter(x => x !== key); });
    added.slice().reverse().forEach(name => rvm.files.unshift(REVIEW_DIR + name)); // ใหม่สุดอยู่หน้า
    if(added.length){
      rvPendingSet([...new Set([...rvPendingGet(), ...added])]);
      rvm.history = [];
      rvm.dirty = true; rvm.filter = 'all'; rvm.q = ''; $('revSearch').value = '';
    }
    const rows = [];
    if(added.length) rows.push(`<p class="rv-add-ok">✓ เพิ่มแล้ว ${added.length} รูป (${esc(added[0])}${added.length > 1 ? ' – ' + esc(added[added.length - 1]) : ''}) — กดบันทึกด้านล่างเพื่อให้หน้าร้านเห็น แล้วอย่าลืมลากโฟลเดอร์ขึ้น GitHub</p>`);
    if(dups.length) rows.push(`<p class="rv-add-note">ข้าม ${dups.length} รูปที่เคยอัปโหลดแล้ว: ${dups.map(esc).join(', ')}</p>`);
    if(fails.length) rows.push(`<p class="rv-add-err">อ่านรูปไม่ได้ ${fails.length} รูป: ${fails.map(esc).join(', ')}</p>`);
    if(all.length > files.length) rows.push(`<p class="rv-add-note">ข้ามไฟล์ที่ไม่ใช่รูป ${all.length - files.length} ไฟล์</p>`);
    out.innerHTML = rows.join('');
    renderReviewsModal();
  }catch(e){
    toast('เพิ่มรูปไม่สำเร็จ: ' + (e.message || e), true);
  }finally{
    drop.classList.remove('is-busy');
  }
}
// แบบ Supabase: ย่อรูป → อัปขึ้น reviews/ → ใช้ลิงก์เต็มเป็นคีย์รูปรีวิว (หน้าร้านรองรับคีย์แบบมี / อยู่แล้ว)
async function rvUploadFilesSb(all, files){
  const drop = $('revDrop'), out = $('revAddOut');
  drop.classList.add('is-busy');
  try{
    try{ await sbEnsureSession(); }catch(e){ toast(sbErrText(e), true); return; }
    const hmap = (await rvKvGet('rvShaUrlSb')) || {}; // { sha: ลิงก์ }
    const added = [], dups = [], fails = [];
    const tag = Date.now().toString(36);
    for(let i = 0; i < files.length; i++){
      const f = files[i];
      out.innerHTML = `<p class="rv-add-note">กำลังย่อและอัปโหลดรูป ${i + 1}/${files.length} …</p>`;
      try{
        const sha = await rvSha(f);
        if(hmap[sha]){ dups.push(f.name); continue; }
        const blob = await imgCompress(f, 1200, 0.78, 200 * 1024);
        const url = await sbUpload(blob, `reviews/review-${tag}${i}.${sbExt(blob)}`);
        hmap[sha] = url; added.push(url);
      }catch(e){ fails.push(f.name + ' (' + sbErrText(e) + ')'); }
    }
    await rvKvSet('rvShaUrlSb', hmap);
    added.forEach(key => { rvm.tags[key] = rvm.tags[key] || []; rvm.hidden.delete(key); rvm.files = rvm.files.filter(x => x !== key); });
    added.slice().reverse().forEach(key => rvm.files.unshift(key)); // ใหม่สุดอยู่หน้า
    if(added.length){
      rvm.history = [];
      rvm.dirty = true; rvm.filter = 'all'; rvm.q = ''; $('revSearch').value = '';
    }
    const rows = [];
    if(added.length) rows.push(`<p class="rv-add-ok">✓ เพิ่มแล้ว ${added.length} รูป — ระบบบันทึกให้อัตโนมัติ</p>`);
    if(dups.length) rows.push(`<p class="rv-add-note">ข้าม ${dups.length} รูปที่เคยอัปโหลดแล้ว: ${dups.map(esc).join(', ')}</p>`);
    if(fails.length) rows.push(`<p class="rv-add-err">อัปโหลดไม่ได้ ${fails.length} รูป: ${fails.map(esc).join(', ')}</p>`);
    if(all.length > files.length) rows.push(`<p class="rv-add-note">ข้ามไฟล์ที่ไม่ใช่รูป ${all.length - files.length} ไฟล์</p>`);
    out.innerHTML = rows.join('');
    renderReviewsModal();
  }catch(e){
    toast('เพิ่มรูปไม่สำเร็จ: ' + sbErrText(e), true);
  }finally{
    drop.classList.remove('is-busy');
  }
}
// เลิกทำ: เก็บภาพก่อนแก้ของป้ายสินค้า/สถานะซ่อน (ล้างทิ้งเมื่อเพิ่มรูปใหม่หรือลบไฟล์จริง เพราะย้อนไฟล์ไม่ได้)
function rvSnap(label, key){ return { tags: clone(rvm.tags), hidden: [...rvm.hidden], dirty: rvm.dirty, label: label || '', key: key || '' }; }
function rvPushSnap(s){ if(!rvm || !s) return; rvm.history.push(s); if(rvm.history.length > 30) rvm.history.shift(); }
function rvUndo(){
  if(!rvm || !rvm.history || !rvm.history.length) return;
  const s = rvm.history.pop();
  rvm.tags = s.tags; rvm.hidden = new Set(s.hidden); rvm.dirty = true;
  renderReviewsModal();
  toast('เลิกทำ: ' + (s.label || 'การแก้ไขล่าสุด'));
  if(s.key){ // เลื่อนไปที่รูปนั้นและกะพริบกรอบ ให้เห็นว่าอะไรเปลี่ยนกลับ
    const el = [...document.querySelectorAll('#revGrid [data-rv-key]')].find(x => x.dataset.rvKey === s.key);
    if(el){ el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('is-flash'); setTimeout(() => el.classList.remove('is-flash'), 1600); }
  }
}
// ดูรูปใหญ่ในหน้าต่างเดียวกัน: ← → เลื่อนดูรูปถัดไป · Esc หรือคลิกพื้นหลังเพื่อปิด
let rvZoom = null; // { keys, i }
function rvZoomEl(){
  let el = $('rvZoomView');
  if(el) return el;
  el = document.createElement('div');
  el.id = 'rvZoomView'; el.className = 'rv-zoomview'; el.hidden = true;
  el.innerHTML = '<button type="button" class="rv-zv-x" data-zv="close" aria-label="ปิด">✕</button>'
    + '<button type="button" class="rv-zv-nav is-prev" data-zv="prev" aria-label="รูปก่อนหน้า">‹</button>'
    + '<img alt="" class="rv-zv-img"><button type="button" class="rv-zv-nav is-next" data-zv="next" aria-label="รูปถัดไป">›</button>'
    + '<div class="rv-zv-cap"></div>';
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-zv]');
    if(b && b.dataset.zv === 'prev'){ rvZoomStep(-1); return; }
    if(b && b.dataset.zv === 'next'){ rvZoomStep(1); return; }
    rvZoomClose(); // ปุ่ม ✕ หรือคลิกที่พื้นหลัง/รูป
  });
  document.body.appendChild(el);
  return el;
}
function rvZoomOpen(k){
  if(!rvm) return;
  const keys = reviewVisibleKeys();
  const i = keys.indexOf(k);
  if(i < 0) return;
  rvZoom = { keys, i };
  rvZoomRender();
  rvZoomEl().hidden = false;
}
function rvZoomRender(){
  if(!rvZoom || !rvm) return;
  const el = rvZoomEl(), k = rvZoom.keys[rvZoom.i], ids = rvm.tags[k] || [];
  el.querySelector('.rv-zv-img').src = reviewSrc(k);
  el.querySelector('.rv-zv-cap').textContent = (rvZoom.i + 1) + ' / ' + rvZoom.keys.length + ' · ' + (ids.length ? 'สินค้า ' + ids.join(', ') : 'ยังไม่เลือกสินค้า');
  el.querySelectorAll('.rv-zv-nav').forEach(b => { b.hidden = rvZoom.keys.length < 2; });
}
function rvZoomStep(d){
  if(!rvZoom) return;
  const n = rvZoom.keys.length;
  rvZoom.i = (rvZoom.i + d + n) % n;
  rvZoomRender();
}
function rvZoomClose(){ rvZoom = null; const el = $('rvZoomView'); if(el) el.hidden = true; }
document.addEventListener('keydown', e => {
  if(!rvZoom) return;
  if(e.key === 'Escape'){ rvZoomClose(); e.preventDefault(); e.stopPropagation(); }
  else if(e.key === 'ArrowLeft'){ rvZoomStep(-1); e.preventDefault(); e.stopPropagation(); }
  else if(e.key === 'ArrowRight'){ rvZoomStep(1); e.preventDefault(); e.stopPropagation(); }
}, true);
// ตัวอย่างแกลเลอรีหน้าร้าน: รูปสินค้า แล้วต่อด้วยรูปรีวิวที่ผูกกับสินค้า (นับตามที่ยังไม่ได้บันทึกด้วย)
let rvPrevState = null;
function rvOpenPreview(pid){
  const p = catalog.find(x => x.id === pid);
  if(!rvm || !p) return;
  const base = [...new Set([p.image, ...(Array.isArray(p.images) ? p.images : [])].map(v => String(v || '').trim()).filter(Boolean))];
  if(!base.length){ const m = mainImageOf(p); if(m) base.push(m); }
  const rv = Object.keys(rvm.tags).filter(k => (rvm.tags[k] || []).includes(pid) && !rvm.hidden.has(k)).sort((a, b) => reviewNum(b) - reviewNum(a)).map(reviewSrc).filter(s => !base.includes(s));
  rvPrevState = { title: p.id + ' · ' + (p.name || ''), nBase: base.length, list: [...base.map(src => ({ src, review: false })), ...rv.map(src => ({ src, review: true }))], i: 0 };
  $('revPrev').hidden = false;
  rvRenderPreview();
}
function rvRenderPreview(){
  const st = rvPrevState; if(!st) return;
  $('revPrevTitle').textContent = st.title;
  const cur = st.list[st.i];
  $('revPrevMain').innerHTML = cur ? `<img src="${esc(cur.src)}" alt="">` : '<p class="rv-pick-empty">สินค้านี้ยังไม่มีรูป</p>';
  $('revPrevThumbs').innerHTML = st.list.map((o, i) => `<button type="button" class="rv-prev-thumb${i === st.i ? ' is-on' : ''}${o.review ? ' is-review' : ''}" data-i="${i}"><img src="${esc(o.src)}" alt="" loading="lazy"></button>`).join('')
    + `<span class="rv-prev-count">รูปสินค้า ${st.nBase} · รูปรีวิว ${st.list.length - st.nBase}</span>`;
}
function rvClosePreview(){ rvPrevState = null; $('revPrev').hidden = true; }
// เลือกสินค้าให้รูป: แตะรูป → เลือกสินค้า → เสร็จ (ใช้เมื่อเปิดจากเมนู "รีวิวลูกค้า" ไม่ได้เลือกสินค้าไว้)
let rvPickKey = null;
function rvOpenPick(k){
  if(!rvm) return;
  rvPickKey = k;
  const ids = rvm.tags[k] || [];
  $('revPickImg').src = reviewSrc(k);
  $('revPickCur').textContent = ids.length ? 'ตอนนี้เป็นของสินค้า ' + ids.join(', ') : 'ยังไม่ได้เลือกสินค้า — พิมพ์ค้นหาแล้วแตะสินค้าที่ต้องการ';
  const pb = $('revPickPrev'); pb.hidden = !ids.length; pb.dataset.rvPrev = ids[0] || ''; pb.textContent = ids.length ? '👁 ดูตัวอย่างหน้าร้านของ ' + ids[0] : '';
  $('revPickQ').value = '';
  $('revPick').hidden = false;
  rvRenderPick();
  setTimeout(() => $('revPickQ').focus(), 0);
}
function rvClosePick(){ rvPickKey = null; $('revPick').hidden = true; }
function rvRenderPick(){
  if(!rvm || !rvPickKey) return;
  const q = $('revPickQ').value.trim().toLowerCase();
  const cur = rvm.tags[rvPickKey] || [];
  const hit = catalog.filter(p => !q || (String(p.id) + ' ' + String(p.name || '')).toLowerCase().includes(q));
  const rows = hit.slice(0, 40).map(p => `<button type="button" class="rv-pick-item${cur.includes(p.id) ? ' is-on' : ''}" data-pid="${esc(p.id)}">${thumbHtml(mainImageOf(p), 'rv-opt-img')}<span><b>${esc(p.id)}</b> ${esc(p.name || '')}</span></button>`);
  if(cur.length && !q) rows.unshift('<button type="button" class="rv-pick-item is-remove" data-pid="">เอารูปนี้ออกจากสินค้า (ไม่ระบุสินค้า)</button>');
  $('revPickList').innerHTML = rows.length ? rows.join('') + (hit.length > 40 ? '<p class="rv-pick-empty">แสดง 40 รายการแรก — พิมพ์เพิ่มเพื่อกรอง</p>' : '') : '<p class="rv-pick-empty">ไม่พบสินค้าที่ตรงกับคำค้น</p>';
}
function rvPickChoose(pid){
  const k = rvPickKey;
  if(!rvm || !k) return;
  const before = JSON.stringify(rvm.tags[k] || []);
  const snap = rvSnap(pid ? `เลือกสินค้า ${pid} ให้รูปนี้` : 'เอารูปออกจากสินค้า', k);
  if(pid) rvm.tags[k] = [pid];
  else if(k.includes('/')) rvm.tags[k] = [];
  else delete rvm.tags[k];
  const same = before === JSON.stringify(rvm.tags[k] || []); // เลือกค่าเดิม = ไม่มีอะไรเปลี่ยน ไม่เก็บเป็นขั้นเลิกทำ
  if(!same){ rvPushSnap(snap); rvm.dirty = true; }
  rvClosePick();
  renderReviewsModal();
  toast(same ? 'รูปนี้เป็นของ ' + pid + ' อยู่แล้ว — ไม่มีอะไรเปลี่ยน' : (pid ? 'เลือกสินค้า ' + pid + ' ให้รูปนี้แล้ว · ถ้าผิดกด “เลิกทำ”' : 'เอารูปออกจากสินค้าแล้ว · ถ้าผิดกด “เลิกทำ”'));
}
async function persistReviewTags(next, hidden){
  const hide = hidden || reviewHidden;
  const clean = {};
  Object.keys(next).sort((a, b) => reviewNum(a) - reviewNum(b)).forEach(k => { if(k !== REVIEW_HIDDEN_KEY && next[k] && (next[k].length || k.includes('/'))) clean[k] = next[k]; });
  const doc = Object.assign({}, clean);
  if(hide.size) doc[REVIEW_HIDDEN_KEY] = [...hide].sort();
  setSaveState('กำลังบันทึก…', 'is-saving');
  try{
    await dataSetDoc('catalog', {
      reviewsJson: JSON.stringify(doc),
      reviewsUpdatedAt: new Date().toISOString()
    }, { merge: true });
    reviewTags = clean;
    reviewHidden = new Set(hide);
    setSaveState('บันทึกแล้ว · หน้าร้านอัปเดตทันที');
    return true;
  } catch(err){
    setSaveState('บันทึกไม่สำเร็จ', 'is-error');
    toast(err.code === 'permission-denied'
      ? 'บันทึกรูปรีวิวไม่ได้ — ระบบยังไม่อนุญาต กรุณาแจ้งผู้ดูแลระบบ'
      : 'บันทึกไม่สำเร็จ ลองอีกครั้ง ถ้ายังไม่ได้ให้แจ้งผู้ดูแลระบบ', true);
    console.error(err);
    return false;
  }
}

// หน้าต่างรูปรีวิว = กริดรูปเดียว · เปิดจากหน้าแก้ไขสินค้า (มีรหัสสินค้า) = กดรูปเพื่อเลือก/เอาออกจากสินค้านั้น
// หน้าร้านเห็นรูปนี้เองไหม: path เต็ม (เพิ่มจากหลังบ้าน) = เห็น · ชื่อไฟล์เฉยๆ = ต้องอยู่ใน list.json (ถ้าไม่มี list.json หน้าร้านเดา review1..200.jpg)
function reviewIsLive(k){
  if(String(k).includes('/')) return true;
  if(scanListedNames.size) return scanListedNames.has(k);
  return /^review\d{1,3}\.jpg$/.test(k);
}

async function openReviewsModal(productId){
  rvm = { files: [], tags: clone(reviewTags), hidden: new Set(reviewHidden), filter: 'all', q: '', ctx: null, loading: true, dirty: false, history: [] };
  const prod = productId ? catalog.find(p => p.id === productId) : null;
  if(prod){ rvm.ctx = prod.id; rvm.filter = 'prod'; } // เปิดจากหน้าแก้ไขสินค้า → เลือกรูปให้สินค้านั้น
  $('revSearch').value = '';
  $('revAddOut').innerHTML = '';
  $('revScrim').hidden = false;
  renderReviewsModal();
  rvm.files = await scanReviewFiles();
  if(!rvm) return; // ปิดหน้าต่างไปก่อนสแกนเสร็จ
  // ป้ายสินค้าที่ผูกไว้กับชื่อเฉยๆ ของไฟล์ที่ตอนนี้อยู่เป็น path เต็มแล้ว → รวมเข้าไปที่ path เต็ม
  Object.keys(rvm.tags).forEach(k => {
    if(k.includes('/')) return;
    const f = REVIEW_DIR + k;
    if(rvm.tags[f]){ rvm.tags[f] = [...new Set([...rvm.tags[f], ...rvm.tags[k]])]; delete rvm.tags[k]; }
  });
  rvm.loading = false;
  if(!rvm.ctx && rvm.files.some(k => !rvm.hidden.has(k) && !(rvm.tags[k] || []).length)) rvm.filter = 'none'; // เปิดจากเมนู → เริ่มที่รูปที่ยังไม่ผูกสินค้า
  renderReviewsModal();
}

async function closeReviewsModal(force){
  if(!rvm) return;
  clearTimeout(rvSaveTimer);
  if(rvm.dirty && !force){
    const ok = await rvAutoSave();
    if(!ok){
      const go = await askConfirm('บันทึกไม่สำเร็จ', 'การแก้ไขล่าสุดยังไม่ถูกบันทึก ปิดเลยไหม?', 'ปิดโดยไม่บันทึก');
      if(!go) return;
    }
  }
  const changed = !!(rvm && rvm.saved);
  $('revScrim').hidden = true;
  rvClosePick(); rvClosePreview(); rvZoomClose();
  rvm = null;
  if(changed && draft){ reviewPanelFor = null; renderReviewsPanel(); updateSummaries(); }
}

// ลบรูป: รูปบน Supabase = ลบไฟล์จริงถาวร (ถามยืนยันก่อน) · รูปเก่าที่ไม่ได้อยู่บน Supabase ลบไฟล์ให้ไม่ได้ จึงแค่เอาออกจากหน้าร้าน
async function rvDelete(k){
  if(!rvm || !k) return;
  const sbPath = sbOn() ? sbPathOf(k) : null;
  if(!sbPath){ rvHide(k); renderReviewsModal(); return; }
  const ok = await askConfirm('ลบรูปนี้?', 'รูปจะถูกลบถาวร และกู้คืนไม่ได้', 'ลบรูป');
  if(!ok || !rvm) return;
  try{ await sbRemove([sbPath]); }catch(e){ toast('ลบรูปไม่ได้: ' + sbErrText(e) + ' (ยังไม่มีอะไรถูกลบ)', true); return; }
  if(!rvm) return;
  delete rvm.tags[k]; rvm.hidden.delete(k); rvm.files = rvm.files.filter(x => x !== k);
  rvm.history = []; // ไฟล์ถูกลบแล้ว เลิกทำย้อนไม่ได้
  rvm.dirty = true;
  const sm = (await rvKvGet('rvShaUrlSb')) || {};
  Object.keys(sm).forEach(h => { if(sm[h] === k) delete sm[h]; }); // ให้อัปโหลดรูปเดิมซ้ำได้อีก
  await rvKvSet('rvShaUrlSb', sm);
  if(!rvm) return;
  renderReviewsModal();
  rvAutoSave();
  toast('ลบรูปแล้ว');
}
function rvHide(k){
  if(!rvm || !k || rvm.hidden.has(k)) return;
  rvPushSnap(rvSnap('ลบรูป', k));
  rvm.hidden.add(k); rvm.dirty = true;
}
// รูปที่ระบบเจอในโฟลเดอร์แต่หน้าร้านยังไม่เห็น → ย้ายเป็น path เต็ม (พร้อมป้ายสินค้าเดิม) หน้าร้านจะเห็นหลังกดบันทึก
function rvGoLive(){
  if(!rvm) return;
  rvm.history = [];
  const todo = rvm.files.filter(k => !rvm.hidden.has(k) && !reviewIsLive(k));
  if(!todo.length) return;
  const keys = todo.map(k => REVIEW_DIR + k);
  todo.forEach(k => {
    const key = REVIEW_DIR + k;
    rvm.tags[key] = [...new Set([...(rvm.tags[key] || []), ...(rvm.tags[k] || [])])];
    delete rvm.tags[k];
  });
  rvm.files = [...keys, ...rvm.files.filter(x => !todo.includes(x) && !keys.includes(x))];
  rvm.dirty = true;
  toast(`เพิ่มเข้าหน้าร้าน ${todo.length} รูปแล้ว`);
  renderReviewsModal();
}

// ───── กริดรูปทั้งหมด ─────
function reviewVisibleKeys(){
  const q = (rvm.q || '').trim().toLowerCase();
  return rvm.files.filter(k => {
    const ids = rvm.tags[k] || [];
    if(q){ // ค้นด้วยรหัสหรือชื่อสินค้าที่เลือกไว้
      const hay = ids.map(id => { const p = catalog.find(x => x.id === id); return id + ' ' + ((p && p.name) || ''); }).join(' ').toLowerCase();
      if(!hay.includes(q)) return false;
    }
    if(rvm.filter === 'hidden') return rvm.hidden.has(k);
    if(rvm.hidden.has(k)) return false;
    if(rvm.filter === 'notlive') return !reviewIsLive(k);
    if(rvm.filter === 'none') return !ids.length;
    if(rvm.filter === 'tagged') return ids.length > 0;
    if(rvm.filter === 'prod') return !!rvm.ctx && ids.includes(rvm.ctx);
    return true;
  });
}

function renderReviewAll(){
  const ctxP = rvm.ctx ? catalog.find(p => p.id === rvm.ctx) : null;
  const live = rvm.files.filter(k => !rvm.hidden.has(k));
  const nHidden = rvm.files.length - live.length;
  const notLive = live.filter(k => !reviewIsLive(k));
  if(rvm.filter === 'hidden') rvm.filter = 'all';
  if(rvm.filter === 'notlive' && !notLive.length) rvm.filter = 'all';
  const nNoneAll = live.filter(k => !(rvm.tags[k] || []).length).length;
  const nMine = ctxP ? live.filter(k => (rvm.tags[k] || []).includes(ctxP.id)).length : 0;

  $('revSummary').innerHTML = rvm.loading ? '' :
    `<span><b>${live.length}</b> รูป</span>
     ${!ctxP && nNoneAll ? `<span class="is-warn">ยังไม่ได้เลือกสินค้า <b>${nNoneAll}</b> รูป — แตะรูปเพื่อเลือกสินค้า</span>` : (!ctxP && live.length ? '<span class="is-ok">✓ เลือกสินค้าครบทุกรูปแล้ว</span>' : '')}
     ${notLive.length ? `<span class="is-warn">ยังไม่แสดงในหน้าร้าน <b>${notLive.length}</b> รูป</span>` : ''}
     ${notLive.length ? `<button type="button" class="btn btn-primary btn-sm" data-rv-golive>แสดงรูปเหล่านี้ในหน้าร้าน (${notLive.length})</button>` : ''}`;

  $('revCtx').innerHTML = ctxP
    ? `<div class="rv-ctx">${thumbHtml(mainImageOf(ctxP), 'rv-opt-img')}<div><b>${esc(ctxP.id)} · ${esc(ctxP.name || '')}</b><span>กดรูปที่เป็นสินค้านี้เพื่อเลือก (กดซ้ำเพื่อเอาออก) · เลือกแล้ว ${nMine} รูป</span></div><button type="button" class="btn btn-ghost btn-sm" data-rv-prev="${esc(ctxP.id)}">👁 ดูตัวอย่างหน้าร้าน</button></div>`
    : '';
  const nNone = live.filter(k => !(rvm.tags[k] || []).length).length;
  const chips = [['all', `ทั้งหมด (${live.length})`], ['none', `ยังไม่เลือกสินค้า (${nNone})`], ['tagged', `เลือกสินค้าแล้ว (${live.length - nNone})`]];
  if(ctxP) chips.push(['prod', `ของ ${ctxP.id} (${nMine})`]);
  $('revFilter').innerHTML = chips.map(([k, t]) => `<button type="button" class="rv-chip${rvm.filter === k ? ' is-on' : ''}" data-rv-filter="${k}">${esc(t)}</button>`).join('');

  const keys = reviewVisibleKeys();
  $('revGrid').innerHTML = rvm.loading
    ? '<p class="rv-empty">กำลังค้นหารูปรีวิว …</p>'
    : keys.length ? keys.map(k => {
        const ids = rvm.tags[k] || [];
        const bad = ids.filter(id => !catalog.some(p => p.id === id));
        const isHid = rvm.hidden.has(k);
        const mine = !isHid && !!(ctxP && ids.includes(ctxP.id));
        const idTxt = !ids.length ? 'ยังไม่เลือกสินค้า' : esc(ids.join(', ')) + (bad.length ? ' (ไม่พบสินค้านี้)' : '');
        const label = `<span class="rv-label${!ids.length ? ' is-none' : ''}${bad.length ? ' is-bad' : ''}"><span class="rv-fn">${isHid ? 'ลบแล้ว' : idTxt}</span></span>`;
        const badge = (!isHid && !reviewIsLive(k)) ? '<span class="rv-badge" title="หน้าร้านยังไม่เห็นรูปนี้ — กดปุ่ม “แสดงรูปเหล่านี้ในหน้าร้าน”">⚠ ยังไม่แสดงในหน้าร้าน</span>' : '';
        return `<button type="button" class="rv-tile${mine ? ' is-sel' : ''}${isHid ? ' is-hidden' : ''}${ctxP && ids.length && !mine && !isHid ? ' is-other' : ''}" data-rv-key="${esc(k)}">
          <img src="${esc(reviewSrc(k))}" alt="" loading="lazy" decoding="async">
          ${mine ? '<span class="rv-check">✓</span>' : ''}
          ${badge}
          <span class="rv-zoom" role="button" title="ดูรูปใหญ่" data-rv-zoom>⤢</span>
          <span class="rv-del" role="button" data-rv-del title="ลบรูปนี้">🗑</span>
          ${label}
        </button>`;
      }).join('')
    : `<p class="rv-empty">${rvm.files.length ? (rvm.filter === 'none' && !rvm.q ? '🎉 เลือกสินค้าครบทุกรูปแล้ว — กด “ทั้งหมด” เพื่อดูรูปทั้งหมด' : 'ไม่มีรูปที่ตรงกับตัวกรอง/คำค้นนี้') : 'ยังไม่มีรูปรีวิว — ลากรูปมาวางที่ช่องด้านบนได้เลย'}</p>`;
}

function renderReviewsModal(){
  if(!rvm) return;
  renderReviewAll();
  const lastU = rvm.history && rvm.history.length ? rvm.history[rvm.history.length - 1] : null;
  $('revUndo').hidden = !lastU; $('revUndo').disabled = !lastU; // ไม่มีอะไรให้เลิกทำ = ซ่อนปุ่ม
  $('revUndo').title = lastU ? 'เลิกทำ: ' + lastU.label : '';
  const failed = rvm.saveState === 'error' && rvm.errStamp === rvStamp();
  if(rvm.dirty && !failed) rvScheduleSave(); // มีอะไรเปลี่ยน → บันทึกเอง (ถ้าเพิ่งบันทึกไม่สำเร็จ จะลองใหม่เมื่อมีการแก้ไขครั้งถัดไป)
  $('revHint').textContent = failed ? 'บันทึกไม่สำเร็จ — แก้ไขอีกครั้งเพื่อลองบันทึกใหม่'
    : rvm.dirty ? 'กำลังบันทึก…'
    : rvm.saved ? '✓ บันทึกอัตโนมัติแล้ว' : '';
  $('revHint').classList.toggle('is-info', !failed && (rvm.dirty || !!rvm.saved));
}

// บันทึกอัตโนมัติ: แก้อะไรแล้วระบบบันทึกให้เองภายในไม่ถึงวินาที (ไม่มีปุ่มบันทึก)
let rvSaveTimer = null, rvSavePromise = null;
function rvStamp(){ return JSON.stringify([rvm.tags, [...rvm.hidden]]); }
function rvScheduleSave(){ clearTimeout(rvSaveTimer); rvSaveTimer = setTimeout(() => { rvAutoSave(); }, 700); }
async function rvAutoSave(){
  clearTimeout(rvSaveTimer);
  if(rvSavePromise){ try{ await rvSavePromise; }catch(_){} }
  if(!rvm || !rvm.dirty) return true;
  const m = rvm, stamp = rvStamp();
  m.saveState = 'saving';
  rvSavePromise = persistReviewTags(clone(m.tags), new Set(m.hidden));
  let ok = false;
  try{ ok = await rvSavePromise; }catch(_){ ok = false; }
  rvSavePromise = null;
  if(rvm !== m) return ok;
  if(ok){
    m.saved = true; m.errStamp = null;
    if(rvStamp() === stamp){ m.dirty = false; m.saveState = 'saved'; } else rvScheduleSave(); // มีแก้เพิ่มระหว่างบันทึก
  } else { m.saveState = 'error'; m.errStamp = stamp; }
  renderReviewsModal();
  return ok;
}

// การ์ด "รูปรีวิวลูกค้า" ในหน้าแก้ไขสินค้า
function renderReviewsPanel(){
  const box = $('panelReviews');
  if(!box || !draft) return;
  const id = String(draft.id || '').trim();
  reviewPanelFor = String(draft.id || '');
  const keys = reviewKeysOf(id);
  box.innerHTML = `
    <div class="rv-panel">
      ${keys.slice(0, 8).map(k => `<img class="rv-mini" src="${esc(reviewSrc(k))}" alt="" loading="lazy">`).join('')}
      ${keys.length > 8 ? `<span class="field-hint" style="margin:0">+${keys.length - 8}</span>` : ''}
      <button type="button" class="btn btn-ghost" data-act="manage-reviews"${id ? '' : ' disabled'}>${keys.length ? 'จัดการรูปรีวิวของสินค้านี้' : 'เลือกรูปรีวิวให้สินค้านี้'}</button>
      <p class="rv-panel-note">${id
        ? 'รูปรีวิวจะต่อท้ายแกลเลอรีของสินค้านี้บนหน้าร้าน (ไม่เป็นรูปปกและไม่อยู่ในภาพแคตตาล็อก) · รูปรีวิวบันทึกอัตโนมัติ ไม่ต้องกด “บันทึกสินค้า”'
        : 'ใส่รหัสสินค้าในการ์ด “ข้อมูลสินค้า” ก่อน จึงจะเลือกรูปรีวิวได้'}</p>
    </div>`;
}

/* ───────────────── จัดการหมวดหมู่ / ชนิดดอกไม้ / ขนาด ─────────────────
   เก็บในเอกสารเดียวกับสินค้า (ช่อง optionsJson) หน้าร้านอ่านชุดเดียวกัน
   แก้ชื่อ = แก้ชื่อในสินค้าที่ใช้ค่านั้นให้ด้วย · ลบได้เฉพาะรายการที่ไม่มีสินค้าใช้อยู่ (รวมสินค้าที่ซ่อนไว้) */

let om = null;   // { tab:'cats'|'flowers'|'sizes', sizeCat:int, cats:[{orig,name,sizes:[{orig,name}]}], flowers:[{orig,name}] }

// ป้ายขนาดทั้งหมดของสินค้า (ระดับสินค้า + ไซซ์ + คู่ผสม)
function allTagsOf(p){
  return [
    ...sizeTagsOf(p),
    ...(p.sizes || []).map(s => s && s.tag),
    ...(p.variants || []).map(v => v && v.tag),
  ].flatMap(v => String(v ?? '').split(',')).map(v => v.trim()).filter(Boolean);
}

function useCount(kind, name, cat){
  const n = String(name ?? '').trim();
  if(!n) return 0;
  if(kind === 'cats') return catalog.filter(p => String(p.cat ?? '').trim() === n).length;
  if(kind === 'flowers') return catalog.filter(p => String(p.flowerType ?? '').trim() === n).length;
  if(kind === 'tones' || kind === 'occasions'){
    const has = (o, k) => !!o && Array.isArray(o[k]) && o[k].includes(n);
    return catalog.filter(p => has(p, kind) || (p.variants || []).some(v => has(v, kind))).length;
  }
  if(!cat) return 0;
  return catalog.filter(p => String(p.cat ?? '').trim() === cat && allTagsOf(p).includes(n)).length;
}

function openOptionsModal(){
  const used = [...new Set(catalog.map(p => String(p.cat ?? '').trim()).filter(Boolean))];
  const names = [...SHOP_CATS, ...used.filter(c => !SHOP_CATS.includes(c))];
  om = {
    tab: 'cats',
    sizeCat: 0,
    cats: names.map(n => ({ orig: n, name: n, sizes: (CATEGORY_SIZE_TAGS[n] || []).map(s => ({ orig: s, name: s })) })),
    flowers: FLOWER_TYPE_TAGS.map(n => ({ orig: n, name: n })),
    occasions: OCCASION_TAGS.map(n => ({ orig: n, name: n })),
    tones: TONE_TAGS.map(n => ({ orig: n, name: n })),
    menu: MENU_ORDER.map(k => ({ orig: k, name: k }))
  };
  $('optScrim').hidden = false;
  renderOptionsModal();
}

function closeOptionsModal(){
  $('optScrim').hidden = true;
  om = null;
}

function omList(){
  if(om.tab === 'cats') return om.cats;
  if(om.tab === 'flowers') return om.flowers;
  if(om.tab === 'occasions') return om.occasions;
  if(om.tab === 'tones') return om.tones;
  if(om.tab === 'menu') return om.menu;
  const c = om.cats[om.sizeCat];
  return c ? c.sizes : [];
}

function renderOptionsModal(focusIdx){
  document.querySelectorAll('#optTabs .om-tab').forEach(b => {
    const on = b.dataset.tab === om.tab;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-selected', String(on));
  });
  const kind = om.tab;
  $('optAddRow').style.display = kind === 'menu' ? 'none' : ''; // ลำดับเมนูมีรายการตายตัว ไม่เพิ่ม/ลบ แค่เลื่อนขึ้นลง
  if(kind === 'menu'){
    const items = om.menu;
    $('optBody').innerHTML = '<p class="om-note">ลำดับในรายการนี้ = ลำดับเมนูบนหัวเว็บ (จอคอม) จากซ้ายไปขวา · มือถือไม่มีเมนูนี้ ใช้ตัวกรองแทน · “โอกาสพิเศษ” และ “โทนสี” จะโผล่บนเมนูเมื่อมีสินค้าติดค่านั้นแล้วเท่านั้น</p>'
      + items.map((r, i) => `<div class="om-row" data-i="${i}">
        <span class="om-menu-n">${i + 1}</span>
        <span class="om-menu-label">${esc(MENU_LABELS[r.orig] || r.orig)}</span>
        <button type="button" class="om-ico" data-act="up" title="เลื่อนขึ้น (ไปทางซ้าย)" aria-label="เลื่อนขึ้น"${i === 0 ? ' disabled' : ''}>▲</button>
        <button type="button" class="om-ico" data-act="down" title="เลื่อนลง (ไปทางขวา)" aria-label="เลื่อนลง"${i === items.length - 1 ? ' disabled' : ''}>▼</button>
      </div>`).join('');
    omValidateUI();
    return;
  }
  let head = '';
  if(kind === 'cats'){
    $('optAddLabel').textContent = 'เพิ่มหมวดหมู่';
    head = '<p class="om-note">ลำดับในรายการนี้ = ลำดับแท็บหมวดบนหน้าร้าน · หมวดใหม่ยังไม่มีตัวกรองขนาด (ไปเพิ่มที่แท็บ “ขนาด”)</p>';
  } else if(kind === 'occasions' || kind === 'tones'){
    const isTone = kind === 'tones';
    $('optAddLabel').textContent = isTone ? 'เพิ่มโทนสี' : 'เพิ่มโอกาสพิเศษ';
    head = `<p class="om-note">ลำดับในรายการนี้ = ลำดับปุ่มบนหน้าร้าน · ${isTone ? 'ตั้งชื่อโทนให้ลูกค้าเข้าใจทันที เช่น ชมพู ขาว/ครีม คละสี' : 'ตั้งชื่อให้ลูกค้าเข้าใจทันที เช่น วันเกิด รับปริญญา'} · ไปติ๊กให้สินค้าแต่ละชิ้นที่หน้าแก้ไขสินค้า · หน้าร้านโชว์เฉพาะค่าที่มีสินค้าติดอยู่</p>`;
  } else if(kind === 'flowers'){
    $('optAddLabel').textContent = 'เพิ่มชนิดดอกไม้';
    head = '<p class="om-note">ตัวกรองบนหน้าร้านและหลังบ้านเรียงตามจำนวนสินค้า มากไปน้อย · ช่องเลือกในหน้าแก้ไขสินค้าเรียงตามรายการนี้</p>';
  } else {
    $('optAddLabel').textContent = 'เพิ่มขนาด';
    if(om.sizeCat >= om.cats.length) om.sizeCat = 0;
    head = `<select class="bulk-select om-catpick" id="optSizeCat" aria-label="เลือกหมวดหมู่">${om.cats.map((c, i) =>
      `<option value="${i}"${i === om.sizeCat ? ' selected' : ''}>${esc(c.name.trim() || '(หมวดใหม่ยังไม่ตั้งชื่อ)')}</option>`).join('')}</select>`;
  }
  const list = omList();
  const catOrig = kind === 'sizes' ? (om.cats[om.sizeCat] || {}).orig : null;
  const rows = list.map((r, i) => {
    const n = r.orig == null ? 0 : useCount(kind, r.orig, catOrig);
    const core = kind === 'cats' && r.orig === CORE_CAT;
    const delOff = core || n > 0;
    const delTip = core ? 'หมวดหลักของร้าน ลบไม่ได้' : n ? `มีสินค้าใช้อยู่ ${n} ชิ้น ลบไม่ได้` : 'ลบ';
    return `<div class="om-row" data-i="${i}">
      <input type="text" value="${esc(r.name)}" maxlength="60" placeholder="ชื่อ" aria-label="ชื่อ"${core ? ' readonly title="หมวดหลักของร้าน แก้ชื่อไม่ได้"' : ''}>
      ${r.orig != null ? `<span class="om-use">${n ? `ใช้อยู่ ${n} ชิ้น` : 'ยังไม่มีสินค้าใช้'}</span>` : ''}
      <button type="button" class="om-ico" data-act="up" title="เลื่อนขึ้น" aria-label="เลื่อนขึ้น"${i === 0 ? ' disabled' : ''}>▲</button>
      <button type="button" class="om-ico" data-act="down" title="เลื่อนลง" aria-label="เลื่อนลง"${i === list.length - 1 ? ' disabled' : ''}>▼</button>
      <button type="button" class="om-ico om-del" data-act="del" title="${esc(delTip)}" aria-label="ลบ"${delOff ? ' disabled' : ''}>✕</button>
    </div>`;
  }).join('');
  $('optBody').innerHTML = head + (rows || '<p class="om-empty">ยังไม่มีรายการ กด “เพิ่ม” ด้านล่าง</p>');
  omValidateUI();
  if(focusIdx != null){
    const inp = $('optBody').querySelectorAll('.om-row input')[focusIdx];
    if(inp){ inp.focus(); inp.select(); }
  }
}

// คืนข้อความปัญหาแรกที่พบ (ว่าง = บันทึกได้)
function omProblem(){
  const check = (arr, label) => {
    const seen = new Set();
    for(const r of arr){
      const n = r.name.trim();
      if(!n){
        if(r.orig != null) return `${label}: มีชื่อที่เว้นว่าง — พิมพ์ชื่อ หรือกด ✕ ลบแถวนั้น`;
        continue;
      }
      if(n === 'ทั้งหมด') return `${label}: ใช้ชื่อ “ทั้งหมด” ไม่ได้ (เป็นปุ่มของระบบ)`;
      if(n.includes(',')) return `${label}: ห้ามมีเครื่องหมายจุลภาค (,) ในชื่อ “${n}”`;
      if(seen.has(n)) return `${label}: ชื่อ “${n}” ซ้ำกัน`;
      seen.add(n);
    }
    return '';
  };
  if(!om.cats.some(c => c.name.trim())) return 'ต้องมีหมวดหมู่อย่างน้อย 1 หมวด';
  return check(om.cats, 'หมวดหมู่')
    || check(om.flowers, 'ชนิดดอกไม้')
    || check(om.occasions, 'โอกาสพิเศษ')
    || check(om.tones, 'โทนสี')
    || om.cats.map(c => check(c.sizes, `ขนาดของ “${c.name.trim() || 'หมวดใหม่'}”`)).find(Boolean)
    || '';
}

function omValidateUI(){
  const msg = omProblem();
  $('optHint').textContent = msg;
  $('optSave').disabled = !!msg;
}

function optAddRow(){
  if(!om) return;
  if(om.tab === 'sizes' && !om.cats[om.sizeCat]){
    toast('ยังไม่มีหมวดหมู่ ไปเพิ่มที่แท็บ “หมวดหมู่” ก่อน', true);
    return;
  }
  const list = omList();
  list.push(om.tab === 'cats' ? { orig: null, name: '', sizes: [] } : { orig: null, name: '' });
  renderOptionsModal(list.length - 1);
  $('optBody').scrollTop = $('optBody').scrollHeight;
}

// เปลี่ยนชื่อในสินค้า (แก้พร้อมกันทีเดียว ไม่ไล่ต่อเป็นทอด จึงสลับชื่อกันได้) คืนจำนวนสินค้าที่ถูกแก้
function applyRenames(list, catMap, flowerMap, sizeMaps, toneMap = new Map(), occMap = new Map()){
  let changed = 0;
  list.forEach(p => {
    let touched = false;
    const oldCat = String(p.cat ?? '').trim();
    const m = sizeMaps.get(oldCat);
    if(m){
      const ren = s => {
        const parts = String(s ?? '').split(',').map(x => x.trim());
        if(!parts.some(x => m.has(x))) return s;
        touched = true;
        return parts.map(x => (m.has(x) ? m.get(x) : x)).filter(Boolean).join(', ');
      };
      if(Array.isArray(p.size)) p.size = p.size.map(ren);
      else if(p.size) p.size = ren(p.size);
      (p.sizes || []).forEach(s => { if(s && s.tag) s.tag = ren(s.tag); });
      (p.variants || []).forEach(v => { if(v && v.tag) v.tag = ren(v.tag); });
    }
    if(catMap.has(oldCat)){ p.cat = catMap.get(oldCat); touched = true; }
    const f = String(p.flowerType ?? '').trim();
    if(flowerMap.has(f)){ p.flowerType = flowerMap.get(f); touched = true; }
    [['tones', toneMap], ['occasions', occMap]].forEach(([k, m]) => {
      if(!m.size || !Array.isArray(p[k])) return;
      if(p[k].some(x => m.has(x))){ p[k] = [...new Set(p[k].map(x => (m.has(x) ? m.get(x) : x)))]; touched = true; }
    });
    // โทนสี/โอกาสที่ติ๊กไว้รายแบบ (variants[i].tones / .occasions) ก็เปลี่ยนชื่อตามด้วย
    [['tones', toneMap], ['occasions', occMap]].forEach(([k, m]) => {
      if(!m.size) return;
      (p.variants || []).forEach(v => {
        if(v && Array.isArray(v[k]) && v[k].some(x => m.has(x))){ v[k] = [...new Set(v[k].map(x => (m.has(x) ? m.get(x) : x)))]; touched = true; }
      });
    });
    if(touched) changed++;
  });
  return changed;
}

// เขียนตัวเลือกร้าน (และสินค้าที่ถูกแก้ชื่อตาม ถ้ามี) ลง Supabase ในคำสั่งเดียว — สำเร็จพร้อมกันหรือไม่สำเร็จพร้อมกัน
async function saveOptionsToCloud(opts, nextCatalog){
  const now = new Date().toISOString();
  const payload = { optionsJson: JSON.stringify(opts), optionsUpdatedAt: now };
  if(nextCatalog){
    const json = JSON.stringify(nextCatalog);
    if(new Blob([json]).size > CATALOG_SIZE_LIMIT * 0.9){
      toast('ข้อมูลสินค้าใหญ่เกินกว่าจะบันทึกในครั้งเดียว ยังบันทึกไม่ได้', true);
      return false;
    }
    Object.assign(payload, {
      json, count: nextCatalog.length, updatedAt: now,
      updatedBy: currentAdminEmail()
    });
  }
  setSaveState('กำลังบันทึก…', 'is-saving');
  try{
    await dataSetDoc('catalog', payload, { merge: true });
    setSaveState('บันทึกแล้ว · หน้าร้านอัปเดตทันที');
    return true;
  } catch(err){
    setSaveState('บันทึกไม่สำเร็จ', 'is-error');
    toast(err.code === 'permission-denied'
      ? 'บันทึกไม่ได้: นโยบายความปลอดภัย (RLS) ของ Supabase ยังไม่อนุญาตให้เพิ่มช่อง optionsJson / optionsUpdatedAt'
      : 'บันทึกไม่สำเร็จ: ' + (err.code || err.message), true);
    console.error(err);
    return false;
  }
}

async function saveOptionsModal(){
  if(!om || omProblem()) return;
  const clean = arr => arr.map(r => ({ orig: r.orig, name: r.name.trim() })).filter(r => r.name);
  const cats = om.cats.map(c => ({ orig: c.orig, name: c.name.trim(), sizes: clean(c.sizes) })).filter(c => c.name);
  const flowers = clean(om.flowers);
  const occasions = clean(om.occasions), tones = clean(om.tones);

  const catMap = new Map(), flowerMap = new Map(), sizeMaps = new Map(), toneMap = new Map(), occMap = new Map();
  cats.forEach(c => {
    if(c.orig != null && c.orig !== c.name) catMap.set(c.orig, c.name);
    if(c.orig == null) return;
    const m = new Map();
    c.sizes.forEach(s => { if(s.orig != null && s.orig !== s.name) m.set(s.orig, s.name); });
    if(m.size) sizeMaps.set(c.orig, m);
  });
  flowers.forEach(f => { if(f.orig != null && f.orig !== f.name) flowerMap.set(f.orig, f.name); });
  occasions.forEach(f => { if(f.orig != null && f.orig !== f.name) occMap.set(f.orig, f.name); });
  tones.forEach(f => { if(f.orig != null && f.orig !== f.name) toneMap.set(f.orig, f.name); });

  const next = clone(catalog);
  const changed = applyRenames(next, catMap, flowerMap, sizeMaps, toneMap, occMap);
  if(changed){
    const parts = [];
    catMap.forEach((n, o) => parts.push(`หมวด “${o}” → “${n}”`));
    flowerMap.forEach((n, o) => parts.push(`ชนิด “${o}” → “${n}”`));
    occMap.forEach((n, o) => parts.push(`โอกาส “${o}” → “${n}”`));
    toneMap.forEach((n, o) => parts.push(`โทนสี “${o}” → “${n}”`));
    sizeMaps.forEach(m => m.forEach((n, o) => parts.push(`ขนาด “${o}” → “${n}”`)));
    const ok = await askConfirm('แก้ชื่อสินค้าตามด้วย?',
      `สินค้า ${changed} ชิ้นที่ใช้ชื่อเดิมจะถูกแก้เป็นชื่อใหม่ให้อัตโนมัติ (${parts.join(' · ')})`, 'บันทึก');
    if(!ok) return;
  }

  const opts = {
    cats: cats.map(c => c.name),
    flowers: flowers.map(f => f.name),
    occasions: occasions.map(f => f.name),
    tones: tones.map(f => f.name),
    menu: om.menu.map(r => r.orig),
    sizes: Object.fromEntries(cats.filter(c => c.sizes.length).map(c => [c.name, c.sizes.map(s => s.name)]))
  };
  const btn = $('optSave');
  btn.disabled = true;
  const ok = await saveOptionsToCloud(opts, changed ? next : null);
  if(!ok){ btn.disabled = false; return; }
  applyShopOptions(opts);
  if(changed) catalog = next;
  closeOptionsModal();
  renderList();
  toast('บันทึกตัวเลือกร้านแล้ว หน้าร้านอัปเดตทันที');
}

/* ───────────────── ต่อสายเหตุการณ์ทั้งหมด ───────────────── */

$('loginBtn').addEventListener('click', doLogin);
$('loginPass').addEventListener('keydown', e => { if(e.key === 'Enter') doLogin(); });
$('loginUser').addEventListener('keydown', e => { if(e.key === 'Enter') $('loginPass').focus(); });

$('logoutBtn').addEventListener('click', async () => {
  const ok = await askConfirm('ออกจากระบบ', 'ต้องล็อกอินใหม่เพื่อกลับเข้ามาจัดการสินค้า', 'ออกจากระบบ');
  if(ok){
    sbSessionSet(null); SB.pass = null; location.reload();
  }
});

function applyCatalogFilter(){
  selected.clear();
  renderList();
}
$('searchBox').addEventListener('input', e => { searchTerm = e.target.value; applyCatalogFilter(); });
$('flowerFilter').addEventListener('change', e => { filterFlower = e.target.value; applyCatalogFilter(); });
$('statusFilter').addEventListener('change', e => { filterStatus = e.target.value; applyCatalogFilter(); });
$('sortProducts').addEventListener('change', e => { catalogSort = e.target.value; applyCatalogFilter(); });
$('clearFilters').addEventListener('click', () => {
  filterCat = 'ทั้งหมด';
  filterFlower = filterStatus = searchTerm = $('searchBox').value = '';
  summaryMode = 'all';
  catalogSort = 'default';
  applyCatalogFilter();
});
$('catalogSummary').addEventListener('click', e => {
  const button = e.target.closest('[data-summary]');
  if(!button) return;
  summaryMode = button.dataset.summary;
  applyCatalogFilter();
});
$('catChips').addEventListener('click', e => {
  const chip = e.target.closest('[data-cat]');
  if(!chip) return;
  filterCat = chip.dataset.cat;
  applyCatalogFilter();
});
$('selectMode').addEventListener('click', () => {
  multiSelect = !multiSelect;
  applyCatalogFilter();
});
$('staffHelp').addEventListener('click', () => $('staffGuide').showModal());

$('addBtn').addEventListener('click', () => openEditor(-1));
$('hidePricesBtn').addEventListener('click', togglePricesHidden);
$('closeOrdersBtn').addEventListener('click', toggleOrdersClosed);
$('festivalSelect').addEventListener('change', onFestivalChange);
$('freeMinSaveBtn').addEventListener('click', saveFreeMin);
$('freeMinInput').addEventListener('keydown', e => { if(e.key === 'Enter') saveFreeMin(); });
$('catalogBtn').addEventListener('click', () => {
  const list = catalogTargets();
  const stamp = new Date().toISOString().slice(0, 10);
  exportPosters(list, `catalog-${stamp}`);
});
{ const pb = $('pdfCatalogBtn'); if(pb) pb.addEventListener('click', exportPdfCatalog); }
$('posterOneBtn').addEventListener('click', () => {
  if(!draft) return;
  exportPosters([draft], `${String(draft.id || 'product').replace(/[\\/:*?"<>|\s]+/g, '-')}_catalog`);
});
$('progressCancel').addEventListener('click', () => { posterCancel = true; });
$('optionsBtn').addEventListener('click', openOptionsModal);
$('reviewsBtn').addEventListener('click', () => openReviewsModal());
if(sbOn()){
  const rb = $('reviewsBtn'), lb = rb.cloneNode(false);
  lb.id = 'libraryBtn'; lb.title = 'อัปรูปสินค้าทีละหลายร้อยรูปเก็บไว้ในคลัง แล้วไปเลือกเข้าสินค้าจากหน้าแก้ไขสินค้า';
  lb.innerHTML = '<svg class="sb-ico" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="2"/><circle cx="7.5" cy="8.5" r="1.3"/><path d="M3.5 14l4-3.5 3 2.5 2.5-2 3.5 3"/></svg><span>คลังรูป</span>';
  rb.insertAdjacentElement('afterend', lb);
  lb.addEventListener('click', () => libOpen(null));
}
$('soldBtn').addEventListener('click', openSoldModal);
$('soldScrim').addEventListener('click', e => { if(e.target === $('soldScrim')) closeSoldModal(); });
$('soldCancel').addEventListener('click', () => closeSoldModal());
$('soldSave').addEventListener('click', saveSold);
$('soldTabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if(b && sm){ sm.tab = b.dataset.tab; renderSoldModal(); } });
$('soldSearch').addEventListener('input', e => { if(sm){ sm.q = e.target.value; renderSoldModal(); } });
$('soldCat').addEventListener('change', e => { if(sm){ sm.cat = e.target.value; renderSoldModal(); } });
$('soldBody').addEventListener('input', onSoldInput);
$('soldBody').addEventListener('keydown', onSoldKey);
$('soldBody').addEventListener('focusin', e => { if(e.target.dataset && e.target.dataset.sd) e.target.select(); });
(function(){
  const card = $('soldScrim').querySelector('.vm-card');
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'vm-x'; x.setAttribute('aria-label', 'ปิด'); x.textContent = '✕';
  x.addEventListener('click', () => closeSoldModal());
  card.appendChild(x);
})();
$('panelReviews').addEventListener('click', e => {
  if(e.target.closest('[data-act="manage-reviews"]') && draft && String(draft.id || '').trim()) openReviewsModal(String(draft.id).trim());
});
$('revFilter').addEventListener('click', e => {
  const b = e.target.closest('[data-rv-filter]');
  if(b && rvm){ rvm.filter = b.dataset.rvFilter; renderReviewsModal(); }
});
$('revSearch').addEventListener('input', e => { if(rvm){ rvm.q = e.target.value; renderReviewAll(); } });
$('revAllView').addEventListener('click', e => {
  if(rvm && e.target.closest('[data-rv-golive]')) rvGoLive();
});
$('revGrid').addEventListener('click', async e => {
  const zm = e.target.closest('[data-rv-zoom]');
  if(zm){ e.preventDefault(); e.stopPropagation(); const zt = zm.closest('[data-rv-key]'); if(zt) rvZoomOpen(zt.dataset.rvKey); return; } // ดูรูปใหญ่ในหน้านี้ ไม่เปิดแท็บใหม่
  const t = e.target.closest('[data-rv-key]');
  if(!t || !rvm) return;
  const k = t.dataset.rvKey;
  if(e.target.closest('[data-rv-del]')){ rvDelete(k); return; }
  if(rvm.hidden.has(k)) return;
  if(rvm.ctx){
    // เปิดมาจากหน้าแก้ไขสินค้า: กดรูป = เลือก/เอาออกจากสินค้านี้
    const ids = rvm.tags[k] || [];
    const snap = rvSnap(ids.includes(rvm.ctx) ? `เอารูปออกจาก ${rvm.ctx}` : `เลือกรูปให้ ${rvm.ctx}`, k);
    if(ids.includes(rvm.ctx)){
      if(k.includes('/')) rvm.tags[k] = []; else delete rvm.tags[k];
    } else {
      if(ids.length && !(await askConfirm('รูปนี้เป็นของสินค้าอื่นอยู่', `ตอนนี้เป็นของ ${ids.join(', ')} · ย้ายมาที่ ${rvm.ctx} ไหม?`, 'ย้ายมาสินค้านี้')) ) return;
      if(!rvm) return;
      rvm.tags[k] = [rvm.ctx];
    }
    rvPushSnap(snap);
    rvm.dirty = true;
    renderReviewsModal();
  } else {
    rvOpenPick(k); // ไม่ได้เลือกสินค้าไว้: แตะรูป = เลือกสินค้าให้รูปนี้ (ดูรูปใหญ่ใช้ปุ่ม ⤢)
  }
});
$('revCancel').addEventListener('click', () => closeReviewsModal());
$('revUndo').addEventListener('click', rvUndo);
$('revPrevClose').addEventListener('click', rvClosePreview);
$('revPrevThumbs').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if(b && rvPrevState){ rvPrevState.i = +b.dataset.i; rvRenderPreview(); } });
$('revScrim').addEventListener('click', e => { const b = e.target.closest('[data-rv-prev]'); if(b && b.dataset.rvPrev) rvOpenPreview(b.dataset.rvPrev); });
document.addEventListener('keydown', e => {
  if(!rvm || $('revScrim').hidden || !$('revPick').hidden || !$('revPrev').hidden) return;
  if((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !/^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '')){ e.preventDefault(); rvUndo(); }
});
$('revPickClose').addEventListener('click', rvClosePick);
$('revPickQ').addEventListener('input', rvRenderPick);
$('revPickList').addEventListener('click', e => { const b = e.target.closest('[data-pid]'); if(b) rvPickChoose(b.dataset.pid); });
$('revDrop').addEventListener('click', () => $('revFile').click());
$('revDrop').addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); $('revFile').click(); } });
$('revDrop').addEventListener('dragover', e => { e.preventDefault(); $('revDrop').classList.add('is-over'); });
$('revDrop').addEventListener('dragleave', () => $('revDrop').classList.remove('is-over'));
$('revDrop').addEventListener('drop', e => { e.preventDefault(); $('revDrop').classList.remove('is-over'); rvUploadFiles(e.dataTransfer.files); });
$('revFile').addEventListener('change', e => { const f = Array.from(e.target.files); e.target.value = ''; rvUploadFiles(f); });
$('revScrim').addEventListener('click', e => { if(e.target === $('revScrim')) closeReviewsModal(); });
$('optTabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]');
  if(!b || !om) return;
  om.tab = b.dataset.tab;
  renderOptionsModal();
});
$('optBody').addEventListener('input', e => {
  const row = e.target.closest('.om-row');
  if(!row || !om) return;
  omList()[+row.dataset.i].name = e.target.value;
  omValidateUI();
});
$('optBody').addEventListener('click', e => {
  const btn = e.target.closest('[data-act]');
  if(!btn || !om || btn.disabled) return;
  const i = +btn.closest('.om-row').dataset.i;
  const list = omList();
  if(btn.dataset.act === 'del') list.splice(i, 1);
  else {
    const j = btn.dataset.act === 'up' ? i - 1 : i + 1;
    if(j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
  }
  renderOptionsModal();
});
$('optBody').addEventListener('change', e => {
  if(e.target.id === 'optSizeCat' && om){ om.sizeCat = +e.target.value; renderOptionsModal(); }
});
$('optBody').addEventListener('keydown', e => {
  if(e.key === 'Enter' && e.target.matches('.om-row input')){
    e.preventDefault();
    if(e.target.value.trim()) optAddRow();
  }
});
$('optAddRow').addEventListener('click', optAddRow);
$('optCancel').addEventListener('click', closeOptionsModal);
$('optSave').addEventListener('click', saveOptionsModal);
$('importBtn').addEventListener('click', () => $('importFile').click());
$('importFile').addEventListener('change', e => {
  const f = e.target.files[0];
  if(f) importFromFile(f);
  e.target.value = '';
});
$('backupBtn').addEventListener('click', downloadBackup);

$('productList').addEventListener('click', e => {
  if(multiSelect){
    const row = e.target.closest('.tr, .pcard');
    if(row && !e.target.closest('input.sel')) row.querySelector('input.sel').click();
    return;
  }
  const btn = e.target.closest('[data-act]');
  if(!btn){
    // กดที่ตัวแถวตรงไหนก็ได้ = เปิดแก้ไข (ยกเว้นเมนู/ที่จับลาก/สวิตช์)
    const row = e.target.closest('.tr, .pcard');
    if(row && !e.target.closest('.menu, .drag-handle, .sel-cell, .variant-panel')) openEditor(+row.dataset.i);
    return;
  }
  if(btn.disabled || btn.dataset.act === 'ready') return;
  const i = +btn.dataset.i;
  if(btn.dataset.act === 'toggle-variants'){
    // กาง/พับในตำแหน่งเดิม ไม่ต้องวาดทั้งรายการใหม่ (เลื่อนหน้าจอไม่กระโดด)
    const row = btn.closest('.tr, .pcard');
    const p = catalog[i];
    const key = expandKey(p, i);
    const open = !expanded.has(key);
    if(open) expanded.add(key); else expanded.delete(key);
    row.classList.toggle('is-open', open);
    btn.setAttribute('aria-expanded', String(open));
    const old = row.querySelector('.variant-panel');
    if(old) old.remove();
    if(open) row.insertAdjacentHTML('beforeend', variantPanelHtml(p, i));
    return;
  }
  if(btn.dataset.act === 'preview') openProductPreview(catalog[i]);
  if(btn.dataset.act === 'edit') openEditor(i);
  if(btn.dataset.act === 'copy') duplicateProduct(i);
  if(btn.dataset.act === 'hide-toggle') toggleHidden(i);
  if(btn.dataset.act === 'del') deleteProduct(i);
  if(btn.dataset.act === 'ready-toggle'){
    const p = catalog[i], enabled = readyStateOf(p) !== 'all';
    const label = (enabled ? 'ตั้งเป็นพร้อมส่ง' : 'ยกเลิกพร้อมส่ง') + (isMulti(p) ? 'ทุกแบบ' : '');
    return applyCatalogChange([i], label, item => setProductReady(item,enabled));
  }
  if(btn.dataset.act === 'up') moveProduct(i, -1);
  if(btn.dataset.act === 'down') moveProduct(i, 1);
});

$('productList').addEventListener('change', e => {
  const el = e.target;
  if(!multiSelect || !el.classList.contains('sel')) return;
  const i = +el.dataset.i;
  if(el.checked) selected.add(i); else selected.delete(i);
  const holder = el.closest('.tr, .pcard');
  if(holder) holder.classList.toggle('is-selected', el.checked);
  renderBulk(visibleProducts());
});
['selAll2'].forEach(id => $(id).addEventListener('change', e => {
  visibleProducts().forEach(({ i }) => { if(e.target.checked) selected.add(i); else selected.delete(i); });
  renderList();
}));

// สลับมุมมอง การ์ด / รายการ (จำไว้ครั้งหน้า)
document.querySelectorAll('.vs-btn').forEach(b => b.addEventListener('click', () => {
  if(viewMode === b.dataset.view) return;
  viewMode = b.dataset.view;
  try{ localStorage.setItem('sfb_admin_view', viewMode); }catch(_){}
  renderList();
}));
$('bulkClear').addEventListener('click', () => { selected.clear(); renderList(); });
$('bulkReady').addEventListener('click', () =>
  bulkApply(p => setProductReady(p,true), 'ตั้งพร้อมส่งทุกแบบ', p => readyStateOf(p) !== 'all'));
$('bulkUnready').addEventListener('click', () =>
  bulkApply(p => setProductReady(p,false), 'ยกเลิกพร้อมส่งทุกแบบ', p => !!readyStateOf(p)));
$('bulkHide').addEventListener('click', () =>
  bulkApply(p => { p.hidden = true; }, 'ซ่อนจากหน้าร้าน', p => !p.hidden));
$('bulkUnhide').addEventListener('click', () => {
  if([...selected].every(i => !catalog[i].hidden || productFlow.canShow(i))){
    return bulkApply(p => { delete p.hidden; }, 'แสดงบนหน้าร้าน', p => p.hidden);
  }
});
$('bulkCat').addEventListener('change', e => {
  const cat = e.target.value;
  e.target.value = '';
  if(cat) return bulkApply(p => { p.cat = cat; }, `ย้ายไปหมวด “${cat}”`, p => p.cat !== cat);
});
$('bulkDel').addEventListener('click', () =>
  applyCatalogChange(visibleProducts().filter(r => selected.has(r.i)).map(r => r.i), 'ลบสินค้า', null, true));

// ปิดเมนู ⋯ เมื่อกดที่อื่นหรือเลือกรายการในเมนูแล้ว
document.addEventListener('click', e => {
  document.querySelectorAll('details.menu[open]').forEach(d => {
    if(!d.contains(e.target) || e.target.closest('.menu-pop button')) d.open = false;
  });
});

/* ───────────────── ลากเพื่อเรียงลำดับ (ไอคอน ⠿) — เดสก์ท็อป ───────────────── */
let dragFromIndex = null;
function clearDragTargetClasses(){
  $('productList').querySelectorAll('.tr.drag-target-before, .tr.drag-target-after, .pcard.drag-target-before, .pcard.drag-target-after')
    .forEach(r => r.classList.remove('drag-target-before', 'drag-target-after'));
}
$('productList').addEventListener('dragstart', e => {
  const handle = e.target.closest('.drag-handle');
  if(!handle || handle.classList.contains('is-disabled')){ e.preventDefault(); return; }
  dragFromIndex = +handle.dataset.i;
  const row = handle.closest('.tr, .pcard');
  row.classList.add('is-dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(dragFromIndex)); // จำเป็นสำหรับบางเบราว์เซอร์ (Firefox) ถึงจะยอมให้ลากได้
  if(row) e.dataTransfer.setDragImage(row, 16, row.classList.contains('pcard') ? 16 : row.offsetHeight / 2);
});
$('productList').addEventListener('dragover', e => {
  if(dragFromIndex == null) return;
  const row = e.target.closest('.tr, .pcard');
  if(!row) return;
  e.preventDefault(); // จำเป็น ไม่งั้นเบราว์เซอร์จะไม่ยอมให้ drop
  e.dataTransfer.dropEffect = 'move';
  const rect = row.getBoundingClientRect();
  const before = row.classList.contains('pcard')
    ? e.clientX < rect.left + rect.width / 2
    : e.clientY < rect.top + rect.height / 2;
  clearDragTargetClasses();
  row.classList.add(before ? 'drag-target-before' : 'drag-target-after');
});
$('productList').addEventListener('drop', e => {
  if(dragFromIndex == null) return;
  const row = e.target.closest('.tr, .pcard');
  e.preventDefault();
  if(row){
    const overIndex = +row.dataset.i;
    const rect = row.getBoundingClientRect();
    const before = row.classList.contains('pcard')
      ? e.clientX < rect.left + rect.width / 2
      : e.clientY < rect.top + rect.height / 2;
    let to = before ? overIndex : overIndex + 1;
    if(to > dragFromIndex) to -= 1; // ลบตัวเดิมออกก่อนแล้วค่อยแทรก ตำแหน่งท้ายๆ เลยขยับลง 1
    reorderProduct(dragFromIndex, to);
  }
  clearDragTargetClasses();
  dragFromIndex = null;
});
$('productList').addEventListener('dragend', () => {
  $('productList').querySelectorAll('.tr.is-dragging, .pcard.is-dragging').forEach(r => r.classList.remove('is-dragging'));
  clearDragTargetClasses();
  dragFromIndex = null;
});


const drawerBody = $('editorBody');
drawerBody.addEventListener('input', onDraftInput);
drawerBody.addEventListener('change', e => {
  if(e.target.dataset.act === 'toggle-combo') onComboToggle(e);
  else if(e.target.dataset.sizeTag != null) onSizeTagToggle();
  else onDraftInput(e);
});
(function(){
  const pm = $('panelMedia');
  pm.addEventListener('click', e => { if(e.target.closest('.pd-drop')){ const f = pm.querySelector('.pd-file'); if(f) f.click(); } });
  pm.addEventListener('click', e => { if(e.target.closest('[data-lib="main"]')) libOpenForMain(); });
  pm.addEventListener('keydown', e => { if((e.key === 'Enter' || e.key === ' ') && e.target.closest('.pd-drop')){ e.preventDefault(); const f = pm.querySelector('.pd-file'); if(f) f.click(); } });
  pm.addEventListener('dragover', e => { const d = e.target.closest('.pd-drop'); if(d){ e.preventDefault(); d.classList.add('is-over'); } });
  pm.addEventListener('dragleave', e => { const d = e.target.closest('.pd-drop'); if(d) d.classList.remove('is-over'); });
  pm.addEventListener('drop', e => { const d = e.target.closest('.pd-drop'); if(d){ e.preventDefault(); d.classList.remove('is-over'); pdUploadFiles(e.dataTransfer.files); } });
  pm.addEventListener('change', e => { if(e.target.classList.contains('pd-file')){ e.stopPropagation(); const f = Array.from(e.target.files); e.target.value = ''; pdUploadFiles(f); } });
})();
(function(){
  // ช่องลากรูปรายแถว (สี/ไซซ์/ของเสริม ในหน้าแก้ไข + หน้าต่างรูปเพิ่มเติมของตัวแปร) ใช้ไฟล์เลือกรูปตัวเดียวร่วมกัน
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true; inp.hidden = true;
  document.body.appendChild(inp);
  let target = null; // { kind:'row', path, single } | { kind:'im' }
  const targetOf = z => z.dataset.pdRow === 'im' ? { kind: 'im' } : { kind: 'row', path: z.dataset.pdRow, single: !!z.dataset.pdSingle };
  const run = (t, files) => { if(!t || !files.length) return; if(t.kind === 'im') pdUploadToModal(files); else pdUploadToRow(t.path, files, t.single); };
  inp.addEventListener('change', () => { const f = Array.from(inp.files); inp.value = ''; run(target, f); });
  [$('editorBody'), $('imgBody')].forEach(host => {
    host.addEventListener('click', e => { const z = e.target.closest('.pd-rowdrop'); if(z){ if(e.target.closest('[data-lib]')){ libOpenForZone(z); return; } target = targetOf(z); inp.click(); } });
    host.addEventListener('keydown', e => { const z = e.target.closest('.pd-rowdrop'); if(z && !e.target.closest('[data-lib]') && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); target = targetOf(z); inp.click(); } });
    host.addEventListener('dragover', e => { const z = e.target.closest('.pd-rowdrop'); if(z){ e.preventDefault(); z.classList.add('is-over'); } });
    host.addEventListener('dragleave', e => { const z = e.target.closest('.pd-rowdrop'); if(z) z.classList.remove('is-over'); });
    host.addEventListener('drop', e => { const z = e.target.closest('.pd-rowdrop'); if(z){ e.preventDefault(); z.classList.remove('is-over'); run(targetOf(z), Array.from(e.dataTransfer.files)); } });
  });
})();
drawerBody.addEventListener('click', onDraftClick);
drawerBody.addEventListener('click', e => {
  const main = e.target.closest('.vrow-main');
  if(!main || e.target.closest('input, select, label, a, .pd-rowdrop, .photo-pick')) return;
  const row = main.closest('.vrow');
  if(!row || row.classList.contains('is-off')) return;
  const key = comboKey(comboList(draft.options)[+row.dataset.ci]);
  const open = !row.classList.contains('is-open');
  row.classList.toggle('is-open', open);
  if(open) vOpen.add(key); else vOpen.delete(key);
  const chev = row.querySelector('.vrow-chev');
  if(chev) chev.setAttribute('aria-expanded', String(open));
});
drawerBody.addEventListener('click', updateSummaries);
drawerBody.addEventListener('input', updateSummaries);
drawerBody.addEventListener('change', updateSummaries);

$('editorClose').addEventListener('click', productFlow.leave);
$('saveBtn').addEventListener('click', productFlow.publish);

$('confirmYes').addEventListener('click', () => closeConfirm(true));
$('confirmType').addEventListener('input', e => { $('confirmYes').disabled = e.target.value.trim() !== confirmNeedWord; });
$('confirmType').addEventListener('keydown', e => {
  if(e.key === 'Enter' && e.target.value.trim() === confirmNeedWord && confirmNeedWord){ e.preventDefault(); closeConfirm(true); }
});
$('confirmNo').addEventListener('click', () => closeConfirm(false));
$('confirmScrim').addEventListener('click', e => { if(e.target === $('confirmScrim')) closeConfirm(false); });

document.addEventListener('keydown', e => {
  if(e.key !== 'Escape' || $('photoPicker').open) return;
  if(!$('confirmScrim').hidden) closeConfirm(false);
  else if(!$('revScrim').hidden) closeReviewsModal();
  else if(!$('soldScrim').hidden) closeSoldModal();
  else if(!$('settingsScrim').hidden) closeSettingsModal();
  else if(!$('siteScrim').hidden) closeSiteModal();
  else if(!$('optScrim').hidden) closeOptionsModal();
  else if(!$('imgScrim').hidden) closeImgModal();
  else if(!$('varScrim').hidden) closeVarModal();
  else if(!$('editorPage').hidden) productFlow.leave();
});

/* ───── เมนูซ้าย: เปิด/ปิดบนจอแคบ ───── */
(function(){
  const app = $('app');
  const close = () => app.classList.remove('nav-open');
  $('menuBtn').addEventListener('click', () => app.classList.add('nav-open'));
  $('sbScrim').addEventListener('click', close);
  $('sidebar').addEventListener('click', e => { if(e.target.closest('.sb-item')) close(); });
  $('navProducts').addEventListener('click', e => { e.preventDefault(); window.scrollTo({ top:0, behavior:'smooth' }); });
})();

/* =========================================================
   แต่งหน้าร้าน — แบนเนอร์ / ป๊อปอัป / ข้อความ / ชื่อ โลโก้ สี / FAQ / รีวิว
   เก็บเป็นข้อความ JSON ก้อนเล็ก ในช่อง siteJson ของเอกสารเดียวกับสินค้า (catalog/products)
   หน้าร้านอ่านพร้อมสินค้า (ไม่เพิ่มจำนวนครั้งที่อ่าน) · ไม่มีค่า = หน้าร้านใช้ค่าเดิมในโค้ด
   รูปที่อัปโหลดเขียนลงโฟลเดอร์เว็บในเครื่อง (Chrome/Edge บนคอม) แล้วต้องลากโฟลเดอร์ขึ้น GitHub เหมือนรูปรีวิว
   ========================================================= */
const SITE_DEFAULT_COLOR = '#F62188';
const SITE_DEFAULT_FAQ = [{"q": "S.Flower Bloom มีหน้าร้านไหม", "a": "ปัจจุบันเรายังไม่มีหน้าร้าน แต่สามารถนัดรับได้ในเมืองนครสวรรค์ และอำเภอพยุหะคีรี"}, {"q": "บริการจัดส่งจาก S.Flower Bloom", "a": "ทางร้านของเรามีบริการนัดรับในตัวเมืองนครสวรรค์และอำเภอพยุหะคีรี เพื่อให้มั่นใจว่าสินค้าจะถูกส่งถึงมือผู้รับอย่างปลอดภัยและไม่เกิดความเสียหาย สำหรับการจัดส่งพัสดุ เรามีบริการส่ง EMS ผ่านไปรษณีย์ไทย โดยทำการแพ็กสินค้าอย่างดีรัดกุม เพื่อลดความเสี่ยงของการชำรุดหรือเสียหายในระหว่างการขนส่งจนถึงมือผู้รับ"}, {"q": "ดอกไม้สามารถเก็บได้นานเท่าไหร่?", "a": "ดอกไม้ลวดกำมะหยี่ของเราสามารถคงความสวยงามได้นาน 3–5 ปี หรือยาวนานกว่านั้น เนื่องจากเป็นวัสดุทนทาน ไม่เหี่ยว ไม่ต้องรดน้ำ เพื่อรักษาความงดงามของดอกไม้ แนะนำให้หลีกเลี่ยงบริเวณที่มีฝุ่นเยอะ เพราะฝุ่นอาจเกาะบนผิวกำมะหยี่ทำให้ดูหมองลงได้ค่ะ"}, {"q": "ใช้เวลาทำกี่วัน?", "a": "โดยทั่วไปประมาณ 3–5 วัน (สามารถแจ้งเวลาประมาณการให้ลูกค้าทราบเป็นกรณีไป)"}, {"q": "สีของสินค้าตรงกับภาพไหม?", "a": "สีของลวดกำมะหยี่ กระดาษ และริบบิ้น อาจมีความแตกต่างจากภาพเล็กน้อย เนื่องจากสินค้าแต่ละรอบอาจมีเฉดสีไม่เหมือนกัน ทั้งนี้ทางร้านจะคัดเลือกสีและจัดทำให้ใกล้เคียงกับแบบมากที่สุดนะคะ 💗"}];
let siteCfgSaved = null;   // ค่าที่บันทึกไว้ใน Supabase (null = ยังไม่เคยตั้ง)
let site = null;           // { tab, cfg, dirty, uploaded }
const siteBlobUrls = {};   // path → blob URL ไว้ดูตัวอย่างรูปที่เพิ่งอัปโหลด (ไฟล์ยังไม่ขึ้นเว็บ)

function parseSiteCfg(raw){
  try{ const o = typeof raw === 'string' ? JSON.parse(raw) : null; return (o && typeof o === 'object') ? o : null; }catch(_){ return null; }
}
function siteDefaults(){
  return {
    shop: { name: 'S.Flower Bloom', tagline: 'เลือกสินค้า แล้วสั่งซื้อผ่านแชทได้เลย' },
    logo: '',
    footer: '',
    theme: { main: SITE_DEFAULT_COLOR },
    banner: { on: true, sec: 5, slides: [] },
    popup: { on: true, slides: [{ src: 'images/orderprocess.png', on: true }] },
    reviews: { on: true, title: 'รีวิวจากลูกค้า' },
    faq: { on: true, title: 'คำถามที่พบบ่อย (FAQ)', items: clone(SITE_DEFAULT_FAQ) }
  };
}
function siteMerge(saved){
  const d = siteDefaults();
  if(!saved) return d;
  const pick = (a, b) => Object.assign({}, a, (b && typeof b === 'object' && !Array.isArray(b)) ? b : {});
  d.shop = pick(d.shop, saved.shop);
  d.reviews = pick(d.reviews, saved.reviews); d.faq = pick(d.faq, saved.faq); d.popup = pick(d.popup, saved.popup); d.banner = pick(d.banner, saved.banner);
  d.logo = typeof saved.logo === 'string' ? saved.logo : '';
  d.footer = typeof saved.footer === 'string' ? saved.footer : '';
  if(saved.theme && /^#[0-9a-f]{6}$/i.test(String(saved.theme.main || ''))) d.theme.main = saved.theme.main;
  const cleanList = a => a.map(b => ({ src: String((b && b.src) || '').trim(), on: !(b && b.on === false) })).filter(b => b.src);
  d.popup.slides = Array.isArray(saved.popup && saved.popup.slides) ? cleanList(saved.popup.slides) : d.popup.slides;
  d.banner.slides = Array.isArray(saved.banner && saved.banner.slides)
    ? saved.banner.slides.map(b => ({ src: String((b && b.src) || '').trim(), link: String((b && b.link) || '').trim(), on: !(b && b.on === false) })).filter(b => b.src)
    : [];
  d.banner.sec = Math.min(30, Math.max(2, Math.round(Number(d.banner.sec)) || 5));
  d.faq.items = Array.isArray(d.faq.items) ? d.faq.items.map(i => ({ q: String((i && i.q) || ''), a: String((i && i.a) || '') })) : clone(SITE_DEFAULT_FAQ);
  return d;
}

/* ───── สีธีม: คำนวณชุดสีทั้งหมดจากสีหลักสีเดียว ───── */
function siteHexToHsl(hex){
  const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, s = 0;
  if(d){
    s = d / (1 - Math.abs(2 * l - 1));
    h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return [h, s * 100, l * 100];
}
function siteHslToHex(h, s, l){
  h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(100, s)) / 100; l = Math.max(0, Math.min(100, l)) / 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}
function siteDerivePalette(main){
  const [h, s, l] = siteHexToHsl(main);
  const n = parseInt(main.slice(1), 16);
  return {
    sage: main.toUpperCase(),
    sageDark: siteHslToHex(h, s, Math.max(l - 14, 8)),
    rose: siteHslToHex(h, Math.max(60, s), 78),
    roseDark: siteHslToHex(h, s * 0.8, l),
    peach: siteHslToHex(h - 12, 100, 88),
    cream: siteHslToHex(h, 100, 98),
    sageLight: siteHslToHex(h, 100, Math.min(l + 14, 78)),
    tint1: siteHslToHex(h, 100, 97.5),
    tint2: siteHslToHex(h, 100, 94.5),
    tint3: siteHslToHex(h, 67, 93),
    tint4: siteHslToHex(h, 62, 90),
    rgb: [n >> 16 & 255, n >> 8 & 255, n & 255].join(',')
  };
}
const SITE_SWATCHES = [['#F62188', 'ชมพูเดิม'], ['#E53935', 'แดง'], ['#FB6F2E', 'ส้ม'], ['#E6A700', 'เหลืองทอง'], ['#2E9E6B', 'เขียว'], ['#1E88E5', 'ฟ้า'], ['#7E57C2', 'ม่วง'], ['#B05BD6', 'ม่วงอ่อน']];

/* ───── อัปโหลดรูปลงโฟลเดอร์เว็บ (ใช้โฟลเดอร์เดียวกับรูปรีวิว) ───── */
async function siteDir(sub){
  if(!window.showDirectoryPicker){ toast('อัปโหลดรูปได้เฉพาะ Chrome หรือ Edge บนคอมพิวเตอร์ (หรือใช้ช่อง "เพิ่มจากชื่อไฟล์" แทน)', true); return null; }
  let h = rvDirHandle || await rvKvGet('webDir');
  if(h){
    try{
      let p = await h.queryPermission({ mode: 'readwrite' });
      if(p !== 'granted') p = await h.requestPermission({ mode: 'readwrite' });
      if(p !== 'granted') h = null;
    }catch(e){ h = null; }
  }
  if(!h){
    try{ h = await window.showDirectoryPicker({ mode: 'readwrite', id: 'sfb-web' }); }catch(e){ return null; }
    try{ await h.getFileHandle('index.html'); }catch(e){ toast('โฟลเดอร์นี้ไม่ใช่โฟลเดอร์เว็บ (ไม่พบ index.html) — เลือกโฟลเดอร์ที่มี index.html อยู่ข้างใน', true); return null; }
    await rvKvSet('webDir', h);
  }
  rvDirHandle = h;
  const imgs = await h.getDirectoryHandle('images', { create: true });
  return imgs.getDirectoryHandle(sub, { create: true });
}
async function siteDrawBlob(file, maxSide, mode, quality){
  const bmp = await createImageBitmap(file);
  const w = bmp.width, h = bmp.height, big = Math.max(w, h);
  let cw, ch, padded = false;
  const cv = document.createElement('canvas'), cx = cv.getContext('2d');
  if(mode === 'square'){
    const ratio = w / h, side = Math.min(maxSide, big);
    cw = ch = side; cv.width = cv.height = side;
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, side, side);
    if(ratio > 0.97 && ratio < 1.03) cx.drawImage(bmp, 0, 0, side, side);
    else { const sc = side / big; cx.drawImage(bmp, (side - w * sc) / 2, (side - h * sc) / 2, w * sc, h * sc); padded = true; }
  } else {
    const sc = Math.min(1, maxSide / big); cw = Math.round(w * sc); ch = Math.round(h * sc);
    cv.width = cw; cv.height = ch;
    if(mode === 'jpg'){ cx.fillStyle = '#fff'; cx.fillRect(0, 0, cw, ch); }
    cx.drawImage(bmp, 0, 0, cw, ch);
  }
  if(bmp.close) bmp.close();
  const blob = await new Promise(res => cv.toBlob(res, mode === 'png' ? 'image/png' : 'image/jpeg', quality || 0.86));
  if(!blob) throw new Error('resize');
  return { blob, padded };
}
async function siteWrite(dir, name, blob){
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(blob); await w.close();
}
function siteProbe(src){ return new Promise(res => { const im = new Image(); im.onload = () => res(true); im.onerror = () => res(false); im.src = src; }); }
function siteThumbSrc(src){ return siteBlobUrls[src] || src; }

/* ───── เปิด / ปิด / แท็บ ───── */
const SITE_TABS = [['banner', 'แบนเนอร์'], ['popup', 'ป๊อปอัป'], ['brand', 'ชื่อ · โลโก้ · สี'], ['faq', 'FAQ'], ['reviews', 'รีวิว']];
function openSiteModal(){
  site = { tab: 'banner', cfg: siteMerge(siteCfgSaved), dirty: false, uploaded: false };
  $('siteScrim').hidden = false;
  siteHint('');
  renderSiteModal();
}
async function closeSiteModal(force){
  if(!site) return;
  if(!force && site.dirty && !(await askConfirm('ทิ้งการเปลี่ยนแปลง?', 'มีการแก้ไขที่ยังไม่ได้บันทึก ถ้าปิดตอนนี้การแก้ไขจะหายไป', 'ปิดโดยไม่บันทึก'))) return;
  $('siteScrim').hidden = true;
  site = null;
}
function siteHint(msg, isErr){
  const el = $('siteHint');
  el.textContent = msg || '';
  el.classList.toggle('is-info', !isErr);
}
function siteTouch(key){ site.dirty = true; if(!$('siteHint').textContent) siteHint('มีการแก้ไขที่ยังไม่ได้บันทึก'); }
function siteListRef(key){ return key === 'banner' ? site.cfg.banner.slides : site.cfg.popup.slides; }

function renderSiteModal(){
  if(!site) return;
  $('siteTabs').innerHTML = SITE_TABS.map(([k, n]) => `<button type="button" class="om-tab${site.tab === k ? ' is-active' : ''}" data-tab="${k}" role="tab">${n}</button>`).join('');
  const body = $('siteBody'), top = body.scrollTop;
  const fn = { banner: siteTabBanner, popup: siteTabPopup, brand: siteTabBrand, faq: siteTabFaq, reviews: siteTabReviews }[site.tab];
  body.innerHTML = fn();
  body.scrollTop = top;
}
const stInput = (path, val, ph) => `<input type="text" data-path="${path}" value="${esc(val)}"${ph ? ` placeholder="${esc(ph)}"` : ''}>`;
const stField = (label, inner, note) => `<label class="st-field"><span>${label}</span>${inner}${note ? `<small>${note}</small>` : ''}</label>`;
const stCheck = (path, on, label) => `<label class="st-check"><input type="checkbox" data-path="${path}"${on ? ' checked' : ''}> ${label}</label>`;

/* รายการรูปของป๊อปอัป */
function siteListHtml(key){
  const list = siteListRef(key);
  const isBn = key === 'banner';
  const rows = list.map((b, i) => `<div class="st-row${b.on ? '' : ' is-off'}${isBn ? ' is-banner' : ''}" data-i="${i}">
    ${thumbHtml(siteThumbSrc(b.src), 'st-thumb')}
    <div class="st-path"><b>รูป ${i + 1}</b><code>${esc(b.src)}</code>${isBn ? `<input type="text" class="st-link" data-link="${i}" value="${esc(b.link || '')}" placeholder="ลิงก์เมื่อกดที่รูป เช่น https://… (ไม่ใส่ = กดแล้วไม่เกิดอะไร)" inputmode="url" autocomplete="off">` : ''}</div>
    <div class="st-acts">
      <label class="st-check"><input type="checkbox" data-on="${key}" data-i="${i}"${b.on ? ' checked' : ''}> แสดง</label>
      <button type="button" class="st-ico" data-act="up" data-key="${key}" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="เลื่อนขึ้น" aria-label="เลื่อนขึ้น">↑</button>
      <button type="button" class="st-ico" data-act="down" data-key="${key}" data-i="${i}" ${i === list.length - 1 ? 'disabled' : ''} title="เลื่อนลง" aria-label="เลื่อนลง">↓</button>
      <button type="button" class="st-ico is-del" data-act="del" data-key="${key}" data-i="${i}" title="เอาออกจากรายการ" aria-label="เอาออกจากรายการ">✕</button>
    </div></div>`).join('');
  return `<div class="st-list">${rows || '<p class="st-empty">ยังไม่มีรูปในรายการ</p>'}</div>
    <div class="rv-drop" id="siteDrop" data-key="${key}" tabindex="0" role="button"><b>ลากรูปมาวางที่นี่</b><span>หรือคลิกเพื่อเลือกรูป (เลือกได้หลายรูป)</span></div>
    <div class="st-addpath"><input type="text" id="siteAddPath" data-key="${key}" placeholder="หรือพิมพ์ชื่อไฟล์ที่มีอยู่แล้ว เช่น images/orderprocess.png"><button type="button" class="btn btn-ghost btn-sm" data-act="addpath" data-key="${key}">เพิ่มจากชื่อไฟล์</button></div>`;
}
function siteTabBanner(){
  return `<p class="st-note">แบนเนอร์เดิม (ข้อความ + รูปสินค้า + รีวิว) เป็นสไลด์แรกเสมอ ไม่หายไป · รูปที่อัปโหลดจะเลื่อนต่อจากนั้นอัตโนมัติ ทั้งจอคอมและมือถือ · ปิดสวิตช์หรือไม่มีรูปที่เปิดอยู่ = แสดงแบนเนอร์เดิมอย่างเดียว</p>
    ${stCheck('banner.on', site.cfg.banner.on, 'แสดงรูปแบนเนอร์ที่อัปโหลด')}
    ${stField('ความเร็วการเลื่อน (วินาทีต่อสไลด์)', `<input type="number" min="2" max="30" step="1" inputmode="numeric" data-path="banner.sec" value="${esc(site.cfg.banner.sec)}">`, 'ตั้งได้ 2–30 วินาที')}
    ${siteListHtml('banner')}
    <p class="st-note st-note-tip">ขนาดรูปที่แนะนำ: กว้างประมาณ 2.4 : 1 (เช่น 1920×800) ใช้รูปเดียวทั้งสองจอ · วางข้อความสำคัญไว้กลางรูป เพราะขอบบน-ล่างหรือซ้าย-ขวาอาจถูกตัดตามขนาดหน้าจอ · ลิงก์ต้องขึ้นต้นด้วย https:// และจะเปิดในแท็บใหม่</p>`;
}
function siteTabPopup(){
  return `<p class="st-note">รูปที่เด้งขึ้นตอนเปิดเว็บ (เช่น ขั้นตอนการสั่งซื้อ) · มือถือเด้งวันละครั้ง คอมเด้งทุกครั้ง</p>
    ${stCheck('popup.on', site.cfg.popup.on, 'แสดงป๊อปอัปตอนเปิดเว็บ')}
    ${siteListHtml('popup')}`;
}
function siteTabBrand(){
  const c = site.cfg, pal = siteDerivePalette(c.theme.main), l = siteHexToHsl(c.theme.main)[2];
  const logo = c.logo || 'images/logo.png?v=2';
  const sw = SITE_SWATCHES.map(([hex, name]) => `<button type="button" class="st-sw${hex.toLowerCase() === c.theme.main.toLowerCase() ? ' is-on' : ''}" data-color="${hex}" style="background:${hex}" title="${name}" aria-label="${name}"></button>`).join('');
  return `${stField('ชื่อร้าน', stInput('shop.name', c.shop.name), 'แสดงที่หัวเว็บ ท้ายเว็บ และบนภาพแคตตาล็อก · ชื่อที่แท็บเบราว์เซอร์และตัวอย่างลิงก์ที่แชร์ยังเป็นค่าเดิม')}
    ${stField('ประโยคใต้ชื่อร้าน', stInput('shop.tagline', c.shop.tagline), 'แสดงใต้ชื่อร้านบนจอเล็กเท่านั้น')}
    ${stField('ข้อความท้ายเว็บ', stInput('footer', c.footer, '© ' + c.shop.name), 'ว่าง = ใช้ "© ชื่อร้าน"')}
    <div class="st-sec"><h4>โลโก้ที่หัวเว็บ</h4>
      <div class="st-logo">${thumbHtml(siteThumbSrc(logo), 'st-logo-img')}
        <div><button type="button" class="btn btn-ghost btn-sm" data-act="logo">เลือกรูปโลโก้ใหม่</button>
        ${c.logo ? '<button type="button" class="btn btn-ghost btn-sm" data-act="logo-reset">กลับไปใช้โลโก้เดิม</button>' : ''}
        <small class="st-small">PNG พื้นโปร่งใสสวยที่สุด · ระบบย่อให้ไม่เกิน 512px · ไอคอนแท็บเบราว์เซอร์ยังเป็นรูปเดิม</small></div></div></div>
    <div class="st-sec"><h4>สีหลักของร้าน</h4>
      <div class="st-swatches">${sw}<label class="st-pick" title="เลือกสีอื่น"><input type="color" id="siteColor" value="${c.theme.main.toLowerCase()}"><span>เลือกสีเอง</span></label></div>
      <div class="st-pal" aria-hidden="true">${['sage', 'sageDark', 'rose', 'roseDark', 'peach', 'cream'].map(k => `<i style="background:${pal[k]}"></i>`).join('')}</div>
      <small class="st-small">ระบบคำนวณสีเข้ม/อ่อนให้เองจากสีหลัก (ปุ่ม หัวข้อ ขอบ เงา)${c.theme.main.toLowerCase() === SITE_DEFAULT_COLOR.toLowerCase() ? ' · ตอนนี้ใช้สีชมพูเดิมของร้าน' : ''}</small>
      ${l > 66 ? '<p class="st-warn">สีนี้อ่อนมาก ตัวหนังสือสีขาวบนปุ่มอาจอ่านยาก แนะนำเลือกสีเข้มกว่านี้</p>' : ''}
    </div>`;
}
function siteTabFaq(){
  const f = site.cfg.faq;
  const rows = f.items.map((it, i) => `<div class="st-faq" data-i="${i}">
    <div class="st-faq-head"><b>คำถาม ${i + 1}</b><span class="st-acts">
      <button type="button" class="st-ico" data-act="faq-up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="เลื่อนขึ้น">↑</button>
      <button type="button" class="st-ico" data-act="faq-down" data-i="${i}" ${i === f.items.length - 1 ? 'disabled' : ''} aria-label="เลื่อนลง">↓</button>
      <button type="button" class="st-ico is-del" data-act="faq-del" data-i="${i}" aria-label="ลบคำถามนี้">✕</button></span></div>
    ${stInput('faq.items.' + i + '.q', it.q, 'คำถาม')}
    <textarea rows="3" data-path="faq.items.${i}.a" placeholder="คำตอบ">${esc(it.a)}</textarea></div>`).join('');
  return `${stCheck('faq.on', f.on, 'แสดงส่วนคำถามที่พบบ่อยบนหน้าร้าน')}
    ${stField('หัวข้อส่วน FAQ', stInput('faq.title', f.title))}
    ${rows || '<p class="st-empty">ยังไม่มีคำถาม (ถ้าไม่มีคำถามเลย ส่วน FAQ จะซ่อนบนหน้าร้าน)</p>'}
    <button type="button" class="vm-add" data-act="faq-add"><span>＋</span> เพิ่มคำถาม</button>`;
}
function siteTabReviews(){
  const r = site.cfg.reviews;
  return `<p class="st-note">แถบรีวิวจากลูกค้าบนหน้าแรก — เพิ่มรูป ผูกกับสินค้า หรือซ่อนรูปรายใบ ทำได้ในหน้าจัดการรูปรีวิว</p>
    ${stCheck('reviews.on', r.on, 'แสดงแถบรีวิวบนหน้าร้าน')}
    ${stField('หัวข้อแถบรีวิว', stInput('reviews.title', r.title))}
    <button type="button" class="btn btn-ghost" data-act="open-reviews">เปิดหน้าจัดการรูปรีวิว</button>`;
}

/* ───── อัปโหลด / เพิ่มรูป ───── */
async function siteUploadFiles(list, key){
  const files = Array.from(list || []).filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|heic)$/i.test(f.name));
  if(!site || !files.length){ if(list && list.length) toast('ไม่พบไฟล์รูป ลากไฟล์ .jpg .png .webp มาวาง', true); return; }
  const drop = $('siteDrop'); if(drop) drop.classList.add('is-busy');
  try{
    const isBn = key === 'banner', sub = isBn ? 'banner' : 'popup', useSb = sbOn();
    let dir = null;
    if(useSb){ try{ await sbEnsureSession(); }catch(e){ toast(sbErrText(e), true); return; } }
    else{ dir = await siteDir(sub); if(!dir) return; }
    const tag = Date.now().toString(36);
    let added = 0, padded = 0; const fails = [];
    for(const f of files){
      try{
        const r = await siteDrawBlob(f, isBn ? 1920 : (useSb ? 1200 : 1600), 'jpg', useSb ? 0.8 : 0.86);
        const name = `${sub}-${tag}${added}.jpg`;
        let path;
        if(useSb){ path = await sbUpload(r.blob, `site/${name}`); }
        else{ await siteWrite(dir, name, r.blob); path = `images/${sub}/${name}`; siteBlobUrls[path] = URL.createObjectURL(r.blob); }
        siteListRef(key).push(isBn ? { src: path, link: '', on: true } : { src: path, on: true });
        added++; if(r.padded) padded++;
      }catch(e){ fails.push(f.name + (useSb ? ' (' + sbErrText(e) + ')' : '')); }
    }
    if(added){ site.uploaded = !useSb; siteTouch(key); }
    renderSiteModal();
    if(added) toast(`เพิ่มแล้ว ${added} รูป${padded ? ` (เติมขอบขาวให้ ${padded} รูปที่ไม่จัตุรัส)` : ''} — กดบันทึก${useSb ? '' : ' แล้วลากโฟลเดอร์ images ขึ้น GitHub'}`);
    if(fails.length) toast('อ่านรูปไม่ได้: ' + fails.join(', '), true);
  } finally { const d = $('siteDrop'); if(d) d.classList.remove('is-busy'); }
}
async function siteAddByPath(key){
  const inp = $('siteAddPath'); if(!inp || !site) return;
  let p = inp.value.trim().replace(/^\.?\//, '');
  if(!p) return;
  if(!/^images\//i.test(p)) p = 'images/' + p;
  if(p.includes('..') || /[\s"'<>\\]/.test(p)){ toast('ชื่อไฟล์ไม่ถูกต้อง (ห้ามมีช่องว่างหรืออักขระพิเศษ)', true); return; }
  if(!(await siteProbe(p))){ toast('ไม่พบไฟล์นี้บนเว็บ: ' + p + ' — ถ้าเพิ่งวางไฟล์ ต้องลากขึ้น GitHub ก่อน', true); return; }
  if(siteListRef(key).some(b => b.src === p)){ toast('มีรูปนี้ในรายการแล้ว', true); return; }
  siteListRef(key).push(key === 'banner' ? { src: p, link: '', on: true } : { src: p, on: true });
  siteTouch(key); renderSiteModal();
}
async function siteUploadLogo(file){
  if(!file || !site) return;
  const useSb = sbOn();
  let dir = null;
  if(useSb){ try{ await sbEnsureSession(); }catch(e){ toast(sbErrText(e), true); return; } }
  else{ dir = await siteDir('site'); if(!dir) return; }
  try{
    const r = await siteDrawBlob(file, 512, 'png');
    const name = 'logo-' + Date.now().toString(36) + '.png';
    let path;
    if(useSb){ path = await sbUpload(r.blob, 'site/' + name); }
    else{ await siteWrite(dir, name, r.blob); path = 'images/site/' + name; siteBlobUrls[path] = URL.createObjectURL(r.blob); }
    site.cfg.logo = path; site.uploaded = !useSb;
    siteTouch(); renderSiteModal();
    toast('เปลี่ยนโลโก้แล้ว — กดบันทึก' + (useSb ? '' : ' แล้วลากโฟลเดอร์ images ขึ้น GitHub'));
  }catch(e){ toast(useSb ? 'อัปโหลดโลโก้ไม่ได้: ' + sbErrText(e) : 'อ่านรูปโลโก้ไม่ได้', true); }
}

/* ───── บันทึก ───── */
function siteClean(c){
  const out = {};
  const name = String(c.shop.name || '').trim() || 'S.Flower Bloom';
  out.shop = { name, tagline: String(c.shop.tagline || '').trim() };
  if(c.logo) out.logo = c.logo;
  if(String(c.footer || '').trim()) out.footer = String(c.footer).trim();
  if(c.theme.main.toLowerCase() !== SITE_DEFAULT_COLOR.toLowerCase()) out.theme = { main: c.theme.main.toUpperCase(), vars: siteDerivePalette(c.theme.main) };
  if(siteCfgSaved && festivalValid(siteCfgSaved.festival)) out.festival = siteCfgSaved.festival;   // สวิตช์ธีมตามเทศกาล (ตั้งในหน้าต่างตั้งค่าร้าน) ต้องไม่หายตอนบันทึกแต่งหน้าร้าน
  out.banner = { on: c.banner.on !== false, sec: Math.min(30, Math.max(2, Math.round(Number(c.banner.sec)) || 5)), slides: c.banner.slides.map(b => ({ src: b.src, link: String(b.link || '').trim(), on: b.on !== false })) };
  out.popup = { on: c.popup.on !== false, slides: c.popup.slides.map(b => ({ src: b.src, on: b.on !== false })) };
  out.reviews = { on: c.reviews.on !== false, title: String(c.reviews.title || '').trim() };
  out.faq = {
    on: c.faq.on !== false, title: String(c.faq.title || '').trim(),
    items: c.faq.items.map(i => ({ q: String(i.q || '').trim(), a: String(i.a || '').trim() })).filter(i => i.q && i.a)
  };
  return out;
}
async function saveSite(){
  if(!site) return;
  const badLink = site.cfg.banner.slides.findIndex(b => String(b.link || '').trim() && !/^https:\/\/[^\s"'<>\\]+$/i.test(String(b.link).trim()));
  if(badLink >= 0){
    site.tab = 'banner'; renderSiteModal();
    siteHint(`ลิงก์ของรูป ${badLink + 1} ไม่ถูกต้อง — ต้องขึ้นต้นด้วย https:// (หรือเว้นว่างถ้าไม่ต้องการลิงก์)`, true);
    const bad = document.querySelector(`#siteBody [data-link="${badLink}"]`); if(bad){ bad.classList.add('is-bad'); bad.focus(); }
    return;
  }
  const cfg = siteClean(site.cfg);
  const json = JSON.stringify(cfg);
  if(new Blob([json]).size > 60000){ siteHint('ข้อมูลแต่งหน้าร้านใหญ่เกินไป ลองลดข้อความ FAQ', true); return; }
  const btn = $('siteSave'); btn.disabled = true;
  setSaveState('กำลังบันทึก…', 'is-saving');
  try{
    await dataSetDoc('catalog', { siteJson: json, siteUpdatedAt: new Date().toISOString() }, { merge: true });
    siteCfgSaved = cfg;
    setSaveState('บันทึกแล้ว · หน้าร้านอัปเดตทันที');
    const up = site.uploaded;
    site.dirty = false;
    closeSiteModal(true);
    toast('บันทึกแต่งหน้าร้านแล้ว' + (up ? ' · อย่าลืมลากโฟลเดอร์ images ขึ้น GitHub เพื่อให้รูปใหม่ขึ้นหน้าร้าน' : ''));
  }catch(err){
    setSaveState('บันทึกไม่สำเร็จ', 'is-error');
    siteHint(err.code === 'permission-denied'
      ? 'บันทึกไม่ได้: นโยบายความปลอดภัย (RLS) ของ Supabase ยังไม่อนุญาตให้เพิ่มช่อง siteJson / siteUpdatedAt'
      : 'บันทึกไม่สำเร็จ: ' + (err.code || err.message), true);
    console.error(err);
  } finally { btn.disabled = false; }
}

/* ───────────── กรอกยอดขายแบบตาราง + ประวัติการบันทึก ─────────────
   ยอดขายยังเก็บที่ฟิลด์ sold ของสินค้าเหมือนเดิม (หน้าร้านใช้เรียง "ขายดี") + soldAt = เวลาที่แก้ล่าสุด
   ประวัติเก็บแยกใน shopPrivate/soldLog (ลูกค้าไม่เห็น) — แต่ละรายการมี source ('manual' ตอนนี้) เผื่อต่อกับ OrderManagers ภายหลัง */
const SOLD_LOG_MAX = 300;
let soldLog = [];
let soldLogReadOk = false;
let sm = null; // { tab:'entry'|'log', q, cat, edits: Map(ดัชนีสินค้า → ยอดรวมใหม่) }

function soldNow(p){ const n = Math.floor(Number(p && p.sold)); return n > 0 ? n : 0; }
function soldWhen(iso, short){
  const d = new Date(iso);
  if(isNaN(d)) return '';
  return d.toLocaleString('th-TH', short
    ? { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' }
    : { day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' });
}

async function loadSoldLog(){
  try{
    const snap = await dataGetDoc('soldLog');
    let list = [];
    if(snap.exists()){
      const d = snap.data() || {};
      try{ list = typeof d.json === 'string' ? JSON.parse(d.json) : []; }catch(_){ list = []; }
    }
    soldLog = Array.isArray(list) ? list : [];
    soldLogReadOk = true;
  }catch(err){
    soldLog = []; soldLogReadOk = false;
    console.error(err);
    toast('อ่านประวัติยอดขายไม่ได้' + (err.code === 'permission-denied'
      ? ' — ต้องเพิ่มนโยบาย (RLS) ให้ตาราง shop_private' : ': ' + (err.code || err.message)), true);
  }
  if(sm) renderSoldModal();
}

function openSoldModal(){
  sm = { tab:'entry', q:'', cat:'ทั้งหมด', edits: new Map() };
  $('soldSearch').value = '';
  $('soldCat').innerHTML = allCats().map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  $('soldScrim').hidden = false;
  renderSoldModal();
  loadSoldLog();
}
async function closeSoldModal(force){
  if(!sm){ $('soldScrim').hidden = true; return; }
  if(!force && sm.edits.size && !(await askConfirm('ยังไม่ได้บันทึก', `มี ${sm.edits.size} รายการที่แก้ไว้แต่ยังไม่บันทึก ปิดหน้านี้เลยไหม?`, 'ปิดโดยไม่บันทึก'))) return;
  $('soldScrim').hidden = true;
  sm = null;
}

function soldRowsHtml(){
  const q = sm.q.trim().toLowerCase();
  const rows = [];
  catalog.forEach((p, i) => {
    if(p.hidden) return;
    if(sm.cat !== 'ทั้งหมด' && p.cat !== sm.cat) return;
    if(q && !(`${p.id} ${p.name}`).toLowerCase().includes(q)) return;
    rows.push([p, i]);
  });
  if(!rows.length) return '<div class="empty"><p class="empty-title">ไม่พบสินค้า</p><p>ลองเปลี่ยนคำค้นหรือเลือกหมวดอื่น</p></div>';
  const head = '<div class="sd-head"><span></span><span>สินค้า</span><span>ตอนนี้</span><span>ขายเพิ่ม (+)</span><span>ยอดใหม่</span></div>';
  return head + rows.map(([p, i]) => {
    const cur = soldNow(p);
    const changed = sm.edits.has(i);
    const total = changed ? sm.edits.get(i) : cur;
    const diff = changed ? total - cur : '';
    const when = p.soldAt ? soldWhen(p.soldAt, true) : '';
    return `
      <div class="sd-row${changed ? ' is-changed' : ''}" data-i="${i}">
        ${thumbHtml(mainImageOf(p), 'row-thumb')}
        <div class="sd-name"><b>${esc(p.id)}</b> ${esc(p.name)}<small>${when ? 'แก้ล่าสุด ' + esc(when) : 'ยังไม่เคยบันทึกยอด'}</small></div>
        <div class="sd-cur"><span>ตอนนี้</span><b>${cur}</b></div>
        <label class="sd-in"><span>ขายเพิ่ม (+)</span><input type="number" step="1" inputmode="numeric" data-sd="add" value="${diff}" placeholder="0"></label>
        <div class="sd-res"><span>ยอดใหม่</span><b data-sd="res">${total}</b></div>
      </div>`;
  }).join('');
}

function soldLogHtml(){
  if(!soldLogReadOk) return '<div class="empty"><p class="empty-title">ยังอ่านประวัติไม่ได้</p><p>เช็กนโยบาย (RLS) ของตาราง shop_private (soldLog) แล้วเปิดหน้านี้ใหม่</p></div>';
  if(!soldLog.length) return '<div class="empty"><p class="empty-title">ยังไม่มีประวัติ</p><p>ทุกครั้งที่กดบันทึกยอดขายในหน้ากรอกยอด จะมาอยู่ที่นี่</p></div>';
  return soldLog.map(e => {
    const items = Array.isArray(e.items) ? e.items : [];
    const delta = items.reduce((s, it) => s + (num(it.to) - num(it.from)), 0);
    const sign = n => (n > 0 ? '+' : '') + n;
    return `
      <details class="sd-log">
        <summary><b>${esc(soldWhen(e.at))}</b><span>${items.length} รายการ · รวม ${sign(delta)} ชิ้น</span><small>${e.source === 'order' ? 'จากออเดอร์' : 'กรอกเอง'}</small></summary>
        <ul>${items.map(it => `<li><b>${esc(it.id)}</b> ${esc(it.name || '')}<span>${num(it.from)} → ${num(it.to)} <em>(${sign(num(it.to) - num(it.from))})</em></span></li>`).join('')}</ul>
        ${e.by ? `<p class="sd-by">โดย ${esc(e.by)}</p>` : ''}
      </details>`;
  }).join('');
}

function renderSoldFoot(){
  const n = sm ? sm.edits.size : 0;
  $('soldHint').textContent = sm && sm.tab === 'entry'
    ? (n ? `แก้ไว้ ${n} รายการ — ยังไม่บันทึก` : 'กรอกยอดแล้วกดบันทึกครั้งเดียว · กด Enter เพื่อไปแถวถัดไป')
    : `แสดงล่าสุด ${Math.min(soldLog.length, SOLD_LOG_MAX)} ครั้ง`;
  $('soldSave').hidden = !sm || sm.tab !== 'entry';
  $('soldSave').disabled = !n;
}

function renderSoldModal(){
  if(!sm) return;
  document.querySelectorAll('#soldTabs .om-tab').forEach(b => b.classList.toggle('is-active', b.dataset.tab === sm.tab));
  $('soldTools').hidden = sm.tab !== 'entry';
  $('soldBody').innerHTML = sm.tab === 'entry' ? soldRowsHtml() : soldLogHtml();
  renderSoldFoot();
}

function onSoldInput(e){
  const el = e.target;
  if(!sm || el.dataset.sd !== 'add') return;
  const row = el.closest('.sd-row'); if(!row) return;
  const i = Number(row.dataset.i), p = catalog[i]; if(!p) return;
  const cur = soldNow(p);
  const raw = el.value.trim();
  const add = raw === '' ? 0 : Math.floor(Number(raw) || 0);
  const total = Math.max(0, cur + add);
  if(total === cur) sm.edits.delete(i); else sm.edits.set(i, total);
  row.querySelector('[data-sd="res"]').textContent = total;
  row.classList.toggle('is-changed', sm.edits.has(i));
  renderSoldFoot();
}

function onSoldKey(e){
  if(e.key !== 'Enter' || !e.target.dataset.sd) return;
  e.preventDefault();
  const list = [...$('soldBody').querySelectorAll(`[data-sd="${e.target.dataset.sd}"]`)];
  const next = list[list.indexOf(e.target) + 1];
  if(next){ next.focus(); next.select(); next.scrollIntoView({ block:'nearest' }); }
}

async function saveSold(){
  if(!sm || !sm.edits.size) return;
  const changes = [...sm.edits].map(([i, to]) => ({ i, to, p: catalog[i] })).filter(c => c.p && c.to !== soldNow(c.p));
  if(!changes.length){ sm.edits.clear(); renderSoldModal(); return; }
  const now = new Date().toISOString();
  const by = currentAdminEmail();
  const before = changes.map(c => ({ ...c, from: soldNow(c.p), oldSold: c.p.sold, oldAt: c.p.soldAt }));
  before.forEach(c => { if(c.to > 0) c.p.sold = c.to; else delete c.p.sold; c.p.soldAt = now; });
  $('soldSave').disabled = true;
  const ok = await saveCatalog();
  if(!ok){
    before.forEach(c => {
      if(c.oldSold === undefined) delete c.p.sold; else c.p.sold = c.oldSold;
      if(c.oldAt === undefined) delete c.p.soldAt; else c.p.soldAt = c.oldAt;
    });
    renderSoldFoot();
    return;
  }
  let logged = false;
  if(soldLogReadOk){
    const entry = { at: now, by, source:'manual', items: before.map(c => ({ id: c.p.id, name: c.p.name, from: c.from, to: c.to })) };
    const next = [entry, ...soldLog].slice(0, SOLD_LOG_MAX);
    try{
      await dataSetDoc('soldLog', { json: JSON.stringify(next), count: next.length, updatedAt: now });
      soldLog = next; logged = true;
    }catch(err){ console.error(err); }
  }
  toast(logged ? `บันทึกยอดขาย ${changes.length} รายการแล้ว` : `บันทึกยอดขาย ${changes.length} รายการแล้ว แต่ยังเก็บประวัติไม่ได้ (เช็กนโยบาย (RLS) ของตาราง shop_private (soldLog))`, !logged);
  sm.edits.clear();
  renderSoldModal();
  renderList();
}

/* ───── เหตุการณ์ ───── */
$('siteBtn').addEventListener('click', openSiteModal);
$('settingsBtn').addEventListener('click', openSettingsModal);
$('settingsScrim').addEventListener('click', e => { if(e.target === $('settingsScrim')) closeSettingsModal(); });
$('siteCancel').addEventListener('click', () => closeSiteModal());
$('siteSave').addEventListener('click', saveSite);
$('siteTabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if(b && site){ site.tab = b.dataset.tab; renderSiteModal(); } });
$('siteBody').addEventListener('input', e => {
  const el = e.target; if(!site) return;
  if(el.dataset.link !== undefined){ const it = site.cfg.banner.slides[+el.dataset.link]; if(it){ it.link = el.value; siteTouch('banner'); el.classList.remove('is-bad'); } return; }
  if(el.id === 'siteColor'){ site.cfg.theme.main = el.value; siteTouch(); const pal = siteDerivePalette(el.value), box = document.querySelector('#siteBody .st-pal'); if(box) box.innerHTML = ['sage', 'sageDark', 'rose', 'roseDark', 'peach', 'cream'].map(k => `<i style="background:${pal[k]}"></i>`).join(''); return; }
  if(el.dataset.path && el.type !== 'checkbox'){ setPath(site.cfg, el.dataset.path, el.value); siteTouch(); }
});
$('siteBody').addEventListener('change', e => {
  const el = e.target; if(!site) return;
  if(el.dataset.path && el.type === 'checkbox'){ setPath(site.cfg, el.dataset.path, el.checked); siteTouch(); return; }
  if(el.dataset.on){ const it = siteListRef(el.dataset.on)[+el.dataset.i]; if(it){ it.on = el.checked; siteTouch(el.dataset.on); renderSiteModal(); } return; }
  if(el.id === 'siteColor'){ renderSiteModal(); return; }
});
$('siteBody').addEventListener('click', e => {
  if(!site) return;
  const sw = e.target.closest('[data-color]');
  if(sw){ site.cfg.theme.main = sw.dataset.color; siteTouch(); renderSiteModal(); return; }
  if(e.target.closest('#siteDrop')){ const f = $('siteFile'); f.dataset.key = $('siteDrop').dataset.key; f.click(); return; }
  const b = e.target.closest('[data-act]'); if(!b) return;
  const act = b.dataset.act, i = +b.dataset.i, key = b.dataset.key;
  if(act === 'up' || act === 'down'){
    const list = siteListRef(key), j = act === 'up' ? i - 1 : i + 1;
    if(j >= 0 && j < list.length){ [list[i], list[j]] = [list[j], list[i]]; siteTouch(key); renderSiteModal(); }
  } else if(act === 'del'){ siteListRef(key).splice(i, 1); siteTouch(key); renderSiteModal(); }
  else if(act === 'addpath') siteAddByPath(key);
  else if(act === 'logo'){ $('siteLogoFile').click(); }
  else if(act === 'logo-reset'){ site.cfg.logo = ''; siteTouch(); renderSiteModal(); }
  else if(act === 'faq-add'){ site.cfg.faq.items.push({ q: '', a: '' }); siteTouch(); renderSiteModal(); const bd = $('siteBody'); bd.scrollTop = bd.scrollHeight; }
  else if(act === 'faq-del'){ site.cfg.faq.items.splice(i, 1); siteTouch(); renderSiteModal(); }
  else if(act === 'faq-up' || act === 'faq-down'){
    const l = site.cfg.faq.items, j = act === 'faq-up' ? i - 1 : i + 1;
    if(j >= 0 && j < l.length){ [l[i], l[j]] = [l[j], l[i]]; siteTouch(); renderSiteModal(); }
  } else if(act === 'open-reviews') openReviewsModal();
});
$('siteBody').addEventListener('keydown', e => {
  if(e.target.id === 'siteDrop' && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); e.target.click(); }
  if(e.target.id === 'siteAddPath' && e.key === 'Enter'){ e.preventDefault(); siteAddByPath(e.target.dataset.key); }
});
['dragover', 'dragenter'].forEach(ev => $('siteBody').addEventListener(ev, e => { const d = e.target.closest('#siteDrop'); if(d){ e.preventDefault(); d.classList.add('is-over'); } }));
['dragleave', 'drop'].forEach(ev => $('siteBody').addEventListener(ev, e => { const d = e.target.closest('#siteDrop'); if(d) d.classList.remove('is-over'); }));
$('siteBody').addEventListener('drop', e => { const d = e.target.closest('#siteDrop'); if(d){ e.preventDefault(); siteUploadFiles(e.dataTransfer.files, d.dataset.key); } });
$('siteFile').addEventListener('change', e => { const el = e.target; siteUploadFiles(el.files, el.dataset.key || 'popup').then(() => { el.value = ''; }); });
$('siteLogoFile').addEventListener('change', e => { const f = e.target.files[0]; siteUploadLogo(f).then(() => { e.target.value = ''; }); });

productFlow.bind();
boot();
/* ───── ป๊อปอัป: ปุ่ม ✕ มุมขวาบน (กดแล้วเท่ากับกดปุ่มยกเลิก/ปิดของป๊อปอัปนั้น) ───── */
(function(){
  const map = { varScrim:'varCancel', optScrim:'optCancel', siteScrim:'siteCancel', revScrim:'revCancel', imgScrim:'imgCancel' };
  Object.keys(map).forEach(scrimId => {
    const card = $(scrimId) && $(scrimId).querySelector('.vm-card');
    if(!card) return;
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'vm-x'; x.setAttribute('aria-label', 'ปิด'); x.textContent = '✕';
    x.addEventListener('click', () => { const b = $(map[scrimId]); if(b) b.click(); });
    card.appendChild(x);
  });
  // หน้าต่างตั้งค่าร้านไม่มีปุ่มท้ายหน้าต่าง: ✕ ปิดเอง
  const sc = $('settingsScrim') && $('settingsScrim').querySelector('.vm-card');
  if(sc){
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'vm-x'; x.setAttribute('aria-label', 'ปิด'); x.textContent = '✕';
    x.addEventListener('click', closeSettingsModal);
    sc.appendChild(x);
  }
})();

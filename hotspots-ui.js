(() => {
  const channelCN={brand_official:'品牌官网',specialty_retail:'宠物专业渠道',mass_retail:'商超 / 综合零售',drugstore:'药妆 / 药房',marketplace:'综合电商',trade_media:'行业媒体 / 全网发现'};
  const regionCN={'North America':'美国','Europe':'欧洲','Asia':'亚洲','South America':'南美','Global':'全球'};
  const segmentCN={food:'宠物食品',supplies:'宠物用品',industry:'行业综合'};
  const FAVORITES_KEY='petLaunchRadar.hotspotFavorites.v1';
  const FAVORITES_BACKUP_KEY='petLaunchRadar.hotspotFavorites.backup.v1';
  let storageError='';
  let data={items:[],source_status:[],generated_at:null};
  let view='none';
  let favorites=loadFavorites();
  const filters={search:'',channel:'all',region:'all',segment:'food',start:'',end:''};
  const $=s=>document.querySelector(s);

  function loadFavorites(){
    try{
      const primary=localStorage.getItem(FAVORITES_KEY);
      const backup=localStorage.getItem(FAVORITES_BACKUP_KEY);
      const parsed=JSON.parse(primary===null?(backup||'[]'):primary);
      return Array.isArray(parsed)?parsed:[];
    }catch(e){
      storageError='收藏读取失败，可能是浏览器限制了站点存储。';
      return [];
    }
  }

  function writeFavorites(next){
    try{
      const serialized=JSON.stringify(next);
      localStorage.setItem(FAVORITES_KEY,serialized);
      if(localStorage.getItem(FAVORITES_KEY)!==serialized)throw new Error('本地存储未确认写入');
      try{localStorage.setItem(FAVORITES_BACKUP_KEY,serialized)}catch(e){}
      storageError='';
      return true;
    }catch(e){
      storageError='收藏未能保存到本机：浏览器可能禁止了站点存储或空间已满。请检查浏览器设置。';
      return false;
    }
  }

  function saveFavorites(){
    const ok=writeFavorites(favorites);
    updateFavoriteCount();
    if(!ok) showFavoriteNotice(storageError,'error');
    return ok;
  }

  function showFavoriteNotice(message,kind='info'){
    const el=$('#favoriteSaveStatus');
    if(!el)return;
    el.textContent=message;
    el.dataset.kind=kind;
  }

  function showStorageInfo(){
    showFavoriteNotice(storageError||'收藏保存在当前浏览器。不同浏览器或设备不会自动同步，可用右侧导出/导入备份。',storageError?'error':'info');
  }

  const favoriteKey=x=>String(x?.url||x?.id||'');
  const isFavorite=x=>favorites.some(f=>favoriteKey(f)===favoriteKey(x));

  function favoriteSnapshot(x){
    return {
      id:x.id||'',title:x.title||'',title_zh:x.title_zh||'',summary:x.summary||'',summary_zh:x.summary_zh||'',url:x.url||'',
      publisher:x.publisher||'',source_name:x.source_name||'',source_id:x.source_id||'',channel_type:x.channel_type||'',region:x.region||'',country:x.country||'',
      topic:x.topic||'',published_at:x.published_at||'',segment:x.segment||'industry',segment_zh:x.segment_zh||segmentCN[x.segment]||'行业综合',
      subcategory_zh:x.subcategory_zh||'',food_priority:x.food_priority||0,saved_at:new Date().toISOString()
    };
  }

  function toggleFavorite(item){
    const key=favoriteKey(item);if(!key)return;
    const next=[...favorites];
    const index=next.findIndex(f=>favoriteKey(f)===key);
    const removing=index>=0;
    if(removing)next.splice(index,1);else next.unshift(favoriteSnapshot(item));
    if(!writeFavorites(next)){
      showFavoriteNotice(storageError,'error');
      return;
    }
    favorites=next;
    updateFavoriteCount();
    renderCurrent();
    showFavoriteNotice(removing?'已取消收藏，并保存更改。':'收藏已保存到当前浏览器，可刷新页面检查。','success');
  }

  function updateFavoriteCount(){
    const el=$('#favoriteCount');if(el)el.textContent=favorites.length;
  }

  function syncSegmentButtons(){
    document.querySelectorAll('.hotspot-segment-btn').forEach(btn=>btn.classList.toggle('active',btn.dataset.segment===filters.segment));
  }

  function resetFilters(){
    filters.search='';filters.channel='all';filters.region='all';filters.start='';filters.end='';filters.segment=view==='favorites'?'all':'food';
    if($('#hotspotSearch'))$('#hotspotSearch').value='';
    if($('#hotspotChannel'))$('#hotspotChannel').value='all';
    if($('#hotspotRegion'))$('#hotspotRegion').value='all';
    if($('#hotspotStart'))$('#hotspotStart').value='';
    if($('#hotspotEnd'))$('#hotspotEnd').value='';
    syncSegmentButtons();
  }

  function ensureFilters(){
    if($('#hotspotFilters')) return;
    const box=document.createElement('section');
    box.id='hotspotFilters';box.className='hotspot-filters';
    box.innerHTML=`
      <div class="hotspot-segments" aria-label="热点类别">
        <button type="button" class="hotspot-segment-btn active" data-segment="food"><strong>宠物食品</strong><span>默认优先</span></button>
        <button type="button" class="hotspot-segment-btn" data-segment="supplies"><strong>宠物用品</strong><span>用品单独查看</span></button>
        <button type="button" class="hotspot-segment-btn" data-segment="industry"><strong>行业综合</strong><span>宏观与产业</span></button>
        <button type="button" class="hotspot-segment-btn" data-segment="all"><strong>全部</strong><span>合并查看</span></button>
      </div>
      <div class="hotspot-search"><span>⌕</span><input id="hotspotSearch" placeholder="搜索中文标题 / English title / 摘要 / 品牌…" title="支持中文标题、英文原标题、摘要、品牌和来源关键词搜索"></div>
      <select id="hotspotChannel"><option value="all">全部来源类型</option>${Object.entries(channelCN).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
      <select id="hotspotRegion"><option value="all">全部地区</option><option value="North America">美国</option><option value="Europe">欧洲</option><option value="Asia">亚洲</option><option value="South America">南美</option><option value="Global">全球</option></select>
      <label class="hotspot-date-label">开始日期<input id="hotspotStart" type="date"></label>
      <label class="hotspot-date-label">结束日期<input id="hotspotEnd" type="date"></label>
      <button id="hotspotClear" type="button">清空</button>
      <div class="favorite-tools" id="favoriteTools">
        <span id="favoriteSaveStatus" role="status" aria-live="polite"></span>
        <div class="favorite-tool-buttons">
          <button id="exportFavorites" type="button">导出收藏备份</button>
          <button id="importFavorites" type="button">导入收藏备份</button>
          <input id="favoriteImportFile" type="file" accept=".json,application/json" hidden>
        </div>
      </div>`;
    $('#stats').insertAdjacentElement('afterend',box);
    box.querySelectorAll('.hotspot-segment-btn').forEach(btn=>btn.onclick=()=>{filters.segment=btn.dataset.segment;syncSegmentButtons();renderCurrent()});
    $('#hotspotSearch').oninput=e=>{filters.search=e.target.value.trim();renderCurrent()};
    $('#hotspotChannel').onchange=e=>{filters.channel=e.target.value;renderCurrent()};
    $('#hotspotRegion').onchange=e=>{filters.region=e.target.value;renderCurrent()};
    $('#hotspotStart').onchange=e=>{filters.start=e.target.value;if(filters.end&&filters.start>filters.end){filters.end=filters.start;$('#hotspotEnd').value=filters.end}renderCurrent()};
    $('#hotspotEnd').onchange=e=>{filters.end=e.target.value;if(filters.start&&filters.end<filters.start){filters.start=filters.end;$('#hotspotStart').value=filters.start}renderCurrent()};
    $('#hotspotClear').onclick=()=>{resetFilters();renderCurrent()};
    $('#exportFavorites').onclick=exportFavorites;
    $('#importFavorites').onclick=()=>$('#favoriteImportFile').click();
    $('#favoriteImportFile').onchange=async e=>{
      const file=e.target.files?.[0];
      if(file)await importFavorites(file);
      e.target.value='';
    };
    showStorageInfo();
  }

  function exportFavorites(){
    if(!favorites.length){showFavoriteNotice('收藏夹为空，暂无可导出的文章。','info');return}
    const documentData={version:1,exported_at:new Date().toISOString(),favorites};
    const blob=new Blob([JSON.stringify(documentData,null,2)],{type:'application/json;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;a.download='PetLaunchRadar-Favorites-'+new Date().toISOString().slice(0,10)+'.json';
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    showFavoriteNotice('已导出 '+favorites.length+' 篇文章的收藏备份。','success');
  }

  async function importFavorites(file){
    try{
      const parsed=JSON.parse(await file.text());
      const incoming=Array.isArray(parsed)?parsed:parsed?.favorites;
      if(!Array.isArray(incoming))throw new Error('备份格式不正确');
      const merged=new Map(favorites.map(x=>[favoriteKey(x),x]));
      let imported=0;
      for(const x of incoming){
        if(!x||typeof x!=='object'||typeof x.url!=='string'||!/^https?:\/\//i.test(x.url)||!(x.title||x.title_zh))continue;
        const key=favoriteKey(x);
        if(!merged.has(key)){merged.set(key,{...favoriteSnapshot(x),saved_at:x.saved_at||new Date().toISOString()});imported++}
      }
      const next=[...merged.values()];
      if(!writeFavorites(next)){showFavoriteNotice(storageError,'error');return}
      favorites=next;updateFavoriteCount();renderCurrent();
      showFavoriteNotice('导入成功，新增 '+imported+' 篇，当前收藏 '+favorites.length+' 篇。','success');
    }catch(e){showFavoriteNotice('导入失败：'+e.message,'error')}
  }

  const itemDate=x=>String(x.published_at||'').slice(0,10);
  const publishedTime=x=>x.published_at?new Date(x.published_at).getTime():0;
  const itemSegment=x=>x.segment||'industry';

  function normalizeSearchText(value){
    return String(value??'').normalize('NFKC').toLowerCase().replace(/[‐‑‒–—―]/g,'-').replace(/\s+/g,' ').trim();
  }

  function compactSearchText(value){
    return normalizeSearchText(value).replace(/[\s\-_/.,:;"'“”‘’()\[\]{}!?&+]+/g,'');
  }

  function matchesSearch(x,query){
    const q=normalizeSearchText(query);if(!q)return true;
    const qc=compactSearchText(query);
    const fields=[x.title_zh,x.title,x.summary_zh,x.summary,x.publisher,x.source_name,x.topic,x.country,x.segment_zh,x.subcategory_zh,channelCN[x.channel_type]];
    return fields.some(value=>{
      const normalized=normalizeSearchText(value);
      if(normalized.includes(q))return true;
      return qc.length>=2&&compactSearchText(value).includes(qc);
    });
  }

  function filtered(){
    const source=view==='favorites'?favorites:data.items;
    return source.filter(x=>{
      if(filters.segment!=='all'&&itemSegment(x)!==filters.segment)return false;
      if(filters.channel!=='all'&&x.channel_type!==filters.channel)return false;
      if(filters.region!=='all'&&x.region!==filters.region)return false;
      const d=itemDate(x);
      if((filters.start||filters.end)&&!d)return false;
      if(filters.start&&d<filters.start)return false;if(filters.end&&d>filters.end)return false;
      if(filters.search&&!matchesSearch(x,filters.search))return false;
      return true;
    }).sort((a,b)=>publishedTime(b)-publishedTime(a));
  }

  function segmentCounts(source){
    return {
      food:source.filter(x=>itemSegment(x)==='food').length,
      supplies:source.filter(x=>itemSegment(x)==='supplies').length,
      industry:source.filter(x=>itemSegment(x)==='industry').length
    };
  }

  function renderStats(arr){
    const sources=new Set(arr.map(x=>x.publisher||x.source_name));
    const today=new Date().toISOString().slice(0,10);const todayN=arr.filter(x=>itemDate(x)===today).length;
    const source=view==='favorites'?favorites:data.items;const counts=segmentCounts(source);
    if(view==='favorites'){
      $('#stats').innerHTML=[['收藏文章',arr.length,'按当前筛选条件'],['食品收藏',counts.food,'宠物食品相关文章'],['用品收藏',counts.supplies,'宠物用品相关文章'],['收藏夹总数',favorites.length,'保存在当前浏览器']].map(x=>`<div class="stat-card"><div class="stat-label">${x[0]}</div><div class="stat-value">${x[1]}</div><div class="stat-foot">${x[2]}</div></div>`).join('');
    }else{
      const activeLabel=filters.segment==='food'?'食品热点':filters.segment==='supplies'?'用品热点':filters.segment==='industry'?'行业综合':'热点结果';
      $('#stats').innerHTML=[[activeLabel,arr.length,'按当前分类与筛选条件'],['宠物食品',counts.food,'系统优先采集与展示'],['宠物用品',counts.supplies,'与食品分开收集'],['今日发布',todayN,'原文发布日期为今天']].map(x=>`<div class="stat-card"><div class="stat-label">${x[0]}</div><div class="stat-value">${x[1]}</div><div class="stat-foot">${x[2]}</div></div>`).join('');
    }
  }

  function cardHtml(x){
    const date=itemDate(x);const hasZh=v=>/[\u4e00-\u9fff]/.test(String(v||''));const validZh=x.title_zh&&hasZh(x.title_zh)&&x.title_zh!==x.title;const title=validZh?x.title_zh:(hasZh(x.title)?x.title:'中文标题翻译暂不可用');const originalTitle=x.title&&x.title!==title?`<p class="hotspot-original-title">原标题：${escapeHtml(x.title)}</p>`:'';const summary=x.summary_zh||'中文摘要暂不可用，请查看原文。';
    const dateText=date?`原文发布日期 ${date}`:'发布日期未识别';const saved=isFavorite(x);const segment=itemSegment(x);
    const segmentLabel=x.segment_zh||segmentCN[segment]||'行业综合';const sub=x.subcategory_zh||'';
    return `<article class="hotspot-card"><div class="hotspot-main"><div class="hotspot-kicker"><span class="hotspot-badge hotspot-segment-badge ${escapeAttr('segment-'+segment)}">${escapeHtml(segmentLabel)}</span>${sub?`<span class="hotspot-badge">${escapeHtml(sub)}</span>`:''}<span class="hotspot-badge hotspot-topic">${escapeHtml(x.topic||'行业新闻')}</span><span class="hotspot-badge">${escapeHtml(channelCN[x.channel_type]||x.channel_type||'未知渠道')}</span><span class="hotspot-badge">${escapeHtml(regionCN[x.region]||x.region||'全球')}</span></div><div class="hotspot-headline-row"><h3>${escapeHtml(title)}</h3>${originalTitle}<p class="hotspot-summary">${escapeHtml(summary)}</p></div><div class="hotspot-meta">${escapeHtml(x.publisher||x.source_name||'未知来源')} · ${escapeHtml(dateText)}${x.country?` · ${escapeHtml(x.country)}`:''}</div></div><div class="hotspot-actions"><button class="favorite-btn${saved?' saved':''}" type="button" data-favorite-url="${escapeAttr(favoriteKey(x))}" title="${saved?'取消收藏':'收藏到我的收藏夹'}">${saved?'★ 已收藏':'☆ 收藏'}</button><a class="hotspot-link" href="${escapeAttr(x.url||'#')}" target="_blank" rel="noopener noreferrer" title="打开原始发布页面">查看原文 ↗</a></div></article>`;
  }

  function renderCurrent(){
    if(view==='none')return;const arr=filtered();renderStats(arr);const root=$('#content');
    if(!arr.length){
      const label=filters.segment==='food'?'宠物食品':filters.segment==='supplies'?'宠物用品':filters.segment==='industry'?'行业综合':'';
      root.innerHTML=view==='favorites'?`<div class="hotspot-empty"><strong>${label?label+'暂无收藏':'收藏夹还是空的'}</strong>在「全球热点」中点击 ☆ 收藏，文章会保存在这里。</div>`:`<div class="hotspot-empty"><strong>${label||'当前筛选'}暂无热点</strong>可以切换类别、清空筛选，或在“设置 / 刷新”中重新扫描对应渠道。</div>`;
      return;
    }
    root.innerHTML=`<div class="hotspot-list">${arr.map(cardHtml).join('')}</div>`;
  }

  function escapeHtml(s){return String(s).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
  function escapeAttr(s){return escapeHtml(s)}

  async function loadHotspots(){
    try{
      const r=await fetch('data/hotspots.json?ts='+Date.now(),{cache:'no-store'});if(!r.ok)throw new Error('热点数据读取失败');data=await r.json();
      const latestByUrl=new Map((data.items||[]).map(x=>[favoriteKey(x),x]));
      let changed=false;
      favorites=favorites.map(f=>{
        const latest=latestByUrl.get(favoriteKey(f));if(!latest)return f;
        const updated={...favoriteSnapshot(latest),saved_at:f.saved_at||new Date().toISOString()};
        if(JSON.stringify(updated)!==JSON.stringify(f))changed=true;
        return updated;
      });
      if(changed)saveFavorites();
      renderCurrent();
    }catch(e){if(view==='hotspots')$('#content').innerHTML=`<div class="hotspot-empty"><strong>全球热点加载失败</strong>${escapeHtml(e.message)}</div>`}
  }

  function prepareSpecialView(){
    ensureFilters();document.querySelectorAll('.nav-item').forEach(n=>n.classList.remove('active'));$('#hotspotNav')?.classList.remove('active');$('#favoriteNav')?.classList.remove('active');
    $('#regionTabs').style.display='none';$('#filters').style.display='none';$('#hotspotFilters').classList.add('active');$('#stats').innerHTML='';
  }

  function openHotspots(){
    view='hotspots';filters.segment='food';prepareSpecialView();syncSegmentButtons();$('#hotspotNav').classList.add('active');
    $('#pageTitle').textContent='全球热点';$('#pageSubtitle').textContent='宠物食品与宠物用品分开监测；支持按中文标题和英文原标题搜索，默认优先展示宠物食品。';
    $('#content').innerHTML='<div class="hotspot-empty"><strong>正在读取全球热点</strong>正在加载最新情报…</div>';loadHotspots();
  }

  function openFavorites(){
    view='favorites';prepareSpecialView();resetFilters();$('#favoriteNav').classList.add('active');
    $('#pageTitle').textContent='我的收藏夹';$('#pageSubtitle').textContent='已自动清空上一个页面的筛选条件，展示当前浏览器保存的全部收藏。';
    showStorageInfo();
    renderCurrent();loadHotspots();
  }

  function leaveSpecialViews(){view='none';$('#hotspotNav')?.classList.remove('active');$('#favoriteNav')?.classList.remove('active');$('#hotspotFilters')?.classList.remove('active')}

  document.addEventListener('DOMContentLoaded',()=>{
    ensureFilters();updateFavoriteCount();$('#hotspotNav').onclick=openHotspots;$('#favoriteNav').onclick=openFavorites;
    document.querySelectorAll('.nav-item').forEach(n=>n.addEventListener('click',leaveSpecialViews));
    window.addEventListener('storage',e=>{
      if(e.key!==FAVORITES_KEY&&e.key!==FAVORITES_BACKUP_KEY)return;
      favorites=loadFavorites();updateFavoriteCount();renderCurrent();
      showFavoriteNotice('收藏已与其他标签页同步。','success');
    });
    $('#content').addEventListener('click',e=>{
      const btn=e.target.closest('.favorite-btn');if(!btn)return;
      const key=btn.dataset.favoriteUrl||'';
      const source=(view==='favorites'?favorites:data.items);const item=source.find(x=>favoriteKey(x)===key)||favorites.find(x=>favoriteKey(x)===key);
      if(item)toggleFavorite(item);
    });
    $('#refreshDataBtn')?.addEventListener('click',()=>{if(view==='hotspots')setTimeout(loadHotspots,700);if(view==='favorites')setTimeout(loadHotspots,700)});
  });
})();

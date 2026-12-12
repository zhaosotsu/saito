/* ===== 上下文敏感·台风助手 ===== */
(function () {
  var BASE = ['https://taifengshuo.com', 'https://www.taifengshuo.com'];
  function esc(s){ var d=document.createElement('div'); d.textContent=(s==null?'':s); return d.innerHTML; }
  function jget(d, keys){ for (var i=0;i<keys.length;i++){ if (d && d[keys[i]]!=null) return d[keys[i]]; } return null; }
  function fval(o, keys){ for (var i=0;i<keys.length;i++){ if (o && o[keys[i]]!=null && o[keys[i]]!=='') return o[keys[i]]; } return ''; }
  function normList(d){
    var x = d;
    if (x && x.data && typeof x.data === 'object' && (x.data.list || x.data.items || Array.isArray(x.data))) x = x.data;
    var l = jget(x,['list','items','records','results','typhoons','news','today','data']);
    if (Array.isArray(x)) l = x;
    return l || [];
  }
  function api(path, cb, errcb){
    var tried=0;
    (function go(){
      fetch(BASE[tried]+path).then(function(r){ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); })
        .then(cb)
        .catch(function(e){
          if (tried < BASE.length-1){ tried++; go(); return; }
          (errcb||function(){})(e);
        });
    })();
  }
  var EASE = 'cubic-bezier(.22,1,.36,1)';
  var TDT = '';

  function init(){
    var cr = document.getElementById('comments-root');
    if (!cr) return;
    var art = document.querySelector('.article');
    var text = (art && art.innerText) || '';
    if (!/台风|typhoon|Typhoon|风暴/.test(text)) return;

    var css = document.createElement('style');
    css.textContent =
      '#ta{opacity:0;animation:taIn .7s '+EASE+' .1s forwards;padding:4px 2px 22px}' +
      '@keyframes taIn{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}' +
      '.ta-card{background:rgba(255,255,255,.55);border:1px solid rgba(0,0,0,.07);border-radius:16px;padding:20px 24px;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:0 1px 2px rgba(0,0,0,.04)}' +
      '.dark .ta-card{background:rgba(255,255,255,.028);border-color:rgba(255,255,255,.08);box-shadow:0 1px 2px rgba(0,0,0,.3)}' +
      '.ta-toggle{display:flex;align-items:center;gap:11px;width:100%;background:none;border:0;padding:0;cursor:pointer;text-align:left}' +
      '.ta-ico{color:#3b82f6;flex-shrink:0;display:flex}.dark .ta-ico{color:#60a5fa}' +
      '.ta-title{font-size:16px;font-weight:600;letter-spacing:.2px;color:#111827;flex:1}.dark .ta-title{color:#f3f4f6}' +
      '.ta-chev{width:17px;height:17px;color:#9ca3af;flex-shrink:0;transition:transform .35s '+EASE+';margin-left:auto}' +
      '.ta-card.collapsed .ta-chev{transform:rotate(-90deg)}' +
      '.ta-more{max-height:4000px;overflow:hidden;transition:max-height .55s '+EASE+',opacity .4s '+EASE+',padding .4s '+EASE+';padding-top:6px}' +
      '.ta-card.collapsed .ta-more{max-height:0;opacity:0;padding-top:0}' +
      '.ta-sub{font-size:13px;color:#6b7280;line-height:1.6;margin:0 0 15px}.dark .ta-sub{color:#9ca3af}' +
      '.ta-opts{display:flex;gap:8px;flex-wrap:wrap}' +
      '.ta-chip{appearance:none;-webkit-appearance:none;font-size:13px;font-weight:500;padding:7px 14px;border-radius:999px;border:1px solid rgba(0,0,0,.12);background:transparent;color:#374151;cursor:pointer;transition:background .25s '+EASE+',border-color .25s '+EASE+',color .25s '+EASE+',transform .25s '+EASE+'}' +
      '.dark .ta-chip{border-color:rgba(255,255,255,.14);color:#d1d5db}' +
      '.ta-chip:hover{background:rgba(59,130,246,.08);border-color:rgba(59,130,246,.35)}.dark .ta-chip:hover{background:rgba(59,130,246,.14)}' +
      '.ta-chip.active{background:#3b82f6;border-color:#3b82f6;color:#fff}' +
      '.ta-body{display:none;margin-top:16px}.ta-body.show{display:block;animation:taUp .5s '+EASE+'}' +
      '@keyframes taUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}' +
      '.ta-load{display:flex;align-items:center;gap:9px;padding:10px 0 4px;color:#9ca3af;font-size:13px}' +
      '.ta-spin{width:14px;height:14px;border-radius:50%;border:1.5px solid rgba(59,130,246,.2);border-top-color:#3b82f6;animation:taRot .8s linear infinite}' +
      '@keyframes taRot{to{transform:rotate(360deg)}}' +
      '.ta-item{opacity:0;animation:taUp .5s '+EASE+' forwards;border-radius:13px;background:rgba(0,0,0,.03);border:1px solid rgba(0,0,0,.06);padding:14px 16px;margin-bottom:10px;transition:transform .25s '+EASE+',box-shadow .25s '+EASE+',background .25s '+EASE+'}' +
      '.dark .ta-item{background:rgba(255,255,255,.03);border-color:rgba(255,255,255,.07)}' +
      '.ta-item:hover{transform:translateY(-1px);box-shadow:0 6px 18px rgba(0,0,0,.06);background:rgba(59,130,246,.04)}' +
      '.dark .ta-item:hover{box-shadow:0 6px 18px rgba(0,0,0,.4);background:rgba(59,130,246,.06)}' +
      '.ta-item h3{margin:0 0 2px;font-size:14.5px;font-weight:600;color:#111827;line-height:1.5}.dark .ta-item h3{color:#f3f4f6}' +
      '.ta-item .sub{font-size:12px;color:#6b7280;line-height:1.6}.dark .ta-item .sub{color:#9ca3af}' +
      '.ta-tag{display:inline-block;font-size:10.5px;letter-spacing:.3px;color:#2563eb;background:rgba(59,130,246,.1);padding:2px 9px;border-radius:999px;margin:0 5px 4px 0;font-weight:500}.dark .ta-tag{color:#93c5fd;background:rgba(59,130,246,.16)}' +
      '.ta-link{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:500;color:#3b82f6;text-decoration:none;margin-top:10px}' +
      '.ta-link:hover{text-decoration:underline}.dark .ta-link{color:#60a5fa}' +
      '.ta-cols{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:12px}' +
      '@media(max-width:640px){.ta-cols{grid-template-columns:1fr}}' +
      '.ta-map{height:180px;border-radius:11px;overflow:hidden;background:#111;border:1px solid rgba(0,0,0,.07)}' +
      '.dark .ta-map{border-color:rgba(255,255,255,.06)}' +
      '.ta-map .leaflet-container{font:inherit;color:#9ca3af}' +
      '.ta-map .leaflet-control-attribution{background:rgba(0,0,0,.5);color:#9ca3af;font-size:9px;padding:0 4px}' +
      '.ta-map .leaflet-control-attribution a{color:#60a5fa}' +
      '.ta-map .leaflet-control-zoom{background:rgba(0,0,0,.55);border-radius:8px;border:none;box-shadow:none}' +
      '.ta-map .leaflet-control-zoom a{background:transparent;color:#cbd5e1;border:none;width:26px;height:26px;line-height:24px;font-size:15px}' +
      '.ta-map .leaflet-control-zoom a:hover{background:rgba(59,130,246,.28);color:#fff}' +
      '.ta-map .leaflet-control-zoom a.leaflet-disabled{color:#6b7280}' +
      '.ta-lab{font-size:10.5px;color:#9ca3af;letter-spacing:.6px;text-transform:uppercase;font-weight:600;margin:0 0 8px;display:flex;align-items:center;gap:6px}' +
      '.ta-lab::before{content:"";width:8px;height:8px;border-radius:2px;background:linear-gradient(135deg,#3b82f6,#22d3ee);flex-shrink:0}' +
      '.ta-stats{display:flex;flex-wrap:wrap;gap:7px;margin:2px 0 12px}' +
      '.ta-stat{display:inline-flex;align-items:baseline;gap:4px;font-size:11px;color:#6b7280;background:rgba(0,0,0,.045);border:1px solid rgba(0,0,0,.06);border-radius:8px;padding:4px 9px}' +
      '.dark .ta-stat{background:rgba(255,255,255,.045);border-color:rgba(255,255,255,.08);color:#cbd5e1}' +
      '.ta-stat b{font-size:13px;font-weight:700;color:#111827}.dark .ta-stat b{color:#f3f4f6}' +
      '.ta-land{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}' +
      '.ta-land-item{font-size:11px;color:#6b7280;background:rgba(0,0,0,.045);border:1px solid rgba(0,0,0,.06);border-radius:999px;padding:3px 10px}' +
      '.dark .ta-land-item{background:rgba(255,255,255,.045);border-color:rgba(255,255,255,.08);color:#cbd5e1}' +
      '.ta-fc{font-size:11.5px;padding:6px 0;border-bottom:1px dashed rgba(0,0,0,.06);display:flex;justify-content:space-between;gap:8px;color:#6b7280}' +
      '.ta-fc span:first-child{color:#374151;font-weight:500}' +
      '.dark .ta-fc{border-bottom-color:rgba(255,255,255,.07);color:#9ca3af}.dark .ta-fc span:first-child{color:#d1d5db}' +
      '.ta-fc:last-child{border-bottom:0}' +
      '.ta-search{display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap}' +
      '.ta-search input,.ta-search select{background:var(--card,#1a1a1a);border:1px solid rgba(0,0,0,.12);color:inherit;padding:8px 11px;border-radius:10px;font-size:13px;outline:none}' +
      '.dark .ta-search input,.dark .ta-search select{background:#1a1a1a;border-color:rgba(255,255,255,.14)}' +
      '.ta-search input{flex:1;min-width:150px}' +
      '.ta-btn{background:#3b82f6;border:0;color:#fff;padding:8px 15px;border-radius:10px;cursor:pointer;font-size:13px}' +
      '.ta-empty{font-size:13px;color:#9ca3af;padding:6px 0}' +
      '.ta-src{font-size:11px;line-height:1.5;color:#9ca3af;margin-top:14px;padding-top:12px;border-top:1px solid rgba(0,0,0,.07);letter-spacing:.2px}.dark .ta-src{color:#6b7280;border-top-color:rgba(255,255,255,.08)}';
    document.head.appendChild(css);

    function ensureLeaflet(cb){
      if (window.L && window.L.map){ cb(); return; }
      if (!document.getElementById('leaflet-css')){
        var lk = document.createElement('link'); lk.id='leaflet-css'; lk.rel='stylesheet';
        lk.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(lk);
      }
      var s = document.createElement('script');
      s.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      s.onload = cb;
      s.onerror = function(){ body.innerHTML = '<div class="ta-empty">地图库加载失败</div>'; };
      document.head.appendChild(s);
    }

    var box = document.createElement('div');
    box.id = 'ta';
    box.innerHTML =
      '<div class="ta-card">' +
        '<button class="ta-toggle" type="button">' +
          '<span class="ta-ico"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.2A7.8 7.8 0 0 0 4.2 12"/><path d="M4.2 12A7.8 7.8 0 0 0 12 19.8"/><path d="M12 19.8A7.8 7.8 0 0 0 19.8 12"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/></svg></span>' +
          '<span class="ta-title">这篇文章提到了台风</span>' +
          '<svg class="ta-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>' +
        '</button>' +
        '<div class="ta-more">' +
          '<p class="ta-sub">需要查看当前的台风路径或相关资讯吗？</p>' +
          '<div class="ta-opts">' +
            '<button class="ta-chip active" data-type="active">实时路径</button>' +
            '<button class="ta-chip" data-type="news">台风快讯</button>' +
            '<button class="ta-chip" data-type="history">历史台风</button>' +
            '<button class="ta-chip" data-type="today">历史上的今天</button>' +
            '<button class="ta-chip" data-type="wiki">台风百科</button>' +
          '</div>' +
          '<div class="ta-body show" id="ta-body"></div>' +
        '</div>' +
        '<p class="ta-src">数据来源：台风说 taifengshuo.com（浙江省水利厅 / 中央气象台）· 仅供参考，以官方发布为准</p>' +
      '</div>';
    cr.parentNode.insertBefore(box, cr);

    var cardEl = box.querySelector('.ta-card');
    var body = box.querySelector('#ta-body');
    var chipEls = box.querySelectorAll('.ta-chip');
    var cur = null;

    function items(htmlList){
      body.innerHTML = htmlList.map(function(h,i){ return h.replace(/(<div class="ta-item")/, '$1 style="animation-delay:'+(i*55)+'ms"'); }).join('');
    }
    function goto(html){ body.innerHTML = html; }

function initMaps(){
  var maps = body.querySelectorAll('.ta-map');
  (function ensure(){
    if (!TDT){
      fetch('/api/tdt').then(function(r){ return r.json(); }).then(function(d){ TDT = (d && d.tdt) || ''; ensure(); }).catch(function(){ ensure(); });
      return;
    }
    for (var i=0;i<maps.length;i++){
      (function(el){
        var code = el.getAttribute('data-code');
        var pts = window.__taPoints && window.__taPoints[code];
        if (!pts || !pts.length || !window.L) return;
        if (el._leaflet_id) return;
        var latlngs = pts.map(function(p){ return [p.lat, p.lng]; });
        var map = L.map(el, { attributionControl: true, zoomControl: false, scrollWheelZoom: false });
        L.tileLayer('https://t{s}.tianditu.gov.cn/vec_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk='+TDT, { maxZoom: 18, subdomains: '01234567', attribution: '© 天地图' }).addTo(map);
        L.tileLayer('https://t{s}.tianditu.gov.cn/cva_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cva&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk='+TDT, { maxZoom: 18, subdomains: '01234567', attribution: '' }).addTo(map);
        L.control.zoom({ position: 'bottomright' }).addTo(map);
        L.polyline(latlngs, { color: '#3b82f6', weight: 2, opacity: .9 }).addTo(map);
        var last = latlngs[latlngs.length-1];
        L.circleMarker(last, { radius: 4, color: '#fff', weight: 1, fillColor: '#3b82f6', fillOpacity: 1 }).addTo(map);
        if (latlngs.length > 1) map.fitBounds(latlngs, { padding: [14,14] });
        else map.setView(last, 7);
      })(maps[i]);
    }
  })();
}

    function histList(url){
      var boxh = document.getElementById('ta-hlist');
      if (boxh) boxh.innerHTML = '<div class="ta-load"><span class="ta-spin"></span>加载中…</div>';
      api(url, function(d){
        var list = normList(d);
        if (boxh){
          if(!list.length){ boxh.innerHTML = '<div class="ta-empty">没有结果。</div>'; return; }
          boxh.innerHTML = list.slice(0,25).map(function(t,i){
            var name = t.name||'', en = t.enname||'', code = t.code||'', strong = t.max_strong||'', spd = t.max_speed||'';
            var st = (t.start_time||'').slice(0,10), et = (t.end_time||'').slice(0,10);
            var link = code ? '<a class="ta-link" href="https://taifengshuo.com/typhoon/'+esc(code)+'" target="_blank" rel="noopener">查看路径</a>' : '';
            return '<div class="ta-item" style="animation-delay:'+(i*45)+'ms"><h3>'+esc(name)+' <span class="sub">'+esc(en)+'</span></h3>'+
              '<div><span class="ta-tag">'+esc(code)+'</span><span class="ta-tag">'+esc(strong)+'</span></div>'+
              '<p class="sub">'+esc(st)+' — '+esc(et)+' · 最大风速 '+esc(spd)+' m/s</p>'+link+'</div>';
          }).join('');
        }
      }, function(e){ if (boxh) boxh.innerHTML = '<div class="ta-empty">接口失败：'+esc(e.message)+'</div>'; });
    }

    box.addEventListener('click', function(e){
      var t = e.target.closest('.ta-toggle, .ta-chip, #ta-yb, #ta-kb');
      if (!t) return;
      if (t.classList.contains('ta-toggle')) { cardEl.classList.toggle('collapsed'); return; }
      if (t.classList.contains('ta-chip')) {
        chipEls.forEach(function(x){ x.classList.remove('active'); });
        t.classList.add('active');
        var type = t.getAttribute('data-type');
        if (cur !== type){ cur = type; load(type); }
        return;
      }
      if (t.id === 'ta-yb') { var sel = document.getElementById('ta-y'); if (sel && sel.value) histList('/api/history/'+sel.value); return; }
      if (t.id === 'ta-kb') { var kw = document.getElementById('ta-kw'); if (kw && kw.value.trim()) histList('/api/history/search/'+encodeURIComponent(kw.value.trim())); return; }
    });

    function load(type){
      body.classList.add('show');
      body.innerHTML = '<div class="ta-load"><span class="ta-spin"></span>加载中…</div>';
      if (type === 'active'){
        api('/api/typhoons', function(d){
          var list = normList(d);
          if(!list.length){ body.innerHTML = '<div class="ta-empty">当前无活跃台风。</div>'; return; }
          window.__taPoints = window.__taPoints || {};
          items(list.map(function(t){
            var name = t.name || t.code || '台风', en = t.enname || '', code = t.code || '';
            var pts = t.points || [];
            var last = pts[pts.length-1] || {};
            var strong = last.strong || '', speed = last.speed || '', pres = last.pressure || '';
            var mspeed = last.moveSpeed || '', mdir = last.moveDir || '';
            if (code) window.__taPoints[code] = pts;
            var fc = t.forecasts || {}, fcHtml = '';
            Object.keys(fc).forEach(function(k){
              var arr = fc[k] || [], p = arr[arr.length-1];
              if (p){ fcHtml += '<div class="ta-fc"><span>'+esc(k)+'</span><span>'+esc(p.lat)+'°N, '+esc(p.lng)+'°E · '+esc(p.strong||'')+'</span></div>'; }
            });
            var land = t.land || [], landHtml = '';
            if (land.length){
              landHtml = '<div class="ta-lab" style="margin-top:14px">登陆</div><div class="ta-land">'+
                land.map(function(x){ var v=fval(x,['time','name','place','location','strong','desc','text']); return v?'<span class="ta-land-item">'+esc(v)+'</span>':''; }).join('')+
              '</div>';
            }
            var link = code ? '<a class="ta-link" href="https://taifengshuo.com/typhoon/'+esc(code)+'" target="_blank" rel="noopener">查看完整路径 <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7M17 7H7M17 7v10"/></svg></a>' : '';
            return '<div class="ta-item"><h3>'+esc(name)+' <span class="sub">'+esc(en)+'</span></h3>'+
              '<div><span class="ta-tag">'+esc(code)+'</span><span class="ta-tag">'+esc(strong)+'</span></div>'+
              '<div class="ta-stats">'+
                '<span class="ta-stat"><b>'+esc(speed)+'</b> m/s 风速</span>'+
                '<span class="ta-stat"><b>'+esc(pres)+'</b> hPa 气压</span>'+
                '<span class="ta-stat"><b>'+esc(mspeed)+'</b> km/h '+esc(mdir)+'</span>'+
                '<span class="ta-stat"><b>'+pts.length+'</b> 路径点</span>'+
              '</div>'+
              '<div class="ta-cols">'+
                '<div><div class="ta-lab">路径</div><div class="ta-map" data-code="'+esc(code)+'"></div></div>'+
                '<div><div class="ta-lab">多机构预报</div>'+(fcHtml||'<div class="ta-empty">暂无预报</div>')+landHtml+'</div>'+
              '</div>'+link+'</div>';
          }));
          ensureLeaflet(initMaps);
        }, function(e){ body.innerHTML = '<div class="ta-empty">接口失败：'+esc(e.message)+'</div>'; });
      } else if (type === 'news'){
        api('/api/seo/news', function(d){
          var list = normList(d);
          if(!list.length){ body.innerHTML = '<div class="ta-empty">暂无快讯。</div>'; return; }
          items(list.slice(0,14).map(function(n){
            var title = n.title || '', time = n.created_at || '';
            var content = (n.content || '').slice(0,90);
            var code = n.typhoon_code || '';
            var link = code ? '<a class="ta-link" href="https://taifengshuo.com/typhoon/'+esc(code)+'" target="_blank" rel="noopener">台风详情 <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7M17 7H7M17 7v10"/></svg></a>' : '';
            return '<div class="ta-item"><h3>'+esc(title)+'</h3>'+(time?'<p class="sub">'+esc(time)+'</p>':'')+(content?'<p class="sub">'+esc(content)+'…</p>':'')+link+'</div>';
          }));
        }, function(e){ body.innerHTML = '<div class="ta-empty">接口失败：'+esc(e.message)+'</div>'; });
      } else if (type === 'history'){
        var y = new Date().getFullYear();
        goto('<div class="ta-search"><select id="ta-y"></select><button class="ta-btn" id="ta-yb">查该年</button><input id="ta-kw" placeholder="搜台风：名称 / 编号 (如 杜苏芮 / 2305)"><button class="ta-btn" id="ta-kb">搜索</button></div><div id="ta-hlist"><div class="ta-load"><span class="ta-spin"></span>加载中…</div></div>');
        api('/api/history/years', function(d){
          var sel = document.getElementById('ta-y');
          var ys = d.years || [];
          ys.forEach(function(yr){ sel.insertAdjacentHTML('beforeend','<option value="'+esc(yr.year)+'">'+esc(yr.year)+' ('+esc(yr.count)+')</option>'); });
          sel.value = String(y);
        }, function(){});
        histList('/api/history/'+y);
      } else if (type === 'today'){
        api('/api/history/today', function(d){
          var list = (d.typhoon ? [d.typhoon] : normList(d));
          if(!list.length){ body.innerHTML = '<div class="ta-empty">今天没有历史上的台风。</div>'; return; }
          items(list.map(function(t){
            var name = t.name||'', en = t.enname||'', code = t.code||'', strong = t.max_strong||'', spd = t.max_speed||'';
            var dt = t.start_time || '';
            var link = code ? '<a class="ta-link" href="https://taifengshuo.com/typhoon/'+esc(code)+'" target="_blank" rel="noopener">查看路径</a>' : '';
            return '<div class="ta-item"><h3>'+esc(name)+' <span class="sub">'+esc(en)+'</span></h3>'+
              '<div><span class="ta-tag">'+esc(code)+'</span><span class="ta-tag">'+esc(strong)+'</span></div>'+
              '<p class="sub">'+esc(dt)+' · 最大风速 '+esc(spd)+' m/s</p>'+link+'</div>';
          }));
        }, function(e){ body.innerHTML = '<div class="ta-empty">接口失败：'+esc(e.message)+'</div>'; });
      } else if (type === 'wiki'){
        api('/api/v1/knowledge', function(d){
          var list = normList(d);
          if(!list.length){ body.innerHTML = '<div class="ta-empty">暂无百科条目。</div>'; return; }
          items(list.map(function(t){
            var title = t.title||t.name||'', sum = t.summary||t.excerpt||t.description||t.desc||'', slug = t.slug||'';
            var url = slug ? 'https://taifengshuo.com/knowledge/'+esc(slug) : 'https://taifengshuo.com';
            return '<div class="ta-item"><h3><a href="'+url+'" target="_blank" rel="noopener" style="color:inherit;text-decoration:none">'+esc(title)+'</a></h3>'+(sum?'<p class="sub">'+esc(sum)+'</p>':'')+'</div>';
          }));
        }, function(e){ body.innerHTML = '<div class="ta-empty">接口失败：'+esc(e.message)+'</div>'; });
      }
    }

    load('active');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

(function () {
  if (window.__olkAbV8) return;
  var AD_LABELS = ['广告', '廣告', 'Sponsored', 'Promoted'];

  function ensureStyle() {
    if (document.getElementById('olkab-style4')) return;
    var st = document.createElement('style');
    st.id = 'olkab-style4';
    st.textContent = '#owaBuyMicrosoft365Btn_container,[id^="owaBuyMicrosoft365"],[data-olkhid]{display:none !important;}';
    (document.head || document.documentElement).appendChild(st);
  }

  // 1) 邮件列表里带“广告/廣告/Sponsored/Promoted”标签的行
  function hideLabelRows() {
    var els = document.querySelectorAll('div,span,a');
    for (var i = 0; i < els.length; i++) {
      var e = els[i];
      if (e.children.length !== 0) continue;
      var t = (e.textContent || '').replace(/\s+/g, '');
      if (AD_LABELS.indexOf(t) < 0) continue;
      var a = e, ogt = null, byHeight = null, childOfList = null, lvl = 0;
      for (; lvl < 15 && a; lvl++) {
        var cls = (a.className && a.className.toString()) || '';
        if (cls.indexOf('Ogt7j') >= 0) ogt = a;
        var h = a.offsetHeight || 0;
        if (!byHeight && h >= 40 && h <= 220) byHeight = a;
        var pr = a.parentElement;
        if (pr) {
          var role = pr.getAttribute && pr.getAttribute('role');
          var pcls = (pr.className && pr.className.toString()) || '';
          if (role === 'listbox' || role === 'region' || pcls.indexOf('customScrollBar') >= 0) childOfList = a;
        }
        a = a.parentElement;
      }
      var row = ogt || childOfList || byHeight || e;
      if (row) row.setAttribute('data-olkhid', '1');
    }
  }

  // 2) 顶部“购买 Microsoft 365”推广按钮
  function hideBuyButton() {
    var ids = document.querySelectorAll('[id^="owaBuyMicrosoft365"]');
    for (var i = 0; i < ids.length; i++) ids[i].setAttribute('data-olkhid', '1');
    var btns = document.querySelectorAll('button,[role=button],a');
    for (var j = 0; j < btns.length; j++) {
      var raw = (btns[j].textContent || '').replace(/\s+/g, '');
      if (/购买Microsoft365|升级到Microsoft365|GetMicrosoft365/i.test(raw)) {
        var n = btns[j], target = btns[j];
        for (var k = 0; k < 4 && n; k++) {
          var id = n.id || '';
          if (id.indexOf('BuyMicrosoft365') >= 0) { target = n; break; }
          n = n.parentElement;
        }
        target.setAttribute('data-olkhid', '1');
      }
    }
  }

  // 3) 顶栏杂项：Copilot 按钮、状态栏“新 Outlook”切换开关
  function hideChrome() {
    var aria = document.querySelectorAll('[aria-label]');
    for (var i = 0; i < aria.length; i++) {
      var al = aria[i].getAttribute('aria-label') || '';
      if (/copilot/i.test(al)) {
        var e = aria[i];
        if (e.offsetWidth > 0 && e.offsetWidth < 260 && e.offsetHeight > 0 && e.offsetHeight < 80) {
          e.setAttribute('data-olkhid', '1');
        }
      }
      if (/试用新版\s*Outlook|切换回经典\s*Outlook|Try the new Outlook/i.test(al)) {
        aria[i].setAttribute('data-olkhid', '1');
      }
    }
    // Copilot 启动按钮的白色大圆形外壳（按钮本身 display:none 后，外壳仍可见）
    var dab = document.querySelectorAll('[data-app-section="CopilotDabRibbon"]');
    for (var k = 0; k < dab.length; k++) dab[k].setAttribute('data-olkhid', '1');
    var all = document.querySelectorAll('div,span,label');
    for (var j = 0; j < all.length; j++) {
      var t = (all[j].textContent || '').replace(/\s+/g, '');
      var w = all[j].offsetWidth || 0, h = all[j].offsetHeight || 0;
      if ((t === '新Outlook' || t === '新版Outlook' || t === 'NewOutlook') && w > 0 && w < 320 && h > 0 && h < 44) {
        all[j].setAttribute('data-olkhid', '1');
      }
    }
  }

  // 4) 列表最顶部的“广告位加载占位/骨架”——空的、约一行高的块，立即隐藏，避免长时间 shimmer
  function hideAdSlot() {
    var lbs = document.querySelectorAll('[role=listbox]');
    for (var i = 0; i < lbs.length; i++) {
      var lb = lbs[i];
      if (!lb.querySelector('[role=option]') && !lb.querySelector('[data-index]')) continue;
      var lbR = lb.getBoundingClientRect();
      var divs = lb.querySelectorAll('div');
      for (var j = 0; j < divs.length; j++) {
        var e = divs[j];
        var r = e.getBoundingClientRect();
        if (r.height < 46 || r.height > 140) continue;
        if (r.width < 150) continue;
        if (r.y < lbR.y - 4 || r.y > lbR.y + 100) continue;
        if ((e.textContent || '').trim() !== '') continue;
        if (e.querySelector('[role=option]')) continue;
        e.setAttribute('data-olkhid', '1');
      }
    }
  }

  function run() { ensureStyle(); hideLabelRows(); hideBuyButton(); hideChrome(); hideAdSlot(); }

  function init() {
    if (!document.documentElement) return false;
    if (window.__olkAbV8) return true;
    window.__olkAbV8 = 1;
    run();
    try { new MutationObserver(run).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); } catch (_) {}
    setInterval(run, 400);
    return true;
  }

  if (!init()) {
    var n = 0;
    var iv = setInterval(function () { if (init() || ++n > 400) clearInterval(iv); }, 25);
  }
})();

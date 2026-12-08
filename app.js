(function () {
  'use strict';
  var T = window.TP, CFG = window.TP_CONFIG || {}, KEY = 'tankplan.v2';
  var FOODS = T.parseFoods(window.FOODS_RAW);
  var esc = T.esc, de = T.de, r0 = T.r0;

  function blank() {
    return { profile: { w: 72, h: 178, a: 34, sex: 'm', goal: 'keep', mt: {}, lvls: {}, lib: [], sets: [] }, profileU: 0, plan: [], acts: [], meals: [], weights: [], custom: [], del: [],
      cfg: { iid: '0', ikey: '', token: '', ilast: 0, istat: '' }, auth: null, last: 0 };
  }
  function fixProfile(p) {
    if (!p.mt) p.mt = {}; if (!p.lvls) p.lvls = {}; if (!Array.isArray(p.lib)) p.lib = []; if (!Array.isArray(p.sets)) p.sets = [];
    var rm = p.restMacros;
    if (rm && !p.macroPct) {
      var k = 4 * +rm.c + 4 * +rm.p + 9 * +rm.f;
      if (k > 0) p.macroPct = { p: Math.round(400 * +rm.p / k), f: Math.round(900 * +rm.f / k) };
    }
    delete p.restMacros; delete p.restMacroPal;
    return p;
  }
  function loadState() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.profile) { var b = blank(); s.cfg = Object.assign(b.cfg, s.cfg || {}); s = Object.assign(b, s); fixProfile(s.profile); return s; }
    } catch (e) {}
    return blank();
  }
  var HAD_DATA = (function () { try { return localStorage.getItem(KEY) !== null; } catch (e) { return true; } })();
  var TOURKEY = 'tankplan.tour';
  var TOUR_AUTO = (function () { try { return !HAD_DATA && localStorage.getItem(TOURKEY) === null; } catch (e) { return false; } })();
  var S = loadState();
  /* v38: Gemüse und Obst bei vorhandenen Lebensmitteln ohne Gruppe einmalig nachträglich erkennen (z. B. TK-Spinat aus Open Food Facts) */
  (function () {
    if (S.cfg.grpV38) return;
    var chg = 0, byName = {};
    S.custom.forEach(function (f) { if (!f.gr) { var g = T.guessGroup(f.n); if (g) { f.gr = g; f.u = Date.now(); chg++; } } byName[f.n] = f; });
    S.meals.forEach(function (m) { var f = byName[m.name]; if (f && f.gr && !m.grp) { m.grp = f.gr; m.u = Date.now(); chg++; } });
    S.cfg.grpV38 = 1; if (chg) S.cfg.grpN = chg;
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  })();
  var view = 'heute', cur = T.today(), sel = null, selG = 100, ctx = null, dishOpen = false;
  var q = '', planText = '', planDesc = '', planTitle = '', planUpd = false, xFrom = T.addDays(T.today(), -6), xTo = T.today(), planDay = T.addDays(T.today(), 1), planTime = '', range = 30;
  var lastToday = T.today(), banner = '', busy = false, syncTimer = null, eanMsg = '', isyncBusy = false;
  var barcode = { active: false, busy: false, msg: '' }, barcodeScanner = null, barcodeStartPromise = null, barcodeScriptPromise = null;
  var UIKEY = 'tankplan.ui';
  var mealShow = (function () { try { var u = JSON.parse(localStorage.getItem(UIKEY)); if (u && (u.soll || u.ist)) return { soll: !!u.soll, ist: !!u.ist }; } catch (e) {} return { soll: true, ist: true }; })();
  var doneEdit = null, planDone = false, editOpen = {};
  var openKey = '', pending = [], nmForm = null, editRow = {};
  var rlText = '', rlRes = null, rlPrompt = '';
  /* Gemüse und Obst: roh oder gegart (meal.cook = 'g'); die Wahl pro Lebensmittel wird auf diesem Gerät gemerkt */
  var selCook = false, COOKKEY = 'tankplan.cook';
  var cookPref = (function () { try { return JSON.parse(localStorage.getItem(COOKKEY)) || {}; } catch (e) { return {}; } })();
  function isVO(grp) { return grp === 'G' || grp === 'O'; }
  function cookHtml(m) { return m && m.cook === 'g' ? ' <em class="cook">gegart</em>' : ''; }
  /* Designs: nur Farben, Formen und Schrift (CSS-Variablen in style.css, html[data-design]) */
  var DESIGNS = [
    ['standard', 'Tankplan', 'Frisches Grün, klar', ['#F3F8F5', '#176B55', '#FFFFFF'], '#176B55'],
    ['wald', 'Waldgrün', 'Creme und Tannengrün, runde Karten', ['#F1E4D0', '#2F5D45', '#FBF4E8'], '#F1E4D0'],
    ['nebel', 'Nebel', 'Blaugrau, weich, Serifen', ['#B9C8CE', '#5A7790', '#DCE4E7'], '#B9C8CE'],
    ['kaffee', 'Espresso', 'Dunkel mit Kupfer, Serifen', ['#2B2126', '#C58B5C', '#3A2D33'], '#2B2126']
  ];
  var design = (function () { try { var v = localStorage.getItem('tankplan.design'); if (DESIGNS.some(function (x) { return x[0] === v; })) return v; } catch (e) {} return 'standard'; })();
  function applyDesign() {
    document.documentElement.setAttribute('data-design', design);
    var m = document.querySelector('meta[name="theme-color"]'), cur0 = DESIGNS.filter(function (x) { return x[0] === design; })[0];
    if (m && cur0) m.setAttribute('content', cur0[4]);
  }
  applyDesign();
  function rulesHtml() {
    var cur = T.normRules(S.profile.rules).rules, h = '<section class="card"><div class="eyebrow" style="margin-bottom:6px">Individuelle Regeln</div>';
    h += '<p class="note" style="margin:0 0 10px">Verteilung der Makros je Mahlzeit, Größe der Mahlzeiten, Abstand zum Training und ein Shake nach dem Training. Beschreibe deinen Wunsch einer KI in normalen Worten, sie macht daraus einen Regelblock für Tankplan.</p>';
    h += '<div class="rl-step"><b>1.</b> <button type="button" class="btn ghost sm" data-a="rlcopy">Anleitung für die KI kopieren</button></div>';
    if (rlPrompt) h += '<label class="f" for="rl-prompt">Kopieren nicht möglich. Text markieren und kopieren:<textarea id="rl-prompt" rows="6" readonly>' + esc(rlPrompt) + '</textarea></label>';
    h += '<p class="note" style="margin:6px 0 10px">Füge sie in eine KI ein (ChatGPT, Claude …) und schreibe dazu, was du mit deinem Trainer abgesprochen hast.</p>';
    h += '<label class="f" for="rl-in"><span><b>2.</b> Regelblock der KI hier einfügen</span><textarea id="rl-in" rows="5" placeholder="{ &quot;v&quot;: 1, … }">' + esc(rlText) + '</textarea></label>';
    h += '<div style="display:flex;gap:8px;margin-top:8px"><button type="button" class="btn sm" data-a="rlcheck">Prüfen</button>' + (rlText ? '<button type="button" class="btn ghost sm" data-a="rlclear">Leeren</button>' : '') + '</div>';
    if (rlRes) {
      h += '<div class="rl-prev" role="status">';
      if (rlRes.rules) {
        h += '<div class="eyebrow">Vorschau, noch nicht gespeichert</div><ul>' + T.ruleLines(rlRes.rules).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
      }
      if (rlRes.msgs.length) h += '<div class="eyebrow">Hinweise</div><ul>' + rlRes.msgs.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
      if (rlRes.rules) h += '<div style="display:flex;gap:8px"><button type="button" class="btn sm" data-a="rlapply">Übernehmen und speichern</button><button type="button" class="btn ghost sm" data-a="rlcancel">Verwerfen</button></div>';
      h += '</div>';
    }
    h += '<div class="eyebrow" style="margin:14px 0 4px">Aktive Regeln</div>';
    if (cur) h += '<ul class="rl-act">' + T.ruleLines(cur).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul><button type="button" class="btn danger sm" data-a="rlreset">Alle Regeln zurücksetzen</button>';
    else h += '<p class="note" style="margin:0">Keine. Es gelten die Tankplan-Standards.</p>';
    return h + '<p class="note">Die Tagessummen bleiben gleich, nur die Verteilung ändert sich. Das ist keine medizinische Beratung.</p></section>';
  }
  function designHtml() {
    return '<section class="card"><div class="eyebrow" style="margin-bottom:8px">Design</div><div class="dsg" role="group" aria-label="Design der App">' +
      DESIGNS.map(function (x) {
        return '<button type="button" class="dsg-o" data-a="design" data-v="' + x[0] + '" aria-pressed="' + (design === x[0]) + '"><span class="dsg-sw" aria-hidden="true"><i style="background:' + x[3][0] + '"></i><i style="background:' + x[3][1] + '"></i><i style="background:' + x[3][2] + '"></i></span><b>' + esc(x[1]) + '</b><small>' + esc(x[2]) + '</small></button>';
      }).join('') + '</div><p class="note">Gilt nur auf diesem Gerät.</p></section>';
  }
  var UI2 = 'tankplan.ui2';
  var trend = (function () { try { var u = JSON.parse(localStorage.getItem(UI2)); if (u && Array.isArray(u.keys) && u.keys.length) return { keys: u.keys.filter(function (k) { return T.METRICS.some(function (m) { return m.k === k; }); }), mode: u.mode === 'abs' ? 'abs' : 'pct' }; } catch (e) {} return { keys: ['c', 'p', 'f'], mode: 'pct' }; })();
  if (!trend.keys.length) trend.keys = ['c', 'p', 'f'];
  function saveTrend() { try { localStorage.setItem(UI2, JSON.stringify(trend)); } catch (e) {} }
  var chartSel = null, wDay = T.today(), wInput = null;
  var KIND_ORDER = ['frueh', 'mittag', 'abend', 'snack', 'pre', 'during', 'post', 'shake'];

  function uid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'x' + Math.random().toString(36).slice(2) + Date.now().toString(36); }
  function persist() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
  function save() { persist(); schedSync(); }
  function model() { return { profile: S.profile, plan: S.plan, acts: S.acts, meals: S.meals, weights: S.weights, today: T.today(), hr: hrLoad() }; }
  function nowHM() { return new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }
  function flash(msg) {
    banner = msg; render(); clearTimeout(flash.t);
    flash.t = setTimeout(function () { banner = ''; var el = document.querySelector('.alert.flash'); if (el) el.remove(); }, 6000);
  }

  /* ---------- Supabase (REST, ohne Bibliothek) ---------- */
  var SB = {
    ready: function () { return !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY); },
    url: function () { return CFG.SUPABASE_URL.replace(/\/$/, ''); },
    auth: function (path, body) {
      return fetch(SB.url() + '/auth/v1/' + path, { method: 'POST', headers: { apikey: CFG.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error_description || j.msg || j.message || 'Anmeldung fehlgeschlagen'); return j; }); });
    },
    setSession: function (j) {
      if (!j.access_token) return false;
      S.auth = { access: j.access_token, refresh: j.refresh_token, exp: Math.floor(Date.now() / 1000) + (j.expires_in || 3600), uid: j.user && j.user.id, mail: j.user && j.user.email };
      persist(); return true;
    },
    token: function () {
      if (!S.auth) return Promise.reject(new Error('Nicht angemeldet'));
      if (Date.now() / 1000 < S.auth.exp - 60) return Promise.resolve(S.auth.access);
      return SB.auth('token?grant_type=refresh_token', { refresh_token: S.auth.refresh }).then(function (j) { SB.setSession(j); return S.auth.access; });
    },
    rest: function (path, opts) {
      return SB.token().then(function (tk) {
        opts = opts || {};
        return fetch(SB.url() + '/rest/v1/' + path, { method: opts.method || 'GET', body: opts.body, headers: Object.assign({ apikey: CFG.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' }, opts.headers || {}) })
          .then(function (r) { if (!r.ok) return r.text().then(function (t) { throw new Error(t.slice(0, 200)); }); return r; });
      });
    }
  };
  var COLS = {
    meals: ['id', 'day', 't', 'name', 'g', 'kcal', 'c', 'p', 'f', 'fi', 'grp', 'col', 'vit', 'slot', 'cook'],
    plan: ['id', 'day', 'title', 'type', 'min', 'lv', 'tm', 'tss', 'kj', 'descr'],
    acts: ['id', 'ext', 'day', 'type', 'name', 'min', 'kcal', 'load', 'lv', 'net', 'tm']
  };
  function pick(o, cols) { var x = {}; cols.forEach(function (c) { x[c] = o[c] === undefined ? null : o[c]; }); return x; }

  function syncNow() {
    if (!SB.ready() || !S.auth || busy || !navigator.onLine) return Promise.resolve(false);
    busy = true;
    var start = Date.now(), since = S.last, chain = Promise.resolve();
    function post(tbl, rows, conflict) {
      if (!rows.length) return;
      chain = chain.then(function () {
        var send = function (r) { return SB.rest(tbl + '?on_conflict=' + conflict, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(r) }); };
        return send(rows).catch(function (e) {
          if (tbl === 'plan' && /tss|kj|descr|column/i.test(e.message)) return send(rows.map(function (r) { var o = Object.assign({}, r); delete o.tss; delete o.kj; delete o.descr; return o; }));
          if (tbl === 'meals' && /cook|column/i.test(e.message)) return send(rows.map(function (r) { var o = Object.assign({}, r); delete o.cook; return o; }));
          throw e;
        });
      });
    }
    Object.keys(COLS).forEach(function (tbl) {
      post(tbl, S[tbl].filter(function (r) { return (r.u || 0) > since; }).map(function (r) { return pick(r, COLS[tbl]); }), 'user_id,id');
    });
    var keepDel = [];
    var wrows = S.weights.filter(function (r) { return (r.u || 0) > (S.wFail ? 0 : since); }).map(function (r) { return pick(r, ['id', 'day', 'kg']); });
    if (wrows.length) chain = chain.then(function () {
      return SB.rest('weights?on_conflict=user_id,id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(wrows) })
        .then(function () { S.wFail = false; }).catch(function () { S.wFail = true; });
    });
    post('custom', S.custom.filter(function (r) { return (r.u || 0) > since; }).map(function (r) { return { id: r.id, data: r }; }), 'user_id,id');
    if ((S.profileU || 0) > since) post('profile', [{ data: S.profile }], 'user_id');
    if (S.cfg.token && (S.cfg.tokenU || 0) > since) post('shares', [{ token: S.cfg.token }], 'user_id');
    var dels = S.del.slice();
    ['meals', 'plan', 'acts', 'custom'].forEach(function (tbl) {
      var ids = dels.filter(function (d) { return d.t === tbl; }).map(function (d) { return d.id; });
      if (ids.length) chain = chain.then(function () { return SB.rest(tbl + '?id=in.(' + ids.join(',') + ')', { method: 'DELETE' }); });
    });
    var wd = dels.filter(function (d) { return d.t === 'weights'; }).map(function (d) { return d.id; });
    if (wd.length) chain = chain.then(function () { return SB.rest('weights?id=in.(' + wd.join(',') + ')', { method: 'DELETE' }); }).catch(function () { dels.forEach(function (d) { if (d.t === 'weights') keepDel.push(d); }); });
    chain = chain.then(function () { return pushShared(); });
    return chain.then(function () {
      S.last = start; S.del = S.del.filter(function (d) { return dels.indexOf(d) < 0 || keepDel.indexOf(d) >= 0; }); persist(); busy = false; return true;
    }).catch(function (e) { busy = false; throw e; });
  }
  function schedSync() {
    if (!SB.ready() || !S.auth) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { syncNow().catch(function () {}); }, 2500);
  }
  /* v49: Seitenweiser Abruf. Supabase liefert pro Anfrage höchstens 1000 Zeilen (limit=5000 hilft nicht) und ohne Sortierung
     kamen früher beliebige Zeilen zurück, die neuesten Tage konnten fehlen. Jetzt feste Sortierung und Seiten, bis nichts mehr kommt. */
  function pullPaged(path) {
    var out = [], off = 0, pages = 0;
    function next() {
      return SB.rest(path + (path.indexOf('?') < 0 ? '?' : '&') + 'limit=1000&offset=' + off).then(function (r) { return r.json(); }).then(function (rows) {
        if (!Array.isArray(rows)) throw new Error('Unerwartete Antwort vom Server');
        if (!rows.length || ++pages > 100) return out;
        out = out.concat(rows); off += rows.length; return next();
      });
    }
    return next();
  }
  function pullAll() {
    var added = 0, gone = {}; S.del.forEach(function (d) { gone[d.t + ':' + d.id] = 1; });
    var tasks = Object.keys(COLS).map(function (tbl) {
      return pullPaged(tbl + '?select=*&order=day.desc,id.asc').then(function (rows) {
        var have = {}; S[tbl].forEach(function (x) { have[x.id] = 1; });
        rows.forEach(function (x) { if (!have[x.id] && !gone[tbl + ':' + x.id]) { delete x.user_id; x.u = Date.now(); S[tbl].push(x); have[x.id] = 1; added++; } });
      });
    });
    tasks.push(pullPaged('weights?select=*&order=day.desc,id.asc').then(function (rows) {
      var have = {}; S.weights.forEach(function (x) { have[x.id] = 1; });
      rows.forEach(function (x) { if (!have[x.id] && !gone['weights:' + x.id]) { delete x.user_id; x.kg = +x.kg; x.u = Date.now(); S.weights.push(x); have[x.id] = 1; added++; } });
    }).catch(function () {}));
    tasks.push(pullPaged('custom?select=*&order=id.asc').then(function (rows) {
      var have = {}; S.custom.forEach(function (x) { have[x.id] = 1; });
      rows.forEach(function (x) { if (!have[x.id] && x.data && !gone['custom:' + x.id]) { x.data.id = x.id; S.custom.push(x.data); have[x.id] = 1; added++; } });
    }));
    tasks.push(SB.rest('profile?select=data').then(function (r) { return r.json(); }).then(function (rows) { if (rows[0] && rows[0].data && !S.profileU) { S.profile = fixProfile(rows[0].data); } }));
    return Promise.all(tasks).then(function () { persist(); return added; });
  }

  /* ---------- Gemeinsame Lebensmittel (v38): Tabelle shared_foods in Supabase (update-5.sql) ----------
     Alles, was jemand selbst anlegt oder aus Open Food Facts übernimmt, kommt für alle in die direkte Suche.
     Lesen darf jeder (auch ohne Konto), eintragen nur angemeldete Nutzer, vorhandene Einträge werden nie überschrieben. */
  var SHKEY = 'tankplan.shared';
  var SH = (function () { try { var j = JSON.parse(localStorage.getItem(SHKEY)); if (j && Array.isArray(j.list)) return j; } catch (e) {} return { list: [], last: '', t: 0, err: '' }; })();
  var shBusy = null;
  function saveSH() { try { localStorage.setItem(SHKEY, JSON.stringify(SH)); } catch (e) {} }
  function shKey(f) {
    if (f.ean) return 'e' + String(f.ean).replace(/\D/g, '');
    return 'n' + T.norm(f.n).replace(/[^a-z0-9]+/g, '-').slice(0, 60) + '|' + r0(f.k) + '|' + r0(f.c) + '|' + r0(f.p) + '|' + r0(f.f);
  }
  function shData(f) {
    var o = { n: String(f.n).slice(0, 80), k: +f.k || 0, c: +f.c || 0, p: +f.p || 0, f: +f.f || 0, fi: +f.fi || 0, gr: f.gr || '', co: f.co || '', v: f.v || '', pn: f.pn || 'Portion', pg: +f.pg || 100 };
    if (f.fiMiss) o.fiMiss = true;
    if (f.ean) o.ean = String(f.ean);
    return o;
  }
  /* Eintrag vom Server prüfen und in ein Lebensmittel umwandeln (nie fremden Text ungeprüft übernehmen) */
  function shClean(key, d) {
    if (!d || typeof d !== 'object' || typeof d.n !== 'string') return null;
    var n = d.n.trim().slice(0, 80); if (!n) return null;
    function num(v, hi) { v = +v; return isFinite(v) && v >= 0 && v <= hi ? v : null; }
    var k = num(d.k, 950), c = num(d.c, 100), p = num(d.p, 100), f = num(d.f, 100), fi = num(d.fi || 0, 100), pg = num(d.pg || 100, 3000);
    if (k === null || c === null || p === null || f === null || fi === null || pg === null || pg < 1) return null;
    var gr = d.gr === 'G' || d.gr === 'O' ? d.gr : '';
    if (!gr) gr = T.guessGroup(n);
    var o = { id: 'sh_' + key, sk: key, sh: 1, n: n, k: k, c: c, p: p, f: f, fi: fi, gr: gr, co: /^[roygbw]$/.test(d.co || '') ? d.co : '', v: String(d.v || '').replace(/[^A-Z]/g, '').slice(0, 6), pn: String(d.pn || 'Portion').slice(0, 20), pg: pg };
    if (d.fiMiss) o.fiMiss = true;
    if (d.ean && /^\d{6,14}$/.test(String(d.ean))) o.ean = String(d.ean);
    o.nk = T.norm(n);
    return o;
  }
  function shGet(path) {
    var tk = S.auth ? SB.token().catch(function () { return CFG.SUPABASE_ANON_KEY; }) : Promise.resolve(CFG.SUPABASE_ANON_KEY);
    return tk.then(function (t) {
      return fetch(SB.url() + '/rest/v1/' + path, { headers: { apikey: CFG.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + t } })
        .then(function (r) { if (!r.ok) return r.text().then(function (x) { throw new Error(r.status === 404 ? 'Die Tabelle shared_foods fehlt in Supabase (update-5.sql ausführen).' : x.slice(0, 160)); }); return r.json(); });
    });
  }
  /* Neue gemeinsame Lebensmittel laden (höchstens alle 10 Minuten, force = jetzt). Rückgabe: Anzahl neuer Einträge. */
  function pullShared(force) {
    if (!SB.ready() || !navigator.onLine) return Promise.resolve(0);
    if (shBusy) return shBusy;
    if (!force && Date.now() - (SH.t || 0) < 600000) return Promise.resolve(0);
    var added = 0, have = {};
    SH.list.forEach(function (x) { have[x.sk] = 1; });
    function page() {
      var f = SH.last ? '&created_at=gt.' + encodeURIComponent(SH.last) : '';
      return shGet('shared_foods?select=key,data,created_at&order=created_at.asc&limit=1000' + f).then(function (rows) {
        if (!Array.isArray(rows)) throw new Error('Unerwartete Antwort vom Server.');
        rows.forEach(function (r) {
          if (!r || !r.key || have[r.key]) return;
          var o = shClean(String(r.key).slice(0, 120), r.data); if (!o) return;
          have[r.key] = 1; SH.list.push(o); added++;
        });
        if (rows.length) SH.last = rows[rows.length - 1].created_at;
        if (rows.length >= 1000) return page();
      });
    }
    shBusy = page().then(function () {
      if (SH.list.length > 8000) SH.list = SH.list.slice(-8000);
      SH.t = Date.now(); SH.err = ''; saveSH(); shBusy = null; return added;
    }).catch(function (e) { SH.err = e.message || 'Nicht erreichbar'; SH.t = Date.now() - 540000; saveSH(); shBusy = null; return 0; });
    return shBusy;
  }
  /* Eigene Lebensmittel (selbst angelegt oder aus Open Food Facts) zur gemeinsamen Liste beitragen */
  function pushShared() {
    if (!S.auth || S.cfg.shareFoods === false) return Promise.resolve();
    if (S.cfg.shErrT && Date.now() - S.cfg.shErrT < 3600000) return Promise.resolve();
    var t0 = Date.now(), since = S.cfg.shLast === undefined ? -1 : S.cfg.shLast, rows = [];
    S.custom.forEach(function (f) { if ((f.u || 0) > since && f.n && !f.dish && !f.sh) rows.push({ key: shKey(f), data: shData(f) }); });
    if (!rows.length) { S.cfg.shLast = t0; return Promise.resolve(); }
    var chain = Promise.resolve();
    for (var i = 0; i < rows.length; i += 200) (function (part) {
      chain = chain.then(function () { return SB.rest('shared_foods?on_conflict=key', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(part) }); });
    })(rows.slice(i, i + 200));
    return chain.then(function () { S.cfg.shLast = t0; S.cfg.shErr = ''; S.cfg.shErrT = 0; S.cfg.shN = (S.cfg.shN || 0) + rows.length; })
      .catch(function (e) { S.cfg.shErr = /relation|404|PGRST205|shared_foods/i.test(e.message) ? 'Die Tabelle shared_foods fehlt in Supabase (update-5.sql ausführen).' : String(e.message || 'Fehler').slice(0, 120); S.cfg.shErrT = Date.now(); });
  }

  /* ---------- intervals.icu ---------- */
  function syncIntervals(days) {
    var id = (S.cfg.iid || '0').trim() || '0', key = (S.cfg.ikey || '').trim();
    if (!key) return Promise.reject(new Error('Bitte zuerst den API-Schlüssel im Profil eintragen.'));
    var oldest = T.addDays(T.today(), -(days || 30)), newest = T.addDays(T.today(), 1);
    var url = 'https://intervals.icu/api/v1/athlete/' + encodeURIComponent(id) + '/activities?oldest=' + oldest + '&newest=' + newest;
    return fetch(url, { headers: { Authorization: 'Basic ' + btoa('API_KEY:' + key) } })
      .then(function (r) { if (!r.ok) throw new Error('intervals.icu antwortet mit ' + r.status + (r.status === 401 || r.status === 403 ? ' (Schlüssel oder Athleten-ID falsch)' : '')); return r.json(); })
      .catch(function (e) {
        if (/antwortet mit 40[13]/.test(e.message)) throw e;
        if (!SB.ready()) throw new Error('Abruf nicht möglich (' + e.message + '). Ohne Supabase-Weiterleitung kann der Browser intervals.icu eventuell nicht direkt erreichen.');
        return fetch(SB.url() + '/functions/v1/intervals', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CFG.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + CFG.SUPABASE_ANON_KEY }, body: JSON.stringify({ athlete: id, key: key, oldest: oldest, newest: newest }) })
          .then(function (r) { if (!r.ok) throw new Error('Der direkte Abruf vom Handy wurde vom Browser blockiert (' + e.message + '). Die Ersatz-Weiterleitung über Supabase antwortet mit ' + r.status + (r.status === 404 ? ': Die Funktion „intervals“ ist in Supabase nicht eingerichtet.' : '.')); return r.json(); });
      })
      .then(function (data) {
        if (!Array.isArray(data)) throw new Error('Unerwartete Antwort von intervals.icu');
        var n = 0, byId = {}, strava = 0, shortOnes = 0, other = 0; S.acts.forEach(function (a) { byId[a.id] = a; });
        data.forEach(function (a) {
          if (a && !a.start_date_local && /strava/i.test(JSON.stringify(a))) { strava++; return; }
          if (!a || !a.start_date_local || !a.moving_time) { other++; return; }
          if (a.moving_time < 600) { shortOnes++; return; }
          var min = r0(a.moving_time / 60), type = T.mapType(a.type);
          var kcal = null, net = false;
          if (type === 'Rad' && a.icu_joules > 0) { kcal = a.icu_joules / 1000; net = true; }
          else if (a.calories) kcal = a.calories;
          else if (a.icu_joules) { kcal = a.icu_joules / 1000; net = true; }
          var tm = String(a.start_date_local).length >= 16 ? String(a.start_date_local).slice(11, 16) : null;
          var o = { id: 'ic_' + a.id, ext: String(a.id), day: String(a.start_date_local).slice(0, 10), type: type, name: a.name || type, min: min, tm: tm,
            kcal: kcal ? r0(kcal) : null, load: a.icu_training_load || null, lv: T.lvFromLoad(a.icu_training_load, min), net: net, u: Date.now() };
          var old = byId[o.id];
          if (old) { var same = ['day', 'type', 'name', 'min', 'kcal', 'load', 'lv', 'tm'].every(function (k) { return old[k] === o[k]; }); if (same) return; Object.assign(old, o); } else {
            S.acts.push(o);
            var dup = S.acts.filter(function (x) { return /^(man_|po_)/.test(x.id) && x.day === o.day && x.type === o.type && (!x.tm || !o.tm || Math.abs(T.tmin(x.tm) - T.tmin(o.tm)) <= 90); })[0];
            if (dup) { S.acts = S.acts.filter(function (x) { return x !== dup; }); S.del.push({ t: 'acts', id: dup.id }); }
          }
          n++;
        });
        S.cfg.ilast = Date.now(); S.cfg.istat = 'Aktualisiert um ' + nowHM() + ' Uhr, ' + data.length + ' Einheiten gefunden' +
          (strava ? ', davon ' + strava + ' von Strava (Strava erlaubt keinen Abruf, bitte Garmin oder Gerät direkt mit intervals.icu verbinden)' : '') + (shortOnes ? ', ' + shortOnes + ' unter 10 Minuten übersprungen' : '') + (other ? ', ' + other + ' ohne Daten übersprungen' : ''); save();
        return n;
      });
  }
  function isyncNow(manual) {
    if (isyncBusy) { if (manual) render(); return; }
    isyncBusy = true; if (manual) { S.cfg.istat = 'Lade…'; render(); }
    syncIntervals(manual ? 30 : 14).then(function (n) {
      isyncBusy = false;
      if (manual || n) flash(n ? n + ' Workout' + (n === 1 ? '' : 's') + ' neu oder geändert.' : 'Keine neuen Workouts.'); else render();
    }).catch(function (e) { isyncBusy = false; S.cfg.istat = 'Fehler: ' + e.message; persist(); if (manual) flash(e.message); else render(); });
  }

  /* ---------- Open Food Facts ---------- */
  var off = { q: '', busy: false, res: [], msg: '' };
  /* Produkt von Open Food Facts in ein Tankplan-Lebensmittel (je 100 g) umrechnen */
  function offToFood(p, code) {
    if (!p) return null;
    var n = p.nutriments || {}, name = String(p.product_name_de || p.product_name || '').trim();
    var k = n['energy-kcal_100g'] != null ? +n['energy-kcal_100g'] : (n.energy_100g != null ? +n.energy_100g / 4.184 : null);
    if (!name || k === null || !isFinite(k)) return null;
    var brand = p.brands ? String(p.brands).split(',')[0].trim() : '';
    var sq = +p.serving_quantity;
    function nz(v) { return v !== undefined && v !== null && v !== '' && isFinite(+v) ? +v : null; }
    var fib = nz(n.fiber_100g);
    if (fib === null) fib = nz(n.fiber);
    if (fib === null && nz(n.fiber_serving) !== null && sq > 0) fib = nz(n.fiber_serving) / sq * 100;
    return { id: uid(), ean: String(code || p.code || ''), n: name + (brand && name.toLowerCase().indexOf(brand.toLowerCase()) < 0 ? ' (' + brand + ')' : ''), k: Math.max(0, k),
      c: +n.carbohydrates_100g || 0, p: +n.proteins_100g || 0, f: +n.fat_100g || 0, fi: fib === null ? 0 : fib, fiMiss: fib === null, gr: T.guessGroup(name, p.categories_tags), co: '', v: '', pn: 'Portion', pg: sq > 0 && sq < 2000 ? sq : 100, u: Date.now() };
  }
  /* In die eigene Lebensmittelliste übernehmen (merkt sich Strichcode, vermeidet Doppelte) */
  function addOffFood(f) {
    var ex = f.ean ? S.custom.filter(function (x) { return x.ean === f.ean; })[0] : null;
    if (ex) return ex;
    S.custom.push(f); save(); return f;
  }
  function offSearch(term) {
    off = { q: term, busy: true, res: [], msg: '' };
    var ctl = window.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 15000);
    var url = 'https://world.openfoodfacts.org/cgi/search.pl?search_terms=' + encodeURIComponent(term) + '&search_simple=1&action=process&json=1&page_size=30&sort_by=unique_scans_n' +
      '&tagtype_0=countries&tag_contains_0=contains&tag_0=germany&fields=code,product_name,product_name_de,brands,nutriments,serving_quantity,categories_tags';
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) { if (!r.ok) throw new Error('Open Food Facts antwortet mit ' + r.status + '.'); return r.json(); })
      .then(function (j) {
        clearTimeout(to);
        var seen = {}, list = [];
        (j.products || []).forEach(function (p) {
          var f = offToFood(p); if (!f) return;
          var key = f.n.toLowerCase() + '|' + r0(f.k); if (seen[key]) return; seen[key] = 1; list.push(f);
        });
        off.busy = false; off.res = list; off.msg = list.length ? '' : 'Bei Open Food Facts nichts Passendes für Deutschland gefunden.';
      }).catch(function (e) {
        clearTimeout(to); off.busy = false;
        off.msg = e && e.name === 'AbortError' ? 'Open Food Facts antwortet zu langsam. Bitte später noch einmal versuchen.' : 'Suche bei Open Food Facts nicht möglich (' + (e && e.message ? e.message : 'keine Verbindung') + ').';
      });
  }
  function offHtml() {
    var term = q.trim();
    if (term.length < 3) return '';
    var h = '';
    if (off.busy && off.q === term) return '<p class="note">Suche bei Open Food Facts …</p>';
    if (off.q === term && off.res.length) {
      h += '<div class="eyebrow" style="margin:12px 0 4px">Open Food Facts · Deutschland (' + off.res.length + ')</div><div class="res off">' + off.res.map(function (f, i) {
        return '<button data-a="offpick" data-i="' + i + '">' + esc(f.n) + '<span>' + r0(f.k) + ' kcal · ' + de(f.c, 1) + ' C · ' + de(f.p, 1) + ' P · ' + de(f.f, 1) + ' F</span></button>';
      }).join('') + '</div><p class="note">Werte je 100 g laut Hersteller-Angaben in der Open-Food-Facts-Datenbank (von Nutzern gepflegt, kann Fehler enthalten). Was du auswählst, wird in deiner Lebensmittelliste gespeichert und ist danach auch offline suchbar.</p>';
      return h;
    }
    if (off.q === term && off.msg) h += '<p class="note">' + esc(off.msg) + '</p>';
    return h + '<button type="button" class="btn ghost full" data-a="offsearch">„' + esc(term) + '“ in Open Food Facts suchen (Deutschland)</button>';
  }
  function lookupEan(ean) {
    ean = String(ean).replace(/\D/g, '');
    if (ean.length < 8) return Promise.reject(new Error('Der erkannte Strichcode ist ungültig. Bitte erneut scannen.'));
    var known = S.custom.filter(function (x) { return x.ean === ean; })[0] || SH.list.filter(function (x) { return x.ean === ean; })[0];
    if (known) return Promise.resolve(known);
    return fetch('https://world.openfoodfacts.org/api/v2/product/' + ean + '.json?fields=product_name,brands,nutriments,serving_quantity,categories_tags')
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j.status !== 1 || !j.product) throw new Error('Produkt nicht gefunden.');
        var f = offToFood(j.product, ean) || offToFood(Object.assign({ product_name: 'Produkt' }, j.product), ean);
        if (!f) throw new Error('Für dieses Produkt gibt es keine Nährwerte.');
        return addOffFood(f);
      });
  }

  /* ---------- Barcode-Scanner ---------- */
  function loadBarcodeLibrary() {
    if (window.Html5Qrcode) return Promise.resolve(window.Html5Qrcode);
    if (barcodeScriptPromise) return barcodeScriptPromise;
    barcodeScriptPromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';
      script.async = true;
      script.onload = function () {
        if (window.Html5Qrcode) resolve(window.Html5Qrcode);
        else {
          barcodeScriptPromise = null;
          reject(new Error('Der Barcode-Scanner konnte nicht gestartet werden.'));
        }
      };
      script.onerror = function () {
        barcodeScriptPromise = null;
        reject(new Error('Die Scanner-Bibliothek konnte nicht geladen werden. Bitte prüfe deine Internetverbindung.'));
      };
      document.head.appendChild(script);
    });
    return barcodeScriptPromise;
  }
  function stopBarcodeScanner() {
    var scanner = barcodeScanner, pending = barcodeStartPromise;
    if (!scanner) return Promise.resolve();
    return Promise.resolve(pending).catch(function () {}).then(function () {
      barcodeStartPromise = null;
      if (scanner.isScanning) return scanner.stop();
    }).catch(function () {}).then(function () {
      try { scanner.clear(); } catch (e) {}
      if (barcodeScanner === scanner) barcodeScanner = null;
    });
  }
  function handleBarcode(code) {
    if (!barcode.active || barcode.busy) return;
    barcode.active = false; barcode.busy = true; barcode.msg = 'Strichcode erkannt. Produkt wird gesucht …';
    stopBarcodeScanner().then(function () {
      render();
      return lookupEan(code);
    }).then(function (f) {
      barcode.busy = false; barcode.msg = ''; eanMsg = ''; sel = f; selG = f.pg; render();
      var card = document.getElementById('selcard'); if (card) card.scrollIntoView({ block: 'center' });
    }).catch(function (e) {
      barcode.busy = false; barcode.msg = ''; eanMsg = e.message || 'Produkt konnte nicht gefunden werden.'; render();
    });
  }
  function startBarcodeScanner() {
    eanMsg = '';
    barcode = { active: true, busy: true, msg: 'Kamera wird geöffnet …' };
    render();
    loadBarcodeLibrary().then(function () {
      if (!barcode.active) return;
      var reader = document.getElementById('barcode-reader');
      if (!reader) throw new Error('Scannerbereich nicht gefunden. Bitte erneut starten.');
      var formats = [window.Html5QrcodeSupportedFormats.EAN_13, window.Html5QrcodeSupportedFormats.EAN_8,
        window.Html5QrcodeSupportedFormats.UPC_A, window.Html5QrcodeSupportedFormats.UPC_E];
      barcodeScanner = new window.Html5Qrcode('barcode-reader', { formatsToSupport: formats });
      barcodeStartPromise = barcodeScanner.start({ facingMode: 'environment' }, {
        fps: 10,
        qrbox: function (width) {
          var boxWidth = Math.min(360, Math.max(160, width - 24));
          return { width: boxWidth, height: Math.min(135, Math.max(80, Math.round(boxWidth * 0.36))) };
        },
        aspectRatio: 1.7778
      }, handleBarcode, function () {});
      return barcodeStartPromise.then(function () {
        barcodeStartPromise = null;
        if (!barcode.active) return stopBarcodeScanner();
        barcode.busy = false; barcode.msg = 'Halte den Strichcode ruhig in den Rahmen.';
        var status = document.getElementById('barcodemsg'); if (status) status.textContent = barcode.msg;
      });
    }).catch(function (e) {
      return stopBarcodeScanner().then(function () {
        barcode.active = false; barcode.busy = false; barcode.msg = '';
        eanMsg = e && e.name === 'NotAllowedError' ? 'Bitte erlaube den Kamerazugriff in deinem Browser und starte den Scanner erneut.' : (e.message || 'Kamera konnte nicht gestartet werden. Öffne Tankplan über HTTPS und erlaube den Kamerazugriff.');
        render();
      });
    });
  }

  /* ---------- Hilfen ---------- */
  var FOODN = null;
  /* Suchliste: eigene, gemeinsame (von allen Nutzern), dann der feste Katalog. Gleiche Namen zählen nur einmal (der erste gewinnt). */
  function allFoods() {
    if (!FOODN) { FOODN = {}; FOODS.forEach(function (f) { FOODN[T.norm(f.n)] = 1; }); }
    var seen = {}; S.custom.forEach(function (c) { seen[T.norm(c.n)] = 1; });
    var sh = SH.list.filter(function (x) { if (seen[x.nk] || FOODN[x.nk]) return false; seen[x.nk] = 1; return true; });
    return S.custom.concat(sh, FOODS);
  }
  function recents() {
    var seen = {}, out = [];
    for (var i = S.meals.length - 1; i >= 0 && out.length < 8; i--) {
      var m = S.meals[i]; if (seen[m.name]) continue; seen[m.name] = 1;
      var f = allFoods().filter(function (x) { return x.n === m.name; })[0];
      if (f) out.push(f);
    }
    return out;
  }
  function macroRow(label, c, t, color) {
    var pct = Math.min(100, t ? c / t * 100 : 0);
    return '<div class="macro"><div class="mrow"><b>' + label + '</b><span>' + r0(c) + ' / ' + t + ' g</span></div><div class="bar" role="img" aria-label="' + label + ' ' + r0(c) + ' von ' + t + ' Gramm"><i style="--c:' + color + ';width:' + pct + '%"></i></div></div>';
  }
  function dayNav() {
    var lbl = cur === T.today() ? 'Heute, ' + T.dayLabel(cur) : T.dayLabelLong(cur);
    return '<div class="top"><div><div class="brand">Tankplan</div><div class="date">' + esc(lbl) + '</div></div><div class="daynav"><button data-a="day" data-d="-1" aria-label="Vortag">‹</button><button data-a="day" data-d="0" aria-label="Heute">•</button><button data-a="day" data-d="1" aria-label="Folgetag">›</button></div></div>';
  }
  function bannerHtml() { return banner ? '<div class="alert flash" role="status">' + esc(banner) + '</div>' : ''; }
  function kindOptions(selected) {
    return KIND_ORDER.map(function (k) { return '<option value="' + k + '"' + (k === selected ? ' selected' : '') + '>' + esc(T.KINDS[k]) + '</option>'; }).join('');
  }
  var MEAL_TIME_KEYS = { frueh: 'b', mittag: 'l', abend: 'd', snack: 's' };
  function usualMealTime(kind) {
    var key = MEAL_TIME_KEYS[kind];
    return key ? (S.profile.mt[key] || T.DEF_MT[key]) : '';
  }
  function dayTrs() { var r = T.analyze(model(), cur, cur)[0]; return T.trainWin(r.t); }
  function defaultTime() { return cur === T.today() ? nowHM() : '12:00'; }
  /* Uhrzeit für eine Mahlzeit: bestehende Mahlzeit dieser Art an diesem Tag, sonst jetzt (heute) oder die übliche Zeit */
  function mealTimeFor(kind, exceptIds, inst) {
    var same = S.meals.filter(function (m) { return m.day === cur && T.slotKind(m.slot) === kind && (!inst || T.slotInst(m.slot) === inst) && m.t && (!exceptIds || exceptIds.indexOf(m.id) < 0); });
    if (same.length) { same.sort(function (a, b) { return a.t < b.t ? 1 : -1; }); return same[0].t; }
    return cur === T.today() ? nowHM() : (usualMealTime(kind) || '12:00');
  }
  function dayRow() { return T.analyze(model(), cur, cur)[0]; }
  /* Nummer der Mahlzeit dieser Art, die zur Uhrzeit passt (z. B. welches „Nach dem Training“) */
  function nearestInst(kind, min, r) {
    var best = 1, bd = 1e9;
    r.match.slots.forEach(function (ms) { if (ms.s.kind !== kind) return; var dd = min === null ? 0 : Math.abs(ms.s.at - min); if (dd < bd) { bd = dd; best = ms.inst; } });
    return best;
  }
  function nextInst(kind, r) {
    var n = 0;
    r.match.slots.forEach(function (ms) { if (ms.s.kind === kind) n = Math.max(n, ms.inst); });
    r.match.more.forEach(function (g) { if (g.kind === kind) n = Math.max(n, g.inst); });
    pending.forEach(function (x) { if (x.day === cur && x.kind === kind) n = Math.max(n, x.inst); });
    return n + 1;
  }
  /* Uhrzeit für die gewählte Mahlzeit: schon Eingetragenes dort, sonst jetzt (heute) oder die geplante Zeit */
  function slotTime(kind, inst, plannedTm) {
    if (ctx && ctx.day === cur && ctx.times && ctx.times[kind + '#' + inst]) return ctx.times[kind + '#' + inst];
    var same = S.meals.filter(function (m) { return m.day === cur && m.slot && T.slotKind(m.slot) === kind && T.slotInst(m.slot) === inst && m.t; });
    if (same.length) { same.sort(function (x, y) { return x.t < y.t ? 1 : -1; }); return same[0].t; }
    return cur === T.today() ? nowHM() : (plannedTm || usualMealTime(kind) || '12:00');
  }
  function ctxInit(force) {
    if (force || !ctx || ctx.day !== cur) {
      var currentTime = defaultTime(), kind = T.guessKind(T.tmin(currentTime), dayTrs()), inst = nearestInst(kind, T.tmin(currentTime), dayRow());
      ctx = { day: cur, kind: kind, inst: inst, time: slotTime(kind, inst, ''), manual: false };
    }
    if (!ctx.inst) ctx.inst = 1;
  }
  function ctxTime() { return ctx.time; }
  function pickCtx(kind, inst, plannedTm) {
    var tms = ctx && ctx.day === cur && ctx.times ? ctx.times : {}, tm = slotTime(kind, inst, plannedTm);
    ctx = { day: cur, kind: kind, inst: inst, time: tm, manual: false, times: tms };
  }
  function ctxSlot() { return ctx.kind + '#' + (ctx.inst || 1); }
  /* Auswahlliste für „zu welcher Mahlzeit gehört das“: Mahlzeiten des Tages, Zusatzmahlzeiten und neue Mahlzeit je Art */
  function slotOptions(selected, r) {
    var opts = [], seen = {};
    function add(v, label) { if (seen[v]) return; seen[v] = 1; opts.push([v, label]); }
    r.match.slots.forEach(function (ms) { add(ms.s.kind + '#' + ms.inst, ms.s.label + (ms.s.time ? ' ' + ms.s.time : '')); });
    r.match.more.forEach(function (g) { add(g.key, g.label + (g.time ? ' ' + g.time : '')); });
    var sk = T.slotKind(selected) || (ctx && ctx.kind) || 'mittag', sn = nextInst(sk, r);
    add(sk + '#' + sn, '+ Neue Mahlzeit (' + T.slotLabel(sk, sn) + ')');
    if (selected && !seen[selected]) add(selected, T.slotLabel(T.slotKind(selected), T.slotInst(selected)));
    return opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === selected ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
  }
  function mealChoiceHtml(r) {
    var chips = '', labCount = {};
    r.match.slots.forEach(function (ms) { labCount[ms.s.label] = (labCount[ms.s.label] || 0) + 1; });
    r.match.slots.forEach(function (ms) {
      var on = ctx.kind === ms.s.kind && ctx.inst === ms.inst;
      chips += '<button class="chip' + (on ? ' on' : '') + '" data-a="ctxslot" data-k="' + ms.s.kind + '" data-n="' + ms.inst + '" data-tm="' + esc(ms.s.time) + '" aria-pressed="' + on + '">' + esc(ms.s.label + (labCount[ms.s.label] > 1 ? ' ' + ms.inst : '') + ' · ' + ms.s.time) + '</button>';
    });
    r.match.more.forEach(function (g) {
      var on = ctx.kind === g.kind && ctx.inst === g.inst;
      chips += '<button class="chip' + (on ? ' on' : '') + '" data-a="ctxslot" data-k="' + g.kind + '" data-n="' + g.inst + '" data-tm="' + esc(g.time) + '" aria-pressed="' + on + '">' + esc(g.label + (g.time ? ' · ' + g.time : '')) + '</button>';
    });
    var inList = r.match.slots.some(function (ms) { return ms.s.kind === ctx.kind && ms.inst === ctx.inst; }) || r.match.more.some(function (g) { return g.kind === ctx.kind && g.inst === ctx.inst; });
    if (!inList) chips += '<button class="chip on" data-a="ctxslot" data-k="' + ctx.kind + '" data-n="' + ctx.inst + '" aria-pressed="true">' + esc(T.slotLabel(ctx.kind, ctx.inst) + ' (neu)') + '</button>';
    return '<div class="chips" role="group" aria-label="Mahlzeit">' + chips + '</div>' +
      '<div style="margin-top:10px"><button class="btn ghost sm" data-a="ctxnew" data-k="' + ctx.kind + '">+ Neue Mahlzeit (' + esc(T.slotLabel(ctx.kind, nextInst(ctx.kind, r))) + ')</button></div>';
  }
  function moreSlotHtml(g) {
    var e = sumMacros(g.items), est = T.dayStats(g.items);
    var vfI = (est.veg >= 1 ? '<li><span>Gemüse</span><b>' + r0(est.veg) + ' g</b></li>' : '') + (est.fruit >= 1 ? '<li><span>Obst</span><b>' + r0(est.fruit) + ' g</b></li>' : '');
    return '<article class="card slot"><div class="slot-head"><div class="slot-title">' + esc(g.label) + '</div><span class="pill ok"><i></i>zusätzlich</span></div>' +
      '<div class="si one">' + siCol('ist', 'Ist', g.time, e.c, e.p, e.f, vfI, '', false) + '</div>' + itemsHtml(g.items) +
      '<button class="btn ghost sm" data-a="logslot" data-k="' + g.kind + '" data-n="' + g.inst + '" data-tm="' + esc(g.time) + '">Mehr eintragen</button></article>';
  }
  function curLvl() { return (S.profile.lvls || {})[cur] || 3; }

  /* ---------- Ansichten ---------- */
  function sumMacros(it) { var o = { c: 0, p: 0, f: 0 }; it.forEach(function (m) { o.c += m.c; o.p += m.p; o.f += m.f; }); return o; }
  function firstTime(it) {
    var best = null, tm = '';
    it.forEach(function (m) { var mm = T.tmin(m.t); if (mm !== null && (best === null || mm < best)) { best = mm; tm = m.t; } });
    return tm;
  }
  function itemsHtml(it) {
    return '<div class="items">' + it.map(function (m) { return '<div class="item"><span>' + esc(m.t || '') + ' ' + esc(m.name) + cookHtml(m) + '</span><span>' + r0(m.c) + ' C</span></div>'; }).join('') + '</div>';
  }
  function pieBox(c, p, f, cap) { return '<div class="pie-box">' + T.pieSvg(c, p, f, 48) + '<div class="pie-cap">' + cap + '<br>' + esc(T.pieCaption(c, p, f)) + '</div></div>'; }
  function macroLines(c, p, f, extra, pcts) {
    var k = 4 * c + 4 * p + 9 * f, pc = function (v, m) { return pcts && k > 0 ? '<em>' + r0(m * v / k * 100) + ' % der kcal</em>' : ''; };
    return '<ul class="si-l"><li><span><i class="lc"></i>Carbs</span><b>' + r0(c) + ' g' + pc(c, 4) + '</b></li><li><span><i class="lp"></i>Eiweiß</span><b>' + r0(p) + ' g' + pc(p, 4) + '</b></li><li><span><i class="lf"></i>Fett</span><b>' + r0(f) + ' g' + pc(f, 9) + '</b></li>' + (extra || '') + '</ul>';
  }
  function siCol(kind, head, time, c, p, f, extra, empty, pcts) {
    return '<div class="si-col ' + kind + '"><div class="si-h">' + head + (time ? ' <b>' + esc(time) + '</b>' : '') + '</div>' +
      (empty ? '<div class="si-empty">' + empty + '</div>' : '<div class="si-pie">' + T.pieSvg(c, p, f, 64) + '</div>' + macroLines(c, p, f, extra, pcts)) + '</div>';
  }
  function slotHtml(ms, nowMin) {
    var s = ms.s, it = ms.items, sh = mealShow, e = sumMacros(it), est = T.dayStats(it), ec = e.c;
    var during = s.kind === 'during';
    var vf = '';
    if (s.veg >= 20) vf += '<li><span>Gemüse</span><b>ca. ' + (Math.round(s.veg / 10) * 10) + ' g</b></li>';
    if (s.fruit >= 20) vf += '<li><span>Obst</span><b>ca. ' + (Math.round(s.fruit / 10) * 10) + ' g</b></li>';
    var vfI = (est.veg >= 1 ? '<li><span>Gemüse</span><b>' + r0(est.veg) + ' g</b></li>' : '') + (est.fruit >= 1 ? '<li><span>Obst</span><b>' + r0(est.fruit) + ' g</b></li>' : '');
    var btn = '<button class="btn ghost sm" data-a="logslot" data-k="' + s.kind + '" data-n="' + (ms.inst || 1) + '" data-tm="' + esc(it.length && sh.ist && !sh.soll ? firstTime(it) || s.time : s.time) + '">' + (it.length ? 'Mehr eintragen' : 'Eintragen') + '</button>';
    var pill = '';
    if (sh.soll && sh.ist) {
      if (it.length && s.c > 0) { var qv = ec / s.c; pill = '<span class="pill ' + (qv >= 0.8 ? 'ok' : qv >= 0.4 ? 'mid' : 'low') + '"><i></i>' + r0(qv * 100) + ' %</span>'; }
      else if (it.length) pill = '<span class="pill ok"><i></i>erledigt</span>';
      else pill = '<span class="pill"><i></i>' + (nowMin !== null && s.at + 90 < nowMin ? 'verpasst' : 'offen') + '</span>';
    }
    if (!sh.soll && !it.length) return '';
    var cols = '';
    if (sh.soll) cols += siCol('soll', 'Soll', s.time, s.c, s.p, s.f, vf, '', false);
    if (sh.ist) cols += siCol('ist', 'Ist', firstTime(it), e.c, e.p, e.f, vfI, it.length ? '' : 'Noch nichts gegessen', false);
    return '<article class="card slot"><div class="slot-head"><div class="slot-title">' + esc(s.label) + '</div>' + pill + '</div>' +
      (sh.soll && s.rel ? '<div class="slot-sub">' + esc(s.rel) + (s.assumed ? ' (Uhrzeit angenommen)' : '') + '</div>' : '') +
      '<div class="si' + (sh.soll && sh.ist ? '' : ' one') + '">' + cols + '</div>' +
      (sh.soll ? '<p class="note">' + esc(s.focus) + '</p>' : '') + (sh.ist && it.length ? itemsHtml(it) : '') + btn + '</article>';
  }
  function mealToggleHtml() {
    return '<div class="seg mealtog" role="group" aria-label="Anzeige Soll und Ist">' +
      [['soll', 'Soll (Vorschlag)'], ['ist', 'Ist (gegessen)']].map(function (x) { return '<button type="button" data-a="mealtog" data-k="' + x[0] + '" aria-pressed="' + mealShow[x[0]] + '">' + x[1] + '</button>'; }).join('') + '</div>';
  }
  function doneForm(id, tmDef, minDef) {
    if (!doneEdit || doneEdit.id !== id) return '<button class="btn ghost sm" data-a="markdone" data-id="' + esc(id) + '" data-tm="' + esc(tmDef || '') + '" data-min="' + minDef + '">Als absolviert eintragen</button>';
    return '<div class="d2" role="group" aria-label="Absolviert eintragen"><label class="f">Uhrzeit<input id="done-tm" type="time" value="' + esc(doneEdit.tm) + '"></label>' +
      '<label class="f">Dauer (min)<input id="done-min" type="number" inputmode="numeric" min="5" max="900" value="' + doneEdit.min + '"></label>' +
      '<button class="btn sm" data-a="donesave">Speichern</button><button class="btn ghost sm" data-a="donecancel">Abbrechen</button></div>';
  }

  /* Kommentar zum Tag (v35): profile.notes[tag], steht im KI-Export und in der Trainer-Ansicht */
  var noteT = 0;
  function noteHtml() {
    var v = (S.profile.notes && S.profile.notes[cur]) || '';
    return '<section class="card" id="daynote"><div class="eyebrow">Kommentar zum Tag</div><label class="f" for="dn">Wie war dein Tag? Schlaf, Befinden, Besonderes<textarea id="dn" rows="3" maxlength="1000" placeholder="z. B. schlecht geschlafen, Rennen am Wochenende, Magen unruhig">' + esc(v) + '</textarea></label>' +
      '<p class="note" id="dnstat" style="margin:6px 0 0">' + (v ? 'Gespeichert. ' : '') + 'Wird automatisch gespeichert und steht im KI-Export und in der Trainer-Ansicht.</p></section>';
  }
  function noteSet(day, v) {
    var n = S.profile.notes || (S.profile.notes = {});
    v = String(v).slice(0, 1000);
    if (v.trim()) n[day] = v; else delete n[day];
    var old = T.addDays(T.today(), -400); Object.keys(n).forEach(function (d) { if (d < old) delete n[d]; });
    if (!Object.keys(n).length) delete S.profile.notes;
    S.profileU = Date.now(); persist();
    var st = document.getElementById('dnstat'); if (st) st.textContent = 'Wird gespeichert …';
    clearTimeout(noteT); noteT = setTimeout(function () { schedSync(); var s2 = document.getElementById('dnstat'); if (s2) s2.textContent = 'Gespeichert. Steht im KI-Export und in der Trainer-Ansicht.'; }, 700);
  }
  function lvlCard() {
    var n = curLvl(), bmr = T.bmr(S.profile), difference = r0(bmr * (T.PAL[4] - T.PAL[1]));
    var h = '<section class="card lvl"><div class="eyebrow">Alltagsaktivität am ' + esc(T.dayLabel(cur)) + ', ohne Training</div><div class="seg5" role="group" aria-label="Alltagsaktivität">';
    [1, 2, 3, 4, 5].forEach(function (i) { h += '<button data-a="lvl" data-n="' + i + '" aria-pressed="' + (n === i) + '"><b>' + i + '</b><span>' + esc(T.LVL_NAME[i]) + '</span></button>'; });
    return h + '</div><p class="note"><b>' + n + ' · ' + esc(T.LVL_NAME[n]) + ':</b> ' + esc(T.LVL_DESC[n]) + '</p><p class="note lvl-difference">Für dein Profil: Stufe 1 → 4 = ca. <b>+' + difference + ' kcal pro Tag</b> in der Alltagsbasis (PAL 1,20 → 1,48). Im Profil kannst du Ruhetag-Makros festlegen; Trainingsaufschläge berechnet Tankplan automatisch.</p></section>';
  }
  function syncStatus() {
    if (!S.cfg.ikey) return '';
    return '<div class="status"><span>intervals.icu: ' + esc(S.cfg.istat || 'noch nicht abgerufen') + '</span><button class="btn ghost sm" data-a="isyncnow"' + (isyncBusy ? ' disabled' : '') + '>Aktualisieren</button></div>';
  }

  /* ---------- Polar-Uhr (v41): Schlaf, HRV, Puls, Energie ---------- */
  var HRKEY = 'tankplan.hr', bodyOpen = false, polBusy = false;
  var hrMem = null;
  function hrLoad() { if (hrMem) return hrMem; try { var j = JSON.parse(localStorage.getItem('tankplan.hr') || 'null'); if (j && j.days) return (hrMem = j); } catch (e) {} return (hrMem = { days: {}, exs: [] }); }
  function hrSave(h) { hrMem = h; try { localStorage.setItem('tankplan.hr', JSON.stringify(h)); } catch (e) {} }
  function polCfg() { return S.cfg.polar || (S.cfg.polar = {}); }
  function polProf() { return S.profile.polar || (S.profile.polar = {}); }
  var POL = {
    redirect: function () { return location.origin + location.pathname.replace(/index\.html$/, '').replace(/\/?$/, '/'); },
    call: function (action, extra, anon) {
      if (!SB.ready()) return Promise.reject(new Error('Supabase ist nicht eingerichtet.'));
      var go = function (tk) {
        return fetch(SB.url() + '/functions/v1/polar', { method: 'POST', headers: { apikey: CFG.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ action: action }, extra || {})) })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (r.status === 404) throw new Error('Die Funktion „polar“ ist in Supabase noch nicht angelegt (siehe POLAR-EINRICHTUNG.md).'); if (!r.ok) { var e = new Error(j.error || ('Fehler ' + r.status)); e.code = j.error; e.status = r.status; throw e; } return j; }); });
      };
      return anon ? go(CFG.SUPABASE_ANON_KEY) : SB.token().then(go);
    }
  };
  function polConnected() { return !!polCfg().on; }
  var polGo = '';
  function polStart() {
    if (!S.auth) { flash('Bitte zuerst im Profil anmelden, damit die Polar-Verbindung zu deinem Konto gehört.'); return; }
    polGo = ''; polCfg().err = ''; flash('Öffne Polar …');
    var done = false, tm = setTimeout(function () { if (!done) { polCfg().err = 'Keine Antwort von der Funktion „polar“ nach 20 Sekunden. In Supabase unter Edge Functions → polar → Logs nachsehen.'; persist(); render(); } }, 20000);
    POL.call('auth_url', { redirect: POL.redirect() }).then(function (j) {
      done = true; clearTimeout(tm);
      if (!j || !j.url) { polCfg().err = 'Die Funktion hat keine Polar-Adresse geliefert: ' + JSON.stringify(j).slice(0, 160); persist(); render(); return; }
      polGo = j.url; render(); flash('Weiter zu Polar … falls nichts passiert, tippe auf „Zu Polar“.');
      setTimeout(function () { location.href = j.url; }, 150);
    }).catch(function (e) {
      done = true; clearTimeout(tm);
      polCfg().err = 'Fehler beim Aufruf (' + (e.status || 'keine Verbindung') + '): ' + e.message; persist(); render();
    });
  }
  function polReturn() {
    var q = new URLSearchParams(location.search), code = q.get('code'), st = q.get('state');
    if (!code || !st) { if (q.get('error') && q.get('state')) { history.replaceState(null, '', POL.redirect()); flash('Polar-Verbindung abgebrochen.'); } return; }
    history.replaceState(null, '', POL.redirect());
    flash('Verbinde mit Polar …');
    POL.call('connect', { code: code, state: st, redirect: POL.redirect() }, true).then(function () {
      polCfg().on = true; polCfg().err = ''; persist(); render(); return polSync(true);
    }).catch(function (e) { polCfg().err = e.message; persist(); render(); flash('Polar: ' + e.message); });
  }
  function polSync(manual) {
    if (polBusy || !polConnected() || !navigator.onLine) return Promise.resolve();
    polBusy = true; var c = polCfg(), to = T.today(), first = !c.last, from = T.addDays(to, first ? -27 : -3);
    if (manual) { flash(first ? 'Lade die letzten 28 Tage von Polar …' : 'Hole neue Daten von Polar …'); }
    return POL.call('sync', { from: from, to: to }).then(function (j) {
      polApply(j); c.last = Date.now(); c.err = ''; c.diag = j.diag || null; c.range = [j.from, j.to];
      S.profileU = Date.now(); save(); polBusy = false; render();
      if (manual) { var n = Object.keys(j.days || {}).length; flash(n ? 'Polar: Daten von ' + n + ' Tagen übernommen.' : 'Polar hat keine neuen Daten geliefert. Synchronisiere die Uhr in der Polar-Flow-App und versuche es erneut.'); }
    }).catch(function (e) {
      polBusy = false;
      if (e.status === 409) { c.on = false; c.err = 'Nicht mehr verbunden.'; } else if (e.status === 401 && e.code === 'polar_auth') { c.on = false; c.err = 'Polar hat den Zugang beendet. Bitte neu verbinden.'; } else c.err = e.message;
      persist(); render(); if (manual) flash('Polar: ' + c.err);
    });
  }
  function polApply(j) {
    var P = S.profile, hr = hrLoad(), mode = polProf().rule || 'auto';
    P.body = P.body || {};
    Object.keys(j.days || {}).forEach(function (d) {
      var x = j.days[d], b = P.body[d] || (P.body[d] = {});
      if (x.sleep) b.sleep = T.sleepCompact(x.sleep);
      if (x.nr) b.nr = { hrv: x.nr.hrv, hr: x.nr.hr, rr: x.nr.rr, breath: x.nr.breath, ans: x.nr.ans, status: x.nr.status };
      if (x.act) { b.kcalP = x.act.cal; b.steps = x.act.steps; b.actKcal = x.act.act; }
      if (x.hr) hr.days[d] = x.hr;
    });
    (j.ex || []).forEach(function (e) { var i = hr.exs.map(function (z) { return z.id; }).indexOf(e.id); if (i >= 0) hr.exs[i] = e; else hr.exs.push(e); });
    polActs(j);
    var cut = T.addDays(T.today(), -180);
    Object.keys(hr.days).forEach(function (d) { if (d < cut) delete hr.days[d]; });
    hr.exs = hr.exs.filter(function (e) { return e.start.slice(0, 10) >= cut; });
    hrSave(hr);
    polRecalc(hr);
    var cut2 = T.addDays(T.today(), -180);
    Object.keys(P.body).forEach(function (d) { if (d < cut2) delete P.body[d]; });
    var cal = T.polarCalib(model()); polProf().kn = cal.n; if (cal.k) polProf().k = cal.k; else delete polProf().k;
  }
  /* Einheiten von der Uhr als Aktivitäten übernehmen. Externe Einträge (intervals.icu) gewinnen, von Hand eingetragene werden ersetzt. */
  var SPORTN = { ROAD_BIKING: 'Rennrad', CYCLING: 'Radfahren', MOUNTAIN_BIKING: 'Mountainbike', INDOOR_CYCLING: 'Indoor-Rad', RUNNING: 'Laufen', TREADMILL_RUNNING: 'Laufband', WALKING: 'Gehen', HIKING: 'Wandern', SWIMMING: 'Schwimmen', STRENGTH_TRAINING: 'Krafttraining', GYM: 'Krafttraining' };
  function polActs(j) {
    var P = S.profile, pp = polProf(), skip = pp.skip || [], mx = T.hrMaxOf(P), added = 0;
    (j.ex || []).forEach(function (e) {
      if (!e || !e.id || !e.start || !(e.dur >= 600)) return;
      var day = e.start.slice(0, 10), tm = e.start.slice(11, 16), min = r0(e.dur / 60), type = /bik|cycl|ride|rad/i.test(e.sport || '') ? 'Rad' : T.mapType(e.sport), id = 'po_' + String(e.id).replace(/[^\w-]/g, '');
      var b = P.body[day] || (P.body[day] = {});
      b.exs = (b.exs || []).filter(function (x) { return x.id !== e.id; });
      b.exs.push({ id: e.id, tm: tm, min: min, sport: e.sport, avg: e.avg, max: e.max, kcal: e.kcal, strap: !!e.strap });
      if (skip.indexOf(id) >= 0) return;
      var near = function (x) { return x.day === day && x.type === type && (!x.tm || Math.abs(T.tmin(x.tm) - T.tmin(tm)) <= 90); };
      var ext = S.acts.filter(function (x) { return !/^(man_|po_)/.test(x.id) && near(x); })[0];
      if (ext) return;
      var pct = e.avg > 0 ? e.avg / mx : 0, o = { id: id, ext: String(e.id), day: day, type: type, name: SPORTN[String(e.sport).toUpperCase()] || (e.sport ? String(e.sport).replace(/_/g, ' ').toLowerCase().replace(/^./, function (c) { return c.toUpperCase(); }) : type), min: min, tm: tm,
        kcal: e.kcal > 0 ? r0(e.kcal) : null, load: null, lv: pct < 0.68 ? 0 : pct < 0.8 ? 1 : 2, net: false, u: Date.now() };
      var old = S.acts.filter(function (x) { return x.id === id; })[0];
      if (old) { var same = ['day', 'type', 'name', 'min', 'kcal', 'lv', 'tm'].every(function (k) { return old[k] === o[k]; }); if (!same) { Object.assign(old, o); added++; } return; }
      var man = S.acts.filter(function (x) { return /^man_/.test(x.id) && near(x); })[0];
      if (man) { S.acts = S.acts.filter(function (x) { return x !== man; }); S.del.push({ t: 'acts', id: man.id }); }
      S.acts.push(o); added++;
    });
    polCfg().exn = added;
  }
  function polRecalc(hr) {
    var P = S.profile, mode = polProf().rule || 'auto';
    Object.keys(hr.days).forEach(function (d) {
      var b = P.body[d] || (P.body[d] = {}), rhr = (b.nr && b.nr.hr) || (b.sleep && b.sleep.hrMin) || 0;
      if (!rhr) { var v = hr.days[d].map(function (q) { return q[1]; }).sort(function (a, c) { return a - c; }); rhr = v.length ? v[Math.floor(v.length * 0.05)] : 60; }
      var e = T.hrEnergy(P, d, hr.days[d], hr.exs, rhr, mode, b.steps);
      b.kcalHr = e.kcal; b.kcalSt = e.stepKcal; b.kcalWalk = e.walk; b.exKcal = e.exKcal; b.exMin = e.exMin; b.cov = d === T.today() ? Math.min(e.cover, 69) : e.cover; b.strapMin = e.strapMin; b.rhr = Math.round(rhr);
      var hs = T.hrStats(P, e.arr); if (hs) b.hr = hs; else delete b.hr;
    });
  }
  function polAuto() {
    if (polConnected()) { if (polCfg().hv !== 3) { polCfg().hv = 3; polCfg().last = 0; } if (Date.now() - (polCfg().last || 0) > 30 * 60 * 1000) polSync(false); return; }
    /* Verbindung wurde evtl. in Safari hergestellt (die Home-Bildschirm-App hat einen eigenen Speicher): beim Server nachfragen */
    if (S.auth && SB.ready() && navigator.onLine && Date.now() - (polCfg().chk || 0) > 5 * 60 * 1000) {
      polCfg().chk = Date.now(); persist();
      POL.call('status').then(function (j) { if (j && j.connected) { polCfg().on = true; polCfg().last = 0; polCfg().err = ''; persist(); render(); polSync(false); } }).catch(function () {});
    }
  }

  /* Heute: dezente Körper-Karte */
  function hrvDot(st) { return st === 'low' ? 'var(--low)' : st === 'high' ? 'var(--ok)' : st === 'ok' ? 'var(--ok)' : 'var(--muted)'; }
  var CH = {}, bodySel = '';
  var SC = ['#D98719', '#16836F', '#8BB8D8', '#2F5D8C'], SN = ['Wach', 'REM', 'Leichtschlaf', 'Tiefschlaf'];
  function stIdx(c) { return c === '0' ? 0 : c === '1' ? 1 : c === '4' ? 3 : c === '5' ? -1 : 2; }
  function slotClock(st, k) { return T.tfmt((T.tmin(st) + k * 5) % 1440); }
  function svgOpen(id, W, H) { return '<svg class="vchart chc" data-ch="' + id + '" viewBox="0 0 ' + W + ' ' + H + '" role="img">'; }
  function curLine(L, y1, y2) { return '<line class="hcur" x1="' + L + '" x2="' + L + '" y1="' + y1 + '" y2="' + y2 + '" stroke="currentColor" stroke-width="1" opacity="0"/>'; }
  /* Schlafphasen-Diagramm (Hypnogramm) mit Schlafpuls darunter */
  function hypHtml(day, sl) {
    var h = sl.hs, n = h.length, W = 360, L = 62, R = 8, pw = W - L - R, rowH = 26, y0 = 6, id = 'h' + day;
    var X = function (k) { return L + k / n * pw; }, Y = function (i) { return y0 + i * rowH + rowH / 2; }, H1 = y0 + 4 * rowH + 20;
    var s = svgOpen(id, W, H1), i, k;
    for (i = 0; i < 4; i++) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(i) + '" y2="' + Y(i) + '" class="gl"/><text x="' + (L - 6) + '" y="' + (Y(i) + 3.5) + '" text-anchor="end" class="ax">' + ['Wach', 'REM', 'Leicht', 'Tief'][i] + '</text>';
    var runs = [], a = 0; for (k = 1; k <= n; k++) { if (k === n || h.charAt(k) !== h.charAt(a)) { runs.push([a, k, stIdx(h.charAt(a))]); a = k; } }
    runs.forEach(function (r, j) {
      if (r[2] < 0) { s += '<rect x="' + X(r[0]) + '" y="' + y0 + '" width="' + (X(r[1]) - X(r[0])) + '" height="' + (4 * rowH) + '" fill="#999" opacity=".18"/>'; return; }
      var pr = runs[j - 1]; if (pr && pr[2] >= 0) s += '<line x1="' + X(r[0]) + '" x2="' + X(r[0]) + '" y1="' + Y(pr[2]) + '" y2="' + Y(r[2]) + '" stroke="#8a9a93" stroke-width="1.2" opacity=".7"/>';
      s += '<rect x="' + X(r[0]) + '" y="' + (Y(r[2]) - 7) + '" width="' + Math.max(1.5, X(r[1]) - X(r[0])) + '" height="14" rx="2" fill="' + SC[r[2]] + '"/>';
    });
    var t0 = T.tmin(sl.st), first = ((60 - t0 % 60) % 60) / 5, step = n > 108 ? 24 : 12;
    for (k = first; k < n; k += step) s += '<text x="' + X(k) + '" y="' + (H1 - 5) + '" text-anchor="middle" class="ax">' + slotClock(sl.st, k) + '</text>';
    s += curLine(L, y0, y0 + 4 * rowH) + '</svg>';
    var st = T.sleepStats(sl), cnt = st.stage || {};
    if (sl.hr5 && sl.hr5.length) {
      var hv = sl.hr5.filter(function (x) { return x > 0; });
      if (hv.length) {
        var lo = Math.floor(Math.min.apply(null, hv) / 5) * 5 - 5, hi = Math.ceil(Math.max.apply(null, hv) / 5) * 5 + 5, hh = 70, Yh = function (v) { return 8 + (hi - v) / (hi - lo) * (hh - 16); };
        s += svgOpen(id, W, hh + 6) + '<text x="' + (L - 6) + '" y="12" text-anchor="end" class="ax">' + hi + '</text><text x="' + (L - 6) + '" y="' + (hh - 6) + '" text-anchor="end" class="ax">' + lo + '</text><text x="' + (L - 6) + '" y="' + (hh / 2 + 2) + '" text-anchor="end" class="ax">bpm</text><line x1="' + L + '" x2="' + (W - R) + '" y1="' + Yh(hi) + '" y2="' + Yh(hi) + '" class="gl"/><line x1="' + L + '" x2="' + (W - R) + '" y1="' + Yh(lo) + '" y2="' + Yh(lo) + '" class="gl"/>';
        var d = '', pen = false; sl.hr5.forEach(function (v, kk) { if (v > 0) { d += (pen ? 'L' : 'M') + (X(kk + 0.5)).toFixed(1) + ' ' + Yh(v).toFixed(1); pen = true; } else pen = false; });
        s += '<path d="' + d + '" fill="none" stroke="#C24E4E" stroke-width="1.8" stroke-linejoin="round"/>' + curLine(L, 4, hh) + '</svg>';
      }
    }
    CH[id] = { n: n, L: L, pw: pw, W: W, text: function (kk) { var c = h.charAt(kk), si = stIdx(c), hr = sl.hr5 && sl.hr5[kk]; return slotClock(sl.st, kk) + ' Uhr · ' + (si < 0 ? 'unbekannt' : SN[si]) + (hr > 0 ? ' · Puls ' + hr + ' bpm' : ''); } };
    s += '<p class="note chread" id="rd-' + id + '">Tippe oder ziehe über das Diagramm, um Uhrzeit, Phase und Puls zu sehen.</p>';
    s += '<div class="sleg">' + [0, 1, 2, 3].map(function (q) { var m = [cnt.wake, cnt.rem, cnt.light, cnt.deep][q]; return '<span><i style="background:' + SC[q] + '"></i>' + SN[q] + ' ' + (m || 0) + ' min</span>'; }).join('') + '<span><i style="background:#C24E4E"></i>Schlafpuls (5-Minuten-Schnitt)</span></div>';
    var ex = []; if (st.lat !== undefined) ex.push('Einschlafdauer ' + st.lat + ' min'); if (st.firstDeep != null) ex.push('erster Tiefschlaf nach ' + st.firstDeep + ' min'); if (st.deepEarly != null) ex.push(st.deepEarly + ' % des Tiefschlafs im ersten Drittel');
    if (st.hr2) ex.push('Puls in den ersten 2 h ' + st.hr2 + ' bpm'); if (st.hrFirst && st.hrSecond) ex.push('Schlafpuls 1. Hälfte ' + st.hrFirst + ', 2. Hälfte ' + st.hrSecond + ' bpm');
    if (ex.length) s += '<p class="note" style="margin:6px 0 0">' + esc(ex.join(' · ')) + '.</p>';
    return s;
  }
  function stageBar(sl) {
    var seg = function (v, c, n) { return v ? '<span style="flex:' + v + ';background:' + c + '" title="' + n + ' ' + v + ' min"></span>' : ''; };
    return '<div class="sbar" role="img" aria-label="Schlafphasen">' + seg(sl.deep, SC[3], 'Tief') + seg(sl.rem, SC[1], 'REM') + seg(sl.light, SC[2], 'Leicht') + seg(sl.intr, SC[0], 'Wach') + '</div>' +
      '<div class="sleg">' + [[sl.deep, 3], [sl.rem, 1], [sl.light, 2], [sl.intr, 0]].map(function (z) { return '<span><i style="background:' + SC[z[1]] + '"></i>' + SN[z[1]] + ' ' + z[0] + ' min</span>'; }).join('') + '</div>';
  }
  function dotCol(st) { return st === 'ok' ? 'var(--ok)' : st === 'warn' ? '#D98719' : st === 'low' ? 'var(--low)' : 'var(--muted)'; }
  /* Einschätzung als Tabelle: Name und Wert in Gruppen, Tipp auf ein Feld zeigt die Erklärung */
  var assessKey = '';
  var AGRP = [['Schlafmenge', ['Schlafzeit', 'Zeit im Bett', 'Schlafeffizienz']], ['Ablauf', ['Wachphasen', 'Einschlafdauer', 'Kontinuität']], ['Schlafphasen', ['Tiefschlaf', 'REM-Schlaf', 'Leichtschlaf']], ['Polar-Wertung', ['Polar-Schlafscore', 'Schlaf im Vergleich zu sonst', 'Polar-Teilnote Dauer', 'Polar-Teilnote Ruhe', 'Polar-Teilnote Erholung']], ['Puls', ['Tiefster Schlafpuls']]];
  var ANAME = { 'Polar-Schlafscore': 'Schlafscore', 'Schlaf im Vergleich zu sonst': 'Zu üblich', 'Polar-Teilnote Dauer': 'Note Dauer', 'Polar-Teilnote Ruhe': 'Note Ruhe', 'Polar-Teilnote Erholung': 'Note Erholung', 'Tiefster Schlafpuls': 'Tiefster Puls', 'Schlafeffizienz': 'Effizienz', 'Einschlafdauer': 'Einschlafen' };
  function assessHtml(sl) {
    var list = T.sleepAssess(sl, S.profile), by = {}, h = '<div class="atab">';
    list.forEach(function (x) { by[x.k] = x; });
    AGRP.forEach(function (g) {
      var xs = g[1].map(function (k) { return by[k]; }).filter(Boolean); if (!xs.length) return;
      h += '<div class="agh">' + esc(g[0]) + '</div><div class="agrid">' + xs.map(function (x) {
        var v = String(x.v).split(' · ')[0].replace(/ von (\d+)/, ' / $1'), pc = (v.match(/ \((\d+ %)\)/) || [])[1]; v = v.replace(/ \(\d+ %\)/, '');
        return '<button type="button" class="acell' + (assessKey === x.k ? ' on' : '') + '" data-a="aopen" data-d="' + esc(x.k) + '" aria-expanded="' + (assessKey === x.k) + '"><i style="background:' + dotCol(x.st) + '"></i><span class="an">' + esc(ANAME[x.k] || x.k) + '</span><b>' + esc(v) + '</b>' + (pc ? '<span class="an">' + pc + ' Anteil</span>' : '') + '</button>';
      }).join('') + '</div>';
      var open = xs.filter(function (x) { return x.k === assessKey; })[0];
      if (open) h += '<div class="atxt"><b>' + esc(open.k) + '</b> · ' + esc(open.v) + '<div class="note" style="margin:2px 0 0">' + esc(open.t) + '</div></div>';
    });
    return h + '<p class="note" style="margin:8px 0 0">Tippe auf ein Feld für die Erklärung. Grün = gut, orange = mittel, rot = niedrig, grau = nur Information.</p></div>';
  }
  function nightHtml(day, b) {
    var sl = b && b.sleep; if (!sl) return '';
    var bed = sl.bed || sl.tot + sl.intr;
    var h = '<div class="eyebrow">Schlaf · Nacht auf ' + esc(T.dayLabel(day)) + '</div>';
    h += '<p style="margin:4px 0 8px"><b>' + esc(T.hm(sl.tot)) + '</b> Schlafzeit (ohne Wachphasen) · <b>' + esc(T.hm(bed)) + '</b> im Bett' + (sl.st ? ' (' + esc(sl.st) + ' bis ' + esc(sl.en) + ' Uhr)' : '') + (sl.score != null ? ' · Polar-Schlafscore <b>' + sl.score + '</b> von 100 (' + esc(T.sleepLabel(sl)) + ')' : '') + '</p>';
    h += sl.hs ? hypHtml(day, sl) : stageBar(sl) + '<p class="note" style="margin:6px 0 0">Das Phasen-Diagramm braucht die aktualisierte Funktion „polar“ in Supabase (siehe POLAR-EINRICHTUNG.md) und danach Profil → Polar → „Alles neu laden“.</p>';
    return h + '<div class="eyebrow" style="margin-top:12px">Einschätzung</div>' + assessHtml(sl);
  }
  function hrvHtml(day, b) {
    var hv = T.hrvStatus(S.profile, day); if (!hv) return '';
    return '<div class="eyebrow" style="margin-top:12px">HRV (Erholung)</div><p style="margin:4px 0 0"><span style="color:' + hrvDot(hv.st) + '">●</span> <b>' + hv.v + ' ms</b>' + (hv.base ? ' · dein Schnitt ' + hv.base + ' ms (' + hv.n + ' Nächte)' : '') + '</p><p class="note" style="margin:4px 0 0">' + esc(hv.text) + '</p>' +
      '<p class="note" style="margin:4px 0 0">' + (b.nr && b.nr.hr ? 'Ø Puls in der Nacht ' + b.nr.hr + ' bpm' : '') + (b.nr && b.nr.breath ? ' · Atmung ' + de(b.nr.breath, 1) + ' pro min' : '') + '. Die HRV schwankt von Nacht zu Nacht; wichtig ist der Trend. Das ist eine Orientierung, keine Diagnose.</p>';
  }
  /* Puls des Tages: Uhr am Handgelenk, in Einheiten mit Pulsgurt der Puls des Gurts */
  function pulseDayHtml(day, b) {
    var hr = hrLoad(), bins = hr.days[day], H = b && b.hr, h = '<div class="eyebrow" style="margin-top:12px">Puls des Tages</div>';
    if (!H && !bins) return '';
    if (H) {
      h += '<p style="margin:4px 0 0">Ø <b>' + H.avg + ' bpm</b> · höchster <b>' + H.max + ' bpm</b> · Tagestief ' + H.lo + ' bpm' + (H.ev ? ' · abends (20 bis 23 Uhr) Ø ' + H.ev + ' bpm' : '') + (b.strapMin ? ' · Pulsgurt ' + b.strapMin + ' min' : '') + '</p>';
      var zn = ['unter 50 %', '50–60 %', '60–70 %', '70–80 %', '80–90 %', 'ab 90 %'], zc = ['#cfd8d4', '#BFD9EA', '#8BB8D8', '#E7B24A', '#D9772B', '#C24E4E'], tot = H.z.reduce(function (x, y) { return x + y; }, 0) || 1;
      h += '<div class="sbar" style="margin-top:8px">' + H.z.map(function (v, i) { return v ? '<span style="flex:' + v + ';background:' + zc[i] + '" title="' + zn[i] + ' ' + v + ' min"></span>' : ''; }).join('') + '</div><div class="sleg">' + H.z.map(function (v, i) { return v ? '<span><i style="background:' + zc[i] + '"></i>' + zn[i] + ': ' + T.hm(v) + '</span>' : ''; }).join('') + '</div><p class="note" style="margin:4px 0 0">Prozent vom geschätzten Max-Puls (' + H.mx + ' bpm).</p>';
    }
    if (bins) {
      var rhr = (b && ((b.nr && b.nr.hr) || (b.sleep && b.sleep.hrMin))) || 60, e = T.hrEnergy(S.profile, day, bins, hr.exs, rhr, polProf().rule || 'auto', b && b.steps);
      var arr = e.arr, sb = e.sb, W = 360, L = 34, R = 8, hh = 150, pw = W - L - R, id = 'p' + day, v = arr.filter(function (x) { return x !== null; });
      if (v.length) {
        var lo = Math.floor((Math.min.apply(null, v) - 5) / 10) * 10, hi = Math.ceil((Math.max.apply(null, v) + 5) / 10) * 10, X = function (i) { return L + (i + 0.5) / 288 * pw; }, Y = function (x) { return 8 + (hi - x) / (hi - lo) * (hh - 30); };
        var s = svgOpen(id, W, hh), g;
        for (g = lo; g <= hi; g += (hi - lo > 100 ? 40 : 20)) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(g) + '" y2="' + Y(g) + '" class="gl"/><text x="' + (L - 4) + '" y="' + (Y(g) + 3.5) + '" text-anchor="end" class="ax">' + g + '</text>';
        (hr.exs || []).filter(function (x) { return x.start && x.start.slice(0, 10) === day; }).forEach(function (x) { var a0 = T.tmin(x.start.slice(11, 16)) / 5, w = Math.max(1, (x.dur || 3600) / 300); s += '<rect x="' + (L + a0 / 288 * pw) + '" y="8" width="' + (w / 288 * pw) + '" height="' + (hh - 30) + '" fill="#176B55" opacity=".12"/>'; });
        (T.analyze(model(), day, T.addDays(day, 1))[0].groups || []).forEach(function (g) { if (g.t === null || !(g.kcal > 0)) return; var gx = L + g.t / 1440 * pw; s += '<line x1="' + gx + '" x2="' + gx + '" y1="12" y2="' + (hh - 22) + '" stroke="#D98719" stroke-width="1.3" stroke-dasharray="3 2"/><text x="' + gx + '" y="9" text-anchor="middle" class="ax" fill="#D98719">' + r0(g.kcal) + '</text>'; });
        var line = function (strap) { var d = '', pen = false; arr.forEach(function (x, i) { if (x !== null && sb[i] === strap) { d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(x).toFixed(1); pen = true; } else pen = false; }); return d; };
        s += '<path d="' + line(false) + '" fill="none" stroke="#5B8DB8" stroke-width="1.6" stroke-linejoin="round"/>';
        if (e.strapMin) s += '<path d="' + line(true) + '" fill="none" stroke="#C24E4E" stroke-width="2.2" stroke-linejoin="round"/>';
        for (g = 0; g < 24; g += 3) s += '<text x="' + (L + g * 12 / 288 * pw) + '" y="' + (hh - 6) + '" text-anchor="middle" class="ax">' + pad2(g) + ':00</text>';
        s += curLine(L, 8, hh - 22) + '</svg>';
        CH[id] = { n: 288, L: L, pw: pw, W: W, text: function (k) { var x = arr[k]; return T.tfmt(k * 5) + ' Uhr · ' + (x === null ? 'keine Daten' : x + ' bpm · ' + (sb[k] ? 'Pulsgurt (Einheit)' : 'Uhr am Handgelenk')); } };
        h += s + '<p class="note chread" id="rd-' + id + '">Tippe oder ziehe über das Diagramm, um Uhrzeit und Puls zu sehen.</p><div class="sleg"><span><i style="background:#5B8DB8"></i>Uhr am Handgelenk</span>' + (e.strapMin ? '<span><i style="background:#C24E4E"></i>Pulsgurt in Einheiten</span>' : '') + '<span><i style="background:#176B55;opacity:.4"></i>Einheit</span><span><i style="background:#D98719"></i>Mahlzeit (kcal)</span></div>';
      }
    }
    return h;
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function energyHtml(day, b) {
    if (!b.kcalHr) return '';
    var t = T.target(S.profile, [], [], (S.profile.lvls || {})[day]);
    return '<div class="eyebrow" style="margin-top:12px">Energie aus Puls und Schritten</div><p style="margin:4px 0 0"><b>ca. ' + b.kcalHr + ' kcal</b>' + (day === T.today() ? ' bis jetzt' : '') + ' · Pulsdaten für ' + (b.cov || 0) + ' % des Tages' + (b.kcalSt ? ' · davon ' + b.kcalSt + ' kcal aus Schritten' : '') + (b.strapMin ? ' · in Einheiten mit Pulsgurt zählt der Gurt (' + b.strapMin + ' min)' : '') + '</p>' +
      '<p class="note" style="margin:4px 0 0">Zum Vergleich: Grundumsatz mal Alltagsstufe sind ' + t.base + ' kcal plus Training. Das Polar-Ergebnis ist eine Schätzung aus dem Puls' + (b.kcalP ? '; die Uhr selbst meldet ' + b.kcalP + ' kcal' : '') + '.</p>';
  }
  /* Verbrauch des Tages nebeneinander: Modell (Alltag + Training), Puls + Schritte, Polar-Uhr */
  function energyCmpHtml(day, r) {
    var b = T.bodyOf(S.profile, day) || {}; if (!(b.kcalHr > 0) && !(b.kcalP > 0)) return '';
    var t = r.t, kf = T.polarK(S.profile), model0 = r0(t.base * kf) + t.trainKcal, isT = day === T.today(), full = (b.cov || 0) >= 70 && !isT;
    var cell = function (l, v, sub) { return '<div class="ec"><span>' + l + '</span><b>' + (v > 0 ? nf(v) : '–') + '</b><small>' + sub + '</small></div>'; };
    var h = '<section class="card ecmp" data-a="btab" data-d="steps" role="button" tabindex="0" aria-label="Verbrauch, Details öffnen"><div class="eyebrow" style="margin-bottom:6px">Verbrauch ' + (isT ? 'heute (bis jetzt gemessen)' : 'des Tages') + ' · kcal</div><div class="ecg">' +
      cell('Modell', model0, 'Alltag + Training') + cell('Puls + Schritte', b.kcalHr, b.cov ? 'Pulsdaten ' + b.cov + ' %' : '') + cell('Polar-Uhr', b.kcalP, 'meldet die Uhr') + '</div>';
    if (full && b.kcalHr > 0) { var d = r0(100 * (b.kcalHr - model0) / model0); h += '<p class="note" style="margin:6px 0 0">Puls und Schritte liegen ' + (Math.abs(d) < 1 ? 'fast gleich mit' : Math.abs(d) + ' % ' + (d > 0 ? 'über' : 'unter')) + ' dem Modell' + (b.kcalP > 0 ? ', die Uhr ' + (function () { var e = r0(100 * (b.kcalP - model0) / model0); return Math.abs(e) < 1 ? 'fast gleich' : Math.abs(e) + ' % ' + (e > 0 ? 'darüber' : 'darunter'); })() : '') + '.</p>'; }
    else if (isT) h += '<p class="note" style="margin:6px 0 0">Heute zählt die Messung nur bis zur letzten Synchronisation der Uhr. Den Vergleich mit dem Modell gibt es für den ganzen Tag ab morgen.</p>';
    else h += '<p class="note" style="margin:6px 0 0">Pulsdaten nur für ' + (b.cov || 0) + ' % des Tages, der Vergleich wäre unfair.</p>';
    var rows = T.analyze(model(), T.addDays(day, -7), T.addDays(day, -1)), xs = [];
    rows.forEach(function (q) { var bb = T.bodyOf(S.profile, q.day) || {}, m0 = r0(q.t.base * kf) + q.t.trainKcal; if (bb.kcalHr > 0 && (bb.cov || 0) >= 70 && m0 > 0) xs.push(bb.kcalHr / m0); });
    if (xs.length >= 3) { var av = r0(100 * (xs.reduce(function (p, c) { return p + c; }, 0) / xs.length - 1)); h += '<p class="note" style="margin:2px 0 0">Ø der letzten ' + xs.length + ' Tage: Puls + Schritte ' + (Math.abs(av) < 1 ? 'fast gleich wie' : Math.abs(av) + ' % ' + (av > 0 ? 'über' : 'unter')) + ' dem Modell. Tipp für Details.</p>'; }
    return h + '</section>';
  }
  /* Kacheln unter der Makrobox: Schritte, HRV, Ruhepuls, Schlaf. Tipp öffnet die genaue Analyse darunter. */
  var bodyTab = '', pulseDay = '';
  function nf(v) { return v === null || v === undefined || v === '' ? '–' : Math.round(v).toLocaleString('de-DE'); }
  function lastDays(n, end) { var o = []; for (var i = n - 1; i >= 0; i--) o.push({ day: T.addDays(end, -i) }); return o; }
  function restOf(b) { if (!b) return 0; var st = b.sleep ? T.sleepStats(b.sleep) : {}; return st.hrMin || (b.sleep && b.sleep.hrMin) || (b.nr && b.nr.hr) || 0; }
  function meanOf(a) { a = a.filter(function (x) { return x > 0; }); return a.length ? a.reduce(function (p, c) { return p + c; }, 0) / a.length : null; }
  function barsSvg(rows, get, col, id) {
    var n = rows.length, W = 360, H = 130, L = 40, R = 8, Tp = 8, B = 20, pw = W - L - R, ph = H - Tp - B, mx = 1000;
    rows.forEach(function (r) { mx = Math.max(mx, get(r) || 0); }); mx = Math.ceil(mx / 2000) * 2000;
    var s = '<svg class="vchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(id) + '">', g, bw = Math.max(3, pw / n * 0.68);
    for (g = 0; g <= mx; g += mx / 4) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + (Tp + ph - g / mx * ph) + '" y2="' + (Tp + ph - g / mx * ph) + '" class="gl"/><text x="' + (L - 4) + '" y="' + (Tp + ph - g / mx * ph + 3.5) + '" text-anchor="end" class="ax">' + (g >= 1000 ? (g / 1000) + 'k' : g) + '</text>';
    rows.forEach(function (r, i) { var v = get(r) || 0, x = L + (i + 0.5) / n * pw, hh = v / mx * ph; if (v) s += '<rect x="' + (x - bw / 2) + '" y="' + (Tp + ph - hh) + '" width="' + bw + '" height="' + hh + '" rx="2" fill="' + col + '"' + (i === n - 1 ? '' : ' opacity=".7"') + '/>'; if (i % 2 === (n - 1) % 2) s += '<text x="' + x + '" y="' + (H - 5) + '" text-anchor="middle" class="ax">' + r.day.slice(8) + '.' + r.day.slice(5, 7) + '.</text>'; });
    return s + '</svg>';
  }
  function stepsPanel(day, b) {
    var P = S.profile, rows = lastDays(14, day), get = function (r) { return (T.bodyOf(P, r.day) || {}).steps || 0; }, a7 = meanOf(lastDays(7, day).map(get));
    var h = '<div class="eyebrow">Schritte · ' + esc(T.dayLabel(day)) + '</div>';
    if (!b.steps) return h + '<p class="note" style="margin:4px 0 0">Für diesen Tag hat Polar keine Schritte geliefert. Nach der nächsten Synchronisation der Uhr erscheinen sie hier (Profil → Polar → Jetzt abrufen).</p>' + energyHtml(day, b);
    var lv = b.steps < 3000 ? 1 : b.steps < 6000 ? 2 : b.steps < 9000 ? 3 : b.steps < 13000 ? 4 : 5, cl = (P.lvls || {})[day];
    h += '<p style="margin:4px 0 0"><b>' + nf(b.steps) + '</b> Schritte' + (day === T.today() ? ' bis jetzt' : '') + (a7 ? ' · Ø letzte 7 Tage <b>' + nf(a7) + '</b>' : '') + '</p>';
    h += '<p class="note" style="margin:4px 0 0">' + (day === T.today() ? 'Bisher entspricht das' : 'Das entspricht') + ' der Alltagsstufe <b>' + lv + ' · ' + esc(T.LVL_NAME[lv]) + '</b>' + (cl && cl !== lv ? ' (eingestellt ist ' + cl + ' · ' + esc(T.LVL_NAME[cl]) + ')' : '') + '. ' + esc(T.LVL_DESC[lv]) + '</p>';
    if (b.kcalWalk) h += '<p style="margin:8px 0 0">Energie aus Schritten: <b>' + (b.kcalSt || 0) + ' kcal</b> zusätzlich zum Pulsverbrauch</p><p class="note" style="margin:2px 0 0">Gehen kostet etwa 0,5 kcal je kg und km, bei dir ca. ' + b.kcalWalk + ' kcal für diese Schritte' + (b.kcalWalk > (b.kcalSt || 0) ? '. ' + (b.kcalWalk - (b.kcalSt || 0)) + ' kcal davon hat der Puls schon erfasst und werden nicht doppelt gezählt' : '') + '. In Einheiten zählt der Puls, beim Radfahren werden keine Schritte angerechnet.</p>';
    h += '<div class="eyebrow" style="margin:12px 0 4px">Letzte 14 Tage</div>' + barsSvg(rows, get, '#176B55', 'Schritte pro Tag');
    return h + energyHtml(day, b) + exListHtml(b);
  }
  function exListHtml(b) {
    if (!b.exs || !b.exs.length) return '';
    return '<div class="eyebrow" style="margin:12px 0 4px">Einheiten von der Uhr</div><div class="alist">' + b.exs.slice().sort(function (x, y) { return x.tm < y.tm ? -1 : 1; }).map(function (x) {
      var nm = SPORTN[String(x.sport).toUpperCase()] || String(x.sport || 'Einheit').replace(/_/g, ' ');
      return '<div class="arow"><i style="background:#176B55"></i><div><b>' + esc(nm) + '</b> · ' + esc(x.tm) + ' Uhr · ' + x.min + ' min' + (x.avg ? ' · Ø ' + x.avg + ' bpm' : '') + (x.max ? ' · max ' + x.max + ' bpm' : '') + (x.kcal ? ' · ' + x.kcal + ' kcal' : '') + (x.strap ? ' · Pulsgurt' : ' · Uhr') + '</div></div>'; }).join('') + '</div>';
  }
  function hrvPanel(day, b) {
    var h = hrvHtml(day, b);
    if (!h) return '<div class="eyebrow">HRV (Erholung)</div><p class="note" style="margin:4px 0 0">Für diese Nacht gibt es keinen HRV-Wert. Polar liefert ihn über Nightly Recharge, dafür muss die Uhr nachts getragen werden.</p>';
    var P = S.profile, rows = lastDays(28, day), tr = lineSvg(rows, [{ n: 'HRV (ms)', c: '#16836F', get: function (r) { return ((T.bodyOf(P, r.day) || {}).nr || {}).hrv; } }], 'HRV im Verlauf');
    return h + (tr ? '<div class="eyebrow" style="margin:12px 0 4px">Letzte 28 Tage</div>' + tr : '');
  }
  function pulseDays() { return Object.keys(hrLoad().days).sort(); }
  function pulseWeekHtml(sel) {
    var hr = hrLoad(), ds = pulseDays().slice(-7).reverse(); if (!ds.length) return '';
    var W = 360, H = 38, L = 34, R = 8, pw = W - L - R, h = '<div class="eyebrow" style="margin:14px 0 4px">Letzte 7 Tage im Vergleich</div><p class="note" style="margin:0 0 4px">Alle Tage mit gleicher Skala (40 bis 160 bpm). Tippe einen Tag an, um ihn oben genau zu sehen. Orange Striche sind Mahlzeiten.</p>';
    ds.forEach(function (d) {
      var X = function (m) { return L + m / 1440 * pw; }, Y = function (v) { return 3 + (160 - Math.min(160, Math.max(40, v))) / 120 * (H - 6); }, path = '', pen = false, last = -99;
      hr.days[d].slice().sort(function (p, q) { return p[0] - q[0]; }).forEach(function (q) { var gap = q[0] - last > 20; path += (pen && !gap ? 'L' : 'M') + X(q[0]).toFixed(1) + ' ' + Y(q[1]).toFixed(1); pen = true; last = q[0]; });
      var sv = '<svg class="vchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Pulsverlauf ' + esc(d) + '"><line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(60) + '" y2="' + Y(60) + '" class="gl"/>';
      (hr.exs || []).filter(function (x) { return x.start && x.start.slice(0, 10) === d; }).forEach(function (x) { sv += '<rect x="' + X(T.tmin(x.start.slice(11, 16))) + '" y="2" width="' + Math.max(2, (x.dur || 3600) / 60 / 1440 * pw) + '" height="' + (H - 4) + '" fill="#176B55" opacity=".14"/>'; });
      (T.analyze(model(), d, T.addDays(d, 1))[0].groups || []).forEach(function (g) { if (g.t !== null && g.kcal > 0) sv += '<line x1="' + X(g.t) + '" x2="' + X(g.t) + '" y1="2" y2="' + (H - 2) + '" stroke="#D98719" stroke-width="1.2"/>'; });
      sv += '<path d="' + path + '" fill="none" stroke="#5B8DB8" stroke-width="1.4" stroke-linejoin="round"/></svg>';
      var bb = T.bodyOf(S.profile, d) || {}, hs = bb.hr;
      h += '<div class="pwrow' + (d === sel ? ' sel' : '') + '" data-a="pday" data-d="' + d + '" role="button" tabindex="0"><div class="pwl"><b>' + esc(T.dayLabel(d)) + '</b>' + (hs ? '<span class="note">Ø ' + hs.avg + ' · max ' + hs.max + '</span>' : '') + '</div>' + sv + '</div>';
    });
    return h;
  }
  function rhrPanel(day, b) {
    var P = S.profile, rp = restOf(b), a7 = meanOf(lastDays(7, day).map(function (r) { return restOf(T.bodyOf(P, r.day)); })), ds = pulseDays();
    var h = '<div class="eyebrow">Ruhepuls und Pulsverlauf</div>';
    if (rp) h += '<p style="margin:4px 0 0">Ruhepuls <b>' + rp + ' bpm</b> (tiefster Schlafpuls)' + (a7 ? ' · Ø letzte 7 Tage <b>' + r0(a7) + ' bpm</b>' + (Math.abs(rp - a7) >= 1 ? ' · ' + (rp > a7 ? '+' : '') + r0(rp - a7) + ' zum Schnitt' : '') : '') + '</p><p class="note" style="margin:4px 0 0">Der Ruhepuls ist der tiefste Wert der Nacht (5-Minuten-Mittel, Polar). Mehrere Tage klar darüber können auf Müdigkeit, Hitze oder einen beginnenden Infekt hinweisen.</p>';
    if (!pulseDay || !(pulseDay in hrLoad().days)) pulseDay = (day in hrLoad().days) ? day : (ds.filter(function (d) { return d <= day; }).pop() || ds[ds.length - 1] || '');
    if (pulseDay) {
      var i = ds.indexOf(pulseDay), nb = T.bodyOf(P, pulseDay) || {};
      h += '<div class="pnav"><button type="button" class="btn ghost" data-a="pnav" data-d="-1"' + (i <= 0 ? ' disabled' : '') + ' aria-label="Vorheriger Tag">‹</button><b>' + esc(T.dayLabel(pulseDay)) + '</b><button type="button" class="btn ghost" data-a="pnav" data-d="1"' + (i >= ds.length - 1 ? ' disabled' : '') + ' aria-label="Nächster Tag">›</button></div>' + pulseDayHtml(pulseDay, nb).replace('<div class="eyebrow" style="margin-top:12px">Puls des Tages</div>', '');
      h += pulseWeekHtml(pulseDay);
    } else h += '<p class="note" style="margin:8px 0 0">Noch keine Pulskurve gespeichert. Sie erscheint nach dem nächsten Abruf von Polar und wird dann etwa 180 Tage aufbewahrt.</p>';
    var tr = lineSvg(lastDays(28, day), [{ n: 'Ruhepuls', c: '#C24E4E', get: function (r) { return restOf(T.bodyOf(P, r.day)); } }, { n: 'Ø Puls am Tag', c: '#5B8DB8', get: function (r) { return ((T.bodyOf(P, r.day) || {}).hr || {}).avg; } }], 'Ruhepuls im Verlauf');
    return h + (tr ? '<div class="eyebrow" style="margin:14px 0 4px">Ruhepuls und Tagespuls, 28 Tage</div>' + tr : '');
  }
  function sleepPanel(day, b) {
    var P = S.profile, h = nightHtml(day, b) || '<div class="eyebrow">Schlaf</div><p class="note" style="margin:4px 0 0">Für diese Nacht liegen keine Schlafdaten vor.</p>';
    var tr = lineSvg(lastDays(28, day), [{ n: 'Polar-Schlafscore', c: '#2F5D8C', get: function (r) { return ((T.bodyOf(P, r.day) || {}).sleep || {}).score; } }], 'Schlafscore im Verlauf');
    return h + (tr ? '<div class="eyebrow" style="margin:12px 0 4px">Schlafscore, 28 Tage</div>' + tr : '') + '<p class="note" style="margin:8px 0 0">Alle Nächte im Vergleich, mit Phasen, Tabelle und Essen: Auswertung → Schlaf.</p>';
  }
  function rcPanel(day, b) {
    var P = S.profile, ri = T.rechargeInfo(b.nr), h = '<div class="eyebrow">Nightly Recharge (Polar)</div>';
    if (!ri) return h + '<p class="note" style="margin:4px 0 0">Für diese Nacht liefert Polar keinen Recharge-Wert. Dafür muss die Uhr nachts getragen werden und Nightly Recharge aktiv sein.</p>';
    h += '<p style="margin:4px 0 0">Status <b>' + (ri.s || '–') + ' von 6</b>' + (ri.label ? ' · ' + esc(ri.label) : '') + '</p>';
    if (ri.ans !== null) h += '<p style="margin:4px 0 0">ANS-Charge <b>' + (ri.ans > 0 ? '+' : '') + de(ri.ans, 1) + '</b> (Skala -10 bis +10)' + (ri.ansLabel ? ' · ' + esc(ri.ansLabel) : '') + '</p>';
    h += '<p class="note" style="margin:6px 0 0">Der Status fasst die Erholung der Nacht zusammen (1 sehr schlecht, 6 sehr gut). Die ANS-Charge vergleicht Herzschlag und HRV der Nacht mit deinen letzten 28 Tagen: plus heißt besser erholt als üblich, minus schlechter. Dazu kommt der Schlaf-Vergleich von Polar' + (b.sleep && b.sleep.charge != null ? ' (hier: ' + esc(({ 1: 'weit unter üblich', 2: 'unter üblich', 3: 'wie üblich', 4: 'über üblich', 5: 'weit über üblich' })[Math.round(b.sleep.charge)] || '') + ')' : '') + '.</p>';
    var tr = lineSvg(lastDays(28, day), [{ n: 'ANS-Charge', c: '#16836F', get: function (r) { var q = (T.bodyOf(P, r.day) || {}).nr; return q && q.ans != null ? q.ans : null; } }], 'ANS-Charge im Verlauf');
    return h + (tr ? '<div class="eyebrow" style="margin:12px 0 4px">ANS-Charge, 28 Tage</div>' + tr : '');
  }
  function recPanel(day, b) {
    var P = S.profile, rc = T.recoveryOf(model(), day), h = '<div class="eyebrow">Erholung (eigener Wert)</div>';
    if (!rc) return h + '<p class="note" style="margin:4px 0 0">Für diesen Tag liegen keine Körperdaten vor.</p>';
    if (rc.score === null) return h + '<p class="note" style="margin:4px 0 0">' + esc(rc.text) + '</p>';
    h += '<p style="margin:4px 0 0"><b style="font-size:22px">' + rc.score + '</b> von 100 · ' + esc(rc.label) + '</p><p class="note" style="margin:2px 0 8px">Berechnet aus HRV, Ruhepuls, Schlaf und Atmung gegen deine eigenen Durchschnittswerte. Tippe ein Feld an für die Erklärung.</p>';
    h += '<div class="agrid">' + rc.parts.map(function (x) { return '<button type="button" class="acell' + (assessKey === 'r:' + x.k ? ' on' : '') + '" data-a="aopen" data-d="' + esc('r:' + x.k) + '"><i style="background:' + dotCol(T.recStat ? T.recStat(x.s) : 'info') + '"></i><span class="an">' + esc(x.k) + '</span><b>' + x.s + ' / 100</b><span class="an">' + esc(x.v) + '</span></button>'; }).join('') + '</div>';
    var op = rc.parts.filter(function (x) { return 'r:' + x.k === assessKey; })[0];
    if (op) h += '<div class="atxt"><b>' + esc(op.k) + '</b> · ' + esc(op.v) + '<div class="note" style="margin:2px 0 0">' + esc(op.t) + '</div></div>';
    if (rc.ctx) h += '<div class="eyebrow" style="margin:12px 0 4px">Der Vortag</div><p style="margin:0">Training ' + (rc.ctx.tm ? rc.ctx.tm + ' min' : 'keins') + ' · gegessen ' + nf(rc.ctx.k) + ' von ' + nf(rc.ctx.kt) + ' kcal · Carbs ' + rc.ctx.c + ' von ' + rc.ctx.ct + ' g</p><p class="note" style="margin:2px 0 0">Zum Vergleichen, nicht Teil der Rechnung. Im KI-Export steht die Tabelle „Erholung und Essen des Vortags“.</p>';
    var m = model(), tr = lineSvg(lastDays(28, day), [{ n: 'Erholung', c: '#2F5D8C', get: function (r) { var q = T.recoveryOf(m, r.day, true); return q && q.score !== null ? q.score : null; } }], 'Erholung im Verlauf');
    return h + (tr ? '<div class="eyebrow" style="margin:12px 0 4px">Erholung, 28 Tage</div>' + tr : '') + '<p class="note" style="margin:8px 0 0">Eigene Schätzung, nicht geprüft und keine medizinische Aussage. Gewichte: HRV 40 %, Ruhepuls 25 %, Schlaf 25 %, Atmung 10 %. Ab 67 gut, ab 34 mittel.</p>';
  }
  function bodyPanelHtml(day, b) {
    var p = bodyTab === 'steps' ? stepsPanel(day, b) : bodyTab === 'hrv' ? hrvPanel(day, b) : bodyTab === 'rhr' ? rhrPanel(day, b) : bodyTab === 'sleep' ? sleepPanel(day, b) : bodyTab === 'rc' ? rcPanel(day, b) : bodyTab === 'rec' ? recPanel(day, b) : '';
    return p ? '<section class="card bpanel" id="bpanel">' + p + '<p class="note" style="margin:10px 0 0">Daten von Polar, Schätzwerte. Keine Diagnose.</p></section>' : '';
  }
  function bodyCardHtml(day) {
    var b = T.bodyOf(S.profile, day) || {};
    if (!(b.sleep || b.nr || b.kcalHr || b.hr || b.steps)) return polConnected() && day === T.today() ? '<p class="note" style="margin:0">Polar ist verbunden. Sobald die Uhr mit der Polar-Flow-App synchronisiert hat, erscheinen hier Schritte, HRV, Ruhepuls und Schlaf (Profil → Polar → Jetzt abrufen).</p>' : '';
    var sl = b.sleep, hv = T.hrvStatus(S.profile, day), rp = restOf(b), ri = T.rechargeInfo(b.nr), rcv = T.recoveryOf(model(), day, true);
    var T4 = [
      ['steps', 'Schritte', b.steps ? nf(b.steps) : '–', b.kcalSt ? '+' + b.kcalSt + ' kcal' : (b.steps ? 'Schritte' : 'keine Daten'), '#176B55'],
      ['hrv', 'HRV', hv ? hv.v : '–', hv ? ({ low: 'niedrig', ok: 'normal', high: 'hoch', unklar: 'ms' }[hv.st] || 'ms') : 'keine Daten', hv ? hrvDot(hv.st) : 'var(--line)'],
      ['rhr', 'Ruhepuls', rp || '–', rp ? 'bpm' : 'keine Daten', '#C24E4E'],
      ['sleep', 'Schlaf', sl ? (sl.score != null ? sl.score : T.hm(sl.tot)) : '–', sl ? (sl.score != null ? T.hm(sl.tot) : T.sleepLabel(sl)) : 'keine Daten', '#2F5D8C'],
      ['rc', 'Recharge', ri && ri.s ? ri.s + ' / 6' : '–', ri ? (ri.label || (ri.ans !== null ? 'ANS ' + (ri.ans > 0 ? '+' : '') + ri.ans : '')) : 'keine Daten', ri ? dotCol(ri.st) : 'var(--line)'],
      ['rec', 'Erholung', rcv && rcv.score !== null ? rcv.score : '–', rcv ? (rcv.score !== null ? rcv.label : 'braucht mehr Nächte') : 'keine Daten', rcv && rcv.score !== null ? dotCol(rcv.st) : 'var(--line)']
    ];
    return '<div class="tiles" role="group" aria-label="Körperwerte">' + T4.map(function (t) {
      return '<button type="button" class="tile' + (bodyTab === t[0] ? ' on' : '') + '" data-a="btab" data-d="' + t[0] + '" aria-pressed="' + (bodyTab === t[0]) + '" style="--tc:' + t[4] + '"><span class="tlab">' + t[1] + '</span><b>' + esc(String(t[2])) + '</b><span class="ts">' + esc(String(t[3])) + '</span></button>';
    }).join('') + '</div>' + bodyPanelHtml(day, b);
  }
  function lineSvg(rows, series, id, unit) {
    var n = rows.length, W = 360, H = 150, L = 34, R = 8, Tp = 10, B = 22, pw = W - L - R, ph = H - Tp - B, vals = [];
    series.forEach(function (s) { rows.forEach(function (r) { var v = s.get(r); if (v > 0) vals.push(v); }); });
    if (!vals.length) return '';
    var lo = Math.floor((Math.min.apply(null, vals) - 3) / 5) * 5, hi = Math.ceil((Math.max.apply(null, vals) + 3) / 5) * 5, X = function (i) { return L + (i + 0.5) / n * pw; }, Y = function (v) { return Tp + (hi - v) / (hi - lo) * ph; };
    var s = '<svg class="vchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(id) + '">', g;
    for (g = lo; g <= hi; g += Math.max(5, Math.ceil((hi - lo) / 4 / 5) * 5)) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(g) + '" y2="' + Y(g) + '" class="gl"/><text x="' + (L - 4) + '" y="' + (Y(g) + 3.5) + '" text-anchor="end" class="ax">' + g + '</text>';
    series.forEach(function (se) {
      var d = '', pen = false; rows.forEach(function (r, i) { var v = se.get(r); if (v > 0) { d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true; } else pen = false; });
      s += '<path d="' + d + '" fill="none" stroke="' + se.c + '" stroke-width="2" stroke-linejoin="round"/>';
      if (n <= 31) rows.forEach(function (r, i) { var v = se.get(r); if (v > 0) s += '<circle cx="' + X(i) + '" cy="' + Y(v) + '" r="2.4" fill="' + se.c + '"/>'; });
    });
    var step = n > 45 ? 14 : n > 20 ? 7 : 1;
    rows.forEach(function (r, i) { if ((i % step === 0 && n - 1 - i >= step - 2) || i === n - 1) s += '<text x="' + X(i) + '" y="' + (H - 6) + '" text-anchor="middle" class="ax">' + r.day.slice(8) + '.' + r.day.slice(5, 7) + '.</text>'; });
    return s + '</svg><div class="sleg">' + series.map(function (se) { return '<span><i style="background:' + se.c + '"></i>' + esc(se.n) + '</span>'; }).join('') + '</div>';
  }
  /* Auswertung: Schlaf, HRV, Puls und Essenszeit */
  function bodyEvalHtml(rows) {
    var P = S.profile, B = function (r) { return T.bodyOf(P, r.day) || {}; }, have = rows.filter(function (r) { var b = T.bodyOf(P, r.day); return b && (b.sleep || b.nr || b.hr); });
    if (!have.length) return polConnected() ? '<section class="card"><div class="eyebrow">Schlaf, HRV und Puls</div><p class="note">Noch keine Polar-Daten im Zeitraum.</p></section>' : '';
    if (!bodySel || !have.some(function (r) { return r.day === bodySel; })) bodySel = have[have.length - 1].day;
    var n = rows.length, W = 360, H = 160, L = 34, R = 8, Tp = 10, Bt = 22, pw = W - L - R, ph = H - Tp - Bt, mx = 600;
    have.forEach(function (r) { var s = B(r).sleep; if (s && s.tot + s.intr > mx) mx = s.tot + s.intr; });
    mx = Math.ceil(mx / 120) * 120;
    var X = function (i) { return L + (i + 0.5) / n * pw; }, Y = function (v) { return Tp + ph - v / mx * ph; }, bw = Math.max(2, pw / n * 0.7), s = '<svg class="vchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Schlafzeit pro Nacht">';
    for (var v = 0; v <= mx; v += 120) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" class="gl"/><text x="' + (L - 4) + '" y="' + (Y(v) + 3.5) + '" text-anchor="end" class="ax">' + (v / 60) + ' h</text>';
    rows.forEach(function (r, i) {
      var sl = B(r).sleep; if (!sl) return; var y0 = Y(0);
      [[sl.deep, SC[3]], [sl.rem, SC[1]], [sl.light, SC[2]], [sl.intr, SC[0]]].forEach(function (z) { if (!z[0]) return; var h0 = z[0] / mx * ph; y0 -= h0; s += '<rect x="' + (X(i) - bw / 2) + '" y="' + y0 + '" width="' + bw + '" height="' + h0 + '" fill="' + z[1] + '"' + (r.day === bodySel ? '' : ' opacity=".82"') + '/>'; });
      if (r.day === bodySel) s += '<rect x="' + (X(i) - bw / 2 - 1) + '" y="' + (Y(sl.tot + sl.intr) - 1) + '" width="' + (bw + 2) + '" height="' + ((sl.tot + sl.intr) / mx * ph + 2) + '" fill="none" stroke="currentColor" stroke-width="1.2"/>';
      s += '<rect x="' + (X(i) - pw / n / 2) + '" y="' + Tp + '" width="' + (pw / n) + '" height="' + ph + '" fill="transparent" data-a="bodysel" data-d="' + r.day + '"/>';
    });
    var step = n > 45 ? 14 : n > 20 ? 7 : 1;
    rows.forEach(function (r, i) { if ((i % step === 0 && n - 1 - i >= step - 2) || i === n - 1) s += '<text x="' + X(i) + '" y="' + (H - 6) + '" text-anchor="middle" class="ax">' + r.day.slice(8) + '.' + r.day.slice(5, 7) + '.</text>'; });
    s += '</svg>';
    var avg = function (f) { var a = have.map(function (r) { return f(B(r)); }).filter(function (x) { return x > 0; }); return a.length ? a.reduce(function (p, c) { return p + c; }, 0) / a.length : null; };
    var rp = function (b) { return (b.sleep && T.sleepStats(b.sleep).hrMin) || (b.sleep && b.sleep.hrMin) || (b.nr && b.nr.hr) || 0; };
    var out = '<section class="card"><div class="eyebrow" style="margin-bottom:6px">Schlaf pro Nacht</div>' + s +
      '<div class="sleg"><span><i style="background:' + SC[3] + '"></i>Tief</span><span><i style="background:' + SC[1] + '"></i>REM</span><span><i style="background:' + SC[2] + '"></i>Leicht</span><span><i style="background:' + SC[0] + '"></i>Wach</span></div>' +
      '<p class="note" style="margin:6px 0 0">Die Säule ist die Zeit im Bett, ohne Orange die Schlafzeit. Tippe eine Nacht an, um sie unten genau zu sehen.</p>' +
      '<p class="note" style="margin:6px 0 0">' + [avg(function (b) { return b.sleep && b.sleep.tot; }) ? 'Ø Schlafzeit ' + T.hm(avg(function (b) { return b.sleep && b.sleep.tot; })) : '', avg(function (b) { return b.sleep && (b.sleep.bed || b.sleep.tot + b.sleep.intr); }) ? 'Ø im Bett ' + T.hm(avg(function (b) { return b.sleep && (b.sleep.bed || b.sleep.tot + b.sleep.intr); })) : '', avg(function (b) { return b.sleep && b.sleep.score; }) ? 'Ø Schlafscore ' + r0(avg(function (b) { return b.sleep && b.sleep.score; })) : '', avg(function (b) { return b.nr && b.nr.hrv; }) ? 'Ø HRV ' + r0(avg(function (b) { return b.nr && b.nr.hrv; })) + ' ms' : '', avg(rp) ? 'Ø Ruhepuls ' + r0(avg(rp)) + ' bpm' : ''].filter(Boolean).join(' · ') + '</p>' +
      '<div class="tblw"><table class="tbl"><thead><tr><th>Nacht auf</th><th>Schlaf</th><th>Im Bett</th><th>Score</th><th>HRV</th><th>Ruhe-puls</th></tr></thead><tbody>' +
      have.slice().reverse().slice(0, 21).map(function (r) { var b = B(r), sl = b.sleep, h2 = T.hrvStatus(P, r.day); return '<tr data-a="bodysel" data-d="' + r.day + '"' + (r.day === bodySel ? ' class="sel"' : '') + '><td>' + esc(T.dayLabel(r.day)) + '</td><td>' + (sl ? esc(T.hm(sl.tot)) : '–') + '</td><td>' + (sl ? esc(T.hm(sl.bed || sl.tot + sl.intr)) : '–') + '</td><td>' + (sl && sl.score != null ? sl.score : '–') + '</td><td>' + (h2 ? '<span style="color:' + hrvDot(h2.st) + '">●</span> ' + h2.v : '–') + '</td><td>' + (rp(b) || '–') + '</td></tr>'; }).join('') + '</tbody></table></div></section>';
    var sb = B({ day: bodySel });
    out += '<section class="card" id="nightcard">' + nightHtml(bodySel, sb) + hrvHtml(bodySel, sb) + pulseDayHtml(bodySel, sb) + energyHtml(bodySel, sb) + '</section>';
    var tr = lineSvg(have, [{ n: 'Ruhepuls (tiefster Schlafpuls)', c: '#C24E4E', get: function (r) { return rp(B(r)); } }, { n: 'Ø Puls am Tag', c: '#5B8DB8', get: function (r) { return (B(r).hr || {}).avg; } }], 'Puls im Verlauf');
    if (tr) out += '<section class="card"><div class="eyebrow" style="margin-bottom:6px">Puls im Verlauf</div>' + tr + '<p class="note" style="margin:6px 0 0">Ein steigender Ruhepuls über mehrere Tage kann auf Müdigkeit, zu wenig Erholung, Hitze oder einen beginnenden Infekt hinweisen.</p></section>';
    var hv = lineSvg(have, [{ n: 'HRV (nächtlich, ms)', c: '#16836F', get: function (r) { return (B(r).nr || {}).hrv; } }], 'HRV im Verlauf');
    if (hv) out += '<section class="card"><div class="eyebrow" style="margin-bottom:6px">HRV im Verlauf</div>' + hv + '</section>';
    var le = T.lateEat(model(), rows);
    if (le.length >= 3) {
      var bk = T.lateBuckets(le).filter(function (x) { return x.n; }), f = function (v) { return v === null ? '–' : r0(v); };
      out += '<section class="card"><div class="eyebrow" style="margin-bottom:6px">Letzte Mahlzeit und Schlaf</div><p class="note" style="margin:0 0 8px">Schlaf der Nacht nach dem Essen, gruppiert nach der Uhrzeit der letzten Mahlzeit (ohne „Beim Training“). Mit wenigen Nächten ist das nur ein Hinweis, kein Beweis.</p>' +
        '<div class="tblw"><table class="tbl"><thead><tr><th>Letzte Mahlzeit</th><th>Nächte</th><th>Score</th><th>Tief min</th><th>Einschl. min</th><th>HRV</th><th>Puls 2 h</th></tr></thead><tbody>' + bk.map(function (b) { return '<tr><td>' + esc(b.label) + '</td><td>' + b.n + '</td><td>' + f(b.score) + '</td><td>' + f(b.deep) + '</td><td>' + f(b.lat) + '</td><td>' + f(b.hrv) + '</td><td>' + f(b.hr2) + '</td></tr>'; }).join('') + '</tbody></table></div></section>';
    }
    return out;
  }
  /* Profil: Polar-Karte */
  function polarCardHtml() {
    if (!SB.ready()) return '';
    var c = polCfg(), pp = S.profile.polar || {}, d = c.diag, on = polConnected();
    var h = '<section class="card form" id="polarcard"><div class="full eyebrow">Polar-Uhr</div>';
    h += '<p class="note full" style="margin:0">Schlaf, HRV und Tagespuls kommen über die Polar-Cloud (Flow) in die App. Bei Einheiten mit Pulsgurt wird der Puls des Gurts statt des Handgelenkpulses verwendet. Die Uhr muss dafür mit der Polar-Flow-App synchronisiert sein.</p>';
    if (!on) {
      h += (polGo ? '<a class="btn full" href="' + esc(polGo) + '" style="text-align:center;text-decoration:none">Zu Polar</a>' : '') + (S.auth ? '<button type="button" class="btn full" data-a="polconnect">Mit Polar verbinden</button>' : '<p class="note full">Zum Verbinden bitte oben anmelden.</p>');
      if (c.err) h += '<p class="note full scanner-error">' + esc(c.err) + '</p>';
    } else {
      h += '<p class="full" style="margin:0"><b>Verbunden</b>' + (c.last ? ' · zuletzt abgerufen ' + new Date(c.last).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '') + '</p>';
      if (c.err) h += '<p class="note full scanner-error">' + esc(c.err) + '</p>';
      h += '<button type="button" class="btn full" data-a="polsync">' + (polBusy ? 'Lade …' : 'Jetzt abrufen') + '</button><button type="button" class="btn ghost full" data-a="polreload">Alles neu laden (28 Tage)</button>';
      h += '<label class="f full" for="pol-rule">Puls in Einheiten<select id="pol-rule"><option value="auto"' + (!pp.rule || pp.rule === 'auto' ? ' selected' : '') + '>Gurt nutzen, wenn einer getragen wurde (empfohlen)</option><option value="always"' + (pp.rule === 'always' ? ' selected' : '') + '>Immer den Puls der Einheit nutzen</option><option value="off"' + (pp.rule === 'off' ? ' selected' : '') + '>Immer den Tagespuls der Uhr nutzen</option></select></label>';
      var kn = pp.kn || 0;
      h += '<label class="chk full"><input type="checkbox" id="pol-calib"' + (pp.calib === 'on' ? ' checked' : '') + '> Kalorienziel an meinen Puls anpassen</label><p class="note full" style="margin:0">' + (pp.k ? 'Nach ' + kn + ' Tagen (nur die Zeit außerhalb von Einheiten) liegt dein Alltagsverbrauch laut Puls und Schritten beim Faktor <b>' + de(pp.k, 2) + '</b> gegenüber der Standardschätzung. ' + (pp.calib === 'on' ? 'Dieser Faktor wird auf Grundumsatz mal Alltagsstufe angewendet (erlaubt: 0,70 bis 1,40).' : 'Eingeschaltet wird das Kalorienziel damit angepasst.') : 'Dafür braucht es mindestens 3 Tage mit Pulsdaten, ohne den heutigen (bisher ' + kn + '). Einheiten werden herausgerechnet.') + '</p>';
      if (d) h += '<details class="full"><summary class="note">Diagnose</summary><p class="note" style="margin:4px 0 0">Schlaf ' + d.sleep.ok + ' Tage, HRV ' + d.nr.ok + ', Aktivität ' + d.act.ok + ', Tagespuls ' + d.hr.ok + ', Einheiten ' + (d.ex && d.ex.ok ? 'ja' : 'keine') + '.' + ([].concat(d.sleep.err, d.nr.err, d.act.err, d.hr.err, (d.ex && d.ex.err) || []).slice(0, 4).map(function (x) { return ' Fehler ' + esc(String(x)); }).join('')) + '</p></details>';
      h += '<button type="button" class="btn ghost full" data-a="poldisc">Verbindung trennen</button>';
    }
    return h + '</section>';
  }

  function viewHeute() {
    var m = model(), rows = T.analyze(m, cur, T.addDays(cur, 1)), r = rows[0], t = r.t, st = r.st, nx = rows[1];
    var rem = t.c - r0(st.c), a = T.ampel(st), isToday = cur === T.today();
    var nowMin = isToday ? T.nowMinutes() : null;
    var h = dayNav() + bannerHtml() + syncStatus() + lvlCard();
    h += '<section class="card hero" aria-label="Carb-Ziel"><div class="eyebrow">' + esc(t.dayType) + ' · ' + String(t.gkg).replace('.', ',') + ' g/kg</div><div class="big">' + t.c + '<small>g Carbs</small></div>' +
      '<div class="sub">' + (rem >= 0 ? 'Noch ' + rem + ' g offen' : 'Ziel um ' + (-rem) + ' g überschritten') + '</div>' +
      '<div class="meta"><span>Ziel <b>' + t.kcal + ' kcal</b></span><span>Alltag <b>' + t.base + '</b></span><span>Training <b>' + t.trainKcal + '</b></span><span>Gegessen <b>' + r0(st.k) + '</b></span></div></section>';
    if (t.note) h += '<div class="alert">' + esc(t.note) + '</div>';
    h += energyCmpHtml(cur, r) + bodyCardHtml(cur);
    var fibNeed = Math.max(30, r0(14 * t.kcal / 1000));
    h += '<section class="card">' + macroRow('Kohlenhydrate', st.c, t.c, 'var(--carb)') + macroRow('Eiweiß', st.p, t.p, 'var(--prot)') + macroRow('Fett', st.f, t.f, 'var(--fat)') + macroRow('Ballaststoffe', st.fi, fibNeed, 'var(--accent)') +
      '<p class="note" style="margin:6px 0 0">Ballaststoffe: ' + r0(st.fi) + ' g gegessen, Richtwert ' + fibNeed + ' g (mindestens 30 g, bei hohem Kalorienziel 14 g je 1000 kcal). ' + (st.fi >= fibNeed ? 'Erreicht.' : 'Noch ' + (fibNeed - r0(st.fi)) + ' g offen.') + ' Vor und während harten Einheiten lieber wenig Ballaststoffe, dafür mehr über den Tag verteilt.</p></section>';
    h += '<section class="card"><div class="eyebrow" style="margin-bottom:8px">Makroverteilung · Soll &amp; Ist</div><div class="si">' +
      siCol('soll', 'Soll', '', t.c, t.p, t.f, '<li class="si-k"><span>Energie</span><b>' + t.kcal + ' kcal</b></li>', '', true) +
      siCol('ist', 'Ist', '', st.c, st.p, st.f, '<li class="si-k"><span>Energie</span><b>' + r0(st.k) + ' kcal</b></li>', r.n ? '' : 'Noch nichts gegessen', true) +
      '</div><p class="note" style="margin:8px 0 0">Anteile an den Kalorien: Carbs und Eiweiß 4 kcal je g, Fett 9 kcal je g.</p></section>';
    if (t.pct) h += '<p class="note">Makroverteilung: ' + t.pct.c + ' % Carbs · ' + t.pct.p + ' % Eiweiß · ' + t.pct.f + ' % Fett der Kalorien.</p>';
    h += '<section class="card"><div class="eyebrow" style="margin-bottom:6px">Essens-Timing · Soll &amp; Gegessen</div>' + T.dayChartHtml(r) + '</section>';
    if (cur <= T.today()) h += '<section class="card"><div class="eyebrow" style="margin-bottom:6px">Tagesauswertung</div>' + T.reviewHtml(T.dayReview(r, nowMin)) + '</section>';

    h += '<div class="sec-head"><h2>Training</h2><span class="note">' + (t.info.length ? t.trainCarbs + ' g Carbs rund ums Training' : 'Keine Einheit') + '</span></div>';
    if (!t.info.length) h += '<div class="card empty">Keine Einheit an diesem Tag. Im Reiter „Plan“ trägst du kommende Workouts mit Uhrzeit ein, die Einheiten aus intervals.icu kommen von selbst.</div>';
    t.info.forEach(function (x) {
      var s = x.s, done = s.src === 'act', canDone = !done && s.id && cur <= T.today();
      h += '<article class="card sess"><div class="sess-top"><div><div class="sess-title">' + esc(s.title || s.type) + '<span class="tag ' + (done ? 'done' : '') + '">' + (done ? 'absolviert' : 'geplant') + '</span>' + (T.isCommute(x) ? '<span class="tag">Pendelfahrt</span>' : '') + '</div>' +
        '<div class="sess-sub">' + (s.tm ? esc(s.tm) + ' Uhr · ' : '') + esc(s.type) + ' · ' + T.INT[s.lv] + ' · ' + s.min + ' min · ca. ' + r0(x.kcal) + ' kcal' + (x.tss ? ' · ' + r0(x.tss) + ' TSS' : '') + (done ? '' : ' (' + x.basis + ')') + '</div></div>' +
        (!done && s.id ? '<button class="x" data-a="delplan" data-id="' + s.id + '" aria-label="Einheit löschen">×</button>' : '') +
        (done && s.man ? '<button class="x" data-a="delact" data-id="' + esc(s.id) + '" aria-label="Eingetragene Einheit löschen">×</button>' : '') + '</div>' +
        (canDone ? doneForm(s.id, s.tm || (cur === T.today() ? nowHM() : ''), s.min) : '') + (!done && s.id ? planEditDetails(s.id) : '') + '</article>';
    });
    (r.sess.dropped || []).forEach(function (p) {
      h += '<article class="card sess"><div class="sess-top"><div><div class="sess-title">' + esc(p.title || p.type) + '<span class="tag">nicht eingetragen</span></div>' +
        '<div class="sess-sub">' + (p.tm ? esc(p.tm) + ' Uhr · ' : '') + esc(p.type) + ' · ' + p.min + ' min · geplant, aber nicht als absolviert markiert. Zählt nicht in den Bedarf.</div></div>' +
        '<button class="x" data-a="delplan" data-id="' + esc(p.id) + '" aria-label="Einheit löschen">×</button></div>' + doneForm(p.id, p.tm || '', p.min) + '</article>';
    });

    h += '<div class="sec-head"><h2>Mahlzeitenplan</h2><span class="note">' + r.mp.length + ' Punkte</span></div>' + T.pieLegend();
    if (r.mp.some(function (s) { return s.assumed; })) h += '<p class="note" style="margin:0">Für Einheiten ohne Uhrzeit nehme ich 17:00 an. Trage die Uhrzeit im Plan ein, dann passt sich alles an.</p>';
    h += mealToggleHtml();
    r.match.slots.forEach(function (ms) { h += slotHtml(ms, nowMin); });
    if (mealShow.ist) r.match.more.forEach(function (g) { h += moreSlotHtml(g); });
    if (mealShow.ist && !mealShow.soll && !r.n) h += '<div class="card empty">Noch nichts gegessen. Unter „Soll“ siehst du den Vorschlag, mit „Eintragen“ erfasst du Essen.</div>';
    if (mealShow.ist && r.match.extra.length) {
      h += '<section class="card"><div class="eyebrow">Zusätzlich gegessen</div>' + r.match.extra.map(function (e) { return '<div class="item"><span>' + esc(e.t || '') + ' ' + esc(e.name) + cookHtml(e) + '</span><span>' + r0(e.c) + ' C</span></div>'; }).join('') + '</section>';
    }

    h += noteHtml();

    var cols = Object.keys(st.cols);
    h += '<section class="card"><div class="eyebrow" style="margin-bottom:10px">Gemüse, Obst und Vitamine</div>' + macroRow('Gemüse', st.veg, T.GOALS.veg, 'var(--prot)') + macroRow('Obst', st.fruit, T.GOALS.fruit, 'var(--fat)') +
      '<div class="ampel">' + Object.keys(T.VITN).map(function (k) { return '<span class="pill ' + a.vit[k].lv + '"><i></i>' + esc(T.VITN[k]) + '</span>'; }).join('') + '</div>' +
      '<div class="dots">' + (cols.length ? cols.map(function (c) { return '<i class="c-' + c + '" title="' + T.COLN[c] + '"></i>'; }).join('') : '') + '<span>' + cols.length + ' von 6 Farben</span></div>' +
      '<p class="note">Einschätzung aus dem Logbuch: Grün heißt, dass reichlich Lebensmittel mit diesem Vitamin gegessen wurden. Kein Messwert.</p></section>';

    if (nx && nx.sess.length) {
      h += '<section class="card"><div class="eyebrow">Morgen</div><p style="margin:6px 0 0"><b>' + esc(nx.sess.map(function (s) { return (s.tm ? s.tm + ' ' : '') + (s.title || s.type); }).join(', ')) + '</b></p>' +
        '<p class="note">' + esc(nx.t.dayType) + ', Ziel ' + nx.t.c + ' g Carbs' + (nx.t.gkg >= 8 ? '. Heute Abend ausreichend Carbs essen.' : '.') + '</p></section>';
    }
    h += '<p class="note">Richtwerte für Ausdauersport nach gängigen Sporternährungs-Empfehlungen, keine medizinische Beratung.</p>';
    return h;
  }

  /* Geplante oder nachträglich eingetragene Einheit als absolviert speichern (landet in S.acts und wird mit Supabase gesichert) */
  function actFromItem(it, tm, min) {
    var info = T.sessInfo({ type: it.type, min: min, lv: it.lv, tss: it.tss, kj: it.kj, desc: it.descr, title: it.title }, S.profile), id = 'man_' + uid();
    return { id: id, ext: id, day: it.day, type: it.type, name: it.title || it.type, min: min, tm: tm || null,
      kcal: /^Schätzung/.test(info.basis) ? null : r0(info.kcal), load: info.tss ? r0(info.tss) : null, lv: info.lv, net: true, u: Date.now() };
  }
  function planEditHtml(id) {
    var p = S.plan.filter(function (x) { return x.id === id; })[0];
    if (!p) return '';
    var at = function (m) { return ' data-plan-id="' + esc(id) + '" data-plan-metric="' + m + '"'; };
    return '<div class="plan-edit"><label class="plan-metric">Datum<input type="date"' + at('day') + ' value="' + esc(p.day) + '"></label>' +
      '<label class="plan-metric">Uhrzeit<input type="time"' + at('tm') + ' value="' + esc(p.tm || '') + '"></label>' +
      '<label class="plan-metric">Dauer (min)<input type="number" inputmode="numeric" min="5" max="900" step="1"' + at('min') + ' value="' + (p.min || '') + '"></label>' +
      '<label class="plan-metric">Intensität<select' + at('lv') + '>' + [0, 1, 2].map(function (i) { return '<option value="' + i + '"' + ((+p.lv || 0) === i ? ' selected' : '') + '>' + T.INT[i] + '</option>'; }).join('') + '</select></label>' +
      '<label class="plan-metric">TSS<input type="number" inputmode="decimal" min="1" max="1000" step="1"' + at('tss') + ' placeholder="TSS" value="' + (p.tss ? esc(p.tss) : '') + '"></label>' +
      '<label class="plan-metric">kJ<input type="number" inputmode="decimal" min="1" max="10000" step="1"' + at('kj') + ' placeholder="kJ" value="' + (p.kj ? esc(p.kj) : '') + '"></label>' +
      '<span class="plan-metric-hint">Jede Änderung wird direkt gespeichert. Vorrang beim Energiebedarf: kJ, dann Beschreibung, dann TSS, dann Intensität. Intensität zählt nur, wenn TSS und Beschreibung fehlen. 1 kJ ≈ 1 kcal.</span></div>';
  }
  function planEditDetails(id) {
    return '<details class="plan-desc plan-editd" data-eid="' + esc(id) + '"' + (editOpen[id] ? ' open' : '') + '><summary>Anpassen: Uhrzeit, Dauer, TSS, kJ</summary>' + planEditHtml(id) + '</details>';
  }
  function libFind(title) {
    var t = String(title || '').trim().toLowerCase(); if (!t) return null;
    return (S.profile.lib || []).filter(function (x) { return x.title.trim().toLowerCase() === t; })[0] || null;
  }
  var PMODE_KEY = 'tankplan.planmode';
  var planPromptShow = false;
  var planMode = (function () { try { return localStorage.getItem(PMODE_KEY) === 'text' ? 'text' : 'fields'; } catch (e) { return 'fields'; } })();
  var planF = { type: 'Rad', min: '', w: '', tss: '', kj: '', lv: 'auto' };
  function planFieldItem() {
    var f = planF, min = Math.round(Number(f.min) || 0), w = Number(f.w) || 0, tss = Number(f.tss) || 0, kj = Number(f.kj) || 0, ftp = Number(S.profile.ftp) || 0, est = {};
    var inf = planTitle.trim() ? T.parseLine(planTitle, planDay) : null;
    var lv = f.lv === 'auto' ? (inf ? inf.lv : 1) : +f.lv;
    if (w > 0 && min > 0) {
      if (!kj && f.type === 'Rad') { kj = Math.round(w * min * 0.06); est.kj = true; }
      if (!tss && ftp > 0 && f.type === 'Rad') { tss = Math.round(min / 60 * Math.pow(w / ftp, 2) * 100); est.tss = true; }
    }
    return { day: planDay, title: planTitle.trim(), type: f.type, min: min, minGiven: min > 0, lv: lv, tm: planTime || null, tss: tss || null, kj: kj || null, w: w, est: est };
  }
  function planInputs() {
    if (planMode === 'fields') return Number(planF.min) > 0 ? [{ x: planFieldItem(), l: '' }] : [];
    return planText.split('\n').map(function (l) { return { x: T.parseLine(l, planDay), l: l }; });
  }
  function planFieldsHtml() {
    var types = ['Rad', 'Laufen', 'Schwimmen', 'Kraft', 'Sonstiges'], lvs = [['auto', 'Automatisch'], ['0', 'Locker'], ['1', 'Mittel'], ['2', 'Hart']];
    return '<label class="f" for="pf-min">Dauer (min)<input id="pf-min" type="number" inputmode="numeric" min="1" max="1000" placeholder="z. B. 120" value="' + esc(planF.min) + '"></label>' +
      '<label class="f" for="pf-w">Ø Watt<input id="pf-w" type="number" inputmode="numeric" min="0" max="2000" placeholder="optional" value="' + esc(planF.w) + '"></label>' +
      '<label class="f" for="pf-tss">TSS<input id="pf-tss" type="number" inputmode="numeric" min="0" max="1000" placeholder="optional" value="' + esc(planF.tss) + '"></label>' +
      '<label class="f" for="pf-kj">kJ<input id="pf-kj" type="number" inputmode="numeric" min="0" max="10000" placeholder="optional" value="' + esc(planF.kj) + '"></label>' +
      '<label class="f" for="pf-type">Sportart<select id="pf-type">' + types.map(function (t) { return '<option' + (planF.type === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></label>' +
      '<label class="f" for="pf-lv">Intensität<select id="pf-lv">' + lvs.map(function (x) { return '<option value="' + x[0] + '"' + (String(planF.lv) === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label>' +
      '<p class="note full" style="margin:0">Alles außer der Dauer ist optional. TSS steuert die Intensität, kJ den Energieverbrauch. Ohne kJ rechne ich aus Ø Watt × Dauer, ohne TSS (mit FTP im Profil) aus Ø Watt und FTP. Ohne Angaben schätzt Tankplan aus Intensität und Gewicht.</p>';
  }
  function effDesc() { var l = libFind(planTitle); return planDesc.trim() || (l ? l.descr : ''); }
  function libSave(title, descr, type, update) {
    var l = libFind(title);
    if (l) { if (!update) return false; l.descr = descr; l.type = type || l.type; l.u = Date.now(); }
    else S.profile.lib.push({ id: uid(), title: title.trim(), descr: descr, type: type || 'Rad', u: Date.now() });
    S.profileU = Date.now(); return true;
  }
  function libOptions() {
    return '<option value="">Vorlage aus Bibliothek wählen …</option>' + S.profile.lib.slice().sort(function (a, b) { return a.title.localeCompare(b.title, 'de'); }).map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (libFind(planTitle) && libFind(planTitle).id === x.id ? ' selected' : '') + '>' + esc(x.title) + '</option>';
    }).join('');
  }
  function descSummary(d) {
    if (!d) return '';
    var z = d.zmin.map(function (m, i) { return m >= 0.5 ? 'Z' + (i + 1) + ' ' + r0(m) + ' min' : ''; }).filter(Boolean).join(', ');
    return 'Beschreibung erkannt: ' + d.steps + ' Abschnitte, ' + r0(d.min) + ' min, ' + r0(d.kj) + ' kJ (≈ ' + r0(d.kj) + ' kcal), Ø ' + r0(d.avg) + ' W, NP ' + r0(d.np) + ' W' +
      (d.hasFtp ? ', IF ' + d.ifactor.toFixed(2) + ', ' + r0(d.tss) + ' TSS' + (z ? '. Zonen: ' + z : '') : '. Mit FTP im Profil kommen IF, TSS und Zonen dazu.') + (d.warn.length ? ' (' + d.warn.join('; ') + ')' : '');
  }
  function planPreview() {
    var lines = planMode === 'fields' ? (Number(planF.min) > 0 ? [planFieldItem()] : []) : planText.split('\n').map(function (l) { return T.parseLine(l, planDay); }).filter(Boolean);
    var ed = effDesc(), dsc = ed ? T.parseWorkoutText(ed, S.profile) : null, lb = libFind(planTitle);
    var dhtml = ed ? ((lb && !planDesc.trim() ? 'Vorlage „' + esc(lb.title) + '“ gefunden. ' : '') + (planTitle.trim() && !lb && planDesc.trim() ? 'Neuer Titel, wird in der Bibliothek gespeichert. ' : '') + (lb && planDesc.trim() && planDesc.trim() !== lb.descr.trim() && !planUpd ? 'Die Beschreibung weicht von der Vorlage ab und wird nicht überschrieben (Haken „Vorlage aktualisieren“ setzen, oder neuen Titel wählen). ' : '') + (dsc ? esc(descSummary(dsc)) + (lines.length ? '<br>' : '') : 'In der Beschreibung habe ich keine Abschnitte mit Watt-Angabe gefunden (erwartet: „10 min @ 150-180 W“).' + (lines.length ? '<br>' : ''))) : '';
    if (!lines.length && dhtml) return dhtml + '<br>Wird eingetragen für ' + esc(T.dayLabel(planDay)) + (planTime ? ', ' + esc(planTime) + ' Uhr' : ', ohne Uhrzeit') + '.';
    if (!lines.length && planMode === 'fields') return 'Trage mindestens die Dauer ein. Datum und Uhrzeit stehen oben.';
    if (!lines.length) return 'Pro Zeile: Sportart und Dauer; optional TSS und kJ, z. B. „Morgen 17:30 Rad Intervalle 75 min 90 TSS 650 kJ“. TSS steuert die Intensität; kJ prognostiziert den Energieverbrauch (Faustregel: 1 kJ ≈ 1 kcal).';
    return dhtml + lines.map(function (x) {
      if (x.rest) return esc(T.dayLabel(x.day)) + ': Ruhetag';
      var tssIntensity = x.tss ? T.intensityFromTss(x.tss, x.min) : null;
      var details = tssIntensity ? ', ' + x.tss + ' TSS · IF ' + tssIntensity.factor.toFixed(2) + ' · ' + T.INT[tssIntensity.lv] : ', ' + T.INT[x.lv];
      if (x.kj) details += ' · ' + x.kj + ' kJ ≈ ' + r0(x.kj) + ' kcal' + (x.est && x.est.kj ? ' (aus Ø Watt)' : '');
      if (x.est && x.est.tss) details += ' · TSS aus Ø Watt und FTP geschätzt';
      return esc(T.dayLabel(x.day)) + ': ' + ((x.tm || planTime) ? esc(x.tm || planTime) + ' Uhr, ' : 'keine Uhrzeit, ') + x.type + ', ' + x.min + ' min' + details;
    }).join('<br>');
  }
  function viewPlan() {
    var m = model(), tdy = T.today(), rows = T.analyze(m, tdy, T.addDays(tdy, 9));
    var h = '<div class="top"><div><div class="brand">Plan</div><div class="date">Kommende Workouts</div></div></div>' + bannerHtml();
    h += '<form class="card form" id="planform"><div class="full eyebrow">Workouts eintragen</div>' +
      '<div class="full"><div class="seg" role="group" aria-label="Art der Eingabe">' + [['fields', 'Einzelfelder'], ['text', 'Textfeld']].map(function (x) { return '<button type="button" data-a="planmode" data-v="' + x[0] + '" aria-pressed="' + (planMode === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div></div>' +
      '<label class="f" for="plandate">Datum' + (planMode === 'fields' ? '' : ', wenn nichts in der Zeile steht') + '<input id="plandate" type="date" value="' + planDay + '"></label>' +
      '<label class="f" for="plantime">Uhrzeit' + (planMode === 'fields' ? '' : ', wenn nichts in der Zeile steht') + '<input id="plantime" type="time" value="' + esc(planTime) + '"></label>' + (planMode === 'fields' ? planFieldsHtml() : '') +
      '<label class="f full" for="planlib">Einheit aus Bibliothek<select id="planlib">' + libOptions() + '</select></label>' +
      '<label class="f full" for="plantitle">Titel der Einheit<input id="plantitle" type="text" maxlength="80" autocomplete="off" placeholder="z. B. LIT 2h oder 30/30" value="' + esc(planTitle) + '"></label>' +
      (planMode === 'text' ? '<label class="f full" for="plantext">Tag, Uhrzeit, Dauer (eine Zeile pro Einheit)<textarea id="plantext" rows="2" placeholder="morgen 17:30 120 min&#10;Sa 9 Uhr 90 min&#10;(ohne Titel: Rad Intervalle 75 min 90 TSS 650 kJ)">' + esc(planText) + '</textarea></label>' + '<div class="full"><button type="button" class="btn ghost sm" data-a="plancopy">KI-Anweisung für den Screenshot kopieren</button></div>' + (planPromptShow ? '<label class="f full" for="planprompt">Zum Kopieren markieren und in die KI einfügen<textarea id="planprompt" rows="6" readonly>' + esc(PLAN_PROMPT) + '</textarea></label>' : '') : '') +
      '<label class="f full" for="plandesc">TP-Beschreibung (Schritte aus TrainingPeaks). Bei gewählter Vorlage vorausgefüllt und änderbar, zum Beispiel „Repeat 8 times“ auf 10<textarea id="plandesc" placeholder="Warm up 15 min @ 150-180 W&#10;Repeat 8 times&#10;Hard 30 sec @ 360-435 W&#10;Easy 30 sec @ 150-180 W&#10;Cool Down 7 min @ 120-180 W">' + esc(planDesc) + '</textarea></label>' +
      '<label class="chk full"><input type="checkbox" id="planupd"' + (planUpd ? ' checked' : '') + '> Vorlage mit dieser Beschreibung aktualisieren</label>' +
      '<label class="chk full"><input type="checkbox" id="plandone"' + (planDone ? ' checked' : '') + '> Bereits absolviert (nachträglich eintragen, z. B. „gestern Stabi 50 min“)</label>' +
      '<div class="full note" id="planprev">' + planPreview() + '</div><button class="btn full" type="submit">' + (planDone ? 'Als absolviert eintragen' : 'Hinzufügen') + '</button></form>';
    if (S.profile.lib.length) {
      h += '<details class="card"><summary><b>Bibliothek (' + S.profile.lib.length + ')</b></summary>' + S.profile.lib.slice().sort(function (a, b) { return a.title.localeCompare(b.title, 'de'); }).map(function (x) {
        var pd = T.parseWorkoutText(x.descr, S.profile);
        return '<div class="item"><span>' + esc(x.title) + (pd ? ' · ' + r0(pd.min) + ' min · ' + r0(pd.kj) + ' kJ' : '') + '</span><span><button class="chip" data-a="libload" data-id="' + esc(x.id) + '">Laden</button> <button class="x" data-a="libdel" data-id="' + esc(x.id) + '" aria-label="Vorlage löschen">×</button></span></div>';
      }).join('') + '</details>';
    }
    h += '<section class="card"><div class="eyebrow" style="margin-bottom:4px">Nächste 10 Tage</div>';
    rows.forEach(function (r) {
      h += '<div class="planday"><div class="h"><div>' + esc(T.dayLabel(r.day)) + '</div><span>' + r.t.c + ' g Carbs · ' + esc(r.t.dayType) + '</span></div>';
      if (!r.sess.length) h += '<div class="note">Keine Einheit</div>';
      r.sess.forEach(function (s) {
        var si = T.sessInfo(s, m.profile), ti = s.tss ? T.intensityFromTss(s.tss, s.min) : null;
        var summary = s.min + ' min · ' + T.INT[si.lv] + (si.tss ? ' · ' + r0(si.tss) + ' TSS' : '') + (si.ifactor ? ' · IF ' + si.ifactor.toFixed(2) : '') + ' · ca. ' + r0(si.kcal) + ' kcal (' + si.basis + ')';
        var displayTitle = (s.title || s.type).replace(/\b\d+(?:[.,]\d+)?\s*(?:min|minuten|h|std|stunden?)\b/ig, ' ').replace(/\s{2,}/g, ' ').trim() || s.type;
        h += '<div class="plan-workout"><div class="plan-workout-head"><span class="plan-workout-name">' + (s.tm ? esc(s.tm) + ' · ' : '') + esc(displayTitle) + '<span class="tag ' + (s.src === 'act' ? 'done' : '') + '">' + (s.src === 'act' ? 'absolviert' : 'geplant') + '</span></span>' +
          (s.src === 'plan' ? '<button class="x" data-a="delplan" data-id="' + esc(s.id) + '" aria-label="Löschen">×</button>' : '') + (s.man ? '<button class="x" data-a="delact" data-id="' + esc(s.id) + '" aria-label="Eingetragene Einheit löschen">×</button>' : '') + '<span class="plan-workout-summary">' + summary + '</span></div>';
        if (s.src === 'plan') h += planEditDetails(s.id);
        if (s.src === 'plan') h += '<details class="plan-desc"><summary>TP-Beschreibung' + (s.desc ? ' (hinterlegt)' : ' hinzufügen') + '</summary><textarea data-plan-id="' + esc(s.id) + '" data-plan-metric="desc" rows="5" aria-label="TP-Beschreibung" placeholder="Beschreibung aus TrainingPeaks einfügen">' + esc(s.desc || '') + '</textarea>' + (si.desc ? '<div class="note">' + esc(descSummary(si.desc)) + '</div>' : '') + '</details>';
        if (s.src === 'plan' && r.day === tdy) h += doneForm(s.id, s.tm || nowHM(), s.min);
        h += '</div>';
      });
      h += '</div>';
    });
    return h + '</section>';
  }

  /* v40: gespeicherte Mahlzeit mit Portion: Zutaten sind auf EINE Portion umgerechnet (por.g Gramm) */
  function scaleSetItems(items, f) {
    return items.map(function (i) { var o = Object.assign({}, i); ['g', 'kcal', 'c', 'p', 'f', 'fi'].forEach(function (k) { o[k] = Math.round((i[k] || 0) * f * 1000) / 1000; }); return o; });
  }
  function setAsFood(st) {
    var t = { g: 0, k: 0, c: 0, p: 0, f: 0, fi: 0 };
    st.items.forEach(function (i) { t.g += i.g || 0; t.k += i.kcal || 0; t.c += i.c || 0; t.p += i.p || 0; t.f += i.f || 0; t.fi += i.fi || 0; });
    var x = t.g > 0 ? 100 / t.g : 0;
    return { id: 'set_' + st.id, set: st.id, n: st.title, k: t.k * x, c: t.c * x, p: t.p * x, f: t.f * x, fi: t.fi * x, gr: '', co: '', v: '', pn: 'Portion', pg: st.por.g };
  }
  function setsHtml() {
    var sets = S.profile.sets || [], t = q.trim().toLowerCase();
    var list = sets.filter(function (x) { return !t || x.title.toLowerCase().indexOf(t) >= 0; });
    if (!list.length) return '';
    return '<div class="eyebrow" style="margin:10px 0 4px">Gespeicherte Mahlzeiten</div><div class="res">' + list.map(function (x) {
      var k = 0, c = 0; x.items.forEach(function (i) { k += i.kcal; c += i.c; });
      return '<button data-a="addset" data-id="' + esc(x.id) + '">' + esc(x.title) + '<span>' + (x.por ? '1 Portion = ' + r0(x.por.g) + ' g · ' : '') + r0(k) + ' kcal · ' + r0(c) + ' C' + (x.por ? '' : ' · ' + x.items.length + ' Zutaten') + '</span></button>';
    }).join('') + '</div>';
  }
  function dishHtml() {
    var I = window.IMBISS; if (!I) return '';
    var toks = T.norm(q).split(/\s+/).filter(Boolean), ds = I.dishes.filter(function (d) {
      var h = T.norm(d.n + ' ' + d.kw); return toks.every(function (t) { return h.indexOf(t) >= 0; });
    });
    if (!ds.length) return '';
    var btns = '<div class="res">' + ds.map(function (d) { return '<button data-a="dish" data-id="' + d.id + '">' + esc(d.n) + '<span>Größe und Soße wählen</span></button>'; }).join('') + '</div>';
    if (toks.length) return '<div class="eyebrow" style="margin:10px 0 4px">Imbiss und Fast Food</div>' + btns;
    return '<details class="dishbox"' + (dishOpen ? ' open' : '') + '><summary>Restaurant, Imbiss und Fast Food<span>Döner, Pizza, Burger, Pasta … · ' + ds.length + ' Gerichte mit Größe und Soße zur Auswahl</span></summary>' + btns + '</details>';
  }
  function dishSelHtml() {
    var I = window.IMBISS, d = null, o = sel.dish.o; I.dishes.forEach(function (x) { if (x.id === sel.dish.id) d = x; });
    if (!d) return '';
    return '<div class="form" style="margin-top:10px">' + d.opts.map(function (x) {
      return '<label class="f" for="do-' + x.id + '">' + esc(x.l) + '<select id="do-' + x.id + '" class="dsel" data-o="' + x.id + '">' + x.c.map(function (c) { return '<option value="' + esc(c[0]) + '"' + (String(o[x.id]) === String(c[0]) ? ' selected' : '') + '>' + esc(c[1]) + '</option>'; }).join('') + '</select></label>';
    }).join('') + '</div><div class="note" style="margin-top:8px">Gesamtgewicht ca. ' + r0(sel.pg) + ' g. Richtwerte aus Durchschnittsportionen, Imbisse und Pizzerien weichen im Einzelfall ab, am stärksten bei Soßen (Imbiss-Soßen liegen je nach Rezept zwischen etwa 80 und 330 kcal je 100 g). Die Menge kannst du nach dem Hinzufügen unter „Bearbeiten“ anpassen.</div>';
  }
  function resultsHtml() {
    var list = q.trim() ? T.searchFoods(allFoods(), q, 25) : recents();
    var sh = setsHtml() + dishHtml();
    if (!list.length) return sh + (q.trim() ? (sh ? '' : '<div class="empty">Im eigenen Bestand nichts gefunden. Suche unten in Open Food Facts, lege das Lebensmittel selbst an oder scanne den Strichcode.</div>') + offHtml() : '');
    var head = q.trim() ? (sh ? '<div class="eyebrow" style="margin:10px 0 4px">Lebensmittel</div>' : '') : '<div class="eyebrow" style="margin:10px 0 4px">Zuletzt gegessen</div>';
    return sh + head + '<div class="res">' + list.map(function (f) {
      return '<button data-a="pick" data-n="' + esc(f.n) + '">' + esc(f.n) + '<span>' + r0(f.k) + ' kcal · ' + de(f.c, 1) + ' C' + (f.sh ? ' · geteilt' : '') + '</span></button>';
    }).join('') + '</div>' + (q.trim() ? offHtml() : '');
  }
  function selPreview() {
    if (!sel) return '';
    var m = T.mealFrom(sel, selG || 0, cur);
    return '= ' + r0(m.kcal) + ' kcal · ' + de(m.c, 1) + ' g Carbs · ' + de(m.p, 1) + ' g Eiweiß · ' + de(m.f, 1) + ' g Fett · ' + de(m.fi || 0, 1) + ' g Ballaststoffe';
  }
  function barcodeCard() {
    var h = '<section class="card barcode-card"><div class="sec-head"><div><div class="eyebrow">Produkt hinzufügen</div><h2>Strichcode scannen</h2></div><span class="barcode-type">EAN / UPC</span></div>';
    h += '<p class="note">Richte die Kamera auf den Barcode. Tankplan sucht das Produkt und übernimmt die Nährwerte aus Open Food Facts.</p>';
    if (barcode.active) {
      h += '<div class="scanner-shell"><div id="barcode-reader" aria-label="Kameravorschau für den Strichcode"></div></div>' +
        '<p class="note scanner-status" id="barcodemsg" role="status">' + esc(barcode.msg || 'Kamera wird geöffnet …') + '</p>' +
        '<button class="btn ghost" data-a="barcodeStop">Scanner schließen</button>';
    } else if (barcode.busy) {
      h += '<p class="note scanner-status" role="status">' + esc(barcode.msg || 'Produkt wird gesucht …') + '</p>';
    } else {
      h += '<button class="btn barcode-start" data-a="barcodeStart">Barcode mit Kamera scannen</button>' +
        '<p class="note">Benötigt Internet und Kamerazugriff. Die Kamera funktioniert nur über eine HTTPS-Adresse, was bei GitHub Pages der Fall ist.</p>';
    }
    if (eanMsg) h += '<p class="note scanner-error" role="status">' + esc(eanMsg) + '</p>';
    return h + '</section>';
  }

  /* ---------- Essen: Übersicht der Mahlzeiten ---------- */
  function shortFood(m) {
    var n = String(m.name || '').split(/[,(\-–\/|]/)[0].trim();
    if (n.length > 18) n = n.slice(0, 17).trim() + '.';
    return n + ' ' + r0(m.g) + ' g' + (m.cook === 'g' ? ' gegart' : '');
  }
  function foodsShort(it) {
    var l = it.slice(0, 4).map(shortFood).join(' · ');
    return l + (it.length > 4 ? ' · +' + (it.length - 4) : '');
  }
  function mealRows(r) {
    var rows = [], cnt = {}, seen = {};
    r.match.slots.forEach(function (ms) { cnt[ms.s.label] = (cnt[ms.s.label] || 0) + 1; });
    r.match.slots.forEach(function (ms) {
      var key = ms.s.kind + '#' + (ms.inst || 1);
      seen[key] = 1;
      rows.push({ key: key, kind: ms.s.kind, inst: ms.inst || 1, label: ms.s.label + (cnt[ms.s.label] > 1 ? ' ' + ms.inst : ''), time: ms.s.time, at: ms.s.at, items: ms.items, plan: ms.s });
    });
    r.match.more.forEach(function (g) {
      seen[g.key] = 1;
      rows.push({ key: g.key, kind: g.kind, inst: g.inst, label: g.label, time: g.time, at: g.at, items: g.items, more: true });
    });
    pending = pending.filter(function (x) { return x.day === cur && !seen[x.kind + '#' + x.inst]; });
    pending.forEach(function (x) {
      rows.push({ key: x.kind + '#' + x.inst, kind: x.kind, inst: x.inst, label: T.slotLabel(x.kind, x.inst), time: x.time, at: T.tmin(x.time), items: [], pend: true });
    });
    rows.forEach(function (x) { if (x.at === null || x.at === undefined) x.at = 9999; });
    rows.sort(function (a, b) { return a.at - b.at; });
    return rows;
  }
  function rowEditHtml(it, key, r) {
    var ids = it.map(function (x) { return x.id; }).join(',');
    return '<div class="medit"><div class="d2"><input type="time" class="etime" data-mids="' + ids + '" value="' + esc(firstTime(it)) + '" aria-label="Uhrzeit der Mahlzeit"><select class="ekind" data-mids="' + ids + '" aria-label="Mahlzeit">' + slotOptions(key, r) + '</select></div>' +
      '<div class="d2"><button class="chip" data-a="saveset" data-ids="' + ids + '">Als Mahlzeit speichern</button></div><div class="items">' +
      it.map(function (m) {
        return '<div class="item ed"><span class="iname">' + esc(m.name) + (isVO(m.grp) ? ' <button type="button" class="chip cookbtn' + (m.cook === 'g' ? ' on' : '') + '" data-a="togcook" data-id="' + m.id + '" aria-pressed="' + (m.cook === 'g') + '" aria-label="' + esc(m.name) + ' gegart">gegart</button>' : '') + '</span><span class="ictl"><input class="eg" type="number" inputmode="decimal" min="1" max="5000" step="1" data-mgram="' + m.id + '" value="' + r0(m.g) + '" aria-label="Menge in Gramm für ' + esc(m.name) + '"> g · <select class="ekind mv" data-mid1="' + m.id + '" aria-label="Zu anderer Mahlzeit verschieben">' + slotOptions(r.match.keyOf[m.id] || key, r) + '</select></span><span>' + r0(m.c) + ' C <button class="x" data-a="delmeal" data-id="' + m.id + '" aria-label="Eintrag löschen">×</button></span></div>';
      }).join('') + '</div></div>';
  }
  function addPanelHtml() {
    var h = '<div class="mpanel"><div class="form"><label class="f" for="ctime">Uhrzeit<input id="ctime" type="time" value="' + esc(ctx.time) + '"></label></div>';
    h += '<label class="f" for="q">Lebensmittel suchen<input id="q" type="search" placeholder="z. B. Haferflocken" value="' + esc(q) + '" autocomplete="off"></label><div id="res">' + resultsHtml() + '</div>';
    if (sel) {
      if (sel.dish) h += '<section class="card sel" id="selcard"><b>' + esc(sel.n) + '</b>' + dishSelHtml() +
        '<div class="note" id="selprev">' + selPreview() + '</div><div style="display:flex;gap:8px;margin-top:10px"><button class="btn" data-a="addmeal">Zu ' + esc(T.slotLabel(ctx.kind, ctx.inst)) + ' hinzufügen</button><button class="btn ghost" data-a="cancelsel">Abbrechen</button></div></section>';
      else h += '<section class="card sel" id="selcard"><b>' + esc(sel.n) + '</b><div class="note">' + r0(sel.k) + ' kcal · ' + de(sel.c, 1) + ' C · ' + de(sel.p, 1) + ' P · ' + de(sel.f, 1) + ' F · ' + de(sel.fi || 0, 1) + ' Ballaststoffe je 100 g</div>' +
        '<div class="form" style="margin-top:10px"><label class="f" for="g">Menge in g<input id="g" type="number" inputmode="decimal" min="1" value="' + selG + '"></label>' +
        (S.custom.some(function (x) { return x.id === sel.id; }) ? '<label class="f" for="sel-fi">Ballaststoffe je 100 g' + (sel.fiMiss ? ' (fehlt bei Open Food Facts, bitte ergänzen)' : '') + '<input id="sel-fi" type="number" inputmode="decimal" min="0" step="0.1" value="' + (sel.fi || 0) + '"></label>' : '') +
        (S.custom.some(function (x) { return x.id === sel.id; }) ? '<label class="f" for="sel-gr">Zählt als<select id="sel-gr"><option value=""' + (sel.gr ? '' : ' selected') + '>Sonstiges</option><option value="G"' + (sel.gr === 'G' ? ' selected' : '') + '>Gemüse</option><option value="O"' + (sel.gr === 'O' ? ' selected' : '') + '>Obst</option></select></label>' : '') +
        '<div class="chips" style="align-self:end"><button class="chip" data-a="portion" data-m="0.5">½ ' + esc(sel.pn) + '</button><button class="chip" data-a="portion" data-m="1">1 ' + esc(sel.pn) + ' (' + sel.pg + ' g)</button><button class="chip" data-a="portion" data-m="2">2×</button></div>' +
        (isVO(sel.gr) ? '<div class="full"><div class="eyebrow" style="margin-bottom:6px">Zubereitung</div><div class="chips" role="group" aria-label="Zubereitung"><button type="button" class="chip' + (selCook ? '' : ' on') + '" data-a="cook" data-v="" aria-pressed="' + !selCook + '">roh</button><button type="button" class="chip' + (selCook ? ' on' : '') + '" data-a="cook" data-v="g" aria-pressed="' + selCook + '">gegart / gekocht</button></div></div>' : '') + '</div>' +
        '<div class="note" id="selprev">' + selPreview() + '</div><div style="display:flex;gap:8px;margin-top:10px"><button class="btn" data-a="addmeal">Zu ' + esc(T.slotLabel(ctx.kind, ctx.inst)) + ' hinzufügen</button><button class="btn ghost" data-a="cancelsel">Abbrechen</button></div></section>';
    }
    if ((S.profile.sets || []).length) h += '<details class="card"><summary><b>Gespeicherte Mahlzeiten verwalten</b></summary>' + S.profile.sets.map(function (x) { return '<div class="item"><span>' + esc(x.title) + (x.por ? ' · 1 Portion = ' + r0(x.por.g) + ' g' : '') + ' · ' + x.items.map(function (i) { return esc(i.name) + ' ' + de(i.g, i.g < 10 ? 1 : 0) + ' g'; }).join(', ') + '</span><button class="chip" data-a="setpor" data-id="' + esc(x.id) + '">Portion</button><button class="x" data-a="delset" data-id="' + esc(x.id) + '" aria-label="Mahlzeit löschen">×</button></div>'; }).join('') + '</details>';
    h += barcodeCard();
    h += '<details class="card"><summary><b>Eigenes Lebensmittel anlegen</b></summary><form class="form" id="customform" style="margin-top:12px">' +
      '<label class="f full" for="c-n">Name<input id="c-n" type="text" required maxlength="60"></label>' +
      '<label class="f" for="c-k">kcal je 100 g<input id="c-k" type="number" inputmode="decimal" min="0" step="any" value="0"></label><label class="f" for="c-c">Carbs je 100 g<input id="c-c" type="number" inputmode="decimal" min="0" step="any" value="0"></label>' +
      '<label class="f" for="c-p">Eiweiß je 100 g<input id="c-p" type="number" inputmode="decimal" min="0" step="any" value="0"></label><label class="f" for="c-f">Fett je 100 g<input id="c-f" type="number" inputmode="decimal" min="0" step="any" value="0"></label>' +
      '<label class="f" for="c-fi">Ballaststoffe je 100 g<input id="c-fi" type="number" inputmode="decimal" min="0" step="0.1" value="0"></label>' +
      '<label class="f full" for="c-g">Zählt als<select id="c-g"><option value="auto">Automatisch (nach dem Namen)</option><option value="">Sonstiges</option><option value="G">Gemüse</option><option value="O">Obst</option></select></label>' +
      '<button class="btn full" type="submit">Speichern und auswählen</button></form></details></div>';
    return h;
  }
  function mealRowHtml(x, r) {
    var open = openKey === x.key, it = x.items, h = '';
    var rid = 'row-' + x.key.replace('#', '-');
    h += '<article class="card eat' + (open ? ' open' : '') + '" id="' + rid + '"><div class="eat-head"><div class="eat-main"><div class="slot-line">' + (it.length ? '<button type="button" class="exp" data-a="expmeal" data-key="' + esc(x.key) + '" aria-label="' + esc(x.label) + ' als Grafik exportieren" title="Als Grafik exportieren"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3"/><path d="M7.5 7.5 12 3l4.5 4.5"/><path d="M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg></button>' : '') + '<div class="slot-title">' + esc(x.label) + '</div></div><div class="eat-time">' + esc(x.time || '') + (x.plan && x.plan.c > 0 && !it.length ? ' · Ziel ca. ' + r0(x.plan.c) + ' g Carbs' : '') + '</div></div>' +
      (x.pend && !open ? '<button class="x" data-a="nmdrop" data-key="' + esc(x.key) + '" aria-label="Mahlzeit entfernen">×</button>' : '') +
      ((x.plan && !x.pend && (SPLIT_KEYS.indexOf(x.kind) >= 0 || x.plan.pid)) || (!x.plan && !x.pend && x.items.length && SPLIT_KEYS.indexOf(x.kind) >= 0) ? '<button type="button" class="dots" data-a="rowmenu" data-key="' + esc(x.key) + '" aria-haspopup="dialog" aria-label="Weitere Optionen für ' + esc(x.label) + '" title="Weitere Optionen"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>' : '') + '<button class="plus' + (open ? ' on' : '') + '" data-a="openmeal" data-k="' + x.kind + '" data-n="' + x.inst + '" data-tm="' + esc(x.time || '') + '" aria-expanded="' + open + '" aria-label="' + (open ? 'Schließen' : 'Zu ' + esc(x.label) + ' hinzufügen') + '">' + (open ? '–' : '+') + '</button></div>';
    if (it.length) {
      var e = sumMacros(it), kc = 4 * e.c + 4 * e.p + 9 * e.f;
      h += '<div class="eat-sum"><div class="eat-macros"><span class="c">' + r0(e.c) + ' C</span><span class="p">' + r0(e.p) + ' P</span><span class="f">' + r0(e.f) + ' F</span><span class="k">' + r0(kc) + ' kcal</span></div><div class="eat-foods">' + esc(foodsShort(it)) + '</div>' +
        '<div><button class="chip" data-a="editrow" data-key="' + esc(x.key) + '" aria-expanded="' + !!editRow[x.key] + '">' + (editRow[x.key] ? 'Zuklappen' : 'Bearbeiten') + '</button></div></div>';
      if (editRow[x.key]) h += rowEditHtml(it, x.key, r);
    }
    if (open) h += addPanelHtml();
    return h + '</article>';
  }
  function newMealHtml() {
    if (!nmForm) return '<button class="btn addbig" data-a="nmopen">Mahlzeit hinzufügen</button><button class="btn ghost addbig planbtn" data-a="pmopen">Mahlzeit planen</button>';
    var chips = KIND_ORDER.map(function (k) { return '<button class="chip' + (nmForm.kind === k ? ' on' : '') + '" data-a="nmkind" data-k="' + k + '" aria-pressed="' + (nmForm.kind === k) + '">' + esc(T.KINDS[k]) + '</button>'; }).join('');
    return '<section class="card nmform"><div class="eyebrow">Mahlzeit hinzufügen</div><div class="chips" role="group" aria-label="Art der Mahlzeit">' + chips + '</div>' +
      '<div class="form"><label class="f" for="nm-time">Uhrzeit<input id="nm-time" type="time" value="' + esc(nmForm.time) + '"></label></div>' +
      '<div style="display:flex;gap:8px"><button class="btn" data-a="nmadd">In Übersicht einfügen</button><button class="btn ghost" data-a="nmcancel">Abbrechen</button></div></section>';
  }
  function viewLog() {
    ctxInit(false);
    if (openKey && ctxSlot() !== openKey) pickCtx(T.slotKind(openKey), T.slotInst(openKey), '');
    var r = T.analyze(model(), cur, cur)[0];
    var h = dayNav() + bannerHtml();
    h += '<div class="sec-head"><h2>Essen</h2><span class="note">' + r0(r.st.c) + ' von ' + r.t.c + ' g Carbs</span></div>';
    mealRows(r).forEach(function (x) { h += mealRowHtml(x, r); });
    if (r.match.extra.length) {
      var ex = r.match.extra;
      h += '<article class="card eat"><div class="eat-head"><div class="eat-main"><div class="slot-title">Nicht zugeordnet</div><div class="eat-time">Bitte einer Mahlzeit zuweisen</div></div></div>' +
        '<div class="eat-sum"><div class="eat-foods">' + esc(foodsShort(ex)) + '</div><div><button class="chip" data-a="editrow" data-key="extra#1" aria-expanded="' + !!editRow['extra#1'] + '">' + (editRow['extra#1'] ? 'Zuklappen' : 'Bearbeiten') + '</button></div></div>' +
        (editRow['extra#1'] ? rowEditHtml(ex, '', r) : '') + '</article>';
    }
    h += newMealHtml();
    return h;
  }

  var RANGES = [[7, '7 T'], [14, '14 T'], [30, '30 T'], [90, '90 T'], [180, '180 T'], [365, '1 Jahr']];
  function effKeys() {
    var ks = trend.keys.slice();
    if (trend.mode === 'abs' && ks.length > 1) { var w = ks.filter(function (k) { return k !== 'kcal'; }); if (w.length) ks = w; }
    return ks;
  }
  function trendCard(rows) {
    var keys = effKeys(), fi0 = 0;
    for (var qi = 0; qi < rows.length; qi++) { if (rows[qi].n > 0) { fi0 = qi; break; } }
    var rowsC = rows.slice(Math.min(fi0, Math.max(0, rows.length - 7))), svg = T.trendChartSvg(rowsC, keys, trend.mode, chartSel);
    var h = '<section class="card"><div class="eyebrow" style="margin-bottom:8px">Verlauf pro Tag</div>' +
      '<div class="chips" role="group" aria-label="Werte auswählen">' + T.METRICS.map(function (m) {
        return '<button type="button" class="mchip" data-a="metric" data-k="' + m.k + '" aria-pressed="' + (trend.keys.indexOf(m.k) >= 0) + '"><span class="sw" style="background:' + m.col + '"></span>' + esc(m.s) + '</button>';
      }).join('') + '</div>' +
      '<div class="chips" style="margin-top:8px"><button type="button" class="chip" data-a="mpreset" data-k="macros">Nur Makros</button><button type="button" class="chip" data-a="mpreset" data-k="all">Alles außer Kalorien</button></div>' +
      '<div class="seg" role="group" aria-label="Darstellung" style="margin:10px 0 8px">' + [['pct', '% vom Ziel'], ['abs', 'Gramm']].map(function (x) { return '<button type="button" data-a="tmode" data-k="' + x[0] + '" aria-pressed="' + (trend.mode === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>';
    if (!svg) return h + '<p class="note">In diesem Zeitraum sind keine Essenseinträge vorhanden.</p></section>';
    h += svg + '<p class="note" style="margin:4px 0 0">' + (trend.mode === 'pct' ? '100 % = Tagesziel (Linie „Ziel“). Mehrere Werte lassen sich so direkt vergleichen.' : 'Gramm pro Tag' + (keys.length === 1 ? ', Strich = Tagesziel' : ', gemeinsame Skala: Werte mit großen Mengen wie Gemüse überragen die anderen') + '.') + ' Tage ohne Eintrag bleiben leer.</p>' +
      T.trendDayHtml(rowsC, keys, chartSel) + T.trendTableHtml(rows, keys, trend.mode);
    return h + '</section>';
  }
  function weightCard(from, to) {
    var all = T.wSorted(S.weights), cur0 = all.filter(function (x) { return x.day === wDay; })[0], stt = T.weightStats(S.weights, from, to);
    var val = wInput !== null ? wInput : (cur0 ? String(cur0.kg).replace('.', ',') : '');
    var h = '<section class="card form" id="wcard"><div class="full eyebrow">Körpergewicht</div>' +
      '<label class="f" for="wdate">Datum<input id="wdate" type="date" max="' + T.today() + '" value="' + wDay + '"></label>' +
      '<label class="f" for="wkg">Gewicht (kg)<input id="wkg" type="text" inputmode="decimal" autocomplete="off" placeholder="z. B. 72,4" value="' + esc(val) + '"></label>' +
      '<button class="btn full" type="button" data-a="wsave">' + (cur0 ? 'Gewicht am ' + esc(T.dayLabel(wDay)) + ' ändern' : 'Gewicht speichern') + '</button>';
    if (!stt) return h + '<p class="note full" style="margin:0">' + (all.length ? 'Im gewählten Zeitraum gibt es keinen Gewichtswert. Wähle einen längeren Zeitraum oben.' : 'Noch keine Gewichtswerte. Am besten morgens nach dem Aufstehen wiegen, jeden Tag zur gleichen Zeit.') + '</p></section>';
    var sg = function (v) { return (v > 0 ? '+' : v < 0 ? '−' : '±') + de(Math.abs(v), 1) + ' kg'; };
    h += '<div class="full tiles"><div class="tile"><div class="eyebrow">Letzter Wert</div><div class="tv">' + de(stt.last.kg, 1) + ' kg</div><div class="note">' + esc(T.dayLabel(stt.last.day)) + (stt.trend ? ' · 7-Tage-Mittel ' + de(stt.trend, 1) : '') + '</div></div>' +
      '<div class="tile"><div class="eyebrow">Veränderung</div><div class="tv">' + sg(stt.delta) + '</div><div class="note">' + stt.n + ' Messung' + (stt.n === 1 ? '' : 'en') + ' im Zeitraum</div></div>' +
      '<div class="tile"><div class="eyebrow">Durchschnitt</div><div class="tv">' + de(stt.avg, 1) + ' kg</div></div>' +
      '<div class="tile"><div class="eyebrow">Spanne</div><div class="tv">' + de(stt.min, 1) + ' bis ' + de(stt.max, 1) + '</div><div class="note">kg</div></div></div>';
    h += '<div class="full">' + T.weightChartSvg(S.weights, from, to) + '<p class="note" style="margin:4px 0 0"><span class="lg-dot"></span> Messwert · <span class="lg-line"></span> Mittel der letzten 7 Tage (glättet Wasser und Verdauung)</p></div>';
    var list = T.wSorted(S.weights, from, to).reverse().slice(0, 8);
    h += '<div class="full items">' + list.map(function (w) {
      var i = all.indexOf(w), prev = i > 0 ? all[i - 1] : null, d = prev ? w.kg - prev.kg : null;
      return '<div class="item"><span>' + esc(T.dayLabel(w.day)) + '</span><span>' + de(w.kg, 1) + ' kg' + (d !== null ? ' · ' + sg(d) : '') + ' <button type="button" class="x" data-a="wdel" data-id="' + esc(w.id) + '" aria-label="Gewichtseintrag löschen">×</button></span></div>';
    }).join('') + '</div>';
    if (Math.abs(stt.last.kg - S.profile.w) >= 0.5) h += '<button type="button" class="btn ghost full" data-a="wprofile" data-kg="' + stt.last.kg + '">Profilgewicht (' + de(S.profile.w, 1) + ' kg) auf ' + de(stt.last.kg, 1) + ' kg setzen</button><p class="note full" style="margin:0">Das Profilgewicht bestimmt Grundumsatz, Kalorienziel und die Carb-Empfehlungen pro kg.</p>';
    return h + '</section>';
  }
  function viewAus() {
    var to = T.today(), from = T.addDays(to, -(range - 1)), rows = T.analyze(model(), from, to), P = T.reportParts(rows, S.weights);
    var h = '<div class="top"><div><div class="brand">Auswertung</div><div class="date">Letzte ' + range + ' Tage</div></div></div>' + bannerHtml();
    h += '<div class="seg" role="group" aria-label="Zeitraum">' + RANGES.map(function (x) { return '<button data-a="range" data-n="' + x[0] + '" aria-pressed="' + (range === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>';
    if (P.empty) h += '<div class="card empty">In diesem Zeitraum gibt es noch keine Essenseinträge.</div>'; else h += P.tiles;
    h += trendCard(rows) + weightCard(from, to) + bodyEvalHtml(rows);
    if (!P.empty) h += P.veg + P.weeks;
    var xdays = Math.round((T.parseDay(xTo) - T.parseDay(xFrom)) / 86400000) + 1;
    h += '<section class="card form"><div class="full eyebrow">Export für KI-Analyse</div>' +
      '<p class="note full" style="margin:0">Erstellt eine Datei mit allen Daten des Zeitraums (Training, jede Mahlzeit mit Uhrzeit, Menge und Nährwerten, Ballaststoffe, Körpergewicht, Ziele, Regelauswertung) und einem fertigen Auftrag für die KI. Du lädst die Datei in eine KI deiner Wahl hoch oder kopierst den Text hinein.</p>' +
      '<div class="full chips" role="group" aria-label="Zeitraum">' + [[7, 'Letzte 7 Tage'], [14, '14 Tage'], [30, '30 Tage'], [90, '90 Tage']].map(function (x) { return '<button type="button" class="chip" data-a="xpreset" data-n="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<label class="f" for="xfrom">Von<input id="xfrom" type="date" max="' + T.today() + '" value="' + xFrom + '"></label>' +
      '<label class="f" for="xto">Bis<input id="xto" type="date" max="' + T.today() + '" value="' + xTo + '"></label>' +
      '<p class="note full" style="margin:0">' + (xdays > 0 ? xdays + ' Tag' + (xdays === 1 ? '' : 'e') + ' ausgewählt.' : 'Das Enddatum muss nach dem Startdatum liegen.') + '</p>' +
      '<button type="button" class="btn full" data-a="xshare">Datei teilen oder speichern</button>' +
      '<button type="button" class="btn ghost full" data-a="xcopy">Text kopieren</button></section>';
    h += '<button class="btn ghost" data-a="csv">Tabelle als CSV teilen</button>';
    return h;
  }

  /* Makros: Prozent der Kalorien oder g pro kg Körpergewicht (v38) */
  function macroCardHtml(p, pctNow, autoRest) {
    var gm = p.macroMode === 'gkg' && T.macroGkg(p), w = p.w || 70, L = T.GKG_LIM;
    var h = '<section class="card form" id="macrocard"><div class="full eyebrow">Makros</div><div class="full seg" role="group" aria-label="Einheit der Makros">' +
      [['pct', 'Prozent der Kalorien'], ['gkg', 'g pro kg Körpergewicht']].map(function (x) { return '<button type="button" data-a="macromode" data-k="' + x[0] + '" aria-pressed="' + ((x[0] === 'gkg') === !!gm) + '">' + x[1] + '</button>'; }).join('') + '</div>';
    if (gm) {
      var tn = T.target(p, [], [], (p.lvls || {})[T.today()]);
      h += '<label class="f" for="p-gk-p">Eiweiß (g pro kg)<input id="p-gk-p" type="number" inputmode="decimal" min="' + L.p[0] + '" max="' + L.p[1] + '" step="0.1" value="' + gm.p + '"></label>' +
        '<label class="f" for="p-gk-f">Fett (g pro kg)<input id="p-gk-f" type="number" inputmode="decimal" min="' + L.f[0] + '" max="' + L.f[1] + '" step="0.1" value="' + gm.f + '"></label>' +
        '<div class="full note" style="margin:0">Bei ' + w + ' kg sind das <b>' + r0(gm.p * w) + ' g Eiweiß</b> und <b>' + r0(gm.f * w) + ' g Fett</b> an jedem Tag. Kohlenhydrate sind der Rest deines Kalorienziels. An einem Ruhetag sind das etwa ' + tn.c + ' g (' + String(tn.gkg).replace('.', ',') + ' g pro kg), an Trainingstagen steigen sie mit dem Training. Eiweiß und Fett bleiben immer gleich.</div>';
    } else {
      h += '<label class="f" for="p-pct-p">Eiweiß (% der kcal)<input id="p-pct-p" type="number" inputmode="decimal" min="5" max="45" step="1" value="' + pctNow.p + '"></label>' +
        '<label class="f" for="p-pct-f">Fett (% der kcal)<input id="p-pct-f" type="number" inputmode="decimal" min="10" max="55" step="1" value="' + pctNow.f + '"></label>' +
        '<div class="full note" style="margin:0">Kohlenhydrate: <b>' + pctNow.c + ' %</b> (der Rest). Die Prozente gelten für jeden Tag, bezogen auf dein Kalorienziel. An Trainingstagen steigt das Ziel durch das Training, und damit steigen alle drei Makros mit.' + (p.macroPct ? '' : ' Aktuell sind die automatischen Werte aktiv. Sobald du ein Feld änderst, gelten deine Prozente.') + '</div>';
    }
    return h + (p.macroPct || gm ? '<button type="button" class="btn ghost full" data-a="resetmacros">Automatische Verteilung wiederherstellen</button>' : '') + '</section>';
  }
  /* Gemeinsame Lebensmittel: Einstellung und Stand (v38) */
  function sharedHtml() {
    if (!SB.ready()) return '';
    var on = S.cfg.shareFoods !== false, err = SH.err || S.cfg.shErr || '';
    return '<section class="card" id="sharedcard"><div class="eyebrow">Gemeinsame Lebensmittel</div>' +
      '<p class="note">Lebensmittel, die du selbst anlegst oder aus Open Food Facts übernimmst, erscheinen bei allen Tankplan-Nutzern direkt in der Suche, und du findest umgekehrt deren Lebensmittel (in der Liste mit „geteilt“ markiert). Geteilt werden nur Name und Nährwerte, keine Mahlzeiten und nichts über dich. Aktuell: <b>' + SH.list.length + '</b> Lebensmittel von anderen' + (S.cfg.shN ? ', <b>' + S.cfg.shN + '</b> von dir geteilt' : '') + '.</p>' +
      (S.auth ? '<label class="chk"><input type="checkbox" id="sh-on"' + (on ? ' checked' : '') + '> Meine Lebensmittel mit allen teilen</label>' : '<p class="note">Zum Teilen eigener Lebensmittel bitte anmelden. Lesen geht auch ohne Konto.</p>') +
      (err ? '<p class="note scanner-error">' + esc(err) + '</p>' : '') +
      '<button type="button" class="btn ghost sm" data-a="shpull" style="margin-top:8px">Jetzt aktualisieren</button></section>';
  }
  function viewProfil() {
    var p = S.profile, hasSb = SB.ready(), link = S.cfg.token ? new URL('trainer.html?t=' + S.cfg.token, location.href).href : '';
    var mt = Object.assign({}, T.DEF_MT, p.mt || {});
    var autoProfile = Object.assign({}, p); delete autoProfile.macroPct; delete autoProfile.macroGkg; delete autoProfile.macroMode;
    var autoRest = T.target(autoProfile, [], [], (p.lvls || {})[T.today()]);
    var pctNow = T.macroPct(p) || { p: r0(400 * autoRest.p / autoRest.kcal), f: r0(900 * autoRest.f / autoRest.kcal) };
    pctNow.c = 100 - pctNow.p - pctNow.f;
    var h = '<div class="top"><div><div class="brand">Profil</div><div class="date">Grundumsatz ca. ' + r0(T.bmr(p)) + ' kcal</div></div></div>' + bannerHtml();
    h += tourCardHtml();
    h += rulesHtml();
    h += splitsHtml();
    h += designHtml();
    h += '<form class="card form" id="profform" onsubmit="return false">' +
      '<label class="f" for="p-w">Gewicht (kg)<input id="p-w" type="number" inputmode="decimal" min="35" max="200" value="' + p.w + '"></label>' +
      '<label class="f" for="p-h">Größe (cm)<input id="p-h" type="number" inputmode="numeric" min="120" max="230" value="' + p.h + '"></label>' +
      '<label class="f" for="p-a">Alter<input id="p-a" type="number" inputmode="numeric" min="14" max="90" value="' + p.a + '"></label>' +
      '<label class="f" for="p-sex">Geschlecht<select id="p-sex"><option value="m"' + (p.sex === 'm' ? ' selected' : '') + '>Männlich</option><option value="f"' + (p.sex === 'f' ? ' selected' : '') + '>Weiblich</option></select></label>' +
      '<div class="full"><div class="eyebrow" style="margin-bottom:6px">Ziel</div><div class="seg" role="group" aria-label="Ziel">' +
      [['lose', 'Abnehmen'], ['keep', 'Halten'], ['gain', 'Aufbauen']].map(function (g) { return '<button type="button" data-a="goal" data-g="' + g[0] + '" aria-pressed="' + (p.goal === g[0]) + '">' + g[1] + '</button>'; }).join('') + '</div></div></form>';

    var up = T.zonesOf(p), ftpv = Number(p.ftp) > 0 ? Number(p.ftp) : 0;
    h += '<section class="card form"><div class="full eyebrow">Leistung und Trainingszonen</div>' +
      '<label class="f full" for="p-ftp">FTP (Watt)<input id="p-ftp" type="number" inputmode="numeric" min="50" max="600" placeholder="z. B. 280" value="' + (ftpv || '') + '"></label>' +
      '<div class="full zones">' + T.ZONE_NAMES.map(function (nm, i) {
        var lo = i ? up[i - 1] + 1 : 0;
        return '<div class="zone-row"><span class="zone-name">' + esc(nm) + '</span><span class="zone-range">' + lo + ' bis </span><input class="zone-in" id="p-z' + i + '" type="number" inputmode="numeric" min="1" max="300" value="' + up[i] + '" aria-label="Obergrenze ' + esc(nm) + ' in Prozent der FTP"><span class="zone-range"> % · ' + (ftpv ? r0(lo * ftpv / 100) + ' bis ' + r0(up[i] * ftpv / 100) + ' W' : 'Watt erscheinen mit FTP') + '</span></div>';
      }).join('') + '</div>' +
      '<p class="note full" style="margin:0">Die Zonen sind Prozent deiner FTP. Damit weiß Tankplan, was LIT (Z2), MIT (Z3) oder VO2max (Z5) für dich in Watt heißt. Mit FTP rechnet die App aus TSS die Leistung zurück (Rad), ohne TP-Beschreibung. Mit eingefügter Beschreibung wird der Verbrauch aus den Watt-Angaben berechnet. Eingegebene kJ haben immer Vorrang.</p>' +
      (Array.isArray(p.zones) ? '<button type="button" class="btn ghost full" data-a="resetzones">Standard-Zonen wiederherstellen</button>' : '') + '</section>';

    h += '<section class="card form"><div class="full eyebrow">Übliche Essenszeiten</div>' +
      '<label class="f" for="p-mb">Frühstück<input id="p-mb" type="time" value="' + esc(mt.b) + '"></label><label class="f" for="p-ml">Mittagessen<input id="p-ml" type="time" value="' + esc(mt.l) + '"></label>' +
      '<label class="f" for="p-md">Abendessen<input id="p-md" type="time" value="' + esc(mt.d) + '"></label><label class="f" for="p-ms">Snack<input id="p-ms" type="time" value="' + esc(mt.s) + '"></label>' +
      '<label class="f" for="p-mnf">Keine Mahlzeit von<input id="p-mnf" type="time" value="' + esc(mt.nf || '') + '"></label><label class="f" for="p-mnt">bis<input id="p-mnt" type="time" value="' + esc(mt.nt || '') + '"></label>' +
      '<label class="f full" for="p-mnw">Die Essenspause gilt<select id="p-mnw"><option value=""' + (mt.nw === '1' ? '' : ' selected') + '>an jedem Tag</option><option value="1"' + (mt.nw === '1' ? ' selected' : '') + '>nur Montag bis Freitag</option></select></label>' +
      '<p class="note full" style="margin:0">Der Mahlzeitenplan hält sich an diese Zeiten. Einheiten vor dem Training legt er auf eine passende Mahlzeit (auch den Snack), statt eine zusätzliche einzuschieben. In der Essenspause (zum Beispiel Unterricht) schlägt er nichts vor. Das Feld leer lassen schaltet die Pause aus.</p></section>';

    h += macroCardHtml(p, pctNow, autoRest);
    h += polarCardHtml();
    h += sharedHtml();

    h += '<section class="card form"><div class="full eyebrow">intervals.icu</div>'+
      '<label class="f" for="i-id">Athleten-ID<input id="i-id" type="text" placeholder="0 oder i12345" value="' + esc(S.cfg.iid) + '"></label>' +
      '<label class="f" for="i-key">API-Schlüssel<input id="i-key" type="password" autocomplete="off" value="' + esc(S.cfg.ikey) + '"></label>' +
      '<button class="btn full" data-a="isync">Workouts der letzten 30 Tage laden</button>' +
      '<p class="note full" style="margin:0">' + (S.cfg.istat ? esc(S.cfg.istat) + '. ' : '') + 'Den Schlüssel findest du in intervals.icu unter Einstellungen, Entwicklereinstellungen. Er bleibt nur auf diesem Handy' + (hasSb ? ' (und wird für den Abruf kurz über deine eigene Supabase-Funktion geleitet, falls der direkte Abruf blockiert ist)' : '') + '.</p></section>';

    if (!hasSb) {
      h += '<section class="card"><div class="eyebrow">Konto und Trainer-Zugang</div><p class="note">Noch nicht eingerichtet. Trage in der Datei config.js die Supabase-Adresse ein (siehe README), dann kannst du dich hier anmelden und deinem Trainer einen Link geben.</p></section>';
    } else if (!S.auth) {
      h += '<form class="card form" id="authform"><div class="full eyebrow">Konto</div><label class="f full" for="a-mail">E-Mail<input id="a-mail" type="email" autocomplete="username" required></label>' +
        '<label class="f full" for="a-pw">Passwort (mind. 8 Zeichen)<input id="a-pw" type="password" autocomplete="current-password" minlength="8" required></label>' +
        '<button class="btn" type="submit" data-a="login">Anmelden</button><button class="btn ghost" type="button" data-a="signup">Neu registrieren</button></form>';
    } else {
      h += '<section class="card"><div class="eyebrow">Konto</div><p style="margin:6px 0">' + esc(S.auth.mail || '') + '</p><p class="note">' + (S.last ? 'Zuletzt gesichert: ' + new Date(S.last).toLocaleString('de-DE') : 'Noch nicht gesichert') + '</p>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn" data-a="syncnow">Jetzt sichern</button><button class="btn ghost" data-a="pull">Vom Server laden</button><button class="btn ghost" data-a="logout">Abmelden</button></div></section>';
      h += '<section class="card"><div class="eyebrow">Trainer-Zugang</div>' + (link ?
        '<p class="note" style="word-break:break-all">' + esc(link) + '</p><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn" data-a="copylink">Link kopieren</button><button class="btn danger" data-a="newlink">Link erneuern (alter Link wird ungültig)</button></div>' :
        '<p class="note">Dein Trainer sieht damit Ernährung, Carb-Ziele und Training, nur lesend, ohne Konto.</p><button class="btn" data-a="newlink" style="margin-top:10px">Link erstellen</button>') + '</section>';
    }
    h += '<button class="btn danger" data-a="reset">Alle Daten auf diesem Handy löschen</button>';
    h += versionHtml();
    return h;
  }

  function focusRow() {
    var el = document.getElementById('row-' + openKey.replace('#', '-'));
    if (el) el.scrollIntoView({ block: 'start' });
    var qi = document.getElementById('q'); if (qi) { try { qi.focus({ preventScroll: true }); } catch (e) {} }
  }
  function render() {
    var app = document.getElementById('app');
    app.innerHTML = view === 'heute' ? viewHeute() : view === 'plan' ? viewPlan() : view === 'log' ? viewLog() : view === 'aus' ? viewAus() : viewProfil();
    var items = [['heute', 'Heute'], ['plan', 'Plan'], ['log', 'Essen'], ['aus', 'Auswertung'], ['profil', 'Profil']];
    if (view === 'profil') fillVersion();
    document.getElementById('tabs').innerHTML = items.map(function (t) { return '<button data-a="tab" data-t="' + t[0] + '"' + (view === t[0] ? ' aria-current="page"' : '') + '>' + t[1] + '</button>'; }).join('');
    if (typeof tour !== 'undefined' && tour) tourHl();
  }

  /* ---------- Mahlzeit als Grafik exportieren (v28) ---------- */
  var XTHEMES = [
    ['tank', 'Tankplan', { bg: ['#F3F8F5', '#D5E8DE'], sf: '#FFFFFF', ink: '#19312A', mu: '#587069', c: '#D98719', p: '#16836F', f: '#C95F78', tr: '#E3EEE8' }],
    ['wald', 'Waldgrün', { bg: ['#F1E4D0', '#E3CFAE'], sf: '#FBF4E8', ink: '#2B3A2E', mu: '#6B6A55', c: '#C9791C', p: '#2F5D45', f: '#B4584B', tr: '#EADBC2' }],
    ['nebel', 'Nebel', { bg: ['#C3D1D6', '#9FB3BC'], sf: '#E3EAEC', ink: '#22323C', mu: '#536873', c: '#C97F25', p: '#3A7585', f: '#B04F69', tr: '#CBD8DC' }],
    ['kaffee', 'Espresso', { bg: ['#33272D', '#1C1519'], sf: '#42343B', ink: '#F6EADF', mu: '#C2AB9B', c: '#E8A455', p: '#7FCBAA', f: '#EB8FA6', tr: '#2C2227' }],
    ['nacht', 'Nacht', { bg: ['#0E141B', '#05080C'], sf: '#18222D', ink: '#F2F6FA', mu: '#93A4B5', c: '#FFB020', p: '#2DD4BF', f: '#FF6B8A', tr: '#1F2B38' }],
    ['sonne', 'Sonne', { bg: ['#FFF3D9', '#FFD59A'], sf: '#FFFAF0', ink: '#3B2410', mu: '#8A6540', c: '#E8590C', p: '#2B8A3E', f: '#C2255C', tr: '#FFE8C2' }],
    ['beere', 'Beere', { bg: ['#F7EAF8', '#E2C5E8'], sf: '#FFF8FF', ink: '#3C1F46', mu: '#85648F', c: '#E8890C', p: '#1F9D8F', f: '#C2185B', tr: '#EED9F1' }],
    ['sw', 'Schwarz-Weiß', { bg: ['#FFFFFF', '#EDEDED'], sf: '#F6F6F6', ink: '#111111', mu: '#666666', c: '#FF6A00', p: '#111111', f: '#9A9A9A', tr: '#E4E4E4' }]
  ];
  var XTPL = [['kreis', 'Kreis'], ['donut', 'Kuchen + Makros'], ['bars', 'Balken'], ['foods', 'Kuchen + Lebensmittel']];
  var XFMT = [['sq', 'Quadrat 1:1', 1080, 1080], ['p45', 'Hoch 4:5', 1080, 1350], ['story', 'Story 9:16', 1080, 1920]];
  var XKEY = 'tankplan.export';
  var FD = 'Archivo, "Arial Narrow", Arial, sans-serif', FB = '"Hanken Grotesk", system-ui, -apple-system, sans-serif', FM = '"JetBrains Mono", ui-monospace, Menlo, monospace';
  var xs = null;

  function xPrefs() { try { var u = JSON.parse(localStorage.getItem(XKEY)) || {}; return u; } catch (e) { return {}; } }
  function xSavePrefs() { if (!xs) return; try { localStorage.setItem(XKEY, JSON.stringify({ tpl: xs.tpl, th: xs.th, fmt: xs.fmt, mode: xs.mode, bg: xs.bg, text: xs.text, logo: xs.logo })); } catch (e) {} }
  function xHas(list, v) { return list.some(function (x) { return x[0] === v; }); }
  function xTheme(id) { return XTHEMES.filter(function (x) { return x[0] === id; })[0] || XTHEMES[0]; }
  function xFmt(id) { return XFMT.filter(function (x) { return x[0] === id; })[0] || XFMT[0]; }
  function xMix(hex, to, t) {
    var a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16), o = [];
    [16, 8, 0].forEach(function (s) { var x = (a >> s) & 255, y = (b >> s) & 255; o.push(Math.round(x + (y - x) * t)); });
    return 'rgb(' + o.join(',') + ')';
  }
  function xData(row) {
    var it = row.items.map(function (m) { return { name: String(m.name || ''), g: m.g || 0, cook: m.cook === 'g', fi: m.fi || 0 }; });
    var e = sumMacros(row.items), fi = 0, kc;
    row.items.forEach(function (m) { fi += m.fi || 0; });
    kc = 4 * e.c + 4 * e.p + 9 * e.f;
    var en = { c: 4 * e.c, p: 4 * e.p, f: 9 * e.f }, sh = { c: 0, p: 0, f: 0 };
    if (kc > 0) { sh.c = en.c / kc; sh.p = en.p / kc; sh.f = en.f / kc; }
    var pct = { c: Math.round(sh.c * 100), p: Math.round(sh.p * 100), f: Math.round(sh.f * 100) }, sum = pct.c + pct.p + pct.f;
    if (kc > 0 && sum !== 100) { var big = pct.c >= pct.p && pct.c >= pct.f ? 'c' : pct.p >= pct.f ? 'p' : 'f'; pct[big] += 100 - sum; }
    return { label: row.label, time: row.time || '', items: it, e: e, kc: kc, sh: sh, pct: pct, fi: fi, day: cur };
  }

  /* --- Zeichen-Helfer --- */
  function xRR(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function xFit(ctx, t, maxW, size, wt, fam, min) {
    var s = size; ctx.font = wt + ' ' + s + 'px ' + fam;
    while (ctx.measureText(t).width > maxW && s > (min || size * 0.55)) { s -= 2; ctx.font = wt + ' ' + s + 'px ' + fam; }
    if (ctx.measureText(t).width > maxW) { while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1); t = t.replace(/\s+$/, '') + '…'; }
    return t;
  }
  function xCover(ctx, img, x, y, w, h, o) {
    var iw = img.width, ih = img.height, s = Math.max(w / iw, h / ih) * Math.max(1, o.zoom), dw = iw * s, dh = ih * s, mx = (dw - w) / 2, my = (dh - h) / 2;
    var ox = Math.max(-1, Math.min(1, o.ox)), oy = Math.max(-1, Math.min(1, o.oy));
    xs.mx = mx; xs.my = my;
    ctx.drawImage(img, x + (w - dw) / 2 + ox * mx, y + (h - dh) / 2 + oy * my, dw, dh);
  }
  function xPhotoCircle(ctx, cx, cy, r, o) {
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
    xCover(ctx, o.photo, cx - r, cy - r, 2 * r, 2 * r, o); ctx.restore();
  }
  function xDonut(ctx, cx, cy, R, th, sh, cols, track) {
    var r = R - th / 2, a = -Math.PI / 2, ks = ['c', 'p', 'f'], n = ks.filter(function (k) { return sh[k] > 0.001; }).length;
    ctx.lineWidth = th; ctx.lineCap = 'butt'; ctx.strokeStyle = track; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ks.forEach(function (k) {
      var sw = sh[k] * Math.PI * 2; if (sw <= 0.001) return;
      var g = n > 1 ? Math.min(0.045, sw * 0.4) : 0;
      ctx.strokeStyle = cols[k]; ctx.beginPath(); ctx.arc(cx, cy, r, a + g / 2, a + sw - g / 2); ctx.stroke(); a += sw;
    });
  }
  function xBg(ctx, W, H, o, P) {
    if (o.eff === 'voll') {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      xCover(ctx, o.photo, 0, 0, W, H, o);
      var g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(0,0,0,.45)'); g.addColorStop(0.45, 'rgba(0,0,0,.30)'); g.addColorStop(1, 'rgba(0,0,0,.70)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    } else {
      var gr = ctx.createLinearGradient(0, 0, W * 0.3, H);
      gr.addColorStop(0, P.bg[0]); gr.addColorStop(1, P.bg[1]);
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    }
  }
  function xPal(o, th) {
    if (o.eff !== 'voll') return th;
    return { bg: th.bg, sf: 'rgba(8,10,12,.52)', ink: '#FFFFFF', mu: 'rgba(255,255,255,.80)', c: xMix(th.c, '#FFFFFF', 0.18), p: xMix(th.p, '#FFFFFF', 0.28), f: xMix(th.f, '#FFFFFF', 0.22), tr: 'rgba(255,255,255,.22)' };
  }
  function xSub(X, kcal) { return (X.time ? X.time + ' Uhr' : '') + (X.time && kcal ? ' · ' : '') + (kcal ? r0(X.kc) + ' kcal' : ''); }
  function xTitle(ctx, X, P, x, y, maxW, align, size, kcal) {
    ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = P.ink; var t = xFit(ctx, X.label, maxW, size, 800, FD, size * 0.5); ctx.fillText(t, x, y + size * 0.88);
    var sub = xSub(X, kcal), sz = Math.round(size * 0.43);
    if (sub) { ctx.fillStyle = P.mu; sub = xFit(ctx, sub, maxW, sz, 600, FB, 22); ctx.fillText(sub, x, y + size * 0.88 + sz * 1.45); }
    return size * 0.88 + (sub ? sz * 1.45 : 0);
  }
  var XL = { c: 'Kohlenhydrate', p: 'Eiweiß', f: 'Fett' };

  /* --- Vorlagen --- */
  function xTplKreis(ctx, W, H, o, X, P) {
    var cx = W / 2, cy = H / 2, R = 520, ring = 66, th = ring, inner = R - 40 - ring;
    ctx.fillStyle = P.sf; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    xDonut(ctx, cx, cy, R - 40, th, X.sh, P, P.tr);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    if (o.eff === 'kreis') {
      var pr = inner - 22; xPhotoCircle(ctx, cx, cy, pr, o);
      if (o.text) {
        var g = ctx.createLinearGradient(0, cy - pr * 0.1, 0, cy + pr); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.35, 'rgba(0,0,0,.10)'); g.addColorStop(0.7, 'rgba(0,0,0,.45)'); g.addColorStop(1, 'rgba(0,0,0,.82)');
        ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, pr, 0, Math.PI * 2); ctx.clip(); ctx.fillStyle = g; ctx.fillRect(cx - pr, cy - pr * 0.1, pr * 2, pr * 1.1); ctx.restore();
        ctx.fillStyle = '#FFFFFF'; var t = xFit(ctx, X.label, pr * 1.45, 66, 800, FD, 34); ctx.fillText(t, cx, cy + pr * 0.64);
        ctx.fillStyle = 'rgba(255,255,255,.88)'; xFit(ctx, r0(X.kc) + ' kcal', pr * 1.4, 38, 600, FB, 24); ctx.fillText(r0(X.kc) + ' kcal', cx, cy + pr * 0.64 + 52);
      }
    } else if (o.text) {
      ctx.fillStyle = P.mu; xFit(ctx, X.label, inner * 1.5, 52, 700, FB, 30); ctx.fillText(X.label, cx, cy - 150);
      ctx.fillStyle = P.ink; ctx.font = '800 190px ' + FD; ctx.fillText(String(r0(X.kc)), cx, cy + 40);
      ctx.fillStyle = P.mu; ctx.font = '600 44px ' + FB; ctx.fillText('kcal', cx, cy + 100);
      var parts = [['c', r0(X.e.c) + ' C'], ['p', r0(X.e.p) + ' P'], ['f', r0(X.e.f) + ' F']];
      ctx.font = '600 38px ' + FM; var gap = 28, tw = parts.map(function (p) { return ctx.measureText(p[1]).width; }), tot = tw[0] + tw[1] + tw[2] + gap * 2, x = cx - tot / 2;
      ctx.textAlign = 'left';
      parts.forEach(function (p, i) { ctx.fillStyle = P[p[0]]; ctx.fillText(p[1], x, cy + 175); x += tw[i] + gap; });
    }
  }
  function xTplDonut(ctx, W, H, o, X, P, top, bot) {
    var pad = 84, y = top;
    var hh = xTitle(ctx, X, P, W / 2, y, W - 2 * pad, 'center', 88, true);
    var legH = 140, gap = 40, avail = bot - (y + hh + 34);
    var R = Math.min(340, (avail - gap - legH) / 2), blockH = 2 * R + gap + legH;
    var cy0 = y + hh + 34 + (avail - blockH) / 2, cx = W / 2, cy = cy0 + R, th = Math.round(R * 0.26);
    xDonut(ctx, cx, cy, R, th, X.sh, P, P.tr);
    ctx.textAlign = 'center';
    var ir = R - th;
    if (o.eff === 'kreis') xPhotoCircle(ctx, cx, cy, ir - 16, o);
    else {
      ctx.fillStyle = P.mu; ctx.font = '600 ' + Math.round(R * 0.13) + 'px ' + FB; ctx.fillText('gesamt', cx, cy - R * 0.28);
      ctx.fillStyle = P.ink; ctx.font = '800 ' + Math.round(R * 0.5) + 'px ' + FD; ctx.fillText(String(r0(X.kc)), cx, cy + R * 0.2);
      ctx.fillStyle = P.mu; ctx.font = '600 ' + Math.round(R * 0.15) + 'px ' + FB; ctx.fillText('kcal', cx, cy + R * 0.42);
    }
    var lw = (W - 2 * pad - 2 * 20) / 3, ly = cy + R + gap;
    ['c', 'p', 'f'].forEach(function (k, i) {
      var lx = pad + i * (lw + 20);
      ctx.fillStyle = P.sf; xRR(ctx, lx, ly, lw, legH, 28); ctx.fill();
      ctx.fillStyle = P[k]; ctx.beginPath(); ctx.arc(lx + 30, ly + 34, 10, 0, Math.PI * 2); ctx.fill();
      ctx.textAlign = 'left'; ctx.fillStyle = P.mu; xFit(ctx, XL[k], lw - 70, 25, 600, FB, 18); ctx.fillText(XL[k], lx + 52, ly + 43);
      ctx.fillStyle = P.ink; ctx.font = '800 54px ' + FD; ctx.fillText(r0(X.e[k]) + ' g', lx + 26, ly + 100);
      ctx.fillStyle = P.mu; ctx.font = '600 26px ' + FM; ctx.textAlign = 'right'; ctx.fillText(X.pct[k] + ' %', lx + lw - 24, ly + 100);
    });
  }
  function xTplBars(ctx, W, H, o, X, P, top, bot) {
    var pad = 84, y = top, avatar = o.eff === 'kreis' ? 84 : 0;
    var hh = xTitle(ctx, X, P, pad, y, W - 2 * pad - (avatar ? avatar * 2 + 30 : 0), 'left', 88, false);
    if (avatar) { var ax = W - pad - avatar, ay = y + 62; xPhotoCircle(ctx, ax, ay, avatar, o); ctx.strokeStyle = P.sf; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(ax, ay, avatar, 0, Math.PI * 2); ctx.stroke(); }
    var rowH = 158, kcalH = 210, n = 3, blockH = kcalH + n * rowH + (X.fi > 0 ? 70 : 0), s0 = y + Math.max(hh, avatar ? 150 : 0) + 30, avail = bot - s0, by = s0 + Math.max(0, (avail - blockH) / 2);
    ctx.textAlign = 'left'; ctx.fillStyle = P.ink; ctx.font = '800 170px ' + FD; ctx.fillText(String(r0(X.kc)), pad, by + 150);
    var kw = ctx.measureText(String(r0(X.kc))).width; ctx.fillStyle = P.mu; ctx.font = '600 46px ' + FB; ctx.fillText('kcal', pad + kw + 20, by + 150);
    by += kcalH;
    ['c', 'p', 'f'].forEach(function (k, i) {
      var ry = by + i * rowH, bw = W - 2 * pad;
      ctx.textAlign = 'left'; ctx.fillStyle = P.ink; ctx.font = '700 38px ' + FB; ctx.fillText(XL[k], pad, ry + 40);
      ctx.textAlign = 'right'; ctx.font = '600 38px ' + FM; ctx.fillStyle = P.ink; ctx.fillText(r0(X.e[k]) + ' g', pad + bw - 140, ry + 40);
      ctx.fillStyle = P.mu; ctx.fillText(X.pct[k] + ' %', pad + bw, ry + 40);
      ctx.fillStyle = P.tr; xRR(ctx, pad, ry + 62, bw, 50, 25); ctx.fill();
      var fw = Math.max(X.pct[k] > 0 ? 50 : 0, bw * X.sh[k]);
      if (fw > 0) { ctx.fillStyle = P[k]; xRR(ctx, pad, ry + 62, fw, 50, 25); ctx.fill(); }
    });
    if (X.fi > 0) { ctx.textAlign = 'left'; ctx.fillStyle = P.mu; ctx.font = '600 32px ' + FB; ctx.fillText('Ballaststoffe ' + de(X.fi, 1) + ' g', pad, by + n * rowH + 36); }
  }
  function xTplFoods(ctx, W, H, o, X, P, top, bot) {
    var pad = 84, tall = H > W, R = H > 1700 ? 262 : tall ? 236 : 190, n = X.items.length, rows = n > 8 ? 7 : n, more = n > 8 ? n - 7 : 0, lines = rows + (more ? 1 : 0);
    var rh = H > 1700 ? 68 : tall ? 60 : 48, cardH = 112 + lines * rh + 16, gap = 48, blockH = 2 * R + gap + cardH, avail = bot - top;
    if (blockH > avail) { rh = Math.max(36, Math.floor((avail - 2 * R - gap - 128) / Math.max(1, lines))); cardH = 112 + lines * rh + 16; blockH = 2 * R + gap + cardH; }
    var y0 = top + Math.max(0, (avail - blockH) / 2), cx = pad + R, cy = y0 + R, th = Math.round(R * 0.26);
    xDonut(ctx, cx, cy, R, th, X.sh, P, P.tr);
    ctx.textAlign = 'center';
    if (o.eff === 'kreis') xPhotoCircle(ctx, cx, cy, R - th - 14, o);
    else {
      ctx.fillStyle = P.ink; ctx.font = '800 ' + Math.round(R * 0.42) + 'px ' + FD; ctx.fillText(String(r0(X.kc)), cx, cy + R * 0.1);
      ctx.fillStyle = P.mu; ctx.font = '600 ' + Math.round(R * 0.14) + 'px ' + FB; ctx.fillText('kcal', cx, cy + R * 0.32);
    }
    var tx = pad + 2 * R + 48, tw = W - pad - tx, ty = cy - 138;
    var h1 = xTitle(ctx, X, P, tx, ty, tw, 'left', 64, true);
    ['c', 'p', 'f'].forEach(function (k, i) {
      var ly = ty + h1 + 62 + i * 56;
      ctx.fillStyle = P[k]; ctx.beginPath(); ctx.arc(tx + 10, ly - 10, 10, 0, Math.PI * 2); ctx.fill();
      ctx.textAlign = 'left'; ctx.fillStyle = P.mu; xFit(ctx, XL[k], tw - 190, 27, 600, FB, 18); ctx.fillText(XL[k], tx + 32, ly);
      ctx.textAlign = 'right'; ctx.fillStyle = P.ink; ctx.font = '700 32px ' + FM; ctx.fillText(r0(X.e[k]) + ' g', tx + tw, ly);
    });
    var cy2 = y0 + 2 * R + gap;
    ctx.fillStyle = P.sf; xRR(ctx, pad, cy2, W - 2 * pad, cardH, 36); ctx.fill();
    ctx.textAlign = 'left'; ctx.fillStyle = P.mu; ctx.font = '700 25px ' + FB; ctx.fillText('LEBENSMITTEL', pad + 40, cy2 + 64);
    var list = X.items.slice(0, rows), fs = Math.min(32, Math.round(rh * 0.62)), iw = W - 2 * pad - 80;
    if (more) list.push({ name: '+ ' + more + ' weitere', g: null, rest: true });
    list.forEach(function (m, i) {
      var rt = cy2 + 100 + i * rh, ry = rt + rh * 0.68;
      if (i > 0) { ctx.strokeStyle = o.eff === 'voll' ? 'rgba(255,255,255,.18)' : P.tr; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(pad + 40, rt); ctx.lineTo(W - pad - 40, rt); ctx.stroke(); }
      ctx.textAlign = 'left'; ctx.fillStyle = m.rest ? P.mu : P.ink; var nm = m.name + (m.cook ? ' (gegart)' : '');
      nm = xFit(ctx, nm, iw - 160, fs, 600, FB, 20); ctx.fillText(nm, pad + 40, ry);
      if (!m.rest) { ctx.textAlign = 'right'; ctx.font = '700 ' + fs + 'px ' + FM; ctx.fillStyle = P.ink; ctx.fillText(r0(m.g) + ' g', W - pad - 40, ry); }
    });
  }
  function xLogo(ctx, W, H, P, bot) {
    ctx.textAlign = 'center'; ctx.fillStyle = P.mu; ctx.font = '800 30px ' + FD; ctx.fillText('TANKPLAN', W / 2, bot + 48);
  }
  function xEff(o) {
    if (!o.photo) return 'none';
    if (o.tpl === 'kreis' && o.mode === 'voll') return 'kreis';
    return o.mode === 'voll' ? 'voll' : 'kreis';
  }
  function xDraw(cv, o, scale) {
    var f = xFmt(o.fmt), W = o.tpl === 'kreis' ? 1080 : f[2], H = o.tpl === 'kreis' ? 1080 : f[3];
    cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
    var ctx = cv.getContext('2d'); ctx.setTransform(scale, 0, 0, scale, 0, 0); ctx.clearRect(0, 0, W, H);
    o.eff = xEff(o);
    var P = xPal(o, xTheme(o.th)[2]), X = o.X, story = H > 1700, top = story ? 230 : 96, bot = H - (story ? 300 : 96);
    if (o.tpl === 'kreis') {
      if (o.bg !== 'transp') { var gr = ctx.createLinearGradient(0, 0, W * 0.3, H); gr.addColorStop(0, P.bg[0]); gr.addColorStop(1, P.bg[1]); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H); }
      xTplKreis(ctx, W, H, o, X, P);
      return { W: W, H: H };
    }
    xBg(ctx, W, H, o, P);
    if (o.tpl === 'donut') xTplDonut(ctx, W, H, o, X, P, top, bot);
    else if (o.tpl === 'bars') xTplBars(ctx, W, H, o, X, P, top, bot);
    else xTplFoods(ctx, W, H, o, X, P, top, bot);
    if (o.logo) xLogo(ctx, W, H, P, bot);
    return { W: W, H: H };
  }

  /* --- Overlay --- */
  function xSlug(s) { return String(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  function xOpts() { return { tpl: xs.tpl, th: xs.th, fmt: xs.fmt, mode: xs.mode, bg: xs.bg, text: xs.text, logo: xs.logo, photo: xs.photo, zoom: xs.zoom, ox: xs.ox, oy: xs.oy, X: xs.X }; }
  function xRedraw() {
    var cv = document.getElementById('xo-cv'); if (!cv || !xs) return;
    var wrap = cv.parentNode; wrap.className = 'xo-cv' + (xs.tpl === 'kreis' && xs.bg === 'transp' ? ' chk' : '');
    xDraw(cv, xOpts(), 0.6); xFitPrev();
  }
  function xFitPrev() {
    var cv = document.getElementById('xo-cv'), box = document.getElementById('xo-prev'); if (!cv || !box) return;
    var bw = box.clientWidth - 24, bh = box.clientHeight - 24, ar = cv.width / cv.height, w = bw, h = w / ar;
    if (h > bh) { h = bh; w = h * ar; }
    cv.style.width = Math.max(40, Math.floor(w)) + 'px'; cv.style.height = Math.max(40, Math.floor(h)) + 'px';
  }
  function xSeg(label, key, opts, cur, dis) {
    return '<div class="xo-sec"><div class="eyebrow">' + label + '</div><div class="seg" role="group" aria-label="' + label + '">' + opts.map(function (x) {
      var d = dis && dis.indexOf(x[0]) >= 0;
      return '<button type="button" data-x="' + key + '" data-v="' + x[0] + '" aria-pressed="' + (cur === x[0]) + '"' + (d ? ' disabled' : '') + '>' + esc(x[1]) + '</button>';
    }).join('') + '</div></div>';
  }
  function xBody() {
    var h = '', tpl = xs.tpl;
    h += '<div class="xo-sec"><div class="eyebrow">Vorlage</div><div class="chips" role="group" aria-label="Vorlage">' + XTPL.map(function (x) { return '<button type="button" class="chip' + (tpl === x[0] ? ' on' : '') + '" data-x="tpl" data-v="' + x[0] + '" aria-pressed="' + (tpl === x[0]) + '">' + esc(x[1]) + '</button>'; }).join('') + '</div></div>';
    h += '<div class="xo-sec"><div class="eyebrow">Farben</div><div class="xo-sw" role="group" aria-label="Farbdesign">' + XTHEMES.map(function (x) {
      var p = x[2];
      return '<button type="button" class="xo-s" data-x="th" data-v="' + x[0] + '" aria-pressed="' + (xs.th === x[0]) + '" aria-label="' + esc(x[1]) + '"><span class="xo-chip" style="background:linear-gradient(135deg,' + p.bg[0] + ',' + p.bg[1] + ')"><i style="background:' + p.c + '"></i><i style="background:' + p.p + '"></i><i style="background:' + p.f + '"></i></span><span>' + esc(x[1]) + '</span></button>';
    }).join('') + '</div></div>';
    h += '<div class="xo-sec"><div class="eyebrow">Foto</div>';
    h += '<div class="xo-ph"><label class="btn ghost sm xo-file">' + (xs.photo ? 'Anderes Foto' : 'Foto auswählen') + '<input type="file" accept="image/*" id="xo-file"></label>' + (xs.photo ? '<button type="button" class="btn ghost sm" data-x="nophoto">Foto entfernen</button>' : '') + '</div>';
    if (xs.photo) {
      h += '<div class="seg" role="group" aria-label="Fotoform" style="margin-top:10px">' + [['kreis', 'Kreis-Ausschnitt'], ['voll', 'Ganzes Foto']].map(function (x) {
        var d = tpl === 'kreis' && x[0] === 'voll';
        return '<button type="button" data-x="mode" data-v="' + x[0] + '" aria-pressed="' + (xEff(xOpts()) === x[0]) + '"' + (d ? ' disabled' : '') + '>' + x[1] + '</button>';
      }).join('') + '</div>';
      h += '<label class="f" for="xo-zoom" style="margin-top:10px">Zoom<input id="xo-zoom" type="range" min="1" max="3" step="0.01" value="' + xs.zoom + '"></label><p class="note" style="margin:2px 0 0">Foto in der Vorschau mit dem Finger verschieben.</p>';
    } else h += '<p class="note" style="margin:8px 0 0">Ohne Foto zeigt die Grafik nur Zahlen. Das Foto bleibt auf deinem Gerät und wird nicht gespeichert.</p>';
    h += '</div>';
    h += xSeg('Format', 'fmt', XFMT.map(function (x) { return [x[0], x[1]]; }), xs.fmt);
    if (tpl === 'kreis') {
      h += xSeg('Hintergrund', 'bg', [['transp', 'Transparent'], ['color', 'Farbe']], xs.bg);
      h += '<div class="xo-sec"><label class="xo-chk"><input type="checkbox" id="xo-text"' + (xs.text ? ' checked' : '') + '> Text im Kreis</label></div>';
    }
    h += '<div class="xo-sec"><label class="xo-chk"><input type="checkbox" id="xo-logo"' + (xs.logo ? ' checked' : '') + '> „Tankplan“ unten anzeigen</label></div>';
    return h;
  }
  function xRenderBody() {
    var b = document.getElementById('xo-body'); if (!b) return;
    var st = b.scrollTop; b.innerHTML = xBody(); b.scrollTop = st;
  }
  function xUpdate(redrawBody) { xSavePrefs(); if (redrawBody) xRenderBody(); xRedraw(); }
  function xFilename() { return 'tankplan-' + xSlug(xs.X.label) + '-' + xs.X.day + '-' + xs.tpl + '.png'; }
  function xBlob(cb) {
    var cv = document.createElement('canvas'); xDraw(cv, xOpts(), 1);
    if (cv.toBlob) cv.toBlob(function (b) { cb(b); }, 'image/png'); else cb(null);
  }
  function xStatus(msg) { var s = document.getElementById('xo-st'); if (s) s.textContent = msg || ''; }
  function xLoadPhoto(file) {
    if (!file) return;
    var url = URL.createObjectURL(file), im = new Image();
    im.onload = function () {
      var m = 1800, k = Math.min(1, m / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      xs.photo = c; xs.zoom = 1; xs.ox = 0; xs.oy = 0; if (xs.mode !== 'voll' && xs.mode !== 'kreis') xs.mode = 'kreis'; xUpdate(true);
    };
    im.onerror = function () { URL.revokeObjectURL(url); xStatus('Das Foto konnte nicht geladen werden.'); };
    im.src = url;
  }
  function xClose() {
    var o = document.getElementById('xo'); if (o) o.remove();
    document.removeEventListener('keydown', xKey); window.removeEventListener('resize', xFitPrev);
    document.documentElement.classList.remove('xo-lock');
    var f = xs && xs.focus; xs = null; if (f && f.focus) { try { f.focus({ preventScroll: true }); } catch (e) {} }
  }
  function xKey(e) { if (e.key === 'Escape') xClose(); }
  function xOpen(row, trigger) {
    var p = xPrefs();
    xs = { X: xData(row), tpl: xHas(XTPL, p.tpl) ? p.tpl : 'donut', th: xHas(XTHEMES, p.th) ? p.th : (design === 'kaffee' ? 'kaffee' : design === 'wald' ? 'wald' : design === 'nebel' ? 'nebel' : 'tank'),
      fmt: xHas(XFMT, p.fmt) ? p.fmt : 'sq', mode: p.mode === 'voll' ? 'voll' : 'kreis', bg: p.bg === 'color' ? 'color' : 'transp', text: p.text !== false, logo: !!p.logo,
      photo: null, zoom: 1, ox: 0, oy: 0, focus: trigger, mx: 0, my: 0 };
    var el = document.createElement('div'); el.id = 'xo'; el.className = 'xo'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Mahlzeit als Grafik exportieren');
    var canShare = false;
    try { canShare = !!(navigator.canShare && navigator.share && navigator.canShare({ files: [new File([''], 'a.png', { type: 'image/png' })] })); } catch (e) {}
    el.innerHTML = '<div class="xo-bar"><b>Als Grafik exportieren</b><button type="button" class="x" data-x="close" aria-label="Schließen" id="xo-close">×</button></div>' +
      '<div class="xo-prev" id="xo-prev"><div class="xo-cv"><canvas id="xo-cv" aria-label="Vorschau der Grafik" role="img"></canvas></div></div>' +
      '<div class="xo-body" id="xo-body">' + xBody() + '</div>' +
      '<div class="xo-foot"><div class="xo-st" id="xo-st" role="status"></div><div class="xo-btns"><button type="button" class="btn" data-x="dl">Als Bild laden</button>' + (canShare ? '<button type="button" class="btn ghost" data-x="share">Teilen / Sichern</button>' : '') + '</div></div>';
    document.body.appendChild(el); document.documentElement.classList.add('xo-lock');
    document.addEventListener('keydown', xKey); window.addEventListener('resize', xFitPrev);
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-x]'); if (!b || !xs) return;
      var a = b.dataset.x, v = b.dataset.v;
      if (a === 'close') { xClose(); return; }
      if (a === 'tpl' || a === 'th' || a === 'fmt' || a === 'mode' || a === 'bg') { xs[a] = v; xUpdate(true); return; }
      if (a === 'nophoto') { xs.photo = null; xUpdate(true); return; }
      if (a === 'dl') {
        xStatus('Grafik wird erstellt …');
        xBlob(function (bl) {
          if (!bl) { xStatus('Export wird von diesem Browser nicht unterstützt.'); return; }
          var u = URL.createObjectURL(bl), l = document.createElement('a'); l.href = u; l.download = xFilename(); document.body.appendChild(l); l.click(); l.remove();
          setTimeout(function () { URL.revokeObjectURL(u); }, 15000); xStatus('Fertig: ' + xFilename());
        });
        return;
      }
      if (a === 'share') {
        xBlob(function (bl) {
          if (!bl) { xStatus('Export wird von diesem Browser nicht unterstützt.'); return; }
          var file = new File([bl], xFilename(), { type: 'image/png' });
          navigator.share({ files: [file], title: xs ? xs.X.label : 'Tankplan' }).then(function () { xStatus('Geteilt.'); }).catch(function (er) { if (er && er.name !== 'AbortError') xStatus('Teilen nicht möglich. Nutze „Als Bild laden“.'); });
        });
      }
    });
    el.addEventListener('change', function (e) {
      if (!xs) return;
      if (e.target.id === 'xo-file') { xLoadPhoto(e.target.files && e.target.files[0]); return; }
      if (e.target.id === 'xo-text') { xs.text = e.target.checked; xUpdate(false); return; }
      if (e.target.id === 'xo-logo') { xs.logo = e.target.checked; xUpdate(false); }
    });
    el.addEventListener('input', function (e) { if (xs && e.target.id === 'xo-zoom') { xs.zoom = +e.target.value; xRedraw(); } });
    var cv = document.getElementById('xo-cv'), drag = null;
    cv.addEventListener('pointerdown', function (e) { if (!xs || !xs.photo) return; drag = { x: e.clientX, y: e.clientY }; try { cv.setPointerCapture(e.pointerId); } catch (er) {} e.preventDefault(); });
    cv.addEventListener('pointermove', function (e) {
      if (!drag || !xs) return;
      var k = (cv.width / 0.6) / cv.getBoundingClientRect().width, dx = (e.clientX - drag.x) * k, dy = (e.clientY - drag.y) * k;
      drag.x = e.clientX; drag.y = e.clientY;
      if (xs.mx > 0) xs.ox = Math.max(-1, Math.min(1, xs.ox + dx / xs.mx));
      if (xs.my > 0) xs.oy = Math.max(-1, Math.min(1, xs.oy + dy / xs.my));
      xRedraw();
    });
    ['pointerup', 'pointercancel'].forEach(function (n) { cv.addEventListener(n, function () { drag = null; }); });
    xRedraw();
    var fl = [document.fonts && document.fonts.load('800 60px Archivo'), document.fonts && document.fonts.load('600 30px "Hanken Grotesk"'), document.fonts && document.fonts.load('600 30px "JetBrains Mono"')];
    Promise.all(fl).then(function () { if (xs) xRedraw(); }).catch(function () {});
    var c = document.getElementById('xo-close'); if (c) c.focus({ preventScroll: true });
  }
  function xOpenKey(key, trigger) {
    var r = T.analyze(model(), cur, cur)[0], row = mealRows(r).filter(function (x) { return x.key === key; })[0];
    if (!row || !row.items.length) { flash('Zum Exportieren zuerst Lebensmittel eintragen.'); return; }
    xOpen(row, trigger);
  }

  /* ---------- Mahlzeit auf mehrere Uhrzeiten aufteilen (v29), Fenster hinter den drei Punkten ---------- */
  var APP_VERSION = 49;
  var SPLIT_KEYS = ['frueh', 'mittag', 'abend', 'snack'], SPLIT_MT = { frueh: 'b', mittag: 'l', abend: 'd', snack: 's' };
  var SPLIT_PRE = { 2: [[50, 50], [60, 40], [70, 30], [30, 70]], 3: [[34, 33, 33], [50, 25, 25], [25, 50, 25], [40, 30, 30]], 4: [[25, 25, 25, 25], [40, 20, 20, 20]] };
  var mo = null, lastSplit = null;
  function moAddMin(t, d) { var m = T.tmin(t); if (m === null) return '12:00'; return T.tfmt(Math.min(23 * 60 + 55, m + d)); }
  function moShares(n) { var o = [], b = Math.floor(100 / n), i; for (i = 0; i < n; i++) o.push(b); o[0] += 100 - b * n; return o; }
  function moSetN(n) {
    var first = mo.parts[0] ? mo.parts[0].t : mo.base, sh = moShares(n), old = mo.parts.slice();
    mo.n = n; mo.parts = [];
    for (var i = 0; i < n; i++) mo.parts.push({ t: old[i] ? old[i].t : moAddMin(i ? mo.parts[i - 1].t : first, i ? 110 : 0), w: sh[i] });
  }
  function moSum() { return mo.parts.reduce(function (a, p) { return a + (Number(p.w) || 0); }, 0); }
  function moGramParts(g, ws) {
    var step = g >= 10 ? 1 : 0.5, out = [], used = 0, n = ws.length;
    ws.forEach(function (w, i) {
      var v = i === n - 1 ? g - used : Math.round(g * w / 100 / step) * step;
      v = Math.max(0, Math.round(v * 100) / 100); used += v; out.push(v);
    });
    var bad = out.some(function (v) { return v <= 0; });
    if (bad) { var mx = out.indexOf(Math.max.apply(null, out)); out.forEach(function (v, i) { if (v <= 0) { out[mx] += v; out[i] = 0; } }); }
    return out;
  }
  function moFoodPlan() {
    var ws = mo.parts.map(function (p) { return Number(p.w) || 0; });
    return mo.items.map(function (m) { return { m: m, g: moGramParts(m.g || 0, ws) }; });
  }
  function moFoodPreview() {
    var pl = moFoodPlan();
    return mo.parts.map(function (p, i) {
      var list = [], c = 0;
      pl.forEach(function (x) { if (x.g[i] > 0) { list.push(esc(x.m.name) + ' ' + de(x.g[i], x.g[i] % 1 ? 1 : 0) + ' g'); c += (x.m.c || 0) * x.g[i] / (x.m.g || 1); } });
      return '<div class="mo-pv"><b>' + esc(p.t || '–') + ' · ' + (Number(p.w) || 0) + ' %</b><span>' + (list.join(' · ') || 'nichts') + '</span><span>ca. ' + r0(c) + ' g Carbs</span></div>';
    }).join('');
  }
  function moTargetKeys() {
    var r = T.analyze(model(), cur, cur)[0], mt = r.match, kind = mo.kind, used = {}, max = 0, keys = [], srcInst = T.slotInst(mo.srcKey);
    mt.slots.forEach(function (x) { if (x.s.kind === kind) max = Math.max(max, x.inst); });
    mt.more.forEach(function (g) { if (g.kind === kind) max = Math.max(max, g.inst); });
    used[srcInst] = 1; keys.push(mo.srcKey);
    for (var i = 1; i < mo.n; i++) {
      var tm = T.tmin(mo.parts[i].t), hit = null;
      mt.slots.forEach(function (x) { if (!hit && x.s.kind === kind && !used[x.inst] && !x.items.length && Math.abs(x.s.at - tm) <= 5) hit = x; });
      var inst = hit ? hit.inst : ++max; used[inst] = 1; keys.push(kind + '#' + inst);
    }
    return keys;
  }
  function moApplyFood() {
    var keys = moTargetKeys(), pl = moFoodPlan(), now = Date.now(), added = [], changed = [];
    pl.forEach(function (x) {
      var m = x.m, g0 = m.g || 0, old = Object.assign({}, m), first = true;
      mo.parts.forEach(function (p, i) {
        var gi = x.g[i]; if (!(gi > 0)) return;
        var f = g0 > 0 ? gi / g0 : 1, tgt = first ? m : Object.assign({}, old, { id: uid() });
        ['kcal', 'c', 'p', 'f', 'fi'].forEach(function (k) { if (old[k]) tgt[k] = old[k] * f; });
        tgt.g = gi; tgt.t = p.t; tgt.slot = keys[i]; tgt.u = now;
        if (first) changed.push(old); else { S.meals.push(tgt); added.push(tgt.id); }
        first = false;
      });
    });
    return { keys: keys, added: added, changed: changed };
  }
  function moUndo() {
    if (!lastSplit) return;
    var ls = lastSplit; lastSplit = null;
    S.meals = S.meals.filter(function (m) { return ls.added.indexOf(m.id) < 0; });
    ls.added.forEach(function (id) { S.del.push({ t: 'meals', id: id }); });
    ls.changed.forEach(function (o) { var m = S.meals.filter(function (x) { return x.id === o.id; })[0]; if (m) { Object.assign(m, o); m.u = Date.now(); } });
    save(); render(); flash('Aufteilung rückgängig gemacht.');
  }
  function moInit() {
    if (mo.cur) { mo.n = mo.cur.length; mo.parts = mo.cur.map(function (p) { return { t: p.t, w: p.w }; }); }
    else { mo.parts = [{ t: mo.base, w: 50 }]; moSetN(2); }
  }
  function moCheck() {
    var sum = moSum(), ts = {}, msg = '';
    if (mo.n > 1) {
      mo.parts.forEach(function (p) { if (!/^\d{1,2}:\d{2}$/.test(p.t || '')) msg = 'Bitte bei jedem Teil eine Uhrzeit eintragen.'; ts[p.t] = 1; });
      if (!msg && Object.keys(ts).length < mo.n) msg = 'Die Uhrzeiten müssen verschieden sein.';
      if (!msg && mo.parts.some(function (p) { return !(Number(p.w) >= 1); })) msg = 'Jeder Teil braucht mindestens 1 %.';
      if (!msg && sum !== 100) msg = 'Die Anteile ergeben zusammen ' + sum + ' %. Es müssen 100 % sein.';
    }
    return msg;
  }
  function moBody() {
    var h = '';
    if (mo.step === 'menu') {
      if (!mo.noPlan) h += '<button type="button" class="mo-opt" data-m="split"><b>Auf mehrere Uhrzeiten aufteilen</b><span>Zum Beispiel ein Pausenbrot, das du zur Hälfte in der ersten und zur Hälfte in der zweiten Pause isst.</span>' +
        (mo.cur ? '<em>Aktiv: ' + mo.cur.map(function (p) { return esc(p.t) + ' (' + p.w + ' %)'; }).join(' · ') + '</em>' : '') + '</button>';
      if (mo.items.length) h += '<button type="button" class="mo-opt" data-m="food"><b>Eingetragenes Essen aufteilen</b><span>Nur für diesen Tag: Die ' + mo.items.length + ' eingetragenen Lebensmittel werden im gewählten Verhältnis auf mehrere Uhrzeiten verteilt, zum Beispiel halb um 9:50 und halb um 11:40 Uhr.</span></button>';
      if (lastSplit && lastSplit.day === cur) h += '<button type="button" class="mo-opt" data-m="undo"><b>Letzte Aufteilung rückgängig machen</b><span>' + esc(lastSplit.label) + ' wieder zusammenfügen.</span></button>';
      return h;
    }
    var food = mo.mode === 'food';
    h += '<p class="note" style="margin:0 0 12px">' + (food ? 'Jedes eingetragene Lebensmittel aus ' + esc(mo.label) + ' wird im gewählten Verhältnis auf die Uhrzeiten verteilt. Das gilt nur für diesen Tag.' : esc(mo.label) + ' wird in mehrere Teile geteilt. Das gilt für jeden Tag, bis du es wieder änderst. Standardzeit: ' + esc(mo.base) + '.') + '</p>';
    h += '<div class="eyebrow" style="margin-bottom:6px">Wie oft essen?</div><div class="seg" role="group" aria-label="Anzahl der Uhrzeiten">' +
      (food ? [[2, '2×'], [3, '3×'], [4, '4×']] : [[1, 'Nicht aufteilen'], [2, '2×'], [3, '3×'], [4, '4×']]).map(function (x) { return '<button type="button" data-m="n" data-v="' + x[0] + '" aria-pressed="' + (mo.n === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>';
    if (mo.n > 1) {
      h += '<div class="eyebrow" style="margin:14px 0 6px">Anteile</div><div class="chips" role="group" aria-label="Vorschläge für die Anteile">' +
        SPLIT_PRE[mo.n].map(function (a, i) { return '<button type="button" class="chip" data-m="pre" data-v="' + i + '">' + a.join(' / ') + '</button>'; }).join('') + '</div>';
      h += '<div class="mo-parts">' + mo.parts.map(function (p, i) {
        var c = !food && mo.total > 0 ? ' · ca. ' + r0(mo.total * (Number(p.w) || 0) / 100) + ' g Carbs' : '';
        return '<div class="mo-part"><span class="mo-n">' + (i + 1) + '</span><label class="f" for="mo-t' + i + '">Uhrzeit<input id="mo-t' + i + '" type="time" data-i="' + i + '" data-k="t" value="' + esc(p.t) + '"></label>' +
          '<label class="f" for="mo-w' + i + '">Anteil (%)<input id="mo-w' + i + '" type="number" inputmode="numeric" min="1" max="99" step="1" data-i="' + i + '" data-k="w" value="' + p.w + '"></label><span class="mo-c" id="mo-c' + i + '">' + (c ? c.slice(3) : '') + '</span></div>';
      }).join('') + '</div><p class="note" id="mo-sum" style="margin:6px 0 0"></p>' + (food ? '<div class="eyebrow" style="margin:14px 0 6px">So wird es aufgeteilt</div><div class="mo-pvs" id="mo-pv"></div>' : '');
    } else if (mo.cur) h += '<p class="note" style="margin:12px 0 0">Mit „Speichern“ wird die Aufteilung aufgehoben und es gilt wieder eine Uhrzeit.</p>';
    if (mo.role && !food) h += '<p class="note" style="margin:12px 0 0">Heute liegt diese Mahlzeit ums Training. Für Mahlzeiten direkt vor oder nach einer Einheit gilt die Aufteilung nicht, sie wirkt an den übrigen Tagen.</p>';
    h += '<p class="alert" id="mo-err" role="alert" hidden></p>';
    h += '<div style="display:flex;gap:8px;margin-top:14px"><button type="button" class="btn" id="mo-save" data-m="save">' + (food ? 'Essen aufteilen' : mo.n === 1 ? (mo.cur ? 'Aufteilung aufheben' : 'Speichern') : 'Speichern') + '</button><button type="button" class="btn ghost" data-m="back">Zurück</button></div>';
    return h;
  }
  function moPaint() {
    var b = document.getElementById('mo-body'); if (!b || !mo) return;
    b.innerHTML = moBody(); moStatus();
    var t = document.getElementById('mo-title'); if (t) t.textContent = mo.step === 'menu' ? mo.label + ' · Optionen' : mo.mode === 'food' ? 'Eingetragenes Essen aufteilen' : 'Auf mehrere Uhrzeiten aufteilen';
  }
  function moStatus() {
    if (!mo || mo.step !== 'split') return;
    var msg = moCheck(), sum = document.getElementById('mo-sum'), sv = document.getElementById('mo-save');
    if (sum) { sum.textContent = mo.n > 1 ? 'Summe: ' + moSum() + ' %' : ''; sum.style.color = moSum() === 100 ? '' : 'var(--low)'; }
    var er = document.getElementById('mo-err'); if (er) { er.hidden = !msg; er.textContent = msg; }
    if (sv) sv.disabled = !!msg;
    var pv = document.getElementById('mo-pv'); if (pv) pv.innerHTML = msg ? '<p class="note">Erst die Angaben oben korrigieren.</p>' : moFoodPreview();
    mo.parts.forEach(function (p, i) { var c = document.getElementById('mo-c' + i); if (c) c.textContent = mo.mode !== 'food' && mo.total > 0 && Number(p.w) > 0 ? 'ca. ' + r0(mo.total * Number(p.w) / 100) + ' g Carbs' : ''; });
  }
  function moClose() {
    var o = document.getElementById('mo'); if (o) o.remove();
    document.removeEventListener('keydown', moKey); document.documentElement.classList.remove('xo-lock');
    var f = mo && mo.focus; mo = null; if (f && f.focus) { try { f.focus({ preventScroll: true }); } catch (e) {} }
  }
  function moKey(e) { if (e.key === 'Escape') moClose(); }
  function moSave() {
    var msg = moCheck(); if (msg) { moStatus(); return; }
    if (mo.mode === 'food') {
      var res = moApplyFood();
      lastSplit = { day: cur, label: mo.label, added: res.added, changed: res.changed };
      var lbl = mo.label, nn = mo.n, tms = mo.parts.map(function (p) { return p.t; }).join(', ');
      save(); moClose(); render(); flash(lbl + ' ist auf ' + nn + ' Uhrzeiten verteilt (' + tms + ').'); return;
    }
    var sp = Object.assign({}, S.profile.splits || {}), txt;
    if (mo.n === 1) { delete sp[mo.kind]; txt = mo.label + ' hat wieder eine Uhrzeit.'; }
    else { sp[mo.kind] = mo.parts.map(function (p) { return { t: p.t, w: Number(p.w) }; }); }
    var nv = T.normSplits(sp).splits;
    if (nv) S.profile.splits = nv; else delete S.profile.splits;
    if (mo.n > 1) txt = mo.label + ' ist jetzt auf ' + mo.n + ' Uhrzeiten aufgeteilt: ' + (nv[mo.kind] || []).map(function (p) { return p.t + ' (' + p.w + ' %)'; }).join(', ') + '.';
    S.profileU = Date.now(); save(); moClose(); render(); flash(txt);
  }
  function moOpenKey(key, trigger) {
    var r = T.analyze(model(), cur, cur)[0], row = mealRows(r).filter(function (x) { return x.key === key; })[0];
    if (!row || SPLIT_KEYS.indexOf(row.kind) < 0 || (!row.plan && !row.items.length)) return;
    var mt = Object.assign({}, T.DEF_MT, S.profile.mt || {}), existing = row.plan ? (T.normSplits(S.profile.splits).splits || {})[row.kind] || null : null;
    var pl = row.plan || { c: 0 }, total = pl.part ? pl.c * 100 / pl.part.w : pl.c;
    mo = { items: row.items.slice(), srcKey: key, mode: row.plan ? 'plan' : 'food', noPlan: !row.plan, kind: row.kind, label: row.plan ? T.KINDS[row.kind] : row.label, step: row.plan ? 'menu' : 'split', base: row.plan ? mt[SPLIT_MT[row.kind]] : (row.time || firstTime(row.items) || mt[SPLIT_MT[row.kind]]), cur: existing, n: existing ? existing.length : 2, role: !!pl.role, total: total, focus: trigger, parts: [] };
    if (existing) mo.parts = existing.map(function (p) { return { t: p.t, w: p.w }; });
    else { mo.parts = [{ t: mo.base, w: 50 }]; moSetN(2); }
    var el = document.createElement('div'); el.id = 'mo'; el.className = 'mo';
    el.innerHTML = '<div class="mo-back" data-m="close"></div><div class="mo-card" role="dialog" aria-modal="true" aria-labelledby="mo-title"><div class="mo-head"><b id="mo-title"></b><button type="button" class="x" data-m="close" aria-label="Schließen" id="mo-close">×</button></div><div id="mo-body"></div></div>';
    document.body.appendChild(el); document.documentElement.classList.add('xo-lock'); document.addEventListener('keydown', moKey);
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-m]'); if (!b || !mo) return;
      var a = b.dataset.m, v = b.dataset.v;
      if (a === 'close') { moClose(); return; }
      if (a === 'split' || a === 'food') { mo.mode = a === 'food' ? 'food' : 'plan'; mo.step = 'split'; moInit(); moPaint(); return; }
      if (a === 'undo') { moClose(); moUndo(); return; }
      if (a === 'back') { if (mo.noPlan) { moClose(); return; } mo.step = 'menu'; moPaint(); return; }
      if (a === 'n') { moSetN(+v); moPaint(); return; }
      if (a === 'pre') { var pr = SPLIT_PRE[mo.n][+v]; mo.parts.forEach(function (p, i) { p.w = pr[i]; }); moPaint(); return; }
      if (a === 'save') moSave();
    });
    el.addEventListener('input', function (e) {
      var t = e.target; if (!mo || !t.dataset || t.dataset.i === undefined) return;
      var p = mo.parts[+t.dataset.i]; if (!p) return;
      if (t.dataset.k === 'w') p.w = t.value === '' ? 0 : Math.round(Number(t.value)); else p.t = t.value;
      moStatus();
    });
    moPaint();
    var c = document.getElementById('mo-close'); if (c) c.focus({ preventScroll: true });
  }
  function splitsHtml() {
    var sp = T.normSplits(S.profile.splits).splits; if (!sp) return '';
    return '<section class="card"><div class="eyebrow" style="margin-bottom:6px">Aufgeteilte Mahlzeiten</div><ul class="rl-act">' + SPLIT_KEYS.filter(function (k) { return sp[k]; }).map(function (k) {
      return '<li>' + esc(T.KINDS[k]) + ': ' + sp[k].map(function (p) { return esc(p.t) + ' (' + p.w + ' %)'; }).join(' · ') + ' <button type="button" class="btn ghost sm" data-a="splitoff" data-k="' + k + '">Aufheben</button></li>';
    }).join('') + '</ul><p class="note" style="margin-bottom:0">Einstellen kannst du das in „Essen“ hinter den drei Punkten der Mahlzeit.</p></section>';
  }
  function versionHtml() {
    return '<p class="note ver">Tankplan · Version ' + APP_VERSION + ' <span id="ver-sw"></span></p>';
  }
  function fillVersion() {
    var el = document.getElementById('ver-sw'); if (!el || !window.caches || !caches.keys) return;
    caches.keys().then(function (ks) {
      var k = ks.filter(function (x) { return /^tankplan-v/.test(x); }).sort().pop();
      if (k && document.getElementById('ver-sw')) document.getElementById('ver-sw').textContent = '· installiert: ' + k.replace('tankplan-', '');
    }).catch(function () {});
  }

  /* ---------- Mahlzeit planen (v31): feste Makros für eine Mahlzeit, die anderen Mahlzeiten passen sich an ---------- */
  var pm = null, PM_PRE = [[50, 20, 30], [60, 15, 25], [30, 40, 30], [40, 30, 30]];
  function pmCalc() {
    if (pm.mode === 'k') {
      var k = Number(pm.kcal) || 0;
      return { c: Math.round(k * (Number(pm.pc) || 0) / 400), p: Math.round(k * (Number(pm.pp) || 0) / 400), f: Math.round(k * (Number(pm.pf) || 0) / 900) };
    }
    return { c: Math.round(Number(pm.c) || 0), p: Math.round(Number(pm.p) || 0), f: Math.round(Number(pm.f) || 0) };
  }
  function pmCheck() {
    if (!/^\d{1,2}:\d{2}$/.test(pm.t || '')) return 'Bitte eine Uhrzeit eintragen.';
    if (pm.mode === 'k') {
      if (!(Number(pm.kcal) > 0)) return 'Bitte die Kalorien eintragen.';
      var sum = (Number(pm.pc) || 0) + (Number(pm.pp) || 0) + (Number(pm.pf) || 0);
      if (sum !== 100) return 'Die Prozente ergeben zusammen ' + sum + ' %. Es müssen 100 % sein.';
    }
    var m = pmCalc();
    if (m.c + m.p + m.f <= 0) return 'Bitte Carbs, Eiweiß oder Fett eintragen.';
    if (m.c > 600 || m.p > 200 || m.f > 200) return 'Maximal 600 g Carbs, 200 g Eiweiß und 200 g Fett.';
    return '';
  }
  function pmBody() {
    var h = '', g = pm.mode === 'g';
    h += '<label class="f" for="pm-n" style="margin-bottom:10px">Name<input id="pm-n" type="text" maxlength="30" data-pk="name" placeholder="z. B. Restaurant, Kuchen, Pizza" value="' + esc(pm.name) + '"></label>';
    h += '<label class="f" for="pm-t" style="margin-bottom:10px">Uhrzeit<input id="pm-t" type="time" data-pk="t" value="' + esc(pm.t) + '"></label>';
    h += '<div class="eyebrow" style="margin-bottom:6px">Eingabe</div><div class="seg" role="group" aria-label="Art der Eingabe">' + [['g', 'Gramm'], ['k', 'kcal + %']].map(function (x) { return '<button type="button" data-p="mode" data-v="' + x[0] + '" aria-pressed="' + (pm.mode === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>';
    if (g) {
      h += '<div class="pm-grid"><label class="f" for="pm-c">Carbs (g)<input id="pm-c" type="number" inputmode="numeric" min="0" max="600" data-pk="c" value="' + esc(pm.c) + '"></label>' +
        '<label class="f" for="pm-p">Eiweiß (g)<input id="pm-p" type="number" inputmode="numeric" min="0" max="200" data-pk="p" value="' + esc(pm.p) + '"></label>' +
        '<label class="f" for="pm-f">Fett (g)<input id="pm-f" type="number" inputmode="numeric" min="0" max="200" data-pk="f" value="' + esc(pm.f) + '"></label></div>';
    } else {
      h += '<label class="f" for="pm-k" style="margin-top:10px">Kalorien (kcal)<input id="pm-k" type="number" inputmode="numeric" min="0" max="3000" step="10" data-pk="kcal" value="' + esc(pm.kcal) + '"></label>' +
        '<div class="eyebrow" style="margin:12px 0 6px">Verteilung (% der kcal)</div><div class="chips" role="group" aria-label="Vorschläge">' + PM_PRE.map(function (a, i) { return '<button type="button" class="chip" data-p="pre" data-v="' + i + '">' + a.join(' / ') + '</button>'; }).join('') + '</div>' +
        '<div class="pm-grid"><label class="f" for="pm-pc">Carbs (%)<input id="pm-pc" type="number" inputmode="numeric" min="0" max="100" data-pk="pc" value="' + esc(pm.pc) + '"></label>' +
        '<label class="f" for="pm-pp">Eiweiß (%)<input id="pm-pp" type="number" inputmode="numeric" min="0" max="100" data-pk="pp" value="' + esc(pm.pp) + '"></label>' +
        '<label class="f" for="pm-pf">Fett (%)<input id="pm-pf" type="number" inputmode="numeric" min="0" max="100" data-pk="pf" value="' + esc(pm.pf) + '"></label></div><p class="note" style="margin:4px 0 0">Reihenfolge: Carbs / Eiweiß / Fett.</p>';
    }
    h += '<p class="pm-res" id="pm-res" aria-live="polite"></p>';
    h += '<label class="f" for="pm-r" style="margin-top:12px">Ersetzt eine geplante Mahlzeit?<select id="pm-r" data-pk="rep"><option value="">Nein, zusätzliche Mahlzeit</option>' + SPLIT_KEYS.map(function (k) { return '<option value="' + k + '"' + (pm.rep === k ? ' selected' : '') + '>Ja, ' + esc(T.KINDS[k]) + '</option>'; }).join('') + '</select></label>';
    h += '<p class="alert" id="pm-err" role="alert" hidden></p>';
    h += '<div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap"><button type="button" class="btn" id="pm-save" data-p="save">' + (pm.id ? 'Änderungen speichern' : 'Mahlzeit planen') + '</button><button type="button" class="btn ghost" data-p="close">Abbrechen</button>' + (pm.id ? '<button type="button" class="btn danger" data-p="del">Entfernen</button>' : '') + '</div>';
    return h;
  }
  function pmStatus() {
    if (!pm) return;
    var msg = pmCheck(), m = pmCalc(), res = document.getElementById('pm-res'), er = document.getElementById('pm-err'), sv = document.getElementById('pm-save'), t = pm.targ;
    if (res) {
      var kc = 4 * m.c + 4 * m.p + 9 * m.f, left = '';
      if (t) {
        left = ' Tagesziel: ' + r0(t.c) + ' g Carbs, ' + r0(t.p) + ' g Eiweiß, ' + r0(t.f) + ' g Fett. Für die übrigen Mahlzeiten bleiben ca. ' + Math.max(0, r0(t.c - m.c)) + ' g Carbs, ' + Math.max(0, r0(t.p - m.p)) + ' g Eiweiß und ' + Math.max(0, r0(t.f - m.f)) + ' g Fett.';
        if (m.c > t.c || m.p > t.p || m.f > t.f) left += ' Das ist mehr als dein Tagesziel, die anderen Mahlzeiten fallen dann sehr klein aus.';
      }
      res.innerHTML = '<b>' + m.c + ' g Carbs · ' + m.p + ' g Eiweiß · ' + m.f + ' g Fett · ' + r0(kc) + ' kcal</b>' + esc(left);
    }
    if (er) { er.hidden = !msg; er.textContent = msg; }
    if (sv) sv.disabled = !!msg;
  }
  function pmPaint() { var b = document.getElementById('pm-body'); if (!b || !pm) return; b.innerHTML = pmBody(); pmStatus(); }
  function pmClose() {
    var o = document.getElementById('pm'); if (o) o.remove();
    document.removeEventListener('keydown', pmKey); document.documentElement.classList.remove('xo-lock');
    var f = pm && pm.focus; pm = null; if (f && f.focus) { try { f.focus({ preventScroll: true }); } catch (e) {} }
  }
  function pmKey(e) { if (e.key === 'Escape') pmClose(); }
  function pmSave() {
    var msg = pmCheck(); if (msg) { pmStatus(); return; }
    var m = pmCalc(), item = { id: pm.id || uid(), name: (pm.name || '').trim() || 'Geplante Mahlzeit', t: pm.t, c: m.c, p: m.p, f: m.f, rep: pm.rep || '' };
    var all = S.profile.planned || (S.profile.planned = {}), arr = (all[cur] || []).filter(function (x) { return x.id !== item.id; });
    if (arr.length >= 6) { pmStatus(); flash('Pro Tag sind höchstens 6 geplante Mahlzeiten möglich.'); return; }
    arr.push(item); all[cur] = arr;
    var old = T.addDays(T.today(), -45); Object.keys(all).forEach(function (d) { if (d < old) delete all[d]; });
    S.profileU = Date.now(); var nm = item.name; save(); pmClose(); render(); flash('„' + nm + '“ ist für ' + item.t + ' Uhr geplant. Die anderen Mahlzeiten haben sich angepasst.');
  }
  function pmOpen(id, trigger) {
    var r = T.analyze(model(), cur, cur)[0], ex = id ? ((S.profile.planned || {})[cur] || []).filter(function (x) { return x.id === id; })[0] : null;
    if (id && !ex) return;
    pm = { id: ex ? ex.id : '', name: ex ? ex.name : '', t: ex ? ex.t : (cur === T.today() ? nowHM() : '12:00'), mode: 'g', c: ex ? ex.c : '', p: ex ? ex.p : '', f: ex ? ex.f : '', kcal: '', pc: 50, pp: 20, pf: 30, rep: ex ? ex.rep : '', targ: r.t, focus: trigger };
    var el = document.createElement('div'); el.id = 'pm'; el.className = 'mo';
    el.innerHTML = '<div class="mo-back" data-p="close"></div><div class="mo-card" role="dialog" aria-modal="true" aria-labelledby="pm-title"><div class="mo-head"><b id="pm-title">' + (ex ? 'Geplante Mahlzeit' : 'Mahlzeit planen') + '</b><button type="button" class="x" data-p="close" aria-label="Schließen" id="pm-close">×</button></div>' +
      '<p class="note" style="margin:0 0 12px">Plane eine Mahlzeit mit festen Makros für diesen Tag (' + esc(T.dayLabel ? T.dayLabel(cur) : cur) + '). Tankplan zieht sie vom Tagesziel ab und rechnet die anderen Mahlzeiten neu.</p><div id="pm-body"></div></div>';
    document.body.appendChild(el); document.documentElement.classList.add('xo-lock'); document.addEventListener('keydown', pmKey);
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-p]'); if (!b || !pm) return;
      var a = b.dataset.p, v = b.dataset.v;
      if (a === 'close') { pmClose(); return; }
      if (a === 'mode') { if (pm.mode !== v) { var cc = pmCalc(); if (v === 'k') { pm.kcal = r0(4 * cc.c + 4 * cc.p + 9 * cc.f) || ''; var kk = 4 * cc.c + 4 * cc.p + 9 * cc.f; if (kk > 0) { pm.pc = Math.round(100 * 4 * cc.c / kk); pm.pp = Math.round(100 * 4 * cc.p / kk); pm.pf = 100 - pm.pc - pm.pp; } } else { pm.c = cc.c || ''; pm.p = cc.p || ''; pm.f = cc.f || ''; } pm.mode = v; pmPaint(); } return; }
      if (a === 'pre') { var pr = PM_PRE[+v]; pm.pc = pr[0]; pm.pp = pr[1]; pm.pf = pr[2]; pmPaint(); return; }
      if (a === 'del') { var all = S.profile.planned || {}, arr = (all[cur] || []).filter(function (x) { return x.id !== pm.id; }); if (arr.length) all[cur] = arr; else delete all[cur]; if (!Object.keys(all).length) delete S.profile.planned; S.profileU = Date.now(); save(); pmClose(); render(); flash('Geplante Mahlzeit entfernt.'); return; }
      if (a === 'save') pmSave();
    });
    el.addEventListener('input', function (e) { var k = e.target.dataset && e.target.dataset.pk; if (!pm || !k) return; pm[k] = e.target.value; pmStatus(); });
    el.addEventListener('change', function (e) { var k = e.target.dataset && e.target.dataset.pk; if (!pm || !k) return; pm[k] = e.target.value; pmStatus(); });
    pmPaint();
    var c = document.getElementById('pm-close'); if (c) c.focus({ preventScroll: true });
  }
  function rowMenu(key, trigger) {
    var r = T.analyze(model(), cur, cur)[0], row = mealRows(r).filter(function (x) { return x.key === key; })[0];
    if (row && row.plan && row.plan.pid) pmOpen(row.plan.pid, trigger); else moOpenKey(key, trigger);
  }


  /* ---------- Tutorial (v35) ---------- */
  var tour = null;
  function tourSet(v) { try { localStorage.setItem(TOURKEY, v); } catch (e) {} }
  var TOPICS = [['start', 'Was ist Tankplan?'], ['heute', 'Die Heute-Ansicht'], ['profil', 'Profil einrichten'], ['konto', 'Konto, Trainer-Link und mehr'], ['essen', 'Mahlzeiten und Essen'], ['plan', 'Training eintragen'], ['aus', 'Auswertung und Gewicht']];
  var PLAN_PROMPT = 'Ich schicke dir einen Screenshot meines Trainingsplans. Schreibe jede Einheit in eine eigene Zeile, ohne Kommas, in genau diesem Format: Datum Uhrzeit Dauer min Titel TSS kJ. Beispiel: 09.11.2026 17:30 90 min Rad Intervalle 75 TSS 650 kJ. Nimm das Datum als TT.MM.JJJJ. Steht kein Datum im Screenshot, nimm den Wochentag (Mo, Di, Mi, Do, Fr, Sa, So). Steht im Screenshot keine Uhrzeit, frage mich einmal nach den Uhrzeiten, bevor du die Zeilen ausgibst. Lass TSS oder kJ weg, wenn sie nicht im Screenshot stehen. Gib nur die Zeilen aus, ohne Text davor oder danach.';
  /* Hilfen: Elemente finden */
  function tq(sl) { try { return document.querySelector(sl); } catch (e) { return null; } }
  function tcard(sl) { var e = tq(sl); return e ? (e.closest('.card') || e) : null; }
  function thead(txt) { var l = document.querySelectorAll('.sec-head'); for (var i = 0; i < l.length; i++) if (l[i].textContent.indexOf(txt) === 0) return l[i]; return null; }
  function tsection(txt) { var h = thead(txt); if (!h) return null; var out = [h], n = h.nextElementSibling; while (n && !n.classList.contains('sec-head')) { out.push(n); n = n.nextElementSibling; } return out; }
  function teyebrow(txt) { var l = document.querySelectorAll('.card .eyebrow'); for (var i = 0; i < l.length; i++) if (l[i].textContent.indexOf(txt) === 0) return l[i].closest('.card'); return null; }
  function tfirstMeal() { var r = T.analyze(model(), cur, cur)[0], rows = mealRows(r); return rows.length ? rows[0].key : ''; }
  var TSTEPS = [
    { t: 'start', v: 'heute', title: 'Willkommen bei Tankplan', text: 'Tankplan rechnet dir für jeden Tag aus, wie viele <b>Kohlenhydrate, wie viel Eiweiß und Fett</b> du essen solltest, abhängig von deinem Training, und verteilt das auf deine Mahlzeiten. Du trägst Training und Essen ein, die App zeigt dir, was noch offen ist. Das Tutorial geht in Ruhe durch alles und dauert etwa 5 Minuten. Du kannst es jederzeit schließen und später im Profil wieder öffnen.' },
    { t: 'start', v: 'heute', sel: '#tabs', title: 'Die fünf Bereiche', text: 'Unten siehst du die Leiste mit den <b>fünf Bereichen</b> der App. Wir schauen sie jetzt von links nach rechts kurz an. Danach gehen wir jeden Bereich in Ruhe durch. Immer wenn wir in einen anderen Bereich wechseln, markiere ich den Reiter unten und sage es dir.' },
    { t: 'start', v: 'heute', sel: '#tabs [data-t=heute]', title: '1. Reiter: Heute', text: '<b>Heute</b> ist deine Startseite: Tagesziel, Soll und Ist, Training und Mahlzeitenplan für den gewählten Tag, dazu ein Kommentar zum Tag.' },
    { t: 'start', v: 'heute', sel: '#tabs [data-t=plan]', title: '2. Reiter: Plan', text: 'Im <b>Plan</b> trägst du kommendes Training ein, damit die App deinen Bedarf und deine Mahlzeiten danach ausrichten kann.' },
    { t: 'start', v: 'heute', sel: '#tabs [data-t=log]', title: '3. Reiter: Essen', text: 'Unter <b>Essen</b> trägst du ein, was du gegessen hast, Mahlzeit für Mahlzeit.' },
    { t: 'start', v: 'heute', sel: '#tabs [data-t=aus]', title: '4. Reiter: Auswertung', text: 'Die <b>Auswertung</b> zeigt Verläufe über Tage und Wochen, dein Körpergewicht und den Export für die KI.' },
    { t: 'start', v: 'heute', sel: '#tabs [data-t=profil]', title: '5. Reiter: Profil', text: 'Im <b>Profil</b> stellst du dich und die App ein: deine Daten, Essenszeiten, Konto, Regeln. Hier findest du auch dieses Tutorial wieder.' },

    { t: 'heute', v: 'heute', sel: '#tabs [data-t=heute]', title: 'Weiter mit: Heute', text: 'Wir beginnen mit dem Reiter <b>Heute</b> (unten markiert), der Startseite der App.' },
    { t: 'heute', v: 'heute', sel: '.daynav', title: 'Tage wechseln', text: 'Oben links steht das Datum des Tages, der gerade offen ist. Mit <b>‹</b> und <b>›</b> gehst du einen Tag zurück oder vor, mit dem <b>Punkt</b> springst du zurück auf heute. So planst du kommende Tage und trägst Vergangenes nach. Alles darunter gilt immer für den gewählten Tag.' },
    { t: 'heute', v: 'heute', sel: '.lvl', card: true, title: 'Alltagsaktivität', text: 'Stelle hier ein, wie aktiv dein Tag <b>abgesehen vom Training</b> ist, von Stufe 1 bis 5 (zum Beispiel Schule oder Büro gegenüber körperlicher Arbeit). Das verändert dein Kalorienziel. Das Training kommt extra dazu.' },
    { t: 'heute', v: 'heute', sel: '.hero', title: 'Dein Tagesziel', text: 'Die große Zahl sind deine <b>Carbs in Gramm</b> für diesen Tag, darunter steht, wie viel noch offen ist. In der Zeile darunter: das <b>Kalorienziel</b>, wie viel davon Alltag und wie viel Training ist und wie viel du schon gegessen hast. Oben steht der Tagestyp (zum Beispiel Trainingstag) und die Carbs pro kg Körpergewicht.' },
    { t: 'heute', v: 'heute', sel: '.macro', card: true, title: 'Die Balken', text: 'Die Balken zeigen für <b>Kohlenhydrate, Eiweiß, Fett und Ballaststoffe</b>, wie viel du schon gegessen hast und wie hoch dein Ziel ist, zum Beispiel 120 / 252 g. Mit jedem Eintrag füllt sich der Balken.' },
    { t: 'heute', v: 'heute', sel: '.si', card: true, title: 'Soll und Ist', text: 'Hier stehen <b>Soll</b> und <b>Ist</b> nebeneinander. <b>Soll</b> ist das, was du laut Tagesziel heute essen solltest. <b>Ist</b> ist das, was du eingetragen hast. Beides als Kuchendiagramm mit Gramm und dem Anteil an den Kalorien. Dieses Soll und Ist begegnet dir später bei jeder Mahlzeit wieder.' },
    { t: 'heute', v: 'heute', sel: '.chart', card: true, title: 'Essens-Timing', text: 'Das Diagramm zeigt über den Tag, <b>wann du wie viel essen solltest</b> (gestrichelte Balken) und was du gegessen hast (farbige Balken). Die Linie ist eine geschätzte Blutzuckerkurve aus Mahlzeiten und Training, kein Messwert.' },
    { t: 'heute', v: 'heute', els: function () { return tsection('Training'); }, title: 'Training des Tages', text: 'Hier stehen die <b>geplanten und absolvierten Einheiten</b> des Tages mit Uhrzeit, Dauer und Verbrauch. Daraus entsteht dein Mehrbedarf an Carbs rund ums Training. Eine geplante Einheit markierst du hier als absolviert, sobald du sie gemacht hast. Neues Training trägst du im Reiter <b>Plan</b> ein.' },
    { t: 'heute', v: 'heute', els: function () { var a = [thead('Mahlzeitenplan'), tq('.mealtog')]; return a.filter(Boolean); }, title: 'Der Mahlzeitenplan', text: 'Das Herzstück: Tankplan verteilt dein Tagesziel auf einzelne Mahlzeiten und <b>rechnet für jede die Nährwerte</b> aus (Carbs, Eiweiß, Fett). Wie viel wann, hängt von der Uhrzeit und deinem Training ab, denn vor und nach dem Training isst du anders als sonst. Mit dem Schalter zeigst du den Vorschlag (Soll), das Gegessene (Ist) oder beides.' },
    { t: 'heute', v: 'heute', sel: '.slot', card: true, title: 'So liest du eine Mahlzeit', text: 'Links steht das <b>Soll</b> mit Uhrzeit und Gramm für Carbs, Eiweiß und Fett, rechts das <b>Ist</b> mit dem, was du eingetragen hast. Oben rechts zeigt ein Prozentwert, wie viel vom Carb-Ziel der Mahlzeit erreicht ist. Der Satz darunter sagt, worauf es bei dieser Mahlzeit ankommt. Mit <b>Eintragen</b> fügst du Essen hinzu.' },
    { t: 'heute', v: 'heute', sel: '#daynote', card: true, title: 'Kommentar zum Tag', text: 'Hier kannst du zu <b>jedem Tag einen Kommentar</b> schreiben, zum Beispiel: schlecht geschlafen, krank, Rennen, Stress oder etwas Besonderes beim Essen. Er gehört zu dem Tag, den du oben gewählt hast, und wird automatisch gespeichert.' },
    { t: 'heute', v: 'heute', sel: '#daynote', card: true, title: 'Wozu der Kommentar gut ist', text: 'Dein Kommentar steht im <b>Export für die KI-Analyse</b>, damit die KI Auffälligkeiten erklären kann, zum Beispiel warum du an einem Tag wenig gegessen hast. Außerdem sieht ihn dein Trainer in der <b>Trainer-Ansicht</b>, damit er den Hintergrund zu den Zahlen kennt.' },
    { t: 'heute', v: 'heute', find: function () { return teyebrow('Gemüse, Obst'); }, title: 'Gemüse, Obst und Vitamine', text: 'Ganz unten prüft die App, ob du genug <b>Gemüse und Obst</b> gegessen hast. Die Ampel zeigt pro Vitamin, ob reichlich Lebensmittel damit dabei waren (grün). Das ist eine Einschätzung aus deinem Logbuch, kein Messwert.' },

    { t: 'profil', v: 'profil', sel: '#tabs [data-t=profil]', title: 'Weiter mit: Profil', text: 'Jetzt wechseln wir in den Reiter <b>Profil</b> (unten markiert). Dort stellst du ein, wer du bist, wann du isst und wie die App rechnet.' },
    { t: 'profil', v: 'profil', sel: '#profform', card: true, title: 'Dein Profil', text: 'Trage <b>Gewicht, Größe, Alter, Geschlecht und dein Ziel</b> (Abnehmen, Halten, Aufbauen) ein. Daraus berechnet Tankplan deinen Grundumsatz und dein Grundziel. Alle Eingaben werden automatisch gespeichert.' },
    { t: 'profil', v: 'profil', sel: '#p-ftp', card: true, title: 'FTP und Trainingszonen', text: 'Fährst du Rad? Dann trage deine <b>FTP in Watt</b> ein. Damit rechnet die App Training (TSS) in Leistung und Kalorienverbrauch um. Die Zonen wie LIT oder MIT sind Prozent deiner FTP und lassen sich anpassen.' },
    { t: 'profil', v: 'profil', sel: '#p-mb', card: true, title: 'Übliche Essenszeiten', text: 'Lege fest, wann du <b>frühstückst, zu Mittag und zu Abend isst</b>. Der Mahlzeitenplan richtet sich danach. Unter „Keine Mahlzeit von … bis …“ kannst du eine Essenspause sperren, zum Beispiel für den Unterricht.' },
    { t: 'profil', v: 'profil', sel: '#macrocard', card: true, title: 'Makros: Prozent oder g pro kg', text: 'Hier stellst du ein, wie sich deine Kalorien auf <b>Eiweiß, Fett und Kohlenhydrate</b> verteilen, entweder in <b>Prozent der Kalorien</b> oder in <b>Gramm pro Kilogramm Körpergewicht</b>, zum Beispiel 2 g Eiweiß pro kg. Lässt du die automatischen Werte, passt Tankplan das selbst an. Der Rest an Kalorien sind Kohlenhydrate.' },
    { t: 'profil', v: 'profil', sel: '[data-a=rlcopy]', card: true, title: 'Eigene Regeln mit KI', text: 'Tippe auf <b>Anleitung für die KI kopieren</b>, füge sie in eine KI wie ChatGPT oder Claude ein und schreibe dazu, was du möchtest, zum Beispiel mehr Eiweiß am Abend. Die KI antwortet mit einem Regelblock. Den fügst du bei Schritt 2 ein, tippst auf <b>Prüfen</b> und dann auf <b>Übernehmen und speichern</b>. Die KI läuft in deiner eigenen KI-App, Tankplan schickt nichts selbst dorthin.' },

    { t: 'konto', v: 'profil',
      find: function () { return !SB.ready() ? teyebrow('Konto und Trainer') : (S.auth ? tcard('[data-a=syncnow]') : tq('#authform')); },
      title: function () { return !SB.ready() ? 'Konto' : (S.auth ? 'Du bist angemeldet' : 'Anmelden und sichern'); },
      text: function () {
        if (!SB.ready()) return 'In dieser Version ist die Anmeldung nicht eingerichtet. Deine Daten bleiben nur <b>in diesem Browser auf diesem Gerät</b>. Löschst du die Browserdaten, sind sie weg.';
        if (S.auth) return 'Mit <b>Jetzt sichern</b> speicherst du deine Daten auf dem Server, mit <b>Vom Server laden</b> holst du sie auf einem anderen Gerät. Die App sichert auch von selbst, wenn du online bist.';
        return 'Mit einem Konto sicherst du deine Daten und kannst sie auf mehreren Geräten nutzen. Gib <b>E-Mail und ein Passwort</b> (mindestens 8 Zeichen) ein und tippe auf <b>Neu registrieren</b>. Beim nächsten Mal genügt <b>Anmelden</b>. Ohne Konto bleiben die Daten nur auf diesem Gerät und können verloren gehen.';
      } },
    { t: 'konto', v: 'profil',
      find: function () { return SB.ready() && S.auth ? tcard('[data-a=newlink], [data-a=copylink]') : (SB.ready() ? tq('#authform') : teyebrow('Konto und Trainer')); }, title: 'Trainer-Link',
      text: function () { return SB.ready() && S.auth ? 'Mit <b>Link erstellen</b> bekommt dein Trainer einen Zugang: Er sieht Ernährung, Carb-Ziele, Training und deine Kommentare zu den Tagen, nur lesend und ohne Konto. Mit „Link erneuern“ wird der alte Link ungültig.' : 'Sobald du angemeldet bist, kannst du hier einen Link für deinen Trainer erstellen. Er sieht Ernährung, Carb-Ziele, Training und deine Kommentare zu den Tagen, nur lesend und ohne Konto.'; } },
    { t: 'konto', v: 'profil', sel: '[data-a=design]', card: true, title: 'Design', text: 'Wähle Farben für die App. Das gilt nur auf diesem Gerät.' },
    { t: 'konto', v: 'profil', sel: '[data-a=reset]', title: 'Alle Daten löschen', text: 'Ganz unten löschst du alle Daten auf diesem Gerät. Benutze das nur, wenn du ganz neu anfangen möchtest.' },

    { t: 'essen', v: 'log', sel: '#tabs [data-t=log]', title: 'Weiter mit: Essen', text: 'Jetzt wechseln wir in den Reiter <b>Essen</b> (unten markiert). Hier trägst du ein, was du gegessen hast.' },
    { t: 'essen', v: 'log', sel: '.eat', title: 'Deine Mahlzeiten', text: 'Im Reiter <b>Essen</b> trägst du ein, was du isst. Jede Karte ist eine Mahlzeit des Tages, sortiert nach Uhrzeit, mit dem Carb-Ziel. Sobald du Essen einträgst, zeigt die Karte Carbs, Eiweiß, Fett, Kalorien und die Lebensmittel.' },
    { t: 'essen', v: 'log', sel: '[data-a=nmopen]', title: 'Weitere Mahlzeit hinzufügen', text: 'Brauchst du eine Mahlzeit, die noch nicht in der Liste steht, zum Beispiel einen zweiten Snack? Tippe unten auf <b>Mahlzeit hinzufügen</b>, wähle die Art und die Uhrzeit und tippe auf <b>In Übersicht einfügen</b>. Die neue Mahlzeit erscheint in der Liste.' },
    { t: 'essen', v: 'log', sel: '.eat [data-a=openmeal]', title: 'Essen zu einer Mahlzeit hinzufügen', text: 'Um Essen einzutragen, tippst du bei der passenden Mahlzeit rechts auf das <b>Plus</b>. Darunter öffnet sich die Eingabe.' },
    { t: 'essen', v: 'log', act: function () { openKey = tfirstMeal(); }, sel: 'label[for=ctime]', title: 'Die Uhrzeit', text: 'Oben stellst du die <b>Uhrzeit</b> ein, zu der du das Essen isst. Sie ist vorgegeben, du kannst sie ändern. Die Uhrzeit bestimmt, wo das Essen im Tagesverlauf und im Diagramm landet.' },
    { t: 'essen', v: 'log', act: function () { openKey = tfirstMeal(); q = 'Hafer'; }, els: function () { return [tq('label[for=q]'), tq('#res')].filter(Boolean); }, title: 'Essen suchen', text: 'Tippe den Namen eines Lebensmittels in die Suche, zum Beispiel Haferflocken. Darunter erscheinen passende Treffer aus der eingebauten Liste und aus den <b>gemeinsamen Lebensmitteln</b> (alles, was Nutzer von Tankplan schon angelegt oder aus Open Food Facts übernommen haben, mit „geteilt“ markiert). Tippe einen Treffer an, gib die <b>Menge in Gramm</b> ein (oder tippe auf ½, 1 oder 2 Portionen) und bestätige mit <b>Hinzufügen</b>.' },
    { t: 'essen', v: 'log', act: function () { openKey = tfirstMeal(); }, sel: '.dishbox', title: 'Restaurant und Fast Food', text: 'Unter der Suche findest du den Block <b>Restaurant, Imbiss und Fast Food</b>: Döner, Pizza, Burger und mehr. Größe, Soße und Beilage wählst du per Dropdown, die Nährwerte rechnet die App sofort aus.' },
    { t: 'essen', v: 'log', act: function () { openKey = tfirstMeal(); }, sel: 'label[for=q]', title: 'Open Food Facts', text: 'Fehlt ein Produkt in der Liste? Gib mindestens <b>3 Buchstaben</b> ein. Dann erscheinen zusätzlich Treffer aus <b>Open Food Facts</b>, einer offenen Datenbank mit Supermarktprodukten aus Deutschland. Wähle einen Treffer und prüfe die Menge. Fehlen dort die Ballaststoffe, kannst du sie selbst ergänzen. Was du übernimmst, sehen danach auch andere Nutzer in ihrer Suche (abschaltbar im Profil unter „Gemeinsame Lebensmittel“). Gemüse und Obst erkennt Tankplan am Namen, die Zuordnung kannst du beim Lebensmittel unter „Zählt als“ ändern.' },
    { t: 'essen', v: 'log', act: function () { openKey = tfirstMeal(); }, sel: '.barcode-card', card: true, title: 'Barcode-Scanner', text: 'Mit dem <b>Barcode-Scanner</b> liest du den Strichcode eines Produkts mit der Kamera. Tankplan holt die Nährwerte aus Open Food Facts. Der Browser fragt dich beim ersten Mal nach dem Zugriff auf die Kamera.' },
    { t: 'essen', v: 'log', find: function () { return tq('[data-a=editrow]') || tq('.eat'); }, title: 'Mahlzeit bearbeiten', text: 'Sobald in einer Mahlzeit Essen steht, erscheint dort <b>Bearbeiten</b>. Dort änderst du nachträglich die <b>Menge in Gramm</b> jedes Lebensmittels, stellst oben die <b>Uhrzeit</b> der Mahlzeit ein, verschiebst sie in eine andere Mahlzeit und speicherst sie als eigene Mahlzeit, um sie später wieder zu nutzen.' },
    { t: 'essen', v: 'log', find: function () { return tq('.eat .dots') || tq('.eat'); }, title: 'Mahlzeit aufteilen', text: 'Über die <b>drei Punkte</b> teilst du eine Mahlzeit auf mehrere Uhrzeiten auf, zum Beispiel einen Snack in zwei Hälften um 9:50 und 11:40 Uhr. Du legst das Verhältnis fest. Das geht auch für eine Mahlzeit, in der schon Essen steht: Dann verteilt Tankplan die Lebensmittel im gewählten Verhältnis auf die Zeiten.' },
    { t: 'essen', v: 'log', sel: '[data-a=pmopen]', title: 'Mahlzeit planen', text: 'Mit <b>Mahlzeit planen</b> gibst du einer Mahlzeit feste Makros, zum Beispiel ein Restaurantbesuch am Abend. Die anderen Mahlzeiten des Tages passen sich automatisch an.' },
    { t: 'essen', v: 'log', find: function () { return tq('.eat .exp') || tq('.eat'); }, title: 'Als Grafik teilen', text: 'Sobald eine Mahlzeit Essen enthält, erscheint oben links das <b>Teilen-Symbol</b>. Damit exportierst du die Mahlzeit als Grafik in verschiedenen Designs, auch mit rundem Foto-Ausschnitt für Instagram.' },

    { t: 'plan', v: 'plan', sel: '#tabs [data-t=plan]', title: 'Weiter mit: Plan', text: 'Jetzt wechseln wir in den Reiter <b>Plan</b> (unten markiert). Hier kommt dein Training in die App.' },
    { t: 'plan', v: 'plan', title: 'So kommt Training in die App', text: 'Tankplan ist <b>nicht mit TrainingPeaks oder ähnlichen Plattformen verbunden</b>. Geplantes Training trägst du hier selbst ein. Das geht auf zwei Wegen: mit <b>Einzelfeldern</b> oder mit dem <b>Textfeld</b>, in das du ganze Wochen auf einmal einfügen kannst. Schon absolviertes Training kann aus intervals.icu kommen (Profil, Abschnitt intervals.icu).' },
    { t: 'plan', v: 'plan', act: function () { planMode = 'fields'; }, els: function () { return [tq('#planform .seg'), tq('label[for=pf-lv]')].filter(Boolean); }, title: 'Einzelfelder', text: 'Hier gibst du <b>Datum, Uhrzeit, Dauer</b> (Pflicht), Ø Watt, TSS, kJ, Sportart und Intensität ein. Trage die <b>Uhrzeit</b> immer mit ein, weil sich der Mahlzeitenplan danach richtet. Ohne Uhrzeit nimmt die App 17:00 an. Aus Ø Watt rechnet sie kJ und TSS aus.' },
    { t: 'plan', v: 'plan', act: function () { planMode = 'fields'; }, sel: '[aria-label="Art der Eingabe"]', title: 'Einzelfelder oder Textfeld', text: 'Mit diesem Schalter wechselst du zwischen <b>Einzelfeldern</b> und <b>Textfeld</b>. Deine Wahl wird auf diesem Gerät gemerkt.' },
    { t: 'plan', v: 'plan', act: function () { planMode = 'text'; }, sel: 'label[for=plantext]', title: 'Der Screenshot-Trick', text: 'Du musst nicht alles selbst tippen. Öffne deinen Trainingsplan im <b>Browser</b>, am besten am iPad oder Computer, wo du die ganze Woche siehst, und mach einen <b>Screenshot</b>. Füge ihn in eine KI-App ein (zum Beispiel ChatGPT oder Claude) und bitte sie, die Einheiten zusammenzufassen, mit <b>Dauer, kJ und TSS</b>, je nachdem, was im Plan steht. Das Ergebnis fügst du hier ins Textfeld ein.' },
    { t: 'plan', v: 'plan', act: function () { planMode = 'text'; }, sel: '[data-a=plancopy]', title: 'Fertige Anweisung für die KI', text: 'Mit diesem Knopf kopierst du eine <b>fertige Anweisung</b> für die KI. Füge sie zusammen mit dem Screenshot in die KI-App ein. Steht im Screenshot keine Uhrzeit, fragt die KI dich danach.' },
    { t: 'plan', v: 'plan', act: function () { planMode = 'text'; }, sel: 'label[for=plantext]', title: 'Das Zeilenformat', text: 'Jede Zeile ist eine Einheit: <b>Datum oder Wochentag, Uhrzeit, Dauer, Titel, TSS, kJ</b>, zum Beispiel <i>09.11.2026 17:30 90 min Rad Intervalle 75 TSS 650 kJ</i>. Tankplan trägt jede Einheit passend ein, du musst nicht alles einzeln tippen. <b>Watt</b> liest das Textfeld nicht. Hast du nur Watt, nimm die Einzelfelder.' },
    { t: 'plan', v: 'plan', act: function () { planMode = 'text'; }, sel: '#planprev', title: 'Die Vorschau', text: 'Unter dem Feld zeigt die <b>Vorschau</b>, wie Tankplan jede Zeile versteht: Tag, Uhrzeit, Dauer und Verbrauch. Prüfe sie, bevor du auf <b>Hinzufügen</b> tippst, und ergänze fehlende Uhrzeiten direkt in der Zeile.' },
    { t: 'plan', v: 'plan', find: function () { var c = tq('#plandone'); return c ? c.closest('label') : null; }, title: 'Schon trainiert?', text: 'Hast du eine Einheit schon gemacht, setze den Haken bei <b>Bereits absolviert</b>. Dann zählt sie sofort in deinem Verbrauch. Geplante Einheiten findest du später in Heute unter Training und markierst sie dort als absolviert.' },

    { t: 'aus', v: 'aus', sel: '#tabs [data-t=aus]', title: 'Weiter mit: Auswertung', text: 'Jetzt wechseln wir in den Reiter <b>Auswertung</b> (unten markiert). Hier siehst du, wie sich alles über die Zeit entwickelt.' },
    { t: 'aus', v: 'aus', sel: '[aria-label="Zeitraum"]', title: 'Zeitraum wählen', text: 'Oben wählst du den <b>Zeitraum</b>, von 7 Tagen bis zu einem Jahr. Alles darunter bezieht sich darauf.' },
    { t: 'aus', v: 'aus', find: function () { return tq('.tiles') || tq('.card.empty'); }, title: 'Die Kacheln', text: 'Die Kacheln fassen den Zeitraum zusammen: an wie vielen Tagen du etwas eingetragen hast, deine <b>durchschnittlichen Carbs</b> im Vergleich zum Ziel, an wie vielen Tagen du das Carb-Ziel erreicht hast (ab 90 %) sowie Eiweiß, Fett und Kalorien im Schnitt.' },
    { t: 'aus', v: 'aus', find: function () { return tcard('[data-a=metric]'); }, title: 'Verlauf pro Tag', text: 'Wähle oben, welche Werte (Carbs, Eiweiß, Fett, Kalorien …) im Diagramm erscheinen. Mit <b>% vom Ziel</b> entsprechen 100 % deinem Tagesziel, mit <b>Gramm</b> siehst du die Menge. Tippe auf einen Tag im Diagramm, dann erscheinen darunter die Werte dieses Tages. Die Tabelle darunter zeigt alle Tage.' },
    { t: 'aus', v: 'aus', sel: '#wcard', card: true, title: 'Körpergewicht', text: 'Hier trägst du dein <b>Körpergewicht</b> ein: Datum wählen, Gewicht in kg eingeben und speichern. Am besten wiegst du dich morgens nach dem Aufstehen, jeden Tag zur gleichen Zeit. Sobald Werte da sind, siehst du den letzten Wert, die Veränderung und den Durchschnitt im gewählten Zeitraum.' },
    { t: 'aus', v: 'aus', sel: '[data-a=xshare]', card: true, title: 'Export für KI-Analyse', text: 'Wähle einen Zeitraum und tippe auf <b>Text kopieren</b> oder <b>Datei teilen</b>. Füge den Export in eine KI ein. Sie sieht Training, jede Mahlzeit mit Uhrzeit und Nährwerten und <b>deine Kommentare zu den Tagen</b> und kann dir Rückmeldung geben, zum Beispiel ob du vor dem Training genug gegessen hast.' },
    { t: 'aus', v: 'aus', sel: '[data-a=csv]', title: 'Tabelle als CSV', text: 'Mit <b>Tabelle als CSV teilen</b> exportierst du deine Daten als Tabelle, zum Beispiel für Excel.' },

    { t: 'ende', v: 'profil', sel: '#tourcard', card: true, title: 'Fertig', text: 'Das Tutorial findest du jederzeit hier im Profil ganz oben: <b>komplett oder Thema für Thema</b>. Viel Erfolg mit Tankplan!', full: true }
  ];
  function tourVal(x) { return typeof x === 'function' ? x() : x; }
  function tourCardHtml() {
    return '<section class="card" id="tourcard"><div class="eyebrow" style="margin-bottom:6px">Tutorial und Hilfe</div><p class="note" style="margin:0 0 10px">Eine Einführung in alle Funktionen, etwa 5 Minuten. Du kannst auch einzelne Themen noch einmal ansehen.</p>' +
      '<button type="button" class="btn full" data-a="tourstart">Komplettes Tutorial starten</button><div class="eyebrow" style="margin:14px 0 6px">Einzelne Themen</div><div class="tour-topics">' +
      TOPICS.map(function (x) { return '<button type="button" data-a="tourtopic" data-t="' + x[0] + '">' + esc(x[1]) + '<span aria-hidden="true">›</span></button>'; }).join('') + '</div></section>';
  }
  function tourStart(topic, first) {
    if (tour) tourClose(false, true);
    var list = TSTEPS.filter(function (x) { return topic ? x.t === topic : true; });
    if (!list.length) return;
    tour = { list: list, i: 0, topic: topic, first: !!first, back: first ? 'heute' : view, els: [],
      snap: { cur: cur, planMode: planMode, openKey: openKey, q: q, sel: sel, dishOpen: dishOpen } };
    tourSet('1');
    document.documentElement.classList.add('tour-on');
    document.addEventListener('keydown', tourKey);
    window.addEventListener('scroll', tourPos, { passive: true });
    window.addEventListener('resize', tourPos);
    tourShow(0);
  }
  function tourKey(e) { if (e.key === 'Escape' && tour) tourClose(); }
  function tourShow(i) {
    var st = tour.list[i]; tour.i = i;
    cur = T.today(); openKey = ''; q = ''; sel = null; planMode = tour.snap.planMode;
    if (st.v) view = st.v;
    if (st.act) st.act();
    render(); window.scrollTo(0, 0);
    tourPaint();
    setTimeout(function () { if (tour) tourHl(true); }, 90);
  }
  function tourPaint() {
    var st = tour.list[tour.i], n = tour.list.length, last = tour.i === n - 1, lbl = '', pos = 0, tot = 0;
    TOPICS.forEach(function (x) { if (x[0] === st.t) lbl = x[1]; });
    tour.list.forEach(function (x, k) { if (x.t === st.t) { tot++; if (k <= tour.i) pos++; } });
    var el = document.getElementById('tour');
    if (!el) { el = document.createElement('div'); el.id = 'tour'; el.className = 'tour'; document.body.appendChild(el); }
    el.innerHTML = '<div class="tour-card" role="dialog" aria-labelledby="tour-t"><div class="tour-top"><span class="tour-tp">' + esc(lbl || 'Tutorial') + ' · ' + pos + ' von ' + tot + '</span><button type="button" class="x" data-tu="close" aria-label="Tutorial schließen">×</button></div>' +
      '<div class="tour-bar"><i style="width:' + Math.round((tour.i + 1) / n * 100) + '%"></i></div>' +
      '<b id="tour-t">' + esc(tourVal(st.title)) + '</b><p>' + tourVal(st.text) + '</p>' +
      '<div class="tour-btns"><button type="button" class="btn ghost sm" data-tu="back"' + (tour.i === 0 ? ' disabled' : '') + '>Zurück</button><button type="button" class="btn sm" data-tu="next">' + (last ? 'Fertig' : 'Weiter') + '</button></div>' +
      (tour.first && tour.i === 0 ? '<button type="button" class="tour-skip" data-tu="close">Tutorial überspringen</button>' : '') + '</div>';
  }
  function tourFind() {
    var st = tour.list[tour.i], out = [], e = null;
    if (st.els) { var a = st.els(); if (a) out = a.filter(Boolean); }
    else if (st.find) { e = st.find(); if (e) out = [e]; }
    else { var sl = tourVal(st.sel); if (sl) { e = tq(sl); if (e && st.card) e = e.closest('.card') || e; if (e) out = [e]; } }
    return out;
  }
  function tourHl(scroll) {
    var old = document.querySelectorAll('.tour-hl'); for (var k = 0; k < old.length; k++) old[k].classList.remove('tour-hl');
    if (!tour) return;
    tour.els = tourFind();
    tour.els.forEach(function (x) { x.classList.add('tour-hl'); });
    tourPos();
    if (scroll && tour.els.length) { var r = tourRect(), top = window.scrollY + r.top - 100; try { window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); } catch (e) { window.scrollTo(0, Math.max(0, top)); } }
  }
  function tourRect() {
    var t = 1e9, l = 1e9, b = -1e9, r = -1e9;
    tour.els.forEach(function (x) { var c = x.getBoundingClientRect(); t = Math.min(t, c.top); l = Math.min(l, c.left); b = Math.max(b, c.bottom); r = Math.max(r, c.right); });
    return { top: t, left: l, bottom: b, right: r };
  }
  var tourRaf = 0;
  function tourPos() {
    if (tourRaf) return;
    tourRaf = requestAnimationFrame(function () {
      tourRaf = 0;
      var sp = document.getElementById('tour-spot');
      if (!tour || !tour.els || !tour.els.length) { if (sp) sp.style.display = 'none'; return; }
      if (tour.els.some(function (x) { return !document.body.contains(x); })) { tour.els = tourFind(); if (!tour.els.length) { if (sp) sp.style.display = 'none'; return; } }
      if (!sp) { sp = document.createElement('div'); sp.id = 'tour-spot'; document.body.appendChild(sp); }
      var r = tourRect(), pad = 6;
      sp.style.display = 'block';
      sp.style.left = (r.left - pad) + 'px'; sp.style.top = (r.top - pad) + 'px';
      sp.style.width = (r.right - r.left + 2 * pad) + 'px'; sp.style.height = (r.bottom - r.top + 2 * pad) + 'px';
    });
  }
  function tourClose(escOnly, silent) {
    if (!tour) return;
    var back = tour.back, snap = tour.snap; tour = null;
    var el = document.getElementById('tour'); if (el) el.parentNode.removeChild(el);
    var sp = document.getElementById('tour-spot'); if (sp) sp.parentNode.removeChild(sp);
    document.documentElement.classList.remove('tour-on'); document.removeEventListener('keydown', tourKey);
    window.removeEventListener('scroll', tourPos); window.removeEventListener('resize', tourPos);
    var old = document.querySelectorAll('.tour-hl'); for (var k = 0; k < old.length; k++) old[k].classList.remove('tour-hl');
    cur = snap.cur; planMode = snap.planMode; openKey = ''; q = ''; sel = null;
    if (silent) return;
    view = back; render(); window.scrollTo(0, 0);
  }
  function chPointer(e) {
    var sv = e.target.closest && e.target.closest('svg[data-ch]'); if (!sv) return;
    var id = sv.getAttribute('data-ch'), c = CH[id]; if (!c) return;
    var r = sv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * c.W, k = Math.floor((x - c.L) / c.pw * c.n);
    if (k < 0 || k >= c.n) return;
    var cx = c.L + (k + 0.5) / c.n * c.pw;
    document.querySelectorAll('svg[data-ch="' + id + '"] .hcur').forEach(function (l) { l.setAttribute('x1', cx); l.setAttribute('x2', cx); l.setAttribute('opacity', 1); });
    var rd = document.getElementById('rd-' + id); if (rd) rd.textContent = c.text(k);
  }
  document.addEventListener('pointerdown', chPointer); document.addEventListener('pointermove', chPointer);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-tu]'); if (!b || !tour) return;
    var a = b.dataset.tu;
    if (a === 'close') { tourClose(); return; }
    if (a === 'back') { if (tour.i > 0) tourShow(tour.i - 1); return; }
    if (a === 'next') { if (tour.i >= tour.list.length - 1) tourClose(); else tourShow(tour.i + 1); }
  });

  /* ---------- Ereignisse ---------- */
  function fail(e) { flash(e && e.message ? e.message : String(e)); }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-a]'); if (!b) return;
    var a = b.dataset.a, d = b.dataset;
    if (a === 'plancopy') {
      if (navigator.clipboard) navigator.clipboard.writeText(PLAN_PROMPT).then(function () { flash('Anweisung kopiert. Füge sie in die KI-App ein und hänge den Screenshot an.'); }).catch(function () { planPromptShow = true; render(); });
      else { planPromptShow = true; render(); }
      return;
    }
    if (a === 'tourstart') { tourStart('', false); return; }
    if (a === 'tourtopic') { tourStart(d.t, false); return; }
    if (a === 'rlcopy') {
      var rp = T.rulesPrompt(S.profile); rlPrompt = '';
      if (navigator.clipboard) navigator.clipboard.writeText(rp).then(function () { flash('Anleitung kopiert. Jetzt in die KI einfügen und deinen Wunsch dazuschreiben.'); }).catch(function () { rlPrompt = rp; render(); flash('Kopieren nicht möglich. Text unten markieren und kopieren.'); });
      else { rlPrompt = rp; render(); }
      return;
    }
    if (a === 'rlcheck') { var ri = document.getElementById('rl-in'); rlText = ri ? ri.value : rlText; if (!rlText.trim()) { flash('Bitte zuerst den Regelblock einfügen.'); return; } rlRes = T.normRules(rlText); render(); var rv = document.querySelector('.rl-prev'); if (rv) rv.scrollIntoView({ block: 'nearest' }); return; }
    if (a === 'rlclear') { rlText = ''; rlRes = null; render(); return; }
    if (a === 'rlcancel') { rlRes = null; render(); return; }
    if (a === 'rlapply') {
      if (!rlRes || !rlRes.rules) return;
      S.profile.rules = rlRes.rules; S.profileU = Date.now(); rlText = ''; rlRes = null; rlPrompt = ''; save(); render(); flash('Regeln gespeichert. Der Mahlzeitenplan nutzt sie ab jetzt.'); return;
    }
    if (a === 'rlreset') {
      if (!window.confirm('Alle individuellen Regeln löschen? Es gelten dann wieder die Tankplan-Standards.')) return;
      delete S.profile.rules; S.profileU = Date.now(); save(); render(); flash('Regeln zurückgesetzt.'); return;
    }
    if (a === 'design') { design = d.v; try { localStorage.setItem('tankplan.design', design); } catch (er) {} applyDesign(); render(); return; }
    if (a === 'planmode') { planMode = d.v === 'text' ? 'text' : 'fields'; try { localStorage.setItem(PMODE_KEY, planMode); } catch (e) {} render(); return; }
    if (a === 'rowmenu') { rowMenu(d.key, b); return; }
    if (a === 'pmopen') { pmOpen('', b); return; }
    if (a === 'splitoff') { var sp0 = Object.assign({}, S.profile.splits || {}); delete sp0[d.k]; if (T.normSplits(sp0).splits) S.profile.splits = T.normSplits(sp0).splits; else delete S.profile.splits; S.profileU = Date.now(); save(); render(); flash(T.KINDS[d.k] + ' hat wieder eine Uhrzeit.'); return; }
    if (a === 'expmeal') { xOpenKey(d.key, b); return; }
    if (a === 'tab') { view = d.t; render(); window.scrollTo(0, 0); return; }
    if (a === 'day') { cur = d.d === '0' ? T.today() : T.addDays(cur, +d.d); openKey = ''; nmForm = null; pending = []; sel = null; q = ''; render(); return; }
    if (a === 'range') { range = +d.n; render(); return; }
    if (a === 'lvl') { S.profile.lvls[cur] = +d.n; S.profileU = Date.now(); save(); render(); return; }
    if (a === 'goal') { S.profile.goal = d.g; S.profileU = Date.now(); save(); render(); return; }
    if (a === 'resetzones') { delete S.profile.zones; S.profileU = Date.now(); save(); render(); return; }
    if (a === 'libload') { var l1 = S.profile.lib.filter(function (x) { return x.id === d.id; })[0]; if (l1) { planTitle = l1.title; planDesc = l1.descr; render(); window.scrollTo(0, 0); } return; }
    if (a === 'libdel') { S.profile.lib = S.profile.lib.filter(function (x) { return x.id !== d.id; }); S.profileU = Date.now(); save(); render(); return; }
    if (a === 'saveset') {
      var ids = d.ids.split(','), its = S.meals.filter(function (m) { return ids.indexOf(m.id) >= 0; });
      var nm = (window.prompt('Titel für diese Mahlzeit, zum Beispiel „Mein Frühstück“:') || '').trim();
      if (!nm || !its.length) return;
      var ex = S.profile.sets.filter(function (x) { return x.title.toLowerCase() === nm.toLowerCase(); })[0];
      var packed = its.map(function (m) { return { name: m.name, g: m.g, kcal: m.kcal, c: m.c, p: m.p, f: m.f, fi: m.fi || 0, grp: m.grp || '', col: m.col || '', vit: m.vit || '', cook: m.cook || '' }; });
      var tot0 = packed.reduce(function (a, i) { return a + (i.g || 0); }, 0);
      var pin = window.prompt('Wie viel Gramm ist EINE Portion? Die Mahlzeit wiegt zusammen ' + r0(tot0) + ' g. Zum Beispiel 60 für einen Shot aus 12 Portionen. Leer lassen, wenn die ganze Mahlzeit eine Portion ist.', ex && ex.por ? String(ex.por.g) : '');
      if (pin === null) return;
      var por = null, pv0 = Number(String(pin).replace(',', '.'));
      if (pv0 >= 1 && pv0 < tot0) { por = { g: Math.round(pv0 * 10) / 10, n: Math.round(tot0 / pv0 * 10) / 10 }; packed = scaleSetItems(packed, pv0 / tot0); }
      if (ex) { ex.items = packed; ex.u = Date.now(); if (por) ex.por = por; else delete ex.por; } else { var ns = { id: uid(), title: nm, items: packed, u: Date.now() }; if (por) ns.por = por; S.profile.sets.push(ns); }
      S.profileU = Date.now(); save(); flash('Mahlzeit „' + nm + '“ gespeichert' + (por ? ' (1 Portion = ' + r0(por.g) + ' g, ' + de(por.n, 1) + ' Portionen aus der Menge)' : '') + '.'); render(); return;
    }
    if (a === 'addset') {
      var st = S.profile.sets.filter(function (x) { return x.id === d.id; })[0]; if (!st) return;
      if (st.por) { sel = setAsFood(st); selG = st.por.g; selCook = false; render(); return; }
      ctxInit(false);
      st.items.forEach(function (it) { var m = Object.assign({}, it, { id: uid(), day: cur, t: ctxTime(), slot: ctxSlot(), u: Date.now() }); S.meals.push(m); });
      q = ''; save(); render(); flash('„' + st.title + '“ zu ' + T.slotLabel(ctx.kind, ctx.inst) + ' hinzugefügt.'); return;
    }
    if (a === 'setpor') {
      var sp1 = S.profile.sets.filter(function (x) { return x.id === d.id; })[0]; if (!sp1) return;
      var tg = sp1.items.reduce(function (a2, i) { return a2 + (i.g || 0); }, 0), basis = sp1.por ? tg * sp1.por.n : tg;
      var pin2 = window.prompt('Wie viel Gramm ist EINE Portion von „' + sp1.title + '“? Die ganze Mahlzeit wiegt ' + r0(basis) + ' g. Leer lassen, um die Portion zu entfernen.', sp1.por ? String(sp1.por.g) : '');
      if (pin2 === null) return;
      var pv2 = Number(String(pin2).replace(',', '.'));
      if (sp1.por) { sp1.items = scaleSetItems(sp1.items, sp1.por.n); delete sp1.por; }
      var tg2 = sp1.items.reduce(function (a2, i) { return a2 + (i.g || 0); }, 0);
      if (pv2 >= 1 && pv2 < tg2) { sp1.items = scaleSetItems(sp1.items, pv2 / tg2); sp1.por = { g: Math.round(pv2 * 10) / 10, n: Math.round(tg2 / pv2 * 10) / 10 }; }
      sp1.u = Date.now(); S.profileU = Date.now(); save(); render(); flash(sp1.por ? '1 Portion „' + sp1.title + '“ = ' + r0(sp1.por.g) + ' g.' : 'Portion entfernt, die Mahlzeit wird wieder komplett hinzugefügt.'); return;
    }
    if (a === 'delset') { S.profile.sets = S.profile.sets.filter(function (x) { return x.id !== d.id; }); S.profileU = Date.now(); save(); render(); return; }
    if (a === 'resetmacros') { delete S.profile.macroPct; delete S.profile.macroGkg; delete S.profile.macroMode; S.profileU = Date.now(); save(); render(); return; }
    if (a === 'macromode') {
      var Pm = S.profile, gActive = Pm.macroMode === 'gkg';
      if ((d.k === 'gkg') === gActive) return;
      var tn = T.target(Pm, [], [], (Pm.lvls || {})[T.today()]), wm = Pm.w || 70, L = T.GKG_LIM;
      function cl(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
      if (d.k === 'gkg') { Pm.macroGkg = { p: cl(Math.round(tn.p / wm * 10) / 10, L.p[0], L.p[1]), f: cl(Math.round(tn.f / wm * 10) / 10, L.f[0], L.f[1]) }; Pm.macroMode = 'gkg'; }
      else { var pp = cl(Math.round(400 * tn.p / tn.kcal), 5, 45), ff = cl(Math.round(900 * tn.f / tn.kcal), 10, 55); if (pp + ff > 85) ff = 85 - pp; Pm.macroPct = { p: pp, f: ff }; Pm.macroMode = 'pct'; }
      S.profileU = Date.now(); save(); render(); return;
    }
    if (a === 'bodytog') { bodyOpen = !bodyOpen; render(); return; }
    if (a === 'btab') { bodyTab = bodyTab === d.d ? '' : d.d; render(); if (bodyTab) setTimeout(function () { var el = document.getElementById('bpanel'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 30); return; }
    if (a === 'aopen') { assessKey = assessKey === d.d ? '' : d.d; render(); return; }
    if (a === 'pday') { pulseDay = d.d; render(); return; }
    if (a === 'pnav') { var pds = pulseDays(), pi = pds.indexOf(pulseDay) + (+d.d); if (pi >= 0 && pi < pds.length) { pulseDay = pds[pi]; render(); } return; }
    if (a === 'bodysel') { var sy = window.scrollY; bodySel = d.d; render(); var nc = document.getElementById('nightcard'); if (nc) nc.scrollIntoView({ block: 'start' }); else window.scrollTo(0, sy); return; }
    if (a === 'polreload') { polCfg().last = 0; persist(); polSync(true); return; }
    if (a === 'polconnect') { polStart(); return; }
    if (a === 'polsync') { polSync(true); return; }
    if (a === 'poldisc') { if (!confirm('Polar trennen? Bereits geladene Schlaf- und HRV-Werte bleiben erhalten.')) return; POL.call('disconnect').catch(function () {}).then(function () { polCfg().on = false; polCfg().last = 0; persist(); render(); flash('Polar getrennt.'); }); return; }
    if (a === 'shpull') { flash('Lade gemeinsame Lebensmittel …'); pullShared(true).then(function (n) { flash(SH.err ? 'Nicht möglich: ' + SH.err : n ? n + ' neue Lebensmittel geladen.' : 'Schon auf dem neuesten Stand.'); }); return; }
    if (a === 'offsearch') {
      var term = q.trim(); if (term.length < 3) return;
      var box = function () { var rs = document.getElementById('res'); if (rs) rs.innerHTML = resultsHtml(); };
      var offP = offSearch(term); box(); offP.then(box); return;
    }
    if (a === 'offpick') {
      var of = off.res[+d.i]; if (!of) return;
      sel = addOffFood(of); selG = sel.pg; render();
      var sc = document.getElementById('selcard'); if (sc) sc.scrollIntoView({ block: 'center' });
      return;
    }
    if (a === 'metric') {
      var ix = trend.keys.indexOf(d.k);
      if (ix >= 0) { if (trend.keys.length > 1) trend.keys.splice(ix, 1); } else trend.keys.push(d.k);
      saveTrend(); render(); return;
    }
    if (a === 'mpreset') { trend.keys = d.k === 'macros' ? ['c', 'p', 'f'] : ['c', 'p', 'f', 'fi', 'veg', 'fruit']; saveTrend(); render(); return; }
    if (a === 'tmode') { trend.mode = d.k === 'abs' ? 'abs' : 'pct'; saveTrend(); render(); return; }
    if (a === 'chartday') { chartSel = chartSel === d.d ? null : d.d; render(); return; }
    if (a === 'wsave') {
      var wi = document.getElementById('wkg'), kg = parseFloat(String(wi ? wi.value : '').replace(',', '.'));
      if (!(kg >= 30 && kg <= 250)) { flash('Bitte ein Gewicht zwischen 30 und 250 kg eintragen, zum Beispiel 72,4.'); return; }
      kg = Math.round(kg * 10) / 10;
      var wid = 'w_' + wDay, wex = S.weights.filter(function (x) { return x.id === wid; })[0];
      if (wex) { wex.kg = kg; wex.u = Date.now(); } else S.weights.push({ id: wid, day: wDay, kg: kg, u: Date.now() });
      wInput = null; save(); render(); flash('Gewicht ' + String(kg).replace('.', ',') + ' kg am ' + T.dayLabel(wDay) + ' gespeichert.'); return;
    }
    if (a === 'wdel') { S.weights = S.weights.filter(function (x) { return x.id !== d.id; }); S.del.push({ t: 'weights', id: d.id }); save(); render(); return; }
    if (a === 'wprofile') { S.profile.w = Math.max(35, Math.min(200, Math.round(+d.kg * 10) / 10)); S.profileU = Date.now(); save(); render(); flash('Profilgewicht aktualisiert.'); return; }
    if (a === 'mealtog') {
      var other = d.k === 'soll' ? 'ist' : 'soll';
      if (mealShow[d.k] && !mealShow[other]) return;
      mealShow[d.k] = !mealShow[d.k];
      try { localStorage.setItem(UIKEY, JSON.stringify(mealShow)); } catch (er) {}
      render(); return;
    }
    if (a === 'markdone') { doneEdit = { id: d.id, tm: d.tm || '', min: +d.min || 60 }; render(); return; }
    if (a === 'donecancel') { doneEdit = null; render(); return; }
    if (a === 'donesave') {
      if (!doneEdit) return;
      var pl = S.plan.filter(function (x) { return x.id === doneEdit.id; })[0];
      if (!pl) { doneEdit = null; render(); return; }
      if (!(doneEdit.min >= 5 && doneEdit.min <= 900)) { flash('Dauer zwischen 5 und 900 Minuten eintragen.'); return; }
      S.acts.push(actFromItem(pl, doneEdit.tm, doneEdit.min));
      S.plan = S.plan.filter(function (x) { return x !== pl; }); S.del.push({ t: 'plan', id: pl.id });
      doneEdit = null; save(); render(); flash('Einheit als absolviert gespeichert.'); return;
    }
    if (a === 'delact') { if (/^po_/.test(d.id)) { var pq = polProf(); pq.skip = (pq.skip || []).concat(d.id).slice(-200); } S.acts = S.acts.filter(function (x) { return x.id !== d.id; }); S.del.push({ t: 'acts', id: d.id }); save(); render(); return; }
    if (a === 'delplan') { S.plan = S.plan.filter(function (x) { return x.id !== d.id; }); S.del.push({ t: 'plan', id: d.id }); save(); render(); return; }
    if (a === 'delmeal') { S.meals = S.meals.filter(function (x) { return x.id !== d.id; }); S.del.push({ t: 'meals', id: d.id }); save(); render(); return; }
    if (a === 'logslot') { pickCtx(d.k, +d.n || 1, d.tm); openKey = d.k + '#' + (+d.n || 1); view = 'log'; sel = null; q = ''; render(); focusRow(); return; }
    if (a === 'ctxslot') { pickCtx(d.k, +d.n || 1, d.tm); render(); return; }
    if (a === 'ctxnew') { pickCtx(d.k, nextInst(d.k, dayRow()), ''); render(); return; }
    if (a === 'openmeal') {
      var okey = d.k + '#' + (+d.n || 1);
      sel = null; q = '';
      if (openKey === okey) { openKey = ''; render(); return; }
      pickCtx(d.k, +d.n || 1, d.tm); openKey = okey; render(); focusRow(); return;
    }
    if (a === 'editrow') { editRow[d.key] = !editRow[d.key]; render(); return; }
    if (a === 'nmopen') { nmForm = { kind: T.guessKind(T.tmin(defaultTime()), dayTrs()), time: defaultTime() }; render(); var nf = document.getElementById('nm-time'); if (nf) nf.scrollIntoView({ block: 'center' }); return; }
    if (a === 'nmkind') { nmForm.kind = d.k; render(); return; }
    if (a === 'nmcancel') { nmForm = null; render(); return; }
    if (a === 'nmdrop') { pending = pending.filter(function (x) { return x.kind + '#' + x.inst !== d.key; }); if (openKey === d.key) openKey = ''; render(); return; }
    if (a === 'nmadd') {
      if (!nmForm) return;
      var nk = nmForm.kind, ni = nextInst(nk, dayRow()), ntm = nmForm.time || defaultTime(), nkey = nk + '#' + ni;
      pending.push({ day: cur, kind: nk, inst: ni, time: ntm });
      pickCtx(nk, ni, ntm); ctx.time = ntm; ctx.times = ctx.times || {}; ctx.times[nkey] = ntm;
      openKey = nkey; nmForm = null; sel = null; q = ''; render(); focusRow(); return;
    }
    if (a === 'dish') {
      dishOpen = true; sel = window.IMBISS.build(d.id, {}); if (sel) selG = sel.pg; selCook = false; render();
      var dc = document.getElementById('selcard'); if (dc) dc.scrollIntoView({ block: 'center' });
      return;
    }
    if (a === 'pick') {
      sel = allFoods().filter(function (f) { return f.n === d.n; })[0] || null;
      if (sel) selG = sel.pg;
      selCook = !!(sel && isVO(sel.gr) && cookPref[sel.n] === 'g');
      render();
      var c = document.getElementById('selcard'); if (c) c.scrollIntoView({ block: 'center' });
      return;
    }
    if (a === 'portion') { selG = r0(sel.pg * +d.m); var gi = document.getElementById('g'); if (gi) gi.value = selG; var sp = document.getElementById('selprev'); if (sp) sp.textContent = selPreview(); return; }
    if (a === 'cancelsel') { sel = null; selCook = false; render(); return; }
    if (a === 'cook') { selCook = d.v === 'g'; render(); return; }
    if (a === 'togcook') { var tm1 = S.meals.filter(function (x) { return x.id === d.id; })[0]; if (!tm1) return; tm1.cook = tm1.cook === 'g' ? '' : 'g'; tm1.u = Date.now(); save(); render(); return; }
    if (a === 'addmeal') {
      if (!sel || !(selG > 0)) return;
      ctxInit(false);
      var tm = ctxTime();
      if (sel.set) {
        var sst = S.profile.sets.filter(function (x) { return x.id === sel.set; })[0];
        if (!sst || !sst.por) { sel = null; render(); return; }
        scaleSetItems(sst.items, selG / sst.por.g).forEach(function (it) { S.meals.push(Object.assign({}, it, { id: uid(), day: cur, t: tm, slot: ctxSlot(), u: Date.now() })); });
        flash(sst.title + ': ' + de(selG / sst.por.g, 1) + ' Portion(en), ' + r0(selG) + ' g, hinzugefügt.');
        sel = null; selCook = false; q = ''; save(); render(); return;
      }
      var m = T.mealFrom(sel, selG, cur, tm, ctxSlot()); m.id = uid(); m.u = Date.now();
      if (isVO(sel.gr)) { if (selCook) m.cook = 'g'; cookPref[sel.n] = selCook ? 'g' : ''; try { localStorage.setItem(COOKKEY, JSON.stringify(cookPref)); } catch (er) {} }
      S.meals.push(m);
      sel = null; selCook = false; q = ''; save(); render(); return;
    }
    if (a === 'barcodeStart') { startBarcodeScanner(); return; }
    if (a === 'barcodeStop') {
      barcode.active = false; barcode.busy = false; barcode.msg = '';
      stopBarcodeScanner().then(render); return;
    }
    if (a === 'xpreset') { xTo = T.today(); xFrom = T.addDays(xTo, -(+d.n - 1)); render(); return; }
    if (a === 'xshare' || a === 'xcopy') {
      if (!(xFrom <= xTo)) { flash('Das Enddatum muss nach dem Startdatum liegen.'); return; }
      if (T.addDays(xFrom, 366) < xTo) { flash('Bitte höchstens 366 Tage auf einmal exportieren.'); return; }
      var md = T.exportMd(model(), xFrom, xTo), fname = 'tankplan-export-' + xFrom + '-bis-' + xTo + '.md';
      if (a === 'xcopy') {
        if (navigator.clipboard) navigator.clipboard.writeText(md).then(function () { flash('Export kopiert. Jetzt in die KI einfügen.'); }).catch(function () { flash('Kopieren nicht möglich. Nutze „Datei teilen“.'); });
        else flash('Kopieren nicht möglich. Nutze „Datei teilen“.');
        return;
      }
      var xf = new File([md], fname, { type: 'text/markdown' });
      if (navigator.canShare && navigator.canShare({ files: [xf] })) navigator.share({ files: [xf], title: 'Tankplan-Export' }).catch(function () {});
      else {
        var url = URL.createObjectURL(new Blob([md], { type: 'text/markdown' })), an = document.createElement('a');
        an.href = url; an.download = fname; document.body.appendChild(an); an.click(); document.body.removeChild(an);
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000); flash('Datei wird gespeichert.');
      }
      return;
    }
    if (a === 'csv') {
      var to = T.today(), csv = T.toCsv(T.analyze(model(), T.addDays(to, -(range - 1)), to), S.weights);
      var file = new File([csv], 'tankplan.csv', { type: 'text/csv' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: 'Tankplan' }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(csv).then(function () { flash('CSV in die Zwischenablage kopiert.'); }).catch(function () { flash('Kopieren nicht möglich.'); });
      return;
    }
    if (a === 'isync') {
      S.cfg.iid = document.getElementById('i-id').value; S.cfg.ikey = document.getElementById('i-key').value; persist();
      b.disabled = true; b.textContent = 'Lade…';
      isyncNow(true);
      return;
    }
    if (a === 'isyncnow') { isyncNow(true); return; }
    if (a === 'login' || a === 'signup') {
      var mail = document.getElementById('a-mail').value.trim(), pw = document.getElementById('a-pw').value;
      if (!mail || pw.length < 8) { flash('Bitte E-Mail und ein Passwort mit mindestens 8 Zeichen eingeben.'); return; }
      var p = a === 'login' ? SB.auth('token?grant_type=password', { email: mail, password: pw }) : SB.auth('signup', { email: mail, password: pw });
      p.then(function (j) {
        if (SB.setSession(j)) { flash('Angemeldet.'); S.last = 0; pullShared(true); return pullAll().catch(function () { return 0; }).then(function (n) { if (n) flash('Angemeldet, ' + n + ' Einträge vom Server geladen.'); return syncNow(); }).then(render); }
        flash('Registriert. Bitte bestätige zuerst die E-Mail und melde dich dann an.');
      }).catch(fail);
      return;
    }
    if (a === 'logout') { S.auth = null; persist(); render(); return; }
    if (a === 'syncnow') { S.last = 0; syncNow().then(function () { flash('Gesichert.'); render(); }).catch(fail); return; }
    if (a === 'pull') { pullAll().then(function (n) { flash(n ? n + ' fehlende Einträge vom Server ergänzt.' : 'Alles schon vorhanden, auf dem Server liegt nichts Neues.'); }).catch(fail); return; }
    if (a === 'newlink') {
      S.cfg.token = (window.crypto && crypto.randomUUID ? crypto.randomUUID() : uid()).replace(/-/g, '') + Math.random().toString(36).slice(2, 8); S.cfg.tokenU = Date.now(); persist();
      syncNow().then(function () { flash('Link erstellt.'); }).catch(function (er) { fail(er); });
      return;
    }
    if (a === 'copylink') {
      var l = new URL('trainer.html?t=' + S.cfg.token, location.href).href;
      if (navigator.share) navigator.share({ url: l, title: 'Tankplan' }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(l).then(function () { flash('Link kopiert.'); });
      return;
    }
    if (a === 'reset') {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Wirklich löschen? Nochmal tippen'; return; }
      localStorage.removeItem(KEY); S = blank(); render();
    }
  });
  document.addEventListener('input', function (e) {
    var id = e.target.id;
    if (id === 'rl-in') { rlText = e.target.value; }
    else if (id === 'dn') { noteSet(cur, e.target.value); }
    else if (id === 'q') { q = e.target.value; document.getElementById('res').innerHTML = resultsHtml(); }
    else if (id === 'g') { selG = +e.target.value || 0; var sp = document.getElementById('selprev'); if (sp) sp.textContent = selPreview(); }
    else if (id === 'sel-fi') { var cf = S.custom.filter(function (x) { return sel && x.id === sel.id; })[0]; if (cf) { cf.fi = Math.max(0, +e.target.value || 0); cf.u = Date.now(); persist(); var sp2 = document.getElementById('selprev'); if (sp2) sp2.textContent = selPreview(); } }
    else if (id === 'plantitle') { planTitle = e.target.value; var pp = document.getElementById('planprev'); if (pp) pp.innerHTML = planPreview(); }
    else if (id === 'plandesc') { planDesc = e.target.value; document.getElementById('planprev').innerHTML = planPreview(); }
    else if (/^pf-(min|w|tss|kj|type|lv)$/.test(id)) { planF[id.slice(3)] = e.target.value; var pp3 = document.getElementById('planprev'); if (pp3) pp3.innerHTML = planPreview(); }
    else if (id === 'plantext') { planText = e.target.value; document.getElementById('planprev').innerHTML = planPreview(); }
    else if (id === 'plandate') { planDay = e.target.value || planDay; document.getElementById('planprev').innerHTML = planPreview(); }
    else if (id === 'wkg') { wInput = e.target.value; }
    else if (id === 'plantime') { planTime = e.target.value || ''; document.getElementById('planprev').innerHTML = planPreview(); }
  });
  document.addEventListener('toggle', function (e) { var t = e.target; if (t && t.dataset && t.dataset.eid) editOpen[t.dataset.eid] = t.open; }, true);
  var MT_IDS = { 'p-mb': 'b', 'p-ml': 'l', 'p-md': 'd', 'p-ms': 's', 'p-mnf': 'nf', 'p-mnt': 'nt', 'p-mnw': 'nw' };
  document.addEventListener('change', function (e) {
    var el = e.target, id = el.id, v = el.value, P = S.profile;
    if (el.classList && el.classList.contains('dsel') && sel && sel.dish) {
      var no = {}; Object.keys(sel.dish.o).forEach(function (k) { no[k] = sel.dish.o[k]; }); no[el.dataset.o] = v;
      sel = window.IMBISS.build(sel.dish.id, no); selG = sel.pg; render();
      var dc2 = document.getElementById('do-' + el.dataset.o); if (dc2) dc2.focus();
      return;
    }
    if (id === 'wdate') { if (v && v <= T.today()) { wDay = v; wInput = null; } render(); return; }
    if (id === 'done-tm') { if (doneEdit) doneEdit.tm = v; return; }
    if (id === 'done-min') { if (doneEdit) doneEdit.min = Number(v); return; }
    if (id === 'plandone') { planDone = el.checked; if (planDone && planDay > T.today()) planDay = T.today(); render(); return; }
    if (el.dataset && el.dataset.planMetric) {
      var workout = S.plan.find(function (item) { return item.id === el.dataset.planId; });
      var metric = el.dataset.planMetric, metricValue = el.value === '' ? null : Number(el.value);
      if (workout && (metric === 'tm' || metric === 'day' || metric === 'min' || metric === 'lv')) {
        if (metric === 'tm') workout.tm = el.value || null;
        else if (metric === 'day') { if (!el.value) { render(); return; } workout.day = el.value; }
        else if (metric === 'lv') workout.lv = Number(el.value) || 0;
        else { if (!(metricValue >= 5 && metricValue <= 900)) { flash('Dauer zwischen 5 und 900 Minuten eintragen.'); render(); return; } workout.min = Math.round(metricValue); }
        workout.u = Date.now(); editOpen[workout.id] = true; save(); render(); return;
      }
      if (metric === 'desc') {
        if (!workout) return;
        var txt = el.value.trim(), pd = txt ? T.parseWorkoutText(txt, S.profile) : null;
        if (txt && !pd) { flash('Keine Abschnitte mit Watt-Angabe erkannt.'); return; }
        if (txt) { workout.descr = txt; workout.min = r0(pd.min); } else delete workout.descr;
        workout.u = Date.now(); editOpen[workout.id] = true; save(); render(); return;
      }
      var metricMax = metric === 'tss' ? 1000 : 10000;
      if (!workout) return;
      if (metricValue !== null && (!Number.isFinite(metricValue) || metricValue < 1 || metricValue > metricMax)) { flash(metric === 'tss' ? 'TSS muss zwischen 1 und 1000 liegen.' : 'kJ muss zwischen 1 und 10.000 liegen.'); render(); return; }
      if (metricValue === null) delete workout[metric]; else workout[metric] = metricValue;
      workout.u = Date.now(); editOpen[workout.id] = true; save(); render(); return;
    }
    if (el.dataset && el.dataset.mgram) {
      var mm1 = S.meals.filter(function (x) { return x.id === el.dataset.mgram; })[0], ng = Number(el.value);
      if (!mm1) return;
      if (!(ng >= 1 && ng <= 5000)) { flash('Menge zwischen 1 und 5000 g eintragen.'); render(); return; }
      var fct = mm1.g > 0 ? ng / mm1.g : 1;
      ['kcal', 'c', 'p', 'f', 'fi'].forEach(function (k) { if (mm1[k]) mm1[k] = mm1[k] * fct; });
      mm1.g = ng; mm1.u = Date.now(); save(); render(); return;
    }
    if (el.dataset && el.dataset.mid1) {
      var mv = S.meals.filter(function (x) { return x.id === el.dataset.mid1; })[0]; if (!mv) return;
      var oth = S.meals.filter(function (x) { return x.day === mv.day && x.id !== mv.id && x.slot === v && x.t; }).sort(function (x, y) { return x.t < y.t ? 1 : -1; });
      mv.slot = v; if (oth.length) mv.t = oth[0].t; mv.u = Date.now(); save(); render(); flash('Verschoben zu ' + T.slotLabel(T.slotKind(v), T.slotInst(v)) + ' (' + mv.t + ' Uhr).'); return;
    }
    if (el.dataset && el.dataset.mids) {
      var ids = el.dataset.mids.split(',');
      S.meals.forEach(function (mm) {
        if (ids.indexOf(mm.id) < 0) return;
        if (el.classList.contains('etime')) { if (v) mm.t = v; } else mm.slot = v;
        mm.u = Date.now();
      });
      save(); render(); return;
    }
    if (id === 'xfrom' || id === 'xto') { if (v) { if (id === 'xfrom') xFrom = v; else xTo = v; } render(); return; }
    if (id === 'planlib') { var lb = S.profile.lib.filter(function (x) { return x.id === v; })[0]; if (lb) { planTitle = lb.title; planDesc = lb.descr; } else { planTitle = ''; planDesc = ''; } render(); return; }
    if (id === 'planupd') { planUpd = el.checked; var pv = document.getElementById('planprev'); if (pv) pv.innerHTML = planPreview(); return; }
    if (id === 'nm-time') { if (nmForm && v) nmForm.time = v; return; }
    if (id === 'ctime') { ctxInit(false); if (v) { ctx.time = v; ctx.manual = true; ctx.times = ctx.times || {}; ctx.times[ctxSlot()] = v; } render(); return; }
    if (id === 'sel-fi') {
      var cf2 = S.custom.filter(function (x) { return sel && x.id === sel.id; })[0]; if (!cf2) return;
      delete cf2.fiMiss; cf2.u = Date.now(); var fixN = 0;
      S.meals.forEach(function (m) { if (m.name === cf2.n && !m.fi && cf2.fi > 0) { m.fi = cf2.fi * m.g / 100; m.u = Date.now(); fixN++; } });
      save(); flash(fixN ? 'Ballaststoffe gespeichert, bei ' + fixN + ' bereits eingetragenen Mahlzeiten nachgetragen.' : 'Ballaststoffe gespeichert.'); return;
    }
    if (id === 'sel-gr') {
      var cg = S.custom.filter(function (x) { return sel && x.id === sel.id; })[0]; if (!cg) return;
      cg.gr = v === 'G' || v === 'O' ? v : ''; cg.u = Date.now(); selCook = false; var fixG = 0;
      S.meals.forEach(function (m) { if (m.name === cg.n && (m.grp || '') !== cg.gr) { m.grp = cg.gr; if (!cg.gr) delete m.cook; m.u = Date.now(); fixG++; } });
      save(); render(); flash('Zählt jetzt als ' + (cg.gr === 'G' ? 'Gemüse' : cg.gr === 'O' ? 'Obst' : 'Sonstiges') + (fixG ? ', bei ' + fixG + ' bereits eingetragenen Mahlzeiten angepasst.' : '.')); return;
    }
    if (id === 'i-id') { S.cfg.iid = v; persist(); return; }
    if (id === 'i-key') { S.cfg.ikey = v; persist(); return; }
    if (MT_IDS[id]) { if (!P.mt) P.mt = {}; if (v) P.mt[MT_IDS[id]] = v; else delete P.mt[MT_IDS[id]]; S.profileU = Date.now(); save(); render(); return; }
    if (id === 'pol-rule') { polProf().rule = el.value; S.profileU = Date.now(); polRecalc(hrLoad()); save(); render(); return; }
    if (id === 'pol-calib') { polProf().calib = el.checked ? 'on' : 'off'; S.profileU = Date.now(); save(); render(); return; }
    if (id === 'sh-on') { S.cfg.shareFoods = el.checked; if (el.checked) { delete S.cfg.shLast; S.cfg.shErrT = 0; } save(); render(); return; }
    if (id.indexOf('p-gk-') === 0) {
      var gv = Number(String(document.getElementById('p-gk-p').value).replace(',', '.')), gf = Number(String(document.getElementById('p-gk-f').value).replace(',', '.')), GL = T.GKG_LIM;
      if (!(gv >= GL.p[0] && gv <= GL.p[1] && gf >= GL.f[0] && gf <= GL.f[1])) { flash('Eiweiß ' + de(GL.p[0], 1) + ' bis ' + de(GL.p[1], 1) + ' g pro kg, Fett ' + de(GL.f[0], 1) + ' bis ' + de(GL.f[1], 1) + ' g pro kg.'); render(); return; }
      P.macroGkg = { p: Math.round(gv * 10) / 10, f: Math.round(gf * 10) / 10 }; P.macroMode = 'gkg'; S.profileU = Date.now(); save(); render(); return;
    }
    if (id.indexOf('p-pct-') === 0) {
      var pv = Number(document.getElementById('p-pct-p').value), fv2 = Number(document.getElementById('p-pct-f').value);
      if (!(pv >= 5 && pv <= 45 && fv2 >= 10 && fv2 <= 55 && pv + fv2 <= 85)) { flash('Eiweiß 5 bis 45 %, Fett 10 bis 55 %, zusammen höchstens 85 %.'); render(); return; }
      P.macroPct = { p: pv, f: fv2 }; P.macroMode = 'pct'; S.profileU = Date.now(); save(); render(); return;
    }
    if (id === 'p-ftp') { var fv = Number(v); if (v === '') delete P.ftp; else if (fv >= 50 && fv <= 600) P.ftp = Math.round(fv); else { flash('FTP zwischen 50 und 600 Watt eintragen.'); render(); return; } S.profileU = Date.now(); save(); render(); return; }
    if (/^p-z[0-5]$/.test(id)) {
      var zs = [0, 1, 2, 3, 4, 5].map(function (i) { return Number(document.getElementById('p-z' + i).value); });
      if (zs.some(function (x, i) { return !(x > 0) || (i && x <= zs[i - 1]); })) { flash('Die Obergrenzen müssen aufsteigend sein.'); render(); return; }
      P.zones = zs; S.profileU = Date.now(); save(); render(); return;
    }
    if (id.indexOf('p-') !== 0) return;
    if (id === 'p-w') P.w = Math.max(35, Math.min(200, +v || P.w));
    if (id === 'p-h') P.h = Math.max(120, Math.min(230, +v || P.h));
    if (id === 'p-a') P.a = Math.max(14, Math.min(90, +v || P.a));
    if (id === 'p-sex') P.sex = v;
    S.profileU = Date.now(); save(); render();
  });
  function useFood(f) { S.custom.push(f); save(); sel = f; selG = f.pg || 100; q = ''; render(); }
  document.addEventListener('submit', function (e) {
    e.preventDefault();
    var id = e.target.id;
    if (id === 'planform') {
      var n = 0, title = planTitle.trim(), lib = libFind(title), dtext = effDesc(), dp = dtext ? T.parseWorkoutText(dtext, S.profile) : null;
      if (dtext && !dp) { flash('In der Beschreibung keine Abschnitte mit Watt-Angabe erkannt.'); return; }
      if (planMode === 'fields' && !dp && !(Number(planF.min) > 0)) { flash('Bitte die Dauer in Minuten eintragen.'); return; }
      if (title && !dtext && (planMode === 'fields' ? !(Number(planF.min) > 0) : !planText.trim())) { flash('Zu diesem Titel gibt es noch keine Vorlage. Füge die TP-Beschreibung ein.'); return; }
      var doneN = 0, tdy2 = T.today();
      planInputs().forEach(function (inp) {
        var x = inp.x, l = inp.l; if (!x || x.rest) return;
        if (planDone && x.day > tdy2 && /\b(mo|di|mi|do|fr|sa|so|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\b/i.test(l) && !/morgen/i.test(l)) x.day = T.addDays(x.day, -7);
        if (planDone && x.day > tdy2) { flash('Absolviert geht nur für heute oder früher. Nimm „gestern“, einen Wochentag oder ein Datum in der Vergangenheit.'); n = -999; return; }
        var it = { id: uid(), day: x.day, title: title || x.title, type: x.type, min: x.min, lv: x.lv, tss: x.tss || null, kj: x.kj || null, tm: x.tm || planTime || null, u: Date.now() };
        if (dp && (title || n === 0)) { it.descr = dtext; it.min = x.minGiven ? x.min : r0(dp.min); it.type = 'Rad'; }
        if (planDone) { S.acts.push(actFromItem(it, it.tm, it.min)); doneN++; } else S.plan.push(it);
        n++;
      });
      if (n < 0) return;
      if (dp && n === 0) { var dpItem = ({ id: uid(), day: planDay, title: title || 'TP-Workout', type: 'Rad', min: r0(dp.min), lv: dp.ifactor ? (dp.ifactor < 0.7 ? 0 : dp.ifactor < 0.9 ? 1 : 2) : 2, tss: null, kj: null, descr: dtext, tm: planTime || null, u: Date.now() });
        if (planDone) { if (planDay > tdy2) { flash('Absolviert geht nur für heute oder früher.'); return; } S.acts.push(actFromItem(dpItem, dpItem.tm, dpItem.min)); doneN++; } else S.plan.push(dpItem); n++; }
      if (title && dp && n) { var saved = libSave(title, dtext, 'Rad', planUpd); if (saved && !lib) flash(n + ' Workout' + (n === 1 ? '' : 's') + ' hinzugefügt, Vorlage „' + title + '“ gespeichert.'); }
      planTitle = ''; planUpd = false;
      planText = ''; planDesc = ''; planF.min = ''; planF.w = ''; planF.tss = ''; planF.kj = ''; save(); flash(n ? n + (planDone ? ' Einheit' + (n === 1 ? '' : 'en') + ' als absolviert eingetragen.' : ' Workout' + (n === 1 ? '' : 's') + ' hinzugefügt.') : 'Keine Workouts erkannt.');
    } else if (id === 'customform') {
      var f = { id: uid(), n: document.getElementById('c-n').value.trim(), k: +document.getElementById('c-k').value || 0, c: +document.getElementById('c-c').value || 0,
        p: +document.getElementById('c-p').value || 0, f: +document.getElementById('c-f').value || 0, fi: +document.getElementById('c-fi').value || 0, gr: document.getElementById('c-g').value, co: '', v: '', pn: 'Portion', pg: 100, u: Date.now() };
      if (!f.n) return;
      if (f.gr === 'auto') f.gr = T.guessGroup(f.n);
      useFood(f);
    }
  });

  window.addEventListener('online', function () { schedSync(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    var now = T.today();
    if (now !== lastToday) { if (cur === lastToday) cur = now; lastToday = now; ctx = null; render(); }
    maybeAuto(); polAuto();
    pullShared().then(function (n) { var rs = document.getElementById('res'); if (n && rs) rs.innerHTML = resultsHtml(); });
  });
  function maybeAuto() {
    if (S.cfg.ikey && Date.now() - (S.cfg.ilast || 0) > 15 * 60 * 1000 && navigator.onLine) isyncNow(false);
    schedSync();
  }

  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  render();
  maybeAuto();
  polReturn(); polAuto();
  if (TOUR_AUTO) setTimeout(function () { tourStart('', true); }, 500);
  pullShared().then(function (n) { var rs = document.getElementById('res'); if (n && rs) rs.innerHTML = resultsHtml(); });
  if (S.cfg.grpN) { var gN = S.cfg.grpN; delete S.cfg.grpN; persist(); flash('Gemüse und Obst bei ' + gN + ' vorhandenen Einträgen erkannt (zum Beispiel TK-Spinat).'); }
})();

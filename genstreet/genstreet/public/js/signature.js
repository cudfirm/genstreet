/* GenStreet signature experiences: Street Radio, Mixtapes, Street Mic, Street Sounds, Street Wall,
   Archives and Collections. Builds on the helpers exported by genstreet.js (window.GS). */
(function () {
  'use strict';
  var G = window.GS;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = G.esc;
  var KL = { mixtape: 'Mixtape', radio: 'Radio', mic: 'Street Mic', collection: 'Collection' };
  var KEMPTY = {
    mixtape: 'No mixtapes yet. The tape deck is empty.',
    radio: 'No curated stations yet, but the all-audio station below still works.',
    mic: 'The mic is on, but nobody has answered yet.',
    collection: 'No collections yet. The streets are still sorting through things.'
  };
  var wallItems = [], arch = { month: '', type: '', creator: '', featured: '' };
  var load = '<p class="gs-load">Tuning in\u2026</p>';

  function ccard(c) {
    var thumb = c.cover_key ? '<img loading="lazy" decoding="async" alt="" src="' + G.media(c.cover_key) + '">' : '<span class="gs-ph">' + esc(c.title) + '</span>';
    return '<a class="gs-card" data-type="' + c.kind + '" href="#/c/' + c.id + '"><div class="gs-thumb">' + thumb +
      '<b class="gs-tag">' + KL[c.kind] + '</b></div><h4>' + esc(c.title) + '</h4><p>' + esc(c.curator || 'GenStreet') + ' \u00b7 ' + c.n + (c.n === 1 ? ' item' : ' items') + '</p></a>';
  }
  function collList(kind, sel) {
    var el = $(sel);
    el.innerHTML = load;
    G.api('/api/collections?kind=' + kind).then(function (d) {
      el.innerHTML = d.collections.length ? '<div class="gs-grid">' + d.collections.map(ccard).join('') + '</div>' : '<p class="gs-empty">' + KEMPTY[kind] + '</p>';
    }).catch(function (e) { G.fail(el, e); });
  }

  /* ---------- Street Radio ---------- */
  function radioTab() {
    var el = $('#gs-list-radio');
    el.innerHTML = load;
    G.api('/api/collections?kind=radio').then(function (d) {
      var all = '<div class="gs-station"><div><h4>All Street Audio</h4><p>Every published song, voice note, podcast and chant clip, shuffled.</p></div><button type="button" class="btn btn-success" data-radio="all">Tune in</button></div>';
      var st = d.collections.map(function (c) {
        return '<div class="gs-station"><div><h4>' + esc(c.title) + '</h4><p>' + esc(c.curator || 'GenStreet') + ' \u00b7 ' + c.n + ' items' + (c.description ? ' \u00b7 ' + esc(c.description) : '') + '</p></div>' +
          '<div class="gs-actions"><button type="button" class="btn btn-success" data-radio="' + c.id + '">Tune in</button><a class="btn btn-success" href="#/c/' + c.id + '">Open</a></div></div>';
      }).join('');
      el.innerHTML = '<div class="gs-stations">' + all + st + '</div>' + (d.collections.length ? '' : '<p class="gs-empty">' + KEMPTY.radio + '</p>');
    }).catch(function (e) { G.fail(el, e); });
  }
  function tune(id) {
    var src = id === 'all'
      ? G.api('/api/content?audio=1&limit=48').then(function (d) { return d.items; })
      : G.api('/api/collections/' + id).then(function (d) { return d.items.filter(G.isAudio); });
    src.then(function (items) {
      if (!items.length) { G.toast('Nothing is on this station yet'); return; }
      var q = G.shuffle(items.slice());
      G.setShown(q);
      G.play(q[0], q, { radio: true });
      G.toast('Tuned in. Curated audio, not live.');
    }).catch(function (e) { G.toast(e.message); });
  }

  /* ---------- collection page (mixtape, radio, mic, collection) ---------- */
  function openCollection(id) {
    var el = $('#gs-coll');
    el.innerHTML = load;
    G.open('tab19');
    G.api('/api/collections/' + id).then(function (d) {
      var c = d.collection, items = d.items, audio = items.filter(G.isAudio);
      G.setShown(items);
      el._c = c; el._audio = audio;
      var cover = c.cover_key ? '<img alt="" src="' + G.media(c.cover_key) + '">' : '<span class="gs-ph">' + esc(KL[c.kind]) + '</span>';
      el.innerHTML = '<div class="gs-coll-head"><div class="gs-thumb" data-type="' + c.kind + '">' + cover + '</div><div>' +
        '<span class="gs-chip on">' + KL[c.kind] + '</span><h2 class="gs-title">' + esc(c.title) + '</h2>' +
        '<p class="gs-lead">' + esc(c.curator || 'GenStreet') + ' \u00b7 ' + items.length + (items.length === 1 ? ' item' : ' items') + '</p>' +
        (c.description ? '<p>' + esc(c.description) + '</p>' : '') +
        '<div class="gs-actions">' +
        (audio.length ? '<button type="button" class="btn btn-success" data-coll-act="play">Play all</button>' : '') +
        (audio.length && c.kind === 'radio' ? '<button type="button" class="btn btn-success" data-radio="' + c.id + '">Tune in</button>' : '') +
        '<button type="button" class="btn btn-success" data-coll-act="share">Share</button></div></div></div>' +
        (items.length ? G.grid(items) : '<p class="gs-empty">' + KEMPTY[c.kind] + '</p>');
      document.title = c.title + ' | GenStreet';
    }).catch(function (e) { G.fail(el, e); });
  }
  function collAct(a) {
    var el = $('#gs-coll'), c = el._c;
    if (!c) return;
    if (a === 'play' && el._audio.length) G.play(el._audio[0], el._audio);
    if (a === 'share') {
      var url = location.origin + '/s/c/' + c.id;
      if (navigator.share) navigator.share({ title: c.title, url: url }).catch(function () {}); else G.copyText(url, 'Link copied');
    }
  }

  /* ---------- Street Wall ---------- */
  function wallTab() {
    var el = $('#gs-wall');
    el.innerHTML = load;
    G.api('/api/content?' + G.qs({ type: 'chant', sort: 'certified', limit: 48 })).then(function (d) {
      wallItems = d.items.filter(function (i) { return i.body; });
      el.innerHTML = wallItems.length ? '<div class="gs-wall">' + wallItems.map(function (i, n) {
        return '<article class="gs-note n' + (n % 5) + '"><a class="gs-note-text" href="#/i/' + i.id + '">' + esc(i.body) + '</a>' +
          '<footer><span>' + (i.featured ? '\u2605 ' : '') + esc(i.creator || 'Unknown voice') + '</span><button type="button" data-wall-copy="' + n + '">Copy</button></footer></article>';
      }).join('') + '</div>' : '<p class="gs-empty">' + G.EMPTY.chant + '</p>';
    }).catch(function (e) { G.fail(el, e); });
  }

  /* ---------- Street Archives ---------- */
  function monthLabel(m) { return new Date(m + '-01T00:00:00Z').toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' }); }
  function archiveTab() {
    var ctl = $('#gs-arch-ctl');
    G.api('/api/archive').then(function (d) {
      var months = '<button type="button" class="gs-chip' + (arch.month ? '' : ' on') + '" data-arch="month" data-v="">All time</button>' +
        d.months.map(function (m) { return '<button type="button" class="gs-chip' + (arch.month === m.month ? ' on' : '') + '" data-arch="month" data-v="' + m.month + '">' + monthLabel(m.month) + ' (' + m.n + ')</button>'; }).join('');
      var types = '<option value="">All types</option>' + Object.keys(G.TYPES).map(function (k) { return '<option value="' + k + '"' + (arch.type === k ? ' selected' : '') + '>' + G.TYPES[k].label + '</option>'; }).join('');
      var by = '<option value="">All creators</option>' + d.creators.map(function (c) { return '<option value="' + esc(c.creator) + '"' + (arch.creator === c.creator ? ' selected' : '') + '>' + esc(c.creator) + ' (' + c.n + ')</option>'; }).join('');
      ctl.innerHTML = '<div class="gs-chips">' + months + '</div><div class="gs-filters">' +
        '<select class="gs-sort" data-arch-sel="type" aria-label="Type">' + types + '</select>' +
        '<select class="gs-sort" data-arch-sel="creator" aria-label="Creator">' + by + '</select>' +
        '<button type="button" class="gs-chip' + (arch.featured ? ' on' : '') + '" data-arch="featured" data-v="' + (arch.featured ? '' : '1') + '">Street Certified</button></div>';
    }).catch(function (e) { G.fail(ctl, e); });
    runArchive();
  }
  function runArchive() { G.feed($('#gs-list-archive'), { month: arch.month, type: arch.type, creator: arch.creator, featured: arch.featured }); }

  /* ---------- admin: collections ---------- */
  var picked = [], pool = [];
  function pickList(kind) {
    var audioOnly = kind === 'mixtape' || kind === 'radio';
    var list = pool.filter(function (i) { return !audioOnly || G.isAudio(i); });
    $('#gsPicks').innerHTML = list.length ? list.map(function (i) {
      return '<label><input type="checkbox" value="' + i.id + '"' + (picked.indexOf(i.id) >= 0 ? ' checked' : '') + '> ' + esc(i.title) + ' <small>(' + G.TYPES[i.type].label + ', ' + i.status + ')</small></label>';
    }).join('') : '<p class="gs-empty">Publish some content first.</p>';
  }
  function collRows(box) {
    G.api('/api/admin/collections').then(function (d) {
      box._rows = d.collections;
      box.innerHTML = d.collections.length ? d.collections.map(function (c) {
        return '<div><span><b>' + esc(c.title) + '</b> <small>' + KL[c.kind] + ' \u00b7 ' + c.status + ' \u00b7 ' + c.n + ' items</small></span><span>' +
          '<button type="button" class="btn btn-success" data-coll="pub" data-id="' + c.id + '">' + (c.status === 'published' ? 'Unpublish' : 'Publish') + '</button> ' +
          '<button type="button" class="btn btn-success" data-coll="del" data-id="' + c.id + '">Delete</button></span></div>';
      }).join('') : '<p class="gs-empty">' + KEMPTY.collection + '</p>';
    }).catch(function (e) { G.fail(box, e); });
  }
  G.adminExtra = function (el) {
    if (G.me.role === 'publisher') return;
    picked = [];
    var kinds = '<option value="mixtape">Mixtape (audio)</option><option value="radio">Radio station (audio)</option><option value="mic">Street Mic question</option><option value="collection">Collection (any content)</option>';
    var box = document.createElement('div');
    box.innerHTML = '<h3 class="gs-title mt-4">Mixtapes, radio, Street Mic, collections</h3>' +
      '<form class="gs-form" id="gsColl"><label>Type<select class="gs-input" name="kind">' + kinds + '</select></label>' +
      '<label>Title (for Street Mic, write the question)<input class="gs-input" name="title" maxlength="120" required></label>' +
      '<label>Curator<input class="gs-input" name="curator" maxlength="80"></label>' +
      '<label>Description<textarea class="gs-input" name="description" rows="2" maxlength="1000"></textarea></label>' +
      '<label>Cover artwork (JPEG, PNG, WebP)<input class="gs-input" name="cover" type="file" accept="image/jpeg,image/png,image/webp"></label>' +
      '<label>Status<select class="gs-input" name="status"><option value="draft">Save as draft</option><option value="published">Publish</option></select></label>' +
      '<div>Pick items in the order you want them played</div><div class="gs-picks" id="gsPicks"></div>' +
      '<button class="btn btn-success">Save</button><p id="gsCollMsg"></p></form>' +
      '<div class="gs-rows" id="gsCollRows"></div>';
    el.appendChild(box);
    G.api('/api/admin/content?limit=48').then(function (d) { pool = d.items; pickList('mixtape'); }).catch(function () {});
    collRows($('#gsCollRows'));
  };

  /* ---------- events ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target, x;
    if ((x = t.closest('[data-radio]'))) { G.unlock(); tune(x.dataset.radio); return; }
    if ((x = t.closest('[data-coll-act]'))) { collAct(x.dataset.collAct); return; }
    if ((x = t.closest('[data-wall-copy]'))) { G.copyText(wallItems[+x.dataset.wallCopy].body); return; }
    if ((x = t.closest('[data-arch]'))) { arch[x.dataset.arch] = x.dataset.v; archiveTab(); return; }
    if ((x = t.closest('[data-coll]'))) {
      var box = $('#gsCollRows'), c = box._rows.filter(function (r) { return r.id === +x.dataset.id; })[0], p;
      if (!c) return;
      if (x.dataset.coll === 'del') {
        if (!window.confirm('Delete \u201c' + c.title + '\u201d? The content inside it stays.')) return;
        p = G.send('/api/collections/' + c.id, {}, 'DELETE');
      } else p = G.send('/api/collections/' + c.id, Object.assign({}, c, { status: c.status === 'published' ? 'draft' : 'published' }), 'PUT');
      p.then(function () { collRows(box); }).catch(function (er) { G.toast(er.message); });
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.dataset.archSel) { arch[t.dataset.archSel] = t.value; runArchive(); return; }
    if (t.matches('#gsColl [name=kind]')) { pickList(t.value); return; }
    if (t.closest('#gsPicks') && t.type === 'checkbox') {
      var id = +t.value, at = picked.indexOf(id);
      if (t.checked && at < 0) picked.push(id); else if (!t.checked && at >= 0) picked.splice(at, 1);
    }
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id !== 'gsColl') return;
    e.preventDefault();
    var f = new FormData(e.target), msg = $('#gsCollMsg');
    msg.textContent = 'Saving\u2026';
    G.upload(f.get('cover')).then(function (cover) {
      return G.send('/api/collections', { kind: f.get('kind'), title: f.get('title'), curator: f.get('curator'), description: f.get('description'), cover_key: cover, status: f.get('status'), items: picked });
    }).then(function () {
      msg.textContent = 'Saved.'; e.target.reset(); picked = []; pickList('mixtape'); collRows($('#gsCollRows'));
    }).catch(function (er) { msg.textContent = er.message; });
  });

  G.openCollection = openCollection;
  G.tabs.tab12 = radioTab;
  G.tabs.tab13 = function () { collList('mixtape', '#gs-list-mixtape'); };
  G.tabs.tab14 = function () { collList('mic', '#gs-list-mic'); };
  G.tabs.tab15 = function () { G.feed($('#gs-list-sounds'), { category: 'sounds' }); };
  G.tabs.tab16 = wallTab;
  G.tabs.tab17 = archiveTab;
  G.tabs.tab18 = function () { collList('collection', '#gs-list-collection'); };
  G.tabs.tab19 = function () { if (!$('#gs-coll').children.length) G.open('tab1'); };
})();

/* GenStreet: content feeds, player, discovery, search, sharing and publishing.
   Plugs into the template's openTab() tab system (script.js). Talks to /api/* (worker.js). */
(function () {
  'use strict';

  var TYPES = {
    music:   { label: 'Music',         tab: 'tab2' },
    drama:   { label: 'Street Drama',  tab: 'tab3' },
    podcast: { label: 'Podcasts',      tab: 'tab4' },
    reel:    { label: 'Street Reels',  tab: 'tab5' },
    voice:   { label: 'Street Voice',  tab: 'tab6' },
    chant:   { label: 'Random Chants', tab: 'tab7' }
  };
  var EMPTY = {
    music: 'This corner is unusually quiet.',
    drama: 'The streets haven\u2019t recorded this one yet.',
    podcast: 'We haven\u2019t caught anything on this frequency yet.',
    reel: 'Nothing is making noise here\u2026 yet.',
    voice: 'The microphone is waiting.',
    chant: 'No chants found. The streets are thinking.',
    all: 'Nothing is making noise here\u2026 yet.'
  };
  var STAFF = ['admin', 'editor', 'publisher'];
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var media = function (k) { return '/api/media/' + k; };
  var isAudio = function (i) { return i.media_key && i.type !== 'drama' && i.type !== 'reel'; };
  var toast = function (m) { if (window.showToast) window.showToast(m); };

  var me = null, shown = [], queue = [], qi = -1, adminItems = [], freshType = '';
  var audio, loaded = {}, radio = false;

  /* ---------- API ---------- */
  function api(path, opts) {
    return fetch(path, Object.assign({ credentials: 'same-origin' }, opts || {})).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok || !d.ok) throw new Error(d.error || 'Something went wrong.');
        return d;
      }, function () { throw new Error('The streets are unreachable right now. Check your connection.'); });
    }, function () { throw new Error('The streets are unreachable right now. Check your connection.'); });
  }
  function send(path, body, method) {
    return api(path, { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  }
  function qs(o) {
    var p = new URLSearchParams();
    Object.keys(o).forEach(function (k) { if (o[k] !== '' && o[k] != null) p.set(k, o[k]); });
    return p.toString();
  }

  /* ---------- rendering ---------- */
  function card(i, n) {
    var t = TYPES[i.type];
    var thumb = i.thumb_key
      ? '<img loading="lazy" decoding="async" alt="" src="' + media(i.thumb_key) + '">'
      : '<span class="gs-ph">' + esc(i.type === 'chant' ? (i.body || i.title).slice(0, 70) : t.label) + '</span>';
    return '<a class="gs-card' + (n % 7 === 3 ? ' wide' : '') + '" data-type="' + i.type + '" href="#/i/' + i.id + '">' +
      '<div class="gs-thumb">' + thumb + '<b class="gs-tag">' + t.label + '</b>' +
      (i.featured ? '<b class="gs-cert">Street Certified</b>' : '') + '</div>' +
      '<h4>' + esc(i.title) + '</h4><p>' + esc(i.creator || 'Unknown voice') + (i.plays ? ' \u00b7 ' + i.plays + ' plays' : '') + '</p></a>';
  }
  function grid(list, type, start) {
    if (!list.length) return '<p class="gs-empty">' + (EMPTY[type] || EMPTY.all) + '</p>';
    return '<div class="gs-grid">' + list.map(function (i, n) { return card(i, n + (start || 0)); }).join('') + '</div>';
  }
  function fail(el, e) { el.innerHTML = '<p class="gs-error">' + esc(e.message) + '</p>'; }

  /* paged list with a Load more button */
  function feed(el, params) {
    var off = 0, size = 24;
    el.innerHTML = '<p class="gs-load">Tuning in\u2026</p>';
    function go() {
      return api('/api/content?' + qs(Object.assign({}, params, { limit: size, offset: off }))).then(function (d) {
        var prev = off;
        off += d.items.length;
        shown = prev ? shown.concat(d.items) : d.items.slice();
        var more = $('.gs-more', el);
        if (more) more.remove();
        if (!prev) el.innerHTML = grid(d.items, params.type);
        else $('.gs-grid', el).insertAdjacentHTML('beforeend', d.items.map(function (i, n) { return card(i, n + prev); }).join(''));
        if (d.items.length === size) {
          var b = document.createElement('button');
          b.type = 'button'; b.className = 'btn btn-success gs-more'; b.textContent = 'Load more';
          b.addEventListener('click', function () { go().catch(function (e) { toast(e.message); }); });
          el.appendChild(b);
        }
      });
    }
    return go().catch(function (e) { fail(el, e); });
  }

  /* ---------- tabs ---------- */
  function loadType(type) {
    var sort = $('[data-gs-sort="' + type + '"]');
    return feed($('#gs-list-' + type), { type: type, sort: sort ? sort.value : '' });
  }
  function loadHome() {
    var chips = $('#gs-fresh-chips');
    if (!chips.children.length) {
      chips.innerHTML = '<button type="button" class="gs-chip on" data-fresh="">All</button>' +
        Object.keys(TYPES).map(function (k) { return '<button type="button" class="gs-chip" data-fresh="' + k + '">' + TYPES[k].label + '</button>'; }).join('');
    }
    feed($('#gs-fresh'), { type: freshType });
    api('/api/content?' + qs({ featured: 1, limit: 6 })).then(function (d) {
      $('#gs-cert-box').hidden = !d.items.length;
      $('#gs-cert').innerHTML = d.items.length ? grid(d.items) : '';
    }).catch(function () {});
    api('/api/content?' + qs({ sort: 'popular', limit: 8 })).then(function (d) {
      var hot = d.items.filter(function (i) { return i.plays > 0; });
      $('#gs-noise').innerHTML = hot.length ? grid(hot) : '<p class="gs-empty">Nothing is making noise here\u2026 yet. Play something and it shows up.</p>';
    }).catch(function (e) { fail($('#gs-noise'), e); });
    phrase();
    Object.keys(TYPES).forEach(function (k) {
      api('/api/content?' + qs({ type: k, limit: 4 })).then(function (d) {
        $('#gs-prev-' + k).innerHTML = grid(d.items, k);
      }).catch(function (e) { fail($('#gs-prev-' + k), e); });
    });
  }
  function showPhrase(d) {
    var i = d.item;
    $('#gs-phrase').innerHTML = '<a class="gs-chant" data-type="chant" href="#/i/' + i.id + '">' + esc(i.body || i.title) + '</a>' +
      '<p class="gs-lead">' + (d.pinned ? 'Picked by the GenStreet team for today.' : 'Today\u2019s pick from the chant archive.') + '</p>';
  }
  function phrase() {
    api('/api/phrase').then(showPhrase).catch(function () { $('#gs-phrase').innerHTML = '<p class="gs-empty">' + EMPTY.chant + '</p>'; });
  }
  function randomPhrase() {
    api('/api/random?type=chant').then(function (d) { showPhrase({ item: d.item }); }).catch(function (e) { toast(e.message); });
  }
  function onTab(id) {
    if (window.GS && window.GS.tabs[id]) { window.GS.tabs[id](); return; }
    if (id === 'tab1') loadHome();
    else if (id === 'tab9') admin();
    else if (id === 'tab11') { if (!$('#gs-item').children.length) window.openTab(null, 'tab1'); }
    else if (id === 'tab8') { var q = $('#gsQ'); if (q) q.focus(); }
    else $$('[data-gs-type]').some(function (s) { if (s.id === id) { loadType(s.dataset.gsType); return true; } return false; });
  }

  /* ---------- search ---------- */
  function search(q, type) {
    $('#gsQ').value = q;
    $('#gsT').value = type || '';
    var el = $('#gs-list-search');
    if (!q) { el.innerHTML = '<p class="gs-empty">Type something. The streets are listening.</p>'; return; }
    feed(el, { q: q, type: type || '' });
  }

  /* ---------- item page ---------- */
  function showItem(id) {
    var el = $('#gs-item');
    el.innerHTML = '<p class="gs-load">Tuning in\u2026</p>';
    window.openTab(null, 'tab11');
    return api('/api/content/' + id).then(function (d) {
      var i = d.item, t = TYPES[i.type], vid = i.type === 'drama' || i.type === 'reel', m;
      if (vid) m = '<video controls playsinline preload="none"' + (i.thumb_key ? ' poster="' + media(i.thumb_key) + '"' : '') + ' src="' + media(i.media_key) + '"></video>';
      else m = '<div class="gs-thumb" data-type="' + i.type + '">' + (i.thumb_key ? '<img alt="" src="' + media(i.thumb_key) + '">' : '<span class="gs-ph">' + t.label + '</span>') + '</div>';
      var tags = i.tags.split(',').map(function (x) { return x.trim(); }).filter(Boolean)
        .map(function (x) { return '<span>#' + esc(x) + '</span>'; }).join('');
      var hasText = i.type === 'chant' && i.body;
      el.innerHTML = '<div class="gs-item ' + i.type + '"><div>' + m + '</div><div>' +
        '<button type="button" class="gs-chip on" data-gs-open="' + t.tab + '">' + t.label + '</button>' +
        '<h2>' + esc(i.title) + '</h2><p class="gs-meta">' + esc(i.creator || 'Unknown voice') + (i.plays ? ' \u00b7 ' + i.plays + ' plays' : '') + '</p>' +
        (hasText ? '<div class="gs-chant" data-type="chant">' + esc(i.body) + '</div>' : '') +
        (i.description ? '<p>' + esc(i.description) + '</p>' : '') +
        '<div class="gs-actions">' +
        (isAudio(i) ? '<button type="button" class="btn btn-success" data-act="play">Play</button>' : '') +
        (hasText ? '<button type="button" class="btn btn-success" data-act="copy">Copy text</button><button type="button" class="btn btn-success" data-act="image">Save as image</button><button type="button" class="btn btn-success" data-act="card">Share card</button>' : '') +
        '<button type="button" class="btn btn-success" data-act="share">Share</button>' +
        '<a class="btn btn-success" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(i.title + ' ' + location.origin + '/s/' + i.id) + '">WhatsApp</a>' +
        (i.downloadable && i.media_key ? '<a class="btn btn-success" download href="' + media(i.media_key) + '?dl=1">Download</a>' : '') +
        (i.type === 'reel' ? '<button type="button" class="btn btn-success" data-act="next">Next reel</button>' : '') +
        '<button type="button" class="btn btn-success" data-act="report">Report</button></div>' +
        '<div class="gs-tags">' + tags + '</div></div></div>';
      el._item = i;
    }).catch(function (e) { fail(el, e); });
  }
  function itemAction(a) {
    var i = $('#gs-item')._item;
    if (!i) return;
    var url = location.origin + '/s/' + i.id;
    if (a === 'play') play(i, shown);
    else if (a === 'copy') copyText(i.body);
    else if (a === 'image') chantImage(i);
    else if (a === 'card') chantImage(i, true);
    else if (a === 'next') surprise('reel');
    else if (a === 'share') {
      if (navigator.share) navigator.share({ title: i.title, url: url }).catch(function () {});
      else copyText(url, 'Link copied');
    } else if (a === 'report') {
      var why = window.prompt('What is wrong with this item? (copyright, privacy, abuse, misleading)');
      if (why) send('/api/report', { id: i.id, reason: why }).then(function () { toast('Report sent. Thank you.'); }, function (e) { toast(e.message); });
    }
  }
  function copyText(t, msg) {
    if (!navigator.clipboard) { toast('Copy is not available here'); return; }
    navigator.clipboard.writeText(t).then(function () { toast(msg || 'Copied'); }, function () { toast('Could not copy'); });
  }
  function chantImage(i, share) {
    var ready = document.fonts && document.fonts.load ? document.fonts.load('700 64px Poppins') : Promise.resolve();
    ready.catch(function () {}).then(function () {
      var c = document.createElement('canvas'); c.width = c.height = 1080;
      var x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 1080, 1080);
      g.addColorStop(0, '#14123A'); g.addColorStop(1, '#2A1F7A');
      x.fillStyle = g; x.fillRect(0, 0, 1080, 1080);
      var bar = x.createLinearGradient(0, 0, 1080, 0);
      bar.addColorStop(0, '#6A3DE8'); bar.addColorStop(1, '#F16623');
      x.fillStyle = bar; x.fillRect(0, 0, 1080, 30);
      x.fillStyle = '#FFF6E6'; x.font = '700 64px Poppins, Arial, sans-serif';
      var lines = [], cur = '';
      i.body.split(/\s+/).forEach(function (w) {
        if (x.measureText(cur + ' ' + w).width > 920 && cur) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w;
      });
      lines.push(cur); lines = lines.slice(0, 9);
      var y = 540 - lines.length * 38;
      lines.forEach(function (l) { x.fillText(l, 80, y); y += 76; });
      x.fillStyle = '#F16623'; x.font = '700 44px Poppins, Arial, sans-serif'; x.fillText('GENSTREET', 80, 985);
      x.fillStyle = '#B9AEE8'; x.font = '28px Arial, sans-serif'; x.fillText('The streets aren\u2019t scripted. They\u2019re recorded.', 80, 1034);
      c.toBlob(function (b) {
        var file = window.File ? new File([b], 'genstreet-chant-' + i.id + '.png', { type: 'image/png' }) : null;
        if (share && file && navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: i.title }).catch(function () {}); return; }
        if (share) toast('Sharing images is not supported here, so the card was saved instead');
        var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'genstreet-chant-' + i.id + '.png';
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      });
    });
  }

  /* ---------- Surprise me ---------- */
  function surprise(type) {
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var el = document.createElement('div');
    el.className = 'gs-spin'; el.setAttribute('role', 'status');
    el.innerHTML = '<div class="gs-spin-box"><small>Spinning the streets\u2026</small><strong id="gsSpinWord">&nbsp;</strong></div>';
    document.body.appendChild(el);
    var names = type ? [TYPES[type].label] : Object.keys(TYPES).map(function (k) { return TYPES[k].label; }), n = Math.floor(Math.random() * names.length);
    var tick = setInterval(function () { $('#gsSpinWord').textContent = names[n++ % names.length]; }, 110);
    var done = function () { clearInterval(tick); el.remove(); };
    Promise.all([api('/api/random' + (type ? '?type=' + type : '')), new Promise(function (r) { setTimeout(r, reduce ? 150 : 1300); })]).then(function (r) {
      done();
      var h = '#/i/' + r[0].item.id;
      if (location.hash === h) route(); else location.hash = h;
    }).catch(function (e) { done(); toast(e.message); });
  }

  /* ---------- player ---------- */
  function shuffle(a) {
    for (var k = a.length - 1; k > 0; k--) { var j = Math.floor(Math.random() * (k + 1)), t = a[k]; a[k] = a[j]; a[j] = t; }
    return a;
  }
  function play(i, list, opts) {
    radio = !!(opts && opts.radio);
    queue = (list || [i]).filter(isAudio);
    qi = queue.findIndex(function (x) { return x.id === i.id; });
    if (qi < 0) { queue = [i]; qi = 0; }
    loadTrack();
  }
  function loadTrack() {
    var i = queue[qi];
    audio.src = media(i.media_key);
    audio.play().catch(function () { toast('Tap play to start'); });
    send('/api/play/' + i.id, {}).catch(function () {});
    $('#gsPlayer').hidden = false;
    document.body.classList.add('gs-has-player');
    $('#gsTitle').textContent = i.title;
    $('#gsBy').textContent = i.creator || TYPES[i.type].label;
    $('#gsNow').textContent = i.title;
    $('#gsArt').src = i.thumb_key ? media(i.thumb_key) : 'img/icon-192.png';
    if ('mediaSession' in navigator && window.MediaMetadata) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: i.title, artist: i.creator || 'GenStreet', artwork: i.thumb_key ? [{ src: media(i.thumb_key) }] : [] });
      navigator.mediaSession.setActionHandler('nexttrack', next);
      navigator.mediaSession.setActionHandler('previoustrack', prev);
    }
  }
  function next() {
    if (qi < queue.length - 1) { qi++; loadTrack(); }
    else if (radio && queue.length) { queue = shuffle(queue.slice()); qi = 0; loadTrack(); }
  }
  function prev() { if (audio.currentTime > 3 || qi < 1) audio.currentTime = 0; else { qi--; loadTrack(); } }
  /* Phones only allow audio that starts inside a tap. Radio fetches first, so the tap primes the player. */
  function unlock() {
    if (audio.src) return;
    audio.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
    audio.play().catch(function () {});
  }
  function initPlayer() {
    audio = $('#gsAudio');
    $('#gsNext').addEventListener('click', next);
    $('#gsPrev').addEventListener('click', prev);
    $('#gsPlay').addEventListener('click', function () { if (audio.paused) audio.play(); else audio.pause(); });
    audio.addEventListener('play', function () { $('#gsPlay').innerHTML = '<i class="bi bi-pause-fill"></i>'; });
    audio.addEventListener('pause', function () { $('#gsPlay').innerHTML = '<i class="bi bi-play-fill"></i>'; });
    audio.addEventListener('ended', function () { if (queue.length) next(); });
    audio.addEventListener('timeupdate', function () { if (audio.duration) $('#gsSeek').value = audio.currentTime / audio.duration * 1000; });
    $('#gsSeek').addEventListener('input', function (e) { if (audio.duration) audio.currentTime = e.target.value / 1000 * audio.duration; });
    $('#gsVol').addEventListener('input', function (e) { audio.volume = e.target.value; });
  }

  /* ---------- accounts ---------- */
  function setWho() { var ic = $('#accountIcon'); if (ic) ic.className = 'bi ' + (me ? 'bi-person-check-fill' : 'bi-person'); }
  function openModal(html) { $('#authBody').innerHTML = html; $('#authModal').classList.add('visible'); }
  function closeModal() { $('#authModal').classList.remove('visible'); }
  function authForm() {
    return '<h3 class="gs-title" id="authTitle">Sign in</h3><form class="gs-form" id="gsAuth">' +
      '<label>Username<input class="gs-input" name="u" autocomplete="username" required></label>' +
      '<label>Password<input class="gs-input" name="p" type="password" autocomplete="current-password" minlength="8" required></label>' +
      '<div class="gs-actions"><button class="btn btn-success" data-m="login">Sign in</button><button class="btn btn-success" data-m="register">Create account</button></div>' +
      '<p class="gs-error" id="gsAuthMsg"></p></form><p>New accounts can listen and report. An administrator grants publishing access.</p>';
  }
  function accountView() {
    openModal('<h3 class="gs-title" id="authTitle">' + esc(me.username) + '</h3><p>Role: ' + esc(me.role) + '</p><div class="gs-actions">' +
      (STAFF.indexOf(me.role) >= 0 ? '<button class="btn btn-success" data-gs-open="tab9">Publish</button>' : '') +
      '<button class="btn btn-success" data-act="signout">Sign out</button></div>');
  }
  function signOut() {
    send('/api/logout').catch(function () {}).then(function () { me = null; setWho(); closeModal(); if ($('#tab9').classList.contains('active')) admin(); toast('Signed out'); });
  }

  /* ---------- publishing ---------- */
  function admin() {
    var el = $('#gs-admin');
    if (!me) { el.innerHTML = '<div class="gs-about"><h3 class="gs-title">Publish</h3><p>Sign in with a publishing account to add content.</p><button class="btn btn-success" id="gsSignin">Sign in</button></div>'; return; }
    if (STAFF.indexOf(me.role) < 0) { el.innerHTML = '<div class="gs-about"><h3 class="gs-title">Publish</h3><p>Your account can\u2019t publish yet. Ask a GenStreet administrator to upgrade it.</p></div>'; return; }
    var opts = Object.keys(TYPES).map(function (k) { return '<option value="' + k + '">' + TYPES[k].label + '</option>'; }).join('');
    el.innerHTML = '<h3 class="gs-title">Publish</h3><form class="gs-form" id="gsPub">' +
      '<label>Type<select class="gs-input" name="type">' + opts + '</select></label>' +
      '<label>Title<input class="gs-input" name="title" maxlength="120" required></label>' +
      '<label>Creator or artist<input class="gs-input" name="creator" maxlength="80"></label>' +
      '<label>Library<select class="gs-input" name="category"><option value="">Regular</option><option value="sounds">Street Sounds (short clips)</option></select></label>' +
      '<label id="gsBodyL">Chant text<textarea class="gs-input" name="body" rows="3" maxlength="1000"></textarea></label>' +
      '<label>Description<textarea class="gs-input" name="description" rows="3" maxlength="1000"></textarea></label>' +
      '<label id="gsMediaL">Media file (MP3, WAV, AAC, M4A, FLAC, OGG, MP4, WebM; max 50 MB)<input class="gs-input" name="media" type="file" accept="audio/*,video/mp4,video/webm"></label>' +
      '<label>Artwork or thumbnail (JPEG, PNG, WebP)<input class="gs-input" name="thumb" type="file" accept="image/jpeg,image/png,image/webp"></label>' +
      '<label>Tags, separated by commas<input class="gs-input" name="tags" maxlength="200"></label>' +
      '<label>Status<select class="gs-input" name="status"><option value="draft">Save as draft</option><option value="published">Publish</option></select></label>' +
      '<label>Go live at (optional)<input class="gs-input" name="at" type="datetime-local"></label>' +
      '<div class="gs-checks"><label><input type="checkbox" name="downloadable">Allow downloads</label>' +
      (me.role === 'publisher' ? '' : '<label><input type="checkbox" name="featured">Street Certified</label>') + '</div>' +
      '<p>Only upload what you made or have permission to publish, and keep private details about people out of it.</p>' +
      '<button class="btn btn-success">Save</button><p id="gsPubMsg"></p></form>' +
      '<h3 class="gs-title mt-4">Your content</h3><div class="gs-rows" id="gsRows"></div><div id="gsReports"></div>';
    var sel = $('#gsPub [name=type]');
    sel.addEventListener('change', function () { $('#gsBodyL').hidden = sel.value !== 'chant'; });
    $('#gsBodyL').hidden = true;
    rows();
    if (me.role === 'admin' || me.role === 'editor') reports();
    if (window.GS.adminExtra) window.GS.adminExtra($('#gs-admin'));
  }
  function upload(f) {
    if (!f || !f.size) return Promise.resolve('');
    if (f.size > 50 * 1024 * 1024) return Promise.reject(new Error(f.name + ' is over the 50 MB limit.'));
    return api('/api/upload', { method: 'POST', headers: { 'Content-Type': f.type }, body: f }).then(function (d) { return d.key; });
  }
  function publish(form) {
    var f = new FormData(form), msg = $('#gsPubMsg');
    msg.textContent = 'Uploading\u2026';
    return Promise.all([upload(f.get('media')), upload(f.get('thumb'))]).then(function (k) {
      return send('/api/content', {
        type: f.get('type'), title: f.get('title'), creator: f.get('creator'), description: f.get('description'), body: f.get('body'),
        tags: f.get('tags'), category: f.get('category'), media_key: k[0], thumb_key: k[1], status: f.get('status'), downloadable: !!f.get('downloadable'),
        featured: !!f.get('featured'), publish_at: f.get('at') ? Math.floor(new Date(f.get('at')) / 1000) : 0
      });
    }).then(function () { msg.textContent = 'Saved.'; form.reset(); $('#gsBodyL').hidden = true; rows(); loaded = {}; })
      .catch(function (e) { msg.textContent = e.message; });
  }
  function rows() {
    var box = $('#gsRows');
    api('/api/admin/content?limit=48').then(function (d) {
      adminItems = d.items;
      box.innerHTML = adminItems.length ? adminItems.map(function (i) {
        return '<div><span><b>' + esc(i.title) + '</b> <small>' + TYPES[i.type].label + ' \u00b7 ' + i.status + (i.featured ? ' \u00b7 certified' : '') + '</small></span><span>' +
          '<button class="btn btn-success" data-row="pub" data-id="' + i.id + '">' + (i.status === 'published' ? 'Unpublish' : 'Publish') + '</button> ' +
          (me.role === 'publisher' ? '' : '<button class="btn btn-success" data-row="feat" data-id="' + i.id + '">' + (i.featured ? 'Unfeature' : 'Feature') + '</button> ') +
          (i.type === 'chant' && me.role !== 'publisher' && i.status === 'published' ? '<button class="btn btn-success" data-row="phrase" data-id="' + i.id + '">Phrase of the day</button> ' : '') +
          '<button class="btn btn-success" data-row="ren" data-id="' + i.id + '">Rename</button> <button class="btn btn-success" data-row="del" data-id="' + i.id + '">Delete</button></span></div>';
      }).join('') : '<p class="gs-empty">' + EMPTY.voice + ' Publish your first item above.</p>';
    }).catch(function (e) { fail(box, e); });
  }
  function rowAction(a, id) {
    var i = adminItems.filter(function (x) { return x.id === +id; })[0];
    if (!i) return;
    var p;
    if (a === 'phrase') { send('/api/admin/phrase', { id: i.id }).then(function () { toast('Set as today\u2019s street phrase'); loadedPhrase(); }, function (e) { toast(e.message); }); return; }
    if (a === 'del') {
      if (!window.confirm('Delete \u201c' + i.title + '\u201d and its files?')) return;
      p = send('/api/content/' + i.id, {}, 'DELETE');
    } else {
      var c = Object.assign({}, i);
      if (a === 'pub') c.status = i.status === 'published' ? 'draft' : 'published';
      if (a === 'feat') c.featured = i.featured ? 0 : 1;
      if (a === 'ren') { var t = window.prompt('New title', i.title); if (!t) return; c.title = t; }
      p = send('/api/content/' + i.id, c, 'PUT');
    }
    p.then(function () { loaded = {}; rows(); }).catch(function (e) { toast(e.message); });
  }
  function loadedPhrase() { loaded = {}; }
  function reports() {
    api('/api/admin/reports').then(function (d) {
      $('#gsReports').innerHTML = '<h3 class="gs-title mt-4">Reports</h3><div class="gs-rows">' + (d.reports.length ? d.reports.map(function (r) {
        return '<div><span><b>' + esc(r.title) + '</b><br><small>' + esc(r.reason) + '</small></span><a class="btn btn-success" href="#/i/' + r.content_id + '">Open</a></div>';
      }).join('') : '<p class="gs-empty">No reports. The streets are behaving.</p>') + '</div>';
    }).catch(function () {});
  }

  /* ---------- routing and events ---------- */
  function route() {
    var m = location.hash.match(/^#\/i\/(\d+)$/);
    if (m) { showItem(m[1]); return; }
    m = location.hash.match(/^#\/c\/(\d+)$/);
    if (m && window.GS.openCollection) window.GS.openCollection(m[1]);
  }
  function wrapOpenTab() {
    var base = window.openTab;
    window.openTab = function (e, id) { base(e, id); onTab(id); };
  }
  function init() {
    initPlayer();
    wrapOpenTab();
    var T = $('#gsT');
    Object.keys(TYPES).forEach(function (k) { T.insertAdjacentHTML('beforeend', '<option value="' + k + '">' + TYPES[k].label + '</option>'); });

    document.addEventListener('click', function (e) {
      var t = e.target;
      var s = t.closest('[data-gs-surprise]'); if (s) { e.preventDefault(); surprise(s.dataset.gsSurprise); return; }
      var o = t.closest('[data-gs-open]'); if (o) { e.preventDefault(); closeModal(); window.openTab(null, o.dataset.gsOpen); return; }
      if (t.closest('[data-gs-phrase]')) { randomPhrase(); return; }
      var f = t.closest('[data-fresh]');
      if (f) { freshType = f.dataset.fresh; $$('[data-fresh]').forEach(function (c) { c.classList.toggle('on', c === f); }); feed($('#gs-fresh'), { type: freshType }); return; }
      var a = t.closest('#gs-item [data-act]'); if (a) { itemAction(a.dataset.act); return; }
      var r = t.closest('[data-row]'); if (r) { rowAction(r.dataset.row, r.dataset.id); return; }
      if (t.closest('[data-act="signout"]')) { signOut(); return; }
      if (t.closest('#gsSignin') || t.closest('#accountBtn')) { me ? accountView() : openModal(authForm()); return; }
      if (t.closest('[data-close]') || t.classList.contains('pm-overlay')) closeModal();
    });
    document.addEventListener('change', function (e) {
      var s = e.target.closest('[data-gs-sort]'); if (s) loadType(s.dataset.gsSort);
    });
    document.addEventListener('submit', function (e) {
      var id = e.target.id;
      if (id === 'gsPub') { e.preventDefault(); publish(e.target); }
      else if (id === 'gsSearchForm') { e.preventDefault(); search($('#gsQ').value.trim(), $('#gsT').value); }
      else if (id === 'gsAuth') {
        e.preventDefault();
        var f = new FormData(e.target), how = (e.submitter && e.submitter.dataset.m) || 'login';
        send('/api/' + how, { username: f.get('u'), password: f.get('p') }).then(function (d) {
          me = d.user; setWho(); closeModal(); toast('Welcome, ' + me.username); if ($('#tab9').classList.contains('active')) admin();
        }).catch(function (x) { $('#gsAuthMsg').textContent = x.message; });
      }
    });
    var hs = $('#searchInput');
    if (hs) hs.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      window.openTab(null, 'tab8');
      search(hs.value.trim(), '');
    });
    window.addEventListener('hashchange', route);
    api('/api/me').then(function (d) { me = d.user; setWho(); }).catch(function () {});
    if ('serviceWorker' in navigator) window.addEventListener('load', function () { navigator.serviceWorker.register('/js/sw.js').catch(function () {}); });
    setTimeout(function () { if (location.hash.indexOf('#/i/') === 0) route(); else { var a = $('.tab-content.active'); onTab(a ? a.id : 'tab1'); } }, 150);
  }
  window.GS = {
    tabs: {}, api: api, send: send, qs: qs, card: card, grid: grid, feed: feed, play: play, shuffle: shuffle, esc: esc, toast: toast,
    media: media, upload: upload, TYPES: TYPES, EMPTY: EMPTY, fail: fail, copyText: copyText, STAFF: STAFF, isAudio: isAudio,
    unlock: unlock,
    open: function (id) { window.openTab(null, id); },
    setShown: function (l) { shown = l; },
    rows: function () { return rows(); },
    get me() { return me; },
    get adminItems() { return adminItems; }
  };
  document.addEventListener('DOMContentLoaded', init);
})();

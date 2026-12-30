/* =========================================================
   MENUS, SETTINGS, LOBBY AND RESULT SCREENS
   ========================================================= */
'use strict';

const UI = (() => {
  const el = id => document.getElementById(id);
  const screens = [...document.querySelectorAll('.screen')];
  let current = 'loading', returnTo = 'main', resultNote = '', resultTimer = 0, lobby = null, mine = 0;

  function show(id) {
    current = id;
    screens.forEach(s => s.classList.toggle('hidden', s.id !== id));
    if (document.activeElement) document.activeElement.blur();
    // Keyboard users start on the first choice. Not after a flight: a held Space would press it
    const first = ['main', 'mode', 'comp'].includes(id) && document.querySelector(`#${id} .primary, #${id} .tile`);
    if (first) first.focus({ preventScroll: true });
  }

  function playing(on) {
    clearInterval(resultTimer);
    el('hud').classList.toggle('hidden', !on);
    el('menuButton').classList.toggle('hidden', !on);
    el('touch').classList.toggle('hidden', !(on && isTouch));
    el('race').classList.toggle('hidden', !course);
    el('board').classList.toggle('hidden', !course);
    if (on) show(null);
  }

  /* ---------- Settings (remembered in this browser) ---------- */
  const settings = { quality: 0, reflection: true, blur: true, grade: 0, time: 0, assist: true, sound: true };
  try { Object.assign(settings, JSON.parse(localStorage.getItem('valleyJetSettings')) || {}); } catch (e) { /* storage blocked */ }

  function apply() {
    setQuality(settings.quality);
    reflection.enabled = settings.reflection;
    post.blur = settings.blur;
    post.setGrade(settings.grade);
    if (timeIndex !== settings.time) setTimeOfDay(settings.time);
    assist = settings.assist;
    muted = !settings.sound;
  }
  const fields = { sQuality: 'quality', sReflection: 'reflection', sBlur: 'blur', sGrade: 'grade',
    sTime: 'time', sAssist: 'assist', sSound: 'sound' };

  function openSettings() {
    Object.assign(settings, { quality, reflection: reflection.enabled, blur: post.blur, grade: post.grade,
      time: timeIndex, assist, sound: !muted });                // keys may have changed them
    for (const [id, key] of Object.entries(fields)) {
      const f = el(id);
      if (f.type === 'checkbox') f.checked = settings[key]; else f.value = settings[key];
    }
  }
  function changeSetting(e) {
    const f = e.target, key = fields[f.id];
    settings[key] = f.type === 'checkbox' ? f.checked : Number(f.value);
    apply();
    try { localStorage.setItem('valleyJetSettings', JSON.stringify(settings)); } catch (err) { /* storage blocked */ }
  }

  /* ---------- Multiplayer ---------- */
  const playerName = () => {
    const name = el('name').value.trim() || 'PILOT';
    try { localStorage.setItem('valleyJetName', name); } catch (e) { /* storage blocked */ }
    return name;
  };
  let busy = false;
  async function request(msg) {
    if (busy) return;
    busy = true;
    el('mpError').textContent = 'Server se jud rahe hain…';
    try {
      await NET.connect();
      el('mpError').textContent = '';
      if (current === 'mp') { initAudio(); NET.send(msg); } else NET.close();
    } catch (e) {
      el('mpError').textContent = 'Game server nahi mila. Multiplayer ke liye server chalao (npm start). Bots ke saath abhi khel sakte ho.';
    }
    busy = false;
  }

  function drawLobby() {
    const m = lobby, friends = m.type === 'friends', host = m.host === m.you;
    el('lobbyTitle').textContent = friends ? 'Friends Room' : 'Quick Match';
    el('codeBox').classList.toggle('hidden', !friends);
    el('roomCode').textContent = m.code;
    el('seats').replaceChildren(...Array.from({ length: m.max }, (_, i) => {
      const li = document.createElement('li'), p = m.players[i];
      li.textContent = p ? p.name + (p.id === m.you ? ' (aap)' : '') + (friends && p.id === m.host ? ' ★' : '')
        : 'Player ka intezaar…';
      if (!p) li.className = 'empty';
      return li;
    }));
    el('lobbyText').textContent = m.searching
      ? `Players dhoondh rahe hain… ${m.wait} s mein race shuru (khaali seats par bots)`
      : host ? 'Saare dost aa jayein to race shuru karo.' : 'Host ke race shuru karne ka intezaar…';
    el('fillBox').classList.toggle('hidden', !friends || !host || m.searching);
    el('startRace').classList.toggle('hidden', !friends || !host || m.searching);
  }

  NET.on('lobby', m => {
    lobby = m;
    if (current !== 'lobby') show('lobby');
    drawLobby();
    clearInterval(resultTimer);
    if (m.searching) resultTimer = setInterval(() => { if (lobby.wait > 0) { lobby.wait--; drawLobby(); } }, 1000);
  });
  NET.on('start', m => { lobby = null; mine = m.you; startGame('race', m); });
  NET.on('error', m => { el('mpError').textContent = m.msg; show('mp'); });
  NET.on('state', m => {
    const r = rivals.byId(m.id);
    if (!r) return;
    r.down = m.down;
    if (r.buffer.length && m.c <= r.buffer[r.buffer.length - 1].c) return;
    // After a respawn jump straight there instead of sliding back
    const last = r.buffer[r.buffer.length - 1];
    if (last && Math.hypot(m.p[0] - last.p[0], m.p[2] - last.p[2]) > 150) r.buffer.length = 0;
    r.buffer.push(m);
    if (r.buffer.length > 30) r.buffer.shift();
  });
  NET.on('finish', m => { const r = rivals.byId(m.id); if (r) r.finish = m.time; });
  NET.on('left', m => { const r = rivals.byId(m.id); if (r) { r.left = true; r.mesh.visible = false; } });
  NET.on('closed', () => {
    if (lobby) { lobby = null; show('mp'); el('mpError').textContent = 'Server se connection toot gaya.'; }
    else if (state !== 'menu') {
      exitToMenu();
      show('mp');
      el('mpError').textContent = 'Race ke beech server se connection toot gaya.';
    }
  });

  /* ---------- Results ---------- */
  function drawResults() {
    const rows = standings();
    const done = race.total !== null;
    const place = rows.findIndex(r => r.me) + 1;
    const waiting = rows.some(r => r.time === null && !r.left);
    el('resultTitle').textContent = !done ? 'Results' : place === 1 ? '🏆 Aap jeet gaye!' : `🏁 Finish: ${place} number`;
    el('resultText').textContent = resultNote + (waiting ? '\nBaaki pilots abhi ud rahe hain…' : '');
    el('resultTable').replaceChildren(...rows.map((r, i) => {
      const tr = document.createElement('tr');
      if (r.me) tr.className = 'me';
      [r.time === null ? '–' : i + 1, r.name, r.time === null ? (r.left ? 'chhod gaya' : 'udaan mein') : r.time.toFixed(1) + ' s']
        .forEach(text => { tr.insertCell().textContent = text; });
      return tr;
    }));
  }
  function results(note) {
    resultNote = note;
    el('again').textContent = online && NET.open ? 'Naya match' : 'Dobara race';
    el('menuButton').classList.add('hidden');
    el('touch').classList.add('hidden');
    show('results');
    drawResults();
    clearInterval(resultTimer);
    resultTimer = setInterval(drawResults, 500);
  }

  /* ---------- Buttons ---------- */
  const leaveOnline = () => { lobby = null; NET.close(); };
  const actions = {
    free: () => startGame('free'),
    bots: () => startGame('race'),
    quick: () => request({ t: 'quick', name: playerName() }),
    create: () => request({ t: 'create', name: playerName() }),
    join: () => {
      const code = el('code').value.trim().toUpperCase();
      if (code.length !== 5) { el('mpError').textContent = '5 akshar ka room code likho.'; return; }
      request({ t: 'join', code, name: playerName() });
    },
    resume: () => togglePause(),
    restart: () => startGame(mode),
    quit: () => { leaveOnline(); exitToMenu(); show('main'); records(); },
    again: () => {
      if (mine) { mine = 0; leaveOnline(); exitToMenu(); show('mp'); }   // online: back to matchmaking
      else startGame('race');
    },
    back: () => show(returnTo)
  };

  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
    const to = b.dataset.go;
    if (to === 'settings' || to === 'controls') returnTo = current;
    if (to === 'settings') openSettings();
    if (to === 'mp') el('mpError').textContent = '';
    show(to);
  }));
  document.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.act === 'free' || b.dataset.act === 'bots') mine = 0;
    actions[b.dataset.act]();
  }));
  Object.keys(fields).forEach(id => el(id).addEventListener('change', changeSetting));
  el('leave').addEventListener('click', () => { leaveOnline(); clearInterval(resultTimer); show('mp'); });
  el('startRace').addEventListener('click', () => NET.send({ t: 'start', fill: el('fill').checked }));
  el('copy').addEventListener('click', async () => {
    const link = location.protocol.startsWith('http') ? `${location.origin}${location.pathname}?room=${lobby.code}` : lobby.code;
    try { await navigator.clipboard.writeText(link); el('copy').textContent = 'Copy ho gaya ✔'; }
    catch (e) { el('copy').textContent = 'Code haath se bhejo: ' + lobby.code; }
    setTimeout(() => { el('copy').textContent = 'Invite link copy karo'; }, 2500);
  });
  el('menuButton').addEventListener('click', () => togglePause());

  function records() {
    const out = [];
    if (best) out.push(`Best score: ${best}`);
    if (race.bestTime) out.push(`Best race: ${race.bestTime.toFixed(1)} s`);
    el('records').textContent = out.join('   •   ');
  }

  return {
    get current() { return current; },
    playing,
    results,
    pause(on, live) {
      if (!on) { show(null); return; }
      el('pauseTitle').textContent = live ? 'Menu' : 'Pause';
      el('pauseNote').textContent = live ? 'Multiplayer race rukti nahi. Jet ud raha hai!' : '';
      el('pauseRestart').classList.toggle('hidden', live);
      show('pause');
    },
    crash(text) {
      el('crashText').textContent = text;
      el('menuButton').classList.add('hidden');
      el('touch').classList.add('hidden');
      show('crash');
    },
    ready() {
      el('sGrade').replaceChildren(...post.grades().map((n, i) => new Option(n, i)));
      el('sTime').replaceChildren(...TIMES.map((t, i) => new Option(t.name, i)));
      apply();
      try { el('name').value = localStorage.getItem('valleyJetName') || ''; } catch (e) { /* storage blocked */ }
      records();
      // An invite link opens straight on the join screen
      const code = new URLSearchParams(location.search).get('room');
      if (code) { el('code').value = code.slice(0, 5).toUpperCase(); show('mp'); } else show('main');
    }
  };
})();

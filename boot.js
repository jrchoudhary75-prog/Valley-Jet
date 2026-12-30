/* =========================================================
   STARTUP: splash screen, then loading bar while the game
   files load, then the main menu
   ========================================================= */
'use strict';

(() => {
  const FILES = [
    ['https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', '3D engine'],
    ['textures.js', 'PBR textures'],
    ['clouds.js', 'Badal'],
    ['atmosphere.js', 'Aasmaan'],
    ['jet.js', 'Fighter jet'],
    ['models.js', 'Obstacles'],
    ['post.js', 'Visual effects'],
    ['waves.js', 'Nadi ki lehrein'],
    ['particles.js', 'Particles'],
    ['airport.js', 'Airport'],
    ['race.js', 'Pilots'],
    ['reflection.js', 'Reflection'],
    ['net.js', 'Network'],
    ['script.js', 'Ghaati ban rahi hai'],
    ['ui.js', 'Menu']
  ];
  const SPLASH = 2200;                               // ms, a tap or key skips it

  const el = id => document.getElementById(id);
  const show = id => document.querySelectorAll('.screen').forEach(s => s.classList.toggle('hidden', s.id !== id));
  // Let the browser paint the bar before the next (possibly slow) file runs
  const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));

  function load(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error(src));
      document.body.appendChild(s);
    });
  }

  function splash() {
    return new Promise(resolve => {
      const done = () => {
        removeEventListener('keydown', done);
        removeEventListener('pointerdown', done);
        resolve();
      };
      addEventListener('keydown', done);
      addEventListener('pointerdown', done);
      setTimeout(done, SPLASH);
    });
  }

  async function start() {
    await splash();
    show('loading');
    let failed = null;
    window.addEventListener('error', e => { failed = failed || e.message; });
    try {
      for (let i = 0; i < FILES.length; i++) {
        el('loadText').textContent = FILES[i][1] + '…';
        el('loadBar').style.width = Math.round(i / FILES.length * 100) + '%';
        await paint();
        await load(FILES[i][0]);
        if (failed) throw new Error(failed);
      }
    } catch (e) {
      el('loadText').textContent = 'Load nahi ho paaya: ' + e.message + '. Internet check karke dobara try karo.';
      el('loadRetry').classList.remove('hidden');
      return;
    }
    el('loadBar').style.width = '100%';
    el('loadText').textContent = 'Taiyaar!';
    await paint();
    UI.ready();
  }

  el('loadRetry').addEventListener('click', () => location.reload());
  start();
})();

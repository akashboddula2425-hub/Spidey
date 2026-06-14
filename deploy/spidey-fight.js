/* ============================================================
   SPIDEY FIGHT — a retro "Tekken"-style 1-on-1 brawler.
   Spider-Man takes on three villains across three levels:
   SANDMAN, SHOCKY (Electro) and the GREEN GOBLIN.
   Mounted by the dc-runtime with:
   <x-import component-from-global-scope="SpideyFight" from="./spidey-fight.js">

   Controls — click/tap the game first to focus it:
   ← → / A D  move (hold away = block) · ↑ / W jump ·
   J punch · K kick · L web · P pause.   Touch: on-screen pad.
   ============================================================ */
(function () {
  'use strict';

  var VW = 480, VH = 270;
  var GROUND = 234, ARENA_L = 28, ARENA_R = 452;
  var WALK = 80, JUMP_V = 360, GRAV = 1000;
  var PUSH = 13;                 // half pushbox width
  var ROUND_TIME = 60;
  var BEST_KEY = 'spideyFight.best';
  var MUTE_KEY = 'spideySwing.muted';

  // Per-fighter movesets. Each fighter has 3 signature moves the AI loops through:
  // light (quick jab), heavy (big hit), special (projectile).
  // fields: s=startup, a=active, r=recovery (sec), reach, dmg, stun, kb, chip,
  //         h=[topY,botY] hitbox band, proj=projectile, cd=special cooldown, anim, name.
  var CHAR_MOVES = {
    spidey: {
      light: { s: 0.07, a: 0.06, r: 0.13, reach: 30, dmg: 6, stun: 0.22, kb: 70, chip: 1, h: [-44, -26], anim: 'jab', name: 'PUNCH' },
      heavy: { s: 0.13, a: 0.08, r: 0.22, reach: 40, dmg: 11, stun: 0.30, kb: 130, chip: 2, h: [-34, -12], anim: 'kick', name: 'KICK' },
      special: { s: 0.12, a: 0.05, r: 0.26, proj: true, cd: 1.0, anim: 'cast', name: 'WEB' },
    },
    sandman: {
      light: { s: 0.09, a: 0.07, r: 0.16, reach: 32, dmg: 7, stun: 0.22, kb: 80, chip: 1, h: [-44, -24], anim: 'jab', name: 'SAND JAB' },
      heavy: { s: 0.20, a: 0.10, r: 0.26, reach: 38, dmg: 13, stun: 0.34, kb: 150, chip: 2, h: [-52, -2], anim: 'slam', name: 'SAND SLAM' },
      special: { s: 0.16, a: 0.06, r: 0.30, proj: true, cd: 1.7, anim: 'cast', name: 'SAND BLAST' },
    },
    shocky: {
      light: { s: 0.06, a: 0.05, r: 0.12, reach: 30, dmg: 6, stun: 0.20, kb: 70, chip: 1, h: [-44, -26], anim: 'jab', name: 'SHOCK JAB' },
      heavy: { s: 0.12, a: 0.08, r: 0.20, reach: 42, dmg: 11, stun: 0.30, kb: 130, chip: 2, h: [-34, -10], anim: 'kick', name: 'VOLT KICK' },
      special: { s: 0.14, a: 0.05, r: 0.26, proj: true, cd: 1.3, anim: 'cast', name: 'LIGHTNING' },
    },
    goblin: {
      light: { s: 0.07, a: 0.06, r: 0.13, reach: 32, dmg: 7, stun: 0.22, kb: 80, chip: 1, h: [-44, -24], anim: 'jab', name: 'CLAW' },
      heavy: { s: 0.13, a: 0.08, r: 0.22, reach: 42, dmg: 12, stun: 0.32, kb: 140, chip: 2, h: [-34, -10], anim: 'kick', name: 'GOBLIN KICK' },
      special: { s: 0.15, a: 0.05, r: 0.28, proj: true, cd: 1.4, anim: 'cast', name: 'PUMPKIN BOMB' },
    },
  };

  var REDUCED = false, TOUCH = false;
  try {
    REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    TOUCH = window.matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints || 0) > 0 || ('ontouchstart' in window);
  } catch (e) {}

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sign(v) { return v < 0 ? -1 : v > 0 ? 1 : 0; }
  function pad(n, w) { var s = String(Math.max(0, Math.floor(n))); while (s.length < w) s = '0' + s; return s; }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }
  function aabb(ax, ay, aw, ah, bx, by, bw, bh) { return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by; }

  var PAL = {
    spidey: { p: '#e62429', s: '#2e67d1', boot: '#b81d22', acc: '#f2efe9', proj: '#e9e6dd', name: 'SPIDER-MAN' },
    sandman: { p: '#3f7d3a', s: '#c79a5e', boot: '#9c7239', acc: '#caa86b', proj: '#d8b87a', name: 'SANDMAN' },
    shocky: { p: '#2e7d32', s: '#f2d11e', boot: '#d9bf12', acc: '#7fd4ff', proj: '#9fe0ff', name: 'SHOCKY' },
    goblin: { p: '#7a2a8f', s: '#4f9e3f', boot: '#5a1e6b', acc: '#ffd76a', proj: '#ff8c1a', name: 'GREEN GOBLIN' },
  };

  // level order: Sandman -> Shocky -> Goblin (escalating)
  var LEVELS = [
    { char: 'sandman', hp: 95, ai: { aggr: 0.40, block: 0.3, proj: 0.16 }, sky: ['#3a2a16', '#6e4a22'] },
    { char: 'shocky', hp: 105, ai: { aggr: 0.48, block: 0.4, proj: 0.24 }, sky: ['#0b1430', '#1d3a6b'] },
    { char: 'goblin', hp: 115, ai: { aggr: 0.55, block: 0.48, proj: 0.28 }, sky: ['#0a0a18', '#2a1440'] },
  ];

  /* ---------------- chiptune SFX ---------------- */
  function makeAudio() {
    var actx = null, muted = load(MUTE_KEY) === '1';
    function ac() { if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) actx = new AC(); } if (actx && actx.state === 'suspended') actx.resume(); return actx; }
    function tone(type, f0, f1, dur, vol, delay) { var a = ac(); if (!a || muted) return; var t0 = a.currentTime + (delay || 0); var o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); o.connect(g); g.connect(a.destination); o.start(t0); o.stop(t0 + dur + 0.02); }
    function noise(dur, vol, freq) { var a = ac(); if (!a || muted) return; var n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0); for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n); var s = a.createBufferSource(); s.buffer = buf; var fl = a.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = freq || 900; var g = a.createGain(); g.gain.value = vol; s.connect(fl); fl.connect(g); g.connect(a.destination); s.start(); }
    return {
      unlock: ac, isMuted: function () { return muted; }, toggle: function () { muted = !muted; store(MUTE_KEY, muted ? '1' : '0'); return muted; },
      swing: function () { tone('square', 300, 600, 0.05, 0.05); },
      punch: function () { tone('square', 200, 90, 0.07, 0.07); },
      hit: function () { noise(0.12, 0.2, 900); tone('square', 320, 120, 0.1, 0.1); },
      block: function () { noise(0.08, 0.12, 2200); tone('square', 600, 700, 0.04, 0.06); },
      thwip: function () { tone('square', 420, 1700, 0.08, 0.08); },
      ko: function () { noise(0.4, 0.32, 500); tone('sawtooth', 220, 40, 0.5, 0.16); },
      win: function () { var n = [523, 659, 784, 1046]; for (var i = 0; i < n.length; i++) tone('square', n[i], n[i], 0.14, 0.08, i * 0.12); },
      bell: function () { tone('square', 880, 880, 0.08, 0.08); tone('square', 1175, 1175, 0.16, 0.08, 0.1); },
      pauseBlip: function () { tone('square', 440, 220, 0.08, 0.06); },
    };
  }

  /* ---------------- the game ---------------- */
  function createGame(host) {
    var frame = document.createElement('div');
    frame.style.cssText = 'position:relative;width:100%;background:#07070b;overflow:hidden;border-radius:10px;';
    var canvas = document.createElement('canvas'); canvas.width = VW; canvas.height = VH;
    canvas.style.cssText = 'display:block;width:100%;height:auto;image-rendering:pixelated;cursor:pointer;touch-action:none;outline:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;';
    canvas.setAttribute('tabindex', '0');
    canvas.setAttribute('aria-label', 'Spidey Fight — retro fighting game. Click or tap to focus, then arrow keys to move and jump, J punch, K kick, L web. Beat three villains. On touch, use the on-screen buttons.');
    var scan = document.createElement('div'); scan.style.cssText = 'position:absolute;inset:0;pointer-events:none;border-radius:10px;background:repeating-linear-gradient(0deg,rgba(7,7,11,0.22) 0 1px,rgba(7,7,11,0) 1px 3px);box-shadow:inset 0 0 80px rgba(0,0,0,0.55);';
    var btnCss = 'position:absolute;z-index:6;background:rgba(7,7,11,0.65);border:1px solid rgba(242,239,233,0.3);color:#f2efe9;border-radius:6px;font:11px monospace;letter-spacing:1px;padding:6px 9px;cursor:pointer;-webkit-tap-highlight-color:transparent;';
    var muteBtn = document.createElement('button'); muteBtn.type = 'button'; muteBtn.style.cssText = btnCss + 'top:10px;right:10px;';
    var pauseBtn = document.createElement('button'); pauseBtn.type = 'button'; pauseBtn.style.cssText = btnCss + 'top:10px;right:86px;'; pauseBtn.setAttribute('aria-label', 'Pause or resume the game');
    frame.appendChild(canvas); frame.appendChild(scan); frame.appendChild(muteBtn); frame.appendChild(pauseBtn);

    /* ---- input state ---- */
    var input = { left: false, right: false };
    /* ---- touch pad ---- */
    var padBuilt = false;
    function mkBtn(label, css, onDown, onUp, aria) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (aria) b.setAttribute('aria-label', aria);
      b.style.cssText = 'position:absolute;z-index:7;border-radius:50%;display:flex;align-items:center;justify-content:center;' +
        'background:rgba(7,7,11,0.5);border:1.5px solid rgba(242,239,233,0.55);color:#f2efe9;font:18px monospace;cursor:pointer;' +
        'touch-action:none;-webkit-tap-highlight-color:transparent;user-select:none;box-shadow:0 2px 8px rgba(0,0,0,0.5);' + css;
      b.addEventListener('pointerdown', function (e) { e.preventDefault(); ensureFocus(); audio.unlock(); b.style.background = 'rgba(230,36,41,0.6)'; onDown(); });
      b.addEventListener('pointerup', function (e) { if (e) e.preventDefault(); b.style.background = 'rgba(7,7,11,0.5)'; if (onUp) onUp(); });
      b.addEventListener('pointercancel', function () { b.style.background = 'rgba(7,7,11,0.5)'; if (onUp) onUp(); });
      b.addEventListener('pointerleave', function () { b.style.background = 'rgba(7,7,11,0.5)'; if (onUp) onUp(); });
      frame.appendChild(b); return b;
    }
    function buildPad() {
      if (padBuilt) return; padBuilt = true;
      var sz = 'width:46px;height:46px;';
      mkBtn('◀', sz + 'left:8px;bottom:10px;', function () { input.left = true; primaryIfNeeded(); }, function () { input.left = false; }, 'move left');
      mkBtn('▶', sz + 'left:58px;bottom:10px;', function () { input.right = true; primaryIfNeeded(); }, function () { input.right = false; }, 'move right');
      mkBtn('▲', sz + 'left:33px;bottom:62px;', function () { if (phase === 'fight') doAct(player, 'jump'); else primary(); }, null, 'jump');
      mkBtn('👊', sz + 'right:58px;bottom:62px;', function () { if (phase === 'fight') doAct(player, 'punch'); else primary(); }, null, 'punch');
      mkBtn('🦵', sz + 'right:8px;bottom:10px;', function () { if (phase === 'fight') doAct(player, 'kick'); else primary(); }, null, 'kick');
      mkBtn('🕸', sz + 'right:58px;bottom:10px;', function () { if (phase === 'fight') doAct(player, 'web'); else primary(); }, null, 'web');
    }
    if (TOUCH) buildPad();
    frame.addEventListener('touchstart', function () { buildPad(); }, { passive: true });
    host.appendChild(frame);

    var ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false;
    if (document.fonts && document.fonts.load) document.fonts.load('8px "Press Start 2P"').then(function () {}, function () {});

    var audio = makeAudio();
    function syncMuteBtn() { muteBtn.textContent = audio.isMuted() ? 'SFX OFF' : 'SFX ON'; }
    syncMuteBtn(); muteBtn.addEventListener('click', function () { audio.toggle(); syncMuteBtn(); muteBtn.blur(); });

    /* ---- state ---- */
    var phase = 'title';   // title | intro | fight | ko | gameover | victory | paused
    var t = 0, phaseAt = 0, lastTs = 0, acc = 0, raf = 0, visible = true, destroyed = false;
    var level = 0, timer = ROUND_TIME, shake = 0, aiOff = false, hitStop = 0;
    var best = parseInt(load(BEST_KEY) || '0', 10) || 0;
    var player = null, foe = null, projs = [], fx = [], banner = '';
    var rnd = 7;
    function rng() { rnd = (rnd * 1103515245 + 12345) & 0x7fffffff; return rnd / 0x7fffffff; }

    function syncPauseBtn() { pauseBtn.textContent = phase === 'paused' ? '▶' : '❚❚'; }
    syncPauseBtn();
    pauseBtn.addEventListener('click', function () { togglePause(); pauseBtn.blur(); });
    function setPhase(p) { phase = p; phaseAt = t; syncPauseBtn(); }

    function mkFighter(char, isPlayer, x, hp) {
      return {
        char: char, isPlayer: isPlayer, x: x, y: 0, vx: 0, vy: 0, facing: isPlayer ? 1 : -1,
        hp: hp, maxHp: hp, grounded: true, state: 'idle', moveDir: 0,
        atk: null, hitstun: 0, pending: null, spCd: 0, flash: 0, anim: 0,
        ai: { tmr: 0, block: 0, gap: 0, combo: 0 },
      };
    }
    function startLevel(idx) {
      level = idx; var L = LEVELS[idx];
      player = mkFighter('spidey', true, 150, 100);
      foe = mkFighter(L.char, false, 330, L.hp);
      projs = []; fx = []; timer = ROUND_TIME; shake = 0; rnd = 7 + idx * 131;
      banner = 'ROUND ' + (idx + 1);
      setPhase('intro');
      audio.bell();
    }
    function startRun() { input.left = input.right = false; startLevel(0); }

    /* ---- input ---- */
    function ensureFocus() { try { canvas.focus({ preventScroll: true }); } catch (e) {} }
    function togglePause() { if (phase === 'fight') { setPhase('paused'); audio.pauseBlip(); } else if (phase === 'paused') { setPhase('fight'); audio.pauseBlip(); } }
    function primary() {
      audio.unlock();
      if (phase === 'title') { startRun(); }
      else if (phase === 'paused') setPhase('fight');
      else if (phase === 'gameover') { if (t - phaseAt > 0.6) startRun(); }
      else if (phase === 'victory') { if (t - phaseAt > 0.6) setPhase('title'); }
    }
    function primaryIfNeeded() { if (phase !== 'fight' && phase !== 'paused') primary(); }
    function doAct(f, act) {
      if (phase !== 'fight') { primary(); return; }
      if (act === 'punch') act = 'light'; else if (act === 'kick') act = 'heavy'; else if (act === 'web') act = 'special';
      if (f.hitstun <= 0 && f.grounded && !f.atk) f.pending = act;
    }

    function hasFocus() { return document.activeElement === canvas; }
    function onKeyDown(e) {
      if (!visible || !hasFocus()) return;
      var c = e.code, h = true;
      if (c === 'KeyP' || c === 'Escape') { if (phase === 'fight' || phase === 'paused') { e.preventDefault(); togglePause(); } return; }
      if (c === 'ArrowLeft' || c === 'KeyA') input.left = true;
      else if (c === 'ArrowRight' || c === 'KeyD') input.right = true;
      else if (c === 'ArrowUp' || c === 'KeyW' || c === 'Space') { if (!e.repeat) { if (phase === 'fight') doAct(player, 'jump'); else primary(); } }
      else if (c === 'KeyJ') { if (!e.repeat) doAct(player, 'punch'); }
      else if (c === 'KeyK') { if (!e.repeat) doAct(player, 'kick'); }
      else if (c === 'KeyL') { if (!e.repeat) doAct(player, 'web'); }
      else if (c === 'Enter') { if (!e.repeat) primary(); }
      else h = false;
      if (h) e.preventDefault();
    }
    function onKeyUp(e) { var c = e.code; if (c === 'ArrowLeft' || c === 'KeyA') input.left = false; else if (c === 'ArrowRight' || c === 'KeyD') input.right = false; }
    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);

    function onPointerDown(e) { e.preventDefault(); ensureFocus(); audio.unlock(); if (phase !== 'fight') primary(); }
    canvas.addEventListener('pointerdown', onPointerDown);

    var io = null;
    if (typeof IntersectionObserver === 'function') { io = new IntersectionObserver(function (es) { for (var i = 0; i < es.length; i++) visible = es[i].isIntersecting; }, { threshold: 0.15 }); io.observe(canvas); }

    /* ---- combat ---- */
    function startAttack(f, slot) {
      var set = CHAR_MOVES[f.char] || CHAR_MOVES.spidey; var m = set[slot]; if (!m) return;
      if (m.proj) { if (f.spCd > 0) return; f.spCd = m.cd; }
      f.atk = { slot: slot, move: m, ph: 's', tmr: m.s, hit: false }; f.state = 'attack';
      if (slot !== 'light') pop(f.x, GROUND - f.y - 58, m.name, f.isPlayer ? '#7fd4ff' : '#ffd76a');
      if (m.proj) audio.thwip(); else audio.punch();
    }
    function spawnProj(f) {
      var pal = PAL[f.char];
      projs.push({ x: f.x + f.facing * 18, y: GROUND - 30, vx: f.facing * 230, dir: f.facing, owner: f, char: f.char, col: pal.proj, dmg: 9, life: 2.4 });
    }
    function hurtRect(f) { return { x: f.x - 11, y: GROUND - f.y - 50, w: 22, h: 50 }; }
    function isBlocking(f) { return f.grounded && f.hitstun <= 0 && !f.atk && f.moveDir === -f.facing; }
    function applyHit(att, def, dmg, stun, kb, chip) {
      if (isBlocking(def)) { def.hp -= chip; def.vx += att.facing * 40; def.flash = 0.08; audio.block(); pop(def.x, GROUND - def.y - 40, 'BLOCK', '#7fd4ff'); }
      else {
        def.hp -= dmg; def.hitstun = stun; def.atk = null; def.state = 'hit'; def.vx += att.facing * kb; def.flash = 0.12;
        audio.hit(); if (def.isPlayer) vibrate(25);
        if (!REDUCED) { shake = Math.max(shake, 0.5); hitStop = 0.05; }
        burst(def.x, GROUND - def.y - 36, dmg > 8 ? '#ffd76a' : '#e62429', 7);
      }
      if (def.hp <= 0) { def.hp = 0; koDef = def; }
    }
    var koDef = null;
    function pop(x, y, s, col) { fx.push({ kind: 'pop', x: x, y: y, s: s, col: col || '#ffd76a', life: 0.8 }); }
    function burst(x, y, col, n) { if (REDUCED) return; for (var i = 0; i < n; i++) { var a = i / n * 6.283; fx.push({ kind: 'p', x: x, y: y, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90 - 30, col: col, life: 0.45 }); } }

    function updateFighter(f, opp, dt) {
      f.anim += dt; if (f.flash > 0) f.flash -= dt; if (f.spCd > 0) f.spCd -= dt;
      if (f.state === 'ko') { // fall
        if (!f.grounded) { f.vy -= GRAV * dt; f.y += f.vy * dt; if (f.y <= 0) { f.y = 0; f.grounded = true; } }
        f.x += f.vx * dt; f.vx *= 0.85; f.x = clamp(f.x, ARENA_L, ARENA_R); return;
      }
      // face opponent when actionable & grounded
      if (f.grounded && !f.atk && f.hitstun <= 0) f.facing = opp.x >= f.x ? 1 : -1;
      // hitstun
      if (f.hitstun > 0) { f.hitstun -= dt; f.x += f.vx * dt; f.vx *= 0.8; f.y += f.vy * dt; if (!f.grounded) { f.vy -= GRAV * dt; if (f.y <= 0) { f.y = 0; f.grounded = true; f.vy = 0; } } f.x = clamp(f.x, ARENA_L, ARENA_R); if (f.hitstun <= 0) f.state = 'idle'; return; }
      // resolve pending action
      if (f.pending && f.grounded && !f.atk) {
        var act = f.pending; f.pending = null;
        if (act === 'jump') { f.vy = JUMP_V; f.grounded = false; f.state = 'jump'; }
        else if (act === 'light' || act === 'heavy' || act === 'special') startAttack(f, act);
      }
      // attack progression
      if (f.atk) {
        var m = f.atk.move; f.atk.tmr -= dt;
        if (f.atk.ph === 's' && f.atk.tmr <= 0) {
          f.atk.ph = 'a'; f.atk.tmr = m.a;
          if (m.proj) spawnProj(f);
        } else if (f.atk.ph === 'a' && f.atk.tmr <= 0) { f.atk.ph = 'r'; f.atk.tmr = m.r; }
        else if (f.atk.ph === 'r' && f.atk.tmr <= 0) { f.atk = null; f.state = 'idle'; }
        // active hit check (melee)
        if (f.atk && f.atk.ph === 'a' && !f.atk.hit && m.reach) {
          var hb = { x: f.facing > 0 ? f.x + 8 : f.x - 8 - m.reach, y: GROUND - f.y + m.h[0], w: m.reach, h: m.h[1] - m.h[0] };
          var hr = hurtRect(opp);
          if (aabb(hb.x, hb.y, hb.w, hb.h, hr.x, hr.y, hr.w, hr.h)) { f.atk.hit = true; applyHit(f, opp, m.dmg, m.stun, m.kb, m.chip); }
        }
        // no movement during grounded attack
      } else {
        // movement
        var dir = f.moveDir;
        f.vx = dir * WALK;
        if (dir !== 0) f.state = (dir === -f.facing) ? 'block' : 'walk'; else if (f.grounded) f.state = 'idle';
      }
      // gravity / vertical
      if (!f.grounded) { f.vy -= GRAV * dt; f.y += f.vy * dt; if (f.y <= 0) { f.y = 0; f.grounded = true; f.vy = 0; if (!f.atk) f.state = 'idle'; } if (f.state === 'jump' && f.atk) {} }
      // horizontal
      f.x += f.vx * dt; f.x = clamp(f.x, ARENA_L, ARENA_R);
    }

    function separate() {
      var d = foe.x - player.x; var min = PUSH * 2;
      if (Math.abs(d) < min) { var push = (min - Math.abs(d)) / 2; var s = sign(d) || 1; player.x -= s * push; foe.x += s * push; player.x = clamp(player.x, ARENA_L, ARENA_R); foe.x = clamp(foe.x, ARENA_L, ARENA_R); }
    }

    /* ---- AI: villains constantly pressure, looping their 3 signature moves ---- */
    var COMBO = ['light', 'heavy', 'light', 'special', 'heavy', 'special'];
    function updateAI(f, opp, dt) {
      if (aiOff) { f.moveDir = 0; return; }
      var cfg = LEVELS[level].ai, a = f.ai;
      if (a.block > 0) a.block -= dt;
      if (a.gap > 0) a.gap -= dt;
      var dist = Math.abs(opp.x - f.x), toward = sign(opp.x - f.x);
      // reactive block when the player is swinging at us up close
      if (opp.atk && opp.atk.ph !== 'r' && dist < 64 && a.block <= 0 && rng() < cfg.block * dt * 16) a.block = 0.26 + rng() * 0.2;
      if (a.block > 0 && f.grounded && !f.atk && f.hitstun <= 0) { f.moveDir = -f.facing; return; }
      // busy attacking / recovering / airborne -> hold still
      if (f.atk || f.hitstun > 0 || !f.grounded) { f.moveDir = 0; return; }
      // short breather between moves (keeps it readable, not button-mashy)
      if (a.gap > 0) { f.moveDir = dist > 52 ? toward : 0; return; }
      // ---- decide the next action ----
      if (dist > 60) {
        // close the gap; occasionally fire a special from range
        if (f.spCd <= 0 && rng() < cfg.proj) { f.pending = 'special'; f.moveDir = 0; a.gap = 0.45 + rng() * 0.3; }
        else { f.moveDir = toward; a.gap = 0.05; }
      } else {
        // in range: sometimes space out (hands the player a turn), else loop a signature move
        if (rng() > cfg.aggr + 0.34) { f.moveDir = dist < 38 ? -toward : 0; a.gap = 0.32 + rng() * 0.4; return; }
        var pick;
        if (f.spCd <= 0 && rng() < cfg.proj * 0.7) pick = 'special';
        else { pick = COMBO[a.combo % COMBO.length]; if (pick === 'special' && f.spCd > 0) pick = 'light'; a.combo++; }
        f.pending = pick; f.moveDir = 0;
        // a real breather between moves -> counter windows for the player
        a.gap = 0.5 - cfg.aggr * 0.12 + rng() * 0.4;
      }
    }

    function updateProjs(dt) {
      for (var i = projs.length - 1; i >= 0; i--) {
        var p = projs[i]; p.x += p.vx * dt; p.life -= dt;
        var target = p.owner === player ? foe : player;
        if (p.life <= 0 || p.x < ARENA_L - 20 || p.x > ARENA_R + 20) { projs.splice(i, 1); continue; }
        var hr = hurtRect(target);
        if (aabb(p.x - 6, p.y - 6, 12, 12, hr.x, hr.y, hr.w, hr.h)) {
          applyHit({ facing: p.dir }, target, p.dmg, 0.26, 80, 2); burst(p.x, p.y, p.col, 6); projs.splice(i, 1);
        }
      }
    }

    /* ---- round flow ---- */
    function tickFight(dt) {
      if (hitStop > 0) { hitStop -= dt; return; }
      // player intent from input
      player.moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      updateAI(foe, player, dt);
      koDef = null;
      updateFighter(player, foe, dt);
      updateFighter(foe, player, dt);
      separate();
      updateProjs(dt);
      // fx
      for (var i = fx.length - 1; i >= 0; i--) { var e = fx[i]; e.life -= dt; if (e.life <= 0) { fx.splice(i, 1); continue; } if (e.kind === 'p') { e.vy += 300 * dt; e.x += e.vx * dt; e.y += e.vy * dt; } else e.y -= 12 * dt; }
      shake = Math.max(0, shake - dt * 2.4);
      timer -= dt;
      // KO?
      if (koDef) { onKO(koDef); return; }
      if (timer <= 0) { timer = 0; onKO(player.hp <= foe.hp ? player : foe); }
    }
    function onKO(loser) {
      var winner = loser === player ? foe : player;
      loser.state = 'ko'; loser.vy = 200; loser.grounded = false; loser.vx = winner.facing * 60; loser.atk = null; loser.hitstun = 0;
      winner.state = 'win'; winner.atk = null;
      audio.ko(); if (!REDUCED) shake = 0.8;
      banner = loser === foe ? 'K.O.!' : 'YOU LOSE';
      setPhase('ko');
    }

    function update(dt) {
      if (phase === 'intro') { player && updateIdleBob(dt); if (t - phaseAt > 1.6) { setPhase('fight'); banner = 'FIGHT!'; audio.bell(); } }
      else if (phase === 'fight') { tickFight(dt); }
      else if (phase === 'ko') {
        // let bodies settle
        updateFighter(player, foe, dt); updateFighter(foe, player, dt);
        for (var i = fx.length - 1; i >= 0; i--) { var e = fx[i]; e.life -= dt; if (e.life <= 0) fx.splice(i, 1); else if (e.kind === 'p') { e.vy += 300 * dt; e.x += e.vx * dt; e.y += e.vy * dt; } }
        shake = Math.max(0, shake - dt * 2.4);
        if (t - phaseAt > 2.3) {
          if (foe.hp <= 0 || (timer <= 0 && foe.hp < player.hp)) {
            // player won this level
            if (level + 1 > best) { best = level + 1; store(BEST_KEY, String(best)); }
            if (level + 1 < LEVELS.length) startLevel(level + 1);
            else { setPhase('victory'); banner = 'CITY SAVED!'; audio.win(); }
          } else { setPhase('gameover'); banner = 'DEFEATED'; }
        }
      }
    }
    function updateIdleBob(dt) { player.anim += dt; foe.anim += dt; }

    /* ---- rendering ---- */
    function text(c, s, x, y, size, color, align) { c.font = size + 'px "Press Start 2P", monospace'; c.textAlign = align || 'left'; c.textBaseline = 'top'; var o = Math.max(1, Math.round(size / 8)); c.fillStyle = 'rgba(7,7,11,0.9)'; c.fillText(s, x + o, y + o); c.fillStyle = color; c.fillText(s, x, y); }
    function blink(p, d) { return (t % p) < p * d; }

    function drawStage(c) {
      var L = LEVELS[level] || LEVELS[0];
      var g = c.createLinearGradient(0, 0, 0, GROUND); g.addColorStop(0, L.sky[0]); g.addColorStop(1, L.sky[1]); c.fillStyle = g; c.fillRect(0, 0, VW, VH);
      // skyline silhouette
      c.fillStyle = 'rgba(7,7,11,0.5)'; for (var i = 0; i < 16; i++) { var h = 24 + ((i * 53) % 60); c.fillRect(i * 30 - 6, GROUND - h, 26, h); }
      // theme accents
      if (foe && foe.char === 'shocky') { c.strokeStyle = 'rgba(127,212,255,0.25)'; c.lineWidth = 1; for (var k = 0; k < 4; k++) { var bx = 60 + k * 110 + Math.sin(t * 9 + k) * 6; c.beginPath(); c.moveTo(bx, 20); var yy = 20; for (var s2 = 0; s2 < 5; s2++) { yy += 14; c.lineTo(bx + (Math.sin(t * 13 + s2 + k) * 8), yy); } c.stroke(); } }
      if (foe && foe.char === 'goblin') { c.fillStyle = 'rgba(255,140,26,0.18)'; c.beginPath(); c.arc(VW - 60, 44, 16, 0, 6.283); c.fill(); }
      // floor
      c.fillStyle = '#15121c'; c.fillRect(0, GROUND, VW, VH - GROUND);
      c.fillStyle = '#241d30'; c.fillRect(0, GROUND, VW, 3);
      c.strokeStyle = 'rgba(242,239,233,0.06)'; for (var x = 0; x < VW; x += 24) { c.beginPath(); c.moveTo(x, GROUND + 4); c.lineTo(x + 10, VH); c.stroke(); }
    }

    function limb(c, ax, ay, bx, by, cx, cy, c1, c2, w) { c.lineCap = 'round'; c.lineWidth = w; c.strokeStyle = c1; c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke(); c.strokeStyle = c2; c.beginPath(); c.moveTo(bx, by); c.lineTo(cx, cy); c.stroke(); }

    function drawFighter(c, f) {
      var pal = PAL[f.char]; var x = Math.round(f.x), feet = GROUND - f.y; var fc = f.facing;
      c.save(); c.translate(x, feet); c.scale(fc, 1);
      var bob = Math.sin(f.anim * 6) * 1.2;
      var atk = f.atk, ph = atk ? atk.ph : null, ext = (atk && ph === 'a') ? 1 : (atk && ph !== 's' ? 0.5 : 0);
      var anim = atk ? atk.move.anim : null;
      var crouch = (f.state === 'block') ? 3 : 0;
      var lean = (f.state === 'hit') ? -4 : (f.state === 'walk' ? 1 : 0);
      // shadow
      c.fillStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.ellipse(0, 1, 14, 4, 0, 0, 6.283); c.fill();
      if (f.state === 'ko') { c.rotate(-1.4); c.translate(-14, -8); }
      var hipY = -22 + crouch, headY = -46 + crouch + bob * 0.5;
      // legs
      if (f.state === 'jump') { limb(c, -3, hipY, -5, hipY + 9, -3, hipY + 14, pal.s, pal.boot, 4); limb(c, 3, hipY, 6, hipY + 8, 9, hipY + 11, pal.s, pal.boot, 4); }
      else if (f.state === 'attack' && anim === 'kick' && ext > 0.5) { limb(c, -2, hipY, -3, hipY + 11, -2, hipY + 22, pal.s, pal.boot, 4.5); limb(c, 2, hipY, 14 * ext, hipY - 2, 24 * ext, hipY - 4, pal.s, pal.boot, 4.5); }
      else { var st = Math.sin(f.anim * 6) * (f.state === 'walk' ? 5 : 1.5); limb(c, -2, hipY, -5 - st * 0.3, hipY + 11, -7 - st, hipY + 22, pal.s, pal.boot, 4.5); limb(c, 3, hipY, 6 + st * 0.3, hipY + 11, 8 + st, hipY + 22, pal.s, pal.boot, 4.5); }
      // torso
      c.fillStyle = pal.p; c.fillRect(-7 + lean * 0.3, headY + 10, 14, hipY - (headY + 10) + 2);
      if (f.char === 'spidey') { c.fillStyle = pal.s; c.fillRect(-7, hipY - 6, 14, 6); }
      // back arm
      if (f.state === 'block') { limb(c, 4, headY + 12, 7, headY + 16, 6, headY + 8, pal.p, pal.p, 3.4); }
      else { limb(c, -5, headY + 13, -8, headY + 20, -9, headY + 26, pal.p, pal.p, 3.4); }
      // front arm — distinct pose per move
      if (f.state === 'attack' && anim === 'jab') { var e = 8 + 18 * ext; limb(c, 5, headY + 13, e * 0.6, headY + 11, e, headY + 10, pal.p, pal.acc, 3.6); }
      else if (f.state === 'attack' && anim === 'slam') { var fy = headY - 10 + ext * 28; limb(c, 4, headY + 11, 9, headY + 2 + ext * 8, 13, fy, pal.p, pal.p, 4.2); c.fillStyle = pal.boot; c.beginPath(); c.arc(13, fy, 7, 0, 6.283); c.fill(); }
      else if (f.state === 'attack' && anim === 'cast') { limb(c, 5, headY + 13, 14, headY + 9, 21, headY + 6, pal.p, pal.acc, 3.6); if (ext > 0.4) { c.fillStyle = pal.proj; c.globalAlpha = 0.8; c.beginPath(); c.arc(22, headY + 6, 3.5, 0, 6.283); c.fill(); c.globalAlpha = 1; } }
      else if (f.state === 'block') { limb(c, 3, headY + 11, 8, headY + 8, 7, headY + 2, pal.p, pal.acc, 3.6); }
      else { var sw = Math.sin(f.anim * 6 + 3) * (f.state === 'walk' ? 5 : 1.5); limb(c, 5, headY + 13, 7, headY + 20 - sw * 0.2, 8 + sw, headY + 26, pal.p, pal.p, 3.4); }
      // head
      drawHead(c, f, 0, headY, pal);
      c.restore();
      // flash overlay
      if (f.flash > 0) { c.save(); c.globalAlpha = clamp(f.flash * 5, 0, 0.7); c.fillStyle = '#fff'; c.fillRect(x - 14, GROUND - f.y - 52, 28, 54); c.restore(); }
    }
    function drawHead(c, f, hx, hy, pal) {
      if (f.char === 'spidey') { c.fillStyle = pal.p; c.fillRect(hx - 5, hy, 10, 10); c.fillStyle = pal.acc; c.fillRect(hx + 1, hy + 3, 4, 3); c.fillStyle = 'rgba(7,7,11,0.4)'; c.fillRect(hx, hy + 1, 1, 8); c.fillRect(hx - 4, hy + 5, 9, 1); }
      else if (f.char === 'sandman') { c.fillStyle = pal.acc; c.fillRect(hx - 5, hy, 10, 10); c.fillStyle = '#6b4f2a'; c.fillRect(hx - 5, hy, 10, 3); c.fillStyle = '#1a120a'; c.fillRect(hx + 1, hy + 4, 2, 2); }
      else if (f.char === 'shocky') { c.fillStyle = pal.s; c.beginPath(); c.moveTo(hx - 6, hy + 11); c.lineTo(hx, hy - 4); c.lineTo(hx + 6, hy + 11); c.closePath(); c.fill(); c.fillStyle = pal.p; c.fillRect(hx - 4, hy + 3, 8, 7); c.fillStyle = pal.acc; c.fillRect(hx + 1, hy + 5, 3, 2); if (f.atk && f.atk.move.anim === 'cast') { c.strokeStyle = pal.acc; c.lineWidth = 1; for (var i = 0; i < 3; i++) { c.beginPath(); c.moveTo(hx, hy + 2); c.lineTo(hx + (i - 1) * 6, hy - 6 - i); c.stroke(); } } }
      else if (f.char === 'goblin') { c.fillStyle = pal.s; c.fillRect(hx - 5, hy + 1, 10, 9); c.fillStyle = pal.s; c.beginPath(); c.moveTo(hx - 5, hy + 2); c.lineTo(hx - 10, hy - 3); c.lineTo(hx - 4, hy + 1); c.fill(); c.beginPath(); c.moveTo(hx + 5, hy + 2); c.lineTo(hx + 10, hy - 3); c.lineTo(hx + 4, hy + 1); c.fill(); c.fillStyle = pal.p; c.fillRect(hx - 5, hy - 3, 10, 4); c.fillStyle = pal.acc; c.fillRect(hx + 1, hy + 4, 3, 2); }
    }

    function drawProjs(c) {
      for (var i = 0; i < projs.length; i++) {
        var p = projs[i], x = Math.round(p.x), y = Math.round(p.y);
        if (p.char === 'spidey') { c.strokeStyle = p.col; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 5, 0, 6.283); c.moveTo(x - 5, y); c.lineTo(x + 5, y); c.moveTo(x, y - 5); c.lineTo(x, y + 5); c.stroke(); }
        else if (p.char === 'shocky') { c.strokeStyle = p.col; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 7, y); c.lineTo(x - 2, y - 5); c.lineTo(x + 2, y + 4); c.lineTo(x + 7, y - 2); c.stroke(); }
        else if (p.char === 'goblin') { c.fillStyle = p.col; c.beginPath(); c.arc(x, y, 6, 0, 6.283); c.fill(); c.fillStyle = '#1a120a'; c.fillRect(x - 2, y - 1, 1, 2); c.fillRect(x + 1, y - 1, 1, 2); }
        else { c.fillStyle = p.col; c.beginPath(); c.arc(x, y, 6, 0, 6.283); c.fill(); }
      }
    }
    function drawFx(c) { for (var i = 0; i < fx.length; i++) { var e = fx[i]; if (e.kind === 'p') { c.globalAlpha = clamp(e.life * 2.2, 0, 1); c.fillStyle = e.col; c.fillRect(Math.round(e.x), Math.round(e.y), 2, 2); } else { c.globalAlpha = clamp(e.life * 1.4, 0, 1); text(c, e.s, Math.round(e.x), Math.round(e.y), 8, e.col, 'center'); } } c.globalAlpha = 1; }

    function drawBar(c, x, y, w, f, flip) {
      c.fillStyle = '#07070b'; c.fillRect(x - 1, y - 1, w + 2, 11);
      c.fillStyle = '#3a1216'; c.fillRect(x, y, w, 9);
      var frac = clamp(f.hp / f.maxHp, 0, 1), bw = Math.round(w * frac);
      var col = frac > 0.5 ? '#3fcf4a' : frac > 0.22 ? '#ffd11e' : '#e62429';
      c.fillStyle = col; if (flip) c.fillRect(x + w - bw, y, bw, 9); else c.fillRect(x, y, bw, 9);
      c.strokeStyle = 'rgba(242,239,233,0.4)'; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, w, 9);
    }
    function drawHUD(c) {
      drawBar(c, 14, 16, 190, player, false); drawBar(c, VW - 14 - 190, 16, 190, foe, true);
      text(c, 'SPIDER-MAN', 14, 28, 8, '#f2efe9');
      text(c, PAL[foe.char].name, VW - 14, 28, 8, '#f2efe9', 'right');
      // timer
      c.fillStyle = '#07070b'; c.fillRect(VW / 2 - 18, 12, 36, 18); c.strokeStyle = 'rgba(242,239,233,0.4)'; c.strokeRect(VW / 2 - 18.5, 11.5, 37, 19);
      text(c, pad(Math.ceil(timer), 2), VW / 2, 16, 8, timer < 11 ? '#e62429' : '#f2efe9', 'center');
      text(c, 'LV ' + (level + 1) + '/3', VW / 2, 34, 8, '#ffd76a', 'center');
    }

    function drawTitle(c) {
      c.fillStyle = 'rgba(7,7,11,0.5)'; c.fillRect(0, 0, VW, VH);
      text(c, '* VERSUS *', VW / 2, 34, 8, '#ffd76a', 'center');
      c.font = '22px "Press Start 2P", monospace'; c.textAlign = 'center'; c.textBaseline = 'top';
      c.fillStyle = '#2e67d1'; c.fillText('SPIDEY', VW / 2 + 3, 53); c.fillStyle = '#e62429'; c.fillText('SPIDEY', VW / 2, 50);
      c.fillStyle = '#8f1116'; c.fillText('FIGHT', VW / 2 + 3, 82); c.fillStyle = '#f2efe9'; c.fillText('FIGHT', VW / 2, 79);
      text(c, 'BEAT 3 VILLAINS: SANDMAN · SHOCKY · GOBLIN', VW / 2, 118, 8, '#ffd76a', 'center');
      if (TOUCH) { text(c, 'PAD MOVES · 👊 KICK 🦵 WEB 🕸', VW / 2, 140, 8, '#f2efe9', 'center'); text(c, 'HOLD AWAY TO BLOCK', VW / 2, 154, 8, '#f2efe9', 'center'); }
      else { text(c, '← → MOVE (HOLD AWAY=BLOCK) · ↑ JUMP', VW / 2, 140, 8, '#f2efe9', 'center'); text(c, 'J PUNCH · K KICK · L WEB · P PAUSE', VW / 2, 154, 8, '#f2efe9', 'center'); }
      if (best > 0) text(c, 'BEST: ' + (best >= 3 ? 'CITY SAVED' : 'REACHED LV ' + best), VW / 2, 176, 8, '#f2efe9', 'center');
      if (blink(1.2, 0.65)) text(c, TOUCH ? 'TAP TO START' : 'PRESS SPACE TO START', VW / 2, 200, 8, '#f2efe9', 'center');
    }
    function drawCenterBanner(c, s, col, y) { c.font = '20px "Press Start 2P", monospace'; c.textAlign = 'center'; c.textBaseline = 'top'; c.fillStyle = 'rgba(7,7,11,0.85)'; c.fillText(s, VW / 2 + 2, (y || 110) + 2); c.fillStyle = col; c.fillText(s, VW / 2, y || 110); }

    function render() {
      var c = ctx, sx = 0, sy = 0;
      if (shake > 0) { sx = Math.round((Math.random() * 2 - 1) * shake * 4); sy = Math.round((Math.random() * 2 - 1) * shake * 4); }
      c.save(); c.translate(sx, sy);
      drawStage(c);
      if (player && foe) {
        // draw back-most first by x for slight overlap order
        var order = player.x <= foe.x ? [player, foe] : [foe, player];
        drawProjs(c);
        drawFighter(c, order[0]); drawFighter(c, order[1]);
        drawFx(c);
        if (phase !== 'title') drawHUD(c);
      }
      if (phase === 'intro') { drawCenterBanner(c, banner, '#ffd76a', 96); text(c, 'SPIDER-MAN  VS  ' + PAL[foe.char].name, VW / 2, 132, 8, '#f2efe9', 'center'); }
      if (phase === 'fight' && t - phaseAt < 1.1) drawCenterBanner(c, 'FIGHT!', '#e62429', 96);
      if (phase === 'ko') drawCenterBanner(c, banner, banner === 'K.O.!' ? '#ffd76a' : '#e62429', 96);
      if (phase === 'paused') { c.fillStyle = 'rgba(7,7,11,0.55)'; c.fillRect(0, 0, VW, VH); drawCenterBanner(c, 'PAUSED', '#f2efe9', 104); if (blink(1.2, 0.6)) text(c, TOUCH ? 'TAP TO RESUME' : 'PRESS P TO RESUME', VW / 2, 140, 8, '#ffd76a', 'center'); }
      if (phase === 'gameover') { c.fillStyle = 'rgba(7,7,11,0.78)'; c.fillRect(0, 0, VW, VH); drawCenterBanner(c, 'DEFEATED', '#e62429', 92); text(c, 'REACHED LEVEL ' + (level + 1) + ' / 3', VW / 2, 124, 8, '#f2efe9', 'center'); if (t - phaseAt > 0.6 && blink(1.2, 0.65)) text(c, 'TAP TO TRY AGAIN', VW / 2, 150, 8, '#f2efe9', 'center'); }
      if (phase === 'victory') { c.fillStyle = 'rgba(7,7,11,0.8)'; c.fillRect(0, 0, VW, VH); if (!REDUCED && Math.random() < 0.16) burst(40 + Math.random() * 400, 40 + Math.random() * 120, Math.random() < 0.5 ? '#ffd76a' : '#e62429', 6); drawCenterBanner(c, 'CITY SAVED!', '#ffd76a', 84); text(c, 'ALL 3 VILLAINS DEFEATED', VW / 2, 118, 8, '#f2efe9', 'center'); if (t - phaseAt > 0.6 && blink(1.2, 0.65)) text(c, 'TAP FOR TITLE', VW / 2, 146, 8, '#f2efe9', 'center'); }
      if (phase === 'title') drawTitle(c);
      c.restore();
    }

    /* ---- loop ---- */
    function frameTick(ts) {
      if (destroyed) return; raf = requestAnimationFrame(frameTick);
      if (phase === 'fight' && (document.hidden || !visible)) setPhase('paused');
      if (!visible || document.hidden) { lastTs = ts; return; }
      var dt = Math.min(0.05, (ts - lastTs) / 1000 || 0); lastTs = ts; t += dt; acc += dt;
      var step = 1 / 120; while (acc >= step) { update(step); acc -= step; }
      render();
    }

    setPhase('title');
    // build a static title scene
    player = mkFighter('spidey', true, 150, 100); foe = mkFighter('goblin', false, 330, 120);
    raf = requestAnimationFrame(frameTick);

    var api = {
      destroy: function () { destroyed = true; cancelAnimationFrame(raf); canvas.removeEventListener('pointerdown', onPointerDown); window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); if (io) io.disconnect(); if (frame.parentNode) frame.parentNode.removeChild(frame); },
      // debug / testing
      start: function () { startRun(); },
      step: function (frames, dt) { dt = dt || 1 / 60; for (var i = 0; i < frames; i++) { t += dt; acc += dt; var s = 1 / 120; while (acc >= s) { update(s); acc -= s; } } return api.getState(); },
      setMove: function (d) { input.left = d < 0; input.right = d > 0; },
      act: function (a) { doAct(player, a); },
      setAI: function (off) { aiOff = !!off; },
      place: function (px, fx2) { if (player) player.x = px; if (foe && fx2 != null) foe.x = fx2; },
      setFoeHP: function (h) { if (foe) foe.hp = h; },
      setPlayerHP: function (h) { if (player) player.hp = h; },
      gotoLevel: function (n) { startLevel(clamp(n, 0, LEVELS.length - 1)); },
      renderNow: function () { render(); return true; },
      getState: function () {
        return {
          phase: phase, level: level + 1, timer: Math.round(timer * 10) / 10, best: best,
          player: player ? { hp: Math.round(player.hp), x: Math.round(player.x), state: player.state, facing: player.facing, grounded: player.grounded } : null,
          foe: foe ? { name: PAL[foe.char].name, char: foe.char, hp: Math.round(foe.hp), x: Math.round(foe.x), state: foe.state, move: foe.atk ? foe.atk.move.name : null, slot: foe.atk ? foe.atk.slot : null } : null,
          dist: player && foe ? Math.round(Math.abs(player.x - foe.x)) : null,
          projectiles: projs.length,
        };
      },
    };
    window.__spideyFight = api;
    return api;
  }

  /* ---------------- React wrapper ---------------- */
  function SpideyFight() {
    var hostRef = React.useRef(null);
    React.useEffect(function () { var g = createGame(hostRef.current); return function () { g.destroy(); }; }, []);
    return React.createElement('div', { ref: hostRef, style: { width: '100%' } });
  }
  window.SpideyFight = SpideyFight;
  if (typeof module !== 'undefined' && module.exports) module.exports.SpideyFight = SpideyFight;
})();

/* ============================================================
   SPIDEY RUN — a retro "Subway Surfers"-style endless runner.
   Spider-Man sprints down a 3-lane web-street chasing monsters,
   dodging traffic, and thwiping webs to take them out.
   Mounted by the dc-runtime with:
   <x-import component-from-global-scope="SpideyRun" from="./spidey-run.js">

   Controls — click/tap the game first to focus it:
   ← →  / A D  switch lane · SPACE / W / ↑ jump · S / ↓ slide ·
   X / J  shoot web · P pause.   Touch: swipe to move/jump/slide,
   tap to shoot.
   ============================================================ */
(function () {
  'use strict';

  var VW = 480, VH = 270;
  var Z_NEAR = 5;             // perspective constant
  var Z_SPAWN = 32;           // distance objects spawn at
  var LANE_SPREAD = 140;      // lane half-spread at z=0
  var Y_HORIZON = 100, GROUND_Y = 238;
  var JUMP_V0 = 4.2, GRAVITY = 9.5;     // normalized jump units
  var JUMP_CLEAR = 0.45;      // jumpY needed to clear a low barrier
  var SLIDE_TIME = 0.55;
  var LANE_SPEED = 6.5;       // lanes/sec interpolation
  var SHOOT_CD = 0.26, SHOOT_RANGE = 22;
  var BASE_SPEED = 8.5, MAX_SPEED = 16, SPEED_RAMP = 0.008;
  var SPAWN_GAP = 7.5;
  var BEST_KEY = 'spideyRun.best';
  var MUTE_KEY = 'spideySwing.muted';

  var P = {
    skyTop: '#0a0a1e', skyBot: '#241433',
    far: '#15172e', mid: '#1d1838',
    road: '#16121f', roadEdge: '#2e2547', lane: 'rgba(242,239,233,0.5)', laneRed: '#e62429',
    red: '#e62429', darkRed: '#8f1116', blue: '#2e67d1', boot: '#b81d22',
    eye: '#f2efe9', web: '#e9e6dd', ink: '#07070b', text: '#f2efe9', gold: '#ffd76a',
    mon: '#4f9e3f', monDark: '#2e6b26', monEye: '#ff3b41',
    car: '#3a3f55', carTop: '#565d7a', barrier: '#c9601f', bar: '#7a5f88',
    star: '#cfd6ff',
  };

  var REDUCED = false, TOUCH = false;
  try {
    REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    TOUCH = window.matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints || 0) > 0 || ('ontouchstart' in window);
  } catch (e) {}

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function pad(n, w) { var s = String(Math.max(0, Math.floor(n))); while (s.length < w) s = '0' + s; return s; }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

  /* ---------------- chiptune SFX ---------------- */
  function makeAudio() {
    var actx = null, muted = load(MUTE_KEY) === '1';
    function ac() { if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) actx = new AC(); } if (actx && actx.state === 'suspended') actx.resume(); return actx; }
    function tone(type, f0, f1, dur, vol, delay) {
      var a = ac(); if (!a || muted) return;
      var t0 = a.currentTime + (delay || 0);
      var o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
      g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(a.destination); o.start(t0); o.stop(t0 + dur + 0.02);
    }
    function noise(dur, vol, freq) {
      var a = ac(); if (!a || muted) return;
      var n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var s = a.createBufferSource(); s.buffer = buf;
      var fl = a.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = freq || 900;
      var g = a.createGain(); g.gain.value = vol; s.connect(fl); fl.connect(g); g.connect(a.destination); s.start();
    }
    return {
      unlock: ac, isMuted: function () { return muted; },
      toggle: function () { muted = !muted; store(MUTE_KEY, muted ? '1' : '0'); return muted; },
      jump: function () { tone('square', 280, 560, 0.1, 0.07); },
      slide: function () { noise(0.18, 0.12, 1200); },
      lane: function () { tone('square', 500, 700, 0.05, 0.05); },
      thwip: function () { tone('square', 420, 1700, 0.08, 0.08); },
      hitMon: function () { noise(0.12, 0.18, 1500); tone('square', 700, 1300, 0.09, 0.08); },
      coin: function () { tone('square', 980, 1460, 0.06, 0.08); },
      milestone: function () { tone('square', 523, 523, 0.08, 0.07); tone('square', 784, 784, 0.14, 0.07, 0.09); },
      crash: function () { noise(0.32, 0.3, 600); tone('sawtooth', 240, 40, 0.4, 0.16); },
      over: function () { tone('square', 392, 392, 0.12, 0.08, 0.05); tone('square', 311, 311, 0.12, 0.08, 0.2); tone('square', 233, 233, 0.3, 0.08, 0.35); },
      pauseBlip: function () { tone('square', 440, 220, 0.08, 0.06); },
    };
  }

  /* ---------------- the game ---------------- */
  function createGame(host) {
    var frame = document.createElement('div');
    frame.style.cssText = 'position:relative;width:100%;background:#07070b;overflow:hidden;border-radius:10px;';
    var canvas = document.createElement('canvas');
    canvas.width = VW; canvas.height = VH;
    canvas.style.cssText =
      'display:block;width:100%;height:auto;image-rendering:pixelated;cursor:pointer;touch-action:none;' +
      'outline:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;';
    canvas.setAttribute('tabindex', '0');
    canvas.setAttribute('aria-label',
      'Spidey Run — retro endless runner. Click or tap to focus, then arrow keys to switch lane, jump and slide, ' +
      'X to shoot webs at monsters. On touch screens, swipe to move and tap to shoot.');
    var scan = document.createElement('div');
    scan.style.cssText = 'position:absolute;inset:0;pointer-events:none;border-radius:10px;' +
      'background:repeating-linear-gradient(0deg,rgba(7,7,11,0.22) 0 1px,rgba(7,7,11,0) 1px 3px);box-shadow:inset 0 0 80px rgba(0,0,0,0.55);';
    var btnCss = 'position:absolute;z-index:5;background:rgba(7,7,11,0.65);border:1px solid rgba(242,239,233,0.3);color:#f2efe9;' +
      'border-radius:6px;font:11px monospace;letter-spacing:1px;padding:6px 9px;cursor:pointer;-webkit-tap-highlight-color:transparent;';
    var muteBtn = document.createElement('button'); muteBtn.type = 'button'; muteBtn.style.cssText = btnCss + 'top:10px;right:10px;';
    var pauseBtn = document.createElement('button'); pauseBtn.type = 'button'; pauseBtn.style.cssText = btnCss + 'top:10px;right:86px;';
    pauseBtn.setAttribute('aria-label', 'Pause or resume the game');
    frame.appendChild(canvas); frame.appendChild(scan); frame.appendChild(muteBtn); frame.appendChild(pauseBtn);

    /* shoot button for touch (movement is by swipe). Built on load if touch is
       detected, or on the first real touch as a bulletproof fallback. */
    var shootBtnBuilt = false;
    function buildShootBtn() {
      if (shootBtnBuilt) return; shootBtnBuilt = true;
      var shootBtn = document.createElement('button'); shootBtn.type = 'button'; shootBtn.textContent = '🕸';
      shootBtn.setAttribute('aria-label', 'Shoot web');
      shootBtn.style.cssText = 'position:absolute;z-index:6;bottom:14px;right:14px;width:58px;height:58px;border-radius:50%;' +
        'background:rgba(7,7,11,0.5);border:1.5px solid rgba(242,239,233,0.6);color:#f2efe9;font:22px monospace;' +
        'display:flex;align-items:center;justify-content:center;cursor:pointer;touch-action:none;-webkit-tap-highlight-color:transparent;user-select:none;';
      shootBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); ensureFocus(); audio.unlock(); if (state === 'playing') doShoot(); else primary(); shootBtn.style.background = 'rgba(230,36,41,0.65)'; });
      shootBtn.addEventListener('pointerup', function (e) { if (e) e.preventDefault(); shootBtn.style.background = 'rgba(7,7,11,0.5)'; });
      frame.appendChild(shootBtn);
    }
    if (TOUCH) buildShootBtn();
    frame.addEventListener('touchstart', function () { buildShootBtn(); }, { passive: true });
    host.appendChild(frame);

    var ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false;
    if (document.fonts && document.fonts.load) document.fonts.load('8px "Press Start 2P"').then(function () {}, function () {});

    var audio = makeAudio();
    function syncMuteBtn() { muteBtn.textContent = audio.isMuted() ? 'SFX OFF' : 'SFX ON'; }
    syncMuteBtn();
    muteBtn.addEventListener('click', function () { audio.toggle(); syncMuteBtn(); muteBtn.blur(); });

    /* ----- state ----- */
    var state = 'title';          // title | playing | paused | dead
    var t = 0, stateAt = 0, lastTs = 0, acc = 0, raf = 0;
    var visible = true, destroyed = false;
    var distance = 0, speed = BASE_SPEED, score = 0, coinsGot = 0, webbed = 0;
    var nextSpawnAt = 0, nextMilestone = 250, shake = 0;
    var best = parseInt(load(BEST_KEY) || '0', 10) || 0, newBest = false, deadReason = '';
    var player = { lane: 1, laneX: 0, jumpY: 0, vy: 0, grounded: true, sliding: false, slideT: 0, shootCd: 0, shootAnim: 0, run: 0 };
    var objs = [], webs = [], particles = [], popups = [];
    var rnd = 0;

    function rng() { rnd = (rnd * 1103515245 + 12345) & 0x7fffffff; return rnd / 0x7fffffff; }
    function syncPauseBtn() { pauseBtn.textContent = state === 'paused' ? '▶' : '❚❚'; }
    syncPauseBtn();
    pauseBtn.addEventListener('click', function () { togglePause(); pauseBtn.blur(); });
    function setState(s) { state = s; stateAt = t; syncPauseBtn(); }

    function reset() {
      distance = 0; speed = BASE_SPEED; score = 0; coinsGot = 0; webbed = 0;
      nextSpawnAt = 12; nextMilestone = 250; shake = 0; newBest = false;
      player.lane = 1; player.laneX = 0; player.jumpY = 0; player.vy = 0; player.grounded = true;
      player.sliding = false; player.slideT = 0; player.shootCd = 0; player.shootAnim = 0; player.run = 0;
      objs = []; webs = []; particles = []; popups = [];
      rnd = 20260613;
    }

    /* ----- perspective ----- */
    function proj(laneX, z) {
      var s = Z_NEAR / (z + Z_NEAR);
      return { x: VW / 2 + laneX * LANE_SPREAD * s, y: Y_HORIZON + (GROUND_Y - Y_HORIZON) * s, s: s };
    }

    /* ----- input actions ----- */
    function ensureFocus() { try { canvas.focus({ preventScroll: true }); } catch (e) {} }
    function togglePause() { if (state === 'playing') { setState('paused'); audio.pauseBlip(); } else if (state === 'paused') { setState('playing'); audio.pauseBlip(); } }
    function primary() {
      audio.unlock();
      if (state === 'title') { reset(); setState('playing'); }
      else if (state === 'paused') setState('playing');
      else if (state === 'dead') { if (t - stateAt > 0.6) { reset(); setState('playing'); } }
    }
    function doLaneLeft() { if (state !== 'playing') return; if (player.lane > 0) { player.lane--; audio.lane(); } }
    function doLaneRight() { if (state !== 'playing') return; if (player.lane < 2) { player.lane++; audio.lane(); } }
    function doJump() { if (state !== 'playing') return; if (player.grounded && !player.sliding) { player.vy = JUMP_V0; player.grounded = false; audio.jump(); } }
    function doSlide() { if (state !== 'playing') return; if (player.grounded && !player.sliding) { player.sliding = true; player.slideT = SLIDE_TIME; audio.slide(); } }
    function doShoot() {
      if (state !== 'playing' || player.shootCd > 0) return;
      player.shootCd = SHOOT_CD; player.shootAnim = 0.16; audio.thwip();
      // nearest monster ahead in (or nearly in) the player's lane
      var best = null, bestZ = 1e9, pl = player.lane - 1;
      for (var i = 0; i < objs.length; i++) {
        var o = objs[i];
        if (o.type !== 'monster' || o.dead || o.webbed) continue;
        if (o.z <= 0.4 || o.z > SHOOT_RANGE) continue;
        if (Math.abs((o.lane - 1) - pl) > 0.55) continue;
        if (o.z < bestZ) { bestZ = o.z; best = o; }
      }
      var from = proj(player.laneX, 0.2);
      if (best) {
        best.webbed = true; best.webT = 0.32;
        webs.push({ x0: from.x, y0: from.y - 10, target: best, life: 0.18 });
      } else {
        webs.push({ x0: from.x, y0: from.y - 10, dx: (rng() - 0.5) * 30, life: 0.16, miss: true });
      }
    }

    /* keyboard */
    function hasFocus() { return document.activeElement === canvas; }
    function onKeyDown(e) {
      if (!visible || !hasFocus()) return;
      var c = e.code;
      if (c === 'KeyP' || c === 'Escape') { if (state === 'playing' || state === 'paused') { e.preventDefault(); togglePause(); } return; }
      var handled = true;
      if (c === 'ArrowLeft' || c === 'KeyA') { doLaneLeft(); }
      else if (c === 'ArrowRight' || c === 'KeyD') { doLaneRight(); }
      else if (c === 'ArrowUp' || c === 'KeyW' || c === 'Space') { if (!e.repeat) { if (state === 'playing') doJump(); else primary(); } }
      else if (c === 'ArrowDown' || c === 'KeyS') { if (!e.repeat) doSlide(); }
      else if (c === 'KeyX' || c === 'KeyJ' || c === 'KeyK') { if (!e.repeat) { if (state === 'playing') doShoot(); else primary(); } }
      else if (c === 'Enter') { if (!e.repeat) primary(); }
      else handled = false;
      if (handled) e.preventDefault();
    }
    window.addEventListener('keydown', onKeyDown, { passive: false });

    /* pointer: tap = shoot/primary, swipe = move (touch). Mouse click = shoot. */
    var ptr = null;
    function onPointerDown(e) {
      e.preventDefault(); ensureFocus(); audio.unlock();
      ptr = { x: e.clientX, y: e.clientY, t: t, moved: false };
    }
    function onPointerUp(e) {
      if (!ptr) return;
      var dx = (e.clientX || 0) - ptr.x, dy = (e.clientY || 0) - ptr.y;
      var ax = Math.abs(dx), ay = Math.abs(dy);
      if (Math.max(ax, ay) < 16) {
        // tap
        if (state === 'playing') doShoot(); else primary();
      } else if (state === 'playing') {
        if (ax > ay) { if (dx > 0) doLaneRight(); else doLaneLeft(); }
        else { if (dy < 0) doJump(); else doSlide(); }
      } else primary();
      ptr = null;
    }
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', function () { ptr = null; });

    var io = null;
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver(function (es) { for (var i = 0; i < es.length; i++) visible = es[i].isIntersecting; }, { threshold: 0.15 });
      io.observe(canvas);
    }

    /* ----- spawning (always survivable: at least one safe lane) ----- */
    function spawnRow() {
      var r = rng();
      var type, lanes;
      if (r < 0.34) { type = 'monster'; lanes = pickLanes(rng() < 0.4 ? 2 : 1); }
      else if (r < 0.52) { type = 'barrier'; lanes = pickLanes(rng() < 0.5 ? 2 : 1); } // jump
      else if (r < 0.70) { type = 'car'; lanes = pickLanes(1); }                        // switch (1 lane only)
      else if (r < 0.82) { type = 'overhead'; lanes = [0, 1, 2]; }                       // slide under all
      else { type = 'coins'; lanes = pickLanes(1); }
      for (var i = 0; i < lanes.length; i++) {
        if (type === 'coins') {
          for (var k = 0; k < 4; k++) objs.push({ type: 'coin', lane: lanes[i], z: Z_SPAWN + k * 1.5, dead: false });
        } else {
          objs.push({ type: type, lane: lanes[i], z: Z_SPAWN, dead: false, webbed: false, webT: 0, seed: rng() * 10 });
        }
      }
      // occasional coin trail in a free lane alongside a hazard
      if (type !== 'coins' && rng() < 0.5) {
        var free = [0, 1, 2].filter(function (l) { return lanes.indexOf(l) < 0; });
        if (free.length) { var fl = free[Math.floor(rng() * free.length)]; for (var c = 0; c < 3; c++) objs.push({ type: 'coin', lane: fl, z: Z_SPAWN + c * 1.6, dead: false }); }
      }
    }
    function pickLanes(n) {
      var pool = [0, 1, 2], out = [];
      for (var i = 0; i < n && pool.length > 1; i++) { var idx = Math.floor(rng() * pool.length); out.push(pool[idx]); pool.splice(idx, 1); }
      return out;
    }

    /* ----- damage / scoring ----- */
    function addPopup(x, y, s, col) { popups.push({ x: x, y: y, s: s, life: 1, col: col || P.gold }); }
    function burst(x, y, col, n) {
      if (REDUCED) return;
      for (var i = 0; i < n; i++) { var a = i / n * 6.283; particles.push({ x: x, y: y, vx: Math.cos(a) * 70, vy: Math.sin(a) * 70 - 20, life: 0.5, col: col, sz: 2 }); }
    }
    function die(reason) {
      if (state !== 'playing') return;
      deadReason = reason; setState('dead'); audio.crash(); audio.over(); vibrate(60);
      if (!REDUCED) shake = 0.5;
      burst(VW / 2, GROUND_Y - 20, P.red, 16);
      if (score > best) { best = score; newBest = true; store(BEST_KEY, String(best)); }
    }

    /* ----- physics ----- */
    function physics(dt) {
      // timers
      player.shootCd -= dt; player.shootAnim -= dt;
      if (player.shootCd < 0) player.shootCd = 0;
      // lane interpolation
      var targetX = player.lane - 1;
      var dxl = targetX - player.laneX, mv = LANE_SPEED * dt;
      if (Math.abs(dxl) <= mv) player.laneX = targetX; else player.laneX += Math.sign(dxl) * mv;
      // jump
      if (!player.grounded) {
        player.vy -= GRAVITY * dt; player.jumpY += player.vy * dt;
        if (player.jumpY <= 0) { player.jumpY = 0; player.vy = 0; player.grounded = true; }
      }
      // slide
      if (player.sliding) { player.slideT -= dt; if (player.slideT <= 0) player.sliding = false; }
      // speed + distance
      speed = Math.min(MAX_SPEED, BASE_SPEED + distance * SPEED_RAMP);
      distance += speed * dt;
      player.run += speed * dt;
      score = Math.floor(distance) + coinsGot * 10 + webbed * 25;
      // milestone
      if (distance >= nextMilestone) { nextMilestone += 250; addPopup(VW / 2, 120, Math.floor(distance) + 'm!', P.gold); audio.milestone(); }
      // spawn
      if (distance >= nextSpawnAt) { spawnRow(); nextSpawnAt += SPAWN_GAP; }
      // move objects
      for (var i = objs.length - 1; i >= 0; i--) {
        var o = objs[i];
        if (o.dead) { objs.splice(i, 1); continue; }
        if (o.webbed) { o.webT -= dt; if (o.webT <= 0) { o.dead = true; webbed++; burst(proj(o.lane - 1, o.z).x, proj(o.lane - 1, o.z).y, P.web, 8); audio.hitMon(); addPopup(proj(o.lane - 1, Math.max(o.z, 1)).x, proj(o.lane - 1, Math.max(o.z, 1)).y - 8, '+25', P.gold); } continue; }
        o.z -= speed * dt;
        if (o.z < -2) { objs.splice(i, 1); continue; }
        // resolve at the player plane
        if (!o.resolved && o.z <= 0.5) {
          o.resolved = true;
          var sameLane = Math.abs((o.lane - 1) - player.laneX) < 0.5;
          if (o.type === 'coin') { if (sameLane && player.jumpY < 0.9) { o.dead = true; coinsGot++; audio.coin(); burst(proj(o.lane - 1, 0.3).x, proj(o.lane - 1, 0.3).y, P.gold, 5); } }
          else if (sameLane) {
            if (o.type === 'barrier') { if (player.jumpY < JUMP_CLEAR) { die('SPLAT!'); return; } }
            else if (o.type === 'overhead') { if (!player.sliding) { die('CLOTHESLINED!'); return; } }
            else if (o.type === 'car') { die('ROADKILL!'); return; }
            else if (o.type === 'monster') { die('CAUGHT BY A CREEP'); return; }
          }
        }
      }
      // webs
      for (var w = webs.length - 1; w >= 0; w--) { var wb = webs[w]; wb.life -= dt; if (wb.life <= 0) webs.splice(w, 1); }
      // particles + popups
      for (var p = particles.length - 1; p >= 0; p--) { var pp = particles[p]; pp.life -= dt * 1.6; if (pp.life <= 0) { particles.splice(p, 1); continue; } pp.vy += 240 * dt; pp.x += pp.vx * dt; pp.y += pp.vy * dt; }
      for (var k = popups.length - 1; k >= 0; k--) { var po = popups[k]; po.life -= dt * 0.9; po.y -= 14 * dt; if (po.life <= 0) popups.splice(k, 1); }
      shake = Math.max(0, shake - dt * 2.4);
    }

    /* ----- rendering ----- */
    function text(c, s, x, y, size, color, align) {
      c.font = size + 'px "Press Start 2P", monospace'; c.textAlign = align || 'left'; c.textBaseline = 'top';
      var off = Math.max(1, Math.round(size / 8));
      c.fillStyle = 'rgba(7,7,11,0.9)'; c.fillText(s, x + off, y + off); c.fillStyle = color; c.fillText(s, x, y);
    }
    function blink(period, duty) { return (t % period) < period * duty; }

    function drawSky(c) {
      var g = c.createLinearGradient(0, 0, 0, GROUND_Y); g.addColorStop(0, P.skyTop); g.addColorStop(1, P.skyBot);
      c.fillStyle = g; c.fillRect(0, 0, VW, GROUND_Y);
      for (var i = 0; i < 50; i++) {
        var sx = ((i * 97 + 13) % VW), sy = (i * 53 % (Y_HORIZON - 10));
        c.globalAlpha = 0.3 + 0.5 * Math.abs(Math.sin(t * 1.5 + i)); c.fillStyle = P.star; c.fillRect(sx, sy, 1, 1);
      }
      c.globalAlpha = 1;
      c.fillStyle = '#e8c0c0'; c.beginPath(); c.arc(VW - 56, 34, 15, 0, 6.283); c.fill();
    }
    function drawSkyline(c, par, hMax, color, salt) {
      var S = 24; var off = (distance * par) % S;
      for (var i = -1; i <= VW / S + 1; i++) {
        function h2(n) { var s = Math.sin(n * 12.9 + salt) * 43758.5; return s - Math.floor(s); }
        var h = 22 + h2(i) * hMax; c.fillStyle = color; c.fillRect(Math.floor(i * S - off), Math.floor(Y_HORIZON - h), S + 1, h);
      }
    }
    function drawRoad(c) {
      // ground fill
      c.fillStyle = '#0c0a14'; c.fillRect(0, Y_HORIZON, VW, VH - Y_HORIZON);
      // road trapezoid
      var lN = proj(-1.7, 0), rN = proj(1.7, 0), van = VW / 2;
      c.fillStyle = P.road;
      c.beginPath(); c.moveTo(lN.x, GROUND_Y); c.lineTo(van, Y_HORIZON); c.lineTo(rN.x, GROUND_Y); c.closePath(); c.fill();
      // edges
      c.strokeStyle = P.roadEdge; c.lineWidth = 2;
      c.beginPath(); c.moveTo(lN.x, GROUND_Y); c.lineTo(van, Y_HORIZON); c.stroke();
      c.beginPath(); c.moveTo(rN.x, GROUND_Y); c.lineTo(van, Y_HORIZON); c.stroke();
      // scrolling lane dashes at lane borders -0.5, 0.5
      var borders = [-0.5, 0.5], step = 2.2, dashLen = 1.1, ph = distance % step;
      for (var b = 0; b < borders.length; b++) {
        for (var zd = step - ph; zd < Z_SPAWN; zd += step) {
          var a = proj(borders[b], zd), bb = proj(borders[b], zd + dashLen);
          c.strokeStyle = P.lane; c.lineWidth = Math.max(1, 3 * a.s);
          c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(bb.x, bb.y); c.stroke();
        }
      }
    }

    function drawObjShadow(c, x, y, s) { c.fillStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.ellipse(x, y + 1, 9 * s, 3 * s, 0, 0, 6.283); c.fill(); }

    function drawCoin(c, x, y, s) {
      var r = 6 * s; if (r < 1) return;
      var sp = Math.abs(Math.sin(t * 5 + x * 0.1));
      c.save(); c.translate(x, y - 8 * s); c.scale(Math.max(0.25, sp), 1);
      c.fillStyle = P.gold; c.beginPath(); c.arc(0, 0, r, 0, 6.283); c.fill();
      c.fillStyle = P.ink; c.fillRect(-1, -r + 1, 2, 2 * r - 2); c.restore();
    }
    function drawMonster(c, x, y, s, o) {
      if (o.webbed) { var rr = 9 * s; c.fillStyle = P.web; c.beginPath(); c.ellipse(x, y - 7 * s, rr, rr * 1.1, 0, 0, 6.283); c.fill(); c.strokeStyle = '#b9b6ac'; c.lineWidth = 1; c.beginPath(); c.moveTo(x - rr, y - 10 * s); c.lineTo(x + rr, y - 4 * s); c.stroke(); return; }
      var w = 14 * s, h = 13 * s; if (w < 2) { c.fillStyle = P.mon; c.fillRect(x - 1, y - 3, 2, 3); return; }
      drawObjShadow(c, x, y, s);
      var step = Math.sin(o.seed + distance * 1.2) * 2 * s;
      c.fillStyle = P.monDark; c.fillRect(x - w / 2 + step, y - 3 * s, w * 0.28, 3 * s); c.fillRect(x + w / 2 - w * 0.28 - step, y - 3 * s, w * 0.28, 3 * s);
      c.fillStyle = P.mon; c.fillRect(x - w / 2, y - h, w, h - 2 * s);
      c.fillStyle = P.monDark; c.fillRect(x - w / 2, y - h * 0.55, w, 2 * s);
      // back of head (it's fleeing) with menacing eyes peeking
      c.fillStyle = P.monEye; c.fillRect(x - w * 0.22, y - h - 2 * s, 2 * s + 0.5, 2 * s + 0.5); c.fillRect(x + w * 0.12, y - h - 2 * s, 2 * s + 0.5, 2 * s + 0.5);
    }
    function drawCar(c, x, y, s) {
      var w = 30 * s, h = 22 * s; if (w < 3) { c.fillStyle = P.car; c.fillRect(x - 2, y - 4, 4, 4); return; }
      drawObjShadow(c, x, y, s * 1.6);
      c.fillStyle = P.car; c.fillRect(x - w / 2, y - h, w, h);
      c.fillStyle = P.carTop; c.fillRect(x - w / 2, y - h, w, h * 0.34);
      c.fillStyle = '#1a1422'; c.fillRect(x - w / 2 + 3 * s, y - h * 0.62, w - 6 * s, h * 0.26);
      c.fillStyle = P.monEye; c.fillRect(x - w / 2 + 2 * s, y - 5 * s, 4 * s, 3 * s); c.fillRect(x + w / 2 - 6 * s, y - 5 * s, 4 * s, 3 * s);
    }
    function drawBarrier(c, x, y, s) {
      var w = 26 * s, h = 9 * s; if (w < 3) return; drawObjShadow(c, x, y, s);
      c.fillStyle = P.barrier; c.fillRect(x - w / 2, y - h, w, h);
      c.fillStyle = '#07070b'; for (var i = 0; i < 4; i++) c.fillRect(x - w / 2 + (i * 2 + 0.5) * (w / 8), y - h, w / 8, h);
    }
    function drawOverhead(c, x, y, s) {
      var w = LANE_SPREAD * 2.2 * s, yy = y - 46 * s, h = 8 * s; if (h < 2) return;
      c.fillStyle = P.bar; c.fillRect(x - w / 2, yy, w, h);
      c.fillStyle = P.monEye; for (var i = 0; i < 5; i++) { c.beginPath(); c.moveTo(x - w / 2 + i * (w / 5), yy + h); c.lineTo(x - w / 2 + i * (w / 5) + (w / 10), yy + h + 4 * s); c.lineTo(x - w / 2 + (i + 1) * (w / 5), yy + h); c.fill(); }
    }

    function limb(c, ax, ay, bx, by, cx2, cy2, c1, c2, w) {
      c.lineCap = 'round'; c.lineWidth = w; c.strokeStyle = c1; c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
      c.strokeStyle = c2; c.beginPath(); c.moveTo(bx, by); c.lineTo(cx2, cy2); c.stroke();
    }
    // Spider-Man, seen from behind, sprinting toward the screen's far end
    function drawRunner(c, x, y, s) {
      var sc = s * 1.05; c.save(); c.translate(x, y); c.scale(sc, sc);
      var jY = player.jumpY * 34, pose = player.grounded ? (player.sliding ? 'slide' : 'run') : 'jump';
      c.translate(0, -jY);
      drawObjShadow(c, 0, jY / sc, Math.max(0.3, 1 - player.jumpY) / 1.05 * 0.0 + 0.9);
      var ph = player.run * 1.1, lp = Math.sin(ph), lp2 = Math.sin(ph + Math.PI);
      if (pose === 'slide') {
        // crouched/low
        c.fillStyle = P.blue; c.fillRect(-5, -4, 10, 4);
        c.fillStyle = P.red; c.fillRect(-5, -9, 10, 5);
        c.fillStyle = P.ink; c.fillRect(-3, -8, 6, 1); c.fillRect(0, -7, 1, 4);
        limb(c, -4, -2, -7, 0, -10, 0, P.blue, P.boot, 2.4); limb(c, 4, -2, 7, 0, 10, 0, P.blue, P.boot, 2.4);
        c.restore(); return;
      }
      // legs (blue thigh, red boot)
      if (pose === 'run') { limb(c, -2, -8, -2 + lp * 2, -3, -2 + lp * 3, 1, P.blue, P.boot, 2.6); limb(c, 2, -8, 2 + lp2 * 2, -3, 2 + lp2 * 3, 1, P.blue, P.boot, 2.6); }
      else { limb(c, -2, -8, -4, -4, -5, -1, P.blue, P.boot, 2.6); limb(c, 2, -8, 4, -4, 5, -1, P.blue, P.boot, 2.6); }
      // torso (red back with blue lower + black spider emblem)
      c.fillStyle = P.red; c.fillRect(-4, -18, 8, 11); c.fillStyle = P.blue; c.fillRect(-4, -9, 8, 2);
      c.fillStyle = P.ink; c.fillRect(-1, -16, 2, 3); c.fillRect(-2, -14, 4, 1); c.fillRect(0, -17, 1, 8);
      // arms
      if (player.shootAnim > 0) { var aim = player.laneX; limb(c, 3, -16, 6, -17, 9, -18, P.red, P.red, 2.1); limb(c, -3, -16, -5, -13, -6, -11, P.red, P.red, 2.1); }
      else if (pose === 'run') { limb(c, 3, -16, 3 + lp2 * 2, -13, 3 + lp2 * 3, -10, P.red, P.red, 2.1); limb(c, -3, -16, -3 + lp * 2, -13, -3 + lp * 3, -10, P.red, P.red, 2.1); }
      else { limb(c, 3, -16, 6, -19, 8, -21, P.red, P.red, 2.1); limb(c, -3, -16, -6, -19, -8, -21, P.red, P.red, 2.1); }
      // head (back of mask)
      c.fillStyle = P.red; c.fillRect(-4, -26, 8, 8); c.fillStyle = P.darkRed; c.fillRect(-4, -22, 8, 1);
      c.fillStyle = 'rgba(7,7,11,0.5)'; c.fillRect(0, -25, 1, 6); c.fillRect(-3, -23, 6, 1);
      c.restore();
    }

    function drawWebs(c) {
      c.strokeStyle = P.web; c.lineWidth = 1.4;
      for (var i = 0; i < webs.length; i++) {
        var w = webs[i], tx, ty;
        if (w.miss) { tx = w.x0 + w.dx; ty = Y_HORIZON + 30; }
        else { var pj = proj(w.target.lane - 1, Math.max(w.target.z, 0.5)); tx = pj.x; ty = pj.y - 7 * pj.s; }
        c.globalAlpha = clamp(w.life * 6, 0, 1);
        c.beginPath(); c.moveTo(w.x0, w.y0); c.lineTo(tx, ty); c.stroke();
        c.fillStyle = P.web; c.fillRect(tx - 1, ty - 1, 3, 3);
      }
      c.globalAlpha = 1;
    }
    function drawParticles(c) { for (var i = 0; i < particles.length; i++) { var p = particles[i]; c.globalAlpha = clamp(p.life * 2, 0, 1); c.fillStyle = p.col; c.fillRect(Math.round(p.x), Math.round(p.y), p.sz, p.sz); } c.globalAlpha = 1; }
    function drawPopups(c) { for (var i = 0; i < popups.length; i++) { var p = popups[i]; c.globalAlpha = clamp(p.life * 1.6, 0, 1); text(c, p.s, Math.round(p.x), Math.round(p.y), 8, p.col, 'center'); } c.globalAlpha = 1; }

    function drawScene(c) {
      drawSky(c); drawSkyline(c, 0.12, 64, P.far, 3.1); drawSkyline(c, 0.26, 40, P.mid, 9.7); drawRoad(c);
      // sort objects far -> near
      var sorted = objs.slice().sort(function (a, b) { return b.z - a.z; });
      for (var i = 0; i < sorted.length; i++) {
        var o = sorted[i]; if (o.dead) continue; if (o.z > Z_SPAWN + 1 || o.z < -1) continue;
        var pj = proj(o.lane - 1, Math.max(o.z, 0.02));
        if (o.type === 'coin') drawCoin(c, pj.x, pj.y, pj.s);
        else if (o.type === 'monster') drawMonster(c, pj.x, pj.y, pj.s, o);
        else if (o.type === 'car') drawCar(c, pj.x, pj.y, pj.s);
        else if (o.type === 'barrier') drawBarrier(c, pj.x, pj.y, pj.s);
        else if (o.type === 'overhead') drawOverhead(c, pj.x, pj.y, pj.s);
      }
      drawWebs(c);
      if (state !== 'title') { var pp = proj(player.laneX, 0.2); drawRunner(c, pp.x, GROUND_Y, 1); }
      drawParticles(c); drawPopups(c);
    }

    function drawHUD(c) {
      text(c, 'SCORE ' + pad(score, 6), 10, 10, 8, P.text);
      text(c, Math.floor(distance) + 'm', VW / 2, 10, 8, P.gold, 'center');
      text(c, 'BEST ' + pad(best, 6), VW - 10, 10, 8, P.text, 'right');
      text(c, '🕸 ' + webbed, 10, 24, 8, P.web);
    }
    function drawTitle(c) {
      c.fillStyle = 'rgba(7,7,11,0.45)'; c.fillRect(0, 0, VW, VH);
      text(c, '* ENDLESS *', VW / 2, 40, 8, P.gold, 'center');
      c.font = '24px "Press Start 2P", monospace'; c.textAlign = 'center'; c.textBaseline = 'top';
      c.fillStyle = P.blue; c.fillText('SPIDEY', VW / 2 + 3, 59); c.fillStyle = P.red; c.fillText('SPIDEY', VW / 2, 56);
      c.fillStyle = P.darkRed; c.fillText('RUN', VW / 2 + 3, 91); c.fillStyle = P.text; c.fillText('RUN', VW / 2, 88);
      text(c, 'CHASE THE CREEPS. THWIP THEM ALL.', VW / 2, 128, 8, P.gold, 'center');
      if (TOUCH) { text(c, 'SWIPE TO MOVE / JUMP / SLIDE', VW / 2, 148, 8, P.text, 'center'); text(c, 'TAP TO SHOOT', VW / 2, 162, 8, P.text, 'center'); }
      else { text(c, '← → LANE · ↑ JUMP · ↓ SLIDE', VW / 2, 148, 8, P.text, 'center'); text(c, 'X SHOOT WEB · P PAUSE', VW / 2, 162, 8, P.text, 'center'); }
      if (best > 0) text(c, 'BEST ' + best, VW / 2, 182, 8, P.text, 'center');
      if (blink(1.2, 0.65)) text(c, TOUCH ? 'TAP TO START' : 'PRESS SPACE TO START', VW / 2, 204, 8, P.text, 'center');
    }
    function drawPaused(c) { c.fillStyle = 'rgba(7,7,11,0.55)'; c.fillRect(0, 0, VW, VH); text(c, 'PAUSED', VW / 2, 108, 16, P.text, 'center'); if (blink(1.2, 0.65)) text(c, TOUCH ? 'TAP TO RESUME' : 'PRESS P TO RESUME', VW / 2, 140, 8, P.gold, 'center'); }
    function drawDead(c) {
      if (!REDUCED) { var fl = Math.max(0, 0.4 - (t - stateAt)); if (fl > 0) { c.fillStyle = 'rgba(230,36,41,' + fl.toFixed(3) + ')'; c.fillRect(0, 0, VW, VH); } }
      c.fillStyle = 'rgba(7,7,11,0.85)'; c.fillRect(VW / 2 - 150, 64, 300, 140);
      c.strokeStyle = P.red; c.lineWidth = 2; c.strokeRect(VW / 2 - 150, 64, 300, 140);
      text(c, 'GAME OVER', VW / 2, 78, 16, P.red, 'center');
      text(c, deadReason, VW / 2, 104, 8, P.gold, 'center');
      text(c, 'SCORE ' + score + ' · ' + Math.floor(distance) + 'm', VW / 2, 126, 8, P.text, 'center');
      text(c, 'WEBBED ' + webbed + ' · COINS ' + coinsGot, VW / 2, 142, 8, P.text, 'center');
      if (newBest && blink(0.6, 0.6)) text(c, 'NEW BEST!', VW / 2, 160, 8, P.gold, 'center');
      else text(c, 'BEST ' + best, VW / 2, 160, 8, P.text, 'center');
      if (t - stateAt > 0.6 && blink(1.2, 0.65)) text(c, 'TAP TO RUN AGAIN', VW / 2, 184, 8, P.text, 'center');
    }

    function render() {
      var c = ctx, sx = 0, sy = 0;
      if (shake > 0) { sx = Math.round((Math.random() * 2 - 1) * shake * 4); sy = Math.round((Math.random() * 2 - 1) * shake * 4); }
      c.save(); c.translate(sx, sy);
      drawScene(c);
      if (state !== 'title') drawHUD(c);
      if (state === 'title') drawTitle(c);
      if (state === 'paused') drawPaused(c);
      if (state === 'dead') drawDead(c);
      c.restore();
    }

    /* ----- loop ----- */
    function frameTick(ts) {
      if (destroyed) return; raf = requestAnimationFrame(frameTick);
      if (state === 'playing' && (document.hidden || !visible)) setState('paused');
      if (!visible || document.hidden) { lastTs = ts; return; }
      var dt = Math.min(0.05, (ts - lastTs) / 1000 || 0); lastTs = ts; t += dt; acc += dt;
      var step = 1 / 120; while (acc >= step) { if (state === 'playing') physics(step); acc -= step; }
      // decay screen-shake every frame so the crash jolt settles even though
      // physics() (which also decays it while playing) stops once we're dead.
      if (state !== 'playing' && shake > 0) shake = Math.max(0, shake - dt * 4);
      render();
    }

    reset(); setState('title'); raf = requestAnimationFrame(frameTick);

    var api = {
      destroy: function () {
        destroyed = true; cancelAnimationFrame(raf);
        canvas.removeEventListener('pointerdown', onPointerDown); canvas.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('keydown', onKeyDown); if (io) io.disconnect();
        if (frame.parentNode) frame.parentNode.removeChild(frame);
      },
      // debug / testing hooks (deterministic, rAF-independent)
      start: function () { if (state === 'title' || state === 'dead') { reset(); setState('playing'); } },
      restart: function () { reset(); setState('playing'); },
      step: function (frames, dt) { dt = dt || 1 / 60; for (var i = 0; i < frames; i++) { t += dt; acc += dt; var s = 1 / 120; while (acc >= s) { if (state === 'playing') physics(s); acc -= s; } if (state !== 'playing' && shake > 0) shake = Math.max(0, shake - dt * 4); } return api.getState(); },
      left: doLaneLeft, right: doLaneRight, jump: doJump, slide: doSlide, shoot: doShoot, pause: togglePause,
      renderNow: function () { render(); return true; },
      getState: function () {
        var ahead = objs.filter(function (o) { return !o.dead && !o.webbed && o.z > 0.4 && o.z < 16; })
          .map(function (o) { return { type: o.type, lane: o.lane, z: Math.round(o.z * 10) / 10 }; })
          .sort(function (a, b) { return a.z - b.z; });
        return {
          state: state, score: score, distance: Math.floor(distance), speed: Math.round(speed * 10) / 10,
          lane: player.lane, laneX: Math.round(player.laneX * 100) / 100, grounded: player.grounded,
          jumpY: Math.round(player.jumpY * 100) / 100, sliding: player.sliding,
          coins: coinsGot, webbed: webbed, best: best, shake: Math.round(shake * 100) / 100,
          objects: objs.length, monsters: objs.filter(function (o) { return o.type === 'monster' && !o.dead; }).length,
          ahead: ahead.slice(0, 6),
        };
      },
    };
    window.__spideyRun = api;
    return api;
  }

  /* ---------------- React wrapper ---------------- */
  function SpideyRun() {
    var hostRef = React.useRef(null);
    React.useEffect(function () { var g = createGame(hostRef.current); return function () { g.destroy(); }; }, []);
    return React.createElement('div', { ref: hostRef, style: { width: '100%' } });
  }
  window.SpideyRun = SpideyRun;
  if (typeof module !== 'undefined' && module.exports) module.exports.SpideyRun = SpideyRun;
})();

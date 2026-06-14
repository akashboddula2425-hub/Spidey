/* ============================================================
   ULTIMATE SPIDEY SWING — a retro web-swinging arcade game.
   Vanilla canvas game wrapped in a tiny React component so the
   dc-runtime can mount it with:
   <x-import component-from-global-scope="SpideyGame" from="./spidey-game.js">

   Controls: hold SPACE / mouse / touch to shoot a web and swing,
   release to let go and fly. P or Esc pauses.
   Features: combo tokens, shield power-ups, hunter drones,
   district milestones with shifting skies, persistent best score.
   ============================================================ */
(function () {
  'use strict';

  var VW = 480, VH = 270;            // internal pixel resolution (16:9)
  var GRAVITY = 780;                 // px/s^2
  var ROPE_FWD = 92, ROPE_UP = 130;  // web anchor offset from player
  var ROPE_MIN_Y = 16;               // anchors never above this line
  var FWD_PULL = 14;                 // gentle forward bias while attached
  var MAX_SPEED = 440;
  var PLAYER_R = 5;
  var COMBO_WINDOW = 4;              // seconds to keep a token chain alive
  var MILESTONE_M = 300;             // meters between districts / sky shifts
  var BEST_KEY = 'spideySwing.best';
  var MUTE_KEY = 'spideySwing.muted';

  var DISTRICTS = ['QUEENS', 'BROOKLYN', 'MIDTOWN', 'HARLEM', 'THE BRONX', 'CONEY ISLAND'];

  // sky gradient phases the run cycles through (top, bottom)
  var SKY_PHASES = [
    ['#07070f', '#1a1a33'],   // deep night
    ['#10081f', '#2c1a4d'],   // dusk purple
    ['#1c0f2a', '#5a2a4a'],   // magenta hour
    ['#0d1126', '#34416b'],   // blue hour
  ];

  var P = {
    star: '#cfd6ff', moon: '#f2efe9', moonShade: '#c9c4b4',
    far: '#131326', mid: '#1b1b35',
    bld: '#23233f', bldEdge: '#36365e',
    win: '#ffd76a', winDim: '#7d6a3d',
    red: '#e62429', darkRed: '#8f1116', blue: '#2e67d1', shield: '#6fa8ff',
    eye: '#f2efe9', web: '#e9e6dd', ink: '#07070b', text: '#f2efe9',
    gold: '#ffd76a',
    droneBody: '#3a3f55', droneTop: '#565d7a', droneArm: '#6a7088', droneRotor: '#aab0c4',
  };

  var REDUCED = false, TOUCH = false;
  try {
    REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    TOUCH = window.matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints || 0) > 0 || ('ontouchstart' in window);
  } catch (e) {}

  function hash(n) {
    var s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function pad(n, w) {
    var s = String(Math.max(0, Math.floor(n)));
    while (s.length < w) s = '0' + s;
    return s;
  }
  function store(key, val) { try { localStorage.setItem(key, val); } catch (e) {} }
  function load(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }
  function hex2rgb(h) {
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }
  function lerpColor(h1, h2, f) {
    var a = hex2rgb(h1), b = hex2rgb(h2);
    return 'rgb(' +
      Math.round(a[0] + (b[0] - a[0]) * f) + ',' +
      Math.round(a[1] + (b[1] - a[1]) * f) + ',' +
      Math.round(a[2] + (b[2] - a[2]) * f) + ')';
  }

  /* ---------------- chiptune SFX (WebAudio, no assets) ---------------- */
  function makeAudio() {
    var actx = null;
    var muted = load(MUTE_KEY) === '1';
    function ac() {
      if (!actx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) actx = new AC();
      }
      if (actx && actx.state === 'suspended') actx.resume();
      return actx;
    }
    function tone(type, f0, f1, dur, vol, delay) {
      var a = ac(); if (!a || muted) return;
      var t0 = a.currentTime + (delay || 0);
      var o = a.createOscillator(), g = a.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t0);
      o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(a.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
    }
    function noise(dur, vol, freq) {
      var a = ac(); if (!a || muted) return;
      var n = Math.floor(a.sampleRate * dur);
      var buf = a.createBuffer(1, n, a.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var src = a.createBufferSource(); src.buffer = buf;
      var fl = a.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = freq || 900;
      var g = a.createGain(); g.gain.value = vol;
      src.connect(fl); fl.connect(g); g.connect(a.destination);
      src.start();
    }
    return {
      unlock: ac,
      isMuted: function () { return muted; },
      toggle: function () { muted = !muted; store(MUTE_KEY, muted ? '1' : '0'); return muted; },
      thwip: function () { tone('square', 420, 1700, 0.09, 0.10); },
      pick: function () { tone('square', 880, 1318, 0.07, 0.09); tone('square', 1318, 1760, 0.08, 0.07, 0.07); },
      shieldUp: function () { tone('triangle', 523, 1046, 0.12, 0.12); tone('triangle', 784, 1568, 0.14, 0.1, 0.1); },
      shieldHit: function () { noise(0.18, 0.22, 1400); tone('square', 320, 140, 0.22, 0.12); },
      milestone: function () {
        tone('square', 523, 523, 0.09, 0.08);
        tone('square', 659, 659, 0.09, 0.08, 0.1);
        tone('square', 784, 784, 0.16, 0.08, 0.2);
      },
      pauseBlip: function () { tone('square', 440, 220, 0.08, 0.07); },
      crash: function () { noise(0.3, 0.3, 700); tone('sawtooth', 200, 38, 0.35, 0.16); },
      over: function () {
        tone('square', 392, 392, 0.12, 0.09, 0.05);
        tone('square', 311, 311, 0.12, 0.09, 0.2);
        tone('square', 233, 233, 0.3, 0.09, 0.35);
      },
    };
  }

  /* ---------------- the game ---------------- */
  function createGame(host) {
    var frame = document.createElement('div');
    frame.style.cssText = 'position:relative;width:100%;background:#07070b;overflow:hidden;border-radius:10px;';
    var canvas = document.createElement('canvas');
    canvas.width = VW; canvas.height = VH;
    canvas.style.cssText =
      'display:block;width:100%;height:auto;image-rendering:pixelated;' +
      'cursor:pointer;touch-action:none;outline:none;user-select:none;-webkit-user-select:none;' +
      '-webkit-tap-highlight-color:transparent;';
    canvas.setAttribute('tabindex', '0');
    canvas.setAttribute('aria-label',
      'Ultimate Spidey Swing — retro arcade game. Hold space, mouse or touch to shoot a web and swing; ' +
      'release to let go. Press P to pause.');
    var scan = document.createElement('div');
    scan.style.cssText =
      'position:absolute;inset:0;pointer-events:none;border-radius:10px;' +
      'background:repeating-linear-gradient(0deg,rgba(7,7,11,0.22) 0 1px,rgba(7,7,11,0) 1px 3px);' +
      'box-shadow:inset 0 0 80px rgba(0,0,0,0.55);';
    var btnCss =
      'position:absolute;bottom:10px;z-index:3;background:rgba(7,7,11,0.65);' +
      'border:1px solid rgba(242,239,233,0.3);color:#f2efe9;border-radius:6px;' +
      'font:11px monospace;letter-spacing:1px;padding:6px 9px;cursor:pointer;' +
      '-webkit-tap-highlight-color:transparent;';
    var muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.style.cssText = btnCss + 'right:10px;';
    var pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.style.cssText = btnCss + 'left:10px;';
    pauseBtn.setAttribute('aria-label', 'Pause or resume the game');
    frame.appendChild(canvas);
    frame.appendChild(scan);
    frame.appendChild(muteBtn);
    frame.appendChild(pauseBtn);
    host.appendChild(frame);

    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    if (document.fonts && document.fonts.load) {
      document.fonts.load('8px "Press Start 2P"').then(function () {}, function () {});
    }

    var audio = makeAudio();
    function syncMuteBtn() { muteBtn.textContent = audio.isMuted() ? 'SFX OFF' : 'SFX ON'; }
    syncMuteBtn();
    muteBtn.addEventListener('click', function () { audio.toggle(); syncMuteBtn(); muteBtn.blur(); });

    /* ----- state ----- */
    var state = 'title';            // title | playing | paused | dead
    var t = 0, gameT = 0, lastTs = 0, acc = 0, raf = 0;
    var visible = true, destroyed = false;
    var player = { x: 0, y: 0, vx: 0, vy: 0, rot: 0 };
    var rope = { on: false, ax: 0, ay: 0, len: 0 };
    var camX = 0;
    var buildings = [], items = [], drones = [], particles = [], popups = [];
    var genX = 0, startX = 0, maxX = 0, meters = 0, bonus = 0, score = 0;
    var best = parseInt(load(BEST_KEY) || '0', 10) || 0;
    var newBest = false, deadAt = 0, deadReason = '', shake = 0;
    var shield = false, invulnUntil = 0;
    var combo = 0, comboEnd = 0, bestCombo = 0, tokensGot = 0;
    var nextMilestone = MILESTONE_M, districtIdx = 0;
    var banner = '', bannerUntil = 0;

    function syncPauseBtn() { pauseBtn.textContent = state === 'paused' ? '▶ PLAY' : '❚❚'; }
    syncPauseBtn();
    pauseBtn.addEventListener('click', function () { togglePause(); pauseBtn.blur(); });

    function reset() {
      player.x = 40; player.y = 150; player.vx = 30; player.vy = 0; player.rot = 0;
      startX = player.x; maxX = player.x; meters = 0; bonus = 0; score = 0;
      camX = 0; shake = 0; newBest = false; gameT = 0;
      shield = false; invulnUntil = 0;
      combo = 0; comboEnd = 0; bestCombo = 0; tokensGot = 0;
      nextMilestone = MILESTONE_M; districtIdx = 0;
      banner = ''; bannerUntil = 0;
      buildings = []; items = []; drones = []; particles = []; popups = [];
      genX = 360;
      // start mid-swing so the first input the player learns is "release"
      rope.on = true;
      rope.ax = player.x + ROPE_FWD;
      rope.ay = Math.max(ROPE_MIN_Y, player.y - ROPE_UP);
      rope.len = Math.hypot(player.x - rope.ax, player.y - rope.ay) * 0.99;
      ensureWorld(VW + 240);
      syncPauseBtn();
    }

    function ensureWorld(upTo) {
      while (genX < upTo) {
        var m = Math.max(0, (genX - 360) / 10);  // approx meters at this spawn point
        var gap = 34 + hashRnd() * (40 + Math.min(34, m * 0.045));
        var midX = genX + gap * 0.5;
        genX += gap;
        var droneHere = m > 140 && hashRnd() < Math.min(0.32, 0.05 + m * 0.0004);
        if (droneHere) {
          drones.push({ x: midX, baseY: 70 + hashRnd() * 100, seed: hashRnd() * 10, dead: false });
        } else if (hashRnd() < 0.5) {
          items.push({
            x: midX, y: 75 + hashRnd() * 80,
            type: (m > 100 && hashRnd() < 0.14) ? 'shield' : 'coin',
            taken: false,
          });
        }
        var w = 46 + hashRnd() * 70;
        var r = hashRnd();
        var hMax = m < 80 ? 60 : 105 + Math.min(30, m * 0.02);
        var h = 35 + r * r * hMax;
        buildings.push({ x: genX, w: w, top: VH - h, seed: Math.floor(hashRnd() * 1e9) });
        genX += w;
      }
      while (buildings.length && buildings[0].x + buildings[0].w < camX - 260) buildings.shift();
      while (items.length && items[0].x < camX - 120) items.shift();
      while (drones.length && (drones[0].x < camX - 120 || drones[0].dead)) drones.shift();
    }
    var rndState = 12345;
    function hashRnd() { rndState = (rndState * 1103515245 + 12345) & 0x7fffffff; return rndState / 0x7fffffff; }

    function droneY(dr) { return dr.baseY + Math.sin(gameT * 2.2 + dr.seed * 7) * 9; }

    /* ----- input ----- */
    function togglePause() {
      if (state === 'playing') { state = 'paused'; audio.pauseBlip(); }
      else if (state === 'paused') { state = 'playing'; audio.pauseBlip(); }
      syncPauseBtn();
    }
    function press() {
      audio.unlock();
      if (state === 'title') { reset(); state = 'playing'; return; }
      if (state === 'paused') { state = 'playing'; syncPauseBtn(); return; }
      if (state === 'dead') {
        if (t - deadAt > 0.6) { reset(); state = 'playing'; }
        return;
      }
      if (state === 'playing' && !rope.on) attach();
    }
    function release() {
      if (state === 'playing' && rope.on) rope.on = false;
    }
    function attach() {
      rope.on = true;
      rope.ax = player.x + ROPE_FWD;
      rope.ay = Math.max(ROPE_MIN_Y, player.y - ROPE_UP);
      rope.len = Math.max(34, Math.hypot(player.x - rope.ax, player.y - rope.ay) * 0.99);
      audio.thwip();
      if (hashRnd() < 0.34) addPopup(player.x, player.y - 22, 'THWIP!');
      for (var i = 0; i < 4; i++) {
        particles.push({
          x: rope.ax, y: rope.ay,
          vx: (Math.random() * 2 - 1) * 40, vy: Math.random() * 30,
          life: 0.35, col: P.web, sz: 1,
        });
      }
    }

    function onPointerDown(e) { e.preventDefault(); try { canvas.focus({ preventScroll: true }); } catch (err) {} press(); }
    function onPointerUp() { release(); }
    function isGameKey(e) {
      return e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Enter';
    }
    function onKeyDown(e) {
      if (!visible) return;
      // another game's canvas owns the keyboard right now
      var ae = document.activeElement;
      if (ae && ae.tagName === 'CANVAS' && ae !== canvas) return;
      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (state === 'playing' || state === 'paused') { e.preventDefault(); togglePause(); }
        return;
      }
      if (!isGameKey(e)) return;
      e.preventDefault();
      if (!e.repeat) press();
    }
    function onKeyUp(e) {
      if (!isGameKey(e)) return;
      var ae = document.activeElement;
      if (ae && ae.tagName === 'CANVAS' && ae !== canvas) return;
      release();
    }
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);

    var io = null;
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) visible = entries[i].isIntersecting;
      }, { threshold: 0.15 });
      io.observe(canvas);
    }

    /* ----- damage: shield absorbs one hit ----- */
    function hurt(reason, drone) {
      if (gameT < invulnUntil) return;
      if (shield) {
        shield = false;
        invulnUntil = gameT + 1.4;
        player.vy = -210;
        player.vx = Math.max(player.vx, 130);
        addPopup(player.x, player.y - 20, 'SHIELD!');
        audio.shieldHit();
        vibrate(30);
        if (!REDUCED) shake = 0.5;
        if (drone) { drone.dead = true; bonus += 10; burst(drone.x, droneY(drone), P.gold, 10); }
        burst(player.x, player.y, P.shield, 10);
        return;
      }
      die(reason);
    }

    function die(reason) {
      state = 'dead';
      deadAt = t;
      deadReason = reason;
      rope.on = false;
      if (!REDUCED) shake = 1;
      audio.crash();
      audio.over();
      vibrate(60);
      if (score > best) { best = score; newBest = true; store(BEST_KEY, String(best)); }
      for (var i = 0; i < 18; i++) {
        var a = Math.random() * 6.283, v = 40 + Math.random() * 120;
        particles.push({
          x: player.x, y: Math.min(player.y, VH - 4),
          vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40,
          life: 0.7, col: i % 3 === 0 ? P.web : P.red, sz: 2,
        });
      }
      syncPauseBtn();
    }

    function burst(x, y, col, n) {
      for (var j = 0; j < n; j++) {
        var a = j / n * 6.283;
        particles.push({
          x: x, y: y,
          vx: Math.cos(a) * 60, vy: Math.sin(a) * 60,
          life: 0.4, col: col, sz: 2,
        });
      }
    }

    function addPopup(x, y, s) { popups.push({ x: x, y: y, s: s, life: 1 }); }

    /* ----- physics ----- */
    function physics(dt) {
      player.vy += GRAVITY * dt;
      if (rope.on) player.vx += FWD_PULL * dt;
      var sp = Math.hypot(player.vx, player.vy);
      if (sp > MAX_SPEED) { player.vx *= MAX_SPEED / sp; player.vy *= MAX_SPEED / sp; }
      player.x += player.vx * dt;
      player.y += player.vy * dt;

      if (rope.on) {
        var dx = player.x - rope.ax, dy = player.y - rope.ay;
        var d = Math.hypot(dx, dy);
        if (d > rope.len && d > 0.0001) {
          var nx = dx / d, ny = dy / d;
          player.x = rope.ax + nx * rope.len;
          player.y = rope.ay + ny * rope.len;
          var vr = player.vx * nx + player.vy * ny;
          if (vr > 0) { player.vx -= vr * nx; player.vy -= vr * ny; }
        }
      }

      if (player.y < 4) { player.y = 4; if (player.vy < 0) player.vy = 0; }
      if (player.x > maxX) maxX = player.x;
      meters = Math.floor((maxX - startX) / 10);
      score = meters + bonus;

      // items: coins build combos, shields save you
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (it.taken) continue;
        var tdx = it.x - player.x, tdy = it.y - player.y;
        if (tdx * tdx + tdy * tdy < 144) {
          it.taken = true;
          if (it.type === 'shield') {
            shield = true;
            audio.shieldUp();
            addPopup(it.x, it.y - 8, 'SHIELD UP!');
            burst(it.x, it.y, P.shield, 8);
          } else {
            tokensGot++;
            combo = (gameT < comboEnd) ? combo + 1 : 1;
            comboEnd = gameT + COMBO_WINDOW;
            if (combo > bestCombo) bestCombo = combo;
            var mult = Math.min(5, combo);
            var pts = 25 * mult;
            bonus += pts;
            audio.pick();
            addPopup(it.x, it.y - 8, '+' + pts + (mult > 1 ? ' x' + mult : ''));
            burst(it.x, it.y, P.gold, 8);
          }
        }
      }

      // drones
      for (var dIdx = 0; dIdx < drones.length; dIdx++) {
        var dr = drones[dIdx];
        if (dr.dead) continue;
        if (dr.x < player.x - 40 || dr.x > player.x + 40) continue;
        var ddx2 = dr.x - player.x, ddy2 = droneY(dr) - player.y;
        if (ddx2 * ddx2 + ddy2 * ddy2 < 169) {
          hurt('SWATTED BY A DRONE', dr);
          if (state !== 'playing') return;
        }
      }

      // buildings
      for (var b = 0; b < buildings.length; b++) {
        var bl = buildings[b];
        if (bl.x > player.x + 40) break;
        var cx = clamp(player.x, bl.x, bl.x + bl.w);
        var cy = clamp(player.y, bl.top, VH);
        var ddx = player.x - cx, ddy = player.y - cy;
        if (ddx * ddx + ddy * ddy < PLAYER_R * PLAYER_R) {
          hurt('SPLAT!');
          if (state !== 'playing') return;
        }
      }
      if (player.y > VH + 26) {
        if (shield) {
          shield = false;
          invulnUntil = gameT + 1.4;
          player.y = VH - 30; player.vy = -340;
          addPopup(player.x, player.y - 20, 'WEB SAVE!');
          audio.shieldHit();
          burst(player.x, player.y, P.shield, 10);
        } else {
          die('THE VOID TOOK YOU');
          return;
        }
      }

      // speed trail
      if (!REDUCED && sp > 250 && Math.random() < 0.5) {
        particles.push({ x: player.x, y: player.y, vx: 0, vy: 0, life: 0.25, col: 'rgba(233,230,221,0.7)', sz: 1 });
      }
    }

    function fx(dt) {
      if (state === 'title') {
        camX += 8 * dt;
      } else {
        var target = player.x - 170;
        camX += (target - camX) * Math.min(1, 6 * dt);
      }
      ensureWorld(camX + VW + 260);
      shake = Math.max(0, shake - dt * 2.4);

      // district milestones
      if (state === 'playing' && meters >= nextMilestone) {
        banner = 'ENTERING ' + DISTRICTS[districtIdx % DISTRICTS.length];
        bannerUntil = gameT + 2.4;
        districtIdx++;
        nextMilestone += MILESTONE_M;
        bonus += 50;
        addPopup(player.x, player.y - 26, '+50');
        audio.milestone();
      }

      var rotTarget;
      if (rope.on) {
        rotTarget = Math.atan2(player.x - rope.ax, -(player.y - rope.ay)) * 0.8;
      } else {
        rotTarget = clamp(player.vy * 0.0011, -0.55, 0.85);
      }
      player.rot += (rotTarget - player.rot) * Math.min(1, 10 * dt);

      for (var i = particles.length - 1; i >= 0; i--) {
        var p = particles[i];
        p.life -= dt * 1.6;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        p.vy += 260 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
      for (var k = popups.length - 1; k >= 0; k--) {
        var pp = popups[k];
        pp.life -= dt * 0.9;
        pp.y -= 16 * dt;
        if (pp.life <= 0) popups.splice(k, 1);
      }
    }

    /* ----- rendering ----- */
    function text(c, s, x, y, size, color, align) {
      c.font = size + 'px "Press Start 2P", monospace';
      c.textAlign = align || 'left';
      c.textBaseline = 'top';
      var off = Math.max(1, Math.round(size / 8));
      c.fillStyle = 'rgba(7,7,11,0.9)';
      c.fillText(s, x + off, y + off);
      c.fillStyle = color;
      c.fillText(s, x, y);
    }

    function skyColors() {
      var seg = meters / MILESTONE_M;
      var i = Math.floor(seg) % SKY_PHASES.length;
      var n = (i + 1) % SKY_PHASES.length;
      var f = seg - Math.floor(seg);
      f = f * f * (3 - 2 * f);
      return [
        lerpColor(SKY_PHASES[i][0], SKY_PHASES[n][0], f),
        lerpColor(SKY_PHASES[i][1], SKY_PHASES[n][1], f),
      ];
    }

    function drawSky(c) {
      var sky = skyColors();
      var g = c.createLinearGradient(0, 0, 0, VH);
      g.addColorStop(0, sky[0]);
      g.addColorStop(1, sky[1]);
      c.fillStyle = g;
      c.fillRect(0, 0, VW, VH);
      // stars
      var W2 = VW * 2;
      for (var i = 0; i < 80; i++) {
        var sx = (hash(i * 1.31) * W2 - camX * 0.06) % W2;
        sx = ((sx % W2) + W2) % W2;
        if (sx >= VW) continue;
        var sy = hash(i * 7.7) * 150;
        var tw = 0.35 + 0.55 * Math.abs(Math.sin(t * 1.8 + i));
        c.globalAlpha = tw;
        c.fillStyle = P.star;
        c.fillRect(sx | 0, sy | 0, 1, 1);
      }
      c.globalAlpha = 1;
      // moon
      var mx = VW - 66, my = 46;
      c.fillStyle = P.moon;
      c.beginPath(); c.arc(mx, my, 21, 0, 6.283); c.fill();
      c.fillStyle = P.moonShade;
      c.beginPath(); c.arc(mx - 6, my + 3, 4, 0, 6.283); c.fill();
      c.beginPath(); c.arc(mx + 7, my - 6, 3, 0, 6.283); c.fill();
      c.beginPath(); c.arc(mx + 3, my + 9, 2, 0, 6.283); c.fill();
    }

    function drawSkyline(c, par, hMax, color, salt) {
      var S = 26;
      var first = Math.floor(camX * par / S) - 1;
      var count = Math.ceil(VW / S) + 2;
      c.fillStyle = color;
      for (var i = first; i < first + count; i++) {
        var h = 34 + hash(i * 3.7 + salt) * hMax;
        var x = i * S - camX * par;
        c.fillRect(Math.floor(x), Math.floor(VH - h), S + 1, Math.ceil(h));
        if (hash(i * 9.1 + salt) > 0.72) {
          c.fillRect(Math.floor(x + S / 2), Math.floor(VH - h - 6), 2, 6);
        }
      }
    }

    function drawBuildings(c) {
      for (var b = 0; b < buildings.length; b++) {
        var bl = buildings[b];
        var x = bl.x - camX;
        if (x + bl.w < -10 || x > VW + 10) continue;
        x = Math.floor(x);
        var top = Math.floor(bl.top);
        c.fillStyle = P.bld;
        c.fillRect(x, top, Math.ceil(bl.w), VH - top);
        c.fillStyle = P.bldEdge;
        c.fillRect(x, top, Math.ceil(bl.w), 2);
        for (var wx = 5; wx < bl.w - 7; wx += 9) {
          for (var wy = top + 7; wy < VH - 8; wy += 11) {
            var h2 = hash(bl.seed + wx * 7.3 + wy * 1.7);
            if (h2 < 0.4) {
              c.fillStyle = h2 < 0.13 ? P.win : P.winDim;
              c.fillRect(x + wx, wy, 4, 5);
            }
          }
        }
        if (hash(bl.seed * 1.7) > 0.72) {
          c.fillStyle = P.bldEdge;
          c.fillRect(Math.floor(x + bl.w / 2), top - 9, 2, 9);
          if (Math.sin(t * 4 + bl.seed) > 0) {
            c.fillStyle = P.red;
            c.fillRect(Math.floor(x + bl.w / 2), top - 11, 2, 2);
          }
        }
      }
    }

    function drawItems(c) {
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (it.taken) continue;
        var x = it.x - camX;
        if (x < -12 || x > VW + 12) continue;
        var bobY = Math.round(it.y + Math.sin(t * 2.4 + it.x) * 2);
        if (it.type === 'shield') {
          c.save();
          c.translate(Math.round(x), bobY);
          c.globalAlpha = 0.85 + 0.15 * Math.sin(t * 5);
          c.fillStyle = P.shield;
          c.beginPath(); c.arc(0, 0, 6, 0, 6.283); c.fill();
          c.fillStyle = P.ink;
          c.fillRect(-1, -3, 2, 6);
          c.fillRect(-3, -1, 6, 2);
          c.globalAlpha = 1;
          c.restore();
        } else {
          var spin = Math.sin(t * 5 + it.x * 0.05);
          c.save();
          c.translate(Math.round(x), bobY);
          c.scale(Math.max(0.25, Math.abs(spin)), 1);
          c.fillStyle = P.gold;
          c.beginPath();
          c.moveTo(0, -7); c.lineTo(2.4, -2.4); c.lineTo(7, 0); c.lineTo(2.4, 2.4);
          c.lineTo(0, 7); c.lineTo(-2.4, 2.4); c.lineTo(-7, 0); c.lineTo(-2.4, -2.4);
          c.closePath(); c.fill();
          c.fillStyle = P.ink;
          c.fillRect(-1, -1, 2, 2);
          c.restore();
        }
      }
    }

    function drawDrones(c) {
      for (var i = 0; i < drones.length; i++) {
        var dr = drones[i];
        if (dr.dead) continue;
        var x = Math.round(dr.x - camX);
        if (x < -16 || x > VW + 16) continue;
        var y = Math.round(droneY(dr));
        // rotors
        c.strokeStyle = P.droneRotor;
        c.lineWidth = 1;
        var rw = 3 + Math.abs(Math.sin(t * 30 + dr.seed)) * 3;
        c.beginPath(); c.moveTo(x - 6 - rw, y - 6); c.lineTo(x - 6 + rw, y - 6); c.stroke();
        c.beginPath(); c.moveTo(x + 6 - rw, y - 6); c.lineTo(x + 6 + rw, y - 6); c.stroke();
        // arms + body
        c.fillStyle = P.droneArm;
        c.fillRect(x - 8, y - 6, 3, 2); c.fillRect(x + 5, y - 6, 3, 2);
        c.fillStyle = P.droneBody;
        c.fillRect(x - 5, y - 4, 10, 7);
        c.fillStyle = P.droneTop;
        c.fillRect(x - 5, y - 4, 10, 2);
        // blinking eye
        c.fillStyle = Math.sin(t * 8 + dr.seed) > 0 ? '#ff3b41' : '#7d1014';
        c.fillRect(x - 1, y - 1, 3, 2);
      }
    }

    function limb(c, ax, ay, bx, by, cx2, cy2, c1, c2, w) {
      c.lineCap = 'round';
      c.lineWidth = w;
      c.strokeStyle = c1;
      c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
      c.strokeStyle = c2;
      c.beginPath(); c.moveTo(bx, by); c.lineTo(cx2, cy2); c.stroke();
    }

    function drawSpidey(c, x, y, rot, pose, tt) {
      c.save();
      c.translate(Math.round(x), Math.round(y));
      c.rotate(rot);
      var f = Math.sin(tt * 14) * 1.2;
      // legs: blue thigh, red boot
      if (pose === 'swing') {
        limb(c, 0, 2, -4, 6 + f * 0.4, -2, 10, P.blue, P.red, 2.5);
        limb(c, 1, 2, 5, 5 - f * 0.4, 8, 9, P.blue, P.red, 2.5);
      } else if (pose === 'fall') {
        limb(c, 0, 2, -5, 6, -8, 4 + f, P.blue, P.red, 2.5);
        limb(c, 1, 2, 5, 7, 9, 3 - f, P.blue, P.red, 2.5);
      } else { // hang
        limb(c, 0, 2, -2, 7, -2, 11, P.blue, P.red, 2.5);
        limb(c, 1, 2, 3, 7, 3, 11, P.blue, P.red, 2.5);
      }
      // torso
      c.fillStyle = P.red; c.fillRect(-3, -6, 7, 7);
      c.fillStyle = P.blue; c.fillRect(-3, 0, 7, 3);
      c.fillStyle = P.ink; c.fillRect(0, -4, 1, 3);
      // arms (all red)
      if (pose === 'swing') {
        limb(c, 2, -5, 5, -10, 7, -15, P.red, P.red, 2);
        limb(c, -2, -5, -5, -8, -4, -12, P.red, P.red, 2);
      } else if (pose === 'fall') {
        limb(c, 2, -5, 7, -7, 10, -10 + f, P.red, P.red, 2);
        limb(c, -2, -5, -7, -6, -10, -8 - f, P.red, P.red, 2);
      } else {
        limb(c, 2, -5, 3, -11, 3, -16, P.red, P.red, 2);
        limb(c, -2, -5, -3, -11, -3, -16, P.red, P.red, 2);
      }
      // head + big white eyes
      c.fillStyle = P.red; c.fillRect(-5, -16, 10, 9);
      c.fillStyle = P.darkRed; c.fillRect(-5, -8, 10, 1);
      c.fillStyle = P.eye;
      c.fillRect(-4, -13, 4, 4);
      c.fillRect(1, -13, 4, 4);
      c.restore();
    }

    function handPos() {
      var lx = 7, ly = -15;
      var cos = Math.cos(player.rot), sin = Math.sin(player.rot);
      return {
        x: player.x + lx * cos - ly * sin,
        y: player.y + lx * sin + ly * cos,
      };
    }

    function drawRope(c) {
      var h = handPos();
      c.strokeStyle = P.web;
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(h.x - camX, h.y);
      c.lineTo(rope.ax - camX, rope.ay);
      c.stroke();
      var ax = rope.ax - camX, ay = rope.ay;
      c.beginPath();
      c.moveTo(ax - 3, ay); c.lineTo(ax + 3, ay);
      c.moveTo(ax, ay - 3); c.lineTo(ax, ay + 3);
      c.moveTo(ax - 2, ay - 2); c.lineTo(ax + 2, ay + 2);
      c.moveTo(ax - 2, ay + 2); c.lineTo(ax + 2, ay - 2);
      c.stroke();
    }

    function drawPlayer(c) {
      var px = player.x - camX;
      if (shield) {
        c.strokeStyle = P.shield;
        c.globalAlpha = 0.45 + 0.3 * Math.sin(t * 6);
        c.lineWidth = 1.5;
        c.beginPath(); c.arc(Math.round(px), Math.round(player.y - 3), 13, 0, 6.283); c.stroke();
        c.globalAlpha = 1;
      }
      // blink while briefly invulnerable after a shield hit
      if (gameT < invulnUntil && Math.sin(t * 26) > 0.2) return;
      drawSpidey(c, px, player.y, player.rot, rope.on ? 'swing' : 'fall', t);
    }

    function drawParticles(c) {
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        c.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
        c.fillStyle = p.col;
        c.fillRect(Math.round(p.x - camX), Math.round(p.y), p.sz, p.sz);
      }
      c.globalAlpha = 1;
    }

    function drawPopups(c) {
      for (var i = 0; i < popups.length; i++) {
        var p = popups[i];
        c.globalAlpha = Math.max(0, Math.min(1, p.life * 1.6));
        text(c, p.s, Math.round(p.x - camX), Math.round(p.y), 8, P.gold, 'center');
      }
      c.globalAlpha = 1;
    }

    function drawHUD(c) {
      text(c, 'SCORE ' + pad(score, 5), 10, 10, 8, P.text);
      text(c, 'BEST ' + pad(best, 5), VW - 10, 10, 8, P.text, 'right');
      if (combo > 1 && gameT < comboEnd) {
        text(c, 'COMBO x' + Math.min(5, combo), 10, 24, 8, P.gold);
        var frac = clamp((comboEnd - gameT) / COMBO_WINDOW, 0, 1);
        c.fillStyle = P.gold;
        c.fillRect(10, 35, Math.round(56 * frac), 2);
      }
      if (shield) text(c, 'SHIELD', VW - 10, 24, 8, P.shield, 'right');
      if (gameT < bannerUntil && banner) {
        c.globalAlpha = clamp((bannerUntil - gameT) / 0.4, 0, 1);
        text(c, banner, VW / 2, 44, 8, P.gold, 'center');
        c.globalAlpha = 1;
      }
    }

    function blink(period, duty) { return (t % period) < period * duty; }

    function drawTitle(c) {
      var hx = VW * 0.78, hy = 120 + Math.sin(t * 1.4) * 5;
      c.strokeStyle = P.web; c.lineWidth = 1;
      c.beginPath(); c.moveTo(hx + 3, 0); c.lineTo(hx + 3, hy - 16); c.stroke();
      drawSpidey(c, hx, hy, Math.sin(t * 0.9) * 0.08, 'hang', t);

      var cx = VW / 2 - 40;
      text(c, '* ULTIMATE *', cx, 36, 8, P.gold, 'center');
      c.font = '24px "Press Start 2P", monospace';
      c.textAlign = 'center'; c.textBaseline = 'top';
      c.fillStyle = P.blue; c.fillText('SPIDEY', cx + 3, 57);
      c.fillStyle = P.red; c.fillText('SPIDEY', cx, 54);
      c.fillStyle = P.darkRed; c.fillText('SWING', cx + 3, 89);
      c.fillStyle = P.text; c.fillText('SWING', cx, 86);

      text(c, 'HOLD: WEB-SWING', cx, 132, 8, P.gold, 'center');
      text(c, 'RELEASE: LET GO + FLY', cx, 148, 8, P.gold, 'center');
      text(c, 'CHAIN ✦ · GRAB SHIELDS · DODGE DRONES', cx, 164, 8, P.text, 'center');
      if (best > 0) text(c, 'BEST ' + best, cx, 186, 8, P.text, 'center');
      if (blink(1.2, 0.65)) {
        text(c, TOUCH ? 'TOUCH AND HOLD TO START' : 'PRESS SPACE OR TAP TO START', cx, 210, 8, P.text, 'center');
      }
    }

    function drawPaused(c) {
      c.fillStyle = 'rgba(7,7,11,0.55)';
      c.fillRect(0, 0, VW, VH);
      text(c, 'PAUSED', VW / 2, 108, 16, P.text, 'center');
      if (blink(1.2, 0.65)) {
        text(c, TOUCH ? 'TAP TO RESUME' : 'PRESS P OR TAP TO RESUME', VW / 2, 140, 8, P.gold, 'center');
      }
    }

    function drawDead(c) {
      if (!REDUCED) {
        var fl = Math.max(0, 0.45 - (t - deadAt));
        if (fl > 0) {
          c.fillStyle = 'rgba(230,36,41,' + fl.toFixed(3) + ')';
          c.fillRect(0, 0, VW, VH);
        }
      }
      c.fillStyle = 'rgba(7,7,11,0.85)';
      c.fillRect(VW / 2 - 150, 58, 300, 148);
      c.strokeStyle = P.red; c.lineWidth = 2;
      c.strokeRect(VW / 2 - 150, 58, 300, 148);

      text(c, 'GAME OVER', VW / 2, 72, 16, P.red, 'center');
      text(c, deadReason, VW / 2, 98, 8, P.gold, 'center');
      text(c, 'SCORE ' + score + '  ·  ' + meters + 'm', VW / 2, 120, 8, P.text, 'center');
      text(c, 'TOKENS ' + tokensGot + '  ·  COMBO x' + Math.min(5, Math.max(1, bestCombo)), VW / 2, 136, 8, P.text, 'center');
      if (newBest) {
        if (blink(0.6, 0.6)) text(c, 'NEW BEST!', VW / 2, 154, 8, P.gold, 'center');
      } else {
        text(c, 'BEST ' + best, VW / 2, 154, 8, P.text, 'center');
      }
      if (t - deadAt > 0.6 && blink(1.2, 0.65)) {
        text(c, 'TAP TO SWING AGAIN', VW / 2, 180, 8, P.text, 'center');
      }
    }

    function render() {
      var c = ctx;
      var sx = 0, sy = 0;
      if (shake > 0) {
        sx = Math.round((Math.random() * 2 - 1) * shake * 4);
        sy = Math.round((Math.random() * 2 - 1) * shake * 4);
      }
      c.save();
      c.translate(sx, sy);
      drawSky(c);
      drawSkyline(c, 0.2, 95, P.far, 17.3);
      drawSkyline(c, 0.45, 62, P.mid, 51.9);
      drawBuildings(c);
      drawItems(c);
      drawDrones(c);
      drawParticles(c);
      if (state !== 'title') {
        if (rope.on) drawRope(c);
        drawPlayer(c);
      }
      drawPopups(c);
      if (state !== 'title') drawHUD(c);
      if (state === 'title') drawTitle(c);
      if (state === 'paused') drawPaused(c);
      if (state === 'dead') drawDead(c);
      c.restore();
    }

    /* ----- main loop ----- */
    function frameTick(ts) {
      if (destroyed) return;
      raf = requestAnimationFrame(frameTick);
      // auto-pause a live run when scrolled away or tab hidden
      if (state === 'playing' && (document.hidden || !visible)) {
        state = 'paused';
        syncPauseBtn();
      }
      if (!visible || document.hidden) { lastTs = ts; return; }
      var dt = Math.min(0.05, (ts - lastTs) / 1000 || 0);
      lastTs = ts;
      t += dt;
      if (state === 'playing') gameT += dt;
      acc += dt;
      var step = 1 / 120;
      while (acc >= step) {
        if (state === 'playing') physics(step);
        acc -= step;
      }
      fx(dt);
      render();
    }

    reset();
    state = 'title';
    raf = requestAnimationFrame(frameTick);

    var api = {
      destroy: function () {
        destroyed = true;
        cancelAnimationFrame(raf);
        canvas.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        if (io) io.disconnect();
        if (frame.parentNode) frame.parentNode.removeChild(frame);
      },
      // debug/testing hooks
      press: press,
      release: release,
      togglePause: togglePause,
      warp: function (m) {
        player.x += m * 10;
        maxX = Math.max(maxX, player.x);
        player.y = 110; player.vx = 160; player.vy = 0;
        rope.on = false;
        camX = player.x - 170;
        ensureWorld(camX + VW + 260);
      },
      getState: function () {
        return {
          state: state, score: score, best: best, meters: meters,
          x: player.x, y: player.y, ropeOn: rope.on,
          shield: shield, combo: combo, tokens: tokensGot,
          drones: drones.length,
        };
      },
    };
    window.__spideySwing = api;
    return api;
  }

  /* ---------------- React wrapper for the dc-runtime ---------------- */
  function SpideyGame() {
    var hostRef = React.useRef(null);
    React.useEffect(function () {
      var game = createGame(hostRef.current);
      return function () { game.destroy(); };
    }, []);
    return React.createElement('div', { ref: hostRef, style: { width: '100%' } });
  }

  window.SpideyGame = SpideyGame;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports.SpideyGame = SpideyGame;
  }
})();

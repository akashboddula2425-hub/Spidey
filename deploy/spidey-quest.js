/* ============================================================
   SPIDEY QUEST — a retro side-scrolling platformer.
   Run, jump, and THWIP webs at enemies across 3 rooftop levels.
   Mounted by the dc-runtime with:
   <x-import component-from-global-scope="SpideyQuest" from="./spidey-quest.js">

   Controls (click/tap the game first to give it keyboard focus):
   ← → / A D move · SPACE / W / ↑ jump · X / J shoot web · P pause.
   On touch devices an on-screen pad appears automatically.
   ============================================================ */
(function () {
  'use strict';

  var VW = 480, VH = 270;
  var T = 16, ROWS = 17;
  var GRAVITY = 900;
  var RUN_MAX = 130, RUN_ACC = 900, FRICTION = 800, AIR_FRICTION = 160;
  var JUMP_V = -330, JUMP_CUT = -120;
  var COYOTE = 0.09, JUMP_BUFFER = 0.12;
  var SHOT_SPEED = 300, SHOT_RANGE = 230, SHOT_COOLDOWN = 0.32;
  var PW = 10, PH = 16;               // player hitbox
  var BEST_KEY = 'spideyQuest.best';
  var MUTE_KEY = 'spideySwing.muted'; // shared SFX preference with Spidey Swing

  var SKY_PHASES = [
    ['#07070f', '#1a1a33'],
    ['#10081f', '#2c1a4d'],
    ['#1c0f2a', '#5a2a4a'],
  ];

  var P = {
    star: '#cfd6ff', moon: '#f2efe9', moonShade: '#c9c4b4',
    far: '#131326', mid: '#1b1b35',
    tile: '#1d1d36', tileEdge: '#36365e', tileLine: '#2a2a4a',
    plat: '#36365e', platUnder: '#23233f',
    red: '#e62429', darkRed: '#8f1116', blue: '#2e67d1',
    eye: '#f2efe9', web: '#e9e6dd', ink: '#07070b', text: '#f2efe9',
    gold: '#ffd76a', heart: '#e62429', heartOff: '#3a3a4d',
    gobBody: '#4f9e3f', gobDark: '#2e6b26', gobEye: '#ff3b41',
    droneBody: '#3a3f55', droneTop: '#565d7a', droneArm: '#6a7088', droneRotor: '#aab0c4',
  };

  var REDUCED = false, TOUCH = false;
  try {
    REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    TOUCH = window.matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints || 0) > 0 || ('ontouchstart' in window);
  } catch (e) {}

  function hash(n) { var s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function pad(n, w) { var s = String(Math.max(0, Math.floor(n))); while (s.length < w) s = '0' + s; return s; }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

  /* ---------------- chiptune SFX ---------------- */
  function makeAudio() {
    var actx = null;
    var muted = load(MUTE_KEY) === '1';
    function ac() {
      if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) actx = new AC(); }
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
      jump: function () { tone('square', 240, 540, 0.1, 0.08); },
      thwip: function () { tone('square', 420, 1700, 0.08, 0.09); },
      pop: function () { noise(0.12, 0.18, 1600); tone('square', 700, 1400, 0.08, 0.08); },
      coin: function () { tone('square', 880, 1318, 0.07, 0.09); tone('square', 1318, 1760, 0.08, 0.07, 0.07); },
      hurt: function () { noise(0.16, 0.2, 800); tone('sawtooth', 300, 70, 0.28, 0.13); },
      checkpoint: function () { tone('triangle', 523, 1046, 0.14, 0.1); },
      clear: function () {
        tone('square', 523, 523, 0.1, 0.09);
        tone('square', 659, 659, 0.1, 0.09, 0.11);
        tone('square', 784, 784, 0.1, 0.09, 0.22);
        tone('square', 1046, 1046, 0.22, 0.09, 0.33);
      },
      win: function () {
        var notes = [523, 659, 784, 880, 1046];
        for (var i = 0; i < notes.length; i++) tone('square', notes[i], notes[i], 0.14, 0.09, i * 0.12);
      },
      over: function () {
        tone('square', 392, 392, 0.12, 0.09, 0.05);
        tone('square', 311, 311, 0.12, 0.09, 0.2);
        tone('square', 233, 233, 0.3, 0.09, 0.35);
      },
      pauseBlip: function () { tone('square', 440, 220, 0.08, 0.07); },
    };
  }

  /* ---------------- level construction ---------------- */
  function makeLevel(name, sky, w, build) {
    var solid = new Uint8Array(w * ROWS);   // 0 empty, 1 solid, 2 one-way
    var lvl = {
      name: name, sky: sky, w: w, solid: solid,
      coins: [], walkerCols: [], droneSpots: [], checkCols: [],
      goalCol: w - 4, startCol: 3,
    };
    function set(x, y, v) { if (x >= 0 && x < w && y >= 0 && y < ROWS) solid[y * w + x] = v; }
    var b = {
      ground: function (x0, x1, top) {
        if (top == null) top = 15;
        for (var x = x0; x <= x1; x++) for (var y = top; y < ROWS; y++) set(x, y, 1);
      },
      box: function (x, y) { set(x, y, 1); },
      stack: function (x, h) { for (var i = 0; i < h; i++) set(x, 14 - i, 1); },
      plat: function (x0, x1, y) { for (var x = x0; x <= x1; x++) set(x, y, 2); },
      coin: function (x, y) { lvl.coins.push({ x: x * T + 8, y: y * T + 8, got: false }); },
      coinRow: function (x0, x1, y) { for (var x = x0; x <= x1; x++) b.coin(x, y); },
      walker: function (x) { lvl.walkerCols.push(x); },
      drone: function (x, y) { lvl.droneSpots.push({ x: x, y: y }); },
      check: function (x) { lvl.checkCols.push(x); },
      goal: function (x) { lvl.goalCol = x; },
      start: function (x) { lvl.startCol = x; },
    };
    build(b);
    return lvl;
  }

  var LEVELS = [
    makeLevel('ROOFTOP RUN', 0, 120, function (b) {
      b.ground(0, 19); b.ground(23, 38); b.ground(42, 78); b.ground(83, 119);
      b.start(3);
      b.coinRow(8, 11, 12);
      b.plat(14, 17, 11); b.coinRow(14, 17, 9);
      b.walker(17);
      b.walker(28);
      b.plat(30, 33, 10); b.coinRow(30, 33, 8);
      b.drone(36, 7);
      b.stack(50, 1); b.stack(51, 1); b.stack(54, 2); b.stack(55, 2);
      b.coin(50, 12); b.coin(54, 11);
      b.walker(47);
      b.check(60);
      b.plat(64, 66, 11); b.plat(68, 70, 9); b.coinRow(68, 70, 7);
      b.walker(74);
      b.coinRow(74, 76, 13);
      b.plat(80, 81, 11);
      b.walker(88); b.walker(94);
      b.plat(90, 93, 11); b.coinRow(90, 93, 9);
      b.drone(101, 8);
      b.coinRow(103, 106, 12);
      b.goal(113);
    }),
    makeLevel('DRONE ALLEY', 1, 132, function (b) {
      b.ground(0, 15); b.ground(20, 33); b.ground(38, 52); b.ground(57, 73); b.ground(79, 95); b.ground(100, 131);
      b.start(3);
      b.plat(8, 10, 11); b.coinRow(8, 10, 9);
      b.walker(12);
      b.drone(17, 9);
      b.plat(24, 26, 10); b.coinRow(24, 26, 8);
      b.walker(22); b.walker(30);
      b.drone(35, 8);
      b.plat(42, 44, 11); b.plat(46, 48, 9); b.coinRow(46, 48, 7);
      b.walker(45);
      b.check(58);
      b.walker(61); b.walker(67);
      b.drone(63, 8); b.drone(70, 9);
      b.coinRow(60, 64, 12);
      b.plat(75, 76, 11);
      b.plat(84, 86, 10); b.coinRow(84, 86, 8);
      b.walker(82); b.walker(90);
      b.drone(88, 6);
      b.coinRow(102, 105, 13);
      b.walker(105); b.walker(111);
      b.drone(108, 8); b.drone(114, 9);
      b.plat(116, 118, 11); b.coinRow(116, 118, 9);
      b.goal(126);
    }),
    makeLevel('GOBLIN HEIGHTS', 2, 140, function (b) {
      b.ground(0, 11); b.ground(16, 27); b.ground(32, 45); b.ground(51, 69); b.ground(74, 89); b.ground(95, 112); b.ground(117, 139);
      b.start(3);
      b.coinRow(6, 9, 12);
      b.walker(9);
      b.plat(13, 14, 11);
      b.drone(13, 8);
      b.walker(20); b.walker(25);
      b.plat(22, 24, 10); b.coinRow(22, 24, 8);
      b.drone(29, 9);
      b.plat(29, 30, 12);
      b.walker(36); b.walker(42);
      b.plat(36, 38, 10); b.coinRow(36, 38, 8);
      b.drone(40, 6);
      b.plat(48, 48, 11);
      b.check(52);
      b.stack(56, 1); b.stack(57, 1); b.stack(58, 2); b.stack(59, 2); b.stack(60, 3); b.stack(61, 3);
      b.coin(56, 12); b.coin(58, 11); b.coin(60, 10);
      b.walker(65);
      b.drone(64, 7); b.drone(68, 9);
      b.plat(71, 72, 11);
      b.walker(78); b.walker(84);
      b.plat(78, 80, 10); b.coinRow(78, 80, 8);
      b.drone(82, 6); b.drone(87, 8);
      b.plat(92, 92, 11);
      b.check(96);
      b.walker(99); b.walker(104); b.walker(109);
      b.drone(101, 8); b.drone(106, 6); b.drone(111, 9);
      b.plat(102, 104, 10); b.coinRow(102, 104, 8);
      b.plat(114, 115, 11);
      b.coinRow(120, 124, 12);
      b.walker(123); b.walker(128);
      b.drone(126, 7);
      b.goal(134);
    }),
  ];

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
      'Spidey Quest — retro platformer. Arrow keys or A and D to move, space to jump, X to shoot webs at enemies. ' +
      'Click or tap the game first to focus it. On touch screens an on-screen pad is shown.');
    var scan = document.createElement('div');
    scan.style.cssText =
      'position:absolute;inset:0;pointer-events:none;border-radius:10px;' +
      'background:repeating-linear-gradient(0deg,rgba(7,7,11,0.22) 0 1px,rgba(7,7,11,0) 1px 3px);' +
      'box-shadow:inset 0 0 80px rgba(0,0,0,0.55);';
    var btnCss =
      'position:absolute;z-index:3;background:rgba(7,7,11,0.65);' +
      'border:1px solid rgba(242,239,233,0.3);color:#f2efe9;border-radius:6px;' +
      'font:11px monospace;letter-spacing:1px;padding:6px 9px;cursor:pointer;' +
      '-webkit-tap-highlight-color:transparent;';
    var muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.style.cssText = btnCss + 'top:10px;right:10px;';
    var pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.style.cssText = btnCss + 'top:10px;right:86px;';
    pauseBtn.setAttribute('aria-label', 'Pause or resume the game');
    frame.appendChild(canvas);
    frame.appendChild(scan);
    frame.appendChild(muteBtn);
    frame.appendChild(pauseBtn);

    /* on-screen pad for touch devices */
    var input = { left: false, right: false, jump: false, shoot: false };
    var BASE_BG = 'rgba(7,7,11,0.5)', ACTIVE_BG = 'rgba(230,36,41,0.65)';
    function padBtn(label, left, right, prop) {
      var el = document.createElement('button');
      el.type = 'button';
      el.textContent = label;
      el.setAttribute('aria-label', prop);
      el.style.cssText =
        'position:absolute;bottom:14px;z-index:5;width:58px;height:58px;border-radius:50%;' +
        (left != null ? 'left:' + left + 'px;' : 'right:' + right + 'px;') +
        'background:' + BASE_BG + ';border:1.5px solid rgba(242,239,233,0.6);color:#f2efe9;' +
        'font:21px monospace;display:flex;align-items:center;justify-content:center;line-height:1;' +
        'cursor:pointer;touch-action:none;-webkit-tap-highlight-color:transparent;user-select:none;' +
        'box-shadow:0 2px 10px rgba(0,0,0,0.55);';
      function down(e) { e.preventDefault(); input[prop] = true; if (prop === 'jump') jumpPressed(); el.style.background = ACTIVE_BG; ensureFocus(); press(); }
      function up(e) { if (e) e.preventDefault(); input[prop] = false; el.style.background = BASE_BG; }
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
      frame.appendChild(el);
      return el;
    }
    var touchPadBuilt = false;
    function buildTouchPad() {
      if (touchPadBuilt) return;
      touchPadBuilt = true;
      padBtn('◀', 14, null, 'left');
      padBtn('▶', 84, null, 'right');
      padBtn('🕸', null, 84, 'shoot');
      padBtn('▲', null, 14, 'jump');
    }
    if (TOUCH) buildTouchPad();
    // bulletproof: the moment the device actually receives a touch, ensure the pad exists
    frame.addEventListener('touchstart', function () { buildTouchPad(); }, { passive: true });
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
    var state = 'title';   // title | intro | playing | paused | clear | over | win
    var t = 0, gameT = 0, stateAt = 0, lastTs = 0, acc = 0, raf = 0;
    var visible = true, destroyed = false;
    var levelIdx = 0, lvl = null;
    var player = {
      x: 0, y: 0, vx: 0, vy: 0, face: 1, onGround: false,
      coyote: 0, jumpBuf: 0, shootCd: 0, shootAnim: 0, invuln: 0, runPhase: 0,
    };
    var enemies = [], shots = [], checks = [], particles = [], popups = [];
    var coins = [];
    var camX = 0, shake = 0;
    var hearts = 3, score = 0;
    var best = parseInt(load(BEST_KEY) || '0', 10) || 0;
    var newBest = false;
    var respawnX = 0, respawnY = 0;
    var goalX = 0, goalY = 0;

    function syncPauseBtn() { pauseBtn.textContent = state === 'paused' ? '▶' : '❚❚'; }
    syncPauseBtn();
    pauseBtn.addEventListener('click', function () { togglePause(); pauseBtn.blur(); });

    function tileAt(px, py) {
      var tx = Math.floor(px / T), ty = Math.floor(py / T);
      if (tx < 0 || tx >= lvl.w) return 1;        // level edges are walls
      if (ty < 0) return 0;
      if (ty >= ROWS) return 0;
      return lvl.solid[ty * lvl.w + tx];
    }
    function floorRowAt(col) {
      for (var y = 0; y < ROWS; y++) if (lvl.solid[y * lvl.w + col]) return y;
      return 15;
    }

    function setState(s) { state = s; stateAt = t; syncPauseBtn(); }

    function loadLevel(idx) {
      levelIdx = idx;
      lvl = LEVELS[idx];
      enemies = []; shots = []; checks = []; particles = []; popups = [];
      coins = lvl.coins.map(function (c) { return { x: c.x, y: c.y, got: false }; });
      var i;
      for (i = 0; i < lvl.walkerCols.length; i++) {
        var col = lvl.walkerCols[i];
        var fy = floorRowAt(col);
        enemies.push({ type: 'walk', x: col * T + 8, y: fy * T, dir: -1, wrapT: 0, dead: false, seed: i * 3.7 });
      }
      for (i = 0; i < lvl.droneSpots.length; i++) {
        var d = lvl.droneSpots[i];
        enemies.push({ type: 'drone', x: d.x * T + 8, y: d.y * T + 8, ax: d.x * T + 8, dir: 1, wrapT: 0, dead: false, seed: i * 5.1 });
      }
      for (i = 0; i < lvl.checkCols.length; i++) {
        var cc = lvl.checkCols[i];
        checks.push({ x: cc * T + 8, y: floorRowAt(cc) * T, active: false });
      }
      goalX = lvl.goalCol * T + 8;
      goalY = floorRowAt(lvl.goalCol) * T;
      respawnX = lvl.startCol * T + 8;
      respawnY = floorRowAt(lvl.startCol) * T - PH / 2 - 1;
      placePlayer();
      camX = clamp(player.x - 200, 0, lvl.w * T - VW);
    }
    function placePlayer() {
      player.x = respawnX; player.y = respawnY;
      player.vx = 0; player.vy = 0; player.face = 1;
      player.onGround = false; player.coyote = 0; player.jumpBuf = 0;
      player.shootCd = 0; player.shootAnim = 0;
    }
    function startRun() {
      hearts = 3; score = 0; newBest = false;
      loadLevel(0);
      setState('intro');
    }

    /* ----- input ----- */
    function togglePause() {
      if (state === 'playing') { setState('paused'); audio.pauseBlip(); }
      else if (state === 'paused') { setState('playing'); audio.pauseBlip(); }
    }
    function ensureFocus() { try { canvas.focus({ preventScroll: true }); } catch (e) {} }
    function press() {
      audio.unlock();
      if (state === 'title') { startRun(); return; }
      if (state === 'paused') { setState('playing'); return; }
      if (state === 'over' || state === 'win') {
        if (t - stateAt > 0.8) setState('title');
        return;
      }
    }
    function jumpPressed() { player.jumpBuf = JUMP_BUFFER; }

    function onPointerDown(e) {
      e.preventDefault();
      ensureFocus();
      press();
      if (state === 'playing' && !TOUCH) jumpPressed(); // desktop click = jump too
    }
    canvas.addEventListener('pointerdown', onPointerDown);

    function hasFocus() { return document.activeElement === canvas; }
    function onKeyDown(e) {
      if (!visible || !hasFocus()) return;
      var c = e.code;
      if (c === 'KeyP' || c === 'Escape') {
        if (state === 'playing' || state === 'paused') { e.preventDefault(); togglePause(); }
        return;
      }
      var handled = true;
      if (c === 'ArrowLeft' || c === 'KeyA') input.left = true;
      else if (c === 'ArrowRight' || c === 'KeyD') input.right = true;
      else if (c === 'Space' || c === 'ArrowUp' || c === 'KeyW') {
        input.jump = true;
        if (!e.repeat) { jumpPressed(); press(); }
      } else if (c === 'KeyX' || c === 'KeyJ' || c === 'KeyK') {
        input.shoot = true;
        if (!e.repeat) press();
      } else if (c === 'Enter') {
        if (!e.repeat) press();
      } else handled = false;
      if (handled) e.preventDefault();
    }
    function onKeyUp(e) {
      var c = e.code;
      if (c === 'ArrowLeft' || c === 'KeyA') input.left = false;
      else if (c === 'ArrowRight' || c === 'KeyD') input.right = false;
      else if (c === 'Space' || c === 'ArrowUp' || c === 'KeyW') {
        input.jump = false;
        if (player.vy < JUMP_CUT) player.vy = JUMP_CUT; // variable jump height
      } else if (c === 'KeyX' || c === 'KeyJ' || c === 'KeyK') input.shoot = false;
    }
    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);

    var io = null;
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) visible = entries[i].isIntersecting;
      }, { threshold: 0.15 });
      io.observe(canvas);
    }

    /* ----- combat / damage ----- */
    function addPopup(x, y, s) { popups.push({ x: x, y: y, s: s, life: 1 }); }
    function burst(x, y, col, n) {
      for (var j = 0; j < n; j++) {
        var a = j / n * 6.283;
        particles.push({ x: x, y: y, vx: Math.cos(a) * 70, vy: Math.sin(a) * 70 - 20, life: 0.45, col: col, sz: 2 });
      }
    }
    function killEnemy(en, pts) {
      en.dead = true;
      score += pts;
      addPopup(en.x, en.y - 14, '+' + pts);
      burst(en.x, en.y - 6, en.type === 'drone' ? P.droneRotor : P.gobBody, 10);
      audio.pop();
    }
    function hurtPlayer(fromX) {
      if (player.invuln > 0) return;
      hearts--;
      audio.hurt();
      vibrate(40);
      if (!REDUCED) shake = 0.7;
      burst(player.x, player.y, P.red, 10);
      if (hearts <= 0) {
        if (score > best) { best = score; newBest = true; store(BEST_KEY, String(best)); }
        audio.over();
        setState('over');
        return;
      }
      player.invuln = 1.8;
      player.vy = -180;
      player.vx = (player.x < fromX ? -1 : 1) * 130;
    }
    function pitFall() {
      hearts--;
      audio.hurt();
      vibrate(40);
      if (!REDUCED) shake = 0.7;
      if (hearts <= 0) {
        if (score > best) { best = score; newBest = true; store(BEST_KEY, String(best)); }
        audio.over();
        setState('over');
        return;
      }
      placePlayer();
      player.invuln = 2;
      camX = clamp(player.x - 200, 0, lvl.w * T - VW);
    }

    /* ----- physics ----- */
    function physics(dt) {
      gameT += dt;
      player.coyote -= dt; player.jumpBuf -= dt;
      player.shootCd -= dt; player.shootAnim -= dt;
      if (player.invuln > 0) player.invuln -= dt;

      // run
      var want = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      if (want !== 0) {
        player.vx += want * RUN_ACC * dt;
        player.face = want;
        player.runPhase += dt * 11;
      } else {
        var fr = (player.onGround ? FRICTION : AIR_FRICTION) * dt;
        if (player.vx > fr) player.vx -= fr;
        else if (player.vx < -fr) player.vx += fr;
        else player.vx = 0;
      }
      player.vx = clamp(player.vx, -RUN_MAX, RUN_MAX);

      // jump
      if (player.jumpBuf > 0 && (player.onGround || player.coyote > 0)) {
        player.vy = JUMP_V;
        player.onGround = false;
        player.coyote = 0;
        player.jumpBuf = 0;
        audio.jump();
      }
      player.vy += GRAVITY * dt;
      if (player.vy > 430) player.vy = 430;

      // horizontal move + collide
      var nx = player.x + player.vx * dt;
      var hw = PW / 2, hh = PH / 2;
      var dir = player.vx > 0 ? 1 : -1;
      if (player.vx !== 0) {
        var edge = nx + dir * hw;
        var hitWall = false;
        for (var yy = player.y - hh + 2; yy <= player.y + hh - 2; yy += 6) {
          if (tileAt(edge, yy) === 1) { hitWall = true; break; }
        }
        if (hitWall) {
          nx = (Math.floor(edge / T) + (dir > 0 ? 0 : 1)) * T - dir * hw - dir * 0.01;
          player.vx = 0;
        }
      }
      player.x = nx;

      // vertical move + collide
      var prevBottom = player.y + hh;
      var ny = player.y + player.vy * dt;
      player.onGround = false;
      if (player.vy >= 0) {
        var bottom = ny + hh;
        var landed = false, landY = 0;
        for (var xx = player.x - hw + 1; xx <= player.x + hw - 1; xx += 4) {
          var tv = tileAt(xx, bottom);
          if (tv === 1 || (tv === 2 && prevBottom <= Math.floor(bottom / T) * T + 0.5)) {
            landed = true;
            landY = Math.floor(bottom / T) * T - hh - 0.01;
            break;
          }
        }
        if (landed) {
          ny = landY;
          player.vy = 0;
          player.onGround = true;
          player.coyote = COYOTE;
        }
      } else {
        var top = ny - hh;
        for (var xx2 = player.x - hw + 1; xx2 <= player.x + hw - 1; xx2 += 4) {
          if (tileAt(xx2, top) === 1) {
            ny = (Math.floor(top / T) + 1) * T + hh + 0.01;
            player.vy = 0;
            break;
          }
        }
      }
      player.y = ny;

      // shoot webs
      if (input.shoot && player.shootCd <= 0) {
        player.shootCd = SHOT_COOLDOWN;
        player.shootAnim = 0.18;
        shots.push({ x: player.x + player.face * 8, y: player.y - 3, vx: player.face * SHOT_SPEED, dist: 0 });
        audio.thwip();
      }

      // projectiles
      for (var s = shots.length - 1; s >= 0; s--) {
        var sh = shots[s];
        var step = sh.vx * dt;
        sh.x += step;
        sh.dist += Math.abs(step);
        var gone = sh.dist > SHOT_RANGE || tileAt(sh.x, sh.y) === 1;
        if (!gone) {
          for (var e2 = 0; e2 < enemies.length; e2++) {
            var en2 = enemies[e2];
            if (en2.dead || en2.wrapT > 0) continue;
            var ex = sh.x - en2.x, ey = sh.y - (en2.y - (en2.type === 'walk' ? 6 : 0));
            if (ex * ex + ey * ey < 100) {
              en2.wrapT = 0.55;       // cocooned, then pops
              gone = true;
              burst(sh.x, sh.y, P.web, 6);
              break;
            }
          }
        }
        if (gone) {
          if (sh.dist <= SHOT_RANGE) burst(sh.x, sh.y, P.web, 4);
          shots.splice(s, 1);
        }
      }

      // enemies
      for (var e = 0; e < enemies.length; e++) {
        var en = enemies[e];
        if (en.dead) continue;
        if (en.wrapT > 0) {
          en.wrapT -= dt;
          if (en.wrapT <= 0) killEnemy(en, 100);
          continue;
        }
        if (en.type === 'walk') {
          var spd = 28;
          var frontX = en.x + en.dir * 7;
          var wallAhead = tileAt(frontX + en.dir * 2, en.y - 6) === 1;
          var floorAhead = tileAt(frontX, en.y + 4) !== 0;
          if (wallAhead || !floorAhead) en.dir = -en.dir;
          en.x += en.dir * spd * dt;
        } else {
          en.x = en.ax + Math.sin(gameT * 1.1 + en.seed) * 26;
          en.y += Math.sin(gameT * 2.4 + en.seed * 2) * 5 * dt;
        }
        // touch player?
        var pdx = player.x - en.x;
        var pdy = player.y - (en.y - (en.type === 'walk' ? 6 : 0));
        var rr = en.type === 'walk' ? 11 : 12;
        if (pdx * pdx + pdy * pdy < (rr + 4) * (rr + 4)) {
          // stomp: falling onto the enemy from above
          if (player.vy > 60 && player.y < en.y - 4) {
            killEnemy(en, 100);
            player.vy = -200;
            player.jumpBuf = 0;
          } else {
            hurtPlayer(en.x);
            if (state !== 'playing') return;
          }
        }
      }

      // coins
      for (var c2 = 0; c2 < coins.length; c2++) {
        var co = coins[c2];
        if (co.got) continue;
        var cdx = co.x - player.x, cdy = co.y - player.y;
        if (cdx * cdx + cdy * cdy < 144) {
          co.got = true;
          score += 25;
          audio.coin();
          addPopup(co.x, co.y - 8, '+25');
          burst(co.x, co.y, P.gold, 6);
        }
      }

      // checkpoints
      for (var c3 = 0; c3 < checks.length; c3++) {
        var ck = checks[c3];
        if (!ck.active && Math.abs(ck.x - player.x) < 10 && Math.abs(ck.y - player.y) < 30) {
          ck.active = true;
          respawnX = ck.x; respawnY = ck.y - PH / 2 - 1;
          audio.checkpoint();
          addPopup(ck.x, ck.y - 40, 'CHECKPOINT!');
        }
      }

      // goal
      if (Math.abs(goalX - player.x) < 10 && player.y > goalY - 80) {
        score += 500;
        audio.clear();
        burst(goalX, goalY - 40, P.gold, 14);
        burst(goalX, goalY - 20, P.red, 14);
        setState('clear');
        return;
      }

      // pit
      if (player.y > ROWS * T + 24) { pitFall(); return; }
    }

    function fx(dt) {
      if (lvl) {
        var target = clamp(player.x - 200, 0, lvl.w * T - VW);
        camX += (target - camX) * Math.min(1, 8 * dt);
      }
      shake = Math.max(0, shake - dt * 2.4);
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
      // state timers
      if (state === 'intro' && t - stateAt > 1.5) setState('playing');
      if (state === 'clear' && t - stateAt > 2.2) {
        if (levelIdx + 1 < LEVELS.length) { loadLevel(levelIdx + 1); setState('intro'); }
        else {
          score += hearts * 100;
          if (score > best) { best = score; newBest = true; store(BEST_KEY, String(best)); }
          audio.win();
          setState('win');
        }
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
    function blink(period, duty) { return (t % period) < period * duty; }

    function drawSky(c) {
      var ph = SKY_PHASES[lvl ? lvl.sky : 0];
      var g = c.createLinearGradient(0, 0, 0, VH);
      g.addColorStop(0, ph[0]); g.addColorStop(1, ph[1]);
      c.fillStyle = g;
      c.fillRect(0, 0, VW, VH);
      var W2 = VW * 2;
      for (var i = 0; i < 70; i++) {
        var sx = (hash(i * 1.31) * W2 - camX * 0.06) % W2;
        sx = ((sx % W2) + W2) % W2;
        if (sx >= VW) continue;
        c.globalAlpha = 0.35 + 0.55 * Math.abs(Math.sin(t * 1.8 + i));
        c.fillStyle = P.star;
        c.fillRect(sx | 0, (hash(i * 7.7) * 130) | 0, 1, 1);
      }
      c.globalAlpha = 1;
      c.fillStyle = P.moon;
      c.beginPath(); c.arc(VW - 60, 40, 17, 0, 6.283); c.fill();
      c.fillStyle = P.moonShade;
      c.beginPath(); c.arc(VW - 65, 43, 3, 0, 6.283); c.fill();
      c.beginPath(); c.arc(VW - 55, 35, 2.4, 0, 6.283); c.fill();
    }
    function drawSkyline(c, par, hMax, color, salt) {
      var S = 26;
      var first = Math.floor(camX * par / S) - 1;
      var count = Math.ceil(VW / S) + 2;
      c.fillStyle = color;
      for (var i = first; i < first + count; i++) {
        var h = 30 + hash(i * 3.7 + salt) * hMax;
        c.fillRect(Math.floor(i * S - camX * par), Math.floor(VH - h), S + 1, Math.ceil(h));
      }
    }

    function drawTiles(c) {
      var x0 = Math.floor(camX / T) - 1, x1 = Math.ceil((camX + VW) / T) + 1;
      for (var x = x0; x <= x1; x++) {
        if (x < 0 || x >= lvl.w) continue;
        for (var y = 0; y < ROWS; y++) {
          var v = lvl.solid[y * lvl.w + x];
          if (!v) continue;
          var sx = Math.floor(x * T - camX), sy = y * T;
          if (v === 1) {
            c.fillStyle = P.tile;
            c.fillRect(sx, sy, T, T);
            c.fillStyle = P.tileLine;
            c.fillRect(sx, sy + 8, T, 1);
            c.fillRect(sx + ((y % 2) ? 4 : 10), sy + 1, 1, 7);
            c.fillRect(sx + ((y % 2) ? 11 : 5), sy + 9, 1, 7);
            if (y === 0 || !lvl.solid[(y - 1) * lvl.w + x]) {
              c.fillStyle = P.tileEdge;
              c.fillRect(sx, sy, T, 3);
            }
          } else {
            c.fillStyle = P.plat;
            c.fillRect(sx, sy, T, 4);
            c.fillStyle = P.platUnder;
            c.fillRect(sx + 2, sy + 4, T - 4, 2);
          }
        }
      }
    }

    function drawCoins(c) {
      for (var i = 0; i < coins.length; i++) {
        var co = coins[i];
        if (co.got) continue;
        var x = co.x - camX;
        if (x < -10 || x > VW + 10) continue;
        var spin = Math.sin(t * 5 + co.x * 0.05);
        c.save();
        c.translate(Math.round(x), Math.round(co.y + Math.sin(t * 2.4 + co.x) * 2));
        c.scale(Math.max(0.25, Math.abs(spin)), 1);
        c.fillStyle = P.gold;
        c.beginPath();
        c.moveTo(0, -6); c.lineTo(2, -2); c.lineTo(6, 0); c.lineTo(2, 2);
        c.lineTo(0, 6); c.lineTo(-2, 2); c.lineTo(-6, 0); c.lineTo(-2, -2);
        c.closePath(); c.fill();
        c.fillStyle = P.ink;
        c.fillRect(-1, -1, 2, 2);
        c.restore();
      }
    }

    function drawChecks(c) {
      for (var i = 0; i < checks.length; i++) {
        var ck = checks[i];
        var x = Math.round(ck.x - camX);
        if (x < -12 || x > VW + 12) continue;
        var y = Math.round(ck.y);
        c.fillStyle = P.tileEdge;
        c.fillRect(x - 1, y - 30, 2, 30);
        c.fillStyle = ck.active ? P.gold : '#6a7088';
        c.beginPath();
        c.moveTo(x + 1, y - 30); c.lineTo(x + 12, y - 26); c.lineTo(x + 1, y - 22);
        c.closePath(); c.fill();
      }
    }

    function drawGoal(c) {
      var x = Math.round(goalX - camX);
      if (x < -30 || x > VW + 30) return;
      var y = Math.round(goalY);
      c.fillStyle = P.tileEdge;
      c.fillRect(x - 1, y - 88, 3, 88);
      c.fillStyle = '#aab0c4';
      c.fillRect(x - 2, y - 90, 5, 3);
      var wave = Math.sin(t * 3) * 2;
      c.fillStyle = P.red;
      c.beginPath();
      c.moveTo(x + 2, y - 86);
      c.lineTo(x + 30 + wave, y - 80);
      c.lineTo(x + 2, y - 66);
      c.closePath(); c.fill();
      c.fillStyle = P.ink;
      c.beginPath(); c.arc(x + 12, y - 76, 3, 0, 6.283); c.fill();
      c.fillRect(x + 8, y - 77, 9, 1);
      c.fillRect(x + 12, y - 80, 1, 9);
    }

    function drawEnemies(c) {
      for (var i = 0; i < enemies.length; i++) {
        var en = enemies[i];
        if (en.dead) continue;
        var x = Math.round(en.x - camX);
        if (x < -20 || x > VW + 20) continue;
        var y = Math.round(en.y);
        if (en.wrapT > 0) {
          // web cocoon
          c.fillStyle = P.web;
          c.beginPath(); c.ellipse(x, y - 6, 8, 9, 0, 0, 6.283); c.fill();
          c.strokeStyle = '#b9b6ac';
          c.lineWidth = 1;
          c.beginPath(); c.moveTo(x - 7, y - 10); c.lineTo(x + 7, y - 4); c.stroke();
          c.beginPath(); c.moveTo(x - 7, y - 4); c.lineTo(x + 7, y - 10); c.stroke();
          continue;
        }
        if (en.type === 'walk') {
          var step = Math.sin(t * 10 + en.seed) * 2;
          c.fillStyle = P.gobDark;
          c.fillRect(x - 5 + step, y - 3, 3, 3);
          c.fillRect(x + 2 - step, y - 3, 3, 3);
          c.fillStyle = P.gobBody;
          c.fillRect(x - 6, y - 12, 12, 9);
          c.fillStyle = P.gobDark;
          c.fillRect(x - 6, y - 5, 12, 2);
          c.fillStyle = P.gobEye;
          c.fillRect(x + (en.dir > 0 ? 1 : -4), y - 10, 3, 3);
          c.fillStyle = P.gobDark;
          c.fillRect(x - 1, y - 14, 2, 2);
        } else {
          c.strokeStyle = P.droneRotor;
          c.lineWidth = 1;
          var rw = 3 + Math.abs(Math.sin(t * 30 + en.seed)) * 3;
          c.beginPath(); c.moveTo(x - 6 - rw, y - 6); c.lineTo(x - 6 + rw, y - 6); c.stroke();
          c.beginPath(); c.moveTo(x + 6 - rw, y - 6); c.lineTo(x + 6 + rw, y - 6); c.stroke();
          c.fillStyle = P.droneArm;
          c.fillRect(x - 8, y - 6, 3, 2); c.fillRect(x + 5, y - 6, 3, 2);
          c.fillStyle = P.droneBody;
          c.fillRect(x - 5, y - 4, 10, 7);
          c.fillStyle = P.droneTop;
          c.fillRect(x - 5, y - 4, 10, 2);
          c.fillStyle = Math.sin(t * 8 + en.seed) > 0 ? '#ff3b41' : '#7d1014';
          c.fillRect(x - 1, y - 1, 3, 2);
        }
      }
    }

    function drawShots(c) {
      c.fillStyle = P.web;
      for (var i = 0; i < shots.length; i++) {
        var sh = shots[i];
        var x = Math.round(sh.x - camX);
        c.fillRect(x - 1, Math.round(sh.y) - 1, 3, 3);
        c.globalAlpha = 0.5;
        c.fillRect(x - (sh.vx > 0 ? 5 : -3), Math.round(sh.y), 3, 1);
        c.globalAlpha = 1;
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

    // anchor = center of hitbox
    function drawSpidey(c, x, y, face, pose, phase, shooting) {
      c.save();
      c.translate(Math.round(x), Math.round(y));
      c.scale(face, 1);
      var lp = Math.sin(phase), lp2 = Math.sin(phase + Math.PI);
      if (pose === 'run') {
        limb(c, -1, 2, -1 + lp * 3, 5, -1 + lp * 5, 8, P.blue, P.red, 2.5);
        limb(c, 1, 2, 1 + lp2 * 3, 5, 1 + lp2 * 5, 8, P.blue, P.red, 2.5);
      } else if (pose === 'jump') {
        limb(c, -1, 2, -4, 4, -3, 7, P.blue, P.red, 2.5);
        limb(c, 1, 2, 4, 5, 6, 7, P.blue, P.red, 2.5);
      } else { // idle
        limb(c, -1, 2, -2, 5, -2, 8, P.blue, P.red, 2.5);
        limb(c, 1, 2, 2, 5, 2, 8, P.blue, P.red, 2.5);
      }
      c.fillStyle = P.red; c.fillRect(-3, -5, 7, 6);
      c.fillStyle = P.blue; c.fillRect(-3, 0, 7, 2);
      c.fillStyle = P.ink; c.fillRect(0, -3, 1, 3);
      if (shooting) {
        limb(c, 1, -3, 5, -4, 9, -4, P.red, P.red, 2);
        limb(c, -1, -3, -3, 0, -2, 2, P.red, P.red, 2);
      } else if (pose === 'run') {
        limb(c, 1, -3, 1 + lp2 * 3, -1, 1 + lp2 * 4, 2, P.red, P.red, 2);
        limb(c, -1, -3, -1 + lp * 3, -1, -1 + lp * 4, 2, P.red, P.red, 2);
      } else if (pose === 'jump') {
        limb(c, 1, -3, 4, -6, 6, -8, P.red, P.red, 2);
        limb(c, -1, -3, -4, -2, -5, 0, P.red, P.red, 2);
      } else {
        limb(c, 1, -3, 2, 0, 2, 2, P.red, P.red, 2);
        limb(c, -1, -3, -2, 0, -2, 2, P.red, P.red, 2);
      }
      c.fillStyle = P.red; c.fillRect(-4, -13, 9, 8);
      c.fillStyle = P.darkRed; c.fillRect(-4, -6, 9, 1);
      c.fillStyle = P.eye;
      c.fillRect(0, -11, 4, 3);
      c.fillRect(-3, -11, 2, 3);
      c.restore();
    }

    function drawPlayer(c) {
      if (player.invuln > 0 && Math.sin(t * 26) > 0.2) return;
      var pose = player.onGround
        ? (Math.abs(player.vx) > 12 ? 'run' : 'idle')
        : 'jump';
      drawSpidey(c, player.x - camX, player.y, player.face, pose, player.runPhase, player.shootAnim > 0);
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

    function drawHeart(c, x, y, on) {
      c.fillStyle = on ? P.heart : P.heartOff;
      c.fillRect(x, y, 3, 2); c.fillRect(x + 4, y, 3, 2);
      c.fillRect(x, y + 2, 7, 2);
      c.fillRect(x + 1, y + 4, 5, 1);
      c.fillRect(x + 2, y + 5, 3, 1);
      c.fillRect(x + 3, y + 6, 1, 1);
    }

    function drawHUD(c) {
      text(c, 'SCORE ' + pad(score, 5), 10, 10, 8, P.text);
      for (var i = 0; i < 3; i++) drawHeart(c, 10 + i * 11, 24, i < hearts);
      text(c, 'LEVEL ' + (levelIdx + 1) + '/' + LEVELS.length, VW / 2, 10, 8, P.gold, 'center');
      text(c, 'BEST ' + pad(best, 5), VW - 10, 10, 8, P.text, 'right');
    }

    function drawTitle(c) {
      // little scene: spidey chasing a goblin bot across a rooftop strip
      c.fillStyle = P.tile;
      c.fillRect(0, 210, VW, 60);
      c.fillStyle = P.tileEdge;
      c.fillRect(0, 210, VW, 3);
      var rx = (t * 40) % (VW + 120) - 60;
      drawSpidey(c, rx, 202, 1, 'run', t * 11, false);
      var gx = rx + 56;
      c.fillStyle = P.gobBody; c.fillRect(gx - 6, 190, 12, 9);
      c.fillStyle = P.gobEye; c.fillRect(gx + 1, 192, 3, 3);
      c.fillStyle = P.gobDark; c.fillRect(gx - 5, 199, 3, 3); c.fillRect(gx + 2, 199, 3, 3);

      text(c, '* ULTIMATE *', VW / 2, 38, 8, P.gold, 'center');
      c.font = '24px "Press Start 2P", monospace';
      c.textAlign = 'center'; c.textBaseline = 'top';
      c.fillStyle = P.blue; c.fillText('SPIDEY', VW / 2 + 3, 57);
      c.fillStyle = P.red; c.fillText('SPIDEY', VW / 2, 54);
      c.fillStyle = P.darkRed; c.fillText('QUEST', VW / 2 + 3, 89);
      c.fillStyle = P.text; c.fillText('QUEST', VW / 2, 86);

      text(c, 'RUN. JUMP. THWIP THE BAD GUYS.', VW / 2, 126, 8, P.gold, 'center');
      if (TOUCH) {
        text(c, 'USE THE ON-SCREEN PAD', VW / 2, 144, 8, P.text, 'center');
      } else {
        text(c, 'ARROWS/WASD MOVE · SPACE JUMP', VW / 2, 144, 8, P.text, 'center');
        text(c, 'X SHOOT WEB · P PAUSE', VW / 2, 158, 8, P.text, 'center');
      }
      if (best > 0) text(c, 'BEST ' + best, VW / 2, 176, 8, P.text, 'center');
      if (blink(1.2, 0.65)) {
        text(c, TOUCH ? 'TAP TO START' : 'CLICK OR PRESS SPACE TO START', VW / 2, 196, 8, P.text, 'center');
      }
    }

    function drawIntro(c) {
      c.fillStyle = 'rgba(7,7,11,0.78)';
      c.fillRect(0, 0, VW, VH);
      text(c, 'LEVEL ' + (levelIdx + 1), VW / 2, 96, 16, P.red, 'center');
      text(c, lvl.name, VW / 2, 124, 8, P.gold, 'center');
      for (var i = 0; i < 3; i++) drawHeart(c, VW / 2 - 16 + i * 11, 146, i < hearts);
    }

    function drawClear(c) {
      c.fillStyle = 'rgba(7,7,11,0.6)';
      c.fillRect(0, 0, VW, VH);
      text(c, 'LEVEL CLEAR!', VW / 2, 104, 16, P.gold, 'center');
      text(c, '+500', VW / 2, 132, 8, P.text, 'center');
    }

    function drawOver(c) {
      c.fillStyle = 'rgba(7,7,11,0.85)';
      c.fillRect(VW / 2 - 140, 70, 280, 120);
      c.strokeStyle = P.red; c.lineWidth = 2;
      c.strokeRect(VW / 2 - 140, 70, 280, 120);
      text(c, 'GAME OVER', VW / 2, 84, 16, P.red, 'center');
      text(c, 'SCORE ' + score, VW / 2, 112, 8, P.text, 'center');
      if (newBest) {
        if (blink(0.6, 0.6)) text(c, 'NEW BEST!', VW / 2, 128, 8, P.gold, 'center');
      } else {
        text(c, 'BEST ' + best, VW / 2, 128, 8, P.text, 'center');
      }
      if (t - stateAt > 0.8 && blink(1.2, 0.65)) {
        text(c, 'TAP TO TRY AGAIN', VW / 2, 152, 8, P.text, 'center');
      }
    }

    function drawWin(c) {
      c.fillStyle = 'rgba(7,7,11,0.78)';
      c.fillRect(0, 0, VW, VH);
      if (!REDUCED && Math.random() < 0.12) {
        burst(40 + Math.random() * (VW - 80), 50 + Math.random() * 120,
          Math.random() < 0.5 ? P.gold : P.red, 10);
      }
      text(c, 'CITY SAVED!', VW / 2, 84, 16, P.gold, 'center');
      text(c, 'ALL ' + LEVELS.length + ' LEVELS CLEAR', VW / 2, 112, 8, P.text, 'center');
      text(c, 'SCORE ' + score, VW / 2, 130, 8, P.text, 'center');
      if (newBest) {
        if (blink(0.6, 0.6)) text(c, 'NEW BEST!', VW / 2, 146, 8, P.gold, 'center');
      } else {
        text(c, 'BEST ' + best, VW / 2, 146, 8, P.text, 'center');
      }
      if (t - stateAt > 0.8 && blink(1.2, 0.65)) {
        text(c, 'TAP FOR TITLE', VW / 2, 170, 8, P.text, 'center');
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
      drawSkyline(c, 0.2, 80, P.far, 17.3);
      drawSkyline(c, 0.45, 50, P.mid, 51.9);
      if (state === 'title') {
        drawTitle(c);
      } else {
        drawTiles(c);
        drawChecks(c);
        drawGoal(c);
        drawCoins(c);
        drawEnemies(c);
        drawShots(c);
        drawPlayer(c);
        drawParticles(c);
        drawPopups(c);
        drawHUD(c);
        if (state === 'intro') drawIntro(c);
        if (state === 'clear') drawClear(c);
        if (state === 'paused') drawPaused(c);
        if (state === 'over') drawOver(c);
        if (state === 'win') drawWin(c);
      }
      c.restore();
    }

    /* ----- main loop ----- */
    function frameTick(ts) {
      if (destroyed) return;
      raf = requestAnimationFrame(frameTick);
      if (state === 'playing' && (document.hidden || !visible)) setState('paused');
      if (!visible || document.hidden) { lastTs = ts; return; }
      var dt = Math.min(0.05, (ts - lastTs) / 1000 || 0);
      lastTs = ts;
      t += dt;
      acc += dt;
      var step = 1 / 120;
      while (acc >= step) {
        if (state === 'playing') physics(step);
        acc -= step;
      }
      fx(dt);
      render();
    }

    loadLevel(0);
    setState('title');
    raf = requestAnimationFrame(frameTick);

    var api = {
      destroy: function () {
        destroyed = true;
        cancelAnimationFrame(raf);
        canvas.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        if (io) io.disconnect();
        if (frame.parentNode) frame.parentNode.removeChild(frame);
      },
      // debug/testing hooks
      start: function () { if (state === 'title') startRun(); },
      setInput: function (o) {
        for (var k in o) if (k in input) input[k] = !!o[k];
        if (o.jump) jumpPressed();
      },
      skipIntro: function () { if (state === 'intro') setState('playing'); },
      teleport: function (col) {
        player.x = col * T + 8;
        player.y = floorRowAt(col) * T - PH / 2 - 1;
        player.vx = 0; player.vy = 0;
        camX = clamp(player.x - 200, 0, lvl.w * T - VW);
      },
      warpLevel: function (n) {
        loadLevel(clamp(n, 0, LEVELS.length - 1));
        setState('intro');
      },
      getState: function () {
        return {
          state: state, level: levelIdx + 1, score: score, best: best,
          hearts: hearts, x: player.x, y: player.y, onGround: player.onGround,
          enemies: enemies.filter(function (e) { return !e.dead; }).length,
          shots: shots.length,
        };
      },
    };
    window.__spideyQuest = api;
    return api;
  }

  /* ---------------- React wrapper for the dc-runtime ---------------- */
  function SpideyQuest() {
    var hostRef = React.useRef(null);
    React.useEffect(function () {
      var game = createGame(hostRef.current);
      return function () { game.destroy(); };
    }, []);
    return React.createElement('div', { ref: hostRef, style: { width: '100%' } });
  }

  window.SpideyQuest = SpideyQuest;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports.SpideyQuest = SpideyQuest;
  }
})();

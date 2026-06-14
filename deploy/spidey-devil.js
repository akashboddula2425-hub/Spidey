/* ============================================================
   SPIDEY DEVIL — a retro "Level Devil"-style troll platformer.
   The level itself is the villain: floors drop out, spikes pop up,
   crushers fall, doors run away. Clear 5 brutal levels with the
   fewest deaths. Spider-Man is the player.
   Mounted by the dc-runtime with:
   <x-import component-from-global-scope="SpideyDevil" from="./spidey-devil.js">

   Controls (click/tap the game first to focus it):
   ← → / A D move · SPACE / W / ↑ jump · P pause.
   On touch devices an on-screen pad appears automatically.
   ============================================================ */
(function () {
  'use strict';

  var VW = 480, VH = 270;
  var T = 16, COLS = 30, ROWS = 17;
  var GRAVITY = 980;
  var RUN_MAX = 150, RUN_ACC = 1100, FRICTION = 1100, AIR_FRICTION = 220;
  var JUMP_V = -350, JUMP_CUT = -130;
  var COYOTE = 0.08, JUMP_BUFFER = 0.12;
  var PW = 10, PH = 14;
  var DEATH_FREEZE = 0.5;
  var BEST_KEY = 'spideyDevil.bestDeaths';
  var MUTE_KEY = 'spideySwing.muted';   // shared SFX preference

  var SKY_PHASES = [
    ['#1a0a12', '#3a0e1a'],   // hellish maroon
    ['#0c0820', '#2a1430'],
    ['#160a22', '#46203f'],
    ['#0a0a1c', '#2a1838'],
    ['#1c0710', '#48121c'],
  ];

  var P = {
    star: '#ffd0d0', moon: '#e8c0c0', moonShade: '#b88',
    far: '#1a1020', mid: '#241430',
    tile: '#241a2e', tileEdge: '#4a2f55', tileLine: '#33223f',
    plat: '#4a2f55', platUnder: '#241a2e',
    red: '#e62429', darkRed: '#8f1116', blue: '#2e67d1',
    eye: '#f2efe9', web: '#e9e6dd', ink: '#07070b', text: '#f2efe9',
    gold: '#ffd76a', spike: '#c9ccd6', spikeDark: '#7d818f',
    crush: '#5a4666', crushTop: '#7a5f88', crushBolt: '#ffd76a',
    door: '#2a1a3a', doorFrame: '#e62429', doorGlow: '#ffd76a',
    heartOn: '#e62429',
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
  function aabb(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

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
      spikeOut: function () { noise(0.1, 0.16, 2200); tone('sawtooth', 900, 300, 0.1, 0.07); },
      drop: function () { tone('sawtooth', 200, 60, 0.18, 0.1); },
      slam: function () { noise(0.16, 0.28, 500); tone('sawtooth', 160, 40, 0.28, 0.16); },
      whoosh: function () { tone('triangle', 700, 1600, 0.12, 0.07); },
      die: function () { noise(0.18, 0.22, 700); tone('sawtooth', 320, 50, 0.3, 0.14); },
      clear: function () {
        tone('square', 523, 523, 0.1, 0.09);
        tone('square', 784, 784, 0.1, 0.09, 0.11);
        tone('square', 1046, 1046, 0.22, 0.09, 0.22);
      },
      win: function () {
        var notes = [523, 659, 784, 1046, 784, 1046, 1318];
        for (var i = 0; i < notes.length; i++) tone('square', notes[i], notes[i], 0.16, 0.09, i * 0.13);
      },
      pauseBlip: function () { tone('square', 440, 220, 0.08, 0.07); },
    };
  }

  /* ---------------- level builder ---------------- */
  function makeLevel(name, taunt, build) {
    var grid = new Uint8Array(COLS * ROWS);
    var spikes = [];          // {cx,cy,dir}
    var traps = [];           // trap defs
    var start = { cx: 2, cy: 13 };
    var door = { cx: 27, cy: 13 };
    function setCell(x, y, v) { if (x >= 0 && x < COLS && y >= 0 && y < ROWS) grid[y * COLS + x] = v; }
    var b = {
      border: function () {
        for (var x = 0; x < COLS; x++) setCell(x, 0, 1);
        for (var y = 0; y < ROWS; y++) { setCell(0, y, 1); setCell(COLS - 1, y, 1); }
      },
      floor: function (x0, x1, topRow) {
        for (var x = x0; x <= x1; x++) for (var y = topRow; y < ROWS; y++) setCell(x, y, 1);
      },
      solid: function (x0, y0, x1, y1) { for (var x = x0; x <= x1; x++) for (var y = y0; y <= y1; y++) setCell(x, y, 1); },
      clear: function (x0, y0, x1, y1) { for (var x = x0; x <= x1; x++) for (var y = y0; y <= y1; y++) setCell(x, y, 0); },
      spike: function (cx, cy, dir) { spikes.push({ cx: cx, cy: cy, dir: dir }); },
      spikeRow: function (x0, x1, y, dir) { for (var x = x0; x <= x1; x++) spikes.push({ cx: x, cy: y, dir: dir }); },
      start: function (cx, cy) { start = { cx: cx, cy: cy }; },
      door: function (cx, cy) { door = { cx: cx, cy: cy }; },
      popSpikes: function (o) { o.kind = 'popSpikes'; traps.push(o); },
      dropFloor: function (o) { o.kind = 'dropFloor'; traps.push(o); },
      crusher: function (o) { o.kind = 'crusher'; traps.push(o); },
      spikeWall: function (o) { o.kind = 'spikeWall'; traps.push(o); },
      runDoor: function (o) { o.kind = 'runDoor'; traps.push(o); },
    };
    build(b);
    return { name: name, taunt: taunt, grid: grid, spikes: spikes, traps: traps, start: start, door: door };
  }

  var LEVELS = [
    makeLevel('PIECE OF CAKE', 'Just walk to the door. What could go wrong?', function (b) {
      b.border(); b.floor(1, 28, 14);
      b.start(2, 13); b.door(24, 13);
      b.popSpikes({ trig: [15, 0, 4, 17], cells: [[21, 13]], dir: 'up', delay: 0 });
    }),
    makeLevel('MIND THE GAP', 'The floor is lava. No wait — the floor is gone.', function (b) {
      b.border(); b.floor(1, 28, 14);
      b.start(2, 13); b.door(27, 13);
      b.clear(9, 15, 10, 16); b.clear(15, 15, 16, 16); b.clear(21, 15, 22, 16);
      b.dropFloor({ trig: [5, 0, 3, 17], cells: [[9, 14], [10, 14]], delay: 0.1 });
      b.dropFloor({ trig: [11, 0, 3, 17], cells: [[15, 14], [16, 14]], delay: 0.1 });
      b.dropFloor({ trig: [17, 0, 3, 17], cells: [[21, 14], [22, 14]], delay: 0.1 });
    }),
    makeLevel('HEADACHE', 'Keep your head down. Or lose it.', function (b) {
      b.border(); b.floor(1, 28, 14);
      b.start(2, 13); b.door(27, 13);
      b.crusher({ trig: [6, 0, 2, 17], cx: 8, fromRow: 1, toRow: 13, speed: 540, delay: 0.1 });
      b.crusher({ trig: [11, 0, 2, 17], cx: 13, fromRow: 1, toRow: 13, speed: 560, delay: 0.08 });
      b.crusher({ trig: [16, 0, 2, 17], cx: 18, fromRow: 1, toRow: 13, speed: 600, delay: 0.06 });
      b.crusher({ trig: [21, 0, 2, 17], cx: 23, fromRow: 1, toRow: 13, speed: 620, delay: 0.05 });
    }),
    makeLevel('CATCH ME', 'The door is shy. Chase it. I dare you.', function (b) {
      b.border(); b.floor(1, 28, 14);
      b.start(2, 13); b.door(13, 13);
      b.runDoor({ trig: [9, 0, 3, 17], to: [20, 13] });
      b.runDoor({ trig: [16, 0, 3, 17], to: [26, 13] });
      // short, slow spike-walls that sweep just the local area, one at a time
      b.spikeWall({ trig: [5, 0, 2, 17], fromCol: 11, row: 13, dir: -1, speed: 120, range: 170 });
      b.spikeWall({ trig: [12, 0, 2, 17], fromCol: 18, row: 13, dir: -1, speed: 130, range: 170 });
      b.spikeWall({ trig: [19, 0, 2, 17], fromCol: 25, row: 13, dir: -1, speed: 140, range: 150 });
    }),
    makeLevel("DEVIL'S FINEST", 'Everything I have. Good luck, web-head.', function (b) {
      b.border(); b.floor(1, 28, 14);
      b.start(2, 13); b.door(23, 13);
      // shallow spike pit hidden under a droppable cap
      b.clear(7, 15, 8, 15); b.spikeRow(7, 8, 15, 'up');
      b.dropFloor({ trig: [4, 0, 3, 17], cells: [[7, 14], [8, 14]], delay: 0.06 });
      // one crusher with breathing room on both sides
      b.crusher({ trig: [12, 0, 2, 17], cx: 14, fromRow: 1, toRow: 13, speed: 620, delay: 0.08 });
      // popping spikes guarding the approach
      b.popSpikes({ trig: [16, 0, 2, 17], cells: [[19, 13], [20, 13]], dir: 'up', delay: 0 });
      // and the door bolts to the far wall
      b.runDoor({ trig: [19, 0, 3, 17], to: [27, 13] });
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
      'Spidey Devil — retro troll platformer. Click or tap to focus, then arrow keys or A and D to move and space to jump. ' +
      'Reach the door while the level tries to kill you. Five levels.');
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
    muteBtn.type = 'button'; muteBtn.style.cssText = btnCss + 'top:10px;right:10px;';
    var pauseBtn = document.createElement('button');
    pauseBtn.type = 'button'; pauseBtn.style.cssText = btnCss + 'top:10px;right:86px;';
    pauseBtn.setAttribute('aria-label', 'Pause or resume the game');
    frame.appendChild(canvas); frame.appendChild(scan);
    frame.appendChild(muteBtn); frame.appendChild(pauseBtn);

    /* on-screen pad for touch */
    var input = { left: false, right: false, jump: false };
    var BASE_BG = 'rgba(7,7,11,0.5)', ACTIVE_BG = 'rgba(230,36,41,0.65)';
    function padBtn(label, leftPx, rightPx, prop) {
      var el = document.createElement('button');
      el.type = 'button'; el.textContent = label; el.setAttribute('aria-label', prop);
      el.style.cssText =
        'position:absolute;bottom:14px;z-index:5;width:58px;height:58px;border-radius:50%;' +
        (leftPx != null ? 'left:' + leftPx + 'px;' : 'right:' + rightPx + 'px;') +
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
    }
    var touchPadBuilt = false;
    function buildTouchPad() {
      if (touchPadBuilt) return;
      touchPadBuilt = true;
      padBtn('◀', 14, null, 'left');
      padBtn('▶', 84, null, 'right');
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
    var state = 'title';   // title | intro | playing | dying | clear | win | paused
    var t = 0, stateAt = 0, levelStartT = 0, lastTs = 0, acc = 0, raf = 0;
    var visible = true, destroyed = false;
    var levelIdx = 0, def = null;
    var grid = new Uint8Array(COLS * ROWS);
    var liveSpikes = [], crushers = [], walls = [], traps = [], particles = [], popups = [];
    var door = { x: 0, y: 0 };
    var player = { x: 0, y: 0, vx: 0, vy: 0, face: 1, onGround: false, coyote: 0, jumpBuf: 0, runPhase: 0 };
    var deaths = 0, levelDeaths = 0;
    var best = parseInt(load(BEST_KEY) || '0', 10) || 0;
    var newBest = false;
    var shake = 0, deadReason = '';

    function syncPauseBtn() { pauseBtn.textContent = state === 'paused' ? '▶' : '❚❚'; }
    syncPauseBtn();
    pauseBtn.addEventListener('click', function () { togglePause(); pauseBtn.blur(); });

    function setState(s) { state = s; stateAt = t; syncPauseBtn(); }

    function tileAt(px, py) {
      var tx = Math.floor(px / T), ty = Math.floor(py / T);
      if (tx < 0 || tx >= COLS) return 1;
      if (ty < 0 || ty >= ROWS) return 0;
      return grid[ty * COLS + tx];
    }

    function loadLevel(idx) {
      levelIdx = idx;
      def = LEVELS[idx];
      levelDeaths = 0;
      resetAttempt();
    }
    function resetAttempt() {
      grid = def.grid.slice();
      liveSpikes = def.spikes.map(function (s) { return { cx: s.cx, cy: s.cy, dir: s.dir, t0: -1 }; });
      crushers = []; walls = []; particles = []; popups = [];
      traps = def.traps.map(function (d) { return { def: d, triggered: false, timer: 0, done: false }; });
      door = { x: def.door.cx * T + T / 2, y: def.door.cy * T + T };
      player.x = def.start.cx * T + T / 2;
      player.y = def.start.cy * T + T - PH / 2 - 0.5;
      player.vx = 0; player.vy = 0; player.face = 1;
      player.onGround = false; player.coyote = 0; player.jumpBuf = 0; player.runPhase = 0;
      levelStartT = t;
    }
    function startRun() {
      deaths = 0; newBest = false;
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
      if (state === 'win') { if (t - stateAt > 0.8) setState('title'); return; }
    }
    function jumpPressed() { player.jumpBuf = JUMP_BUFFER; }

    function onPointerDown(e) {
      e.preventDefault(); ensureFocus(); press();
      if (state === 'playing' && !TOUCH) jumpPressed();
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
      } else if (c === 'Enter') { if (!e.repeat) press(); }
      else handled = false;
      if (handled) e.preventDefault();
    }
    function onKeyUp(e) {
      var c = e.code;
      if (c === 'ArrowLeft' || c === 'KeyA') input.left = false;
      else if (c === 'ArrowRight' || c === 'KeyD') input.right = false;
      else if (c === 'Space' || c === 'ArrowUp' || c === 'KeyW') {
        input.jump = false;
        if (player.vy < JUMP_CUT) player.vy = JUMP_CUT;
      }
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

    /* ----- helpers ----- */
    function addPopup(x, y, s) { popups.push({ x: x, y: y, s: s, life: 1 }); }
    function burst(x, y, col, n) {
      for (var j = 0; j < n; j++) {
        var a = j / n * 6.283;
        particles.push({ x: x, y: y, vx: Math.cos(a) * 80, vy: Math.sin(a) * 80 - 30, life: 0.5, col: col, sz: 2 });
      }
    }
    function die(reason) {
      if (state !== 'playing') return;
      deaths++; levelDeaths++;
      deadReason = reason;
      setState('dying');
      audio.die(); vibrate(50);
      if (!REDUCED) shake = 0.9;
      burst(player.x, player.y, P.red, 14);
      burst(player.x, player.y, P.web, 8);
    }

    /* spike hazard rect with pop animation.
       Inset 4px per side and slightly shorter than the drawn teeth so you only
       die on a clear overlap, not a pixel graze on the way over. */
    function spikeRect(sp) {
      var a = sp.t0 < 0 ? 1 : clamp((t - sp.t0) / 0.12, 0, 1);
      var bx = sp.cx * T, by = sp.cy * T;
      if (sp.dir === 'up') return { x: bx + 4, y: by + (1 - a) * T + 4, w: T - 8, h: a * (T - 4), a: a };
      // down
      return { x: bx + 4, y: by, w: T - 8, h: a * (T - 4), a: a };
    }

    /* ----- physics ----- */
    function physics(dt) {
      player.coyote -= dt; player.jumpBuf -= dt;

      var want = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      if (want !== 0) { player.vx += want * RUN_ACC * dt; player.face = want; player.runPhase += dt * 12; }
      else {
        var fr = (player.onGround ? FRICTION : AIR_FRICTION) * dt;
        if (player.vx > fr) player.vx -= fr; else if (player.vx < -fr) player.vx += fr; else player.vx = 0;
      }
      player.vx = clamp(player.vx, -RUN_MAX, RUN_MAX);

      if (player.jumpBuf > 0 && (player.onGround || player.coyote > 0)) {
        player.vy = JUMP_V; player.onGround = false; player.coyote = 0; player.jumpBuf = 0; audio.jump();
      }
      player.vy += GRAVITY * dt;
      if (player.vy > 460) player.vy = 460;

      var hw = PW / 2, hh = PH / 2;

      // horizontal
      var nx = player.x + player.vx * dt;
      if (player.vx !== 0) {
        var dir = player.vx > 0 ? 1 : -1;
        var edge = nx + dir * hw;
        var hit = false;
        for (var yy = player.y - hh + 2; yy <= player.y + hh - 2; yy += 5) {
          if (tileAt(edge, yy) === 1) { hit = true; break; }
        }
        if (hit) { nx = (Math.floor(edge / T) + (dir > 0 ? 0 : 1)) * T - dir * hw - dir * 0.01; player.vx = 0; }
      }
      player.x = nx;

      // vertical
      var prevBottom = player.y + hh;
      var ny = player.y + player.vy * dt;
      player.onGround = false;
      if (player.vy >= 0) {
        var bottom = ny + hh, landed = false, landY = 0;
        for (var xx = player.x - hw + 1; xx <= player.x + hw - 1; xx += 4) {
          if (tileAt(xx, bottom) === 1) { landed = true; landY = Math.floor(bottom / T) * T - hh - 0.01; break; }
        }
        if (landed) { ny = landY; player.vy = 0; player.onGround = true; player.coyote = COYOTE; }
      } else {
        var top = ny - hh;
        for (var xx2 = player.x - hw + 1; xx2 <= player.x + hw - 1; xx2 += 4) {
          if (tileAt(xx2, top) === 1) { ny = (Math.floor(top / T) + 1) * T + hh + 0.01; player.vy = 0; break; }
        }
      }
      player.y = ny;

      updateTraps(dt);
      updateCrushers(dt);
      updateWalls(dt);

      // animate popping spikes (no-op; t0 used in render/rect)

      // hazards: spikes
      var px = player.x - hw, py = player.y - hh;
      for (var s = 0; s < liveSpikes.length; s++) {
        var r = spikeRect(liveSpikes[s]);
        if (r.h > 3 && aabb(px, py, PW, PH, r.x, r.y, r.w, r.h)) { die('IMPALED'); return; }
      }
      // crushers (deadly while falling)
      for (var ci = 0; ci < crushers.length; ci++) {
        var cr = crushers[ci];
        if (cr.landed) continue;
        if (aabb(px, py, PW, PH, cr.x, cr.y, cr.w, cr.h)) { die('FLATTENED'); return; }
      }
      // spike walls
      for (var wi = 0; wi < walls.length; wi++) {
        var wl = walls[wi];
        if (aabb(px, py, PW, PH, wl.x, wl.y, wl.w, wl.h)) { die('SKEWERED'); return; }
      }

      // door reached?
      if (Math.abs(door.x - player.x) < 9 && player.y > door.y - 24 && player.y < door.y + 4) {
        audio.clear();
        burst(door.x, door.y - 12, P.gold, 16);
        setState('clear');
        return;
      }

      // pit / out of bounds
      if (player.y > ROWS * T + 14) { die('FELL INTO THE VOID'); return; }
    }

    function playerInTiles(trig) {
      var x = trig[0] * T, y = trig[1] * T, w = trig[2] * T, h = trig[3] * T;
      return player.x >= x && player.x <= x + w && player.y >= y && player.y <= y + h;
    }

    function updateTraps(dt) {
      for (var i = 0; i < traps.length; i++) {
        var tr = traps[i];
        if (tr.done) continue;
        var d = tr.def;
        if (!tr.triggered) {
          if (playerInTiles(d.trig)) { tr.triggered = true; tr.timer = d.delay || 0; }
        } else {
          tr.timer -= dt;
          if (tr.timer <= 0) { fireTrap(d); tr.done = true; }
        }
      }
    }

    function fireTrap(d) {
      var i;
      if (d.kind === 'popSpikes') {
        for (i = 0; i < d.cells.length; i++) {
          liveSpikes.push({ cx: d.cells[i][0], cy: d.cells[i][1], dir: d.dir, t0: t });
        }
        audio.spikeOut();
        if (!REDUCED) shake = Math.max(shake, 0.35);
      } else if (d.kind === 'dropFloor') {
        for (i = 0; i < d.cells.length; i++) {
          var cx = d.cells[i][0], cy = d.cells[i][1];
          grid[cy * COLS + cx] = 0;
          // falling debris (visual)
          particles.push({ x: cx * T + T / 2, y: cy * T + T / 2, vx: (Math.random() * 2 - 1) * 20, vy: 30, life: 0.7, col: P.tileEdge, sz: 4 });
        }
        audio.drop();
      } else if (d.kind === 'crusher') {
        crushers.push({
          x: d.cx * T, y: d.fromRow * T, w: T, h: T,
          targetY: d.toRow * T, cx: d.cx, toRow: d.toRow, speed: d.speed, landed: false,
        });
        audio.whoosh();
      } else if (d.kind === 'spikeWall') {
        var sp = d.speed * d.dir;
        walls.push({ x: d.fromCol * T, y: d.row * T + 3, w: T, h: T - 4, vx: sp, traveled: 0, range: d.range || 9999 });
        audio.whoosh();
      } else if (d.kind === 'runDoor') {
        door.x = d.to[0] * T + T / 2;
        door.y = d.to[1] * T + T;
        audio.whoosh();
        burst(door.x, door.y - 12, P.doorGlow, 8);
        addPopup(door.x, door.y - 30, 'NOPE!');
      }
    }

    function updateCrushers(dt) {
      for (var i = 0; i < crushers.length; i++) {
        var cr = crushers[i];
        if (cr.landed) continue;
        cr.y += cr.speed * dt;
        if (cr.y >= cr.targetY) {
          cr.y = cr.targetY; cr.landed = true;
          // bake into the grid as a single solid block
          grid[cr.toRow * COLS + cr.cx] = 1;
          audio.slam();
          if (!REDUCED) shake = Math.max(shake, 0.5);
          burst(cr.x + T / 2, cr.y + T * 2, P.crush, 8);
        }
      }
    }

    function updateWalls(dt) {
      for (var i = walls.length - 1; i >= 0; i--) {
        var wl = walls[i];
        wl.x += wl.vx * dt;
        wl.traveled += Math.abs(wl.vx * dt);
        var cx = wl.vx < 0 ? wl.x : wl.x + wl.w;
        if (wl.traveled >= wl.range || wl.x < -T || wl.x > VW + T || tileAt(cx, wl.y + wl.h / 2) === 1) walls.splice(i, 1);
      }
    }

    function fx(dt) {
      shake = Math.max(0, shake - dt * 2.6);
      for (var i = particles.length - 1; i >= 0; i--) {
        var p = particles[i];
        p.life -= dt * 1.5;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        p.vy += 280 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      }
      for (var k = popups.length - 1; k >= 0; k--) {
        var pp = popups[k]; pp.life -= dt * 0.9; pp.y -= 16 * dt;
        if (pp.life <= 0) popups.splice(k, 1);
      }
      // animated crushers should keep moving even outside fixed-step? They update in physics. ok.
      if (state === 'intro' && t - stateAt > 1.3) setState('playing');
      if (state === 'dying' && t - stateAt > DEATH_FREEZE) { resetAttempt(); setState('playing'); }
      if (state === 'clear' && t - stateAt > 1.4) {
        if (levelIdx + 1 < LEVELS.length) { loadLevel(levelIdx + 1); setState('intro'); }
        else {
          if (best === 0 || deaths < best) { best = deaths; newBest = true; store(BEST_KEY, String(best)); }
          audio.win();
          setState('win');
        }
      }
    }

    /* ----- rendering ----- */
    function text(c, s, x, y, size, color, align) {
      c.font = size + 'px "Press Start 2P", monospace';
      c.textAlign = align || 'left'; c.textBaseline = 'top';
      var off = Math.max(1, Math.round(size / 8));
      c.fillStyle = 'rgba(7,7,11,0.9)'; c.fillText(s, x + off, y + off);
      c.fillStyle = color; c.fillText(s, x, y);
    }
    function blink(period, duty) { return (t % period) < period * duty; }

    function drawSky(c) {
      var ph = SKY_PHASES[levelIdx % SKY_PHASES.length];
      var g = c.createLinearGradient(0, 0, 0, VH);
      g.addColorStop(0, ph[0]); g.addColorStop(1, ph[1]);
      c.fillStyle = g; c.fillRect(0, 0, VW, VH);
      for (var i = 0; i < 60; i++) {
        var sx = (hash(i * 1.31) * VW) | 0, sy = (hash(i * 7.7) * 120) | 0;
        c.globalAlpha = 0.3 + 0.5 * Math.abs(Math.sin(t * 1.6 + i));
        c.fillStyle = P.star; c.fillRect(sx, sy, 1, 1);
      }
      c.globalAlpha = 1;
      // blood moon
      c.fillStyle = P.moon; c.beginPath(); c.arc(VW - 58, 40, 16, 0, 6.283); c.fill();
      c.fillStyle = P.moonShade;
      c.beginPath(); c.arc(VW - 62, 43, 3, 0, 6.283); c.fill();
      c.beginPath(); c.arc(VW - 53, 35, 2.4, 0, 6.283); c.fill();
    }
    function drawSkyline(c, hMax, color, salt) {
      var S = 26;
      for (var i = -1; i <= COLS; i++) {
        var h = 26 + hash(i * 3.7 + salt) * hMax;
        c.fillStyle = color;
        c.fillRect(i * S, VH - h, S + 1, h);
      }
    }

    function drawTiles(c) {
      for (var x = 0; x < COLS; x++) {
        for (var y = 0; y < ROWS; y++) {
          if (!grid[y * COLS + x]) continue;
          var sx = x * T, sy = y * T;
          c.fillStyle = P.tile; c.fillRect(sx, sy, T, T);
          c.fillStyle = P.tileLine; c.fillRect(sx, sy + 8, T, 1);
          c.fillRect(sx + ((y % 2) ? 4 : 10), sy + 1, 1, 7);
          c.fillRect(sx + ((y % 2) ? 11 : 5), sy + 9, 1, 7);
          if (y === 0 || !grid[(y - 1) * COLS + x]) { c.fillStyle = P.tileEdge; c.fillRect(sx, sy, T, 3); }
        }
      }
    }

    function drawSpikes(c) {
      for (var i = 0; i < liveSpikes.length; i++) {
        var sp = liveSpikes[i];
        var r = spikeRect(sp);
        if (r.h <= 1) continue;
        var teeth = 3, tw = (T - 4) / teeth;
        for (var k = 0; k < teeth; k++) {
          var tx = sp.cx * T + 2 + k * tw;
          c.fillStyle = P.spike;
          c.beginPath();
          if (sp.dir === 'up') {
            var baseY = r.y + r.h;
            c.moveTo(tx, baseY); c.lineTo(tx + tw / 2, r.y); c.lineTo(tx + tw, baseY);
          } else {
            var topY = r.y;
            c.moveTo(tx, topY); c.lineTo(tx + tw / 2, r.y + r.h); c.lineTo(tx + tw, topY);
          }
          c.closePath(); c.fill();
          c.fillStyle = P.spikeDark;
          c.fillRect(tx + tw / 2 - 0.5, sp.dir === 'up' ? r.y + 1 : r.y + r.h - 3, 1, 2);
        }
      }
    }

    function drawCrushers(c) {
      for (var i = 0; i < crushers.length; i++) {
        var cr = crushers[i];
        if (cr.landed) continue; // landed ones are baked into grid tiles
        var x = Math.round(cr.x), y = Math.round(cr.y);
        c.fillStyle = P.crush; c.fillRect(x, y, cr.w, cr.h);
        c.fillStyle = P.crushTop; c.fillRect(x, y, cr.w, 3);
        // teeth at the bottom
        c.fillStyle = P.spike;
        for (var k = 0; k < 4; k++) {
          var tx = x + k * 4;
          c.beginPath(); c.moveTo(tx, y + cr.h); c.lineTo(tx + 2, y + cr.h + 4); c.lineTo(tx + 4, y + cr.h); c.closePath(); c.fill();
        }
        c.fillStyle = P.crushBolt;
        c.fillRect(x + 3, y + 6, 2, 2); c.fillRect(x + cr.w - 5, y + 6, 2, 2);
      }
    }

    function drawWalls(c) {
      for (var i = 0; i < walls.length; i++) {
        var wl = walls[i];
        var x = Math.round(wl.x), y = Math.round(wl.y);
        c.fillStyle = P.spikeDark; c.fillRect(x, y, wl.w, wl.h);
        c.fillStyle = P.spike;
        var pointLeft = wl.vx < 0;
        for (var k = 0; k < 3; k++) {
          var ty = y + k * ((wl.h) / 3);
          c.beginPath();
          if (pointLeft) { c.moveTo(x, ty); c.lineTo(x - 4, ty + wl.h / 6); c.lineTo(x, ty + wl.h / 3); }
          else { c.moveTo(x + wl.w, ty); c.lineTo(x + wl.w + 4, ty + wl.h / 6); c.lineTo(x + wl.w, ty + wl.h / 3); }
          c.closePath(); c.fill();
        }
      }
    }

    function drawDoor(c) {
      var x = Math.round(door.x), yb = Math.round(door.y);
      var w = 14, h = 22;
      var glow = 0.5 + 0.5 * Math.sin(t * 4);
      c.globalAlpha = 0.25 + 0.25 * glow;
      c.fillStyle = P.doorGlow;
      c.fillRect(x - w / 2 - 2, yb - h - 2, w + 4, h + 2);
      c.globalAlpha = 1;
      c.fillStyle = P.doorFrame; c.fillRect(x - w / 2 - 1, yb - h - 1, w + 2, h + 1);
      c.fillStyle = P.door; c.fillRect(x - w / 2, yb - h, w, h);
      // spider emblem
      c.fillStyle = P.doorGlow;
      c.fillRect(x - 1, yb - 15, 2, 9);
      c.fillRect(x - 4, yb - 12, 8, 1);
      c.save(); c.translate(x, yb - 11); c.strokeStyle = P.doorGlow; c.lineWidth = 1;
      for (var a = 0; a < 6; a++) {
        var an = a / 6 * 6.283;
        c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(an) * 4, Math.sin(an) * 4 - 1); c.stroke();
      }
      c.restore();
    }

    function limb(c, ax, ay, bx, by, cx2, cy2, c1, c2, w) {
      c.lineCap = 'round'; c.lineWidth = w;
      c.strokeStyle = c1; c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
      c.strokeStyle = c2; c.beginPath(); c.moveTo(bx, by); c.lineTo(cx2, cy2); c.stroke();
    }
    function drawSpidey(c, x, y, face, pose, phase) {
      c.save(); c.translate(Math.round(x), Math.round(y)); c.scale(face, 1);
      var lp = Math.sin(phase), lp2 = Math.sin(phase + Math.PI);
      if (pose === 'run') {
        limb(c, -1, 2, -1 + lp * 3, 5, -1 + lp * 5, 7, P.blue, P.red, 2.5);
        limb(c, 1, 2, 1 + lp2 * 3, 5, 1 + lp2 * 5, 7, P.blue, P.red, 2.5);
      } else if (pose === 'jump') {
        limb(c, -1, 2, -4, 4, -3, 6, P.blue, P.red, 2.5);
        limb(c, 1, 2, 4, 5, 6, 6, P.blue, P.red, 2.5);
      } else {
        limb(c, -1, 2, -2, 5, -2, 7, P.blue, P.red, 2.5);
        limb(c, 1, 2, 2, 5, 2, 7, P.blue, P.red, 2.5);
      }
      c.fillStyle = P.red; c.fillRect(-3, -5, 7, 6);
      c.fillStyle = P.blue; c.fillRect(-3, 0, 7, 2);
      c.fillStyle = P.ink; c.fillRect(0, -3, 1, 3);
      if (pose === 'run') {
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
      c.fillStyle = P.eye; c.fillRect(0, -11, 4, 3); c.fillRect(-3, -11, 2, 3);
      c.restore();
    }
    function drawPlayer(c) {
      var pose = player.onGround ? (Math.abs(player.vx) > 12 ? 'run' : 'idle') : 'jump';
      drawSpidey(c, player.x, player.y, player.face, pose, player.runPhase);
    }

    function drawParticles(c) {
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        c.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
        c.fillStyle = p.col; c.fillRect(Math.round(p.x), Math.round(p.y), p.sz, p.sz);
      }
      c.globalAlpha = 1;
    }
    function drawPopups(c) {
      for (var i = 0; i < popups.length; i++) {
        var p = popups[i];
        c.globalAlpha = Math.max(0, Math.min(1, p.life * 1.6));
        text(c, p.s, Math.round(p.x), Math.round(p.y), 8, P.gold, 'center');
      }
      c.globalAlpha = 1;
    }

    function drawHUD(c) {
      text(c, 'DEATHS ' + pad(deaths, 3), 10, 10, 8, P.text);
      text(c, 'LEVEL ' + (levelIdx + 1) + '/' + LEVELS.length, VW / 2, 10, 8, P.gold, 'center');
      if (best > 0) text(c, 'BEST ' + pad(best, 3), VW - 10, 10, 8, P.text, 'right');
      // taunt for first ~2.6s of a level
      if (state === 'playing' && t - levelStartT < 2.6 && def) {
        c.globalAlpha = clamp(2.6 - (t - levelStartT), 0, 1);
        text(c, def.taunt, VW / 2, 30, 8, 'rgba(242,239,233,0.85)', 'center');
        c.globalAlpha = 1;
      }
    }

    function drawTitle(c) {
      // mini scene: a spike strip and a teasing door
      c.fillStyle = P.tile; c.fillRect(0, 224, VW, 48);
      c.fillStyle = P.tileEdge; c.fillRect(0, 224, VW, 3);
      drawSpidey(c, 90 + Math.sin(t * 2) * 6, 217, 1, 'idle', 0);
      // taunting spikes
      c.fillStyle = P.spike;
      for (var k = 0; k < 5; k++) {
        var tx = 140 + k * 14, pop = Math.max(0, Math.sin(t * 3 + k)) * 10;
        c.beginPath(); c.moveTo(tx, 224); c.lineTo(tx + 7, 224 - pop); c.lineTo(tx + 14, 224); c.closePath(); c.fill();
      }
      text(c, '* RAGE MODE *', VW / 2, 36, 8, P.gold, 'center');
      c.font = '24px "Press Start 2P", monospace';
      c.textAlign = 'center'; c.textBaseline = 'top';
      c.fillStyle = P.blue; c.fillText('SPIDEY', VW / 2 + 3, 57);
      c.fillStyle = P.red; c.fillText('SPIDEY', VW / 2, 54);
      c.fillStyle = P.darkRed; c.fillText('DEVIL', VW / 2 + 3, 89);
      c.fillStyle = P.text; c.fillText('DEVIL', VW / 2, 86);
      text(c, 'THE LEVEL WANTS YOU DEAD.', VW / 2, 128, 8, P.gold, 'center');
      text(c, '5 LEVELS. FEWEST DEATHS WINS.', VW / 2, 144, 8, P.text, 'center');
      if (TOUCH) text(c, 'USE THE ON-SCREEN PAD', VW / 2, 162, 8, P.text, 'center');
      else text(c, 'ARROWS MOVE · SPACE JUMP · P PAUSE', VW / 2, 162, 8, P.text, 'center');
      if (best > 0) text(c, 'BEST ' + best + ' DEATHS', VW / 2, 182, 8, P.text, 'center');
      if (blink(1.2, 0.65)) text(c, TOUCH ? 'TAP TO START' : 'CLICK OR PRESS SPACE TO START', VW / 2, 202, 8, P.text, 'center');
    }
    function drawIntro(c) {
      c.fillStyle = 'rgba(7,7,11,0.8)'; c.fillRect(0, 0, VW, VH);
      text(c, 'LEVEL ' + (levelIdx + 1), VW / 2, 98, 16, P.red, 'center');
      text(c, def.name, VW / 2, 126, 8, P.gold, 'center');
    }
    function drawDying(c) {
      if (!REDUCED) {
        var fl = Math.max(0, 0.4 - (t - stateAt));
        if (fl > 0) { c.fillStyle = 'rgba(230,36,41,' + fl.toFixed(3) + ')'; c.fillRect(0, 0, VW, VH); }
      }
      text(c, deadReason, VW / 2, 110, 8, P.red, 'center');
      text(c, 'DEATHS ' + deaths, VW / 2, 128, 8, P.text, 'center');
    }
    function drawClear(c) {
      c.fillStyle = 'rgba(7,7,11,0.6)'; c.fillRect(0, 0, VW, VH);
      text(c, 'LEVEL CLEAR!', VW / 2, 110, 16, P.gold, 'center');
    }
    function drawWin(c) {
      c.fillStyle = 'rgba(7,7,11,0.82)'; c.fillRect(0, 0, VW, VH);
      if (!REDUCED && Math.random() < 0.14) burst(40 + Math.random() * (VW - 80), 50 + Math.random() * 110, Math.random() < 0.5 ? P.gold : P.red, 8);
      text(c, 'YOU BEAT', VW / 2, 70, 16, P.gold, 'center');
      text(c, 'THE DEVIL!', VW / 2, 92, 16, P.gold, 'center');
      text(c, 'ALL 5 LEVELS CLEAR', VW / 2, 124, 8, P.text, 'center');
      text(c, 'TOTAL DEATHS ' + deaths, VW / 2, 142, 8, P.text, 'center');
      if (newBest && blink(0.6, 0.6)) text(c, 'NEW RECORD!', VW / 2, 158, 8, P.gold, 'center');
      else if (best > 0) text(c, 'BEST ' + best + ' DEATHS', VW / 2, 158, 8, P.text, 'center');
      if (t - stateAt > 0.8 && blink(1.2, 0.65)) text(c, 'TAP FOR TITLE', VW / 2, 182, 8, P.text, 'center');
    }
    function drawPaused(c) {
      c.fillStyle = 'rgba(7,7,11,0.55)'; c.fillRect(0, 0, VW, VH);
      text(c, 'PAUSED', VW / 2, 108, 16, P.text, 'center');
      if (blink(1.2, 0.65)) text(c, TOUCH ? 'TAP TO RESUME' : 'PRESS P OR TAP TO RESUME', VW / 2, 140, 8, P.gold, 'center');
    }

    function render() {
      var c = ctx, sx = 0, sy = 0;
      if (shake > 0) { sx = Math.round((Math.random() * 2 - 1) * shake * 4); sy = Math.round((Math.random() * 2 - 1) * shake * 4); }
      c.save(); c.translate(sx, sy);
      drawSky(c);
      drawSkyline(c, 70, P.far, 17.3);
      drawSkyline(c, 44, P.mid, 51.9);
      if (state === 'title') { drawTitle(c); }
      else {
        drawTiles(c);
        drawDoor(c);
        drawSpikes(c);
        drawCrushers(c);
        drawWalls(c);
        if (state !== 'dying') drawPlayer(c);
        drawParticles(c);
        drawPopups(c);
        drawHUD(c);
        if (state === 'intro') drawIntro(c);
        if (state === 'dying') drawDying(c);
        if (state === 'clear') drawClear(c);
        if (state === 'paused') drawPaused(c);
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
      lastTs = ts; t += dt; acc += dt;
      var step = 1 / 120;
      while (acc >= step) { if (state === 'playing') physics(step); acc -= step; }
      fx(dt); render();
    }

    loadLevel(0);
    setState('title');
    raf = requestAnimationFrame(frameTick);

    var api = {
      destroy: function () {
        destroyed = true; cancelAnimationFrame(raf);
        canvas.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        if (io) io.disconnect();
        if (frame.parentNode) frame.parentNode.removeChild(frame);
      },
      start: function () { if (state === 'title') startRun(); },
      restart: function () { startRun(); },
      setInput: function (o) {
        for (var k in o) {
          if (!(k in input)) continue;
          var nv = !!o[k];
          if (k === 'jump') {
            if (nv && !input.jump) jumpPressed();
            else if (!nv && input.jump && player.vy < JUMP_CUT) player.vy = JUMP_CUT;
          }
          input[k] = nv;
        }
      },
      // deterministic, rAF-independent stepping for verification
      step: function (frames, dt) {
        dt = dt || 1 / 60;
        for (var i = 0; i < frames; i++) {
          t += dt; acc += dt;
          var s = 1 / 120;
          while (acc >= s) { if (state === 'playing') physics(s); acc -= s; }
          fx(dt);
        }
        return api.getState();
      },
      renderNow: function () { render(); return true; },
      skipIntro: function () { if (state === 'intro') setState('playing'); },
      warpLevel: function (n) { loadLevel(clamp(n, 0, LEVELS.length - 1)); setState('intro'); },
      teleport: function (cx, cy) {
        player.x = cx * T + T / 2;
        player.y = (cy != null ? cy : def.start.cy) * T + T - PH / 2 - 0.5;
        player.vx = 0; player.vy = 0;
      },
      getState: function () {
        return {
          state: state, level: levelIdx + 1, deaths: deaths, best: best,
          x: Math.round(player.x), y: Math.round(player.y), onGround: player.onGround,
          doorX: Math.round(door.x), doorCol: Math.round((door.x - T / 2) / T),
          spikes: liveSpikes.length, crushers: crushers.length, walls: walls.length,
          fallingCrushers: crushers.filter(function (c) { return !c.landed; }).map(function (c) { return { x: Math.round(c.x), y: Math.round(c.y) }; }),
          landedCrushers: crushers.filter(function (c) { return c.landed; }).map(function (c) { return Math.round(c.x); }),
          wallList: walls.map(function (w) { return { x: Math.round(w.x), vx: w.vx }; }),
        };
      },
    };
    window.__spideyDevil = api;
    return api;
  }

  /* ---------------- React wrapper for the dc-runtime ---------------- */
  function SpideyDevil() {
    var hostRef = React.useRef(null);
    React.useEffect(function () {
      var game = createGame(hostRef.current);
      return function () { game.destroy(); };
    }, []);
    return React.createElement('div', { ref: hostRef, style: { width: '100%' } });
  }

  window.SpideyDevil = SpideyDevil;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports.SpideyDevil = SpideyDevil;
  }
})();

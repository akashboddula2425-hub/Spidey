# Prompt — Retro Spider-Man Game for the Spidey Fan Site

## Original prompt

> in this website create a retro spiderman game and implement in it when ever the user open the
> website atlast the spiderman game should present and it can playable in the website

## Improved prompt

Use this version when asking an AI (or a developer) to build the feature:

---

**Role:** You are a senior front-end game developer working on the Spidey fan site in `deploy/`
(a static site rendered by the custom `dc-runtime` in `support.js`, where `Home.dc.html` holds an
`<x-dc>` template and a `data-dc-script` logic class).

**Goal:** Add a playable, retro-style Spider-Man mini-game called **"Spidey Swing"** as the final
section of the homepage, so every visitor who scrolls to the end of the site finds the game waiting
and can play it directly in the browser — no install, no page change.

**Gameplay requirements:**
1. Endless side-scrolling web-swinging game on an HTML `<canvas>`:
   - **Hold** (Space / ArrowUp / W / mouse / touch) → shoot a web to an anchor point ahead and
     above, then swing on it with pendulum physics (gravity + rope constraint).
   - **Release** → let go and fly with conserved momentum.
2. Procedurally generated night-time city: rooftops to avoid, gaps to clear, parallax skyline,
   stars and moon. Touching a building = "SPLAT!", falling off the bottom = game over.
3. Scoring: distance travelled in meters, plus +25 bonus tokens floating over the gaps.
   Persist the best score in `localStorage` and show `SCORE` / `BEST` in a HUD.
4. Three states: title screen (instructions + blinking "press to start"), playing, and a
   game-over panel with score, best, "NEW BEST!" flash, and instant restart.
5. Start each run mid-swing so the first thing a new player learns is "release to fly".

**Retro presentation:**
- Low internal resolution (480×270) upscaled with `image-rendering: pixelated`; CRT scanline +
  vignette overlay; "Press Start 2P" pixel font for all in-game text.
- Original code-drawn pixel-art hero in the classic red/blue suit with big white eyes — distinct
  poses for swinging, falling and hanging; rotation follows the swing.
- Chiptune-style sound effects synthesized with WebAudio (thwip, token pickup, crash, game-over
  jingle) — no audio assets — plus a visible SFX ON/OFF toggle persisted in `localStorage`.
- Match the site's visual language: `#E62429` red, `#07070b` ink, Anton/Bangers headings,
  comic-style copy ("Insert coin!", "THWIP!").

**Integration requirements:**
- Ship the game as a standalone `deploy/spidey-game.js` exposing a React component
  (`window.SpideyGame`) and mount it from the template with
  `<x-import component-from-global-scope="SpideyGame" from="./spidey-game.js">`.
- Add the new `#game` "SPIDEY ARCADE" section as the **last content section before the footer**,
  with an arcade-cabinet style frame and control-hint chips.
- Add "ARCADE" to the top navigation and "Spidey Arcade" to the footer links.
- Keyboard input must only be captured while the game is on screen (IntersectionObserver), so
  Space never hijacks normal page scrolling; the game loop must pause when off-screen or in a
  hidden tab.
- Responsive: canvas scales to its container, works with mouse, keyboard and touch
  (`touch-action: none`), and cleans up all listeners on unmount.

**Acceptance criteria:**
- Opening the site and scrolling to the bottom always shows the game, ready to play.
- A full play loop works: start → swing → score → die → restart, with the best score surviving
  a page reload.
- No console errors; the rest of the page (video hero, poster tilt cards, quote scenes) is
  unaffected.

---

## What was improved and why

| Original | Improved |
| --- | --- |
| "create a retro spiderman game" | Names a concrete genre (web-swinging endless arcade), exact controls, physics, scoring, and win/lose rules — "retro" is pinned down to resolution, font, scanlines, palette and chiptune audio. |
| "implement in it when ever the user open the website atlast" | Translated into a precise placement requirement: the final `#game` section before the footer, plus nav/footer links so it is discoverable. |
| "it can playable in the website" | Expanded into real playability constraints: mouse + keyboard + touch, no scroll hijacking, responsive canvas, pause off-screen, persistent best score. |
| (missing) | Added integration details for this specific codebase (`dc-runtime`, `x-import`, separate JS file) and testable acceptance criteria. |

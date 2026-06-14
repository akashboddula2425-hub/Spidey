# 🕷️ Spidey — A Fan-Made Tribute

A visually stunning, fully interactive Spider-Man fan tribute website featuring cinematic design, iconic quotes, movie showcases, and a **5-game retro arcade** — all built with pure HTML, CSS, and JavaScript.

> *"With great power comes great responsibility."*

![Spider-Man](deploy/assets/spidey-face.png)

---

## 🎮 The Spidey Arcade

The heart of the site — five fully playable browser games, no installs needed:

| # | Game | Genre | Description |
|---|------|-------|-------------|
| 01 | **Spidey Swing** | Web-Swing Arcade | Hold to thwip a web and swing, release to fly. Chain tokens for combos, grab shields, dodge hunter drones — swing from Queens to Coney Island. |
| 02 | **Spidey Quest** | Side-Scrolling Platformer | Run and jump across three rooftop levels. Thwip webs to wrap goblin bots and drones, stomp enemies, grab tokens, and reach the spider flag. |
| 03 | **Spidey Devil** | Troll Platformer | A "Level Devil"-style rage game — floors drop out, spikes pop up, crushers fall, and the door runs away. 5 brutal levels, instant respawn, no mercy. |
| 04 | **Spidey Run** | Endless Runner | "Subway Surfers"-style three-lane runner. Switch lanes, jump barriers, slide under bars, grab coins, and thwip webs to take down monsters. |
| 05 | **Spidey Fight** | Versus Brawler | "Tekken"-style one-on-one fighter. Spider-Man vs Sandman, Shocky, and Green Goblin across three levels. Punch, kick, web-shot, and block. |

---

## 🌐 Website Sections

- **Hero Section** — Cinematic video intro with animated Spider-Man branding
- **Iconic Quotes** — The most memorable Spider-Man lines across the multiverse
- **Movie Showcase** — Homecoming, Far From Home, No Way Home, and Brand New Day
- **Fan Art Gallery** — Community artwork and sketches
- **Spidey Arcade** — 5 playable retro games (see above)
- **Footer** — With web-slinging flair

---

## 🛠️ Tech Stack

- **HTML5** — Semantic structure with SEO meta tags
- **CSS3** — Glassmorphism, gradients, animations, responsive design
- **Vanilla JavaScript** — All 5 games written in pure JS (no frameworks)
- **Google Fonts** — Anton, Bangers, Archivo, Press Start 2P
- **DC Components** — Lightweight component system via `support.js`

---

## 🚀 Getting Started

### Run Locally

```bash
# Navigate to the deploy folder
cd deploy

# Start a local server
python -m http.server 8080

# Open in browser
# http://localhost:8080
```

### Deploy to Netlify

1. Go to [app.netlify.com](https://app.netlify.com)
2. Click **Add new site** → **Deploy manually**
3. Drag and drop the `deploy` folder
4. Your site is live! 🎉

---

## 📁 Project Structure

```
spyder-game/
├── deploy/
│   ├── index.html            # Entry point (redirects to Home.dc.html)
│   ├── Home.dc.html          # Main website
│   ├── support.js            # DC component runtime
│   ├── spidey-game.js        # Game 01: Spidey Swing
│   ├── spidey-quest.js       # Game 02: Spidey Quest
│   ├── spidey-devil.js       # Game 03: Spidey Devil
│   ├── spidey-run.js         # Game 04: Spidey Run
│   ├── spidey-fight.js       # Game 05: Spidey Fight
│   └── assets/               # Images, videos, and media
└── README.md
```

---

## 📜 Disclaimer

This is a **fan-made, non-commercial project** created purely out of love for Spider-Man. All Spider-Man characters, names, and related media are trademarks of **Marvel Entertainment / Sony Pictures**. No copyright infringement intended.

---

Made with 🕸️ by **__levi_24@__**

# Lunar Tuner — install on iPhone

This is a PWA (Progressive Web App). No App Store, no Xcode. You host the
folder on any HTTPS URL, then add it to your iPhone's home screen.

## What's in this folder

- `index.html`, `app.js` — the app
- `app.jsx` — original source (compiled to `app.js` already; safe to ignore)
- `manifest.webmanifest`, `sw.js` — PWA manifest + service worker (offline cache)
- `vendor/` — React 18 production build, vendored locally so nothing loads from CDN
- `assets/moon-crescent.jpg` — background image
- `icons/` — moon-glyph icons for the home screen
- `make-icons.py` — script that regenerates the icons (only needed if you want to change the glyph)

## Why HTTPS is required

iOS Safari blocks **microphone access** and **service workers** on plain
HTTP, except on `localhost`. So you need an HTTPS URL.

## Three ways to host it

### Option 1 — GitHub Pages (free, recommended)

1. Create a new GitHub repo, e.g. `lunar-tuner`.
2. Drag this folder's contents into the repo (or `git push` it).
3. In repo Settings → Pages → "Deploy from branch" → `main` / root → Save.
4. Wait a minute, then visit `https://<your-username>.github.io/lunar-tuner/`.

### Option 2 — Netlify / Vercel drop (also free)

- Netlify: go to <https://app.netlify.com/drop> and drag the folder. You get
  an HTTPS URL instantly.
- Vercel: `npx vercel` from inside this folder, follow prompts.

### Option 3 — Local-only via your Mac (same Wi-Fi as your iPhone)

Service workers work over HTTPS or `localhost` only. To reach a Mac from an
iPhone over the LAN you need an HTTPS tunnel. Easiest:

```sh
# from inside this folder
npx serve .                    # serves on http://localhost:3000

# in another terminal
npx --yes localtunnel --port 3000     # gives you an https://*.loca.lt URL
# or:
ngrok http 3000                       # gives you an https://*.ngrok.io URL
```

Open that HTTPS URL on your iPhone.

## Add to home screen (iPhone)

1. Open the HTTPS URL **in Safari** (not Chrome — only Safari can install PWAs on iOS).
2. Tap the **Share** button (square with up-arrow).
3. Scroll down → **Add to Home Screen**.
4. Confirm. A moon icon appears on your home screen.

Tap the icon — it opens fullscreen, no Safari chrome, just like a native app.
The first launch needs internet (so the service worker can cache everything);
after that it works offline.

## First-run notes

- The app will ask for **microphone permission** the first time you tap
  "Enable Microphone." Grant it.
- If you ever don't see updates after redeploying, on the iPhone: long-press
  the home-screen icon → Remove App, then re-add it.

## Regenerating icons

If you want to redesign the moon glyph, edit `make-icons.py` and run:

```sh
python3 -m pip install --user Pillow
python3 make-icons.py
```

That rewrites everything under `icons/`.

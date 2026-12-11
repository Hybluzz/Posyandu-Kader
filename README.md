# Portal Belajar Kader – Posyandu Mawar 3 Made

Static web app (no build step) with training videos and a memorization assistant for Posyandu cadres.

## Structure
```
index.html      – markup
css/style.css   – custom styles
js/app.js       – app logic
```

## Run locally
Open `index.html` in a browser, or serve the folder:
```
python3 -m http.server 8000
```

## Deploy on GitHub Pages
Settings → Pages → Deploy from branch → `main` / root.

## Notes
- Tailwind, Lucide, Marked, and Google Fonts load from CDNs (internet required).
- The Gemini API key is stored in the browser's `localStorage` only; never commit a key.

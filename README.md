# PYROSIM 3D — Symulator Pożarów Lasu (GitHub Pages)

Trójwymiarowy symulator rozprzestrzeniania się pożarów lasu w przeglądarce z fizyką działającą w **Inline Web Workerze (Blob)** i optymalizacją **Active Tile Chunking**.

## Struktura plików
- `index.html` — interfejs HUD, modale misji i `importmap` dla Three.js
- `styles.css` — style paneli telemetrycznych
- `app.js` — renderer Three.js, shadery GLSL (Blackbody, FLIR, zwęglenie), audio Web Audio API oraz inline Blob Web Worker (siatka 224×224×3 + Stable Fluids 80×80)
- `.nojekyll` — wyłącza przetwarzanie Jekyll na GitHub Pages

## Uruchomienie na GitHub Pages
1. Wrzuć zawartość archiwum do katalogu głównego repozytorium na GitHubie.
2. Włącz **Settings → Pages → Deploy from a branch (`main` / `/(root)`)**.

## Testowanie lokalne
Uruchom lokalny serwer HTTP w folderze z plikami (ze względu na `type="module"`):
```bash
python3 -m http.server 8000
```
Następnie otwórz `http://localhost:8000`.

Jesus is Lord

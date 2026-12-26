# PYROSIM 3D — Symulator Pożarów Lasu (GitHub Pages)

Trójwymiarowy symulator rozprzestrzeniania się pożarów lasu w przeglądarce. Fizyka działa w modułowym Web Workerze i wykorzystuje optymalizację **Active Tile Chunking**.

## Naloty i podgląd zagrożenia

- Wybierz wodę lub retardant i przeciągnij kursor od początku do końca pasa zrzutu. Strzałka pokazuje kurs przed zatwierdzeniem. Pojedyncze kliknięcie uruchamia krótki nalot.
- Pomarańczowy znacznik ostrzega o ogniu w pobliżu zabudowania. Na minimapie zielony oznacza obiekt bezpieczny, a czerwony zniszczony.
- Jasne drogi szutrowe na terenie i minimapie wyznaczają pasy bez paliwa. W trybie **Termo FLIR** legenda pokazuje skalę temperatury w °C.
- Przycisk głośnika włącza dźwięk. Suwak **Głośność (Master)** reguluje jednocześnie odgłosy otoczenia i sygnały.

## Struktura plików

| Ścieżka | Zawartość |
| --- | --- |
| `index.html` | HUD, modale misji i `importmap` dla Three.js |
| `styles.css`, `styles/` | Arkusz wejściowy oraz style bazowe, paska telemetrycznego, paneli i modali |
| `app.js`, `src/simulator.js` | Punkt wejścia, połączenie modułów i pętla animacji |
| `src/simulation/` | Web Worker, termodynamika 224×224×3, solver wiatru 80×80 i wymiana buforów z rendererem |
| `src/world/` | Generowanie terenu, rzek i biomów oraz przeliczanie współrzędnych |
| `src/render/` | Scena Three.js, shadery, efekty i ustawienia jakości grafiki |
| `src/game/` | Scenariusze, budżet, cele misji, narzędzia i zdarzenia burzowe |
| `src/ui/`, `src/audio/` | HUD, minimapa, obsługa sterowania i Web Audio |
| `.nojekyll` | Wyłączenie przetwarzania Jekyll na GitHub Pages |

## Uruchomienie na GitHub Pages

1. Umieść pliki projektu wraz z podkatalogami w katalogu głównym repozytorium na GitHubie.
2. Włącz **Settings → Pages → Deploy from a branch (`main` / `/(root)`)**.

## Testowanie lokalne

Uruchom lokalny serwer HTTP w katalogu głównym projektu.

```bash
python3 -m http.server 8000
```
Następnie otwórz `http://localhost:8000`.

Jesus is Lord

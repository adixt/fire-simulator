# PYROSIM 3D — Symulator Pożarów Lasu (GitHub Pages)

Trójwymiarowy symulator rozprzestrzeniania się pożarów lasu w przeglądarce. Fizyka działa w modułowym Web Workerze i wykorzystuje optymalizację **Active Tile Chunking**.

## Naloty i podgląd zagrożenia

- Wybierz wodę lub retardant i przeciągnij kursor od początku do końca pasa zrzutu. Strzałka pokazuje kurs przed zatwierdzeniem. Pojedyncze kliknięcie uruchamia krótki nalot.
- Pomarańczowy znacznik ostrzega o ogniu w pobliżu zabudowania. Na minimapie zielony oznacza obiekt bezpieczny, a czerwony zniszczony.
- Jasne drogi szutrowe na terenie i minimapie wyznaczają pasy bez paliwa. W trybie **Termo FLIR** legenda pokazuje skalę temperatury w °C.
- Przycisk głośnika włącza dźwięk. Suwak **Głośność (Master)** reguluje jednocześnie odgłosy otoczenia i sygnały.

## Cykl dobowy i dogaszanie

- Domyślnie upływ czasu (cykl dzień/noc) jest wyłączony, aby oświetlenie było stabilne i dobrze widoczne. Możesz włączyć opcję **Upływ czasu (dzień/noc)** w lewym panelu: doba trwa wtedy 144 sekundy symulacji i zatrzymuje się podczas pauzy. Panel prognozy pokazuje porę dnia i bieżącą wilgotność. Suwaki wiatru i wilgotności ustawiają wartości bazowe. W nocy wiatr słabnie, a paliwo chłonie wilgoć. W południe paliwo wysycha szybciej i mocniej się pali.
- Nad komórkami rozgrzanymi powyżej 600°C odparowuje większość wody z samolotu. Obłok pary pokazuje miejsce parowania, a panel prognozy podaje jego najwyższy udział w ostatniej serii zrzutów.
- Po przejściu ognia użyj **Termo FLIR** i inspektora, żeby znaleźć żar w pniach. Wóz gaśniczy pomaga go dogasić. Silny wiatr może ponownie rozpalić wysuszone zgliszcza.

## Jednostki i przejazd

- **Flota zależna od scenariusza (Laboratorium i kampanie):** wszystkie scenariusze korzystają z tych samych, ulepszonych mechanik gaszenia, różniąc się składem floty i liczbą mostów:
  - **Laboratorium (Sandbox):** 3 buldożery, 4 wozy gaśnicze, 2 Canadairy CL-415, 2 tankowce Phos-Chek, 2 śmigłowce Bambi, 2 mosty.
  - **Misja 1 („Bór”):** 2 buldożery, 3 wozy, 1 Canadair, 1 Phos-Chek, 1 śmigłowiec, 1 most.
  - **Misja 2 (Wąwóz):** 2 buldożery, 2 wozy, 1 Canadair, 2 Phos-Chek, 1 śmigłowiec, zbiornik ppoż. przy tartaku.
  - **Misja 3 (Sucha Burza):** 2 buldożery, 3 wozy, 2 Canadairy, 1 Phos-Chek, 1 śmigłowiec, 2 mosty.
  - **Misja 4 (Przełęcz Wiatrów):** 2 buldożery, 3 wozy, 2 Canadairy, 1 Phos-Chek, 1 śmigłowiec, 2 mosty — obrona dwóch osad przy zmiennym wietrze.
  - **Misja 5 (Nocne Dogaszanie):** 2 buldożery, 3 wozy, 1 Canadair, 1 Phos-Chek, 2 śmigłowce, 1 most — cykl dobowy włączony domyślnie i ukryte zarzewia w zgliszczach.
  - **Rekordy i Losowa Misja:** najlepsze oceny (`S/A/B/C`) oraz spalony obszar zapisują się w `localStorage` na kartach misji, a przycisk **🎯 Losowa Misja** generuje powtarzalne wyzwanie na losowym seedzie.
- **Lotnictwo i śmigłowiec:** samoloty mają maksymalną długość zrzutu **85 m** (widoczną przy kursorze) i zrzucają widoczną kurtynę wody lub czerwonego retardantu. Canadairy tankują na rzece, a tankowce Phos-Chek przeładowują się 18 s. **Śmigłowiec Bambi Bucket** (`6`) wykonuje precyzyjny zrzut wody z zawisu (mniejsze parowanie nad rdzeniem pożaru) i nabiera wodę z rzeki lub ocalałego zbiornika ppoż.
- **Wóz gaśniczy:** kliknięcie punktu wysyła wóz na **pozycję obronną**; wyposażony w **działko wodne o zasięgu 20 m** (pierścień widoczny przy kursorze i po zaznaczeniu wozu), automatycznie celuje w najbliższą zbliżającą się krawędź ognia lub żaru i gasi ją widocznym łukiem wody (z kłębami pary przy trafieniu gorącego ognia). Tryb **zraszania prewencyjnego** (`💦` w panelu Floty lub klawisz `P`) nawilża suchą ściółkę i strefę przy obiektach w zasięgu działka (zachowując rezerwę wody). Ze zbiornika wody (100%) korzysta przy pracy i strzelaniu, a po wyczerpaniu sam jedzie zatankować nad najbliższy bezpieczny brzeg rzeki lub przy ocalałym **zbiorniku ppoż.** i wraca do zadania.
- **Buldożer, pasy mineralne i retardant:** buldożer wycina paliwo wszystkich 3 warstw do zera (wraz z usunięciem drzew z pasa) i pozostawia wyraźny pas ziemi mineralnej. Pasy mineralne oraz bariery z retardantu Phos-Chek skutecznie zatrzymują front ognia bez przenoszenia fal cieplnych po jałowym gruncie. Silny wiatr z intensywnego pożaru koronowego potrafi wyrzucać żagwie (blokowane przez wilgoć, pasy mineralne i retardant), a w misjach bez burzy wczesne zwycięstwo aktywuje się po wygaśnięciu aktywnego ognia i zarzewi zagrożonych ponownym zapłonem.
- **Kontrola taktyczna, mosty, A\* i panel Floty:** mosty łączą oba brzegi rzeki, dojazd automatycznie omija przeszkody i ogień (A\*), a zablokowane pojazdy szukają objazdu lub wycofują się ze strefy żaru. Brak bezpiecznej drogi do wody zgłasza status **Brak drogi do wody** (z ograniczoną częstotliwością ponawiania A\*). Podczas rysowania trasy widać na żywo trasę dojazdu A\*, koszt i powód ewentualnej blokady przy kursorze. Kliknięcie jednostki w panelu **Jednostki** (lub klawisz `Tab`) zaznacza ją i pozwala przekierować nowym przeciągnięciem (`Esc` odznacza), a **`Alt/Ctrl + przeciągnij`** dopisuje kolejne odcinki do kolejki rozkazów (maks. 4, widoczne na trasie 3D). Rozkazy działają także podczas pauzy z natychmiastowym podglądem 3D; zwilżone strefy i ukryte zarzewia w zgliszczach są widoczne także poza trybem FLIR (na terenie 3D i minimapie).
- **Kamera i balans kampanii:** obrót kamery działa przez `PPM`, `Shift+LPM` oraz klawisze `Q`/`E`; `C` centruje widok. W kampaniach startowym narzędziem jest bezpiecznie **Wóz gaśniczy**, suwaki pogody są zablokowane, regeneracja budżetu i obrażenia budynków skalują się wyłącznie z czasem symulacji (`1x`/`2x`/`4x`), Misja 3 pokazuje pasek celu ocalałego lasu (`>65%`), a całkowite ugaszenie pożaru w misjach bez burzy kończy się wczesnym zwycięstwem. Skorygowano koszty (**Wóz** od `60 pkt`, **Śmigłowiec** `75 pkt`) i progi ocen S/A/B/C per misja.
- **UX/UI i czytelność taktyczna:** oba panele boczne można zwijać przyciskami przy krawędzi (`◀`/`▶`), sekcja **Telemetria komórki** rozwija się automatycznie po wyborze Inspektora, przyciski narzędzi `2–6` pokazują plakietki dostępności i czasu przeładowania (`⏳`), a na dole ekranu działa kontekstowy pasek podpowiedzi oraz wyraźny baner **PAUZA**. Komunikaty radiowe o zagrożeniu, zniszczeniu, piorunie i problemach floty można kliknąć (`📍`), aby natychmiast przenieść kamerę na miejsce zdarzenia. Pojazdy można zaznaczać i przekierowywać kliknięciem/przeciągnięciem bezpośrednio w widoku 3D, a minimapa pokazuje także ramkę widoku kamery oraz ikony samolotów i śmigłowców w locie.
- **Prognoza wyprzedzająca, opady, przeciwogień i Laboratorium:** w scenariuszach burzowych karta **Prognoza pogody** z wyprzedzeniem 20 s zapowiada docelowy kierunek zwrotu wiatru oraz odlicza czas do kolejnego pioruna. Suwak **Opady (Deszcz)** w Laboratorium (zapisywany w linku URL `?rain=...`) dodaje deszcz 3D nachylony od wiatru, podnosi wilgotność paliw, chłodzi ogień i tłumi przerzuty żagwi (automatycznie ukrywany w trybie FLIR). W kampaniach narzędzie `1` działa jako płatny **Przeciwogień** (`15 pkt`, pas przyziemny bez bezpośredniego podpalania koron), a w Laboratorium dostępne są presety (**Dolina**, **Kanion**, **Susza**, **Burza**) oraz przyciski **Losuj teren**, **Ugaś pożar**, **Wyczyść flotę** i **Zabudowa**.
- **Czytelność akcji i dźwięk (Web Audio):** uszkodzone lub zagrożone budynki pokazują pasek HP w 3D i pod ikoną na minimapie, minimapa wyświetla złote strzałki kierunku natarcia frontu pożaru oraz linię strumienia działka wodnego. Silnik Web Audio generuje dedykowane odgłosy dla działka wodnego, buldożera, zrzutów wody/retardantu oraz dyspozycji wozów i śmigłowców.
- **Skróty taktyczne, animacje i optymalizacja:** klawisze `B` / `T` przełączają odpowiednio między aktywnymi buldożerami i wozami gaśniczymi, `R` przełącza **Termo FLIR**, a `F` przenosi kamerę do najbliższego zagrożonego budynku lub najgorętszego frontu ognia. Pojazdy mają pulsujące koguty, animowany lemiesz oraz pył ziemny przy wycinaniu pasów, działka wodne emitują animowane krople piany/wody, płomienie omijają uśpione kafle z adaptacyjnym krokiem przy dużych pożarach, a linie tras 3D korzystają z prealokowanych buforów GPU.
- **Skały, piargi i mokradła** tworzą niepalne strefy widoczne na minimapie. Rzeka (poza mostami) i skały blokują przejazd. Piarg spowalnia oba pojazdy, a przez mokradło może przejechać tylko buldożer. Na stromym terenie oba pojazdy zwalniają.

## Analiza po akcji, mapy DEM i linki do scenariuszy

- **Raport po akcji (AAR):** po zakończeniu misji (lub po kliknięciu przycisku `📊` na górnym pasku) otwiera się okno z wykresem mocy pożaru (MW), tempa rozprzestrzeniania (ha/min) oraz odtwarzanym **timelapse 2D z minimapy** (prędkości `4x` / `8x` / `16x` i suwak klatek).
- **Import map wysokości PNG (DEM):** przeciągnij obraz PNG w skali szarości na okno przeglądarki lub użyj przycisku **Importuj mapę PNG (DEM)** w lewym panelu, aby wygenerować teren 3D i las `224×224`.
- **Udostępnianie przez URL:** przycisk `🔗` zapisuje aktualny scenariusz i pogodę w pasku adresu (np. `?mission=sandbox&seed=4812&wind=24&dir=90&rh=18`) i kopiuje link do schowka.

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
| `test/` | Testy jednostkowe, integracja Web Workera i scenariusz E2E |
| `.github/workflows/pages.yml` | Weryfikacja zmian i publikacja sprawdzonego artefaktu |

## GitHub Pages

Repozytorium używa źródła **Settings → Pages → GitHub Actions**. Workflow uruchamia testy Node i Playwright, a po udanym przebiegu dla `main` publikuje zawartość `dist/`. Artefakt zawiera aplikację i lokalną kopię Three.js, z której korzystają też testy przeglądarkowe.

## Testowanie i podgląd

Zainstaluj Node.js 26 i wykonaj `npm ci`.

| Polecenie | Zakres |
| --- | --- |
| `npm test` | Testy jednostkowe i integracyjne uruchamiane kolejno |
| `npm run test:unit` | Reguły misji, fizyka komórek, teren, rendering i dźwięk |
| `npm run test:integration` | Web Worker, transfer buforów, tekstury i restart misji |
| `npm run test:coverage` | Raport pokrycia modułów aplikacji wykonanych przez testy Node |
| `npm run test:e2e` | Budowa strony i test doświadczenia gracza w jednej przeglądarce |
| `npm run test:all` | Testy Node, a potem E2E |

Przed pierwszym lokalnym E2E wykonaj `npx playwright install chromium`. Na Windowsie możesz ustawić `PLAYWRIGHT_CHANNEL=msedge`, aby użyć zainstalowanego Edge z jego domyślną konfiguracją WebGL. Na słabszej maszynie wystarczy uruchomić `npm test` lokalnie i sprawdzić wynik E2E w GitHub Actions. Playwright używa jednego workera.

Aby obejrzeć artefakt lokalnie, wykonaj `npm run build` i `npm run preview`, a potem otwórz `http://127.0.0.1:4173/fire-simulator/`.

Jesus is Lord

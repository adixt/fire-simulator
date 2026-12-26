# 🔥 PYROSIM 3D — Audyt Techniczny i Roadmap Rozwoju

Dokument podsumowuje stan obecny projektu po rozdzieleniu na `index.html`, `styles.css` i `app.js` (z **Inline Blob Web Workerem** oraz **Active Tile Chunking**) oraz wyznacza kolejne etapy rozwoju symulatora na GitHub Pages.

---

## 1. Audyt: Co zostało zachowane i ulepszone po rozdzieleniu kodu

Rozdzielona wersja zachowuje rdzeń wszystkich 4 etapów i wprowadza kluczowy skok architektoniczny:

* **Inline Web Worker (`Blob` URL) + Zero-Copy Transferable Buffers:** Cała termodynamika i dynamika płynów działają poza głównym wątkiem przeglądarki, dzięki czemu kamera i UI zachowują płynność 60 FPS.
* **Wyższa rozdzielczość siatki fizycznej:** Siatka termodynamiczna wzrosła ze `160×160` do **`224×224`** ($50\,176$ kolumn $\times 3$ warstwy = **$150\,528$ komórek**).
* **Active Tile Chunking (`14×14 = 196` kafli po `16×16` komórek):** Symulacja pomija zimne obszary mapy i dynamicznie budzi sąsiednie kafle (halo przy krawędziach). Dodano tryb podglądu **`Kafle CPU`** na terenie 3D i minimapie oraz licznik czasu kroku Workera (`ms`).
* **Zachowane systemy fizyczne i gameplayowe:**
  * Trójwarstwowe spalanie (ściółka, podszyt/pnie, korony), suszenie endotermiczne, piroliza, płomień, żarzenie, tlen ($O_2$), efekt nachylenia zbocza, retardant *Phos-Chek*.
  * Solver płynów 2.5D (*Stable Fluids* `80×80`) z pirokonwekcją, zasysaniem powietrza i wirowością.
  * Instancjonowany las 3 gatunków (sosna, buk/dąb, martwy świerk), promieniowanie *Blackbody*, upadające drzewa, wolumetryczne płomienie z `UnrealBloomPass`, dym i balistyczne żagwie (*spotting*).
  * 3 misje kampanii + Sandbox, samolot gaśniczy 3D, klikalna minimapa 2D, kamera FLIR, wektory wiatru 3D, Auto-FPS i Web Audio API.
  * **Nowość wizualna:** dynamiczne zaciemnienie nieba (*smoke haze*) w zależności od mocy pożaru (MW).

---

## 2. Wykryte braki i uproszczenia względem wersji jednoplikowej (do przywrócenia)

Podczas refaktoryzacji pod Web Workera część detali z wersji jednoplikowej Etap 1–4 została uproszczona. Warto je przywrócić w pierwszej kolejności:

| Obszar | Co było w wersji jednoplikowej | Stan w wersji rozdzielonej | Priorytet |
| :--- | :--- | :--- | :--- |
| **Kierunek nalotu samolotu** | Przeciąganie linii (`dragLine`) wyznaczającej dokładny korytarz zrzutu wody/retardantu | Automatyczny kąt nalotu po pojedynczym kliknięciu | **Wysoki** |
| **Różnorodność budynków 3D** | 4 typy obiektów: chaty, tartak z kominem, wieża obserwacyjna, zbiornik wody + pulsujące ikony alarmu nad zagrożonymi obiektami | Jednolity model chaty dla wszystkich obiektów, brak ikon alarmu i sygnału radiowego | **Wysoki** |
| **Geometria drzew i zwęglenie** | 3-piętrowe korony sosen, korony liściaste z `IcosahedronGeometry`, proceduralne spękania Worleya (*skóra aligatora*) | Uproszczony pojedynczy stożek dla koron i prostszy szum zwęglenia | **Średni** |
| **Rzeźba terenu** | Wyznaczane leśne drogi szutrowe (`roadMask` jako naturalne pasy ppoż.) i wypłaszczanie polan pod osady | Brak dróg leśnych i wypłaszczania terenu pod budynkami | **Średni** |
| **Wizualizacja pioruna** | Błyskawica 3D rysowana z nieba w punkt uderzenia | Tylko efekt fizyczny i dźwięk grzmotu bez błysku 3D | **Niski** |
| **Tryby diagnostyczne i Audio** | Mapa `Paliwo/Wilgotność`, mapa `Konwekcja`, pasek legendy temperatur oraz suwak głośności | Zastąpione przez `Wiatr 3D` i `Kafle CPU`; audio ma tylko przycisk Wł./Wył. | **Niski** |

---

## 3. Roadmap dalszego rozwoju (Plan wdrożeń)

### Faza 1 — Przywrócenie detali i dopracowanie UX (Quick Wins)
* [x] **Przywrócenie linii nalotu samolotu (`dragLine`):** przeciągnięcie myszą określa dokładny kierunek i długość kurtyny wodnej lub pasa retardantu.
* [x] **Przywrócenie 4 typów budynków 3D** (chata, tartak, wieża, zbiornik), wypłaszczania polan oraz alertów zagrożenia na mapie i minimapie.
* [x] **Przywrócenie dróg leśnych (`roadMask`) i błyskawicy 3D** przy uderzeniach pioruna.
* [x] **Legenda kolorystyczna** dla trybu FLIR i suwak głośności Master w panelu audio.

### Faza 2 — Realizm fizyczny i cykl dobowy
* [x] **Przyspieszony cykl dobowy (dzień/noc):**
  * Dynamiczny ruch słońca i zmiana oświetlenia sceny (świt, południe, zmierzch, noc z poświatą pożaru).
  * Nocny wzrost wilgotności względnej powietrza (RH), spadek siły wiatru i chłonięcie wilgoci przez ściółkę (*okno kontrataku*).
  * Południowy *burn period* — przesuszenie paliwa i wzrost intensywności pożaru.
* [x] **Parowanie wody nad rdzeniem pożaru:** zrzut wody prosto w strefę powyżej $600^\circ\text{C}$ traci większość masy w locie (wielki kłąb białej pary, słabe chłodzenie ziemi) — wymusza prawdziwą taktykę gaszenia flanek i przedpola.
* [x] **Dogaszanie zgliszczy (*Hotspots / Mop-up*):** spalone pnie mogą długo utrzymywać ukryty żar widoczny głównie w kamerze FLIR; nawrót wiatru potrafi je ponownie rozdmuchać.

### Faza 3 — Fizyczne jednostki taktyczne (Gameplay)
* [x] **Samolot typu Canadair CL-415 (tankowanie na rzece):** po zrzucie samolot zatacza krąg i schodzi nisko nad rzekę, aby nabrać wody (*scooping*).
* [x] **Fizyczny harwester / buldożer i wóz strażacki:** zamiast natychmiastowego pędzla jednostki fizycznie jadą wzdłuż wyznaczonej trasy, zwalniając na stromych stokach i mogąc zostać odciętymi przez ogień.
* [x] **Nowe przeszkody terenowe:** niepalne wychodnie skalne, piargi i mokradła tworzące naturalne strefy taktyczne.

### Faza 4 — Analiza po akcji i funkcje społecznościowe (GitHub Pages)
* [x] **After-Action Review (AAR):** wykres mocy cieplnej pożaru (MW) w czasie, tempa rozprzestrzeniania (ha/min) oraz przyspieszony **timelapse 2D z minimapy** na ekranie podsumowania misji.
* [x] **Import własnych map wysokości PNG (Drag & Drop):** przeciągnięcie na okno przeglądarki dowolnego obrazka DEM w skali szarości generuje z niego teren 3D i las.
* [x] **Udostępnianie scenariuszy przez URL:** zapisywanie parametrów w linku (np. `?mission=sandbox&seed=4812&wind=24&rh=18`), co idealnie współgra ze statycznym hostingiem na GitHub Pages.
* [ ] **Długoterminowo (GPU Compute):** przeniesienie solvera termodynamicznego i *Stable Fluids* na WebGPU Compute Shaders / WebGL2 Ping-Pong FBO, aby osiągnąć siatkę `512×512` i >100 000 cząsteczek dymu.

# Goldenhour

Spokojny ogród 3D do spotkań z ludźmi, za którymi tęsknisz. Spacer razem, ławka, rozmowa i trzymanie się za ręce, nawet gdy mieszkacie setki kilometrów od siebie.

> **English version:** [README.md](README.md)

> **Stan:** wczesny etap. Ogród, postacie, pory dnia, pogoda i menu już są; następna jest wspólna gra.

## Czym ma być

- **Jeden ogród, późne lato, złota godzina.** Alejki, ławki, staw i małe wzgórze z widokiem.
- **Do trzech osób** w tym samym miejscu, z rozmową głosową i spokojnym panelem, który pokazuje, kto mówi.
- **Postacie, które ruszają się jak ludzie.** Prawdziwe nagrania ruchu do chodzenia i siadania, stopy na ziemi, głowa zwrócona do osoby, która mówi.
- **Kamerka, jeśli chcesz.** Gdy stoisz, postać odwzorowuje Twoje ręce i twarz. Chodzisz normalnie klawiaturą.
- **Drobne gesty:** pogłaskanie po głowie, przytulenie, trzymanie za rękę, piątka. Każdy wymaga zgody drugiej osoby.
- **Działa na zwykłym komputerze.** Presety grafiki od Niskich do Ultra, dostrojone do GTX 1050 Ti i laptopów z grafiką zintegrowaną.

## Szybki start

Potrzebny jest Node.js 22.18 lub nowszy.

```bash
npm install
npm run dev
```

Otwórz `http://localhost:5180`.

## Dla programistów

- `npm run verify` uruchamia wszystkie sprawdzenia (skrypty, TypeScript, testy, build). Przed każdym commitem.
- [docs/vision.md](docs/vision.md): po co jest ta gra i jakie decyzje za nią stoją.
- [docs/design-system.md](docs/design-system.md): kolory, czcionki i zasady ruchu.
- [docs/world.md](docs/world.md): ogród, światło i budżet wydajności.
- [docs/multiplayer.md](docs/multiplayer.md): plan pokoi, serwera, głosu i dotyku za zgodą.
- [docs/development.md](docs/development.md): jak zbudowany jest projekt.
- [docs/assets-and-licenses.md](docs/assets-and-licenses.md): skąd pochodzi każdy model, tekstura i dźwięk i na jakiej licencji.

## Licencja

Kod jest na licencji MIT, patrz [LICENSE](LICENSE). Zasoby zewnętrzne mają własne licencje, spisane w [docs/assets-and-licenses.md](docs/assets-and-licenses.md).

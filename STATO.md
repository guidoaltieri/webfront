# STATO – WebFront

## Fatto (prima versione, dicembre 2026)
1. Motore deterministico a turni con economia, energia, produzione a code, costruzione, vendita, riparazione,
   catture, mine, casse, trasporti, aerei con munizioni, navi e sottomarini, superarmi, nebbia, vittoria a squadre.
2. CPU a quattro livelli dentro la simulazione (gira identica su tutti i client).
3. Mappe generate (4 tipi, 3 dimensioni, 3 ambienti), sprite e terreno in pixel art generati via canvas.
4. Audio sintetizzato, annunci vocali, due brani originali.
5. Server Node con account, classifica, stanze online fino a 8 posti (umani, CPU, chiusi), squadre, chat, pausa,
   rientro dopo la caduta della linea, CPU al posto di chi se ne va.
6. Interfaccia completa: menù Adwaita, schermaglia, online, replay e salvataggi, impostazioni, aiuto; barra laterale,
   minimappa, comandi da tastiera, mouse e tocco.

Verifiche fatte: partite simulate fino a 30 minuti a 4 giocatori (determinismo OK), due browser online con impronte
identiche e rientro dopo ricaricamento, salvataggio → caricamento e replay con la stessa impronta, partita a 4 di 18
minuti nel browser senza errori, telefono in orizzontale.

7. Grafica migliorata: terreno a chiazze con retino e ciuffi, spiagge e acqua con profondità (distanza chamfer),
   scogliere con parete e ombra, alberi a più sfere / cactus / abeti, minerale a pepite e cristalli che scintillano,
   edifici con ombra proiettata, contorno, grana, pannelli e bocchette, chiaroscuro sui mezzi, tracce dei cingoli,
   esplosioni con nucleo e detriti, bruciature irregolari, macerie in lastre, ombre di nuvole, vignettatura,
   nebbia di guerra sfumata, pannello di gioco scuro. Terreno di una mappa grande: ~0,9 s; fotogramma ~5–6 ms.

- **Edifici e mezzi in prospettiva** (richiesta: «sono brutti, falli in prospettiva»): `sprites.js` ora ha un piccolo
  motore a raggi che disegna modelli 3D (scatole, cilindri, coni, ellissoidi) visti dall'alto di tre quarti, con luce,
  ombre proprie, ombra sul terreno, spigoli e contorno. Edifici animati (gru, radar che gira, porta dell'officina, pompa
  del pozzo, bandiera, luci); torri di raffreddamento con fumo dai camini (`SMOKE`). Tutti i mezzi rifatti per 32
  direzioni con torrette separate (l'incrociatore ha due torri che seguono lo scafo). Costo: ~25–90 ms per tipo di mezzo
  e colore (32 direzioni, generate al bisogno), ~150 ms tutti gli edifici di un colore. La fanteria è ancora disegnata a mano.

- **Vista isometrica** (richiesta: «falli in prospettiva isometrica»): tutto il gioco è passato all'isometrico 2:1.
  Il motore non cambia (coordinate del mondo a griglia quadrata); la grafica proietta: terreno e cose a terra con una
  trasformazione affine del canvas, edifici/mezzi/alberi dritti e ordinati per profondità. Sprite 3D rifatti con la
  telecamera da sud-est e il sole da sud-ovest. Adattati clic (anche sul tetto degli edifici), riquadro di selezione,
  posa, minimappa a rombo, telecamera, suoni posizionali, battaglia dei menù. Provati: posa col mouse, selezione dal
  tetto, partita a 4 di 18 min senza errori, online con rientro (stessa impronta), salvataggio e replay, telefono.

- **Soldati in tutte le direzioni** (richiesta: «mezzi e soldati che si muovono devono vedersi in tutte le direzioni»):
  fanti, specialisti e cane rifatti come modelli 3D (16 direzioni, passo in 4 tempi sfasato per soldato, sparo con lampo,
  caduta in ginocchio e a terra, ombra). I mezzi erano già a 32 direzioni con torretta separata.

## Da fare / idee
- La CPU non costruisce navi né mezzi da sbarco (le usa solo l'umano).
- Niente plugin WordPress (WebSoccer ce l'ha): eventualmente portare le API e il relay dei turni.
- Campagna a missioni, editor di mappe, comandi da gamepad.
- Spettatori nelle stanze online.

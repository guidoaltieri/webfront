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

## Da fare / idee
- La CPU non costruisce navi né mezzi da sbarco (le usa solo l'umano).
- Niente plugin WordPress (WebSoccer ce l'ha): eventualmente portare le API e il relay dei turni.
- Campagna a missioni, editor di mappe, comandi da gamepad.
- Spettatori nelle stanze online.

# STATO – WebFrontline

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

- **Sovrapposizioni** (richiesta: «verifica le sovrapposizioni tra gli oggetti»). Misurate in partite CPU di 15 min
  (prova con `node:vm`, un campione ogni 3 s). Prima: fanti l'uno sull'altro ~20 000 casi a partita, fanti sotto i mezzi
  ~3 800, mai unità dentro gli edifici, mezzi sovrapposti rari. Correzioni nel motore: ogni fante ha uno dei 4 posti della
  cella (`u.sp`) negli spostamenti di gruppo, e `separate(g)` a ogni passo allontana i fanti dagli altri fanti e dai mezzi
  senza uscire dalla propria cella o da quella verso cui camminano (deterministico). Dopo: ~150–600 e ~80–340 casi, quasi
  tutti fanti che camminano o sparano fianco a fianco. Nella grafica: l'ordine di disegno non è più per x + y del centro
  ma `depthSort` (impronte a rettangolo: un oggetto va dietro se sta tutto a nord o a ovest dell'altro, poi ordinamento
  topologico) — risolve unità vicino agli angoli degli edifici lunghi; cadaveri e carcasse entrano nell'ordinamento;
  barre dell'energia, riquadri di selezione e numeri dei gruppi si disegnano alla fine (`late`) e non finiscono più
  sotto un edificio. Pagina di prova `tools/overlap.html?b=officina&z=3` (unità attorno a un edificio).

- **Nebbia morbida** (richiesta: «la sfumatura delle zone inesplorate falla dolce e non a quadrato»): l'opacità per
  casella viene sfumata due volte con un filtro 1-2-1 in JS (niente `ctx.filter`, che Safari ignora) e ingrandita con
  interpolazione due volte; la parte visibile resta pulita e il passaggio cade verso il buio.

- **Tutorial** (richiesta: «la prima partita chiedi se si vuole fare il tutorial»): alla prima schermaglia (o al primo
  ingresso in Online) si chiede se fare il tutorial (`prefs.tutAsked`); c'è anche la voce «Tutorial» nel menù.
  È una partita locale contro una CPU facile (`startTutorial`, `TUT` in `ui.js`): un riquadro spiega un passo alla volta
  (15 passi: visuale, cantiere, centrale, posa, raffineria, caserma, fanti, selezione, movimento, officina, carro,
  energia, radar, attacco) con testi diversi per tocco e mouse, evidenzia il pulsante giusto (`.tut-hl`) e avanza da
  solo controllando lo stato della partita.
- **Schermo nero toccando minimappa/campo**: il pizzico con le dita quasi nello stesso punto dava zoom NaN. Corretto il
  calcolo, gestito `pointercancel` (dita rimaste registrate), protetti `setZoom`/`clampCam` e lo zoom salvato.
- **Mappa e ambiente «Casuale»** in schermaglia e nelle stanze online (il server decide all'avvio).

- **Telefoni e tablet** (richiesta: «comandi semplificati per smartphone e tablet, riposizionando e ridimensionando i
  menù»). `setTouch()` mette `body.touch` (e `body.portrait` sui telefoni in verticale, larghezza < 700).
  Comandi: tocco = seleziona/ordina, dito tenuto fermo ~0,3 s e poi trascinato = riquadro (vibrazione breve), due dita
  = zoom. La barra in basso (`updateTouchBar`, `touchCmd`) cambia col contesto: niente selezionato → «Seleziona tutti»,
  «⌂ Base»; unità → «⚔ Attacca», «■ Stop», «⬢ Apri»/«⇩ Scarica»/«✱ Mina» se servono, «Tutti», «✕»; edificio →
  «Ripara», «Vendi», «Principale»; posa → «✓ Posa» (verde se il punto va bene) e «✕ Annulla», con l'anteprima che parte
  dal centro della visuale nel punto valido più vicino (`placeStartTouch`). In verticale la barra di costruzione va in
  basso a tutta larghezza (minimappa a sinistra, icone che scorrono in orizzontale). Menù a tutto schermo su telefono,
  compatti in orizzontale (finestre con i pulsanti su due colonne).

- **Nuovo nome: WebFrontline** (il nome WebFront è già usato da uno strumento per sviluppatori). Cambiati scritta in
  pixel art del menù (nuove lettere C, Q, U, S in `drawTitle`), titolo della pagina, manifest (ora orientamento libero),
  cache del service worker, commenti e documenti. Il repository resta `guidoaltieri/webfront`; le chiavi di
  localStorage restano `wf.*` così impostazioni, salvataggi e replay non si perdono.

- **Difficoltà della CPU in evidenza** (richiesta: «dai la possibilità di scegliere la difficoltà contro la CPU»): il
  livello c'era già ma era un menù senza etichetta accanto a ogni CPU. In cima alla schermaglia ora c'è il selettore
  «Difficoltà della CPU» (Facile, Normale, Difficile, Brutale) con la spiegazione del livello (`AI_DESC`): imposta
  tutte le CPU; resta il menù per singola CPU per livelli misti; le CPU aggiunte prendono il livello scelto.

- **Tutto nero cambiando lo zoom**: `setZoom` passava a `centerOn` il centro in coordinate dello schermo invece che del
  mondo, e la visuale saltava in un angolo inesplorato della mappa (buio). Ora rimette il centro direttamente in
  coordinate dello schermo. Era questa la causa principale del «nero» toccando la mappa (pizzico = zoom).

- **Giocatori come in WebSoccer, menù ordinato, plugin WordPress.** Tolto il sistema di amicizie con richieste:
  ora c'è l'elenco di tutti gli iscritti con presenza, stella per gli amici (salvata sul server), «Sfida» (stanza
  privata + invito con finestra Accetta/Rifiuta), classifica con «Mostrami in classifica», «Mostra quando sono
  online», avatar (`js/avatars.js`), finestra account (avatar, cambio password, esci, elimina), registrazioni
  aperte / su invito / chiuse, informativa privacy con casella, password di almeno 8 caratteri.
  Menù principale a sezioni che si aprono (Modalità di gioco, Giocatori, Salvataggi e replay, Impostazioni).
  **Tolto il WebSocket**: l'online usa `POST api/sync` a intervalli (vedi CLAUDE.md), così la stessa API gira in Node
  e in PHP. Plugin in `wordpress/`, pacchetto con `node tools/build-wp.mjs`.
  Provato su Node e su WordPress 6.4 + MariaDB: partita a tre con invito, chat, impronte uguali, ricarica e rientro,
  pausa; elenco stanze, espulsione, rifiuto invito, cambio di chi ospita, stato nascosto, stella, cambio password,
  eliminazione account; su WordPress anche pagina impostazioni, inviti (codice valido una volta) e utenti.
  Misure: ritardo dei comandi circa 0,35–0,5 s; risposta di `sync` 2 ms su Node, 8–11 ms su WordPress in locale.
  Non provato: hosting vero e molti giocatori insieme, disinstallazione del plugin, gioco su indirizzo diverso dalla
  pagina iniziale, classifica con punti veri (le partite sotto i 2 minuti non contano).
  Limiti: niente recupero password via email (su WordPress la reimposta l'amministratore da Utenti); massimo 8
  registrazioni ogni 10 minuti dallo stesso indirizzo.
- **Donazioni come in WebSoccer** (ramo `claude/blissful-meitner-muih2j` di websoccer, plugin 1.41): `api/config`
  restituisce `donate` (stringa: link https, o vuota). Voce «Sostieni WebFrontline» col cuore rosso in cima al menù
  (`donateDialog`: testo «gratis e resta gratis», «Dona con PayPal» apre il link in un'altra scheda, «Non ora»).
  Un solo campo «Donazioni» nelle impostazioni del plugin (opzione `donate`); in Node `DONATE_URL`. Paragrafo
  nell'informativa privacy.

## Da fare / idee
- La CPU non costruisce navi né mezzi da sbarco (le usa solo l'umano).
- Campagna a missioni, editor di mappe, comandi da gamepad.
- Spettatori nelle stanze online.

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
- **Email come in WebSoccer.** Email facoltativa sull'account (`email` in registrazione, `api/account/email` con la
  password; solo `me` la restituisce), preferenza `mail` in `api/profile`. `invite`: se l'invitato ha un'email, non ha
  spento gli avvisi e non è online parte l'email (`inviteMail` in server.js = `wcq_invite_mail` in sync.php: **stesso
  HTML, cambiare entrambi**), link `?partita=CODICE`; limiti: 1/ora dalla stessa persona, 6/giorno a testa, 30/ora per
  chi invita; la risposta `invited` porta `mail: true`. `api/password/forgot` e `password/reset` (link `?reset=`, 1 ora,
  usa e getta, chiude tutte le sessioni). `config.mail` dice se il sito manda email.
  Plugin: `webfrontline_mail` (mittente «WebFrontline», campo «Mittente delle email»); con la risposta veloce
  (`rt.php`, niente `wp_mail`) l'invito va nella coda `webfrontline_mailq`, svuotata alla prima richiesta normale e dal
  cron; il gioco manda comunque gli inviti dalla strada normale (`net.js`). Node: client SMTP in server.js, `MAIL_LOG=1`
  per le prove. Nel gioco: campo email in registrazione, «Password dimenticata?», Account → «Email e avvisi».
  Provato su Node e WordPress (22–24 controlli: invio, limiti, avvisi spenti, online, cambio email, recupero password,
  coda). Non provato: invio vero con un server di posta.
- **Icona nuova** (carro giallo sulla linea del fronte blu/rossa): `tools/icon.html` la disegna su griglia 32×32,
  `tools/make-icons.mjs` (Playwright) salva `img/favicon.ico`, `favicon-32.png`, `icon-180.png` (iPhone), `icon-192.png`,
  `icon-512.png`. Usata anche nell'intestazione dell'email.

- **Grafica «realistica» predefinita** (dicembre 2026): gli sprite sono resi a densità 3 (2 sui dispositivi a tocco) con
  ombreggiatura continua, riflessi, ombre morbide, alberi 3D, particelle tonde e bagliori; la tela si disegna alla
  risoluzione dello schermo (`RS`) e si abbassa da sola se i fotogrammi sono lenti (`rq` in `render.js`). La pixel art
  resta in Preferenze → Grafica (`prefs.gfx = 'pixel'`, ricarica la pagina); `?real=0/1` forza la scelta.
- **Salva, carica e «Continua» come in WebSoccer**: la schermaglia in corso si salva da sola (`wf.current`: ogni 30 s,
  aprendo la pausa, uscendo) e in cima al menù compare la riga verde «Continua la partita»; a fine partita sparisce.
  «Salva e carica» ha 6 slot (`wf.slots`) con Carica / Salva qui / Sovrascrivi / Svuota e conferme; in partita gli
  stessi slot stanno in una finestra dal menù ☰. Con un account le due chiavi si tengono in pari col server
  (`api/data`, GET e POST `{key, at, v}`, vince la copia più recente; Node: `data/saves/<id>.json`, plugin: user meta
  `webfrontline_save_*`); all'uscita dall'account il dispositivo si pulisce. I replay hanno una schermata a parte e
  restano sul dispositivo. La vecchia lista `wf.saves` viene travasata nei primi slot.

- **Prestazioni** (dicembre 2026): gli sprite definitivi della grafica realistica si preparano in un processo a parte
  (`js/sprw.js`, uno o due Worker che ricaricano `sprites.js`); il gioco disegna subito una versione veloce a densità 1
  e la sostituisce quando arriva quella buona (`lazy()` in fondo a `sprites.js`). Senza Worker (pagina da file) si
  generano qui entro 5 ms per fotogramma (`Sprites.tick`). Inoltre: tetto ai pixel della tela (`MAXPIX`), nitidezza
  automatica sulla media di 1,5 s (sotto 42 fps), grana del terreno senza fusione «overlay», niente vetro sfocato
  nei pannelli in partita, battaglia dietro ai menù a mezza risoluzione e un fotogramma su due, densità 2 sugli
  schermi normali (3 solo sui retina). Misura (senza scheda grafica, 4 giocatori al minuto 6): da 32 a 50 fps.

- **«Liquid glass» in partita**: barra in alto, pannello laterale, pulsanti a tocco, avvisi e finestre (pausa,
  salvataggi, statistiche) sono in vetro trasparente con sfocatura, bordo luminoso e riflesso, su computer, telefono e
  tablet (blocco in fondo a `css/style.css`). Sostituisce i pannelli pieni messi per le prestazioni: la sfocatura costa
  qualcosa a ogni fotogramma.

- **Annullare una costruzione** (anche l'edificio già pronto che non si riesce a posare, es. cantiere navale senza
  acqua): `cancelBuild(t)` in `ui.js` manda `cancel` con `all: true` e restituisce tutto il pagato. Computer: ✕ rossa
  sull'icona, tasto Canc durante la posa, tasto destro come prima. Tocco: pressione lunga sull'icona, oppure
  «↩ Rimborsa» nella barra durante la posa (la ✕ a tocco non c'è: si premeva per sbaglio).

- **Movimento e percorsi** (dicembre 2026): l'A* non ha più il limite di 2500 caselle (si arrendeva davanti a laghi,
  scogliere e boschi grandi: 5% delle mete raggiungibili mancate) e a parità di lunghezza resta vicino alla linea
  retta. `zones()` in `engine.js` numera le zone collegate di terra e d'acqua (si rifà quando cambia `g.bv`, cioè
  quando nasce o sparisce un edificio): una meta in un'altra zona diventa la casella raggiungibile più vicina, anche
  in `groupMove`. Un giro per schivare altri mezzi (`pathAvoid`, `u.pav`) che finisce prima della meta non vale più
  come arrivo: si riparte (fino a 24 volte, `u.ptry`). Due mezzi faccia a faccia in un passaggio stretto si scambiano
  il posto, e un amico fermo in un vicolo cieco prende il posto di chi deve passare. I fanti che camminano non sono
  più respinti dai mezzi. Prove: `node tools/pathtest.js` (percorso = il più breve, confronto con Dijkstra) e
  `node tools/movetest.js` (ordini veri su tutte le mappe: prima 156/160 mezzi e 69/80 gruppi, ora 160/160 e 80/80).
  ATTENZIONE: cambia la simulazione, quindi replay e salvataggi fatti con le versioni precedenti non tornano uguali.

- **Schermata di caricamento**: caricando un salvataggio (o rientrando in una partita online) si vede solo una barra con la percentuale; il campo compare quando la partita è ricostruita fino al punto salvato.
- **Versione delle regole** (`Game.V`): salvataggi e replay la ricordano; se è diversa da quella attuale il gioco avvisa prima di caricare.
- **Disegni dal processo separato**: arrivano come pixel, vengono controllati (se vuoti si scartano) e dopo 2 risultati vuoti il gioco torna a prepararli da solo.

- **Salvataggi a fotografia**: `Game.save(g)` / `Game.load()` scrivono e rileggono l'intera situazione (grafo di `g`, senza `pf`, `zn`, `sh`). Lo slot contiene fotografia, zona esplorata, visuale e l'elenco dei comandi (per il replay). Il caricamento è immediato e non dipende più dalle regole: un aggiornamento non rovina i salvataggi. I salvataggi vecchi (solo comandi, regole diverse) non si possono ricostruire: il gioco lo dice e propone di eliminarli. La barra di caricamento resta per il rientro online.

- **CPU più morbida ai livelli bassi** (`LV` in `js/ai.js`): Facile attacca dopo 12 minuti, tiene al massimo 9 unità d'esercito, manda 3–7 unità per ondata ogni 5 minuti, niente aerei; Normale attacca dopo 7 minuti, esercito fino a 24, ondate parziali. Difficile e Brutale invariati. `Game.V` = 3 (i replay precedenti non tornano uguali).

- **Punti anche per le schermaglie**: `POST api/skirmish {won, lv, ticks}` (Node e plugin). Stessi punti dell'online contro sole CPU (livello più alto fra le CPU nemiche: 5/8/11/14; la sconfitta toglie la metà). Limiti perché il risultato lo dichiara il dispositivo: almeno 2 minuti di gioco, una al minuto, 10 al giorno. Tutorial e ospiti non contano. La finestra di fine partita mostra i punti presi.

- **Deposito dei crediti in evidenza**: barra «Deposito» sotto i crediti (`#store`), rossa con «PIENO: costruisci un silo» quando il minerale va perso; l'icona del silo lampeggia, avviso nel registro, passo «Il deposito» nel tutorial, spiegazione in «Come si gioca». Il cantiere ora tiene 3000 crediti (prima 0).
- **Cerca e attacca** (comando `hunt`, tasto C, pulsante nel pannello e nella barra a tocco): le truppe di terra e di mare seguono una serie di punti a caso (uno su tre è la zona di partenza di un nemico) e combattono chi incontrano, finché non ricevono un altro ordine. `Game.V` = 4.

- **Menù «Sfida i tuoi amici»** (come WebSoccer 1.43–1.44): al primo livello Modalità di gioco, Sfida i tuoi amici (guida, partite online, partita privata, cerca giocatori, classifica), Profilo, Salvataggi, Impostazioni, con icone colorate. Guida «Come funziona» (`screens.howto`) con schermate vere `img/guida-*.jpg`, rifatte con `tools/make-guide.cjs`.

- **Collegamento diretto tra i giocatori (WebRTC) con ponte TURN di Cloudflare** (plugin 1.3.0), come in WebSoccer ma a
  stella per 2–8 giocatori. Un giocatore fa da «centro» (lo sceglie il server: chi ospita, se collegato): riceve i
  comandi sui canali diretti, chiude un turno ogni 133 ms e lo manda a tutti; ogni tanto riporta i turni al server
  (`ht`), che tiene il registro per chi rientra. Il server resta l'arbitro e riprende lui i turni (`hubOff`, oppure
  centro muto da 4 s → messaggio `hub` con `wait`, i giocatori rispondono `have` con i turni che hanno) quando il
  centro sparisce, va in secondo piano o qualcuno non apre il canale: `api/sync` resta la riserva.
  Segnali (`sig`) dentro `api/sync`; `GET api/ice` dà i server STUN/TURN (solo con l'accesso). Node: `P2P=0`,
  `ICE_SERVERS`, `CF_TURN_KEY_ID`, `CF_TURN_TOKEN`. Plugin: «Collegamento diretto», «Ponte TURN di Cloudflare»
  (stessi due valori di WebSoccer; il token non viene mai rimostrato), «Server STUN/TURN». Informativa aggiornata.
  Codice: `P2P` in `js/net.js`; `hubTouch`/`hubResume` in `server.js`; `wcq_hub_*` in `wordpress/sync.php`.
  Misure in locale (Chrome senza scheda grafica): ritardo dei comandi 0,07–0,24 s (prima 0,35–0,5 s).
  Provato su Node e WordPress: 2 e 3 giocatori allineati, rientro dopo ricarica, centro in secondo piano, centro che
  sparisce (la partita riparte in circa 6 s e un altro diventa centro), un giocatore senza WebRTC (si resta sul server).
  **Non provato**: il ponte Cloudflare vero (da qui non è raggiungibile) e due telefoni su reti diverse.

- **Lingue: italiano, inglese, portoghese e spagnolo** (plugin 1.4.0), con lo stesso sistema di WebSoccer. Il gioco
  resta scritto in italiano: `js/i18n.js` (`I18n`, caricato per primo) traduce testi e attributi mentre compaiono
  (MutationObserver) con il dizionario `js/lang-<xx>.js`, generato da `node tools/i18n.mjs` a partire da
  `i18n/<xx>.json` («testo italiano → traduzione», segnaposto `{0}`…). `i18n/source.json` = i testi estratti (1.155);
  `--mancanti xx` elenca quelli da tradurre. Le frasi composte a pezzi nel codice hanno modelli a parte nei dizionari
  («Partita di {0}», «{0} di Concordia»…): dopo aver aggiunto testi, rifare il giro con `wf.i18nDebug` in localStorage
  e `I18n.missing()`. Scelta: Preferenze → Lingua (`wf.lang`; la prima volta dalla lingua del browser, altrimenti
  inglese); il cambio ricarica la pagina. Scritte disegnate sul campo e voce degli annunci con `I18n.text`, date con
  `I18n.locale()`. Testi scritti dai giocatori (chat, nomi) marcati `data-raw` per non tradurli.
  **Email nella lingua di chi le riceve**: testi in `i18n/mail.json` (letti da `server.js` e, come `mail-text.json`,
  dal plugin); la lingua dell'account sta sul server (`u.lang` / user meta `webfrontline_lang`, mandata con
  `api/profile {lang}`); `api/password/forgot` accetta `lang`.
  Provato: giro di tutte le schermate e di una schermaglia nelle tre lingue su computer e telefono (nessun testo
  rimasto in italiano tra quelli visitati), email in pt/es/en, prove generali con il gioco in inglese.
  **Non verificato da un madrelingua**; la pagina delle impostazioni in WordPress resta in italiano.

- **Grafica più definita (1.5.0)**: nuovo disegno realistico in `renderReal` (luce del sole con ombre proprie, ombra d'angolo, vetri riflettenti, spigoli in luce, bordi levigati a 4 campioni) e **tutti i modelli rifatti** con più dettagli: 25 edifici, 12 mezzi di terra, 2 aerei, 4 navi, 7 soldati e il cane. Disegni originali. Prima dei modelli degli edifici c'è un blocco di aiuti (`md`, `hz`, `wall`, `lattice`, `truss`, `slats`, `acu`, `vent`, `mast`, `skyl`, `tank`). Le funzioni colore devono restituire una chiave della tavolozza, mai un'altra funzione.
- **Ombre**: il sole è `LV = [-0.62, 0.34, 0.74]` (da ovest-sud-ovest): le ombre a terra cadono a destra e un poco verso chi guarda, attaccate alla base; prima finivano dietro gli oggetti. `tools/gfx.html` (foglio di tutti gli oggetti, `?only=a,b`) ora mette le ombre degli edifici al loro posto.
- **1.5.1**: la torretta della motovedetta gira sul proprio perno a prua (come le torri dell'incrociatore: `turret()` la disegna rispetto allo scafo); nel cantiere navale le gru stanno sulle banchine e non passano più sopra il bacino. Prova: `tools/gfx-torre.html?t=motovedetta`.

## Da fare / idee
- La CPU non costruisce navi né mezzi da sbarco (le usa solo l'umano).
- Campagna a missioni, editor di mappe, comandi da gamepad.
- Spettatori nelle stanze online.

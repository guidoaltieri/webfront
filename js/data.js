'use strict';
/* WebFrontline – dati del gioco: fazioni, armi, unità, edifici, albero tecnologico.
   Nomi e numeri sono originali (il genere è quello degli strategici in tempo reale anni '90).
   Unità di misura: gittate e vista in celle, velocità in pixel per passo (15 passi al secondo),
   cadenza di fuoco in passi, costi in crediti. */

const FACTIONS = {
  C: { id: 'C', name: 'Concordia', motto: 'Tecnologia, mobilità, precisione', color: '#3d7be0' },
  D: { id: 'D', name: 'Dominio', motto: 'Acciaio, potenza di fuoco, superarmi', color: '#d23a2a' },
};

const PLAYER_COLORS = [
  { id: 'blu', name: 'Blu', c: [61, 123, 224] },
  { id: 'rosso', name: 'Rosso', c: [210, 58, 42] },
  { id: 'verde', name: 'Verde', c: [64, 170, 72] },
  { id: 'giallo', name: 'Giallo', c: [230, 190, 40] },
  { id: 'arancio', name: 'Arancio', c: [236, 120, 30] },
  { id: 'viola', name: 'Viola', c: [150, 80, 200] },
  { id: 'azzurro', name: 'Azzurro', c: [60, 200, 220] },
  { id: 'rosa', name: 'Rosa', c: [230, 100, 170] },
];

// moltiplicatori del danno: testata → corazza
const ARMOR = {
  //        nessuna leggera pesante legno cemento aereo  nave
  sa:   { none: 1.0, light: 0.55, heavy: 0.2, wood: 0.4, concrete: 0.2, air: 0.6, ship: 0.3 },   // armi leggere
  ap:   { none: 0.3, light: 0.8, heavy: 1.0, wood: 0.6, concrete: 0.5, air: 0.8, ship: 0.9 },   // perforanti
  he:   { none: 0.9, light: 0.75, heavy: 0.55, wood: 1.0, concrete: 0.8, air: 0.6, ship: 0.7 }, // esplosive
  fire: { none: 1.0, light: 0.55, heavy: 0.25, wood: 1.2, concrete: 0.35, air: 0.4, ship: 0.3 },
  arc:  { none: 1.0, light: 1.0, heavy: 0.85, wood: 0.8, concrete: 0.6, air: 0.8, ship: 0.8 },  // scarica elettrica
  bite: { none: 1.0, light: 0, heavy: 0, wood: 0, concrete: 0, air: 0, ship: 0 },
  aa:   { none: 0, light: 0, heavy: 0, wood: 0, concrete: 0, air: 1.0, ship: 0 },
  tor:  { none: 0, light: 0, heavy: 0, wood: 0, concrete: 0, air: 0, ship: 1.0 },
  heal: { none: 1.0, light: 0, heavy: 0, wood: 0, concrete: 0, air: 0, ship: 0 },
};

/* armi
   r gittata (celle), rof cadenza (passi), dmg danno, wh testata, p proiettile:
     bullet (istantaneo, scia) · shell (granata dritta) · rocket (razzo a ricerca) · arty (tiro curvo con
     dispersione) · flame · arc (fulmine istantaneo) · torp (siluro) · missile (grande, lento) · bite · heal
   spd velocità del proiettile, spl raggio dell'esplosione (px), air/gnd/sub = bersagli possibili,
   inacc dispersione (px), burst colpi per raffica, snd suono */
const WEAPONS = {
  fucile:      { r: 4, rof: 20, dmg: 15, wh: 'sa', p: 'bullet', gnd: 1, snd: 'rifle' },
  mitra:       { r: 4.5, rof: 10, dmg: 14, wh: 'sa', p: 'bullet', gnd: 1, snd: 'mg' },
  mitraAA:     { r: 4.5, rof: 10, dmg: 14, wh: 'sa', p: 'bullet', gnd: 1, air: 1, snd: 'mg' },
  razzo:       { r: 5, rof: 50, dmg: 45, wh: 'ap', p: 'rocket', spd: 9, spl: 6, gnd: 1, air: 1, snd: 'rocket' },
  fiamma:      { r: 2.5, rof: 40, dmg: 55, wh: 'fire', p: 'flame', spd: 7, spl: 14, gnd: 1, snd: 'flame' },
  morso:       { r: 1, rof: 25, dmg: 120, wh: 'bite', p: 'bite', gnd: 1, inf: 1, snd: 'bark' },
  cecchino:    { r: 6.5, rof: 35, dmg: 150, wh: 'sa', p: 'bullet', gnd: 1, inf: 1, snd: 'sniper' },
  cura:        { r: 2, rof: 30, dmg: -20, wh: 'heal', p: 'heal', gnd: 1, inf: 1, heal: 1 },
  pistolaSpia: { r: 3, rof: 30, dmg: 10, wh: 'sa', p: 'bullet', gnd: 1, snd: 'rifle' },
  c75:         { r: 4.5, rof: 32, dmg: 26, wh: 'ap', p: 'shell', spd: 12, spl: 4, gnd: 1, snd: 'cannonS' },
  c90:         { r: 4.75, rof: 40, dmg: 34, wh: 'ap', p: 'shell', spd: 12, spl: 5, gnd: 1, snd: 'cannon' },
  c105:        { r: 4.75, rof: 48, dmg: 36, wh: 'ap', p: 'shell', spd: 12, spl: 5, gnd: 1, burst: 2, snd: 'cannon' },
  c120:        { r: 5, rof: 60, dmg: 48, wh: 'ap', p: 'shell', spd: 12, spl: 6, gnd: 1, burst: 2, snd: 'cannonB' },
  missiliCol:  { r: 5.5, rof: 55, dmg: 40, wh: 'he', p: 'rocket', spd: 9, spl: 8, air: 1, gnd: 1, burst: 2, snd: 'rocket' },
  obice:       { r: 7, rof: 75, dmg: 140, wh: 'he', p: 'arty', spd: 6, spl: 22, gnd: 1, inacc: 18, min: 2, snd: 'arty' },
  missileV:    { r: 11, rof: 180, dmg: 380, wh: 'he', p: 'missile', spd: 4, spl: 34, gnd: 1, inacc: 10, min: 3, snd: 'launch' },
  flak:        { r: 6, rof: 14, dmg: 26, wh: 'aa', p: 'bullet', air: 1, snd: 'flak' },
  sam:         { r: 8.5, rof: 50, dmg: 60, wh: 'aa', p: 'rocket', spd: 11, spl: 6, air: 1, snd: 'rocket' },
  torretta:    { r: 6, rof: 40, dmg: 42, wh: 'ap', p: 'shell', spd: 13, spl: 5, gnd: 1, snd: 'cannon' },
  arco:        { r: 6, rof: 90, dmg: 110, wh: 'arc', p: 'arc', gnd: 1, spl: 10, snd: 'zap' },
  fiammaTorre: { r: 4, rof: 45, dmg: 75, wh: 'fire', p: 'flame', spd: 8, spl: 18, gnd: 1, burst: 2, snd: 'flame' },
  hellfire:    { r: 4.5, rof: 30, dmg: 60, wh: 'ap', p: 'rocket', spd: 11, spl: 6, gnd: 1, ammo: 1, snd: 'rocket' },
  bombe:       { r: 1.5, rof: 8, dmg: 130, wh: 'he', p: 'bomb', spd: 3, spl: 26, gnd: 1, ammo: 1, burst: 1, snd: 'whistle' },
  cannoneNave: { r: 5.5, rof: 30, dmg: 28, wh: 'ap', p: 'shell', spd: 12, spl: 5, gnd: 1, snd: 'cannonS' },
  cariche:     { r: 3, rof: 50, dmg: 90, wh: 'tor', p: 'bomb', spd: 4, spl: 18, sub: 1, snd: 'splash' },
  obiceNave:   { r: 12, rof: 100, dmg: 210, wh: 'he', p: 'arty', spd: 7, spl: 26, gnd: 1, inacc: 24, min: 3, burst: 2, snd: 'arty' },
  siluro:      { r: 7, rof: 70, dmg: 190, wh: 'tor', p: 'torp', spd: 4, spl: 8, nav: 1, snd: 'torp' },
};

/* unità
   cat: inf | veh | air | nav  · fac: fazione (assente = entrambe) · loco: foot | track | wheel | naval | heli | plane
   armor, hp, speed, sight (celle), w: armi, turret (torretta girevole), rot (giri: passi per 1/32 di giro),
   req: edifici necessari, cap: posti nel trasporto, crush (schiaccia la fanteria), limit (quante insieme) */
const UNITS = {
  fante:        { name: 'Fante', cat: 'inf', cost: 100, hp: 50, armor: 'none', speed: 0.85, sight: 4, loco: 'foot', w: ['fucile'], req: ['caserma'],
                  desc: 'Fanteria di base, economica. Efficace contro altra fanteria.' },
  razziere:     { name: 'Razziere', cat: 'inf', cost: 300, hp: 45, armor: 'none', speed: 0.75, sight: 4, loco: 'foot', w: ['razzo'], req: ['caserma'],
                  desc: 'Lanciarazzi: buono contro mezzi corazzati e aerei.' },
  geniere:      { name: 'Geniere', cat: 'inf', cost: 500, hp: 25, armor: 'none', speed: 0.8, sight: 4, loco: 'foot', w: [], req: ['caserma'], eng: 1,
                  desc: 'Cattura gli edifici nemici e neutrali, ripara i propri entrando.' },
  medico:       { name: 'Medico', cat: 'inf', fac: 'C', cost: 400, hp: 60, armor: 'none', speed: 0.85, sight: 4, loco: 'foot', w: ['cura'], req: ['caserma'],
                  desc: 'Cura la fanteria amica vicina.' },
  infiltrato:   { name: 'Infiltrato', cat: 'inf', fac: 'C', cost: 500, hp: 25, armor: 'none', speed: 0.9, sight: 5, loco: 'foot', w: ['pistolaSpia'], req: ['caserma', 'radar'], spy: 1,
                  desc: 'Travestito: il nemico non gli spara. Entrando in una raffineria ruba metà dei crediti, negli altri edifici spia le basi nemiche.' },
  incursore:    { name: 'Incursore', cat: 'inf', fac: 'C', cost: 1200, hp: 120, armor: 'none', speed: 1.0, sight: 6, loco: 'foot', w: ['cecchino'], req: ['caserma', 'tecnologico'], c4: 1, limit: 1,
                  desc: 'Eroe: elimina la fanteria da lontano e fa saltare gli edifici con una carica. Uno solo per volta.' },
  cane:         { name: 'Cane da guardia', cat: 'inf', fac: 'D', cost: 200, hp: 25, armor: 'none', speed: 1.6, sight: 5, loco: 'foot', w: ['morso'], req: ['caserma'], dog: 1,
                  desc: 'Velocissimo, elimina la fanteria con un balzo e scopre gli infiltrati.' },
  lanciafiamme: { name: 'Lanciafiamme', cat: 'inf', fac: 'D', cost: 300, hp: 70, armor: 'none', speed: 0.75, sight: 4, loco: 'foot', w: ['fiamma'], req: ['caserma'],
                  desc: 'Brucia fanteria ed edifici a distanza ravvicinata.' },

  raccoglitore: { name: 'Raccoglitore', cat: 'veh', cost: 1400, hp: 600, armor: 'heavy', speed: 1.2, sight: 3, loco: 'track', w: [], req: ['raffineria'], harv: 1, rot: 1,
                  desc: 'Raccoglie minerale e cristalli e li porta alla raffineria.' },
  mcv:          { name: 'Mezzo da cantiere', cat: 'veh', cost: 2500, hp: 600, armor: 'light', speed: 1.0, sight: 4, loco: 'track', w: [], req: ['officina', 'riparazioni'], deploy: 'cantiere', rot: 1,
                  desc: 'Si apre in un cantiere: serve per costruire una nuova base.' },
  jeep:         { name: 'Esploratore', cat: 'veh', fac: 'C', cost: 600, hp: 150, armor: 'light', speed: 2.7, sight: 6, loco: 'wheel', w: ['mitraAA'], turret: 1, req: ['officina'], rot: 2,
                  desc: 'Veloce mezzo da ricognizione con mitragliatrice.' },
  carroLeggero: { name: 'Carro leggero', cat: 'veh', fac: 'C', cost: 700, hp: 300, armor: 'heavy', speed: 1.9, sight: 4, loco: 'track', w: ['c75'], turret: 1, req: ['officina'], crush: 1, rot: 2,
                  desc: 'Carro agile ed economico.' },
  carroMedio:   { name: 'Carro medio', cat: 'veh', fac: 'C', cost: 800, hp: 420, armor: 'heavy', speed: 1.55, sight: 5, loco: 'track', w: ['c90'], turret: 1, req: ['officina', 'radar'], crush: 1, rot: 1,
                  desc: 'Il carro armato principale della Concordia.' },
  artiglieria:  { name: 'Artiglieria', cat: 'veh', fac: 'C', cost: 600, hp: 75, armor: 'light', speed: 1.1, sight: 5, loco: 'track', w: ['obice'], req: ['officina', 'radar'], rot: 1,
                  desc: 'Tiro curvo a lunga gittata. Fragile.' },
  blindato:     { name: 'Blindato', cat: 'veh', fac: 'C', cost: 800, hp: 200, armor: 'heavy', speed: 2.1, sight: 5, loco: 'track', w: ['mitra'], turret: 1, req: ['officina', 'caserma'], cap: 5, crush: 1, rot: 2,
                  desc: 'Trasporta 5 soldati. Premi D per farli scendere.' },
  posamine:     { name: 'Posamine', cat: 'veh', cost: 800, hp: 160, armor: 'heavy', speed: 1.6, sight: 4, loco: 'track', w: [], req: ['officina', 'riparazioni'], mines: 5, rot: 2,
                  desc: 'Posa mine anticarro invisibili al nemico (D). Si ricarica alle riparazioni.' },
  carroPesante: { name: 'Carro pesante', cat: 'veh', fac: 'D', cost: 950, hp: 550, armor: 'heavy', speed: 1.25, sight: 5, loco: 'track', w: ['c105'], turret: 1, req: ['officina'], crush: 1, rot: 1,
                  desc: 'Doppio cannone e corazza spessa.' },
  colosso:      { name: 'Colosso', cat: 'veh', fac: 'D', cost: 1700, hp: 900, armor: 'heavy', speed: 0.85, sight: 6, loco: 'track', w: ['c120', 'missiliCol'], turret: 1, req: ['officina', 'tecnologico'], crush: 1, selfHeal: 1, rot: 1,
                  desc: 'Carro gigante con due cannoni e missili contraerei. Si ripara da solo fino a metà.' },
  lanciamissili:{ name: 'Lanciamissili', cat: 'veh', fac: 'D', cost: 900, hp: 150, armor: 'light', speed: 1.3, sight: 5, loco: 'wheel', w: ['missileV'], req: ['officina', 'tecnologico'], rot: 1,
                  desc: 'Un grande missile a lunghissima gittata, lento a ricaricare.' },
  contraerea:   { name: 'Contraerea mobile', cat: 'veh', fac: 'D', cost: 700, hp: 250, armor: 'heavy', speed: 1.6, sight: 6, loco: 'track', w: ['flak'], turret: 1, req: ['officina', 'radar'], rot: 2,
                  desc: 'Cannoni a tiro rapido contro gli aerei.' },

  falco:        { name: 'Falco', cat: 'air', fac: 'C', cost: 1200, hp: 220, armor: 'air', speed: 3.4, sight: 6, loco: 'heli', w: ['hellfire'], ammo: 6, req: ['eliporto'],
                  desc: 'Elicottero d\'attacco con 6 missili. Torna all\'eliporto per ricaricare.' },
  corvo:        { name: 'Corvo', cat: 'air', fac: 'D', cost: 1300, hp: 180, armor: 'air', speed: 6.5, sight: 6, loco: 'plane', w: ['bombe'], ammo: 3, req: ['aeroporto'],
                  desc: 'Cacciabombardiere: tre bombe pesanti, poi torna all\'aeroporto.' },

  motovedetta:  { name: 'Motovedetta', cat: 'nav', fac: 'C', cost: 500, hp: 200, armor: 'ship', speed: 2.4, sight: 6, loco: 'naval', w: ['cannoneNave', 'cariche'], turret: 1, req: ['cantiereNavale'], rot: 2,
                  desc: 'Nave veloce: cannone e bombe di profondità contro i sottomarini.' },
  incrociatore: { name: 'Incrociatore', cat: 'nav', fac: 'C', cost: 2000, hp: 700, armor: 'ship', speed: 1.1, sight: 7, loco: 'naval', w: ['obiceNave'], turret: 1, req: ['cantiereNavale', 'tecnologico'], rot: 1,
                  desc: 'Bombarda la costa da lontanissimo. Non vede i sottomarini.' },
  sottomarino:  { name: 'Sottomarino', cat: 'nav', fac: 'D', cost: 950, hp: 250, armor: 'ship', speed: 1.7, sight: 6, loco: 'naval', w: ['siluro'], req: ['cantiereNavale'], sub: 1, rot: 1,
                  desc: 'Invisibile quando è immerso. Siluri devastanti contro le navi.' },
  mezzoSbarco:  { name: 'Mezzo da sbarco', cat: 'nav', cost: 700, hp: 350, armor: 'ship', speed: 2.0, sight: 5, loco: 'naval', w: [], req: ['cantiereNavale'], cap: 5, carryVeh: 1, rot: 2,
                  desc: 'Trasporta 5 unità di terra. Accostalo alla riva e premi D.' },
};

/* edifici
   w×h celle, power (+ produce, − consuma), factory (categoria prodotta), storage (crediti), radar,
   sw (superarma), dock (piazzola per aerei), water (sul mare), wall, weapon (difese), needPower (si spegne
   senza energia), free (unità regalata), def: è una difesa (scheda Difese) */
const BUILDINGS = {
  cantiere:      { name: 'Cantiere', cost: 2500, hp: 1500, armor: 'wood', w: 3, h: 3, power: 15, sight: 5, factory: 'struct', noBuild: 1, storage: 3000,
                   desc: 'Il cuore della base: costruisce gli altri edifici.' },
  centrale:      { name: 'Centrale elettrica', cost: 300, hp: 400, armor: 'wood', w: 2, h: 2, power: 100, sight: 3, req: [],
                   desc: 'Produce 100 di energia.' },
  centraleAv:    { name: 'Centrale avanzata', cost: 500, hp: 700, armor: 'wood', w: 2, h: 2, power: 200, sight: 3, req: ['centrale'],
                   desc: 'Produce 200 di energia.' },
  raffineria:    { name: 'Raffineria', cost: 2000, hp: 900, armor: 'wood', w: 3, h: 3, power: -30, sight: 4, storage: 2000, free: 'raccoglitore', req: ['centrale'],
                   desc: 'Trasforma il minerale in crediti e ne tiene in deposito 2000. Arriva con un raccoglitore.' },
  silo:          { name: 'Silo', cost: 150, hp: 300, armor: 'wood', w: 1, h: 1, power: -10, sight: 2, storage: 1500, req: ['raffineria'],
                   desc: 'Allarga il deposito di 1500 crediti. A depositi pieni il minerale raccolto va perso: costruiscine quando la barra Deposito è piena.' },
  caserma:       { name: 'Caserma', cost: 300, hp: 600, armor: 'wood', w: 2, h: 2, power: -20, sight: 3, factory: 'inf', req: ['centrale'],
                   desc: 'Addestra la fanteria.' },
  officina:      { name: 'Officina mezzi', cost: 2000, hp: 1200, armor: 'wood', w: 3, h: 3, power: -30, sight: 3, factory: 'veh', req: ['raffineria'],
                   desc: 'Costruisce i veicoli.' },
  radar:         { name: 'Radar', cost: 1000, hp: 800, armor: 'wood', w: 2, h: 2, power: -40, sight: 8, radar: 1, req: ['raffineria'],
                   desc: 'Mostra la minimappa. Serve energia.' },
  riparazioni:   { name: 'Officina riparazioni', cost: 800, hp: 800, armor: 'wood', w: 3, h: 2, power: -30, sight: 3, repair: 1, req: ['officina'],
                   desc: 'Ripara i veicoli parcheggiati accanto e ricarica i posamine.' },
  tecnologico:   { name: 'Centro tecnologico', cost: 1500, hp: 700, armor: 'wood', w: 2, h: 2, power: -150, sight: 3, req: ['officina', 'radar'],
                   swC: 'reveal', desc: 'Sblocca le armi più avanzate. Per la Concordia: satellite spia.' },
  eliporto:      { name: 'Eliporto', fac: 'C', cost: 1500, hp: 800, armor: 'wood', w: 2, h: 2, power: -10, sight: 3, factory: 'air', dock: 'heli', req: ['radar'],
                   desc: 'Produce e ricarica un elicottero.' },
  aeroporto:     { name: 'Aeroporto', fac: 'D', cost: 600, hp: 1000, armor: 'wood', w: 3, h: 2, power: -30, sight: 3, factory: 'air', dock: 'plane', sw: 'paradrop', req: ['radar'],
                   desc: 'Produce e ricarica un aereo. Paracadutisti a disposizione.' },
  cantiereNavale:{ name: 'Cantiere navale', cost: 650, hp: 1000, armor: 'wood', w: 3, h: 3, power: -30, sight: 4, factory: 'nav', water: 1, req: ['centrale'],
                   desc: 'Costruisce le navi. Va messo in acqua.' },
  portale:       { name: 'Portale quantico', fac: 'C', cost: 2800, hp: 1000, armor: 'wood', w: 2, h: 2, power: -100, sight: 3, sw: 'teleport', req: ['tecnologico'], super: 1,
                   desc: 'Teletrasporta fino a 5 veicoli in qualsiasi punto della mappa.' },
  siloMissili:   { name: 'Silo missilistico', fac: 'D', cost: 2500, hp: 1000, armor: 'concrete', w: 2, h: 2, power: -100, sight: 3, sw: 'nuke', req: ['tecnologico'], super: 1,
                   desc: 'Lancia un missile devastante.' },
  stasi:         { name: 'Generatore di stasi', fac: 'D', cost: 2800, hp: 1000, armor: 'wood', w: 2, h: 2, power: -200, sight: 3, sw: 'shield', req: ['tecnologico'], super: 1,
                   desc: 'Rende invulnerabili per 20 secondi le unità in una zona.' },

  muro:          { name: 'Muro', def: 1, cost: 50, hp: 300, armor: 'concrete', w: 1, h: 1, power: 0, sight: 0, wall: 1, req: [],
                   desc: 'Blocca il passaggio.' },
  bunker:        { name: 'Bunker', def: 1, fac: 'C', cost: 400, hp: 400, armor: 'concrete', w: 1, h: 1, power: 0, sight: 5, weapon: 'mitra', req: ['caserma'],
                   desc: 'Mitragliatrice contro la fanteria.' },
  torretta:      { name: 'Torretta', def: 1, fac: 'C', cost: 600, hp: 450, armor: 'concrete', w: 1, h: 1, power: -40, sight: 6, weapon: 'torretta', turret: 1, req: ['officina'],
                   desc: 'Cannone anticarro.' },
  batteriaAA:    { name: 'Batteria contraerea', def: 1, fac: 'C', cost: 600, hp: 400, armor: 'concrete', w: 1, h: 1, power: -50, sight: 6, weapon: 'flak', turret: 1, req: ['radar'], needPower: 1,
                   desc: 'Abbatte gli aerei. Serve energia.' },
  disturbo:      { name: 'Generatore di disturbo', def: 1, fac: 'C', cost: 500, hp: 500, armor: 'wood', w: 1, h: 1, power: -60, sight: 2, gap: 9, req: ['tecnologico'], needPower: 1,
                   desc: 'Nasconde la base al nemico (raggio 9 celle).' },
  torreFiamme:   { name: 'Torre lanciafiamme', def: 1, fac: 'D', cost: 600, hp: 450, armor: 'concrete', w: 1, h: 1, power: -20, sight: 5, weapon: 'fiammaTorre', req: ['caserma'],
                   desc: 'Brucia tutto ciò che si avvicina.' },
  torreArco:     { name: 'Torre ad arco', def: 1, fac: 'D', cost: 1500, hp: 450, armor: 'concrete', w: 1, h: 1, power: -150, sight: 7, weapon: 'arco', req: ['radar'], needPower: 1,
                   desc: 'Fulmini devastanti. Senza energia non spara.' },
  sam:           { name: 'Postazione SAM', def: 1, fac: 'D', cost: 750, hp: 400, armor: 'concrete', w: 2, h: 1, power: -20, sight: 7, weapon: 'sam', turret: 1, req: ['radar'], needPower: 1,
                   desc: 'Missili terra-aria. Serve energia.' },

  pozzo:         { name: 'Pozzo di petrolio', cost: 0, hp: 600, armor: 'wood', w: 2, h: 2, power: 0, sight: 3, income: 8, neutral: 1, noBuild: 1,
                   desc: 'Edificio neutrale: catturalo con un geniere per avere crediti continui.' },
};

// superarmi: carica in secondi
const SUPERWEAPONS = {
  reveal:   { name: 'Satellite spia', charge: 180, desc: 'Svela una vasta zona della mappa per 30 secondi.' },
  teleport: { name: 'Teletrasporto', charge: 360, desc: 'Scegli fino a 5 veicoli, poi il punto d\'arrivo.' },
  paradrop: { name: 'Paracadutisti', charge: 240, desc: 'Cinque fanti paracadutati dove vuoi.' },
  nuke:     { name: 'Missile atomico', charge: 540, desc: 'Distrugge tutto in un ampio raggio.' },
  shield:   { name: 'Campo di stasi', charge: 300, desc: 'Unità ed edifici invulnerabili per 20 secondi.' },
};

// schede della barra laterale (le difese condividono la coda degli edifici)
const TABS = [
  { id: 'struct', name: 'Edifici' }, { id: 'def', name: 'Difese' }, { id: 'inf', name: 'Fanteria' },
  { id: 'veh', name: 'Veicoli' }, { id: 'air', name: 'Aerei' }, { id: 'nav', name: 'Navi' },
];
const QUEUE_OF = { struct: 'struct', def: 'struct', inf: 'inf', veh: 'veh', air: 'air', nav: 'nav' };

// ordine di comparsa nella barra
const BUILD_ORDER = {
  struct: ['centrale', 'raffineria', 'caserma', 'silo', 'officina', 'radar', 'riparazioni', 'centraleAv', 'eliporto', 'aeroporto', 'cantiereNavale', 'tecnologico', 'portale', 'siloMissili', 'stasi'],
  def: ['muro', 'bunker', 'torreFiamme', 'torretta', 'batteriaAA', 'sam', 'torreArco', 'disturbo'],
  inf: ['fante', 'razziere', 'geniere', 'cane', 'lanciafiamme', 'medico', 'infiltrato', 'incursore'],
  veh: ['raccoglitore', 'jeep', 'carroLeggero', 'carroMedio', 'carroPesante', 'blindato', 'artiglieria', 'contraerea', 'lanciamissili', 'colosso', 'posamine', 'mcv'],
  air: ['falco', 'corvo'],
  nav: ['motovedetta', 'sottomarino', 'mezzoSbarco', 'incrociatore'],
};

const BUILD_TIME_K = 0.33;   // passi di costruzione per credito (1000 crediti ≈ 22 secondi)
const ORE_VALUE = 25, GEM_VALUE = 50, HARV_CAP = 28;

if (typeof module !== 'undefined') module.exports = { FACTIONS, PLAYER_COLORS, ARMOR, WEAPONS, UNITS, BUILDINGS, SUPERWEAPONS, TABS, QUEUE_OF, BUILD_ORDER, BUILD_TIME_K, ORE_VALUE, GEM_VALUE, HARV_CAP };

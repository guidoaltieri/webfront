'use strict';
/* WebFrontline – processo a parte che prepara gli sprite definitivi (grafica realistica).
   Riceve { k, name, a } e risponde { k, bmp, props }: bmp è l'immagine pronta, props le misure e gli altri dati
   che sprites.js attacca alle sue tele (ax, ay, q, lw, lh, mappa dei pixel pieni…). */
importScripts(...['util.js', 'data.js', 'sprites.js'].map(f => f + location.search));
onmessage = e => {
  const { k, name, a } = e.data;
  try {
    const c = Sprites.RAW[name](...a), props = {};
    for (const p of Object.keys(c)) props[p] = c[p];
    const bmp = c.transferToImageBitmap();
    Sprites.clear();   // le tele sono state svuotate dal trasferimento: non si riusano
    postMessage({ k, bmp, props }, [bmp]);
  } catch (err) { postMessage({ k, err: String(err) }); }
};

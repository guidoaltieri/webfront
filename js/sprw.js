'use strict';
/* WebFrontline – processo a parte che prepara gli sprite definitivi (grafica realistica).
   Riceve { k, name, a } e risponde { k, w, h, buf, props }: buf sono i pixel (RGBA) del disegno, props le misure e
   gli altri dati che sprites.js attacca alle sue tele (ax, ay, q, lw, lh, mappa dei pixel pieni…).
   Si mandano i pixel e non un'immagine già pronta (ImageBitmap): su alcuni browser arrivava vuota. */
importScripts(...['util.js', 'data.js', 'sprites.js'].map(f => f + location.search));
onmessage = e => {
  const { k, name, a } = e.data;
  try {
    const c = Sprites.RAW[name](...a), props = {};
    for (const p of Object.keys(c)) props[p] = c[p];
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    Sprites.clear();
    postMessage({ k, w: c.width, h: c.height, buf: d.data.buffer, props }, [d.data.buffer]);
  } catch (err) { postMessage({ k, err: String(err) }); }
};

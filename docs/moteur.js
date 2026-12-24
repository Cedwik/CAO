// Le moteur 3D (Rust, WebAssembly) tourne à part : un texte trop lourd ne bloque jamais la page.
import { chargerPeau } from './peau.js';
import { loadSculta } from './vendor/sculta/edge.js';
import { fabriquer, exporter, points, detachees } from './fabrique.js';
onmessage = async ({ data: { id, code, format, options } }) => {
  try {
    const m = await loadSculta(new URL('./vendor/sculta/sculta.wasm', import.meta.url));
    if (/\bskin\s*\(/.test(code)) m.peau ||= await chargerPeau(new URL('./peau.wasm', import.meta.url));
    postMessage({ id, ok: format === 'points' ? points(m, code, options) : format === 'detachees' ? detachees(m, code) : format ? exporter(m, code, format, options) : fabriquer(m, code) });
  } catch (e) { postMessage({ id, erreur: String(e && e.message || e) }); }
};

// Dialogue avec LM Studio ou Strata sur ce PC. Seules adresses possibles (aussi imposées par la règle CSP de la page).
export const SERVEURS = {
  lmstudio: { nom: 'LM Studio', base: 'http://localhost:1234/v1', cle: 'Activez « Require Authentication » dans ses réglages' },
  strata: { nom: 'Strata', base: 'http://127.0.0.1:8080/v1', cle: 'Donnez-lui une clé (STRATA_API_KEY) et relancez-le' },
};
const ESSAIS = 3, REPONSE_MAX = 60000;

async function appeler(srv, chemin, jeton, options = {}) {
  let r;
  try { r = await fetch(srv.base + chemin, { ...options, credentials: 'omit', referrerPolicy: 'no-referrer', targetAddressSpace: 'loopback', headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) } }); } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error(srv.nom + ' ne répond pas. Vérifiez que son serveur est lancé sur ce PC, qu\'il autorise ce site (CORS), et que le navigateur a le droit d\'accéder au réseau local.');
  }
  return r;
}

// Le serveur doit exiger un jeton : sinon n'importe quel site ouvert pourrait utiliser l'IA de ce PC
export async function modeles(serveur, jeton) {
  const srv = SERVEURS[serveur];
  if (!jeton) throw new Error(`Collez d'abord le jeton de ${srv.nom}.`);
  if ((await appeler(srv, '/models', '')).ok) throw new Error(`Votre serveur ${srv.nom} accepte tout le monde. ${srv.cle}, puis réessayez.`);
  const r = await appeler(srv, '/models', jeton);
  if (r.status === 401 || r.status === 403) throw new Error(srv.nom + ' refuse ce jeton.');
  if (!r.ok) throw new Error(srv.nom + ' répond par une erreur ' + r.status + '.');
  const l = (await r.json()).data;
  const noms = Array.isArray(l) ? l.map((m) => m && m.id).filter((n) => typeof n === 'string' && n.length < 200 && !/embed/i.test(n)) : [];
  if (!noms.length) throw new Error('Aucun modèle trouvé dans ' + srv.nom + '.');
  return noms;
}

async function repondre(srv, jeton, model, reflexion, messages, signal, avance) {
  const r = await appeler(srv, '/chat/completions', jeton, { method: 'POST', signal, body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: 12000, stream: true, ...(reflexion ? { reasoning_effort: reflexion } : {}) }) });
  if (!r.ok || !r.body) throw new Error(r.status === 401 ? srv.nom + ' refuse ce jeton.' : srv.nom + ' répond par une erreur ' + r.status + '.');
  const lecteur = r.body.getReader(), d = new TextDecoder();
  let reste = '', texte = '', recu = 0;
  for (;;) {
    const { value, done } = await lecteur.read(); if (done) break;
    reste += d.decode(value, { stream: true, ...(reflexion ? { reasoning_effort: reflexion } : {}) });
    const lignes = reste.split('\n'); reste = lignes.pop();
    for (const l of lignes) {
      if (!l.startsWith('data:') || l.includes('[DONE]')) continue;
      let c; try { c = JSON.parse(l.slice(5)); } catch { continue; }
      if (c.error) throw new Error(srv.nom + ' : ' + String(c.error.message || c.error).slice(0, 200));
      const x = c.choices?.[0]?.delta || {};
      if (typeof x.content === 'string') texte += x.content;
      avance(++recu, !texte.replace(/<think>[\s\S]*/, '').trim());
      if (texte.length > REPONSE_MAX) { await lecteur.cancel(); throw new Error('Réponse trop longue : arrêtée.'); }
    }
  }
  return texte.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^[\s\S]*<\/think>/, '');
}

// Demande, essaie la pièce, renvoie l'erreur au modèle ; essayer(réponse) lève une erreur si la pièce ne tient pas
export async function dessiner({ serveur, reflexion, jeton, modele, guide, message, signal, avance, essayer }) {
  const messages = [{ role: 'system', content: guide }, { role: 'user', content: message }];
  for (let n = 1; ; n++) {
    const reponse = await repondre(SERVEURS[serveur], jeton, modele, reflexion, messages, signal, (recu, pense) => avance(n, recu, pense));
    try { return { essais: n, ...await essayer(reponse) }; } catch (e) {
      if (n === ESSAIS) throw new Error(`Pas de pièce valable après ${ESSAIS} essais. Dernière erreur : ${e.message}`);
      messages.push({ role: 'assistant', content: reponse || '(vide)' }, { role: 'user', content: 'ERREUR: ' + e.message.replace(/; accepted:[\s\S]*/, '').slice(0, 300) + '\nLe reste est garde. Renvoie seulement les lignes corrigees.' });
    }
  }
}

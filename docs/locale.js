// Dialogue avec LM Studio sur ce PC. Seule adresse possible (aussi imposée par la règle CSP de la page).
const BASE = 'http://localhost:1234/v1', ESSAIS = 3, REPONSE_MAX = 60000;

async function appeler(chemin, jeton, options = {}) {
  let r;
  try { r = await fetch(BASE + chemin, { ...options, credentials: 'omit', referrerPolicy: 'no-referrer', targetAddressSpace: 'loopback', headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) } }); } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error('LM Studio ne répond pas. Vérifiez que son serveur est lancé sur ce PC, que « CORS » est activé, et que le navigateur a le droit d\'accéder au réseau local.');
  }
  return r;
}

// Le serveur doit exiger un jeton : sinon n'importe quel site ouvert pourrait utiliser l'IA de ce PC
export async function modeles(jeton) {
  if (!jeton) throw new Error('Collez d\'abord le jeton créé dans LM Studio.');
  if ((await appeler('/models', '')).ok) throw new Error('Votre serveur LM Studio accepte tout le monde. Activez « Require Authentication » dans ses réglages, puis réessayez.');
  const r = await appeler('/models', jeton);
  if (r.status === 401 || r.status === 403) throw new Error('LM Studio refuse ce jeton.');
  if (!r.ok) throw new Error('LM Studio répond par une erreur ' + r.status + '.');
  const l = (await r.json()).data;
  const noms = Array.isArray(l) ? l.map((m) => m && m.id).filter((n) => typeof n === 'string' && n.length < 200 && !/embed/i.test(n)) : [];
  if (!noms.length) throw new Error('Aucun modèle trouvé dans LM Studio.');
  return noms;
}

async function repondre(jeton, model, messages, signal, avance) {
  const r = await appeler('/chat/completions', jeton, { method: 'POST', signal, body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: 12000, stream: true }) });
  if (!r.ok || !r.body) throw new Error(r.status === 401 ? 'LM Studio refuse ce jeton.' : 'LM Studio répond par une erreur ' + r.status + '.');
  const lecteur = r.body.getReader(), d = new TextDecoder();
  let reste = '', texte = '', recu = 0;
  for (;;) {
    const { value, done } = await lecteur.read(); if (done) break;
    reste += d.decode(value, { stream: true });
    const lignes = reste.split('\n'); reste = lignes.pop();
    for (const l of lignes) {
      if (!l.startsWith('data:') || l.includes('[DONE]')) continue;
      let c; try { c = JSON.parse(l.slice(5)); } catch { continue; }
      if (c.error) throw new Error('LM Studio : ' + String(c.error.message || c.error).slice(0, 200));
      const x = c.choices?.[0]?.delta || {};
      if (typeof x.content === 'string') texte += x.content;
      avance(++recu, !texte.replace(/<think>[\s\S]*/, '').trim());
      if (texte.length > REPONSE_MAX) { await lecteur.cancel(); throw new Error('Réponse trop longue : arrêtée.'); }
    }
  }
  return texte.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^[\s\S]*<\/think>/, '');
}

// Demande, essaie la pièce, renvoie l'erreur au modèle ; essayer(réponse) lève une erreur si la pièce ne tient pas
export async function dessiner({ jeton, modele, guide, message, signal, avance, essayer }) {
  const messages = [{ role: 'system', content: guide }, { role: 'user', content: message }];
  for (let n = 1; ; n++) {
    const reponse = await repondre(jeton, modele, messages, signal, (recu, pense) => avance(n, recu, pense));
    try { return { essais: n, ...await essayer(reponse) }; } catch (e) {
      if (n === ESSAIS) throw new Error(`Pas de pièce valable après ${ESSAIS} essais. Dernière erreur : ${e.message}`);
      messages.push({ role: 'assistant', content: reponse || '(vide)' }, { role: 'user', content: 'ERREUR: ' + e.message.replace(/; accepted:[\s\S]*/, '').slice(0, 300) + '\nLe reste est garde. Renvoie seulement les lignes corrigees.' });
    }
  }
}

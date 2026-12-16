/**
 * Lien « Soutenir le projet » vers une page de dons (Ko-fi, Liberapay…).
 * Tant que l'adresse est vide, aucun lien n'est affiché nulle part.
 */

/** Adresse de la page de dons. Vide : pas de lien. */
export const DONATE_URL = 'https://ko-fi.com/camgenerator';

/** Lien de dons (chaîne vide si aucune adresse n'est renseignée). */
export function donateLink(url: string = DONATE_URL): string {
  const u = url.trim();
  if (!/^https:\/\/\S+$/.test(u)) return '';
  const safe = u.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<a class="donate" href="${safe}" target="_blank" rel="noopener">♥ Soutenir le projet</a>`;
}

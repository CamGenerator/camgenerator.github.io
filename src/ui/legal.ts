/**
 * Page « Mentions légales » (#/mentions-legales), obligatoire pour un site publié en France (LCEN).
 * L'éditeur est un particulier, non professionnel, qui reste anonyme (article 6-III-2 de la LCEN) :
 * seules les coordonnées de l'hébergeur sont affichées. Aucune donnée personnelle de l'auteur ici.
 */

import { DONATE_URL } from './donate';

/** Hébergeur du site (GitHub Pages). */
export const HOST = {
  name: 'GitHub, Inc.',
  address: '88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, États-Unis',
  site: 'https://github.com',
};

export function mountLegal(root: HTMLElement): void {
  document.title = 'Mentions légales — Cam Generator';
  const contact = DONATE_URL
    ? `<p>Pour toute question ou pour signaler un problème, vous pouvez écrire à l’éditeur depuis la page du projet : <a href="${DONATE_URL}" target="_blank" rel="noopener noreferrer">${DONATE_URL.replace(/^https:\/\//, '')}</a>.</p>`
    : '';
  root.innerHTML = `
    <div class="legal">
      <p class="legal-back"><a href="#/">← Retour à l’accueil</a></p>
      <h1>Mentions légales</h1>

      <h2>Éditeur du site</h2>
      <p>Cam Generator est un projet personnel, gratuit et non commercial, édité par un particulier à titre non professionnel.</p>
      <p>Conformément à l’article 6-III-2 de la loi n° 2004-575 du 21 juin 2004 pour la confiance dans l’économie numérique, l’éditeur a choisi de ne pas rendre publique son identité. Ses coordonnées ont été communiquées à l’hébergeur.</p>
      ${contact}

      <h2>Hébergeur</h2>
      <p>${HOST.name}<br />${HOST.address}<br /><a href="${HOST.site}" target="_blank" rel="noopener noreferrer">${HOST.site.replace(/^https:\/\//, '')}</a></p>

      <h2>Données personnelles et cookies</h2>
      <p>Le site ne demande aucun compte, ne dépose aucun cookie et ne mesure pas l’audience.</p>
      <p>Tous les calculs se font dans votre navigateur. Votre travail (loi, réglages de la came) est enregistré uniquement sur votre ordinateur, dans le stockage local du navigateur ; il n’est jamais envoyé à l’éditeur. Vous pouvez l’effacer à tout moment en vidant les données du site dans votre navigateur.</p>
      <p>Comme tout hébergeur, GitHub peut enregistrer l’adresse IP des visiteurs pour assurer la sécurité du service, selon sa propre politique de confidentialité.</p>
      <p>Le lien « Soutenir le projet » mène au site Ko-fi, qui a sa propre politique de confidentialité. Aucune information n’est transmise à Ko-fi tant que vous ne cliquez pas sur ce lien.</p>

      <h2>Propriété intellectuelle</h2>
      <p>Le code du site est un logiciel libre, publié sous licence MIT. Les fichiers que vous créez avec le site (DXF, STEP, STL, 3MF, CSV, SVG) vous appartiennent.</p>

      <h2>Responsabilité</h2>
      <p>Les calculs et les fichiers sont fournis sans aucune garantie. Vérifiez les cotes et le fonctionnement de la came avant toute fabrication.</p>
    </div>`;
  window.scrollTo(0, 0);
}

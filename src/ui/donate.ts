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

// ---------- Carte « Soutenir le projet » après un téléchargement ----------

/** Délai sans redemander après un clic sur « Soutenir » (180 jours). */
export const DONATE_QUIET_MS = 180 * 24 * 3600 * 1000;
const KEY_CLICKED = 'cam-generator.donate-clicked';
const KEY_SHOWN = 'cam-generator.donate-shown';

/**
 * Faut-il montrer la carte ? Pas d'adresse de dons : non. Déjà montrée pendant cette visite : non.
 * La personne a cliqué sur « Soutenir » il y a moins de 180 jours : non.
 */
export function shouldAskDonate(now: number, shownThisVisit: boolean, clickedAt: number | null, url: string = DONATE_URL): boolean {
  if (!donateLink(url) || shownThisVisit) return false;
  return clickedAt === null || !Number.isFinite(clickedAt) || now - clickedAt >= DONATE_QUIET_MS;
}

const readNumber = (s: Storage, k: string): number | null => {
  try {
    const v = s.getItem(k);
    return v === null ? null : Number(v);
  } catch {
    return null;
  }
};
const write = (s: Storage, k: string, v: string): void => {
  try {
    s.setItem(k, v);
  } catch {
    /* stockage indisponible (navigation privée) : tant pis */
  }
};

/**
 * Montre la carte en bas à gauche, une seconde après un téléchargement, si les règles le permettent.
 * Elle ne bloque rien : la page reste utilisable ; elle se ferme seule après 15 s (pas pendant le survol).
 */
export function askDonateAfterDownload(): void {
  if (typeof document === 'undefined') return;
  if (!shouldAskDonate(Date.now(), readNumber(sessionStorage, KEY_SHOWN) !== null, readNumber(localStorage, KEY_CLICKED))) return;
  write(sessionStorage, KEY_SHOWN, String(Date.now()));
  setTimeout(showCard, 1000);
}

function showCard(): void {
  document.querySelector('.donate-card')?.remove();
  const card = document.createElement('aside');
  card.className = 'donate-card';
  card.setAttribute('aria-label', 'Soutenir le projet');
  card.innerHTML = `
    <button class="donate-card-x" type="button" aria-label="Fermer">×</button>
    <p class="donate-card-title"><span class="donate-card-heart" aria-hidden="true">♥</span> Votre fichier est prêt !</p>
    <p>Cam Generator est gratuit et sans publicité. Si l'outil vous a aidé, vous pouvez soutenir le projet.</p>
    <a class="donate-card-btn" href="${DONATE_URL}" target="_blank" rel="noopener">♥ Soutenir sur Ko-fi</a>`;
  document.body.appendChild(card);

  let timer = 0;
  const close = (): void => {
    clearTimeout(timer);
    card.classList.add('donate-card-out');
    setTimeout(() => card.remove(), 300);
  };
  const arm = (): void => {
    clearTimeout(timer);
    timer = window.setTimeout(close, 15000);
  };
  card.querySelector('.donate-card-x')!.addEventListener('click', close);
  card.querySelector('.donate-card-btn')!.addEventListener('click', () => {
    write(localStorage, KEY_CLICKED, String(Date.now()));
    close();
  });
  card.addEventListener('mouseenter', () => clearTimeout(timer));
  card.addEventListener('mouseleave', arm);
  card.addEventListener('focusin', () => clearTimeout(timer));
  arm();
}

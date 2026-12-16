/**
 * Bandeau pour les petits écrans (téléphone) : l'outil est fait pour un ordinateur. Il se ferme
 * d'un clic, et le choix est retenu dans ce navigateur. Placé hors de #app : il reste affiché
 * quand on change d'écran.
 */

const KEY = 'cam-generator.mobile-ok';
/** Petit écran tactile (téléphone) : une fenêtre étroite sur ordinateur n'affiche pas le bandeau. */
const SMALL = '(max-width: 760px) and (pointer: coarse)';

function dismissed(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function mountMobileNotice(before: HTMLElement): void {
  if (!window.matchMedia(SMALL).matches || dismissed()) return;
  const note = document.createElement('div');
  note.className = 'mobile-note';
  note.setAttribute('role', 'note');
  note.innerHTML = `<p><strong>À ouvrir sur un ordinateur.</strong> Cam Generator est fait pour un grand écran,
    une souris et un clavier : sur téléphone, l’affichage est serré et le graphe se manipule mal au doigt.</p>
    <button class="btn" type="button">Continuer quand même</button>`;
  note.querySelector('button')!.addEventListener('click', () => {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* navigation privée : le bandeau reviendra à la prochaine visite */
    }
    note.remove();
  });
  before.before(note);
}

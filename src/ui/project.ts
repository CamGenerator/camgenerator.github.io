/**
 * Téléchargement de fichiers et petits messages en bas de l'écran. (Les boutons Ouvrir, Enregistrer
 * et le lien de partage ont été retirés le 16/12/2026 : le travail est gardé dans le navigateur.)
 */

import { askDonateAfterDownload } from './donate';

/** Message bref en bas de l'écran (3 s). */
export function toast(text: string, kind: 'ok' | 'err' = 'ok'): void {
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.setAttribute('role', 'status');
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

/** Fait télécharger un texte ou des octets sous le nom donné. */
export function downloadText(filename: string, data: string | ArrayBuffer | Uint8Array, mime: string): void {
  const blob = new Blob([data as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  askDonateAfterDownload();
}

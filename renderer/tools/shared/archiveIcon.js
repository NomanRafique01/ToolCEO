/**
 * Shared archive-family thumbnail artwork.
 * Matches the 90x116 white-sheet + colored-banner style of PDF/document thumbnails
 * across dropzones, the Recent section, and the Dashboard Recent widget.
 */

export function getArchiveFormatLabel(value = 'ZIP') {
  const normalized = String(value).trim().toLowerCase();
  if (normalized.endsWith('.tar.gz') || normalized === 'tar.gz') return 'TAR.GZ';
  if (normalized.endsWith('.tar.bz2') || normalized === 'tar.bz2') return 'TAR.BZ2';
  if (normalized.endsWith('.tar.xz') || normalized === 'tar.xz') return 'TAR.XZ';
  if (normalized.endsWith('.tar') || normalized === 'tar') return 'TAR';
  if (normalized.endsWith('.7z') || normalized === '7z') return '7Z';
  if (normalized.endsWith('.rar') || normalized === 'rar' || normalized === 'rar5' || normalized === 'rar4') return 'RAR';
  if (normalized.endsWith('.zip') || normalized === 'zip') return 'ZIP';
  if (normalized.endsWith('.iso') || normalized === 'iso') return 'ISO';
  if (normalized.endsWith('.dmg') || normalized === 'dmg') return 'DMG';
  if (normalized === 'hfs' || normalized === 'hfs+') return 'DMG';
  if (normalized.endsWith('.cab') || normalized === 'cab') return 'CAB';
  if (normalized.endsWith('.xz') || normalized === 'xz') return 'XZ';
  if (normalized.endsWith('.bz2') || normalized === 'bz2') return 'BZ2';
  if (normalized.endsWith('.gz') || normalized === 'gz') return 'GZ';
  return normalized.split('.').pop().toUpperCase().slice(0, 6) || 'ZIP';
}

function _sheetThumb(label, color, contentGraphics) {
  const safeColor = color || '#84CC16';
  let fontSize = 13;
  if (label.length >= 6) fontSize = 9.5;
  else if (label.length === 5) fontSize = 10.5;
  else if (label.length === 4) fontSize = 11.5;

  return `<svg class="archive-family-file-svg" viewBox="0 0 90 116" width="90" height="116" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M4 0.75 H61.5 L89.25 28.5 V112 A3.25 3.25 0 0 1 86 115.25 H4 A3.25 3.25 0 0 1 0.75 112 V4 A3.25 3.25 0 0 1 4 0.75 Z"
          fill="#ffffff" stroke="#cbd5e1" stroke-width="1.25"/>
    <polygon points="62,0.75 89.25,28 62,28" fill="#e2e8f0"/>
    <polyline points="62,0.75 62,28 89.25,28" fill="none" stroke="#cbd5e1" stroke-width="1.1" stroke-linejoin="round"/>
    <rect x="0.75" y="42" width="88.5" height="26" fill="${safeColor}"/>
    <text x="45" y="56" font-family="Arial,sans-serif" font-size="${fontSize}"
          font-weight="bold" fill="#ffffff"
          text-anchor="middle" dominant-baseline="middle" letter-spacing="0.4">${label}</text>
    ${contentGraphics}
  </svg>`;
}

export function getArchiveFolderIconSvg(color = '#84CC16') {
  const safeColor = color || '#84CC16';
  const contentGraphics = `
    <path d="M25 80h14l4 4h22a2 2 0 0 1 2 2v17a2 2 0 0 1-2 2H25a2 2 0 0 1-2-2V82a2 2 0 0 1 2-2Z"
          fill="none" stroke="${safeColor}" stroke-width="1.8" stroke-linejoin="round"/>
    <line x1="23" y1="89" x2="67" y2="89" stroke="#dddddd" stroke-width="1.4"/>
  `;
  return _sheetThumb('FOLDER', safeColor, contentGraphics);
}

export function getArchiveFileIconSvg(label = 'ZIP', color = '#84CC16') {
  const format = getArchiveFormatLabel(label);
  const safeLabel = format.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));
  const safeColor = color || '#84CC16';

  let contentGraphics = '';
  if (format === 'ISO' || format === 'DMG') {
    // Minimal optical / disk image emblem
    contentGraphics = `
      <circle cx="45" cy="92" r="13" fill="none" stroke="#d4d4d8" stroke-width="1.8"/>
      <circle cx="45" cy="92" r="4.5" fill="none" stroke="${safeColor}" stroke-width="1.8"/>
    `;
  } else if (format === 'RAR') {
    // Stacked archive volumes
    contentGraphics = `
      <rect x="20" y="78" width="50" height="7" rx="1.5" fill="none" stroke="#d4d4d8" stroke-width="1.6"/>
      <rect x="20" y="88.5" width="50" height="7" rx="1.5" fill="none" stroke="${safeColor}" stroke-width="1.6"/>
      <rect x="20" y="99" width="50" height="7" rx="1.5" fill="none" stroke="#d4d4d8" stroke-width="1.6"/>
    `;
  } else if (format === '7Z') {
    // Crisp isometric package box
    contentGraphics = `
      <polygon points="45,76 61,84 61,100 45,108 29,100 29,84" fill="none" stroke="#d4d4d8" stroke-width="1.7" stroke-linejoin="round"/>
      <polyline points="29,84 45,92 61,84" fill="none" stroke="${safeColor}" stroke-width="1.7" stroke-linejoin="round"/>
      <line x1="45" y1="92" x2="45" y2="108" stroke="#d4d4d8" stroke-width="1.6"/>
    `;
  } else if (format.startsWith('TAR')) {
    // Bundled archive lines with center tie
    contentGraphics = `
      <rect x="22" y="78" width="46" height="27" rx="2.5" fill="none" stroke="#d4d4d8" stroke-width="1.7"/>
      <line x1="45" y1="78" x2="45" y2="105" stroke="${safeColor}" stroke-width="2"/>
      <line x1="22" y1="88" x2="68" y2="88" stroke="#e4e4e7" stroke-width="1.4"/>
    `;
  } else {
    // ZIP, GZ, BZ2, XZ, CAB — clean zipper track
    contentGraphics = `
      <line x1="45" y1="75" x2="45" y2="108" stroke="#e4e4e7" stroke-width="1.6" stroke-linecap="round"/>
      <line x1="39" y1="79" x2="45" y2="79" stroke="#cccccc" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="45" y1="84" x2="51" y2="84" stroke="#cccccc" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="39" y1="89" x2="45" y2="89" stroke="#cccccc" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="45" y1="94" x2="51" y2="94" stroke="#cccccc" stroke-width="2.2" stroke-linecap="round"/>
      <rect x="40" y="98" width="10" height="8" rx="2" fill="none" stroke="${safeColor}" stroke-width="1.8"/>
    `;
  }

  return _sheetThumb(safeLabel, safeColor, contentGraphics);
}

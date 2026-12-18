/**
 * quickLaunch.js
 * Floating 3x3 Quick-Launch Square controller.
 * - Checks modulelock.js before starting conversion; shows a professional
 *   notification if the required module is not installed.
 * - Hides the 8 surrounding tiles during conversion and renders a circular
 *   progress bar inside the central box matching the tool's accent color.
 * - Shows a checkmark tick on completion, saves silently to the input file's
 *   directory, and auto-closes.
 */

import { loadModuleStatuses, getLockedModuleId } from './modulelock.js';

const PDF_QUICK_TOOLS = [
  {
    id: 'pdf-images',
    label: 'PDF to Images',
    endpoint: '/api/pdf/images/convert',
    outExt: '_images.zip',
    color: '#FBBF24',
    bg: 'rgba(251,191,36,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 2l3 3H4V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="3" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <circle cx="11" cy="5.5" r="0.9" stroke="currentColor" stroke-width="1"/>
      <path d="M9 8l2-2 2 2 1-1 1 1" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
  {
    id: 'pdf-ppt',
    label: 'PDF to PPT',
    endpoint: '/api/pdf/ppt/convert',
    outExt: '.pptx',
    color: '#FB923C',
    bg: 'rgba(251,146,60,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 2l3 3H4V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M11 5h2a1 1 0 0 1 0 2h-2V5Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <line x1="11" y1="8" x2="11" y2="9" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'extractor',
    label: 'Extract Images',
    endpoint: '/api/pdf/extractor/extract',
    outExt: '_extracted_images.zip',
    color: '#F472B6',
    bg: 'rgba(244,114,182,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="2" width="9" height="12" rx="1.4" stroke="currentColor" stroke-width="1.3"/>
      <path d="M8 2l3 3H8V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <rect x="5" y="6" width="9" height="7" rx="1.2" stroke="currentColor" stroke-width="1.3"/>
      <circle cx="8" cy="8.3" r="0.9" stroke="currentColor" stroke-width="1"/>
      <path d="M5 12l2.4-2.4 1.8 1.8 1.4-1.4L14 12" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
  {
    id: 'pdf-excel',
    label: 'PDF to XLSX',
    endpoint: '/api/pdf/excel/convert',
    outExt: '.xlsx',
    color: '#34D399',
    bg: 'rgba(52,211,153,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 2l3 3H4V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="9" y1="5" x2="15" y2="5" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
      <line x1="9" y1="7" x2="15" y2="7" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
      <line x1="11" y1="5" x2="11" y2="9" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
      <line x1="13" y1="5" x2="13" y2="9" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
    </svg>`,
  },
  // Slot 4 (center) is reserved for the ToolCEO hub / circular progress tile
  {
    id: 'pdf-word',
    label: 'PDF to DOCX',
    endpoint: '/api/pdf/word/convert',
    outExt: '.docx',
    color: '#60A5FA',
    bg: 'rgba(96,165,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 2l3 3H4V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="11" y1="6" x2="13" y2="6" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
      <line x1="11" y1="8" x2="13" y2="8" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'pdf-txt',
    label: 'PDF to TXT',
    endpoint: '/api/pdf/txt/convert',
    outExt: '.txt',
    color: '#A78BFA',
    bg: 'rgba(167,139,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 2l3 3H4V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="10" y1="5" x2="15" y2="5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
      <line x1="10" y1="7.5" x2="15" y2="7.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
      <line x1="10" y1="10" x2="13" y2="10" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'compress',
    label: 'Compress PDF',
    endpoint: '/api/pdf/compressor/compress',
    outExt: '_compressed.pdf',
    color: '#A78BFA',
    bg: 'rgba(167,139,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="2" width="12" height="12" rx="1.5" stroke="currentColor" stroke-width="1.3"/>
      <path d="M5 8h6M8 5v6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M5 5l1.5 1.5M11 5l-1.5 1.5M5 11l1.5-1.5M11 11l-1.5-1.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'pdf-html',
    label: 'PDF to HTML',
    endpoint: '/api/pdf/html/convert',
    outExt: '.html',
    color: '#FB923C',
    bg: 'rgba(251,146,60,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 2l3 3H4V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M10 4l-1.5 2.5L10 9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M13 4l1.5 2.5L13 9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="11" y1="3.5" x2="12" y2="9.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
];

const PPT_QUICK_TOOLS = [
  {
    id: 'pptx-pdf',
    label: 'PPT to PDF',
    endpoint: '/api/pptx/pdf/convert',
    outExt: '.pdf',
    color: '#FB923C',
    bg: 'rgba(251,146,60,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M2.5 5h2a1 1 0 0 1 0 2h-2V5Z" stroke="currentColor" stroke-width="1.05" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M12 2l3 3h-3V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
    </svg>`,
  },
  {
    id: 'pptx-txt',
    label: 'PPT to TXT',
    endpoint: '/api/pptx/txt/convert',
    outExt: '.txt',
    color: '#A78BFA',
    bg: 'rgba(167,139,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M2.5 5h2a1 1 0 0 1 0 2h-2V5Z" stroke="currentColor" stroke-width="1.05" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="10" y1="5" x2="15" y2="5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
      <line x1="10" y1="7.5" x2="15" y2="7.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
      <line x1="10" y1="10" x2="13" y2="10" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'pptx-repair',
    label: 'Repair PPT',
    endpoint: '/api/pptx/repair/convert',
    outExt: '_repaired.pptx',
    color: '#34D399',
    bg: 'rgba(52,211,153,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="2" width="8" height="11" rx="1.3" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4.5 5.5h2.2a1 1 0 0 1 0 2H4.5v-2Z" stroke="currentColor" stroke-width="1.05" stroke-linejoin="round"/>
      <path d="M11.5 7.5l2.5 2.5-3.2 3.2-2.5-2.5 3.2-3.2Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
    </svg>`,
  },
  {
    id: 'pptx-html',
    label: 'PPT to HTML',
    endpoint: '/api/pptx/html/convert',
    outExt: '.html',
    color: '#60A5FA',
    bg: 'rgba(96,165,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M2.5 5h2a1 1 0 0 1 0 2h-2V5Z" stroke="currentColor" stroke-width="1.05" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M10 4l-1.5 2.5L10 9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M13 4l1.5 2.5L13 9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="11" y1="3.5" x2="12" y2="9.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'pptx-images',
    label: 'PPT to Images',
    endpoint: '/api/pptx/images/convert',
    outExt: '_images.zip',
    color: '#FBBF24',
    bg: 'rgba(251,191,36,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M2.5 5h2a1 1 0 0 1 0 2h-2V5Z" stroke="currentColor" stroke-width="1.05" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="3" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <circle cx="11" cy="5.5" r="0.9" stroke="currentColor" stroke-width="1"/>
      <path d="M9 8l2-2 2 2 1-1 1 1" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
  {
    id: 'pptx-odp',
    label: 'PPT to ODP',
    endpoint: '/api/pptx/odp/convert',
    outExt: '.odp',
    color: '#F472B6',
    bg: 'rgba(244,114,182,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M2.5 5h2a1 1 0 0 1 0 2h-2V5Z" stroke="currentColor" stroke-width="1.05" stroke-linejoin="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <circle cx="12" cy="6" r="1.5" stroke="currentColor" stroke-width="1.1"/>
    </svg>`,
  },
];

const DOC_QUICK_TOOLS = [
  {
    id: 'docx-pdf',
    label: 'DOCX to PDF',
    endpoint: '/api/docx/pdf/convert',
    outExt: '.pdf',
    color: '#FF6B6B',
    bg: 'rgba(255,107,107,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="2.5" y1="5" x2="5.5" y2="5" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>
      <line x1="2.5" y1="7" x2="5.5" y2="7" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M12 2l3 3h-3V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
    </svg>`,
  },
  {
    id: 'docx-html',
    label: 'DOCX to HTML',
    endpoint: '/api/docx/html/convert',
    outExt: '.html',
    color: '#FB923C',
    bg: 'rgba(251,146,60,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="2.5" y1="5" x2="5.5" y2="5" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>
      <line x1="2.5" y1="7" x2="5.5" y2="7" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M10 4l-1.5 2.5L10 9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M13 4l1.5 2.5L13 9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="11" y1="3.5" x2="12" y2="9.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'docx-txt',
    label: 'DOCX to TXT',
    endpoint: '/api/docx/txt/convert',
    outExt: '.txt',
    color: '#A78BFA',
    bg: 'rgba(167,139,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="2.5" y1="5" x2="5.5" y2="5" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>
      <line x1="2.5" y1="7" x2="5.5" y2="7" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="10" y1="5" x2="15" y2="5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
      <line x1="10" y1="7.5" x2="15" y2="7.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
      <line x1="10" y1="10" x2="13" y2="10" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'docx-odt',
    label: 'DOCX to ODT',
    endpoint: '/api/docx/odt/convert',
    outExt: '.odt',
    color: '#38BDF8',
    bg: 'rgba(56,189,248,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="2.5" y1="5" x2="5.5" y2="5" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>
      <line x1="2.5" y1="7" x2="5.5" y2="7" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <circle cx="12" cy="6" r="1.4" stroke="currentColor" stroke-width="1.1"/>
    </svg>`,
  },
  {
    id: 'docx-epub',
    label: 'DOCX to EPUB',
    endpoint: '/api/docx/epub/convert',
    outExt: '.epub',
    color: '#FBBF24',
    bg: 'rgba(251,191,36,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="2.5" y1="5" x2="5.5" y2="5" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>
      <line x1="2.5" y1="7" x2="5.5" y2="7" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M9.5 4.5c1.5 0 2.5.8 2.5.8s1-.8 2.5-.8v5.5c-1.5 0-2.5.8-2.5.8s-1-.8-2.5-.8V4.5Z" stroke="currentColor" stroke-width="1.15" stroke-linejoin="round"/>
    </svg>`,
  },
  {
    id: 'docx-md',
    label: 'DOCX to Markdown',
    endpoint: '/api/docx/md/convert',
    outExt: '.md',
    color: '#34D399',
    bg: 'rgba(52,211,153,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="2.5" y1="5" x2="5.5" y2="5" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>
      <line x1="2.5" y1="7" x2="5.5" y2="7" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>
      <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="9" y="2.5" width="6" height="7" rx="1" stroke="currentColor" stroke-width="1.2"/>
      <path d="M10.4 7.5V4.8l1.6 1.6 1.6-1.6v2.7" stroke="currentColor" stroke-width="1.05" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
];

const IMG_FORMAT_META = {
  png:  { label: 'PNG',  color: '#34D399', bg: 'rgba(52,211,153,0.15)' },
  jpg:  { label: 'JPG',  color: '#FBBF24', bg: 'rgba(251,191,36,0.15)' },
  svg:  { label: 'SVG',  color: '#A78BFA', bg: 'rgba(167,139,250,0.15)' },
  webp: { label: 'WebP', color: '#38BDF8', bg: 'rgba(56,189,248,0.15)' },
};

function buildImageQuickTools(srcFmt) {
  const src = IMG_FORMAT_META[srcFmt] ? srcFmt : 'png';
  const srcLabel = IMG_FORMAT_META[src].label;
  const targets = ['png', 'jpg', 'svg', 'webp'].filter((f) => f !== src);

  const convertTools = targets.map((tgt) => {
    const meta = IMG_FORMAT_META[tgt];
    return {
      id: `${src}-${tgt}`,
      label: `${srcLabel} to ${meta.label}`,
      endpoint: `/api/${src}/to-${tgt}/convert`,
      clientSvgWrap: tgt === 'svg' && src !== 'svg',
      outExt: `_${tgt}.${tgt}`,
      outputStemSuffix: `_${tgt}`,
      fieldName: 'files',
      forceDefaultOutName: true,
      color: meta.color,
      bg: meta.bg,
      icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
        <rect x="1.5" y="3" width="6" height="6" rx="1.1" stroke="currentColor" stroke-width="1.3"/>
        <circle cx="3.5" cy="5.2" r="0.7" stroke="currentColor" stroke-width="0.9"/>
        <path d="M7 9.5l2 1.5L7 12.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
        <rect x="8.5" y="4" width="6" height="6" rx="1.1" stroke="currentColor" stroke-width="1.3"/>
        <path d="M9 8.5l1.5-1.5 1.5 1.5 1-1 1.5 1.5" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`,
    };
  });

  const baseTools = [
    {
      id: 'images-pdf',
      label: 'Image to PDF',
      endpoint: '/api/convert/images-to-pdf',
      outExt: '_pdf.pdf',
      outputStemSuffix: '_pdf',
      fieldName: 'files',
      forceDefaultOutName: true,
      color: '#FF6B6B',
      bg: 'rgba(255,107,107,0.15)',
      icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
        <rect x="1" y="3" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.3"/>
        <circle cx="3" cy="5.2" r="0.7" stroke="currentColor" stroke-width="0.9"/>
        <path d="M7 9l2 1.5L7 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        <rect x="9" y="2" width="6" height="8" rx="1" stroke="currentColor" stroke-width="1.3"/>
        <path d="M12 2l3 3h-3V2Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
      </svg>`,
    },
    {
      id: 'image-compressor',
      label: 'Compress Image',
      endpoint: '/api/images/compress/convert',
      outExt: `_compressed.${src}`,
      outputStemSuffix: '_compressed',
      fieldName: 'files',
      extraFields: { compression_level: 'medium' },
      forceDefaultOutName: true,
      color: '#F472B6',
      bg: 'rgba(244,114,182,0.15)',
      icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
        <rect x="1" y="2" width="14" height="12" rx="2" stroke="currentColor" stroke-width="1.3"/>
        <circle cx="5.5" cy="6" r="1.3" stroke="currentColor" stroke-width="1.1"/>
        <path d="M1 12l4-4 3 3 2-2 5 4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M11 4 v4 M9 6 h4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
      </svg>`,
    },
  ];

  if (src !== 'svg') {
    baseTools.push({
      id: 'slice-cutter',
      label: 'Slice Cutter',
      openMainTool: 'slice-cutter',
      color: '#C49A6C',
      bg: 'rgba(196,154,108,0.16)',
      icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
        <rect x="2" y="2" width="12" height="12" rx="1.4" stroke="currentColor" stroke-width="1.3"/>
        <line x1="6.5" y1="2" x2="6.5" y2="14" stroke="currentColor" stroke-width="1.1" stroke-dasharray="2 1.5"/>
        <line x1="2" y1="8" x2="14" y2="8" stroke="currentColor" stroke-width="1.1" stroke-dasharray="2 1.5"/>
      </svg>`,
    });
  }

  return [...baseTools, ...convertTools];
}

const AUDIO_FORMAT_META = {
  mp3: {
    label: 'MP3',
    color: '#FB923C',
    bg: 'rgba(251,146,60,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="9" r="3" stroke="currentColor" stroke-width="1.3"/>
      <circle cx="8" cy="9" r="1" fill="currentColor"/>
      <path d="M11 9V4l3-1v3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
  wav: {
    label: 'WAV',
    color: '#60A5FA',
    bg: 'rgba(96,165,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <polyline points="1,8 3,8 4,4 5,12 6,6 7,10 8,8 9,5 10,11 11,7 12,9 13,8 15,8"
        stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    </svg>`,
  },
  flac: {
    label: 'FLAC',
    color: '#34D399',
    bg: 'rgba(52,211,153,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <line x1="8" y1="2" x2="8" y2="14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      <line x1="5" y1="4" x2="5" y2="12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      <line x1="11" y1="4" x2="11" y2="12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      <line x1="2" y1="6" x2="2" y2="10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      <line x1="14" y1="6" x2="14" y2="10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
    </svg>`,
  },
  aac: {
    label: 'AAC',
    color: '#A78BFA',
    bg: 'rgba(167,139,250,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <path d="M5 12V6l3-2 3 2v6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="5" y1="9" x2="11" y2="9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
    </svg>`,
  },
  ogg: {
    label: 'OGG',
    color: '#FBBF24',
    bg: 'rgba(251,191,36,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.3"/>
      <path d="M5.5 8a2.5 2.5 0 0 1 5 0" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
      <circle cx="8" cy="8" r="1" fill="currentColor"/>
    </svg>`,
  },
  wma: {
    label: 'WMA',
    color: '#F472B6',
    bg: 'rgba(244,114,182,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="5" width="4" height="6" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path d="M6 7l3-2v6l-3-2V7Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M11 6.5a2.5 2.5 0 0 1 0 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
    </svg>`,
  },
  m4a: {
    label: 'M4A',
    color: '#2DD4BF',
    bg: 'rgba(45,212,191,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="9" r="3" stroke="currentColor" stroke-width="1.3"/>
      <circle cx="8" cy="9" r="1" fill="currentColor"/>
      <line x1="11" y1="9" x2="14" y2="9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
      <line x1="14" y1="9" x2="14" y2="5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
      <line x1="14" y1="5" x2="11" y2="5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
    </svg>`,
  },
  opus: {
    label: 'OPUS',
    color: '#84CC16',
    bg: 'rgba(132,204,22,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
      <path d="M4 10V6l4-2 4 2v4l-4 2-4-2Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
      <line x1="8" y1="4" x2="8" y2="12" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`,
  },
};

const AUDIO_FORMAT_ORDER = ['mp3', 'wav', 'flac', 'aac', 'ogg', 'wma', 'm4a', 'opus'];

function buildAudioQuickTools(srcFmt) {
  const src = AUDIO_FORMAT_META[srcFmt] ? srcFmt : 'mp3';
  const srcLabel = AUDIO_FORMAT_META[src].label;
  const compressorTool = {
    id: 'audio-compressor',
    label: 'Compress Audio',
    endpoint: '/api/audio/compress',
    outExt: '_compressed',
    outputStemSuffix: '_compressed',
    outputExtensionFromInput: true,
    fieldName: 'file',
    extraFields: { compression_level: 50 },
    color: '#FBBF24',
    bg: 'rgba(251,191,36,0.15)',
    icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 5v4M3 7h4M19 5v4M17 7h4M5 19v-4M3 17h4M19 19v-4M17 17h4"/>
      <path d="M7 12h2l1.5-3 3 6 1.5-3H17"/>
    </svg>`,
  };

  const conversionTools = AUDIO_FORMAT_ORDER
    .filter((f) => f !== src)
    .map((tgt) => {
      const meta = AUDIO_FORMAT_META[tgt];
      return {
        id: `audio-${src}-to-${tgt}`,
        label: `${srcLabel} to ${meta.label}`,
        endpoint: '/api/audio/convert',
        outExt: `.${tgt}`,
        fieldName: 'file',
        extraFields: { target_format: tgt },
        color: meta.color,
        bg: meta.bg,
        icon: meta.icon,
      };
    });

  return [compressorTool, ...conversionTools];
}

function buildAudioCenterSvg(srcFmt) {
  const meta = AUDIO_FORMAT_META[srcFmt] || AUDIO_FORMAT_META.mp3;
  return `<svg class="ql-center-pdf-svg" viewBox="0 0 90 116" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="0" y="0" width="90" height="116" fill="#091815"/>
    <circle cx="45" cy="54" r="34" fill="${meta.color}" fill-opacity="0.10"/>
    <circle cx="45" cy="54" r="22" fill="${meta.color}" fill-opacity="0.09"/>
    <rect x="0" y="0" width="90" height="4" fill="${meta.color}"/>
    <rect x="0" y="42" width="90" height="26" fill="${meta.color}"/>
    <text x="45" y="56" font-family="Arial,sans-serif" font-size="14"
          font-weight="bold" fill="#091815"
          text-anchor="middle" dominant-baseline="middle">${meta.label}</text>
  </svg>`;
}

const MERGE_TOOL = {
  id: 'merge',
  label: 'Merge PDF',
  endpoint: '/api/pdf/merger/merge',
  outExt: '_merged.pdf',
  color: '#FF6B6B',
  bg: 'rgba(255,107,107,0.15)',
  icon: `<svg width="26" height="26" viewBox="0 0 16 16" fill="none">
    <rect x="1" y="3" width="6" height="8" rx="1.2" stroke="currentColor" stroke-width="1.3"/>
    <rect x="9" y="3" width="6" height="8" rx="1.2" stroke="currentColor" stroke-width="1.3"/>
    <path d="M7 7h2M10 7l-1.5 2M10 7l-1.5-2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="4" y="11" width="8" height="3" rx="1" stroke="currentColor" stroke-width="1.2"/>
  </svg>`,
};

const DEFAULT_PDF_SVG = `<svg class="ql-center-pdf-svg" viewBox="0 0 90 116" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect x="0" y="0" width="90" height="116" fill="#ffffff"/>
  <polygon points="62,0 90,28 62,28" fill="#e0e0e0"/>
  <polyline points="62,0 62,28 90,28" fill="none" stroke="#cccccc" stroke-width="1"/>
  <rect x="0" y="42" width="90" height="26" fill="#FF6B6B"/>
  <text x="45" y="60" font-family="Arial,sans-serif" font-size="14"
        font-weight="bold" fill="#ffffff"
        text-anchor="middle" dominant-baseline="middle">PDF</text>
  <line x1="12" y1="80" x2="78" y2="80" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
  <line x1="12" y1="89" x2="78" y2="89" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
  <line x1="12" y1="98" x2="55" y2="98" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
</svg>`;

const DEFAULT_PPT_SVG = `<svg class="ql-center-pdf-svg" viewBox="0 0 90 116" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect x="0" y="0" width="90" height="116" fill="#ffffff"/>
  <polygon points="62,0 90,28 62,28" fill="#e0e0e0"/>
  <polyline points="62,0 62,28 90,28" fill="none" stroke="#cccccc" stroke-width="1"/>
  <rect x="0" y="42" width="90" height="26" fill="#FB923C"/>
  <text x="45" y="60" font-family="Arial,sans-serif" font-size="14"
        font-weight="bold" fill="#ffffff"
        text-anchor="middle" dominant-baseline="middle">PPT</text>
  <line x1="12" y1="80" x2="78" y2="80" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
  <line x1="12" y1="89" x2="78" y2="89" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
  <line x1="12" y1="98" x2="55" y2="98" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
</svg>`;

const DEFAULT_DOC_SVG = `<svg class="ql-center-pdf-svg" viewBox="0 0 90 116" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect x="0" y="0" width="90" height="116" fill="#ffffff"/>
  <polygon points="62,0 90,28 62,28" fill="#e0e0e0"/>
  <polyline points="62,0 62,28 90,28" fill="none" stroke="#cccccc" stroke-width="1"/>
  <rect x="0" y="42" width="90" height="26" fill="#60A5FA"/>
  <text x="45" y="60" font-family="Arial,sans-serif" font-size="14"
        font-weight="bold" fill="#ffffff"
        text-anchor="middle" dominant-baseline="middle">DOC</text>
  <line x1="12" y1="80" x2="78" y2="80" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
  <line x1="12" y1="89" x2="78" y2="89" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
  <line x1="12" y1="98" x2="55" y2="98" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
</svg>`;

const DEFAULT_IMG_SVG = `<svg class="ql-center-pdf-svg" viewBox="0 0 90 116" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect x="0" y="0" width="90" height="116" fill="#ffffff"/>
  <polygon points="62,0 90,28 62,28" fill="#e0e0e0"/>
  <polyline points="62,0 62,28 90,28" fill="none" stroke="#cccccc" stroke-width="1"/>
  <rect x="0" y="42" width="90" height="26" fill="#34D399"/>
  <text x="45" y="60" font-family="Arial,sans-serif" font-size="14"
        font-weight="bold" fill="#ffffff"
        text-anchor="middle" dominant-baseline="middle">IMG</text>
  <line x1="12" y1="80" x2="78" y2="80" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
  <line x1="12" y1="89" x2="78" y2="89" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
  <line x1="12" y1="98" x2="55" y2="98" stroke="#dddddd" stroke-width="2" stroke-linecap="round"/>
</svg>`;

const RING_CIRCUMFERENCE = 2 * Math.PI * 24; // 150.796

let backendUrl = 'http://127.0.0.1:8765';
let currentFilePath = null;
let currentFilePaths = [];
let forcedMode = null;
let dragSourceIdx = null;
let activeSse = null;
let isConverting = false;

const shellEl = document.getElementById('ql-shell');
const gridEl = document.getElementById('ql-grid');

let centerTileEl = null;
let centerFileNameEl = null;
let ringFillEl = null;
let ringPctEl = null;

function isPptFile(filePath) {
  return /\.(ppt|pptx)$/i.test(String(filePath || ''));
}

function isDocFile(filePath) {
  return /\.(doc|docx)$/i.test(String(filePath || ''));
}

function getImageFormat(filePath) {
  const lower = String(filePath || '').toLowerCase();
  if (lower.endsWith('.png')) return 'png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'jpg';
  if (lower.endsWith('.svg')) return 'svg';
  if (lower.endsWith('.webp')) return 'webp';
  return null;
}

function getAudioFormat(filePath) {
  const lower = String(filePath || '').toLowerCase();
  if (lower.endsWith('.vwav')) return 'wav';
  for (const fmt of AUDIO_FORMAT_ORDER) {
    if (lower.endsWith(`.${fmt}`)) return fmt;
  }
  return null;
}

function isPptMode() {
  if (forcedMode === 'ppt') return true;
  return Boolean(currentFilePath && isPptFile(currentFilePath));
}

function isDocMode() {
  if (forcedMode === 'doc') return true;
  return Boolean(currentFilePath && isDocFile(currentFilePath));
}

function isImgMode() {
  if (forcedMode === 'img') return true;
  return Boolean(currentFilePath && getImageFormat(currentFilePath));
}

function isAudioMode() {
  if (forcedMode === 'audio') return true;
  return Boolean(currentFilePath && getAudioFormat(currentFilePath));
}

function isMergeMode() {
  if (isPptMode() || isDocMode() || isImgMode() || isAudioMode()) return false;
  return currentFilePaths.length >= 2;
}

function updateCenterFileDisplay() {
  if (!centerTileEl) return;
  if (isMergeMode()) {
    centerTileEl.classList.remove('has-file');
    centerTileEl.classList.add('is-merge-mode');
    centerTileEl.style.setProperty('--ql-color', MERGE_TOOL.color);
    centerTileEl.style.setProperty('--ql-bg', MERGE_TOOL.bg);
    centerTileEl.title = `Merge ${currentFilePaths.length} PDFs into current folder`;
    return;
  }

  centerTileEl.classList.remove('is-merge-mode');
  centerTileEl.classList.toggle('is-ppt-mode', isPptMode());
  centerTileEl.classList.toggle('is-doc-mode', isDocMode());
  centerTileEl.classList.toggle('is-img-mode', isImgMode());
  const audioMode = isAudioMode();
  centerTileEl.classList.toggle('is-audio-mode', audioMode);
  if (audioMode) {
    const audioFmt = getAudioFormat(currentFilePath) || 'mp3';
    centerTileEl.style.setProperty('--ql-audio-color', (AUDIO_FORMAT_META[audioFmt] || AUDIO_FORMAT_META.mp3).color);
  } else {
    centerTileEl.style.removeProperty('--ql-audio-color');
  }
  const hasFile = Boolean(currentFilePath);
  centerTileEl.classList.toggle('has-file', hasFile);
  if (hasFile) {
    const fileName = getBasename(currentFilePath);
    if (centerFileNameEl) centerFileNameEl.textContent = fileName;
    centerTileEl.title = `${fileName} (click to close)`;
  } else {
    if (centerFileNameEl) centerFileNameEl.textContent = '';
    centerTileEl.title = 'ToolCEO Quick Launch (click to close)';
  }
}

function getBasename(p) {
  return p ? p.split(/[\\/]/).pop() : '';
}

function getStem(filename) {
  const dot = filename.lastIndexOf('.');
  return dot > 0 ? filename.slice(0, dot) : filename;
}

function setCurrentFiles(filePaths, singlePath = null, mode = null) {
  const list = Array.isArray(filePaths) ? filePaths.filter(Boolean) : [];
  if (!list.length && singlePath) list.push(singlePath);
  const wasMerge = isMergeMode();
  const wasPpt = isPptMode();
  const wasDoc = isDocMode();
  const wasImg = isImgMode();
  const wasAudio = isAudioMode();
  forcedMode = mode || null;
  currentFilePaths = list;
  currentFilePath = list[0] || null;
  if (wasMerge !== isMergeMode() || wasPpt !== isPptMode() || wasDoc !== isDocMode() || wasImg !== isImgMode() || wasAudio !== isAudioMode() || isMergeMode()) {
    if (centerTileEl) renderGrid();
  } else {
    updateCenterFileDisplay();
  }
}

let isClosing = false;

function closeWindow(animate = false) {
  if (isClosing) return;
  isClosing = true;
  if (activeSse) {
    try { activeSse.close(); } catch (_) {}
    activeSse = null;
  }
  if (animate) {
    shellEl.classList.add('is-closing');
    setTimeout(() => window.toolceo?.closeQuickLaunch?.(), 220);
  } else {
    window.toolceo?.closeQuickLaunch?.();
  }
}

function renderGrid() {
  gridEl.innerHTML = '';
  const mergeMode = isMergeMode();
  const pptMode = isPptMode();
  const docMode = isDocMode();
  const imgMode = isImgMode();
  const audioMode = isAudioMode();
  const imgSrcFmt = imgMode ? (getImageFormat(currentFilePath) || 'png') : null;
  const audioSrcFmt = audioMode ? (getAudioFormat(currentFilePath) || 'mp3') : null;
  const imgTools = imgMode ? buildImageQuickTools(imgSrcFmt) : null;
  const audioTools = audioMode ? buildAudioQuickTools(audioSrcFmt) : null;
  const customTools = pptMode ? PPT_QUICK_TOOLS : (docMode ? DOC_QUICK_TOOLS : (imgTools || audioTools));
  const customGridMap = !customTools
    ? null
    : customTools.length === 5
      ? { 0: 0, 2: 1, 6: 2, 7: 3, 8: 4 }
      : customTools.length === 7
        ? { 0: 0, 1: 1, 2: 2, 3: 3, 5: 4, 6: 5, 8: 6 }
        : customTools.length === 8
          ? { 0: 0, 1: 1, 2: 2, 3: 3, 5: 4, 6: 5, 7: 6, 8: 7 }
        : { 0: 0, 1: 1, 2: 2, 6: 3, 7: 4, 8: 5 };
  const sixToolMode = Boolean(customTools);
  const mergeSlots = currentFilePaths.slice(0, 8);
  const centerDocSvg = pptMode
    ? DEFAULT_PPT_SVG
    : (docMode ? DEFAULT_DOC_SVG : (imgMode ? DEFAULT_IMG_SVG : (audioMode ? buildAudioCenterSvg(audioSrcFmt) : DEFAULT_PDF_SVG)));

  for (let i = 0; i < 9; i++) {
    if (i === 4) {
      const center = document.createElement('div');
      center.setAttribute('role', 'button');
      center.tabIndex = 0;
      center.className = 'ql-center-tile';
      center.title = 'ToolCEO Quick Launch (click to close)';
      center.innerHTML = `
        <button type="button" class="ql-center-close" title="Close Quick Launch" aria-label="Close Quick Launch">
          <svg width="8" height="8" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <line x1="2" y1="2" x2="10" y2="10" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
            <line x1="10" y1="2" x2="2" y2="10" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
          </svg>
        </button>
        <img src="assets/icon.png" alt="ToolCEO" class="ql-center-logo" />
        <div class="ql-center-file">
          <div class="ql-center-pdf-frame">${centerDocSvg}</div>
          <span class="ql-center-filename"></span>
        </div>
        <div class="ql-center-merge">
          <span class="ql-tile-icon">${MERGE_TOOL.icon}</span>
          <span class="ql-tile-label">${MERGE_TOOL.label}</span>
        </div>
        <div class="ql-ring-wrap">
          <svg class="ql-ring-svg" viewBox="0 0 56 56">
            <circle class="ql-ring-track" cx="28" cy="28" r="24" />
            <circle class="ql-ring-fill" cx="28" cy="28" r="24" />
          </svg>
          <span class="ql-ring-pct">0%</span>
          <svg class="ql-tick-svg" viewBox="0 0 24 24" fill="none">
            <path d="M5 12.5L9.5 17L19 7.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
      `;
      const closeBtn = center.querySelector('.ql-center-close');
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!isConverting) closeWindow(true);
      });
      center.addEventListener('click', () => {
        if (isConverting) return;
        if (isMergeMode()) {
          handleMergeClick();
        } else {
          closeWindow(true);
        }
      });
      centerTileEl = center;
      centerFileNameEl = center.querySelector('.ql-center-filename');
      ringFillEl = center.querySelector('.ql-ring-fill');
      ringPctEl = center.querySelector('.ql-ring-pct');
      updateCenterFileDisplay();
      gridEl.appendChild(center);
      continue;
    }

    const clockwiseSlotMap = { 0: 0, 1: 1, 2: 2, 5: 3, 8: 4, 7: 5, 6: 6, 3: 7 };
    const slotIdx = mergeMode ? clockwiseSlotMap[i] : (i < 4 ? i : i - 1);

    if (mergeMode) {
      const pdfPath = mergeSlots[slotIdx];
      const tile = document.createElement('div');
      if (pdfPath) {
        const fileName = getBasename(pdfPath);
        tile.className = 'ql-tile ql-pdf-tile';
        tile.draggable = true;
        tile.dataset.slotIndex = String(slotIdx);
        tile.title = `${fileName} (drag to reorder — #${slotIdx + 1})`;
        tile.innerHTML = `
          <span class="ql-pdf-order-badge">${slotIdx + 1}</span>
          <div class="ql-center-pdf-frame">${DEFAULT_PDF_SVG}</div>
          <span class="ql-pdf-tile-name"></span>
        `;
        tile.querySelector('.ql-pdf-tile-name').textContent = fileName;

        tile.addEventListener('dragstart', (e) => {
          if (isConverting) { e.preventDefault(); return; }
          dragSourceIdx = slotIdx;
          tile.classList.add('is-dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(slotIdx));
          }
        });

        tile.addEventListener('dragover', (e) => {
          if (isConverting || dragSourceIdx === null || dragSourceIdx === slotIdx) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
          tile.classList.add('is-drag-over');
        });

        tile.addEventListener('dragleave', () => {
          tile.classList.remove('is-drag-over');
        });

        tile.addEventListener('drop', (e) => {
          e.preventDefault();
          tile.classList.remove('is-drag-over');
          if (isConverting || dragSourceIdx === null || dragSourceIdx === slotIdx) return;
          const [moved] = currentFilePaths.splice(dragSourceIdx, 1);
          currentFilePaths.splice(slotIdx, 0, moved);
          currentFilePath = currentFilePaths[0] || null;
          dragSourceIdx = null;
          renderGrid();
        });

        tile.addEventListener('dragend', () => {
          dragSourceIdx = null;
          tile.classList.remove('is-dragging');
          gridEl.querySelectorAll('.ql-pdf-tile.is-drag-over').forEach((el) => el.classList.remove('is-drag-over'));
        });
      } else {
        tile.className = 'ql-tile ql-empty-slot';
        tile.setAttribute('aria-hidden', 'true');
      }
      gridEl.appendChild(tile);
      continue;
    }

    if (sixToolMode) {
      const sixIdx = customGridMap[i];
      if (sixIdx === undefined) {
        const emptyTile = document.createElement('div');
        emptyTile.className = 'ql-tile ql-empty-slot';
        emptyTile.setAttribute('aria-hidden', 'true');
        gridEl.appendChild(emptyTile);
        continue;
      }
    }

    const tool = sixToolMode ? customTools[customGridMap[i]] : PDF_QUICK_TOOLS[slotIdx];
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'ql-tile';
    tile.style.setProperty('--ql-color', tool.color);
    tile.style.setProperty('--ql-bg', tool.bg);
    tile.innerHTML = `
      <span class="ql-tile-icon">${tool.icon}</span>
      <span class="ql-tile-label">${tool.label}</span>
    `;
    tile.addEventListener('pointerenter', () => {
      if (isConverting) return;
      clearAllHover(tile);
      tile.classList.add('is-hovered');
    });
    tile.addEventListener('pointerleave', () => {
      tile.classList.remove('is-hovered');
    });
    tile.addEventListener('click', () => handleToolClick(tool));
    gridEl.appendChild(tile);
  }
}

function clearAllHover(exceptTile = null) {
  gridEl.querySelectorAll('.ql-tile.is-hovered').forEach((el) => {
    if (el !== exceptTile) el.classList.remove('is-hovered');
  });
}

function enterCenterProgressMode(tool) {
  isConverting = true;
  clearAllHover();
  gridEl.classList.add('is-converting');
  centerTileEl.style.setProperty('--ql-color', tool.color);
  centerTileEl.classList.remove('is-done');
  centerTileEl.classList.add('is-converting');
  setCenterProgress(5);
}

function setCenterProgress(pct) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const offset = RING_CIRCUMFERENCE * (1 - clamped / 100);
  if (ringFillEl) ringFillEl.style.strokeDashoffset = String(offset);
  if (ringPctEl) ringPctEl.textContent = `${clamped}%`;
}

function exitCenterProgressMode() {
  isConverting = false;
  gridEl.classList.remove('is-converting');
  centerTileEl.classList.remove('is-converting', 'is-done');
}

async function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function waitForBackendReady(maxWaitMs = 30000) {
  try {
    await window.toolceo?.ensureQuickLaunchBackend?.();
  } catch (_) {}
  const started = Date.now();
  while (Date.now() - started < maxWaitMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetch(`${backendUrl}/health`, {
        signal: controller.signal,
        cache: 'no-store',
      });
      if (res.ok) return true;
    } catch (_) {
    } finally {
      clearTimeout(timer);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function trackJobAndSave({ tool, fd, primaryFilePath, defaultOutName }) {
  return (async () => {
    setCenterProgress(12);

    let jobId;
    try {
      const res = await fetch(`${backendUrl}${tool.endpoint}`, { method: 'POST', body: fd });
      const rawText = await res.text();
      let json = {};
      try { json = rawText ? JSON.parse(rawText) : {}; } catch (_) {}
      if (!res.ok) {
        const detail = json.detail;
        const msg = Array.isArray(detail)
          ? detail.map((d) => d.msg || JSON.stringify(d)).join('; ')
          : (typeof detail === 'string' ? detail : (rawText || `Server error ${res.status}`));
        throw new Error(msg);
      }
      if (!json.job_id) {
        throw new Error('Server did not return a job ID.');
      }
      jobId = json.job_id;
    } catch (err) {
      window.toolceo?.showQuickLaunchNotice?.({
        title: `${tool.label} Failed`,
        body: err.message || 'Could not start conversion.',
      });
      exitCenterProgressMode();
      return;
    }

    const sse = new EventSource(`${backendUrl}/api/progress/${jobId}`);
    activeSse = sse;
    let lastPct = 12;
    let sseFinished = false;
    let sseErrors = 0;

    sse.onmessage = async (event) => {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }

      const { state, progress, error } = data;
      const pct = typeof progress === 'number' ? Math.max(lastPct, progress) : lastPct;
      lastPct = pct;

      if (state === 'running' || state === 'pending') {
        sseErrors = 0;
        setCenterProgress(Math.max(12, Math.min(92, pct)));
        return;
      }

      sseFinished = true;
      sse.close();
      activeSse = null;

      if (state === 'done') {
        setCenterProgress(96);
        try {
          const dlRes = await fetch(`${backendUrl}/api/download/${jobId}`);
          if (!dlRes.ok) throw new Error(`Download failed (${dlRes.status})`);
          const buf = await dlRes.arrayBuffer();
          const base64 = await arrayBufferToBase64(buf);
          const outName = tool.forceDefaultOutName
            ? defaultOutName
            : (data.filename || defaultOutName);

          const saveRes = await window.toolceo.saveQuickLaunchOutput({
            inputFilePath: primaryFilePath,
            outputFilename: outName,
            base64Data: base64,
          });

          if (!saveRes?.ok) throw new Error(saveRes?.error || 'Could not save output file');

          setCenterProgress(100);
          centerTileEl.classList.add('is-done');
          setTimeout(() => closeWindow(true), 1100);
        } catch (err) {
          window.toolceo?.showQuickLaunchNotice?.({
            title: `${tool.label} Failed`,
            body: err.message || 'Failed to save output file.',
          });
          exitCenterProgressMode();
        }
        return;
      }

      if (state === 'error') {
        window.toolceo?.showQuickLaunchNotice?.({
          title: `${tool.label} Failed`,
          body: error || 'Operation failed.',
        });
        exitCenterProgressMode();
      }
    };

    sse.onerror = () => {
      if (sseFinished) return;
      sseErrors += 1;
      if (sseErrors <= 2 && sse.readyState !== EventSource.CLOSED) {
        return;
      }
      sseFinished = true;
      sse.close();
      activeSse = null;
      window.toolceo?.showQuickLaunchNotice?.({
        title: 'ToolCEO Engine',
        body: 'Lost connection to the conversion engine.',
      });
      exitCenterProgressMode();
    };
  })();
}

async function handleMergeClick() {
  if (isConverting || !isMergeMode()) return;

  await loadModuleStatuses();
  const lockedModuleId = getLockedModuleId(MERGE_TOOL.id);
  if (lockedModuleId) {
    await window.toolceo?.openModuleInMain?.({
      moduleId: lockedModuleId,
      toolLabel: MERGE_TOOL.label,
    });
    return;
  }

  const primaryPath = currentFilePaths[0];
  const stem = getStem(getBasename(primaryPath));
  const outStem = `${stem}_merged`;
  const defaultOutName = `${outStem}.pdf`;

  enterCenterProgressMode(MERGE_TOOL);

  const backendOk = await waitForBackendReady();
  if (!backendOk) {
    window.toolceo?.showQuickLaunchNotice?.({
      title: 'ToolCEO Engine',
      body: 'Conversion engine is not ready. Please try again.',
    });
    exitCenterProgressMode();
    return;
  }

  const fd = new FormData();
  for (const filePath of currentFilePaths) {
    const readRes = await window.toolceo.readLocalFile(filePath);
    if (!readRes?.ok) {
      window.toolceo?.showQuickLaunchNotice?.({
        title: 'Merge PDF Failed',
        body: readRes?.error || `Could not read ${getBasename(filePath)}.`,
      });
      exitCenterProgressMode();
      return;
    }
    const blob = new Blob([readRes.buffer], { type: 'application/pdf' });
    fd.append('files', blob, getBasename(filePath));
  }
  fd.append('output_filename', outStem);
  fd.append('passwords', JSON.stringify(currentFilePaths.map(() => '')));

  await trackJobAndSave({
    tool: MERGE_TOOL,
    fd,
    primaryFilePath: primaryPath,
    defaultOutName,
  });
}

async function handleToolClick(tool) {
  if (isConverting) return;

  if (tool.openMainTool) {
    await window.toolceo?.openToolInMain?.({
      toolId: tool.openMainTool,
      filePath: currentFilePath || null,
    });
    return;
  }

  // 1. Check module lock status first
  await loadModuleStatuses();
  const lockedModuleId = getLockedModuleId(tool.id);
  if (lockedModuleId) {
    await window.toolceo?.openModuleInMain?.({
      moduleId: lockedModuleId,
      toolLabel: tool.label,
    });
    return;
  }

  // 2. Preview/test mode without an attached file: do not open a file picker
  if (!currentFilePath) {
    return;
  }

  const inputName = getBasename(currentFilePath);
  const stem = getStem(inputName);
  const sourceAudioFormat = getAudioFormat(currentFilePath);
  const defaultOutName = tool.outputExtensionFromInput && sourceAudioFormat
    ? `${stem}${tool.outExt}.${sourceAudioFormat}`
    : `${stem}${tool.outExt}`;

  enterCenterProgressMode(tool);

  const backendOk = await waitForBackendReady();
  if (!backendOk) {
    window.toolceo?.showQuickLaunchNotice?.({
      title: 'ToolCEO Engine',
      body: 'Conversion engine is not ready. Please try again.',
    });
    exitCenterProgressMode();
    return;
  }

  const readRes = await window.toolceo.readLocalFile(currentFilePath);
  if (!readRes?.ok) {
    window.toolceo?.showQuickLaunchNotice?.({
      title: 'Conversion Failed',
      body: readRes?.error || 'Could not read the selected PDF file.',
    });
    exitCenterProgressMode();
    return;
  }

  const lowerName = inputName.toLowerCase();
  const mimeType = lowerName.endsWith('.pptx')
    ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    : lowerName.endsWith('.ppt')
      ? 'application/vnd.ms-powerpoint'
      : lowerName.endsWith('.docx')
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : lowerName.endsWith('.doc')
          ? 'application/msword'
          : lowerName.endsWith('.png')
            ? 'image/png'
            : (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg'))
              ? 'image/jpeg'
              : lowerName.endsWith('.svg')
                ? 'image/svg+xml'
                : lowerName.endsWith('.webp')
                  ? 'image/webp'
                  : lowerName.endsWith('.mp3')
                    ? 'audio/mpeg'
                    : lowerName.endsWith('.wav')
                      ? 'audio/wav'
                      : lowerName.endsWith('.vwav')
                        ? 'audio/wav'
                        : lowerName.endsWith('.flac')
                          ? 'audio/flac'
                          : lowerName.endsWith('.aac')
                            ? 'audio/aac'
                            : lowerName.endsWith('.ogg')
                              ? 'audio/ogg'
                              : lowerName.endsWith('.wma')
                                ? 'audio/x-ms-wma'
                                : lowerName.endsWith('.m4a')
                                  ? 'audio/mp4'
                                  : lowerName.endsWith('.opus')
                                    ? 'audio/opus'
                                    : 'application/pdf';
  const fileBlob = new Blob([readRes.buffer], { type: mimeType });

  if (tool.clientSvgWrap) {
    try {
      setCenterProgress(45);
      const bmp = await createImageBitmap(fileBlob);
      const w = bmp.width || 512;
      const h = bmp.height || 512;
      let dataUri;
      if (mimeType === 'image/png' || mimeType === 'image/jpeg') {
        const b64 = await arrayBufferToBase64(readRes.buffer);
        dataUri = `data:${mimeType};base64,${b64}`;
      } else {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bmp, 0, 0, w, h);
        dataUri = canvas.toDataURL('image/png');
      }
      bmp.close();
      const svgText = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n  <image href="${dataUri}" width="${w}" height="${h}"/>\n</svg>\n`;
      const svgBase64 = btoa(unescape(encodeURIComponent(svgText)));
      setCenterProgress(90);
      const saveRes = await window.toolceo.saveQuickLaunchOutput({
        inputFilePath: currentFilePath,
        outputFilename: defaultOutName,
        base64Data: svgBase64,
      });
      if (!saveRes?.ok) throw new Error(saveRes?.error || 'Could not save output file');
      setCenterProgress(100);
      centerTileEl.classList.add('is-done');
      setTimeout(() => closeWindow(true), 1100);
    } catch (err) {
      window.toolceo?.showQuickLaunchNotice?.({
        title: `${tool.label} Failed`,
        body: err.message || 'Could not convert image to SVG.',
      });
      exitCenterProgressMode();
    }
    return;
  }

  const fd = new FormData();
  fd.append(tool.fieldName || 'file', fileBlob, inputName);
  fd.append('output_filename', tool.outputStemSuffix ? `${stem}${tool.outputStemSuffix}` : stem);
  if (tool.extraFields) {
    for (const [k, v] of Object.entries(tool.extraFields)) {
      fd.append(k, String(v));
    }
  }

  await trackJobAndSave({
    tool,
    fd,
    primaryFilePath: currentFilePath,
    defaultOutName,
  });
}

// Event wiring
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !isConverting) closeWindow(true);
});
window.addEventListener('dblclick', () => {
  if (!isConverting) closeWindow(true);
});
document.addEventListener('pointerleave', () => clearAllHover());
window.addEventListener('blur', () => clearAllHover());

window.toolceo?.onQuickLaunchInit?.(({ filePath, filePaths, mode, port }) => {
  if (port) backendUrl = `http://127.0.0.1:${port}`;
  setCurrentFiles(filePaths, filePath, mode);
});

window.toolceo?.onQuickLaunchSmoothClose?.(() => {
  closeWindow(true);
});

const params = new URLSearchParams(window.location.search);
if (params.get('port')) backendUrl = `http://127.0.0.1:${params.get('port')}`;
let initFiles = [];
if (params.get('files')) {
  try {
    const parsed = JSON.parse(params.get('files'));
    if (Array.isArray(parsed)) initFiles = parsed;
  } catch (_) {}
}
setCurrentFiles(initFiles, params.get('file'), params.get('mode'));

renderGrid();

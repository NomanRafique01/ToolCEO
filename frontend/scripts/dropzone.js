import { handleArchiveFilesPicked, removeArchiveCreatePanel, isArchiveCreateTool } from '../tools/archives/archive_create.js';
import { handleArchiveFilesPicked as handleArchiveExtractFilePicked, removeArchiveExtractPanel, isArchiveExtractTool, restoreArchiveExtractDone } from '../tools/archives/archive_extract.js';
import { handleArchiveConvertFilePicked, removeArchiveConvertPanel, ARCHIVE_CONVERT_IDS } from '../tools/archives/archive_convert.js';
import { handleArchiveInspectorFilePicked, removeArchiveInspectorPanel } from '../tools/archives/archive_inspector.js';
import { handleArchiveSplitterFilePicked, removeArchiveSplitterPanel } from '../tools/archives/archive_splitter.js';
import { handleArchiveMergerFilesPicked, removeArchiveMergerPanel } from '../tools/archives/archive_merger.js';
import { handleArchiveProtectFilePicked, removeArchiveProtectPanel } from '../tools/archives/archive_protect.js';
import { handleArchiveDuplicateFilePicked, removeArchiveDuplicatePanel } from '../tools/archives/archive_duplicate.js';
import { handleAudioFilePicked, removeAudioPanel, AUDIO_TOOL_IDS } from '../tools/audio/audio_convert.js';
import { handleAudioTrimmerFilePicked, removeAudioTrimmerPanel } from '../tools/audio/audio_trimmer.js';
import { handleBeatLabFilePicked, removeBeatLabPanel } from '../tools/audio/beat_lab.js';
import { handleAudioCompressorFilePicked, removeAudioCompressorPanel } from '../tools/audio/audio_compressor.js';
import { isAudioRecordingActive, detachAudioRecorderPanel, removeAudioRecorderPanel, openAudioRecorderStudio } from '../tools/audio/audio_recorder.js';
/**
 * dropzone.js
 * Wires up the file drop zone: click-to-browse, drag-over highlight,
 * drag-leave reset, drop handling with tool-selection guard,
 * full hero-card + drop-zone morphing when a tool is selected,
 * the "no tool" warning banner, SSE progress tracking, and
 * download-on-complete / error display — all inside the existing zone.
 *
 * Split PDF special flow is now delegated to the dedicated splitter module:
 *   electron/ui/tools/documents/pdf_tools/splitter/splitter.js
 */

import { getActiveTool, setActiveTool, onToolChange, setBgJob, getBgJob, getBgJobForTool, syncBgJobBar, clearBgJob } from './toolstate.js';
import { unlinkMirrorJob, notifyDesktopClear, notifyDesktopFileRemove } from './mobileJobMirror.js';
import { applyToolDropZoneSnapshot, captureToolDropZoneSnapshot, clearToolFileState, getToolFileState, isRestoringToolFiles, saveToolFiles, setRestoringToolFiles, shouldSuppressRestoreScan } from './fileState.js';
import { pushNotification } from './notificationStore.js';
import { getToolFamily } from './toolFamily.js';
import { smoothScrollTo } from './smoothScroll.js';
import { showDownload, showDownloadBlobCard } from '../tools/shared/progress.js';
import { buildConversionMeta } from './historyTracker.js';
import {
  handleSplitFilePicked,
  removeSplitPanel,
} from '../tools/documents/pdf_tools/splitter/splitter.js';
import {
  handleMergeFilesPicked,
  removeMergePanel,
} from '../tools/documents/pdf_tools/merger/merger.js';
import {
  handleAddPagesFilesPicked,
  removeAddPagesPanel,
} from '../tools/documents/pdf_tools/add_pages/add_pages.js';
import {
  handleCompressFilePicked,
  removeCompressPanel,
} from '../tools/documents/pdf_tools/compressor/compressor.js';
import {
  handleEncryptFilePicked,
  removeEncryptPanel,
} from '../tools/documents/pdf_tools/encrypt/encrypt.js';
import {
  handleRotateFilePicked,
  removeRotatePanel,
} from '../tools/documents/pdf_tools/rotate/rotate.js';
import {
  handleEditorFilePicked,
  insertImageIntoActiveEditor,
  removeEditorPanel,
} from '../tools/documents/pdf_tools/editor/editor.js';
import {
  handleWatermarkFilePicked,
  removeWatermarkPanel,
} from '../tools/documents/pdf_tools/water_mark/water_mark.js';
import {
  handleExtractorFilePicked,
  removeExtractorPanel,
} from '../tools/documents/pdf_tools/extractor/extractor.js';
import {
  handlePdfWordFilePicked,
  removePdfWordPanel,
} from '../tools/documents/pdf_convertor/pdf_word/pdf_word.js';
import {
  handlePdfExcelFilePicked,
  removePdfExcelPanel,
} from '../tools/documents/pdf_convertor/pdf_excel/pdf_excel.js';
import {
  handlePdfHtmlFilePicked,
  removePdfHtmlPanel,
} from '../tools/documents/pdf_convertor/pdf_html/pdf_html.js';
import {
  handlePdfTxtFilePicked,
  removePdfTxtPanel,
} from '../tools/documents/pdf_convertor/pdf_txt/pdf_txt.js';
import {
  handlePdfPptFilePicked,
  removePdfPptPanel,
} from '../tools/documents/pdf_convertor/pdf_ppt/pdf_ppt.js';
import {
  handlePdfImagesFilePicked,
  removePdfImagesPanel,
} from '../tools/documents/pdf_convertor/pdf_images/pdf_images.js';
import {
  handleImagesPdfFilesPicked,
  removeImagesPdfPanel,
} from '../tools/documents/pdf_convertor/images_pdf/images_pdf.js';

// ── DOCX conversion tools — all share one base, each file is a thin wrapper ──
import { handleDocxPdfFilePicked, removeDocxPdfPanel } from '../tools/documents/docx_convertor/docx_pdf.js';
import { handleDocxHtmlFilePicked, removeDocxHtmlPanel } from '../tools/documents/docx_convertor/docx_html.js';
import { handleDocxTxtFilePicked, removeDocxTxtPanel } from '../tools/documents/docx_convertor/docx_txt.js';
import { handleDocxOdtFilePicked, removeDocxOdtPanel } from '../tools/documents/docx_convertor/docx_odt.js';
import { handleDocxEpubFilePicked, removeDocxEpubPanel } from '../tools/documents/docx_convertor/docx_epub.js';
import { handleDocxMdFilePicked, removeDocxMdPanel } from '../tools/documents/docx_convertor/docx_md.js';

// ── XLSX conversion tools — all share one base, each file is a thin wrapper ──
import { handleXlsxPdfFilePicked, removeXlsxPdfPanel } from '../tools/documents/xlsx_convertor/xlsx_pdf.js';
import { handleXlsxCsvFilePicked, removeXlsxCsvPanel } from '../tools/documents/xlsx_convertor/xlsx_csv.js';
import { handleXlsxJsonFilePicked, removeXlsxJsonPanel } from '../tools/documents/xlsx_convertor/xlsx_json.js';
import { handleXlsxHtmlFilePicked, removeXlsxHtmlPanel } from '../tools/documents/xlsx_convertor/xlsx_html.js';
import { handleXlsxOdsFilePicked, removeXlsxOdsPanel } from '../tools/documents/xlsx_convertor/xlsx_ods.js';
// ── TXT conversion tools — all share one base, each file is a thin wrapper ──
import { handleTxtPdfFilePicked, removeTxtPdfPanel } from '../tools/documents/txt_convertor/txt_pdf.js';
import { handleTxtDocxFilePicked, removeTxtDocxPanel } from '../tools/documents/txt_convertor/txt_docx.js';
import { handleTxtHtmlFilePicked, removeTxtHtmlPanel } from '../tools/documents/txt_convertor/txt_html.js';
import { handleTxtMdFilePicked, removeTxtMdPanel } from '../tools/documents/txt_convertor/txt_md.js';
import { handleTxtEpubFilePicked, removeTxtEpubPanel } from '../tools/documents/txt_convertor/txt_epub.js';
import { handleTxtOdtFilePicked, removeTxtOdtPanel } from '../tools/documents/txt_convertor/txt_odt.js';
import { handleTxtRtfFilePicked, removeTxtRtfPanel } from '../tools/documents/txt_convertor/txt_rtf.js';

// ── ODT conversion tools — all share one base, each file is a thin wrapper ──
import { handleOdtPdfFilePicked, removeOdtPdfPanel } from '../tools/documents/odt_convertor/odt_pdf.js';
import { handleOdtDocxFilePicked, removeOdtDocxPanel } from '../tools/documents/odt_convertor/odt_docx.js';
import { handleOdtHtmlFilePicked, removeOdtHtmlPanel } from '../tools/documents/odt_convertor/odt_html.js';
import { handleOdtTxtFilePicked, removeOdtTxtPanel } from '../tools/documents/odt_convertor/odt_txt.js';
import { handleOdtEpubFilePicked, removeOdtEpubPanel } from '../tools/documents/odt_convertor/odt_epub.js';
import { handleOdtMdFilePicked, removeOdtMdPanel } from '../tools/documents/odt_convertor/odt_md.js';
import { handleOdtRtfFilePicked, removeOdtRtfPanel } from '../tools/documents/odt_convertor/odt_rtf.js';

// ── CSV conversion tools — all share one base, each file is a thin wrapper ──
import { handleCsvJsonFilePicked, removeCsvJsonPanel } from '../tools/documents/csv_convertor/csv_json.js';
import { handleCsvXlsxFilePicked, removeCsvXlsxPanel } from '../tools/documents/csv_convertor/csv_xlsx.js';
import { handleCsvHtmlFilePicked, removeCsvHtmlPanel } from '../tools/documents/csv_convertor/csv_html.js';
import { handleCsvMdFilePicked, removeCsvMdPanel } from '../tools/documents/csv_convertor/csv_md.js';
import { handleCsvPdfFilePicked, removeCsvPdfPanel } from '../tools/documents/csv_convertor/csv_pdf.js';
import { handleCsvTxtFilePicked, removeCsvTxtPanel } from '../tools/documents/csv_convertor/csv_txt.js';
import { handleCsvXmlFilePicked, removeCsvXmlPanel } from '../tools/documents/csv_convertor/csv_xml.js';
import { handleCsvSqlFilePicked, removeCsvSqlPanel } from '../tools/documents/csv_convertor/csv_sql.js';

// ── PPTX conversion tools — all share one base, each file is a thin wrapper ──
import { handlePptxPdfFilePicked, removePptxPdfPanel } from '../tools/documents/pptx_convertor/pptx_pdf.js';
import { handlePptxHtmlFilePicked, removePptxHtmlPanel } from '../tools/documents/pptx_convertor/pptx_html.js';
import { handlePptxImagesFilePicked, removePptxImagesPanel } from '../tools/documents/pptx_convertor/pptx_images.js';
import { handlePptxOdpFilePicked, removePptxOdpPanel } from '../tools/documents/pptx_convertor/pptx_odp.js';
import { handlePptxTxtFilePicked, removePptxTxtPanel } from '../tools/documents/pptx_convertor/pptx_txt.js';
import { handlePptxRepairFilePicked, removePptxRepairPanel } from '../tools/documents/pptx_convertor/pptx_repair.js';

// ── Images category — shared HD preview handler ──────────────────────────────
import { isImageTool, handleImageFilePicked, removeImagePreview } from '../tools/images/image_preview.js';
// ── Image Compressor — intercepts image_compressor before isImageTool fallback
import { handleImageCompressorFilesPicked, removeImageCompressorPanel, initImageCompressorUI } from '../tools/images/image_compressor/image_compressor.js';

// ── JPG conversion tools ──
import { handleJpgPngFilePicked, removeJpgPngPanel } from '../tools/images/jpg_convertor/jpg_png.js';
import { handleJpgWebpFilePicked, removeJpgWebpPanel } from '../tools/images/jpg_convertor/jpg_webp.js';
import { handleJpgPdfFilePicked, removeJpgPdfPanel } from '../tools/images/jpg_convertor/jpg_pdf.js';
import { handleJpgBmpFilePicked, removeJpgBmpPanel } from '../tools/images/jpg_convertor/jpg_bmp.js';
import { handleJpgTiffFilePicked, removeJpgTiffPanel } from '../tools/images/jpg_convertor/jpg_tiff.js';
import { handleJpgIcoFilePicked, removeJpgIcoPanel } from '../tools/images/jpg_convertor/jpg_ico.js';
import { handleJpgTxtFilePicked, removeJpgTxtPanel } from '../tools/images/jpg_convertor/jpg_txt.js';

// ── PNG conversion tools ──
import { handlePngJpgFilePicked, removePngJpgPanel } from '../tools/images/png_convertor/png_jpg.js';
import { handlePngWebpFilePicked, removePngWebpPanel } from '../tools/images/png_convertor/png_webp.js';
import { handlePngPdfFilePicked, removePngPdfPanel } from '../tools/images/png_convertor/png_pdf.js';
import { handlePngBmpFilePicked, removePngBmpPanel } from '../tools/images/png_convertor/png_bmp.js';
import { handlePngTiffFilePicked, removePngTiffPanel } from '../tools/images/png_convertor/png_tiff.js';
import { handlePngIcoFilePicked, removePngIcoPanel } from '../tools/images/png_convertor/png_ico.js';
import { handlePngTxtFilePicked, removePngTxtPanel } from '../tools/images/png_convertor/png_txt.js';

// ── WEBP conversion tools ──
import { handleWebpJpgFilePicked, removeWebpJpgPanel } from '../tools/images/webp_convertor/webp_jpg.js';
import { handleWebpPngFilePicked, removeWebpPngPanel } from '../tools/images/webp_convertor/webp_png.js';
import { handleWebpPdfFilePicked, removeWebpPdfPanel } from '../tools/images/webp_convertor/webp_pdf.js';
import { handleWebpBmpFilePicked, removeWebpBmpPanel } from '../tools/images/webp_convertor/webp_bmp.js';
import { handleWebpTiffFilePicked, removeWebpTiffPanel } from '../tools/images/webp_convertor/webp_tiff.js';
import { handleWebpIcoFilePicked, removeWebpIcoPanel } from '../tools/images/webp_convertor/webp_ico.js';
import { handleWebpTxtFilePicked, removeWebpTxtPanel } from '../tools/images/webp_convertor/webp_txt.js';

// ── SVG conversion tools ──
import { handleSvgPngFilePicked, removeSvgPngPanel } from '../tools/images/svg_convertor/svg_png.js';
import { handleSvgJpgFilePicked, removeSvgJpgPanel } from '../tools/images/svg_convertor/svg_jpg.js';
import { handleSvgWebpFilePicked, removeSvgWebpPanel } from '../tools/images/svg_convertor/svg_webp.js';
import { handleSvgPdfFilePicked, removeSvgPdfPanel } from '../tools/images/svg_convertor/svg_pdf.js';

// ── Custom Tools ──
import { handleSliceCutterFilePicked, removeSliceCutterPanel } from '../tools/custom/slice_cutter/slice_cutter.js';
import { openDownloaderUI, removeDownloaderPanel, showDownloaderDoneCard } from '../tools/custom/downloader/downloader.js';

// ── eBook conversion tools — all share one base, each file is a thin wrapper ──
import { handleEbook_pdf_epub_FilePicked, removeEbook_pdf_epub_Panel } from '../tools/ebooks/pdf/pdf_epub.js';
import { handleEbook_pdf_mobi_FilePicked, removeEbook_pdf_mobi_Panel } from '../tools/ebooks/pdf/pdf_mobi.js';
import { handleEbook_pdf_azw3_FilePicked, removeEbook_pdf_azw3_Panel } from '../tools/ebooks/pdf/pdf_azw3.js';
import { handleEbook_pdf_fb2_FilePicked, removeEbook_pdf_fb2_Panel } from '../tools/ebooks/pdf/pdf_fb2.js';
import { handleEbook_pdf_txt_FilePicked, removeEbook_pdf_txt_Panel } from '../tools/ebooks/pdf/pdf_txt.js';
import { handleEbook_pdf_rtf_FilePicked, removeEbook_pdf_rtf_Panel } from '../tools/ebooks/pdf/pdf_rtf.js';
import { handleEbook_epub_pdf_FilePicked, removeEbook_epub_pdf_Panel } from '../tools/ebooks/epub/epub_pdf.js';
import { handleEbook_epub_mobi_FilePicked, removeEbook_epub_mobi_Panel } from '../tools/ebooks/epub/epub_mobi.js';
import { handleEbook_epub_azw3_FilePicked, removeEbook_epub_azw3_Panel } from '../tools/ebooks/epub/epub_azw3.js';
import { handleEbook_epub_fb2_FilePicked, removeEbook_epub_fb2_Panel } from '../tools/ebooks/epub/epub_fb2.js';
import { handleEbook_epub_txt_FilePicked, removeEbook_epub_txt_Panel } from '../tools/ebooks/epub/epub_txt.js';
import { handleEbook_epub_rtf_FilePicked, removeEbook_epub_rtf_Panel } from '../tools/ebooks/epub/epub_rtf.js';
import { handleEbook_mobi_pdf_FilePicked, removeEbook_mobi_pdf_Panel } from '../tools/ebooks/mobi/mobi_pdf.js';
import { handleEbook_mobi_epub_FilePicked, removeEbook_mobi_epub_Panel } from '../tools/ebooks/mobi/mobi_epub.js';
import { handleEbook_mobi_azw3_FilePicked, removeEbook_mobi_azw3_Panel } from '../tools/ebooks/mobi/mobi_azw3.js';
import { handleEbook_mobi_fb2_FilePicked, removeEbook_mobi_fb2_Panel } from '../tools/ebooks/mobi/mobi_fb2.js';
import { handleEbook_mobi_txt_FilePicked, removeEbook_mobi_txt_Panel } from '../tools/ebooks/mobi/mobi_txt.js';
import { handleEbook_mobi_rtf_FilePicked, removeEbook_mobi_rtf_Panel } from '../tools/ebooks/mobi/mobi_rtf.js';
import { handleEbook_azw3_pdf_FilePicked, removeEbook_azw3_pdf_Panel } from '../tools/ebooks/azw3/azw3_pdf.js';
import { handleEbook_azw3_epub_FilePicked, removeEbook_azw3_epub_Panel } from '../tools/ebooks/azw3/azw3_epub.js';
import { handleEbook_azw3_mobi_FilePicked, removeEbook_azw3_mobi_Panel } from '../tools/ebooks/azw3/azw3_mobi.js';
import { handleEbook_azw3_fb2_FilePicked, removeEbook_azw3_fb2_Panel } from '../tools/ebooks/azw3/azw3_fb2.js';
import { handleEbook_azw3_txt_FilePicked, removeEbook_azw3_txt_Panel } from '../tools/ebooks/azw3/azw3_txt.js';
import { handleEbook_azw3_rtf_FilePicked, removeEbook_azw3_rtf_Panel } from '../tools/ebooks/azw3/azw3_rtf.js';
import { handleEbook_fb2_pdf_FilePicked, removeEbook_fb2_pdf_Panel } from '../tools/ebooks/fb2/fb2_pdf.js';
import { handleEbook_fb2_epub_FilePicked, removeEbook_fb2_epub_Panel } from '../tools/ebooks/fb2/fb2_epub.js';
import { handleEbook_fb2_mobi_FilePicked, removeEbook_fb2_mobi_Panel } from '../tools/ebooks/fb2/fb2_mobi.js';
import { handleEbook_fb2_txt_FilePicked, removeEbook_fb2_txt_Panel } from '../tools/ebooks/fb2/fb2_txt.js';
import { handleEbook_fb2_rtf_FilePicked, removeEbook_fb2_rtf_Panel } from '../tools/ebooks/fb2/fb2_rtf.js';
import { handleEbook_txt_pdf_FilePicked, removeEbook_txt_pdf_Panel } from '../tools/ebooks/txt/txt_pdf.js';
import { handleEbook_txt_epub_FilePicked, removeEbook_txt_epub_Panel } from '../tools/ebooks/txt/txt_epub.js';
import { handleEbook_txt_mobi_FilePicked, removeEbook_txt_mobi_Panel } from '../tools/ebooks/txt/txt_mobi.js';
import { handleEbook_txt_rtf_FilePicked, removeEbook_txt_rtf_Panel } from '../tools/ebooks/txt/txt_rtf.js';
import { handleEbook_rtf_pdf_FilePicked, removeEbook_rtf_pdf_Panel } from '../tools/ebooks/rtf/rtf_pdf.js';
import { handleEbook_rtf_epub_FilePicked, removeEbook_rtf_epub_Panel } from '../tools/ebooks/rtf/rtf_epub.js';
import { handleEbook_rtf_mobi_FilePicked, removeEbook_rtf_mobi_Panel } from '../tools/ebooks/rtf/rtf_mobi.js';
import { handleEbook_rtf_txt_FilePicked, removeEbook_rtf_txt_Panel } from '../tools/ebooks/rtf/rtf_txt.js';

// Lookup table: tool id → { handler, remover }
const _EBOOK_TOOLS = {
  'pdf-epub': { h: handleEbook_pdf_epub_FilePicked, r: removeEbook_pdf_epub_Panel },
  'pdf-mobi': { h: handleEbook_pdf_mobi_FilePicked, r: removeEbook_pdf_mobi_Panel },
  'pdf-azw3': { h: handleEbook_pdf_azw3_FilePicked, r: removeEbook_pdf_azw3_Panel },
  'pdf-fb2': { h: handleEbook_pdf_fb2_FilePicked, r: removeEbook_pdf_fb2_Panel },
  'pdf-txt': { h: handleEbook_pdf_txt_FilePicked, r: removeEbook_pdf_txt_Panel },
  'pdf-rtf': { h: handleEbook_pdf_rtf_FilePicked, r: removeEbook_pdf_rtf_Panel },
  'epub-pdf': { h: handleEbook_epub_pdf_FilePicked, r: removeEbook_epub_pdf_Panel },
  'epub-mobi': { h: handleEbook_epub_mobi_FilePicked, r: removeEbook_epub_mobi_Panel },
  'epub-azw3': { h: handleEbook_epub_azw3_FilePicked, r: removeEbook_epub_azw3_Panel },
  'epub-fb2': { h: handleEbook_epub_fb2_FilePicked, r: removeEbook_epub_fb2_Panel },
  'epub-txt': { h: handleEbook_epub_txt_FilePicked, r: removeEbook_epub_txt_Panel },
  'epub-rtf': { h: handleEbook_epub_rtf_FilePicked, r: removeEbook_epub_rtf_Panel },
  'mobi-pdf': { h: handleEbook_mobi_pdf_FilePicked, r: removeEbook_mobi_pdf_Panel },
  'mobi-epub': { h: handleEbook_mobi_epub_FilePicked, r: removeEbook_mobi_epub_Panel },
  'mobi-azw3': { h: handleEbook_mobi_azw3_FilePicked, r: removeEbook_mobi_azw3_Panel },
  'mobi-fb2': { h: handleEbook_mobi_fb2_FilePicked, r: removeEbook_mobi_fb2_Panel },
  'mobi-txt': { h: handleEbook_mobi_txt_FilePicked, r: removeEbook_mobi_txt_Panel },
  'mobi-rtf': { h: handleEbook_mobi_rtf_FilePicked, r: removeEbook_mobi_rtf_Panel },
  'azw3-pdf': { h: handleEbook_azw3_pdf_FilePicked, r: removeEbook_azw3_pdf_Panel },
  'azw3-epub': { h: handleEbook_azw3_epub_FilePicked, r: removeEbook_azw3_epub_Panel },
  'azw3-mobi': { h: handleEbook_azw3_mobi_FilePicked, r: removeEbook_azw3_mobi_Panel },
  'azw3-fb2': { h: handleEbook_azw3_fb2_FilePicked, r: removeEbook_azw3_fb2_Panel },
  'azw3-txt': { h: handleEbook_azw3_txt_FilePicked, r: removeEbook_azw3_txt_Panel },
  'azw3-rtf': { h: handleEbook_azw3_rtf_FilePicked, r: removeEbook_azw3_rtf_Panel },
  'fb2-pdf': { h: handleEbook_fb2_pdf_FilePicked, r: removeEbook_fb2_pdf_Panel },
  'fb2-epub': { h: handleEbook_fb2_epub_FilePicked, r: removeEbook_fb2_epub_Panel },
  'fb2-mobi': { h: handleEbook_fb2_mobi_FilePicked, r: removeEbook_fb2_mobi_Panel },
  'fb2-txt': { h: handleEbook_fb2_txt_FilePicked, r: removeEbook_fb2_txt_Panel },
  'fb2-rtf': { h: handleEbook_fb2_rtf_FilePicked, r: removeEbook_fb2_rtf_Panel },
  'txt-pdf': { h: handleEbook_txt_pdf_FilePicked, r: removeEbook_txt_pdf_Panel },
  'txt-epub': { h: handleEbook_txt_epub_FilePicked, r: removeEbook_txt_epub_Panel },
  'txt-mobi': { h: handleEbook_txt_mobi_FilePicked, r: removeEbook_txt_mobi_Panel },
  'txt-rtf': { h: handleEbook_txt_rtf_FilePicked, r: removeEbook_txt_rtf_Panel },
  'rtf-pdf': { h: handleEbook_rtf_pdf_FilePicked, r: removeEbook_rtf_pdf_Panel },
  'rtf-epub': { h: handleEbook_rtf_epub_FilePicked, r: removeEbook_rtf_epub_Panel },
  'rtf-mobi': { h: handleEbook_rtf_mobi_FilePicked, r: removeEbook_rtf_mobi_Panel },
  'rtf-txt': { h: handleEbook_rtf_txt_FilePicked, r: removeEbook_rtf_txt_Panel },
};

const BACKEND = 'http://127.0.0.1:8765';
let _renderedToolId = null;
let _restoreNoticeContext = null;
let _lastRestoreNoticeAt = 0;
let _restoreGuardUntil = 0;

// ─── ENDPOINT MAP ─────────────────────────────────────────────────────────────
const ENDPOINT_MAP = {
  // PDF Tools
  merge: { url: `${BACKEND}/api/pdf/merge`, multi: true },
  'add-pages': { url: `${BACKEND}/api/pdf/add-pages/number`, multi: false },
  split: { url: `${BACKEND}/api/pdf/split`, multi: false },
  compress: { url: `${BACKEND}/api/pdf/compress`, multi: false },
  rotate: { url: `${BACKEND}/api/pdf/rotate`, multi: false },
  encrypt: { url: `${BACKEND}/api/pdf/encrypt`, multi: false },
  watermark: { url: `${BACKEND}/api/pdf/watermark`, multi: false },
  ocr: { url: `${BACKEND}/api/pdf/ocr`, multi: false },
  metadata: { url: `${BACKEND}/api/pdf/metadata`, multi: false },
  // PDF Conversions
  'pdf-docx': { url: `${BACKEND}/api/convert/pdf-to-docx`, multi: false },
  'pdf-html': { url: `${BACKEND}/api/convert/pdf-to-html`, multi: false },
  'pdf-txt': { url: `${BACKEND}/api/convert/pdf-to-txt`, multi: false },
  'pdf-images': { url: `${BACKEND}/api/convert/pdf-to-images`, multi: false },
  'images-pdf': { url: `${BACKEND}/api/convert/images-to-pdf`, multi: true },
  'pdf-ppt': { url: `${BACKEND}/api/convert/pdf-to-ppt`, multi: false },
};

// ─── WARNING NOTIFICATIONS ──────────────────────────────────────────────────

const PDF_TOOL_IDS = new Set([
  'merge', 'split', 'compress', 'rotate', 'editor', 'encrypt', 'watermark', 'extractor', 'metadata', 'add-pages',
  'pdf-docx', 'pdf-html', 'pdf-txt', 'pdf-images', 'pdf-word', 'pdf-excel', 'pdf-ppt',
]);

export function showNoToolWarning() {
  pushNotification({
    type: 'warning',
    message: 'Please Select a Tool First'
  });
}

export function showInvalidPdfWarning() {
  pushNotification({
    type: 'warning',
    message: 'Invalid File Format. Please select a valid PDF file.'
  });
}

function _isPhonePairedZone(zone = document.getElementById('drop-zone')) {
  return Boolean(zone?.classList.contains('dz-phone-paired'));
}

function _blockDesktopUploadWhilePhonePaired(zone) {
  if (!_isPhonePairedZone(zone)) return false;
  import('./mobileTransferModal.js').then(({ notifyPhoneSelectRequired }) => {
    notifyPhoneSelectRequired();
  }).catch(() => {});
  return true;
}

const _PHONE_ADD_FILE_SELECTOR = [
  '.dz-queue-add-btn',
  '.dz-merge-add-btn',
  '.dz-imgpdf-add-btn',
  '.dz-jpg-add-btn',
  '.dz-imgcmp-add-btn',
  '.dz-archive-add-btn',
  '.dz-arc-merge-add-card',
].join(', ');

function _isPdfFile(file) {
  if (!file) return false;
  const fname = (file.name || '').toLowerCase();
  return fname.endsWith('.pdf') || fname.endsWith('.tceo') || fname.endsWith('.tceo.pdf') || file.type === 'application/pdf';
}

// ─── DEFAULT STATE ────────────────────────────────────────────────────────────

const DEFAULT_ICON_SVG = `
  <svg class="drop-icon" viewBox="0 0 48 48" width="48" height="48" fill="none"
       xmlns="http://www.w3.org/2000/svg">
    <rect x="8" y="4" width="26" height="34" rx="3" stroke="#00C4A7" stroke-width="1.5"/>
    <path d="M34 4l6 6H34V4Z" stroke="#00C4A7" stroke-width="1.5" stroke-linejoin="round"/>
    <line x1="24" y1="46" x2="24" y2="34" stroke="#00C4A7" stroke-width="1.5" stroke-linecap="round"/>
    <line x1="18" y1="40" x2="24" y2="34" stroke="#00C4A7" stroke-width="1.5" stroke-linecap="round"/>
    <line x1="30" y1="40" x2="24" y2="34" stroke="#00C4A7" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`;

const DEFAULT_MAIN = 'Select or drop a file to begin';
const DEFAULT_SUB = 'or click to browse';
const DEFAULT_PRIV = 'Your files never leave your device.';
const DEFAULT_TITLE = 'Your workspace is ready';
const DEFAULT_HINT = '';
const DEFAULT_SUBT = 'High-performance offline conversion engine. Fully private, zero cloud dependency.';

// ─── HERO + DROP ZONE MORPH ───────────────────────────────────────────────────

function _scaledIcon(svgString, color) {
  return svgString
    .replace(/width="26"/, 'width="48"')
    .replace(/height="26"/, 'height="48"')
    .replace(/class="[^"]*"/, '')
    .replace('<svg', `<svg class="drop-icon" style="color:${color}"`)
    .replace('<svg class="drop-icon"', '<svg width="48" height="48" class="drop-icon"')
    .replace(/stroke="currentColor"/g, `stroke="${color}"`)
    .replace(/fill="currentColor"/g, `fill="${color}"`);
}

function _tagBadge(tag, color, bg) {
  if (!tag) return '';
  const badgeColor = color || '#00E5C0';
  const badgeBg = bg || `color-mix(in srgb, ${badgeColor} 12%, transparent)`;
  const badgeBorder = `color-mix(in srgb, ${badgeColor} 30%, transparent)`;
  return `<span class="hero-tool-badge"
    style="color:${badgeColor};background:${badgeBg};border-color:${badgeBorder}">
    ${tag}
  </span>`;
}

/** Also exported so the splitter module can re-apply tool state after "Change file". */
export function _updateDropZoneForTool(tool) { _updateDropZone(tool); }

function _shouldAppendFilesForTool(toolId) {
  if (!toolId) return false;
  return toolId === 'merge' ||
    toolId === 'add-pages' ||
    toolId === 'images-pdf' ||
    toolId === 'archive-merge' ||
    toolId === 'image_compressor' ||
    isArchiveCreateTool(toolId) ||
    toolId.startsWith('jpg-') ||
    toolId.startsWith('png-') ||
    toolId.startsWith('webp-') ||
    toolId.startsWith('svg-');
}

function _rememberToolFiles(tool, files) {
  if (isRestoringToolFiles() || !tool || !tool.id) return;
  saveToolFiles(tool, files, {
    mode: _shouldAppendFilesForTool(tool.id) ? 'append' : 'replace',
  });
}

function _clearActiveToolFiles() {
  const tool = getActiveTool();
  if (tool && tool.id) clearToolFileState(tool.id);
  import('./mobileTransferModal.js').then(({ notifyDesktopClearAll }) => {
    notifyDesktopClearAll?.();
  }).catch(() => {});
}

function _isForgetFilesClick(target) {
  if (!(target instanceof Element)) return false;
  return !!target.closest(
    '[data-tool-close], [data-clear-tool-files], ' +
    '.dz-save-close, .dl-panel-close, ' +
    '[class*="thumb-remove"], [class*="card-remove"], [class*="queue-clear"], ' +
    '.dz-img-preview-remove, .mqp-clear-btn, ' +
    '.sip-change-btn, .enc-change-btn, .pw-change-btn, .archive-change-btn, .ai-change-btn, ' +
    '.arc-protect-change-btn, .xip-secondary-btn, ' +
    '.dz-queue-clear-btn, .jpg-queue-clear-btn, .imgcmp-clear-btn'
  );
}

function _isClearAllClick(target) {
  if (!(target instanceof Element)) return false;
  return !!target.closest(
    '[data-clear-tool-files], [class*="queue-clear"], ' +
    '.dz-queue-clear-btn, .jpg-queue-clear-btn, .imgcmp-clear-btn'
  );
}

function _isFileRemoveClick(target) {
  if (!(target instanceof Element)) return false;
  return !!target.closest(
    '[class*="thumb-remove"], [class*="card-remove"], .dz-img-preview-remove'
  );
}

/** Resolve the filename shown by the thumb/card that owns a remove button. */
function _removeControlFilename(control) {
  let node = control.parentElement;
  while (node && node !== document.body) {
    const nameEl = node.querySelector(
      '[data-filename], [class*="-thumb-name"], [class*="-preview-name"], ' +
      '[class*="-card-name"], [class*="file-name"]'
    );
    if (nameEl) {
      const raw = nameEl.getAttribute('data-filename')
        || nameEl.getAttribute('title')
        || nameEl.textContent
        || '';
      const base = String(raw).replace(/\\/g, '/').split('/').pop().trim();
      if (base) return base;
    }
    node = node.parentElement;
  }
  return '';
}

function _restoreNounForFamily(family, count) {
  const nouns = {
    document: ['document', 'documents'],
    image: ['image', 'images'],
    audio: ['audio file', 'audio files'],
    video: ['video', 'videos'],
    ebook: ['ebook', 'ebooks'],
    archive: ['archive', 'archives'],
    data: ['data file', 'data files'],
  };
  const pair = nouns[family] || ['file', 'files'];
  return count === 1 ? pair[0] : pair[1];
}

function _buildRestoreNotice(tool, files) {
  const fileArray = Array.from(files || []).filter(Boolean);
  const count = fileArray.length || 1;
  const firstFile = fileArray[0];
  const idParts = String(tool?.id || '').split(/[-_]/).filter(Boolean);
  const inputFormat = firstFile?.name || idParts[0] || '';
  const outputFormat = idParts.length > 1 ? idParts[idParts.length - 1] : '';
  const family = getToolFamily(inputFormat, firstFile?.name, outputFormat, tool?.category);
  const noun = _restoreNounForFamily(family, count);
  const verb = count === 1 ? 'is' : 'are';
  return {
    message: `Please wait, your ${noun} ${verb} loading.`,
    detail: tool?.label ? `${tool.label} is restoring your previous selection.` : 'Your previous selection is being restored.',
  };
}

function _showRestoreWaitNotice() {
  if (!_isRestoreGuardActive() || !_restoreNoticeContext) return false;
  const now = Date.now();
  if (now - _lastRestoreNoticeAt < 1200) return true;
  _lastRestoreNoticeAt = now;
  pushNotification({
    type: 'info',
    message: _restoreNoticeContext.message,
    detail: _restoreNoticeContext.detail,
    autoDismiss: true,
    allowDuringRestore: true,
  });
  return true;
}

function _isRestoreGuardActive() {
  return isRestoringToolFiles() || Date.now() < _restoreGuardUntil;
}

function _isDropZoneControlClick(target) {
  if (!(target instanceof Element)) return false;
  const control = target.closest('button, [role="button"], input, select, textarea, a');
  if (!control) return false;
  return !!control.closest(
    '#drop-zone, .hero-card, ' +
    '#split-panel, #merge-panel, #compress-panel, #encrypt-panel, #rotate-panel, #add-pages-panel, ' +
    '#editor-panel, #watermark-panel, #extractor-panel, ' +
    '#archive-create-panel, #archive-extract-panel, #archive-convert-panel, #archive-inspector-panel, #archive-splitter-panel, #archive-merger-panel, #archive-protect-panel, #archive-duplicate-panel, ' +
    '#audio-settings-panel, #audio-compress-settings-panel, ' +
    '#image-compressor-panel, .split-info-panel, .merge-queue-panel, .compress-settings-panel, .encrypt-settings-panel, ' +
    '.extractor-info-panel, .imgcmp-panel, .cmp-panel, .enc-panel, .image-preview-container, .ebook-settings-panel, ' +
    '.docx-panel, .xlsx-panel, .pptx-panel, .txt-panel, .odt-panel, .csv-panel'
  );
}

function _finishRestoreGuard() {
  _restoreGuardUntil = Date.now() + 1800;
  setRestoringToolFiles(false);
  setTimeout(() => {
    if (Date.now() >= _restoreGuardUntil) {
      _restoreNoticeContext = null;
    }
  }, 1900);
}

function _captureDropZoneSnapshot(zone) {
  if (!zone || !_renderedToolId) return;
  captureToolDropZoneSnapshot(_renderedToolId, zone);
}

function _captureActiveToolSnapshot() {
  const tool = getActiveTool();
  const zone = document.getElementById('drop-zone');
  if (tool && zone) captureToolDropZoneSnapshot(tool.id, zone);
}

function _waitForPaint() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      setTimeout(resolve, 0);
      return;
    }
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
}

async function _restoreToolFiles(tool, { resetToolUi = false, showScan = false } = {}) {
  if (!tool || !tool.id) return;
  const state = getToolFileState(tool.id);
  if (!state || !state.files || state.files.length === 0) return;

  _restoreNoticeContext = _buildRestoreNotice(tool, state.files);
  _restoreGuardUntil = Date.now() + 2500;
  setRestoringToolFiles(true, { suppressScan: !showScan });
  try {
    if (resetToolUi) {
      _removeAllPanels();
    }
    applyToolDropZoneSnapshot(tool.id, document.getElementById('drop-zone'));
    await _submitFile(state.files);
    saveToolFiles(tool, state.files, { mode: 'replace' });
    await _waitForPaint();
    captureToolDropZoneSnapshot(tool.id, document.getElementById('drop-zone'));
  } finally {
    _finishRestoreGuard();
  }
}

export function clearFileStateForActiveTool() {
  _clearActiveToolFiles();
}

function _updateDropZone(tool) {
  // Reset the download panel when the tool changes; it will only become
  // active again after a conversion completes (_dlPanelReady is called then).
  _dlPanelReset();
  const zone = document.getElementById('drop-zone');

  const heroHeader = document.querySelector('.hero-card-header');
  const heroTitleEl = heroHeader && heroHeader.querySelector('.hero-title');
  const heroSubEl = heroHeader && heroHeader.querySelector('.hero-subtitle');
  const heroHintEl = heroHeader && heroHeader.querySelector('.hero-hint');

  if (!zone) return;
  _captureDropZoneSnapshot(zone);

  // ── RESET ──────────────────────────────────────────────────────────────────
  const pasteButton = document.getElementById('dz-paste-btn');
  if (pasteButton) pasteButton.style.display = '';

  // Hide "From Phone" button for Long Screen Shot tool (desktop-only tool)
  const phoneButton = document.getElementById('dz-phone-btn');
  if (phoneButton) {
    if (tool && (tool.id === 'long-screen-shot' || tool.id === 'audio-record' || tool.id === 'downloader')) {
      phoneButton.style.display = 'none';
    } else {
      phoneButton.style.display = '';
    }
  }

  if (!tool) {
    _resetZoneContent(zone);
    removeSplitPanel();
    removeMergePanel();
    removeAddPagesPanel();
    removeCompressPanel();
    removeEncryptPanel();
    removeRotatePanel();
    removeEditorPanel();
    removeWatermarkPanel();
    removeExtractorPanel();
    removePdfWordPanel();
    removePdfExcelPanel();
    removePdfHtmlPanel();
    removePdfTxtPanel();
    removePdfPptPanel();
    removePdfImagesPanel();
    removeImagesPdfPanel();
    removeArchiveCreatePanel();
    removeArchiveExtractPanel();
    // Clean up any active archive convert panel
    removeArchiveConvertPanel();
    // Clean up any active Archive Inspector panel
    removeArchiveInspectorPanel();
    // Clean up any active Archive Splitter panel
    removeArchiveSplitterPanel();
    // Clean up any active Archive Merger panel
    removeArchiveMergerPanel();
    // Clean up any active Archive Protect panel
    removeArchiveProtectPanel();
    // Clean up any active Archive Duplicate panel
    removeArchiveDuplicatePanel();
    // Clean up any active DOCX conversion panel
    removeDocxPdfPanel(); removeDocxHtmlPanel(); removeDocxTxtPanel();
    removeDocxOdtPanel(); removeDocxEpubPanel(); removeDocxMdPanel();
    // Clean up any active XLSX conversion panel
    removeXlsxPdfPanel(); removeXlsxCsvPanel(); removeXlsxJsonPanel();
    removeXlsxHtmlPanel(); removeXlsxOdsPanel();
    // Clean up any active PPTX conversion panel
    removePptxPdfPanel(); removePptxHtmlPanel(); removePptxImagesPanel();
    removePptxOdpPanel(); removePptxTxtPanel(); removePptxRepairPanel();
    // Clean up any active TXT conversion panel
    removeTxtPdfPanel(); removeTxtDocxPanel(); removeTxtHtmlPanel();
    removeTxtMdPanel(); removeTxtEpubPanel(); removeTxtOdtPanel(); removeTxtRtfPanel();
    // Clean up any active ODT conversion panel
    removeOdtPdfPanel(); removeOdtDocxPanel(); removeOdtHtmlPanel();
    removeOdtTxtPanel(); removeOdtEpubPanel(); removeOdtMdPanel(); removeOdtRtfPanel();
    // Clean up any active CSV conversion panel
    removeCsvJsonPanel(); removeCsvXlsxPanel(); removeCsvHtmlPanel(); removeCsvMdPanel();
    removeCsvPdfPanel(); removeCsvTxtPanel(); removeCsvXmlPanel(); removeCsvSqlPanel();
    // Clean up any active ebook panel
    Object.values(_EBOOK_TOOLS).forEach(({ r }) => r());
    // Clean up any active audio panel (keep recording alive in bg bar if recording)
    removeAudioPanel();
    removeAudioTrimmerPanel();
    removeBeatLabPanel();
    removeAudioCompressorPanel();
    if (isAudioRecordingActive()) detachAudioRecorderPanel();
    else detachAudioRecorderPanel({ keepRecordings: true });
    // Clean up any active image preview + compressor panel
    removeImagePreview();
    removeImageCompressorPanel();
    // Clean up any active JPG conversion panel
    removeJpgPngPanel(); removeJpgWebpPanel(); removeJpgPdfPanel(); removeJpgBmpPanel();
    removeJpgTiffPanel(); removeJpgIcoPanel(); removeJpgTxtPanel();
    // Clean up any active PNG conversion panel
    removePngJpgPanel(); removePngWebpPanel(); removePngPdfPanel(); removePngBmpPanel();
    removePngTiffPanel(); removePngIcoPanel(); removePngTxtPanel();
    // Clean up any active WEBP conversion panel
    removeWebpJpgPanel(); removeWebpPngPanel(); removeWebpPdfPanel(); removeWebpBmpPanel();
    removeWebpTiffPanel(); removeWebpIcoPanel(); removeWebpTxtPanel();
    // Clean up any active SVG conversion panel
    removeSvgPngPanel(); removeSvgJpgPanel(); removeSvgWebpPanel(); removeSvgPdfPanel();
    // Clean up Slice Cutter panel
    removeSliceCutterPanel();
  if (typeof removeDownloaderPanel === 'function') removeDownloaderPanel();

    const mainEl = zone.querySelector('.drop-main-text');
    const subEl = zone.querySelector('.drop-browse');
    const privEl = zone.querySelector('.drop-private');
    const iconSlot = zone.querySelector('.drop-icon');

    if (iconSlot) iconSlot.outerHTML = DEFAULT_ICON_SVG;
    if (mainEl) mainEl.textContent = DEFAULT_MAIN;
    if (subEl) subEl.textContent = DEFAULT_SUB;
    if (privEl) privEl.textContent = DEFAULT_PRIV;
    zone.removeAttribute('style');
    zone.classList.remove('drop-zone--tool-active', 'drop-zone--audio-tool');

    if (heroTitleEl) { heroTitleEl.textContent = DEFAULT_TITLE; heroTitleEl.style.color = ''; }
    if (heroSubEl) { heroSubEl.innerHTML = DEFAULT_SUBT; }
    if (heroHintEl) { heroHintEl.textContent = DEFAULT_HINT; heroHintEl.style.display = DEFAULT_HINT ? '' : 'none'; heroHintEl.style.color = ''; }
    _renderedToolId = null;
    return;
  }

  // ── TOOL SELECTED ──────────────────────────────────────────────────────────
  const { label, mainText, subText, icon, color, bg, tag } = tool;

  _resetZoneContent(zone);   // clear any previous progress/download/error state
  removeSplitPanel();        // hide previous split info panel if tool changed
  removeMergePanel();        // hide previous merge queue panel if tool changed
  removeAddPagesPanel();     // hide previous add-pages queue panel if tool changed
  removeCompressPanel();     // hide previous compress settings panel if tool changed
  removeEncryptPanel();      // hide previous encrypt settings panel if tool changed
  removeRotatePanel();       // hide previous rotate thumbnail if tool changed
  removeEditorPanel();       // hide previous edit PDF placeholder panel if tool changed
  removeWatermarkPanel();    // hide previous watermark editor panel if tool changed
  removeExtractorPanel();    // hide previous extractor page picker if tool changed
  removePdfWordPanel();      // hide previous PDF→Word settings panel if tool changed
  removePdfExcelPanel();     // hide previous PDF→Excel settings panel if tool changed
  removePdfHtmlPanel();      // hide previous PDF→HTML settings panel if tool changed
  removePdfTxtPanel();       // hide previous PDF→TXT settings panel if tool changed
  removePdfPptPanel();       // hide previous PDF→PPT settings panel if tool changed
  removePdfImagesPanel();    // hide previous PDF→Images settings panel if tool changed
  removeImagesPdfPanel();    // hide previous Images→PDF queue panel if tool changed
  removeArchiveCreatePanel(); // hide previous archive queue panel if tool changed
  removeArchiveExtractPanel(); // hide previous archive extract panel if tool changed
  // Clean up any active archive convert panel when switching tools
  removeArchiveConvertPanel();
  // Clean up any active Archive Inspector panel when switching tools
  removeArchiveInspectorPanel();
  // Clean up any active Archive Splitter panel when switching tools
  removeArchiveSplitterPanel();
  // Clean up any active Archive Merger panel when switching tools
  removeArchiveMergerPanel();
  // Clean up any active Archive Protect / Unlock panel when switching tools
  removeArchiveProtectPanel();
  // Clean up any active Archive Duplicate panel when switching tools
  removeArchiveDuplicatePanel();
  // Clean up any active DOCX conversion panel when switching tools
  removeDocxPdfPanel(); removeDocxHtmlPanel(); removeDocxTxtPanel();
  removeDocxOdtPanel(); removeDocxEpubPanel(); removeDocxMdPanel();
  // Clean up any active XLSX conversion panel when switching tools
  removeXlsxPdfPanel(); removeXlsxCsvPanel(); removeXlsxJsonPanel();
  removeXlsxHtmlPanel(); removeXlsxOdsPanel();
  // Clean up any active PPTX conversion panel when switching tools
  removePptxPdfPanel(); removePptxHtmlPanel(); removePptxImagesPanel();
  removePptxOdpPanel(); removePptxTxtPanel(); removePptxRepairPanel();
  // Clean up any active TXT conversion panel when switching tools
  removeTxtPdfPanel(); removeTxtDocxPanel(); removeTxtHtmlPanel();
  removeTxtMdPanel(); removeTxtEpubPanel(); removeTxtOdtPanel(); removeTxtRtfPanel();
  // Clean up any active ODT conversion panel when switching tools
  removeOdtPdfPanel(); removeOdtDocxPanel(); removeOdtHtmlPanel();
  removeOdtTxtPanel(); removeOdtEpubPanel(); removeOdtMdPanel(); removeOdtRtfPanel();
  // Clean up any active CSV conversion panel when switching tools
  removeCsvJsonPanel(); removeCsvXlsxPanel(); removeCsvHtmlPanel(); removeCsvMdPanel();
  removeCsvPdfPanel(); removeCsvTxtPanel(); removeCsvXmlPanel(); removeCsvSqlPanel();
  // Clean up any active ebook panel when switching tools
  Object.values(_EBOOK_TOOLS).forEach(({ r }) => r());
  // Clean up any active audio panel when switching tools (keep recording alive in bg bar if recording)
  removeAudioPanel();
  removeAudioTrimmerPanel();
  removeBeatLabPanel();
  removeAudioCompressorPanel();
  if (isAudioRecordingActive() && tool?.id !== 'audio-record') {
    detachAudioRecorderPanel();
  } else if (!isAudioRecordingActive() && tool?.id !== 'audio-record') {
    if (!tool) {
      detachAudioRecorderPanel({ keepRecordings: true });
    } else {
      removeAudioRecorderPanel();
    }
  }
  // Clean up any active image preview + compressor panel when switching tools
  removeImagePreview();
  removeImageCompressorPanel();
  // Clean up any active JPG conversion panel when switching tools
  removeJpgPngPanel(); removeJpgWebpPanel(); removeJpgPdfPanel(); removeJpgBmpPanel();
  removeJpgTiffPanel(); removeJpgIcoPanel(); removeJpgTxtPanel();
  // Clean up any active PNG conversion panel when switching tools
  removePngJpgPanel(); removePngWebpPanel(); removePngPdfPanel(); removePngBmpPanel();
  removePngTiffPanel(); removePngIcoPanel(); removePngTxtPanel();
  // Clean up any active WEBP conversion panel when switching tools
  removeWebpJpgPanel(); removeWebpPngPanel(); removeWebpPdfPanel(); removeWebpBmpPanel();
  removeWebpTiffPanel(); removeWebpIcoPanel(); removeWebpTxtPanel();
  // Clean up any active SVG conversion panel when switching tools
  removeSvgPngPanel(); removeSvgJpgPanel(); removeSvgWebpPanel(); removeSvgPdfPanel();
  // Clean up Slice Cutter panel when switching tools
  removeSliceCutterPanel();
  if (typeof removeDownloaderPanel === 'function') removeDownloaderPanel();

  zone.style.setProperty('--dz-color', color);
  zone.style.setProperty('--dz-bg', bg);
  zone.classList.add('drop-zone--tool-active');
  zone.classList.toggle('drop-zone--audio-tool', tool?.id === 'audio-record' || tool?.id?.startsWith('audio-'));

  if (heroTitleEl) {
    heroTitleEl.textContent = (tool.id === 'long-screen-shot' || tool.id === 'audio-record' || tool.id === 'downloader') ? label : `${label} Selected`;
    heroTitleEl.style.color = color;
  }
  if (heroSubEl) {
    const readyText = tool.id === 'long-screen-shot'
      ? 'Ready to capture your screen'
      : (tool.id === 'audio-record' ? 'Ready to record audio' : (tool.id === 'downloader' ? 'Paste a link to download video or audio' : 'Ready to process your file'));
    heroSubEl.innerHTML = `
      <span class="hero-selected-row">
        <span class="hero-selected-dot" style="background:${color}"></span>
        ${readyText}
      </span>`;
  }
  if (heroHintEl) {
    heroHintEl.innerHTML = _tagBadge(tag, color, bg);
    heroHintEl.style.display = '';
    heroHintEl.style.color = '';
  }

  // Fresh DOM query after _resetZoneContent
  const mainEl = zone.querySelector('.drop-main-text');
  const subEl = zone.querySelector('.drop-browse');
  const privEl = zone.querySelector('.drop-private');
  const currentIcon = zone.querySelector('.drop-icon');

  if (currentIcon && icon) currentIcon.outerHTML = _scaledIcon(icon, color);
  if (mainEl) mainEl.textContent = mainText;
  if (subEl) subEl.textContent = subText;
  if (privEl) privEl.textContent = 'Your files never leave your device.';

  if (tool.id === 'audio-record') {
    openAudioRecorderStudio();
  } else if (tool.id === 'downloader') {
    if (pasteButton) pasteButton.style.display = 'none';
  } else if (tool.id === 'long-screen-shot') {
    if (mainEl) mainEl.textContent = 'Start Long Screen Shot';
    if (subEl) subEl.textContent = 'Capture once, then click Scroll or Auto to stitch seamlessly';
    if (privEl) privEl.textContent = 'Your screenshot stays on this device.';
    if (pasteButton) pasteButton.style.display = 'none';
    const startButton = document.createElement('button');
    startButton.type = 'button';
    startButton.className = 'dz-paste-btn long-screenshot-start-btn';
    startButton.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4M12 7v6m-3-3 3 3 3-3"/></svg><span>Start Capture</span>';
    startButton.addEventListener('click', async (event) => {
      event.stopPropagation();
      startButton.disabled = true;
      startButton.querySelector('span').textContent = 'Starting…';
      try {
        const result = await window.toolceo?.invoke('long-screenshot:start');
        if (!result?.ok) throw new Error(result?.error || 'Could not start screen capture.');
      } catch (error) {
        pushNotification({ type: 'warning', message: 'Screen Capture Could Not Start', detail: error.message });
      } finally {
        startButton.disabled = false;
        startButton.querySelector('span').textContent = 'Start Capture';
      }
    });
    zone.appendChild(startButton);
  }

  // Check if there is an active background job for this tool.
  // If so, restore the normal progress ring (or download card) inside the drop zone!
  const bgJob = getBgJobForTool(tool.id);

  // Image Compressor — show panel with support text + level toggles if no active job
  if (tool.id === 'image_compressor' && !bgJob) {
    initImageCompressorUI();
  }
  if (tool.id === 'downloader' && !bgJob) {
    openDownloaderUI(zone, tool);
  }
  if (bgJob) {
    if (bgJob.state === 'running' || bgJob.state === 'pending' || bgJob.state === 'submitting') {
      _showProgress(zone, bgJob.progress || 10, color, 'Processing…', tool.id);
      return;
    }
    if (bgJob.state === 'done') {
      // Archive extract tool: show the "Extraction Complete" confirmation card.
      if (tool.id === 'downloader') {
        const onReset = () => {
          clearBgJob(bgJob.jobId || bgJob.clientId, true);
          const t = getActiveTool();
          if (t && t.id === 'downloader') openDownloaderUI(zone, t);
        };
        showDownloaderDoneCard(zone, bgJob.filename, bgJob.destinationDir, color, onReset, tool.id);
        return;
      }
      if (isArchiveExtractTool(tool.id) && bgJob.destinationDir) {
        restoreArchiveExtractDone(zone, bgJob, color, tool);
        return;
      }
      if (bgJob.blob) {
        const onReset = () => {
          _resetZoneContent(zone);
          clearBgJob(bgJob.jobId, true);
          _removeAllPanels();
          const t = getActiveTool();
          if (t) _updateDropZone(t);
        };
        showDownloadBlobCard(zone, bgJob.blob, bgJob.filename, color, onReset, tool.id);
        return;
      }
      _showDownload(zone, bgJob.filename, bgJob.jobId, color, tool.id);
      return;
    }
    if (bgJob.state === 'error') {
      _showError(zone, 'Processing failed. Please try again.');
      return;
    }
  }

  // Only auto-restore remembered files when re-rendering the SAME tool
  // (in-place resets after save/clear). Clicking a different tool always
  // loads a clean drop zone — nothing is carried over or re-submitted.
  if (_renderedToolId === tool.id) {
    _restoreToolFiles(tool);
  }
  _renderedToolId = tool.id;
}

// ─── DOWNLOAD PANEL (right-column panel) ──────────────────────────────────────

/** Cached pending download so the panel Save button can trigger it. */
let _dlPanelJob = null;  // { jobId, filename, color }

/**
 * Switch the download panel to "active" state (tool selected, waiting for file).
 * Renders the tool name/icon inside the panel inner content.
 */
function _dlPanelActivate(tool) {
  const panel = document.getElementById('download-panel');
  if (!panel) return;

  if (!tool) {
    _dlPanelReset(panel);
    return;
  }

  panel.style.display = '';

  const { label, icon, color, bg } = tool;
  const safeColor = color || '#00E5C0';
  const safeBg = bg || 'rgba(0,229,192,0.08)';

  panel.style.setProperty('--dl-color', safeColor);
  panel.style.setProperty('--dl-bg', safeBg);
  panel.style.setProperty('border-color', `color-mix(in srgb, ${safeColor} 28%, var(--border))`);

  const iconHtml = icon
    ? icon
      .replace(/width="26"/, 'width="18"').replace(/height="26"/, 'height="18"')
      .replace(/class="[^"]*"/, '')
      .replace('<svg', '<svg style="color:currentColor"')
      .replace(/stroke="currentColor"/g, 'stroke="currentColor"')
    : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none">
         <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="1.7"
               stroke-linecap="round" stroke-linejoin="round"/>
         <path d="M5 20h14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
       </svg>`;

  panel.innerHTML = `
    <div class="dl-panel-inner">
      <div class="dl-panel-header">
        <div class="dl-panel-tool-icon">${iconHtml}</div>
        <span class="dl-panel-tool-name">${label}</span>
        <span class="dl-panel-status-dot"></span>
        <button class="dl-panel-close" type="button" title="Close download panel" aria-label="Close download panel">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>
      <div class="dl-panel-waiting">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.7"/>
          <path d="M12 7v5l3 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
        </svg>
        Drop or pick a file to begin
      </div>
      <div class="dl-file-block">
        <span class="dl-file-name"></span>
        <span class="dl-file-ext"></span>
      </div>
      <button class="dl-save-btn" type="button">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" style="display:inline;vertical-align:middle;margin-right:6px" aria-hidden="true">
          <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2"
                stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M5 20h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>Save As…
      </button>
      <div class="dl-saved-row">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.7"/>
          <path d="M8 12l3 3 5-5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        Saved successfully
      </div>
    </div>`;

  panel.classList.remove('dl-panel--ready', 'dl-panel--saved');
  panel.classList.add('dl-panel--active');
  _dlPanelJob = null;

  // Wire Close button
  panel.querySelector('.dl-panel-close')?.addEventListener('click', (e) => {
    e.stopPropagation();
    unlinkMirrorJob(getActiveTool()?.id || null);
    _dlPanelReset(panel);
  });

  // Wire Save button
  panel.querySelector('.dl-save-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    if (_dlPanelJob) {
      _dlPanelSave(_dlPanelJob.jobId, _dlPanelJob.filename, _dlPanelJob.color, panel);
    }
  });
}

/**
 * Switch the download panel to "ready" state (conversion complete).
 * Builds the full panel HTML here since _dlPanelActivate is no longer
 * called eagerly on tool selection.
 */
function _dlPanelReady(filename, jobId, color) {
  const panel = document.getElementById('download-panel');
  if (!panel) return;

  const tool = getActiveTool();
  const safeColor = color || (tool && tool.color) || '#00E5C0';
  const safeBg = (tool && tool.bg) || 'rgba(0,229,192,0.08)';
  const label = (tool && tool.label) || 'Output';
  const icon = tool && tool.icon;

  panel.style.display = '';
  panel.style.setProperty('--dl-color', safeColor);
  panel.style.setProperty('--dl-bg', safeBg);
  panel.style.setProperty('border-color', `color-mix(in srgb, ${safeColor} 28%, var(--border))`);

  const iconHtml = icon
    ? icon
      .replace(/width="26"/, 'width="18"').replace(/height="26"/, 'height="18"')
      .replace(/class="[^"]*"/, '')
      .replace('<svg', '<svg style="color:currentColor"')
      .replace(/stroke="currentColor"/g, 'stroke="currentColor"')
    : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none">
         <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="1.7"
               stroke-linecap="round" stroke-linejoin="round"/>
         <path d="M5 20h14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
       </svg>`;

  const ext = filename.includes('.') ? filename.split('.').pop().toUpperCase() : '';
  const extText = ext ? `${ext} file — ready to save` : 'File ready to save';

  panel.innerHTML = `
    <div class="dl-panel-inner">
      <div class="dl-panel-header">
        <div class="dl-panel-tool-icon">${iconHtml}</div>
        <span class="dl-panel-tool-name">${label}</span>
        <span class="dl-panel-status-dot"></span>
        <button class="dl-panel-close" type="button" title="Close download panel" aria-label="Close download panel">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>
      <div class="dl-file-block">
        <span class="dl-file-name">${filename}</span>
        <span class="dl-file-ext">${extText}</span>
      </div>
      <button class="dl-save-btn" type="button">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" style="display:inline;vertical-align:middle;margin-right:6px" aria-hidden="true">
          <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="2"
                stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M5 20h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>Save As…
      </button>
      <div class="dl-saved-row">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.7"/>
          <path d="M8 12l3 3 5-5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        Saved successfully
      </div>
    </div>`;

  _dlPanelJob = { jobId, filename, color: safeColor };
  panel.classList.remove('dl-panel--saved');
  panel.classList.add('dl-panel--active', 'dl-panel--ready');

  // Wire Close button
  panel.querySelector('.dl-panel-close')?.addEventListener('click', (e) => {
    e.stopPropagation();
    unlinkMirrorJob(getActiveTool()?.id || null);
    _dlPanelReset(panel);
  });

  // Wire Save button
  panel.querySelector('.dl-save-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    if (_dlPanelJob) {
      _dlPanelSave(_dlPanelJob.jobId, _dlPanelJob.filename, _dlPanelJob.color, panel);
    }
  });
}

/** Reset panel to idle state — hidden until a tool is active. */
function _dlPanelReset(panel) {
  const p = panel || document.getElementById('download-panel');
  if (!p) return;
  p.style.display = 'none';
  p.className = 'dl-panel';
  p.innerHTML = `
    <div class="dl-panel-idle">
      <svg class="dl-panel-idle-icon" width="28" height="28" viewBox="0 0 24 24" fill="none"
           xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path d="M12 3v13M7 11l5 5 5-5" stroke="currentColor" stroke-width="1.6"
              stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M5 20h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      </svg>
      <span class="dl-panel-idle-text">Output will appear here</span>
    </div>`;
  _dlPanelJob = null;
}

// The phone can dismiss the mirrored result after downloading or closing it.
document.addEventListener('mobile-job-dismissed', () => {
  _dlPanelReset();

  // The mobile result may mirror either the top download panel or the
  // in-dropzone result card. Close both surfaces when one side dismisses it.
  const zone = document.getElementById('drop-zone');
  if (!zone) return;

  const tool = getActiveTool();
  const job = tool ? getBgJobForTool(tool.id) : null;
  if (job) clearBgJob(job.jobId || job.clientId, true);

  // Rebuild the active tool's idle drop zone instead of leaving the cleared
  // result overlay's empty container behind.
  _resetZoneContent(zone);
  _removeAllPanels();
  if (tool) _updateDropZone(tool);
});

/** Trigger the actual file save from the panel's Save button. */
async function _dlPanelSave(jobId, filename, color, panel) {
  const btn = panel && panel.querySelector('.dl-save-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }

  try {
    const res = await fetch(`${BACKEND}/api/download/${jobId}`);
    if (!res.ok) throw new Error(`Download failed (${res.status})`);

    const blob = await res.blob();
    const arrayBuf = await blob.arrayBuffer();
    const uint8 = new Uint8Array(arrayBuf);
    const chunkSize = 8192;
    let binary = '';
    for (let i = 0; i < uint8.length; i += chunkSize) {
      binary += String.fromCharCode(...uint8.subarray(i, i + chunkSize));
    }
    const base64 = btoa(binary);

    if (window.toolceo && window.toolceo.saveFileAs) {
      const meta = buildConversionMeta({ outputFilename: filename });
      const savedPath = await window.toolceo.saveFileAs(filename, base64, meta);
      if (savedPath) {
        unlinkMirrorJob(getActiveTool()?.id || null);
        _dlPanelReset(panel);
      } else {
        // User cancelled
        if (btn) { btn.disabled = false; btn.textContent = 'Save As…'; }
      }
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
      unlinkMirrorJob(getActiveTool()?.id || null);
      _dlPanelReset(panel);
    }
  } catch (err) {
    if (btn) { btn.disabled = false; btn.textContent = 'Save As…'; }
  }
}

// ─── ZONE OVERLAY HELPERS ─────────────────────────────────────────────────────

/** Remove any progress / download / error overlay from inside the zone. */
function _resetZoneContent(zone) {
  zone.querySelectorAll('.dz-processing-hidden').forEach((el) => {
    el.classList.remove('dz-processing-hidden');
  });
  zone.querySelectorAll(
    '.dz-progress-wrap, .dz-download-wrap, .dz-error-wrap, .long-screenshot-start-btn, .dz-pdf-thumb-wrap, ' +
    '.dz-compress-thumb-wrap, .dz-encrypt-thumb-wrap, .dz-merge-thumb-strip, .dz-queue-toolbar, ' +
    '.dz-pdf-word-thumb-wrap, .dz-pdf-excel-thumb-wrap, .dz-pdf-html-thumb-wrap, .dz-pdf-txt-thumb-wrap, ' +
    '.dz-pdf-ppt-thumb-wrap, .dz-pdf-images-thumb-wrap, ' +
    '.dz-ebook-thumb-wrap, .dz-audio-compress-thumb-wrap, .dz-docx-thumb-wrap, .dz-pptx-thumb-wrap, .dz-xlsx-thumb-wrap, ' +
    '.dz-txt-thumb-wrap, .dz-odt-thumb-wrap, .dz-csv-thumb-wrap, .dz-img-preview-wrap, ' +
    '.dz-jpg-thumb-strip, .dz-png-thumb-strip, .dz-webp-thumb-strip, .dz-svg-thumb-strip, ' +
    '.dz-archive-thumb-strip, .dz-arc-conv-thumb-wrap, ' +
    '.dz-extract-thumb-wrap, .archive-extract-done-wrap, ' +
    '.dz-inspect-thumb-wrap, .dz-split-thumb-wrap, .dz-merge-arc-strip, ' +
    '.dz-arc-protect-thumb-wrap, .dz-arc-duplicate-thumb-wrap, .dz-imgcmp-thumb-strip, ' +
    '.dz-imgpdf-thumb-strip, .dz-imgpdf-reorder-banner, .dz-jpg-reorder-banner, .dz-png-reorder-banner, .dz-svg-reorder-banner, .dz-webp-reorder-banner'
  ).forEach((el) => el.remove());
  zone.classList.remove(
    'dz-state-processing', 'dz-state-done', 'dz-state-error',
    'dz-state-scanning', 'dz-has-thumb', 'dz-has-compress-thumb',
    'dz-has-encrypt-thumb', 'dz-has-merge-thumbs', 'dz-has-pdf-word-thumb',
    'dz-has-pdf-excel-thumb', 'dz-has-pdf-html-thumb', 'dz-has-pdf-txt-thumb',
    'dz-has-pdf-ppt-thumb', 'dz-has-pdf-images-thumb',
    'dz-has-ebook-thumb', 'dz-has-audio-compress-thumb', 'dz-has-docx-thumb', 'dz-has-pptx-thumb', 'dz-has-xlsx-thumb',
    'dz-has-txt-thumb', 'dz-has-odt-thumb', 'dz-has-csv-thumb', 'dz-has-img-preview',
    'dz-has-jpg-thumbs', 'dz-has-png-thumbs', 'dz-has-webp-thumbs', 'dz-has-svg-thumbs',
    'dz-has-archive-thumbs', 'dz-has-arc-conv-thumb',
    'dz-has-extract-thumb', 'dz-has-extract-done',
    'dz-has-inspect-thumb', 'dz-has-split-thumb', 'dz-has-merge-arc-thumbs',
    'dz-has-arc-protect-thumb', 'dz-has-arc-duplicate-thumb', 'dz-has-imgcmp-thumbs',
    'dz-has-imgpdf-thumbs'
  );
}

// ── Ring geometry constants ──────────────────────────────────────────────────
const _RING_R = 40;   // circle radius
const _RING_CIRC = 2 * Math.PI * _RING_R;  // ≈ 251.3

/** Build the circular ring SVG + center text, returns {wrapEl, ringFill, pctEl} */
function _buildRingWrap(color, pct, label, indeterminate, toolId) {
  // dashoffset encodes progress: 0 = full, CIRC = empty
  const offset = indeterminate ? 0 : _RING_CIRC * (1 - pct / 100);
  const dashArr = indeterminate
    ? `${_RING_CIRC * 0.35} ${_RING_CIRC * 0.65}`
    : `${_RING_CIRC} ${_RING_CIRC}`;

  const wrap = document.createElement('div');
  wrap.className = `dz-progress-wrap${indeterminate ? ' dz-scan-active' : ''}`;
  const owner = toolId || getActiveTool()?.id;
  if (owner) wrap.dataset.toolId = owner;
  // Set ring colour as CSS var so the SVG filter + glow use it
  wrap.style.setProperty('--dz-ring-color', color);

  wrap.innerHTML = `
    <button class="dz-progress-cancel" type="button" title="Cancel" aria-label="Cancel conversion">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>
    </button>
    <svg class="dz-ring-svg" width="110" height="110" viewBox="0 0 110 110"
         xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <!-- glow inner circle -->
      <circle class="dz-ring-glow" cx="55" cy="55" r="28"/>
      <!-- track -->
      <circle class="dz-ring-track" cx="55" cy="55" r="${_RING_R}"/>
      <!-- progress fill -->
      <circle class="dz-ring-fill${indeterminate ? ' dz-ring-fill--indeterminate' : ''}"
              cx="55" cy="55" r="${_RING_R}"
              stroke="${color}"
              stroke-dasharray="${dashArr}"
              stroke-dashoffset="${offset}"
              style="transform-origin:55px 55px"/>
    </svg>
    <div class="dz-ring-center">
      <span class="dz-pct">${indeterminate ? '' : `${pct}%`}</span>
      <span class="dz-progress-label">${label || 'Processing'}</span>
    </div>`;

  return wrap;
}

/** Show the circular ring progress — centred inside the drop zone. */
function _showProgress(zone, pct, color, label, toolId) {
  const activeTool = getActiveTool();
  if (!activeTool) return;
  if (toolId && activeTool.id !== toolId) return;

  captureToolDropZoneSnapshot(toolId || activeTool.id, zone);
  _resetZoneContent(zone);
  zone.querySelectorAll(
    '.drop-icon, .drop-main-text, .drop-browse, .drop-private, .dz-actions-wrap, .dz-phone-btn, .dz-paste-btn'
  ).forEach((el) => el.classList.add('dz-processing-hidden'));
  zone.classList.add('dz-state-processing');
  const owner = toolId || activeTool?.id;
  const wrap = _buildRingWrap(color, pct, label || 'Processing', false, owner);
  zone.appendChild(wrap);
  _wireDzCancelBtn(wrap, zone);
}

/** Show the same ring used by conversions while the paired phone uploads. */
export function showPhoneReceiveProgress(progress = 0, formatLabel = 'files') {
  const zone = document.getElementById('drop-zone');
  const tool = getActiveTool();
  if (!zone || !tool) return;
  const pct = Math.max(0, Math.min(100, Number(progress) || 0));

  // Polling happens once per second. Keep the same overlay alive so the
  // progress ring does not restart its animation or visually vibrate.
  const existing = zone.querySelector('.dz-progress-wrap.dz-phone-receiving');
  if (existing && existing.dataset.toolId === tool.id) {
    _updateProgress(zone, pct, tool.color || '#00E5C0', tool.id);
    const label = existing.querySelector('.dz-progress-label');
    if (label) label.textContent = `Receiving ${formatLabel}…`;
    return;
  }

  _showProgress(zone, pct, tool.color || '#00E5C0', `Receiving ${formatLabel}…`, tool.id);
  const wrap = zone.querySelector('.dz-progress-wrap');
  if (wrap) {
    wrap.classList.add('dz-phone-receiving');
    wrap.querySelector('.dz-progress-cancel')?.remove();
  }
}

/** Remove only the phone receive overlay after its files are in the queue. */
export function clearPhoneReceiveProgress() {
  const zone = document.getElementById('drop-zone');
  if (!zone) return;
  zone.querySelector('.dz-progress-wrap.dz-phone-receiving')?.remove();

  // Only remove dz-state-processing if no other progress ring is active
  const hasOtherProgress = Boolean(zone.querySelector('.dz-progress-wrap'));
  if (!hasOtherProgress) {
    zone.classList.remove('dz-state-processing');
  }

  // Only unhide idle drop-zone content if no progress, no thumbnail, and no viewer are active
  const hasThumb = zone.classList.contains('dz-has-thumb') ||
    Boolean(zone.querySelector('[class*="-thumb-wrap"], [class*="-thumb-card"], .dz-pdf-thumb-wrap'));
  const hasViewer = document.body.classList.contains('has-extractor-viewer') ||
    document.body.classList.contains('has-editor-viewer') ||
    document.body.classList.contains('has-rotate-viewer') ||
    document.body.classList.contains('has-split-viewer') ||
    document.body.classList.contains('has-wm-viewer');

  if (!hasOtherProgress && !hasThumb && !hasViewer) {
    zone.querySelectorAll('.dz-processing-hidden').forEach((el) => {
      el.classList.remove('dz-processing-hidden');
    });
  }
}

/** Show an indeterminate scanning ring — spinning arc. */
function _showScanProgress(zone, color, toolId) {
  if (shouldSuppressRestoreScan()) {
    return;
  }

  const activeTool = getActiveTool();
  if (!activeTool) return;
  if (toolId && activeTool.id !== toolId) return;
  if (!zone) return;

  const owner = toolId || activeTool.id;
  const existingScan = zone.querySelector('.dz-progress-wrap.dz-scan-active');
  if (existingScan && existingScan.dataset.toolId === owner) return existingScan;

  _resetZoneContent(zone);
  zone.classList.add('dz-state-scanning');
  const wrap = _buildRingWrap(color, 0, 'Scanning', true, owner);
  zone.appendChild(wrap);
  _wireDzCancelBtn(wrap, zone);
}

/** Wire the cancel button inside a progress-wrap to abort the active job. */
function _wireDzCancelBtn(wrap, zone) {
  const btn = wrap.querySelector('.dz-progress-cancel');
  if (!btn) return;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const tool = getActiveTool();
    const ownerToolId = wrap.dataset.toolId || tool?.id;
    // Clear the mirrored phone job immediately so its progress/download view
    // returns to a fresh drop zone at the same moment as the desktop.
    unlinkMirrorJob(ownerToolId || null);
    clearBgJob();
    if (ownerToolId) clearToolFileState(ownerToolId);
    _resetZoneContent(zone);
    document.dispatchEvent(new CustomEvent('progress-cancelled', {
      detail: { restored: false, toolId: ownerToolId || null },
    }));
  });
}

/** Update just the ring fill + percentage text without rebuilding the overlay. */
function _updateProgress(zone, pct, color, toolId) {
  if (!zone) return;
  const activeTool = getActiveTool();
  if (!activeTool) return;
  if (toolId && activeTool.id !== toolId) return;

  const wrap = zone.querySelector('.dz-progress-wrap');
  if (!wrap) return;

  const wrapTool = wrap.dataset.toolId;
  if (wrapTool) {
    if (toolId && wrapTool !== toolId) return;
    if (activeTool && wrapTool !== activeTool.id) return;
  }

  const ring = zone.querySelector('.dz-ring-fill');
  const label = zone.querySelector('.dz-pct');
  if (ring) {
    const offset = _RING_CIRC * (1 - pct / 100);
    ring.setAttribute('stroke-dashoffset', offset);
    ring.setAttribute('stroke', color);
  }
  if (label) label.textContent = `${pct}%`;
  // Also sync the SVG filter colour var
  wrap.style.setProperty('--dz-ring-color', color);
}

/**
 * After a successful save, wait briefly so the user sees "Saved successfully",
 * then reset the drop zone back to its tool-selected idle state ready for a new file.
 */
/** Remove all secondary tool panels (PDF tools, archive tools, image tools). */
function _removeAllPanels() {
  if (typeof removeSplitPanel === 'function') removeSplitPanel();
  if (typeof removeMergePanel === 'function') removeMergePanel();
  if (typeof removeAddPagesPanel === 'function') removeAddPagesPanel();
  if (typeof removeCompressPanel === 'function') removeCompressPanel();
  if (typeof removeEncryptPanel === 'function') removeEncryptPanel();
  if (typeof removeRotatePanel === 'function') removeRotatePanel();
  if (typeof removeEditorPanel === 'function') removeEditorPanel();
  if (typeof removeWatermarkPanel === 'function') removeWatermarkPanel();
  if (typeof removeExtractorPanel === 'function') removeExtractorPanel();
  if (typeof removePdfWordPanel === 'function') removePdfWordPanel();
  if (typeof removePdfExcelPanel === 'function') removePdfExcelPanel();
  if (typeof removePdfHtmlPanel === 'function') removePdfHtmlPanel();
  if (typeof removePdfTxtPanel === 'function') removePdfTxtPanel();
  if (typeof removePdfPptPanel === 'function') removePdfPptPanel();
  if (typeof removePdfImagesPanel === 'function') removePdfImagesPanel();
  if (typeof removeImagesPdfPanel === 'function') removeImagesPdfPanel();
  if (typeof removeArchiveCreatePanel === 'function') removeArchiveCreatePanel();
  if (typeof removeArchiveExtractPanel === 'function') removeArchiveExtractPanel();
  if (typeof removeArchiveInspectorPanel === 'function') removeArchiveInspectorPanel();
  if (typeof removeArchiveSplitterPanel === 'function') removeArchiveSplitterPanel();
  if (typeof removeArchiveMergerPanel === 'function') removeArchiveMergerPanel();
  if (typeof removeArchiveConvertPanel === 'function') removeArchiveConvertPanel();
  if (typeof removeArchiveProtectPanel === 'function') removeArchiveProtectPanel();
  if (typeof removeArchiveDuplicatePanel === 'function') removeArchiveDuplicatePanel();
  if (typeof removeDocxPdfPanel === 'function') {
    removeDocxPdfPanel(); removeDocxHtmlPanel(); removeDocxTxtPanel();
    removeDocxOdtPanel(); removeDocxEpubPanel(); removeDocxMdPanel();
  }
  if (typeof removeXlsxPdfPanel === 'function') {
    removeXlsxPdfPanel(); removeXlsxCsvPanel(); removeXlsxJsonPanel();
    removeXlsxHtmlPanel(); removeXlsxOdsPanel();
  }
  if (typeof removePptxPdfPanel === 'function') {
    removePptxPdfPanel(); removePptxHtmlPanel(); removePptxImagesPanel();
    removePptxOdpPanel(); removePptxTxtPanel(); removePptxRepairPanel();
  }
  if (typeof removeTxtPdfPanel === 'function') {
    removeTxtPdfPanel(); removeTxtDocxPanel(); removeTxtHtmlPanel();
    removeTxtMdPanel(); removeTxtEpubPanel(); removeTxtOdtPanel(); removeTxtRtfPanel();
  }
  if (typeof removeOdtPdfPanel === 'function') {
    removeOdtPdfPanel(); removeOdtDocxPanel(); removeOdtHtmlPanel();
    removeOdtTxtPanel(); removeOdtEpubPanel(); removeOdtMdPanel(); removeOdtRtfPanel();
  }
  if (typeof removeCsvJsonPanel === 'function') {
    removeCsvJsonPanel(); removeCsvXlsxPanel(); removeCsvHtmlPanel(); removeCsvMdPanel();
    removeCsvPdfPanel(); removeCsvTxtPanel(); removeCsvXmlPanel(); removeCsvSqlPanel();
  }
  Object.values(_EBOOK_TOOLS).forEach(({ r }) => r());
  if (typeof removeImagePreview === 'function') removeImagePreview();
  if (typeof removeImageCompressorPanel === 'function') removeImageCompressorPanel();
  if (typeof removeAudioCompressorPanel === 'function') removeAudioCompressorPanel();
  if (typeof removeJpgPngPanel === 'function') {
    removeJpgPngPanel(); removeJpgWebpPanel(); removeJpgPdfPanel(); removeJpgBmpPanel();
    removeJpgTiffPanel(); removeJpgIcoPanel(); removeJpgTxtPanel();
  }
  if (typeof removePngJpgPanel === 'function') {
    removePngJpgPanel(); removePngWebpPanel(); removePngPdfPanel(); removePngBmpPanel();
    removePngTiffPanel(); removePngIcoPanel(); removePngTxtPanel();
  }
  if (typeof removeWebpJpgPanel === 'function') {
    removeWebpJpgPanel(); removeWebpPngPanel(); removeWebpPdfPanel(); removeWebpBmpPanel();
    removeWebpTiffPanel(); removeWebpIcoPanel(); removeWebpTxtPanel();
  }
  if (typeof removeSvgPngPanel === 'function') {
    removeSvgPngPanel(); removeSvgJpgPanel(); removeSvgWebpPanel(); removeSvgPdfPanel();
  }
  if (typeof removeSliceCutterPanel === 'function') {
    removeSliceCutterPanel();
  if (typeof removeDownloaderPanel === 'function') removeDownloaderPanel();
  }
  const dz = document.getElementById('drop-zone');
  if (dz) {
    dz.querySelector('.dz-phone-panel')?.remove();
    dz.classList.remove('dz-has-phone-transfer');
  }
}

/**
 * After a successful save, wait briefly so the user sees "Saved successfully",
 * then reset the drop zone back to its tool-selected idle state ready for a new file.
 */
function _resetAfterSave(zone) {
  setTimeout(() => {
    _resetZoneContent(zone);
    clearBgJob();
    _removeAllPanels();
    const tool = getActiveTool();
    if (tool) _updateDropZone(tool);
  }, 1800);
}

/** Show download-ready state — card is centred inside the drop zone. */
function _showDownload(zone, filename, jobId, color, toolId) {
  const activeT = getActiveTool();
  if (!activeT) return;
  const currentBgJob = jobId ? getBgJob(jobId) : (toolId ? getBgJobForTool(toolId) : null);
  const tid = toolId || currentBgJob?.tool?.id || activeT?.id;
  if (tid && activeT.id !== tid) return;
  const onReset = () => {
    _resetZoneContent(zone);
    if (jobId) clearBgJob(jobId, true);
    else clearBgJob();
    _removeAllPanels();
    const t = getActiveTool();
    if (t) _updateDropZone(t);
  };

  if (currentBgJob && currentBgJob.blob) {
    showDownloadBlobCard(zone, currentBgJob.blob, filename, color, onReset, tid);
    return;
  }

  showDownload(zone, filename, jobId, color, onReset, tid);
}

/** Show error state. */
function _showError(zone, message) {
  _resetZoneContent(zone);
  zone.classList.add('dz-state-error');

  pushNotification({
    type: 'error',
    message: message
  });

  const wrap = document.createElement('div');
  wrap.className = 'dz-error-wrap';
  wrap.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none"
         xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="10" cy="10" r="8.5" stroke="#F87171" stroke-width="1.5"/>
      <line x1="10" y1="6" x2="10" y2="11" stroke="#F87171" stroke-width="1.7" stroke-linecap="round"/>
      <circle cx="10" cy="13.5" r="0.9" fill="#F87171"/>
    </svg>
    <span class="dz-error-msg">${_escHtml(message)}</span>`;
  zone.appendChild(wrap);
}

function _escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── DOWNLOAD HANDLER ─────────────────────────────────────────────────────────

async function _downloadFile(jobId, filename, color, wrap) {
  const btn = wrap.querySelector('.dz-dl-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }

  try {
    const res = await fetch(`${BACKEND}/api/download/${jobId}`);
    if (!res.ok) throw new Error(`Download failed (${res.status})`);

    const blob = await res.blob();
    const arrayBuf = await blob.arrayBuffer();
    const uint8 = new Uint8Array(arrayBuf);
    const chunkSize = 8192;
    let binary = '';
    for (let i = 0; i < uint8.length; i += chunkSize) {
      binary += String.fromCharCode(...uint8.subarray(i, i + chunkSize));
    }
    const base64 = btoa(binary);

    // Use Electron "Save As" dialog if available; fall back to browser anchor download
    if (window.toolceo && window.toolceo.saveFileAs) {
      const meta = buildConversionMeta({ outputFilename: filename });
      const savedPath = await window.toolceo.saveFileAs(filename, base64, meta);
      if (savedPath) {
        if (btn) { btn.disabled = false; btn.textContent = '✓ Saved'; btn.style.opacity = '0.6'; }
        const zone = document.getElementById('drop-zone');
        if (zone) _resetAfterSave(zone);
      } else {
        // User cancelled the dialog — re-enable button
        if (btn) { btn.disabled = false; btn.textContent = 'Save As…'; }
      }
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
      if (btn) { btn.disabled = false; btn.textContent = '✓ Downloaded'; btn.style.opacity = '0.6'; }
      const zone = document.getElementById('drop-zone');
      if (zone) _resetAfterSave(zone);
    }
  } catch (err) {
    if (btn) { btn.disabled = false; btn.textContent = 'Save As…'; }
    const zone = document.getElementById('drop-zone');
    if (zone) _showError(zone, `Download failed: ${err.message}`);
  }
}

// ─── SPLIT TOOL ───────────────────────────────────────────────────────────────
// All split-specific logic (panel, thumbnail, scan, submit) now lives in:
//   electron/ui/tools/documents/pdf_tools/splitter/splitter.js
// The imports at the top of this file delegate split handling there.

// ─── GENERIC SUBMIT FILE ──────────────────────────────────────────────────────

export async function handleExternalFiles(files) {
  return await _submitFile(files, { fromPhone: true });
}

function _tryOpenMultiPdfQuickMerge(files) {
  const fileArray = Array.from(files || []);
  if (fileArray.length < 2) return false;
  if (!fileArray.every((f) => _isPdfFile(f))) return false;
  const paths = fileArray
    .map((f) => window.toolceo?.getPathForFile?.(f) || f.path || '')
    .filter(Boolean);
  if (paths.length >= 2 && window.toolceo?.openQuickLaunch) {
    window.toolceo.openQuickLaunch(paths);
    return true;
  }
  return false;
}

async function _submitFile(files, { fromPhone = false } = {}) {
  const tool = getActiveTool();
  if (!tool) {
    if (_tryOpenMultiPdfQuickMerge(files)) return;
    showNoToolWarning();
    return;
  }
  if (!fromPhone && _blockDesktopUploadWhilePhonePaired()) return;

  const fileArray = Array.from(files);
  if (fileArray.length === 0) return;

  // Validate format for PDF tools
  if (PDF_TOOL_IDS.has(tool.id)) {
    const hasInvalid = fileArray.some((f) => !_isPdfFile(f));
    if (hasInvalid) {
      showInvalidPdfWarning();
      return;
    }
  }

  _rememberToolFiles(tool, fileArray);

  // Split tool has its own two-step flow — delegated to the splitter module
  if (tool.id === 'split') {
    return await handleSplitFilePicked(files[0]);
  }

  // Merge tool has its own multi-file queue flow — delegated to the merger module
  if (tool.id === 'merge') {
    return await handleMergeFilesPicked(files);
  }

  // Add Pages to PDF has its own target + sources queue flow — delegated to the add_pages module
  if (tool.id === 'add-pages') {
    return await handleAddPagesFilesPicked(files);
  }

  // Compress tool has its own settings-panel flow — delegated to the compressor module
  if (tool.id === 'compress') {
    return await handleCompressFilePicked(files[0]);
  }

  // Encrypt / Decrypt tool has its own settings-panel flow — delegated to the encrypt module
  if (tool.id === 'encrypt') {
    return await handleEncryptFilePicked(files[0]);
  }

  // Rotate tool has its own visual page grid flow — delegated to the rotate module
  if (tool.id === 'rotate') {
    return await handleRotateFilePicked(files[0]);
  }

  if (tool.id === 'editor') {
    return await handleEditorFilePicked(files[0]);
  }

  // Watermark tool has its own HD editor frame flow — delegated to the watermark module
  if (tool.id === 'watermark') {
    return await handleWatermarkFilePicked(files[0]);
  }

  // Extract Images has its own visual page-selection flow
  if (tool.id === 'extractor') {
    return await handleExtractorFilePicked(files[0]);
  }

  // PDF → DOCX converter has its own settings-panel flow
  if (tool.id === 'pdf-word') {
    handlePdfWordFilePicked(files[0]);
    return;
  }

  // PDF → XLSX converter has its own settings-panel flow
  if (tool.id === 'pdf-excel') {
    handlePdfExcelFilePicked(files[0]);
    return;
  }

  // PDF → HTML converter has its own settings-panel flow
  if (tool.id === 'pdf-html') {
    handlePdfHtmlFilePicked(files[0]);
    return;
  }

  // PDF → TXT extractor has its own settings-panel flow
  if (tool.id === 'pdf-txt') {
    handlePdfTxtFilePicked(files[0]);
    return;
  }

  // PDF → PPT converter has its own settings-panel flow
  if (tool.id === 'pdf-ppt') {
    handlePdfPptFilePicked(files[0]);
    return;
  }

  // PDF → Images converter has its own settings-panel flow
  if (tool.id === 'pdf-images') {
    handlePdfImagesFilePicked(files[0]);
    return;
  }

  // Images → PDF converter has its own multi-image queue flow
  if (tool.id === 'images-pdf') {
    return await handleImagesPdfFilesPicked(files);
  }

  // Archive create tools share the local multi-file queue flow.
  if (isArchiveCreateTool(tool.id)) {
    return await handleArchiveFilesPicked(files);
  }

  // Archive extract tools share the local extraction flow.
  if (isArchiveExtractTool(tool.id)) {
    handleArchiveExtractFilePicked(files[0]);
    return;
  }

  // Archive Inspector — read-only inspection tool
  if (tool.id === 'archive-inspect') {
    handleArchiveInspectorFilePicked(files[0]);
    return;
  }

  // Archive Splitter — single-file split to volume parts
  if (tool.id === 'archive-split') {
    handleArchiveSplitterFilePicked(files[0]);
    return;
  }

  // Archive Merger — multi-part merge queue
  if (tool.id === 'archive-merge') {
    return await handleArchiveMergerFilesPicked(files);
  }

  // Archive Protect — password-protect archive with AES-256
  if (tool.id === 'archive-protect') {
    handleArchiveProtectFilePicked(files[0], 'protect');
    return;
  }

  // Archive Unlock — remove password from encrypted archive
  if (tool.id === 'archive-unlock') {
    handleArchiveProtectFilePicked(files[0], 'unlock');
    return;
  }

  // Archive Duplicate Finder — detect duplicates and rebind
  if (tool.id === 'archive-duplicate') {
    handleArchiveDuplicateFilePicked(files[0]);
    return;
  }

  // Archive convert tools — dispatch via ARCHIVE_CONVERT_IDS set
  if (ARCHIVE_CONVERT_IDS.has(tool.id)) {
    handleArchiveConvertFilePicked(files[0], tool.id);
    return;
  }

  // Audio utility tools — dispatch by tool id
  if (tool.id === 'audio-trim') {
    handleAudioTrimmerFilePicked(files[0]);
    return;
  }
  if (tool.id === 'audio-beat-lab') {
    handleBeatLabFilePicked(files[0]);
    return;
  }

  // Audio Compressor — format-aware FFmpeg reduction presets
  if (tool.id === 'audio-compressor') {
    handleAudioCompressorFilePicked(files[0]);
    return;
  }

  // Audio conversion tools — dispatch by tool id
  if (AUDIO_TOOL_IDS.has(tool.id)) {
    handleAudioFilePicked(files[0], tool.id);
    return;
  }

  // DOCX conversion tools — dispatch by tool id
  if (tool.id === 'docx-pdf') { handleDocxPdfFilePicked(files[0]); return; }
  if (tool.id === 'docx-html') { handleDocxHtmlFilePicked(files[0]); return; }
  if (tool.id === 'docx-txt') { handleDocxTxtFilePicked(files[0]); return; }
  if (tool.id === 'docx-odt') { handleDocxOdtFilePicked(files[0]); return; }
  if (tool.id === 'docx-epub') { handleDocxEpubFilePicked(files[0]); return; }
  if (tool.id === 'docx-md') { handleDocxMdFilePicked(files[0]); return; }

  // PPTX conversion tools — dispatch by tool id
  if (tool.id === 'pptx-pdf') { handlePptxPdfFilePicked(files[0]); return; }
  if (tool.id === 'pptx-html') { handlePptxHtmlFilePicked(files[0]); return; }
  if (tool.id === 'pptx-images') { handlePptxImagesFilePicked(files[0]); return; }
  if (tool.id === 'pptx-odp') { handlePptxOdpFilePicked(files[0]); return; }
  if (tool.id === 'pptx-txt') { handlePptxTxtFilePicked(files[0]); return; }
  if (tool.id === 'pptx-repair') { handlePptxRepairFilePicked(files[0]); return; }

  // XLSX conversion tools — dispatch by tool id
  if (tool.id === 'xlsx-pdf') { handleXlsxPdfFilePicked(files[0]); return; }
  if (tool.id === 'xlsx-csv') { handleXlsxCsvFilePicked(files[0]); return; }
  if (tool.id === 'xlsx-json') { handleXlsxJsonFilePicked(files[0]); return; }
  if (tool.id === 'xlsx-html') { handleXlsxHtmlFilePicked(files[0]); return; }
  if (tool.id === 'xlsx-ods') { handleXlsxOdsFilePicked(files[0]); return; }

  // TXT conversion tools — dispatch by tool id
  if (tool.id === 'txt-pdf') { handleTxtPdfFilePicked(files[0]); return; }
  if (tool.id === 'txt-docx') { handleTxtDocxFilePicked(files[0]); return; }
  if (tool.id === 'txt-html') { handleTxtHtmlFilePicked(files[0]); return; }
  if (tool.id === 'txt-md') { handleTxtMdFilePicked(files[0]); return; }
  if (tool.id === 'txt-epub') { handleTxtEpubFilePicked(files[0]); return; }
  if (tool.id === 'txt-odt') { handleTxtOdtFilePicked(files[0]); return; }
  if (tool.id === 'txt-rtf') { handleTxtRtfFilePicked(files[0]); return; }

  // ODT conversion tools — dispatch by tool id
  if (tool.id === 'odt-pdf') { handleOdtPdfFilePicked(files[0]); return; }
  if (tool.id === 'odt-docx') { handleOdtDocxFilePicked(files[0]); return; }
  if (tool.id === 'odt-html') { handleOdtHtmlFilePicked(files[0]); return; }
  if (tool.id === 'odt-txt') { handleOdtTxtFilePicked(files[0]); return; }
  if (tool.id === 'odt-epub') { handleOdtEpubFilePicked(files[0]); return; }
  if (tool.id === 'odt-md') { handleOdtMdFilePicked(files[0]); return; }
  if (tool.id === 'odt-rtf') { handleOdtRtfFilePicked(files[0]); return; }

  // CSV conversion tools — dispatch by tool id
  if (tool.id === 'csv-json') { handleCsvJsonFilePicked(files[0]); return; }
  if (tool.id === 'csv-xlsx') { handleCsvXlsxFilePicked(files[0]); return; }
  if (tool.id === 'csv-html') { handleCsvHtmlFilePicked(files[0]); return; }
  if (tool.id === 'csv-md') { handleCsvMdFilePicked(files[0]); return; }
  if (tool.id === 'csv-pdf') { handleCsvPdfFilePicked(files[0]); return; }
  if (tool.id === 'csv-txt') { handleCsvTxtFilePicked(files[0]); return; }
  if (tool.id === 'csv-xml') { handleCsvXmlFilePicked(files[0]); return; }
  if (tool.id === 'csv-sql') { handleCsvSqlFilePicked(files[0]); return; }

  // JPG conversion tools — pass ALL files (multi-select supported; base handles dedup)
  if (tool.id === 'jpg-png') return await handleJpgPngFilePicked(files);
  if (tool.id === 'jpg-webp') return await handleJpgWebpFilePicked(files);
  if (tool.id === 'jpg-pdf') return await handleJpgPdfFilePicked(files);
  if (tool.id === 'jpg-bmp') return await handleJpgBmpFilePicked(files);
  if (tool.id === 'jpg-tiff') return await handleJpgTiffFilePicked(files);
  if (tool.id === 'jpg-ico') return await handleJpgIcoFilePicked(files);
  if (tool.id === 'jpg-txt') return await handleJpgTxtFilePicked(files);

  // PNG conversion tools — dispatch by tool id
  if (tool.id === 'png-jpg') return await handlePngJpgFilePicked(files);
  if (tool.id === 'png-webp') return await handlePngWebpFilePicked(files);
  if (tool.id === 'png-pdf') return await handlePngPdfFilePicked(files);
  if (tool.id === 'png-bmp') return await handlePngBmpFilePicked(files);
  if (tool.id === 'png-tiff') return await handlePngTiffFilePicked(files);
  if (tool.id === 'png-ico') return await handlePngIcoFilePicked(files);
  if (tool.id === 'png-txt') return await handlePngTxtFilePicked(files);

  // WEBP conversion tools — dispatch by tool id
  if (tool.id === 'webp-jpg') return await handleWebpJpgFilePicked(files);
  if (tool.id === 'webp-png') return await handleWebpPngFilePicked(files);
  if (tool.id === 'webp-pdf') return await handleWebpPdfFilePicked(files);
  if (tool.id === 'webp-bmp') return await handleWebpBmpFilePicked(files);
  if (tool.id === 'webp-tiff') return await handleWebpTiffFilePicked(files);
  if (tool.id === 'webp-ico') return await handleWebpIcoFilePicked(files);
  if (tool.id === 'webp-txt') return await handleWebpTxtFilePicked(files);

  // SVG conversion tools — dispatch by tool id
  if (tool.id === 'svg-png') return await handleSvgPngFilePicked(files);
  if (tool.id === 'svg-jpg') return await handleSvgJpgFilePicked(files);
  if (tool.id === 'svg-webp') return await handleSvgWebpFilePicked(files);
  if (tool.id === 'svg-pdf') return await handleSvgPdfFilePicked(files);

  // Image Compressor — dispatch before generic preview fallback
  if (tool.id === 'image_compressor') {
    return await handleImageCompressorFilesPicked(files);
  }

  // Images category tools — dispatch to HD preview handler
  if (isImageTool(tool.id)) {
    handleImageFilePicked(files[0]);
    return;
  }

  // eBook conversion tools — dispatch via lookup table
  if (_EBOOK_TOOLS[tool.id]) {
    _EBOOK_TOOLS[tool.id].h(files[0]);
    return;
  }

  // Slice Cutter — custom crop tool
  if (tool.id === 'slice-cutter') {
    handleSliceCutterFilePicked(files[0]);
    return;
  }

  const endpoint = ENDPOINT_MAP[tool.id];
  if (!endpoint) {
    const zone = document.getElementById('drop-zone');
    if (zone) _showError(zone, `No backend endpoint configured for tool "${tool.label}".`);
    return;
  }

  const zone = document.getElementById('drop-zone');
  const color = tool.color || '#00E5C0';

  // ── Build form data ────────────────────────────────────────────────────────
  const fd = new FormData();
  if (endpoint.multi) {
    Array.from(files).forEach((f) => fd.append('files', f));
  } else {
    fd.append('file', files[0]);
  }

  // ── Show initial progress ──────────────────────────────────────────────────
  _showProgress(zone, 0, color);

  // Register job immediately so bar appears if user switches tools during upload
  const earlyFilename = files[0] ? files[0].name : 'processed_file';
  setBgJob({ jobId: null, tool, filename: earlyFilename, progress: 5, state: 'submitting', sse: null });

  // ── POST to backend ────────────────────────────────────────────────────────
  let jobId;
  try {
    const res = await fetch(endpoint.url, { method: 'POST', body: fd });
    const json = await res.json();
    if (!res.ok) {
      const detail = json.detail;
      const msg = Array.isArray(detail)
        ? detail.map((d) => d.msg || JSON.stringify(d)).join('; ')
        : (typeof detail === 'string' ? detail : JSON.stringify(detail));
      throw new Error(msg || `Server error ${res.status}`);
    }
    jobId = json.job_id;
  } catch (err) {
    _showError(zone, `Upload failed: ${err.message}`);
    clearBgJob();
    return;
  }

  // ── Subscribe to SSE progress ──────────────────────────────────────────────
  const sse = new EventSource(`${BACKEND}/api/progress/${jobId}`);
  let lastPct = 0;

  // Upgrade from 'submitting' to 'running' now that we have a real jobId + SSE
  setBgJob({ jobId, tool, filename: earlyFilename, progress: 10, state: 'running', sse });

  sse.onmessage = (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }

    const { state, progress, error } = data;
    const pct = typeof progress === 'number' ? progress : lastPct;
    lastPct = pct;

    const bg = getBgJob(jobId);
    if (bg && bg.jobId === jobId) {
      bg.progress = Math.max(10, Math.min(100, pct));
      // Don't mark NO_IMAGES as 'error' — it will be silently cleared below.
      const isNoImages = state === 'error' && error && error.startsWith('NO_IMAGES:');
      bg.state = state === 'done' ? 'done' : (state === 'error' && !isNoImages ? 'error' : 'running');
      if (data.filename) bg.filename = data.filename;
      syncBgJobBar();
    }

    if (state === 'running' || state === 'pending') {
      const displayPct = Math.max(10, Math.min(90, pct));
      if (getActiveTool()?.id === tool.id) {
        _updateProgress(zone, displayPct, color, tool.id);
      }
      return;
    }

    sse.close();

    if (state === 'done') {
      // Only update the drop zone if the user is still on this tool.
      // If they navigated away, the bg-job-bar already provides the Save button.
      if (getActiveTool()?.id === tool.id) {
        _updateProgress(zone, 100, color, tool.id);
        const dlName = data.filename || `output_${jobId.slice(0, 8)}`;
        setTimeout(() => _showDownload(zone, dlName, jobId, color, tool.id), 200);
        smoothScrollTo(document.getElementById('main-content'), 0, 220);
      }
      return;
    }

    if (state === 'error') {
      // ── "No images" is not a real failure — show a graceful notification ──
      const NO_IMAGES_PREFIX = 'NO_IMAGES:';
      if (error && error.startsWith(NO_IMAGES_PREFIX)) {
        const friendlyMsg = 'No images were found in the selected file.';
        // Show a graceful info/warning notification (not red error)
        pushNotification({
          type: 'info',
          message: friendlyMsg,
          autoDismiss: false,
        });
        // Reset drop zone back to idle — no red error state
        if (getActiveTool()?.id === tool.id) {
          _resetZoneContent(zone);
        }
        // Remove the bg-job silently so "Failed" badge never appears
        clearBgJob(jobId, true);
        return;
      }
      if (getActiveTool()?.id === tool.id) {
        _showError(zone, error || 'Processing failed. Please try again.');
      }
    }
  };

  sse.onerror = () => {
    sse.close();
    if (getActiveTool()?.id === tool.id) {
      _showError(zone, 'Lost connection to backend. Is the server running?');
    }
  };
}

// ─── CLIPBOARD PASTE HANDLER ──────────────────────────────────────────────────

async function _handlePasteFromClipboard() {
  const tool = getActiveTool();
  if (tool?.id === 'long-screen-shot' || tool?.id === 'audio-record' || tool?.id === 'downloader') return;
  if (!tool) {
    showNoToolWarning();
    return;
  }

  const dropZone = document.getElementById('drop-zone');
  if (_blockDesktopUploadWhilePhonePaired(dropZone)) return;
  if (dropZone) {
    if (
      dropZone.classList.contains('dz-state-processing') ||
      dropZone.classList.contains('dz-state-scanning') ||
      dropZone.classList.contains('dz-state-done') ||
      dropZone.classList.contains('dz-has-extract-done') ||
      dropZone.classList.contains('dz-has-thumb') ||
      dropZone.classList.contains('dz-has-compress-thumb') ||
      dropZone.classList.contains('dz-has-audio-compress-thumb') ||
      dropZone.classList.contains('dz-has-ebook-thumb') ||
      dropZone.classList.contains('dz-has-recorder') ||
      dropZone.classList.contains('dz-has-encrypt-thumb') ||
      dropZone.classList.contains('dz-has-merge-thumbs') ||
      dropZone.querySelector('.dz-pdf-thumb-wrap, .dz-compress-thumb-wrap, .dz-audio-compress-thumb-wrap, .dz-encrypt-thumb-wrap, .dz-merge-thumb-strip, .dz-ebook-thumb-wrap')
    ) {
      return;
    }
  }

  try {
    const files = [];

    // Method 1: Electron IPC (reads OS-copied files or clipboard images directly)
    if (window.toolceo && window.toolceo.readClipboardFile) {
      const result = await window.toolceo.readClipboardFile();
      if (result.ok && result.buffer) {
        const blob = new Blob([result.buffer], { type: result.type || 'application/octet-stream' });
        const file = new File([blob], result.name || 'clipboard_file', {
          type: result.type || 'application/octet-stream',
          lastModified: Date.now(),
        });
        files.push(file);
      }
    }

    // Method 2: Web Navigator Clipboard API fallback
    if (files.length === 0 && navigator.clipboard && navigator.clipboard.read) {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          for (const type of item.types) {
            if (type.startsWith('image/') || type === 'application/pdf' || type.startsWith('video/') || type.startsWith('audio/')) {
              const blob = await item.getType(type);
              const ext = type.split('/')[1] || 'bin';
              const fname = `clipboard_file_${Date.now()}.${ext === 'jpeg' ? 'jpg' : ext}`;
              const file = new File([blob], fname, { type: blob.type, lastModified: Date.now() });
              files.push(file);
              break;
            }
          }
        }
      } catch (_) { }
    }

    // Method 3: Text file path fallback
    if (files.length === 0 && navigator.clipboard && navigator.clipboard.readText) {
      try {
        const text = await navigator.clipboard.readText();
        if (text && (text.includes(':\\') || text.startsWith('/') || text.startsWith('file://'))) {
          const cleanPath = text.trim().replace(/^file:\/\/\/?/, '');
          if (window.toolceo && window.toolceo.readLocalFile) {
            const res = await window.toolceo.readLocalFile(cleanPath);
            if (res.ok) {
              const blob = new Blob([res.buffer], { type: 'application/octet-stream' });
              const file = new File([blob], res.name, { type: 'application/octet-stream', lastModified: Date.now() });
              files.push(file);
            }
          }
        }
      } catch (_) { }
    }

    if (files.length > 0) {
      if (tool.id === 'editor' && files[0]?.type?.startsWith('image/') && insertImageIntoActiveEditor(files[0])) {
        pushNotification({
          type: 'info',
          message: 'Image Pasted',
          detail: 'Image added to the current PDF page.',
        });
        return;
      }

      pushNotification({
        type: 'info',
        message: 'File Pasted from Clipboard',
        detail: files[0].name,
      });
      _submitFile(files);
    } else {
      pushNotification({
        type: 'warning',
        message: 'No File Found in Clipboard',
        detail: 'Copy a file, screenshot, or document first, then click Paste.',
      });
    }
  } catch (err) {
    console.error('Clipboard paste failed:', err);
    pushNotification({
      type: 'warning',
      message: 'Paste Failed',
      detail: err.message || 'Unable to access clipboard data.',
    });
  }
}

// ─── INIT ─────────────────────────────────────────────────────────────────────

export function initDropZone() {
  const dropZone = document.getElementById('drop-zone');
  const fileInput = document.getElementById('file-input');

  if (!dropZone || !fileInput) return;

  onToolChange(_updateDropZone);

  document.addEventListener('click', (e) => {
    if (!_isRestoreGuardActive() || !_isDropZoneControlClick(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    _showRestoreWaitNotice();
  }, true);

  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    if (_isClearAllClick(target)) {
      notifyDesktopClear(getActiveTool()?.id || null);
    } else if (_isFileRemoveClick(target)) {
      notifyDesktopFileRemove(_removeControlFilename(target), getActiveTool()?.id || null);
    }

    if (_isForgetFilesClick(target)) {
      _clearActiveToolFiles();
      return;
    }

    _captureActiveToolSnapshot();
  }, true);

  document.addEventListener('tool-file-restore-requested', (e) => {
    const tool = e.detail && e.detail.tool ? e.detail.tool : getActiveTool();
    const reason = e.detail && e.detail.reason;
    if (tool) _restoreToolFiles(tool, { resetToolUi: true, showScan: reason === 'progress-cancel' });
  });

  // Note: 'bg-job-switch' (clicking the background progress bar / card or "View Tool")
  // is handled centrally in navigation.js via navigateToTool() to guarantee
  // that the tool loads in its actual parent category & format card page.

  // When a background job is cleared or dismissed:
  // 1. NEVER touch the active tool's drop zone or loaded files if the cleared job
  //    belongs to a different tool!
  // 2. Even if it belongs to the active tool, NEVER remove any loaded files, queues,
  //    or active configuration panels (e.g. split, merge, archive, compressor panels).
  // 3. Only remove that specific job's progress ring or completed download card overlay.
  document.addEventListener('bg-job-cleared', (e) => {
    const zone = document.getElementById('drop-zone');
    if (!zone) return;

    const activeTool = getActiveTool();
    const clearedToolId = e && e.detail && e.detail.toolId;
    const clearedJobId = e && e.detail && (e.detail.jobId || e.detail.clientId);

    // If the cleared job belongs to a different tool, NEVER touch the active tool's drop zone!
    if (!activeTool || !clearedToolId || activeTool.id !== clearedToolId) {
      return;
    }

    // Even on the same tool: if the user currently has an active panel or loaded files,
    // NEVER remove those panels or loaded files!
    const hasLoadedPanel = document.querySelector(
      '#split-panel, #merge-panel, #compress-panel, #encrypt-panel, #rotate-panel, #add-pages-panel, ' +
      '#editor-panel, #watermark-panel, #extractor-panel, ' +
      '#archive-create-panel, #archive-extract-panel, #archive-convert-panel, #archive-inspector-panel, #archive-splitter-panel, #archive-merger-panel, #archive-protect-panel, #archive-duplicate-panel, ' +
      '#audio-settings-panel, #audio-compress-settings-panel, ' +
      '#image-compressor-panel, .split-info-panel, .merge-queue-panel, .compress-settings-panel, .encrypt-settings-panel, ' +
      '.extractor-info-panel, .imgcmp-panel, .cmp-panel, .enc-panel, .image-preview-container, .ebook-settings-panel, ' +
      '.docx-panel, .xlsx-panel, .pptx-panel, .txt-panel, .odt-panel, .csv-panel, .sc-workspace'
    );
    const hasLoadedThumb = zone.querySelector(
      '.dz-pdf-thumb-wrap, .dz-compress-thumb-wrap, .dz-encrypt-thumb-wrap, .dz-merge-thumb-strip, ' +
      '.dz-pdf-word-thumb-wrap, .dz-pdf-excel-thumb-wrap, .dz-pdf-html-thumb-wrap, .dz-pdf-txt-thumb-wrap, ' +
      '.dz-ebook-thumb-wrap, .dz-audio-compress-thumb-wrap, .dz-docx-thumb-wrap, .dz-pptx-thumb-wrap, .dz-xlsx-thumb-wrap, .dz-txt-thumb-wrap, ' +
      '.dz-odt-thumb-wrap, .dz-csv-thumb-wrap, .dz-img-preview-wrap, .dz-jpg-thumb-strip, .dz-png-thumb-strip, ' +
      '.dz-webp-thumb-strip, .dz-svg-thumb-strip, .dz-archive-thumb-strip, .dz-extract-thumb-wrap, .dz-arc-conv-thumb-wrap, ' +
      '.dz-inspect-thumb-wrap, .dz-split-thumb-wrap, .dz-merge-arc-strip, .dz-arc-protect-thumb-wrap, .dz-arc-duplicate-thumb-wrap, .dz-imgcmp-thumb-strip'
    );

    // If the tool has loaded file(s) or panels ready for execution, do not wipe them
    if (hasLoadedPanel || hasLoadedThumb) {
      return;
    }

    // Only clean up the progress ring or download card overlay if it belongs to this cleared job
    const progressWrap = zone.querySelector('.dz-progress-wrap');
    if (progressWrap) {
      const wrapOwner = progressWrap.dataset.toolId;
      if (!wrapOwner || wrapOwner === clearedToolId) {
        progressWrap.remove();
        zone.classList.remove('dz-state-processing', 'dz-state-scanning');
      }
    }

    const downloadCard = zone.querySelector('.dz-download-card, .dz-download-wrap');
    if (downloadCard) {
      const cardJobId = downloadCard.dataset.jobId || downloadCard.querySelector('[data-job-id]')?.dataset?.jobId;
      if (!cardJobId || !clearedJobId || String(cardJobId) === String(clearedJobId)) {
        downloadCard.remove();
        zone.classList.remove('dz-state-done');
      }
    }

    const errorCard = zone.querySelector('.dz-error-card, .dz-error-wrap');
    if (errorCard) {
      errorCard.remove();
      zone.classList.remove('dz-state-error');
    }
  });

  // ── Paste Button Click ────────────────────────────────────────────────────
  const pasteBtn = document.getElementById('dz-paste-btn');
  if (pasteBtn) {
    pasteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      _handlePasteFromClipboard();
    });
  }

  // ── From Phone Button Click ───────────────────────────────────────────────
  const phoneBtn = document.getElementById('dz-phone-btn');
  if (phoneBtn) {
    window.toolceo?.isPhoneTransferInstalled?.().then((installed) => {
      phoneBtn.hidden = !installed;
    }).catch(() => { phoneBtn.hidden = true; });
    window.toolceo?.onPhoneTransferInstalledChanged?.((installed) => {
      phoneBtn.hidden = !installed;
    });
    phoneBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (phoneBtn.hidden) return;
      const tool = getActiveTool();
      if (!tool) {
        showNoToolWarning();
        return;
      }
      import('./mobileTransferModal.js').then(({ openMobileTransferModal }) => {
        openMobileTransferModal();
      }).catch(err => console.error('[dropzone] Failed to open mobile transfer modal:', err));
    });
  }

  // ── Global Keyboard Paste Event (Ctrl+V / Cmd+V) ──────────────────────────
  window.addEventListener('paste', async (e) => {
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable)) {
      return;
    }

    const tool = getActiveTool();
    if (!tool) return;
    if (_blockDesktopUploadWhilePhonePaired()) return;
    if (tool.id === 'long-screen-shot' || tool.id === 'audio-record' || tool.id === 'downloader') return;

    if (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length > 0) {
      e.preventDefault();
      const files = Array.from(e.clipboardData.files);
      if (tool.id === 'editor' && files[0]?.type?.startsWith('image/') && insertImageIntoActiveEditor(files[0])) {
        pushNotification({
          type: 'info',
          message: 'Image Pasted',
          detail: 'Image added to the current PDF page.',
        });
        return;
      }
      pushNotification({
        type: 'info',
        message: 'File Pasted from Clipboard',
        detail: files[0].name,
      });
      _submitFile(files);
      return;
    }

    if (e.clipboardData && e.clipboardData.items) {
      const files = [];
      for (const item of e.clipboardData.items) {
        if (item.kind === 'file') {
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        if (tool.id === 'editor' && files[0]?.type?.startsWith('image/') && insertImageIntoActiveEditor(files[0])) {
          pushNotification({
            type: 'info',
            message: 'Image Pasted',
            detail: 'Image added to the current PDF page.',
          });
          return;
        }
        pushNotification({
          type: 'info',
          message: 'File Pasted from Clipboard',
          detail: files[0].name,
        });
        _submitFile(files);
        return;
      }
    }

    _handlePasteFromClipboard();
  });

  // ── Click ──────────────────────────────────────────────────────────────────
  dropZone.addEventListener('click', (e) => {
    if (!_isPhonePairedZone(dropZone)) return;
    const addEl = e.target.closest(_PHONE_ADD_FILE_SELECTOR);
    if (!addEl) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    _blockDesktopUploadWhilePhonePaired(dropZone);
  }, true);

  dropZone.addEventListener('click', (e) => {
    if (e.target === fileInput) return;
    if (getActiveTool()?.id === 'long-screen-shot' || getActiveTool()?.id === 'audio-record' || getActiveTool()?.id === 'downloader') return;
    // Don't open file picker when clicking interactive elements from any tool panel
    if (e.target.closest(
      '.dz-phone-panel, .dz-phone-live-badge, .dz-download-wrap, .dz-error-wrap, .dz-pdf-thumb-remove, ' +
      '.dz-merge-card-remove, .dz-merge-add-btn, .merge-queue-panel, .split-info-panel, ' +
      '.compress-settings-panel, .dz-compress-thumb-remove, .cmp-panel, ' +
      '.encrypt-settings-panel, .dz-encrypt-thumb-remove, .enc-panel, .extractor-info-panel, .dz-editor-thumb-remove, .dz-paste-btn, .dz-phone-btn, .dz-actions-wrap, ' +
      '.dz-pdf-word-thumb-wrap, .dz-pdf-excel-thumb-wrap, .dz-pdf-html-thumb-wrap, .dz-pdf-txt-thumb-wrap, ' +
      '.imgcmp-panel, .dz-imgcmp-add-btn, .dz-imgcmp-card-remove, ' +
      '.dz-arc-conv-thumb-wrap, .dz-extract-thumb-wrap'
    )) return;
    if (!getActiveTool()) {
      if (_tryOpenMultiPdfQuickMerge(e.dataTransfer?.files)) return;
      showNoToolWarning();
      return;
    }
    // If already processing, scanning, done, phone transfer active, or a file thumbnail is currently loaded, do not open file window
    if (dropZone.classList.contains('dz-has-phone-transfer')) return;
    if (_blockDesktopUploadWhilePhonePaired(dropZone)) return;
    if (dropZone.classList.contains('dz-state-processing')) return;
    if (dropZone.classList.contains('dz-state-scanning')) return;
    if (dropZone.classList.contains('dz-state-done')) return;
    if (dropZone.classList.contains('dz-has-extract-done')) return;
    if (
      dropZone.classList.contains('dz-has-thumb') ||
      dropZone.classList.contains('dz-has-compress-thumb') ||
      dropZone.classList.contains('dz-has-audio-compress-thumb') ||
      dropZone.classList.contains('dz-has-ebook-thumb') ||
      dropZone.classList.contains('dz-has-recorder') ||
      dropZone.classList.contains('dz-has-encrypt-thumb') ||
      dropZone.classList.contains('dz-has-merge-thumbs') ||
      dropZone.classList.contains('dz-has-pdf-word-thumb') ||
      dropZone.classList.contains('dz-has-pdf-excel-thumb') ||
      dropZone.classList.contains('dz-has-pdf-html-thumb') ||
      dropZone.classList.contains('dz-has-pdf-txt-thumb') ||
      dropZone.classList.contains('dz-has-imgpdf-thumbs') ||
      dropZone.classList.contains('dz-has-arc-conv-thumb') ||
      dropZone.classList.contains('dz-has-extract-thumb') ||
      dropZone.classList.contains('dz-has-archive-thumbs') ||
      dropZone.classList.contains('dz-has-arc-merge-thumbs') ||
      dropZone.querySelector('.dz-pdf-thumb-wrap, .dz-compress-thumb-wrap, .dz-audio-compress-thumb-wrap, .dz-encrypt-thumb-wrap, .dz-merge-thumb-strip, .dz-ebook-thumb-wrap')
    ) {
      return;
    }
    // For merge tool with existing queue, a zone click adds more files
    const tool = getActiveTool();
    fileInput.webkitdirectory = false;
    // PNG/WEBP tools with an existing queue: clicking zone opens the picker to add more
    if (
      (tool && tool.id.startsWith('png-') && dropZone.classList.contains('dz-has-png-thumbs')) ||
      (tool && tool.id.startsWith('webp-') && dropZone.classList.contains('dz-has-webp-thumbs'))
    ) {
      const accept = tool.id.startsWith('png-') ? 'image/png,.png' : 'image/webp,.webp';
      fileInput.multiple = true;
      fileInput.accept = accept;
      fileInput.click();
      return;
    }
    // Image Compressor with existing queue: clicking zone opens picker to add more
    if (tool && tool.id === 'image_compressor' && dropZone.classList.contains('dz-has-imgcmp-thumbs')) {
      fileInput.multiple = true;
      fileInput.accept = 'image/*,.jpg,.jpeg,.png,.webp,.avif,.gif,.bmp,.dib,.tiff,.tif,.ico,.heic,.heif,.svg';
      fileInput.click();
      return;
    }
    if (tool && tool.id === 'merge') {
      fileInput.multiple = true;
      fileInput.accept = '.pdf,application/pdf';
    } else if (tool && tool.id === 'images-pdf') {
      fileInput.multiple = true;
      fileInput.accept = 'image/*';
    } else if (tool && tool.id.startsWith('jpg-')) {
      // JPG tools support multi-select from the OS picker
      fileInput.multiple = true;
      fileInput.accept = 'image/jpeg,.jpg,.jpeg';
    } else if (tool && tool.id.startsWith('png-')) {
      // PNG tools support multi-select from the OS picker
      fileInput.multiple = true;
      fileInput.accept = 'image/png,.png';
    } else if (tool && tool.id.startsWith('webp-')) {
      // WEBP tools support multi-select from the OS picker
      fileInput.multiple = true;
      fileInput.accept = 'image/webp,.webp';
    } else if (tool && tool.id === 'encrypt') {
      fileInput.multiple = false;
      fileInput.accept = '.pdf,.tceo,application/pdf,application/octet-stream';
    } else if (tool && tool.id === 'image_compressor') {
      fileInput.multiple = true;
      fileInput.accept = 'image/*,.jpg,.jpeg,.png,.webp,.avif,.gif,.bmp,.dib,.tiff,.tif,.ico,.heic,.heif,.svg';
    } else if (tool && tool.id === 'archive-merge') {
      fileInput.multiple = true;
      fileInput.accept = '*/*';
    } else if (tool && tool.id === 'archive-protect') {
      fileInput.multiple = false;
      fileInput.accept = '.zip,.7z,.rar,.tar,.tar.gz,.tar.bz2,.tar.xz,.gz,.bz2,.xz,.wim,.iso,.cab';
    } else if (tool && tool.id === 'archive-unlock') {
      fileInput.multiple = false;
      fileInput.accept = '.zip,.7z,.rar,.tar,.tar.gz,.tar.bz2,.tar.xz,.gz,.bz2,.xz';
    } else if (tool && tool.id === 'archive-duplicate') {
      fileInput.multiple = false;
      fileInput.accept = '.zip,.7z,.rar,.tar,.tar.gz,.tar.bz2,.tar.xz,.gz,.bz2,.xz,.wim';
    } else if (tool && isArchiveCreateTool(tool.id)) {
      fileInput.multiple = true;
      fileInput.accept = '*/*';
      fileInput.webkitdirectory = tool.id.startsWith('archive-folder-');
    } else if (tool && isArchiveExtractTool(tool.id)) {
      fileInput.multiple = false;
      const _EXTRACT_ACCEPTS = {
        'archive-extract-zip': '.zip,application/zip',
        'archive-extract-rar': '.rar,application/x-rar-compressed,application/vnd.rar',
        'archive-extract-7z': '.7z,application/x-7z-compressed',
        'archive-extract-tar': '.tar,application/x-tar',
        'archive-extract-tar-gz': '.tar.gz,.tgz,application/gzip',
        'archive-extract-tar-bz2': '.tar.bz2,.tbz2,application/x-bzip2',
        'archive-extract-tar-xz': '.tar.xz,.txz,application/x-xz',
        'archive-extract-gz': '.gz,application/gzip',
        'archive-extract-bz2': '.bz2,application/x-bzip2',
        'archive-extract-xz': '.xz,application/x-xz',
        'archive-extract-cab': '.cab,application/vnd.ms-cab-compressed',
        'archive-extract-iso': '.iso,application/x-iso9660-image',
        'archive-extract-dmg': '.dmg,application/x-apple-diskimage',
      };
      fileInput.accept = _EXTRACT_ACCEPTS[tool.id] || '*/*';
    } else if (tool && ARCHIVE_CONVERT_IDS.has(tool.id)) {
      const _CONVERT_ACCEPTS = {
        'arc-zip-to-7z': '.zip,application/zip',
        'arc-zip-to-tar': '.zip,application/zip',
        'arc-zip-to-tar-gz': '.zip,application/zip',
        'arc-zip-to-rar': '.zip,application/zip',

        'arc-tar-to-zip': '.tar,application/x-tar',
        'arc-tar-to-7z': '.tar,application/x-tar',
        'arc-tar-to-gz': '.tar,application/x-tar',
        'arc-tar-to-rar': '.tar,application/x-tar',

        'arc-7z-to-zip': '.7z,application/x-7z-compressed',
        'arc-7z-to-tar': '.7z,application/x-7z-compressed',
        'arc-7z-to-tar-gz': '.7z,application/x-7z-compressed',
        'arc-7z-to-rar': '.7z,application/x-7z-compressed',

        'arc-tar-gz-to-zip': '.tar.gz,.tgz,application/gzip',
        'arc-tar-gz-to-7z': '.tar.gz,.tgz,application/gzip',
        'arc-tar-gz-to-tar': '.tar.gz,.tgz,application/gzip',
        'arc-tar-gz-to-rar': '.tar.gz,.tgz,application/gzip',

        'arc-rar-to-zip': '.rar,application/x-rar-compressed,application/vnd.rar',
        'arc-rar-to-7z': '.rar,application/x-rar-compressed,application/vnd.rar',
        'arc-rar-to-tar': '.rar,application/x-rar-compressed,application/vnd.rar',
        'arc-rar-to-tar-gz': '.rar,application/x-rar-compressed,application/vnd.rar',
      };
      fileInput.multiple = false;
      fileInput.accept = _CONVERT_ACCEPTS[tool.id] || '*/*';
    } else if (tool) {
      // ── Per-format image accept filters ──────────────────────────────────────
      const _IMG_ACCEPT = {
        // Top-level image category entry tools
        'jpg': 'image/jpeg,.jpg,.jpeg',
        'png': 'image/png,.png',
        'webp': 'image/webp,.webp',
        'gif': 'image/gif,.gif',
        'bmp': 'image/bmp,.bmp',
        'tiff': 'image/tiff,.tiff,.tif',
        'svg': 'image/svg+xml,.svg',
      };
      const imgAccept = _IMG_ACCEPT[tool.id];
      if (imgAccept) {
        fileInput.multiple = false;
        fileInput.accept = imgAccept;
      } else if (tool.id === 'audio-trim' || tool.id === 'audio-compressor' || tool.id === 'audio-beat-lab') {
        fileInput.multiple = false;
        fileInput.accept = '.mp3,.wav,.flac,.aac,.ogg,.m4a,.opus,.wma,audio/*';
      } else if (AUDIO_TOOL_IDS.has(tool.id)) {
        const src = tool.id.replace(/^audio-/, '').split('-to-')[0];
        fileInput.multiple = false;
        fileInput.accept = src ? `.${src},audio/*` : 'audio/*';
      } else {
        fileInput.multiple = false;
        fileInput.accept = PDF_TOOL_IDS.has(tool.id) ? '.pdf,application/pdf' : '*/*';
      }
    } else {
      fileInput.multiple = false;
      fileInput.accept = '*/*';
    }
    fileInput.click();
  });

  // ── File input change ──────────────────────────────────────────────────────
  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files.length > 0) {
      _submitFile(fileInput.files);
      fileInput.value = '';
    }
  });

  // ── Drag over ─────────────────────────────────────────────────────────────
  dropZone.addEventListener('dragover', (e) => {
    if (getActiveTool()?.id === 'long-screen-shot' || getActiveTool()?.id === 'audio-record' || getActiveTool()?.id === 'downloader') {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
      return;
    }
    // Skip if a card reorder drag is in progress — prevents the zone from
    // adding drag-active class and reflowing/expanding during PDF reordering.
    if (dropZone.dataset.cardDragging) { e.preventDefault(); return; }
    e.preventDefault();
    if (_isPhonePairedZone(dropZone)) return;
    dropZone.classList.add('drag-active');
  });

  // ── Drag leave ────────────────────────────────────────────────────────────
  dropZone.addEventListener('dragleave', () => {
    if (dropZone.dataset.cardDragging) return;
    dropZone.classList.remove('drag-active');
  });

  // ── Drop ──────────────────────────────────────────────────────────────────
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-active');
    if (getActiveTool()?.id === 'long-screen-shot' || getActiveTool()?.id === 'audio-record' || getActiveTool()?.id === 'downloader') return;
    if (!getActiveTool()) {
      if (_tryOpenMultiPdfQuickMerge(e.dataTransfer?.files)) return;
      showNoToolWarning();
      return;
    }
    if (_blockDesktopUploadWhilePhonePaired(dropZone)) return;
    if (dropZone.classList.contains('dz-state-processing')) return;
    if (dropZone.classList.contains('dz-state-scanning')) return;
    if (dropZone.classList.contains('dz-state-done')) return;
    if (dropZone.classList.contains('dz-has-extract-done')) return;
    // For JPG/PNG/WEBP tools with a queue already shown, let additional drops add to the queue
    if (dropZone.classList.contains('dz-has-jpg-thumbs') ||
      dropZone.classList.contains('dz-has-png-thumbs') ||
      dropZone.classList.contains('dz-has-webp-thumbs') ||
      dropZone.classList.contains('dz-has-imgcmp-thumbs')) {
      if (e.dataTransfer.files.length > 0) _submitFile(e.dataTransfer.files);
      return;
    }
    if (
      dropZone.classList.contains('dz-has-thumb') ||
      dropZone.classList.contains('dz-has-compress-thumb') ||
      dropZone.classList.contains('dz-has-audio-compress-thumb') ||
      dropZone.classList.contains('dz-has-encrypt-thumb') ||
      dropZone.classList.contains('dz-has-merge-thumbs') ||
      dropZone.classList.contains('dz-has-imgpdf-thumbs') ||
      dropZone.classList.contains('dz-has-arc-conv-thumb') ||
      dropZone.classList.contains('dz-has-extract-thumb') ||
      dropZone.classList.contains('dz-has-archive-thumbs') ||
      dropZone.querySelector('.dz-pdf-thumb-wrap, .dz-compress-thumb-wrap, .dz-audio-compress-thumb-wrap, .dz-encrypt-thumb-wrap, .dz-merge-thumb-strip')
    ) {
      return;
    }
    if (e.dataTransfer.files.length > 0) {
      _submitFile(e.dataTransfer.files);
    }
  });

  // ── Smart Nested Wheel Scrolling for Drop Zone & Multi-file Strips ─────────
  // 1. If cursor is at the drop zone and there is NO inner scrollbar (few files or single file),
  //    scrolling the wheel scrolls the app UI (#main-content) up and down.
  // 2. If files are many and an inner scrollbar is present inside the drop zone:
  //    - Scrolling reaches the bottom of the inner strip -> app UI scrolls down.
  //    - Scrolling reaches the top of the inner strip -> app UI scrolls up.
  //    - Continuous gestures smoothly chain from inner strip to app UI.
  function _findInnerScrollableStrip(zone) {
    if (!zone) return null;
    const known = zone.querySelector(
      '.dz-merge-thumb-strip, .dz-imgpdf-thumb-strip, .dz-imgcmp-thumb-strip, ' +
      '.dz-jpg-thumb-strip, .dz-png-thumb-strip, .dz-webp-thumb-strip, .dz-svg-thumb-strip, ' +
      '[class*="-thumb-strip"]'
    );
    if (known && known.scrollHeight > known.clientHeight + 2) return known;

    const children = zone.querySelectorAll('*');
    for (const el of children) {
      if (el.scrollHeight > el.clientHeight + 2) {
        const style = window.getComputedStyle(el);
        if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
          return el;
        }
      }
    }
    return null;
  }

  dropZone.addEventListener('wheel', (e) => {
    if (dropZone.dataset.cardDragging) return;
    if (Math.abs(e.deltaY) < 0.1) return;

    const mc = document.getElementById('main-content');
    if (!mc) return;

    const strip = _findInnerScrollableStrip(dropZone);

    // Case 1: No scrollbar inside drop zone (all files fit or single-file view)
    if (!strip || strip.scrollHeight <= strip.clientHeight + 2) {
      e.preventDefault();
      mc.scrollTop += e.deltaY;
      return;
    }

    // Case 2: Inner scrollbar exists
    const maxScroll = strip.scrollHeight - strip.clientHeight;
    const currentScroll = strip.scrollTop;
    const scrollingDown = e.deltaY > 0;
    const scrollingUp = e.deltaY < 0;

    if (scrollingDown) {
      if (currentScroll >= maxScroll - 1.5) {
        // At bottom of inner strip -> scroll main content down
        e.preventDefault();
        mc.scrollTop += e.deltaY;
      } else {
        const remainingInStrip = maxScroll - currentScroll;
        if (e.deltaY > remainingInStrip) {
          e.preventDefault();
          strip.scrollTop = maxScroll;
          mc.scrollTop += (e.deltaY - remainingInStrip);
        } else {
          e.preventDefault();
          strip.scrollTop += e.deltaY;
        }
      }
    } else if (scrollingUp) {
      if (currentScroll <= 1.5) {
        // At top of inner strip -> scroll main content up
        e.preventDefault();
        mc.scrollTop += e.deltaY;
      } else {
        const remainingToTop = currentScroll;
        if (-e.deltaY > remainingToTop) {
          e.preventDefault();
          strip.scrollTop = 0;
          mc.scrollTop += (e.deltaY + remainingToTop);
        } else {
          e.preventDefault();
          strip.scrollTop += e.deltaY;
        }
      }
    }
  }, { passive: false });
}

import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, rgb, degrees, StandardFonts } from 'pdf-lib';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from 'docx';
import { jsPDF } from 'jspdf';

// Set up PDF.js worker
// Use unpkg worker or inline worker for standard modern bundlers
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;

/**
 * Protect PDF with standard 128-bit password encryption
 * (Blocks document and prompts for password in Chrome, Acrobat Reader, Edge, iOS, Android)
 */
export async function protectPdfWithPassword(
  file: File,
  password: string,
  onProgress?: (current: number, total: number) => void
): Promise<Blob> {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const numPages = pdfDoc.numPages;

  // Render first page to establish initial orientation and dimensions
  const firstPage = await pdfDoc.getPage(1);
  const firstViewport = firstPage.getViewport({ scale: 1.0 });
  const isLandscape = firstViewport.width > firstViewport.height;

  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'pt',
    format: [firstViewport.width, firstViewport.height],
    encryption: {
      userPassword: password,
      ownerPassword: password,
      userPermissions: ['print', 'modify', 'copy', 'annot-forms'],
    },
  });

  for (let i = 1; i <= numPages; i++) {
    const page = await pdfDoc.getPage(i);
    // 2.0x scale for crisp high-resolution text & vector clarity
    const viewport = page.getViewport({ scale: 2.0 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');

    if (ctx) {
      await page.render({ canvasContext: ctx, viewport }).promise;
      const imgData = canvas.toDataURL('image/jpeg', 0.95);

      const pageViewport = page.getViewport({ scale: 1.0 });
      if (i > 1) {
        doc.addPage(
          [pageViewport.width, pageViewport.height],
          pageViewport.width > pageViewport.height ? 'landscape' : 'portrait'
        );
      }

      doc.addImage(imgData, 'JPEG', 0, 0, pageViewport.width, pageViewport.height, undefined, 'FAST');
    }

    if (onProgress) onProgress(i, numPages);
  }

  return doc.output('blob');
}

/**
 * Render all pages of a PDF file to data URLs (thumbnails)
 */
export async function renderPdfThumbnails(
  file: File,
  maxPages: number = 50,
  scale: number = 0.5
): Promise<{ pageNumber: number; dataUrl: string; width: number; height: number }[]> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdfDoc = await loadingTask.promise;
  const numPages = Math.min(pdfDoc.numPages, maxPages);

  const thumbnails: { pageNumber: number; dataUrl: string; width: number; height: number }[] = [];

  for (let i = 1; i <= numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    canvas.width = viewport.width;
    canvas.height = viewport.height;

    await page.render({ canvasContext: ctx, viewport }).promise;
    thumbnails.push({
      pageNumber: i,
      dataUrl: canvas.toDataURL('image/jpeg', 0.85),
      width: viewport.width,
      height: viewport.height,
    });
  }

  return thumbnails;
}

/**
 * Merge multiple PDF and/or Image files into a single unified PDF
 */
export async function mergePDFs(files: File[]): Promise<Blob> {
  const mergedPdf = await PDFDocument.create();

  // Helper to convert any image file (JPG, PNG, WebP, BMP, GIF) to clean JPEG Data URL
  const fileToJpegDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || img.width;
          canvas.height = img.naturalHeight || img.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(e.target?.result as string);
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/jpeg', 0.95));
        };
        img.onerror = () => reject(new Error(`Failed to load image: ${file.name}`));
        img.src = e.target?.result as string;
      };
      reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
      reader.readAsDataURL(file);
    });
  };

  for (const file of files) {
    const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);

    if (isImage) {
      // 1. Image File Processing
      const jpegDataUrl = await fileToJpegDataUrl(file);
      const imageBytes = await fetch(jpegDataUrl).then((r) => r.arrayBuffer());
      const embeddedImg = await mergedPdf.embedJpg(imageBytes);

      // Standard A4 dimensions in points: 595.28 x 841.89
      const a4Width = 595.28;
      const a4Height = 841.89;

      const imgWidth = embeddedImg.width;
      const imgHeight = embeddedImg.height;
      const isLandscape = imgWidth > imgHeight;

      const pageWidth = isLandscape ? a4Height : a4Width;
      const pageHeight = isLandscape ? a4Width : a4Height;

      // Check if image aspect ratio is close to A4
      const a4Aspect = isLandscape ? a4Height / a4Width : a4Width / a4Height;
      const imgAspect = imgWidth / imgHeight;
      const isCloseToA4 = Math.abs(imgAspect - a4Aspect) < 0.08;
      const margin = isCloseToA4 ? 0 : 20;

      const maxDrawWidth = pageWidth - margin * 2;
      const maxDrawHeight = pageHeight - margin * 2;

      const scale = Math.min(maxDrawWidth / imgWidth, maxDrawHeight / imgHeight);
      const drawWidth = imgWidth * scale;
      const drawHeight = imgHeight * scale;

      const x = (pageWidth - drawWidth) / 2;
      const y = (pageHeight - drawHeight) / 2;

      const page = mergedPdf.addPage([pageWidth, pageHeight]);
      page.drawImage(embeddedImg, {
        x,
        y,
        width: drawWidth,
        height: drawHeight,
      });
    } else {
      // 2. PDF File Processing
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
      const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
      copiedPages.forEach((page) => mergedPdf.addPage(page));
    }
  }

  const mergedBytes = await mergedPdf.save();
  return new Blob([mergedBytes as any], { type: 'application/pdf' });
}

/**
 * Split PDF - Extract specific page indices into a single merged PDF
 */
export async function splitPDF(file: File, pageIndices: number[]): Promise<Blob> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const newPdf = await PDFDocument.create();

  const copiedPages = await newPdf.copyPages(pdf, pageIndices);
  copiedPages.forEach((page) => newPdf.addPage(page));

  const newBytes = await newPdf.save();
  return new Blob([newBytes as any], { type: 'application/pdf' });
}

export type SplitFormat = 'pdf' | 'jpeg' | 'png';

/**
 * Split PDF - Each selected page as a separate PDF or JPG/PNG image file inside a ZIP archive
 */
export async function splitPdfToZip(
  file: File,
  pageIndices: number[],
  format: SplitFormat = 'pdf',
  onProgress?: (current: number, total: number) => void
): Promise<Blob> {
  const arrayBuffer = await file.arrayBuffer();
  const baseName = file.name.replace(/\.pdf$/i, '');
  const zip = new JSZip();

  if (format === 'pdf') {
    const pdf = await PDFDocument.load(arrayBuffer.slice(0), { ignoreEncryption: true });

    for (let i = 0; i < pageIndices.length; i++) {
      const pageIndex = pageIndices[i];
      const singlePdf = await PDFDocument.create();
      const [copiedPage] = await singlePdf.copyPages(pdf, [pageIndex]);
      singlePdf.addPage(copiedPage);
      const pdfBytes = await singlePdf.save({ useObjectStreams: true });

      const pageNum = pageIndex + 1;
      zip.file(`${baseName}_หน้า_${pageNum}.pdf`, pdfBytes);
      if (onProgress) onProgress(i + 1, pageIndices.length);
    }
  } else {
    const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer.slice(0) }).promise;
    const isJpeg = format === 'jpeg';
    const ext = isJpeg ? 'jpg' : 'png';
    const mime = isJpeg ? 'image/jpeg' : 'image/png';
    const quality = 0.92;
    const scale = 2.0;

    for (let i = 0; i < pageIndices.length; i++) {
      const pageIndex = pageIndices[i];
      const pageNum = pageIndex + 1;
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport }).promise;

        const dataUrl = canvas.toDataURL(mime, quality);
        canvas.width = 0;
        canvas.height = 0;

        const base64Data = dataUrl.split(',')[1];
        zip.file(`${baseName}_หน้า_${pageNum}.${ext}`, base64Data, { base64: true });
      }

      if (onProgress) onProgress(i + 1, pageIndices.length);
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  return await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

/**
 * Split PDF into Range Groups and package as a ZIP archive
 */
export interface PageRangeGroup {
  name: string;
  pageIndices: number[];
}

export async function splitPdfRangesToZip(
  file: File,
  rangeGroups: PageRangeGroup[],
  format: SplitFormat = 'pdf',
  onProgress?: (current: number, total: number) => void
): Promise<Blob> {
  const arrayBuffer = await file.arrayBuffer();
  const baseName = file.name.replace(/\.pdf$/i, '');
  const zip = new JSZip();

  if (format === 'pdf') {
    const pdf = await PDFDocument.load(arrayBuffer.slice(0), { ignoreEncryption: true });

    for (let i = 0; i < rangeGroups.length; i++) {
      const group = rangeGroups[i];
      if (group.pageIndices.length === 0) continue;
      const groupPdf = await PDFDocument.create();
      const copiedPages = await groupPdf.copyPages(pdf, group.pageIndices);
      copiedPages.forEach((p) => groupPdf.addPage(p));
      const pdfBytes = await groupPdf.save({ useObjectStreams: true });

      zip.file(`${baseName}_${group.name}.pdf`, pdfBytes);
      if (onProgress) onProgress(i + 1, rangeGroups.length);
    }
  } else {
    const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer.slice(0) }).promise;
    const isJpeg = format === 'jpeg';
    const ext = isJpeg ? 'jpg' : 'png';
    const mime = isJpeg ? 'image/jpeg' : 'image/png';
    const quality = 0.92;
    const scale = 2.0;

    let totalPagesToProcess = 0;
    rangeGroups.forEach((g) => (totalPagesToProcess += g.pageIndices.length));
    let processedCount = 0;

    for (let g = 0; g < rangeGroups.length; g++) {
      const group = rangeGroups[g];
      for (const pageIndex of group.pageIndices) {
        const pageNum = pageIndex + 1;
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d');

        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({ canvasContext: ctx, viewport }).promise;

          const dataUrl = canvas.toDataURL(mime, quality);
          canvas.width = 0;
          canvas.height = 0;

          const base64Data = dataUrl.split(',')[1];
          zip.file(`${baseName}_${group.name}_หน้า_${pageNum}.${ext}`, base64Data, { base64: true });
        }

        processedCount++;
        if (onProgress) onProgress(processedCount, totalPagesToProcess);
        await new Promise((r) => setTimeout(r, 10));
      }
    }
  }

  return await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

/**
 * Organize, Rotate, and Reorder PDF Pages
 */
export async function organizePDF(
  file: File,
  pageActions: { originalIndex: number; rotation: number }[]
): Promise<Blob> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const newPdf = await PDFDocument.create();

  for (const action of pageActions) {
    const [copiedPage] = await newPdf.copyPages(pdf, [action.originalIndex]);
    if (action.rotation !== 0) {
      const currentRotation = copiedPage.getRotation().angle;
      copiedPage.setRotation(degrees((currentRotation + action.rotation) % 360));
    }
    newPdf.addPage(copiedPage);
  }

  const bytes = await newPdf.save();
  return new Blob([bytes as any], { type: 'application/pdf' });
}

/**
 * Convert Images (JPG/PNG) into a single PDF
 */
export async function imagesToPdf(files: File[]): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();

  for (const file of files) {
    const arrayBuffer = await file.arrayBuffer();
    let img;
    if (file.type === 'image/png') {
      img = await pdfDoc.embedPng(arrayBuffer);
    } else {
      img = await pdfDoc.embedJpg(arrayBuffer);
    }

    const { width, height } = img;
    const page = pdfDoc.addPage([width, height]);
    page.drawImage(img, {
      x: 0,
      y: 0,
      width,
      height,
    });
  }

  const bytes = await pdfDoc.save();
  return new Blob([bytes as any], { type: 'application/pdf' });
}

/**
 * Convert PDF pages to JPG/PNG images and bundle into ZIP
 */
export async function pdfToImages(
  file: File,
  format: 'jpeg' | 'png' = 'jpeg',
  scale: number = 2.0,
  onProgress?: (current: number, total: number) => void
): Promise<Blob> {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const numPages = pdfDoc.numPages;
  const zip = new JSZip();

  for (let i = 1; i <= numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    canvas.width = viewport.width;
    canvas.height = viewport.height;

    await page.render({ canvasContext: ctx, viewport }).promise;

    const dataUrl = canvas.toDataURL(format === 'jpeg' ? 'image/jpeg' : 'image/png', 0.92);
    const base64Data = dataUrl.split(',')[1];
    const ext = format === 'jpeg' ? 'jpg' : 'png';
    const filename = `page_${String(i).padStart(3, '0')}.${ext}`;
    zip.file(filename, base64Data, { base64: true });

    if (onProgress) onProgress(i, numPages);
  }

  return await zip.generateAsync({ type: 'blob' });
}

/**
 * Render any text (including Thai tonemarks, Thai numerals, and custom fonts)
 * to a high-resolution transparent PNG Uint8Array for seamless PDF embedding.
 */
function renderTextToPngBytes(
  text: string,
  fontSize: number,
  colorRgb: { r: number; g: number; b: number },
  opacity: number = 1.0,
  fontFamily: string = 'Sarabun, Prompt, "TH Sarabun New", sans-serif'
): { bytes: Uint8Array; width: number; height: number } {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Cannot get canvas context');

  // Use 2.5x scale for crisp high-resolution text rendering
  const scale = 2.5;
  const scaledFontSize = Math.round(fontSize * scale);
  const fontSpec = `bold ${scaledFontSize}px ${fontFamily}`;
  ctx.font = fontSpec;

  const metrics = ctx.measureText(text);
  const textWidth = Math.ceil(metrics.width);
  const textHeight = Math.ceil(scaledFontSize * 1.5);
  const padding = Math.ceil(20 * scale);

  canvas.width = textWidth + padding * 2;
  canvas.height = textHeight + padding * 2;

  ctx.font = fontSpec;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = `rgba(${Math.round(colorRgb.r * 255)}, ${Math.round(colorRgb.g * 255)}, ${Math.round(colorRgb.b * 255)}, ${opacity})`;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);

  const dataUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;

  const binaryString = atob(dataUrl.split(',')[1]);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }

  return {
    bytes,
    width: (textWidth + padding * 2) / scale,
    height: (textHeight + padding * 2) / scale,
  };
}

/**
 * Add Page Numbers to PDF (Arabic or Thai numerals)
 */
export async function addPageNumbers(
  file: File,
  options: {
    format: 'arabic' | 'thai';
    position: 'bottom-center' | 'bottom-right' | 'top-right';
    prefix?: string;
    startNumber?: number;
    fontSize?: number;
  }
): Promise<Blob> {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();

  const thaiDigits = ['๐', '๑', '๒', '๓', '๔', '๕', '๖', '๗', '๘', '๙'];
  const toThaiNumber = (num: number) =>
    String(num)
      .split('')
      .map((d) => thaiDigits[parseInt(d, 10)] || d)
      .join('');

  const fontSize = options.fontSize || 12;
  const color = { r: 0.2, g: 0.2, b: 0.2 };

  for (let index = 0; index < pages.length; index++) {
    const page = pages[index];
    const pageNum = (options.startNumber || 1) + index;
    const pageStr = options.format === 'thai' ? toThaiNumber(pageNum) : String(pageNum);
    const text = options.prefix ? `${options.prefix} ${pageStr}` : `${pageStr}`;

    const rendered = renderTextToPngBytes(text, fontSize, color, 1.0);
    const embeddedImg = await pdfDoc.embedPng(rendered.bytes);

    const { width, height } = page.getSize();
    let x = width / 2 - rendered.width / 2;
    let y = 15;

    if (options.position === 'bottom-right') {
      x = width - rendered.width - 20;
      y = 15;
    } else if (options.position === 'top-right') {
      x = width - rendered.width - 20;
      y = height - rendered.height - 15;
    }

    page.drawImage(embeddedImg, {
      x,
      y,
      width: rendered.width,
      height: rendered.height,
    });
  }

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([bytes as any], { type: 'application/pdf' });
}

/**
 * Add Watermark (Text or Image) to PDF
 */
export async function addWatermark(
  file: File,
  options: {
    text?: string;
    opacity: number;
    rotation: number;
    fontSize: number;
    color: { r: number; g: number; b: number };
  }
): Promise<Blob> {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();

  if (options.text) {
    const rendered = renderTextToPngBytes(
      options.text,
      options.fontSize,
      options.color,
      options.opacity
    );
    const embeddedImg = await pdfDoc.embedPng(rendered.bytes);

    pages.forEach((page) => {
      const { width, height } = page.getSize();
      page.drawImage(embeddedImg, {
        x: width / 2 - rendered.width / 2,
        y: height / 2 - rendered.height / 2,
        width: rendered.width,
        height: rendered.height,
        rotate: degrees(options.rotation),
      });
    });
  }

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([bytes as any], { type: 'application/pdf' });
}

/**
 * Embed Signature onto PDF Page
 */
export async function addSignatureToPdf(
  file: File,
  signaturePngDataUrl: string,
  targetPageNumber: number,
  placement: { x: number; y: number; width: number; height: number }
): Promise<Blob> {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();
  const page = pages[targetPageNumber - 1] || pages[0];

  const sigImageBytes = await fetch(signaturePngDataUrl).then((res) => res.arrayBuffer());
  const sigImage = await pdfDoc.embedPng(sigImageBytes);

  page.drawImage(sigImage, {
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height,
  });

  const bytes = await pdfDoc.save();
  return new Blob([bytes as any], { type: 'application/pdf' });
}

/**
 * Map Thai Private Use Area (PUA) codepoints to standard Thai Unicode
 * Fixes missing / boxed characters in PDFs created with custom font engines (Canva, MacThai, DSN, etc.)
 */
export function normalizeThaiPua(text: string): string {
  if (!text) return '';
  return text
    // Windows-874 / MacThai / Adobe Thai PUA character mappings (F700-F71A)
    .replace(/\uF700/g, '\u0E1E') // พ
    .replace(/\uF701/g, '\u0E35') // สระอี (บน ป, ฝ, ฟ)
    .replace(/\uF702/g, '\u0E36') // สระอึ (บน ป, ฝ, ฟ)
    .replace(/\uF703/g, '\u0E37') // สระอือ (บน ป, ฝ, ฟ)
    .replace(/\uF704/g, '\u0E4D') // นิคหิต
    .replace(/\uF705/g, '\u0E48') // ไม้เอก (บน สระบน)
    .replace(/\uF706/g, '\u0E49') // ไม้โท (บน สระบน)
    .replace(/\uF707/g, '\u0E4A') // ไม้ตรี (บน สระบน)
    .replace(/\uF708/g, '\u0E4B') // ไม้จัตวา (บน สระบน)
    .replace(/\uF709/g, '\u0E4C') // การันต์ (บน สระบน)
    .replace(/\uF70A/g, '\u0E48') // ไม้เอก (บน ป, ฝ, ฟ)
    .replace(/\uF70B/g, '\u0E49') // ไม้โท (บน ป, ฝ, ฟ)
    .replace(/\uF70C/g, '\u0E4A') // ไม้ตรี (บน ป, ฝ, ฟ)
    .replace(/\uF70D/g, '\u0E4B') // ไม้จัตวา (บน ป, ฝ, ฟ)
    .replace(/\uF70E/g, '\u0E4C') // การันต์ (บน ป, ฝ, ฟ)
    .replace(/\uF70F/g, '\u0E31') // ไม้หันอากาศ (บน ป, ฝ, ฟ)
    .replace(/\uF710/g, '\u0E31') // ไม้หันอากาศ
    .replace(/\uF711/g, '\u0E33') // สระอำ
    .replace(/\uF712/g, '\u0E4D') // นิคหิต
    .replace(/\uF713/g, '\u0E48') // ไม้เอก
    .replace(/\uF714/g, '\u0E49') // ไม้โท
    .replace(/\uF715/g, '\u0E4A') // ไม้ตรี
    .replace(/\uF716/g, '\u0E4B') // ไม้จัตวา
    .replace(/\uF717/g, '\u0E4C') // การันต์
    .replace(/\uF718/g, '\u0E38') // สระอุ (ล่าง ฎ, ฏ)
    .replace(/\uF719/g, '\u0E39') // สระอู (ล่าง ฎ, ฏ)
    .replace(/\uF71A/g, '\u0E3A') // พินทุ
    // Additional PUA mappings for Thai fonts (F880-F89E)
    .replace(/\uF884/g, '\u0E34') // สระอิ
    .replace(/\uF885/g, '\u0E35') // สระอี
    .replace(/\uF886/g, '\u0E36') // สระอึ
    .replace(/\uF887/g, '\u0E37') // สระอือ
    .replace(/\uF888/g, '\u0E48') // ไม้เอก
    .replace(/\uF889/g, '\u0E49') // ไม้โท
    .replace(/\uF88A/g, '\u0E4A') // ไม้ตรี
    .replace(/\uF88B/g, '\u0E4B') // ไม้จัตวา
    .replace(/\uF88C/g, '\u0E4C') // การันต์
    .replace(/\uF88E/g, '\u0E48') // ไม้เอก
    .replace(/\uF88F/g, '\u0E49') // ไม้โท
    .replace(/\uF890/g, '\u0E4A') // ไม้ตรี
    .replace(/\uF891/g, '\u0E4B') // ไม้จัตวา
    .replace(/\uF892/g, '\u0E4C') // การันต์
    .replace(/\uF893/g, '\u0E31') // ไม้หันอากาศ
    .replace(/\uF894/g, '\u0E47') // ไม้ไต่คู้ (เช่น เป็น, เป็ด)
    .replace(/\uF895/g, '\u0E47') // ไม้ไต่คู้
    .replace(/\uF896/g, '\u0E38') // สระอุ
    .replace(/\uF897/g, '\u0E39') // สระอู
    .replace(/\uF898/g, '\u0E3A') // พินทุ
    .replace(/\uF899/g, '\u0E48') // ไม้เอก
    .replace(/\uF89A/g, '\u0E49') // ไม้โท
    .replace(/\uF89B/g, '\u0E4A') // ไม้ตรี
    .replace(/\uF89C/g, '\u0E4B') // ไม้จัตวา
    .replace(/\uF89D/g, '\u0E4C') // การันต์
    // Remove zero-width formatting characters
    .replace(/[\u200B\u200C\u200D\uFEFF]/g, '');
}

function sanitizeXmlText(str: string): string {
  if (!str) return '';
  const normalized = normalizeThaiPua(str);
  // Remove control characters illegal in XML 1.0 (OpenXML)
  return normalized
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x84\x86-\x9F\uFFFE\uFFFF]/g, '')
    .trim();
}

/**
 * Convert PDF to Word (.docx) by extracting text content and formatting cleanly
 */
export async function pdfToDocx(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<Blob> {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const numPages = pdfDoc.numPages;

  const docParagraphs: Paragraph[] = [
    new Paragraph({
      text: sanitizeXmlText(`เอกสารแปลงจาก PDF: ${file.name.replace('.pdf', '')}`),
      heading: HeadingLevel.TITLE,
      spacing: { after: 300 },
    }),
  ];

  for (let i = 1; i <= numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const textContent = await page.getTextContent();

    docParagraphs.push(
      new Paragraph({
        text: sanitizeXmlText(`--- หน้า ${i} จาก ${numPages} ---`),
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 250, after: 120 },
      })
    );

    let hasAnyText = false;

    // Collect and sanitize raw items
    type TextItem = { str: string; x: number; y: number; w: number; h: number };
    const rawItems: TextItem[] = [];

    for (const item of textContent.items as any[]) {
      if ('str' in item && typeof item.str === 'string') {
        const cleanStr = sanitizeXmlText(item.str);
        if (!cleanStr) continue;
        rawItems.push({
          str: cleanStr,
          x: item.transform[4],
          y: item.transform[5],
          w: item.width || 0,
          h: Math.abs(item.transform[3]) || 12,
        });
      }
    }

    // Filter out Canva shadow/duplicate layers (items at nearly identical coordinates with same text)
    const allItems: TextItem[] = [];
    for (const item of rawItems) {
      const isDuplicate = allItems.some(
        (existing) =>
          existing.str === item.str &&
          Math.abs(existing.x - item.x) <= Math.max(existing.h * 0.4, 5) &&
          Math.abs(existing.y - item.y) <= Math.max(existing.h * 0.4, 5)
      );
      if (!isDuplicate) {
        allItems.push(item);
      }
    }

    if (allItems.length === 0) {
      hasAnyText = false;
    } else {
      hasAnyText = true;

      // Group items into lines by Y position (within 3pt tolerance)
      const lines: { y: number; items: TextItem[] }[] = [];
      for (const item of allItems) {
        let placed = false;
        for (const line of lines) {
          if (Math.abs(line.y - item.y) <= 3) {
            line.items.push(item);
            placed = true;
            break;
          }
        }
        if (!placed) lines.push({ y: item.y, items: [item] });
      }

      // Sort lines top-to-bottom (PDF Y is bottom-up, so descending Y = top-to-bottom)
      lines.sort((a, b) => b.y - a.y);

      // Helper: does string contain Thai characters?
      const isThai = (s: string) => /[\u0E00-\u0E7F]/.test(s);
      let lastRenderedLine = '';

      for (const lineObj of lines) {
        const line = lineObj.items;
        // Sort items left-to-right by X
        line.sort((a, b) => a.x - b.x);

        let lineText = '';
        let prevEndX: number | null = null;
        let prevH = 12;

        for (const item of line) {
          if (!lineText) {
            lineText = item.str;
          } else {
            const gap = item.x - (prevEndX ?? item.x);
            const lineHasThai = isThai(lineText.slice(-3)) || isThai(item.str.slice(0, 3));

            if (lineHasThai) {
              // Thai: join without space unless intentional wide gap (e.g. columns > 2.5x font height)
              lineText += gap > prevH * 2.5 ? ' ' : '';
              lineText += item.str;
            } else {
              // Non-Thai: add space when gap > 35% font height
              lineText += gap > prevH * 0.35 ? ' ' : '';
              lineText += item.str;
            }
          }
          prevEndX = item.x + item.w;
          prevH = item.h;
        }

        const cleanLine = lineText.trim();
        if (cleanLine) {
          // Discard immediate duplicate lines (e.g. whole-line shadows offset on separate Y levels)
          if (cleanLine === lastRenderedLine) {
            continue;
          }
          lastRenderedLine = cleanLine;

          docParagraphs.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: sanitizeXmlText(cleanLine),
                  size: 24, // 12pt
                  font: 'Angsana New',
                }),
              ],
              spacing: { after: 100 },
            })
          );
        }
      }
    }

    // If page has no selectable text (scanned image PDF like OMR sheet), render page notice
    if (!hasAnyText) {
      docParagraphs.push(
        new Paragraph({
          children: [
            new TextRun({
              text: '(หน้านี้เป็นรูปภาพสแกน ไม่มีข้อความแบบตัวอักษรที่แก้ไขได้)',
              italics: true,
              color: '888888',
              size: 22,
            }),
          ],
          spacing: { after: 150 },
        })
      );
    }

    if (onProgress) onProgress(i, numPages);
  }

  const doc = new Document({
    creator: 'เครื่องมือสำหรับครู (PDF & Office Tools)',
    title: sanitizeXmlText(file.name),
    description: 'Generated by Teacher PDF Tools',
    sections: [
      {
        properties: {},
        children: docParagraphs,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  return new Blob([blob], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

/**
 * Trigger file download helper
 */
export function downloadBlob(blob: Blob, filename: string) {
  saveAs(blob, filename);
}

export interface MarginAdjustmentOptions {
  marginLeftPt: number;
  marginRightPt: number;
  marginTopPt?: number;
  marginBottomPt?: number;
  scalePercent?: number; // 50 - 200%, default 100%
  mode: 'shift' | 'fit-margin' | 'expand';
  isMirrorPages?: boolean;
  pageScope?: 'all' | 'odd' | 'even';
  onProgress?: (current: number, total: number) => void;
}

/**
 * Adjust PDF margins or shift and scale page contents horizontally and vertically
 */
export async function adjustPdfMargins(
  file: File,
  options: MarginAdjustmentOptions
): Promise<Blob> {
  const arrayBuffer = await file.arrayBuffer();
  const sourceDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  const totalPages = sourceDoc.getPageCount();

  const {
    marginLeftPt = 0,
    marginRightPt = 0,
    marginTopPt = 0,
    marginBottomPt = 0,
    scalePercent = 100,
    mode = 'shift',
    isMirrorPages = false,
    pageScope = 'all',
    onProgress,
  } = options;

  const userScaleMult = Math.max(0.2, (scalePercent || 100) / 100);

  // If in 'shift' mode with exactly 100% scale, we can do in-place content translation
  if (mode === 'shift' && scalePercent === 100) {
    for (let i = 0; i < totalPages; i++) {
      const pageNum = i + 1;
      const isEven = pageNum % 2 === 0;

      if (pageScope === 'odd' && isEven) continue;
      if (pageScope === 'even' && !isEven) continue;

      let effShiftX = marginLeftPt - marginRightPt;
      if (isMirrorPages && isEven) {
        effShiftX = marginRightPt - marginLeftPt;
      }
      const effShiftY = (marginBottomPt || 0) - (marginTopPt || 0);

      const page = sourceDoc.getPage(i);
      page.translateContent(effShiftX, effShiftY);

      if (onProgress) onProgress(pageNum, totalPages);
    }

    const pdfBytes = await sourceDoc.save();
    return new Blob([pdfBytes as any], { type: 'application/pdf' });
  }

  // Modes 'fit-margin', 'expand', or 'shift' with custom scaling: embed pages in new document
  const newDoc = await PDFDocument.create();

  for (let i = 0; i < totalPages; i++) {
    const pageNum = i + 1;
    const isEven = pageNum % 2 === 0;
    const origPage = sourceDoc.getPage(i);
    const { width, height } = origPage.getSize();
    const [embedded] = await newDoc.embedPages([origPage]);

    const shouldModify =
      pageScope === 'all' ||
      (pageScope === 'odd' && !isEven) ||
      (pageScope === 'even' && isEven);

    if (!shouldModify) {
      const newPage = newDoc.addPage([width, height]);
      newPage.drawPage(embedded, { x: 0, y: 0, width, height });
      if (onProgress) onProgress(pageNum, totalPages);
      continue;
    }

    let left = marginLeftPt;
    let right = marginRightPt;
    if (isMirrorPages && isEven) {
      left = marginRightPt;
      right = marginLeftPt;
    }

    const top = marginTopPt || 0;
    const bottom = marginBottomPt || 0;

    if (mode === 'expand') {
      const newWidth = width + Math.max(0, left) + Math.max(0, right);
      const newHeight = height + Math.max(0, top) + Math.max(0, bottom);
      const newPage = newDoc.addPage([newWidth, newHeight]);
      newPage.drawPage(embedded, {
        x: Math.max(0, left),
        y: Math.max(0, bottom),
        width: width * userScaleMult,
        height: height * userScaleMult,
      });
    } else if (mode === 'shift') {
      // Shift with custom scaling
      const effShiftX = isMirrorPages && isEven ? right - left : left - right;
      const effShiftY = bottom - top;
      const drawWidth = width * userScaleMult;
      const drawHeight = height * userScaleMult;
      const drawX = (width - drawWidth) / 2 + effShiftX;
      const drawY = (height - drawHeight) / 2 + effShiftY;

      const newPage = newDoc.addPage([width, height]);
      newPage.drawPage(embedded, {
        x: drawX,
        y: drawY,
        width: drawWidth,
        height: drawHeight,
      });
    } else {
      // 'fit-margin': fit inside margins and apply user scale multiplier
      const availW = Math.max(20, width - (left + right));
      const availH = Math.max(20, height - (top + bottom));
      const baseScale = Math.min(availW / width, availH / height);
      const finalScale = baseScale * userScaleMult;

      const drawWidth = width * finalScale;
      const drawHeight = height * finalScale;
      const drawX = left + (availW - drawWidth) / 2;
      const drawY = bottom + (availH - drawHeight) / 2;

      const newPage = newDoc.addPage([width, height]);
      newPage.drawPage(embedded, {
        x: drawX,
        y: drawY,
        width: drawWidth,
        height: drawHeight,
      });
    }

    if (onProgress) onProgress(pageNum, totalPages);
  }

  const pdfBytes = await newDoc.save();
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
}

export interface RedactionBox {
  id: string;
  pageIndex: number; // 0-based
  xPct: number; // 0..1 from left
  yPct: number; // 0..1 from top
  wPct: number; // 0..1 width
  hPct: number; // 0..1 height
  mode: 'solid' | 'blur';
  color: string; // Hex color e.g. '#000000'
  label?: string; // Optional overlay label e.g. '[ปกปิดข้อมูล]'
}

function getContrastTextColor(hexColor: string): string {
  const clean = hexColor.replace('#', '');
  if (clean.length !== 6) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance > 155 ? '#0f172a' : '#ffffff';
}

function applyIrreversibleBlur(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): void {
  const sx = Math.max(0, Math.floor(rx));
  const sy = Math.max(0, Math.floor(ry));
  const sw = Math.max(2, Math.floor(rw));
  const sh = Math.max(2, Math.floor(rh));

  // Downsample aggressively so glyph shapes are permanently destroyed at pixel level
  const minDim = Math.min(sw, sh);
  const blockSize = Math.max(12, Math.min(30, Math.round(minDim * 0.2)));
  const smallW = Math.max(2, Math.round(sw / blockSize));
  const smallH = Math.max(2, Math.round(sh / blockSize));

  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = smallW;
  smallCanvas.height = smallH;
  const sCtx = smallCanvas.getContext('2d');
  if (!sCtx) return;

  sCtx.imageSmoothingEnabled = true;
  sCtx.imageSmoothingQuality = 'high';
  sCtx.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, smallW, smallH);

  // Upscale back smoothly into target region (cross-browser safe, works on iOS Safari)
  ctx.save();
  ctx.beginPath();
  ctx.rect(rx, ry, rw, rh);
  ctx.clip();

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(smallCanvas, 0, 0, smallW, smallH, rx, ry, rw, rh);

  // Subtle frosted tint so blurred redaction boundary is clean and unmistakable
  ctx.fillStyle = 'rgba(241, 245, 249, 0.22)';
  ctx.fillRect(rx, ry, rw, rh);
  ctx.restore();

  smallCanvas.width = 0;
  smallCanvas.height = 0;
}

/**
 * Permanently redact sensitive areas of a PDF.
 * Only pages containing redaction boxes are rasterized/flattened (permanently destroying
 * underlying text/vectors inside the redacted regions), while unredacted pages are copied intact.
 */
export async function redactPdf(
  file: File,
  boxes: RedactionBox[],
  onProgress?: (current: number, total: number) => void
): Promise<Blob> {
  const arrayBuffer = await file.arrayBuffer();
  const origPdfDoc = await PDFDocument.load(arrayBuffer.slice(0), { ignoreEncryption: true });
  const totalPages = origPdfDoc.getPageCount();

  const boxesByPage = new Map<number, RedactionBox[]>();
  for (const box of boxes) {
    const list = boxesByPage.get(box.pageIndex) || [];
    list.push(box);
    boxesByPage.set(box.pageIndex, list);
  }

  const outPdf = await PDFDocument.create();
  const pdfJsDoc =
    boxesByPage.size > 0
      ? await pdfjsLib.getDocument({ data: arrayBuffer.slice(0) }).promise
      : null;

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
    const pageBoxes = boxesByPage.get(pageIndex);

    if (!pageBoxes || pageBoxes.length === 0 || !pdfJsDoc) {
      const [copiedPage] = await outPdf.copyPages(origPdfDoc, [pageIndex]);
      outPdf.addPage(copiedPage);
    } else {
      const page = await pdfJsDoc.getPage(pageIndex + 1);
      const baseViewport = page.getViewport({ scale: 1.0 });
      // Target ~2.5x resolution, capped safely below 2800px max dimension for mobile RAM safety
      const maxDim = Math.max(baseViewport.width, baseViewport.height);
      const scale = Math.min(2.5, 2800 / Math.max(1, maxDim));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport }).promise;

        for (const box of pageBoxes) {
          const rx = Math.max(0, Math.min(1, box.xPct)) * canvas.width;
          const ry = Math.max(0, Math.min(1, box.yPct)) * canvas.height;
          const rw = Math.max(0.005, Math.min(1, box.wPct)) * canvas.width;
          const rh = Math.max(0.005, Math.min(1, box.hPct)) * canvas.height;

          if (box.mode === 'blur') {
            applyIrreversibleBlur(ctx, rx, ry, rw, rh);
          } else {
            ctx.fillStyle = box.color || '#000000';
            ctx.fillRect(rx, ry, rw, rh);
          }

          if (box.label && box.label.trim()) {
            const label = box.label.trim();
            ctx.save();
            ctx.beginPath();
            ctx.rect(rx, ry, rw, rh);
            ctx.clip();

            // Compute adaptive font size that fits inside box bounds
            let fontPx = Math.max(10 * scale, Math.min(rh * 0.58, 22 * scale));
            const fontStack = 'Sarabun, Prompt, "TH Sarabun New", sans-serif';
            ctx.font = `bold ${Math.round(fontPx)}px ${fontStack}`;
            const measured = ctx.measureText(label);
            const maxLabelWidth = rw * 0.88;
            if (measured.width > maxLabelWidth && measured.width > 0) {
              fontPx = Math.max(8, fontPx * (maxLabelWidth / measured.width));
              ctx.font = `bold ${Math.round(fontPx)}px ${fontStack}`;
            }

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            if (box.mode === 'blur') {
              ctx.fillStyle = '#0f172a';
              ctx.strokeStyle = 'rgba(255,255,255,0.85)';
              ctx.lineWidth = Math.max(2, fontPx * 0.16);
              ctx.strokeText(label, rx + rw / 2, ry + rh / 2);
              ctx.fillText(label, rx + rw / 2, ry + rh / 2);
            } else {
              ctx.fillStyle = getContrastTextColor(box.color || '#000000');
              ctx.fillText(label, rx + rw / 2, ry + rh / 2);
            }
            ctx.restore();
          }
        }

        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        canvas.width = 0;
        canvas.height = 0;

        const base64Part = dataUrl.split(',')[1];
        const binaryString = atob(base64Part);
        const jpegBytes = new Uint8Array(binaryString.length);
        for (let b = 0; b < binaryString.length; b++) {
          jpegBytes[b] = binaryString.charCodeAt(b);
        }

        const embeddedImg = await outPdf.embedJpg(jpegBytes);
        const newPage = outPdf.addPage([baseViewport.width, baseViewport.height]);
        newPage.drawImage(embeddedImg, {
          x: 0,
          y: 0,
          width: baseViewport.width,
          height: baseViewport.height,
        });
      }
    }

    if (onProgress) onProgress(pageIndex + 1, totalPages);
    await new Promise((r) => setTimeout(r, 10));
  }

  const outBytes = await outPdf.save({ useObjectStreams: true });
  return new Blob([outBytes as any], { type: 'application/pdf' });
}


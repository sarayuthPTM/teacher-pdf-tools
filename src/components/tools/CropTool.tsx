import React, { useState, useEffect } from 'react';
import {
  Crop,
  Download,
  Loader2,
  Sliders,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  RefreshCw,
  FileText,
  Maximize2,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument } from 'pdf-lib';
import { FileDropzone } from '../ui/FileDropzone';
import { downloadBlob } from '../../lib/pdf-service';

export const CropTool: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState<boolean>(false);
  const [originalPageSize, setOriginalPageSize] = useState<{ width: number; height: number }>({
    width: 595,
    height: 842,
  });

  // Margins in points (1 pt = 1/72 inch, ~0.35 mm)
  const [allSides, setAllSides] = useState<boolean>(true);
  const [uniformMargin, setUniformMargin] = useState<number>(20);
  const [marginTop, setMarginTop] = useState<number>(20);
  const [marginBottom, setMarginBottom] = useState<number>(20);
  const [marginLeft, setMarginLeft] = useState<number>(20);
  const [marginRight, setMarginRight] = useState<number>(20);

  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isDone, setIsDone] = useState<boolean>(false);
  const [croppedBlob, setCroppedBlob] = useState<Blob | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  // Sync uniform margin to sides if allSides is true
  const handleUniformChange = (val: number) => {
    setUniformMargin(val);
    setMarginTop(val);
    setMarginBottom(val);
    setMarginLeft(val);
    setMarginRight(val);
  };

  // Cleanup blob URL
  useEffect(() => {
    return () => {
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    };
  }, [downloadUrl]);

  // Load preview when file or currentPage changes
  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      setNumPages(0);
      return;
    }

    let isMounted = true;
    const loadPreview = async () => {
      try {
        setIsLoadingPreview(true);
        const arrayBuffer = await file.arrayBuffer();
        const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer.slice(0) }).promise;

        if (!isMounted) return;
        setNumPages(pdfDoc.numPages);

        const page = await pdfDoc.getPage(currentPage);
        const viewport = page.getViewport({ scale: 1.5 });

        setOriginalPageSize({
          width: Math.round(page.view[2] - page.view[0]),
          height: Math.round(page.view[3] - page.view[1]),
        });

        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const ctx = canvas.getContext('2d');

        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport }).promise;

          if (isMounted) {
            setPreviewUrl(canvas.toDataURL('image/jpeg', 0.90));
          }
        }
      } catch (err) {
        console.error('Failed to render preview:', err);
      } finally {
        if (isMounted) setIsLoadingPreview(false);
      }
    };

    loadPreview();

    return () => {
      isMounted = false;
    };
  }, [file, currentPage]);

  const handleFileSelect = (files: File[]) => {
    if (!files[0]) return;
    setFile(files[0]);
    setCurrentPage(1);
    setIsDone(false);
    setCroppedBlob(null);
  };

  const handleCrop = async () => {
    if (!file) return;

    try {
      setIsProcessing(true);
      setIsDone(false);

      const arrayBuffer = await file.arrayBuffer();
      const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
      const pages = pdfDoc.getPages();

      const top = allSides ? uniformMargin : marginTop;
      const bottom = allSides ? uniformMargin : marginBottom;
      const left = allSides ? uniformMargin : marginLeft;
      const right = allSides ? uniformMargin : marginRight;

      pages.forEach((page) => {
        const { width, height } = page.getSize();
        // Ensure crop boundaries remain valid
        const cropX = Math.max(0, left);
        const cropY = Math.max(0, bottom);
        const cropWidth = Math.max(20, width - left - right);
        const cropHeight = Math.max(20, height - top - bottom);

        page.setCropBox(cropX, cropY, cropWidth, cropHeight);
      });

      const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
      const blob = new Blob([pdfBytes as any], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);

      setCroppedBlob(blob);
      setDownloadUrl(url);
      setIsDone(true);
      downloadBlob(blob, `cropped_${file.name}`);
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการครอบตัดขอบ PDF โปรดลองอีกครั้ง');
    } finally {
      setIsProcessing(false);
    }
  };

  const curTop = allSides ? uniformMargin : marginTop;
  const curBottom = allSides ? uniformMargin : marginBottom;
  const curLeft = allSides ? uniformMargin : marginLeft;
  const curRight = allSides ? uniformMargin : marginRight;

  // Percentage for preview overlay
  const topPct = (curTop / (originalPageSize.height || 842)) * 100;
  const bottomPct = (curBottom / (originalPageSize.height || 842)) * 100;
  const leftPct = (curLeft / (originalPageSize.width || 595)) * 100;
  const rightPct = (curRight / (originalPageSize.width || 595)) * 100;

  return (
    <div className="mx-auto max-w-5xl font-sans">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-tr from-cyan-500 to-teal-600 text-white shadow-md">
          <Crop className="h-7 w-7" />
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
          ครอบตัดขอบ PDF (Crop PDF)
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          ตัดขอบกระดาษที่ไม่ต้องการออกทุกหน้าพร้อมกัน พร้อมหน้าจอจำลองตัวอย่างสด
        </p>
      </div>

      {!file ? (
        <FileDropzone
          accept=".pdf"
          multiple={false}
          onFilesSelected={handleFileSelect}
          title="ลากไฟล์ PDF มาวางที่นี่เพื่อครอบตัดขอบ"
          buttonText="เลือกไฟล์ PDF"
        />
      ) : (
        <div className="space-y-6">
          {/* Main Grid: Controls & Live Preview */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Column: Controls */}
            <div className="space-y-4 lg:col-span-5">
              <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-soft dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-cyan-600" />
                    <span className="truncate text-xs font-bold text-slate-800 dark:text-slate-200" title={file.name}>
                      {file.name}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFile(null);
                      setIsDone(false);
                    }}
                    className="text-xs font-semibold text-rose-500 hover:underline"
                  >
                    เปลี่ยนไฟล์
                  </button>
                </div>

                {/* Mode toggle */}
                <div className="mb-4 flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setAllSides(true)}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-bold transition ${
                      allSides
                        ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-700 dark:text-cyan-300'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    ตัดเท่ากันทุกด้าน
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllSides(false)}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-bold transition ${
                      !allSides
                        ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-700 dark:text-cyan-300'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    ปรับแยกแต่ละด้าน
                  </button>
                </div>

                {allSides ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span>ระยะตัดขอบรอบด้าน:</span>
                      <span className="rounded-md bg-cyan-100 px-2 py-0.5 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300">
                        {uniformMargin} pt (~{(uniformMargin * 0.35).toFixed(1)} มม.)
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="120"
                      step="5"
                      value={uniformMargin}
                      onChange={(e) => handleUniformChange(Number(e.target.value))}
                      className="w-full cursor-pointer accent-cyan-600"
                    />
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {[10, 20, 30, 45, 60].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => handleUniformChange(m)}
                          className={`rounded-lg border px-2 py-1 text-xs font-medium transition ${
                            uniformMargin === m
                              ? 'border-cyan-500 bg-cyan-500 text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {m} pt
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <div className="flex justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <span>ขอบบน (Top):</span>
                        <span>{marginTop} pt</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="150"
                        step="5"
                        value={marginTop}
                        onChange={(e) => setMarginTop(Number(e.target.value))}
                        className="w-full accent-cyan-600"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <span>ขอบล่าง (Bottom):</span>
                        <span>{marginBottom} pt</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="150"
                        step="5"
                        value={marginBottom}
                        onChange={(e) => setMarginBottom(Number(e.target.value))}
                        className="w-full accent-cyan-600"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <span>ขอบซ้าย (Left):</span>
                        <span>{marginLeft} pt</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="150"
                        step="5"
                        value={marginLeft}
                        onChange={(e) => setMarginLeft(Number(e.target.value))}
                        className="w-full accent-cyan-600"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <span>ขอบขวา (Right):</span>
                        <span>{marginRight} pt</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="150"
                        step="5"
                        value={marginRight}
                        onChange={(e) => setMarginRight(Number(e.target.value))}
                        className="w-full accent-cyan-600"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Action Button */}
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleCrop}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-600 to-teal-600 px-6 py-4 text-base font-bold text-white shadow-lift transition hover:opacity-95 disabled:opacity-50"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    กำลังครอบตัดขอบ PDF ทุกหน้า...
                  </>
                ) : (
                  <>
                    <Download className="h-5 w-5" />
                    ครอบตัดและดาวน์โหลด PDF
                  </>
                )}
              </button>

              {/* Result card */}
              {isDone && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    <div>
                      <p className="text-xs font-bold">ครอบตัดขอบ PDF สำเร็จเรียบร้อย!</p>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                        ดาวน์โหลดไฟล์ให้อัตโนมัติแล้ว
                      </p>
                    </div>
                  </div>
                  {downloadUrl && (
                    <a
                      href={downloadUrl}
                      download={`cropped_${file.name}`}
                      className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white transition hover:bg-emerald-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      ดาวน์โหลดอีกครั้ง
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Right Column: Live Visual Preview */}
            <div className="rounded-3xl border border-slate-200 bg-slate-50/50 p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  ตัวอย่างการตัดขอบ (เส้นสีฟ้าแสดงขอบใหม่ที่เหลือไว้)
                </span>
                {numPages > 1 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="rounded-lg border border-slate-300 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      {currentPage} / {numPages}
                    </span>
                    <button
                      type="button"
                      disabled={currentPage >= numPages}
                      onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
                      className="rounded-lg border border-slate-300 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Preview container */}
              <div className="relative flex min-h-[420px] items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-inner dark:border-slate-800 dark:bg-slate-950">
                {isLoadingPreview ? (
                  <div className="flex flex-col items-center gap-2 text-slate-400">
                    <Loader2 className="h-7 w-7 animate-spin text-cyan-600" />
                    <p className="text-xs">กำลังเรนเดอร์ตัวอย่าง...</p>
                  </div>
                ) : previewUrl ? (
                  <div className="relative inline-block max-w-full overflow-hidden rounded-lg shadow-md">
                    <img
                      src={previewUrl}
                      alt="Crop preview"
                      className="max-h-[520px] w-auto object-contain"
                    />

                    {/* Dimmed cropped-out area overlays */}
                    {/* Top crop overlay */}
                    <div
                      className="pointer-events-none absolute left-0 right-0 top-0 bg-slate-900/40 backdrop-blur-[1px]"
                      style={{ height: `${topPct}%` }}
                    />
                    {/* Bottom crop overlay */}
                    <div
                      className="pointer-events-none absolute bottom-0 left-0 right-0 bg-slate-900/40 backdrop-blur-[1px]"
                      style={{ height: `${bottomPct}%` }}
                    />
                    {/* Left crop overlay */}
                    <div
                      className="pointer-events-none absolute bottom-0 left-0 top-0 bg-slate-900/40 backdrop-blur-[1px]"
                      style={{
                        top: `${topPct}%`,
                        bottom: `${bottomPct}%`,
                        width: `${leftPct}%`,
                      }}
                    />
                    {/* Right crop overlay */}
                    <div
                      className="pointer-events-none absolute bottom-0 right-0 top-0 bg-slate-900/40 backdrop-blur-[1px]"
                      style={{
                        top: `${topPct}%`,
                        bottom: `${bottomPct}%`,
                        width: `${rightPct}%`,
                      }}
                    />

                    {/* Active Crop Box Boundary */}
                    <div
                      className="pointer-events-none absolute border-2 border-dashed border-cyan-400 shadow-[0_0_10px_rgba(6,182,212,0.5)]"
                      style={{
                        top: `${topPct}%`,
                        bottom: `${bottomPct}%`,
                        left: `${leftPct}%`,
                        right: `${rightPct}%`,
                      }}
                    >
                      <span className="absolute -top-3 left-2 rounded-sm bg-cyan-600 px-1 py-0.2 text-[9px] font-bold text-white shadow-xs">
                        พื้นที่ที่จะเก็บไว้
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-center text-xs text-slate-400">ไม่มีตัวอย่างแสดงผล</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

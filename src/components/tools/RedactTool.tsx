import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  EyeOff,
  Download,
  Loader2,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Undo2,
  Trash2,
  CheckCircle2,
  RotateCcw,
  FileText,
  Square,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import { FileDropzone } from '../ui/FileDropzone';
import { RedactionBox, redactPdf, downloadBlob } from '../../lib/pdf-service';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;

const COLOR_PRESETS = [
  { hex: '#000000', label: 'ดำทึบ' },
  { hex: '#1e293b', label: 'เทาเข้ม' },
  { hex: '#ffffff', label: 'ขาว (ลบคำ)' },
  { hex: '#991b1b', label: 'แดงเข้ม' },
  { hex: '#1e3a8a', label: 'กรมท่า' },
];

const LABEL_PRESETS = ['', '[ปกปิดข้อมูล]', 'PDPA', 'ข้อมูลลับ', 'CONFIDENTIAL'];

type InteractionState =
  | { type: 'none' }
  | {
      type: 'draw';
      startX: number;
      startY: number;
      currX: number;
      currY: number;
    }
  | {
      type: 'move';
      boxId: string;
      startX: number;
      startY: number;
      origXPct: number;
      origYPct: number;
    }
  | {
      type: 'resize';
      boxId: string;
      startX: number;
      startY: number;
      origWPct: number;
      origHPct: number;
    };

interface RedactResult {
  fileName: string;
  downloadUrl: string;
  newSize: number;
  boxCount: number;
  redactedPagesCount: number;
}

function getContrastTextColor(hexColor: string): string {
  const clean = hexColor.replace('#', '');
  if (clean.length !== 6) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 155 ? '#0f172a' : '#ffffff';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const RedactTool: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pageDimensions, setPageDimensions] = useState<{ width: number; height: number }>({
    width: 595,
    height: 842,
  });
  const [isLoadingPreview, setIsLoadingPreview] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(100);

  // Redaction boxes & history
  const [boxes, setBoxes] = useState<RedactionBox[]>([]);
  const [history, setHistory] = useState<RedactionBox[][]>([]);
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);

  // Active drawing style (also updates selected box when changed)
  const [activeMode, setActiveMode] = useState<'solid' | 'blur'>('solid');
  const [activeColor, setActiveColor] = useState<string>('#000000');
  const [activeLabel, setActiveLabel] = useState<string>('');

  // Processing & result state
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [result, setResult] = useState<RedactResult | null>(null);

  // Canvas overlay interaction
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [interaction, setInteraction] = useState<InteractionState>({ type: 'none' });
  const preDragBoxesRef = useRef<RedactionBox[] | null>(null);

  // Cleanup result blob URL
  useEffect(() => {
    return () => {
      if (result?.downloadUrl) URL.revokeObjectURL(result.downloadUrl);
    };
  }, [result]);

  const pushHistory = useCallback((snapshot: RedactionBox[]) => {
    setHistory((prev) => [...prev.slice(-24), snapshot]);
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1];
      setBoxes(previous);
      setSelectedBoxId(null);
      return prev.slice(0, -1);
    });
  }, []);

  // Load PDF page preview whenever file or currentPage changes
  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      setNumPages(0);
      return;
    }

    let isMounted = true;
    const renderPreview = async () => {
      try {
        setIsLoadingPreview(true);
        const arrayBuffer = await file.arrayBuffer();
        const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer.slice(0) }).promise;
        if (!isMounted) return;

        setNumPages(pdfDoc.numPages);
        const safePage = Math.min(Math.max(1, currentPage), pdfDoc.numPages);
        if (safePage !== currentPage) setCurrentPage(safePage);

        const page = await pdfDoc.getPage(safePage);
        const baseViewport = page.getViewport({ scale: 1.0 });
        const maxDim = Math.max(baseViewport.width, baseViewport.height);
        const renderScale = Math.min(2.0, 2200 / Math.max(1, maxDim));
        const viewport = page.getViewport({ scale: renderScale });

        if (!isMounted) return;
        setPageDimensions({
          width: baseViewport.width,
          height: baseViewport.height,
        });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d');

        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport }).promise;
          const dataUrl = canvas.toDataURL('image/png');
          canvas.width = 0;
          canvas.height = 0;
          if (isMounted) setPreviewUrl(dataUrl);
        }
      } catch (err) {
        console.error(err);
        if (isMounted) {
          alert('ไม่สามารถเปิดไฟล์ PDF ได้ กรุณาตรวจสอบว่าไฟล์ไม่เสียหายหรือไม่ได้ล็อกรหัสเปิดไฟล์');
          setFile(null);
        }
      } finally {
        if (isMounted) setIsLoadingPreview(false);
      }
    };

    renderPreview();
    return () => {
      isMounted = false;
    };
  }, [file, currentPage]);

  // Keyboard shortcuts (Delete selected box, Ctrl+Z undo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (isTyping) return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedBoxId) {
        e.preventDefault();
        pushHistory(boxes);
        setBoxes((prev) => prev.filter((b) => b.id !== selectedBoxId));
        setSelectedBoxId(null);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedBoxId, boxes, pushHistory, handleUndo]);

  const handleFileSelected = (files: File[]) => {
    if (!files[0]) return;
    setFile(files[0]);
    setCurrentPage(1);
    setBoxes([]);
    setHistory([]);
    setSelectedBoxId(null);
    setResult(null);
    setProgress(null);
    setZoom(100);
  };

  // Sync style changes to selected box if one is selected
  const updateMode = (mode: 'solid' | 'blur') => {
    setActiveMode(mode);
    if (selectedBoxId) {
      pushHistory(boxes);
      setBoxes((prev) => prev.map((b) => (b.id === selectedBoxId ? { ...b, mode } : b)));
    }
  };

  const updateColor = (color: string) => {
    setActiveColor(color);
    if (selectedBoxId) {
      pushHistory(boxes);
      setBoxes((prev) =>
        prev.map((b) => (b.id === selectedBoxId ? { ...b, color, mode: 'solid' } : b))
      );
      setActiveMode('solid');
    }
  };

  const updateLabel = (label: string, saveHistory: boolean = false) => {
    setActiveLabel(label);
    if (selectedBoxId) {
      if (saveHistory) pushHistory(boxes);
      setBoxes((prev) => prev.map((b) => (b.id === selectedBoxId ? { ...b, label } : b)));
    }
  };

  const selectBox = (box: RedactionBox) => {
    setSelectedBoxId(box.id);
    setActiveMode(box.mode);
    setActiveColor(box.color);
    setActiveLabel(box.label || '');
  };

  const deleteBox = (id: string) => {
    pushHistory(boxes);
    setBoxes((prev) => prev.filter((b) => b.id !== id));
    if (selectedBoxId === id) setSelectedBoxId(null);
  };

  const clearCurrentPage = () => {
    const pageIdx = currentPage - 1;
    if (!boxes.some((b) => b.pageIndex === pageIdx)) return;
    pushHistory(boxes);
    setBoxes((prev) => prev.filter((b) => b.pageIndex !== pageIdx));
    setSelectedBoxId(null);
  };

  const clearAllBoxes = () => {
    if (boxes.length === 0) return;
    pushHistory(boxes);
    setBoxes([]);
    setSelectedBoxId(null);
  };

  // Pointer coordinates normalized to [0..1] on the stage
  const getNormalizedPoint = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    setSelectedBoxId(null);
    setInteraction({
      type: 'draw',
      startX: pt.x,
      startY: pt.y,
      currX: pt.x,
      currY: pt.y,
    });
  };

  const handleBoxPointerDown = (e: React.PointerEvent<HTMLDivElement>, box: RedactionBox) => {
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    stageRef.current?.setPointerCapture(e.pointerId);
    selectBox(box);
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    preDragBoxesRef.current = boxes;
    setInteraction({
      type: 'move',
      boxId: box.id,
      startX: pt.x,
      startY: pt.y,
      origXPct: box.xPct,
      origYPct: box.yPct,
    });
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>, box: RedactionBox) => {
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    stageRef.current?.setPointerCapture(e.pointerId);
    selectBox(box);
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    preDragBoxesRef.current = boxes;
    setInteraction({
      type: 'resize',
      boxId: box.id,
      startX: pt.x,
      startY: pt.y,
      origWPct: box.wPct,
      origHPct: box.hPct,
    });
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (interaction.type === 'none') return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);

    if (interaction.type === 'draw') {
      setInteraction({ ...interaction, currX: pt.x, currY: pt.y });
    } else if (interaction.type === 'move') {
      const dx = pt.x - interaction.startX;
      const dy = pt.y - interaction.startY;
      setBoxes((prev) =>
        prev.map((b) => {
          if (b.id !== interaction.boxId) return b;
          const nextX = Math.max(0, Math.min(1 - b.wPct, interaction.origXPct + dx));
          const nextY = Math.max(0, Math.min(1 - b.hPct, interaction.origYPct + dy));
          return { ...b, xPct: nextX, yPct: nextY };
        })
      );
    } else if (interaction.type === 'resize') {
      const dx = pt.x - interaction.startX;
      const dy = pt.y - interaction.startY;
      setBoxes((prev) =>
        prev.map((b) => {
          if (b.id !== interaction.boxId) return b;
          const nextW = Math.max(0.018, Math.min(1 - b.xPct, interaction.origWPct + dx));
          const nextH = Math.max(0.015, Math.min(1 - b.yPct, interaction.origHPct + dy));
          return { ...b, wPct: nextW, hPct: nextH };
        })
      );
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (interaction.type === 'none') return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture was already released
    }

    if (interaction.type === 'draw') {
      const xPct = Math.min(interaction.startX, interaction.currX);
      const yPct = Math.min(interaction.startY, interaction.currY);
      const wPct = Math.abs(interaction.currX - interaction.startX);
      const hPct = Math.abs(interaction.currY - interaction.startY);

      if (wPct >= 0.012 && hPct >= 0.01) {
        const newBox: RedactionBox = {
          id: `redact_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          pageIndex: currentPage - 1,
          xPct,
          yPct,
          wPct,
          hPct,
          mode: activeMode,
          color: activeColor,
          label: activeLabel,
        };
        pushHistory(boxes);
        setBoxes((prev) => [...prev, newBox]);
        setSelectedBoxId(newBox.id);
      }
    } else if (interaction.type === 'move' || interaction.type === 'resize') {
      if (preDragBoxesRef.current) {
        const prevBox = preDragBoxesRef.current.find((b) => b.id === interaction.boxId);
        const currBox = boxes.find((b) => b.id === interaction.boxId);
        if (
          prevBox &&
          currBox &&
          (prevBox.xPct !== currBox.xPct ||
            prevBox.yPct !== currBox.yPct ||
            prevBox.wPct !== currBox.wPct ||
            prevBox.hPct !== currBox.hPct)
        ) {
          pushHistory(preDragBoxesRef.current);
        }
        preDragBoxesRef.current = null;
      }
    }

    setInteraction({ type: 'none' });
  };

  const handleApplyRedaction = async () => {
    if (!file || boxes.length === 0) return;

    try {
      setIsProcessing(true);
      setResult(null);
      setProgress({ current: 0, total: numPages || 1 });

      const redactedBlob = await redactPdf(file, boxes, (current, total) => {
        setProgress({ current, total });
      });

      const baseName = file.name.replace(/\.pdf$/i, '');
      const outFileName = `redacted_${baseName}.pdf`;
      const url = URL.createObjectURL(redactedBlob);
      const redactedPages = new Set(boxes.map((b) => b.pageIndex)).size;

      setResult({
        fileName: outFileName,
        downloadUrl: url,
        newSize: redactedBlob.size,
        boxCount: boxes.length,
        redactedPagesCount: redactedPages,
      });

      downloadBlob(redactedBlob, outFileName);
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการปิดทับข้อมูลลับ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsProcessing(false);
      setProgress(null);
    }
  };

  const currentPageBoxes = boxes.filter((b) => b.pageIndex === currentPage - 1);
  const redactedPagesSet = new Set(boxes.map((b) => b.pageIndex));

  // Display width in CSS pixels based on aspect ratio and zoom
  const baseDisplayWidth = Math.min(680, pageDimensions.width >= pageDimensions.height ? 680 : 540);
  const displayWidth = Math.round((baseDisplayWidth * zoom) / 100);
  const displayHeight = Math.round(displayWidth * (pageDimensions.height / Math.max(1, pageDimensions.width)));

  const drawDraftRect =
    interaction.type === 'draw'
      ? {
          left: Math.min(interaction.startX, interaction.currX) * 100,
          top: Math.min(interaction.startY, interaction.currY) * 100,
          width: Math.abs(interaction.currX - interaction.startX) * 100,
          height: Math.abs(interaction.currY - interaction.startY) * 100,
        }
      : null;

  return (
    <div className="mx-auto max-w-6xl">
      {/* Header */}
      <div className="mb-8 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-tr from-rose-600 to-red-700 text-white shadow-md">
          <EyeOff className="h-7 w-7" />
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
          ปิดทับข้อมูลลับ PDF (Redact PDF)
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          ดำคล้ำหรือเบลอข้อมูลที่บอบบางแบบถาวร ลบข้อความใต้กล่องจริง ป้องกันการคัดลอกและกู้คืน 100%
        </p>
      </div>

      {!file ? (
        <FileDropzone
          accept=".pdf"
          multiple={false}
          onFilesSelected={handleFileSelected}
          title="ลากไฟล์ PDF มาวางที่นี่ หรือคลิกเพื่อเลือกไฟล์"
          subtitle="ประมวลผลในเครื่อง 100% ข้อมูลลับของท่านจะไม่ถูกส่งออกไปยังเซิร์ฟเวอร์ใดๆ"
          buttonText="เลือกไฟล์ PDF"
        />
      ) : (
        <div className="space-y-6">
          {/* Security Guarantee Banner */}
          <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-xs text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div>
              <span className="font-bold">ระบบลบข้อมูลจริงแบบถาวร (True Permanent Redaction): </span>
              หน้าที่มีการวาดกล่องปิดทับจะถูกแปลงเป็นภาพความละเอียดสูงเพื่อทำลาย Layer ข้อความใต้กล่องอย่างถาวร (ไม่สามารถใช้เมาส์ลากคลุมหรือ Copy ข้อความใต้กล่องดำได้อีก) ส่วนหน้าที่ไม่มีการปิดทับจะคงข้อความต้นฉบับไว้ครบถ้วน
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Sidebar: Controls */}
            <div className="space-y-4 lg:col-span-4">
              {/* File Info */}
              <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-soft dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-rose-600" />
                    <span className="truncate text-xs font-bold text-slate-800 dark:text-slate-200" title={file.name}>
                      {file.name}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFile(null);
                      setResult(null);
                      setBoxes([]);
                      setHistory([]);
                      setSelectedBoxId(null);
                    }}
                    className="shrink-0 text-xs font-semibold text-rose-600 hover:underline"
                  >
                    เปลี่ยนไฟล์
                  </button>
                </div>

                {/* Mode Selector */}
                <div className="mb-4">
                  <label className="mb-2 block text-xs font-bold text-slate-700 dark:text-slate-300">
                    รูปแบบการปิดทับ
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => updateMode('solid')}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border p-2.5 text-xs font-bold transition ${
                        activeMode === 'solid'
                          ? 'border-rose-600 bg-rose-50 text-rose-700 shadow-xs dark:border-rose-400 dark:bg-rose-950/40 dark:text-rose-300'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                      กล่องสีทึบ
                    </button>
                    <button
                      type="button"
                      onClick={() => updateMode('blur')}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border p-2.5 text-xs font-bold transition ${
                        activeMode === 'blur'
                          ? 'border-rose-600 bg-rose-50 text-rose-700 shadow-xs dark:border-rose-400 dark:bg-rose-950/40 dark:text-rose-300'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      เบลอข้อความ
                    </button>
                  </div>
                </div>

                {/* Solid Color Picker */}
                {activeMode === 'solid' && (
                  <div className="mb-4">
                    <label className="mb-2 block text-xs font-bold text-slate-700 dark:text-slate-300">
                      สีของกล่องปิดทับ
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {COLOR_PRESETS.map((preset) => (
                        <button
                          key={preset.hex}
                          type="button"
                          onClick={() => updateColor(preset.hex)}
                          title={preset.label}
                          className={`flex h-8 w-8 items-center justify-center rounded-lg border-2 transition ${
                            activeColor.toLowerCase() === preset.hex
                              ? 'scale-110 border-rose-500 ring-2 ring-rose-300'
                              : 'border-slate-300 dark:border-slate-600'
                          }`}
                          style={{ backgroundColor: preset.hex }}
                        />
                      ))}
                      <label
                        className="flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        title="เลือกสีเอง"
                      >
                        <input
                          type="color"
                          value={activeColor}
                          onChange={(e) => updateColor(e.target.value)}
                          className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
                        />
                        กำหนดเอง
                      </label>
                    </div>
                  </div>
                )}

                {/* Overlay Label */}
                <div className="mb-4">
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                    <Tag className="h-3.5 w-3.5 text-slate-500" />
                    ข้อความกำกับบนกล่อง (ไม่บังคับ)
                  </label>
                  <input
                    type="text"
                    value={activeLabel}
                    onChange={(e) => updateLabel(e.target.value, false)}
                    placeholder="เช่น [ปกปิดข้อมูล] หรือเว้นว่าง"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {LABEL_PRESETS.map((preset) => (
                      <button
                        key={preset || 'empty'}
                        type="button"
                        onClick={() => updateLabel(preset, true)}
                        className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                          activeLabel === preset
                            ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {preset || 'ไม่ใส่ข้อความ'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quick Box Management */}
                <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-600 dark:text-slate-400">สรุปจุดปิดทับ:</span>
                    <span className="rounded-md bg-rose-100 px-2 py-0.5 font-bold text-rose-800 dark:bg-rose-950 dark:text-rose-300">
                      {boxes.length} จุด ({redactedPagesSet.size} หน้า)
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={history.length === 0}
                      onClick={handleUndo}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      ย้อนกลับ
                    </button>
                    <button
                      type="button"
                      disabled={!selectedBoxId}
                      onClick={() => selectedBoxId && deleteBox(selectedBoxId)}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-40 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      ลบจุดที่เลือก
                    </button>
                  </div>

                  {(currentPageBoxes.length > 0 || boxes.length > 0) && (
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        disabled={currentPageBoxes.length === 0}
                        onClick={clearCurrentPage}
                        className="flex-1 rounded-xl border border-slate-200 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-400"
                      >
                        ล้างหน้านี้ ({currentPageBoxes.length})
                      </button>
                      <button
                        type="button"
                        disabled={boxes.length === 0}
                        onClick={clearAllBoxes}
                        className="flex-1 rounded-xl border border-slate-200 py-1.5 text-[11px] font-medium text-rose-600 transition hover:bg-rose-50 disabled:opacity-40 dark:border-slate-700 dark:text-rose-400"
                      >
                        ล้างทั้งหมด
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Action Button */}
              <button
                type="button"
                disabled={isProcessing || boxes.length === 0}
                onClick={handleApplyRedaction}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-rose-600 to-red-700 px-6 py-4 text-sm font-bold text-white shadow-lift transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 sm:text-base"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    {progress
                      ? `กำลังลบข้อมูลถาวร (${progress.current}/${progress.total})...`
                      : 'กำลังประมวลผล...'}
                  </>
                ) : (
                  <>
                    <Download className="h-5 w-5" />
                    ปิดทับข้อมูลลับถาวร & ดาวน์โหลด
                  </>
                )}
              </button>

              {boxes.length === 0 && !isProcessing && (
                <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                  * กรุณาลากกรอบคลุมข้อมูลที่ต้องการปิดทับอย่างน้อย 1 จุดทางด้านขวา
                </p>
              )}

              {/* Progress bar */}
              {isProcessing && progress && (
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full bg-gradient-to-r from-rose-500 to-red-600 transition-all duration-200"
                    style={{ width: `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%` }}
                  />
                </div>
              )}

              {/* Success Card */}
              {result && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 p-4 shadow-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-emerald-950 dark:text-emerald-200">
                        ปิดทับข้อมูลลับถาวรสำเร็จ!
                      </p>
                      <p className="mt-0.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                        ลบข้อความใต้กล่องแล้ว {result.boxCount} จุด ({result.redactedPagesCount} หน้า) • ขนาด {formatBytes(result.newSize)}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <a
                      href={result.downloadUrl}
                      download={result.fileName}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white transition hover:bg-emerald-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      ดาวน์โหลดอีกครั้ง
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setFile(null);
                        setResult(null);
                        setBoxes([]);
                        setHistory([]);
                        setSelectedBoxId(null);
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      ไฟล์ใหม่
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Right Column: Interactive Drawing Canvas */}
            <div className="rounded-3xl border border-slate-200 bg-slate-50/60 p-4 shadow-soft dark:border-slate-800 dark:bg-slate-900 lg:col-span-8 sm:p-5">
              {/* Top Navigation & Zoom Bar */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => {
                      setCurrentPage((p) => Math.max(1, p - 1));
                      setSelectedBoxId(null);
                    }}
                    className="rounded-xl border border-slate-200 bg-white p-2 text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    หน้า {currentPage} / {numPages || 1}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= numPages}
                    onClick={() => {
                      setCurrentPage((p) => Math.min(numPages, p + 1));
                      setSelectedBoxId(null);
                    }}
                    className="rounded-xl border border-slate-200 bg-white p-2 text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(60, z - 15))}
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    title="ย่อมุมมอง"
                  >
                    <ZoomOut className="h-4 w-4" />
                  </button>
                  <span className="w-11 text-center text-xs font-bold text-slate-700 dark:text-slate-200">
                    {zoom}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(175, z + 15))}
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    title="ขยายมุมมอง"
                  >
                    <ZoomIn className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Page pills quick switcher when multi-page */}
              {numPages > 1 && (
                <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-1">
                  {Array.from({ length: numPages }, (_, idx) => {
                    const pNum = idx + 1;
                    const pageBoxCount = boxes.filter((b) => b.pageIndex === idx).length;
                    return (
                      <button
                        key={pNum}
                        type="button"
                        onClick={() => {
                          setCurrentPage(pNum);
                          setSelectedBoxId(null);
                        }}
                        className={`relative shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                          currentPage === pNum
                            ? 'border-rose-600 bg-rose-600 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        หน้า {pNum}
                        {pageBoxCount > 0 && (
                          <span
                            className={`ml-1 rounded-full px-1.5 py-0.2 text-[9px] ${
                              currentPage === pNum
                                ? 'bg-white text-rose-700'
                                : 'bg-rose-100 text-rose-700 dark:bg-rose-900 dark:text-rose-200'
                            }`}
                          >
                            {pageBoxCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Tip */}
              <div className="mb-3 rounded-xl bg-white/80 px-3 py-1.5 text-center text-[11px] font-medium text-slate-500 shadow-2xs dark:bg-slate-800/80 dark:text-slate-400">
                คลิกลากบนหน้าเอกสารเพื่อสร้างกล่องปิดทับ • คลิกที่กล่องเพื่อย้าย ขยายขนาด หรือปรับข้อความกำกับ
              </div>

              {/* Preview Stage */}
              <div className="flex max-h-[72vh] justify-center overflow-auto rounded-2xl border border-slate-200 bg-slate-200/70 p-4 dark:border-slate-700 dark:bg-slate-950/70">
                {isLoadingPreview ? (
                  <div className="flex h-80 items-center justify-center gap-2 text-sm font-medium text-slate-500">
                    <Loader2 className="h-5 w-5 animate-spin text-rose-600" />
                    กำลังโหลดหน้าเอกสาร...
                  </div>
                ) : previewUrl ? (
                  <div
                    ref={stageRef}
                    onPointerDown={handleStagePointerDown}
                    onPointerMove={handleStagePointerMove}
                    onPointerUp={handleStagePointerUp}
                    onPointerCancel={handleStagePointerUp}
                    className="relative shrink-0 cursor-crosshair select-none touch-none bg-white shadow-xl"
                    style={{ width: `${displayWidth}px`, height: `${displayHeight}px` }}
                  >
                    <img
                      src={previewUrl}
                      alt={`PDF Page ${currentPage}`}
                      draggable={false}
                      className="pointer-events-none h-full w-full select-none object-contain"
                    />

                    {/* Existing redaction boxes on this page */}
                    {currentPageBoxes.map((box) => {
                      const isSelected = box.id === selectedBoxId;
                      const contrastColor =
                        box.mode === 'blur' ? '#0f172a' : getContrastTextColor(box.color);

                      return (
                        <div
                          key={box.id}
                          onPointerDown={(e) => handleBoxPointerDown(e, box)}
                          className={`absolute flex cursor-move items-center justify-center transition-shadow ${
                            isSelected
                              ? 'z-20 ring-2 ring-amber-400 ring-offset-1 shadow-lg'
                              : 'z-10 hover:ring-2 hover:ring-rose-400/70'
                          }`}
                          style={{
                            left: `${box.xPct * 100}%`,
                            top: `${box.yPct * 100}%`,
                            width: `${box.wPct * 100}%`,
                            height: `${box.hPct * 100}%`,
                            backgroundColor:
                              box.mode === 'blur' ? 'rgba(241, 245, 249, 0.35)' : box.color,
                            backdropFilter: box.mode === 'blur' ? 'blur(8px)' : undefined,
                            WebkitBackdropFilter: box.mode === 'blur' ? 'blur(8px)' : undefined,
                            border:
                              box.mode === 'solid' && box.color.toLowerCase() === '#ffffff'
                                ? '1px dashed #94a3b8'
                                : box.mode === 'blur'
                                ? '1px dashed #64748b'
                                : undefined,
                          }}
                        >
                          {box.label && (
                            <span
                              className="pointer-events-none max-w-full truncate px-1 text-center font-bold leading-none"
                              style={{
                                color: contrastColor,
                                fontSize: 'clamp(9px, 1.3vw, 14px)',
                                textShadow:
                                  box.mode === 'blur'
                                    ? '0 0 4px rgba(255,255,255,0.9)'
                                    : undefined,
                              }}
                            >
                              {box.label}
                            </span>
                          )}

                          {isSelected && (
                            <>
                              {/* Delete Handle */}
                              <button
                                type="button"
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  deleteBox(box.id);
                                }}
                                title="ลบกล่องนี้ (Delete)"
                                className="absolute -right-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white shadow-md hover:bg-rose-700"
                              >
                                <X className="h-3 w-3" />
                              </button>

                              {/* Resize Handle (SE) */}
                              <div
                                onPointerDown={(e) => handleResizePointerDown(e, box)}
                                title="ลากเพื่อปรับขนาด"
                                className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-white bg-amber-500 shadow-sm"
                              />
                            </>
                          )}
                        </div>
                      );
                    })}

                    {/* Live draft drawing box */}
                    {drawDraftRect && (
                      <div
                        className="pointer-events-none absolute z-30 border-2 border-dashed border-rose-500 bg-rose-500/20"
                        style={{
                          left: `${drawDraftRect.left}%`,
                          top: `${drawDraftRect.top}%`,
                          width: `${drawDraftRect.width}%`,
                          height: `${drawDraftRect.height}%`,
                        }}
                      />
                    )}
                  </div>
                ) : (
                  <div className="flex h-64 items-center justify-center text-xs text-slate-400">
                    ไม่พบตัวอย่างหน้าเอกสาร
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

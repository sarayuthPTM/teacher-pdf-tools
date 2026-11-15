import React, { useState, useEffect } from 'react';
import { Hash, Download, Loader2, CheckCircle2, RotateCcw, FileText } from 'lucide-react';
import { FileDropzone } from '../ui/FileDropzone';
import { addPageNumbers, downloadBlob } from '../../lib/pdf-service';

export const PageNumberTool: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [format, setFormat] = useState<'arabic' | 'thai'>('thai');
  const [position, setPosition] = useState<'bottom-center' | 'bottom-right' | 'top-right'>('bottom-right');
  const [prefix, setPrefix] = useState('หน้า');
  const [startNumber, setStartNumber] = useState(1);
  const [fontSize, setFontSize] = useState(12);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [resultFileName, setResultFileName] = useState('');

  useEffect(() => {
    return () => {
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    };
  }, [downloadUrl]);

  const handleApply = async () => {
    if (!file) return;

    try {
      setIsProcessing(true);
      setIsDone(false);
      const numberedBlob = await addPageNumbers(file, {
        format,
        position,
        prefix,
        startNumber,
        fontSize,
      });

      const fileName = `numbered_${file.name.replace(/\.pdf$/i, '')}.pdf`;
      const url = URL.createObjectURL(numberedBlob);
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
      setDownloadUrl(url);
      setResultFileName(fileName);
      setIsDone(true);

      downloadBlob(numberedBlob, fileName);
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการใส่เลขหน้า กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-tr from-indigo-500 to-blue-600 text-white shadow-md">
          <Hash className="h-7 w-7" />
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
          ใส่เลขหน้า PDF (Page Numbering)
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          ใส่เลขกำกับทุกหน้า เลือกได้ทั้งเลขอารบิก (1, 2, 3) และเลขไทย (๑, ๒, ๓) พร้อมคำนำหน้า
        </p>
      </div>

      {!file ? (
        <FileDropzone
          accept=".pdf"
          multiple={false}
          onFilesSelected={(files) => files[0] && setFile(files[0])}
          title="ลากไฟล์ PDF มาวางที่นี่เพื่อใส่เลขหน้า"
          buttonText="เลือกไฟล์ PDF"
        />
      ) : (
        <div className="space-y-6">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                ไฟล์ที่เลือก: {file.name}
              </span>
              <button
                type="button"
                onClick={() => setFile(null)}
                className="text-xs text-rose-500 hover:underline"
              >
                เปลี่ยนไฟล์
              </button>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label className="mb-2 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  รูปแบบตัวเลข
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormat('thai')}
                    className={`rounded-xl border p-3 text-center text-sm font-semibold transition ${
                      format === 'thai'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    เลขไทย (๑, ๒, ๓)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat('arabic')}
                    className={`rounded-xl border p-3 text-center text-sm font-semibold transition ${
                      format === 'arabic'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    เลขอารบิก (1, 2, 3)
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  ตำแหน่งเลขหน้า
                </label>
                <select
                  value={position}
                  onChange={(e) => setPosition(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="bottom-right">มุมล่างขวา (มาตรฐานหนังสือราชการ)</option>
                  <option value="bottom-center">ตรงกลางด้านล่าง</option>
                  <option value="top-right">มุมบนขวา</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  คำนำหน้าเลข
                </label>
                <input
                  type="text"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  placeholder="เช่น หน้า, Page หรือเว้นว่าง"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  เริ่มนับจากหน้าที่
                </label>
                <input
                  type="number"
                  min="1"
                  value={startNumber}
                  onChange={(e) => setStartNumber(parseInt(e.target.value, 10) || 1)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center gap-4">
            <button
              type="button"
              disabled={isProcessing}
              onClick={handleApply}
              className="flex items-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 to-blue-600 px-8 py-4 text-base font-bold text-white shadow-lift transition hover:opacity-95 disabled:opacity-50"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  กำลังใส่เลขหน้าลงในเอกสาร...
                </>
              ) : (
                <>
                  <Download className="h-5 w-5" />
                  เริ่มใส่เลขหน้าและดาวน์โหลด
                </>
              )}
            </button>

            {isDone && downloadUrl && (
              <div className="w-full rounded-2xl border border-emerald-200 bg-emerald-50/90 p-5 shadow-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
                      <CheckCircle2 className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-emerald-950 dark:text-emerald-200">
                        ใส่เลขหน้า PDF สำเร็จเรียบร้อย!
                      </h4>
                      <p className="text-xs text-emerald-700 dark:text-emerald-400">
                        ระบบดาวน์โหลดไฟล์ <span className="font-semibold">{resultFileName}</span> ให้อัตโนมัติแล้ว
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={downloadUrl}
                      download={resultFileName}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                    >
                      <Download className="h-4 w-4" />
                      ดาวน์โหลดอีกครั้ง
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setFile(null);
                        setIsDone(false);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      ใส่เลขหน้าไฟล์อื่น
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

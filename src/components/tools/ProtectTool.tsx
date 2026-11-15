import React, { useState } from 'react';
import {
  Lock,
  Download,
  Loader2,
  Key,
  ShieldCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  RefreshCw,
} from 'lucide-react';
import { FileDropzone } from '../ui/FileDropzone';
import { protectPdfWithPassword, downloadBlob } from '../../lib/pdf-service';

export const ProtectTool: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [protectedBlob, setProtectedBlob] = useState<Blob | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  const handleProtect = async () => {
    if (!file || !password) return;
    if (password.length < 3) {
      alert('กรุณาตั้งรหัสผ่านอย่างน้อย 3 ตัวอักษร');
      return;
    }
    if (password !== confirmPassword) {
      alert('รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน');
      return;
    }

    try {
      setIsProcessing(true);
      setIsDone(false);

      const blob = await protectPdfWithPassword(
        file,
        password,
        (current, total) => setProgress({ current, total })
      );

      const url = URL.createObjectURL(blob);
      setProtectedBlob(blob);
      setDownloadUrl(url);
      setIsDone(true);
      downloadBlob(blob, `protected_${file.name}`);
    } catch (err: any) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการใส่รหัสผ่าน: ' + (err.message || 'กรุณาลองใหม่อีกครั้ง'));
    } finally {
      setIsProcessing(false);
      setProgress(null);
    }
  };

  return (
    <div className="mx-auto max-w-4xl font-sans">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-tr from-orange-500 to-amber-600 text-white shadow-md">
          <Lock className="h-7 w-7" />
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
          ใส่รหัสผ่าน PDF (Protect PDF)
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          ตั้งรหัสผ่านมาตรฐาน 128-bit ป้องกันเอกสารสำคัญ ล็อกการเปิดอ่าน การพิมพ์ และการคัดลอก
        </p>
      </div>

      {!file ? (
        <FileDropzone
          accept=".pdf"
          multiple={false}
          onFilesSelected={(files) => {
            if (files[0]) {
              setFile(files[0]);
              setIsDone(false);
              setProtectedBlob(null);
            }
          }}
          title="ลากไฟล์ PDF มาวางที่นี่เพื่อใส่รหัสผ่าน"
          buttonText="เลือกไฟล์ PDF"
        />
      ) : (
        <div className="space-y-6">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-5 flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <span className="block text-sm font-bold text-slate-800 dark:text-slate-100">
                    {file.name}
                  </span>
                  <span className="text-xs text-slate-500">
                    ขนาด: {(file.size / (1024 * 1024)).toFixed(2)} MB
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setIsDone(false);
                  setPassword('');
                  setConfirmPassword('');
                }}
                className="text-xs font-semibold text-rose-500 hover:underline"
              >
                เปลี่ยนไฟล์
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    ตั้งรหัสผ่านสำหรับเปิดอ่านเอกสาร:
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="flex items-center gap-1 text-[11px] font-semibold text-amber-600 hover:underline dark:text-amber-400"
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="กรอกรหัสผ่านอย่างน้อย 3 ตัวอักษร..."
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm font-medium focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  ยืนยันรหัสผ่านอีกครั้ง:
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="กรอกรหัสผ่านเดิมซ้ำอีกครั้ง..."
                  className={`w-full rounded-xl border p-3 text-sm font-medium focus:outline-none ${
                    confirmPassword && password !== confirmPassword
                      ? 'border-rose-400 bg-rose-50/50 text-rose-900 focus:border-rose-500 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200'
                      : 'border-slate-300 bg-slate-50 focus:border-amber-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
                  }`}
                />
                {confirmPassword && password !== confirmPassword && (
                  <p className="mt-1 text-xs text-rose-500">รหัสผ่านทั้งสองช่องไม่ตรงกัน</p>
                )}
                {confirmPassword && password === confirmPassword && (
                  <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-emerald-600">
                    <CheckCircle2 className="h-3.5 w-3.5" /> รหัสผ่านตรงกันถูกต้อง
                  </p>
                )}
              </div>

              <div className="rounded-2xl border border-amber-200/60 bg-amber-50/40 p-4 text-xs text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-300">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <p>
                    <strong>ระบบรักษาความปลอดภัย:</strong> เข้ารหัสมาตรฐาน 128-bit ทุกโปรแกรม (Adobe
                    Acrobat, Chrome, Edge, Safari, iOS, Android) จะถามรหัสผ่านนี้ก่อนเปิดเอกสารเสมอ
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Result card */}
          {isDone && (
            <div className="rounded-3xl border border-emerald-200 bg-emerald-50/70 p-6 shadow-soft dark:border-emerald-900/50 dark:bg-emerald-950/20">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500 text-white shadow-sm">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div>
                  <h4 className="text-base font-bold text-emerald-900 dark:text-emerald-100">
                    🎉 ล็อกรหัสผ่านเอกสาร PDF สำเร็จแล้ว!
                  </h4>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300">
                    ระบบได้ดาวน์โหลดไฟล์ให้คุณเรียบร้อยแล้ว หรือคลิกปุ่มดาวน์โหลดด้านล่างได้อีกครั้ง
                  </p>
                </div>
              </div>

              {downloadUrl && (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                  <a
                    href={downloadUrl}
                    download={`protected_${file.name}`}
                    className="flex items-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-3 text-sm font-bold text-white shadow-lift transition hover:opacity-95"
                  >
                    <Download className="h-4 w-4" />
                    ดาวน์โหลด PDF ที่ล็อกรหัสผ่านอีกครั้ง
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setIsDone(false);
                      setPassword('');
                      setConfirmPassword('');
                    }}
                    className="flex items-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <RefreshCw className="h-4 w-4" />
                    ล็อกไฟล์อื่นเพิ่มเติม
                  </button>
                </div>
              )}
            </div>
          )}

          {!isDone && (
            <div className="flex justify-center">
              <button
                type="button"
                disabled={isProcessing || !password || password.length < 3 || password !== confirmPassword}
                onClick={handleProtect}
                className="flex items-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-600 px-8 py-4 text-base font-bold text-white shadow-lift transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    กำลังเข้ารหัสหน้า {progress?.current || 1} จาก {progress?.total || '...'} หน้า...
                  </>
                ) : (
                  <>
                    <Key className="h-5 w-5" />
                    ล็อกไฟล์และดาวน์โหลด PDF
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

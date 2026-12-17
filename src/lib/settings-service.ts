import { SiteSettings } from '../types/admin';

const SETTINGS_KEY = 'teacher_tools_site_settings';

export const LEGACY_SUBTITLE_PREFIX = 'รวม 16 เครื่องมือจำเป็นสำหรับงาน PDF';

export const defaultSettings: SiteSettings = {
  siteTitle: 'เครื่องมือสำหรับครู (PDF & Office Tools)',
  heroTitle: 'ระบบจัดการเอกสาร PDF ใช้งานง่ายในที่เดียว',
  siteSubtitle:
    'รวม 22 เครื่องมืออัจฉริยะสำหรับงาน PDF และงานสำนักงานโรงเรียน ทั้งผู้ช่วย AI สแกนเอกสาร Clear Scanner แก้ไข PDF ปิดทับข้อมูลลับ (Redact) รวม-แยก-ลดขนาด แปลงเป็น Word/รูปภาพ ใส่ลายน้ำ เลขหน้า เซ็นเอกสาร สร้าง QR Code และแต่งรูป ได้สะดวกและปลอดภัย 100% ผ่านเว็บ',
  logoUrl: null,
  backgroundImageUrl: null,
  backgroundOpacity: 25,
  backgroundBlur: 0,
  fontFamily: 'Prompt',
  primaryColor: '#0284c7',
  headerGradient: 'linear-gradient(135deg, #0284c7 0%, #6366f1 50%, #d946ef 100%)',
  disabledTools: [],
  toolOrder: [],
  customBadges: {},
  adminPin: '1234', // Default PIN
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash',
  footerSecurityText: 'ปลอดภัย 100%: ไฟล์ทั้งหมดประมวลผลภายในเบราว์เซอร์ของคุณ ไม่ถูกส่งไปเก็บที่เซิร์ฟเวอร์',
  footerBadge1: 'ทำงานรวดเร็ว ไม่มีสะดุด',
  footerBadge2: 'รองรับไฟล์สูงสุด 100 MB',
  footerCopyright: 'พัฒนาด้วยเทคโนโลยีเว็บมาตรฐาน ต่อยอดจากระบบต้นแบบของ วิทยาลัยเทคนิคพังงา โดย โรงเรียนกาญจนาภิเษกวิทยาลัย กระบี่',
  googleSheetsWebhookUrl: 'https://script.google.com/macros/s/AKfycbya2HjcRpV8hI99Y2HAIL896UQuYxHMMiDaoIbqgo_FgozmQ08I6qEFJD20B1uUwWNR-w/exec',
  announcement: {
    enabled: true,
    text: 'ยินดีต้อนรับสู่ระบบจัดการเอกสารสำหรับคุณครูและบุคลากร ประมวลผลบนเครื่อง 100% ปลอดภัย เอกสารไม่รั่วไหล',
    type: 'info',
  },
};

function normalizeSubtitle(subtitle?: string): string {
  if (!subtitle || subtitle.startsWith(LEGACY_SUBTITLE_PREFIX)) {
    return defaultSettings.siteSubtitle;
  }
  return subtitle;
}

export function loadSettings(): SiteSettings {
  try {
    const saved = localStorage.getItem(SETTINGS_KEY);
    if (!saved) return defaultSettings;
    const parsed = JSON.parse(saved);
    return {
      ...defaultSettings,
      ...parsed,
      siteSubtitle: normalizeSubtitle(parsed.siteSubtitle),
      // Ensure Google Sheets URL defaults to the active Webhook if not customized
      googleSheetsWebhookUrl: parsed.googleSheetsWebhookUrl || defaultSettings.googleSheetsWebhookUrl,
    };
  } catch (e) {
    console.error('Failed to load settings:', e);
    return defaultSettings;
  }
}

export function saveSettings(settings: SiteSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    // Asynchronously save to Google Sheets Cloud Settings
    saveSettingsToCloud(settings);
  } catch (e) {
    console.error('Failed to save settings:', e);
  }
}

/**
 * Save settings to Google Sheets Cloud
 */
export async function saveSettingsToCloud(settings: SiteSettings): Promise<boolean> {
  const url = settings.googleSheetsWebhookUrl || defaultSettings.googleSheetsWebhookUrl;
  if (!url || !url.trim().startsWith('https://script.google.com/')) return false;

  try {
    await fetch(url.trim(), {
      method: 'POST',
      mode: 'no-cors',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        action: 'save_settings',
        settings,
      }),
    });
    return true;
  } catch (e) {
    console.warn('Failed to sync settings to cloud:', e);
    return false;
  }
}

/**
 * Fetch and sync the latest central settings from Google Sheets Cloud
 */
export async function syncSettingsFromCloud(): Promise<SiteSettings | null> {
  const localSettings = loadSettings();
  const url = localSettings.googleSheetsWebhookUrl || defaultSettings.googleSheetsWebhookUrl;
  if (!url || !url.trim().startsWith('https://script.google.com/')) return null;

  try {
    const fetchUrl = `${url.trim()}?action=get_settings&_t=${Date.now()}`;
    const res = await fetch(fetchUrl);
    if (!res.ok) return null;

    const data = await res.json();
    if (data && data.status === 'success' && data.settings) {
      const mergedSettings: SiteSettings = {
        ...defaultSettings,
        ...localSettings,
        ...data.settings,
        siteSubtitle: normalizeSubtitle(data.settings.siteSubtitle),
        googleSheetsWebhookUrl: url,
      };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(mergedSettings));
      return mergedSettings;
    }
  } catch (e) {
    // Fail silently when offline
  }
  return null;
}

export function resetSettings(): SiteSettings {
  saveSettings(defaultSettings);
  return defaultSettings;
}


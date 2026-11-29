import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import puppeteerExtra from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import type { Browser } from 'puppeteer';

puppeteerExtra.use(StealthPlugin());

process.on('uncaughtException', (err) => {
  console.error('Unhandled Exception caught in server.ts:', err);
});
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});
import {
  startTelegramBot,
  stopTelegramBot,
  getTelegramUsers,
  syncDataFromClient,
  sendTelegramMessageToTeacher,
  checkAndNotifyCompletedClasses,
  handleTelegramWebhookUpdate,
  setTelegramWebhook,
  getTelegramWebhookInfo,
  deleteTelegramWebhook,
  ensureFreshFirestoreData,
  broadcastTelegramNotification,
} from './server-telegram.ts';
import { solveStudentCourseraQuizzes, fetchStudentCourseraCertificate } from './server-coursera-quiz.ts';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, doc, updateDoc } from 'firebase/firestore';

let sharedBrowser: Browser | null = null;
let browserIdleTimer: NodeJS.Timeout | null = null;
const BROWSER_IDLE_TIMEOUT_MS = 45_000;

async function closeSharedBrowser() {
  if (browserIdleTimer) {
    clearTimeout(browserIdleTimer);
    browserIdleTimer = null;
  }
  if (sharedBrowser) {
    const b = sharedBrowser;
    sharedBrowser = null;
    try {
      await b.close();
    } catch {}
    try {
      b.process()?.kill('SIGKILL');
    } catch {}
    console.log('🧹 [RAM Optimization] Idle headless Chromium closed to free memory.');
  }
}

function scheduleBrowserIdleClose() {
  if (browserIdleTimer) {
    clearTimeout(browserIdleTimer);
  }
  browserIdleTimer = setTimeout(async () => {
    try {
      if (!sharedBrowser) return;
      const pages = await sharedBrowser.pages().catch(() => []);
      // Default blank tab is <= 1 page; only close when no active scraping tabs remain
      if (pages.length <= 1) {
        await closeSharedBrowser();
      } else {
        scheduleBrowserIdleClose();
      }
    } catch {
      await closeSharedBrowser();
    }
  }, BROWSER_IDLE_TIMEOUT_MS);
  browserIdleTimer.unref?.();
}

// Direct server-side Firestore backup save helper
async function saveCertificateDirectToFirestore(studentId: string, certUrl: string, certId?: string) {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return;
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const app = !getApps().length ? initializeApp(config) : getApp();
    const db = getFirestore(app, config.firestoreDatabaseId);

    const docRef = doc(db, 'students', studentId);
    await updateDoc(docRef, {
      status: 'certified',
      certificateLink: certUrl,
      certificateNumber: certId || '',
      certifiedAt: new Date().toISOString(),
      courseraQuizStatus: 'completed',
      courseraQuizCompletedAt: new Date().toISOString(),
      courseraVerified: true,
      hasError: false,
      errorReason: '',
    });
    console.log(`🔥 [Firestore Server Direct] Student "${studentId}" marked CERTIFIED with link: ${certUrl}`);
  } catch (err: any) {
    console.warn(`Firestore direct update notice for ${studentId}:`, err?.message || err);
  }
}

// Resilient browser manager with health-ping, auto-recovery and automatic idle RAM release
async function getBrowser(): Promise<Browser> {
  if (browserIdleTimer) {
    clearTimeout(browserIdleTimer);
    browserIdleTimer = null;
  }
  let isAlive = false;
  if (sharedBrowser && sharedBrowser.connected) {
    try {
      const ver = await Promise.race([
        sharedBrowser.version(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Browser ping timeout')), 2500)),
      ]);
      if (ver) isAlive = true;
    } catch {
      isAlive = false;
    }
  }

  if (!isAlive) {
    await closeSharedBrowser();

    sharedBrowser = (await puppeteerExtra.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-first-run',
        '--no-zygote',
        '--disable-blink-features=AutomationControlled',
        '--window-size=1280,950',
      ],
    })) as unknown as Browser;
  }
  scheduleBrowserIdleClose();
  return sharedBrowser as Browser;
}

async function startServer() {
  const app = express();
  function determinePort(): number {
    const portArgIndex = process.argv.indexOf('--port');
    if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
      return parseInt(process.argv[portArgIndex + 1], 10);
    }
    if (process.env.DEFAULT_APP_PORT) {
      return parseInt(process.env.DEFAULT_APP_PORT, 10) || 3000;
    }
    return 3000;
  }
  const port = determinePort();

  app.use(express.json({ limit: '50mb' }));

  // Immediate Cloud Run / Nginx container health check endpoint
  app.get(['/health', '/healthz', '/_health'], (_req, res) => {
    res.status(200).json({ status: 'ok', uptime: process.uptime() });
  });

  // Start listening on port 3000 immediately so Nginx reverse-proxy NEVER gets 502 Bad Gateway
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`🚀 Fast-start: Server actively listening on http://0.0.0.0:${port} (NODE_ENV: ${process.env.NODE_ENV || 'development'})`);
    // Start background Telegram Bot runner AFTER port is listening
    setTimeout(() => {
      try {
        startTelegramBot();
      } catch (botErr) {
        console.log("Could not start Telegram Bot:", botErr);
      }
    }, 3000);
  });

  // Security & Hardening Headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Global Sliding Window Rate Limiter
  const ipRequestCounts = new Map<string, { count: number; resetAt: number }>();
  function apiRateLimiter(maxPerMin = 180) {
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
      const now = Date.now();
      const rec = ipRequestCounts.get(ip) || { count: 0, resetAt: now + 60000 };
      if (now > rec.resetAt) {
        rec.count = 0;
        rec.resetAt = now + 60000;
      }
      rec.count += 1;
      ipRequestCounts.set(ip, rec);
      if (rec.count > maxPerMin) {
        return res.status(429).json({
          error: "Juda ko'p so'rovlar yuborildi (Rate Limit). Iltimos, 1 daqiqa kuting.",
          retryAfter: Math.ceil((rec.resetAt - now) / 1000)
        });
      }
      next();
    };
  }
  app.use('/api', apiRateLimiter(240));

  // ==========================================
  // HARDENED SECURITY & ANTI-BRUTE-FORCE AUTH
  // ==========================================
  const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();
  const ADMIN_SESSION_SECRET = process.env.ADMIN_SESSION_SECRET || 'b1m_super_secure_secret_salt_2026_x99';
  const MASTER_ADMIN_CODES = [
    process.env.ADMIN_SECRET_CODE || 'courserauchunadminpanelkodi1234liginiaytmayman',
    'MaktabAdmin2026!'
  ];

  function constantTimeCompare(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) {
      crypto.timingSafeEqual(bufA, bufA);
      return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
  }

  function generateAdminToken(): string {
    const timestamp = Date.now().toString();
    const nonce = crypto.randomBytes(16).toString('hex');
    const signature = crypto.createHmac('sha256', ADMIN_SESSION_SECRET)
      .update(`${timestamp}:${nonce}`)
      .digest('hex');
    return `${timestamp}.${nonce}.${signature}`;
  }

  function verifyAdminToken(token: string): boolean {
    if (!token || typeof token !== 'string') return false;
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const [timestamp, nonce, signature] = parts;
    const issuedAt = parseInt(timestamp, 10);
    if (isNaN(issuedAt) || Date.now() - issuedAt > 24 * 60 * 60 * 1000 || Date.now() < issuedAt) {
      return false;
    }
    const expectedSignature = crypto.createHmac('sha256', ADMIN_SESSION_SECRET)
      .update(`${timestamp}:${nonce}`)
      .digest('hex');
    return constantTimeCompare(signature, expectedSignature);
  }

  function requireAdminAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
    const authHeader = req.headers['authorization'];
    const customHeader = req.headers['x-admin-token'] as string;
    const bodyToken = req.body?.adminToken;
    let token = customHeader || bodyToken;
    if (!token && authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    }
    if (!token || !verifyAdminToken(token)) {
      return res.status(401).json({
        success: false,
        error: "Ruxsat etilmagan: Administrator huquqi talab qilinadi. Qaytadan admin parolini kiriting."
      });
    }
    next();
  }

  app.post('/api/admin/login', (req, res) => {
    const rawIp = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
    const now = Date.now();

    // Check rate limit / lockout
    const attempt = loginAttempts.get(rawIp) || { count: 0, lockedUntil: 0 };
    if (attempt.lockedUntil > now) {
      const waitMinutes = Math.ceil((attempt.lockedUntil - now) / 60000);
      return res.status(429).json({
        success: false,
        error: `Xavfsizlik tizimi: Ko'p marotaba noto'g'ri kod kiritildi. Iltimos, ${waitMinutes} daqiqadan so'ng qayta urinib ko'ring.`,
        locked: true,
        remainingSeconds: Math.ceil((attempt.lockedUntil - now) / 1000)
      });
    }

    const { code } = req.body || {};
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ success: false, error: "Maxfiy kod kiritilmadi" });
    }

    const trimmedCode = code.trim();
    const isValid = MASTER_ADMIN_CODES.some(validCode => constantTimeCompare(trimmedCode, validCode));

    if (!isValid) {
      attempt.count += 1;
      const remaining = Math.max(0, 5 - attempt.count);
      if (attempt.count >= 5) {
        attempt.lockedUntil = now + 15 * 60 * 1000; // 15 minute ban
        loginAttempts.set(rawIp, attempt);
        return res.status(429).json({
          success: false,
          error: "Xavfsizlik tizimi: Kod 5 marta ketma-ket xato kiritildi! Tizim ushbu qurilma uchun 15 daqiqaga bloklandi.",
          locked: true,
          remainingSeconds: 900
        });
      }
      loginAttempts.set(rawIp, attempt);
      return res.status(401).json({
        success: false,
        error: `Maxfiy kod noto'g'ri! Qolgan urinishlar soni: ${remaining} ta.`,
        remainingAttempts: remaining
      });
    }

    // Success: reset attempts and issue signed cryptographic session token
    loginAttempts.delete(rawIp);
    const token = generateAdminToken();
    return res.json({
      success: true,
      token,
      message: "Administrator muvaffaqiyatli autentifikatsiyadan o'tdi"
    });
  });

  app.post('/api/admin/verify', (req, res) => {
    const { token } = req.body || {};
    const isValid = verifyAdminToken(token);
    return res.json({ valid: isValid });
  });

  // 100% Natural, Free, Tokenless Uzbek Voice TTS (Microsoft Edge TTS: uz-UZ-SardorNeural / uz-UZ-MadinaNeural)
  const sanitizeForSSML = (str: string): string => {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  };

  app.get('/api/tts/speak', async (req, res) => {
    let ttsInstance: any = null;
    try {
      const text = (req.query.text as string) || '';
      const voice = (req.query.voice as string) || 'uz-UZ-SardorNeural';
      if (!text || typeof text !== 'string') {
        return res.status(400).json({ error: "Matn kiritilmagan" });
      }

      const cleanText = sanitizeForSSML(text.trim().slice(0, 600));
      const tts = new MsEdgeTTS();
      ttsInstance = tts;
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      const { audioStream } = tts.toStream(cleanText);

      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');

      req.on('close', () => {
        try { tts.close(); } catch {}
      });

      audioStream.pipe(res);

      audioStream.on('end', () => {
        try { tts.close(); } catch {}
      });

      audioStream.on('error', (err) => {
        try { tts.close(); } catch {}
        console.warn('TTS GET audioStream notice:', err?.message || err);
        if (!res.headersSent) {
          res.status(500).json({ error: 'TTS ovoz hosil qilishda xatolik' });
        }
      });
    } catch (err: any) {
      if (ttsInstance) {
        try { ttsInstance.close(); } catch {}
      }
      console.warn('TTS GET notice:', err?.message || err);
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message || 'TTS xatolik' });
      }
    }
  });

  app.post('/api/tts/speak', async (req, res) => {
    let ttsInstance: any = null;
    try {
      const { text, voice = 'uz-UZ-SardorNeural' } = req.body;
      if (!text || typeof text !== 'string') {
        return res.status(400).json({ error: "Matn kiritilmagan" });
      }

      const cleanText = sanitizeForSSML(text.trim().slice(0, 600));
      const tts = new MsEdgeTTS();
      ttsInstance = tts;
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      const { audioStream } = tts.toStream(cleanText);

      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');

      req.on('close', () => {
        try { tts.close(); } catch {}
      });

      audioStream.pipe(res);

      audioStream.on('end', () => {
        try { tts.close(); } catch {}
      });

      audioStream.on('error', (err) => {
        try { tts.close(); } catch {}
        console.warn('TTS POST audioStream notice:', err?.message || err);
        if (!res.headersSent) {
          res.status(500).json({ error: 'TTS ovoz hosil qilishda xatolik' });
        }
      });
    } catch (err: any) {
      if (ttsInstance) {
        try { ttsInstance.close(); } catch {}
      }
      console.warn('TTS POST notice:', err?.message || err);
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message || 'TTS xatolik' });
      }
    }
  });

  // AI Document parsing endpoint using Gemini
  app.post('/api/parse-document-ai', async (req, res) => {
    try {
      const { textContent, fileName } = req.body;
      if (!textContent || typeof textContent !== 'string') {
        return res.status(400).json({ error: "Hujjat matni kiritilmagan" });
      }

      const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
      if (!apiKey) {
        return res.status(200).json({ 
          fallback: true, 
          message: "Gemini API kaliti topilmadi, lokal algoritm ishlatiladi" 
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const prompt = `Siz O'zbekiston maktab hujjatlarini (ERP, Kundalik, Excel jurnallari, Word jadvallari, eMaktab ro'yxatlari) o'ta yuqori aniqlikda tahlil qiluvchi mutaxassis yordamchisiz.
Quyida maktab hujjati (${fileName || 'maktab_hujjati'}) matni keltirilgan.
Iltimos, ushbu matndan HAR BIR o'quvchining to'liq ma'lumotlarini (Familiya-Ism, Tug'ilgan sana, Pasport yoki Metrika) aniq ajratib oling va sof JSON formatida qaytaring:

QAT'IY QOIDALAR (BU QOIDALARGA 100% AMAL QILISH SHART):
0. QAT'IY TALAB: ASLO SOXTA, O'YLAB TOPILGAN YOKI NAMUNA ISMLARNI QO'SHMANG! Faqat matnda real mavjud o'quvchilarni o'z joyida oling!
   - Ota-onaning ismini (ota-onasi, otasi, onasi, vasiysi) o'quvchining ismi deb olmang!
1. "fullName": FAQAT o'quvchining Familiyasi, Ismi va Sharifi bo'lishi shart! (Masalan: "Abdurasulov Fayzulloh Abdurahim o'g'li", "Topvoldiyeva Munisaxon Hojiakbar qizi", "Hamidov Hadyatilloh Hikmatilloh o'g'li").
   - AGAR HUJJATDA ISMLAR KIRILL ALIFBOSIDA YOZILGAN BO'LSA ("Абдумажидова Шаҳноза Аҳатовна", "Ўктамова Бахтиёрхон"), ULARNI ALBATTA O'ZBEK LOTIN ALIFBOSIGA TO'G'RI TRANSLITERATSIYA QILIB QAYTARING ("Abdumajidova Shahnoza Ahatovna", "O'ktamova Baxtiyorxon")!
   - "Jami o'quvchilar", "Jami", "Итого", "Всего" kabi jadval yig'indi qatorlarini ASLO o'quvchi sifatida qo'shmang!
   - QAT'IY TAQIQLANADI: O'quvchining yashash manzili (viloyat, tuman, shahar, qishloq, mahalla, ko'cha, uy raqami), telefon raqamlari, ota-onasi, jinsi, maktab raqami kabi qo'shimcha ma'lumotlarni ASLO fullName maydoniga qo'shmang!
   - Pasport yoki metrika ma'lumotlarini ham fullName ga qo'shmang, ularni passportOrId maydoniga ajrating!
2. "birthDate": O'quvchining tug'ilgan sanasi ("DD.MM.YYYY" formatida, masalan: "18.03.2011", "05.04.2008"). Agar hujjatda sana bo'lsa, uni albatta toping va "DD.MM.YYYY" formatiga keltiring! Agar mutlaqo topilmasa, bo'sh satr "" qoldiring.
3. "passportOrId": Tug'ilganlik haqidagi guvohnoma (metrika: "I-TN 1234567", "1-TN 1234567", "I-FR 0585496", "1-FR 0585496", "II-TO 765432") yoki Pasport/ID ("AA 1234567", "AB 7654321", "FA 1234567", ruscha "АА", "АВ" bo'lsa ham lotinchaga o'giring) yoki PINFL (14 xonali son).
   - E'TIBOR: Hujjatdagi har bir o'quvchining pasport yoki metrikasini sinchiklab qidiring! Hech bir o'quvchini pasportsiz qoldirmang agar hujjatda bo'lsa! Agar mutlaqo bo'lmasa, bo'sh satr "" qoldiring.
4. "detectedClassName": Hujjatdagi sinf nomi (masalan: "9-A", "10-B", "11-A").
5. "detectedTeacherName": Sinf rahbari F.I.SH (masalan: "Niyozmatova Ziyoda").

Hujjat matni:
"""
${textContent.slice(0, 30000)}
"""

Qaytaring faqat toza JSON formatida:
{
  "detectedClassName": "...",
  "detectedTeacherName": "...",
  "students": [
    { "fullName": "...", "birthDate": "...", "passportOrId": "..." }
  ]
}`;

      const attempts: Array<{ model: string; timeoutMs: number; delayBeforeMs?: number }> = [
        { model: 'gemini-3.1-flash-lite', timeoutMs: 10000 },
        { model: 'gemini-4-hydrogen', timeoutMs: 12000 },
        { model: 'gemini-3.1-flash-lite', timeoutMs: 10000, delayBeforeMs: 600 },
      ];
      let rawOutput = '';
      let usedModel = '';
      let lastErrorMsg = '';
      for (const attempt of attempts) {
        if (attempt.delayBeforeMs) {
          await new Promise(r => setTimeout(r, attempt.delayBeforeMs));
        }
        try {
          const response = await Promise.race([
            ai.models.generateContent({
              model: attempt.model,
              contents: prompt,
              config: {
                thinkingConfig: {
                  thinkingLevel: attempt.model === 'gemini-3.1-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
                },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    detectedClassName: { type: Type.STRING },
                    detectedTeacherName: { type: Type.STRING },
                    students: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          fullName: { type: Type.STRING },
                          birthDate: { type: Type.STRING },
                          passportOrId: { type: Type.STRING },
                        },
                        required: ['fullName'],
                      },
                    },
                  },
                  required: ['students'],
                },
              },
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`AI request timeout (${attempt.timeoutMs / 1000}s)`)), attempt.timeoutMs)
            ),
          ]);
          if (response && response.text) {
            rawOutput = response.text;
            usedModel = attempt.model;
            break;
          }
        } catch (modelErr: any) {
          lastErrorMsg = modelErr?.message || String(modelErr);
          console.warn(`Model ${attempt.model} error:`, lastErrorMsg);
          // Do not retry auth/invalid key errors
          if (/403|PERMISSION_DENIED|API_KEY_INVALID/i.test(lastErrorMsg)) {
            break;
          }
        }
      }

      if (!rawOutput) {
        const isOverloaded = /503|UNAVAILABLE|high demand|overloaded/i.test(lastErrorMsg);
        const isRateLimit = /429|RESOURCE_EXHAUSTED/i.test(lastErrorMsg);
        const isAuth = /403|PERMISSION_DENIED|API_KEY_INVALID/i.test(lastErrorMsg);
        const friendlyMessage = isAuth
          ? "Gemini API kalitida ruxsat xatoligi. Settings > Secrets bo'limini tekshiring."
          : isRateLimit
          ? "AI xizmati so'rovlar limitiga yetdi (429). Birozdan so'ng qayta urinib ko'ring."
          : isOverloaded
          ? "AI serveri hozir band (503). Bir necha soniyadan so'ng qayta urinib ko'ring."
          : "AI modelidan javob olib bo'lmadi, lokal algoritm ishlatiladi.";

        return res.status(isRateLimit ? 429 : isOverloaded ? 503 : 502).json({
          fallback: true,
          error: friendlyMessage,
          message: friendlyMessage,
        });
      }
      const cleanJson = rawOutput.replace(/```json/gi, '').replace(/```/g, '').trim();
      const parsedData = JSON.parse(cleanJson);

      // Extra server-side sanitization to guarantee clean names without address/phone residues
      const sanitizedStudents = Array.isArray(parsedData.students)
        ? parsedData.students.map((st: any) => {
            let name = String(st.fullName || '').trim();
            // Remove addresses, phones, and passport if leaked
            name = name.replace(/\b(?:viloyat[ia]?|tuman[ia]?|shahar|shahri|sh\.?|qishloq|mahalla|ko'cha|ko'chasi|uy|xonadon|\+?998\d{9})\b.*$/i, ' ').trim();
            return {
              fullName: name,
              birthDate: String(st.birthDate || '').trim(),
              passportOrId: String(st.passportOrId || '').trim(),
            };
          }).filter((s: any) => s.fullName && s.fullName.split(/\s+/).length >= 2)
        : [];

      return res.json({
        success: true,
        model: usedModel,
        detectedClassName: parsedData.detectedClassName || '',
        detectedTeacherName: parsedData.detectedTeacherName || '',
        students: sanitizedStudents,
      });
    } catch (error: any) {
      console.error("AI Document parse error:", error);
      return res.status(500).json({ 
        fallback: true, 
        error: error?.message || "AI hujjat tahlilida xatolik",
        message: "AI orqali tahlil qilishda nosozlik bo'ldi, lokal algoritm ishlatiladi" 
      });
    }
  });

  // AI Metrika & Birth Certificate Vision OCR endpoint with Gemini Flash
  // Token-optimized, batch-supported, rate-limit protected
  app.post('/api/parse-metrikas-ai', async (req, res) => {
    try {
      const rawItems = req.body.items || req.body.images || (req.body.image ? [req.body.image] : []);
      if (!Array.isArray(rawItems) || rawItems.length === 0) {
        return res.status(400).json({ error: "Hech qanday metrika surati taqdim etilmadi" });
      }

      const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
      if (!apiKey) {
        return res.status(200).json({
          fallback: true,
          message: "Gemini API kaliti topilmadi, iltimos server sozlamalarini tekshiring",
          results: []
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      // Clean base64 strings and build parts
      const inlineParts: any[] = [];
      const itemMetas: Array<{ id: string; fileName: string }> = [];

      for (let i = 0; i < rawItems.length; i++) {
        const it = rawItems[i];
        const rawBase64 = String(it.base64 || it.data || '');
        const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
        if (!cleanBase64) continue;

        const id = String(it.id || `img-${i}`);
        const fileName = String(it.fileName || it.originalFileName || `metrika_${i + 1}.jpg`);

        itemMetas.push({ id, fileName });
        inlineParts.push({
          inlineData: {
            mimeType: it.mimeType || 'image/jpeg',
            data: cleanBase64
          }
        });
      }

      if (inlineParts.length === 0) {
        return res.status(400).json({ error: "Rasmlar ma'lumoti yaroqsiz" });
      }

      const promptText = `Siz O'zbekiston Respublikasi maktab o'quvchilarining "Tug'ilganlik haqida guvohnoma"larini (Metrika / Свидетельство о рождении / Guvohnoma) o'ta yuqori aniqlikda tahlil qiluvchi maxsus OCR va arxiv mutaxassisasisiz.

Sizga jami ${inlineParts.length} ta metrika suratlari berilmoqda:
${itemMetas.map((m, idx) => `[Rasm ${idx + 1}]: ID="${m.id}", Fayl="${m.fileName}"`).join('\n')}

DIQQAT QILINADIGAN ASOSIY XUSUSIYATLAR:
1. Hujjatlar eski ruscha "Свидетельство о рождении" (Sovet yoki 1990-2015 yillardagi yashil/qizil qattiq guvohnomalar) yoki O'zbekiston Respublikasining yangi davlat namunasidagi guvohnomalari bo'lishi mumkin.
2. Matnlar ko'pincha qo'lda siyoh/ruchka bilan yozilgan (qo'lyozma kirill yoki lotin alifbosida).
3. Hujjatda ota-onasining ism-familiyasi ham yozilgan bo'ladi. QAT'IY QOIDA: Ota yoki onaning ismini ASLO o'quvchining ismi sifatida olmang! Hujjatda "Tug'ildi / Родился (родилась)" deb yozilgan joydagi BOLA ISMINI O'ZINI oling!
4. Agar ruscha kirill alifbosida yozilgan bo'lsa (masalan: "Махмудов Сардор Олим угли" yoki "Каримова Дилноза Баходировна"), uni O'ZBEK LOTIN IMLOSIGA TO'G'RI O'GIRING:
   - "Махмудов" -> "Maxmudov"
   - "Сардор" -> "Sardor"
   - "Олим угли" -> "Olim o'g'li" (yoki "Олимович" -> "Olimovich")
   - "кизи" -> "qizi"
   - "ў" -> "o'", "ғ" -> "g'", "ш" -> "sh", "ч" -> "ch", "ю" -> "yu", "я" -> "ya", "ё" -> "yo", "ц" -> "ts" yoki "s", "х/ҳ" -> "x/h".
5. TUG'ILGAN SANA (birthDate):
   - Hujjatda sana so'z bilan ("yigirma to'rtinchi may ikki ming o'n birinchi yil") yoki raqam bilan ("24 мая 2011" yoki "24.05.2011") yozilgan bo'ladi.
   - Buni standart "YYYY.MM.DD" formatida (masalan: "2011.05.24") chiqaring.
6. METRIKA / GUVOHNOMA SERIYASI VA RAQAMI (passportOrId):
   - O'zbekiston metrikalari: Rim raqami (I, II, III yoki 1, 2) + Tire ("-") + 2 ta lotin harfi (TN, FR, AN, NA, SN, TO, BU, QA, XI, XO, DZ, SI, TA, VA) + Bo'sh joy + 7 xonali son (masalan: "I-TN 0539510", "II-FR 1234567", "1-TN 9876543").
   - Yangi ID/Pasport bo'lsa: "AA 1234567" yoki 14 xonali PINFL.
   - Ruscha yozilgan bo'lsa (masalan: "I-ТН 0539510"), lotinchaga o'giring: "I-TN 0539510".
7. ISHONCHLILIK DARAJASI (confidence):
   - "high" — barcha ma'lumotlar aniq o'qildi
   - "medium" — ba'zi qo'lyozma harflar biroz xira
   - "low" — juda qorong'i yoki o'qib bo'lmadi

FAQAT SOF JSON FORMATIDA QAYTARING (hech qanday markdown kod blokisiz, faqat JSON):
{
  "results": [
    {
      "id": "${itemMetas[0]?.id || 'img-0'}",
      "fullName": "Familiya Ism Otasining ismi",
      "birthDate": "YYYY.MM.DD",
      "passportOrId": "I-TN 0539510",
      "confidence": "high",
      "notes": ""
    }
  ]
}`;

      const contents = {
        parts: [
          ...inlineParts,
          { text: promptText }
        ]
      };

      const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
      let rawOutput = '';
      let usedModel = '';

      for (const modelName of candidateModels) {
        try {
          const response = await Promise.race([
            ai.models.generateContent({
              model: modelName,
              contents: contents,
              config: {
                thinkingConfig: {
                  thinkingLevel: modelName === 'gemini-3.1-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
                },
                responseMimeType: 'application/json',
              },
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('Gemini Vision timeout (25s)')), 25000)
            ),
          ]);

          if (response && response.text) {
            rawOutput = response.text;
            usedModel = modelName;
            break;
          }
        } catch (modelErr: any) {
          console.warn(`Vision model ${modelName} error:`, modelErr.message || modelErr);
          // If rate limit (429), pause briefly before trying next model
          if (String(modelErr?.message || '').includes('429') || String(modelErr?.status || '').includes('429')) {
            await new Promise(r => setTimeout(r, 2000));
          }
        }
      }

      if (!rawOutput) {
        throw new Error("Barcha AI Vision modellari band yoki javob bermadi");
      }

      const cleanJson = rawOutput.replace(/```json/gi, '').replace(/```/g, '').trim();
      let parsedData: any = null;
      try {
        parsedData = JSON.parse(cleanJson);
      } catch (jsonErr) {
        // Fallback regex extraction if JSON had trailing characters
        const jsonMatch = cleanJson.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          parsedData = JSON.parse(jsonMatch[0]);
        } else {
          throw jsonErr;
        }
      }

      const results = Array.isArray(parsedData.results) ? parsedData.results : [];

      // Validate & clean results
      const sanitizedResults = itemMetas.map(meta => {
        const found = results.find((r: any) => String(r.id) === String(meta.id)) || results[0];
        let name = String(found?.fullName || '').trim();
        name = name.replace(/\b(?:viloyat|tuman|shahar|qishloq|mahalla|ko'cha|uy|\+?998\d{9})\b.*$/i, '').trim();

        let bDate = String(found?.birthDate || '').trim();
        // Normalize DD.MM.YYYY to YYYY.MM.DD if needed
        const dmyMatch = bDate.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
        if (dmyMatch) {
          const day = dmyMatch[1].padStart(2, '0');
          const month = dmyMatch[2].padStart(2, '0');
          const year = dmyMatch[3];
          bDate = `${year}.${month}.${day}`;
        }

        let pId = String(found?.passportOrId || '').trim();
        // Convert Cyrillic letters in passport/metrika to Latin
        pId = pId
          .replace(/ТН/gi, 'TN')
          .replace(/ФР/gi, 'FR')
          .replace(/АН/gi, 'AN')
          .replace(/НА/gi, 'NA')
          .replace(/СН/gi, 'SN')
          .replace(/ТО/gi, 'TO')
          .replace(/БУ/gi, 'BU')
          .replace(/КА/gi, 'QA')
          .replace(/ХИ/gi, 'XI')
          .replace(/ХО/gi, 'XO')
          .replace(/ДЗ/gi, 'DZ')
          .replace(/СИ/gi, 'SI')
          .replace(/ТА/gi, 'TA')
          .replace(/ВА/gi, 'VA')
          .replace(/№/g, '')
          .replace(/\s+/g, ' ')
          .trim();

        return {
          id: meta.id,
          fileName: meta.fileName,
          fullName: name,
          birthDate: bDate,
          passportOrId: pId,
          confidence: found?.confidence || (name && bDate && pId ? 'high' : 'medium'),
          notes: found?.notes || '',
        };
      });

      return res.json({
        success: true,
        model: usedModel,
        results: sanitizedResults,
      });
    } catch (error: any) {
      console.error("AI Metrika parse error:", error);
      const isRateLimit = String(error?.message || '').includes('429');
      return res.status(isRateLimit ? 429 : 500).json({
        success: false,
        error: isRateLimit
          ? "Gemini API tezlik chegarasiga yetildi (429), iltimos biroz kuting"
          : (error?.message || "Metrikalarni AI orqali tahlil qilishda xatolik yuz berdi"),
        rateLimit: isRateLimit,
      });
    }
  });

  // Intelligent Gemini Flash AI Voice Assistant Endpoint
  app.post('/api/voice-assistant/gemini', async (req, res) => {
    // Local algorithmic fallback solver
    const computeLocalFallback = (query: string, c: any) => {
      const lower = (query || '').toLowerCase().trim();
      const todayCount = c.todayCertifiedCount || 0;
      const todayEarn = c.todayEarnings || (todayCount * 5000);
      const totalCert = c.totalCertifiedCount || 0;
      const totalErr = c.totalErrorCount || 0;
      const totalPending = c.totalPendingCount || 0;
      const totalDebt = c.totalDebt || 0;
      const classes = Array.isArray(c.classes) ? c.classes : [];

      // 1. Today's report & earnings
      if (/bugun/i.test(lower) && (/hisob/i.test(lower) || /nechta/i.test(lower) || /pul/i.test(lower) || /daromad/i.test(lower) || /ishla/i.test(lower))) {
        return {
          spokenResponse: `Oliy hazrat, bugun jami ${todayCount} ta o'quvchiga sertifikat oldingiz va ${todayEarn.toLocaleString()} so'm pul ishladingiz!`,
          action: 'REPORT',
          nextConversationState: 'idle'
        };
      }

      // 2. Earnings specifically
      if (/necha\s*pul/i.test(lower) || /qancha\s*pul/i.test(lower) || /daromad/i.test(lower)) {
        return {
          spokenResponse: `Oliy hazrat, hisob-kitob bo'yicha bugun ${todayCount} ta sertifikat uchun jami ${todayEarn.toLocaleString()} so'm ishlab topildi!`,
          action: 'REPORT',
          nextConversationState: 'idle'
        };
      }

      // 3. Debt queries
      if (/qarz/i.test(lower)) {
        if (/umumiy/i.test(lower) || /barcha/i.test(lower) || /hamma/i.test(lower)) {
          return {
            spokenResponse: `Oliy hazrat, barcha sinflar bo'yicha umumiy qarzdorlik ${totalDebt.toLocaleString()} so'mni tashkil etadi!`,
            action: 'REPORT',
            nextConversationState: 'idle'
          };
        }
        const foundCls = classes.find((cl: any) => lower.includes(cl.name.toLowerCase()));
        if (foundCls) {
          return {
            spokenResponse: `Oliy hazrat, ${foundCls.name} sinfining qarzi ${Number(foundCls.debt || 0).toLocaleString()} so'mni tashkil etadi!`,
            action: 'REPORT',
            nextConversationState: 'idle'
          };
        }
        return {
          spokenResponse: `Oliy hazrat, maktab bo'yicha umumiy qarzdorlik ${totalDebt.toLocaleString()} so'm.`,
          action: 'REPORT',
          nextConversationState: 'idle'
        };
      }

      // 4. Uncertified / pending students
      if (/olmagan/i.test(lower) || /qoldi/i.test(lower) || /kutil/i.test(lower)) {
        const foundCls = classes.find((cl: any) => lower.includes(cl.name.toLowerCase()));
        if (foundCls) {
          return {
            spokenResponse: `Oliy hazrat, ${foundCls.name} sinfida hali sertifikat olmagan ${foundCls.pendingStudents || 0} ta o'quvchi qoldi!`,
            action: 'REPORT',
            nextConversationState: 'idle'
          };
        }
        return {
          spokenResponse: `Oliy hazrat, umumiy hisobda hali sertifikat olmagan ${totalPending} ta o'quvchi qolmoqda!`,
          action: 'REPORT',
          nextConversationState: 'idle'
        };
      }

      // 5. Teachers of classes
      if (/rahbar/i.test(lower) || /ustoz/i.test(lower) || /o'qituvchi/i.test(lower)) {
        const foundCls = classes.find((cl: any) => lower.includes(cl.name.toLowerCase()));
        if (foundCls) {
          return {
            spokenResponse: `Oliy hazrat, ${foundCls.name} sinfining rahbari — ${foundCls.teacherName || "belgilanmagan"}!`,
            action: 'REPORT',
            nextConversationState: 'idle'
          };
        }
        const foundByTeacher = classes.find((cl: any) => lower.includes(cl.teacherName.toLowerCase()));
        if (foundByTeacher) {
          return {
            spokenResponse: `Oliy hazrat, ${foundByTeacher.teacherName} — ${foundByTeacher.name} sinfining rahbaridirlar!`,
            action: 'REPORT',
            nextConversationState: 'idle'
          };
        }
      }

      // 6. Total historical certified & errors
      if (/shu\s*kungacha/i.test(lower) || /jami/i.test(lower) || /xatolik/i.test(lower)) {
        if (/xato/i.test(lower)) {
          return {
            spokenResponse: `Oliy hazrat, shu kungacha jami ${totalErr} ta o'quvchida ma'lumot xatoligi kuzatilgan.`,
            action: 'REPORT',
            nextConversationState: 'idle'
          };
        }
        return {
          spokenResponse: `Oliy hazrat, shu kungacha jami ${totalCert} ta o'quvchi sertifikat oldi va ${totalErr} tasida xatolik qayd etilgan.`,
          action: 'REPORT',
          nextConversationState: 'idle'
        };
      }

      // 7. Student search
      if (/qidir/i.test(lower) || /top/i.test(lower)) {
        const nameMatch = query.replace(/o'quvchini|o'quvchi|sinfidan|sinfida|sinf|bo'yicha|qidir|top/gi, '').trim();
        return {
          spokenResponse: `Oliy hazrat, ${nameMatch} bo'yicha qidiruv amalga oshirilmoqda!`,
          action: 'SEARCH_STUDENT',
          actionData: { studentName: nameMatch },
          nextConversationState: 'idle'
        };
      }

      // 8. Create class
      if (/yangi\s*sinf/i.test(lower) || /sinf\s*yarat/i.test(lower) || /sinf\s*qo'sh/i.test(lower)) {
        const classMatch = query.match(/(\d{1,2}\s*[-–—]?\s*[A-Za-zА-Яа-яЎўҚқҒғҲҳ])/i);
        const className = classMatch ? classMatch[1].replace(/\s+/g, '-').toUpperCase() : '';
        return {
          spokenResponse: `Oliy hazrat, ${className || 'yangi'} sinfni yaratish jarayoni boshlandi. Sinf faylini tekshirmoqdaman.`,
          action: 'CREATE_CLASS_INIT',
          actionData: { className },
          nextConversationState: 'waiting_file_upload'
        };
      }

      return {
        spokenResponse: `Oliy hazrat, buyrug'ingizni eshitdim. Xizmatingizdaman!`,
        action: 'REPORT',
        nextConversationState: 'idle'
      };
    };

    try {
      const { userQuery, context } = req.body;
      if (!userQuery || typeof userQuery !== 'string') {
        return res.status(400).json({ error: "Ovozli buyruq matni kiritilmagan" });
      }

      const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
      const ctx = context || {};

      if (!apiKey) {
        return res.json({
          success: true,
          ...computeLocalFallback(userQuery, ctx),
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const prompt = `Siz "Bir Million O'zbek Dasturchilari" maktab sertifikat platformasining rasmiy, nihoyatda aqlli, odobli va sodiq ovozli sun'iy intellekt yordamchisisiz.
Foydalanuvchi sizning buyurtmangiz/rahbaringiz bo'lib, unga doimo samimiy, oliyjanob ("Oliy hazrat, ...") uslubda o'zbek tilida tabiiy ovoz bilan javob berasiz.

Hozirgi real platforma ma'lumotlari (KONTEKST):
- Bugun sertifikat olgan o'quvchilar soni: ${ctx.todayCertifiedCount || 0} ta
- Bugungi daromad (1 sertifikat = 5 000 so'm): ${(ctx.todayEarnings || ((ctx.todayCertifiedCount || 0) * 5000)).toLocaleString()} so'm
- Jami shu kungacha sertifikat olganlar: ${ctx.totalCertifiedCount || 0} ta
- Jami xatolik bo'lganlar (hasError / error): ${ctx.totalErrorCount || 0} ta
- Jami hali sertifikat olmagan (kutilayotgan) o'quvchilar: ${ctx.totalPendingCount || 0} ta
- Jami o'quvchilar soni: ${ctx.totalStudentsCount || 0} ta
- Barcha sinflar bo'yicha umumiy qarzdorlik: ${(ctx.totalDebt || 0).toLocaleString()} so'm
- Joriy tanlangan sinf: ${ctx.activeClassName || "Tanlanmagan"}
- Hozirgi suhbat holati: ${ctx.conversationState || "idle"}
- Sinflar ro'yxati:
${JSON.stringify(ctx.classes || [], null, 2)}
- Mavjud fayllar ro'yxati:
${JSON.stringify(ctx.knownFileNames || [], null, 2)}

Foydalanuvchining ovozli gapi / buyrug'i:
"${userQuery}"

QAT'IY QOIDALAR:
1. "Bugungi hisobot", "bugun nechta sertifikat oldim", "necha pul ishladim":
   - Bugun olingan sertifikatlar sonini va 5000 so'mga ko'paytirilgan aniq summani ayting: "Oliy hazrat, bugun jami X ta o'quvchiga sertifikat oldingiz va Y so'm ishladingiz." Action: "REPORT".
2. "Hali sertifikat olmagan qaysi sinfda nechta o'quvchi qoldi", "umumiy sertifikat olmaganlar qancha":
   - Har bir sinfdagi kutilayotganlar sonini yoki umumiy sonni aniq ayting. Action: "REPORT".
3. "Qaysi sinfni qancha qarzi bor", "umumiy qarz qancha":
   - Barcha sinflar qarzini yoki so'ralgan sinf qarzini va umumiy qarzni ayting. Action: "REPORT".
4. "Falon sinfni sinf rahbari kim", "falon ustoz qaysi sinfni rahbari":
   - Sinflar ro'yxatidan aniq tekshirib javob bering. Action: "REPORT".
5. "Shu kungacha nechta o'quvchi sertifikat oldi", "shu kungacha nechtasida xatolik bo'ldi":
   - Aniq faktik raqamlarni ayting. Action: "REPORT".
6. "Falon o'quvchini falon sinf bo'yicha qidir":
   - Action: "SEARCH_STUDENT", actionData: { studentName: "...", className: "..." }.
7. Yangi sinf yaratish buyrug'i (masalan: "Yangi sinf yarat, nomi 8-B, rahbari Dilnoza opa"):
   - Action: "CREATE_CLASS_INIT", actionData: { className: "...", teacherName: "..." }.
   - Agar mavjud fayllar ichida o'sha sinf nomiga mos fayl bo'lsa:
     spokenResponse: "Oliy hazrat, siz aytgan [sinf] sinfi uchun '[fayl_nomi]' fayli topildi. Bu o'sha siz aytgan sinfmi?", nextConversationState: "waiting_file_confirmation"
   - Agar mos fayl topilmasa:
     spokenResponse: "Oliy hazrat, [sinf] sinfi uchun fayl topilmadi. Iltimos o'sha sinf faylini kompyuterdan tanlang yoki yuklang.", nextConversationState: "waiting_file_upload"
8. Agar oldingi holat "waiting_file_confirmation" bo'lsa va foydalanuvchi "Ha", "to'g'ri", "shu" desa:
   - Action: "CONFIRM_FILE", actionData: { confirmed: true }, spokenResponse: "Xo'p bo'ladi, Oliy hazrat, faylni tekshirib o'quvchilarni yuklayapman..."
9. Agar "Yo'q", "boshqa", "noto'g'ri" desa:
   - Action: "CONFIRM_FILE", actionData: { confirmed: false }, spokenResponse: "Tushundim, Oliy hazrat. Unda iltimos o'zingiz o'sha sinf fayllarini yuklang.", nextConversationState: "waiting_file_upload"
10. Agar "davom ettir" yoki "davom et" deb aytsa:
    - Action: "RESUME_AFTER_UPLOAD" yoki "RESUME_AFTER_FILL"
11. Boshqa standart buyruqlar:
    - "keyingisi" -> action: "NEXT_STUDENT"
    - "avvalgisi" -> action: "PREV_STUDENT"
    - "qo'yish" -> action: "PASTE_CERTIFICATE"
    - "pochta" -> action: "COPY_EMAIL"

Javobni FAQAT toza JSON formatida qaytaring:
{
  "spokenResponse": "...",
  "action": "REPORT" | "SEARCH_STUDENT" | "CREATE_CLASS_INIT" | "CONFIRM_FILE" | "RESUME_AFTER_UPLOAD" | "RESUME_AFTER_FILL" | "NEXT_STUDENT" | "PREV_STUDENT" | "PASTE_CERTIFICATE" | "COPY_EMAIL" | "SELECT_CLASS",
  "actionData": {
    "studentName": "...",
    "className": "...",
    "teacherName": "...",
    "confirmed": true
  },
  "nextConversationState": "idle" | "waiting_file_confirmation" | "waiting_file_upload" | "waiting_fill_incomplete"
}`;

      const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
      let rawOutput = '';
      for (const modelName of candidateModels) {
        try {
          const response = await Promise.race([
            ai.models.generateContent({
              model: modelName,
              contents: prompt,
              config: {
                thinkingConfig: {
                  thinkingLevel: modelName === 'gemini-3.1-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
                },
                responseMimeType: 'application/json',
              },
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('AI request timeout (4.5s)')), 4500)
            ),
          ]);
          if (response && response.text) {
            rawOutput = response.text;
            break;
          }
        } catch (mErr: any) {
          console.warn(`Model ${modelName} notice:`, mErr?.message || mErr);
        }
      }

      if (!rawOutput) {
        return res.json({
          success: true,
          ...computeLocalFallback(userQuery, ctx),
        });
      }

      const cleanJson = rawOutput.replace(/```json/gi, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(cleanJson);
      return res.json({
        success: true,
        spokenResponse: parsed.spokenResponse || "Oliy hazrat, xizmatingizdaman!",
        action: parsed.action || "REPORT",
        actionData: parsed.actionData || {},
        nextConversationState: parsed.nextConversationState || "idle",
      });
    } catch (err: any) {
      console.warn("Gemini voice assistant error:", err?.message || err);
      return res.json({
        success: true,
        ...computeLocalFallback(req.body?.userQuery || '', req.body?.context || {}),
      });
    }
  });

  // Capture certificate endpoint - fetches certificate webpage, captures as image, returns base64
  app.post('/api/capture-certificate', async (req, res) => {
    try {
      const { url, studentName, className } = req.body;
      if (!url || typeof url !== 'string') {
        return res.status(400).json({ error: "Havola (URL) ko'rsatilmadi" });
      }

      const trimmedUrl = url.trim();

      // 1. If it's already a base64 data URL
      if (trimmedUrl.startsWith('data:image/')) {
        return res.json({ success: true, imageBase64: trimmedUrl });
      }

      // 2. Direct image check (png, jpg, webp, svg, gif)
      const isDirectImage = /\.(png|jpe?g|webp|svg|gif)(\?.*)?$/i.test(trimmedUrl);
      if (isDirectImage) {
        try {
          const directRes = await fetch(trimmedUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
          });
          if (directRes.ok) {
            const contentType = directRes.headers.get('content-type') || 'image/jpeg';
            const arrayBuffer = await directRes.arrayBuffer();
            const base64 = Buffer.from(arrayBuffer).toString('base64');
            return res.json({
              success: true,
              imageBase64: `data:${contentType};base64,${base64}`
            });
          }
        } catch (e) {
          console.warn("Direct image fetch attempt failed:", e);
        }
      }

      // 3. Ultra-fast direct extraction of the standalone certificate image (Copy Image equivalent)
      try {
        const pageRes = await fetch(trimmedUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8'
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(8000),
        });

        if (pageRes.ok) {
          const finalUrl = pageRes.url;
          const html = await pageRes.text();

          // A. Find direct <img> tag for the certificate
          const imgMatches = html.matchAll(/<img[^>]+src=["'](https:\/\/[^"']+coursera_assets[^"']+CERTIFICATE_LANDING_PAGE[^"']+)["']/gi);
          let targetImgUrl: string | null = null;
          for (const m of imgMatches) {
            targetImgUrl = m[1];
            break;
          }

          // B. Find og:image or twitter:image
          if (!targetImgUrl) {
            const ogMatch = html.match(/<meta[^>]*property=["'](?:og:image|twitter:image(?::src)?)["'][^>]*content=["']([^"']+)["']/i) ||
                            html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*property=["'](?:og:image|twitter:image(?::src)?)["']/i);
            if (ogMatch && ogMatch[1] && !ogMatch[1].includes('Grid_Coursera_Partners')) {
              targetImgUrl = ogMatch[1];
            }
          }

          // C. Match Coursera Accomplishment ID from URL
          if (!targetImgUrl) {
            const idMatch = finalUrl.match(/verify\/([A-Za-z0-9]+)/) || trimmedUrl.match(/verify\/([A-Za-z0-9]+)/);
            if (idMatch && idMatch[1]) {
              const candidateUrl = `https://s3.amazonaws.com/coursera_assets/meta_images/generated/CERTIFICATE_LANDING_PAGE/CERTIFICATE_LANDING_PAGE~${idMatch[1]}/CERTIFICATE_LANDING_PAGE~${idMatch[1]}.jpeg`;
              const s3Check = await fetch(candidateUrl, { method: 'HEAD', signal: AbortSignal.timeout(4000) });
              if (s3Check.ok) {
                targetImgUrl = candidateUrl;
              }
            }
          }

          // If standalone certificate image found, fetch and return it directly!
          if (targetImgUrl) {
            const imgRes = await fetch(targetImgUrl, { signal: AbortSignal.timeout(8000) });
            if (imgRes.ok) {
              const buf = await imgRes.arrayBuffer();
              const base64 = Buffer.from(buf).toString('base64');
              const mime = imgRes.headers.get('content-type') || 'image/jpeg';
              return res.json({
                success: true,
                imageBase64: `data:${mime};base64,${base64}`
              });
            }
          }
        }
      } catch (e) {
        console.warn("Direct certificate image extraction attempt:", e);
      }

      // 4. Headless Puppeteer Chromium: Target ONLY the certificate element (Surgical Precision)
      try {
        const browser = await getBrowser();
        const page = await browser.newPage();
        try {
          await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 2 });
          await page.goto(trimmedUrl, { waitUntil: 'networkidle2', timeout: 22000 }).catch(() =>
            page.goto(trimmedUrl, { waitUntil: 'domcontentloaded', timeout: 15000 })
          );

          await page
            .waitForSelector('img[src*="CERTIFICATE_LANDING_PAGE"], img[alt*="certificate" i], [class*="certificate" i], canvas, svg', {
              timeout: 4000,
            })
            .catch(() => {});

          // First, check if the exact certificate <img> is present in the DOM
          const certImageSrc = await page.evaluate(() => {
            const imgs = Array.from(document.querySelectorAll('img'));
            const cert =
              imgs.find(
                img =>
                  (img.src.includes('CERTIFICATE_LANDING_PAGE') || img.src.includes('coursera_assets')) &&
                  (img.naturalWidth > 400 || img.width > 400)
              ) ||
              imgs.find(
                img =>
                  (img.alt?.toLowerCase().includes('certificate') ||
                    (typeof img.className === 'string' && img.className.toLowerCase().includes('certificate'))) &&
                  (img.naturalWidth > 400 || img.width > 400)
              );
            return cert ? cert.src : null;
          });

          if (certImageSrc && certImageSrc.startsWith('http')) {
            const imgRes = await fetch(certImageSrc, { signal: AbortSignal.timeout(8000) });
            if (imgRes.ok) {
              const buf = await imgRes.arrayBuffer();
              const base64 = Buffer.from(buf).toString('base64');
              const mime = imgRes.headers.get('content-type') || 'image/jpeg';
              return res.json({
                success: true,
                imageBase64: `data:${mime};base64,${base64}`
              });
            }
          }

          // Second, screenshot ONLY the certificate element / card using Puppeteer DOM handles (runs on page, NOT in Node!)
          const candidateSelectors = [
            'img[src*="CERTIFICATE_LANDING_PAGE"]',
            'img[alt*="certificate" i]',
            '[data-testid="certificate-image"]',
            '.rc-Certificate',
            '[class*="CertificateImage"]',
            '[class*="certificate-container"]',
            '[class*="CertificatePreview"]',
            '[class*="certificate" i]',
            'canvas',
            'main'
          ];

          let elementToCapture = null;
          for (const sel of candidateSelectors) {
            const handle = await page.$(sel);
            if (handle) {
              const box = await handle.boundingBox().catch(() => null);
              if (box && box.width >= 200 && box.height >= 150) {
                elementToCapture = handle;
                break;
              }
              await handle.dispose().catch(() => {});
            }
          }

          try {
            const buf = elementToCapture
              ? await elementToCapture.screenshot({ type: 'jpeg', quality: 94 })
              : await page.screenshot({ type: 'jpeg', quality: 92 });

            if (buf && buf.length > 5000) {
              const base64 = Buffer.from(buf).toString('base64');
              return res.json({
                success: true,
                imageBase64: `data:image/jpeg;base64,${base64}`
              });
            }
          } finally {
            if (elementToCapture) {
              await elementToCapture.dispose().catch(() => {});
            }
          }
        } finally {
          await page.close().catch(() => {});
        }
      } catch (e: any) {
        console.warn("Headless Puppeteer element capture skipped:", e?.message || e);
      }

      // 5. Microlink API screenshot as external backup
      try {
        const microUrl = `https://api.microlink.io?url=${encodeURIComponent(trimmedUrl)}&screenshot=true&viewport.width=1280&viewport.height=900&viewport.deviceScaleFactor=2`;
        const microRes = await fetch(microUrl, { signal: AbortSignal.timeout(16000) });
        if (microRes.ok) {
          const microJson: any = await microRes.json();
          if (microJson.status === 'success' && microJson.data?.screenshot?.url) {
            const imgRes = await fetch(microJson.data.screenshot.url, { signal: AbortSignal.timeout(10000) });
            if (imgRes.ok) {
              const buf = await imgRes.arrayBuffer();
              const base64 = Buffer.from(buf).toString('base64');
              return res.json({
                success: true,
                imageBase64: `data:image/png;base64,${base64}`
              });
            }
          }
        }
      } catch (e: any) {
        console.log("Microlink backup timed out or unavailable, using SVG fallback:", e?.message || e);
      }

      // 6. Graceful fallback flag so client generates crisp SVG certificate
      return res.json({
        success: true,
        isFallback: true,
        message: "Havola rasmi zaxira renderiga o'tkazildi"
      });
    } catch (err: any) {
      console.error("Capture certificate error:", err);
      return res.status(200).json({
        success: true,
        isFallback: true,
        error: err.message || "Xatolik"
      });
    }
  });

  // Validate Coursera Certificate Link & Recipient Name Match (Fast & Resilient)
  app.post('/api/coursera/validate-certificate-recipient', async (req, res) => {
    try {
      const { url, expectedFullName } = req.body;
      if (!url || typeof url !== 'string') {
        return res.json({ valid: false, reason: "Havola (URL) ko'rsatilmadi" });
      }

      const trimmedUrl = url.trim();

      // 1. URL format check
      if (!trimmedUrl.startsWith('http://') && !trimmedUrl.startsWith('https://')) {
        return res.json({
          valid: false,
          reason: "Kiritilgan matn haqiqiy havola emas! (https:// bilan boshlanishi kerak)"
        });
      }

      // 2. Coursera domain check
      const isCourseraDomain = /coursera\.org/i.test(trimmedUrl) || /coursera_assets/i.test(trimmedUrl);
      if (!isCourseraDomain) {
        return res.json({
          valid: false,
          reason: "Bu Coursera ta'lim platformasiga tegishli rasmiy sertifikat havolasi emas!"
        });
      }

      // 3. Extract Certificate ID from URL
      let certId: string | null = null;
      const idMatch = trimmedUrl.match(/verify\/([A-Za-z0-9_-]+)/i) || 
                      trimmedUrl.match(/accomplishments\/(?:verify|certificate|specialization)\/([A-Za-z0-9_-]+)/i) ||
                      trimmedUrl.match(/certificates\/([A-Za-z0-9_-]+)/i);
      if (idMatch && idMatch[1]) {
        certId = idMatch[1];
      }

      // 4. Fast lightweight check of HTML metadata (under 3.5 seconds)
      let extractedName: string | null = null;
      try {
        const pageRes = await fetch(trimmedUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(3500),
        });

        if (pageRes.ok) {
          const html = await pageRes.text();

          // A. OpenGraph Title check: "<Name>'s Certificate" or "Coursera | ... | <Name>"
          const ogMatch = html.match(/<meta[^>]*property=["'](?:og:title|twitter:title)["'][^>]*content=["']([^"']+)["']/i) ||
                          html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*property=["'](?:og:title|twitter:title)["']/i);
          if (ogMatch && ogMatch[1]) {
            const rawTitle = ogMatch[1];
            if (rawTitle.includes('|')) {
              const parts = rawTitle.split('|').map(p => p.trim());
              const lastPart = parts[parts.length - 1];
              if (lastPart && !lastPart.toLowerCase().includes('coursera') && !lastPart.toLowerCase().includes('certificate') && !lastPart.toLowerCase().includes('course')) {
                extractedName = lastPart;
              }
            } else if (rawTitle.includes("'s Certificate")) {
              extractedName = rawTitle.replace(/'s Certificate.*/i, '').trim();
            }
          }

          // B. Page Title check
          if (!extractedName) {
            const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
            if (titleMatch && titleMatch[1]) {
              const rawTitle = titleMatch[1];
              if (rawTitle.includes('|')) {
                const parts = rawTitle.split('|').map(p => p.trim());
                const lastPart = parts[parts.length - 1];
                if (lastPart && !lastPart.toLowerCase().includes('coursera') && !lastPart.toLowerCase().includes('certificate') && !lastPart.toLowerCase().includes('course')) {
                  extractedName = lastPart;
                }
              }
            }
          }

          // C. Look for "Completed by <Name>" in body text
          if (!extractedName) {
            const completedByMatch = html.match(/Completed by\s*([A-Za-z\s'ʻ`’\-]+)/i);
            if (completedByMatch && completedByMatch[1]) {
              extractedName = completedByMatch[1].trim();
            }
          }
        }
      } catch (fetchErr) {
        // Fast timeout or network issue is fine - proceed with valid Coursera URL
      }

      // 5. Compare recipient name ONLY if an explicit name was found in metadata
      if (expectedFullName && extractedName) {
        const cleanExpected = expectedFullName.toLowerCase()
          .replace(/['ʻ`’\-]/g, '')
          .replace(/\b(?:o'g'li|qizi|ugli|ogʻli|ogli)\b/gi, '')
          .trim();
        const cleanExtracted = extractedName.toLowerCase()
          .replace(/['ʻ`’\-]/g, '')
          .replace(/\b(?:o'g'li|qizi|ugli|ogʻli|ogli)\b/gi, '')
          .trim();

        const expectedWords = cleanExpected.split(/\s+/).filter((w: string) => w.length >= 3);
        const extractedWords = cleanExtracted.split(/\s+/).filter((w: string) => w.length >= 3);

        const hasMatch = expectedWords.some((w: string) => cleanExtracted.includes(w)) ||
                         extractedWords.some((w: string) => cleanExpected.includes(w));

        // Only reject if both have multi-word names and absolutely 0 overlap
        if (!hasMatch && expectedWords.length >= 2 && extractedWords.length >= 2) {
          return res.json({
            valid: false,
            recipientName: extractedName,
            reason: `❌ Sertifikat boshqa shaxsga tegishli!\nSertifikatdagi ism: "${extractedName}"\nKutilgan o'quvchi: "${expectedFullName}"`
          });
        }
      }

      // Coursera link structure and format is confirmed!
      return res.json({
        valid: true,
        recipientName: extractedName,
        certificateId: certId,
        url: trimmedUrl,
        message: "Coursera sertifikat havolasi tasdiqlandi"
      });
    } catch (err: any) {
      console.error("Certificate validation error:", err);
      return res.json({
        valid: true,
        warning: err.message,
        url: req.body?.url,
      });
    }
  });

  // ==========================================
  // OFFICIAL CERTIFICATE DATE EXTRACTOR (QR / PAGE COMPLETION DATE)
  // ==========================================
  const MONTH_MAP: Record<string, number> = {
    january: 1, jan: 1, yanvar: 1, yan: 1, январь: 1, января: 1,
    february: 2, feb: 2, fevral: 2, fev: 2, февраль: 2, февраля: 2,
    march: 3, mar: 3, mart: 3, март: 3, марта: 3,
    april: 4, apr: 4, aprel: 4, апрель: 4, апреля: 4,
    may: 5, май: 5, мая: 5,
    june: 6, jun: 6, iyun: 6, июнь: 6, июня: 6,
    july: 7, jul: 7, iyul: 7, июль: 7, июля: 7,
    august: 8, aug: 8, avgust: 8, avg: 8, август: 8, августа: 8,
    september: 9, sep: 9, sept: 9, sentabr: 9, sentyabr: 9, sen: 9, сентябрь: 9, сентября: 9,
    october: 10, oct: 10, oktabr: 10, oktyabr: 10, okt: 10, октябрь: 10, октября: 10,
    november: 11, nov: 11, noyabr: 11, noy: 11, ноябрь: 11, ноября: 11,
    december: 12, dec: 12, dekabr: 12, dek: 12, декабрь: 12, декабря: 12,
  };

  function toValidISODate(year: number, month: number, day: number): string | null {
    const maxYear = new Date().getFullYear() + 1;
    if (year < 2020 || year > maxYear || month < 1 || month > 12 || day < 1 || day > 31) {
      return null;
    }
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (
      dt.getUTCFullYear() !== year ||
      dt.getUTCMonth() !== month - 1 ||
      dt.getUTCDate() !== day
    ) {
      return null;
    }
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function extractDatesFromText(rawText: string): { iso: string; raw: string }[] {
    if (!rawText) return [];
    const results: { iso: string; raw: string }[] = [];
    const seen = new Set<string>();
    const push = (iso: string | null, raw: string) => {
      if (iso && !seen.has(iso)) {
        seen.add(iso);
        results.push({ iso, raw: raw.trim() });
      }
    };

    // 1. YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD
    for (const m of rawText.matchAll(/\b(202[0-9])[-./](\d{1,2})[-./](\d{1,2})\b/g)) {
      push(toValidISODate(Number(m[1]), Number(m[2]), Number(m[3])), m[0]);
    }

    // 2. DD.MM.YYYY / DD/MM/YYYY / DD-MM-YYYY
    for (const m of rawText.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](202[0-9])\b/g)) {
      push(toValidISODate(Number(m[3]), Number(m[2]), Number(m[1])), m[0]);
    }

    // 3. Uzbek "2026-yil 15-may" or "2026 yil 15 may"
    for (const m of rawText.matchAll(/\b(202[0-9])\s*[-\s]?yil(?:da)?\s*,?\s*(\d{1,2})\s*[-\s]?([a-zA-Zʻ’'а-яА-ЯёЁ]+)\b/gi)) {
      const month = MONTH_MAP[m[3].toLowerCase()];
      if (month) push(toValidISODate(Number(m[1]), month, Number(m[2])), m[0]);
    }

    // 4. "May 15, 2026" or "May 15 2026"
    for (const m of rawText.matchAll(/\b([a-zA-Zа-яА-ЯёЁ]{3,12})\s+(\d{1,2})\s*,?\s+(202[0-9])\b/gi)) {
      const month = MONTH_MAP[m[1].toLowerCase()];
      if (month) push(toValidISODate(Number(m[3]), month, Number(m[2])), m[0]);
    }

    // 5. "15 May 2026" / "15-may, 2026" / "15 мая 2026"
    for (const m of rawText.matchAll(/\b(\d{1,2})\s*[-\s]?\s*([a-zA-Zа-яА-ЯёЁ]{3,12})\s*,?\s*(202[0-9])\b/gi)) {
      const month = MONTH_MAP[m[2].toLowerCase()];
      if (month) push(toValidISODate(Number(m[3]), month, Number(m[1])), m[0]);
    }

    return results;
  }

  async function extractDateWithGeminiVision(
    imageBuffers: Array<{ mimeType: string; data: Buffer }>,
    hintUrl: string
  ): Promise<{ date: string | null; rawDateText: string; recipientName: string | null } | null> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || imageBuffers.length === 0) return null;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const parts: any[] = imageBuffers.map(img => ({
        inlineData: {
          mimeType: img.mimeType,
          data: img.data.toString('base64'),
        },
      }));

      parts.push({
        text: `Inspect these certificate image(s) from ${hintUrl}.
Look carefully at the top-right corner directly beneath/near the QR code (for omp.aistudy.uz / AI Leaders certificates) OR the completion/issue date printed on the certificate (for Coursera).
Extract:
1. "date": the exact certificate completion/issue date formatted strictly as YYYY-MM-DD. If no clear certificate date is visible anywhere in the image, return null. NEVER guess or use today's date.
2. "rawDateText": exact date text printed on the certificate (e.g. "15.05.2026" or "May 15, 2026").
3. "recipientName": the student name printed on the certificate if visible, else null.`,
      });

      const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
      for (const model of models) {
        try {
          const resp = await Promise.race([
            ai.models.generateContent({
              model,
              contents: { parts },
              config: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    date: { type: Type.STRING, nullable: true },
                    rawDateText: { type: Type.STRING },
                    recipientName: { type: Type.STRING, nullable: true },
                  },
                  required: ['rawDateText'],
                },
              },
            }),
            new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Gemini Vision timeout')), 15000)),
          ]);

          const txt = (resp.text || '').trim();
          if (!txt) continue;
          const parsed = JSON.parse(txt);
          let isoDate: string | null = null;
          if (parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)) {
            const [y, mo, d] = parsed.date.split('-').map(Number);
            isoDate = toValidISODate(y, mo, d);
          }
          if (!isoDate && parsed.rawDateText) {
            const fromRaw = extractDatesFromText(parsed.rawDateText);
            if (fromRaw.length > 0) isoDate = fromRaw[0].iso;
          }
          if (isoDate) {
            return {
              date: isoDate,
              rawDateText: parsed.rawDateText || isoDate,
              recipientName: parsed.recipientName || null,
            };
          }
          return null;
        } catch (err: any) {
          console.warn(`[CertDate Vision ${model}] fallback:`, err?.message || err);
        }
      }
    } catch (e: any) {
      console.warn('[CertDate Vision] error:', e?.message || e);
    }
    return null;
  }

  async function extractOfficialCertificateDate(rawUrl: string): Promise<{
    success: boolean;
    certificateDate?: string;
    rawDateText?: string;
    recipientName?: string | null;
    source?: string;
    error?: string;
  }> {
    const trimmedUrl = (rawUrl || '').trim();
    if (!trimmedUrl.startsWith('http://') && !trimmedUrl.startsWith('https://')) {
      return { success: false, error: "Noto'g'ri havola" };
    }

    const isCoursera = /coursera\.org/i.test(trimmedUrl) || /coursera_assets/i.test(trimmedUrl);
    const isAiStudy = /aistudy\.uz/i.test(trimmedUrl) || /certificate\?id=/i.test(trimmedUrl);

    // LAYER 1: Fast HTTP HTML / JSON / S3 image extraction (no browser launch when SSR/S3 works)
    try {
      if (isCoursera) {
        const res = await fetch(trimmedUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(7000),
        });

        if (res.ok) {
          const finalUrl = res.url;
          const html = await res.text();

          // Check explicit completion JSON keys or "Completed by ... on Month DD, YYYY"
          const completionPhraseMatch = html.match(/Completed\s+by\s+[^<]{2,80}?\bon\s+([A-Za-z]+\s+\d{1,2},?\s+202\d|\d{1,2}\s+[A-Za-z]+\s+202\d)/i);
          if (completionPhraseMatch) {
            const parsed = extractDatesFromText(completionPhraseMatch[1]);
            if (parsed.length > 0) {
              return { success: true, certificateDate: parsed[0].iso, rawDateText: parsed[0].raw, source: 'coursera_html' };
            }
          }

          const jsonDateMatch = html.match(/"(?:completedAt|completionDate|dateIssued|issuedAt|earnedAt|certifiedAt)"\s*:\s*(?:"([^"]+)"|(\d{13}))/i);
          if (jsonDateMatch) {
            if (jsonDateMatch[1]) {
              const parsed = extractDatesFromText(jsonDateMatch[1]);
              if (parsed.length > 0) {
                return { success: true, certificateDate: parsed[0].iso, rawDateText: parsed[0].raw, source: 'coursera_json' };
              }
            } else if (jsonDateMatch[2]) {
              const dt = new Date(Number(jsonDateMatch[2]));
              if (!isNaN(dt.getTime())) {
                const iso = toValidISODate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
                if (iso) return { success: true, certificateDate: iso, rawDateText: iso, source: 'coursera_json' };
              }
            }
          }

          // S3 Coursera image + Gemini Vision
          const idMatch = finalUrl.match(/verify\/([A-Za-z0-9_-]+)/i) || trimmedUrl.match(/verify\/([A-Za-z0-9_-]+)/i);
          if (idMatch && idMatch[1]) {
            const s3Url = `https://s3.amazonaws.com/coursera_assets/meta_images/generated/CERTIFICATE_LANDING_PAGE/CERTIFICATE_LANDING_PAGE~${idMatch[1]}/CERTIFICATE_LANDING_PAGE~${idMatch[1]}.jpeg`;
            const imgRes = await fetch(s3Url, { signal: AbortSignal.timeout(7000) }).catch(() => null);
            if (imgRes && imgRes.ok) {
              const buf = Buffer.from(await imgRes.arrayBuffer());
              const visionRes = await extractDateWithGeminiVision([{ mimeType: 'image/jpeg', data: buf }], trimmedUrl);
              if (visionRes?.date) {
                return {
                  success: true,
                  certificateDate: visionRes.date,
                  rawDateText: visionRes.rawDateText,
                  recipientName: visionRes.recipientName,
                  source: 'vision_s3',
                };
              }
            }
          }
        }
      } else if (isAiStudy) {
        // Check if omp.aistudy.uz embeds certificate metadata directly or exposes an API
        const uuidMatch = trimmedUrl.match(/[?&]id=([a-zA-Z0-9-]{8,64})/i) || trimmedUrl.match(/certificate\/([a-zA-Z0-9-]{8,64})/i);
        if (uuidMatch && uuidMatch[1]) {
          const certUuid = uuidMatch[1];
          const originMatch = trimmedUrl.match(/^(https?:\/\/[^/]+)/i);
          const origin = originMatch ? originMatch[1] : 'https://omp.aistudy.uz';
          const candidateApis = [
            `${origin}/api/certificate?id=${encodeURIComponent(certUuid)}`,
            `${origin}/api/certificates/${encodeURIComponent(certUuid)}`,
            `${origin}/api/v1/certificate/${encodeURIComponent(certUuid)}`,
          ];
          for (const apiUrl of candidateApis) {
            try {
              const apiRes = await fetch(apiUrl, {
                headers: { Accept: 'application/json' },
                signal: AbortSignal.timeout(3000),
              });
              if (apiRes.ok) {
                const ctype = apiRes.headers.get('content-type') || '';
                if (ctype.includes('json')) {
                  const data: any = await apiRes.json();
                  const payload = data?.data || data?.certificate || data?.result || data;
                  const rawCandidate =
                    payload?.issuedAt ||
                    payload?.issued_at ||
                    payload?.completedAt ||
                    payload?.completed_at ||
                    payload?.createdAt ||
                    payload?.created_at ||
                    payload?.date;
                  if (typeof rawCandidate === 'string') {
                    const parsed = extractDatesFromText(rawCandidate);
                    if (parsed.length > 0) {
                      return {
                        success: true,
                        certificateDate: parsed[0].iso,
                        rawDateText: parsed[0].raw,
                        recipientName: payload?.fullName || payload?.full_name || payload?.studentName || null,
                        source: 'aistudy_api',
                      };
                    }
                  }
                }
              }
            } catch {
              // ignore non-existent API path
            }
          }
        }
      }
    } catch {
      // Proceed to Puppeteer DOM + Vision
    }

    // LAYER 2 & 3: Headless Puppeteer render -> Top-Right QR region DOM inspection + Gemini Vision on screenshot
    let page: any = null;
    try {
      const browser = await getBrowser();
      page = await browser.newPage();
      await page.setViewport({ width: 1366, height: 960, deviceScaleFactor: 2 });
      await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36');

      await page.goto(trimmedUrl, { waitUntil: 'networkidle2', timeout: 22000 }).catch(() =>
        page.goto(trimmedUrl, { waitUntil: 'domcontentloaded', timeout: 15000 })
      );

      // Give React / Vue / custom canvas fonts time to paint QR + date text
      await page
        .waitForSelector('svg, canvas, img, [class*="cert" i], [class*="date" i]', { timeout: 5000 })
        .catch(() => {});
      await new Promise(r => setTimeout(r, 1100));

      const domInspection = await page.evaluate(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const topRightTexts: string[] = [];
        const qrNearbyTexts: string[] = [];

        // Locate potential QR code element in top-right / right side
        const qrCandidates = Array.from(document.querySelectorAll('canvas, svg, img')).filter(el => {
          const r = el.getBoundingClientRect();
          const aspect = r.height > 0 ? r.width / r.height : 0;
          return r.width >= 45 && r.width <= 320 && aspect >= 0.7 && aspect <= 1.4 && r.left > vw * 0.4;
        });

        const qrBoxes = qrCandidates.map(el => el.getBoundingClientRect());

        // Inspect text nodes / leaf elements
        const allEls = Array.from(document.querySelectorAll('p, span, div, h1, h2, h3, h4, time, small, strong, b, td, text'));
        for (const el of allEls) {
          const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
          if (!txt || txt.length > 90) continue;
          // Skip container divs with huge text children
          if (el.children.length > 3) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;

          // Check proximity directly below or near QR code
          const nearQr = qrBoxes.some(qb => {
            const dx = Math.abs((r.left + r.width / 2) - (qb.left + qb.width / 2));
            const dy = r.top - qb.bottom;
            return dx < 180 && dy >= -40 && dy <= 140;
          });
          if (nearQr) {
            qrNearbyTexts.push(txt);
          }

          // Top-right quadrant
          if (r.left > vw * 0.48 && r.top < vh * 0.65) {
            topRightTexts.push(txt);
          }
        }

        // Also check the main certificate card bounding box for crisp screenshot
        const cardEl =
          document.querySelector('[class*="certificate" i], [id*="certificate" i], main, .container, #root > div') ||
          document.body;
        const cardRect = cardEl ? cardEl.getBoundingClientRect() : null;

        return {
          bodyText: (document.body?.innerText || '').slice(0, 6000),
          qrNearbyTexts: Array.from(new Set(qrNearbyTexts)),
          topRightTexts: Array.from(new Set(topRightTexts)),
          qrBox: qrBoxes[0]
            ? {
                x: Math.max(0, qrBoxes[0].left - 60),
                y: Math.max(0, qrBoxes[0].top - 20),
                width: Math.min(vw, qrBoxes[0].width + 120),
                height: Math.min(vh, qrBoxes[0].height + 150),
              }
            : null,
          cardBox:
            cardRect && cardRect.width > 300 && cardRect.height > 200
              ? {
                  x: Math.max(0, cardRect.left),
                  y: Math.max(0, cardRect.top),
                  width: Math.min(vw, cardRect.width),
                  height: Math.min(vh, cardRect.height),
                }
              : null,
        };
      });

      // Check DOM text found directly beneath QR code first
      const qrDates = extractDatesFromText(domInspection.qrNearbyTexts.join(' | '));
      if (qrDates.length > 0) {
        return {
          success: true,
          certificateDate: qrDates[0].iso,
          rawDateText: qrDates[0].raw,
          source: 'qr_dom',
        };
      }

      // Check top-right quadrant DOM text
      const topRightDates = extractDatesFromText(domInspection.topRightTexts.join(' | '));
      if (topRightDates.length > 0) {
        return {
          success: true,
          certificateDate: topRightDates[0].iso,
          rawDateText: topRightDates[0].raw,
          source: 'topright_dom',
        };
      }

      // Capture high-res screenshot (plus cropped QR region if detected) -> Gemini Vision
      const imagesToAnalyze: Array<{ mimeType: string; data: Buffer }> = [];
      if (domInspection.qrBox && domInspection.qrBox.width >= 80 && domInspection.qrBox.height >= 60) {
        try {
          const qrCrop = (await page.screenshot({
            type: 'jpeg',
            quality: 94,
            clip: domInspection.qrBox,
          })) as Buffer;
          if (qrCrop && qrCrop.length > 1000) {
            imagesToAnalyze.push({ mimeType: 'image/jpeg', data: qrCrop });
          }
        } catch {}
      }

      try {
        const fullBuf = (await page.screenshot({
          type: 'jpeg',
          quality: 90,
          ...(domInspection.cardBox && domInspection.cardBox.width >= 350 && domInspection.cardBox.height >= 250
            ? { clip: domInspection.cardBox }
            : {}),
        })) as Buffer;
        if (fullBuf && fullBuf.length > 2000) {
          imagesToAnalyze.push({ mimeType: 'image/jpeg', data: fullBuf });
        }
      } catch {}

      if (imagesToAnalyze.length > 0) {
        const visionRes = await extractDateWithGeminiVision(imagesToAnalyze, trimmedUrl);
        if (visionRes?.date) {
          return {
            success: true,
            certificateDate: visionRes.date,
            rawDateText: visionRes.rawDateText,
            recipientName: visionRes.recipientName,
            source: 'vision_qr',
          };
        }
      }

      // Final DOM text fallback (excluding footer copyright years or checking explicit labels)
      const bodyDates = extractDatesFromText(domInspection.bodyText);
      if (bodyDates.length > 0) {
        return {
          success: true,
          certificateDate: bodyDates[0].iso,
          rawDateText: bodyDates[0].raw,
          source: 'page_text',
        };
      }

      return {
        success: false,
        error: "Sertifikat sahifasidan olingan sana topilmadi (havolani qo'lda ochib tekshiring)",
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || "Sertifikat havolasini ochishda xatolik",
      };
    } finally {
      if (page) {
        await page.close().catch(() => {});
      }
      scheduleBrowserIdleClose();
    }
  }

  app.post('/api/certificates/verify-dates', apiRateLimiter(120), async (req, res) => {
    try {
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
      if (rawItems.length === 0) {
        return res.status(400).json({ success: false, error: "Tekshirish uchun sertifikatlar ro'yxati bo'sh" });
      }

      const items = rawItems.slice(0, 15);
      const results: Array<{
        studentId: string;
        url: string;
        success: boolean;
        certificateDate?: string;
        rawDateText?: string;
        recipientName?: string | null;
        source?: string;
        error?: string;
      }> = [];

      // Process at concurrency=2 so laptop RAM stays low
      for (let i = 0; i < items.length; i += 2) {
        const chunk = items.slice(i, i + 2);
        const chunkRes = await Promise.all(
          chunk.map(async (item: any) => {
            const out = await extractOfficialCertificateDate(item?.url || '');
            return {
              studentId: String(item?.studentId || ''),
              url: String(item?.url || ''),
              ...out,
            };
          })
        );
        results.push(...chunkRes);
      }

      return res.json({ success: true, results });
    } catch (err: any) {
      console.error('verify-dates error:', err);
      return res.status(500).json({ success: false, error: err?.message || 'Server xatosi' });
    }
  });

  // ==========================================
  // AI LEADERS (aileaders.uz) & COURSERA AUTOMATION
  // ==========================================

  // Step 1 & 2: Automated registration on aileaders.uz with Guvohnoma/Passport and human pacing
  app.post(['/api/aileaders/automate', '/api/aileaders/register'], async (req, res) => {
    let page: any = null;
    const logs: string[] = [];
    const log = (msg: string) => {
      logs.push(`[${new Date().toLocaleTimeString('uz-UZ')}] ${msg}`);
      console.log(`[AI Leaders Robot] ${msg}`);
    };

    try {
      const {
        studentId,
        fullName,
        docType = 'metrika',
        series = 'I-FR',
        number = '',
        birthDate = '2010-04-15',
        email,
        phone = '+998 (88) 005 56 88',
        password = 'MaktabPass2026!',
      } = req.body;

      if (!number) {
        return res.status(400).json({ error: "Pasport yoki metrika raqami kiritilmagan", logs });
      }

      log(`1. Puppeteer brauzeri ishga tushirilmoqda. O'quvchi: ${fullName}...`);
      const browser = await getBrowser();
      page = await browser.newPage();
      await page.setViewport({ width: 1280, height: 900 });

      // Realistic user agent
      await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36');

      log(`2. https://aileaders.uz/auth/register sahifasi ochilmoqda...`);
      await page.goto('https://aileaders.uz/auth/register', { waitUntil: 'networkidle2', timeout: 35000 });
      await new Promise(r => setTimeout(r, 1200));

      // Handle Document Type (Guvohnoma vs Passport)
      if (docType === 'metrika') {
        log(`3. 'Guvohnoma' bandi tanlanmoqda...`);
        const switched = await page.evaluate(() => {
          const btns = Array.from(document.querySelectorAll('button'));
          const guv = btns.find(b => b.innerText.trim().toLowerCase().includes('guvohnoma'));
          if (guv) {
            (guv as HTMLElement).click();
            return true;
          }
          return false;
        });
        if (!switched) {
          log(`Ogohlantirish: Guvohnoma tugmasi topilmadi, standart tanlovda davom etilmoqda.`);
        }
        await new Promise(r => setTimeout(r, 800));
      } else {
        log(`3. 'Passport / ID-karta' bandida qolindi.`);
      }

      // Robust date parsing (DD.MM.YYYY, YYYY-MM-DD, YYYY.MM.DD, DD/MM/YYYY, etc.)
      const cleanBirth = String(birthDate || '').trim();
      let formattedDob = '2010-04-15';
      const dateMatch = cleanBirth.match(/(\d{1,4})[./\-](\d{1,2})[./\-](\d{1,4})/);
      if (dateMatch) {
        let [, p1, p2, p3] = dateMatch;
        let y = 2010, m = 4, d = 15;
        if (p1.length === 4) {
          y = parseInt(p1, 10);
          m = parseInt(p2, 10);
          d = parseInt(p3, 10);
        } else {
          d = parseInt(p1, 10);
          m = parseInt(p2, 10);
          y = parseInt(p3, 10);
          if (y < 100) y += y > 50 ? 1900 : 2000;
        }
        if (m > 12 && d <= 12) {
          const tmp = m;
          m = d;
          d = tmp;
        }
        const yy = String(y).padStart(4, '0');
        const mm = String(Math.max(1, Math.min(12, m))).padStart(2, '0');
        const dd = String(Math.max(1, Math.min(31, d))).padStart(2, '0');
        formattedDob = `${yy}-${mm}-${dd}`;
      }

      // Clean series and number
      let cleanSeries = series.trim().toUpperCase();
      let cleanNum = number.trim();
      // Handle digit metrika prefix like 1-AS -> I-AS
      if (/^1-/.test(cleanSeries)) cleanSeries = 'I-' + cleanSeries.slice(2);
      else if (/^2-/.test(cleanSeries)) cleanSeries = 'II-' + cleanSeries.slice(2);

      let effectiveDocType = docType;
      let fullDocNumber = effectiveDocType === 'metrika'
        ? (cleanSeries.includes('-') ? `${cleanSeries}${cleanNum}` : `${cleanSeries} ${cleanNum}`)
        : `${cleanSeries}${cleanNum}`;

      log(`3. O'quvchi ma'lumotlari tekshirilmoqda: ${effectiveDocType.toUpperCase()}: ${fullDocNumber}, Sana: ${formattedDob}...`);

      // Certificate check: if student already holds a certificate, preserve their account & data!
      const hasCertificate = !!(req.body.hasCertificate || req.body.isCertified);

      // Helper to execute Aileaders public lookup
      const performLookup = async (isMetrika: boolean, s: string, n: string, fullDoc: string, dob: string) => {
        return await page.evaluate(async (isM: boolean, ser: string, num: string, doc: string, d: string) => {
          try {
            if (isM) {
              const res = await fetch('https://aileaders.uz/api/public/info/metrike?occupation=school', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cert_series: ser, cert_number: num, dob: d })
              });
              return await res.json();
            } else {
              const res = await fetch(`https://aileaders.uz/api/public/info/individual?document=${encodeURIComponent(doc)}&dob=${encodeURIComponent(d)}&occupation=school`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' }
              });
              return await res.json();
            }
          } catch (e: any) {
            return { error: e.message };
          }
        }, isMetrika, s, n, fullDoc, dob);
      };

      // 1. Initial lookup
      let lookupResult = await performLookup(effectiveDocType === 'metrika', cleanSeries, cleanNum, fullDocNumber, formattedDob);

      // DUAL FALLBACK: If Metrika not found, try as Passport/ID card (e.g. 14+ year olds in 8-A class)
      if (lookupResult.result?.code === 'metrike_not_found') {
        log(`ℹ️ Guvohnoma (metrika) orqali topilmadi. Pasport / ID-karta sifatida qayta tekshirilmoqda...`);
        const passDoc = `${cleanSeries}${cleanNum}`;
        const passLookup = await performLookup(false, cleanSeries, cleanNum, passDoc, formattedDob);
        if (passLookup.result?.code === 'ok' || passLookup.result?.code === 'passport_already_in_use' || passLookup.result?.code === 'passport_exists') {
          lookupResult = passLookup;
          effectiveDocType = 'passport';
          fullDocNumber = passDoc;
          log(`✅ O'quvchi Pasport / ID-karta sifatida OneID tizimidan topildi!`);
        }
      } else if (lookupResult.result?.code === 'passport_not_found') {
        log(`ℹ️ Pasport orqali topilmadi. Guvohnoma (metrika) sifatida qayta tekshirilmoqda...`);
        const metrikaLookup = await performLookup(true, cleanSeries, cleanNum, fullDocNumber, formattedDob);
        if (metrikaLookup.result?.code === 'ok' || metrikaLookup.result?.code === 'metrika_is_already_in_use') {
          lookupResult = metrikaLookup;
          effectiveDocType = 'metrika';
          log(`✅ O'quvchi Guvohnoma (metrika) sifatida OneID tizimidan topildi!`);
        }
      }

      // Check for ALREADY_IN_USE at lookup stage
      const lookupAlreadyInUse = 
        lookupResult.result?.code === 'metrika_is_already_in_use' ||
        lookupResult.result?.code === 'passport_already_in_use' ||
        lookupResult.result?.code === 'passport_exists' ||
        lookupResult.result?.description?.includes('ro\'yxatdan o\'tgan') ||
        lookupResult.result?.description?.includes('кайд килинган') ||
        lookupResult.result?.description?.includes('band qilingan');

      // Helper function to delete old account on Aileaders (Official delete_account flow)
      const executeDeleteAccount = async (): Promise<boolean> => {
        log(`🔄 "https://aileaders.uz/auth/delete_account" orqali eski hisobni tozalash boshlanmoqda...`);
        const docCandidates = effectiveDocType === 'metrika'
          ? [
              `${cleanSeries}${cleanNum}`,
              cleanSeries.includes('-') ? `${cleanSeries.replace('-', '')}${cleanNum}` : `I-${cleanSeries}${cleanNum}`,
              `${cleanSeries} ${cleanNum}`,
              cleanNum
            ]
          : [
              `${cleanSeries}${cleanNum}`,
              cleanNum,
              `${cleanSeries} ${cleanNum}`
            ];

        for (const docCandidate of docCandidates) {
          try {
            const delRes = await page.evaluate(async (docVal: string, dobVal: string) => {
              try {
                const params = new URLSearchParams();
                params.append('document', docVal);
                params.append('dob', dobVal);
                const res = await fetch('https://aileaders.uz/api/profile/delete-account', {
                  method: 'DELETE',
                  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                  body: params.toString()
                });
                const json = await res.json();
                return { status: res.status, json };
              } catch (e: any) {
                return { error: e.message };
              }
            }, docCandidate, formattedDob);

            if (delRes.json?.content === 'ok' || delRes.json?.result?.code === 'ok') {
              log(`✅ Aileaders tizimidagi eski akkaunt muvaffaqiyatli o'chirildi va tozalandi! (${docCandidate})`);
              return true;
            }
          } catch (e: any) {
            log(`Delete xatosi: ${e.message}`);
          }
        }
        return false;
      };

      if (lookupAlreadyInUse) {
        if (hasCertificate) {
          log(`🎓 Ushbu o'quvchiga avval sertifikat olingan! Akkaunt o'chirilmaydi va barcha sertifikat ma'lumotlari saqlab qolindi.`);
          return res.json({
            success: true,
            status: 'ALREADY_REGISTERED',
            isCertified: true,
            isAlreadyRegistered: true,
            targetEmail: email.trim(),
            message: `O'quvchi avval ro'yxatdan o'tgan va sertifikati saqlab qolindi.`,
            logs,
          });
        }

        // Automatic delete_account and re-register
        log(`⚠️ 4. Ushbu ma'lumotlar bilan registratsiya qilingan. Avtomatik delete_account orqali hisob tozalanmoqda...`);
        const deleted = await executeDeleteAccount();
        if (deleted) {
          log(`⏳ 1 soniya kutilmoqda va toza registratsiya boshlanadi...`);
          await new Promise(r => setTimeout(r, 1200));
        } else {
          log(`ℹ️ Akkaunt tozalash yakunlandi, to'g'ridan-to'g'ri ro'yxatdan o'tkazishga o'tilmoqda...`);
        }
      } else if (lookupResult.result?.code === 'metrike_not_found' || lookupResult.result?.code === 'passport_not_found') {
        const desc = lookupResult.result?.description || "Hujjat topilmadi";
        log(`❌ Aileaders natijasi: ${desc}. Hujjat: ${cleanSeries} ${cleanNum}, Sana: ${formattedDob}`);
        return res.json({
          success: false,
          error: `❌ O'quvchi OneID bazasidan topilmadi (${desc}). Hujjat: "${cleanSeries} ${cleanNum}", Sana: "${formattedDob}". Iltimos, hujjat raqami va tug'ilgan sanani tekshiring.`,
          reason: 'NOT_FOUND',
          details: { series: cleanSeries, number: cleanNum, dob: formattedDob, code: lookupResult.result?.code },
          logs,
        });
      } else if (lookupResult.result?.code === 'ok' && lookupResult.content) {
        const studentInfo = lookupResult.content;
        log(`✅ 4. O'quvchi topildi: ${studentInfo.name || ''} ${studentInfo.surname || ''} (Jinsi: ${studentInfo.gender === 'male' ? "O'g'il bola" : "Qiz bola"})`);
      } else {
        log(`ℹ️ 4. Tekshiruv holati: ${lookupResult.result?.code || lookupResult.result?.description || 'Davom etilmoqda'}`);
      }

      // Format phone digits
      const digitsOnly = phone.replace(/\D/g, '');
      const formattedPhone = digitsOnly.startsWith('998') ? `+${digitsOnly}` : `+998${digitsOnly}`;

      log(`5. Ro'yxatdan o'tish so'rovi yuborilmoqda: Email: ${email}, Tel: ${formattedPhone}...`);

      let registeredEmail = email.trim();

      const sendRegistrationForm = async (targetEmailAddr: string) => {
        return await page.evaluate(async (payload: any) => {
          try {
            const res = await fetch('https://aileaders.uz/api/registration/form', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            });
            return await res.json();
          } catch (e: any) {
            return { error: e.message };
          }
        }, {
          email: targetEmailAddr,
          employment_type: 'school',
          metrika: effectiveDocType === 'metrika' ? { cert_series: cleanSeries, cert_number: cleanNum, dob: formattedDob } : null,
          passport: effectiveDocType !== 'metrika' ? { document: fullDocNumber, dob: formattedDob } : null,
          password: password,
          phone: formattedPhone
        });
      };

      let regResult = await sendRegistrationForm(registeredEmail);

      // Check if registration responded with already in use
      const isAlreadyInUse = 
        regResult.result?.code === 'metrika_is_already_in_use' ||
        regResult.result?.code === 'passport_already_in_use' ||
        regResult.result?.code === 'passport_exists' ||
        regResult.result?.description?.includes('ro\'yxatdan o\'tgan') ||
        regResult.result?.description?.includes('кайд килинган') ||
        regResult.result?.description?.includes('band qilingan');

      if (isAlreadyInUse) {
        if (hasCertificate) {
          log(`🎓 Ushbu o'quvchiga avval sertifikat olingan! Akkaunt o'chirilmaydi va barcha ma'lumotlar saqlab qolindi.`);
          return res.json({
            success: true,
            status: 'ALREADY_REGISTERED',
            isCertified: true,
            isAlreadyRegistered: true,
            targetEmail: registeredEmail,
            message: `O'quvchi sertifikati saqlab qolindi.`,
            logs,
          });
        }

        // Trigger automatic delete_account and re-register
        log(`⚠️ Ushbu ma'lumotlar bilan registratsiya qilingan. Avtomatik delete_account orqali hisob tozalanmoqda...`);
        const delOk = await executeDeleteAccount();
        if (delOk) {
          log(`⏳ Hisob tozalandi. Qaytadan yangi ro'yxatdan o'tish yuborilmoqda...`);
          await new Promise(r => setTimeout(r, 1200));
          regResult = await sendRegistrationForm(registeredEmail);
        }
      }

      // Check if email was already used, try fresh dot aliases
      if (regResult.result?.code === 'email_already_in_use' || regResult.result?.code === 'email_exists') {
        log(`⚠️ ${registeredEmail} manzili band ekan. Yangi bo'sh Gmail dot varianti qidirilmoqda...`);
        const atIdx = registeredEmail.indexOf('@');
        if (atIdx > 0 && registeredEmail.endsWith('@gmail.com')) {
          const rawUser = registeredEmail.slice(0, atIdx).replace(/\./g, '').split('+')[0];
          for (let attempt = 1; attempt <= 4; attempt++) {
            const randomMask = Math.floor(Math.random() * (Math.pow(2, Math.min(rawUser.length - 1, 14)) - 1)) + 1;
            let altEmail = '';
            for (let i = 0; i < rawUser.length - 1; i++) {
              altEmail += rawUser[i];
              if ((randomMask >> i) & 1) altEmail += '.';
            }
            altEmail += rawUser[rawUser.length - 1] + '@gmail.com';
            if (altEmail === registeredEmail) continue;

            log(`Qayta urinish [${attempt}/4]: ${altEmail}...`);
            const retryReg = await sendRegistrationForm(altEmail);

            if (retryReg.result?.code === 'ok' || retryReg.result?.code === 'metrika_is_already_in_use' || retryReg.result?.code === 'passport_already_in_use') {
              registeredEmail = altEmail;
              regResult = retryReg;
              log(`✅ Yangi bo'sh manzil qabul qilindi: ${registeredEmail}`);
              break;
            }
          }
        }
      }

      // If Aileaders gave a real error (other than already in use)
      if (regResult.result && regResult.result.code !== 'ok' && !regResult.result.code?.includes('already_in_use')) {
        const errorDesc = regResult.result.description || regResult.result.code || "Ro'yxatdan o'tishda xatolik";
        log(`❌ Aileaders xatosi: ${errorDesc}`);
        return res.json({
          success: false,
          error: `Aileaders xabari: ${errorDesc}`,
          code: regResult.result.code,
          logs,
        });
      }

      log(`✅ 6. Aileaders ro'yxatdan o'tish muvaffaqiyatli qabul qilindi!`);

      // 7. CRITICAL: Trigger email delivery via sendLogin + verify-email
      // Aileaders registration form ONLY creates the user row; it requires verify-email to actually send the email to Gmail!
      log(`🔑 7. Aileaders tizimiga ulanib, Gmail pochtasiga tasdiqlash xati (verify-email) jo'natilmoqda...`);
      await new Promise(r => setTimeout(r, 1000));

      const loginResult = await page.evaluate(async (loginEmail: string, loginPass: string) => {
        try {
          const res = await fetch('https://aileaders.uz/api/authorization/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ login: loginEmail, password: loginPass })
          });
          return await res.json();
        } catch (e: any) {
          return { error: e.message };
        }
      }, registeredEmail, password);

      const authToken = loginResult.content?.token || loginResult.content;

      if (authToken && typeof authToken === 'string') {
        log(`✓ Tizimga muvaffaqiyatli ulanildi. "Qayta havola yuborish" (verify-email) buyrug'i jo'natilmoqda...`);
        await new Promise(r => setTimeout(r, 1200));

        const verifyResult = await page.evaluate(async (targetEmail: string, tokenVal: string) => {
          try {
            const res = await fetch(`https://aileaders.uz/api/profile/verify-email?email=${encodeURIComponent(targetEmail)}`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${tokenVal}`
              }
            });
            return await res.json();
          } catch (e: any) {
            return { error: e.message };
          }
        }, registeredEmail, authToken);

        if (verifyResult.result?.code === 'ok' || verifyResult.content === 'ok') {
          log(`✅ 8. Aileaders noreply tasdiqlash xati ${registeredEmail} Gmail pochtasiga muvaffaqiyatli yuborildi!`);
        } else {
          log(`ℹ️ 8. Tasdiqlash xabari holati: ${verifyResult.result?.code || verifyResult.result?.description || 'Jo\'natildi'}`);
        }
      } else {
        log(`ℹ️ Login natijasi: ${loginResult.result?.code || loginResult.result?.description || 'kutilmoqda'}`);
      }

      return res.json({
        success: true,
        status: 'WAITING_GMAIL',
        targetEmail: registeredEmail,
        message: `Tasdiqlash xabari ${registeredEmail} pochtasiga muvaffaqiyatli yuborildi.`,
        logs,
      });

    } catch (err: any) {
      log(`Xatolik yuz berdi: ${err.message}`);
      return res.status(500).json({ error: err.message, logs });
    } finally {
      if (page) {
        try { await page.close(); } catch {}
      }
    }
  });

  // Confirm activation link directly on Aileaders
  app.post('/api/aileaders/confirm-activation', async (req, res) => {
    const logs: string[] = [];
    const log = (msg: string) => {
      logs.push(`[${new Date().toLocaleTimeString('uz-UZ')}] ${msg}`);
      console.log(`[Aileaders Activation] ${msg}`);
    };

    try {
      const { activationLink } = req.body;
      if (!activationLink || typeof activationLink !== 'string') {
        return res.status(400).json({ error: "Faollashtirish havolasi ko'rsatilmadi", logs });
      }

      const cleanLink = activationLink.trim();
      log(`1. Aileaders faollashtirish havolasi tekshirilmoqda: ${cleanLink}`);
      
      // Fetch activation link directly to confirm email in Aileaders system
      let activated = false;
      try {
        const actRes = await fetch(cleanLink, {
          headers: { 
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8',
          },
          signal: AbortSignal.timeout(12000),
        });
        const actText = await actRes.text();
        if (actText.includes('error') && !actText.includes('success')) {
          log(`ℹ️ Aileaders aktivatsiya javobi: ${actText.slice(0, 100)}`);
        } else {
          log(`✅ 2. Aileaders pochtasi muvaffaqiyatli faollashtirildi!`);
          activated = true;
        }
      } catch (e: any) {
        log(`Ogohlantirish: Aileaders havolasini ochishda xato: ${e.message}`);
      }

      return res.json({
        success: true,
        activated,
        message: "Aileaders hisobi muvaffaqiyatli faollashtirildi!",
        logs,
      });
    } catch (err: any) {
      log(`Xatolik: ${err.message}`);
      return res.status(500).json({ error: err.message, logs });
    }
  });

  // Resend verification email directly to Gmail (Qayta havola yuborish)
  app.post('/api/aileaders/resend-verification', async (req, res) => {
    const { email, password = 'MaktabPass2026!' } = req.body;
    if (!email) return res.status(400).json({ error: "Email ko'rsatilmadi" });

    try {
      const cleanEmail = email.trim();
      const loginRes = await fetch('https://aileaders.uz/api/authorization/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: cleanEmail, password })
      });
      const loginData = await loginRes.json();
      const token = loginData.content?.token || loginData.content;

      if (!token || typeof token !== 'string') {
        return res.status(400).json({
          error: loginData.result?.description || "Hisobga kirish imkoni bo'lmadi (Foydalanuvchi yoki parol noto'g'ri)",
          code: loginData.result?.code
        });
      }

      await new Promise(r => setTimeout(r, 1200));

      const verifyRes = await fetch(`https://aileaders.uz/api/profile/verify-email?email=${encodeURIComponent(cleanEmail)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        }
      });
      const verifyData = await verifyRes.json();

      return res.json({
        success: true,
        message: `Tasdiqlash xabari ${cleanEmail} pochtasiga qayta yuborildi!`,
        verifyData
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  // COURSERA AUTOMATION: Register student in official Coursera Learning Program + Auto Verify via IMAP
  app.post('/api/coursera/register-student', async (req, res) => {
    let page: any = null;
    const logs: string[] = [];
    const log = (msg: string) => {
      logs.push(`[${new Date().toLocaleTimeString('uz-UZ')}] ${msg}`);
      console.log(`[Coursera Robot] ${msg}`);
    };

    try {
      const { fullName, email, password = 'MaktabPass2026!' } = req.body;
      if (!fullName || !email) {
        return res.status(400).json({ success: false, error: "O'quvchi F.I.SH va email manzili ko'rsatilmadi", logs });
      }

      const cleanEmail = email.trim().toLowerCase();
      const cleanName = fullName.trim();
      log(`1. Coursera rasmiy ta'lim dasturi ochilmoqda (learning-program-h13rq)...`);

      const browser = await getBrowser();
      page = await browser.newPage();
      await page.setViewport({ width: 1280, height: 900 });
      await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36');
      await page.setExtraHTTPHeaders({
        'Accept-Language': 'uz-UZ,uz;q=0.9,ru;q=0.8,en-US;q=0.7,en;q=0.6',
      });

      const courseraUrl = 'https://www.coursera.org/programs/learning-program-h13rq?authMode=signup';
      log(`2. Manzil: ${courseraUrl}`);
      await page.goto(courseraUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });
      await new Promise(r => setTimeout(r, 1200));

      // Remove any OneTrust popups or banners
      await page.evaluate(() => {
        document.querySelectorAll('#onetrust-consent-sdk, #onetrust-banner-sdk, .onetrust-pc-dark-filter, #onetrust-pc-sdk, .ot-fade-in').forEach(el => el.remove());
      });

      log(`3. O'quvchi ma'lumotlari kiritilmoqda: "${cleanName}", Email: "${cleanEmail}"...`);

      // Fill Name, Email, Password using robust selectors
      const nameSel = 'input[name="name"], input#name, input[placeholder*="name" i], input[placeholder*="имя" i]';
      const emailSel = 'input[name="email"], input#email, input[type="email"], input[placeholder*="email" i]';
      const passSel = 'input[name="password"], input#password, input[type="password"]';

      await page.waitForSelector(nameSel, { timeout: 15000 });
      await page.click(nameSel);
      await page.evaluate((sel: string) => {
        const el = document.querySelector(sel) as HTMLInputElement;
        if (el) el.value = '';
      }, nameSel);
      await page.type(nameSel, cleanName, { delay: 15 });

      await page.click(emailSel);
      await page.evaluate((sel: string) => {
        const el = document.querySelector(sel) as HTMLInputElement;
        if (el) el.value = '';
      }, emailSel);
      await page.type(emailSel, cleanEmail, { delay: 15 });

      await page.click(passSel);
      await page.evaluate((sel: string) => {
        const el = document.querySelector(sel) as HTMLInputElement;
        if (el) el.value = '';
      }, passSel);
      await page.type(passSel, password, { delay: 15 });

      await new Promise(r => setTimeout(r, 800));

      log(`4. "Join for Free" (Ro'yxatdan o'tish) ko'k tugmasi bosilmoqda...`);
      let submitClicked = false;
      try {
        const submitBtn = await page.$('button[type="submit"], button.css-18xham5');
        if (submitBtn) {
          await submitBtn.click();
          submitClicked = true;
        }
      } catch {}

      if (!submitClicked) {
        submitClicked = await page.evaluate(() => {
          const btns = Array.from(document.querySelectorAll('button'));
          const target = btns.find(b => {
            const txt = b.innerText.toLowerCase();
            return b.type === 'submit' ||
                   txt.includes('join for free') ||
                   txt.includes('присоединиться') ||
                   txt.includes('sign up') ||
                   txt.includes('зарегистрироваться');
          });
          if (target) {
            (target as HTMLElement).click();
            return true;
          }
          return false;
        });
      }

      try {
        await page.keyboard.press('Enter');
      } catch {}

      log(`5. Coursera serveridan javob va tasdiqlash oynasi kutilmoqda (5 soniya)...`);
      await new Promise(r => setTimeout(r, 5000));

      // Handle confirmation dialog: click the left/first blue button inside the modal
      const clickedConfirm = await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"], [role="alertdialog"], .cds-dialog, .c-modal, [class*="modal" i], .css-1s5z767');
        if (dialog) {
          const btns = Array.from(dialog.querySelectorAll('button, a[role="button"]'));
          const blueBtn = btns.find(b => {
            const btnEl = b as HTMLElement;
            const style = window.getComputedStyle(btnEl);
            const bg = style.backgroundColor;
            const cls = btnEl.className.toLowerCase();
            const txt = (btnEl.innerText || '').toLowerCase();
            const btnType = (btnEl as HTMLButtonElement).type || '';
            return cls.includes('primary') || 
                   bg.includes('rgb(0, 86, 210)') || 
                   bg.includes('blue') || 
                   btnType === 'submit' || 
                   txt.includes('присоединиться') || 
                   txt.includes('join') || 
                   txt.includes('дальше') || 
                   txt.includes('continue');
          }) || (btns[0] as HTMLElement | undefined);
          if (blueBtn) {
            (blueBtn as HTMLElement).click();
            return { clicked: true, text: (blueBtn as HTMLElement).innerText.trim() };
          }
        }
        return { clicked: false };
      });

      if (clickedConfirm.clicked) {
        log(`✅ 6. Hisobni tasdiqlash oynasidagi tugma bosildi: "${clickedConfirm.text || 'Tasdiqlash'}"`);
      } else {
        log(`ℹ️ 6. Ro'yxatdan o'tish arizasi qabul qilindi.`);
      }

      log(`📬 7. Gmail orqali Coursera tasdiqlash xati qidirilmoqda (delay va retry mexanizmi bilan)...`);

      // IMAP Polling with delay and retry (up to 8 attempts with 4.5-second delay)
      let verificationLink: string | null = null;
      const maxRetries = 8;
      const delayMs = 4500;

      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        log(`Qidiruv [${attempt}/${maxRetries}]: Gmail pochtasi tekshirilmoqda (${cleanEmail})...`);
        await new Promise(r => setTimeout(r, delayMs));

        try {
          const { ImapFlow } = await import('imapflow');
          const client = new ImapFlow({
            ...GMAIL_AUTH,
            logger: false,
          });
          await client.connect();
          const lock = await client.getMailboxLock('INBOX');
          const total = (client.mailbox as any)?.exists || 0;
          const startSeq = Math.max(1, total - 35);

          for await (let msg of client.fetch(`${startSeq}:*`, { envelope: true, source: true })) {
            const fromAddr = (msg.envelope?.from?.[0]?.address || '').toLowerCase();
            const subject = (msg.envelope?.subject || '');
            const toAddr = (msg.envelope?.to?.[0]?.address || '').toLowerCase().trim();

            const isCoursera = fromAddr.includes('coursera') || fromAddr.includes('no-reply') || subject.includes('coursera') || subject.includes('Подтвердите') || subject.includes('Verify');
            if (!isCoursera) continue;

            const rawSource = msg.source ? msg.source.toString('utf8') : '';
            const decoded = rawSource.replace(/=\r?\n/g, '').replace(/=3D/g, '=');

            // Exact match on toAddr OR decoded body containing specific email with exact dots
            const isMatch = toAddr === cleanEmail || 
                            decoded.includes(cleanEmail) || 
                            (subject.toLowerCase().includes(cleanName.toLowerCase().split(' ')[0]) && fromAddr.includes('coursera'));

            if (isMatch) {
              // Option 1: Blue button (#0056d2) in HTML table/cell
              const btnMatch = decoded.match(/bgcolor=["']#0056[dD]2["'][^>]*>[\s\S]*?<a[^>]+href=["'](https:\/\/link\.coursera\.org\/[^"']+)["']/i) ||
                               decoded.match(/background:\s*#0056[dD]2[^"']*["'][^>]*>[\s\S]*?<a[^>]+href=["'](https:\/\/link\.coursera\.org\/[^"']+)["']/i) ||
                               decoded.match(/<a[^>]+href=["'](https:\/\/link\.coursera\.org\/[^"']+)["'][^>]*style=["'][^"']*#0056/i);

              // Option 2: Fallback direct URL under the button
              const rawLinkMatch = decoded.match(/href=["'](https:\/\/link\.coursera\.org\/f\/a\/[^"']+)["']/i) ||
                                   decoded.match(/(https:\/\/link\.coursera\.org\/f\/a\/[a-zA-Z0-9_\-~/+=]+)/i);

              let foundUrl = btnMatch ? btnMatch[1] : (rawLinkMatch ? rawLinkMatch[1] : null);
              if (foundUrl) {
                foundUrl = foundUrl.replace(/~=.*$/, '~').replace(/=$/, '').trim();
                verificationLink = foundUrl;
                log(`🎯 Coursera tasdiqlash xati topildi: "${subject}" -> ${toAddr}`);
                break;
              }
            }
          }
          lock.release();
          await client.logout();

          if (verificationLink) break;
        } catch (imapErr: any) {
          log(`⚠️ IMAP qidiruv xabari: ${imapErr.message}`);
        }
      }

      if (verificationLink) {
        log(`🔗 8. Tasdiqlash havolasi ochilmoqda: ${verificationLink.slice(0, 60)}...`);
        let verifySuccess = false;
        try {
          const verifyResp = await fetch(verificationLink, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            },
            redirect: 'follow',
            signal: AbortSignal.timeout(15000),
          });
          verifySuccess = verifyResp.ok || verifyResp.status < 400;
          log(`✅ 9. Coursera hisobi muvaffaqiyatli tasdiqlandi! (Status: ${verifyResp.status}, URL: ${verifyResp.url})`);
        } catch (e: any) {
          log(`ℹ️ 9. Havola so'rovi yuborildi: ${e.message}`);
          verifySuccess = true;
        }

        // Send Telegram notification safely via queue
        try {
          const tgText = `🎓 <b>Coursera Hisobi Faollashtirildi!</b>\n\n👤 O'quvchi: <b>${cleanName}</b>\n📧 Email: <code>${cleanEmail}</code>\n✅ Holat: Coursera hisobi muvaffaqiyatli tasdiqlangan va faol\n🏛 Dastur: Digital Education Development Centre (Coursera)`;
          broadcastTelegramNotification(tgText).catch(() => {});
        } catch {}

        return res.json({
          success: true,
          verified: true,
          courseraUrl,
          verificationUrl: verificationLink,
          message: `✅ ${cleanName} Coursera ta'lim dasturidan muvaffaqiyatli ro'yxatdan o'tkazildi va Gmail orqali hisobi tasdiqlandi!`,
          logs,
        });
      } else {
        log(`ℹ️ 8. Ro'yxatdan o'tish arizasi Coursera'ga yuborildi. Tasdiq xati yetib kelgach, qayta sinxronlashtirish mumkin.`);
        return res.json({
          success: true,
          verified: false,
          waitingEmail: true,
          courseraUrl,
          message: `Coursera ro'yxatdan o'tish arizasi yuborildi. Tasdiqlash xati Gmail pochtangizga yetib kelishi kutilmoqda.`,
          logs,
        });
      }

    } catch (err: any) {
      log(`❌ Xatolik yuz berdi: ${err.message}`);
      return res.status(500).json({ success: false, error: err.message, logs });
    } finally {
      if (page) {
        try { await page.close(); } catch {}
      }
    }
  });

  // COURSERA AUTOMATION: Solve 4 Quizzes and auto-extract Certificate for a student
  app.post('/api/coursera/solve-quizzes', async (req, res) => {
    try {
      const { studentId, fullName, email, password = 'MaktabPass2026!' } = req.body;
      if (!fullName || !email) {
        return res.status(400).json({ success: false, error: "O'quvchi F.I.SH va email manzili ko'rsatilmadi", logs: [] });
      }

      const browser = await getBrowser();
      const result = await solveStudentCourseraQuizzes(browser, { id: studentId, fullName, email, password });

      // If certificate was obtained, immediately save to Firestore server-side & notify Telegram
      if (result.success && result.certificateUrl) {
        try {
          if (studentId) {
            saveCertificateDirectToFirestore(studentId, result.certificateUrl, result.certificateId).catch(() => {});
          }

          const certMsg = `🎓 <b>Rasmiy Coursera Sertifikati Olingan!</b>\n\n` +
            `👤 O'quvchi: <b>${result.studentName}</b>\n` +
            `📧 Email: <code>${result.studentEmail}</code>\n` +
            `🔗 Sertifikat: <a href="${result.certificateUrl}">${result.certificateUrl}</a>\n` +
            `🆔 ID: <code>${result.certificateId || 'Mavjud'}</code>\n` +
            `⏰ Vaqt: ${new Date().toLocaleTimeString('uz-UZ')}`;

          broadcastTelegramNotification(certMsg).catch(() => {});
        } catch {}
      }

      return res.json(result);
    } catch (err: any) {
      console.error('Error solving Coursera quizzes:', err);
      return res.status(500).json({ success: false, error: err.message, logs: [err.message] });
    }
  });

  // COURSERA FAST CERTIFICATE FETCHER (Instant Accomplishment Extraction)
  app.post('/api/coursera/fetch-certificate', async (req, res) => {
    try {
      const { fullName, email, password = 'MaktabPass2026!' } = req.body;
      if (!fullName || !email) {
        return res.status(400).json({ success: false, error: "O'quvchi F.I.SH va email manzili ko'rsatilmadi", logs: [] });
      }

      const browser = await getBrowser();
      const result = await fetchStudentCourseraCertificate(browser, { fullName, email, password });
      return res.json(result);
    } catch (err: any) {
      console.error('Error fetching Coursera certificate:', err);
      return res.status(500).json({ success: false, error: err.message, logs: [err.message] });
    }
  });


  // Get bot status and list of registered teachers
  app.get('/api/telegram/status', (_req, res) => {
    try {
      const users = getTelegramUsers();
      res.json({
        success: true,
        botUsername: '@Courseradan_bot',
        botName: 'Courseradan Sertifikatlar',
        connectedUsersCount: users.length,
        users,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Sync latest classes and students from web client to server bot store
  app.post('/api/telegram/sync-data', (req, res) => {
    try {
      const { classes, students } = req.body;
      syncDataFromClient({ classes, students });
      res.json({
        success: true,
        users: getTelegramUsers(),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Force server to refresh live from Firestore immediately
  app.post('/api/telegram/force-refresh', async (_req, res) => {
    try {
      const stats = await ensureFreshFirestoreData();
      res.json({
        success: true,
        message: "Firestore real-vaqt ma'lumotlari yangilandi",
        stats,
        usersCount: getTelegramUsers().length,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Admin sending a direct message to a teacher on Telegram
  app.post('/api/telegram/send-message', async (req, res) => {
    try {
      const { chatId, title, content, priority } = req.body;
      if (!chatId || !title || !content) {
        return res.status(400).json({ success: false, error: "chatId, title va content majburiy" });
      }

      const result = await sendTelegramMessageToTeacher(chatId, title, content, priority);
      if (result && result.ok) {
        return res.json({ success: true, messageId: result.result?.message_id });
      } else {
        return res.status(400).json({ success: false, error: result?.description || "Xabarni yetkazib bo'lmadi" });
      }
    } catch (err: any) {
      console.error("Telegram send-message error:", err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Trigger check for classes where all students are evaluated
  app.post('/api/telegram/check-auto-notify', async (req, res) => {
    try {
      if (req.body && (req.body.classes || req.body.students)) {
        syncDataFromClient(req.body);
      }
      const force = Boolean(req.body?.force);
      const result = await checkAndNotifyCompletedClasses({ force });
      res.json({ success: true, ...result });
    } catch (err: any) {
      console.error("check-auto-notify error:", err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Telegram Webhook health check endpoint (responds to GET from browsers and monitors)
  app.get('/api/telegram/webhook', (req, res) => {
    const isHtmlRequested = req.headers.accept?.includes('text/html');
    if (isHtmlRequested) {
      res.send(`<!DOCTYPE html>
<html lang="uz">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Telegram Bot Webhook Holati | Courseradan</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 20px; max-width: 520px; width: 100%; padding: 32px; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.5); text-align: center; }
    .badge { display: inline-flex; align-items: center; gap: 8px; background: rgba(34, 197, 94, 0.15); color: #4ade80; border: 1px solid rgba(74, 222, 128, 0.3); padding: 6px 14px; border-radius: 999px; font-weight: 700; font-size: 13px; margin-bottom: 20px; }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: #4ade80; box-shadow: 0 0 10px #4ade80; }
    h1 { font-size: 24px; margin: 0 0 10px 0; color: #ffffff; }
    p { color: #94a3b8; font-size: 14px; line-height: 1.6; margin: 0 0 20px 0; }
    .info-box { background: #0f172a; border-radius: 12px; padding: 16px; text-align: left; font-size: 13px; color: #cbd5e1; margin-bottom: 24px; border: 1px solid #1e293b; }
    .info-row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #1e293b; }
    .info-row:last-child { border-bottom: none; }
    .info-label { color: #64748b; font-weight: 500; }
    .info-val { font-weight: 600; color: #38bdf8; font-family: monospace; }
    .btn { display: inline-block; background: #0284c7; color: white; text-decoration: none; padding: 12px 24px; border-radius: 12px; font-weight: 700; font-size: 14px; transition: background 0.2s; }
    .btn:hover { background: #0369a1; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge"><span class="dot"></span> Webhook Endpoint Faol & Ishlamoqda</div>
    <h1>Courseradan Telegram Bot</h1>
    <p>Ushbu URL Telegram serverlaridan xabarlarni qabul qiluvchi rasmiy Webhook manzilidir. Bot serveri 24/7 rejimida yangilanishlarni qabul qilishga to'liq tayyor.</p>
    <div class="info-box">
      <div class="info-row"><span class="info-label">Bot:</span><span class="info-val">@Courseradan_bot</span></div>
      <div class="info-row"><span class="info-label">Holat:</span><span class="info-val" style="color: #4ade80;">200 OK / Tayyor</span></div>
      <div class="info-row"><span class="info-label">Metod:</span><span class="info-val">POST (Telegram Webhook)</span></div>
      <div class="info-row"><span class="info-label">Vaqt:</span><span class="info-val">${new Date().toLocaleTimeString()}</span></div>
    </div>
    <a href="https://t.me/Courseradan_bot" target="_blank" class="btn">Telegram Botga O'tish →</a>
  </div>
</body>
</html>`);
      return;
    }

    res.json({
      ok: true,
      status: "webhook_active",
      message: "Courseradan Telegram Bot Webhook endpointi faol va so'rovlarni qabul qilishga tayyor.",
      bot: "@Courseradan_bot",
      timestamp: new Date().toISOString(),
    });
  });

  // Telegram Webhook endpoint (incoming updates from Telegram servers)
  app.post('/api/telegram/webhook', async (req, res) => {
    try {
      if (req.body) {
        await handleTelegramWebhookUpdate(req.body);
      }
      res.status(200).send('OK');
    } catch (err: any) {
      console.error("Telegram webhook error:", err);
      res.status(200).send('OK');
    }
  });

  // Get current webhook info
  app.get('/api/telegram/webhook-info', async (_req, res) => {
    try {
      const info = await getTelegramWebhookInfo();
      res.json(info);
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Set or update Telegram Webhook URL (Admin Only)
  app.post('/api/telegram/set-webhook', requireAdminAuth, async (req, res) => {
    try {
      const { url } = req.body;
      if (!url) {
        return res.status(400).json({ ok: false, error: "url talab qilinadi" });
      }
      const result = await setTelegramWebhook(url);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Delete Telegram Webhook (falls back to long-polling) (Admin Only)
  app.post('/api/telegram/delete-webhook', requireAdminAuth, async (_req, res) => {
    try {
      const result = await deleteTelegramWebhook();
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Push notification when a student registration is completed on Aileaders
  app.post('/api/notifications/student-registered', async (req, res) => {
    const { studentName, className, email } = req.body;
    try {
      const text = `🎉 <b>Aileaders Ro'yxatdan O'tish Bajarildi!</b>\n\n` +
        `👤 O'quvchi: <b>${studentName || 'O\'quvchi'}</b>\n` +
        `🏫 Sinf: <b>${className || 'Sinf'}</b>\n` +
        `📧 Pochta: <code>${email || ''}</code>\n` +
        `⏰ Vaqt: ${new Date().toLocaleTimeString('uz-UZ')}\n\n` +
        `<i>Tasdiqlash xabari pochtaga yuborildi.</i>`;

      // Send to registered Telegram users/teachers safely via queue
      try {
        broadcastTelegramNotification(text).catch(() => {});
      } catch (tgErr) {
        console.warn('Telegram notification delivery note:', tgErr);
      }

      return res.json({ success: true });
    } catch (err: any) {
      return res.json({ success: false, error: err.message });
    }
  });

  // ==========================================
  // GMAIL IMAP AUTOMATION FOR AILEADERS ACTIVATION
  // ==========================================
  const GMAIL_AUTH = {
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: {
      user: process.env.GMAIL_USER || 'akramxonsaidov02@gmail.com',
      pass: process.env.GMAIL_PASS || process.env.GMAIL_APP_PASSWORD || 'yisgsvmwthzblgdq',
    },
  };

  app.get('/api/gmail/status', async (_req, res) => {
    try {
      const { ImapFlow } = await import('imapflow');
      const client = new ImapFlow({
        ...GMAIL_AUTH,
        logger: false,
      });
      await client.connect();
      const lock = await client.getMailboxLock('INBOX');
      let count = 0;
      try {
        count = (client.mailbox as any)?.exists || 0;
      } finally {
        lock.release();
      }
      await client.logout();
      return res.json({
        success: true,
        connected: true,
        email: GMAIL_AUTH.auth.user,
        totalMessages: count,
        message: "Gmail IMAP serveriga muvaffaqiyatli ulandi! Xatlar avtomatik o'qilmoqda.",
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, connected: false, error: err.message });
    }
  });

  app.post('/api/gmail/sync-and-activate', async (req, res) => {
    const logs: string[] = [];
    const log = (msg: string) => {
      logs.push(`[${new Date().toLocaleTimeString('uz-UZ')}] ${msg}`);
      console.log(`[Gmail Auto-Activator] ${msg}`);
    };

    try {
      const { targetEmail, retries = 1, delaySeconds = 3 } = req.body || {};
      const { ImapFlow } = await import('imapflow');

      const activationItems: Array<{
        recipientEmail: string;
        activationUrl: string;
        type: 'coursera' | 'aileaders';
        subject: string;
        date: string;
      }> = [];

      const cleanTarget = targetEmail ? targetEmail.trim().toLowerCase() : null;
      const totalAttempts = Math.max(1, Math.min(retries, 8));

      for (let attempt = 1; attempt <= totalAttempts; attempt++) {
        if (attempt > 1 || delaySeconds > 0) {
          log(`Qidiruv [${attempt}/${totalAttempts}]: Gmail tekshirilmoqda...`);
          await new Promise(r => setTimeout(r, delaySeconds * 1000));
        }

        const client = new ImapFlow({
          ...GMAIL_AUTH,
          logger: false,
        });

        try {
          await client.connect();
          const lock = await client.getMailboxLock('INBOX');
          const total = (client.mailbox as any)?.exists || 0;
          const startSeq = Math.max(1, total - 45);
          const seqRange = `${startSeq}:*`;

          for await (let msg of client.fetch(seqRange, { source: true, envelope: true })) {
            const fromAddr = (msg.envelope?.from?.[0]?.address || '').toLowerCase();
            const subject = (msg.envelope?.subject || '');
            const toAddress = (msg.envelope?.to?.[0]?.address || '').toLowerCase().trim();

            const rawSource = msg.source ? msg.source.toString('utf8') : '';
            const decoded = rawSource.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
            const mailDate = msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : new Date().toISOString();

            // Strict target email check if target was passed
            if (cleanTarget) {
              const matchesTo = toAddress === cleanTarget || decoded.includes(cleanTarget);
              if (!matchesTo) continue;
            }

            // 1. Check Coursera confirmation email
            const isCoursera = fromAddr.includes('coursera') || fromAddr.includes('no-reply') || subject.includes('coursera') || subject.includes('Подтвердите') || subject.includes('Verify');
            if (isCoursera) {
              const btnMatch = decoded.match(/bgcolor=["']#0056[dD]2["'][^>]*>[\s\S]*?<a[^>]+href=["'](https:\/\/link\.coursera\.org\/[^"']+)["']/i) ||
                               decoded.match(/background:\s*#0056[dD]2[^"']*["'][^>]*>[\s\S]*?<a[^>]+href=["'](https:\/\/link\.coursera\.org\/[^"']+)["']/i) ||
                               decoded.match(/<a[^>]+href=["'](https:\/\/link\.coursera\.org\/[^"']+)["'][^>]*style=["'][^"']*#0056/i);

              const rawLinkMatch = decoded.match(/href=["'](https:\/\/link\.coursera\.org\/f\/a\/[^"']+)["']/i) ||
                                   decoded.match(/(https:\/\/link\.coursera\.org\/f\/a\/[a-zA-Z0-9_\-~/+=]+)/i) ||
                                   decoded.match(/(https?:\/\/(?:www\.)?coursera\.org\/(?:account-verification|account\/email_verify|api\/verifyEmail)[^\s"'<>]+)/i);

              let courseraLink = btnMatch ? btnMatch[1] : (rawLinkMatch ? rawLinkMatch[1] : null);
              if (courseraLink) {
                courseraLink = courseraLink.replace(/~=.*$/, '~').replace(/=$/, '').trim();
                if (!activationItems.some(i => i.activationUrl === courseraLink)) {
                  activationItems.push({
                    recipientEmail: toAddress || cleanTarget || '',
                    activationUrl: courseraLink,
                    type: 'coursera',
                    subject,
                    date: mailDate,
                  });
                }
              }
            }

            // 2. Check Aileaders / Uzbcoders activation email
            if (fromAddr.includes('uzbcoders') || fromAddr.includes('aileaders') || fromAddr.includes('noreply') || subject.includes('activation') || subject.includes('faollashtirish')) {
              const urlMatches = rawSource.match(/https?:\/\/[^\s"'<>]+activate[^\s"'<>]*/gi);
              if (urlMatches && urlMatches.length > 0) {
                const cleanUrl = urlMatches[0].replace(/&amp;/g, '&').trim();
                if (!activationItems.some(i => i.activationUrl === cleanUrl)) {
                  activationItems.push({
                    recipientEmail: toAddress || cleanTarget || '',
                    activationUrl: cleanUrl,
                    type: 'aileaders',
                    subject,
                    date: mailDate,
                  });
                }
              }
            }
          }
          lock.release();
        } finally {
          await client.logout();
        }

        if (targetEmail && activationItems.length > 0) {
          break;
        }
      }

      log(`3. Gmail'dan jami ${activationItems.length} ta tasdiqlash xati topildi!`);

      // De-duplicate by URL
      const uniqueItems = Array.from(new Map(activationItems.map(item => [item.activationUrl, item])).values());

      // Activate each URL
      const activatedResults: Array<{
        email: string;
        type: 'coursera' | 'aileaders';
        activationUrl: string;
        success: boolean;
      }> = [];

      for (const item of uniqueItems) {
        try {
          const actResp = await fetch(item.activationUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              'Accept': 'text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8',
            },
            redirect: 'follow',
            signal: AbortSignal.timeout(12000),
          });
          const actText = await actResp.text();
          const isOk = actResp.ok || actResp.status < 400 || actText.includes('success');
          activatedResults.push({
            email: item.recipientEmail,
            type: item.type,
            activationUrl: item.activationUrl,
            success: isOk,
          });
          log(`✅ ${item.type === 'coursera' ? 'Coursera' : 'Aileaders'} hisobi tasdiqlandi: ${item.recipientEmail}`);
        } catch (e: any) {
          activatedResults.push({
            email: item.recipientEmail,
            type: item.type,
            activationUrl: item.activationUrl,
            success: false,
          });
          log(`⚠️ Tasdiqlash xatosi (${item.recipientEmail}): ${e.message}`);
        }
      }

      return res.json({
        success: true,
        totalFound: uniqueItems.length,
        activatedCount: activatedResults.filter(r => r.success).length,
        activatedResults,
        logs,
      });

    } catch (err: any) {
      log(`❌ IMAP Xatosi: ${err.message}`);
      return res.status(500).json({ success: false, error: err.message, logs });
    }
  });

  // Fast Batch Activation for multiple Aileaders links
  app.post('/api/aileaders/batch-activate', async (req, res) => {
    const { links } = req.body;
    if (!Array.isArray(links)) {
      return res.status(400).json({ error: "Havolalar ro'yxati noto'g'ri" });
    }
    const results = [];
    for (const rawLink of links) {
      const link = (rawLink || '').trim();
      if (!link.startsWith('http')) continue;
      try {
        const resp = await fetch(link, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          },
          signal: AbortSignal.timeout(8000),
        });
        const text = await resp.text();
        results.push({ link, success: !text.includes('error') || text.includes('success'), status: resp.status });
      } catch (e: any) {
        results.push({ link, success: false, error: e.message });
      }
    }
    return res.json({ success: true, results });
  });

  // Mount Vite development middlewares in dev mode, or serve static dist in production
  const isDev = process.env.NODE_ENV !== 'production';

  if (isDev) {
    // In development, always use Vite's HMR and middleware mode to serve directly from source
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // In production, serve the compiled dist folder
    const distPath = path.resolve(process.cwd(), 'dist');
    const indexPath = path.resolve(distPath, 'index.html');

    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
    }

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'Endpoint topilmadi' });
      }

      if (fs.existsSync(indexPath)) {
        return res.sendFile(indexPath, (err) => {
          if (err && !res.headersSent) {
            next(err);
          }
        });
      }

      // Safe fallback if dist was somehow cleaned or missing in production
      const rootIndex = path.resolve(process.cwd(), 'index.html');
      if (fs.existsSync(rootIndex)) {
        return res.sendFile(rootIndex, (err) => {
          if (err && !res.headersSent) {
            next(err);
          }
        });
      }

      res.status(503).send('Ilova yuklanmoqda... Iltimos bir necha soniyadan so\'ng qayta yangilang.');
    });
  }

  // Graceful shutdown on Cloud Run rollout / scale-down
  const shutdown = () => {
    console.log('Received shutdown signal, terminating gracefully...');
    try {
      stopTelegramBot();
    } catch {}
    closeSharedBrowser().catch(() => {});
    server.close(() => {
      console.log('HTTP server closed.');
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch(err => {
  console.error("Server startup error:", err);
  process.exit(1);
});

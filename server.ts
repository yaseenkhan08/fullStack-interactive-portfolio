import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Sliding-window in-memory rate limiter for contact validation route
const contactRateMap = new Map<string, number[]>();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_CONTACT_REQUESTS = 10;

function isSafeExternalOrLocalUrl(raw: string, allowEmpty = true): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return allowEmpty;
  if (trimmed.startsWith('/src/assets/images/') && !trimmed.includes('..')) {
    return /^\/src\/assets\/images\/[a-zA-Z0-9_\-.]+\.(jpg|jpeg|png|webp)$/i.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '169.254.169.254'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function cleanString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));

  // 1. Health & Runtime Check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'portfolio-express-api',
      runtime: 'node-express',
      environment: isProduction ? 'production' : 'development',
      timestamp: new Date().toISOString(),
    });
  });

  // 2. Server-side Project Validation & Sanitization
  app.post('/api/projects/validate', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const title = cleanString(body?.title, 120);
    const summary = cleanString(body?.summary, 600);
    const architecture = cleanString(body?.architecture, 2000);
    const category = cleanString(body?.category, 40);
    const year = cleanString(body?.year, 10);
    const liveUrl = cleanString(body?.liveUrl, 300);
    const repoUrl = cleanString(body?.repoUrl, 300);
    const imageUrl = cleanString(body?.imageUrl, 300);
    const featured = Boolean(body?.featured);
    const rawOrder = Number(body?.displayOrder ?? 0);
    const displayOrder = Number.isFinite(rawOrder)
      ? Math.max(0, Math.min(1000, Math.round(rawOrder)))
      : 0;

    const rawStack = Array.isArray(body?.techStack)
      ? body.techStack
      : typeof body?.techStack === 'string'
        ? body.techStack.split(',')
        : [];
    const techStack = rawStack
      .map((item) => (typeof item === 'string' ? item.trim().slice(0, 40) : ''))
      .filter((item) => item.length > 0)
      .slice(0, 10);

    const errors: string[] = [];
    if (title.length < 2) errors.push('Title must be at least 2 characters.');
    if (summary.length < 10) errors.push('Summary must be at least 10 characters.');
    if (architecture.length < 10) errors.push('Architecture notes must be at least 10 characters.');
    if (!['Full-Stack', 'Frontend', 'Backend & API'].includes(category)) {
      errors.push('Category must be Full-Stack, Frontend, or Backend & API.');
    }
    if (techStack.length < 1) errors.push('Include at least 1 technology in the stack.');
    if (year.length < 4) errors.push('Year must be at least 4 characters.');
    if (!isSafeExternalOrLocalUrl(liveUrl, true)) errors.push('Live URL must be a valid http/https link.');
    if (!isSafeExternalOrLocalUrl(repoUrl, true)) errors.push('Repository URL must be a valid http/https link.');
    if (!isSafeExternalOrLocalUrl(imageUrl, true)) errors.push('Image URL must be a valid https URL or asset path.');

    if (errors.length > 0) {
      res.status(400).json({ valid: false, errors });
      return;
    }

    res.json({
      valid: true,
      sanitized: {
        title,
        summary,
        architecture,
        category,
        techStack,
        liveUrl,
        repoUrl,
        imageUrl,
        year,
        featured,
        displayOrder,
      },
    });
  });

  // 3. Server-side Skill Validation & Sanitization
  app.post('/api/skills/validate', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const name = cleanString(body?.name, 60);
    const category = cleanString(body?.category, 40);
    const yearsLabel = cleanString(body?.yearsLabel, 30);
    const rawProf = Number(body?.proficiency ?? 80);
    const proficiency = Number.isFinite(rawProf)
      ? Math.max(1, Math.min(100, Math.round(rawProf)))
      : 80;

    const errors: string[] = [];
    if (name.length < 1) errors.push('Skill name is required.');
    if (!['Frontend', 'Backend', 'Database', 'DevOps & Tools'].includes(category)) {
      errors.push('Category must be Frontend, Backend, Database, or DevOps & Tools.');
    }
    if (yearsLabel.length < 1) errors.push('Experience label is required.');

    if (errors.length > 0) {
      res.status(400).json({ valid: false, errors });
      return;
    }

    res.json({
      valid: true,
      sanitized: { name, category, proficiency, yearsLabel },
    });
  });

  // 4. Server-side Contact Inquiry Validation & Rate-Limited Dispatch Check
  app.post('/api/contact/validate', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    const now = Date.now();
    const recent = (contactRateMap.get(clientIp) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
    if (recent.length >= MAX_CONTACT_REQUESTS) {
      res.status(429).json({
        valid: false,
        errors: ['Too many contact requests. Please wait a few minutes and try again.'],
      });
      return;
    }
    recent.push(now);
    contactRateMap.set(clientIp, recent);

    const body = req.body as Record<string, unknown>;
    const senderName = cleanString(body?.senderName, 100);
    const senderEmail = cleanString(body?.senderEmail, 160).toLowerCase();
    const subject = cleanString(body?.subject, 160);
    const message = cleanString(body?.message, 2000);

    const errors: string[] = [];
    if (senderName.length < 2) errors.push('Name must be at least 2 characters.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
      errors.push('Please enter a valid email address.');
    }
    if (subject.length < 2) errors.push('Subject must be at least 2 characters.');
    if (message.length < 10) errors.push('Message must be at least 10 characters.');

    if (errors.length > 0) {
      res.status(400).json({ valid: false, errors });
      return;
    }

    res.json({
      valid: true,
      sanitized: { senderName, senderEmail, subject, message },
      receiptId: `INQ-${now.toString(36).toUpperCase()}`,
    });
  });

  // 5. Server-side Portfolio Markdown/JSON Export Generator
  app.post('/api/portfolio/export', (req: Request, res: Response) => {
    const body = req.body as {
      profile?: Record<string, unknown>;
      projects?: Array<Record<string, unknown>>;
      skills?: Array<Record<string, unknown>>;
    };

    const displayName = cleanString(body?.profile?.displayName, 80) || 'Portfolio Owner';
    const roleTitle = cleanString(body?.profile?.roleTitle, 100) || 'Full-Stack Developer';
    const bio = cleanString(body?.profile?.bio, 1200) || '';
    const location = cleanString(body?.profile?.location, 80) || '';

    const projects = Array.isArray(body?.projects) ? body.projects.slice(0, 30) : [];
    const skills = Array.isArray(body?.skills) ? body.skills.slice(0, 50) : [];

    const lines: string[] = [
      `# ${displayName} — ${roleTitle}`,
      location ? `**Location:** ${location}` : '',
      '',
      '## Overview',
      bio,
      '',
      '## Selected Projects',
      ...projects.map((p) => {
        const title = cleanString(p.title, 120);
        const category = cleanString(p.category, 40);
        const year = cleanString(p.year, 10);
        const summary = cleanString(p.summary, 600);
        const stack = Array.isArray(p.techStack)
          ? p.techStack.map((s) => cleanString(s, 40)).filter(Boolean).join(', ')
          : '';
        return `### ${title} (${category} · ${year})\n${summary}\n- **Tech Stack:** ${stack}`;
      }),
      '',
      '## Technical Skills',
      ...skills.map((s) => `- **${cleanString(s.name, 60)}** (${cleanString(s.category, 40)}) — ${cleanString(s.yearsLabel, 30)}`),
    ].filter((line) => line !== undefined);

    res.json({
      filename: `${displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-portfolio.md`,
      markdown: lines.join('\n'),
    });
  });

  if (!isProduction) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Portfolio server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

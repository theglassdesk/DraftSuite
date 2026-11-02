import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function getLogPaths(): string[] {
  const paths: string[] = [];
  const home = process.env.HOME || process.env.USERPROFILE || '';

  // 1. User application support directory (primary persistent storage across packaged app runs)
  if (home) {
    let appDir = '';
    if (process.platform === 'darwin') {
      appDir = path.join(home, 'Library', 'Application Support', 'DraftSuite');
    } else if (process.platform === 'win32') {
      const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
      appDir = path.join(appData, 'DraftSuite');
    } else {
      const config = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
      appDir = path.join(config, 'DraftSuite');
    }

    if (appDir) {
      paths.push(path.join(appDir, 'inference_logs.txt'));
    }
  }

  // 2. Local workspace data directory (dev mode)
  try {
    const cwd = process.cwd();
    if (cwd && cwd !== '/') {
      paths.push(path.join(cwd, 'data', 'inference_logs.txt'));
    }
  } catch {}

  return paths;
}

export async function GET() {
  const logPaths = getLogPaths();
  const primaryPath = logPaths[0] || '';
  
  let existingPath = '';
  let recentContent = '';

  for (const p of logPaths) {
    if (fs.existsSync(p)) {
      existingPath = p;
      try {
        const stats = fs.statSync(p);
        const bufferSize = Math.min(stats.size, 8192);
        const buffer = Buffer.alloc(bufferSize);
        const fd = fs.openSync(p, 'r');
        fs.readSync(fd, buffer, 0, bufferSize, Math.max(0, stats.size - bufferSize));
        fs.closeSync(fd);
        recentContent = buffer.toString('utf-8');
      } catch {}
      break;
    }
  }

  return NextResponse.json({
    logPath: existingPath || primaryPath,
    exists: Boolean(existingPath),
    recentLogs: recentContent
  });
}

export async function POST(request: Request) {
  try {
    const data = await request.json();
    const logPaths = getLogPaths();
    
    const logEntry = `
=========================================
TIMESTAMP: ${data.timestamp}
PROVIDER:  ${data.provider || 'local'}
MODEL:     ${data.model}
=========================================
MESSAGES:
${JSON.stringify(data.messages, null, 2)}
=========================================
RESPONSE:
${data.response || ''}
=========================================
`;

    let writtenAny = false;
    for (const logFile of logPaths) {
      try {
        const parentDir = path.dirname(logFile);
        if (!fs.existsSync(parentDir)) {
          fs.mkdirSync(parentDir, { recursive: true });
        }
        fs.appendFileSync(logFile, logEntry, 'utf8');
        writtenAny = true;
      } catch (err) {
        console.warn(`[Log Route] Could not write to ${logFile}:`, err);
      }
    }

    return NextResponse.json({ success: writtenAny, logPath: logPaths[0] });
  } catch (error) {
    console.error("Log API Error:", error);
    return NextResponse.json({ error: 'Failed to write log' }, { status: 500 });
  }
}

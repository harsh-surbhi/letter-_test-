import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { executeQuery } from '../config/database.js';

const jwtSecret = process.env.JWT_SECRET || 'your-super-secret-key-change-in-production';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email: string;
    name: string;
    oid: string;
  };
}

type JwtDecodedPayload = {
  id: string;
  email: string;
  name: string;
  oid: string;
  jti?: string;
};

function getCandidateTokens(req: Request): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();
  const addToken = (rawValue?: string) => {
    const value = String(rawValue || '').trim();
    if (!value) return;
    const token = value.startsWith('Bearer ') ? value.slice(7).trim() : value;
    if (!token || seen.has(token)) return;
    seen.add(token);
    tokens.push(token);
  };

  addToken(req.headers.authorization);

  const cookieHeader = req.headers.cookie || '';
  cookieHeader
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith('spm_token='))
    .forEach((part) => {
      const encodedValue = part.split('=').slice(1).join('=');
      if (!encodedValue) return;
      try {
        addToken(decodeURIComponent(encodedValue));
      } catch {
        addToken(encodedValue);
      }
    });

  return tokens;
}

async function isTokenRevoked(jti?: string): Promise<boolean> {
  if (!jti) return false;
  const rows: any[] = await executeQuery(
    'SELECT id FROM revoked_tokens WHERE jti = ? LIMIT 1',
    [jti]
  );
  return rows.length > 0;
}

export async function authMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const tokens = getCandidateTokens(req);

  if (tokens.length === 0) {
    return res.status(401).json({ error: 'No token provided' });
  }

  for (const token of tokens) {
    try {
      const decoded = jwt.verify(token, jwtSecret) as JwtDecodedPayload;
      const revoked = await isTokenRevoked(decoded.jti);
      if (revoked) continue;

      req.user = {
        id: decoded.id,
        email: decoded.email,
        name: decoded.name,
        oid: decoded.oid,
      };

      return next();
    } catch {
      // Try the next candidate. Browsers may send both a stale host cookie and
      // the valid shared .surbhi.net SSO cookie, and localStorage may hold an old
      // Authorization token after a login refresh.
    }
  }

  return res.status(401).json({ error: 'Invalid token' });
}

export function errorHandler(
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) {
  console.error('Error:', err);

  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Uploaded file is too large. Please upload a smaller PDF.' });
  }

  if (err?.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'Unexpected file field in upload request.' });
  }

  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message });
  }

  res.status(500).json({ error: 'Internal server error' });
}

import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { safeEqualHex } from '../utils/crypto.js';

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const headerKey =
    req.header('x-admin-key') ||
    (req.header('authorization')?.startsWith('Admin ')
      ? req.header('authorization')!.slice(6).trim()
      : '');

  if (!headerKey || !safeEqualHex(headerKey, config.adminMasterKey)) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Valid X-Admin-Key header is required for token/key management.',
    });
    return;
  }
  next();
}

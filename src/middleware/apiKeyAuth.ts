import type { NextFunction, Request, Response } from 'express';
import { apiKeyStore } from '../store/apiKeyStore.js';
import type { ApiKeyPublic, ApiKeyScope } from '../types.js';

declare global {
  namespace Express {
    interface Request {
      apiKey?: ApiKeyPublic;
    }
  }
}

export function requireApiKey(scope?: ApiKeyScope) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authHeader = req.header('authorization');
    const bearerKey = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const rawKey = req.header('x-api-key')?.trim() || bearerKey;

    if (!rawKey) {
      res.status(401).json({
        error: 'Unauthorized',
        message: 'Provide an API key via X-API-Key or Authorization: Bearer <api_key>.',
      });
      return;
    }

    const verified = apiKeyStore.verify(rawKey, scope);
    if (!verified) {
      res.status(403).json({
        error: 'Forbidden',
        message: scope
          ? `Invalid, expired, or insufficient API key (requires scope: ${scope}).`
          : 'Invalid or expired API key.',
      });
      return;
    }

    req.apiKey = verified;
    next();
  };
}

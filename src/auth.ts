import type { Env } from './types.ts';

async function sha256(value: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(digest);
}

// Hash both operands first so comparison time does not leak token length.
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < hashA.length; i++) {
    diff |= hashA[i] ^ hashB[i];
  }
  return diff === 0;
}

export function extractToken(request: Request, pathToken?: string): string | null {
  const auth = request.headers.get('authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }

  const sfHeader = request.headers.get('x-signalflare-token')?.trim();
  if (sfHeader) return sfHeader;

  const authHeader = request.headers.get('x-auth-token')?.trim();
  if (authHeader) return authHeader;

  if (pathToken && pathToken.trim()) {
    try {
      return decodeURIComponent(pathToken.trim());
    } catch {
      return pathToken.trim();
    }
  }

  return null;
}

export interface AuthResult {
  ok: boolean;
  status: number;
  error?: string;
}

export async function authorizeRequest(
  request: Request,
  env: Env,
  kind: 'falco' | 'default',
  pathToken?: string,
): Promise<AuthResult> {
  const candidates =
    kind === 'falco'
      ? [env.FALCO_TOKEN?.trim(), env.AUTH_TOKEN?.trim()].filter((t): t is string => Boolean(t))
      : [env.AUTH_TOKEN?.trim()].filter((t): t is string => Boolean(t));

  if (candidates.length === 0) {
    return {
      ok: false,
      status: 503,
      error: kind === 'falco'
        ? 'Neither FALCO_TOKEN nor AUTH_TOKEN is configured'
        : 'AUTH_TOKEN is not configured',
    };
  }

  const provided = extractToken(request, pathToken);
  if (!provided) {
    return { ok: false, status: 401, error: 'Missing authentication token' };
  }

  let matched = false;
  for (const expected of candidates) {
    if (await constantTimeEqual(provided, expected)) {
      matched = true;
    }
  }

  if (!matched) {
    return { ok: false, status: 403, error: 'Invalid authentication token' };
  }

  return { ok: true, status: 200 };
}

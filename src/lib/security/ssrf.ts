import dns from 'node:dns';
import https from 'node:https';
import type { LookupAddress } from 'node:dns';
import ipaddr from 'ipaddr.js';

const MAX_URL_LENGTH = 2048;
const DEFAULT_TIMEOUT_MS = 3000;
const MAX_REDIRECTS = 2;
const MAX_RANGE_BODY_BYTES = 16 * 1024;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

const IPV4_DENY_CIDRS: Array<[ipaddr.IPv4, number]> = [
  ipaddr.IPv4.parseCIDR('0.0.0.0/8'),
  ipaddr.IPv4.parseCIDR('10.0.0.0/8'),
  ipaddr.IPv4.parseCIDR('100.64.0.0/10'),
  ipaddr.IPv4.parseCIDR('127.0.0.0/8'),
  ipaddr.IPv4.parseCIDR('169.254.0.0/16'),
  ipaddr.IPv4.parseCIDR('172.16.0.0/12'),
  ipaddr.IPv4.parseCIDR('192.0.0.0/24'),
  ipaddr.IPv4.parseCIDR('192.0.2.0/24'),
  ipaddr.IPv4.parseCIDR('192.168.0.0/16'),
  ipaddr.IPv4.parseCIDR('198.18.0.0/15'),
  ipaddr.IPv4.parseCIDR('198.51.100.0/24'),
  ipaddr.IPv4.parseCIDR('203.0.113.0/24'),
  ipaddr.IPv4.parseCIDR('224.0.0.0/4'),
  ipaddr.IPv4.parseCIDR('240.0.0.0/4'),
];

const IPV6_DENY_CIDRS: Array<[ipaddr.IPv6, number]> = [
  ipaddr.IPv6.parseCIDR('::/128'),
  ipaddr.IPv6.parseCIDR('::1/128'),
  ipaddr.IPv6.parseCIDR('fc00::/7'),
  ipaddr.IPv6.parseCIDR('fe80::/10'),
  ipaddr.IPv6.parseCIDR('ff00::/8'),
  ipaddr.IPv6.parseCIDR('2001:db8::/32'),
  ipaddr.IPv6.parseCIDR('100::/64'),
  // Reject IPv6 transition prefixes outright to avoid embedded-IPv4 bypasses
  ipaddr.IPv6.parseCIDR('64:ff9b::/96'),
  ipaddr.IPv6.parseCIDR('64:ff9b:1::/48'),
  ipaddr.IPv6.parseCIDR('2002::/16'),
  ipaddr.IPv6.parseCIDR('2001::/32'),
];

function stripIpv6Brackets(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Validates that an IP string (IPv4, IPv6, bracketed IPv6, or IPv4-mapped IPv6)
 * is globally routable public unicast and not in any denied/transition range.
 */
export function isPublicIp(rawIp: string): boolean {
  const candidate = stripIpv6Brackets(rawIp);
  if (!candidate || !ipaddr.isValid(candidate)) {
    return false;
  }

  let parsed = ipaddr.parse(candidate);

  if (parsed.kind() === 'ipv6') {
    const v6 = parsed as ipaddr.IPv6;
    if (v6.isIPv4MappedAddress()) {
      parsed = v6.toIPv4Address();
    } else {
      if (v6.range() !== 'unicast') {
        return false;
      }
      for (const cidr of IPV6_DENY_CIDRS) {
        if (v6.match(cidr)) {
          return false;
        }
      }
      return true;
    }
  }

  const v4 = parsed as ipaddr.IPv4;
  if (v4.range() !== 'unicast') {
    return false;
  }
  for (const cidr of IPV4_DENY_CIDRS) {
    if (v4.match(cidr)) {
      return false;
    }
  }
  return true;
}

export function validateHttpsUrl(
  rawUrl: string,
): { ok: true; url: URL; hostname: string } | { ok: false; reason: string } {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) {
    return { ok: false, reason: 'URL is empty or exceeds maximum length.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'Malformed URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Only HTTPS URLs are permitted.' };
  }

  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, reason: 'URLs with embedded credentials are blocked.' };
  }

  if (parsed.port !== '' && parsed.port !== '443') {
    return { ok: false, reason: 'Only default HTTPS port 443 is permitted.' };
  }

  const rawHost = parsed.hostname.toLowerCase();
  const hostname = stripIpv6Brackets(rawHost).replace(/\.$/, '');
  if (!hostname) {
    return { ok: false, reason: 'URL hostname is empty.' };
  }

  if (ipaddr.isValid(hostname)) {
    if (!isPublicIp(hostname)) {
      return { ok: false, reason: 'Target IP address is private or reserved.' };
    }
    return { ok: true, url: parsed, hostname };
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return { ok: false, reason: 'Target hostname is blocked by SSRF policy.' };
  }

  if (!hostname.includes('.')) {
    return { ok: false, reason: 'Single-label hostnames are blocked.' };
  }

  return { ok: true, url: parsed, hostname };
}

export type DnsRecord = { address: string; family: 4 | 6 };
export type LookupAllFn = (hostname: string) => Promise<DnsRecord[]>;

export type HttpProbeResult = {
  status: number;
  location: string | null;
};

export type HttpProbeFn = (params: {
  url: URL;
  method: 'HEAD' | 'GET';
  timeoutMs: number;
  headers: Record<string, string>;
  resolvedRecords: DnsRecord[];
}) => Promise<HttpProbeResult>;

export type CheckWebUrlDeps = {
  lookupAll?: LookupAllFn;
  probe?: HttpProbeFn;
  now?: () => number;
  timeoutMs?: number;
};

export type WebCheckResult = {
  verdict: 'reachable' | 'unverified_reachable' | 'unreachable' | 'blocked';
  httpStatus: number | null;
  reasons: string[];
  finalUrl: string;
};

class TimeoutError extends Error {
  constructor() {
    super('Request timed out.');
    this.name = 'TimeoutError';
  }
}

function defaultLookupAll(hostname: string): Promise<DnsRecord[]> {
  return new Promise((resolve, reject) => {
    dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) {
        reject(err);
        return;
      }
      const list = Array.isArray(addresses) ? addresses : [];
      resolve(
        list.map((entry) => ({
          address: entry.address,
          family: entry.family === 6 ? 6 : 4,
        })),
      );
    });
  });
}

function createPinnedLookup(records: DnsRecord[]) {
  const first = records[0]!;
  return (
    _hostname: string,
    opts: unknown,
    callback: (
      err: NodeJS.ErrnoException | null,
      address: string | LookupAddress[],
      family?: number,
    ) => void,
  ) => {
    const wantsAll =
      typeof opts === 'object' &&
      opts !== null &&
      'all' in opts &&
      Boolean((opts as { all?: boolean }).all);
    if (wantsAll) {
      callback(
        null,
        records.map((r) => ({ address: r.address, family: r.family })),
      );
      return;
    }
    callback(null, first.address, first.family);
  };
}

function defaultHttpProbe(params: {
  url: URL;
  method: 'HEAD' | 'GET';
  timeoutMs: number;
  headers: Record<string, string>;
  resolvedRecords: DnsRecord[];
}): Promise<HttpProbeResult> {
  return new Promise((resolve, reject) => {
    const remaining = Math.max(1, Math.floor(params.timeoutMs));
    const bareHost = stripIpv6Brackets(params.url.hostname);
    const req = https.request(
      {
        protocol: 'https:',
        hostname: bareHost,
        port: 443,
        path: `${params.url.pathname}${params.url.search}`,
        method: params.method,
        headers: params.headers,
        servername: ipaddr.isValid(bareHost) ? undefined : bareHost,
        timeout: remaining,
        lookup: createPinnedLookup(params.resolvedRecords),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const rawLocation = res.headers.location;
        const location =
          typeof rawLocation === 'string'
            ? rawLocation
            : Array.isArray(rawLocation) && typeof rawLocation[0] === 'string'
              ? rawLocation[0]
              : null;

        if (params.method === 'HEAD') {
          res.resume();
          res.destroy();
          resolve({ status, location });
          return;
        }

        // For ranged GET fallback: cap bytes read and destroy socket promptly.
        let bytesRead = 0;
        res.on('data', (chunk: Buffer) => {
          bytesRead += chunk.byteLength;
          if (bytesRead >= MAX_RANGE_BODY_BYTES) {
            res.destroy();
          }
        });
        res.destroy();
        resolve({ status, location });
      },
    );

    req.on('timeout', () => {
      req.destroy(new TimeoutError());
    });

    req.on('error', (err) => {
      reject(err);
    });

    req.end();
  });
}

function isRedirectStatus(status: number): boolean {
  return (
    status === 301 ||
    status === 302 ||
    status === 303 ||
    status === 307 ||
    status === 308
  );
}

/**
 * Performs an SSRF-guarded HTTPS reachability check with:
 * - strict URL + IP validation (blocking private/reserved/transition IPv6)
 * - pinned DNS lookup preventing rebinding
 * - one shared 3s total deadline across redirects (max 2) and HEAD -> ranged GET fallback
 */
export async function checkWebUrl(
  rawUrl: string,
  deps: CheckWebUrlDeps = {},
): Promise<WebCheckResult> {
  const lookupAll = deps.lookupAll ?? defaultLookupAll;
  const probe = deps.probe ?? defaultHttpProbe;
  const now = deps.now ?? Date.now;
  const totalTimeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const deadline = now() + totalTimeoutMs;

  let currentUrlStr = rawUrl.trim();
  let lastStatus: number | null = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const validated = validateHttpsUrl(currentUrlStr);
    if (!validated.ok) {
      return {
        verdict: 'blocked',
        httpStatus: null,
        reasons: [validated.reason],
        finalUrl: currentUrlStr,
      };
    }

    const remainingBeforeDns = deadline - now();
    if (remainingBeforeDns <= 0) {
      return {
        verdict: 'unreachable',
        httpStatus: lastStatus,
        reasons: ['Request timed out before completing verification.'],
        finalUrl: validated.url.toString(),
      };
    }

    let records: DnsRecord[];
    if (ipaddr.isValid(validated.hostname)) {
      const parsedIp = ipaddr.parse(validated.hostname);
      records = [
        {
          address: validated.hostname,
          family: parsedIp.kind() === 'ipv6' ? 6 : 4,
        },
      ];
    } else {
      try {
        records = await lookupAll(validated.hostname);
      } catch {
        return {
          verdict: 'unreachable',
          httpStatus: null,
          reasons: ['DNS lookup failed for target host.'],
          finalUrl: validated.url.toString(),
        };
      }
    }

    if (records.length === 0) {
      return {
        verdict: 'unreachable',
        httpStatus: null,
        reasons: ['DNS returned no addresses for target host.'],
        finalUrl: validated.url.toString(),
      };
    }

    for (const record of records) {
      if (!isPublicIp(record.address)) {
        return {
          verdict: 'blocked',
          httpStatus: null,
          reasons: ['Resolved IP address is private, reserved, or blocked.'],
          finalUrl: validated.url.toString(),
        };
      }
    }

    const remainingForHead = deadline - now();
    if (remainingForHead <= 0) {
      return {
        verdict: 'unreachable',
        httpStatus: lastStatus,
        reasons: ['Request timed out.'],
        finalUrl: validated.url.toString(),
      };
    }

    let response: HttpProbeResult;
    try {
      response = await probe({
        url: validated.url,
        method: 'HEAD',
        timeoutMs: remainingForHead,
        headers: { 'User-Agent': 'proofline-verifier' },
        resolvedRecords: records,
      });
    } catch {
      return {
        verdict: 'unreachable',
        httpStatus: null,
        reasons: ['HTTPS request failed or timed out.'],
        finalUrl: validated.url.toString(),
      };
    }

    lastStatus = response.status;

    if (response.status === 405 || response.status === 501) {
      const remainingForGet = deadline - now();
      if (remainingForGet <= 0) {
        return {
          verdict: 'unreachable',
          httpStatus: response.status,
          reasons: ['Request timed out before ranged GET fallback.'],
          finalUrl: validated.url.toString(),
        };
      }

      try {
        response = await probe({
          url: validated.url,
          method: 'GET',
          timeoutMs: remainingForGet,
          headers: {
            'User-Agent': 'proofline-verifier',
            Range: 'bytes=0-0',
          },
          resolvedRecords: records,
        });
        lastStatus = response.status;
      } catch {
        return {
          verdict: 'unreachable',
          httpStatus: lastStatus,
          reasons: ['Ranged GET fallback failed or timed out.'],
          finalUrl: validated.url.toString(),
        };
      }
    }

    if (isRedirectStatus(response.status) && response.location) {
      if (hop >= MAX_REDIRECTS) {
        return {
          verdict: 'reachable',
          httpStatus: response.status,
          reasons: [`Reached redirect limit (${MAX_REDIRECTS} hops).`],
          finalUrl: validated.url.toString(),
        };
      }

      try {
        currentUrlStr = new URL(response.location, validated.url).toString();
      } catch {
        return {
          verdict: 'blocked',
          httpStatus: response.status,
          reasons: ['Malformed redirect Location header.'],
          finalUrl: validated.url.toString(),
        };
      }
      continue;
    }

    if (response.status >= 200 && response.status < 400) {
      return {
        verdict: 'reachable',
        httpStatus: response.status,
        reasons: [`URL responded HTTP ${response.status}.`],
        finalUrl: validated.url.toString(),
      };
    }

    if (
      response.status === 401 ||
      response.status === 403 ||
      response.status === 405 ||
      response.status === 501
    ) {
      return {
        verdict: 'unverified_reachable',
        httpStatus: response.status,
        reasons: [`URL responded HTTP ${response.status} (access restricted).`],
        finalUrl: validated.url.toString(),
      };
    }

    return {
      verdict: 'unreachable',
      httpStatus: response.status > 0 ? response.status : null,
      reasons: [`URL responded HTTP ${response.status || 'error'}.`],
      finalUrl: validated.url.toString(),
    };
  }

  return {
    verdict: 'unreachable',
    httpStatus: lastStatus,
    reasons: ['Unable to verify URL reachability.'],
    finalUrl: currentUrlStr,
  };
}

import { describe, expect, it, vi } from 'vitest';
import { checkWebUrl, isPublicIp } from './ssrf';

describe('isPublicIp', () => {
  it('accepts public IPv4 and IPv6 addresses', () => {
    expect(isPublicIp('93.184.216.34')).toBe(true);
    expect(isPublicIp('1.1.1.1')).toBe(true);
    expect(isPublicIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(true);
  });

  it('rejects private, loopback, link-local, metadata, and reserved IPv4', () => {
    expect(isPublicIp('0.0.0.0')).toBe(false);
    expect(isPublicIp('10.0.0.1')).toBe(false);
    expect(isPublicIp('100.64.0.1')).toBe(false);
    expect(isPublicIp('127.0.0.1')).toBe(false);
    expect(isPublicIp('169.254.169.254')).toBe(false);
    expect(isPublicIp('172.16.0.1')).toBe(false);
    expect(isPublicIp('192.0.0.1')).toBe(false);
    expect(isPublicIp('192.0.2.1')).toBe(false);
    expect(isPublicIp('192.168.1.1')).toBe(false);
    expect(isPublicIp('198.18.0.1')).toBe(false);
    expect(isPublicIp('198.51.100.1')).toBe(false);
    expect(isPublicIp('203.0.113.1')).toBe(false);
    expect(isPublicIp('224.0.0.1')).toBe(false);
    expect(isPublicIp('240.0.0.1')).toBe(false);
  });

  it('rejects bracketed, loopback, mapped, ULA, link-local, and transition IPv6', () => {
    expect(isPublicIp('::')).toBe(false);
    expect(isPublicIp('[::1]')).toBe(false);
    expect(isPublicIp('::1')).toBe(false);
    expect(isPublicIp('[::ffff:127.0.0.1]')).toBe(false);
    expect(isPublicIp('::ffff:169.254.169.254')).toBe(false);
    expect(isPublicIp('[fd00:ec2::254]')).toBe(false);
    expect(isPublicIp('fe80::1')).toBe(false);
    expect(isPublicIp('ff02::1')).toBe(false);
    expect(isPublicIp('2001:db8::1')).toBe(false);
    expect(isPublicIp('100::1')).toBe(false);
    // Transition prefixes rejected outright
    expect(isPublicIp('64:ff9b::a9fe:a9fe')).toBe(false);
    expect(isPublicIp('64:ff9b:1::1')).toBe(false);
    expect(isPublicIp('2002:0a00:0001::1')).toBe(false);
    expect(isPublicIp('2001::1')).toBe(false);
  });

  it('rejects invalid strings', () => {
    expect(isPublicIp('not-an-ip')).toBe(false);
    expect(isPublicIp('')).toBe(false);
  });
});

describe('checkWebUrl', () => {
  it('blocks non-https, userinfo, non-443 ports, and forbidden hostnames', async () => {
    const blockedUrls = [
      'http://example.com',
      'https://user:pass@example.com',
      'https://example.com:8443',
      'https://localhost',
      'https://sub.localhost',
      'https://service.local',
      'https://db.internal',
      'https://metadata.google.internal',
      'https://metadata',
      'https://instance-data',
      'https://intranet',
      'https://127.0.0.1',
      'https://10.0.0.5',
      'https://169.254.169.254/latest/meta-data/',
      'https://[::1]',
      'https://[::ffff:127.0.0.1]',
      'https://[fd00:ec2::254]',
      'https://[64:ff9b::a9fe:a9fe]',
      'https://[64:ff9b:1::1]',
      'https://[2002:0a00:0001::1]',
      'https://[2001::1]',
    ];

    const probe = vi.fn();
    for (const url of blockedUrls) {
      const res = await checkWebUrl(url, { probe });
      expect(res.verdict, `expected blocked for ${url}`).toBe('blocked');
    }
    expect(probe).not.toHaveBeenCalled();
  });

  it('accepts a public IP via mocked DNS lookup and HEAD 200', async () => {
    const probe = vi.fn().mockResolvedValue({ status: 200, location: null });
    const lookupAll = vi.fn().mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);

    const res = await checkWebUrl('https://portfolio.example-builder.dev', {
      lookupAll,
      probe,
    });

    expect(res.verdict).toBe('reachable');
    expect(res.httpStatus).toBe(200);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe.mock.calls[0]?.[0]?.method).toBe('HEAD');
  });

  it('blocks when DNS returns any private address alongside a public one', async () => {
    const probe = vi.fn();
    const lookupAll = vi.fn().mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.2', family: 4 },
    ]);

    const res = await checkWebUrl('https://dual-dns.example.org', { lookupAll, probe });
    expect(res.verdict).toBe('blocked');
    expect(probe).not.toHaveBeenCalled();
  });

  it('blocks a redirect to a private IP or http downgrade', async () => {
    const lookupAll = vi.fn(async (host: string) => {
      if (host === 'public.example.org') {
        return [{ address: '93.184.216.34', family: 4 as const }];
      }
      if (host === 'rebind.example.org') {
        return [{ address: '169.254.169.254', family: 4 as const }];
      }
      return [{ address: '93.184.216.34', family: 4 as const }];
    });

    const probePrivate = vi
      .fn()
      .mockResolvedValueOnce({ status: 302, location: 'https://rebind.example.org/secret' });
    const privateRedirect = await checkWebUrl('https://public.example.org/go', {
      lookupAll,
      probe: probePrivate,
    });
    expect(privateRedirect.verdict).toBe('blocked');

    const probeDowngrade = vi
      .fn()
      .mockResolvedValueOnce({ status: 301, location: 'http://public.example.org/plain' });
    const downgradeRedirect = await checkWebUrl('https://public.example.org/go', {
      lookupAll,
      probe: probeDowngrade,
    });
    expect(downgradeRedirect.verdict).toBe('blocked');
  });

  it('falls back to ranged GET on HEAD 405 and returns unverified_reachable on 403', async () => {
    const lookupAll = vi.fn().mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    const probeOk = vi
      .fn()
      .mockResolvedValueOnce({ status: 405, location: null })
      .mockResolvedValueOnce({ status: 206, location: null });

    const resOk = await checkWebUrl('https://builder.example.org', {
      lookupAll,
      probe: probeOk,
    });
    expect(resOk.verdict).toBe('reachable');
    expect(resOk.httpStatus).toBe(206);
    expect(probeOk).toHaveBeenCalledTimes(2);
    expect(probeOk.mock.calls[1]?.[0]?.method).toBe('GET');
    expect(probeOk.mock.calls[1]?.[0]?.headers?.Range).toBe('bytes=0-0');

    const probe403 = vi
      .fn()
      .mockResolvedValueOnce({ status: 403, location: null });
    const res403 = await checkWebUrl('https://guarded.example.org', {
      lookupAll,
      probe: probe403,
    });
    expect(res403.verdict).toBe('unverified_reachable');
  });
});

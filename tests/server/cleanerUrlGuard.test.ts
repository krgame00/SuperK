// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  getAllowedCleanerHosts,
  validateRemoteCleanerUrl,
} from "@/lib/server/cleanerUrlGuard";

const publicLookup = async () => [{ address: "104.21.10.20", family: 4 }];
const privateLookup = async () => [{ address: "10.0.0.5", family: 4 }];
const metadataLookup = async () => [{ address: "169.254.169.254", family: 4 }];
const loopbackLookup = async () => [{ address: "127.0.0.1", family: 4 }];

describe("validateRemoteCleanerUrl (SSRF & Colab tunnel guard)", () => {
  it("allows valid HTTPS Colab/Cloudflare tunnel URLs resolving to public IPs", async () => {
    const result = await validateRemoteCleanerUrl("https://manga-gpu.trycloudflare.com/", {
      cloudMode: true,
      lookupImpl: publicLookup,
    });
    expect(result).toEqual({
      ok: true,
      baseUrl: "https://manga-gpu.trycloudflare.com",
      hostname: "manga-gpu.trycloudflare.com",
      resolvedIps: ["104.21.10.20"],
    });
  });

  it("rejects plain http:// for remote non-loopback hosts unless explicitly allowlisted", async () => {
    const rejected = await validateRemoteCleanerUrl("http://manga-gpu.trycloudflare.com", {
      cloudMode: false,
      lookupImpl: publicLookup,
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.code).toBe("HTTPS_REQUIRED");

    const allowed = await validateRemoteCleanerUrl("http://192.168.1.50:8765", {
      cloudMode: false,
      allowedHosts: getAllowedCleanerHosts("192.168.1.50"),
    });
    expect(allowed.ok).toBe(true);
  });

  it("blocks embedded credentials, unsupported protocols, and query/hash fragments", async () => {
    const creds = await validateRemoteCleanerUrl("https://user:pass@manga-gpu.trycloudflare.com", {
      lookupImpl: publicLookup,
    });
    expect(creds.ok).toBe(false);
    if (!creds.ok) expect(creds.code).toBe("EMBEDDED_CREDENTIALS");

    const proto = await validateRemoteCleanerUrl("file:///etc/passwd");
    expect(proto.ok).toBe(false);
    if (!proto.ok) expect(proto.code).toBe("UNSUPPORTED_PROTOCOL");

    const query = await validateRemoteCleanerUrl("https://manga-gpu.trycloudflare.com/?a=1", {
      lookupImpl: publicLookup,
    });
    expect(query.ok).toBe(false);
    if (!query.ok) expect(query.code).toBe("INVALID_URL");
  });

  it("allows loopback in local mode and rejects loopback in cloud mode", async () => {
    const localOk = await validateRemoteCleanerUrl("http://127.0.0.1:8765/", {
      cloudMode: false,
    });
    expect(localOk.ok).toBe(true);
    if (localOk.ok) expect(localOk.baseUrl).toBe("http://127.0.0.1:8765");

    const localhostOk = await validateRemoteCleanerUrl("http://localhost:8765", {
      cloudMode: false,
      lookupImpl: loopbackLookup,
    });
    expect(localhostOk.ok).toBe(true);

    const cloudBlocked = await validateRemoteCleanerUrl("http://127.0.0.1:8765", {
      cloudMode: true,
    });
    expect(cloudBlocked.ok).toBe(false);
    if (!cloudBlocked.ok) expect(cloudBlocked.code).toBe("CLOUD_MODE_DISABLED");
  });

  it("blocks private IPs, cloud metadata, and DNS rebinding to internal addresses", async () => {
    const privateDns = await validateRemoteCleanerUrl("https://rebind.evil.example", {
      cloudMode: false,
      lookupImpl: privateLookup,
    });
    expect(privateDns.ok).toBe(false);
    if (!privateDns.ok) expect(privateDns.code).toBe("BLOCKED_IP");

    const metadataDns = await validateRemoteCleanerUrl("https://meta.evil.example", {
      cloudMode: false,
      allowedHosts: new Set(["meta.evil.example"]),
      lookupImpl: metadataLookup,
    });
    expect(metadataDns.ok).toBe(false);
    if (!metadataDns.ok) expect(metadataDns.code).toBe("BLOCKED_IP");

    const metadataIp = await validateRemoteCleanerUrl("http://169.254.169.254", {
      cloudMode: false,
      allowedHosts: new Set(["169.254.169.254"]),
    });
    expect(metadataIp.ok).toBe(false);
    if (!metadataIp.ok) expect(metadataIp.code).toBe("BLOCKED_IP");

    const mappedIpv6 = await validateRemoteCleanerUrl("https://[::ffff:10.0.0.1]:8765", {
      cloudMode: false,
    });
    expect(mappedIpv6.ok).toBe(false);
    if (!mappedIpv6.ok) expect(mappedIpv6.code).toBe("BLOCKED_IP");
  });
});

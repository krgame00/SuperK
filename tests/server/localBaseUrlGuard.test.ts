// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getAllowedLocalHosts,
  getPreAllowedPublicPresetHosts,
  isBlockedNonLoopbackIp,
  isLoopbackIp,
  validateLocalBaseUrl,
} from "@/lib/server/localBaseUrlGuard";
import { OPENAI_COMPATIBLE_PRESETS } from "@/lib/translation/modelPreference";

const buildUrl = (scheme: string, host: string, path = "/v1") => `${scheme}://${host}${path}`;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("localBaseUrlGuard helpers", () => {
  it("classifies loopback IPs across IPv4, IPv6, and IPv4-mapped IPv6", () => {
    expect(isLoopbackIp("127.0.0.1")).toBe(true);
    expect(isLoopbackIp("127.0.0.42")).toBe(true);
    expect(isLoopbackIp("::1")).toBe(true);
    expect(isLoopbackIp("[::1]")).toBe(true);
    expect(isLoopbackIp("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopbackIp("::ffff:7f00:0001")).toBe(true);

    expect(isLoopbackIp("169.254.169.254")).toBe(false);
    expect(isLoopbackIp("192.168.1.20")).toBe(false);
    expect(isLoopbackIp("8.8.8.8")).toBe(false);
  });

  it("blocks private, link-local, metadata, unspecified, multicast, and mapped IPv6 ranges", () => {
    const blocked = [
      "0.0.0.0",
      "10.0.0.1",
      "100.64.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "192.168.1.1",
      "224.0.0.1",
      "240.0.0.1",
      "255.255.255.255",
      "::",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "ff02::1",
      "::ffff:169.254.169.254",
      "::ffff:a9fe:a9fe",
      "::ffff:10.0.0.5",
      "::ffff:192.168.1.1",
    ];
    for (const ip of blocked) {
      expect(isBlockedNonLoopbackIp(ip), `expected ${ip} to be blocked`).toBe(true);
    }

    expect(isBlockedNonLoopbackIp("127.0.0.1")).toBe(false);
    expect(isBlockedNonLoopbackIp("::1")).toBe(false);
    expect(isBlockedNonLoopbackIp("93.184.216.34")).toBe(false);
    expect(isBlockedNonLoopbackIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
  });

  it("derives the 4 public HTTPS preset hosts from OPENAI_COMPATIBLE_PRESETS", () => {
    const hosts = getPreAllowedPublicPresetHosts();
    const expectedHttpsPresets = OPENAI_COMPATIBLE_PRESETS
      .map((preset) => new URL(preset.baseUrl))
      .filter((parsed) => parsed.protocol === "https:")
      .map((parsed) => parsed.hostname.toLowerCase());
    expect(expectedHttpsPresets.length).toBe(4);
    for (const host of expectedHttpsPresets) {
      expect(hosts.has(host)).toBe(true);
    }
    expect(hosts.has("127.0.0.1")).toBe(false);
  });

  it("parses SUPERK_ALLOWED_LOCAL_HOSTS safely", () => {
    const hosts = getAllowedLocalHosts(`192.168.1.20, ${buildUrl("http", "ollama.lan:11434")}  [::1]`);
    expect(hosts.has("192.168.1.20")).toBe(true);
    expect(hosts.has("ollama.lan")).toBe(true);
    expect(hosts.has("::1")).toBe(true);
  });
});

describe("validateLocalBaseUrl SSRF protection", () => {
  it("blocks cloud metadata and decimal/hex/octal/IPv6-mapped IP encoding bypasses", async () => {
    const bypassUrls = [
      buildUrl("http", "169.254.169.254", "/latest/meta-data/"),
      buildUrl("http", "metadata.google.internal", "/computeMetadata/v1/"),
      buildUrl("http", "[::ffff:169.254.169.254]"),
      buildUrl("http", "[::ffff:a9fe:a9fe]"),
      buildUrl("http", "2852039166"), // decimal 169.254.169.254
      buildUrl("http", "0xa9fea9fe"), // hex 169.254.169.254
      buildUrl("http", "0251.0376.0251.0376"), // octal 169.254.169.254
    ];
    for (const url of bypassUrls) {
      const result = await validateLocalBaseUrl(url);
      expect(result.ok, `expected ${url} to be rejected`).toBe(false);
      if (!result.ok) {
        expect(["BLOCKED_IP", "HOST_NOT_ALLOWED"]).toContain(result.code);
      }
    }
  });

  it("blocks private and special IP ranges by default", async () => {
    const privateUrls = [
      buildUrl("http", "10.0.0.1:11434"),
      buildUrl("http", "172.16.0.1:11434"),
      buildUrl("http", "192.168.1.1:11434"),
      buildUrl("http", "100.64.0.1:11434"),
      buildUrl("http", "0.0.0.0:11434"),
      buildUrl("http", "[fc00::1]:11434"),
      buildUrl("http", "[fe80::1]:11434"),
    ];
    for (const url of privateUrls) {
      const result = await validateLocalBaseUrl(url);
      expect(result.ok, `expected ${url} to be rejected`).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("BLOCKED_IP");
      }
    }
  });

  it("blocks URL parser traps (embedded credentials and non-HTTP protocols)", async () => {
    const trapCreds = await validateLocalBaseUrl(buildUrl("http", "127.0.0.1@169.254.169.254"));
    expect(trapCreds).toMatchObject({ ok: false, code: "EMBEDDED_CREDENTIALS" });

    const userPass = await validateLocalBaseUrl(buildUrl("http", "user:pass@127.0.0.1:11434"));
    expect(userPass).toMatchObject({ ok: false, code: "EMBEDDED_CREDENTIALS" });

    const fileUrl = await validateLocalBaseUrl("file:///etc/passwd");
    expect(fileUrl).toMatchObject({ ok: false, code: "UNSUPPORTED_PROTOCOL" });

    const ftpUrl = await validateLocalBaseUrl(buildUrl("ftp", "127.0.0.1"));
    expect(ftpUrl).toMatchObject({ ok: false, code: "UNSUPPORTED_PROTOCOL" });
  });

  it("rejects DNS rebinding to metadata, private, loopback, or mixed [public, private] IPs", async () => {
    const openRouterPreset = OPENAI_COMPATIBLE_PRESETS.find((p) => p.id === "openrouter")!;
    const groqPreset = OPENAI_COMPATIBLE_PRESETS.find((p) => p.id === "groq")!;
    const mistralPreset = OPENAI_COMPATIBLE_PRESETS.find((p) => p.id === "mistral")!;

    const rebindToMeta = await validateLocalBaseUrl(openRouterPreset.baseUrl, {
      lookupImpl: async () => [{ address: "169.254.169.254", family: 4 }],
    });
    expect(rebindToMeta).toMatchObject({ ok: false, code: "BLOCKED_IP" });

    const rebindMixed = await validateLocalBaseUrl(groqPreset.baseUrl, {
      lookupImpl: async () => [
        { address: "104.18.32.47", family: 4 },
        { address: "10.0.0.8", family: 4 },
      ],
    });
    expect(rebindMixed).toMatchObject({ ok: false, code: "BLOCKED_IP" });

    const rebindToLoopback = await validateLocalBaseUrl(mistralPreset.baseUrl, {
      lookupImpl: async () => [{ address: "127.0.0.1", family: 4 }],
    });
    expect(rebindToLoopback).toMatchObject({ ok: false, code: "BLOCKED_IP" });

    const localhostRebind = await validateLocalBaseUrl(buildUrl("http", "localhost:11434"), {
      lookupImpl: async () => [{ address: "169.254.169.254", family: 4 }],
    });
    expect(localhostRebind).toMatchObject({ ok: false, code: "BLOCKED_IP" });
  });

  it("allows legitimate loopback engines in local mode and blocks them in Cloud Mode", async () => {
    const ollama = await validateLocalBaseUrl(buildUrl("http", "127.0.0.1:11434"));
    expect(ollama).toMatchObject({
      ok: true,
      baseUrl: buildUrl("http", "127.0.0.1:11434"),
      hostname: "127.0.0.1",
      resolvedIps: ["127.0.0.1"],
    });

    const lmstudio = await validateLocalBaseUrl(buildUrl("http", "localhost:1234"), {
      lookupImpl: async () => [{ address: "127.0.0.1", family: 4 }],
    });
    expect(lmstudio).toMatchObject({
      ok: true,
      baseUrl: buildUrl("http", "localhost:1234"),
      hostname: "localhost",
    });

    const ipv6Loopback = await validateLocalBaseUrl(buildUrl("http", "[::1]:8000"));
    expect(ipv6Loopback).toMatchObject({
      ok: true,
      baseUrl: buildUrl("http", "[::1]:8000"),
      hostname: "::1",
    });

    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    const cloudBlocked = await validateLocalBaseUrl(buildUrl("http", "127.0.0.1:11434"));
    expect(cloudBlocked).toMatchObject({ ok: false, code: "CLOUD_MODE_DISABLED" });
  });

  it("supports opt-in SUPERK_ALLOWED_LOCAL_HOSTS only for the specified host", async () => {
    vi.stubEnv("SUPERK_ALLOWED_LOCAL_HOSTS", "192.168.1.20");

    const allowed = await validateLocalBaseUrl(buildUrl("http", "192.168.1.20:8080", "/llama"));
    expect(allowed).toMatchObject({
      ok: true,
      baseUrl: buildUrl("http", "192.168.1.20:8080", "/llama/v1"),
      hostname: "192.168.1.20",
    });

    const notAllowed = await validateLocalBaseUrl(buildUrl("http", "192.168.1.21:8080", "/llama"));
    expect(notAllowed).toMatchObject({ ok: false, code: "BLOCKED_IP" });
  });

  it("pre-allows only exact HTTPS public presets (both local and Cloud Mode) and rejects HTTP or subdomains", async () => {
    const publicLookup = async () => [{ address: "104.18.2.115", family: 4 }];
    const openRouterPreset = OPENAI_COMPATIBLE_PRESETS.find((p) => p.id === "openrouter")!;
    const nvidiaPreset = OPENAI_COMPATIBLE_PRESETS.find((p) => p.id === "nvidia")!;
    const openRouterHost = new URL(openRouterPreset.baseUrl).hostname;

    const okLocal = await validateLocalBaseUrl(openRouterPreset.baseUrl, {
      lookupImpl: publicLookup,
    });
    expect(okLocal).toMatchObject({
      ok: true,
      baseUrl: openRouterPreset.baseUrl,
      hostname: openRouterHost,
    });

    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    const okCloud = await validateLocalBaseUrl(nvidiaPreset.baseUrl, {
      lookupImpl: publicLookup,
    });
    expect(okCloud).toMatchObject({
      ok: true,
      baseUrl: nvidiaPreset.baseUrl,
      hostname: new URL(nvidiaPreset.baseUrl).hostname,
    });

    const httpPreset = await validateLocalBaseUrl(buildUrl("http", openRouterHost, "/api/v1"), {
      lookupImpl: publicLookup,
    });
    expect(httpPreset).toMatchObject({ ok: false, code: "HOST_NOT_ALLOWED" });

    const subdomainPreset = await validateLocalBaseUrl(
      buildUrl("https", `evil.${openRouterHost}`, "/api/v1"),
      { lookupImpl: publicLookup },
    );
    expect(subdomainPreset).toMatchObject({ ok: false, code: "HOST_NOT_ALLOWED" });
  });

  it("allows explicitly allowlisted LAN hostnames while still blocking cloud metadata IPs", async () => {
    const allowedLan = await validateLocalBaseUrl(buildUrl("http", "lan-ollama.internal:11434"), {
      cloudMode: false,
      allowedHosts: new Set(["lan-ollama.internal"]),
      lookupImpl: async () => [{ address: "192.168.1.20", family: 4 }],
    });
    expect(allowedLan).toMatchObject({
      ok: true,
      baseUrl: buildUrl("http", "lan-ollama.internal:11434"),
      hostname: "lan-ollama.internal",
      resolvedIps: ["192.168.1.20"],
    });

    const allowedMetaRebind = await validateLocalBaseUrl(buildUrl("http", "lan-ollama.internal:11434"), {
      cloudMode: false,
      allowedHosts: new Set(["lan-ollama.internal"]),
      lookupImpl: async () => [{ address: "169.254.169.254", family: 4 }],
    });
    expect(allowedMetaRebind).toMatchObject({ ok: false, code: "BLOCKED_IP" });
  });
});

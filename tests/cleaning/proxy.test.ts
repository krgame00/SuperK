import { beforeEach, expect, test, vi } from "vitest";

import { getOrCreatePairingToken } from "@/lib/server/pairing";
import {
  GET,
  MAX_PROXY_BODY_BYTES,
  POST,
} from "@/src/app/api/clean/[...path]/handler";

beforeEach(() => {
  vi.restoreAllMocks();
  delete process.env.SUPERK_CLEANER_URL;
});

test("rejects an external multipart request before invoking the cleaner", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ ok: true }));
  const response = await POST(new Request("http://localhost/api/clean/v1/jobs", {
    method: "POST", headers: { origin: "https://external.invalid", "content-type": "multipart/form-data; boundary=audit" }, body: "--audit--",
  }), { params: Promise.resolve({ path: ["v1", "jobs"] }) });
  expect(response.status).toBe(403);
  expect(fetchMock).not.toHaveBeenCalled();
});

test.each(["http://localhost:3000", "http://127.0.0.1:3000"])("accepts a local cleaner origin: %s", async (origin) => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ ok: true }));
  const response = await POST(new Request("http://localhost/api/clean/v1/jobs", {
    method: "POST", headers: { origin }, body: "test",
  }), { params: Promise.resolve({ path: ["v1", "jobs"] }) });
  expect(response.status).toBe(200);
  expect(fetchMock).toHaveBeenCalledOnce();
});

test("requires a valid pairing token for chrome-extension cleaner origins (FND-02)", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ ok: true }));
  const unpaired = await POST(new Request("http://localhost/api/clean/v1/jobs", {
    method: "POST", headers: { origin: "chrome-extension://test-extension" }, body: "test",
  }), { params: Promise.resolve({ path: ["v1", "jobs"] }) });
  expect(unpaired.status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();

  const token = getOrCreatePairingToken();
  const paired = await POST(new Request("http://localhost/api/clean/v1/jobs", {
    method: "POST",
    headers: {
      origin: "chrome-extension://test-extension",
      "x-superk-pairing-token": token,
    },
    body: "test",
  }), { params: Promise.resolve({ path: ["v1", "jobs"] }) });
  expect(paired.status).toBe(200);
  expect(fetchMock).toHaveBeenCalledOnce();
});

test.each(["null", "file://localhost", "http://localhost.evil.invalid", "invalid-origin"])("rejects an untrusted cleaner origin: %s", async (origin) => {
  const fetchMock = vi.spyOn(globalThis, "fetch");
  const response = await POST(new Request("http://localhost/api/clean/v1/jobs", { method: "POST", headers: { origin } }), { params: Promise.resolve({ path: ["v1", "jobs"] }) });
  expect(response.status).toBe(403);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("GET forwards path and query to the local cleaner", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response("png", {
      status: 200,
      headers: { "content-type": "image/png" },
    }),
  );
  const response = await GET(
    new Request("http://localhost/api/clean/v1/jobs/job-1?fresh=1"),
    { params: Promise.resolve({ path: ["v1", "jobs", "job-1"] }) },
  );
  expect(fetchMock.mock.calls[0][0]).toBe(
    "http://127.0.0.1:8765/v1/jobs/job-1?fresh=1",
  );
  expect(response.headers.get("cache-control")).toBe("no-store");
});

test("rejects dot-segment paths instead of forwarding them", async () => {
  const response = await GET(
    new Request("http://localhost/api/clean/v1/%2e%2e/admin"),
    { params: Promise.resolve({ path: ["v1", "..", "admin"] }) },
  );
  expect(response.status).toBe(400);
});

test("rejects paths outside the /v1 scope", async () => {
  const response = await GET(
    new Request("http://localhost/api/clean/admin/health"),
    { params: Promise.resolve({ path: ["admin", "health"] }) },
  );
  expect(response.status).toBe(400);
});

test("POST forwards the original multipart bytes and content type", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json(
      { job_id: "job-1", status: "queued", stage: "queued" },
      { status: 202 },
    ),
  );
  const request = new Request("http://localhost/api/clean/v1/jobs", {
    method: "POST",
    body: new Uint8Array([1, 2, 3]),
    headers: { "content-type": "multipart/form-data; boundary=test" },
  });
  const response = await POST(request, {
    params: Promise.resolve({ path: ["v1", "jobs"] }),
  });
  const options = fetchMock.mock.calls[0][1];
  expect(new Uint8Array(options?.body as ArrayBuffer)).toEqual(
    new Uint8Array([1, 2, 3]),
  );
  expect((options?.headers as Headers).get("content-type")).toContain(
    "boundary=test",
  );
  expect(response.status).toBe(202);
});

test("POST rejects bodies over 80 MB before contacting the cleaner", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch");
  const request = new Request("http://localhost/api/clean/v1/jobs", {
    method: "POST",
    body: new Uint8Array([1]),
    headers: {
      "content-length": String(MAX_PROXY_BODY_BYTES + 1),
      "content-type": "multipart/form-data; boundary=test",
    },
  });
  const response = await POST(request, {
    params: Promise.resolve({ path: ["v1", "jobs"] }),
  });
  expect(response.status).toBe(413);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("strips upstream content-encoding and content-length after fetch decompression", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ job_id: "job-zstd", status: "queued" }), {
      status: 202,
      headers: {
        "content-type": "application/json",
        "content-encoding": "zstd",
        "content-length": "12",
      },
    }),
  );
  const response = await POST(
    new Request("http://localhost/api/clean/v1/jobs", {
      method: "POST",
      body: new Uint8Array([1, 2, 3]),
      headers: { "content-type": "multipart/form-data; boundary=test" },
    }),
    { params: Promise.resolve({ path: ["v1", "jobs"] }) },
  );
  expect(response.status).toBe(202);
  expect(response.headers.get("content-encoding")).toBeNull();
  expect(response.headers.get("content-length")).toBeNull();
  expect(await response.json()).toEqual({ job_id: "job-zstd", status: "queued" });
});

test("forwards validated x-superk-cleaner-url and client secret without leaking server secret", async () => {
  process.env.SUPERK_CLEANER_SECRET = "server-modal-secret";
  const dns = await import("node:dns/promises");
  vi.spyOn(dns.default, "lookup").mockResolvedValue([
    { address: "104.21.10.20", family: 4 },
  ] as never);
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ loaded: false, gpu_available: true, torch_cuda: true }),
  );

  try {
    // 1. Custom URL with its own secret forwards ONLY the client secret
    const resWithSecret = await GET(
      new Request("http://localhost/api/clean/v1/models/status", {
        headers: {
          "x-superk-cleaner-url": "https://demo-colab.trycloudflare.com/",
          "x-superk-cleaner-secret": "colab-session-secret",
        },
      }),
      { params: Promise.resolve({ path: ["v1", "models", "status"] }) },
    );
    expect(resWithSecret.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://demo-colab.trycloudflare.com/v1/models/status",
    );
    const callInit = fetchMock.mock.calls[0][1];
    expect(callInit?.redirect).toBe("error");
    const forwardedHeaders = callInit?.headers as Headers;
    expect(forwardedHeaders.get("x-superk-cleaner-secret")).toBe("colab-session-secret");
    expect(forwardedHeaders.get("ngrok-skip-browser-warning")).toBe("1");

    // 2. Custom URL WITHOUT client secret must NEVER leak server SUPERK_CLEANER_SECRET
    const resNoSecret = await GET(
      new Request("http://localhost/api/clean/v1/models/status", {
        headers: {
          "x-superk-cleaner-url": "https://demo-colab.trycloudflare.com",
        },
      }),
      { params: Promise.resolve({ path: ["v1", "models", "status"] }) },
    );
    expect(resNoSecret.status).toBe(200);
    const secondHeaders = fetchMock.mock.calls[1][1]?.headers as Headers;
    expect(secondHeaders.get("x-superk-cleaner-secret")).toBeNull();
  } finally {
    delete process.env.SUPERK_CLEANER_SECRET;
  }
});

test("rejects SSRF / blocked x-superk-cleaner-url with HTTP 400 before calling fetch", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch");
  const response = await GET(
    new Request("http://localhost/api/clean/v1/models/status", {
      headers: {
        "x-superk-cleaner-url": "http://169.254.169.254",
      },
    }),
    { params: Promise.resolve({ path: ["v1", "models", "status"] }) },
  );
  expect(response.status).toBe(400);
  expect(fetchMock).not.toHaveBeenCalled();
  const body = (await response.json()) as { code?: string };
  expect(body.code).toBe("HTTPS_REQUIRED");
});

test("falls back to default cleaner on HTTP 530 and network error only when x-superk-cleaner-fallback: 1 is set", async () => {
  process.env.SUPERK_CLEANER_SECRET = "server-default-secret";
  const dns = await import("node:dns/promises");
  vi.spyOn(dns.default, "lookup").mockResolvedValue([
    { address: "104.21.10.20", family: 4 },
  ] as never);

  try {
    // 1. Without opt-in header, HTTP 530 returns directly without fallback
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Tunnel offline", { status: 530 }),
    );
    const noFallbackRes = await POST(
      new Request("http://localhost/api/clean/v1/jobs", {
        method: "POST",
        body: new Uint8Array([9, 8, 7]),
        headers: {
          "content-type": "multipart/form-data; boundary=test",
          "x-superk-cleaner-url": "https://offline-colab.trycloudflare.com",
          "x-superk-cleaner-secret": "colab-secret",
        },
      }),
      { params: Promise.resolve({ path: ["v1", "jobs"] }) },
    );
    expect(noFallbackRes.status).toBe(530);
    expect(noFallbackRes.headers.get("x-superk-cleaner-fallback-used")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 2. With x-superk-cleaner-fallback: 1, HTTP 530 falls back to default cleaner with server secret ONLY
    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(new Response("Tunnel offline", { status: 530 }))
      .mockResolvedValueOnce(
        Response.json({ job_id: "fallback-job", status: "queued" }, { status: 202 }),
      );

    const fallbackRes = await POST(
      new Request("http://localhost/api/clean/v1/jobs", {
        method: "POST",
        body: new Uint8Array([4, 5, 6]),
        headers: {
          "content-type": "multipart/form-data; boundary=test",
          "x-superk-cleaner-url": "https://offline-colab.trycloudflare.com",
          "x-superk-cleaner-secret": "colab-secret",
          "x-superk-cleaner-fallback": "1",
        },
      }),
      { params: Promise.resolve({ path: ["v1", "jobs"] }) },
    );
    expect(fallbackRes.status).toBe(202);
    expect(fallbackRes.headers.get("x-superk-cleaner-fallback-used")).toBe("1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe("https://offline-colab.trycloudflare.com/v1/jobs");
    expect(fetchMock.mock.calls[1][0]).toBe("http://127.0.0.1:8765/v1/jobs");
    const fallbackHeaders = fetchMock.mock.calls[1][1]?.headers as Headers;
    expect(fallbackHeaders.get("x-superk-cleaner-secret")).toBe("server-default-secret");

    // 3. With x-superk-cleaner-fallback: 1, network error also falls back to default cleaner
    fetchMock.mockReset();
    fetchMock
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(
        Response.json({ job_id: "fallback-net-job", status: "queued" }, { status: 202 }),
      );

    const netFallbackRes = await POST(
      new Request("http://localhost/api/clean/v1/jobs", {
        method: "POST",
        body: new Uint8Array([1, 2]),
        headers: {
          "content-type": "multipart/form-data; boundary=test",
          "x-superk-cleaner-url": "https://dead-colab.trycloudflare.com",
          "x-superk-cleaner-fallback": "1",
        },
      }),
      { params: Promise.resolve({ path: ["v1", "jobs"] }) },
    );
    expect(netFallbackRes.status).toBe(202);
    expect(netFallbackRes.headers.get("x-superk-cleaner-fallback-used")).toBe("1");
    expect(fetchMock.mock.calls[1][0]).toBe("http://127.0.0.1:8765/v1/jobs");
  } finally {
    delete process.env.SUPERK_CLEANER_SECRET;
  }
});

test("resolveProxyUpstreamTimeoutMs caps cleaner proxy timeout to 55s in Cloud Mode (RA2-F06)", async () => {
  const { resolveProxyUpstreamTimeoutMs } = await import("@/src/app/api/clean/[...path]/handler");
  const prev = process.env.SUPERK_DEPLOY_MODE;
  try {
    delete process.env.SUPERK_DEPLOY_MODE;
    expect(resolveProxyUpstreamTimeoutMs()).toBe(120_000);

    process.env.SUPERK_DEPLOY_MODE = "cloud";
    expect(resolveProxyUpstreamTimeoutMs()).toBe(55_000);
    expect(resolveProxyUpstreamTimeoutMs()).toBeLessThan(60_000);
  } finally {
    if (prev === undefined) delete process.env.SUPERK_DEPLOY_MODE;
    else process.env.SUPERK_DEPLOY_MODE = prev;
  }
});

import { describe, it, expect, beforeEach } from "vitest";
import { GET, DELETE } from "@/src/app/api/system/logs/route";
import { clearServerLogs, readRecentServerLogs, writeServerLog } from "@/lib/logger/serverLogger";

describe("/api/system/logs route", () => {
  beforeEach(() => {
    clearServerLogs();
  });

  it("GET returns empty entries initially with server health info", async () => {
    const res = await GET(new Request("http://localhost:3000/api/system/logs"));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.entries).toEqual([]);
    expect(data.serverTime).toBeDefined();
    expect(typeof data.ocrHealthy).toBe("boolean");
  });

  it("DELETE clears server logs", async () => {
    writeServerLog({ level: "info", category: "ui", message: "Hello", source: "server" });
    expect(readRecentServerLogs()).toHaveLength(1);

    const deleteRes = await DELETE(
      new Request("http://localhost:3000/api/system/logs", { method: "DELETE" }),
    );
    expect(deleteRes.status).toBe(200);
    expect(readRecentServerLogs()).toHaveLength(0);
  });
});

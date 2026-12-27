import net from "net";
import { describe, expect, it } from "vitest";
import { getPlatformPipePath, VNPipeServer } from "@/lib/vn/pipeServer";
import { type TextFrame } from "@/lib/vn/types";

describe("Visual Novel IPC Pipe Server (Blueprint Module 4)", () => {
  it("generates correct platform IPC pipe path", () => {
    const pipePath = getPlatformPipePath("test_pipe");
    if (process.platform === "win32") {
      expect(pipePath).toBe("\\\\.\\pipe\\test_pipe");
    } else {
      expect(pipePath).toContain("test_pipe.sock");
    }
  });

  it("receives and debounces structured TextFrame stream over IPC socket", async () => {
    const receivedFrames: TextFrame[] = [];
    const pipeName = `superk_test_pipe_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    const server = new VNPipeServer({
      pipeName,
      stabilityThresholdMs: 60,
      onDialogueReady: (frame) => {
        receivedFrames.push(frame);
      },
    });

    const activePipePath = await server.start();
    expect(activePipePath).toBeTruthy();

    // Connect client socket mimicking Injected Hook DLL
    const client = net.createConnection(activePipePath);
    await new Promise<void>((resolve) => client.once("connect", () => resolve()));

    // Stream typewriter frames: "ฮ" -> "ฮา" -> "ฮาโหล"
    client.write(
      JSON.stringify({
        rawText: "ฮ",
        engineType: "renpy",
        processId: 1234,
      }) + "\n",
    );

    await new Promise((r) => setTimeout(r, 20));

    client.write(
      JSON.stringify({
        rawText: "ฮา",
        engineType: "renpy",
        processId: 1234,
      }) + "\n",
    );

    await new Promise((r) => setTimeout(r, 20));

    client.write(
      JSON.stringify({
        rawText: "【桜】ฮาโหลชาวโลก",
        engineType: "renpy",
        processId: 1234,
      }) + "\n",
    );

    // Wait for stability threshold (60ms) to trigger emit
    await new Promise((r) => setTimeout(r, 120));

    expect(receivedFrames.length).toBeGreaterThanOrEqual(1);
    const lastFrame = receivedFrames[receivedFrames.length - 1];
    expect(lastFrame.rawText).toBe("ฮาโหลชาวโลก");
    expect(lastFrame.speakerName).toBe("桜");
    expect(lastFrame.engineType).toBe("renpy");
    expect(lastFrame.processId).toBe(1234);

    client.destroy();
    await server.stop();
  });

  it("handles plain string newline-delimited stream fallback", async () => {
    const receivedFrames: TextFrame[] = [];
    const pipeName = `superk_test_plain_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    const server = new VNPipeServer({
      pipeName,
      stabilityThresholdMs: 50,
      onDialogueReady: (frame) => {
        receivedFrames.push(frame);
      },
    });

    const activePipePath = await server.start();

    const client = net.createConnection(activePipePath);
    await new Promise<void>((resolve) => client.once("connect", () => resolve()));

    // Send direct plain text line
    client.write("สวัสดีจากเกม Kirikiri\n");

    await new Promise((r) => setTimeout(r, 100));

    expect(receivedFrames.length).toBeGreaterThanOrEqual(1);
    expect(receivedFrames[0].rawText).toBe("สวัสดีจากเกม Kirikiri");

    client.destroy();
    await server.stop();
  });

  it("FND-13: rejects invalid pipe names with traversal or unsupported characters", () => {
    for (const badName of ["../escape", "a/b", "a\\b", "has space", "", "x".repeat(65)]) {
      expect(() => getPlatformPipePath(badName)).toThrow(/Invalid IPC pipe name/);
    }
  });

  it("FND-13: disconnects sockets that exceed maxBufferBytes without a delimiter", async () => {
    const errors: Error[] = [];
    const pipeName = `superk_test_cap_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const server = new VNPipeServer({
      pipeName,
      maxBufferBytes: 1024,
      onError: (err) => errors.push(err),
    });

    const activePipePath = await server.start();
    const client = net.createConnection(activePipePath);
    await new Promise<void>((resolve) => client.once("connect", () => resolve()));

    const closed = new Promise<void>((resolve) => client.once("close", () => resolve()));
    client.write("A".repeat(2048));
    await closed;

    expect(errors.some((e) => e.message.includes("exceeded maximum buffer size"))).toBe(true);
    await server.stop();
  });

  it("FND-13: enforces optional authToken on incoming IPC frames", async () => {
    const receivedFrames: TextFrame[] = [];
    const pipeName = `superk_test_auth_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const server = new VNPipeServer({
      pipeName,
      stabilityThresholdMs: 40,
      authToken: "secret-vn-token",
      onDialogueReady: (frame) => receivedFrames.push(frame),
    });

    const activePipePath = await server.start();
    const client = net.createConnection(activePipePath);
    await new Promise<void>((resolve) => client.once("connect", () => resolve()));

    // Unauthorized plain text and wrong-token JSON must be dropped
    client.write("unauthenticated line\n");
    client.write(JSON.stringify({ rawText: "wrong token", token: "bad" }) + "\n");
    await new Promise((r) => setTimeout(r, 80));
    expect(receivedFrames).toHaveLength(0);

    // Valid token frame must be accepted
    client.write(JSON.stringify({ rawText: "authorized text", token: "secret-vn-token" }) + "\n");
    await new Promise((r) => setTimeout(r, 90));
    expect(receivedFrames).toHaveLength(1);
    expect(receivedFrames[0].rawText).toBe("authorized text");

    client.destroy();
    await server.stop();
  });
});

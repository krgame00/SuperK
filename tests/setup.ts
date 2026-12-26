import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";

// Node 25+ defines globalThis.localStorage as undefined/non-functional unless
// --localstorage-file is passed, which shadows jsdom's Storage in Vitest.
if (typeof globalThis.localStorage?.getItem !== "function") {
  const memoryStore = new Map<string, string>();
  const storagePolyfill: Storage = {
    get length() {
      return memoryStore.size;
    },
    clear: () => {
      memoryStore.clear();
    },
    getItem: (key: string) => memoryStore.get(String(key)) ?? null,
    key: (index: number) => Array.from(memoryStore.keys())[index] ?? null,
    removeItem: (key: string) => {
      memoryStore.delete(String(key));
    },
    setItem: (key: string, value: string) => {
      memoryStore.set(String(key), String(value));
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: storagePolyfill,
  });
  if (typeof window !== "undefined") {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      writable: true,
      value: storagePolyfill,
    });
  }
}

if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

if (typeof globalThis.ImageData === "undefined") {
  class ImageDataPolyfill {
    readonly data: Uint8ClampedArray;
    readonly width: number;
    readonly height: number;
    readonly colorSpace = "srgb";

    constructor(dataOrWidth: Uint8ClampedArray | number, widthOrHeight?: number, maybeHeight?: number) {
      if (typeof dataOrWidth === "number") {
        const width = dataOrWidth;
        const height = widthOrHeight ?? 1;
        this.width = width;
        this.height = height;
        this.data = new Uint8ClampedArray(width * height * 4);
      } else {
        this.data = dataOrWidth;
        const width = widthOrHeight ?? 1;
        this.width = width;
        if (typeof maybeHeight === "number" && dataOrWidth.length !== width * maybeHeight * 4) {
          throw new Error(`IndexSizeError: ${dataOrWidth.length} !== ${width * maybeHeight * 4}`);
        }
        this.height = maybeHeight ?? dataOrWidth.length / 4 / width;
      }
    }
  }

  Object.defineProperty(globalThis, "ImageData", {
    configurable: true,
    value: ImageDataPolyfill,
  });
}

if (typeof globalThis.Blob !== "undefined" && !globalThis.Blob.prototype.stream) {
  globalThis.Blob.prototype.stream = function () {
    return new ReadableStream({
      start: (controller) => {
        if (typeof this.arrayBuffer === "function") {
          this.arrayBuffer()
            .then((buffer) => {
              controller.enqueue(new Uint8Array(buffer));
              controller.close();
            })
            .catch((err) => controller.error(err));
        } else if (typeof this.text === "function") {
          this.text()
            .then((str) => {
              controller.enqueue(new TextEncoder().encode(str));
              controller.close();
            })
            .catch((err) => controller.error(err));
        } else {
          controller.enqueue(new Uint8Array(0));
          controller.close();
        }
      },
    });
  };
}

if (typeof globalThis.FileReader !== "undefined") {
  const originalReadAsDataURL = globalThis.FileReader.prototype.readAsDataURL;
  globalThis.FileReader.prototype.readAsDataURL = function (blob: Blob) {
    if (blob && typeof blob.arrayBuffer === "function") {
      blob
        .arrayBuffer()
        .then((buffer) => {
          const base64 = Buffer.from(buffer).toString("base64");
          const mimeType = blob.type || "application/octet-stream";
          Object.defineProperty(this, "result", {
            configurable: true,
            writable: true,
            value: `data:${mimeType};base64,${base64}`,
          });
          if (typeof this.onload === "function") {
            this.onload(new ProgressEvent("load") as ProgressEvent<FileReader>);
          }
          if (typeof this.onloadend === "function") {
            this.onloadend(new ProgressEvent("loadend") as ProgressEvent<FileReader>);
          }
        })
        .catch((error) => {
          Object.defineProperty(this, "error", {
            configurable: true,
            writable: true,
            value: error,
          });
          if (typeof this.onerror === "function") {
            this.onerror(new ProgressEvent("error") as ProgressEvent<FileReader>);
          }
          if (typeof this.onloadend === "function") {
            this.onloadend(new ProgressEvent("loadend") as ProgressEvent<FileReader>);
          }
        });
      return;
    }
    return originalReadAsDataURL.call(this, blob);
  };
}

afterEach(cleanup);

// RTL's async wrappers restore the act environment to whatever it was when
// they started. A dangling waitFor from a previous test file sharing this
// worker can leave the flag false, so every test must start act-enabled or
// the first act() call logs the "testing environment is not configured"
// error and trips any console.error assertion.
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
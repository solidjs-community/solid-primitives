import { describe, test, expect, vi, afterEach } from "vitest";
import { createRoot, flush, runWithOwner } from "solid-js";
import {
  createWebShare,
  createSocialShare,
  FACEBOOK,
  SMS,
  X,
  TWITTER,
  type SharePopupOptions,
} from "../src/index.js";

describe("createWebShare", () => {
  test("initial values", () =>
    createRoot(dispose => {
      const { pending, status, message } = createWebShare();

      expect(pending()).toBe(false);
      expect(status()).toBe(undefined);
      expect(message()).toBe(undefined);

      dispose();
    }));

  test("share resolves and sets success status", async () => {
    await createRoot(async dispose => {
      Object.defineProperty(navigator, "share", {
        value: vi.fn().mockResolvedValue(undefined),
        configurable: true,
      });

      const { share, pending, status, message } = createWebShare();

      const promise = runWithOwner(null, () => share({ url: "https://solidjs.com" }));
      flush();
      expect(pending()).toBe(true);

      await promise;
      flush();
      expect(pending()).toBe(false);
      expect(status()).toBe(true);
      expect(message()).toBe(undefined);

      dispose();
    });
  });

  test("share sets failure status on rejection", async () => {
    await createRoot(async dispose => {
      Object.defineProperty(navigator, "share", {
        value: vi.fn().mockRejectedValue("share failed"),
        configurable: true,
      });

      const { share, pending, status, message } = createWebShare();

      await runWithOwner(null, () => share({ url: "https://solidjs.com" }));
      flush();
      expect(pending()).toBe(false);
      expect(status()).toBe(false);
      expect(message()).toBe("share failed");

      dispose();
    });
  });
});

describe("createSocialShare", () => {
  test("initial values", () =>
    createRoot(dispose => {
      const { share, close, isSharing } = createSocialShare(() => ({
        url: "https://solidjs.com",
        title: "SolidJS",
        description: "A reactive library",
      }));

      expect(typeof share).toBe("function");
      expect(typeof close).toBe("function");
      expect(isSharing()).toBe(false);

      dispose();
    }));
});

const fakeWindows = () => {
  const popup = {
    closed: false,
    focus: vi.fn(),
    close: vi.fn(() => {
      popup.closed = true;
    }),
  };
  const controller = {
    innerWidth: 1024,
    innerHeight: 768,
    screenLeft: 0,
    screenTop: 0,
    screen: { availWidth: 1024 },
    open: vi.fn((_url: string) => {
      popup.closed = false;
      return popup;
    }),
    close: vi.fn(),
  };
  return { popup, controller };
};

const activeDisposers: VoidFunction[] = [];

const setupShare = (options: { hashtags?: string; twitterUser?: string } = {}) => {
  const { popup, controller } = fakeWindows();
  const { dispose, ...social } = createRoot(dispose => ({
    dispose,
    ...createSocialShare(
      () => ({ url: "https://solidjs.com", title: "Solid", description: "UI", ...options }),
      controller as unknown as Window,
    ),
  }));
  activeDisposers.push(dispose);
  const openedUrl = () => controller.open.mock.lastCall![0];
  return { ...social, popup, controller, openedUrl, dispose };
};

describe("createSocialShare popup", () => {
  test("popup options are read when the popup opens", () => {
    const { controller } = fakeWindows();
    let popup: SharePopupOptions | undefined;
    const { share, dispose } = createRoot(dispose => ({
      dispose,
      ...createSocialShare(
        () => ({ url: "https://solidjs.com", title: "", description: "", popup }),
        controller as unknown as Window,
      ),
    }));
    activeDisposers.push(dispose);
    const features = () => {
      share(X);
      return (controller.open.mock.lastCall as unknown[])[2];
    };

    expect(features()).toBe(",height=636,width=436,left=294,top=66,screenX=294,screenY=66");
    popup = { width: 300, height: 200 };
    expect(features()).toBe(",height=200,width=300,left=362,top=284,screenX=362,screenY=284");
    popup = { popupLeft: 0, popupTop: 20 };
    expect(features()).toBe(",height=636,width=436,left=0,top=20,screenX=0,screenY=20");
  });

  afterEach(() => {
    while (activeDisposers.length) activeDisposers.pop()!();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test("close() closes the popup, not the controller window", () => {
    const { share, close, isSharing, popup, controller, dispose } = setupShare();
    share(X);
    close();
    flush();
    expect(popup.close).toHaveBeenCalledTimes(1);
    expect(controller.close).not.toHaveBeenCalled();
    expect(isSharing()).toBe(false);
    dispose();
  });

  test("sharing again closes the previous popup, not the controller window", () => {
    const { share, popup, controller, dispose } = setupShare();
    share(X);
    share(X);
    expect(popup.close).toHaveBeenCalledTimes(1);
    expect(controller.close).not.toHaveBeenCalled();
    dispose();
  });

  test("isSharing turns false when the user closes the popup", () => {
    vi.useFakeTimers();
    const { share, isSharing, popup, dispose } = setupShare();
    share(X);
    flush();
    expect(isSharing()).toBe(true);
    popup.closed = true;
    vi.advanceTimersByTime(500);
    flush();
    expect(isSharing()).toBe(false);
    dispose();
  });

  test.each([X, TWITTER])("leaves out empty hashtags and via parameters in %s", network => {
    const { share, openedUrl, dispose } = setupShare();
    share(network);
    expect(openedUrl()).not.toContain("hashtags=");
    expect(openedUrl()).not.toContain("via=");
    dispose();
  });

  test.each([X, TWITTER])(
    "encodes hashtags in %s without breaking following parameters",
    network => {
      const { share, openedUrl, dispose } = setupShare({
        hashtags: "#solidjs,R&D",
        twitterUser: "solid_js",
      });
      share(network);
      expect(openedUrl()).toContain("&hashtags=%23solidjs%2CR%26D&via=solid_js");
      dispose();
    },
  );

  test("disposing the root clears the polling interval and closes the popup", () => {
    vi.useFakeTimers();
    const { share, popup, dispose } = setupShare();
    share(X);
    expect(vi.getTimerCount()).toBe(1);
    dispose();
    expect(popup.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("sends the first hashtag to Facebook with a leading #", () => {
    const { share, openedUrl, dispose } = setupShare({ hashtags: "solidjs,web" });
    share(FACEBOOK);
    expect(openedUrl()).toContain("&hashtag=%23solidjs");
    dispose();
  });

  test.each([
    ["#solidjs", "%23solidjs"],
    ["R&D", "%23R%26D"],
  ])("encodes the Facebook hashtag %s as one value", (hashtags, encoded) => {
    const { share, openedUrl, dispose } = setupShare({ hashtags });
    share(FACEBOOK);
    expect(openedUrl().endsWith(`&hashtag=${encoded}`)).toBe(true);
    dispose();
  });

  test("uses the iOS form of the SMS link on an iPhone", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone)");
    const { share, openedUrl, dispose } = setupShare();
    share(SMS);
    expect(openedUrl().startsWith("sms:&body=")).toBe(true);
    dispose();
  });
});

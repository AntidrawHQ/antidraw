import { app, BrowserWindow, ipcMain, net, protocol, screen, session, shell } from "electron";
import electronUpdater from "electron-updater";

const { autoUpdater } = electronUpdater;
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

import { app as HonoAPI } from "./api";

// Increase file descriptor limit for POSIX systems (macOS/Linux)
// Each network connection uses a file descriptor - with many iframes
// making concurrent requests, the default limit (often 256-1024) can be exhausted
if (process.platform !== "win32") {
  try {
    process.setFdLimit(8192);
  } catch {
    // Fall back to system default if hard limit is lower than 8192
  }
}

import {
  cleanupOrphanedProcesses,
  stopAllDevServers,
} from "./services/dev-server.service";
import { installNodeShim } from "./lib/node-shim";
import { runMigrations } from "./db/migrate";
import { isNewInstall, shutdownPostHog, track } from "./lib/posthog";
import { isRendererEvent, toAnalyticsProperties } from "@/shared/analytics";
import { listWorkspaces } from "./api/services/workspace.service";
import { setGlobalPreference } from "./api/services/preference.service";
import { APP_KEY, APP_KEY_ARG } from "@/main/lib/app-key";
import { injectFrameAgent } from "./frame-agent";
import { trustsCertificateErrorOn, verifyCertificate } from "@/main/lib/certificate-verify";
import { saveThumbnail, withCanvasWidth } from "./services/thumbnail.service";
import { startMcp, stopMcp } from "./mcp";
import { slugFromOpenLink } from "@/shared/open-link";

// A full garbage collection once a renderer's heap has doubled, not
// quadrupled (V8's choice when memory is allocated fast on a machine with
// plenty). A canvas's frames animate on their main thread and leave a few
// dozen megabytes of garbage a second; left to V8, their process sat at
// 4 to 6 GB, almost all of it garbage, where 2 GB holds everything live.
app.commandLine.appendSwitch("js-flags", "--heap-growing-percent=100");

// Keep the renderer responsive when the window is unfocused or occluded.
// Without these, Chromium throttles rAF/timers/request scheduling in packaged
// builds, which surfaces as SSE drops and canvas stutter.
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
// IntensiveWakeUpThrottling clamps timers to 1/min after a page is hidden for
// 5 minutes regardless of the switches above. CalculateNativeWinOcclusion can
// flag the window as occluded under normal multi-window use on Windows and
// re-trigger throttling. Both must be disabled via --disable-features.
app.commandLine.appendSwitch(
  "disable-features",
  "IntensiveWakeUpThrottling,CalculateNativeWinOcclusion",
);

// Version of a fully downloaded, ready-to-install update. Renderers that
// mount after "update-downloaded" fired pull this via update:get-status.
let pendingUpdateVersion: string | null = null;

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

protocol.registerSchemesAsPrivileged([
  {
    scheme: "antidraw",
    privileges: {
      standard: true,
      stream: true,
      secure: true,
      supportFetchAPI: true,
    },
  },
]);

// The app's own pages. A window stays on them: its preload hands out the app
// key (lib/app-key.ts), and a page that replaced the app would get it. Web
// links (an assistant reply's markdown, say) open in the browser instead.
const APP_PAGE = process.env.NODE_ENV === "development" ? "http://localhost:5173/" : "antidraw://app/";

const openInBrowser = (url: string) => {
  if (/^https?:\/\//.test(url)) shell.openExternal(url).catch(() => {});
};

const stayOnApp = (win: BrowserWindow) => {
  win.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith(APP_PAGE)) return;
    event.preventDefault();
    openInBrowser(url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    openInBrowser(url);
    return { action: "deny" };
  });
};

// Where a preview window's comments are shown (see "comments:show").
let mainWindow: BrowserWindow | null = null;

// Wide enough for a viewer's card at 2x.
const THUMBNAIL_WIDTH = 640;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const previewWindows = new Set<Electron.WebContents>();

const createWindow = () => {
  // As big as the screen it opens on, less the menu bar and the Dock (not
  // macOS full screen, its own Space): the chat, the canvas and the panel
  // beside it all need the room. Opened smaller and then zoomed (maximize),
  // so the titlebar's double-click and Window > Zoom have that size to go
  // back to: opened at the full size, macOS takes it as zoomed already, with
  // nothing smaller to restore.
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.min(1280, area.width);
  const height = Math.min(832, area.height);
  const win = new BrowserWindow({
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height,
    // The titlebar's tabs and Publish button need the room.
    minWidth: 480,
    titleBarStyle: "hidden",
    // Centred in the titlebar's 46px (renderer/components/titlebar.tsx).
    trafficLightPosition: { x: 12, y: 17 },
    backgroundColor: "#0a0a0a",
    webPreferences: {
      preload: path.join(__dirname, "../preload/preload.cjs"),
      additionalArguments: [`${APP_KEY_ARG}${APP_KEY}`],
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  // Once it's shown: a window not shown yet saves no size to go back to.
  win.maximize();
  mainWindow = win;
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });

  injectFrameAgent(win.webContents);
  win.loadURL(APP_PAGE);
  stayOnApp(win);
};

// A share page's Open in Antidraw (shared/open-link.ts): the published site
// its link names, for the main window to show, view-only
// (renderer/published/open-shared.ts). Kept until that window takes it
// ("shared:take"): the link may be what launched the app, or come with the
// window closed, or with it still on onboarding. Only the latest, as the
// window has one tab to show it in.
let sharedSlug: string | null = null;
// Whether the app has opened its first window: until then, that window is
// the one that takes the link.
let started = false;

const openShared = (link: string) => {
  const slug = slugFromOpenLink(link);
  if (!slug) return;
  sharedSlug = slug;
  track("shared_link_opened");
  if (!started) return;
  // macOS keeps the app open with its window closed.
  if (!mainWindow) return createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.send("shared:open");
};

// How macOS hands the app a link, the one that launched it included: that
// one comes before the app is ready.
app.on("open-url", (event, url) => {
  event.preventDefault();
  openShared(url);
});

// Serve renderer assets out of dist/renderer with an SPA fallback to index.html
// for any path that doesn't resolve to a file. Lets the TanStack Router own
// client-side routing the same way it does in dev.
const RENDERER_DIR = path.join(__dirname, "../renderer");
const INDEX_FILE_URL = pathToFileURL(
  path.join(RENDERER_DIR, "index.html"),
).toString();

const serveRendererAsset = async (pathname: string): Promise<Response> => {
  const safePath = path.normalize(pathname).replace(/^[/\\]+/, "");
  const candidate = path.join(RENDERER_DIR, safePath);

  if (
    candidate !== RENDERER_DIR &&
    !candidate.startsWith(RENDERER_DIR + path.sep)
  ) {
    return new Response("Forbidden", { status: 403 });
  }

  try {
    const stat = await fs.promises.stat(candidate);
    if (stat.isFile()) {
      return net.fetch(pathToFileURL(candidate).toString());
    }
  } catch {
    // fall through to SPA fallback
  }

  return net.fetch(INDEX_FILE_URL);
};

app.whenReady().then(async () => {
  installNodeShim();

  // Apply pending schema migrations before anything queries the DB. If this
  // fails the app is unusable, so surface the error and exit instead of
  // limping along with a half-initialized DB.
  try {
    await runMigrations();
  } catch (err) {
    console.error("Database migration failed:", err);
    app.quit();
    return;
  }

  // Trust self-signed certs for localhost (enables HTTPS dev servers without
  // warnings); every other host gets Chromium's own verification.
  session.defaultSession.setCertificateVerifyProc(verifyCertificate);
  // The same trust for a connection that check never saw (certificate-verify.ts).
  app.on("certificate-error", (event, _contents, url, _error, _certificate, callback) => {
    if (!trustsCertificateErrorOn(url)) return;
    event.preventDefault();
    callback(true);
  });

  protocol.handle("antidraw", (req) => {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) {
      return HonoAPI.fetch(req);
    }
    return serveRendererAsset(url.pathname);
  });

  // antidraw:// links open this app (electron-builder.yml's `protocols` says
  // so to macOS; this makes it the one that does, over an older copy). Not a
  // dev build, which would claim them for Electron itself.
  if (app.isPackaged) app.setAsDefaultProtocolClient("antidraw");

  started = true;
  createWindow();
  // For coding agents outside the app (main/mcp).
  void startMcp(() => mainWindow);

  void listWorkspaces().then((workspaces) => {
    const workspaceCount = workspaces.isOk() ? workspaces.value.length : null;
    track("app_opened", {
      is_first_launch: isNewInstall() && workspaceCount === 0,
      workspace_count: workspaceCount,
    });
  });

  // A renderer's event (renderer/lib/analytics.ts): the app's own windows
  // only, a known event, and flat properties.
  ipcMain.on("analytics:track", (event, name: unknown, properties: unknown) => {
    if (event.sender !== mainWindow?.webContents && !previewWindows.has(event.sender)) return;
    if (!isRendererEvent(name)) return;
    track(name, toAnalyticsProperties(properties));
  });

  ipcMain.handle("open-preview-window", (_event, url: string, workspaceId?: unknown) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error("Invalid URL");
    }

    if (parsed.protocol !== "https:" || parsed.hostname !== "localhost" || parsed.pathname !== "/preview") {
      throw new Error("URL must be an https://localhost/preview URL");
    }

    // Chrome like the main window's: the page draws the titlebar
    // (renderer/PreviewWindow.tsx) and shows the component in a frame under
    // it. The app key, as the main window has it: the page calls the API
    // (its comments). The component's frame never runs the preload.
    const previewWindow = new BrowserWindow({
      width: 1200,
      height: 800,
      minWidth: 400,
      center: true,
      titleBarStyle: "hidden",
      trafficLightPosition: { x: 12, y: 13 },
      backgroundColor: "#0a0a0a",
      webPreferences: {
        preload: path.join(__dirname, "../preload/preload.cjs"),
        additionalArguments: [`${APP_KEY_ARG}${APP_KEY}`],
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    const contents = previewWindow.webContents;
    previewWindows.add(contents);
    injectFrameAgent(contents);
    previewWindow.on("closed", () => previewWindows.delete(contents));

    // The app's /preview route; hash routing reads its search from inside
    // the hash. The workspace, for the comments it leaves (renderer/comments).
    const search = new URLSearchParams({ url });
    if (typeof workspaceId === "string" && UUID_RE.test(workspaceId)) search.set("workspace", workspaceId);
    previewWindow.loadURL(`${APP_PAGE}#/preview?${search}`);
    stayOnApp(previewWindow);
    // will-navigate is the window's own page only. The component's frame
    // stays on its dev server, and a link off it opens in the browser, as on
    // the main window. Frames the component embeds go where they like.
    const devServer = parsed.origin;
    previewWindow.webContents.on("will-frame-navigate", (event) => {
      const parent = event.frame?.parent;
      if (event.isMainFrame || !parent || parent.parent) return;
      if (URL.canParse(event.url) && new URL(event.url).origin === devServer) return;
      event.preventDefault();
      openInBrowser(event.url);
    });
  });

  // A preview window's comment, for the main window's list: bring it
  // forward, show the comment, and with `send`, send the drafts there. With
  // the main window closed (macOS keeps the app open), it's opened again,
  // and its canvas asks for the request once it listens ("comments:pending").
  // It opens on the comment's workspace. On the dashboard no canvas would
  // ask, and the request would wait for the next workspace opened, to show
  // and send there unasked (on another workspace, its canvas would take the
  // request and drop it). So it's held only as long as a window takes to open.
  let pendingShow: { shown: object; at: number } | null = null;
  const PENDING_SHOW_MS = 30_000;
  ipcMain.handle("comments:show", async (event, request: unknown) => {
    if (!previewWindows.has(event.sender)) return;
    const { workspaceId, commentId, send, chat } = (request ?? {}) as {
      workspaceId?: unknown;
      commentId?: unknown;
      send?: unknown;
      chat?: unknown;
    };
    if (typeof workspaceId !== "string" || !UUID_RE.test(workspaceId) || typeof commentId !== "number") return;
    const shown = {
      workspaceId,
      commentId,
      send: send === true,
      ...(typeof chat === "string" && UUID_RE.test(chat) && { chat }),
    };
    if (!mainWindow) {
      pendingShow = { shown, at: Date.now() };
      // What the window opens on (renderer/lib/workspace-ops.ts).
      await setGlobalPreference("activeWorkspaceId", workspaceId);
      // Another request may have opened it meanwhile.
      if (!mainWindow) createWindow();
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send("comments:shown", shown);
  });
  ipcMain.handle("comments:pending", (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return null;
    const pending = pendingShow;
    pendingShow = null;
    return pending && Date.now() - pending.at < PENDING_SHOW_MS ? pending.shown : null;
  });

  // The site an Open in Antidraw link named, once: the main window asks as
  // it opens, and each time it's told one came ("shared:open").
  ipcMain.handle("shared:take", (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return null;
    const slug = sharedSlug;
    sharedSlug = null;
    return slug;
  });

  // The main window's canvas, as the workspace's thumbnail. `rect` is the
  // canvas's, in the page's CSS pixels: capturePage takes DIPs, which differ
  // by the page's zoom (Cmd+/-).
  ipcMain.handle("thumbnail:capture", async (event, workspaceId: unknown, rect: unknown) => {
    if (event.sender !== mainWindow?.webContents) return;
    if (typeof workspaceId !== "string" || !UUID_RE.test(workspaceId)) return;
    const { x, y, width, height } = (rect ?? {}) as Record<string, unknown>;
    if (![x, y, width, height].every((n) => typeof n === "number" && Number.isFinite(n))) return;
    const zoom = event.sender.getZoomFactor();
    const dips = {
      x: Math.round((x as number) * zoom),
      y: Math.round((y as number) * zoom),
      width: Math.round((width as number) * zoom),
      height: Math.round((height as number) * zoom),
    };
    if (dips.width <= 0 || dips.height <= 0) return;

    const image = await event.sender.capturePage(dips);
    if (image.isEmpty()) return;
    const thumbnail = image.resize({
      width: Math.min(THUMBNAIL_WIDTH, image.getSize().width),
      quality: "good",
    });
    await saveThumbnail(workspaceId, withCanvasWidth(thumbnail.toJPEG(80), width as number));
  });

  // Cleanup any orphaned dev servers from previous crash (non-blocking)
  cleanupOrphanedProcesses().catch((err) => {
    console.error("Failed to cleanup orphaned processes:", err);
  });

  ipcMain.handle("update:get-status", () => ({
    pendingVersion: pendingUpdateVersion,
  }));

  ipcMain.handle("update:install", () => {
    autoUpdater.quitAndInstall();
  });

  // Auto-update — checks GitHub Releases for a newer signed build and
  // downloads it in the background. Once ready, the renderer shows a
  // "Restart to update" button; the update also installs on normal quit
  // (autoInstallOnAppQuit). No-op in development (electron-updater
  // detects unpackaged apps).
  if (app.isPackaged) {
    autoUpdater.on("update-downloaded", (event) => {
      pendingUpdateVersion = event.version;
      track("update_downloaded", { version: event.version });
      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send("update:downloaded", event.version);
      }
    });

    // Downloads are started here rather than by electron-updater, so a check
    // that finds the version already downloaded does nothing. Left to
    // autoDownload, every check would re-validate the cached update and, on
    // macOS, have Squirrel stage it again.
    autoUpdater.autoDownload = false;

    const checkForUpdates = () => {
      autoUpdater
        .checkForUpdates()
        .then((result) => {
          if (!result?.isUpdateAvailable) return;
          if (result.updateInfo.version === pendingUpdateVersion) return;
          return autoUpdater.downloadUpdate();
        })
        .catch((err) => {
          console.error("Auto-update failed:", err);
        });
    };
    checkForUpdates();
    setInterval(checkForUpdates, UPDATE_CHECK_INTERVAL_MS);
  }

  // A Dock click with the main window closed opens it again, even with a
  // preview window still open.
  app.on("activate", () => {
    if (!mainWindow) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

// Graceful shutdown - stop all dev servers and flush analytics before quitting
app.on("before-quit", () => {
  stopAllDevServers();
  stopMcp();
  void shutdownPostHog();
});

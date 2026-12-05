/**
 * Browser end-to-end tests for the Electric Effect Kanban Board (`apps/electric-board`):
 * starts the real server (`src/main.ts`) on an ephemeral port and verifies SSR,
 * `electric.js` DOM adoption, CRUD interactions, filtering, and live multi-tab
 * SSE sync across two real Chromium tabs.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:net";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

type Tab = Page & { readonly errors: Array<string> };

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
  });

const startServer = async (): Promise<{ readonly url: string; readonly process: ChildProcess }> => {
  const port = await freePort();
  const server = spawn(process.execPath, ["--import", "tsx", "src/main.ts"], {
    env: { ...process.env, PORT: String(port) },
    stdio: "pipe",
  });
  await new Promise<void>((resolve, reject) => {
    let stderr = "";
    const timer = setTimeout(
      () => reject(new Error(`server did not start. stderr:\n${stderr}`)),
      30_000,
    );
    server.stderr!.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    server.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited early with code ${code}. stderr:\n${stderr}`));
    });
    server.stdout!.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("Electric Effect Board listening on")) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  return { url: `http://localhost:${port}`, process: server };
};

const openBoard = async (browser: Browser, url: string): Promise<Tab> => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors: Array<string> = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });

  await page.goto(url);
  await page.locator("#electric-root[data-electric-connected='true']").waitFor();
  await page
    .locator("electric-client[data-leaf='PriorityPicker'][data-leaf-mounted='true']")
    .waitFor();
  return Object.assign(page, { errors });
};

const pickPriority = async (page: Page, priority: "low" | "med" | "high"): Promise<void> => {
  const trigger = page.getByRole("combobox", { name: "Priority" });
  await trigger.click();
  const option = page.locator(`[data-priority-option='${priority}']`);
  await option.waitFor();
  await option.click();
  await expect.poll(() => trigger.getAttribute("data-priority-value")).toBe(priority);
};

let server: ChildProcess;
let browser: Browser;
let base: string;

beforeAll(async () => {
  const started = await startServer();
  server = started.process;
  base = started.url;
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
  server?.kill();
});

describe("Electric Effect Board E2E", () => {
  it("renders SSR HTML, adopts WireHost nodes cleanly via electric.js, and loads seeded cards", async () => {
    const page = await openBoard(browser, base);
    try {
      await expect.poll(() => page.locator("h1").innerText()).toBe("Electric Effect Board");
      await expect.poll(() => page.title()).toBe("Electric Board (4)");

      // Verify electric.js adopted SSR text comment markers (none left behind)
      const leftoverTextMarkers = await page.evaluate(() => {
        const root = document.getElementById("electric-root")!;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
        let count = 0;
        while (walker.nextNode()) count++;
        return count;
      });
      expect(leftoverTextMarkers).toBe(0);

      await expect.poll(() => page.locator("[data-count='todo']").innerText()).toBe("2");
      await expect.poll(() => page.locator("[data-count='doing']").innerText()).toBe("1");
      await expect.poll(() => page.locator("[data-count='done']").innerText()).toBe("1");

      await expect
        .poll(() => page.locator("[data-column='done'] article").allInnerTexts())
        .toEqual(
          expect.arrayContaining([
            expect.stringContaining("Build server-hosted effect/ui WireHost"),
          ]),
        );

      if (process.env.ELECTRIC_SCREENSHOT_PATH) {
        await page.screenshot({ path: process.env.ELECTRIC_SCREENSHOT_PATH, fullPage: true });
      }

      expect(page.errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it("shows server validation error on blank submit, and creates, moves, filters, and deletes cards", async () => {
    const page = await openBoard(browser, base);
    try {
      const titleInput = page.getByLabel("Task title");
      const columnSelect = page.getByLabel("Column");
      const addButton = page.getByRole("button", { name: "Add Card" });
      const alert = page.locator("p[role='alert']");

      // 1. Blank submit -> server-side validation error
      await addButton.click();
      await expect.poll(() => alert.isVisible()).toBe(true);
      await expect.poll(() => alert.innerText()).toBe("Card title is required.");
      await expect.poll(() => titleInput.getAttribute("aria-invalid")).toBe("true");

      // 2. Create a card in "In Progress" with high priority (via hybrid client leaf)
      await titleInput.fill("Ship Electric Effect Playwright E2E");
      await columnSelect.selectOption("doing");
      await pickPriority(page, "high");
      await addButton.click();

      const createdCard = page.locator("[data-column='doing'] article", {
        hasText: "Ship Electric Effect Playwright E2E",
      });
      await createdCard.waitFor();
      await expect.poll(() => createdCard.innerText()).toContain("HIGH");
      await expect.poll(() => page.locator("[data-count='doing']").innerText()).toBe("2");
      await expect.poll(() => titleInput.inputValue()).toBe("");
      await expect.poll(() => page.title()).toBe("Electric Board (5)");

      // 3. Move the card from "In Progress" to "Done"
      await createdCard.getByRole("button", { name: "-> Done" }).click();
      const movedCard = page.locator("[data-column='done'] article", {
        hasText: "Ship Electric Effect Playwright E2E",
      });
      await movedCard.waitFor();
      await expect
        .poll(() =>
          page
            .locator("[data-column='doing'] article", {
              hasText: "Ship Electric Effect Playwright E2E",
            })
            .count(),
        )
        .toBe(0);
      await expect.poll(() => page.locator("[data-count='doing']").innerText()).toBe("1");
      await expect.poll(() => page.locator("[data-count='done']").innerText()).toBe("2");

      // 4. Filter cards on the server-hosted model -> minimal DOM diff
      const filterInput = page.getByLabel("Filter cards");
      const filterBadge = page.locator(".filter-badge");
      await filterInput.fill("playwright");
      await expect.poll(() => filterBadge.isVisible()).toBe(true);
      await expect.poll(() => filterBadge.innerText()).toBe("Filter: playwright");
      await expect.poll(() => page.locator("article").count()).toBe(1);
      await expect.poll(() => movedCard.isVisible()).toBe(true);

      // Clear filter -> all 5 cards reappear
      await filterInput.fill("");
      await expect.poll(() => filterBadge.count()).toBe(0);
      await expect.poll(() => page.locator("article").count()).toBe(5);

      // 5. Delete the card
      await movedCard.getByRole("button", { name: "Delete" }).click();
      await expect
        .poll(() =>
          page.locator("article", { hasText: "Ship Electric Effect Playwright E2E" }).count(),
        )
        .toBe(0);
      await expect.poll(() => page.locator("[data-count='done']").innerText()).toBe("1");
      await expect.poll(() => page.title()).toBe("Electric Board (4)");

      expect(page.errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it("syncs create, move, and delete live across two Chromium tabs over SSE while keeping per-tab filters isolated", async () => {
    const tab1 = await openBoard(browser, base);
    const tab2 = await openBoard(browser, base);
    try {
      // Create a card in tab 1 -> tab 2 receives live WireFrame diff without reload
      await tab1.getByLabel("Task title").fill("Multi-tab WireHost sync card");
      await tab1.getByLabel("Column").selectOption("todo");
      await pickPriority(tab1, "med");
      await tab1.getByRole("button", { name: "Add Card" }).click();

      await expect
        .poll(() =>
          tab2
            .locator("[data-column='todo'] article", { hasText: "Multi-tab WireHost sync card" })
            .count(),
        )
        .toBe(1);
      await expect.poll(() => tab2.locator("[data-count='todo']").innerText()).toBe("3");
      await expect.poll(() => tab2.title()).toBe("Electric Board (5)");

      // Filter in tab 2 only -> tab 1 remains unfiltered
      await tab2.getByLabel("Filter cards").fill("Multi-tab");
      await expect.poll(() => tab2.locator("article").count()).toBe(1);
      await expect.poll(() => tab1.locator("article").count()).toBe(5);

      // Move the card in tab 1 -> tab 2 updates columns live
      await tab1
        .locator("[data-column='todo'] article", { hasText: "Multi-tab WireHost sync card" })
        .getByRole("button", { name: "-> In Progress" })
        .click();

      await expect
        .poll(() =>
          tab2
            .locator("[data-column='doing'] article", { hasText: "Multi-tab WireHost sync card" })
            .count(),
        )
        .toBe(1);
      await expect.poll(() => tab2.locator("[data-count='todo']").innerText()).toBe("0");
      await expect.poll(() => tab2.locator("[data-count='doing']").innerText()).toBe("1");

      // Clear filter in tab 2 -> verify full board counts match tab 1
      await tab2.getByLabel("Filter cards").fill("");
      await expect.poll(() => tab2.locator("[data-count='todo']").innerText()).toBe("2");
      await expect.poll(() => tab2.locator("[data-count='doing']").innerText()).toBe("2");

      // Delete the card in tab 1 -> tab 2 removes it live
      await tab1
        .locator("[data-column='doing'] article", { hasText: "Multi-tab WireHost sync card" })
        .getByRole("button", { name: "Delete" })
        .click();

      await expect
        .poll(() => tab2.locator("article", { hasText: "Multi-tab WireHost sync card" }).count())
        .toBe(0);
      await expect.poll(() => tab2.locator("[data-count='doing']").innerText()).toBe("1");
      await expect.poll(() => tab2.title()).toBe("Electric Board (4)");

      expect(tab1.errors).toEqual([]);
      expect(tab2.errors).toEqual([]);
    } finally {
      await tab1.close();
      await tab2.close();
    }
  });

  it("mounts hybrid effect/ui/kit PriorityPicker client leaf with zero server round-trips for open/navigate/close and syncs with server Board", async () => {
    const page = await openBoard(browser, base);
    try {
      const eventRequests: Array<{ readonly event: string; readonly payload: unknown }> = [];
      page.on("request", (req) => {
        if (req.url().endsWith("/_electric/event") && req.method() === "POST") {
          try {
            const body = JSON.parse(req.postData() || "{}") as {
              event?: string;
              payload?: unknown;
            };
            eventRequests.push({ event: body.event ?? "", payload: body.payload });
          } catch {
            eventRequests.push({ event: "unknown", payload: null });
          }
        }
      });

      // Keep a reference to the mounted <electric-client> DOM element and its inner mount container
      // to prove server prop updates do NOT remount the client leaf!
      await page.evaluate(() => {
        const el = document.querySelector("electric-client[data-leaf='PriorityPicker']");
        (window as unknown as Record<string, unknown>).__leafHostEl = el;
        (window as unknown as Record<string, unknown>).__leafRootEl = el?.querySelector(
          "[data-electric-leaf-root]",
        );
      });

      const trigger = page.getByRole("combobox", { name: "Priority" });
      const popup = page.locator(".priority-picker-popup");

      // 1. Open popup -> zero server round-trips
      await trigger.click();
      await popup.waitFor({ state: "visible" });
      await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("true");
      expect(eventRequests).toEqual([]);

      // 2. Keyboard navigation inside the client effect/ui/kit Select -> zero server round-trips
      await page.keyboard.press("ArrowDown");
      await expect
        .poll(() => page.locator("[data-priority-option='high']").getAttribute("data-highlighted"))
        .not.toBeNull();
      expect(eventRequests).toEqual([]);

      if (process.env.ELECTRIC_HYBRID_SCREENSHOT_PATH) {
        await page.screenshot({
          path: process.env.ELECTRIC_HYBRID_SCREENSHOT_PATH,
          fullPage: true,
        });
      }

      // 3. Close with Escape -> zero server round-trips
      await page.keyboard.press("Escape");
      await popup.waitFor({ state: "hidden" });
      await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("false");
      expect(eventRequests).toEqual([]);

      // 4. Open and select "high" -> sends a single "selected" event to server Board
      await trigger.click();
      await popup.waitFor({ state: "visible" });
      await page.locator("[data-priority-option='high']").click();
      await popup.waitFor({ state: "hidden" });

      await expect.poll(() => eventRequests.length).toBe(1);
      expect(eventRequests[0]).toEqual({
        event: "selected",
        payload: { detail: { _tag: "Selected", value: "high" } },
      });
      await expect.poll(() => trigger.getAttribute("data-priority-value")).toBe("high");
      await expect.poll(() => trigger.innerText()).toContain("High priority");

      // 5. Server-driven prop update (via /_electric/dispatch) updates live client leaf via root.setProps without remounting
      const sessionId = await page.evaluate(() => {
        const init = JSON.parse(
          document.getElementById("__electric_init__")?.textContent || "{}",
        ) as {
          sessionId: string;
        };
        return init.sessionId;
      });
      const dispatchRes = await page.request.post(`${base}/_electric/dispatch/${sessionId}`, {
        data: { _tag: "SetPriority", value: "low" },
      });
      expect(dispatchRes.status()).toBe(200);

      await expect.poll(() => trigger.getAttribute("data-priority-value")).toBe("low");
      await expect.poll(() => trigger.innerText()).toContain("Low priority");

      // Prove the client leaf was NOT remounted across prop updates
      const sameInstances = await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        const el = document.querySelector("electric-client[data-leaf='PriorityPicker']");
        return (
          w.__leafHostEl === el && w.__leafRootEl === el?.querySelector("[data-electric-leaf-root]")
        );
      });
      expect(sameInstances).toBe(true);

      expect(page.errors).toEqual([]);
    } finally {
      await page.close();
    }
  });
});

import chai from "chai"
import { $, $$, browser } from "@wdio/globals"
import { configureSpec, getTestFixture } from "../../framework/fixture"
import { clickVisibleElement, visibleBounds } from "../../e2e/geometry"
import { eventually } from "../../e2e/eventually"
import { waitForModalOpen } from "../../e2e/modal"
import { createTorrentFile } from "../../torrent"

const assert: Chai.AssertStatic = chai.assert

describe("WebUI dashboard alignment", function () {
  configureSpec()

  for (const [width, height] of [[1600, 900], [1280, 800], [1000, 760]]) {
    it(`keeps the overview and history above the footer at ${width}x${height}`, async function () {
      await browser.electron.execute((electron, width, height) => {
        const window = electron.BrowserWindow.getAllWindows().find(window => window.webContents.getURL().startsWith("file:"))
        if (!window) throw new Error("App window not found")
        window.setSize(width, height)
      }, width, height)
      await $(".dh-overview").waitForDisplayed()
      const actions = await visibleBounds("#torrent-action-header")
      const session = await visibleBounds(".session-quick-actions")
      const search = await visibleBounds(".deck-toolbar-search input")
      assert.isAtMost(actions.x + actions.width, session.x + 1, "selected and session actions stay separate")
      assert.isAtMost(session.x + session.width, search.x + 1, "search clears the action buttons")
      const rail = await visibleBounds(".status-bar")
      const overview = await visibleBounds(".dh-overview")
      const note = await visibleBounds(".dh-history-note")
      assert.isAtMost(overview.y + overview.height, rail.y, "statistics stay above the fixed status rail")
      assert.isAtMost(note.y + note.height, rail.y, "chart note is not clipped by the rail")
      const table = await visibleBounds(".main-content")
      assert.isBelow(table.height, 250, "a short library does not stretch into a tall empty table")
    })
  }

  it("uses the WebUI outline symbols and three clock labels", async function () {
    assert.equal(await $$(".dh-stat > i svg").length, 6)
    const labels = await $$(".dh-axis > span")
    assert.equal(await labels.length, 3)
    for (const label of labels) {
      const text = await label.getText()
      assert.match(text, /\d.*\d/)
      assert.notMatch(text, /ago|seconds|minutes/i)
    }
    const caption = await $(".dh-stat:nth-child(3) small").getText()
    assert.match(caption, /^\d+ ↓ · \d+ ↑$/)
  })

  it("inspects recorded speeds by pointer and keyboard and restores the live legend", async function () {
    const slider = ".dh-inspector[tabindex='0']"
    await clickVisibleElement(slider)
    await $(".dh-cursor").waitForDisplayed()
    await browser.keys("Home")
    await eventually(() => $(slider).getAttribute("aria-valuenow")).equals("1")
    assert.include(await $(slider).getAttribute("aria-valuetext"), "download")
    await browser.keys("End")
    await eventually(() => $(slider).getAttribute("aria-valuenow")).equals(await $(slider).getAttribute("aria-valuemax"))
    await browser.keys("Escape")
    await $(".dh-cursor").waitForDisplayed({ reverse: true })
    assert.equal(await $(".dh-scale strong").getText(), "Live")
  })

  it("keeps search and torrent rows reachable across the core themes in a compact window", async function () {
    this.timeout(90_000)
    const file = await createTorrentFile(getTestFixture().tracker, {
      fileSize: 1000,
      torrentName: "A long transfer name that wraps across several lines in the compact library with all the default columns enabled",
    })
    const torrent = await this.app.uploadTorrent({ filename: file })
    await torrent.waitForExist()
    const puppeteer = await browser.getPuppeteer()
    const page = (await puppeteer.pages()).find(page => page.url().endsWith("/index.html"))
    if (!page) throw new Error("Electron renderer not found")

    try {
      await page.setViewport({ width: 620, height: 490, deviceScaleFactor: 1 })
      for (const theme of ["darkhand", "terminal", "matrix", "dark", "light", "ocean", "forest", "sunset"]) {
        await eventually(() => $("html").getAttribute("data-theme")).equals(theme)
        await clickVisibleElement("[data-role='toggle-dashboard']")
        await $("#page-torrents.compact-dashboard").waitForExist()
        await clickVisibleElement("[data-role='toggle-dashboard']")
        await $("#page-torrents.compact-dashboard").waitForExist({ reverse: true })
        const search = ".deck-toolbar-search input"
        await clickVisibleElement(search)
        assert.isTrue(await $(search).isFocused(), theme)
        await browser.keys("Escape")
        const library = await visibleBounds("#page-torrents .main-content")
        const header = await visibleBounds("#torrentTable thead")
        assert.isAbove(Math.min(library.y + library.height, 490), header.y + header.height, theme)
        await page.waitForSelector("#torrentTable.banded-columns tbody tr[data-id]")
        const layout = await page.evaluate(() => {
          const table = document.querySelector<HTMLTableElement>("#torrentTable")!
          const row = table.querySelector<HTMLTableRowElement>("tr[data-id]")!
          const name = row.querySelector<HTMLElement>(".torrent-name-content")!
          const headers = Array.from(table.tHead!.rows[0].cells)
          const aligned = headers.every((heading, index) => {
            const cell = row.cells[index]
            const a = heading.getBoundingClientRect()
            const b = cell.getBoundingClientRect()
            return cell.dataset.col === heading.dataset.col && a.width > 0 &&
              Math.abs(a.left - b.left) <= 1 && Math.abs(a.right - b.right) <= 1
          })
          return {
            aligned,
            title: name.title,
            text: name.textContent,
            lines: name.offsetHeight / parseFloat(getComputedStyle(name).lineHeight),
            rows: new Set(headers.map(heading => Math.round(heading.getBoundingClientRect().top))).size,
            overflow: table.parentElement!.scrollWidth - table.parentElement!.clientWidth,
          }
        })
        assert.isTrue(layout.aligned, `${theme} headers align with all enabled fields`)
        assert.isAtLeast(layout.rows, 2, theme)
        assert.isAtMost(layout.overflow, 1, theme)
        assert.isAtMost(layout.lines, 3.1, theme)
        assert.equal(layout.title, layout.text, theme)
        const details = await torrent.openDetailsPanel()
        await browser.keys("Escape")
        await details.waitForDisplayed({ reverse: true })
        if (theme !== "sunset") await browser.keys("t")
      }
    } finally {
      await browser.keys("d")
      await eventually(() => $("html").getAttribute("data-theme")).equals("darkhand")
      await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 })
      if (await torrent.isExisting()) {
        await clickVisibleElement(`${torrent.query} .terminal-row-check`)
        await clickVisibleElement("[data-role='selection-remove']")
        const modal = $("#deleteTorrentModal")
        await waitForModalOpen(modal, 10_000)
        await modal.$("[data-role='remove-torrent-only']").click()
        await torrent.waitForGone()
      }
    }
  })
})

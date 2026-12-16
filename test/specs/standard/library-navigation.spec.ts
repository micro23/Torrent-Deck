import { $, $$, browser } from "@wdio/globals"
import { Key } from "webdriverio"
import type { Torrent } from "../../e2e"
import { clickVisibleElement } from "../../e2e/geometry"
import { eventually } from "../../e2e/eventually"
import { configureSpec, createUniqueLabel, getTestFixture } from "../../framework/fixture"
import { createTorrentFile } from "../../torrent"

describe("torrent library navigation", function () {
  configureSpec()

  it("recovers from a filtered search and browses consecutive transfers with the keyboard", async function () {
    this.timeout(90_000)
    const torrents: Torrent[] = []
    const empty = $(".library-empty")
    const search = $("input[search]")
    const clear = $("button=Clear filters")
    const rowSelector = "#torrentTable tbody tr[data-id]"

    try {
      await eventually(() => empty.$("h2").getText()).equals("No torrents yet")
      await empty.$("button=Add torrent").waitForDisplayed()
      for (const prefix of ["atlas-café", "harbor"]) {
        const filename = await createTorrentFile(getTestFixture().tracker, {
          torrentName: createUniqueLabel(prefix),
          files: { "first.txt": 1, "second.txt": 1 },
        })
        const torrent = await this.app.uploadTorrent({ filename })
        torrents.push(torrent)
        await torrent.waitForExist()
      }

      const query = 'name:"atlas-café" size:>0 -harbor'
      const palette = $("#command-palette-search")
      const openPalette = async () => {
        await browser.keys([Key.Control, "k"])
        await palette.waitForDisplayed()
      }
      await openPalette()
      await palette.setValue(query)
      await $("[data-command='show-matches']").waitForDisplayed()
      await browser.keys([Key.Control, Key.Enter])
      await eventually(() => search.getValue()).equals(query)
      await eventually(() => $$(rowSelector).length).equals(1)
      await openPalette()
      await clickVisibleElement("[data-command='pin']")
      await eventually(() => $("[data-command='pinned-search'] kbd").getText()).equals("1")
      await browser.keys("Escape")
      await clear.click()
      await eventually(() => $$(rowSelector).length).equals(2)
      await openPalette()
      await clickVisibleElement("[data-command='pinned-search']")
      await eventually(() => search.getValue()).equals(query)
      await openPalette()
      await clickVisibleElement("[data-command='unpin']")
      await $("[data-command='pinned-search']").waitForExist({ reverse: true })
      await browser.keys("Escape")
      await clear.click()
      await eventually(() => $$(rowSelector).length).equals(2)

      const speed = "#torrentTable th[data-col='downloadSpeed']"
      const size = "#torrentTable th[data-col='size']"
      await clickVisibleElement(size)
      const puppeteer = await browser.getPuppeteer()
      const page = (await puppeteer.pages()).find(page => page.url().endsWith("/index.html"))
      if (!page) throw new Error("Electron renderer not found")
      await page.keyboard.down("Shift")
      try {
        await clickVisibleElement(speed)
      } finally {
        await page.keyboard.up("Shift")
      }
      await eventually(() => $(size).getAttribute("aria-sort")).equals("descending")
      await eventually(() => $(speed).getAttribute("data-sort-priority")).equals("2")
      await browser.keys([Key.Shift, Key.Enter])
      await eventually(() => $(speed).getAttribute("class")).satisfies("use ascending order for ties", value => value.includes("sortup"))
      await clickVisibleElement(speed)
      await eventually(() => $(speed).getAttribute("aria-sort")).equals("descending")
      await search.setValue("cafe\u0301")
      await eventually(() => $(".library-results [role='status']").getText()).equals("Showing 1 of 2 torrents")
      await browser.keys("ArrowDown")
      const match = $(rowSelector)
      await eventually(() => match.getAttribute("aria-current")).equals("true")
      await clickVisibleElement("#torrentTable .torrent-select-results")
      await $("[data-role='selection-size']").waitForDisplayed()
      await $("[data-role='selection-down']").waitForDisplayed()
      await $("[data-role='selection-up']").waitForDisplayed()
      await $("torrent-sidebar [data-state='all']").click()
      await eventually(() => $$(rowSelector + ".active").length).equals(1)
      await $("torrent-sidebar [data-state='error']").click()
      await eventually(() => empty.$("h2").getText()).equals("No matching torrents")
      await clickVisibleElement(".library-empty .library-action")
      await eventually(() => search.getValue()).equals("")
      await eventually(() => $$(rowSelector).length).equals(2)
      await $("torrent-sidebar [data-state='all'].active").waitForExist()

      const rows = await $$(rowSelector)
      const first = await rows[0].getAttribute("data-id")
      const second = await rows[1].getAttribute("data-id")
      await clickVisibleElement(`${rowSelector}[data-id="${first}"] .torrent-name-content`)
      const currentId = () => $(`${rowSelector}[aria-current='true']`).getAttribute("data-id")
      await eventually(currentId).equals(first)
      await browser.keys("ArrowDown")
      await eventually(currentId).equals(second)
      await browser.keys("ArrowUp")
      await eventually(currentId).equals(first)
      await eventually(() => $$(`${rowSelector}.active`).length).equals(0)
      await browser.keys([Key.Shift, Key.ArrowDown])
      await eventually(() => $$(`${rowSelector}.active`).length).equals(2)
      await browser.keys([Key.Shift, Key.ArrowUp])
      await eventually(currentId).equals(first)
      await eventually(() => $$(`${rowSelector}.active`).length).equals(1)
    } finally {
      if (await clear.isExisting()) await clear.click()
      const close = $("[data-role='torrent-details-close']")
      if (await close.isDisplayed()) await close.click()
      for (const torrent of torrents) if (await torrent.isExisting()) await torrent.delete()
    }
  })
})

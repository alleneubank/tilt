import {
  act,
  cleanup,
  render,
  RenderOptions,
  screen,
} from "@testing-library/react"
import { createRef } from "react"
import { MemoryRouter } from "react-router"
import {
  createFilterTermState,
  EMPTY_FILTER_TERM,
  FilterLevel,
  FilterSet,
  FilterSource,
} from "./logfilters"
import LogStore, { LogStoreProvider, minLineLength } from "./LogStore"
import OverviewLogPane, {
  OverviewLogComponent,
  OverviewLogPaneProps,
  PROLOGUE_LENGTH,
  renderWindow,
} from "./OverviewLogPane"
import {
  BuildLogAndRunLog,
  ManyLines,
  StyledLines,
  ThreeLines,
  ThreeLinesAllLog,
  StarredResourcesLog,
} from "./OverviewLogPane.stories"
import { newFakeRaf, RafProvider, SyncRafProvider, TestRafContext } from "./raf"
import { StarredResourceMemoryProvider } from "./StarredResourcesContext"
import { appendLines, appendLinesForManifestAndSpan, Line } from "./testlogs"
import { ResourceName } from "./types"

function customRender(component: JSX.Element, options?: RenderOptions) {
  return render(component, {
    wrapper: ({ children }) => (
      <MemoryRouter initialEntries={["/"]}>
        <SyncRafProvider>{children}</SyncRafProvider>
      </MemoryRouter>
    ),
    ...options,
  })
}

describe("OverviewLogPane", () => {
  it("renders all log lines associated with a specific resource", () => {
    const { container } = customRender(<ThreeLines />)
    expect(container.querySelectorAll(".LogLine")).toHaveLength(3)
  })

  it("renders all log lines in the all log view", () => {
    const { container } = customRender(<ThreeLinesAllLog />)
    expect(container.querySelectorAll(".LogLine")).toHaveLength(3)
  })

  it("renders log lines of starred resources", () => {
    const { container } = customRender(<StarredResourcesLog />)
    expect(container.querySelectorAll(".LogLine")).toHaveLength(9)
  })

  it("escapes html and linkifies", () => {
    customRender(<StyledLines />)
    expect(screen.getAllByRole("link")).toHaveLength(3)
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("properly escapes ansi chars", () => {
    let defaultFilter = {
      source: FilterSource.all,
      level: FilterLevel.all,
      term: EMPTY_FILTER_TERM,
    }
    let logStore = new LogStore()
    appendLines(logStore, "fe", "[32m➜[39m  [1mLocal[22m:   [36mhttp://localhost:[1m5173[22m/[39m\n")
    const { container } = customRender(
      <LogStoreProvider value={logStore}>
        <OverviewLogPane manifestName="fe" filterSet={defaultFilter} />
      </LogStoreProvider>
    )
    expect(container.querySelectorAll(".LogLine")).toHaveLength(1)
    expect(container.querySelector(".LogLine")).toHaveTextContent(
      "➜ Local: http://localhost:5173/"
    )
  })

  it("displays all logs when there are no filters", () => {
    const { container } = customRender(<BuildLogAndRunLog />)
    expect(container.querySelectorAll(".LogLine")).toHaveLength(40)
  })

  describe("filters by source", () => {
    it("displays only runtime logs when runtime source is specified", () => {
      const { container } = customRender(
        <BuildLogAndRunLog
          level=""
          source={FilterSource.runtime}
          term={EMPTY_FILTER_TERM}
        />
      )
      expect(container.querySelectorAll(".LogLine")).toHaveLength(20)
      expect(screen.getAllByText(/Vigoda pod line/)).toHaveLength(18)
      expect(screen.queryByText(/Vigoda build line/)).toBeNull()
    })

    it("displays only build logs when build source is specified", () => {
      const { container } = customRender(
        <BuildLogAndRunLog
          level=""
          source={FilterSource.build}
          term={EMPTY_FILTER_TERM}
        />
      )
      expect(container.querySelectorAll(".LogLine")).toHaveLength(20)
      expect(screen.getAllByText(/Vigoda build line/)).toHaveLength(18)
      expect(screen.queryByText(/Vigoda pod line/)).toBeNull()
    })
  })

  describe("filters by level", () => {
    it("displays only warning logs when warning log level is specified", () => {
      const { container } = customRender(
        <BuildLogAndRunLog
          level={FilterLevel.warn}
          source=""
          term={EMPTY_FILTER_TERM}
        />
      )
      expect(container.querySelectorAll(".LogLine")).toHaveLength(
        2 * (1 + PROLOGUE_LENGTH)
      )
      const alerts = container.querySelectorAll(".is-endOfAlert")
      const lastAlert = alerts[alerts.length - 1]
      expect(lastAlert).toHaveTextContent("Vigoda pod warning line")
      expect(screen.queryByText(/Vigoda pod error line/)).toBeNull()
    })

    it("displays only error logs when error log level is specified", () => {
      const { container } = customRender(
        <BuildLogAndRunLog
          level={FilterLevel.error}
          source=""
          term={EMPTY_FILTER_TERM}
        />
      )

      expect(container.querySelectorAll(".LogLine")).toHaveLength(
        2 * (1 + PROLOGUE_LENGTH)
      )
      const alerts = container.querySelectorAll(".is-endOfAlert")
      const lastAlert = alerts[alerts.length - 1]
      expect(lastAlert).toHaveTextContent("Vigoda pod error line")
    })
  })

  describe("filters by term", () => {
    it("displays log lines that match the specified filter term", () => {
      const termWithResults = createFilterTermState("line 5")
      const { container } = customRender(
        <BuildLogAndRunLog source="" level="" term={termWithResults} />
      )

      expect(container.querySelectorAll(".LogLine")).toHaveLength(2)
      expect(screen.getAllByText(/line 5/)).toHaveLength(2)
      expect(screen.queryByText(/line 15/)).toBeNull()
    })

    it("displays zero log lines when no logs match the specified filter term", () => {
      const termWithResults = createFilterTermState("spaghetti")
      const { container } = customRender(
        <BuildLogAndRunLog source="" level="" term={termWithResults} />
      )

      expect(container.querySelectorAll(".LogLine")).toHaveLength(0)
    })
  })

  /**
   * The following tests rely on testing React component state directly,
   * which is not possible to do with React Testing Library.
   */

  describe("log rendering", () => {
    function getLogElements(container: HTMLElement) {
      return container.querySelectorAll(".LogLine")
    }

    const initLineCount = 2 * renderWindow

    let fakeRaf: TestRafContext
    let container: HTMLDivElement
    let component: OverviewLogComponent

    beforeEach(() => {
      jest.useFakeTimers()
      fakeRaf = newFakeRaf()

      const logRef = createRef<OverviewLogComponent>()
      const rendered = render(
        <MemoryRouter initialEntries={["/"]}>
          <RafProvider value={fakeRaf}>
            <ManyLines count={initLineCount} innerRef={logRef} />
          </RafProvider>
        </MemoryRouter>
      )
      container = rendered.container as HTMLDivElement
      component = logRef.current!
    })

    afterEach(() => {
      jest.useRealTimers()
      delete (Element.prototype as any).scrollIntoView
      delete (global as any).ResizeObserver
    })

    // Shows a log of our own instead.
    function show(
      logStore: LogStore,
      props: Partial<OverviewLogPaneProps> = {},
      lineId?: number,
      starred: string[] = []
    ) {
      cleanup()
      fakeRaf = newFakeRaf()
      let logRef = createRef<OverviewLogComponent>()
      let ui = (logStore: LogStore) => (
        <MemoryRouter initialEntries={[{ pathname: "/", state: { lineId } }]}>
          <RafProvider value={fakeRaf}>
            <StarredResourceMemoryProvider initialValueForTesting={starred}>
              <LogStoreProvider value={logStore}>
                <OverviewLogPane
                  manifestName="fe"
                  filterSet={filterSet({})}
                  innerRef={logRef}
                  {...props}
                />
              </LogStoreProvider>
            </StarredResourceMemoryProvider>
          </RafProvider>
        </MemoryRouter>
      )
      let rendered = render(ui(logStore))
      container = rendered.container as HTMLDivElement
      component = logRef.current!
      draw()
      return {
        reconnect: (logStore: LogStore) => rendered.rerender(ui(logStore)),
      }
    }

    function filterSet(filters: Partial<FilterSet>): FilterSet {
      return {
        source: FilterSource.all,
        level: FilterLevel.all,
        term: EMPTY_FILTER_TERM,
        ...filters,
      }
    }

    it("engages autoscrolls on scroll down", () => {
      component.autoscroll = false
      component.scrollTop = 0
      component.rootRef.current.scrollTop = 1000
      component.onScroll()
      expect(component.scrollTop).toEqual(1000)

      // The scroll has been scheduled, but not engaged yet.
      expect(component.autoscrollRafId).toBeGreaterThan(0)
      expect(component.autoscroll).toEqual(false)

      fakeRaf.invoke(component.autoscrollRafId as number)
      expect(component.autoscroll).toEqual(true)
    })

    // Draws until there's nothing left to draw, now or later.
    function draw() {
      act(() => {
        while (component.renderBufferRafId || jest.getTimerCount()) {
          if (component.renderBufferRafId) {
            fakeRaf.invoke(component.renderBufferRafId)
          } else {
            jest.runOnlyPendingTimers()
          }
        }
      })
    }

    // jsdom doesn't lay anything out.
    function setLayout(layout: {
      scrollTop: number
      scrollHeight: number
      clientHeight: number
    }) {
      for (const [key, value] of Object.entries(layout)) {
        Object.defineProperty(component.rootRef.current, key, {
          value,
          configurable: true,
          writable: true,
        })
      }
    }

    const farFromTheEnd = {
      scrollTop: 1000,
      scrollHeight: 100000,
      clientHeight: 500,
    }

    function scrollUp() {
      setLayout(farFromTheEnd)
      component.scrollTop = 2000
      component.onScroll()
      draw()
    }

    // The reader stays at the end while newer lines load.
    function scrollToEnd() {
      setLayout({ scrollTop: 0, scrollHeight: 0, clientHeight: 0 })
      component.maybeScheduleRender()
      draw()
    }

    function append(...lines: Line[]) {
      appendLines(component.props.logStore, "fe", lines)
      component.maybeScheduleRender()
      draw()
    }

    function numbered(name: string, count: number): string[] {
      return Array.from({ length: count }, (_, i) => `${name} ${i}\n`)
    }

    function shown(): string[] {
      return Array.from(container.querySelectorAll(".LogLine")).map((el) =>
        el.textContent!.trim()
      )
    }

    const notice = () => container.querySelector(".LogLine-notice")?.textContent
    const loading = "loading older lines…"
    const notKept = "some lines are no longer kept on this page"

    // Makes the store cut its oldest lines, keeping about this many bytes.
    function cutTo(byteCount: number) {
      let logStore = component.props.logStore
      let { maxLogLength } = logStore
      logStore.maxLogLength = 2 * byteCount
      logStore.ensureMaxLength()
      logStore.maxLogLength = maxLogLength
    }

    const newerLines = () => screen.queryByRole("button", { name: /Newer/ })

    it("renders bottom logs first", () => {
      // Make sure no logs have been rendered yet.
      expect(component.renderBufferRafId).toBeGreaterThan(0)
      expect(shown()).toEqual([])

      draw()
      expect(shown()).toEqual(numbered("line", 500).slice(250).map(trim))

      // The rest is rendered when the user scrolls up.
      scrollUp()
      expect(shown()).toEqual(numbered("line", 500).map(trim))
    })

    it("skips to the newest logs in a burst", () => {
      draw()
      append(...numbered("new", 1.5 * renderWindow))
      expect(shown()).toEqual(numbered("new", 375).slice(125).map(trim))

      scrollUp()
      expect(shown()).toHaveLength(initLineCount + 375)
      expect(shown()[0]).toEqual("line 0")
      expect(newerLines()).toBeNull()
    })

    it("stops following when the user scrolls up, but not when text shrinks", () => {
      draw()
      setLayout({ scrollTop: 400, scrollHeight: 900, clientHeight: 500 })
      component.scrollTop = 1000
      component.onScroll()
      expect(component.autoscroll).toEqual(true)

      setLayout({ scrollTop: 300, scrollHeight: 900, clientHeight: 500 })
      component.onScroll()
      expect(component.autoscroll).toEqual(false)
    })

    it("holds newer lines back while the user reads", () => {
      draw()
      scrollUp()
      append("newer\n")
      expect(shown()).not.toContain("newer")

      act(() => newerLines()!.click())
      draw()
      expect(shown()).toContain("newer")
      expect(component.autoscroll).toEqual(true)
      expect(newerLines()).toBeNull()
    })

    it("keeps the lines on the page when the store cuts them", () => {
      draw()
      scrollUp()
      let before = shown()

      append(...numbered("new", 100))
      cutTo(200)
      let left = component.props.logStore.manifestLog("fe")
      expect(left.length).toBeLessThan(100)
      component.maybeScheduleRender()
      draw()
      expect(shown()).toEqual(before)
      expect(newerLines()).not.toBeNull()

      scrollToEnd()
      let after = left.map((line) => line.text)
      expect(shown()).toEqual([...before, ...after])
    })

    it("keeps cut lines when only an older line is left in the store", () => {
      let logStore = new LogStore()
      let addTo = (spanId: string, lines: string[]) =>
        appendLinesForManifestAndSpan(logStore, "fe", spanId, lines)
      addTo("build:1", ["unfinished"])
      addTo("pod:1", numbered("pod", 500))
      show(logStore)
      scrollUp()
      addTo("build:1", new Array(100).fill("x".repeat(100)))
      cutTo(2000)
      expect(logStore.manifestLog("fe")).toHaveLength(1)

      for (let i = 0; i < 3; i++) {
        scrollToEnd()
        setLayout(farFromTheEnd)
        addTo("build:1", ["x"])
        component.maybeScheduleRender()
        draw()
        expect(shown().slice(1)).toEqual(numbered("pod", 500).map(trim))
      }
    })

    it("has no cut lines while following", () => {
      draw()
      append(...numbered("new", 1000))
      cutTo(500)
      component.maybeScheduleRender()
      draw()
      expect(shown()).toEqual(
        component.props.logStore.manifestLog("fe").map((line) => line.text)
      )
      expect(shown().length).toBeLessThan(100)
    })

    it("has one element for a line that never ends", () => {
      draw()
      scrollUp()
      let lineCount = shown().length
      component.props.logStore.maxLogLength = 200_000
      for (const isReading of [true, false]) {
        component.autoscroll = !isReading
        setLayout({ scrollTop: 0, scrollHeight: 0, clientHeight: 0 })
        for (let i = 0; i < 60; i++) {
          append("x".repeat(10_000))
        }
        let endless = shown().filter((text) => /^x+$/.test(text))
        expect(endless).toHaveLength(1)
        expect(endless[0].length).toBeLessThanOrEqual(200_000)
      }
      expect(shown().length).toBeLessThanOrEqual(lineCount + 1)
    })

    it("limits how much of what was cut stays on the page", () => {
      draw()
      scrollUp()
      // The reader stays at the end, and the store cuts again and again.
      for (let i = 0; i < 60; i++) {
        append("x".repeat(99_999) + "\n")
        setLayout({ scrollTop: 0, scrollHeight: 0, clientHeight: 0 })
      }
      expect(shown().join("").length).toBeLessThan(4_100_000)
    })

    it("keeps the lines that lead up to an alert together", () => {
      let logStore = new LogStore()
      let lines = (name: string, ...texts: Line[]) =>
        appendLines(logStore, name, texts)
      lines("a", "a1\n", "a2\n")
      lines("b", "b1\n", { text: "b failed\n", level: "ERROR" } as Line)
      lines("a", { text: "a failed\n", level: "ERROR" } as Line)
      show(logStore, {
        manifestName: "",
        filterSet: filterSet({ level: FilterLevel.error }),
      })
      let texts = Array.from(
        container.querySelectorAll(".LogLine-content")
      ).map((el) => el.textContent!.trim())
      expect(texts).toEqual(["b1", "b failed", "a1", "a2", "a failed"])
      let links = Array.from(container.querySelectorAll(".LogLine-alertNav"))
      expect(
        links.map((el) =>
          el.parentElement!.querySelector("code")!.textContent!.trim()
        )
      ).toEqual(["b1", "a1"])

      // It comes in at the end, though it leads up from an older line.
      lines("b", "b2\n", { text: "b failed again\n", level: "ERROR" } as Line)
      component.maybeScheduleRender()
      draw()
      expect(
        shown()
          .slice(-2)
          .map((text) => text.replace(/^b|\n/g, ""))
      ).toEqual(["b2… (more) …", "b failed again"])
    })

    it("fills the pane when its text shrinks or it gets wider", () => {
      let resized = () => {}
      ;(global as any).ResizeObserver = class {
        constructor(callback: () => void) {
          resized = callback
        }
        observe() {}
        disconnect() {}
      }
      let logStore = new LogStore()
      appendLines(logStore, "fe", numbered("line", 5000))
      show(logStore)
      expect(shown()).toHaveLength(renderWindow)

      // Each line is 1px high.
      setLayout({ scrollTop: 0, scrollHeight: 0, clientHeight: 800 })
      Object.defineProperty(component.rootRef.current, "scrollHeight", {
        get: () => shown().length,
      })
      resized()
      draw()
      expect(shown().length).toBeGreaterThanOrEqual(1600)
      expect(component.autoscroll).toEqual(true)

      // Large text again: the page gets shorter again as lines come in.
      component.rootRef.current.clientHeight = 20
      for (let i = 0; i < 10; i++) {
        append("more\n")
      }
      expect(shown().length).toBeLessThanOrEqual(2 * renderWindow)
    })

    it("loads older lines that are far away in small steps", () => {
      let logStore = new LogStore()
      appendLines(logStore, "fe", numbered("line", 5000))
      show(logStore)
      setLayout(farFromTheEnd)
      component.rootRef.current.scrollTop = 5000
      component.scrollTop = 6000
      component.onScroll()
      act(() => fakeRaf.invoke(component.renderBufferRafId!))
      expect(component.renderBufferRafId).toBeFalsy()
      expect(shown()).toHaveLength(2 * renderWindow)

      // Unless the reader gets close to them.
      component.rootRef.current.scrollTop = 500
      component.onScroll()
      expect(component.renderBufferRafId).toBeGreaterThan(0)

      draw()
      expect(shown()).toHaveLength(5000)
      expect(shown()[0]).toEqual("line 0")
    })

    it("says while reading that older lines are loading", () => {
      let logStore = new LogStore()
      appendLines(logStore, "fe", numbered("line", 1000))
      show(logStore)
      expect(notice()).toEqual("")

      // Draw once, far from the start.
      setLayout({ ...farFromTheEnd, scrollTop: 5000 })
      component.scrollTop = 6000
      component.onScroll()
      act(() => fakeRaf.invoke(component.renderBufferRafId!))
      expect(notice()).toEqual(loading)
      draw()
      expect(shown()).toHaveLength(1000)
      expect(notice()).toEqual("")
    })

    it("says while reading that a log has lost lines", () => {
      let logStore = new LogStore()
      appendLines(logStore, "quiet", numbered("quiet".padEnd(40), 10))
      let addTo = (spanId: string, lines: string[]) =>
        appendLinesForManifestAndSpan(logStore, "fe", spanId, lines)
      addTo("build:1", numbered("build".padEnd(40), 10))
      addTo("pod:1", numbered("pod".padEnd(40), 1000))
      show(logStore)
      cutTo(15_000)
      expect(logStore.manifestLog("quiet")).toHaveLength(10)
      expect(logStore.manifestLog("fe").length).toBeLessThan(1000)

      let read = (manifestName: string, starred?: string[]) => {
        show(logStore, { manifestName }, undefined, starred)
        expect(notice()).toEqual("")
        scrollUp()
        return notice()
      }
      expect(read("fe")).toEqual(notKept)
      expect(read("")).toEqual(notKept)
      expect(read("quiet")).toEqual("")
      expect(read(ResourceName.starred, ["quiet", "fe"])).toEqual(notKept)
      expect(read(ResourceName.starred, ["quiet"])).toEqual("")

      logStore.removeSpans(["build:1", "pod:1"])
      addTo("pod:1", numbered("fresh".padEnd(40), 300))
      expect(read("")).toEqual("")
    })

    it("only counts lost lines that the source filter would show", () => {
      let logStore = new LogStore()
      let addTo = (spanId: string, lines: string[]) =>
        appendLinesForManifestAndSpan(logStore, "fe", spanId, lines)
      addTo("pod:1", numbered("pod".padEnd(40), 1000))
      addTo("build:1", numbered("build".padEnd(40), 20))
      show(logStore)
      cutTo(5000)
      expect(logStore.manifestLog("fe").length).toBeLessThan(1000)
      let read = (source: FilterSource) => {
        show(logStore, { filterSet: filterSet({ source }) })
        scrollUp()
        return notice()
      }
      expect(read(FilterSource.runtime)).toEqual(notKept)
      expect(read(FilterSource.build)).toEqual("")
    })

    it("says so when lines below the build header are cut while loading", () => {
      let logStore = new LogStore()
      appendLines(logStore, "fe", [
        { text: "Build\n", fields: { buildEvent: "init" } },
        ...numbered("line".padEnd(40), 3000),
      ])
      show(logStore)
      setLayout({ ...farFromTheEnd, scrollTop: 5000 })
      component.scrollTop = 6000
      component.onScroll()
      act(() => fakeRaf.invoke(component.renderBufferRafId!))
      expect(shown()[0]).toEqual("Build")

      cutTo(40_000)
      component.maybeScheduleRender()
      draw()
      expect(shown()[1]).not.toMatch(/ 0$/)
      expect(notice()).toEqual(notKept)
    })

    it("says so when a log loses lines while text is selected", () => {
      draw()
      scrollUp()
      expect(notice()).toEqual("")
      let before = shown()
      let lines = container.querySelectorAll(".LogLine")
      document.getSelection()!.setBaseAndExtent(document.body, 0, lines[9], 1)
      append(...numbered("new", 100))
      cutTo(200)
      scrollToEnd()
      expect(shown()).toEqual(before)
      expect(notice()).toEqual(notKept)
    })

    it("empties the page when logs are cleared", () => {
      draw()
      scrollUp()
      append(...numbered("new", 100))
      cutTo(200)

      // The resource logs again before the page is drawn.
      component.props.logStore.removeSpans(["fe"])
      append("fresh\n")
      expect(shown()).toEqual(["fresh"])
      expect(component.autoscroll).toEqual(true)
    })

    it("leaves selected text alone", () => {
      draw()
      let before = shown()
      let lines = container.querySelectorAll(".LogLine")
      document.getSelection()!.setBaseAndExtent(document.body, 0, lines[9], 1)

      append(...numbered("new", 3 * renderWindow))
      expect(shown()).toEqual(before)
      expect(newerLines()).not.toBeNull()

      document.getSelection()!.removeAllRanges()
      document.dispatchEvent(new Event("selectionchange"))
      draw()
      expect(shown()[249]).toEqual("new 749")
    })

    it("doesn't use an old link after a reconnect", () => {
      let logStore = new LogStore()
      appendLines(logStore, "fe", numbered("line", 1000))
      Element.prototype.scrollIntoView = () => {}
      let { reconnect } = show(logStore, {}, 100)
      expect(component.autoscroll).toEqual(false)

      let nextStore = new LogStore()
      appendLines(nextStore, "fe", numbered("next", 1000))
      reconnect(nextStore)
      draw()
      expect(component.autoscroll).toEqual(true)
      expect(shown()[249]).toEqual("next 999")
    })

    it("updates a line in place", () => {
      append("Pending")
      append(" ... ", " Ready\n")
      expect(shown().slice(-2)).toEqual(["line 499", "Pending ...  Ready"])
    })

    it("keeps only the newest build header", () => {
      append({ text: "build 1\n", fields: { buildEvent: "init" } })
      append({ text: "build 2\n", fields: { buildEvent: "init" } })
      append(...numbered("new", 3 * renderWindow))
      expect(shown()).toHaveLength(renderWindow + 1)
      expect(shown()[0]).toEqual("build 2")

      // It is in its place when older lines load.
      scrollUp()
      expect(shown().slice(499, 503)).toEqual([
        "line 499",
        "build 1",
        "build 2",
        "new 0",
      ])
    })
  })

  describe("a link to a line", () => {
    function renderLink(lineId: (logStore: LogStore) => number) {
      let logStore = new LogStore()
      appendLines(
        logStore,
        "fe",
        Array.from({ length: 1000 }, (_, i) => `line ${i}\n`)
      )
      logStore.maxLogLength = 900 * minLineLength
      logStore.ensureMaxLength()
      let ref = createRef<OverviewLogComponent>()
      let state = { lineId: lineId(logStore) }
      let scrolledTo: string[] = []
      Element.prototype.scrollIntoView = function () {
        scrolledTo.push(this.textContent!.trim())
      }
      render(
        <MemoryRouter initialEntries={[{ pathname: "/", state }]}>
          <SyncRafProvider>
            <LogStoreProvider value={logStore}>
              <OverviewLogPane
                manifestName="fe"
                filterSet={{
                  source: FilterSource.all,
                  level: FilterLevel.all,
                  term: EMPTY_FILTER_TERM,
                }}
                innerRef={ref}
              />
            </LogStoreProvider>
          </SyncRafProvider>
        </MemoryRouter>
      )
      return { component: ref.current!, scrolledTo }
    }

    afterEach(() => {
      delete (Element.prototype as any).scrollIntoView
    })

    it("scrolls to the line after the store has cut others", () => {
      let { component, scrolledTo } = renderLink(
        (logStore) => logStore.lines.find((l) => l.text === "line 700\n")!.id
      )
      expect(scrolledTo).toEqual(["line 700"])
      expect(component.autoscroll).toEqual(false)
    })

    it("follows the log if the line is gone", () => {
      let { component } = renderLink(() => 1)
      expect(screen.getByText("line 999")).toBeInTheDocument()
      expect(component.autoscroll).toEqual(true)
    })
  })
})

function trim(text: string) {
  return text.trim()
}

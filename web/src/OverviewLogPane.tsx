import React, { Component } from "react"
import { useNavigate, useLocation } from "react-router"
import styled, { keyframes } from "styled-components"
import { FilterSet, filterSetsEqual } from "./logfilters"
import "./LogLine.scss"
import "./LogPane.scss"
import LogStore, { indexFrom, minLineLength, useLogStore } from "./LogStore"
import { DISPLAY_LOG_PROLOGUE_LENGTH, LogDisplay } from "./logs"
import PathBuilder, { usePathBuilder } from "./PathBuilder"
import { RafContext, useRaf } from "./raf"
import { useStarredResources } from "./StarredResourcesContext"
import { Color, FontSize, SizeUnit } from "./style-helpers"
import Anser from "./third-party/anser/index.js"
import { LogLine, ResourceName } from "./types"

// The number of lines to display before an error.
export const PROLOGUE_LENGTH = DISPLAY_LOG_PROLOGUE_LENGTH

type OverviewLogComponentProps = {
  manifestName: string
  pathBuilder: PathBuilder
  logStore: LogStore
  raf: RafContext
  filterSet: FilterSet
  navigate: ReturnType<typeof useNavigate>
  scrollToLineId: number | null
  starredResources: string[]
}

let LogPaneFrame = styled.div`
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
`

let LogPaneRoot = styled.section`
  padding: 0 0 ${SizeUnit(0.25)} 0;
  background-color: ${Color.gray10};
  width: 100%;
  height: 100%;
  overflow-y: auto;
  box-sizing: border-box;
  font-size: ${FontSize.smallest};
`

const blink = keyframes`
0% {
  opacity: 1;
}
50% {
  opacity: 0;
}
100% {
  opacity: 1;
}
`

let LogEnd = styled.div`
  animation: ${blink} 1s infinite;
  animation-timing-function: ease;
  padding-top: ${SizeUnit(0.25)};
  padding-left: ${SizeUnit(0.625)};
  font-size: var(--log-font-scale);
`

let NewerLinesButton = styled.button`
  position: absolute;
  right: ${SizeUnit(0.5)};
  bottom: ${SizeUnit(0.5)};
  z-index: 2;
  padding: ${SizeUnit(0.125)} ${SizeUnit(0.5)};
  color: ${Color.white};
  background-color: ${Color.gray30};
  border: 1px solid ${Color.blue};
  border-radius: 4px;
  cursor: pointer;
  user-select: none;
`

let anser = new Anser()

function newLineEl(
  line: LogLine,
  showManifestPrefix: boolean,
  extraClasses: string[]
): Element {
  let text = line.text
  let level = line.level
  let buildEvent = line.buildEvent
  let classes = ["LogLine"]
  classes.push(...extraClasses)
  if (level === "WARN") {
    classes.push("is-warning")
  } else if (level === "ERROR") {
    classes.push("is-error")
  }
  if (buildEvent === "init") {
    classes.push("is-buildEvent")
    classes.push("is-buildEvent-init")

    if (showManifestPrefix) {
      // For build event lines, we put the manifest name is a suffix
      // rather than a prefix, because it looks nicer.
      text += ` • ${line.manifestName}`
    } else {
      // If we're viewing a single resource, we should make the build event log
      // lines sticky, so that we always know context of the current logs.
      classes.push("is-sticky")
    }
  }
  if (buildEvent === "fallback") {
    classes.push("is-buildEvent")
    classes.push("is-buildEvent-fallback")
  }
  let span = document.createElement("span")
  span.setAttribute("data-line-id", String(line.id))
  span.classList.add(...classes)

  if (showManifestPrefix && buildEvent !== "init") {
    let prefix = document.createElement("span")
    let name = line.manifestName
    if (!name) {
      name = "(global)"
    }
    prefix.title = name
    prefix.className = "logLinePrefix"
    prefix.innerHTML = anser.escapeForHtml(name)
    span.appendChild(prefix)
  }

  let code = document.createElement("code")
  code.classList.add("LogLine-content")

  // newline ensures this takes up at least one line
  let spacer = "\n"
  code.innerHTML = anser.linkify(
    anser.ansiToHtml(anser.escapeForHtml(text) + spacer, {
      // Let anser colorize the html as it appears from various consoles
      use_classes: false,
    })
  )
  span.appendChild(code)
  return span
}

// A line that belongs on the page.
type Item = {
  // The order on the page. This is the id of the line, except for lines that lead
  // up to an alert: they have the last keys before it.
  key: number
  line: LogLine
}

type MountedItem = Item & {
  el: Element
  // The classes that depend on the lines around it, and those lines.
  extraClasses: string
  prev?: LogLine
  next?: LogLine
}

// Leaves room for the lines that lead up to an alert.
const keyStep = 1 / 8

function indexFromKey(items: Item[], key: number): number {
  return indexFrom(items, key, (item) => item.key)
}

// The number of lines to render at a time.
export const renderWindow = 250

// New logs can arrive many times per second. Drawing them all at once is much
// cheaper than drawing them as they come.
const drawIntervalMs = 250

// Time between two loads of older lines that are far from what the reader sees.
const historyIntervalMs = 100

// How far from the end of the log still counts as being at the end, so that
// brushing a trackpad doesn't stop following.
const endTolerancePx = 8

// React is not a great system for rendering logs.
// React has to build a virtual DOM, diffs the virtual DOM, and does
// spot updates of the actual DOM.
//
// But logs are append-only, so this wastes a lot of CPU doing diffs
// for things that never change. Other components (like xtermjs) manage
// rendering directly, but have a thin React wrapper to mount the component.
// So we use that rendering strategy here.
//
// This means that we can't use other react components (like styled-components)
// and have to use plain css + HTML.
//
// The LogStore has the only list of lines. The page shows one range of it, plus
// the current build header, and renderBuffer() makes the page match:
// - While following the log, the range is its newest lines.
// - While reading, the range only grows: older lines load until the start of
//   the log, and newer lines when the reader gets near them.
//
// The LogStore cuts old lines to save memory. While reading, lines that are on
// the page stay there, so that the reader keeps their place.
export class OverviewLogComponent extends Component<
  OverviewLogComponentProps,
  { hasNewer: boolean }
> {
  state = { hasNewer: false }

  autoscroll: boolean = true
  needsScrollToLine: boolean = false

  // The element containing all the log lines.
  rootRef: React.RefObject<any> = React.createRef()

  // The blinking cursor at the end of the component.
  private cursorRef: React.RefObject<HTMLParagraphElement> = React.createRef()
  private noticeRef: React.RefObject<HTMLDivElement> = React.createRef()

  // Track the scrollTop of the root element to see if the user is scrolling upwards.
  scrollTop: number = -1

  // Timer for tracking autoscroll.
  autoscrollRafId: number | null = null

  // Timer for tracking render
  renderBufferRafId: number | null = null

  // Timer for drawing new logs, and when we last drew.
  private drawTimerId: number | null = null
  private lastDrawMs: number = 0

  // Timer for loading older lines.
  private historyTimerId: number | null = null

  // Draws again when the pane or its text changes size.
  private resizeObserver?: ResizeObserver

  // What is on the page, in order of key.
  private mounted: MountedItem[] = []

  // The first item of the range on the page. The build header may be above it.
  private firstKey: number = 0

  // Everything up to this key has either been on the page or doesn't match the
  // filter.
  private shownThrough: number = 0

  // How many lines to keep on the page while following.
  private followLines: number = renderWindow

  // Whether selected text is holding the page still.
  private held: boolean = false

  // The lines that match the filter, for one revision of the LogStore.
  private matching: { revision: number; stars: string[]; items: Item[] } = {
    revision: -1,
    stars: [],
    items: [],
  }

  private seenClearCount: number = 0

  private logDisplay: LogDisplay

  constructor(props: OverviewLogComponentProps) {
    super(props)

    this.logDisplay = new LogDisplay(props.filterSet)
    this.onScroll = this.onScroll.bind(this)
    this.onKeyDown = this.onKeyDown.bind(this)
    this.onLogUpdate = this.onLogUpdate.bind(this)
    this.onSelectionChange = this.onSelectionChange.bind(this)
    this.maybeScheduleRender = this.maybeScheduleRender.bind(this)
    this.renderBuffer = this.renderBuffer.bind(this)
    this.showNewest = this.showNewest.bind(this)
  }

  scrollCursorIntoView() {
    if (this.cursorRef.current?.scrollIntoView) {
      this.cursorRef.current.scrollIntoView()
    }
  }

  onLogUpdate() {
    if (this.drawTimerId) {
      return
    }
    let waitMs = this.lastDrawMs + drawIntervalMs - Date.now()
    if (waitMs <= 0) {
      this.maybeScheduleRender()
      return
    }
    this.drawTimerId = window.setTimeout(() => {
      this.drawTimerId = null
      this.maybeScheduleRender()
    }, waitMs)
  }

  componentDidUpdate(prevProps: OverviewLogComponentProps) {
    let logStoreChanged = prevProps.logStore !== this.props.logStore
    if (logStoreChanged) {
      prevProps.logStore.removeUpdateListener(this.onLogUpdate)
      this.props.logStore.addUpdateListener(this.onLogUpdate)
    }

    if (
      logStoreChanged ||
      prevProps.manifestName !== this.props.manifestName ||
      !filterSetsEqual(prevProps.filterSet, this.props.filterSet)
    ) {
      // A new LogStore numbers its lines anew, so an old link means nothing.
      this.resetRender(!logStoreChanged)
      this.maybeScheduleRender()
    }
  }

  componentDidMount() {
    let rootEl = this.rootRef.current
    if (!rootEl) {
      return
    }

    rootEl.addEventListener("scroll", this.onScroll, {
      passive: true,
    })
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(this.maybeScheduleRender)
      this.resizeObserver.observe(rootEl)
      // The cursor is as wide as the lines and scales with their text.
      this.resizeObserver.observe(this.cursorRef.current!)
    }
    document.addEventListener("selectionchange", this.onSelectionChange)
    this.resetRender(true)
    this.maybeScheduleRender()

    this.props.logStore.addUpdateListener(this.onLogUpdate)
  }

  componentWillUnmount() {
    this.props.logStore.removeUpdateListener(this.onLogUpdate)
    this.resizeObserver?.disconnect()
    document.removeEventListener("selectionchange", this.onSelectionChange)
    this.cancelTimers()

    let rootEl = this.rootRef.current
    if (!rootEl) {
      return
    }
    rootEl.removeEventListener("scroll", this.onScroll)
  }

  private cancelTimers() {
    if (this.historyTimerId) {
      window.clearTimeout(this.historyTimerId)
      this.historyTimerId = null
    }
    if (this.drawTimerId) {
      window.clearTimeout(this.drawTimerId)
      this.drawTimerId = null
    }
    if (this.renderBufferRafId) {
      this.props.raf.cancelAnimationFrame(this.renderBufferRafId)
      this.renderBufferRafId = 0
    }
    if (this.autoscrollRafId) {
      this.props.raf.cancelAnimationFrame(this.autoscrollRafId)
      this.autoscrollRafId = 0
    }
  }

  // How far the end of the log is below the bottom of the pane.
  private distanceToEnd(): number {
    let rootEl = this.rootRef.current
    return rootEl.scrollHeight - rootEl.clientHeight - rootEl.scrollTop
  }

  // Whether the reader could soon scroll past the first line on the page.
  private isNearStart(): boolean {
    let { scrollTop, clientHeight } = this.rootRef.current
    return scrollTop < 2 * clientHeight
  }

  onScroll() {
    let rootEl = this.rootRef.current
    if (!rootEl) {
      return
    }

    let scrollTop = rootEl.scrollTop
    let oldScrollTop = this.scrollTop

    this.scrollTop = scrollTop
    if (oldScrollTop === -1) {
      return
    }

    if (this.autoscroll) {
      // The browser also scrolls up when the text shrinks or the pane grows.
      // Then we're still at the end.
      let scrolledUp =
        scrollTop < oldScrollTop && this.distanceToEnd() > endTolerancePx
      let scrolledSideways = scrollTop !== oldScrollTop && rootEl.scrollLeft > 0
      if (scrolledUp || scrolledSideways) {
        this.autoscroll = false
        this.maybeScheduleRender()
      }
      return
    }

    // If we're not autoscrolling, and the user scrolled down or back from the
    // side, we may have to re-engage the autoscroll.
    if (scrollTop >= oldScrollTop) {
      if (this.state.hasNewer) {
        this.maybeScheduleRender()
      }
      this.maybeEngageAutoscroll()
    } else if (this.historyTimerId && this.isNearStart()) {
      this.maybeScheduleRender()
    }
  }

  onKeyDown(e: React.KeyboardEvent) {
    let hasModifier = e.shiftKey || e.ctrlKey || e.altKey || e.metaKey
    if (e.key === "End" && !hasModifier && this.state.hasNewer) {
      e.preventDefault()
      this.showNewest()
    }
  }

  onSelectionChange() {
    if (this.held && !this.hasSelection()) {
      this.maybeScheduleRender()
    }
  }

  // Whether any text in the pane is selected, wherever the selection began.
  private hasSelection(): boolean {
    let selection = document.getSelection()
    return (
      !!selection &&
      !selection.isCollapsed &&
      selection.containsNode(this.rootRef.current, true)
    )
  }

  // Go to the end of the log, and follow it.
  showNewest() {
    if (this.hasSelection()) {
      document.getSelection()?.removeAllRanges()
    }
    this.rootRef.current.scrollLeft = 0
    this.needsScrollToLine = false
    this.autoscroll = true
    this.maybeScheduleRender()
  }

  private maybeEngageAutoscroll() {
    // We don't expect new log lines in snapshots. So when we scroll down, we don't need
    // to worry about re-engaging autoscroll.
    if (this.props.pathBuilder.isSnapshot()) {
      return
    }

    if (this.needsScrollToLine) {
      return
    }

    if (this.autoscrollRafId) {
      this.props.raf.cancelAnimationFrame(this.autoscrollRafId)
    }

    this.autoscrollRafId = this.props.raf.requestAnimationFrame(() => {
      this.autoscrollRafId = 0
      if (!this.state.hasNewer && this.computeAutoScroll()) {
        this.autoscroll = true
        this.maybeScheduleRender()
      }
    })
  }

  // Compute whether we should auto-scroll from the state of the DOM.
  // This forces a layout, so should be used sparingly.
  private computeAutoScroll(): boolean {
    let rootEl = this.rootRef.current
    if (!rootEl) {
      return true
    }

    // Always auto-scroll when we're recovering from a loading screen.
    let cursorEl = this.cursorRef.current
    if (!cursorEl) {
      return true
    }

    // Never auto-scroll if we're horizontally scrolled.
    if (rootEl.scrollLeft) {
      return false
    }

    let lastElInView =
      cursorEl.getBoundingClientRect().bottom <=
      rootEl.getBoundingClientRect().bottom
    return lastElInView
  }

  // Empty the page, and start over from the props.
  resetRender(useLink: boolean) {
    this.cancelTimers()
    this.mounted.forEach(({ el }) => el.remove())

    this.mounted = []
    this.firstKey = 0
    this.shownThrough = 0
    this.followLines = renderWindow
    this.held = false
    this.matching.revision = -1
    this.seenClearCount = this.props.logStore.clearCount
    this.scrollTop = -1

    this.needsScrollToLine =
      useLink && typeof this.props.scrollToLineId === "number"
    this.autoscroll = !this.needsScrollToLine
  }

  // Schedule a render job if there's not one already scheduled.
  maybeScheduleRender() {
    if (this.renderBufferRafId) return
    this.renderBufferRafId = this.props.raf.requestAnimationFrame(
      this.renderBuffer
    )
  }

  private spans() {
    let { manifestName, logStore, starredResources } = this.props
    if (!manifestName) {
      return logStore.allSpans()
    }
    if (manifestName === ResourceName.starred) {
      return Object.assign(
        {},
        ...starredResources.map((mn) => logStore.spansForManifest(mn))
      ) as ReturnType<LogStore["allSpans"]>
    }
    return logStore.spansForManifest(manifestName)
  }

  // The lines that match the filter.
  private matchingItems(): Item[] {
    let { logStore, starredResources, filterSet } = this.props
    if (
      this.matching.revision !== logStore.revision ||
      this.matching.stars !== starredResources
    ) {
      // A LogDisplay remembers lines between calls, so start with a new one.
      this.logDisplay = new LogDisplay(filterSet)
      let lines = this.logDisplay.filterLines(
        logStore.logHelper(this.spans(), 0).lines
      )
      let items = lines.map((line) => ({ key: line.id, line }))
      if (this.logDisplay.shouldDisplayPrologues()) {
        for (let i = items.length - 2; i >= 0; i--) {
          if (!this.logDisplay.matchesFilter(lines[i])) {
            items[i].key = items[i + 1].key - keyStep
          }
        }
      }
      this.matching = {
        revision: logStore.revision,
        stars: starredResources,
        items,
      }
    }
    return this.matching.items
  }

  // What the page can show. While reading, that includes lines that the LogStore
  // has cut since they came on the page, up to the size of a full LogStore.
  private displayItems(): Item[] {
    let matching = this.matchingItems()
    if (this.autoscroll) {
      return matching
    }

    let { logStore } = this.props
    let budget = logStore.maxLogLength
    let result: Item[] = []
    let next = matching.length - 1
    for (let i = this.mounted.length - 1; i >= 0; i--) {
      let { key, line } = this.mounted[i]
      while (next >= 0 && matching[next].key > key) {
        result.push(matching[next--])
      }
      if (matching[next]?.key !== key && !logStore.hasLine(line.id)) {
        budget -= Math.max(line.text.length, minLineLength)
        if (budget >= 0) {
          result.push({ key, line })
        }
      }
    }
    while (next >= 0) {
      result.push(matching[next--])
    }
    return result.reverse()
  }

  // The range of items that belongs on the page now. `end` is exclusive.
  private chooseRange(
    items: Item[],
    isNearEnd: boolean
  ): { start: number; end: number } {
    if (this.needsScrollToLine && items.length) {
      let id = this.props.scrollToLineId
      let index = items.findIndex(({ line }) => line.id === id)
      if (index !== -1) {
        return {
          start: Math.max(0, index - renderWindow),
          end: Math.min(items.length, index + renderWindow),
        }
      }
      // The line has been cut, or doesn't match the filter.
      this.needsScrollToLine = false
      this.autoscroll = true
    }

    let newest = Math.max(0, items.length - this.followLines)
    if (!this.mounted.length) {
      return { start: newest, end: items.length }
    }

    let start = indexFromKey(items, this.firstKey)
    if (this.autoscroll) {
      let tooMany = items.length - start > 2 * this.followLines
      return {
        start: tooMany ? newest : Math.min(start, newest),
        end: items.length,
      }
    }

    let end = indexFromKey(items, this.shownThrough)
    if (items[end]?.key === this.shownThrough) {
      end++
    }
    if (isNearEnd) {
      end = Math.min(items.length, end + renderWindow)
    }
    return { start: Math.max(0, start - renderWindow), end }
  }

  // Make the page match the LogStore.
  //
  // Each invocation of this method renders up to 2x renderWindow logs.
  // If there are still logs left to render, it yields the thread and schedules
  // another render.
  renderBuffer() {
    this.renderBufferRafId = 0
    this.lastDrawMs = Date.now()

    let root = this.rootRef.current
    if (!root || !this.cursorRef.current) {
      return
    }

    let { logStore } = this.props
    if (this.seenClearCount !== logStore.clearCount) {
      this.resetRender(false)
    }

    let items = this.displayItems()
    this.held = this.mounted.length > 0 && this.hasSelection()
    if (this.held) {
      // Any change to the page could lose the selection.
      let lastKey = items[items.length - 1]?.key ?? 0
      this.setHasNewer(lastKey > this.shownThrough)
      this.showNotice(items)
      return
    }

    // After a change to the page, these would make the browser lay it out twice.
    let isNearStart = this.isNearStart()
    let isNearEnd = this.distanceToEnd() <= root.clientHeight

    let { start, end } = this.chooseRange(items, isNearEnd)
    this.mountItems(items, start, end)

    this.firstKey = items[start]?.key ?? 0
    this.shownThrough =
      end < items.length
        ? Math.max(this.shownThrough, items[end - 1]?.key ?? 0)
        : logStore.lastSegmentId
    this.setHasNewer(end < items.length)
    this.showNotice(items)

    if (this.autoscroll) {
      this.scrollCursorIntoView()
      if (start > 0 && root.scrollHeight < 2 * root.clientHeight) {
        // Not enough to fill the pane, with some room to scroll up.
        this.followLines *= 2
        this.maybeScheduleRender()
      } else if (root.scrollHeight > 8 * root.clientHeight) {
        this.followLines = Math.max(renderWindow, this.followLines / 2)
      }
      return
    }

    if (this.needsScrollToLine && items.length) {
      this.mounted
        .find(({ line }) => line.id === this.props.scrollToLineId)
        ?.el.scrollIntoView({ block: "center" })
      this.needsScrollToLine = false
    }

    if ((start > 0 && isNearStart) || (end < items.length && isNearEnd)) {
      this.maybeScheduleRender()
    } else if (start > 0 && !this.historyTimerId) {
      this.historyTimerId = window.setTimeout(() => {
        this.historyTimerId = null
        // Safari has no requestIdleCallback.
        let whenIdle = window.requestIdleCallback ?? window.setTimeout
        whenIdle(this.maybeScheduleRender)
      }, historyIntervalMs)
    }
  }

  // While reading, says what is missing from the page.
  private showNotice(items: Item[]) {
    let text = ""
    if (this.autoscroll) {
      text = ""
    } else if (items[0]?.key < this.firstKey) {
      text = "loading older lines…"
    } else if (this.hasCut()) {
      text = "some lines are no longer kept on this page"
    }
    let notice = this.noticeRef.current!
    if (notice.textContent !== text) {
      notice.textContent = text
    }
  }

  // Whether the LogStore has cut any line of the logs shown here.
  private hasCut(): boolean {
    return Object.values(this.spans()).some(
      ({ hasCut, spanId }) =>
        hasCut && this.logDisplay.matchesSourceFilter(spanId)
    )
  }

  private setHasNewer(hasNewer: boolean) {
    if (this.state.hasNewer !== hasNewer) {
      this.setState({ hasNewer })
    }
  }

  // The newest build header, unless it is in the range itself.
  private headerAbove(items: Item[], start: number, end: number): number[] {
    let mn = this.props.manifestName
    if (!mn || mn === ResourceName.starred) {
      return []
    }
    let i = end - 1
    while (i >= 0 && items[i].line.buildEvent !== "init") {
      i--
    }
    return i >= 0 && i < start ? [i] : []
  }

  // Put exactly this range and the current build header on the page. Elements
  // of lines that were there and haven't changed stay as they are.
  private mountItems(items: Item[], start: number, end: number) {
    let old = this.mounted
    let nextOld = 0
    this.mounted = []

    // Elements that go next to each other are inserted in one piece.
    let added = document.createDocumentFragment()
    let addedCount = 0

    let mount = (i: number) => {
      let { key, line } = items[i]
      let prev = items[i - 1]?.line
      let next = items[i + 1]?.line
      while (old[nextOld]?.key < key) {
        old[nextOld++].el.remove()
      }

      let existing = old[nextOld]?.key === key ? old[nextOld++] : null
      if (existing && addedCount) {
        existing.el.before(added)
        addedCount = 0
      }
      if (
        existing &&
        existing.line === line &&
        existing.prev === prev &&
        existing.next === next
      ) {
        this.mounted.push(existing)
        return
      }

      let extraClasses = this.extraClasses(prev, line, next)
      let el = existing?.el
      if (
        !el ||
        existing?.line.text !== line.text ||
        existing?.extraClasses !== extraClasses
      ) {
        el = this.newMountedEl(line, extraClasses)
        if (existing) {
          existing.el.replaceWith(el)
        } else {
          added.append(el)
          addedCount++
        }
      }
      this.mounted.push({ key, line, el, extraClasses, prev, next })
    }

    this.headerAbove(items, start, end).forEach(mount)
    for (let i = start; i < end; i++) {
      mount(i)
    }
    while (nextOld < old.length) {
      old[nextOld++].el.remove()
    }
    this.cursorRef.current?.before(added)
  }

  // Creates a DOM element with a permalink to an alert.
  newAlertNavEl(line: LogLine) {
    let div = document.createElement("button")
    div.className = "LogLine-alertNav"
    div.innerHTML = "… (more) …"
    div.onclick = (e) => {
      this.props.navigate(
        this.props.pathBuilder.encpath`/r/${line.manifestName}/overview`,
        { state: { lineId: line.id } }
      )
    }
    return div
  }

  // The classes of a line that depend on the lines around it.
  private extraClasses(
    prev: LogLine | undefined,
    line: LogLine,
    next: LogLine | undefined
  ): string {
    let extraClasses = []
    if (prev && prev.manifestName !== line.manifestName) {
      extraClasses.push("is-contextChange")
    }

    if (!this.logDisplay.shouldDisplayPrologues()) {
      return extraClasses.join(" ")
    }

    // Lines that don't match are here because they lead up to one that does.
    let display = this.logDisplay
    let matches = display.matchesLevelFilter(line)
    if (matches && next?.level !== line.level) {
      extraClasses.push("is-endOfAlert")
    }
    if (
      !matches &&
      !line.buildEvent &&
      (!prev || display.matchesLevelFilter(prev) || prev.buildEvent)
    ) {
      extraClasses.push("is-startOfAlert")
    }
    return extraClasses.join(" ")
  }

  private newMountedEl(line: LogLine, extraClasses: string): Element {
    let mn = this.props.manifestName
    let showManifestName = !mn || mn === ResourceName.starred
    let classes = extraClasses ? extraClasses.split(" ") : []
    let el = newLineEl(line, showManifestName, classes)
    if (classes.includes("is-startOfAlert")) {
      el.appendChild(this.newAlertNavEl(line))
    }
    return el
  }

  render() {
    return (
      <LogPaneFrame>
        <LogPaneRoot
          ref={this.rootRef}
          aria-label="Log pane"
          tabIndex={0}
          onKeyDown={this.onKeyDown}
        >
          <div className="LogLine-notice" ref={this.noticeRef} />
          <LogEnd key="logEnd" className="logEnd" ref={this.cursorRef}>
            &#9608;
          </LogEnd>
        </LogPaneRoot>
        {this.state.hasNewer && (
          <NewerLinesButton type="button" onClick={this.showNewest}>
            ↓ Newer lines
          </NewerLinesButton>
        )}
      </LogPaneFrame>
    )
  }
}

export type OverviewLogPaneProps = {
  manifestName: string
  filterSet: FilterSet
  // Test-only: capture the underlying class component instance. React 18
  // dropped the ability to read an instance back from a render() call, so
  // tests that need to poke at OverviewLogComponent directly pass a ref here.
  innerRef?: React.Ref<OverviewLogComponent>
}

export default function OverviewLogPane(props: OverviewLogPaneProps) {
  const navigate = useNavigate()
  let location = useLocation() as any
  let pathBuilder = usePathBuilder()
  let logStore = useLogStore()
  let raf = useRaf()
  let starredContext = useStarredResources()

  return (
    <OverviewLogComponent
      ref={props.innerRef}
      manifestName={props.manifestName}
      pathBuilder={pathBuilder}
      logStore={logStore}
      raf={raf}
      filterSet={props.filterSet}
      navigate={navigate}
      scrollToLineId={location?.state?.lineId}
      starredResources={starredContext.starredResources}
    />
  )
}

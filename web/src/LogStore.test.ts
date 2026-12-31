import { logLinesToString } from "./logs"
import LogStore, { minLineLength } from "./LogStore"
import type { LogSegment, LogSpan } from "./webview"

describe("LogStore", () => {
  function now() {
    return new Date().toString()
  }

  function newGlobalSegment(text: string): LogSegment {
    return { text: text, time: now() }
  }
  function newGlobalLevelSegment(level: string, text: string): LogSegment {
    return { level: level, text: text, time: now() }
  }
  function newManifestSegment(name: string, text: string): LogSegment {
    return { spanId: name, text: text, time: now() }
  }

  it("handles simple printing", () => {
    let logs = new LogStore()
    logs.append({
      spans: { "": {} },
      segments: [newGlobalSegment("foo"), newGlobalSegment("bar")],
    })

    expect(logLinesToString(logs.allLog(), true)).toEqual("foobar")
  })

  it("handles caching", () => {
    let logs = new LogStore()
    logs.append({
      spans: { "": {} },
      segments: [newGlobalSegment("foo")],
      fromCheckpoint: 0,
      toCheckpoint: 1,
    })

    expect(logLinesToString(logs.allLog(), true)).toEqual("foo")
    expect(logs.lineCache[0].text).toEqual("foo")
    expect(logs.allLog()[0]).toStrictEqual(logs.allLog()[0])

    logs.append({
      spans: { "": {} },
      segments: [newGlobalSegment("bar")],
      fromCheckpoint: 1,
      toCheckpoint: 2,
    })

    expect(logLinesToString(logs.allLog(), true)).toEqual("foobar")
    expect(logs.lineCache[0].text).toEqual("foobar")
  })

  it("handles changing levels", () => {
    let logs = new LogStore()
    logs.append({
      spans: { "": {} },
      segments: [
        newGlobalLevelSegment("INFO", "foo"),
        newGlobalLevelSegment("DEBUG", "bar"),
        newGlobalLevelSegment("INFO", "baz"),
      ],
    })

    expect(logLinesToString(logs.allLog(), true)).toEqual("foo\nbar\nbaz")
  })

  it("handles prefixes in all logs", () => {
    let logs = new LogStore()
    logs.append({
      spans: { "": {}, fe: { manifestName: "fe" } },
      segments: [
        newGlobalSegment("line1\n"),
        newManifestSegment("fe", "line2\n"),
        newGlobalSegment("line3\n"),
      ],
    })

    expect(logLinesToString(logs.allLog(), true)).toEqual(
      "line1\nfe          ┊ line2\nline3"
    )
  })

  it("handles long-prefixes", () => {
    let logs = new LogStore()
    logs.append({
      spans: {
        "": {},
        "cockroachdb-frontend": { manifestName: "cockroachdb-frontend" },
      },
      segments: [
        newGlobalSegment("line1\n"),
        newManifestSegment("cockroachdb-frontend", "line2\n"),
        newGlobalSegment("line3\n"),
      ],
    })

    expect(logLinesToString(logs.allLog(), true)).toEqual(
      "line1\ncockroachdb…┊ line2\nline3"
    )
  })

  it("handles manifest logs", () => {
    let logs = new LogStore()
    logs.append({
      spans: { "": {}, fe: { manifestName: "fe" } },
      segments: [
        newGlobalSegment("line1\n"),
        newManifestSegment("fe", "line2\n"),
        newGlobalSegment("line3\n"),
      ],
    })

    expect(logLinesToString(logs.manifestLog("fe"), false)).toEqual("line2")
  })

  it("handles manifest spans with no segments", () => {
    let logs = new LogStore()
    logs.append({
      spans: {
        "": {},
        fe: { manifestName: "fe" },
        foo: { manifestName: "fe" },
      },
      segments: [
        newGlobalSegment("line1\n"),
        newManifestSegment("fe", "line2\n"),
        newGlobalSegment("line3\n"),
      ],
    })

    expect(logLinesToString(logs.manifestLog("fe"), false)).toEqual("line2")
  })

  it("handles multi-span manifest logs", () => {
    let logs = new LogStore()
    logs.append({
      spans: {
        "pod-a": { manifestName: "fe" },
        "pod-b": { manifestName: "fe" },
      },
      segments: [
        { spanId: "pod-a", text: "pod-a: line1\n", time: now() },
        { spanId: "pod-b", text: "pod-b: line2\n", time: now() },
        { spanId: "pod-a", text: "pod-a: line3\n", time: now() },
      ],
    })

    expect(logLinesToString(logs.manifestLog("fe"), false)).toEqual(
      "pod-a: line1\npod-b: line2\npod-a: line3"
    )
    expect(logLinesToString(logs.spanLog(["pod-a", "pod-b"]), false)).toEqual(
      "pod-a: line1\npod-b: line2\npod-a: line3"
    )
    expect(logLinesToString(logs.spanLog(["pod-a"]), false)).toEqual(
      "pod-a: line1\npod-a: line3"
    )
    expect(logLinesToString(logs.spanLog(["pod-b"]), false)).toEqual(
      "pod-b: line2"
    )
    expect(logLinesToString(logs.spanLog(["pod-b"]), false)).toEqual(
      "pod-b: line2"
    )
    expect(logLinesToString(logs.spanLog(["pod-c"]), false)).toEqual("")
  })

  it("handles incremental logs", () => {
    let logs = new LogStore()
    logs.append({
      spans: { "": {} },
      segments: [newGlobalSegment("line1\n"), newGlobalSegment("line2\n")],
      fromCheckpoint: 0,
      toCheckpoint: 2,
    })
    logs.append({
      spans: { "": {} },
      segments: [newGlobalSegment("line3\n"), newGlobalSegment("line4\n")],
      fromCheckpoint: 2,
      toCheckpoint: 4,
    })
    logs.append({
      spans: { "": {} },
      segments: [
        newGlobalSegment("line4\n"),
        newGlobalSegment("line4\n"),
        newGlobalSegment("line5\n"),
      ],
      fromCheckpoint: 2,
      toCheckpoint: 5,
    })
    expect(logLinesToString(logs.allLog(), true)).toEqual(
      "line1\nline2\nline3\nline4\nline5"
    )
  })

  it("handles progressLogs interleaved", () => {
    let logs = new LogStore()
    logs.append({
      spans: { "": {} },
      segments: [
        { text: "layer 1: Pending\n", fields: { progressID: "layer 1" } },
        { text: "layer 2: Pending\n", fields: { progressID: "layer 2" } },
        { text: "layer 3: Pending\n", fields: { progressID: "layer 3" } },
      ],
      fromCheckpoint: 0,
      toCheckpoint: 3,
    })

    expect(logLinesToString(logs.allLog(), true)).toEqual(
      "layer 1: Pending\nlayer 2: Pending\nlayer 3: Pending"
    )

    logs.append({
      segments: [
        { text: "layer 2: Finished\n", fields: { progressID: "layer 2" } },
      ],
      fromCheckpoint: 3,
      toCheckpoint: 4,
    })

    expect(logLinesToString(logs.allLog(), true)).toEqual(
      "layer 1: Pending\nlayer 2: Finished\nlayer 3: Pending"
    )
  })

  it("handles progressLogs adjacent", () => {
    let logs = new LogStore()
    logs.append({
      spans: { "": {} },
      segments: [
        { text: "layer 1: Pending\n", fields: { progressID: "layer 1" } },
      ],
      fromCheckpoint: 0,
      toCheckpoint: 1,
    })

    expect(logLinesToString(logs.allLog(), true)).toEqual("layer 1: Pending")

    logs.append({
      segments: [
        { text: "layer 1: Finished\n", fields: { progressID: "layer 1" } },
      ],
      fromCheckpoint: 1,
      toCheckpoint: 2,
    })

    expect(logLinesToString(logs.allLog(), true)).toEqual("layer 1: Finished")
  })

  it("handles last trace", () => {
    let logs = new LogStore()
    logs.append({
      spans: {
        "": {},
        "build:1": { manifestName: "fe" },
        "pod:1": { manifestName: "fe" },
        "build:2": { manifestName: "foo" },
        "pod:2": { manifestName: "foo" },
      },
      segments: [
        newManifestSegment("build:1", "build 1\n"),
        newManifestSegment("pod:1", "pod 1\n"),
        newManifestSegment("build:2", "build 2\n"),
        newManifestSegment("pod:2", "pod 2\n"),
        newManifestSegment("pod:1", "pod 1 line 2\n"),
      ],
    })

    expect(logLinesToString(logs.traceLog("build:1"), false)).toEqual(
      "build 1\npod 1\npod 1 line 2"
    )
  })

  it("handles trace ends at next build", () => {
    let logs = new LogStore()
    logs.append({
      spans: {
        "": {},
        "build:1": { manifestName: "fe" },
        "pod:1": { manifestName: "fe" },
        "build:2": { manifestName: "fe" },
        "pod:2": { manifestName: "fe" },
      },
      segments: [
        newManifestSegment("build:1", "build 1\n"),
        newManifestSegment("pod:1", "pod 1\n"),
        newManifestSegment("build:2", "build 2\n"),
        newManifestSegment("pod:2", "pod 2\n"),
      ],
    })

    expect(logLinesToString(logs.traceLog("build:1"), false)).toEqual(
      "build 1\npod 1"
    )
  })

  it("handles incremental logs", () => {
    let logs = new LogStore()
    logs.append({
      spans: {
        "": {},
        "build:1": { manifestName: "fe" },
      },
      segments: [
        newManifestSegment("build:1", "build 1\n"),
        newManifestSegment("build:1", "build 2\n"),
        newManifestSegment("build:1", "build 3\n"),
        newGlobalSegment("global line 1\n"),
      ],
      fromCheckpoint: 0,
      toCheckpoint: 4,
    })

    let patch = logs.manifestLogPatchSet("fe", 0)
    expect(logLinesToString(patch.lines, false)).toEqual(
      "build 1\nbuild 2\nbuild 3"
    )

    logs.append({
      spans: {
        "": {},
        "build:1": { manifestName: "fe" },
      },
      segments: [
        newGlobalSegment("global line 2\n"),
        newManifestSegment("build:1", "build 4\n"),
        newManifestSegment("build:1", "build 5\n"),
        newManifestSegment("build:1", "build 6\n"),
      ],
      fromCheckpoint: 4,
      toCheckpoint: 8,
    })

    let patch3 = logs.manifestLogPatchSet("fe", patch.checkpoint)
    expect(logLinesToString(patch3.lines, false)).toEqual(
      "build 4\nbuild 5\nbuild 6"
    )
  })

  it("handles incremental logs two spans", () => {
    let logs = new LogStore()
    logs.append({
      spans: {
        "build:1": { manifestName: "fe" },
      },
      segments: [
        newManifestSegment("build:1", "build 1\n"),
        newManifestSegment("build:1", "build 2\n"),
        newManifestSegment("build:1", "build 3\n"),
      ],
      fromCheckpoint: 0,
      toCheckpoint: 3,
    })

    let patch = logs.manifestLogPatchSet("fe", 0)
    expect(logLinesToString(patch.lines, false)).toEqual(
      "build 1\nbuild 2\nbuild 3"
    )

    logs.append({
      spans: {
        "build:2": { manifestName: "fe" },
      },
      segments: [
        newManifestSegment("build:2", "build 4\n"),
        newManifestSegment("build:2", "build 5\n"),
        newManifestSegment("build:2", "build 6\n"),
      ],
      fromCheckpoint: 3,
      toCheckpoint: 6,
    })

    let patch2 = logs.manifestLogPatchSet("fe", patch.checkpoint)
    expect(logLinesToString(patch2.lines, false)).toEqual(
      "build 4\nbuild 5\nbuild 6"
    )
  })

  it("handles incremental logs continuation", () => {
    let logs = new LogStore()
    logs.append({
      spans: {
        "": {},
        "build:1": { manifestName: "fe" },
      },
      segments: [
        newManifestSegment("build:1", "build 1\n"),
        newManifestSegment("build:1", "build 2\n"),
        newManifestSegment("build:1", "build ..."),
        newGlobalSegment("global line 1\n"),
      ],
      fromCheckpoint: 0,
      toCheckpoint: 4,
    })

    let patch = logs.manifestLogPatchSet("fe", 0)
    expect(logLinesToString(patch.lines, false)).toEqual(
      "build 1\nbuild 2\nbuild ..."
    )

    let patch2 = logs.manifestLogPatchSet("fe", patch.checkpoint)
    expect(patch2.lines).toEqual([])

    logs.append({
      spans: {
        "": {},
        "build:1": { manifestName: "fe" },
      },
      segments: [
        newGlobalSegment("global line 2\n"),
        newManifestSegment("build:1", "... 3\n"),
        newManifestSegment("build:1", "build 4\n"),
        newManifestSegment("build:1", "build 5\n"),
      ],
      fromCheckpoint: 4,
      toCheckpoint: 8,
    })

    let patch3 = logs.manifestLogPatchSet("fe", patch.checkpoint)
    expect(logLinesToString(patch3.lines, false)).toEqual(
      "build ...... 3\nbuild 4\nbuild 5"
    )
  })

  it("keeps line ids when it truncates", () => {
    let logs = new LogStore()
    logs.append({
      spans: {
        quiet: { manifestName: "quiet" },
        noisy: { manifestName: "noisy" },
      },
      segments: [
        newManifestSegment("quiet", "quiet\n"),
        ...Array.from({ length: 100 }, (_, i) =>
          newManifestSegment("noisy", `noisy ${i}\n`)
        ),
      ],
    })
    let ids = new Map(logs.allLog().map((line) => [line.text, line.id]))
    expect(ids.get("quiet")).toEqual(1)
    expect(ids.get("noisy 99")).toEqual(101)

    logs.maxLogLength = 400
    logs.ensureMaxLength()
    let left = logs.allLog()
    expect(left.length).toBeLessThan(50)
    expect(left[0].text).toEqual("quiet")
    left.forEach((line) => expect(line.id).toEqual(ids.get(line.text)))

    // Only the noisy resource lost lines.
    expect(logs.spans.quiet.hasCut).toEqual(false)
    expect(logs.spans.noisy.hasCut).toEqual(true)
    expect(logs.hasLine(left[1].id)).toEqual(true)
    expect(logs.hasLine(left[1].id - 1)).toEqual(false)
  })

  it("keeps the id of a line whose beginning is cut", () => {
    let logs = new LogStore()
    logs.maxLogLength = 10000
    let append = (spanId: string, text: string) =>
      logs.append({
        spans: { [spanId]: { manifestName: spanId } },
        segments: [newManifestSegment(spanId, text)],
        fromCheckpoint: logs.checkpoint,
        toCheckpoint: logs.checkpoint + 1,
      })
    append("quiet", "before\n")
    append("endless", "start")
    append("quiet", "after\n")
    for (let i = 0; i < 30; i++) {
      append("endless", "x".repeat(1000))
    }

    let lines = logs.allLog()
    expect(lines.map((line) => line.id)).toEqual([1, 2, 3])
    expect(lines[0].text).toEqual("before")
    expect(lines[1].text).toMatch(/^x+$/)
    expect(lines[2].text).toEqual("after")
    expect(logs.spans.endless.hasCut).toEqual(false)

    append("endless", "end\n")
    expect(logs.allLog()[1].text).toMatch(/^x+end$/)
  })

  // The LogStore gets lines in chunks, or all at once after a reload.
  function appendInChunks(
    logs: LogStore,
    mn: string,
    lines: string[],
    size: number,
    time = "2026-01-01T00:00:00Z"
  ) {
    for (let i = 0; i < lines.length; i += size) {
      let chunk = lines.slice(i, i + size)
      logs.append({
        spans: { [mn]: { manifestName: mn } },
        segments: chunk.map((line) => ({
          ...newManifestSegment(mn, line),
          time,
        })),
        fromCheckpoint: logs.checkpoint,
        toCheckpoint: logs.checkpoint + chunk.length,
      })
    }
  }

  it("keeps 2MB of text", () => {
    let logs = new LogStore()
    let line = "x".repeat(89) + "\n"
    appendInChunks(logs, "a", new Array(22000).fill(line), 500)
    expect(logs.lines.length).toEqual(22000)
  })

  it.each([300, 100000])(
    "keeps a whole log beside a longer one, in chunks of %d",
    (size) => {
      let logs = new LogStore()
      let noise = Array.from(
        { length: 66000 },
        (_, i) =>
          `12:00:00 1234567 line ${10000000 + i} worker received event\n`
      )
      let archive = Array.from(
        { length: 12000 },
        (_, i) =>
          `record ${10000 + i} ${i % 1000 ? "regular" : "juniper"}` +
          " - loading inventory for store 10993 at the central warehouse\n"
      )
      appendInChunks(logs, "noise", noise, size)
      appendInChunks(logs, "archive", archive, size, "2026-01-01T00:01:00Z")
      let found = logs
        .manifestLog("archive")
        .filter((line) => line.text.includes("juniper"))
      expect(found).toHaveLength(12)
    }
  )

  it("counts short lines like lines of 34 characters", () => {
    let archive = new Array(12000).fill("x".repeat(84) + "\n")
    let keptBeside = (noisyLine: string) => {
      let logs = new LogStore()
      appendInChunks(logs, "archive", archive, 500)
      let noise = new Array(48000).fill(noisyLine)
      appendInChunks(logs, "noisy", noise, 500, "2026-01-01T00:01:00Z")
      return ["archive", "noisy"].map((mn) => logs.manifestLog(mn).length)
    }
    let kept = keptBeside("x".repeat(33) + "\n")
    expect(kept[0]).toBeGreaterThan(0)
    expect(keptBeside("xxxx\n")).toEqual(kept)
  })

  it("counts a line in several pieces like a whole one", () => {
    let length = (...pieces: string[]) => {
      let logs = new LogStore()
      appendInChunks(logs, "a", pieces, 1)
      return logs.logLength
    }
    expect(length("x".repeat(49) + "\n")).toEqual(50)
    expect(length("x".repeat(20), "x".repeat(29), "\n")).toEqual(50)
    expect(length("xxxx\n")).toEqual(34)
    expect(length("xx", "xx", "\n")).toEqual(34)
    expect(length("xx", "xx")).toEqual(4)
  })

  it("limits how many short lines it keeps", () => {
    let logs = new LogStore()
    appendInChunks(logs, "a", new Array(300000).fill("\n"), 10000)
    expect(logs.lines.length).toBeGreaterThanOrEqual(29000)
    expect(logs.lines.length).toBeLessThanOrEqual(60000)
  })

  it("truncates output for snapshots", () => {
    let logs = new LogStore()

    logs.append({
      spans: {
        "build:1": { manifestName: "fe" },
      },
      segments: [newManifestSegment("build:1", "build 1\n")],
      fromCheckpoint: 0,
      toCheckpoint: 1,
    })

    logs.append({
      spans: {
        "build:2": { manifestName: "be" },
      },
      segments: [
        newManifestSegment("build:2", "build 2\n"),
        newManifestSegment("build:2", "build 3\n"),
      ],
      fromCheckpoint: 1,
      toCheckpoint: 3,
    })

    logs.append({
      spans: {
        "": {},
      },
      segments: [newGlobalSegment("global line 1\n")],
      fromCheckpoint: 3,
      toCheckpoint: 4,
    })

    const logList = logs.toLogList(28)
    // log should be truncated
    expect(logList.segments?.length).toEqual(2)
    // order should be preserved
    expect(logList.segments![0]!.text).toEqual("build 3\n")
    expect(logList.segments![1]!.text).toEqual("global line 1\n")

    // only spans referenced by segments in the truncated output should exist
    const spans = logList.spans as { [key: string]: LogSpan }
    expect(Object.keys(spans).length).toEqual(2)
    expect(spans["build:2"].manifestName).toEqual("be")
    expect(spans["_"].manifestName).toEqual("")
  })

  it("removes manifests", () => {
    let logs = new LogStore()

    logs.append({
      spans: {
        "build:1": { manifestName: "keep" },
        "build:2": { manifestName: "purge" },
        "": {},
      },
      segments: [
        newGlobalSegment("global line 1\n"),
        newManifestSegment("build:1", "start of line - "),
        newManifestSegment("build:2", "build 2\n"),
        newManifestSegment("build:1", "middle of line - "),
        newManifestSegment("build:2", "build 3\n"),
        newManifestSegment("build:1", "end of line\n"),
      ],
      fromCheckpoint: 0,
      toCheckpoint: 4,
    })

    logs.removeSpans(["build:2"])
    expect(logs.segments).toHaveLength(4)
    expect(logs.segmentToLine).toHaveLength(4)
    expect(Object.keys(logs.spans).sort()).toEqual(["_", "build:1"])

    expect(logLinesToString(logs.allLog(), true)).toEqual(
      "global line 1\nkeep        ┊ start of line - middle of line - end of line"
    )
    expect(logLinesToString(logs.manifestLog("be"), false)).toEqual("")
  })

  it("weights on recently and length", () => {
    let logs = new LogStore()
    expect(
      logs.heaviestManifestName({
        a: { name: "a", byteCount: 100, start: "2020-04" },
        b: { name: "b", byteCount: 100, start: "2021-04" },
      })
    ).toEqual("a")

    expect(
      logs.heaviestManifestName({
        a: { name: "a", byteCount: 100, start: "2020-04" },
        b: { name: "b", byteCount: 1000, start: "2021-04" },
      })
    ).toEqual("b")

    expect(
      logs.heaviestManifestName({
        a: { name: "a", byteCount: 100, start: "2020-04" },
        b: { name: "b", byteCount: 150, start: "2021-04" },
      })
    ).toEqual("a")
  })

  it("truncates output for snapshots", () => {
    let logs = new LogStore()
    logs.maxLogLength = 5 * minLineLength

    logs.append({
      spans: {
        "build:1": { manifestName: "fe" },
      },
      segments: [newManifestSegment("build:1", "build 1\n")],
      fromCheckpoint: 0,
      toCheckpoint: 1,
    })

    logs.append({
      spans: {
        "build:2": { manifestName: "be" },
      },
      segments: [
        newManifestSegment("build:2", "build 2\n"),
        newManifestSegment("build:2", "build 3\n"),
        newManifestSegment("build:2", "build 4\n"),
        newManifestSegment("build:2", "build 5\n"),
        newManifestSegment("build:2", "build 6\n"),
        newManifestSegment("build:2", "build 7\n"),
      ],
      fromCheckpoint: 1,
      toCheckpoint: 7,
    })

    logs.append({
      spans: {
        "": {},
      },
      segments: [newGlobalSegment("global line 1\n")],
      fromCheckpoint: 7,
      toCheckpoint: 8,
    })

    expect(logLinesToString(logs.allLog(), true)).toEqual(
      "fe          ┊ build 1\nbe          ┊ build 7\nglobal line 1"
    )
  })

  it("handles starred resource logs", () => {
    let logs = new LogStore()
    logs.append({
      spans: {
        "": {},
        "build:1": { manifestName: "res1" },
        "build:2": { manifestName: "res2" },
        "build:3": { manifestName: "res3" },
      },
      segments: [
        newManifestSegment("build:1", "build 1\n"),
        newManifestSegment("build:2", "build 2\n"),
        newManifestSegment("build:3", "build 3\n"),
      ],
      fromCheckpoint: 0,
      toCheckpoint: 3,
    })

    let patch = logs.starredLogPatchSet(["res1", "res2"], 0)
    expect(logLinesToString(patch.lines, false)).toEqual("build 1\nbuild 2")

    logs.append({
      spans: {
        "": {},
        "build:1": { manifestName: "res1" },
        "build:2": { manifestName: "res2" },
        "build:3": { manifestName: "res3" },
      },
      segments: [
        newManifestSegment("build:1", "build 4\n"),
        newManifestSegment("build:2", "build 5\n"),
        newManifestSegment("build:3", "build 6\n"),
      ],
      fromCheckpoint: 3,
      toCheckpoint: 6,
    })

    let patch3 = logs.starredLogPatchSet(["res1", "res2"], patch.checkpoint)
    expect(logLinesToString(patch3.lines, false)).toEqual("build 4\nbuild 5")
  })
})

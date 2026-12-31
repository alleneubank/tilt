# Tilt

> **Fork disclaimer (`alleneubank/tilt`)**  
> This repository is a **fork** of [tilt-dev/tilt](https://github.com/tilt-dev/tilt).
> On top of upstream v0.38.0 it carries three changes for projects whose
> programs write a lot of log output:
>
> - **One queue worker** (`internal/store/store.go`): a burst of actions starts
>   one goroutine, not one for each action.
> - **A limit on waiting program output** (`internal/store/stream_logger.go`):
>   each container, local program or build has 512 KB of room in the store's
>   queue. When its room is full, it waits up to 5 seconds, then output is
>   dropped, and the log says so and says how much. A very fast program can push
>   that message out of Tilt's log history before you see it. What Tilt itself
>   writes into the log of a build or a deploy, such as the headers of its steps,
>   shares that room, so it can wait or be dropped too. Output of `local()` in a
>   Tiltfile is not limited.
> - **A shorter log page** (`web/src/OverviewLogPane.tsx`,
>   `web/src/LogStore.ts`): while the log pane follows a log, it keeps only the
>   newest lines on the page. While you read older lines, your place is kept. The
>   browser keeps 2 MB of text, as upstream does, but a line shorter than 34
>   characters counts as 34. So a noisy program with very short lines takes from
>   other logs what it would take upstream with lines of 34 characters, never
>   more. When a log loses lines, a notice at the top says so while you read. It
>   doesn't say where.
>
> **Many of these commits are not intended for upstream.** Commits that exist only
> for this fork use the subject prefix **`[fork]`** (packaging, overlay releases,
> this workflow). Upstreamable candidates keep normal conventional subjects and
> may still need re-shaping before a tilt-dev PR. Policy: [`AGENTS.md`](AGENTS.md).
>
> **Install / pin:** fork releases for linux x86_64, mac arm64 and mac x86_64 are
> published as prerelease tags `v<upstream base>-fork.<date>.g<sha>` (never GitHub
> “latest”), built by [`hack/release-fork.sh`](hack/release-fork.sh). Consumers
> typically pin via [`tilt-overlay`](https://github.com/alleneubank/tilt-overlay).
>
> ### Measurements against upstream v0.38.0
>
> Same tests on both sides, on one busy 32-core Linux machine.
>
> | Measure | Upstream v0.38.0 | This fork |
> | --- | ---: | ---: |
> | Store memory peak, 8 programs writing 64-byte lines without pause, 2 runs | 3,943–5,221 MiB | 37–40 MiB |
> | `tilt ci` memory peak, two servers and a job writing without pause, 1 run | 4,554 MiB | 173 MiB |
> | Tilt memory, median, Kubernetes session at about 7.5 MB/s, 1 run | 199 MiB | 198 MiB |
> | Log pane, main-thread time per second, 10,000 lines/s, median of 3 | 925 ms | 82 ms |
> | Log pane, the same at 20 lines/s after 12,000 lines | 772 ms | 45 ms |
> | Log pane, the same in the 2 s after scrolling up into 12,000 lines | 180 ms | 289 ms |
> | Log pane, elements on the page after 12,000 lines | 36,947 | 941 |
>
> Two costs to know: memory at a rate that Tilt can keep up with is no lower
> than upstream's. When you scroll up, the older lines come back in steps, about
> 6 seconds for 12,000 lines, and only then can the browser's own search find
> them.

<img src="assets/logo-wordmark.png" width="250">

[![Build Status](https://circleci.com/gh/tilt-dev/tilt/tree/master.svg?style=shield)](https://circleci.com/gh/tilt-dev/tilt)
[![GoDoc](https://godoc.org/github.com/tilt-dev/tilt?status.svg)](https://pkg.go.dev/github.com/tilt-dev/tilt)

Kubernetes for Prod, Tilt for Dev

Modern apps are made of too many services. They're everywhere and in constant
communication.

[Tilt](https://tilt.dev) powers microservice development and makes sure they behave!
Run `tilt up` to work in a complete dev environment configured for your team.

Tilt automates all the steps from a code change to a new process: watching
files, building container images, and bringing your environment
up-to-date. Think `docker build && kubectl apply` or `docker-compose up`.

## Watch: Tilt in Two Minutes

[![screencast](assets/tilt-video.png)](https://www.youtube.com/watch?v=FSMc3kQgd5Y)

## Install Tilt

Installing the `tilt` binary is a one-step command.

### macOS/Linux

```bash
curl -fsSL https://raw.githubusercontent.com/tilt-dev/tilt/master/scripts/install.sh | bash
```

### Windows

```powershell
iex ((new-object net.webclient).DownloadString('https://raw.githubusercontent.com/tilt-dev/tilt/master/scripts/install.ps1'))
```

For specific package managers (Homebrew, Scoop, Conda, asdf), see the
[Installation Guide](https://docs.tilt.dev/install.html).

## Run Tilt

**New to Tilt?** Our tutorial will [get you started](https://docs.tilt.dev/tutorial.html).

**Configuring a Service?** We have best practice guides for 
[HTML](https://docs.tilt.dev/example_static_html.html), 
[NodeJS](https://docs.tilt.dev/example_nodejs.html), 
[Python](https://docs.tilt.dev/example_python.html), 
[Go](https://docs.tilt.dev/example_go.html),
[Java](https://docs.tilt.dev/example_java.html),
and [C#](https://docs.tilt.dev/example_csharp.html).

**Optimizing a Tiltfile?** Search for the function you need in our 
[complete API reference](https://docs.tilt.dev/api.html).

## Community & Contributions

**Questions:** Join [the Kubernetes slack](http://slack.k8s.io) and
 find us in the [#tilt](https://kubernetes.slack.com/messages/CESBL84MV/)
 channel. Or [file an issue](https://github.com/tilt-dev/tilt/issues). For code snippets of Tiltfile functionality shared by the Tilt community, check out [Tilt Extensions](https://github.com/tilt-dev/tilt-extensions). 

**Contribute:** Check out our [guidelines](CONTRIBUTING.md) to contribute to Tilt's source code. To extend the capabilities of Tilt via new Tiltfile functionality, read more about [Extensions](https://docs.tilt.dev/extensions.html).

**Help us make Tilt even better:** Tilt sends anonymized usage data, so we can
improve Tilt on every platform. Details in ["What does Tilt
send?"](http://docs.tilt.dev/telemetry_faq.html).

We expect everyone in our community (users, contributors, followers, and employees alike) to abide by our [**Code of Conduct**](CODE_OF_CONDUCT.md).

## Reporting security issues

The maintainers take security seriously. If you discover a security issue,
please bring it to their attention right away!

Please **DO NOT** file a public issue, instead send your report privately to
[security@docker.com](mailto:security@docker.com).

Security reports are greatly appreciated and we will publicly thank you for it.
We also like to send gifts—if you're into Docker schwag, make sure to let
us know. We currently do not offer a paid security bounty program, but are not
ruling it out in the future.

## License

Copyright 2022 Docker, Inc.

Licensed under [the Apache License, Version 2.0](LICENSE)

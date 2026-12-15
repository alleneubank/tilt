# Tilt

> **Fork disclaimer (`alleneubank/tilt`)**  
> This repository is a **fork** of [tilt-dev/tilt](https://github.com/tilt-dev/tilt).
> On top of upstream v0.38.0 it carries two performance changes for
> **canton-scale** localnets (heavy Compose/k8s log volume, ~170+ resources):
>
> - **Store log-ingress backpressure** (`internal/store`): log actions wait when
>   more than 32 MiB of log payload is queued ahead of the reducer, so a burst of
>   log replay cannot grow Tilt's memory without limit.
> - **HUD log-pane virtualization** (`web/src/OverviewLogPane.tsx`,
>   `web/src/LogStore.ts`): the log pane renders only the visible window of
>   lines (contract in [`web/SPEC.md`](web/SPEC.md)).
>
> Resource-list virtualization (sidebar and overview table) is **not** carried
> on this line: upstream v0.38.0 replaced the sidebar with a details drawer
> beside the table, so that work no longer applies. The REQ-HUDPERF list and
> table requirements in `web/SPEC.md` are not implemented here.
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
> ### Benchmarks against upstream v0.38.0
>
> Same harnesses on both sides; upstream v0.38.0 (`56d5c6be5`) against this
> fork rebased onto it.
>
> | Measure | Upstream v0.38.0 | This fork |
> | --- | ---: | ---: |
> | Tilt memory peak at log-stream startup, 8 KiB lines, 3 runs | 869–1,516 MiB | 295–309 MiB |
> | Tilt steady memory, 10-minute log storm (~5 MB/s) | 157–192 MiB | 118–153 MiB |
> | HUD all-logs firehose, raw long task, 3 runs | 487–699 ms | 50–56 ms |
> | HUD all-logs firehose, peak JS heap | 548–813 MB | 39–55 MB |
> | HUD all-logs firehose, peak DOM nodes | 76k–106k | ~4k |
>
> Engine numbers come from `hack/log-only-podmonitor-perf.sh` (stream mode,
> 6 log producers, 48 resources, k3d). HUD numbers come from the
> [tilt-web-perf](https://github.com/alleneubank/tilt-web-perf) bench replaying
> one synthetic 99-resource recording to both web bundles. Neither reached
> canton's ~11 MB/s log rate or ~170 resources.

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

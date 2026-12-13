---
title: Building an agent harness with Tailcat, QUIC and HTTP/3
category: notes
publishedDate: 2026-12-13
description: Experimenting with a distributed agent harness using Tailcat, QUIC and HTTP/3 in Go.
---

I'm building an agent harness called Yak to experiment with selective compaction/retrieval, human handoff, event-driven execution and durability.

I've borrowed ideas from [Pi](https://github.com/earendil-works/pi), [Hermes](https://hermesagent.com/), [Paseo](https://paseo.sh/) and [Superlogical's Rex](https://www.superlogical.com/rex/).

I want to run the agent at home, talk to it from my phone and have it run commands on my laptop, without exposing an API to the internet.

## What connects to what?

As far as the HTTP API is concerned, a computer the agent can run tools on is also a client.

Say I have 2 TUIs open on my laptop and I'm also running tools on it. Rather than establish 3 separate connections, the TUIs and the runner all connect to `yak link` via a Unix socket. `yak link` maintains a single HTTP/3 connection to the server for that pairing.

A desktop client could use the same socket. A mobile client would establish its own connection. The setup would look something like this:

```text
Laptop
  TUI 1   ──┐
  TUI 2   ──┤
  Desktop ──┼── yak link ── HTTP/3 ──┐
  Runner  ──┘                        │
                                     │
Another computer                     │
  Runner ────── yak link ── HTTP/3 ──┼── Yak server
                                     │
Phone                                │
  Mobile app ────────────── HTTP/3 ──┘
```

The TUIs subscribe to events for the conversations I have open. The runner subscribes to notifications that there's work available, picks up the tool calls and posts the results back. At no point does the server need to open a connection back to either computer.

I originally implemented this using WebRTC data channels. It worked, but there was a lot of machinery involved and establishing a connection was slow.

What I really wanted was an `http.Client` and an `http.Handler` and to not have to think too much about what was happening in between.

## Tailcat + QUIC

The obvious solution is to install Tailscale on both machines and run the HTTP server on the tailnet. What I didn't realise until recently is that you can embed the bits of Tailscale needed to do this in a Go application without either machine having to join a tailnet.

[Tailcat](https://github.com/tailscale/tailcat) handles NAT traversal and WireGuard encryption. Traffic can go via a DERP relay while the peers establish a direct connection.

Conveniently, the connection returned by `DialUDPPort` implements `net.PacketConn`, which is what `quic.Dial` expects.

The client side of a custom `http3.Transport.Dial` looks something like this (error handling and cleanup omitted):

```go
client := &tailcat.Client{Server: peerAddr}
conn, _ := client.DialUDPPort(ctx, 443)
return quic.Dial(ctx, conn, conn.RemoteAddr(), tlsConfig, quicConfig)
```

`peerAddr` is a `tailcat.Addr`. It contains a pre-shared key, so you need to pass it to the client securely.

On the server side:

```go
ln, _ := server.Listen(ctx, "udp", ":443")
h := &http3.Server{
    Handler:   handler,
    TLSConfig: tlsConfig,
}

for {
    conn, _ := ln.Accept()
    go h.Serve(conn.(net.PacketConn))
}
```

`443` in this instance is a port on the Tailcat peer. There's no need to forward UDP port 443 on your router.

One thing that caught me out is that Tailcat has a maximum UDP payload of 1232 bytes. [quic-go](https://github.com/quic-go/quic-go) defaults to an initial packet size of 1280 bytes. I ended up setting the following on both the client and server:

```go
&quic.Config{
    InitialPacketSize:       1200,
    DisablePathMTUDiscovery: true,
}
```

## Why HTTP/3?

Yak already had a bunch of `net/http` handlers. With HTTP/3 I can multiplex a long-running event stream, tool calls and an interactive terminal over a single QUIC connection without having to implement any of the multiplexing myself.

The interactive terminal, for example, is a single `POST` request. You write keystrokes and resize events to the request body and read terminal output from the response body concurrently.

In some very unscientific testing between my laptop and a machine at home, establishing a connection and making the first request took about 350ms. Subsequent requests over a direct connection took about 10ms.

I could see the traffic initially going via a DERP relay before switching to a direct connection.

## Where this gets interesting

At the moment the TUI and the runner both connect to the machine running the agent harness.

What if the harness could introduce two computers to each other and get out of the way?

```text
          Agent harness
           /         \
          /           \
       Laptop ------- Server
              HTTP/3
```

If I ask an agent to copy a 10 GB file from a server to my laptop, there's no reason for those 10 GB to go anywhere near the machine running the agent.

Or I could ask it to start a development server on a remote machine and make it available on `localhost:3000` on my laptop.

I've already built some tooling for managing processes and discovering listening ports on remote computers, but that's probably a separate blog post.

The harness could decide which computers can talk to each other, what they're allowed to do and for how long.

I'm also interested in using ephemeral boxes for sandboxed development.

You could pick a machine based on what it can do. Build the iOS app on my Mac, run the integration tests on a Linux box at home and spin up a machine with a GPU for an hour if I need one.

I haven't built the computer-to-computer connections yet.

For now, all of the networking lives in `yak link`. As far as the TUI and runner are concerned they're just talking HTTP over a Unix socket.

---
title: Using HTTP/3 over Tailcat in Go
category: notes
publishedDate: 2026-12-13
description: Using Tailcat and quic-go to expose an HTTP API to a peer without opening a port to the internet.
---

I've been playing around with [Tailcat](https://github.com/tailscale/tailcat) and [quic-go](https://github.com/quic-go/quic-go) for an agent harness I'm building called Yak.

I want to be able to run the agent on a machine at home, interact with it from my laptop and give it access to tools on my laptop. I don't particularly want to expose an HTTP API to the internet to do this.

The obvious solution is to install Tailscale on both machines and run the HTTP server on the tailnet. What I didn't realise until recently is that you can embed the bits of Tailscale needed to do this in a Go application without either machine having to join a tailnet.

## Tailcat + QUIC

Tailcat handles NAT traversal and WireGuard encryption. Traffic can go via a DERP relay while the peers establish a direct connection.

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

One thing that caught me out is that Tailcat has a maximum UDP payload of 1232 bytes. quic-go defaults to an initial packet size of 1280 bytes. I ended up setting the following on both the client and server:

```go
&quic.Config{
    InitialPacketSize:       1200,
    DisablePathMTUDiscovery: true,
}
```

## Why HTTP/3?

Yak already had a bunch of `net/http` handlers. With HTTP/3 I can multiplex a long-running event stream, tool calls and an interactive terminal over a single QUIC connection without having to implement any of the multiplexing myself.

The interactive terminal, for example, is a single `POST` request. You write keystrokes and resize events to the request body and read terminal output from the response body concurrently.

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

So if I wanted to run the tests on my laptop from my phone, my phone wouldn't need to know how to connect to my laptop. They'd both already be connected to the server.

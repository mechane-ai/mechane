# @mechane/agent-slot

Strict per-agent serialized execution slot Durable Object (`AgentSlotObject`).

Owns the single execution lease, monotonic fencing epoch, FIFO session wait queue, 45-second lease alarm expiry,
15-second heartbeat renewal, and non-blocking session wake notifications without touching `pi-durable`, model providers,
or Postgres control storage.

Each session engine registers a new generation from its durable session metadata before it can claim a turn. The client
numbers each acquisition once. If a reply is lost, the client waits for a wake or the next poll and reuses the same
generation and attempt. Three consecutive failed claims stop the attempt. A normal queue reply resets that count. A
repeated grant returns the same live lease. When a lease expires, a waiter can rejoin at the tail and receive a fresh
epoch.

The slot keeps one record per holder. A replacement keeps its queue position. An old claim, withdrawal or release cannot
displace the replacement. Explicit release or withdrawal closes that attempt, and retirement permanently blocks the
holder. Before an effect, check the current epoch with the slot. Heartbeats renew a lease and cannot establish that the
caller still owns it.

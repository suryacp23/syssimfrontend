# Architecture

How System Design Simulator is built, and why it is built that way. To learn how to use the app, read the
[user guide](USER_GUIDE.md).

**On this page:** [The big picture](#the-big-picture) · [The simulation engine](#the-simulation-engine) ·
[Failures and recovery](#failures-and-recovery) · [Metrics and the screen](#metrics-and-the-screen) ·
[Backend](#backend) · [Real Docker runs](#real-docker-runs) · [Security](#security) ·
[Decisions](#decisions) · [Limits](#limits)

---

## The big picture

There are two programs: a Next.js frontend and a Spring Boot backend. **The simulation runs in the
browser.** The backend stores accounts and diagrams, and can run a design as real containers.

```mermaid
flowchart LR
  user([User]) --> fe

  subgraph browser[Browser]
    fe[Canvas and panels<br/>React Flow] <--> stores[(Zustand stores)]
    stores <--> engine[Simulation engine<br/>plain TypeScript]
  end

  fe -- REST + JWT --> api

  subgraph server[Backend, Spring Boot]
    api[Controllers] --> svc[Services]
    api --> sandbox[Sandbox service]
  end

  svc --> db[(PostgreSQL)]
  sandbox -- docker compose --> docker[Containers of<br/>one test run]
```

Why the simulation is not on the server:

- A run needs no server time, so any number of people can simulate at once.
- The canvas can show each step without a network connection in between.
- The backend stays small.

The price is that a very big run is limited by one browser tab.

---

## The simulation engine

The engine is a **discrete-event simulation**. It does not count time in small steps. It keeps a list of
events, always handles the earliest one, and moves the clock to that moment.

```mermaid
flowchart TD
  start([Run]) --> load[Create a REQUEST_CREATED event<br/>for every request]
  load --> heap[(Event queue<br/>binary min-heap by time)]
  heap --> due{Earliest event due<br/>in this frame?}
  due -- yes --> clock[Move the clock to it]
  clock --> handle[Handle the event]
  handle -->|may add events| heap
  due -- no --> frame[Scale, update the screen,<br/>wait for the next frame]
  frame --> heap
  handle --> done{Requests still open?}
  done -- none --> report([Report])
```

Each animation frame gives the engine some time to simulate: the length of the frame multiplied by the
chosen speed. The browser decides **when** events are handled, but never **what** happens, so a slow
computer gives the same latencies as a fast one.

### The life of a request

```mermaid
sequenceDiagram
  participant Q as Event queue
  participant E as Engine
  participant C as Client
  participant L as Network line
  participant A as API node
  participant P as Worker pool

  Q->>E: REQUEST_CREATED at 0 ms
  E->>C: receive
  C->>Q: REQUEST_TIMEOUT at 5000 ms
  C->>L: transmit
  L->>Q: NODE_ARRIVE at 400 ms
  Q->>E: NODE_ARRIVE
  E->>A: receive, if the node is up
  A->>P: submit
  alt a worker is free
    P->>Q: NODE_COMPLETE at 415 ms
  else all workers are busy
    P->>P: wait in line
  else the line is full
    P-->>E: dropped, the try failed
  end
  Q->>E: NODE_COMPLETE
  E->>A: send it on, or finish it
```

### Components

Every component except the client is a `WorkerNode`: wait for a worker, work, move on. A new component only
has to say what happens **next**.

```mermaid
classDiagram
  class BaseNode {
    <<abstract>>
    +receive(request)
    +cancel(request)
    +findLinkTo(types)
  }
  class WorkerNode {
    <<abstract>>
    -pool: WorkerPool
    +setReplicas(n)
    #next(request)*
    #isCacheHit(request)
  }
  class WorkerPool {
    -running
    -waiting
    +submit()
    +cancel()
    +resize()
  }
  BaseNode <|-- ClientNode
  BaseNode <|-- WorkerNode
  WorkerNode *-- WorkerPool
  WorkerNode <|-- APINode
  WorkerNode <|-- DatabaseNode
  WorkerNode <|-- RedisNode
  WorkerNode <|-- CDNNode
  WorkerNode <|-- QueueNode
  WorkerNode <|-- LoadBalancerNode
  LoadBalancerNode *-- Balancer
```

### Capacity

A pool has a number of workers and a waiting line of limited length. Both grow with the instance size (1, 2
or 4 times) and the number of replicas. The most a component can do is:

> requests per second = workers ÷ processing time in seconds

So a small database (20 workers, 50 ms) does 400 a second. Send it 500 and the line fills up, latency
climbs, and then requests are dropped. None of this is written as a rule; it follows from the pool.

### Load balancing

| Algorithm | How it picks | Cost per request, n servers |
|---|---|---|
| Round robin | The next one in turn | O(1) |
| Weighted round robin | The smooth version nginx uses: weights 2 to 1 give A B A, not A A B | O(n) |
| Least connections | The fewest requests at the server **or on their way to it** | O(n) |
| Random | Any | O(1) |

Before it picks, the balancer leaves out servers that are down or have an open circuit, which costs O(n)
each time. Counting requests on their way matters: without them, a burst would all go to the server that
looks empty.

### Auto-scaling

After each frame, the engine compares CPU use or queue depth with the threshold. It adds or removes one
replica at a time. Two things stop it from jumping up and down: a cooldown after each change, and a mark for
scaling in that is far below the one for scaling out.

---

## Failures and recovery

Every failed try goes through one method, `failRequest`. That is what keeps the numbers right: it frees
the worker, tells the circuit breaker, and then either sends the request again or ends it.

```mermaid
stateDiagram-v2
  [*] --> OnTheWay: sent
  OnTheWay --> AtNode: arrives
  AtNode --> OnTheWay: sent on
  AtNode --> Completed: last step done
  OnTheWay --> Failing: packet lost, timeout
  AtNode --> Failing: node down, line full, timeout
  Failing --> Waiting: retries left
  Waiting --> OnTheWay: after the backoff
  Failing --> Failed: none left
  Completed --> [*]
  Failed --> [*]
```

**Late events.** After a timeout and a retry, events of the first try are still in the queue. Each event
carries the number of its try, and the engine ignores it if the request has moved on. Without this, one
request could complete twice.

**Backoff.** The wait doubles with each retry (100, 200, 400 ms), and a random half of it is jitter, so
requests that failed together do not all come back together.

**Circuit breaker**, one per component:

```mermaid
stateDiagram-v2
  [*] --> Closed
  Closed --> Open: 3 failures in a row
  Open --> HalfOpen: after 5 seconds, 1 trial request
  HalfOpen --> Closed: it worked
  HalfOpen --> Open: it failed
```

Only faults of the component itself count: it is down, full or too slow. A packet lost on the network does not.

---

## Metrics and the screen

```mermaid
flowchart LR
  engine[Engine] -- events --> agg[MetricsAggregator]
  agg -- 5 times a second --> ms[(metricsStore)]
  engine -- 10 times a second --> ss[(simulationStore)]
  ms --> charts[Report and charts]
  ss --> canvas[Canvas and panels]
```

A run can handle thousands of events a second, and React cannot draw that often. So the engine collects
changes and passes them on a few times a second. Other limits that keep the page responsive:

- **Percentiles from counts.** Latencies are counted per millisecond value. P95 and P99 come from those
  counts, so nothing has to sort every request again on each refresh.
- **200 requests in detail.** They are spread over the whole run, so late failures can be looked at too. The
  others count in the metrics and are then forgotten, which keeps memory in check.
- **5 pulses per cable**, evenly spread. More would melt into one line of light.

### The pictures on the components

Each component is a small SVG machine, animated with GSAP. React draws the **state** (how many workers are
busy, which server was picked). GSAP moves the **parts**, and React does not run for that.

- The engine sends a summary per component 10 times a second: requests per second, share of capacity in use,
  waiting requests, hit rate and last target.
- That sets the **speed** of the machine, which eases in and out. An idle machine stands still and costs nothing.
- Someone who has asked their system for less motion sees the state without the movement.

**Cables** are SVG paths. A pulse is a short dash that CSS moves along the path, for exactly as long as the
request travels in the simulation, so it arrives when the request does.

This is SVG and not three.js on purpose. A browser allows only about 16 WebGL views on one page, and the
simulation needs the time that drawing in 3D would take.

| Store | What it holds |
|---|---|
| `canvasStore` | Diagrams, selection, undo history, unsaved changes |
| `simulationStore` | State of the run, listed requests, counters, pulses in the cables |
| `scalingStore` | Traffic, load balancing, scaling rules, replicas, cost |
| `failureStore` | Chaos settings, components switched off by hand, and the health of each one |
| `metricsStore` | Results, history, alerts, snapshots |
| `AuthStore` | Token and user. The only one kept in `localStorage`. |

---

## Backend

A layered Spring Boot service: controller, service, repository.

```mermaid
sequenceDiagram
  participant B as Browser
  participant F as JWT filter
  participant C as ProjectController
  participant S as ProjectService
  participant D as PostgreSQL

  B->>F: PUT /api/projects/42/diagram
  F->>F: check signature and expiry
  F->>D: load the user
  F->>C: request with the user
  C->>S: saveDiagram
  S->>D: load the project
  alt it belongs to someone else
    S-->>B: 403
  else it is theirs
    S->>D: update diagram_json
    S-->>B: 200
  end
```

```mermaid
erDiagram
  sim_users ||--o{ projects : owns
  sim_users {
    uuid id PK
    varchar email UK
    varchar password "BCrypt hash"
    varchar name
    timestamp created_at
  }
  projects {
    uuid id PK
    uuid owner_id FK
    varchar title
    text description
    jsonb diagram_json "nodes and edges"
    timestamp created_at
    timestamp updated_at
  }
```

**A diagram is one JSONB value.** The first version had `nodes` and `edges` tables; they are still in the
database but no longer used. The editor always loads and saves a whole diagram, and no query ever asks for a
single node. One value means one row to write and no table change for each new setting. The price: two
people editing the same diagram would overwrite each other.

Flyway applies the table changes in order when the service starts.

---

## Real Docker runs

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as SandboxService
  participant D as Docker
  participant K as Containers

  B->>S: POST /api/sandbox/run
  S->>S: check limits, write the compose file
  S-->>B: 202 and a run id
  S->>D: docker compose up --wait
  D->>K: start on their own network
  S->>K: real HTTP requests
  loop until it has finished
    B->>S: state and logs
    S-->>B: progress
  end
  Note over S,K: removed after 2 minutes or on Stop
```

Starting containers takes about 30 seconds, too long for one HTTP request. So the backend answers at once
with a run id, works in the background, and the browser asks for progress.

**Clean-up without a memory.** A timer inside the backend is lost when the backend restarts, and containers
would then run forever. So each container has a label with its expiry time, and the backend looks for
expired ones every 30 seconds. Docker itself holds the state that matters.

---

## Security

| Topic | What is done |
|---|---|
| Passwords | BCrypt with cost 12 |
| Logins | Signed JWT, 24 hours. The service does not start without a key of at least 256 bits. |
| Access | Every project request checks the owner |
| Containers | Off by default. Fixed templates only, cleaned names, limits for CPU, memory and processes, reachable from this computer only |
| Browser access | Only the addresses in `CORS_ALLOWED_ORIGINS` |

Known gaps:

- The token is in `localStorage`, where a script injected into the page could read it. An HttpOnly cookie is safer.
- A token cannot be withdrawn before it expires.
- Nothing limits the number of login attempts.
- Migration `V4` creates a test account in every installation. It has to be removed before going public.

---

## Decisions

| Decision | Instead of | Why | Price |
|---|---|---|---|
| Discrete events | Fixed time steps | Exact, and nothing is calculated when nothing happens | Harder to follow in a debugger |
| Simulate in the browser | On the server | No server cost, instant feedback | One browser tab is the limit |
| Binary heap | Sorted array | O(log n) to add, instead of O(n) | None worth mentioning |
| Seeded random numbers | `Math.random()` | Two designs can be compared fairly | One run shows one possible outcome |
| Zustand | Redux Toolkit | The engine can read and write it without React, with little code | Fewer built-in rules and tools |
| JSONB for diagrams | Tables for nodes and edges | Always used as a whole | No editing together |
| JWT | Server sessions | The service keeps no login state | Cannot be withdrawn early |
| Asking for progress | WebSocket | Simple, and a run is short | A few more requests |

---

## Limits

- Latency covers the way to the last component, not the way back.
- An API server calls one of its connected services, not several.
- A cache hit is decided by chance. There are no keys, no expiry and no eviction.
- If Redis is down, requests fail instead of going to the database.
- Sandbox runs are remembered by one backend process, so there can only be one.

`System_Design_Simulator_Architecture.md` in this folder is the original plan. It describes parts that were
never built, such as a CPU scheduler and a lock manager.

# System Design Simulator: frontend

Draw a system, send traffic through it, break parts of it, and see where it slows down or fails. The
simulation runs entirely in the browser.

![The editor](docs/images/editor.png)

- **New here?** Read the **[user guide](docs/USER_GUIDE.md)**. It has a two-minute start and five exercises.
- **How it is built:** the [architecture](docs/ARCHITECTURE.md), with diagrams and the reasons behind them.
- **Backend:** [systemdesignsim](https://github.com/suryacp23/systemdesignsim) stores accounts and
  diagrams, and runs designs as real Docker containers.

## What it does

- **Drag-and-drop editor** for clients, API servers, load balancers, databases, Redis, queues, Kafka and
  CDNs, with auto-save, undo and copy/paste.
- **Components that show what they do**: racks with a light per worker, a balancer that points at the server
  it picks, a cache that flashes on every hit, all driven by the running simulation. Any of them can be
  switched off with one click.
- **Simulation** of up to 5,000 users, with limited capacity, waiting lines and dropped requests.
- **Load balancing**: round robin, weighted round robin, least connections and random, with health checks.
- **Auto-scaling** on CPU or queue depth.
- **Chaos**: crashed components, network delay and packet loss, against timeouts, retries and circuit breakers.
- **Reports**: throughput, average, P95 and P99 latency, cache hit rate, cost, request traces and comparisons.
- **Real Docker**: runs the design as real containers and shows their logs live.
- **Export** to Docker Compose, Kubernetes and k6.

## Getting started

You need **Node.js 20.9 or newer** and the [backend](https://github.com/suryacp23/systemdesignsim)
running on port 8080.

```bash
git clone https://github.com/suryacp23/syssimfrontend.git
cd syssimfrontend
npm install
npm run dev
```

Open <http://localhost:3000> and register an account.

### Settings

| Variable | Default | Meaning |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:8080` | Address of the backend |

Put it in a `.env.local` file. It is read **when the app is built**, so rebuild after changing it. The
backend must also allow this app's address, in `CORS_ALLOWED_ORIGINS`.

### Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build`, then `npm start` | Production build |
| `npm test` | Tests of the simulation engine |
| `npm run lint` | ESLint |

## How the simulation works

It is a **discrete-event simulation**. Time does not pass evenly; it jumps from one event to the next.

1. Before a run, each virtual user's requests are put in a queue as events ("request 7 starts at 1,250 ms").
2. The engine takes the earliest event, moves its **virtual clock** to that moment, and handles it. That
   usually adds a new event, such as "arrives at the API at 1,650 ms".
3. This repeats until every request has completed or failed.

So results do not depend on how fast the computer is, and a delay is exact to the millisecond.

```mermaid
flowchart LR
  G[Load generator] --> Q[(Event queue<br/>min-heap)]
  Q -->|earliest event| E[Engine + virtual clock]
  E --> N[Node: worker pool<br/>+ waiting line]
  N -->|new events| Q
  E --> F[Failures, retries,<br/>circuit breaker]
  F -->|new events| Q
  E --> M[Metrics] --> UI[Canvas and report]
```

| Decision | Why |
|---|---|
| Binary min-heap for events | Adding and taking the earliest are both O(log n), so 100,000 requests are no problem. |
| Every component uses the same worker pool | Overload, waiting and dropping work the same way everywhere. |
| Seeded random numbers | The same design gives comparable results, so two designs can be compared fairly. |
| Each event knows which try it belongs to | After a timeout and a retry, late events of the first try are ignored. |
| Latency is counted per millisecond value | P95 and P99 need no sorting of every request on each refresh. |

## Where things are

```
src/
├── app/            Pages: login, register, dashboard, editor
├── components/     Canvas, panels and dialogs
├── simulation/     The engine. It has no React in it.
│   ├── engine/     Event queue, virtual clock, random numbers, main loop
│   ├── nodes/      What each component does with a request
│   ├── scheduler/  Worker pool with a waiting line
│   ├── load/       Traffic, capacity, load balancing, cost
│   ├── failure/    Circuit breaker, retry delays, node health
│   └── network/    Lines between components
├── metrics/        Collecting numbers, charts and the report
├── store/          Zustand stores
└── lib/            API client, exports, Docker mirroring
```

**To add a component:** add its type to `types/node.ts`, its default time and capacity to
`simulation/load/`, a class in `simulation/nodes/` that extends `WorkerNode`, a case in
`SimulationEngine.createSimNode`, a picture in `components/canvas/scenes/`, and an icon in `CanvasSidebar`.

Built with Next.js 16, React 19, TypeScript, React Flow, GSAP, Zustand, Tailwind CSS, Recharts
and Vitest.

## Known limits

See [What it does not model](docs/USER_GUIDE.md#what-it-does-not-model) in the user guide.

## License

MIT

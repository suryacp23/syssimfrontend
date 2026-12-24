# System Design Simulator — Frontend (`syssimfrontend`)

An interactive, visual distributed system design and simulation platform. Design architectures using an intuitive drag-and-drop canvas, configure real-world node behaviors (APIs, Load Balancers, Caches, Message Queues, Databases), and run discrete-event simulations with real-time metrics, bottleneck detection, and failure scenarios.

---

## 🚀 Features

- **Interactive Canvas**: Drag-and-drop system design components powered by `@xyflow/react` (React Flow).
- **Component Nodes**: client, API server, load balancer, Redis cache, queue, Kafka, CDN and database. Processing time, instance size, cache hit rate and network latency per edge are all adjustable.
- **Load Generation**: virtual users that each send about one request a second, with constant, ramp-up, spike and wave patterns.
- **Load Balancing**: round robin, weighted round robin (by instance size and replicas), least connections and random. Servers that are down are skipped.
- **Discrete Event Simulation Engine**:
  - A binary min-heap event queue and a virtual clock, so results do not depend on the speed of the browser.
  - Limited workers and a bounded waiting line per node, so overload shows up as waiting, then dropped requests.
  - Seeded random numbers: the same diagram and settings always give the same result.
- **Chaos & Resilience**: crashed servers, databases, caches and queues, network delay and packet loss, against timeouts, retries with exponential backoff and jitter, and a circuit breaker per node.
- **Auto-scaling**: replicas follow CPU use or queue depth, with cooldowns and an estimated monthly cost.
- **Metrics**: throughput, median, p95 and p99 latency, cache hit ratio, per-node statistics, request traces, and recommendations at the end of a run.
- **Export**: Docker Compose, Kubernetes manifests and a k6 load test.
- **Project Management**: Save, load, duplicate, and manage system architectures.

---

## 🛠️ Tech Stack

- **Framework**: [Next.js](https://nextjs.org/) (React 19)
- **Visual Graph / Canvas**: [@xyflow/react](https://reactflow.dev/)
- **State Management**: [Zustand](https://github.com/pmndrs/zustand)
- **Styling**: Tailwind CSS & Lucide Icons
- **Simulation**: Custom Discrete Event Simulation (DES) Engine
- **Tests**: Vitest (`npm test`)
- **Language**: TypeScript

---

## 🏁 Getting Started

### Prerequisites

- Node.js (v18.17.0 or later recommended)
- npm, pnpm, or yarn

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/suryacp23/syssimfrontend.git
   cd syssimfrontend
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Run the development server:
   ```bash
   npm run dev
   ```

4. Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 📁 Project Structure

```
src/
├── app/                  # Next.js App Router pages and layouts
├── components/           # React UI components
│   ├── canvas/           # Canvas workspace, sidebar, controls, custom nodes/edges
│   ├── dashboard/        # Project management dialogs and cards
│   ├── failure/          # Chaos engineering and failure panels
│   ├── scaling/          # Auto-scaling and load configuration
│   └── ui/               # Reusable UI primitives
├── hooks/                # Custom React hooks (useSimulation, useMetrics)
├── metrics/              # Metrics dashboard and request history
├── simulation/           # Simulation core engine
│   ├── engine/           # Event queue, virtual clock, seeded random numbers, engine
│   ├── failure/          # Circuit breaker, retry backoff, node health
│   ├── load/             # Traffic patterns, capacity, load balancing, cost
│   ├── network/          # Network latency and packet models
│   ├── nodes/            # Node-specific handlers (Client, API, Redis, DB, etc.)
│   ├── request/          # Request generation and tracking
│   ├── scheduler/        # Worker pool with a bounded queue
│   └── types/            # TypeScript models and interfaces
└── store/                # Zustand state stores (canvas, simulation, failure, metrics)
```

---

## 📄 License

MIT

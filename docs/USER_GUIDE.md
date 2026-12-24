# User guide

System Design Simulator lets you draw a system (load balancer, APIs, cache, database), send traffic
through it, and see where it slows down or breaks, before you build it.

Use it to:

- **Learn system design** by watching what a cache, a queue or a second server really changes.
- **Compare two designs** under the same traffic.
- **Prepare for interviews** by testing the answer you would give on a whiteboard.

**On this page:** [Your first simulation](#your-first-simulation) ·
[The components](#the-components) · [Traffic and scaling](#traffic-and-scaling) ·
[Breaking things on purpose](#breaking-things-on-purpose) · [Reading the results](#reading-the-results) ·
[Exercises](#exercises) · [Real Docker](#real-docker) · [Exporting your design](#exporting-your-design) ·
[Shortcuts](#shortcuts) · [Problems and answers](#problems-and-answers) · [What it does not model](#what-it-does-not-model)

---

## Your first simulation

This takes about two minutes.

1. **Create an account** on the Register page. You land on your projects.
2. Click **New Project**, give it a name, and open it.
3. **Drag** a **Client**, an **API Server** and a **Database** from the left onto the canvas, one below the other.
4. **Connect them.** Point at the Client, and drag a cable from the socket below it to the socket on top of the API Server.
   Then do the same from the API Server to the Database.
5. Click **Run Simulation**.

Each component shows itself at work: lights are busy workers, a needle points at the server the load
balancer picks, memory cells flash green for a cache hit. The pulses of light in the cables are requests on their way, in the colour of the component that sent them. When you see **Report Ready**, all 1,000 requests have finished.
Click **Full report** for the details.

![The editor](images/editor.png)

Hover over a component while nothing is running, and it shows you what it does. During a run, the parts list
makes way for the canvas and comes back when you reset.

Your drawing is saved about two seconds after each change. The label next to the project name shows
**Saved** or **Unsaved Changes**. Load, scaling and chaos settings and the runs you kept to compare are saved
with the project too.

The design is locked during a run: you can move components, but not add, connect or delete them. Close the run
to change it. Leaving the project ends the run, and stops its Docker containers.

---

## The components

| Component | What it stands for | What it does with a request |
|---|---|---|
| **Client** | Your users | Sends the traffic. Every design needs exactly one. |
| **API Server** | Your application code | Works on it, then calls a cache, database or queue. |
| **Load Balancer** | nginx, AWS ELB | Picks one of the servers connected to it. |
| **Database** | PostgreSQL, MySQL | Runs a query. |
| **Redis** | A cache | Answers at once on a hit. On a miss, the database is asked. |
| **Queue** / **Kafka** | RabbitMQ, a Kafka topic | Passes it on to its consumer. |
| **CDN** | Cloudflare, CloudFront | Answers at once on a hit. On a miss, the origin is asked. |

A design needs **one Client** and **at least one API Server**, and every component must be reachable
from the Client.

**Two ways to connect a cache.** Both work:

- API → Redis → Database: the cache fetches from the database on a miss.
- API → Redis **and** API → Database: the API asks the database itself on a miss.

### Settings of a component

Click a component to change it on the right.

| Setting | Meaning |
|---|---|
| **Processing Time** | How long one request takes, once work on it starts. |
| **Instance Size** | Medium does 2 times and Large 4 times as much at once. It costs more too. |
| **Cache Hit Rate** | Redis and CDN only: how often the answer is already there. |

Click a **cable** to change its **Network Latency**. It is 400 ms at first, so that you can see the pulses
travel. For realistic numbers inside one data centre, use 1 to 5 ms.

### How much each one can handle

A component works on a limited number of requests at once. The rest wait in line, and when the line is
full, new requests are dropped.

| Component (Small) | At once | Waiting | Processing time | Most requests per second |
|---|---|---|---|---|
| API Server | 10 | 100 | 15 ms | about 660 |
| Database | 20 | 100 | 50 ms | 400 |
| Redis | 100 | 500 | 2 ms | 50,000 |
| Queue, Kafka | 500 | 10,000 | 5 ms | 100,000 |

The last column is *at once ÷ processing time*. This is the most useful sum in the whole app: the
component with the lowest number is your bottleneck.

---

## Traffic and scaling

Click **Load & Scale**.

![Load settings](images/load.png)

- **Virtual Users**: each one sends about **one request a second**. So 500 users make about 500 requests a second.
- **Requests per VU**: how many each user sends. This decides how long the run lasts: 10 requests take about 10 seconds.
- **Traffic Pattern**
  - *Constant*: steady.
  - *Ramp Up*: users join over the first 10 seconds.
  - *Spike*: 10 times the traffic for a moment, in the middle of the run.
  - *Wave*: up and down.
- **Load Balancer Algorithm**
  - *Round Robin*: each server in turn.
  - *Weighted Round Robin*: bigger servers get more.
  - *Least Connections*: the least busy server. Best when some servers are slower.
  - *Random*.

On the **Auto-Scaling** tab you can let a component add copies of itself when it gets busy. Choose
what to watch (CPU or queue depth), the level that starts a new copy, and the most copies allowed.

---

## Breaking things on purpose

**The quickest way:** hover over any component and click its power button. It goes down as if it had
crashed. Click again to bring it back. Try it on one of two servers behind a load balancer during a run,
and watch the traffic move to the other one.

For everything else, click **Chaos**. You can change these before or **during** a run.

**Failures**

| Switch | Effect |
|---|---|
| Crash API Server | The first API server goes down. |
| Database, Redis, Queue, Kafka | Every component of that kind goes down. |
| CPU Overload | Every step gets 150 ms slower. |
| Network Delay | Adds time to every line. |
| Packet Loss | This share of requests gets lost on every line. |

**Protection**

| Setting | Effect |
|---|---|
| Timeout | Give up on a request after this long. 0 turns it off. |
| Retries | Send a failed request again, waiting longer each time. |
| Circuit Breaker | After 3 failures in a row, stop calling a component for 5 seconds, then try it once. |

---

## Reading the results

The lamp next to a name shows how full the component is: green, amber from 60%, red from 90%. Below the name you
read what it is doing, such as *98/s, 31% hits* or *Full, 42 waiting*. Orange dots beside a machine are requests
waiting in line. A grey machine is down.

The square in the top right corner is your **users**. Each dot is one user, and its colour tells you which kind of
component their request is at: the same colours as the cables. A pale dot is still on its way there, a grey one is
waiting to send the next request, and a cross means that a request has just failed. Click the title to fold it away. The number beside it is how many requests are
open at the same moment. When a component is the bottleneck, the whole square slowly takes its colour.

![A simulation running](images/running.png)

After the run, click **Full report**. It starts with the result in one sentence, and names the component that
explains it.

![The report](images/report.png)

| Number | What it tells you |
|---|---|
| **Succeeded** | How many requests got an answer. Look at this first. |
| **Average latency** | The usual waiting time. It can hide problems. |
| **P95 / P99** | 95% (or 99%) of requests were at least this fast. If these are far above the average, some users wait much longer than others. |
| **Most in a second** | The most requests finished in one second. |
| **Cost a month** | A rough figure for comparing two designs. It is not a cloud price. |

Below that, a table shows what each component did, with the one that turned requests away at the top. The
**Requests** tab follows single requests step by step, and shows where their time went.

**To compare two designs:** run the first, click **Save to compare**, change something, run again, and
open the **Compare** tab. The best value in each column is green. The same design and settings always give nearly the same result, so a
difference comes from your change.

---

## Exercises

Start each one from Client → API Server → Database with the standard settings, unless it says otherwise.
Your numbers should come close to these.

### 1. Find the bottleneck

Set **500** virtual users and run.

- **You see:** about 900 of 5,000 requests fail, all at the Database.
- **Why:** it can do 400 requests a second and gets 500.

### 2. Fix it in three ways

Keep 500 users and try each one separately:

| Fix | Failed | Latency | Cost |
|---|---|---|---|
| Set the Database to **Medium** | 0 | 865 ms | $100 |
| Put a **Redis** between the API and the Database | 0 | 904 ms average, 1,267 ms P95 | $75 |
| Switch on **Auto-Scaling** for the Database | 0 | 865 ms | $60, plus the extra copy while it runs |

- **Why the cache is slower here:** a miss has one more line to travel, and each line takes 400 ms.
  Set the lines to 5 ms and the cache wins. That is why caches sit close to the application.

### 3. Survive a crash

Switch on **Crash API Server** and run: every request fails. Now use Client → Load Balancer → two API
Servers, and run again: **nothing fails**, because the load balancer skips the server that is down.

### 4. Retry on a bad network

Go back to 100 users and set **Packet Loss** to 10%.

- About 200 of 1,000 requests fail.
- Now set **Retries** to 3: only one or two fail, but P95 rises from 865 to about 1,370 ms. Retries buy
  success with time.

### 5. See what a circuit breaker does

Set the Database's processing time to **500 ms** and the **Timeout** to **2,000 ms**. It can now do only
40 requests a second and gets 100.

- Without a breaker, about 60 of 1,000 succeed. Nearly every request waits the full 2 seconds and then fails.
- With the **Circuit Breaker** on, about 120 succeed, and most of the others fail at once instead of waiting.

A breaker does not fix a slow database. It stops the waiting, and gives the database room to recover.

---

## Real Docker

The normal simulation calculates everything in your browser. **Real Docker** starts real containers on
your own computer instead, and sends them real requests.

![A Real Docker run](images/docker.png)

**You need** Docker Desktop running, and a backend started with `SANDBOX_ENABLED=true`
(see the backend README).

1. Click **Real Docker**. The first line tells you whether Docker is ready.
2. Click **Start Real Containers**. This takes about 30 seconds, and longer the first time, because
   Docker has to download the images.
3. Watch the logs of each container. **Live Canvas View** shows the same run on your drawing.

| Your component | Runs as |
|---|---|
| API Server | A small Node.js server that really calls Redis, PostgreSQL and RabbitMQ |
| Load Balancer, CDN | nginx |
| Database | PostgreSQL 16 |
| Redis | Redis 7.4 |
| Queue, Kafka | RabbitMQ |

**Limits:** 50 users, 20 requests per user and 12 containers. Everything is removed after 2 minutes, or
when you click **Stop & Tear Down**.

**Do not expect the same numbers** as in the simulation. All containers share your computer, each with a
small part of its CPU, so they are much slower. Use Real Docker to see that a design works, and the
simulation to compare designs.

---

## Exporting your design

**Export K8s** turns your drawing into files you can use elsewhere: Docker Compose, nginx, Kubernetes
manifests and a k6 load test. The commands to run them are at the bottom of the window.

The API servers in these files are placeholders. Replace them with your own application.

---

## Shortcuts

| Keys (use ⌘ on a Mac) | Action |
|---|---|
| Ctrl + S | Save now |
| Ctrl + Z / Ctrl + Y | Undo / redo |
| Ctrl + C / Ctrl + V | Copy / paste |
| Ctrl + D | Duplicate |
| Ctrl + A | Select all |
| Delete | Delete the selection |
| Scroll | Zoom |

---

## Problems and answers

| Problem | What to do |
|---|---|
| *Missing Client*, *Missing API* | Add the component it names. |
| *Disconnected* or *Unreachable component* | Connect it, or delete it. Lines run from the caller to the one being called. |
| The run is slow to watch | Choose 2x or 5x speed next to the controls. |
| Every request fails | Open **Chaos** and check that nothing is still switched on. |
| *Docker sandbox is disabled* | Start the backend with `SANDBOX_ENABLED=true`. |
| *Docker daemon is not running* | Start Docker Desktop, then click **Recheck**. |
| *You already have an active sandbox run* | Stop it, or wait 2 minutes. |
| You are sent to the login page | Your login lasts 24 hours. Sign in again. |

---

## What it does not model

The simulator is a teaching tool, and it leaves things out:

- Latency counts the way **to** the last component, not the way back.
- A component connected to several others calls all of them, one after another, Redis first. After a cache
  hit it skips the database. A Load Balancer, a CDN and a Queue pick one instead. Real Docker calls them all
  too, but reads the database even after a cache hit.
- If Redis is down, requests that need it fail. They do not fall back to the database.
- Cache hits are decided by chance, using the hit rate you set. There are no real keys or expiry times.

So use the results to compare designs and to understand why they behave as they do, not to predict the
exact numbers of a real system.

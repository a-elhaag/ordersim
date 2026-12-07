# OrderSim: project specification

Simulation of Engineering Systems, course project. Team of three.

This is the working spec. It says what we build, how the pieces fit, and how we check that the numbers are right. Citations in square brackets point to the list at the bottom. Anything marked **(ours)** is a design choice we made, not something taken from the lectures or the book.

## 1. What we are building

A desktop program that simulates an online ordering system running on three server tiers (web, application, database) with a stock level behind the database. Orders arrive at random, wait in front of each tier, get served, and take units out of stock. Stock is refilled by a periodic review policy. The user changes the parameters in a GUI and watches the queues, the stock level and the performance numbers move.

The task from the doctor is a system like an online order, simulated by programming and not solved mathematically. So the program never uses a closed-form queue formula to produce results. The formulas appear only in the test suite, as a way to check the simulation (section 11).

Language and GUI: TypeScript for the model and the page, compiled with `tsc`, hosted on GitHub Pages with no server **(ours)**. We first built it in Python and then ported it; `tests/golden.json` holds results of the Python version and the tests check that the port gives the same numbers. **To confirm with the doctor:** whether a web page in TypeScript is acceptable.

## 2. Scope

In scope:

- Event-driven simulation of a three-tier queueing network with several servers per tier [L5, L6].
- Inventory with periodic review, lead time and shortages [L7].
- Our own random number generators, with the two tests from lecture 9 [L8, L9].
- A Petri net view of the order flow [L8-PN, M].
- A step-by-step simulation table like the ones used in the lectures [L6, L8].

Out of scope: real network traffic, real databases, user accounts, payments, anything that needs a server to be running. The "servers" are just numbers in the model.

## 3. How the course material maps to the program

| Lecture | Topic | Where it shows up | Module |
|---|---|---|---|
| 3, 4 | Probability, distributions | Discrete tables for interarrival, service, demand, lead time. Exponential option. | `variates.ts` |
| 5 | Queue model, $L_s, L_q, W_s, W_q$ | Output measures per tier | `stats.ts` |
| 6 | Multi-server queue simulation | Several servers per tier, simulation table | `queueModel.ts`, `table.ts` |
| 7 | Inventory, lead time, buffer stock, $M$ and $N$ | Periodic review stock policy | `inventory.ts` |
| 8 | Midsquare and LCG | Both generators; midsquare is chosen in the config file | `rng.ts` |
| 8 (Petri) | Places, transitions, tokens, shared resources | Petri net tab | `petri.ts` |
| 9 | Chi-square and autocorrelation tests | Tests and report, not on the page | `rngTests.ts` |

## 4. The system model

### 4.1 Flow

```
arrival -> [web queue] -> web servers -> [app queue] -> app servers -> [db queue] -> db server -> done
                                                                              |
                                                                       takes units from stock
```

Each tier is a single FIFO queue in front of $c$ servers. By default the servers of a tier are alike. Each server can instead be given its own service distribution, as with Able and Baker in lecture 6 [L6]; when several are free, the lowest numbered one takes the order. A tier still uses one random stream. $c$ for each tier is a GUI parameter (web 1 to 4, app 1 to 6, db 1 to 2). A free server takes the next order in the queue. Queues have no size limit in the base version.

### 4.2 Entities and state

An order carries: id, arrival time, units wanted, and a timestamp for entering and leaving each tier. The system state is the queue length and busy-server count of each tier, the stock level $I$ (it can go below zero, which means backlog), and the simulation clock.

### 4.3 Events

The simulation advances from event to event, not in fixed time steps. We keep a priority queue (a heap) ordered by event time, with a sequence number as tie-breaker so two events at the same time always run in the order they were created. That keeps runs reproducible.

| Event | What happens |
|---|---|
| `ARRIVAL` | Create an order, schedule the next arrival, put the order in the web queue or start service if a server is free |
| `WEB_DONE` | Free the web server, pass the order to the app tier, start the next waiting order |
| `APP_DONE` | Same, passing to the db tier |
| `DB_DONE` | Free the db server, remove the units from stock, record the order as finished |
| `REVIEW` | Inventory review every $N$ time units, place an order if needed, schedule its delivery |
| `DELIVERY` | Add the delivered quantity to stock |
| `END` | Stop the run (in the code the run loop stops at time $T$, there is no event object) |

Time unit is hours, as a float.

### 4.4 Time-weighted statistics

Averages like the mean queue length are time averages, not averages over events. Between two events the state is constant, so each state value is weighted by how long it lasted:

$$\bar{L}_q = \frac{1}{T}\int_0^T L_q(t)\,dt \approx \frac{1}{T}\sum_i L_q^{(i)}\,(t_{i+1}-t_i)$$

The code keeps a running sum and updates it just before every state change. Getting this wrong (averaging at event times only) is the most common mistake in a first simulation, so there is a test for it.

## 5. Random numbers and random variates

### 5.1 Generators

Two generators, picked in the GUI, both written by us. `Math.random` is not used anywhere. The LCG uses `BigInt`, because $aX_n$ is larger than a normal number can hold exactly.

**Midsquare** [L8]. Square the previous number, take the middle four digits as the next number, divide by $10^4$ to get $U \in [0,1)$. Known to degenerate quickly (it can fall into a short cycle or reach zero), which is a good thing to show in the RNG tab next to the LCG.

**Linear congruential generator** [L8, HD]:

$$X_{n+1} = (a X_n + c) \bmod m, \qquad U_n = \frac{X_n}{m}$$

Default parameters: $a = 1103515245$, $c = 12345$, $m = 2^{31}$. These satisfy the Hull and Dobell conditions for a full period [HD]: $c$ and $m$ are coprime, $a-1$ is divisible by every prime factor of $m$ (the only one is 2), and $a-1$ is divisible by 4. The GUI should check these three conditions for whatever $a, c, m$ the user types in and show a warning if one fails. A small preset in the style of the lecture examples is also offered so the table can be compared by hand.

Reference values for tests (seed 42, default parameters):

| n | $X_n$ | $U_n$ |
|---|---|---|
| 1 | 1250496027 | 0.5823 |
| 2 | 1116302264 | 0.5198 |
| 3 | 1000676753 | 0.4660 |
| 4 | 1668674806 | 0.7770 |
| 5 | 908095735 | 0.4229 |

### 5.2 Streams

The model has six sources of randomness: interarrival time, web service, app service, db service, units demanded, and lead time. Each gets its own generator instance with its own seed. **(ours)** This way, changing the number of app servers does not shift the random numbers used for arrivals, and two scenarios can be compared on the same arrivals. Seeds come from one master seed in the GUI: stream $k = 0 \dots 5$ starts $k \cdot \lfloor m/7 \rfloor$ draws after the master seed on the default LCG, so the streams do not overlap for the first $m/7$ draws. We first used $m/6$. That puts three pairs of streams $m/2$ apart, where a power-of-two LCG gives $U' = U + 0.5 \bmod 1$; a test now checks every pair for correlation at small lags. Replication $r$ takes its master seed $r \cdot 10^7$ draws further on, which limits $R$ to 30. Midsquare seeds are the first four digits of the same states.

### 5.3 From uniform numbers to times

Two ways, both selectable per distribution:

**Table lookup.** This is the method in lecture 8 [L8]. The user gives a table of values with probabilities. We build cumulative ranges and find the range the number falls in. In the lecture example, $U = 0.5811$ lands in the $0.50$ to $1.00$ range and gives an interarrival time of 3 minutes in the lecture (our clock reads it as hours). Default tables go in `config/defaults.json`.

**Exponential**, by inverse transform [B, ch. 8]:

$$T = -\frac{1}{\lambda}\ln(1-U)$$

Used when the user wants a classic M/M/c setup. It is also what the validation runs use.

## 6. Inventory

Periodic review, in the form taught in lecture 7 [L7] and treated as a standard example in the book [B, ch. 2].

- Every $N$ hours the stock is checked.
- The order quantity brings the stock back up to the target level $M$, counting any backlog: $Q_i = M - I_i + B_i$, where $I_i$ is the stock on hand at review $i$ and $B_i$ is the backlog (units owed to customers). The code keeps one signed stock level $S$ (section 4.2), so $I_i = \max(S, 0)$ and $B_i = \max(-S, 0)$. Using $S$ itself as $I_i$ would count the backlog twice. With stock of 4 and no backlog and $M = 11$, the order is 7 units, which is the "11 - 4 + 0" pattern in the lecture slides.
- The order arrives after a lead time $L$ drawn from a table. During the lead time orders keep taking stock, so it can run out. Buffer (safety) stock is simply a higher $M$ [L7].
- When stock is short the order still completes and stock goes negative. That negative part is the backlog. **(ours)** The lecture example is the one we followed; whether the doctor wants lost sales instead should be confirmed.

Each order wants 1 to 3 units (table, default 60 / 30 / 10 percent). **(ours)**

Defaults **(ours)**: customers arrive 1 to 4 hours apart and each server takes 1 to 5 hours; review every 96 hours, delivery 24, 36 or 48 hours (30 / 50 / 20 percent), $M = 90$, a run of 1152 hours (48 days, 12 reviews). Server times of hours are long for a web shop; we chose one unit for the whole system and should say so in the report.

**Assumption to state in the report (ours):** the lead time is shorter than $N$, so there is never more than one order on the way. The GUI refuses a lead time table whose maximum is $N$ or larger.

We do not compute costs. Lecture 7 uses total cost as the performance measure to choose $M$ and $N$ [L7]; we removed it on purpose and judge a policy by the stock and shortage measures in section 8. The report should say this.

## 7. Petri net tab

A separate view that shows the order flow as a Petri net [M, L8-PN]: places hold tokens, transitions fire when all input places have enough tokens, firing moves tokens.

Net for one tier (the same shape is repeated for each tier):

- Places: `Queue`, `ServersFree` (starts with $c$ tokens), `Busy`, `Next`
- Transitions: `Start` (takes one from `Queue` and one from `ServersFree`, puts one in `Busy`), `Finish` (takes one from `Busy`, puts one in `ServersFree` and one in `Next`)

`ServersFree` is the shared resource from the lecture: two orders cannot use the same server because there is only one token per server.

The tab draws the whole net, web to database, in one picture. The user fires a lit transition by clicking it, adds orders, or presses Play, which fires a randomly chosen enabled transition (our own LCG) about once a second. It shows what the last firing did, which transitions can fire, a table of the marking per stage and the marking vector. It does not reproduce the timing of the main simulation. Changing the number of servers resets the net. One invariant is tested: for each tier, tokens in `ServersFree` plus tokens in `Busy` always equal $c$.

## 8. Output measures

Per tier and for the whole system, from lecture 5 [L5]:

- Mean number in queue $L_q$, mean number in system $L_s$ (time-weighted)
- Mean wait in queue $W_q$, mean time in system $W_s$ (per order)
- Server utilization $\rho$ (fraction of time busy, averaged over servers), and one per server when their speeds differ
- Longest wait in queue at each tier, over orders that finished there (the bank example in lecture 2). Over replications we report the mean of the longest waits
- Throughput (orders finished per time unit)

Inventory: mean stock, number of reviews that placed an order, number of orders that hit an empty shelf (stock on hand was less than the units wanted), and fraction of time with backlog.

Results of one run are noisy. The command line runs $R$ replications (default 10) with different master seeds and reports mean and a 95 percent confidence interval using the $t$ distribution [B, ch. 11]. A warm-up period to drop from the statistics, the number of replications and the master seed are set in `config/defaults.json` (0, 10 and 43); the page does not offer them.

## 9. The GUI

Light, warm, no neon colors. One page, three tabs (Live, Table, Petri net), with the parameter panel on the left. Sliders for arrival rate (a multiplier on the arrival rate), servers, $M$ and $N$ (in hours); and collapsible groups (customers, server speed, delivery, run settings). Under server speed, a tick box per tier gives each server its own distribution. Distributions are edited as rows of value and chance in percent, or as an exponential average; the page refuses to apply a table until the chances add to 100. Changing a parameter restarts the run. Animation is switched off for users who ask for reduced motion.

1. **Live.** An animated pipeline: orders as dots that queue and are served at the three tiers, a warehouse that empties and shows backlog in red, and a truck that crosses during the lead time. Play, step one event, restart, speed. Five story chapters set the parameters and explain what to watch; a test checks that each claim holds. Live numbers and queue and stock charts. Replication results come from the command line.
2. **Table.** The simulation table of one tier, laid out as in the lectures: time between arrivals, arrival time, service time, service begins, waiting time, service ends, time in system and server idle time, with a totals row [L5]. A tier with several servers gets one column group per server [L6]. The lecture averages are shown below the table. The user picks the tier and how many customers (default 20, at most 1000); customers still in service when the run ends are left out. Uniform numbers are shown as two random digits, 01 to 99 and 00, as on the slides. Customers are numbered 1, 2, 3 in the order they reach the chosen tier, so past the web tier the number need not be the order id. Export to CSV. `node src/cli.ts --table N` still prints all tiers in one wide CSV. Choosing Stock gives the table of lecture 7 [L7]: cycle, beginning stock, demand, ending stock, shortage, order quantity, random number for the lead time and time until the order arrives. Our clock is in hours and demand comes from finished orders, so a row is 24 hours, one day as in the lecture (shorter if the review comes first), there is a Delivered column because a truck can arrive inside a row, and there is no random number for demand.
3. **Petri net.** Section 7, with tokens moving along the arcs.

The page plays the model directly. The tables run in a Web Worker so the animation does not freeze.

## 10. Code layout

```
simulation/
  index.html, style.css
  src/
    cli.ts              headless run
    sim/                rng, rngTests, variates, engine, queueModel,
                        inventory, petri, stats, table, run
    web/                main, live, stage (animation), form, params (validation),
                        charts, petriView, worker, dom
  config/defaults.json
  tests/
  docs/                 report material, screenshots
  .github/workflows/    builds and deploys the page
```

`src/sim/` never imports from `src/web/`. A full run works from the command line with no browser.

## 11. Testing and validation

Verification means the code does what we meant. Validation means the model behaves like the system. For this course project the second one is mostly a sanity check [B, ch. 10].

### 11.1 Unit tests

- LCG reproduces the reference values in section 5.1.
- Hull-Dobell check returns true for the default parameters and false for, say, $a=2$, $c=0$, $m=2^{31}$.
- Table lookup returns the correct value on both sides of every range boundary.
- Chi-square statistic equals a hand-computed value on a small fixed sample. The critical value for $k=10$ classes at $\alpha=0.05$ ($df=9$) is $16.919$ [L9].
- Event heap pops equal-time events in creation order.
- Petri net: `ServersFree + Busy = c` after every firing, over a long random firing sequence.

### 11.2 Queue check against theory

Run the base queue with exponential interarrival and service times and compare to the textbook M/M/c results [L5, L6, B, ch. 6]. The program itself never uses these formulas. With

$$\rho = \frac{\lambda}{c\mu}, \qquad P_w = \frac{\frac{a^c}{c!\,(1-\rho)}}{\sum_{k=0}^{c-1}\frac{a^k}{k!} + \frac{a^c}{c!\,(1-\rho)}}, \qquad a = \frac{\lambda}{\mu}$$

$$L_q = P_w\,\frac{\rho}{1-\rho}, \qquad W_q = \frac{L_q}{\lambda}, \qquad W_s = W_q + \frac{1}{\mu}$$

reference values, computed with a short script and not by hand:

| Case | $\rho$ | $L_q$ | $W_q$ | $W_s$ |
|---|---|---|---|---|
| M/M/1, $\lambda=0.8$, $\mu=1$ | 0.800 | 3.200 | 4.000 | 5.000 |
| M/M/3, $\lambda=5$, $\mu=2$ | 0.833 | 3.511 | 0.702 | 1.202 |

Target: after at least 200,000 arrivals the simulated $W_q$ is within 3 percent of the table. With seed 42 and 201,798 arrivals the simulated $W_q$ was 4.060 for M/M/1 (1.5 percent high) and 0.716 for M/M/3 (1.9 percent high). One seed only; both are inside the target. High utilization converges slowly, so if the M/M/1 case misses at 200,000, run longer before suspecting a bug.

### 11.3 Random number tests on the default generator

Chi-square on 100 numbers from the default LCG (seed 42), 10 classes: counts per class were 12, 14, 10, 7, 12, 11, 7, 8, 8, 11, giving $\chi^2 = 5.2$ against a critical value of $16.919$. Uniformity is not rejected.

Autocorrelation test [B, ch. 7]. For lag $m$, starting at the $i$-th number, with $M$ the largest integer such that $i + (M+1)m \le N$:

$$\hat\rho_{im} = \frac{1}{M+1}\sum_{k=0}^{M} R_{i+km}\,R_{i+(k+1)m} - 0.25, \qquad \hat\sigma_{\rho} = \frac{\sqrt{13M+7}}{12(M+1)}, \qquad Z_0 = \frac{\hat\rho_{im}}{\hat\sigma_{\rho}}$$

Do not reject independence if $-z_{\alpha/2} \le Z_0 \le z_{\alpha/2}$, with $z_{0.025} = 1.960$.

On the same 100 numbers (seed 42) $Z_0 = -1.48$ for lag 1 and $-2.63$ for lag 5. The second one is outside $\pm 1.96$. With $N = 1000$ (seed 42) $\chi^2 = 9.94$, and $Z_0 = 1.15$ and $0.57$.

The default seed is now 43, because lecture 8 advises against even seeds [L8]. With seed 43 nothing is rejected: $N = 100$ gives $\chi^2 = 6.2$ and $Z_0 = -0.20$, $0.88$; $N = 1000$ gives $\chi^2 = 10.56$ and $Z_0 = 0.40$, $0.45$. The rejection at seed 42 stays in the report; changing the seed does not make it go away.

Lecture 9 measures autocorrelation differently [L9]:

$$r(k) = \frac{1}{(n-k)\,s^2}\sum_{i=1}^{n-k}(x_i - \bar{x})(x_{i+k} - \bar{x})$$

with $s^2$ the sample variance (divisor $n-1$). Values near 0 mean independence; the lecture sets no limit. A test reproduces its five-number example. The lecture also averages $|r(k)|$ over all $k$; we do not. With seed 43, $r(1) = -0.008$ and $r(5) = -0.087$ for $N = 100$, and $0.016$ and $0.034$ for $N = 1000$.

### 11.4 Hand check of the table

Before the GUI is built, produce the simulation table for the first 6 orders on a single tier with a fixed seed and check every row by hand (arrival = previous arrival + interarrival, start = max(arrival, previous end), wait = start - arrival, end = start + service). The same hand check goes into the report as an appendix.

## 12. Who does what

| Person | Owns | First deliverable |
|---|---|---|
| A | `rng.ts`, `rngTests.ts`, `variates.ts`, test vectors | Generators and both tests passing section 11.1 and 11.3 |
| B | `engine.ts`, `queueModel.ts`, `inventory.ts`, `stats.ts`, `table.ts` | One tier running from a script, hand check of 11.4 matches |
| C | `src/web/`, `index.html`, `petri.ts`, charts, report figures | Window with parameter panel that runs B's script and shows the table |

Build order that keeps everyone unblocked: A and B agree on the `RandomStream` interface first (`next()` returns a float in $[0,1)$; `seed` is settable). C starts with a fake simulation that returns fixed numbers so the GUI work does not wait for the model. Integration happens when B has one tier working, then tiers two and three, then inventory, then Petri.

## 13. Open points to confirm

1. Is TypeScript in a web page acceptable, or is a specific language or a desktop program required?
2. Backlog or lost sales when stock runs out?
3. Is it enough that the generators and their tests are in the code and report, with no screen for them on the page, and that we dropped costs?
4. How many pages and what format for the report, and is a demo planned? The Table tab and the hand check are there partly for the report.
5. Does the course allow using AI tools for code and documents, and if so how should it be disclosed? Whatever the answer, every team member should be able to explain every module and every formula in this document.

## References

- **[L3, L4]** W. O. Badr, "Probability as used in Simulation", Simulation of Engineering Systems, lectures 3 and 4. Course slides.
- **[L5]** W. O. Badr, "Queuing System", lecture 5. Course slides.
- **[L6]** W. O. Badr, "Queue Simulation for Multi Server", lecture 6, parts 1 and 2. Course slides.
- **[L7]** W. O. Badr, "Inventory Simulation", lecture 7. Course slides.
- **[L8]** W. O. Badr, "Random Number Generation", lecture 8. Course slides.
- **[L8-PN]** W. O. Badr, "Petri Net Simulation", lecture 8. Course slides.
- **[L9]** W. O. Badr, "Tests for Random Numbers", lecture 9. Course slides.
- **[B]** J. Banks, J. S. Carson II, B. L. Nelson and D. M. Nicol, *Discrete-Event System Simulation*, 5th ed., Pearson, 2010. Chapter 2 (simulation examples), 6 (queueing models), 7 (random-number generation), 8 (random-variate generation), 10 (verification and validation), 11 (output analysis).
- **[M]** T. Murata, "Petri nets: properties, analysis and applications", *Proceedings of the IEEE*, vol. 77, no. 4, pp. 541 to 580, April 1989. doi:10.1109/5.24143
- **[HD]** T. E. Hull and A. R. Dobell, "Random number generators", *SIAM Review*, vol. 4, pp. 230 to 252, 1962.

Note on sources: the lecture slides are partly images, so some worked examples could not be read as text. The $Z_0$ autocorrelation test is from the book; the lecture 9 method is $r(k)$ (section 11.3).

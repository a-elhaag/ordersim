# Hand check of the simulation table (SPEC 11.4)

Single tier (web, 1 server), seed 42, LCG, the interarrival and web service tables from `config/defaults.json`.

Cumulative ranges:

- Interarrival: below 0.25 gives 1 h, below 0.65 gives 2, below 0.85 gives 3, else 4.
- Service: below 0.30 gives 1 h, below 0.80 gives 2, else 3.

Rules: arrival = previous arrival + interarrival, start = max(arrival, previous end), wait = start - arrival, end = start + service.

| Order | U (arrival) | Interarrival | Arrival | U (service) | Service | Start | End | Wait |
|---|---|---|---|---|---|---|---|---|
| 1 | 0.5823 | 2 | 2 | 0.9223 | 3 | 2 | 5 | 0 |
| 2 | 0.5198 | 2 | 4 | 0.2190 | 1 | 5 | 6 | 1 |
| 3 | 0.4660 | 2 | 6 | 0.1571 | 1 | 6 | 7 | 0 |
| 4 | 0.7770 | 3 | 9 | 0.1169 | 1 | 9 | 10 | 0 |
| 5 | 0.4229 | 2 | 11 | 0.2652 | 1 | 11 | 12 | 0 |
| 6 | 0.0334 | 1 | 12 | 0.5161 | 2 | 12 | 14 | 0 |

The rows are program output and agree with the rules above. We still have to redo them with pencil for the report appendix.

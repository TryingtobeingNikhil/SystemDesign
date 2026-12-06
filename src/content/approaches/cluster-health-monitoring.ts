import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'cluster-health-monitoring',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed heartbeat load, detection budget and false-alarm math. Fixed the data-center partition story: monitors and the consensus registry are per data center (the draft claimed the isolated side lacked a majority, which per-DC registries contradict), and monitors avoid the machine\'s own rack.' },
  framing: 'Failure detection is guessing: a silent machine might be dead, paused or cut off. This question tests whether you make that guess carefully (adaptive timeouts, several independent observers, a suspect state) and whether you turn many correlated symptoms into one useful page using topology. The monitoring system must also fail in a way someone notices.',
  assumptions: [
    'Each machine runs a small agent that can send heartbeats and run local checks (disk errors, request latency, filesystem health).',
    'An inventory knows each machine\'s rack, switch, power domain and data center.',
    'A small consensus-backed store is available per data center for health state.',
    'An external paging provider delivers notifications and can raise an alarm when an expected heartbeat stops.',
  ],
  invariants: [
    'A machine is marked down only when a majority of its assigned monitors (in its own data center, in racks other than its own and each other\'s) agree it is unreachable, and the vote is committed by that data center\'s registry quorum.',
    'Every machine is in exactly one health state at a time (healthy, suspect, degraded, down), and every transition is recorded with its reason.',
    'An incident produces one page: alerts with the same grouping key share a notification, and child alerts are suppressed while a parent alert for their rack, switch or data center is firing.',
    'If the monitoring pipeline stops delivering, someone is paged by a system outside it.',
  ],
  estimates: [
    { quantity: 'Heartbeat traffic', value: '10,000 machines x 3 monitors / 5 s = 6,000 messages/s', decision: 'Trivial load, so a dedicated monitor tier with redundant observers is affordable; gossip is not needed for scale.' },
    { quantity: 'Detection budget', value: '5 s heartbeat; adaptive suspicion after roughly 3 missed beats (~15 s); quorum confirmation and indirect probe within ~5-10 s', decision: 'Fits the 30-second target while giving a paused machine time to recover before being declared dead.' },
    { quantity: 'False alarms from a fixed 10 s timeout', value: 'Even a 1-in-100,000 chance per machine-minute of a pause over 10 s gives 10,000 x 1,440 x 0.00001 ≈ 144 false verdicts per day', decision: 'A single observer with a fixed timeout cannot meet "one or two per day"; require multiple observers, adaptive timeouts and a suspect state.' },
    { quantity: 'Worst correlated failure', value: 'A rack is 40 machines; a data-center power event is ~3,300', decision: 'Alert grouping and inhibition must work on topology labels, otherwise a single event pages thousands of times.' },
  ],
  approaches: [
    {
      id: 'redundant-monitors-topology-alerts',
      name: 'Redundant monitors, quorum verdicts and topology-aware alerting',
      stance: 'recommended',
      summary: 'Each machine heartbeats to three monitors chosen by consistent hashing so they sit in different racks. Monitors use adaptive (phi-accrual style) suspicion and an indirect probe through a peer before voting; a quorum of two marks the machine down in a replicated health registry that schedulers read. State changes feed an alert evaluator, and an alert manager deduplicates, groups by topology, inhibits child alerts under a parent failure, respects silences, and pages once. A dead man\'s switch at the paging provider catches a silent monitoring failure.',
      sketch: {
        caption: 'Agents heartbeat to redundant monitors that vote state into a health registry read by schedulers; state changes become alerts that an alert manager groups by topology before paging once, while an always-firing heartbeat reaches an external dead man\'s switch.',
        nodes: [
          { id: 'agents', label: 'Node agents', kind: 'client', col: 0, row: 1, note: 'local checks' },
          { id: 'mon', label: 'Monitors', kind: 'worker', col: 1, row: 1, accent: true, note: '3 per node' },
          { id: 'reg', label: 'Health registry', kind: 'store', col: 2, row: 1, note: 'consensus' },
          { id: 'sched', label: 'Scheduler / LB', kind: 'client', col: 2, row: 0 },
          { id: 'eval', label: 'Rule evaluator', kind: 'service', col: 3, row: 1 },
          { id: 'am', label: 'Alert manager', kind: 'service', col: 4, row: 1, accent: true, note: 'group, inhibit' },
          { id: 'topo', label: 'Topology map', kind: 'store', col: 4, row: 0 },
          { id: 'pager', label: 'Paging service', kind: 'external', col: 5, row: 1 },
          { id: 'dms', label: 'Dead man\'s switch', kind: 'external', col: 5, row: 2 },
        ],
        edges: [
          { from: 'agents', to: 'mon', label: 'beat / 5 s', step: 1 },
          { from: 'mon', to: 'reg', label: 'vote', step: 2 },
          { from: 'sched', to: 'reg', label: 'health', style: 'read', step: 3 },
          { from: 'reg', to: 'eval', label: 'state events', style: 'async', step: 4 },
          { from: 'eval', to: 'am', label: 'alerts', step: 5 },
          { from: 'am', to: 'topo', label: 'rack, switch', style: 'read', step: 6 },
          { from: 'am', to: 'pager', label: 'one page', step: 7 },
          { from: 'am', to: 'dms', label: 'always firing', style: 'async', step: 8 },
        ],
      },
      flow: [
        { title: 'Agents send heartbeats with local health', detail: 'Every 5 s each agent sends a heartbeat to its three assigned monitors (picked by consistent hashing among monitors in the machine\'s own data center, constrained to three different racks, none of them the machine\'s own rack). The heartbeat carries local check results: disk error counters, filesystem writability, p99 latency of a canary request against the local service.' },
        { title: 'Monitors suspect, probe and vote', detail: 'Each monitor keeps the recent inter-arrival times per machine and computes a suspicion level that grows as a beat becomes overdue relative to that machine\'s normal jitter. Past a threshold it marks the machine suspect and asks two peers in other racks to probe it directly. If they also fail, it votes "down". The registry marks the machine down when 2 of its 3 monitors vote down; degraded is set from local check results without any vote.' },
        { title: 'Schedulers read health', detail: 'Each data center has its own consensus-backed registry for its own machines, so verdicts never depend on a cross-data-center link; schedulers and load balancers watch it for changes (or read it at 1,000 req/s from local replicas) and stop placing work on suspect, degraded or down machines.' },
        { title: 'Transitions become events', detail: 'Every state change is appended to a change stream with machine, old state, new state, reason and votes.' },
        { title: 'Evaluate rules', detail: 'The rule evaluator combines state events with a few metrics: machine down for more than 1 minute, more than 10% of a rack down, degraded disk for 10 minutes. Each rule has a "for" duration so flapping states do not fire. It emits alerts with labels (machine, rack, switch, data center, rule) and a fingerprint.' },
        { title: 'Group and inhibit with topology', detail: 'The alert manager deduplicates by fingerprint, groups by (rule, data center, rack) with a short wait (for example 30 s) to collect a burst, and suppresses machine-level alerts when a parent alert (rack, switch or data center) is firing for their topology. Silences cover planned maintenance by label match.' },
        { title: 'Page once', detail: 'Each new group produces one notification listing the affected machines, sent with the group key as an idempotency key, so retries do not double-page. Updates to the same group are added to the existing incident, not sent as new pages.' },
        { title: 'Dead man\'s switch', detail: 'The alert manager continuously sends an always-firing "monitoring is alive" alert to the external paging provider. If it stops arriving for a few minutes, the provider pages on-call directly.' },
      ],
      components: [
        { name: 'Failure detector', choice: 'Adaptive suspicion per machine plus indirect probes from peers', why: 'Adapts to each machine\'s normal jitter and separates "I cannot reach it" from "nobody can reach it".' },
        { name: 'Observer placement', choice: 'Three monitors per machine in different racks, quorum of two', why: 'One monitor\'s own network problem or pause cannot mark healthy machines dead.' },
        { name: 'Health registry', choice: 'Consensus-backed store per data center with watch support', why: 'Schedulers act on one agreed state, and a minority-side partition cannot write verdicts.' },
        { name: 'Alert manager', choice: 'Fingerprint dedupe, topology grouping, inhibition rules, silences', why: 'Turns one switch failure into one page and keeps planned work quiet.' },
        { name: 'Self-monitoring', choice: 'Always-firing heartbeat to an external dead man\'s switch, plus monitors watching each other', why: 'A monitoring system that dies quietly looks exactly like a healthy cluster.' },
      ],
      failures: [
        { scenario: 'Alert manager crashes after sending a page but before recording that the group was notified (partial failure)', response: 'On restart it re-evaluates active alerts and sends the notification again with the same group key; the paging provider deduplicates on that key, so on-call still sees one incident. Alert manager instances run in pairs and share notification state through gossip or the registry.' },
        { scenario: 'Monitors in one data center are cut off from the others', response: 'Every machine is judged only by monitors and a registry in its own data center, so the cut-off side keeps judging its own (still reachable) machines and has no vote on anyone else\'s, and the other two sides do the same. Nobody is declared dead because of the link. Cross-data-center reachability alerts fire instead: one "data center link down" alert, not 6,600 machine alerts.' },
        { scenario: 'Switch failure takes out 40 machines at once (overload of alerts)', response: 'Monitors vote 40 machines down; the rack rule fires; the alert manager groups all machine alerts by rack and inhibits them under the rack alert. On-call gets one page naming the switch.' },
        { scenario: 'Heartbeat storm after a data center recovers', response: 'Agents reconnect with jittered backoff, and monitors rate-limit state transitions so machines move suspect -> healthy over a minute instead of flooding the registry.' },
        { scenario: 'A machine heartbeats but is degraded', response: 'Local checks in the heartbeat (disk errors, canary latency) set degraded, and callers\' error rates per destination feed a rule that marks a machine degraded when many clients see it timing out.' },
      ],
      winsWhen: 'You need fast, low-false-positive verdicts that a scheduler can act on, plus paging that understands physical topology.',
      costs: 'A dedicated monitor tier and registry to run, tuning of suspicion thresholds, and topology data that must be kept accurate or grouping fails.',
    },
    {
      id: 'gossip-detection',
      name: 'Decentralized gossip failure detection',
      stance: 'alternative',
      summary: 'Machines probe random peers each round (SWIM style), use indirect probes through other peers before suspecting, and spread membership changes by gossip. Alerting reads membership from any node.',
      flow: [
        { title: 'Probe a random peer', detail: 'Each round a machine pings a random member; on no answer it asks k other members to ping it indirectly.' },
        { title: 'Suspect, then confirm', detail: 'Unanswered members are gossiped as suspect; if they do not refute within a timeout, they are declared dead and the update spreads epidemically.' },
      ],
      components: [
        { name: 'Membership protocol', choice: 'SWIM-style probing with suspicion and piggybacked gossip', why: 'Constant load per machine regardless of cluster size, with no central monitor to fail.' },
      ],
      failures: [
        { scenario: 'Network partition', response: 'Each side declares the other dead; a consumer must still decide which view to trust.' },
        { scenario: 'Alert storms', response: 'Gossip says who is gone but not why; topology grouping still needs a central alert manager.' },
      ],
      winsWhen: 'Membership is needed inside the cluster itself (a database or cache ring) and you want no extra infrastructure, or the cluster is far larger than a central tier could watch.',
      costs: 'Convergence is probabilistic, debugging is harder, and the result still has to be exported to schedulers and alerting.',
    },
  ],
  followUpNotes: [
    'Interval trades load and detection speed; 5 s fits a 30 s budget. A fixed timeout ignores that pauses and jitter differ per machine and over time, so it either fires on GC pauses or detects slowly. Adaptive suspicion based on recent arrival times, a suspect state, indirect probes and a quorum of observers cut false positives. Show the false-alarm arithmetic.',
    'One. Monitors mark 40 machines down, the rack or switch rule fires, and the alert manager groups by rack and inhibits machine alerts beneath a firing rack alert. Grouping needs accurate topology labels on every alert, and a short group wait so the burst is collected before paging.',
    'Each machine\'s monitors and registry live in its own data center, spread across racks; verdicts need a quorum of those monitors and a registry majority to commit. The isolated data center has no say over machines elsewhere, so the link failure cannot mark them dead. Alert on loss of cross-data-center reachability as one event.',
    'Heartbeats prove liveness, not health. Include local checks (disk error counters, a canary request\'s latency) in the heartbeat to set degraded, and use clients\' error and timeout rates per destination as a second signal. Degraded machines are drained, not declared dead.',
    'Monitors watch each other, the alert manager runs as a pair, and an always-firing heartbeat goes to an external provider that pages when it stops. Also alert on pipeline lag (state events not processed) and periodically inject a synthetic failure to prove the whole path pages.',
  ],
  pitfalls: [
    'One central pinger with a fixed timeout, which both misses its own network problems and fires on every long pause.',
    'Paging per machine, so a switch failure produces hundreds of notifications.',
    'Treating "heartbeat received" as "healthy" and missing gray failures such as a dying disk.',
    'Forgetting that the monitoring system can fail silently.',
  ],
};

export default approach;

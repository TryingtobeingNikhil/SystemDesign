import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'wire-transfer-api',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified idempotency, balance checks, clearing flow and estimates. Made partner dedupe on our reference an explicit assumption with a status-check and operations fallback, added the completion posting so in-transit nets to outstanding wires and returns debit settlement, applied the overdraft check to holds, kept pending_review wires out of batches, and numbered the sketch edges.' },
  framing: 'This is a ledger design question disguised as an API question. The core is an append-only double-entry ledger where every movement is a balanced journal entry, balances are updated in the same transaction with a conditional check, and an external rail is driven by a state machine that survives crashes and late returns. It tests idempotency, concurrency control on balances, and reconciliation with a system you do not control.',
  assumptions: [
    'All accounts in one currency per account; a transfer never crosses currencies (FX is out of scope).',
    'The ledger fits in one relational database cluster with a strongly consistent primary; 300 transfers per second is well within that.',
    'The partner bank accepts wire batches tagged with our unique reference per wire and provides acknowledgement files, return messages and a daily statement.',
    'Assumption to confirm with the partner: it deduplicates on our per-wire reference, so resubmitting a wire it already received is ignored. If it does not (or only within a short window), an unknown batch is never resubmitted blindly: the submitter queries the partner\'s status channel, and anything still unknown goes to operations to confirm with the partner before resubmission.',
    'Internal transfers complete immediately; outgoing wires are asynchronous and can fail or come back days later.',
  ],
  invariants: [
    'Every journal entry\'s postings sum to zero, and no posting is ever updated or deleted; corrections are new entries.',
    'An account\'s available balance never drops below minus its overdraft limit.',
    'A (client, idempotency key) pair produces at most one transfer, and each transfer moves money at most once.',
    'Each outgoing wire is submitted under a unique reference and is resubmitted only when the partner deduplicates on that reference or has confirmed it never received the wire, so a resubmission never becomes a second payment.',
  ],
  estimates: [
    { quantity: 'Postings volume', value: '~60 transfers/s average (against the 300/s peak) × up to 4 postings ≈ 21M postings/day, ~53B rows over 7 years (~5 TB)', decision: 'Store current balances on the account row instead of summing postings on read, and partition postings by month so old partitions can move to cheaper storage while staying queryable.' },
    { quantity: 'Hot account', value: '50 transfers/s on one row; a debit transaction holds the row lock ~2-5 ms', decision: 'A single row handles roughly 200 to 500 serialized debits per second, so 50 per second is fine with plain row locks. Only at hundreds per second do you need sub-accounts or batching.' },
    { quantity: 'Wire submission', value: '50,000/day, clustered before a few cutoffs', decision: 'Submission is a background batch job driven by an outbox, not part of the API request; the API only places the hold.' },
  ],
  approaches: [
    {
      id: 'relational-ledger-outbox',
      name: 'Relational double-entry ledger with an outbox-driven rail submitter',
      stance: 'recommended',
      summary: 'One database transaction per transfer records the idempotency key, the transfer, a balanced journal entry and the conditional balance updates. Outgoing wires start as a hold and an outbox row; a submitter batches them to the partner bank at each cutoff using a unique reference per wire, and acknowledgements, returns and daily statements drive further entries.',
      sketch: {
        caption: 'Transfers commit key, journal entry and balance checks in one ledger transaction; an outbox drives batched wire submission, and partner acknowledgements, returns and statements feed back into the ledger.',
        nodes: [
          { id: 'client', label: 'Client app', kind: 'client', col: 0, row: 1 },
          { id: 'api', label: 'Transfer API', kind: 'service', col: 1, row: 1 },
          { id: 'screen', label: 'Screening', kind: 'external', col: 1, row: 0 },
          { id: 'ledger', label: 'Ledger DB', kind: 'store', col: 2, row: 1, accent: true, note: 'entries + balances' },
          { id: 'outbox', label: 'Outbox', kind: 'queue', col: 2, row: 3, note: 'same transaction' },
          { id: 'submitter', label: 'Rail submitter', kind: 'worker', col: 3, row: 3, accent: true },
          { id: 'partner', label: 'Partner bank', kind: 'external', col: 5, row: 3 },
          { id: 'recon', label: 'Reconciler', kind: 'worker', col: 5, row: 1 },
        ],
        edges: [
          { from: 'client', to: 'api', label: 'POST + key', step: 1 },
          { from: 'api', to: 'screen', label: 'screen', step: 2 },
          { from: 'api', to: 'ledger', label: 'one txn', step: 3 },
          { from: 'ledger', to: 'outbox', label: 'wire row', style: 'async', step: 4 },
          { from: 'outbox', to: 'submitter', label: 'cutoff batch', style: 'async', step: 5 },
          { from: 'submitter', to: 'partner', label: 'wire file', step: 6, bend: -1.6 },
          { from: 'partner', to: 'submitter', label: 'ack / return', style: 'async', step: 7, bend: -1.6 },
          { from: 'submitter', to: 'ledger', label: 'postings', step: 7 },
          { from: 'partner', to: 'recon', label: 'statement', style: 'async', step: 8 },
          { from: 'recon', to: 'ledger', label: 'match', style: 'read', step: 8 },
        ],
      },
      flow: [
        { title: 'Client creates a transfer', detail: 'POST /transfers with source, destination (account id or external bank details), amount and an Idempotency-Key. The API validates ownership and limits.' },
        { title: 'Screen', detail: 'Outgoing wires (and large internal transfers) go to screening. Deny fails the request; review creates the transfer in a pending_review state with funds held, so nothing leaves until a person approves.' },
        { title: 'One ledger transaction', detail: 'Insert the idempotency row (unique on client and key, with request hash); on conflict return the stored transfer. Lock the involved account rows in ascending account id order. Internal transfer: debit source with UPDATE accounts SET available = available - :amt, ledger = ledger - :amt WHERE id = :src AND available - :amt >= -overdraft_limit, credit destination, insert the journal entry with balanced postings, mark the transfer completed. Outgoing wire: only reduce available (a hold) with the same conditional check, insert a hold row and the transfer as pending (or pending_review), plus an outbox row.' },
        { title: 'Outbox row commits with the hold', detail: 'Because the outbox row is in the same transaction, a wire with a hold always has a submission task, and there is never a task without a hold.' },
        { title: 'Batch at cutoff', detail: 'Before each cutoff the submitter claims pending wire tasks (tasks for transfers still in pending_review wait for approval), marks them submitting with a batch id, and builds the batch file with our transfer id as each wire\'s unique reference.' },
        { title: 'Send to the partner bank', detail: 'The file is delivered over the partner\'s channel; the batch is marked sent only after the partner\'s transport acknowledges receipt.' },
        { title: 'Acknowledgements and returns', detail: 'Per-wire acceptance moves the transfer to submitted and posts: debit customer ledger balance, credit a wires-in-transit clearing account, release the hold. Completion confirmation moves it to completed and posts: debit the in-transit clearing account, credit the partner settlement account. A rejection releases the hold with no money moved. A later return posts a new entry crediting the customer and debiting the partner settlement account (or the in-transit account if the wire never completed), and moves the transfer to returned.' },
        { title: 'Daily reconciliation', detail: 'The reconciler matches the partner statement against the clearing and settlement accounts by reference. The in-transit clearing account should net to the wires still outstanding; any difference becomes an exception for operations.' },
      ],
      components: [
        { name: 'Ledger model', choice: 'Accounts with cached balances, journal entries, immutable postings that sum to zero', why: 'Double entry makes every cent traceable to its counterpart, and a database check at commit (sum of postings per entry is zero) catches bugs before they reach a balance. Cached balances updated in the same transaction keep reads cheap.' },
        { name: 'Balance check', choice: 'Conditional UPDATE on available balance under row locks, accounts locked in id order', why: 'The check and the deduction are one atomic statement, so two racing debits serialize and the second fails cleanly. Consistent lock order avoids deadlocks between A to B and B to A transfers.' },
        { name: 'Two balances', choice: 'Ledger balance (posted money) and available balance (ledger minus holds)', why: 'Holds reserve funds for wires in flight without pretending money has left; customers and the overdraft rule both work from available.' },
        { name: 'Clearing accounts', choice: 'Internal accounts for wires in transit and partner settlement', why: 'Money in flight always sits somewhere in the ledger, so the books balance at every moment and reconciliation has a precise target.' },
        { name: 'Rail submission', choice: 'Transactional outbox, batch state machine (pending, submitting, sent, submitted, completed, returned), unique reference per wire', why: 'Crash recovery can always ask "was this reference sent?". Resubmitting the same reference is safe only under the partner-dedupe assumption; without it, unknown wires wait for a confirmed answer from the partner.' },
      ],
      failures: [
        { scenario: 'Retry after a timeout', response: 'The retry hits the unique (client, key) row inside its transaction and returns the original transfer and status. If the first request is still running, the retry blocks on the unique index until it commits, then returns the result.' },
        { scenario: 'Crash after the partner accepted a batch but before marking it sent', response: 'On restart the submitter finds the batch in submitting, checks the partner\'s acknowledgement or status channel by batch and wire reference, and marks it sent if it arrived. If it is still unknown, resubmit only if the partner is confirmed to deduplicate on each wire\'s reference; otherwise mark those wires unknown, keep their holds, and have operations confirm with the partner before resubmitting. Either way the hold keeps the funds reserved meanwhile.' },
        { scenario: 'Crash between debiting the source and crediting the destination', response: 'Both are in one transaction, so it rolls back together; there is never a half transfer. The client retries with the same key.' },
        { scenario: 'A wire is returned days after completion', response: 'Never edit the old entry. Post a reversing entry (credit customer, debit the partner settlement account), move the transfer to returned, notify the customer. The statement shows both movements.' },
        { scenario: 'Month-end treasury runs: thousands of transfers per second across many accounts (overload)', response: 'Different accounts lock different rows, so parallelism is high. Rate-limit per client at the API, keep transactions short (no external calls while holding locks; screening happens before the transaction), and queue bulk payment files for asynchronous processing rather than synchronous API calls.' },
      ],
      winsWhen: 'Throughput fits a single strongly consistent database cluster, auditors want straightforward SQL over entries, and correctness of every balance check matters more than horizontal scale.',
      costs: 'Balance checks serialize per account, so a single very hot account has a ceiling; the database cluster is a critical single system that needs careful failover with synchronous replication.',
    },
    {
      id: 'event-sourced-ledger',
      name: 'Event-sourced ledger with single-writer accounts',
      stance: 'alternative',
      summary: 'Append transfer commands to a partitioned log keyed by source account. A single writer per partition checks the available balance in memory, appends balanced entries to an immutable log, and projections build balances and statements asynchronously.',
      flow: [
        { title: 'Command', detail: 'The API appends a transfer command with its idempotency key to the partition that owns the source account.' },
        { title: 'Decide', detail: 'The partition\'s single writer holds account balances in memory, rejects the command if funds are short, otherwise appends a debit event and emits a credit command to the destination account\'s partition.' },
        { title: 'Project', detail: 'Consumers build balance tables, statements and reconciliation views from the event log.' },
      ],
      components: [
        { name: 'Single writer per partition', choice: 'One process decides for each source account, with a fencing token per partition', why: 'No row locks; a hot account processes thousands of commands per second sequentially in memory.' },
      ],
      failures: [
        { scenario: 'Writer crashes mid-command', response: 'A new writer replays the partition from the last snapshot, rebuilding balances and the set of seen idempotency keys before accepting new commands.' },
        { scenario: 'Credit to the destination is delayed', response: 'Money is in flight between partitions; the debit and credit are two events, so you need an in-transit account and monitoring that every debit gets its credit.' },
      ],
      winsWhen: 'Volume or hot accounts outgrow a single database (thousands of transfers per second on one account), or many independent ledgers need to scale out.',
      costs: 'Cross-account transfers are no longer one atomic transaction, read models lag, replay and snapshots must be built and tested, and ad hoc audit queries need projections.',
    },
  ],
  followUpNotes: [
    'First request: idempotency row, locks, conditional debit, credit or hold, journal entry, commit. Second request: unique index conflict on (client, key) inside its transaction, returns the stored transfer. Concurrent duplicate blocks on the unique index until the first commits. Reused key with a different body: 422.',
    'Row locks on the account (taken first with SELECT ... FOR UPDATE) plus the conditional UPDATE that checks available minus amount against the overdraft limit in the same statement. The second transfer waits for the lock, then sees the committed balance, matches zero rows and fails. Mention lock ordering by account id and that a read-then-write in application code oversells.',
    'The batch sits in submitting. Recovery checks the partner\'s acknowledgement or status by batch and wire reference; if accepted, mark sent; if unknown, resubmit only if the partner deduplicates on the per-wire reference (an assumption to state and confirm); otherwise park the wires as unknown with holds kept and resolve them with the partner. The outbox guarantees no held wire is forgotten; daily reconciliation catches anything left.',
    'Contention is the account row lock; at a few milliseconds per debit, 50 per second is fine. At 500: split the account into N sub-accounts (debits pick one with enough funds, available is the sum), apply credits without a balance check, batch several debits into one transaction per account every few milliseconds, or move that account to a single-writer model.',
    'Post a new balanced entry crediting the customer and debiting the partner settlement account (the wire completed, so it already left the in-transit account), move the transfer to returned, and notify. Never edit or delete the original postings. Reconciliation matches the return message on the partner statement.',
  ],
  pitfalls: [
    'Storing a single balance column and updating it without journal entries, which leaves no audit trail and no way to find where money went.',
    'Calling the external rail inside the database transaction, holding locks for seconds and creating a dual-write problem.',
    'Using floating-point amounts instead of integer minor units.',
    'Fixing a mistake by updating or deleting old postings instead of posting a correcting entry.',
  ],
};

export default approach;

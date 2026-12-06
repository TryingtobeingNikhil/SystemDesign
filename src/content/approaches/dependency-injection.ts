import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'dependency-injection',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified graph-size, per-object budget and reflection estimates, the once-cell concurrency story and override layering. Fixed the lifetime rule, which ignored transients (a singleton could reach a scoped object through one), added root-container disposal for singletons and the toInstance exception so the disposal invariant is enforced, and qualified the no-runtime-errors invariant for undeclared factory dependencies.' },
  framing: 'This is a library design question disguised as a graph problem. The container is a directed graph of bindings that must be validated (missing nodes, cycles, lifetime violations) and then executed thousands of times a second. Strong answers separate a build phase, where all the expensive and error-prone work happens once, from a hot resolution path that does almost nothing, and they are precise about thread safety and disposal.',
  assumptions: [
    'Bindings are fixed once the container is built; there is no need to add bindings to a running container.',
    'Each binding can state its dependency list without runtime reflection, either declared in the registration call or emitted as metadata by a small build-time generator.',
    'Most objects in a request are scoped or transient, and singletons are a few hundred long-lived services such as connection pools and clients.',
    'Applications prefer to fail at startup rather than at the first request that touches a broken binding.',
  ],
  invariants: [
    'A singleton is constructed at most once per container, even when many threads request it at the same time.',
    'No instance holds a dependency with a shorter lifetime than its own (a singleton never captures a scoped object).',
    'A container that builds successfully can resolve every registered token without a missing-binding or cycle error at runtime, provided factories declare their dependencies (strict mode enforces this by forbidding container calls inside factories).',
    'The container disposes only instances it created, in reverse creation order, exactly once.',
  ],
  estimates: [
    { quantity: 'Graph size for validation', value: '2,000 nodes, ~8,000 edges', decision: 'A depth-first walk is O(V + E), well under a millisecond, so validate the whole graph on every build, including production, instead of validating lazily.' },
    { quantity: 'Resolutions per process', value: '5,000 req/s × 40 objects = 200,000 resolutions/s', decision: 'At 50 µs per request the budget is about 1 µs per object, which rules out string-keyed map lookups and reflection on the hot path. Tokens become integer slots and each binding becomes a precompiled plan.' },
    { quantity: 'Reflection at startup', value: 'If reading constructor metadata costs ~1 ms per class cold, 2,000 classes is ~2 s', decision: 'That alone blows the 300 ms budget, so dependency metadata must come from build time or explicit declarations.' },
  ],
  approaches: [
    {
      id: 'frozen-graph-plans',
      name: 'Frozen graph with compiled resolution plans',
      stance: 'recommended',
      summary: 'Collect registrations into a registry, then build() freezes it, validates the full graph (missing bindings, cycles, lifetime rules), assigns every token an integer slot, and compiles each binding into a plan. Resolution executes plans against a singleton table and a per-scope array, with a once-only cell guarding each lazy singleton.',
      sketch: {
        caption: 'Modules register bindings; build freezes and validates the graph and compiles plans; at request time the resolver runs plans against the singleton table and a per-request scope.',
        nodes: [
          { id: 'modules', label: 'App modules', kind: 'client', col: 0, row: 1 },
          { id: 'reg', label: 'Registrar', kind: 'service', col: 1, row: 1 },
          { id: 'registry', label: 'Registry', kind: 'store', col: 2, row: 0, note: 'token, deps, lifetime' },
          { id: 'validator', label: 'Graph validator', kind: 'worker', col: 2, row: 2, accent: true, note: 'cycles, lifetimes' },
          { id: 'compiler', label: 'Plan compiler', kind: 'worker', col: 3, row: 2 },
          { id: 'resolver', label: 'Resolver', kind: 'service', col: 3, row: 1, accent: true },
          { id: 'singletons', label: 'Singleton table', kind: 'cache', col: 4, row: 0, note: 'once-cell per slot' },
          { id: 'scope', label: 'Request scope', kind: 'cache', col: 4, row: 2, note: 'array per request' },
          { id: 'handler', label: 'Handler', kind: 'client', col: 5, row: 1 },
        ],
        edges: [
          { from: 'modules', to: 'reg', label: 'bind()', step: 1 },
          { from: 'reg', to: 'registry', label: 'record', step: 2 },
          { from: 'registry', to: 'validator', label: 'freeze + walk', step: 3 },
          { from: 'validator', to: 'compiler', label: 'valid graph' },
          { from: 'compiler', to: 'resolver', label: 'install plans', step: 4 },
          { from: 'handler', to: 'resolver', label: 'resolve(T)', step: 5 },
          { from: 'resolver', to: 'singletons', label: 'get or init', step: 6 },
          { from: 'resolver', to: 'scope', label: 'scoped slots', step: 7 },
        ],
      },
      flow: [
        { title: 'Modules register bindings', detail: 'Each module calls bind(Token).to(Impl).lifetime(Scoped), toFactory(fn, deps) or toInstance(obj). Registration only records intent; nothing is constructed.' },
        { title: 'Registry records binding metadata', detail: 'Each record holds the token, provider kind, declared dependency tokens (from explicit declaration or generated metadata), lifetime, and the module that registered it, so errors can point to source. Duplicate registrations fail unless the later one is explicitly marked as an override.' },
        { title: 'build() freezes and validates the graph', detail: 'The registry becomes immutable. A three-colour depth-first search over declared dependencies finds missing tokens and cycles and reports the full path (A -> B -> C -> A). A second pass checks lifetimes: every edge must go from a lifetime to one at least as long (singleton -> singleton; scoped -> scoped or singleton). A transient takes on the lifetime of whatever consumes it, so the check follows through transient edges: a singleton may use a transient only if nothing below that transient is scoped. Optional and Lazy<T> edges are marked so they do not count as hard cycle edges.' },
        { title: 'Compile plans and construct eager singletons', detail: 'Tokens are mapped to dense integer slots. Each binding becomes a plan: its factory plus the slot indices of its arguments, in topological order. Singletons marked eager (default for cheap ones) are constructed now, dependencies first, so startup fails fast if a constructor throws.' },
        { title: 'Handler resolves a root per request', detail: 'Middleware opens a scope, resolves the request root, and closes the scope in a finally block. Resolution looks up the slot (an array index) and runs its plan, recursively resolving argument slots.' },
        { title: 'Singletons come from the singleton table', detail: 'Each singleton slot is a once-cell with three states: empty, constructing (owner thread recorded) or ready. The first caller constructs; concurrent callers wait on that slot only; the ready path is a single volatile read.' },
        { title: 'Scoped instances live in the request scope', detail: 'A scope is an array sized to the number of scoped bindings, plus a list of created disposables. Close disposes that list in reverse order. Transients are built fresh and, if disposable, are tracked by the scope that created them. Disposable singletons, and transients created for them, are tracked by the root container and disposed in reverse creation order when it closes. Instances supplied with toInstance are never disposed, because the container did not create them.' },
      ],
      components: [
        { name: 'Dependency metadata', choice: 'Explicit dependency lists or build-time generated metadata, never runtime reflection', why: 'Works on ahead-of-time targets, keeps startup inside 300 ms, and gives the validator a complete static graph.' },
        { name: 'Graph validator', choice: 'Three-colour DFS plus a lifetime-order check over every edge', why: 'Turns missing bindings, cycles and captive dependencies into startup errors with a readable path, which is the main reason teams adopt a container.' },
        { name: 'Resolution plans', choice: 'Integer slots and argument index arrays per binding', why: 'Keeps the hot path to array reads and a factory call, about 1 µs per object instead of tens of microseconds for reflection and string lookups.' },
        { name: 'Singleton once-cell', choice: 'Per-slot lock or latch with an owner-thread field', why: 'One slow singleton blocks only callers of that singleton, never the whole container, and re-entry by the owner thread is detected as a runtime cycle instead of a deadlock.' },
        { name: 'Override layers', choice: 'Child containers that may replace bindings but inherit the parent singleton table', why: 'Tests and tenants can swap a few bindings while shared singletons remain one instance.' },
      ],
      failures: [
        { scenario: 'A factory throws halfway through resolving a request graph', response: 'Instances already created in that resolution are disposed in reverse order before the error propagates. A singleton slot that was constructing returns to empty and waiting threads receive the same exception, so a later retry can succeed after a transient failure (for example a database not yet reachable).' },
        { scenario: 'A factory hides a dependency by calling the container directly', response: 'The static validator cannot see it. At runtime a thread-local resolution stack detects re-entry into a slot already being built on this thread and throws with the path. Document that factories must declare dependencies, and provide a strict mode that forbids container access inside factories.' },
        { scenario: 'Thread A builds singleton S1 needing S2 while thread B builds S2 needing S1', response: 'That is a cycle, which validation rejects when dependencies are declared. For undeclared cases, waits on a once-cell have a timeout that reports both slots and owner threads rather than hanging forever.' },
        { scenario: 'Scope churn at 5,000 requests/s creates allocation pressure', response: 'Scopes are fixed-size arrays, optionally pooled and cleared on close. Plans avoid closures per resolution, so the per-request garbage is the scope plus the objects the application asked for.' },
        { scenario: 'A handler forgets to close its scope', response: 'Scope ownership is given to request middleware with try/finally, never to user code. A debug-mode finalizer or leak counter reports scopes that were collected without being closed.' },
      ],
      winsWhen: 'Bindings are known at startup, the runtime may not support fast reflection, and you want configuration errors to stop a deploy rather than a request.',
      costs: 'Teams must declare dependencies or run a generator step. No adding bindings after build. Conditional bindings must be expressed as factories that choose between pre-registered options, which is more explicit than some teams expect.',
    },
    {
      id: 'compile-time-codegen',
      name: 'Full compile-time code generation',
      stance: 'alternative',
      summary: 'An annotation processor or compiler plugin reads the declared graph at compile time, validates it, and emits plain factory code. At runtime there is no container to speak of: the generated component calls constructors directly.',
      flow: [
        { title: 'Annotate', detail: 'Classes and modules carry annotations or declarations describing bindings, scopes and entry points.' },
        { title: 'Generate and validate at compile time', detail: 'The processor builds the graph, fails compilation on missing bindings, cycles or lifetime errors, and emits factory classes with explicit constructor calls and double-checked singleton fields.' },
        { title: 'Run generated code', detail: 'Resolution is ordinary method calls, so startup and per-object costs are close to hand-written wiring.' },
      ],
      components: [
        { name: 'Generator', choice: 'Compiler plugin or annotation processor', why: 'Errors appear in the editor and build, not even at startup, and the output is debuggable code.' },
      ],
      failures: [
        { scenario: 'Large graphs slow the build', response: 'Generate per module and link components, so a change regenerates only affected modules.' },
        { scenario: 'A library ships without generated metadata', response: 'Provide a manual module that declares its bindings, or a small shim that registers factories explicitly.' },
      ],
      winsWhen: 'Startup cost must be near zero (mobile apps, serverless, embedded) and the language has a mature compile-time plugin model.',
      costs: 'Slower, more complex builds, tooling per language, and much less runtime flexibility: per-tenant overrides and test swaps need generated test components or explicit hooks.',
    },
    {
      id: 'reflective-lazy',
      name: 'Reflection-driven lazy container',
      stance: 'alternative',
      summary: 'Inspect constructors at runtime, resolve dependencies on demand the first time each type is requested, and cache the discovered recipe.',
      flow: [
        { title: 'Register or auto-scan', detail: 'Bindings can be registered or discovered by scanning packages for annotated classes.' },
        { title: 'Resolve on first use', detail: 'The first resolve of a type reflects over its constructor, recursively resolves parameters, and caches a compiled recipe for later calls.' },
      ],
      components: [
        { name: 'Recipe cache', choice: 'Concurrent map from type to compiled constructor delegate', why: 'Amortizes reflection after warm-up so steady-state cost is close to the plan approach.' },
      ],
      failures: [
        { scenario: 'A missing binding sits on a rarely used code path', response: 'It fails at the first request that reaches it, possibly weeks after deploy. Mitigate with an opt-in validate-all step at startup, which brings back the startup cost.' },
      ],
      winsWhen: 'Small applications, dynamic languages, scripting or plugin hosts where convenience and runtime flexibility matter more than startup time or early errors.',
      costs: 'Slow cold starts, errors discovered late, and incompatibility with ahead-of-time compilation that strips or restricts reflection.',
    },
  ],
  followUpNotes: [
    'Name the captive dependency: the singleton keeps the first request\'s object forever, leaking state (user, transaction, connection) across requests and threads. The fix is the lifetime-order rule checked on every edge at build time. If a singleton truly needs per-request data, inject a provider or factory that resolves from the current scope at call time.',
    'Three-colour DFS: white unvisited, grey on the current path, black done; a grey-to-grey edge is a cycle and the grey stack is the path to print. Constructor cycles are never satisfiable. Allowing a cycle through Lazy<T> or a provider is reasonable because construction completes before either side calls the other, but say it is an explicit opt-in that the validator treats as a soft edge.',
    'Per-slot once-cell: one thread constructs, the other waits on that slot only, and both get the same instance. No global lock, so unrelated resolutions continue. Cover what happens if the constructor throws (slot resets, waiters see the error) and the timeout plus owner-thread diagnostics for cases where waiting would deadlock. Mention eager construction at build as a way to move the 2 seconds out of request latency.',
    'Generate dependency metadata at compile time (or require explicit declarations) so build only reads a table. Going further, generate the factories themselves. The trade-off is build complexity, language-specific tooling and less dynamic behaviour such as classpath scanning or runtime conditional registration.',
    'Child containers inherit the parent\'s frozen registry and singleton table and may replace specific bindings. A replaced binding gets its own slot in the child. Validate the child as a whole: an override that changes a dependency of a parent singleton is an error, because the parent singleton was already built with the original. Tests usually want a fresh root container per test instead.',
  ],
  pitfalls: [
    'Describing a service locator (pass the container everywhere and call get()) instead of injection. It hides dependencies from the validator and from readers.',
    'Validating lazily, so a missing binding or cycle surfaces as a production error on the first request that reaches it.',
    'Guarding all resolution with one global lock, so one slow singleton constructor stalls every request in the process.',
    'Forgetting disposal: not reversing creation order, disposing instances the user supplied, or never disposing transients created inside a scope.',
  ],
};

export default approach;

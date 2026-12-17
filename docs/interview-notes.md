# Interview notes

Concepts learned while building this project, written as questions an
interviewer might ask. Each answer has the general explanation, then **In this
project** - what I built or measured, which is what makes an answer credible.

Measurement setup unless stated otherwise: production build (`vite build` +
`vite preview`), InPrivate window (no extensions), cache disabled, CPU 4x
slowdown, Fast 4G, middle value of three runs.

---

## 1. Core Web Vitals

### What are the Core Web Vitals, and how is a site judged on them?

Three metrics: **LCP** (loading), **CLS** (visual stability), **INP**
(responsiveness). Google judges them on **field data** - real users' browsers,
collected in the Chrome UX Report - at the **75th percentile**: a page passes
if 3 in 4 visits are within the "good" threshold.

| Metric | Good | Poor |
|---|---|---|
| LCP | ≤ 2.5 s | > 4 s |
| CLS | ≤ 0.1 | > 0.25 |
| INP | ≤ 200 ms | > 500 ms |

**Lab data** (DevTools, Lighthouse) is one run on one machine under chosen
conditions. It is for diagnosing, not for knowing what users experience.

### What is LCP, and what counts as the "largest" element?

Largest Contentful Paint: when the largest image or text block **in the
viewport** finished rendering, measured from navigation start. Candidates are
`<img>`, `<image>` in SVG, video posters, CSS background images, and
block-level elements containing text. Elements outside the viewport do not
count. The browser stops updating LCP after the first user input (click, key,
scroll).

LCP splits into four subparts: **time to first byte**, **resource load delay**,
**resource load duration**, **element render delay**. A text LCP element has no
resource to load, so after TTFB its whole delay is render delay - waiting for
JavaScript, data and fonts.

**In this project:**
- With a 12 ms TTFB, render delay was 1,280-3,062 ms: the chain HTML → JS →
  React starts → `/auth/me` → `/tasks` → paint. Every step waits for the last.
- The LCP element was the "Logged in as Pooh Gator" line, not the table.
  Each table cell was smaller than that one line, so the table never became the
  LCP element, and `/tasks` did not affect LCP at all.
- **A good LCP does not mean useful content has arrived.** Parallelising
  `/auth/me` and `/tasks` would show the table ~200 ms sooner and not move LCP.
- The LCP element depends on the user: a shorter name makes that line smaller
  and a different element wins. One reason lab and field disagree.
- After moving the name into a small top-bar `<span>`, the table view's LCP
  element became a title cell (`td.truncate`) and now does wait for `/tasks`.
- Rule: **find the LCP element before optimising anything.** My first
  prediction of what it was turned out wrong.

### What is CLS, and what does it not catch?

Cumulative Layout Shift scores **visible elements that change position between
two frames** - the same element, moved. Score per shift = impact fraction
(how much of the viewport the moving element covers) × distance fraction (how
far it moved). Shifts are grouped into session windows (shifts less than 1 s
apart, window at most 5 s); CLS is the worst window.

**Elements that appear or disappear do not count** - they have no "before" or
"after" position. Shifts within 500 ms of user input do not count either.

**In this project:**
- CLS was 0.00 with a plain "Loading tasks..." line: it is *replaced* by the
  table (new content, not moved content). Only the logout button moved, scoring
  ~0.003. A skeleton would have fixed nothing, so that experiment was dropped.
- Blind spot: if the auth skeleton's bar were 64 px and the real bar 56 px, the
  user would see everything jump 8 px - and CLS would be 0, because the
  skeleton is removed and the page is new. A clean metric is not a clean screen.
- Font swap caused no CLS because every Tailwind text utility sets a
  `line-height` and the table is `table-fixed` with fixed row heights: a new
  font can change widths but never heights.

```css
/* Text can't change height when a font swaps, because the line box is fixed: */
.text-xl { font-size: 1.25rem; line-height: 1.75rem; }  /* Tailwind's text-xl */
```
```html
<!-- Columns sized from the colgroup, never from content: -->
<table class="table-fixed">
  <colgroup><col /><col class="w-[132px]" /><col class="w-[110px]" /></colgroup>
</table>
```

### What is INP, and why did it replace FID?

Interaction to Next Paint (a Core Web Vital since March 2024): for each click,
tap or key press, the time until the browser **next paints**. The page's INP is
roughly its worst interaction (for pages with many interactions, about the
98th percentile). Three parts: **input delay** (waiting for the main thread),
**processing duration** (event handlers), **presentation delay** (render,
layout, paint).

FID (First Input Delay) measured only the input delay of the *first*
interaction, so a page with slow handlers or a slow 20th click looked fine.

**INP is not "time until the result appears".** It ends at the next paint,
whatever that paint contains.

**In this project:**
- Naive done-checkbox: INP **56 ms** ("good") while the tick took **~450 ms** to
  appear - PATCH then refetch, with an idle main thread.
- Optimistic version: INP **16-24 ms** (input delay 1, processing 5,
  presentation 18) and click-to-tick **under 50 ms**. The optimistic update
  fixed perceived latency; INP was never the problem.

### What is TBT, and how does Lighthouse relate to the Core Web Vitals?

Total Blocking Time: for every long task between FCP and Time to Interactive,
the part beyond 50 ms, summed. Lighthouse cannot click, so it cannot measure
INP; TBT is its lab stand-in for main-thread congestion during load.

Lighthouse uses **simulated throttling** (a slower network than Fast 4G plus 4x
CPU, modelled rather than replayed), so its numbers are harsher than a DevTools
trace. Compare Lighthouse with Lighthouse, traces with traces. The performance
score weights TBT 30%, LCP 25%, CLS 25%, FCP 10%, Speed Index 10% - fix the
metrics and the score follows.

**In this project:** Lighthouse on the board gave LCP 3.5 s where traces gave
~1.2 s, and **TBT 1,690 ms** - the same long tasks the console reported as
`[Violation] 'setTimeout' handler took 766ms`.

### What is a long task?

Any task that occupies the main thread for **more than 50 ms**. While it runs,
the page cannot respond to input; a click waits (input delay). DevTools marks
them with a red-striped corner.

**In this project:** a 1.4 s long task after a checkbox click made a second
click wait - but only on the **dev server** with React DevTools installed. In
production the same re-render took 5 ms.

---

## 2. Measuring performance properly

### Why should you never profile the dev server?

Development builds are a different program: React's development build (extra
checks and warnings), StrictMode double-invoking effects, and Vite serving
every module unbundled, so the browser discovers imports one level at a time.

**In this project:**

| | Dev server | Production build |
|---|---|---|
| Requests | 40 | 5 |
| Transferred | 7.0 MB | ~155 kB |
| Import chain | 8 levels | 4 levels |
| LCP | ~9 s | ~1.7 s |

`react-dom` alone was 3.1 MB in development. Three separate times a dev trace
suggested a problem that production did not have.

### How do you get trustworthy lab numbers?

- Production build, served like production.
- InPrivate/incognito: extensions inject scripts and show up in traces
  (React DevTools alone used 667 ms of main thread in one trace).
- Disable cache, so every run is a first visit. A warm run of the same page
  was 3 s vs 9 s cold - mixing them makes comparisons meaningless.
- CPU and network throttling: your laptop is not the 75th-percentile phone.
- Several runs, take the **median**, not the mean - one bad run (5.03 s among
  ~2 s runs) drags a mean but not a median.
- Discard runs with unrelated work (an expired token causing a refresh).
- **One change at a time**, baseline → change → re-measure.
- A difference smaller than the run-to-run spread is not a measured difference.

### How do you read a Performance trace?

- **Network track:** horizontal position is time; a request that starts where
  another ends was waiting for it. The Network panel's **Initiator** column
  shows *who* requested each file - follow it to see the chain.
- **Main track:** a flame chart. Yellow = scripting, purple = rendering
  (style, layout), green = painting, grey = system.
- **Self vs total time:** "Evaluate module 312 ms (self 0.67 ms)" means almost
  all the time is in what it called - look one level down.
- **Markers:** Nav, DCL, FCP, LCP. Hover LCP to highlight the element.
- **Screenshots strip:** what the user actually saw, frame by frame.

```js
// Measuring a single function quickly, in the Console or temporarily in code:
console.time("group");
const groups = groupByStatus(tasks.data.items);
console.timeEnd("group"); // group: 0.124 ms
```

### Do bytes or round trips matter more?

On mobile networks, usually round trips. **In this project:** a 571-byte
`/auth/me` took 274 ms; a 24 kB font took 195 ms. What decides a resource's
cost is when its request *starts* and how many requests it waits behind.

### Should you act on every DevTools insight?

No - check it against what the metric is actually waiting for. "Render-blocking
requests: save 104 ms" was true for first paint, but LCP was waiting a second
longer for data, so fixing it would not have moved LCP. "Font display: save
300 ms" referred to a heading that was not the LCP element.

---

## 3. Loading, build and fonts

### What does a production build do?

**Bundling** (165 modules → 1 file, collapsing the import chain), production
React (development checks removed), **minification** (shorter names, no
whitespace), and **content hashing** (`index-BBzBpZou.js`) so files can be
cached forever - a changed file gets a new name. Compression (**gzip** or
Brotli) is applied by the server: 390 kB → 123 kB on the wire.

**In this project:** files referenced from `src/` get hashed names; files in
`public/` are copied as-is and cannot safely be cached forever.

### What is code splitting, and when is it worth it?

Loading a route's code only when the route is visited (`React.lazy`, dynamic
`import()`). **In this project:** the board page downloads `login.tsx`,
`register.tsx` and react-hook-form (409 kB unminified) it never uses - a
candidate, not yet done, because it was not the bottleneck measured.

```tsx
// Route-level splitting (not done in this project yet):
const RegisterPage = lazy(() => import("./routes/register"));
// <Suspense fallback={<Spinner />}><RegisterPage /></Suspense>
// The register page's code (and react-hook-form) downloads only when visited.
```

### How does `font-display` affect LCP and CLS?

| Value | Block period | Swap period | Effect |
|---|---|---|---|
| `block` | ~3 s | infinite | Invisible text (FOIT); delays text LCP |
| `swap` | ~0 | infinite | Fallback first (FOUT); may cause CLS |
| `fallback` | ~100 ms | ~3 s | Compromise |
| `optional` | ~100 ms | none | No CLS, no delay; font may only appear on the next visit |

A browser requests a font only when rendered text needs it.

**In this project:** Inter `block` 2.00 s, `swap` 1.44 s, system font ~1.7 s -
all within noise. `block` only came out even by accident: the hidden
`sr-only` "Loading" text in the auth skeleton requested weight 400 early, and
the LCP element used 400. **Chose `swap`**, because it does not depend on that
accident.

```css
@font-face {
  font-family: "Inter";
  font-weight: 400;
  font-display: swap; /* text is never hidden while the font loads */
  src: url("./assets/fonts/inter-latin-400.woff2") format("woff2"); /* in src/: hashed by Vite */
}
@theme { --font-sans: "Inter", ui-sans-serif, system-ui, sans-serif; } /* fallbacks */
```

### Why self-host fonts instead of Google Fonts?

Google Fonts needs two extra origins (CSS from `fonts.googleapis.com`, files
from `fonts.gstatic.com`), each with DNS + TCP + TLS before a byte arrives, and
sends every visitor's IP address to Google (a Munich court fined a site for this
under GDPR in 2022). Self-hosted: same origin, hashed, cached forever.

**In this project:** two Latin WOFF2 files, weights 400 and 500 only (the
design uses two), 24 kB each - instead of a 4.1 MB, 420-file package. WOFF2 is
already compressed, so gzip adds nothing. Cost of vendoring: nobody updates the
files for you.

---

## 4. React

### Why do list items need keys, and why not the index?

React matches old and new children by key during **reconciliation**. Same key
→ same component instance and DOM node, reused with new props.

With `key={index}`, prepending an item gives every row a different item: React
updates every row's DOM, and **row state (a ticked checkbox, focus, typed
text, an animation) stays at the position** - attached to the wrong item. The
**text still looks right**, because text comes from props on every render; the
key decides only which instance (and its state) is reused.

**In this project:** the list is newest-first, so every new task lands at
index 0 - the worst case for index keys. Rows and board cards use `task.id`;
a task that changes status moves between board columns as itself.

```tsx
// ✗ state (a ticked box, focus) stays with the position, not the task
{items.map((task, i) => <TaskRow key={i} task={task} />)}

// ✓ state follows the task, even when a new one is added at the top
{items.map((task) => <TaskRow key={task.id} task={task} />)}
```

### What is derived state, and why not copy server data into `useState`?

Anything computable from existing data should be computed during render, not
stored. Copying into `useState` and syncing with `useEffect` creates **two
sources of truth**: the copy is a render behind (render, effect, render again),
and every other writer (a refetch, an optimistic update) must update both.

A related trap: `useState(initial)` reads its initial value **once**, on mount.
`useState(params.get("view"))` ignores later URL changes on the same route, so
screen and address bar disagree.

**In this project:** the board groups tasks by status on every render.

```tsx
// ✗ a copy: one render behind, and every writer must update both
const [groups, setGroups] = useState({});
useEffect(() => setGroups(groupByStatus(items)), [items]);

// ✓ derived: computed from the single source on every render
const groups = groupByStatus(items);

// ✗ reads the URL once; a later ?view= change on the same route is ignored
const [view, setView] = useState(params.get("view"));
// ✓ read on every render
const view = params.get("view") === "table" ? "table" : "board";
```

### When should you use `useMemo` or `React.memo`?

When a measurement shows a cost worth saving. Both have their own cost: more
code, comparisons on every render, dependency lists that can be wrong, and (for
`memo`) props that must stay referentially stable (`useCallback`).

**In this project:**
- `groupByStatus` over 100 tasks: **0.124 ms** first run, 0.026 ms second (JIT
  warm-up). A frame is 16.7 ms → no `useMemo`.
- Re-rendering 100 table rows after a tick: **5 ms** processing in production
  → no `React.memo`. The dev trace showed 1.4 s and would have suggested the
  opposite.
- The real cost in production is **mount** (creating 100 rows of DOM and laying
  them out, 300-700 ms at 4x CPU on first load), not **update**.

```tsx
// Only after measuring a real cost. React.memo also needs stable props:
const TaskRow = memo(function TaskRow({ task, onSetDone }) { /* ... */ });
const setDone = useCallback((id, done) => mutate({ id, done }), [mutate]);
// Without useCallback, a new function every render defeats memo entirely.
```

### Controlled vs uncontrolled inputs?

Controlled: React state/props decide the value (`checked={...}`); a click asks,
the data answers. Uncontrolled: the DOM keeps its own value
(`defaultChecked`). Swapping a slow controlled checkbox for `defaultChecked`
*looks* instant, but the box then holds its own state - a failed save leaves it
ticked and nothing ever corrects it.

```tsx
// ✓ controlled: the data decides; a failed save leaves it correct
<input type="checkbox" checked={task.status === "DONE"} onChange={...} />

// ✗ uncontrolled: looks instant, but holds its own state - a failed save
//   leaves it ticked and nothing ever corrects it
<input type="checkbox" defaultChecked={task.status === "DONE"} onChange={...} />
```

### Why do effects run twice in development?

React StrictMode mounts, unmounts and remounts components in development to
expose effects that do not clean up. It does not happen in production. It also
means anything timed in dev runs twice - the second run is faster because the
JavaScript engine has optimised the function.

### How do you reset a component's state, e.g. a form, when its input changes?

Change its `key`. React treats a different key as a different component:
unmount, mount, fresh state. Needed because many things read their input
**once at mount**: `useState(initial)`, react-hook-form's `defaultValues`.

**In this project:** the edit form is keyed by task id and only mounts once the
task has loaded; a background refetch never overwrites what the user is typing
because `defaultValues` are not re-read.

```tsx
// A different key = unmount + mount = fresh useForm({ defaultValues })
<EditTaskForm key={task.id} task={task} onDone={close} />
```

### Why `useState(() => compute())` instead of `const x = compute()`?

The initialiser runs on the first render only; a plain expression runs on
every render. **In this project:** the edit form's starting values are frozen
with it. Recomputed each render, they would follow a background refetch, an
untouched field would look edited, and the old value would be sent back over
another tab's change.

```tsx
const initial = toFields(task);               // ✗ recomputed every render
const [initial] = useState(() => toFields(task)); // ✓ frozen at mount
```

### What is react-hook-form's Proxy subscription, and what is its trap?

`formState` is a `Proxy`: a component re-renders only for the properties it
**reads during render** (a re-render optimisation). The trap: a property read
only inside an event handler (`dirtyFields`) may never be tracked and come back
empty. **In this project:** "changed fields" is computed by comparing values
with the frozen starting values instead.

```tsx
const form = useForm({ defaultValues });
const { errors } = form.formState;  // read during render → subscribed

onSubmit = form.handleSubmit((values) => {
  form.formState.dirtyFields;      // ✗ read only here: may be empty
  toPatch(values, initial);        // ✓ compare with frozen starting values
});
```

---

## 5. Server state with TanStack Query

### Server state vs client state?

Server state is owned by the server, shared, and can change without you (tasks,
the current user). Client state exists only in this browser (which view is
selected, whether a modal is open). They need different tools: server state
needs caching, deduplication, refetching and invalidation; client state needs
a place to live.

### What is a query key, and what must it contain?

The cache address of a query's result. It must contain **every input the query
function uses** - otherwise two different requests share one cache entry and
one component is handed another's data. Keys match by prefix:
`invalidateQueries({ queryKey: ["tasks"] })` covers `["tasks", { limit: 100 }]`
and any future filtered list.

**In this project:** the API defaults to 20 items per page; a key without the
limit (and a URL without `?limit=100`) would silently drop the 21st task.

```ts
// ✗ the limit isn't in the key; the API's default of 20 applies silently
useQuery({ queryKey: ["tasks"], queryFn: () => api.get("/tasks") });

// ✓ every input of the query function is in the key, and builds the URL
const params = { limit: 100 };
useQuery({
  queryKey: ["tasks", "list", params],
  queryFn: () => api.get(`/tasks?${new URLSearchParams({ limit: String(params.limit) })}`),
});
```

### `staleTime` vs `gcTime`?

`staleTime`: how long data counts as fresh - fresh data is served from cache
with no request. `gcTime`: how long *unused* data stays in memory after the
last component using it unmounts. Default `staleTime` is 0 (refetch on every
mount); this project uses 30 s globally and 5 min for `/auth/me`.

```ts
new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000 } }, // fresh for 30 s: no request
});                                                    // gcTime stays 5 min (default)
```

### What should be retried?

Only what might succeed next time: network failures, 408, 429, 5xx. Never other
4xx - the same request gets the same answer. Never automatically retry
non-idempotent mutations.

```ts
function isTransient(error: unknown) {
  if (!(error instanceof ApiError)) return false; // our own bug: retrying won't help
  const { status } = error;
  return status === 0 || status === 408 || status === 429 || status >= 500;
}
// queries: { retry: (count, error) => isTransient(error) && count < 2 }
// mutations: not retried (the default) - a repeated POST can create twice
```

### Where should query errors be handled?

Centrally, in the `QueryCache`'s `onError`, not in each hook. **In this
project:** a 401 that survived the refresh attempt sets the cached user to
`null`, and the route guard redirects to login. One hook that caught its own
401 and returned `null` would have left a logged-out user staring at an empty
table, with no redirect. The one exception, `/auth/me`, returns `null` on 401
on purpose: for "who am I?", "nobody" is a valid answer.

```ts
new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401) {
        queryClient.setQueryData(ME_KEY, null); // the route guard redirects
      }
    },
  }),
});

// ✗ in a hook: the 401 becomes "no data", onError never fires, no redirect
queryFn: async () => { try { return await api.get("/tasks"); } catch { return null; } }
```

### What does TanStack Query deduplicate?

Identical concurrent queries share one request. **In this project:**
`/auth/me` was requested once per load despite StrictMode and two components
using it (devtools showed two observers).

### How do you implement an optimistic update, and what can go wrong?

`useMutation` with:
1. **`onMutate`**: `cancelQueries` for the affected keys (a refetch already in
   flight would otherwise land after the optimistic write and restore the old
   value), remember what you are about to change, write the new value with
   `setQueriesData`, return the memory as **context**.
2. **`onError`**: put back what you remembered.
3. **`onSettled`**: invalidate, success or failure - the server has the last
   word.

Writes must be immutable: TanStack and React detect changes by reference.
**Structural sharing** keeps unchanged objects' references when new data
arrives, so only changed items re-render if memoised.

Pitfalls:
- **Whole-list snapshots race.** Click A, then B; if A fails, restoring A's
  snapshot (taken before B) also erases B. Remember and restore only the item
  this mutation changed.
- **Not everything should be optimistic.** A create needs a temporary id, and
  the real id changes the React key (unmount + remount). Irreversible actions
  (payments) should wait - showing "paid" and taking it back is worse than a
  short delay.
- Send **the value wanted**, not "toggle": a double click sending `DONE` twice
  lands on `DONE`; two toggles undo each other (idempotency).

**In this project:** click-to-tick ~450 ms → under 50 ms. Failure was forced
with DevTools request blocking (`*://localhost:3000/tasks/*`, which blocks the
PATCH but not `/tasks?limit=100`).

```ts
useMutation({
  mutationFn: ({ id, done }) =>
    api.patch(`/tasks/${id}`, { status: done ? "DONE" : "TODO" }), // the value, not a toggle

  onMutate: async ({ id, done }) => {
    await queryClient.cancelQueries({ queryKey: taskKeys.all });     // stop stale refetches
    const previousStatus = findStatus(id);                           // remember ONE task
    writeStatus(id, done ? "DONE" : "TODO");                         // immutable write
    return { id, previousStatus };                                   // → context
  },
  onError: (_err, _vars, context) => {
    if (context?.previousStatus) writeStatus(context.id, context.previousStatus);
  },
  onSettled: () => queryClient.invalidateQueries({ queryKey: taskKeys.all }),
});

function writeStatus(id, status) {
  queryClient.setQueriesData({ queryKey: taskKeys.lists() }, (list) =>
    list && { ...list, items: list.items.map((t) => (t.id === id ? { ...t, status } : t)) },
  );
}
```

### What is a single-flight refresh?

When several requests get a 401 at once, only one refresh request is sent and
the others await the same promise. **In this project:** without it, the second
refresh reused an already-rotated refresh token, which the server's reuse
detection treats as theft - it revoked every session. Measured: three
refreshes (one 204, two 401) without it; one with it. Not covered: two *tabs*
refreshing at once (they share cookies, not the promise) - Web Locks or a
server-side grace window would fix that.

```ts
let refreshing: Promise<boolean> | null = null;

function refresh() {
  // ??= : only the first caller starts a request; the rest await the same promise
  refreshing ??= fetch(`${BASE}/auth/refresh`, { method: "POST", credentials: "include" })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => { refreshing = null; });
  return refreshing;
}
// Measured: with `=` instead of `??=`, three refreshes (one 204, two 401) and a
// revoked session; with `??=`, one.
```

### What is a query key factory, and when is it worth it?

One object that builds every key for a feature as a hierarchy, so each level is
a prefix that targets everything beneath it:

```ts
taskKeys.all          // ["tasks"]
taskKeys.lists()      // ["tasks", "list"]
taskKeys.list(params) // ["tasks", "list", { limit: 100 }]
taskKeys.detail(id)   // ["tasks", "detail", id]
```

Worth it once there is more than one *shape* under a prefix. **In this
project:** rejected while there was one list query (pre-building); adopted when
a detail query arrived, because the checkbox's `setQueriesData(["tasks"])`
updater expected a `TaskList` and would have thrown on a `Task`. Writes now
target `lists()`; invalidation targets `all`.

```ts
export const taskKeys = {
  all: ["tasks"] as const,
  lists: () => [...taskKeys.all, "list"] as const,
  list: (params: { limit: number }) => [...taskKeys.lists(), params] as const,
  detail: (id: string) => [...taskKeys.all, "detail", id] as const,
};

queryClient.setQueriesData({ queryKey: taskKeys.lists() }, updater); // lists only
queryClient.invalidateQueries({ queryKey: taskKeys.all });          // everything
```

### How do you open a detail view instantly using data you already have?

`initialData` seeds a new query from another cache entry (the list), so it
starts in `success` with no request. Add **`initialDataUpdatedAt`** with the
source's age: without it the copy counts as fetched *now* and a stale copy is
treated as fresh. With it, an old copy is shown at once **and** refetched in the
background - stale-while-revalidate.

`placeholderData` differs: shown but never stored, and the query always
fetches. Use it for "something to look at"; use `initialData` when the copy is
real data.

Trap: `initialData` runs once per cache entry. A detail cached from an earlier
open is reused for `gcTime` (5 min) even if the list changed since - so
mutations must invalidate details too.

```ts
useQuery({
  queryKey: taskKeys.detail(id),
  queryFn: () => api.get<Task>(`/tasks/${id}`),
  initialData: () => findInLists(queryClient, id)?.task,              // no request
  initialDataUpdatedAt: () => findInLists(queryClient, id)?.updatedAt, // real age
});
```

### `removeQueries` vs `invalidateQueries`?

Invalidate marks stale and **refetches immediately if anything is observing**.
Remove deletes the entry. **In this project:** after deleting a task, the detail
is *removed* - invalidating would refetch it while the modal still observed it,
and the refetch would 404 on screen.

```ts
// after DELETE /tasks/:id → 204
onDeleted();                                                          // close: unmount observer
queryClient.removeQueries({ queryKey: taskKeys.detail(id), exact: true }); // not invalidate
queryClient.setQueriesData({ queryKey: taskKeys.lists() }, (list) =>
  list && { ...list, items: list.items.filter((t) => t.id !== id) });  // gone this frame
await queryClient.invalidateQueries({ queryKey: taskKeys.lists() });  // server corrects counts
```

### Why write a mutation's response into the cache?

`setQueryData(detail(id), updated)` with the PATCH response makes the cache
correct with zero extra requests; an invalidate would spend a GET learning what
the response already said.

```ts
onSuccess: (updated) => {
  queryClient.setQueryData(taskKeys.detail(updated.id), updated); // 0 requests
  return queryClient.invalidateQueries({ queryKey: taskKeys.lists() });
},
```

### What is a lost update, and how do you prevent it?

Two clients read the same record, both edit, the second save overwrites the
first's change. Sending **only changed fields** narrows it to fields both sides
edited. Closing it needs **optimistic concurrency control** on the server: a
`version` column or an ETag; the client sends `If-Match`, and a mismatch gets
**409/412** instead of a silent overwrite. **In this project:** partial PATCH
now; versioning deferred to Milestone 3, when team sharing makes concurrent
edits real.

```ts
// Client: send only what changed, compared with values frozen at mount
function toPatch(values, initial) {
  const patch = {};
  if (values.title.trim() !== initial.title) patch.title = values.title.trim();
  if (values.dueDate !== initial.dueDate) patch.dueDate = values.dueDate || null; // cleared → null
  return patch;
}
```
```http
# Server-side fix (not built yet): optimistic concurrency with ETags
GET /tasks/42          → 200, ETag: "v7"
PATCH /tasks/42        If-Match: "v7"   → 200 (and the version becomes v8)
PATCH /tasks/42        If-Match: "v7"   → 412 Precondition Failed (someone saved first)
```

### Is DELETE idempotent? How should a client treat a 404 on delete?

The *effect* of DELETE is idempotent (gone is gone); the *response* may differ
(204, then 404). From the user's point of view a 404 means the goal is already
met. **In this project:** a 404 on delete is treated as success.

```ts
mutationFn: async () => {
  try {
    await api.delete(`/tasks/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return; // already gone = done
    throw error;
  }
},
```

---

## 6. State in the URL

### When should UI state live in the URL?

When it should survive a reload, travel in a bookmark or new tab, and work with
Back/Forward - and it is small and public. **In this project:** `?view=table`
(the active view) and `?task=new` (the open modal). Not `useState` (lost on
reload), not `localStorage` (invisible to bookmarks, shared and fought over by
tabs, can throw in private windows).

### `push` or `replace`?

Ask whether the change is something the user would expect Back to undo.
- View toggle: **replace** - switching views is not navigation; Back should
  leave the page, not replay every toggle.
- Opening a modal: **push** - Back should close it (especially on mobile).
- Closing it: **replace**, never `navigate(-1)` - the close handler can fire
  twice, and a user who arrived from a bookmark has no in-app entry to go back to.

Also: validate parameters (anything but `table` means board), keep defaults out
of the URL (one address per screen), and **edit** the existing query string
rather than replacing it, so other parameters survive.

```ts
const [params, setParams] = useSearchParams();

// view toggle: replace, and edit the current params rather than replacing them
setParams((current) => { current.set("view", "table"); return current; }, { replace: true });

// open a modal: push (no replace option), so Back closes it
setParams((current) => { current.set("task", "new"); return current; });

// close it: replace - never navigate(-1), which can fire twice
setParams((current) => { current.delete("task"); return current; }, { replace: true });

// ✗ setParams({ view: "table" }) wipes every other parameter
```

---

## 7. Security in the browser

### Where should auth tokens live?

In **httpOnly cookies**: JavaScript cannot read them, so an XSS payload or a
browser extension cannot steal them. `localStorage` is readable by any script
on the origin. **In this project:** access and refresh tokens are both httpOnly
cookies, `SameSite=Strict`, `Secure`; the refresh cookie is scoped to
`Path=/auth`. Login, refresh and logout return 204 with no body.

```ts
// NestJS (Express) - setting the cookie
res.cookie("access_token", token, {
  httpOnly: true,       // invisible to document.cookie, so XSS can't read it
  secure: true,         // HTTPS only
  sameSite: "strict",   // never sent on requests from another site
  path: "/",
  maxAge: 15 * 60 * 1000,
});

// Frontend - send it on every request
fetch(url, { credentials: "include" });

// ✗ readable by any script on the page, including injected ones and extensions
localStorage.setItem("token", token);
```

### Origin vs site? And what does SameSite do?

**Origin** = scheme + host + port. **Site** = scheme + registrable domain
(`example.com`); ports do not count. `SameSite` controls whether a cookie is
sent on requests initiated from *another site*: `Strict` never, `Lax` only on
top-level GET navigations (Chrome's default), `None` always (requires
`Secure`). `localhost:5173` → `localhost:3000` is cross-origin but same-site.

### How is CSRF prevented when using cookies?

Layers: `SameSite=Strict` (the cookie is not sent from other sites), the API
accepts only JSON bodies (an HTML form cannot send `application/json`), and a
JSON request is non-simple, so it needs a CORS preflight the API refuses for
unknown origins.

### What does CORS protect?

**Users, not the API.** It is enforced by the browser: it stops a malicious
page from reading responses from your API using the victim's cookies. `curl`
ignores it entirely. Details: simple requests (GET/POST with simple headers)
are sent without a preflight; others get an `OPTIONS` preflight first;
`Access-Control-Max-Age` caches the preflight (Chromium caps it at 2 hours);
`credentials: true` forbids `Access-Control-Allow-Origin: *`; reflecting any
origin (`origin: true`) with credentials is a vulnerability; send
`Vary: Origin` when the header depends on the request; response headers are
hidden from JavaScript unless listed in `exposedHeaders`.

```ts
app.enableCors({
  origin: config.get("WEB_ORIGIN"),   // one exact origin - never "*" or `true` with credentials
  credentials: true,                  // allow cookies on cross-origin requests
  methods: ["GET", "POST", "PATCH", "DELETE"],
  allowedHeaders: ["Content-Type"],
  exposedHeaders: ["X-Request-Id"],   // otherwise JS can't read it
  maxAge: 7200,                       // cache the preflight (Chromium caps at 2 h)
});
```

### Why is `Object.keys(dto)` never empty for a class-based DTO?

With TypeScript's `useDefineForClassFields` (the default for targets ES2022 and
later), a declared field (`title: string;`) becomes an **own property set to
`undefined`** when the class is instantiated. So "was anything sent?" must check
values, not keys.

**In my project:** the empty-PATCH check was first drafted as
`Object.keys(dto).length === 0` - it would never have fired, because the API
compiles to ES2023.

```ts
class UpdateTaskDto { title?: string; status?: TaskStatus; }
Object.keys(new UpdateTaskDto());   // ["title", "status"] under ES2022+ semantics

// ✓ check values
if (Object.values(dto).every((v) => v === undefined)) {
  throw new BadRequestException("Send at least one field to update.");
}
```

### What is IDOR, and where must ownership be enforced?

Insecure Direct Object Reference: accessing someone else's record by changing an
id in a URL or request. Ownership must be enforced **on the server, in the
query itself** - hiding a button protects nothing. **In this project:** every
task query filters on `userId` in the `where` clause, and another user's task
returns **404, not 403**, so the API does not even confirm it exists. The UI
shows the same message for 404 and 400 (not a UUID).

```ts
// ✗ fetches by id alone - hands any task to anyone who knows its id
prisma.task.findUnique({ where: { id } });

// ✓ ownership is part of the query: someone else's task is never selected → 404
prisma.task.findFirst({ where: { id, userId } });
prisma.task.updateMany({ where: { id, userId }, data });
```

### What is an open redirect?

A login page that redirects to a URL taken from the query string
(`/login?next=https://evil.example`) lets anyone craft a genuine-looking link
that ends somewhere hostile. **In this project:** the return location is kept
in router history state, which cannot be set from outside the app.

```tsx
// ✗ attacker-controlled: /login?next=https://evil.example
navigate(new URLSearchParams(location.search).get("next") ?? "/");

// ✓ router state can only be set by the app itself
<Navigate to="/login" replace state={{ from: location }} />
const returnTo = location.state?.from?.pathname ?? "/";
```

### Are build-time environment variables secret?

No. `import.meta.env.VITE_*` values are inlined into the bundle as literals -
anyone can read them. One bundle per environment.

### What should logout do on the client?

Clear the whole query cache (another user on the same machine must not see the
previous user's data), then set the current user to `null` - in that order,
because `clear()` would undo the second step.

```ts
onSuccess: () => {
  queryClient.clear();                  // the previous user's data, all of it
  queryClient.setQueryData(ME_KEY, null); // after clear(), or clear() undoes it
  navigate("/login", { replace: true });
},
```

### How do you defend against supply-chain attacks in npm dependencies?

- **Minimum release age** (pnpm `minimumReleaseAge`): refuse versions published
  in the last day - a compromised release is most dangerous in its first hours.
  pnpm checks the **lockfile itself**, so a lockfile committed with a bypass is
  rejected too. Fixing a violation: move to the previous, aged version; never
  add exclusions as the fix.
- **Install scripts denied by default**, allowed one package at a time
  (`allowBuilds`).
- **Strict isolation** prevents phantom dependencies (importing a package you
  never declared).

```yaml
# pnpm-workspace.yaml
minimumReleaseAge: 1440        # minutes: refuse versions under a day old
allowBuilds:                   # install scripts are denied unless listed
  prisma: true
  protobufjs: false            # decided, not left undecided
```

### What is a silent failure, and how did one happen here?

A request that "succeeds" without doing anything. **In this project:** the
first draft of the checkbox sent `{ done: true }`; the API has `status`, not
`done`. NestJS's `ValidationPipe` with `whitelist: true` **strips** unknown
fields, so the PATCH returned 200 with the task unchanged - no error anywhere.
`forbidNonWhitelisted: true` turns it into a 400 (now adopted). Lesson: read the
DTO or OpenAPI docs before writing a request, and make the API fail loudly.

```ts
// NestJS global pipe
new ValidationPipe({
  whitelist: true,              // strips unknown fields: { done: true } → {} → 200, nothing changed
  forbidNonWhitelisted: true,   // adopted: unknown fields → 400 "property done should not exist"
  transform: true,
});
```

---

## 8. Accessibility

- **Toggle buttons:** `role="group"` + `aria-pressed` - a screen reader hears
  "Board, toggle button, pressed", not two unrelated buttons.
- **Repeated controls need distinct names:** 100 checkboxes each get
  `aria-label="Done: <title>"`, not 100 "checkbox"es.
- **Live regions must exist before their content changes:** screen readers
  announce changes inside an existing `aria-live` region and often miss one
  inserted already filled. `assertive` for errors caused by the user's action.
- **No auto-dismissing errors** (WCAG 2.2.1 Timing Adjustable): a message that
  vanishes after 5 s can be gone before someone reads it.
- **Errors must appear where the user is looking:** an error above a 100-row
  table is invisible to someone who clicked row 60 - hence a fixed-position
  toast.
- **Native `<dialog>` with `showModal()`:** top layer, inert background, Escape,
  focus moved in and restored. A `div role="dialog"` needs all of that
  rebuilt in JavaScript.
- **Wrapping an input in its `<label>`** associates them without ids.
- **`<button>`, not `<div onClick>`:** Tab order, Enter and Space, the button
  role and `:focus-visible` come free; a div needs `tabIndex`, `role` and key
  handling to approach it.
- **Content model:** a `<button>` may contain only phrasing content (`span`,
  not `p` or `div`). Browsers render invalid nesting anyway; the accessibility
  tree may not match.
- **Focus management when an element disappears:** if the focused element is
  removed, focus falls to `<body>` and a screen-reader user is lost. Move it
  deliberately (`autoFocus`, or `.focus()` after the re-render).
- **Two-step confirmation must use a different button:** relabelling one button
  ("Delete" → "Confirm") keeps focus on it, so Enter twice deletes. Replace it
  with Cancel/Delete and focus Cancel.
- **Avoid `window.confirm()`:** synchronous - blocks the main thread (timers,
  rendering, network callbacks) until answered, counts against INP, cannot be
  styled, and can be silently suppressed by the browser.

### Accessibility in code

```tsx
// Toggle buttons
<div role="group" aria-label="View">
  <button type="button" aria-pressed={view === "board"} onClick={...}>Board</button>
  <button type="button" aria-pressed={view === "table"} onClick={...}>Table</button>
</div>

// ✗ not focusable, no Enter/Space, not announced as clickable
<div onClick={() => open(task.id)}>{task.title}</div>
// ✓ and only phrasing content inside a button
<button type="button" onClick={() => open(task.id)}>
  <span className="block">{task.title}</span>
</button>

// Distinct names for repeated controls
<input type="checkbox" aria-label={`Done: ${task.title}`} />

// A live region that exists before its content changes
<div aria-live="assertive">{message && <p>{message}</p>}</div>

// A modal: showModal(), not the open attribute
useEffect(() => {
  if (open && !dialog.open) dialog.showModal();   // top layer, inert page, Escape, focus
  if (!open && dialog.open) dialog.close();
}, [open]);
<dialog ref={ref} onClose={onClose} aria-labelledby={titleId}>...</dialog>

// Moving focus when the focused element is about to disappear
<button type="button" autoFocus onClick={cancel}>Cancel</button>
requestAnimationFrame(() => deleteButton.current?.focus());
```


---

## 9. Dates and time zones

### Why do due dates show a day early for some users?

A date-only value (`2026-10-16`) is stored as midnight **UTC**. Formatted in
the viewer's time zone, New York (UTC−4) sees 20:00 on the 15th. Format date-only
values with `timeZone: "UTC"`; format real moments (`createdAt`) in the viewer's
zone. Nigeria (UTC+1) never sees the bug - you cannot catch it by testing
locally.

Related:
- `new Date("2026-10-16")` parses as UTC; `new Date("2026-10-16T00:00")` as
  local time.
- `YYYY-MM-DD` strings sort in calendar order, so "overdue" can be a string
  comparison against the viewer's *local* date - no time zone arithmetic.
- `<input type="date">` gives `YYYY-MM-DD`; send it unchanged.
- Build `Intl.DateTimeFormat` once per module, not per cell - constructing one
  loads locale data. Pass `undefined` as the locale to use the viewer's.

```ts
// A calendar day stored as midnight UTC: format it IN UTC
const dueFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
dueFormat.format(new Date("2026-10-16T00:00:00Z")); // "Oct 16" everywhere
// without timeZone: "Oct 15" in New York

// A real moment: viewer's zone (the default)
const createdFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

// "Overdue" as a string comparison against the viewer's local date
function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
const overdue = task.status !== "DONE" && task.dueDate !== null && task.dueDate.slice(0, 10) < localToday();
```

---

## 10. Containers (Docker)

### What is the difference between an image and a container?

An **image** is a read-only stack of filesystem **layers** plus metadata (start
command, environment, working directory). A **container** is a running instance
of it: the image's layers plus a thin writable layer on top. Anything written in
a container disappears when it is removed - persistent data belongs in a volume.

### What creates a layer?

Instructions that change files - `COPY`, `ADD`, `RUN` - each create one.
`ENV`, `EXPOSE`, `CMD`, `USER` only record metadata. **A layer can never be
changed afterwards, only covered by a later one.**

### Can you remove a secret from an image by deleting it in a later step?

No. `COPY . .` followed by `RUN rm .env` leaves the secret in the `COPY` layer;
the `rm` only adds a layer that hides it. `docker save` + `tar` extracts it.
Keep secrets out of the build context entirely.

**In my project:** `.dockerignore` excludes every `.env` at any depth; checked
inside the built image that only `.env.example` is present.

```dockerfile
# ✗ the secret is still in the COPY layer
COPY . .
RUN rm .env
```
```gitignore
# .dockerignore - anchored at the context root, unlike .gitignore
**/.env
**/.env.*
!**/.env.example
```

### What is the build context, and why does `.dockerignore` matter?

The directory given to `docker build` (the final `.`), uploaded to the daemon
before any instruction runs. `.dockerignore` controls three things: **security**
(what can be copied in), **speed** (what is uploaded), and **cache** (what can
invalidate a `COPY` layer - `.git` changes on every commit).

Trap: `.dockerignore` patterns are anchored at the context root - `.env`
matches only `./.env`. Use `**/`.

**In my project:** a pnpm monorepo, so the context is the repo root (it needs
the root lockfile). With `.dockerignore`, the upload was 704 kB.

### Why `node:22-bookworm-slim` and not alpine?

Alpine uses **musl** instead of glibc. Most native Node modules and their
prebuilt binaries are built and tested against glibc first; on musl some need a
separate build or compiling, and musl differs in small ways (DNS resolution,
memory allocation performance). Slim Debian is larger but the safer default.
Pin at least the major version, never `latest`.

**In my project:** I first claimed argon2 would break on musl - wrong:
`@node-rs/argon2` publishes a musl build too. Check the actual packages before
citing them; the general glibc argument still holds.

### Exec form or shell form for CMD?

**Exec form** (`CMD ["node", "dist/main.js"]`): the process is PID 1 and receives
SIGTERM from `docker stop`, so it can shut down gracefully. **Shell form**
(`CMD node dist/main.js`) runs it under `/bin/sh -c`, which does not forward
signals: Docker waits 10 s, then SIGKILLs it - open connections are cut.

```dockerfile
CMD ["node", "dist/main.js"]   # ✓ node is PID 1, gets SIGTERM
CMD node dist/main.js          # ✗ /bin/sh is PID 1, SIGTERM never reaches node
```

### How does Docker's build cache decide what to rebuild?

A layer's cache key is its **parent layer** plus the instruction. For `COPY`/
`ADD` the key includes a **checksum of the files copied**; for `RUN`, only the
**command's text** (so `RUN apt-get update` stays cached however stale the
package lists get). Once one layer misses, **every layer after it misses** - the
cache is a chain.

So order instructions from rarely changing to often changing: copy only the
dependency manifests, install, **then** copy the source.

Docker compares bytes, not meaning: one added space in `package.json` (no
dependency changed) invalidates the install just the same.

**In my project (1.7b):**

| Change | `COPY . .` before install | Manifests → install → source |
|---|---|---|
| One comment in `main.ts` | 2 min 7 s | **20 s** (install `CACHED`, export 0.6 s) |
| One space in `apps/api/package.json` | - | 2 min 17 s |

In the second test, `COPY apps/web/package.json` re-ran although that file had
not changed: its parent layer had.

```dockerfile
# ✗ any source change reinstalls every dependency
COPY . .
RUN pnpm install --frozen-lockfile

# ✓ the install depends only on the manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY . .
```

Trap: `COPY . .` now lands on top of an installed `node_modules`; it survives
only because `.dockerignore` excludes `**/node_modules`. The ignore file is now
about correctness, not just security and speed.

### What is a multi-stage build, and why is the build stage discarded?

Several `FROM`s in one Dockerfile. Earlier stages install tools and compile;
the **last** stage starts from a clean base and receives only what it needs via
`COPY --from=<stage>`. Only the last stage becomes the image: compilers, CLIs,
source and caches never ship. That cuts the size (every deploy downloads it) and
the attack surface (tools an attacker could use, and CVEs a scanner reports).
Earlier stages are not lost - their layers stay in the build cache on the
machine that built them.

Naive alternative: one stage and `rm -rf` at the end - the files stay in the
earlier layers, so nothing shrinks.

```dockerfile
FROM node:22-bookworm-slim AS build
RUN pnpm install --frozen-lockfile --filter api        # dev deps: compiler, CLIs
COPY . .
RUN pnpm --filter api build                            # → apps/api/dist

FROM node:22-bookworm-slim AS runtime                  # clean start
RUN pnpm install --frozen-lockfile --prod --filter api # production deps only
COPY --from=build /repo/apps/api/dist apps/api/dist    # the only thing that crosses
CMD ["node", "dist/main.js"]
```

### Does `--prod` guarantee a lean production install?

No. `--prod` drops the project's own devDependencies, but a production
dependency's **peer dependencies** come with it - including *optional* peers the
lockfile has linked to packages the workspace happens to have. Measure what is
in the image (`du`, `dive`); don't trust `package.json`.

**In my project (1.7c):** after the multi-stage build, production
`node_modules` was still **421 MB**. `@prisma/client` declares `prisma` and
`typescript` as optional peers; the lockfile links them to the API's
devDependencies, so the Prisma CLI (41 MB), Prisma Studio (43 MB), TypeScript
(24 MB) and their dependencies came back in.

| | On disk | Compressed |
|---|---|---|
| 1.7b, single stage | 1.58 GB | 319 MB |
| 1.7c, multi-stage | 1.39 GB | 286 MB |

```bash
# the investigation that found it
docker run --rm task-manager-api:1.7c sh -c \
  'cd /app/node_modules/.pnpm && du -sh * | sort -h | tail'
```

Kept deliberately: running `prisma migrate deploy` (1.7e) needs that CLI.

### Why do `docker images` and `docker image inspect` show different sizes?

With the containerd image store, `docker images` shows **disk usage** - layers
stored compressed *and* unpacked. `.Size` is the **compressed content**, which
is what a registry transfers on push and pull. Compare like with like.

### Why run a container as a non-root user? What does it not protect?

If an attacker gets code running as the app's process, root inside the container
lets them rewrite the app (a persistent backdoor), install tools, read or change
anything in the container, and start most container-escape techniques. As an
unprivileged user, with the app's files owned by root, the code is
**read-only to its own process**.

It does **not** protect what the app itself can reach - the database via its
credentials, secrets in its environment - and containers share the host kernel,
so a kernel bug is still a way out. Defence in depth, not a wall.

**In my project (1.7d):** `USER node` (uid 1000, provided by the base image),
placed last, with **no `--chown`** on the copies. Verified: `whoami` → `node`;
`touch dist/hacked` → `Permission denied`.

```dockerfile
COPY --from=build /repo/apps/api/dist apps/api/dist   # owned by root
USER node                                              # last: runs as uid 1000
# ✗ COPY --chown=node:node ... would let the process rewrite its own code
```

### Can a non-root process listen on port 80?

On a normal Linux host, no: ports below 1024 need root or
`CAP_NET_BIND_SERVICE`. Inside a Docker container, yes: since 20.10 Docker sets
`net.ipv4.ip_unprivileged_port_start=0` in the container's network namespace.

**In my project:** tested - `--user node` bound port 80 as uid 1000, with
`ip_unprivileged_port_start` = 0.

### What does a Docker HEALTHCHECK do, and which endpoint should it probe?

Docker runs the command on a schedule and reads its **exit code** (0 = healthy):
status goes `starting` → `healthy` / `unhealthy`. Failures during
`--start-period` don't count; `--retries` consecutive failures mark it
unhealthy. Compose's `depends_on: condition: service_healthy` waits on it.

Probe **liveness**, not readiness: anything that restarts unhealthy containers
would otherwise turn a database outage into a restart loop.

Slim images have no `curl`/`wget`; installing one adds a tool for an attacker.
Use the runtime you already have.

**In my project:** probes `/health` with Node's built-in `fetch`, following
`PORT`. Each probe costs ~250 ms (a Node start-up) versus ~10 ms for curl - a
deliberate trade.

```dockerfile
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch(`http://localhost:${process.env.PORT ?? 3000}/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
```

Straight after `docker run` the status is `health: starting`, not `healthy` -
it becomes healthy only after the first successful probe.

### Does the Node image's entrypoint break signal handling?

No. `docker-entrypoint.sh` ends with `exec "$@"`, which replaces the shell with
`node`, so node is still PID 1 and receives SIGTERM. A wrapper script *without*
`exec` would break it.

### How do you order container start-up in Compose, and why do conditions matter?

`depends_on` without a condition waits only for the container to be *created*.
Conditions say what "ready" means: `service_healthy` waits for the healthcheck,
`service_completed_successfully` waits for a container to **exit 0**,
`service_started` is the weak default.

**In my project (1.7e):** Postgres (`service_healthy` via `pg_isready`) →
`migrate` (a one-off job, `restart: "no"`) → `api`, which starts only if the
migration exited 0 - new code never runs against an old schema.

```yaml
api:
  depends_on:
    postgres:
      condition: service_healthy
    migrate:
      condition: service_completed_successfully
```

### Where should database migrations run in a containerised app?

As their own step, before the app starts - not inside the app's start command.
`migrate && node main.js` makes every instance migrate at boot (several replicas
race, even if a lock makes it safe), mixes a one-off job with a server, and a
shell wrapper breaks signal handling. Run `migrate deploy` (applies committed
migrations only), never a dev command that can reset the database.

**In my project:** a `migrate` **build target** (`FROM build AS migrate`) that
reuses the build stage's Prisma CLI, schema and migrations; Compose runs it
before the API, and the deploy script (1.10) will run
`docker compose run --rm migrate` before restarting the API. The runtime image
no longer needs the CLI.

```dockerfile
FROM build AS migrate
WORKDIR /repo/apps/api
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

FROM node:22-bookworm-slim AS runtime   # still the last stage = the default build
```

### Which stages does `docker build` build in a multi-stage Dockerfile?

With BuildKit, only the stages the **target** depends on (the last stage by
default), in parallel where they are independent. A stage nothing refers to -
like a `migrate` target - is skipped. The legacy builder built every stage up
to the target. Consequence: a job stage must not be the *last* stage, or plain
builds ship it as the app.

### How do containers in Compose reach each other?

Compose puts every service on a shared network with DNS: the **service name** is
the hostname (`postgres:5432`). `localhost` inside a container is that
container. `environment:` overrides `env_file:`, so one `.env` can keep a
`localhost` URL for running on the host while Compose injects the container one.

Trap: a connection URL built from a password breaks on `@ : / # %` - percent-
encode them, or generate passwords from letters and digits.

### Why read warnings from database tooling even when "it worked"?

**In my project:** `migrate` printed "Prisma failed to detect the libssl/openssl
version ... Defaulting to openssl-1.1.x". The slim image has no OpenSSL; Prisma
picks its native migration engine at **install** time and guessed. "No pending
migrations" barely exercises the engine - the first real schema change could be
where it fails. Fixed by installing `openssl` in the build stage **before**
`pnpm install`, in one `RUN` with the apt cleanup; the runtime stage (pg driver
adapter, no engine) stays without it.

```dockerfile
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*      # same RUN, or the lists stay in a layer
```

### How do you make one frontend image run in every environment?

Values like `import.meta.env.VITE_*` are inlined into the bundle at build time,
so an image built with an API URL has that URL frozen inside it. Options: an
image per environment (breaks "build once, promote the same artefact"), a config
file written at container start (one image, but a render-blocking request and a
start script), or **serve the API on the same origin** behind a reverse proxy, so
the frontend calls a relative `/api` and there is nothing to configure.

**In my project (ADR 0010):** same origin - Nginx serves the static files and
proxies `/api/*` to the API; locally Vite's dev server plays Nginx's part. Same
origin also removed CORS preflights and simplified cookies.

```ts
// ✗ frozen into the bundle per build
const BASE = import.meta.env.VITE_API_URL;
// ✓ same in every environment
const BASE = "/api";
```
```ts
// vite.config.ts - development mirrors production
server: { proxy: { "/api": "http://localhost:3000" } }
```

### Behind a proxy, should the proxy strip a path prefix or should the app own it?

The app should own it. Anything that embeds a path - cookie `Path`, redirects,
links the app generates - is computed by the app. If the proxy strips `/api`,
the app sets a refresh cookie with `Path=/auth`; the browser requests
`/api/auth/refresh`, which does not start with `/auth`, and **never sends the
cookie** - sessions die at the first access-token expiry, silently.

**In my project:** Nest's `setGlobalPrefix('api')`, one shared `API_PREFIX`
constant, and cookie paths built from it. Verified by deleting the access
cookie and reloading: `me` 401 → `refresh` 204 → `me` 200.

```ts
app.setGlobalPrefix(API_PREFIX, { exclude: ["health", "health/ready"] });
const refreshOptions = (secure) => ({ ...accessOptions(secure), path: `/${API_PREFIX}/auth` });
```

### How does a cookie's `Path` work, and why narrow it?

`Path` is a **prefix match**: `Path=/` is sent with every request to the
origin. When the frontend and API share an origin, a token cookie at `/` rides
along on `index.html` and every static asset - wasted bytes, and exposure in
access logs. Narrow it to where it is needed. A cookie can only be cleared with
the same path it was set with - so set and clear must share one options builder.

**In my project:** `access_token` `Path=/api`, `refresh_token` `Path=/api/auth`;
`setAuthCookies` and `clearAuthCookies` both call the same builders, so logout
followed the path change without an edit.

### Why keep health endpoints off the public prefix?

The proxy forwards only `/api/*`, so excluding `/health` and `/health/ready`
from the prefix makes them reachable inside the Docker network (healthchecks,
monitoring) but not from the internet - and `/health/ready` reveals whether the
database is reachable. It also kept the image's `HEALTHCHECK` (`/health`)
working; prefixed, it would have 404'd and marked the container unhealthy.

### How should a static frontend be cached after a deploy?

Two rules. **Hashed assets** (`index-DktfV1Vk.js` - the name changes when the
content does) get `Cache-Control: public, max-age=31536000, immutable`: kept a
year, never even revalidated. **`index.html`** gets `no-cache` - which means
"revalidate before reusing", not "don't store": the browser asks every time and
gets a cheap **304** via the ETag when nothing changed. `index.html` names the
current asset files, so a stale copy pins users to last release's JavaScript -
the classic "users still see the old version" bug.

**In my project (1.7f):** verified with `curl -I` - `/` → `no-cache`,
`/assets/…js` → `max-age=31536000, immutable`, plus `Content-Encoding: gzip`
(nginx does not compress by default).

```nginx
location /assets/ {
    try_files $uri =404;                       # a missing script is a real 404
    add_header Cache-Control "public, max-age=31536000, immutable";
}
location / {
    try_files $uri $uri/ /index.html;          # SPA fallback
    add_header Cache-Control "no-cache";
}
```

### What is an SPA fallback, and where must it not apply?

Client-side routes have no file on the server, so a reload on one is a 404
unless the server returns `index.html` and lets the router decide. It must not
apply to `/assets/` (a typo'd script would silently receive HTML) or `/api/`
(an API path must never come back as an HTML page).

### What does a trailing slash in nginx `proxy_pass` change?

`proxy_pass http://api:3000;` (no URI) passes the request path through
unchanged. `proxy_pass http://api:3000/;` **replaces the matched location
prefix**: `location /api/` + `/api/tasks` → the upstream sees `/tasks`. One
character decides whether the app receives its prefix.

### What headers should a reverse proxy pass on?

`Host` (the name the browser used), `X-Real-IP` and `X-Forwarded-For` (the
client's address - `$proxy_add_x_forwarded_for` appends, keeping a chain), and
`X-Forwarded-Proto` (http or https, which the app cannot see once TLS ends at
the proxy). Without them every request appears to come from the proxy. The app
must trust them deliberately - only from its own proxy.

### Why does nginx fail with "host not found in upstream", and when is it a stale container?

nginx resolves a `proxy_pass` hostname **once, at startup**, and exits if it
cannot (a restart policy then loops it). It also keeps that IP: recreate the
upstream container and nginx may send to the old address (**502**) until it is
restarted.

**In my project:** after a `docker compose up` failed with "port 3000 already
in use", the next `up` reused the half-created `api` container - healthy inside,
but with no published port, no name on the network, and the previous image.
nginx looped on "host not found in upstream api". Fixed with
`docker compose up -d --force-recreate api web`. Lesson for deploys: a failed
`up` can leave half-built containers that a plain `up` reuses.

### Which nginx image, and why not run as root?

The official `nginx` image starts its master process as root. The
`nginxinc/nginx-unprivileged` variant runs as a non-root user and listens on
**8080**. Alpine is fine for nginx - the musl concern applies to Node's native
modules. `server_tokens off` hides the version in headers and error pages.

**In my project:** the web image is **82 MB** on disk (the API's is 1.39 GB):
nginx, one config file and the built `dist/` - no Node.

### Does `depends_on` order containers after a host reboot?

No. `depends_on` (and its conditions) applies only when `docker compose up`
runs. After a reboot, the Docker daemon restarts every container with a restart
policy **independently and concurrently** - no waiting for health, no one-off
jobs re-run. Services must tolerate starting before their dependencies (retry
the database connection), and deploy steps like migrations must be run
explicitly, never left to restart policies.

**In my project:** after `vagrant reload`, `postgres`, `api` and `web` were back
within three minutes (`restart: unless-stopped`), while `migrate` stayed at its
earlier `Exited (0)`. It worked because the API reconnects and there was nothing
new to migrate - a reboot mid-deploy could start a new API before its
migrations.

### Is `PORT=` in a `.env` file the same as not setting PORT?

No. `PORT=` sets the variable to the **empty string**. Defaults in config code
apply only when a variable is **absent**, so `""` reaches validation - where it
became `0` and failed with a misleading "must not be less than 1". A template
that lists optional variables as `NAME=` guarantees this for anyone who copies
it. Show optional variables commented out with their default, and reject empty
values with an error that says how to fix them.

**In my project (1.7g):** the clean-checkout test crashed on exactly this -
`NODE_ENV=`, `PORT=`, `WEB_ORIGIN=` copied from `.env.example`.

```bash
# .env.example
JWT_SECRET=            # required: fill in
# PORT=3000            # optional: leave commented to use the default
```
```ts
const empty = Object.keys(new EnvironmentVariables()).filter((name) => raw[name] === "");
if (empty.length > 0) throw new Error(`Set but empty: ${empty.join(", ")}. Comment the line out to use the default.`);
```

### Which wins: a Dockerfile `ENV`, Compose `env_file`, or Compose `environment`?

`environment:` beats `env_file:`, and both beat the image's `ENV`. So an
`env_file` line can silently override what the image was built to run as.

**In my project:** the image sets `ENV NODE_ENV=production`; a copied `.env`
with `NODE_ENV=` overrode it - and development mode loads `pino-pretty`, which
the production image doesn't contain. Fixed by setting `NODE_ENV: production`
under `environment:` for the containerised API.

### What does a "clean checkout" test catch that local testing doesn't?

Everything the repo relies on but doesn't contain: values only in your `.env`,
a database that already has its migrations, cached image layers, generated
files. Clone into a new directory, create config from the committed template
only, run the documented command, and treat every snag as a repo fix, not a
local workaround. It is also the only time migrations run against an empty
database.

**In my project:** the first run found the empty-variable crash and the
`NODE_ENV` override; after fixing them in the repo, a second fresh clone ran
both migrations from zero and the app worked end to end at `:8080`.

### Why do two builds of identical code have different image IDs?

BuildKit attaches a provenance attestation (with a build timestamp) to the
image manifest, so the image ID changes even when every layer is a cache hit.
Running containers then show the old ID as a bare `sha256:`. Compare layers or
the source commit, not image IDs, to know whether code changed.

### How do you run a second copy of a Compose stack on one machine?

Compose namespaces containers, networks and volumes by project (folder) name -
unless the file fixes names with `container_name` or a volume `name:`. A
`docker-compose.override.yml` (merged automatically) can rename them for the
copy; published ports must also not clash.

**In my project:** names are fixed on purpose so a renamed folder can't
silently start an empty database; the clean-checkout test used an override.

### Does `EXPOSE` publish a port?

No - it is documentation. `-p 3000:3000` (or Compose `ports:`) publishes.

### Why can't a container reach a database on `localhost`?

A container's `localhost` is the container itself. Reach the host with host
networking, or - properly - put both in one Docker network and use the service
name (`postgres:5432` in Compose).

### How do you pass a value to one build step without baking it in?

Set it inline on that `RUN`. `ENV` would persist it in the image's metadata and
every container's environment.

```dockerfile
# prisma generate needs DATABASE_URL to load its config, never to connect
RUN DATABASE_URL="postgresql://placeholder@localhost/placeholder" \
    pnpm --filter api exec prisma generate
```

**In my project - the naive baseline (1.7a):** one stage, `COPY . .`, every
workspace dependency installed: **1.58 GB, 2 min 19 s** cold build, of which
77 s was just writing the layers to disk and 27.5 s was `pnpm install` (which
`COPY . .` re-runs after any change). The web app's files and `node_modules`
were inside an API image.

---

## 11. Code quality and CI

### What does each check catch that the others don't?

- **Type-checking** - the pieces fit: types line up across calls. Says nothing
  about behaviour or known bug patterns.
- **Linting** - code that type-checks but matches a known bug pattern. Type-aware
  rules (`typescript-eslint`) see types, so they catch floating promises,
  `any` leaking into typed code, async functions where a callback should be.
- **Tests** - behaviour: given this input, this output. The only one that knows
  `isOverdue` should return `false` for a task due today.

None replaces the others. A passing test suite means "nothing I thought of
broke", not "nothing broke".

### What can a type-aware linter find that `tsc` can't? An example.

**In my project (1.8a):** `req.cookies` is `any`, so `tsc` accepted passing it to
a function expecting a string. ESLint's `no-unsafe-argument` flagged it.
cookie-parser parses cookie values starting with `j:` as JSON, so
`refresh_token=j:{"a":1}` reached token hashing as an **object** -
`createHash().update()` threw, and anyone could trigger a **500**. Reproduced
with curl, fixed, and pinned with a regression test.

```ts
// ✗ any - an object cookie crashes the hash
await this.auth.refresh(req.cookies[REFRESH_COOKIE]);

// ✓ narrow at the boundary; anything else is "no cookie" → 401
export function refreshCookie(req: Request): string | undefined {
  const cookie: unknown = req.cookies[REFRESH_COOKIE];
  return typeof cookie === "string" ? cookie : undefined;
}
```

Other findings: a fetch error body read as `any` (now `unknown` and narrowed),
promises from `navigate()` and react-hook-form's `handleSubmit` left floating
(now an explicit `void`).

### What is a floating promise, and how do you mark one as intentional?

A promise nobody awaits, `.catch`es, or deliberately discards. Its rejection is
unhandled and its ordering is unclear to the next reader. If not waiting is
intended, say so with `void`:

```ts
void navigate("/login", { replace: true });           // deliberately not awaited
onSubmit: (event) => void form.handleSubmit(submit)(event)   // a form expects no return
```

### Can a "passing" check be silently checking nothing?

Yes. **In my project:** the root script ran `pnpm -r --if-present run typecheck`;
the API had no `typecheck` script, so `--if-present` skipped it and the command
passed while checking only the web app. Make each check's scope visible (the
output lists each package) and give every package the script.

### Why Vitest rather than Jest for a TypeScript ESM project?

Jest needs a transform layer (`ts-jest` or Babel) and extra flags for native ES
modules with `.js` import specifiers; Vitest handles ESM and TypeScript as-is,
with a Jest-compatible API (`describe`, `it`, `expect`, `vi`). Trap: Vitest
compiles with esbuild, which emits no decorator metadata - testing Nest classes
through dependency injection needs an SWC plugin, or injected services come back
`undefined`.

### How do you test code that depends on the current time?

Fake timers: fix "now" for the test, restore afterwards, so the test means the
same thing whenever it runs.

```ts
vi.useFakeTimers();
vi.setSystemTime(new Date(2026, 2, 5, 9, 30));   // 5 March, local time
expect(localToday()).toBe("2026-03-05");
// afterEach: vi.useRealTimers();
```

### How do you know a test can actually fail?

Break the code on purpose and watch it fail, then put it back. A test that has
never failed may be testing nothing.

**In my project:** changing `isOverdue`'s `<` to `<=` failed exactly one test -
"is not overdue when due today", `expected true to be false` - and passed the
other six, pinpointing the changed behaviour. Boundaries (today, empty, done)
are where tests earn their keep.

### What does a CI runner start with, and why does that matter?

Nothing from previous runs: a fresh VM per job, with only the commit checked
out. Anything the repo assumes but does not contain fails there - which is the
point (a clean-checkout test on every PR).

**In my project (1.8b):** the generated Prisma client is gitignored, so the
API's type-check would fail on a runner; the workflow generates it as an
explicit step, with a placeholder `DATABASE_URL` (generate never connects).

### Why build Docker images in the PR workflow, not only after merge?

A Dockerfile can break without any TypeScript changing - a file excluded from
the build context, a base image change. If only the post-merge job builds,
`main` is the first place it fails. Building on the PR (without pushing) keeps
`main` releasable.

### How do you make CI fast without making it stale?

Cache what is keyed on inputs that change rarely: the package store keyed on
the lockfile (`actions/setup-node` with `cache: pnpm`), and Docker layers in the
Actions cache (`cache-to: type=gha,mode=max` - `max` caches every stage's layers,
not just the final image's). A cache must never decide *what* is built, only
how fast.

**In my project:** same commit, cold vs warm cache - `images (api)` 2 min 48 s
→ 19 s, `images (web)` 1 min 44 s → 15 s. Trap: the Actions cache is 10 GB per
repository with LRU eviction; `mode=max` fills it, and builds quietly slow down.

```yaml
- uses: actions/setup-node@v7
  with: { node-version-file: .nvmrc, cache: pnpm }
- uses: docker/build-push-action@v7
  with:
    push: false
    cache-from: type=gha,scope=api
    cache-to: type=gha,mode=max,scope=api
```

### Which workflow settings are worth setting deliberately?

- `permissions: contents: read` - the run's token can read the code, nothing
  more; publishing workflows ask for more in their own file.
- `concurrency` with `cancel-in-progress` - a new push cancels the outdated run.
- `runs-on: ubuntu-24.04`, not `ubuntu-latest` - the environment changes only
  with a commit.
- `timeout-minutes` - the default is 6 hours of a hung job.
- Lint, typecheck and test as separate steps - the PR shows which one failed.
- A `matrix` for the same job over several inputs (one per image).

### Why do action versions matter for security?

An action is third-party code running with the job's token. `@v7` is a **moving
tag** - whatever the maintainer last pointed it at; a compromised maintainer
account can repoint it. Pinning to a full commit SHA (version in a comment) makes
the reference immutable. Major versions also pick the Node runtime an action
runs on: GitHub's "Node.js 20 is deprecated" annotation meant moving majors.

**In my project:** moved checkout v4→v7, setup-node v4→v7, pnpm/action-setup
v4→v6, setup-buildx v3→v4, build-push v6→v7; CI stayed green. `setup-node@v7`
resolved to a release one day old - the exposure pnpm's release-age guard
prevents for npm packages. SHA pinning is a follow-up.

```yaml
- uses: actions/checkout@v7                                  # moving tag
- uses: actions/checkout@<40-char-commit-sha> # v7.0.1        # immutable
```

### How do you stop a red PR from being merged?

A CI run only *reports*; nothing stops the merge until the branch is protected.
A ruleset on `main` with **Require status checks to pass** lists the checks by
name, each pinned to a source (GitHub Actions) so a same-named status from
another app or the API can't satisfy it. An empty bypass list means the rule
applies to admins too. One failing required check blocks the merge; the others
passing does not help.

**In my project (1.8c):** required `checks`, `images (api)`, `images (web)`. A
throwaway PR with one broken assertion: `checks` red, both images green (a
Dockerfile build doesn't run tests), Merge button disabled, no bypass box. Trap:
a check is matched by name - a matrix job reports as `images (<value>)`, and
renaming a job leaves the old name "Expected - waiting" forever, blocking every
PR, including the one that renamed it.

### What does "require branches to be up to date" protect against?

A **semantic merge conflict**: two PRs that each pass against the same base,
merge without a textual conflict, and are broken together. Example: A renames
`localToday` to `todayLocal`; B adds a new call to `localToday`. Git merges B
cleanly after A, and `main` no longer type-checks - although both PRs were green.
The setting forces B to take `main` (merge or rebase) and re-run CI on the
combined code before merging. Cost: every merge makes other open PRs re-run;
at scale a **merge queue** does this serially for you.

```text
✗  A green, B green  → merge A → merge B   → main red (tested separately)
✓  A green, B green  → merge A → update B, CI on A+B → merge B → main green
```

### What is the deploy artefact, and why not `git pull` on the server?

An image, built once per commit in CI and pushed to a registry. Every
environment runs those exact bytes (**build once, deploy many**). Building on
the server means production runs an image CI never tested, competes with the
live app for CPU, needs repo access and build tools, and makes rollback a
rebuild that may not reproduce yesterday's image.

**In my project (1.8d):** `publish.yml` runs on push to `main` and pushes `api`,
`migrate` and `web` to GHCR. `migrate` is its own image because the server has no
source to run migrations from.

### How do you tag images, and why not `latest`?

By full commit SHA. A tag is a movable pointer to a digest; `latest` is a tag
nobody moves on purpose, so `:latest` answers neither "what is running?" nor
"what do I roll back to?". A SHA tag answers both. Even a SHA tag is immutable
only by convention - re-running the build pushes new bytes under it - so the
strictest deploys pin `image@sha256:<digest>`. The
`org.opencontainers.image.revision` label stamps the commit inside the image.

```yaml
tags: |
  ghcr.io/${{ github.repository }}-api:${{ github.sha }}   # deploys use this
  ghcr.io/${{ github.repository }}-api:main                # convenience only
```

### Why a separate workflow to publish, and why not cancel in-progress runs?

Permissions: the PR workflow runs PR code with `contents: read`; only the
post-merge workflow gets `packages: write`, so untrusted code never runs with a
token that can push. `GITHUB_TOKEN` expires with the run - no stored PAT.
`cancel-in-progress: false` because a cancelled publish leaves that commit with
no image - undeployable, and impossible to roll back to.

**In my project:** merge commit `910458b` → three images in 3 min 25 s, pulled
anonymously by SHA to prove they're public. Cache scopes are shared with
`ci.yml` because PRs can read caches written on `main`, not the reverse.

## 12. Cloud accounts and access (AWS)

### What do you do first with a new AWS account?

Lock down root and stop using it: MFA on root, no root access keys, then an
everyday admin identity with its own MFA. Set a budget alert before creating
any resource. Root is for billing settings and recovery only - IAM policies
can't restrict it, so it's the one identity nothing can contain.

**In my project (1.9, account setup):** root with MFA; one Identity Center user
with `AdministratorAccess`; zero IAM users; a $20/month budget with actual and
forecast alerts. Billing data is hidden from every IAM identity, admins
included, until root activates "IAM user and role access to Billing
information".

### IAM user or IAM Identity Center - which for humans?

Identity Center. The difference is the CLI credential: an IAM user's access key
is long-lived and sits in plain text in `~/.aws/credentials`; Identity Center
issues credentials through `aws sso login` that expire within hours. A leaked
IAM key works until someone notices; a leaked session dies on its own.

A **permission set** is a template; assigning it to an account provisions a
real IAM role (`AWSReservedSSO_<set>_<hash>`) that the user assumes at sign-in.

```ini
# ~/.aws/config - no secrets; ~/.aws/credentials doesn't exist
[profile tm-admin]
sso_session = pleasantvik
sso_role_name = AdministratorAccess
[sso-session pleasantvik]
sso_start_url = https://d-90666903c2.awsapps.com/start
```

Trap: from a VM or SSH session, `aws sso login` needs `--use-device-code`;
the default flow waits for a browser redirect to localhost that never arrives.

### How do you read `aws sts get-caller-identity`?

```text
arn:aws:sts::416298942725:assumed-role/AWSReservedSSO_AdministratorAccess_9f8f…/Gator
```

`sts` - a session from the Security Token Service, not a permanent identity;
`assumed-role` - holding a role temporarily; the role name - which permissions;
`/Gator` - the session name, which is what CloudTrail records, so a shared role
still traces to a person. It needs no permissions, so it's the first command
when credentials misbehave.

### What do the access key prefixes tell you?

`AKIA` - long-lived access key; `ASIA` - temporary (STS) key; `AIDA` - IAM user
ID; `AROA` - role ID. A leaked `AKIA` is the emergency: bots scrape public repos
within minutes. Deactivate and delete the key, read CloudTrail for what it did,
look for IAM users or keys the attacker created to keep access, and check every
region for resources. A leaked `ASIA` key works until it expires - "Revoke
active sessions" on the role denies every credential issued before now.

### Passkey or authenticator-app code for MFA?

A passkey is phishing-resistant: the browser only uses it on the real domain,
so a lookalike sign-in page gets nothing, whereas a 6-digit code can be typed
into a fake page and replayed within its window. Trap: a passkey lives in one
device's profile - register a second factor, and know who can reset it (root,
for an Identity Center user).

### What is a security group, and what does "stateful" mean?

A firewall attached to an instance's network interface, enforced by AWS
outside the instance - nothing on the server can turn it off. Inbound is
deny-by-default; outbound is allow-all by default (AWS adds that egress rule to
every new group). Stateful: a reply to a connection the server opened is let
back in automatically, so there are no rules for return traffic. Network ACLs,
by contrast, are stateless and need both directions written.

**In my project (1.9b):** `tm-web` allows tcp 80 from `0.0.0.0/0` and nothing
else inbound; 443 is added at the TLS step. Not the VPC's `default` group,
whose rules let all its members reach each other. Trap: `authorize-…-ingress`
**adds** a rule - "fixing" one by authorising another leaves the old one open,
so verify the whole group after every change.

```bash
aws ec2 describe-security-groups --group-ids "$SG_ID" \
  --query 'SecurityGroups[0].{Inbound:IpPermissions[].[FromPort,IpRanges[].CidrIp],Outbound:IpPermissionsEgress[].IpProtocol}'
# Inbound [[80, ["0.0.0.0/0"]]]   Outbound ["-1"]
```

### Why isn't a host firewall (ufw) enough with Docker?

Docker writes its own iptables rules for published ports, and they are
evaluated before ufw's - a `ports: "5432:5432"` line publishes Postgres on every
interface regardless of ufw. The security group sits outside the host, so it
still blocks it. Defence in depth: the production Compose file never publishes
the database, **and** the security group doesn't allow the port; a breach needs
both mistakes.

### How do you get a shell on a production server without SSH?

SSM Session Manager (ADR 0011). `amazon-ssm-agent` on the instance makes an
**outbound** HTTPS connection to Systems Manager; `aws ssm start-session`
reaches the instance through it. No inbound port 22, IAM authentication with
MFA instead of a key file, every session in CloudTrail under the person's
name. CI deploys with `aws ssm send-command` using GitHub OIDC - no SSH key in
secrets. Costs: an instance profile with `AmazonSSMManagedInstanceCore`, the
Session Manager plugin on the client, and if the agent dies the only way in is
the EC2 serial console. Trap: removing the default egress rule without
allowing HTTPS to the SSM endpoints cuts the agent off - and you with it.

**Why not SSH limited to my IP?** A home IP changes (and under CGNAT is
shared), and CI runners' IP ranges are many and changing - so in practice it
reopens to everyone.

### How does code on an EC2 instance get AWS credentials?

An **instance profile**: a container holding one IAM role, attached at launch.
The Instance Metadata Service (`169.254.169.254`, reachable only from the
instance) serves temporary credentials for that role, rotated automatically;
the SDKs and CLI find them without configuration. Never `aws configure` with an
access key on a server - a long-lived key on the internet-facing machine.

A role has two policies: the **permissions policy** (what it may do) and the
**trust policy** (who may assume it). The console creates the instance profile
for you; the CLI and Terraform do not.

**In my project (1.9c):** role `tm-ec2`, trusted by `ec2.amazonaws.com`, with
only `AmazonSSMManagedInstanceCore` - the blast radius of a compromised server
is "can talk to SSM". Trap: a valid trust policy naming the wrong service
(copied from a Lambda role) passes every command; the instance boots, serves
traffic, and never appears in SSM - `TargetNotConnected` that looks like a
network fault. Check `get-role --query Role.AssumeRolePolicyDocument` first.

```json
{ "Effect": "Allow",
  "Principal": { "Service": "ec2.amazonaws.com" },
  "Action": "sts:AssumeRole" }
```

### What is IMDSv2, and why require it?

IMDSv1 answers any plain GET to `169.254.169.254`. If the app can be made to
fetch an attacker-chosen URL (SSRF), the attacker reads the role's credentials
through it - the 2019 Capital One breach. IMDSv2 needs a session token from a
`PUT` first, with a hop limit, which a typical SSRF can't produce. Set at launch
with `HttpTokens=required`.

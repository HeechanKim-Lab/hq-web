// Shown instantly while a tab loads its data from GitHub.
export default function Loading() {
  return (
    <div className="skeleton" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div className="sk sk-title" />
      <div className="sk-row">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="sk-col">
            {Array.from({ length: 3 - (i % 2) }).map((__, j) => <div key={j} className="sk sk-card" />)}
          </div>
        ))}
      </div>
    </div>
  );
}

"use client";

export default function Error({ error, reset }) {
  return (
    <div className="error-page" role="alert">
      <h1>This page couldn't load</h1>
      <p>
        Usually GitHub didn't accept the token (expired, or missing the <code>repo</code> or <code>project</code> scope),
        or GitHub or the network is down.
      </p>
      <p className="muted small">
        Details: on the Mac app, <code>~/Library/Logs/hq-web.log</code>; on Vercel, the deployment's Logs tab.
        {error?.digest && <> Error id <code>{error.digest}</code>.</>}
      </p>
      <button className="btn primary" onClick={() => reset()}>Try again</button>
    </div>
  );
}

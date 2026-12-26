'use client';

interface ErrorPageProps {
  reset: () => void;
}

export default function ErrorPage({ reset }: ErrorPageProps) {
  return (
    <main className="main-content" role="alert">
      <section className="card">
        <h1 className="page-title">Something went wrong</h1>
        <p className="page-subtitle">
          Unable to load the showcase right now. Please try again.
        </p>
        <div style={{ marginTop: 16 }}>
          <button type="button" className="cta-primary" onClick={() => reset()}>
            Try again
          </button>
        </div>
      </section>
    </main>
  );
}

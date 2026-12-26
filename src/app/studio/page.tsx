import Link from 'next/link';
import { Lock } from 'lucide-react';
import { getServerOwnerSession } from '@/lib/auth';
import { StudioClient } from '@/components/StudioClient';

export const dynamic = 'force-dynamic';

export default async function StudioPage() {
  const session = await getServerOwnerSession();

  if (!session) {
    return (
      <main
        className="main-content"
        style={{ minHeight: '100vh', alignItems: 'center', justifyContent: 'center' }}
      >
        <section className="card" style={{ maxWidth: '420px', width: '100%' }}>
          <div className="card-accent-bar" style={{ background: 'var(--c1)' }} />
          <div className="card-head">
            <h1 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Lock size={16} aria-hidden="true" /> Studio Sign-In
            </h1>
          </div>
          <p className="project-desc" style={{ marginBottom: '16px' }}>
            Owner-only workspace. Sign in with the GitHub account pinned to{' '}
            <code className="mono">OWNER_GITHUB_ID</code>.
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <a href="/api/auth/github" className="cta-primary">
              Sign in with GitHub
            </a>
            <Link href="/" className="btn-secondary">
              Back to public view
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return <StudioClient ownerGithubId={session.githubId} />;
}

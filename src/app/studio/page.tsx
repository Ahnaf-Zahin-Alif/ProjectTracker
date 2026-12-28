import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { isLocalStudioRequest } from '@/lib/local-studio';
import { StudioClient } from '@/components/StudioClient';

export const dynamic = 'force-dynamic';

export default async function StudioPage() {
  const host = (await headers()).get('host');
  if (!isLocalStudioRequest(host)) {
    notFound();
  }

  return <StudioClient />;
}

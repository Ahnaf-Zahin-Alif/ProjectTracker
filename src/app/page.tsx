import { getPublicShowcase } from '@/lib/data-service';
import { isLocalStudioEnabled } from '@/lib/local-studio';
import { PublicShowcaseClient } from '@/components/PublicShowcaseClient';

export const revalidate = 60;

export default async function HomePage() {
  const data = await getPublicShowcase();
  return <PublicShowcaseClient data={data} showStudioLink={isLocalStudioEnabled()} />;
}

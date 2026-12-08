import { getPageUser } from '@/auth/session';
import { CardsClient } from './CardsClient';

export default async function Page() {
  const user = await getPageUser();
  return <CardsClient isAdmin={user?.role === 'admin'} />;
}

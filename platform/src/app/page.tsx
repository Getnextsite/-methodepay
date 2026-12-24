import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { storeOnThisHost } from '@/lib/domains/origin';

export default async function Index() {
  // A store's own domain: buyers see their orders, never our sign-in page.
  const store = await storeOnThisHost();
  if (store) redirect(`/my/${store.slug}`);
  const user = await currentUser();
  redirect(user ? '/dashboard' : '/login');
}

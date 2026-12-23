'use server';

import { redirect } from 'next/navigation';
import { setSessionCookies } from '@/lib/auth/cookies';
import { checkPassword } from '@/lib/auth/password';
import { createSession } from '@/lib/auth/session';
import { clientAddress } from '@/lib/auth/staff';

export type SignInState = { error?: 'wrong' | 'address'; staffId?: string };

export async function signIn(_: SignInState, form: FormData): Promise<SignInState> {
  const staffId = String(form.get('staffId') ?? '').trim().toUpperCase().slice(0, 32);
  const password = String(form.get('password') ?? '').slice(0, 200);
  const address = await clientAddress();
  const check = await checkPassword(staffId, password, address);
  if (!check.ok) return { error: check.reason, staffId };
  await setSessionCookies(await createSession(check.userId, address, staffId));
  redirect(check.mustChange ? '/change-password' : '/sign-in'); // /sign-in sends each role home
}

import { NextResponse } from 'next/server';

/**
 * Was meant for Fireblocks, which is not connected, and could not tell a real
 * call from anyone else's. Nothing is accepted here.
 */
export async function POST() {
  return NextResponse.json({ error: 'Not found.' }, { status: 404 });
}

import { auth, currentUser } from '@clerk/nextjs/server'
import { NextRequest, NextResponse } from 'next/server'
import { buildMetaPayload, parseMetaEvent, sendToMeta } from '@/lib/meta-capi'
import { NEW_ACCOUNT_MS } from '@/lib/ad-checkout'
import { prisma } from '@/lib/prisma'

export const runtime = 'nodejs'

/**
 * The server half of Meta ad measurement. Called only by trackMetaConversion, which checks
 * consent first: the visitor's answer lives in their browser and cannot be read from here.
 *
 * Always 204. It reports on something that already happened, so there is nothing for the page
 * to do about a refusal, and saying why would only help someone forging events.
 */
export async function POST(req: NextRequest) {
  const done = new NextResponse(null, { status: 204 })
  if (req.headers.get('sec-fetch-site') !== 'same-origin') return done
  const event = parseMetaEvent(await req.json().catch(() => null))
  if (!event || !(await reallyHappened(event.kind).catch(() => false))) return done

  await sendToMeta(buildMetaPayload(event, {
    ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim(),
    userAgent: req.headers.get('user-agent') ?? undefined,
    fbp: req.cookies.get('_fbp')?.value,
    fbc: req.cookies.get('_fbc')?.value,
  }))
  return done
}

/** An account or a sale is checked against our own records. A free check leaves none. */
async function reallyHappened(kind: string): Promise<boolean> {
  if (kind === 'free_tool') return true
  if (kind === 'signup') {
    const user = await currentUser()
    return !!user && Date.now() - user.createdAt < NEW_ACCOUNT_MS
  }
  const { userId: clerkId } = await auth()
  if (!clerkId) return false
  const sub = await prisma.subscription.findFirst({ where: { user: { clerkId } }, select: { status: true } })
  return sub?.status === 'ACTIVE'
}

/**
 * src/lib/stripe.ts
 * Stripe API helpers + webhook signature verification
 */

export interface StripeCheckoutSession {
  id: string;
  url: string;
  payment_status: string;
  status: string;
  subscription?: string;
  customer?: string;
  payment_intent?: string;
  amount_total?: number;
  metadata?: Record<string, string>;
}

interface StripeResponse<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
}

export async function stripeRequest<T = any>(
  secretKey: string,
  endpoint: string,
  method: 'GET' | 'POST' | 'DELETE' = 'GET',
  body?: Record<string, any>
): Promise<StripeResponse<T>> {
  if (!secretKey) {
    return { ok: false, status: 0, data: null, error: 'STRIPE_SECRET_KEY missing' };
  }

  const url = `https://api.stripe.com/v1${endpoint}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${secretKey}`,
    'Stripe-Version': '2024-11-20.acacia',
  };

  let bodyStr: string | undefined;
  if (body) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    bodyStr = encodeStripeForm(body);
  }

  try {
    const res = await fetch(url, {
      method,
      headers,
      body: bodyStr,
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data,
        error: data?.error?.message || `HTTP ${res.status}`,
      };
    }

    return { ok: true, status: res.status, data };
  } catch (e: any) {
    return { ok: false, status: 0, data: null, error: String(e) };
  }
}

/**
 * Encodes nested objects into Stripe's form format:
 *   { line_items: [{ price: 'x' }] } => "line_items[0][price]=x"
 */
function encodeStripeForm(obj: Record<string, any>, prefix = ''): string {
  const parts: string[] = [];
  for (const key of Object.keys(obj)) {
    const value = obj[key];
    if (value === undefined || value === null) continue;

    const k = prefix === '' ? key : `${prefix}[${key}]`;

    if (Array.isArray(value)) {
      value.forEach((v, i) => {
        if (v !== null && typeof v === 'object') {
          parts.push(encodeStripeForm(v, `${k}[${i}]`));
        } else if (v !== undefined && v !== null) {
          parts.push(`${encodeURIComponent(`${k}[${i}]`)}=${encodeURIComponent(String(v))}`);
        }
      });
    } else if (typeof value === 'object') {
      parts.push(encodeStripeForm(value, k));
    } else {
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.filter(Boolean).join('&');
}

/**
 * Verifies a Stripe webhook signature.
 * Stripe sends: Stripe-Signature: t=timestamp,v1=signature
 * Expected: HMAC-SHA256(timestamp + '.' + payload, webhook_secret)
 */
export async function verifyStripeWebhook(
  payload: string,
  signatureHeader: string,
  webhookSecret: string,
  toleranceSeconds = 300
): Promise<{ valid: boolean; reason?: string }> {
  if (!signatureHeader || !webhookSecret) {
    return { valid: false, reason: 'missing_header_or_secret' };
  }

  const parts: Record<string, string[]> = {};
  for (const pair of signatureHeader.split(',')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.substring(0, idx).trim();
    const val = pair.substring(idx + 1).trim();
    if (!parts[key]) parts[key] = [];
    parts[key].push(val);
  }

  const timestamp = parts['t']?.[0];
  const signatures = parts['v1'] || [];

  if (!timestamp || signatures.length === 0) {
    return { valid: false, reason: 'missing_timestamp_or_signature' };
  }

  const tsNum = parseInt(timestamp, 10);
  if (!Number.isFinite(tsNum)) {
    return { valid: false, reason: 'invalid_timestamp' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > toleranceSeconds) {
    return { valid: false, reason: 'timestamp_out_of_tolerance' };
  }

  const signingInput = `${timestamp}.${payload}`;

  let expectedSig: string;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(webhookSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sigBytes = await crypto.subtle.sign(
      'HMAC',
      key,
      new TextEncoder().encode(signingInput)
    );
    expectedSig = Array.from(new Uint8Array(sigBytes))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return { valid: false, reason: 'signing_failed' };
  }

  for (const sig of signatures) {
    if (timingSafeEqualHex(sig, expectedSig)) {
      return { valid: true };
    }
  }

  return { valid: false, reason: 'signature_mismatch' };
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/* ============================================================
   ✅ جديد: إلغاء اشتراك Stripe من طرف الخادم
   يُستدعى عند حذف حساب Pro/Business
   ============================================================ */
export async function cancelStripeSubscription(
  secretKey: string | undefined,
  stripeSubscriptionId: string | null
): Promise<{ ok: boolean; error?: string; skipped?: boolean; reason?: string }> {
  if (!secretKey || !secretKey.startsWith('sk_')) {
    return { ok: false, skipped: true, reason: 'stripe_not_configured' };
  }
  if (!stripeSubscriptionId) {
    return { ok: false, skipped: true, reason: 'no_subscription_id' };
  }

  try {
    const res = await stripeRequest(
      secretKey,
      `/subscriptions/${stripeSubscriptionId}`,
      'DELETE'
    );
    if (!res.ok) {
      return { ok: false, error: res.error || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: String(e) };
  }
}
/* ============================================================
   ✅ جديد: جدولة إلغاء اشتراك Stripe في نهاية الفترة المدفوعة
   (بدون هذا يستمر خصم المال من العميل رغم "إلغاء" الاشتراك محلياً)
   ============================================================ */
export async function scheduleStripeCancellation(
  secretKey: string | undefined,
  stripeSubscriptionId: string | null
): Promise<{ ok: boolean; error?: string; skipped?: boolean; reason?: string }> {
  if (!secretKey || !secretKey.startsWith('sk_')) {
    return { ok: false, skipped: true, reason: 'stripe_not_configured' };
  }
  if (!stripeSubscriptionId || !/^sub_[A-Za-z0-9]+$/.test(stripeSubscriptionId)) {
    return { ok: false, skipped: true, reason: 'no_subscription_id' };
  }
  try {
    const res = await stripeRequest(
      secretKey,
      `/subscriptions/${stripeSubscriptionId}`,
      'POST',
      { cancel_at_period_end: 'true' }
    );
    if (!res.ok) return { ok: false, error: res.error || `HTTP ${res.status}` };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: String(e) };
  }
}

/* ============================================================
   استرداد آخر دفعة لاشتراك Stripe (يُستخدم ضمن سياسة الاسترداد خلال 7 أيام)
   ============================================================ */
export async function refundLatestSubscriptionPayment(
  secretKey: string | undefined,
  stripeSubscriptionId: string | null
): Promise<{ ok: boolean; error?: string; skipped?: boolean; reason?: string; refundId?: string }> {
  if (!secretKey || !secretKey.startsWith('sk_')) {
    return { ok: false, skipped: true, reason: 'stripe_not_configured' };
  }
  if (!stripeSubscriptionId || !/^sub_[A-Za-z0-9]+$/.test(stripeSubscriptionId)) {
    return { ok: false, skipped: true, reason: 'no_subscription_id' };
  }
  try {
    const sub = await stripeRequest<any>(
      secretKey,
      `/subscriptions/${stripeSubscriptionId}?expand[]=latest_invoice`,
      'GET'
    );
    if (!sub.ok || !sub.data) return { ok: false, error: sub.error || 'subscription_fetch_failed' };

    const invoice = sub.data.latest_invoice;
    const paymentIntent =
      invoice && typeof invoice === 'object'
        ? (typeof invoice.payment_intent === 'string' ? invoice.payment_intent : invoice.payment_intent && invoice.payment_intent.id)
        : null;
    if (!paymentIntent) return { ok: false, error: 'no_payment_intent' };

    const refund = await stripeRequest<any>(secretKey, '/refunds', 'POST', {
      payment_intent: paymentIntent,
      reason: 'requested_by_customer',
    });
    if (!refund.ok) return { ok: false, error: refund.error || 'refund_failed' };
    return { ok: true, refundId: refund.data && refund.data.id };
  } catch (e: any) {
    return { ok: false, error: String(e) };
  }
}
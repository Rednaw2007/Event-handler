const apiBase = process.env.MPESA_ENV === 'production'
  ? 'https://api.safaricom.co.ke'
  : 'https://sandbox.safaricom.co.ke';

function getCallbackUrl() {
  const configuredUrl = process.env.MPESA_CALLBACK_URL?.trim();
  if (configuredUrl) return configuredUrl;

  const renderUrl = process.env.RENDER_EXTERNAL_URL?.replace(/\/+$/, '');
  return renderUrl ? `${renderUrl}/api/mpesa/callback` : '';
}

export function isDarajaConfigured() {
  return Boolean(
    process.env.MPESA_CONSUMER_KEY &&
    process.env.MPESA_CONSUMER_SECRET &&
    process.env.MPESA_PASSKEY &&
    getCallbackUrl(),
  );
}

async function getAccessToken() {
  const credentials = Buffer.from(
    `${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`,
  ).toString('base64');
  const response = await fetch(`${apiBase}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${credentials}` },
  });
  const body = await response.json();
  if (!response.ok || !body.access_token) {
    throw new Error(body.errorMessage || 'Could not obtain a Daraja access token');
  }
  return body.access_token;
}

export async function sendStkPush({ phone, amount, accountReference }) {
  const token = await getAccessToken();
  const shortcode = process.env.MPESA_SHORTCODE || '174379';
  const timestamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const password = Buffer.from(
    `${shortcode}${process.env.MPESA_PASSKEY}${timestamp}`,
  ).toString('base64');
  const response = await fetch(`${apiBase}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: process.env.MPESA_TRANSACTION_TYPE || 'CustomerPayBillOnline',
      Amount: Math.max(1, Math.round(amount)),
      PartyA: phone,
      PartyB: shortcode,
      PhoneNumber: phone,
      CallBackURL: getCallbackUrl(),
      AccountReference: accountReference.slice(0, 12),
      TransactionDesc: 'TapFlow payment',
    }),
  });
  const body = await response.json();
  if (!response.ok || !body.CheckoutRequestID) {
    throw new Error(body.errorMessage || body.ResponseDescription || 'Daraja rejected the STK request');
  }
  return body;
}

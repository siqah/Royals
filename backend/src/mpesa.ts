import crypto from 'crypto';
import type { AppConfig } from './config';
import { pool } from './db';
import { HttpError } from './errors';
import { normalizeKePhone, roundMoney } from './kenya';

function mockCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 10; i += 1) code += alphabet[crypto.randomInt(alphabet.length)];
  return code;
}

export async function startStkPush(config: AppConfig, cashierId: number, phoneInput: string, amountInput: number) {
  const phone = normalizeKePhone(phoneInput);
  if (!phone) throw new HttpError(400, 'Enter a Kenyan M-PESA number');
  const amount = roundMoney(amountInput);
  if (!(amount > 0)) throw new HttpError(400, 'Enter the M-PESA amount');

  if (config.mpesaMock) {
    const checkoutRequestId = `ws_CO_MOCK_${crypto.randomBytes(8).toString('hex')}`;
    const code = mockCode();
    await pool.query(
      `INSERT INTO pos_stk_requests (checkout_request_id, cashier_id, phone, amount, status, mpesa_code, result_desc)
       VALUES ($1, $2, $3, $4, 'success', $5, 'Mock STK accepted')`,
      [checkoutRequestId, cashierId, phone, amount, code],
    );
    return { checkoutRequestId, status: 'success' as const, mpesaCode: code, phone, amount, mock: true };
  }

  if (!config.mpesaConsumerKey || !config.mpesaConsumerSecret || !config.mpesaShortcode || !config.mpesaPasskey || !config.mpesaCallbackUrl || !config.mpesaCallbackSecret) {
    throw new HttpError(503, 'M-PESA STK is not configured. Record the M-PESA code from the customer phone.');
  }

  const auth = Buffer.from(`${config.mpesaConsumerKey}:${config.mpesaConsumerSecret}`).toString('base64');
  const tokenResponse = await fetch(`${config.mpesaBaseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${auth}` },
  });
  const tokenBody = (await tokenResponse.json().catch(() => null)) as { access_token?: string } | null;
  if (!tokenResponse.ok || !tokenBody?.access_token) throw new HttpError(502, 'M-PESA could not start');

  const timestamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const password = Buffer.from(`${config.mpesaShortcode}${config.mpesaPasskey}${timestamp}`).toString('base64');
  const callback = config.mpesaCallbackSecret
    ? `${config.mpesaCallbackUrl}${config.mpesaCallbackUrl.includes('?') ? '&' : '?'}secret=${encodeURIComponent(config.mpesaCallbackSecret)}`
    : config.mpesaCallbackUrl;
  const stkResponse = await fetch(`${config.mpesaBaseUrl}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenBody.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      BusinessShortCode: config.mpesaShortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: 'CustomerPayBillOnline',
      Amount: Math.round(amount),
      PartyA: phone,
      PartyB: config.mpesaShortcode,
      PhoneNumber: phone,
      CallBackURL: callback,
      AccountReference: 'GRENEL',
      TransactionDesc: 'Grenel Boutique till sale',
    }),
  });
  const stkBody = (await stkResponse.json().catch(() => null)) as {
    CheckoutRequestID?: string;
    ResponseCode?: string;
    ResponseDescription?: string;
  } | null;
  if (!stkResponse.ok || stkBody?.ResponseCode !== '0' || !stkBody.CheckoutRequestID) {
    throw new HttpError(502, stkBody?.ResponseDescription || 'M-PESA STK was not accepted');
  }
  await pool.query(
    `INSERT INTO pos_stk_requests (checkout_request_id, cashier_id, phone, amount, status, result_desc)
     VALUES ($1, $2, $3, $4, 'pending', $5)`,
    [stkBody.CheckoutRequestID, cashierId, phone, amount, stkBody.ResponseDescription || 'STK sent'],
  );
  return {
    checkoutRequestId: stkBody.CheckoutRequestID,
    status: 'pending' as const,
    mpesaCode: null,
    phone,
    amount,
    mock: false,
  };
}

export async function stkStatus(checkoutRequestId: string, cashierId: number) {
  const row = await pool.query(
    `SELECT checkout_request_id, phone, amount, status, mpesa_code, result_desc
     FROM pos_stk_requests WHERE checkout_request_id = $1 AND cashier_id = $2`,
    [checkoutRequestId, cashierId],
  );
  if (!row.rowCount) throw new HttpError(404, 'STK request not found');
  const item = row.rows[0];
  return {
    checkoutRequestId: item.checkout_request_id,
    phone: item.phone,
    amount: Number(item.amount),
    status: item.status as 'pending' | 'success' | 'failed',
    mpesaCode: item.mpesa_code as string | null,
    resultDesc: item.result_desc as string | null,
  };
}

function callbackSecretMatches(provided: string | undefined, expected: string) {
  if (!expected || !provided) return false;
  const left = crypto.createHash('sha256').update(provided).digest();
  const right = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(left, right);
}

export async function applyStkCallback(config: AppConfig, secret: string | undefined, body: unknown) {
  if (!callbackSecretMatches(secret, config.mpesaCallbackSecret)) {
    throw new HttpError(401, 'Invalid M-PESA callback');
  }
  const callback = (body as { Body?: { stkCallback?: Record<string, unknown> } })?.Body?.stkCallback;
  const checkoutRequestId = typeof callback?.CheckoutRequestID === 'string' ? callback.CheckoutRequestID : '';
  if (!checkoutRequestId) throw new HttpError(400, 'Missing CheckoutRequestID');
  const resultCode = Number(callback?.ResultCode);
  const resultDesc = typeof callback?.ResultDesc === 'string' ? callback.ResultDesc : '';
  let mpesaCode: string | null = null;
  const items = (callback?.CallbackMetadata as { Item?: Array<{ Name?: string; Value?: string | number }> } | undefined)?.Item || [];
  for (const item of items) {
    if (item.Name === 'MpesaReceiptNumber' && item.Value) mpesaCode = String(item.Value).toUpperCase();
  }
  const status = resultCode === 0 && mpesaCode ? 'success' : 'failed';
  const updated = await pool.query(
    `UPDATE pos_stk_requests
     SET status = $1, mpesa_code = $2, result_desc = $3, updated_at = now()
     WHERE checkout_request_id = $4 AND status = 'pending'
     RETURNING id`,
    [status, mpesaCode, resultDesc, checkoutRequestId],
  );
  if (!updated.rowCount) throw new HttpError(404, 'STK request not found');
  return { ok: true };
}

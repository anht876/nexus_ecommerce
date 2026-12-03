# PayOS sandbox and local webhook testing

## Sandbox credentials

Commerce already supports PayOS, but the repository does not contain a PayOS
sandbox merchant key. Obtain the sandbox `Client ID`, `API Key`, and
`Checksum Key` from the PayOS merchant dashboard and configure them only in the
backend's local `.env`:

```dotenv
PAYMENT_PROVIDER=payos
PAYOS_CLIENT_ID=<sandbox-client-id>
PAYOS_API_KEY=<sandbox-api-key>
PAYOS_CHECKSUM_KEY=<sandbox-checksum-key>
PAYOS_BASE_URL=https://api-merchant.payos.vn
PAYOS_RETURN_URL=http://localhost:3001/?view=checkout
PAYOS_CANCEL_URL=http://localhost:3001/?view=checkout
```

The frontend does not need the sandbox API key or checksum key. It uses the
payment URL returned by Commerce. Do not commit credentials or put them in
frontend environment variables; provide credentials to the backend owner
through the team's approved secret-sharing channel.

## Expose the local webhook

PayOS must be able to reach the webhook over HTTPS. Start the Commerce service
and API Gateway, then expose the local Gateway with an approved HTTPS tunnel
(for example, a team-managed Cloudflare Tunnel or ngrok endpoint). Register
this URL as the PayOS webhook URL:

```text
https://<your-tunnel-host>/api/v1/payments/webhooks/payos
```

When calling Commerce directly instead of through the Gateway, use the public
HTTPS tunnel URL mapped to the Commerce port and append
`/payments/webhooks/payos`. Do not send the webhook from browser code: PayOS
calls the public endpoint, and Commerce validates the signed body with
`PAYOS_CHECKSUM_KEY`.

## Test the checkout and wallet flows

1. Apply the Commerce migrations with `npm run commerce:migrate`.
2. Start the backend with the PayOS sandbox variables above.
3. Configure the sandbox webhook URL in PayOS and confirm the tunnel forwards
   requests to the local Gateway.
4. Sign in through the frontend, select the desired cart items, and submit
   checkout. Confirm that Commerce returns a PayOS checkout URL and that the
   browser is redirected to it.
5. Complete a sandbox payment. PayOS sends the signed webhook; verify in
   Commerce logs/database that the payment is marked successful, only the
   checked-out cart lines are removed, and the order status is `PAID`.
6. To test wallet top-up, call `POST /wallet/top-up-intents` with a unique
   `Idempotency-Key` and `{ "amount": "100000" }`, follow its payment URL, and
   confirm `GET /me/wallet` changes only after the verified success webhook.

For safe retries, repeat a request with the same idempotency key and payload.
Use a new key for a new quote, payment attempt, or top-up amount.

const crypto = require('crypto');
const http = require('http');

const secret = '12345678901234567890123456789012';
const timestamp = Math.floor(Date.now() / 1000).toString();

const payload = JSON.stringify({
  eventId: 'evt-' + Date.now(),
  kind: 'PAYMENT',
  eventType: 'payment.succeeded',
  paymentReference: 'mock_pay_' + Date.now(),
  orderId: '00000000-0000-4000-8000-000000000006',
  amount: '125000',
  currencyCode: 'VND',
  status: 'SUCCEEDED'
});

const signature = 'sha256=' + crypto.createHmac('sha256', secret).update(timestamp + '.' + payload).digest('hex');

const req = http.request({
  hostname: 'localhost',
  port: 3000,
  path: '/api/v1/payments/webhooks/mock',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    'X-Payment-Timestamp': timestamp,
    'X-Payment-Signature': signature
  }
}, (res) => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => {
    console.log('STATUS:', res.statusCode);
    console.log('BODY:', body);
  });
});

req.on('error', (err) => console.error('ERROR:', err));
req.write(payload);
req.end();


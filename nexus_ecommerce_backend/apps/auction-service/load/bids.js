import http from 'k6/http';
import exec from 'k6/execution';
import { check } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

http.setResponseCallback(http.expectedStatuses(201, 422));

const required = [
  'AUCTION_BASE_URL',
  'AUCTION_BID_TOKEN',
  'AUCTION_SINGLE_ID',
  'AUCTION_BID_AMOUNT',
  'BID_P95_MS',
  'BID_P99_MS',
];
for (const name of required) {
  if (!__ENV[name]) throw new Error(`${name} is required`);
}

const p95 = Number(__ENV.BID_P95_MS);
const p99 = Number(__ENV.BID_P99_MS);
if (!Number.isFinite(p95) || !Number.isFinite(p99) || p95 <= 0 || p99 < p95) {
  throw new Error(
    'BID_P95_MS and BID_P99_MS must be positive, with p99 >= p95',
  );
}

const auctionIds = JSON.parse(open('/data/auction-ids.json'));
if (auctionIds.length < 3000) {
  throw new Error('AUCTION_MULTI_IDS must contain at least 3000 auction IDs');
}

const multiBidLatency = new Trend('multi_bid_latency', true);
const multiBidErrors = new Rate('multi_bid_errors');
const acceptedBids = new Counter('accepted_bids');
const singleBidLatency = new Trend('single_bid_latency', true);
const singleUnexpectedErrors = new Rate('single_unexpected_errors');

export const options = {
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  scenarios: {
    single_auction_contention: {
      executor: 'constant-arrival-rate',
      rate: 100,
      timeUnit: '1s',
      duration: '60s',
      preAllocatedVUs: 100,
      maxVUs: 300,
      exec: 'singleAuction',
    },
    multiple_auctions_throughput: {
      executor: 'constant-arrival-rate',
      rate: 50,
      timeUnit: '1s',
      startTime: '65s',
      duration: '60s',
      preAllocatedVUs: 60,
      maxVUs: 200,
      exec: 'multipleAuctions',
    },
  },
  thresholds: {
    multi_bid_latency: [`p(95)<${p95}`, `p(99)<${p99}`],
    multi_bid_errors: ['rate<0.01'],
    accepted_bids: ['count>=3000'],
    single_bid_latency: [`p(95)<${p95}`, `p(99)<${p99}`],
    single_unexpected_errors: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

function placeBid(auctionId, idempotencyKey) {
  return http.post(
    `${__ENV.AUCTION_BASE_URL}/auctions/${auctionId}/bids`,
    JSON.stringify({ amount: __ENV.AUCTION_BID_AMOUNT }),
    {
      headers: {
        Authorization: `Bearer ${__ENV.AUCTION_BID_TOKEN}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      timeout: '10s',
    },
  );
}

export function singleAuction() {
  const response = placeBid(
    __ENV.AUCTION_SINGLE_ID,
    `neb70-single-${__VU}-${__ITER}`,
  );
  singleBidLatency.add(response.timings.duration);
  const valid = response.status === 201 || response.status === 422;
  singleUnexpectedErrors.add(!valid);
  check(response, {
    'single auction accepts a bid or rejects a stale concurrent bid': (r) =>
      valid,
  });
}

export function multipleAuctions() {
  const id = auctionIds[exec.scenario.iterationInTest % auctionIds.length];
  const response = placeBid(id, `neb70-multi-${id}`);
  multiBidLatency.add(response.timings.duration);
  const accepted = response.status === 201;
  multiBidErrors.add(!accepted);
  if (accepted) acceptedBids.add(1);
  check(response, { 'unique auction bid is accepted': () => accepted });
}

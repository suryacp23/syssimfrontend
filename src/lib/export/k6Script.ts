import { ExportInput } from './types';

export function generateK6Script(input: ExportInput): string {
  const vus = Math.max(1, Math.min(1000, input.virtualUsers));
  const iterations = Math.max(1, input.requestsPerVu);
  const pattern = input.trafficPattern.type;

  const optionsBlock =
    pattern === 'rampUp'
      ? `export const options = {
  stages: [
    { duration: '10s', target: ${Math.max(1, Math.ceil(vus * 0.25))} },
    { duration: '20s', target: ${vus} },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<500', 'p(99)<1200'],
    http_req_failed: ['rate<0.05'],
  },
};`
      : pattern === 'spike'
        ? `export const options = {
  stages: [
    { duration: '5s', target: ${Math.max(1, Math.ceil(vus * 0.1))} },
    { duration: '5s', target: ${vus} },
    { duration: '10s', target: ${vus} },
    { duration: '5s', target: ${Math.max(1, Math.ceil(vus * 0.1))} },
  ],
  thresholds: {
    http_req_duration: ['p(95)<800', 'p(99)<1500'],
    http_req_failed: ['rate<0.10'],
  },
};`
        : pattern === 'wave'
          ? `export const options = {
  stages: [
    { duration: '10s', target: ${Math.max(1, Math.ceil(vus * 0.3))} },
    { duration: '10s', target: ${vus} },
    { duration: '10s', target: ${Math.max(1, Math.ceil(vus * 0.3))} },
    { duration: '10s', target: ${vus} },
    { duration: '5s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<600', 'p(99)<1200'],
    http_req_failed: ['rate<0.05'],
  },
};`
          : `export const options = {
  vus: ${vus},
  iterations: ${vus * iterations},
  thresholds: {
    http_req_duration: ['p(95)<500', 'p(99)<1200'],
    http_req_failed: ['rate<0.05'],
  },
};`;

  return `// Run against Docker Compose or Kind Ingress:
//   k6 run -e BASE_URL=http://localhost:8080 k6-loadtest.js
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';

${optionsBlock}

export default function () {
  const res = http.get(\`\${BASE_URL}/\`);
  check(res, {
    'status is 200': (r) => r.status === 200,
    'latency < 1000ms': (r) => r.timings.duration < 1000,
  });
  sleep(0.05);
}
`;
}

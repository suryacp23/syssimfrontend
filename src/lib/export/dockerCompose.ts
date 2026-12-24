import { SystemNode } from '@/store/canvasStore';
import {
  ExportInput,
  PINNED_IMAGES,
  RESOURCE_BY_SIZE,
  buildServiceNameMap,
  findEntryNode,
  getInstanceSize,
  getOutgoingTargets,
  getProcessingTimeMs,
  indentLines,
} from './types';

const MOCK_API_SCRIPT = `const http = require('node:http');
const net = require('node:net');

const port = Number(process.env.PORT || 8080);
const serviceName = process.env.SERVICE_NAME || 'api';
const delayMs = Number(process.env.PROCESSING_TIME_MS || 20);
const errorRate = Number(process.env.ERROR_RATE || 0);
const downstreamUrls = (process.env.DOWNSTREAM_URLS || '')
  .split(',')
  .map((u) => u.trim())
  .filter(Boolean);

function probeTcp(host, targetPort, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port: targetPort });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

async function callDownstream(urlStr) {
  if (urlStr.startsWith('http://') || urlStr.startsWith('https://')) {
    const res = await fetch(urlStr, { signal: AbortSignal.timeout(2000) });
    return { target: urlStr, ok: res.ok, status: res.status };
  }
  const [host, rawPort] = urlStr.split(':');
  const ok = await probeTcp(host, Number(rawPort || 80));
  return { target: urlStr, ok, status: ok ? 200 : 503 };
}

const server = http.createServer(async (req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', service: serviceName }));
    return;
  }

  const reqStart = Date.now();
  await new Promise((r) => setTimeout(r, delayMs));
  if (Math.random() < errorRate) {
    console.log(\`[\${new Date().toISOString()}] \${req.method} \${req.url} -> 503 (\${Date.now() - reqStart}ms) simulated_failure\`);
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'simulated_failure', service: serviceName }));
    return;
  }

  const results = [];
  for (const url of downstreamUrls) {
    try {
      results.push(await callDownstream(url));
    } catch (err) {
      results.push({ target: url, ok: false, error: String(err.message || err) });
    }
  }

  const failed = results.some((r) => !r.ok);
  const status = failed ? 502 : 200;
  const summary = results.map((r) => \`\${r.target}:\${r.status || 'ERR'}\`).join(',');
  console.log(\`[\${new Date().toISOString()}] \${req.method} \${req.url} -> \${status} (\${Date.now() - reqStart}ms)\${summary ? \` downstream=[\${summary}]\` : ''}\`);
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ service: serviceName, delayMs, downstream: results }));
});

server.listen(port, '0.0.0.0', () => {
  console.log(\`\${serviceName} listening on :\${port} (delay=\${delayMs}ms)\`);
});`;

export function getMockApiScript(): string {
  return MOCK_API_SCRIPT;
}

function buildDownstreamEnv(
  node: SystemNode,
  input: ExportInput,
  nameMap: Map<string, string>
): string {
  const byId = new Map(input.nodes.map((n) => [n.id, n]));
  const targets = getOutgoingTargets(node.id, input.edges);
  const endpoints: string[] = [];

  for (const tid of targets) {
    const target = byId.get(tid);
    const svc = nameMap.get(tid);
    if (!target || !svc) continue;
    switch (target.data?.type) {
      case 'api':
        endpoints.push(`http://${svc}:8080/`);
        break;
      case 'loadBalancer':
      case 'cdn':
        endpoints.push(`http://${svc}:80/`);
        break;
      case 'redis':
        endpoints.push(`${svc}:6379`);
        break;
      case 'database':
        endpoints.push(`${svc}:5432`);
        break;
      case 'queue':
        endpoints.push(`${svc}:5672`);
        break;
      case 'kafka':
        endpoints.push(`${svc}:9092`);
        break;
      default:
        break;
    }
  }
  return endpoints.join(',');
}

export function generateNginxConfigs(input: ExportInput): Record<string, string> {
  const nameMap = buildServiceNameMap(input.nodes);
  const byId = new Map(input.nodes.map((n) => [n.id, n]));
  const proxyNodes = input.nodes.filter(
    (n) => n.data?.type === 'loadBalancer' || n.data?.type === 'cdn'
  );

  const configs: Record<string, string> = {};
  for (const proxy of proxyNodes) {
    const svcName = nameMap.get(proxy.id) ?? 'proxy';
    const isCdn = proxy.data?.type === 'cdn';
    const upstreamName = `${svcName.replace(/-/g, '_')}_upstream`;
    const targets = getOutgoingTargets(proxy.id, input.edges)
      .map((tid) => byId.get(tid))
      .filter((n): n is SystemNode => Boolean(n));

    const lines: string[] = ['events {', '  worker_connections 1024;', '}', '', 'http {'];
    if (isCdn) {
      lines.push(
        '  proxy_cache_path /tmp/nginx_cache levels=1:2 keys_zone=edge_cache:10m max_size=128m inactive=60s use_temp_path=off;',
        ''
      );
    }

    lines.push(`  upstream ${upstreamName} {`);
    if (!isCdn && input.loadBalancerAlgo === 'leastConnections') {
      lines.push('    least_conn;');
    }
    if (targets.length === 0) {
      lines.push('    server 127.0.0.1:8080;');
    } else {
      for (const t of targets) {
        const tName = nameMap.get(t.id) ?? 'api';
        const port = t.data?.type === 'loadBalancer' || t.data?.type === 'cdn' ? 80 : 8080;
        const weight =
          !isCdn && input.loadBalancerAlgo === 'weightedRoundRobin'
            ? ` weight=${RESOURCE_BY_SIZE[getInstanceSize(t)].weight}`
            : '';
        lines.push(`    server ${tName}:${port}${weight};`);
      }
    }
    lines.push(
      '  }',
      '',
      '  server {',
      '    listen 80;',
      '    location /health {',
      '      return 200 "ok";',
      '    }',
      '    location / {'
    );

    if (isCdn) {
      lines.push(
        '      proxy_cache edge_cache;',
        '      proxy_cache_valid 200 10s;',
        '      add_header X-Cache-Status $upstream_cache_status;'
      );
    }

    lines.push(
      `      proxy_pass http://${upstreamName};`,
      '      proxy_set_header Host $host;',
      '      proxy_set_header X-Real-IP $remote_addr;',
      '      proxy_connect_timeout 2s;',
      '      proxy_read_timeout 10s;',
      '    }',
      '  }',
      '}'
    );

    configs[`nginx-${svcName}.conf`] = lines.join('\n');
  }

  return configs;
}

export function generateNginxConfig(input: ExportInput): string {
  const configs = generateNginxConfigs(input);
  const entries = Object.entries(configs);
  if (entries.length === 0) {
    return `# No loadBalancer or cdn nodes found in this diagram.
events {}
http {
  server {
    listen 80;
    location /health {
      return 200 "ok";
    }
  }
}`;
  }
  return entries.map(([file, content]) => `# --- ${file} ---\n${content}`).join('\n\n');
}

export function generateDockerCompose(input: ExportInput): string {
  const nameMap = buildServiceNameMap(input.nodes);
  const entry = findEntryNode(input.nodes, input.edges);
  const errorRate = Math.max(0, Math.min(1, input.failureConfig.packetLoss / 100));
  const extraDelay = input.failureConfig.networkDelay + (input.failureConfig.cpuOverload ? 150 : 0);

  const lines: string[] = [
    '# Generated from System Design Simulator.',
    '# Copy .env.example to .env before running: docker compose up -d',
    'services:',
  ];

  let hasDbVolume = false;

  for (const node of input.nodes) {
    const type = node.data?.type;
    if (type === 'client') continue;

    const svcName = nameMap.get(node.id) ?? 'svc';
    const size = getInstanceSize(node);
    const res = RESOURCE_BY_SIZE[size];
    const replicas = Math.max(1, input.nodeReplicas[node.id] ?? 1);
    const delayMs = getProcessingTimeMs(node) + extraDelay;
    const isEntry = entry?.id === node.id;

    lines.push(`  ${svcName}:`);

    if (type === 'database') {
      hasDbVolume = true;
      lines.push(
        `    image: ${PINNED_IMAGES.postgres}`,
        '    environment:',
        '      POSTGRES_USER: ${POSTGRES_USER:-sim_user}',
        '      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in .env}',
        '      POSTGRES_DB: ${POSTGRES_DB:-sim_db}',
        '    healthcheck:',
        '      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER:-sim_user} -d $${POSTGRES_DB:-sim_db}"]',
        '      interval: 10s',
        '      timeout: 5s',
        '      retries: 5',
        '    volumes:',
        `      - ${svcName}_data:/var/lib/postgresql/data`
      );
    } else if (type === 'redis') {
      const memLimit = Math.max(64, Math.floor(res.memoryMb * 0.75));
      lines.push(
        `    image: ${PINNED_IMAGES.redis}`,
        `    command: ["redis-server", "--maxmemory", "${memLimit}mb", "--maxmemory-policy", "allkeys-lru"]`,
        '    healthcheck:',
        '      test: ["CMD", "redis-cli", "ping"]',
        '      interval: 10s',
        '      timeout: 3s',
        '      retries: 5'
      );
    } else if (type === 'queue') {
      lines.push(
        `    image: ${PINNED_IMAGES.rabbitmq}`,
        '    environment:',
        '      RABBITMQ_DEFAULT_USER: ${RABBITMQ_USER:-sim_queue}',
        '      RABBITMQ_DEFAULT_PASS: ${RABBITMQ_PASS:?Set RABBITMQ_PASS in .env}',
        '    healthcheck:',
        '      test: ["CMD", "rabbitmq-diagnostics", "-q", "ping"]',
        '      interval: 15s',
        '      timeout: 5s',
        '      retries: 5'
      );
    } else if (type === 'kafka') {
      lines.push(
        `    image: ${PINNED_IMAGES.kafka}`,
        '    environment:',
        '      KAFKA_NODE_ID: 1',
        '      KAFKA_PROCESS_ROLES: broker,controller',
        '      KAFKA_LISTENERS: PLAINTEXT://:9092,CONTROLLER://:9093',
        `      KAFKA_ADVERTISED_LISTENERS: PLAINTEXT://${svcName}:9092`,
        '      KAFKA_CONTROLLER_LISTENER_NAMES: CONTROLLER',
        '      KAFKA_LISTENER_SECURITY_PROTOCOL_MAP: CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT',
        `      KAFKA_CONTROLLER_QUORUM_VOTERS: 1@${svcName}:9093`,
        '      KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: 1'
      );
    } else if (type === 'loadBalancer' || type === 'cdn') {
      lines.push(
        `    image: ${PINNED_IMAGES.nginx}`,
        '    volumes:',
        `      - ./nginx-${svcName}.conf:/etc/nginx/nginx.conf:ro`
      );
      if (isEntry) {
        lines.push('    ports:', '      - "8080:80"');
      }
    } else {
      const downstream = buildDownstreamEnv(node, input, nameMap);
      lines.push(
        `    image: ${PINNED_IMAGES.node}`,
        '    command: ["node", "-e", process.env.MOCK_API_SCRIPT || ""]',
        '    environment:',
        `      SERVICE_NAME: ${svcName}`,
        `      PROCESSING_TIME_MS: "${delayMs}"`,
        `      ERROR_RATE: "${errorRate.toFixed(2)}"`,
        `      DOWNSTREAM_URLS: "${downstream}"`,
        '      PORT: "8080"',
        '    volumes:',
        '      - ./mock-api.js:/app/mock-api.js:ro',
        '    working_dir: /app',
        '    entrypoint: ["node", "/app/mock-api.js"]',
        '    healthcheck:',
        '      test: ["CMD", "node", "-e", "fetch(\'http://127.0.0.1:8080/health\').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]',
        '      interval: 10s',
        '      timeout: 3s',
        '      retries: 5'
      );
      if (isEntry) {
        lines.push('    ports:', '      - "8080:8080"');
      }
    }

    lines.push(
      '    deploy:',
      `      replicas: ${replicas}`,
      '      resources:',
      '        limits:',
      `          cpus: "${res.cpus}"`,
      `          memory: ${res.memoryMb}M`,
      '    networks:',
      '      - sim-net',
      ''
    );
  }

  // Replace the inline command line on API nodes cleanly by stripping it so entrypoint runs mock-api.js.
  const sanitized = lines.filter((l) => !l.includes('process.env.MOCK_API_SCRIPT'));

  sanitized.push(
    'networks:',
    '  sim-net:',
    '    driver: bridge'
  );

  if (hasDbVolume) {
    sanitized.push('', 'volumes:');
    for (const node of input.nodes) {
      if (node.data?.type === 'database') {
        const svcName = nameMap.get(node.id) ?? 'db';
        sanitized.push(`  ${svcName}_data:`);
      }
    }
  }

  return sanitized.join('\n');
}

export function generateEnvExample(): string {
  return [
    '# Copy to .env and fill in strong local passwords before running docker compose up',
    'POSTGRES_USER=sim_user',
    'POSTGRES_PASSWORD=replace-with-strong-password',
    'POSTGRES_DB=sim_db',
    'RABBITMQ_USER=sim_queue',
    'RABBITMQ_PASS=replace-with-strong-password',
  ].join('\n');
}

export { indentLines };

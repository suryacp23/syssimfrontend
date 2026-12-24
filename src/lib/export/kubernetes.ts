import { SystemNode } from '@/store/canvasStore';
import {
  ExportInput,
  PINNED_IMAGES,
  RESOURCE_BY_SIZE,
  buildServiceNameMap,
  defaultPortForType,
  findEntryNode,
  getInstanceSize,
  getOutgoingTargets,
  getProcessingTimeMs,
  indentLines,
  toDnsName,
} from './types';
import { generateNginxConfigs, getMockApiScript } from './dockerCompose';

function buildDownstreamList(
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
    const type = target.data?.type ?? 'api';
    const port = defaultPortForType(type);
    if (type === 'api' || type === 'loadBalancer' || type === 'cdn') {
      endpoints.push(`http://${svc}:${port}/`);
    } else {
      endpoints.push(`${svc}:${port}`);
    }
  }
  return endpoints.join(',');
}

export function generateKindClusterConfig(input: ExportInput): string {
  const clusterName = toDnsName(input.projectName, 'sysdesign-sim');
  return [
    '# Create local multi-node Kubernetes cluster:',
    '#   kind create cluster --config kind-cluster.yaml',
    '#   kubectl apply -f k8s-manifests.yaml',
    'kind: Cluster',
    'apiVersion: kind.x-k8s.io/v1alpha4',
    `name: ${clusterName}`,
    'nodes:',
    '  - role: control-plane',
    '    kubeadmConfigPatches:',
    '      - |',
    '        kind: InitConfiguration',
    '        nodeRegistration:',
    '          kubeletExtraArgs:',
    '            node-labels: "ingress-ready=true"',
    '    extraPortMappings:',
    '      - containerPort: 80',
    '        hostPort: 8080',
    '        protocol: TCP',
    '      - containerPort: 443',
    '        hostPort: 8443',
    '        protocol: TCP',
    '  - role: worker',
    '  - role: worker',
  ].join('\n');
}

export function generateKubernetesManifests(input: ExportInput): string {
  const namespace = toDnsName(input.projectName, 'sysdesign-sim');
  const nameMap = buildServiceNameMap(input.nodes);
  const entry = findEntryNode(input.nodes, input.edges);
  const errorRate = Math.max(0, Math.min(1, input.failureConfig.packetLoss / 100));
  const extraDelay = input.failureConfig.networkDelay + (input.failureConfig.cpuOverload ? 150 : 0);
  const docs: string[] = [];

  docs.push(
    [
      '# Generated from System Design Simulator.',
      '# Apply to a cluster (e.g. kind / minikube / k3s): kubectl apply -f k8s-manifests.yaml',
      'apiVersion: v1',
      'kind: Namespace',
      'metadata:',
      `  name: ${namespace}`,
    ].join('\n')
  );

  // NetworkPolicy baseline: restrict ingress to pods inside the simulation namespace
  docs.push(
    [
      'apiVersion: networking.k8s.io/v1',
      'kind: NetworkPolicy',
      'metadata:',
      '  name: allow-same-namespace',
      `  namespace: ${namespace}`,
      'spec:',
      '  podSelector: {}',
      '  policyTypes:',
      '    - Ingress',
      '  ingress:',
      '    - from:',
      '        - podSelector: {}',
    ].join('\n')
  );

  // Shared Secret placeholder for DB/queue credentials
  docs.push(
    [
      'apiVersion: v1',
      'kind: Secret',
      'metadata:',
      '  name: sim-secrets',
      `  namespace: ${namespace}`,
      'type: Opaque',
      'stringData:',
      '  POSTGRES_USER: "sim_user"',
      '  POSTGRES_PASSWORD: "REPLACE_WITH_STRONG_PASSWORD"',
      '  POSTGRES_DB: "sim_db"',
      '  RABBITMQ_DEFAULT_USER: "sim_queue"',
      '  RABBITMQ_DEFAULT_PASS: "REPLACE_WITH_STRONG_PASSWORD"',
    ].join('\n')
  );

  // ConfigMap containing inline mock API server script
  docs.push(
    [
      'apiVersion: v1',
      'kind: ConfigMap',
      'metadata:',
      '  name: sim-api-script',
      `  namespace: ${namespace}`,
      'data:',
      '  mock-api.js: |',
      indentLines(getMockApiScript(), 4),
    ].join('\n')
  );

  const nginxConfigs = generateNginxConfigs(input);
  if (Object.keys(nginxConfigs).length > 0) {
    const dataLines = Object.entries(nginxConfigs).flatMap(([filename, content]) => [
      `  ${filename}: |`,
      indentLines(content, 4),
    ]);
    docs.push(
      [
        'apiVersion: v1',
        'kind: ConfigMap',
        'metadata:',
        '  name: sim-nginx-config',
        `  namespace: ${namespace}`,
        'data:',
        ...dataLines,
      ].join('\n')
    );
  }

  for (const node of input.nodes) {
    const type = node.data?.type ?? 'api';
    if (type === 'client') continue;

    const svcName = nameMap.get(node.id) ?? 'svc';
    const size = getInstanceSize(node);
    const res = RESOURCE_BY_SIZE[size];
    const replicas = Math.max(1, input.nodeReplicas[node.id] ?? 1);
    const port = defaultPortForType(type);
    const delayMs = getProcessingTimeMs(node) + extraDelay;

    // Service
    docs.push(
      [
        'apiVersion: v1',
        'kind: Service',
        'metadata:',
        `  name: ${svcName}`,
        `  namespace: ${namespace}`,
        '  labels:',
        `    app: ${svcName}`,
        `    component-type: ${type}`,
        'spec:',
        '  selector:',
        `    app: ${svcName}`,
        '  ports:',
        '    - name: main',
        `      port: ${port}`,
        `      targetPort: ${port}`,
      ].join('\n')
    );

    if (type === 'database') {
      docs.push(
        [
          'apiVersion: apps/v1',
          'kind: StatefulSet',
          'metadata:',
          `  name: ${svcName}`,
          `  namespace: ${namespace}`,
          'spec:',
          `  serviceName: ${svcName}`,
          `  replicas: ${replicas}`,
          '  selector:',
          '    matchLabels:',
          `      app: ${svcName}`,
          '  template:',
          '    metadata:',
          '      labels:',
          `        app: ${svcName}`,
          '    spec:',
          '      containers:',
          `        - name: ${svcName}`,
          `          image: ${PINNED_IMAGES.postgres}`,
          '          ports:',
          `            - containerPort: ${port}`,
          '          envFrom:',
          '            - secretRef:',
          '                name: sim-secrets',
          '          resources:',
          '            requests:',
          `              cpu: "${res.k8sCpuRequest}"`,
          `              memory: "${res.k8sMemRequest}"`,
          '            limits:',
          `              cpu: "${res.k8sCpuLimit}"`,
          `              memory: "${res.k8sMemLimit}"`,
          '          volumeMounts:',
          '            - name: pgdata',
          '              mountPath: /var/lib/postgresql/data',
          '  volumeClaimTemplates:',
          '    - metadata:',
          '        name: pgdata',
          '      spec:',
          '        accessModes: ["ReadWriteOnce"]',
          '        resources:',
          '          requests:',
          '            storage: 5Gi',
        ].join('\n')
      );
      continue;
    }

    if (type === 'redis') {
      const memLimit = Math.max(64, Math.floor(res.memoryMb * 0.75));
      docs.push(
        [
          'apiVersion: apps/v1',
          'kind: Deployment',
          'metadata:',
          `  name: ${svcName}`,
          `  namespace: ${namespace}`,
          'spec:',
          `  replicas: ${replicas}`,
          '  selector:',
          '    matchLabels:',
          `      app: ${svcName}`,
          '  template:',
          '    metadata:',
          '      labels:',
          `        app: ${svcName}`,
          '    spec:',
          '      containers:',
          `        - name: ${svcName}`,
          `          image: ${PINNED_IMAGES.redis}`,
          `          args: ["--maxmemory", "${memLimit}mb", "--maxmemory-policy", "allkeys-lru"]`,
          '          ports:',
          `            - containerPort: ${port}`,
          '          resources:',
          '            requests:',
          `              cpu: "${res.k8sCpuRequest}"`,
          `              memory: "${res.k8sMemRequest}"`,
          '            limits:',
          `              cpu: "${res.k8sCpuLimit}"`,
          `              memory: "${res.k8sMemLimit}"`,
        ].join('\n')
      );
    } else if (type === 'queue') {
      docs.push(
        [
          'apiVersion: apps/v1',
          'kind: Deployment',
          'metadata:',
          `  name: ${svcName}`,
          `  namespace: ${namespace}`,
          'spec:',
          `  replicas: ${replicas}`,
          '  selector:',
          '    matchLabels:',
          `      app: ${svcName}`,
          '  template:',
          '    metadata:',
          '      labels:',
          `        app: ${svcName}`,
          '    spec:',
          '      containers:',
          `        - name: ${svcName}`,
          `          image: ${PINNED_IMAGES.rabbitmq}`,
          '          ports:',
          `            - containerPort: ${port}`,
          '          env:',
          '            - name: RABBITMQ_DEFAULT_USER',
          '              valueFrom:',
          '                secretKeyRef:',
          '                  name: sim-secrets',
          '                  key: RABBITMQ_DEFAULT_USER',
          '            - name: RABBITMQ_DEFAULT_PASS',
          '              valueFrom:',
          '                secretKeyRef:',
          '                  name: sim-secrets',
          '                  key: RABBITMQ_DEFAULT_PASS',
          '          resources:',
          '            requests:',
          `              cpu: "${res.k8sCpuRequest}"`,
          `              memory: "${res.k8sMemRequest}"`,
          '            limits:',
          `              cpu: "${res.k8sCpuLimit}"`,
          `              memory: "${res.k8sMemLimit}"`,
        ].join('\n')
      );
    } else if (type === 'kafka') {
      docs.push(
        [
          'apiVersion: apps/v1',
          'kind: StatefulSet',
          'metadata:',
          `  name: ${svcName}`,
          `  namespace: ${namespace}`,
          'spec:',
          `  serviceName: ${svcName}`,
          '  replicas: 1',
          '  selector:',
          '    matchLabels:',
          `      app: ${svcName}`,
          '  template:',
          '    metadata:',
          '      labels:',
          `        app: ${svcName}`,
          '    spec:',
          '      containers:',
          `        - name: ${svcName}`,
          `          image: ${PINNED_IMAGES.kafka}`,
          '          ports:',
          `            - containerPort: ${port}`,
          '          env:',
          '            - name: KAFKA_NODE_ID',
          '              value: "1"',
          '            - name: KAFKA_PROCESS_ROLES',
          '              value: "broker,controller"',
          '            - name: KAFKA_LISTENERS',
          '              value: "PLAINTEXT://:9092,CONTROLLER://:9093"',
          '            - name: KAFKA_ADVERTISED_LISTENERS',
          `              value: "PLAINTEXT://${svcName}:9092"`,
          '            - name: KAFKA_CONTROLLER_LISTENER_NAMES',
          '              value: "CONTROLLER"',
          '            - name: KAFKA_LISTENER_SECURITY_PROTOCOL_MAP',
          '              value: "CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT"',
          '            - name: KAFKA_CONTROLLER_QUORUM_VOTERS',
          `              value: "1@${svcName}:9093"`,
          '            - name: KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR',
          '              value: "1"',
        ].join('\n')
      );
    } else if (type === 'loadBalancer' || type === 'cdn') {
      docs.push(
        [
          'apiVersion: apps/v1',
          'kind: Deployment',
          'metadata:',
          `  name: ${svcName}`,
          `  namespace: ${namespace}`,
          'spec:',
          `  replicas: ${replicas}`,
          '  selector:',
          '    matchLabels:',
          `      app: ${svcName}`,
          '  template:',
          '    metadata:',
          '      labels:',
          `        app: ${svcName}`,
          '    spec:',
          '      containers:',
          `        - name: ${svcName}`,
          `          image: ${PINNED_IMAGES.nginx}`,
          '          ports:',
          `            - containerPort: ${port}`,
          '          readinessProbe:',
          '            httpGet:',
          '              path: /health',
          `              port: ${port}`,
          '            initialDelaySeconds: 3',
          '            periodSeconds: 5',
          '          volumeMounts:',
          '            - name: nginx-conf',
          '              mountPath: /etc/nginx/nginx.conf',
          `              subPath: nginx-${svcName}.conf`,
          '          resources:',
          '            requests:',
          `              cpu: "${res.k8sCpuRequest}"`,
          `              memory: "${res.k8sMemRequest}"`,
          '            limits:',
          `              cpu: "${res.k8sCpuLimit}"`,
          `              memory: "${res.k8sMemLimit}"`,
          '      volumes:',
          '        - name: nginx-conf',
          '          configMap:',
          '            name: sim-nginx-config',
        ].join('\n')
      );
    } else {
      const downstream = buildDownstreamList(node, input, nameMap);
      docs.push(
        [
          'apiVersion: apps/v1',
          'kind: Deployment',
          'metadata:',
          `  name: ${svcName}`,
          `  namespace: ${namespace}`,
          'spec:',
          `  replicas: ${replicas}`,
          '  selector:',
          '    matchLabels:',
          `      app: ${svcName}`,
          '  template:',
          '    metadata:',
          '      labels:',
          `        app: ${svcName}`,
          '    spec:',
          '      securityContext:',
          '        runAsNonRoot: true',
          '        runAsUser: 1000',
          '      containers:',
          `        - name: ${svcName}`,
          `          image: ${PINNED_IMAGES.node}`,
          '          command: ["node", "/app/mock-api.js"]',
          '          securityContext:',
          '            allowPrivilegeEscalation: false',
          '          ports:',
          `            - containerPort: ${port}`,
          '          env:',
          '            - name: SERVICE_NAME',
          `              value: "${svcName}"`,
          '            - name: PROCESSING_TIME_MS',
          `              value: "${delayMs}"`,
          '            - name: ERROR_RATE',
          `              value: "${errorRate.toFixed(2)}"`,
          '            - name: DOWNSTREAM_URLS',
          `              value: "${downstream}"`,
          '          readinessProbe:',
          '            httpGet:',
          '              path: /health',
          `              port: ${port}`,
          '            initialDelaySeconds: 2',
          '            periodSeconds: 5',
          '          volumeMounts:',
          '            - name: api-script',
          '              mountPath: /app/mock-api.js',
          '              subPath: mock-api.js',
          '          resources:',
          '            requests:',
          `              cpu: "${res.k8sCpuRequest}"`,
          `              memory: "${res.k8sMemRequest}"`,
          '            limits:',
          `              cpu: "${res.k8sCpuLimit}"`,
          `              memory: "${res.k8sMemLimit}"`,
          '      volumes:',
          '        - name: api-script',
          '          configMap:',
          '            name: sim-api-script',
        ].join('\n')
      );
    }

    // HorizontalPodAutoscaler for nodes with scaling policies enabled, or default HPA on API deployments
    const policy = input.scalingPolicies[node.id];
    if ((policy?.enabled && type !== 'kafka') || type === 'api') {
      const minReplicas = Math.max(1, policy?.minReplicas ?? replicas);
      const maxReplicas = Math.max(minReplicas + 1, policy?.maxReplicas ?? 5);
      const targetCpu = Math.max(20, Math.min(95, policy?.threshold ?? 70));
      docs.push(
        [
          'apiVersion: autoscaling/v2',
          'kind: HorizontalPodAutoscaler',
          'metadata:',
          `  name: ${svcName}-hpa`,
          `  namespace: ${namespace}`,
          'spec:',
          '  scaleTargetRef:',
          '    apiVersion: apps/v1',
          '    kind: Deployment',
          `    name: ${svcName}`,
          `  minReplicas: ${minReplicas}`,
          `  maxReplicas: ${maxReplicas}`,
          '  metrics:',
          '    - type: Resource',
          '      resource:',
          '        name: cpu',
          '        target:',
          '          type: Utilization',
          `          averageUtilization: ${targetCpu}`,
        ].join('\n')
      );
    }
  }

  // Ingress routing to the entry node
  if (entry) {
    const entrySvc = nameMap.get(entry.id) ?? 'api';
    const entryPort = defaultPortForType(entry.data?.type ?? 'api');
    docs.push(
      [
        'apiVersion: networking.k8s.io/v1',
        'kind: Ingress',
        'metadata:',
        '  name: sim-ingress',
        `  namespace: ${namespace}`,
        'spec:',
        '  rules:',
        '    - http:',
        '        paths:',
        '          - path: /',
        '            pathType: Prefix',
        '            backend:',
        '              service:',
        `                name: ${entrySvc}`,
        '                port:',
        `                  number: ${entryPort}`,
      ].join('\n')
    );
  }

  return docs.join('\n---\n');
}

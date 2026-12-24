import { ExportArtifact, ExportInput } from './types';
import {
  generateDockerCompose,
  generateEnvExample,
  generateNginxConfigs,
  getMockApiScript,
} from './dockerCompose';
import {
  generateKindClusterConfig,
  generateKubernetesManifests,
} from './kubernetes';
import { generateK6Script } from './k6Script';

export type { ExportArtifact, ExportInput } from './types';
export { getMockApiScript };

export function generateInfraBundle(input: ExportInput): ExportArtifact[] {
  const nginxArtifacts: ExportArtifact[] = Object.entries(generateNginxConfigs(input)).map(
    ([filename, content], idx) => ({
      id: idx === 0 ? 'nginx' : `nginx-${idx}`,
      label: filename,
      filename,
      language: 'nginx',
      content,
    })
  );

  return [
    {
      id: 'k8s',
      label: 'Kubernetes',
      filename: 'k8s-manifests.yaml',
      language: 'yaml',
      content: generateKubernetesManifests(input),
    },
    {
      id: 'kind',
      label: 'Kind Cluster',
      filename: 'kind-cluster.yaml',
      language: 'yaml',
      content: generateKindClusterConfig(input),
    },
    {
      id: 'compose',
      label: 'Docker Compose',
      filename: 'docker-compose.yml',
      language: 'yaml',
      content: generateDockerCompose(input),
    },
    ...nginxArtifacts,
    {
      id: 'mockApi',
      label: 'mock-api.js',
      filename: 'mock-api.js',
      language: 'javascript',
      content: getMockApiScript(),
    },
    {
      id: 'k6',
      label: 'k6 Load Test',
      filename: 'k6-loadtest.js',
      language: 'javascript',
      content: generateK6Script(input),
    },
    {
      id: 'env',
      label: '.env.example',
      filename: '.env.example',
      language: 'bash',
      content: generateEnvExample(),
    },
  ];
}

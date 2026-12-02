import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

const otlpEndpoint = `${process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318'}/v1/traces`;

const sdk = new NodeSDK({
  resource: resourceFromAttributes({
    [ATTR_SERVICE_NAME]: 'qa-security-poc',
  }),
  traceExporter: new OTLPTraceExporter({
    url: otlpEndpoint,
  }),
  instrumentations: [getNodeAutoInstrumentations()],
});

try {
  sdk.start();
  console.log(`[tracing] OpenTelemetry started, exporting to ${otlpEndpoint}`);
} catch (error) {
  console.error('[tracing] Failed to start OpenTelemetry SDK:', error);
}

process.on('SIGTERM', () => {
  sdk
    .shutdown()
    .then(() => console.log('[tracing] OpenTelemetry SDK shut down'))
    .catch((error) => console.error('[tracing] Error shutting down OpenTelemetry SDK', error))
    .finally(() => process.exit(0));
});

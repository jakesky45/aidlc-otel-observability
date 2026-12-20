package fixture.sampler;

import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.context.Context;
import io.opentelemetry.sdk.autoconfigure.spi.AutoConfigurationCustomizer;
import io.opentelemetry.sdk.autoconfigure.spi.AutoConfigurationCustomizerProvider;
import io.opentelemetry.sdk.trace.ReadWriteSpan;
import io.opentelemetry.sdk.trace.ReadableSpan;
import io.opentelemetry.sdk.trace.SpanProcessor;
import java.util.Map;

/**
 * Wraps the configured sampler in {@link HealthProbeSampler}, so OTEL_TRACES_SAMPLER
 * still works. A bean with the Spring Boot starter; with the Java agent, an
 * extension found through META-INF/services.
 *
 * The fixture's traced-health fault (FIXTURE_FAULT=traced-health) leaves the
 * configured sampler as it is.
 *
 * With FIXTURE_REDACT=query, it also does what Code Generation's rule asks
 * for a value that must not leave the service: it redacts url.query on the
 * span and turns exemplars off as the service's default.
 */
public final class HealthProbeCustomizer implements AutoConfigurationCustomizerProvider {

    static final AttributeKey<String> URL_QUERY = AttributeKey.stringKey("url.query");

    @Override
    public void customize(AutoConfigurationCustomizer customizer) {
        if ("query".equals(System.getenv("FIXTURE_REDACT"))) {
            customizer.addPropertiesSupplier(() -> Map.of("otel.metrics.exemplar.filter", "always_off"));
            customizer.addTracerProviderCustomizer((builder, config) -> builder.addSpanProcessor(new SpanProcessor() {
                @Override
                public void onStart(Context parent, ReadWriteSpan span) {
                    if (span.getAttribute(URL_QUERY) != null) span.setAttribute(URL_QUERY, "REDACTED");
                }

                @Override
                public boolean isStartRequired() {
                    return true;
                }

                @Override
                public void onEnd(ReadableSpan span) {}

                @Override
                public boolean isEndRequired() {
                    return false;
                }
            }));
        }
        if ("traced-health".equals(System.getenv("FIXTURE_FAULT"))) {
            return;
        }
        customizer.addSamplerCustomizer((configured, config) -> new HealthProbeSampler(configured));
    }
}

package fixture.sampler;

import io.opentelemetry.sdk.autoconfigure.spi.AutoConfigurationCustomizer;
import io.opentelemetry.sdk.autoconfigure.spi.AutoConfigurationCustomizerProvider;

/**
 * Wraps the configured sampler in {@link HealthProbeSampler}, so OTEL_TRACES_SAMPLER
 * still works. A bean with the Spring Boot starter; with the Java agent, an
 * extension found through META-INF/services.
 *
 * The fixture's traced-health fault (FIXTURE_FAULT=traced-health) leaves the
 * configured sampler as it is.
 */
public final class HealthProbeCustomizer implements AutoConfigurationCustomizerProvider {

    @Override
    public void customize(AutoConfigurationCustomizer customizer) {
        if ("traced-health".equals(System.getenv("FIXTURE_FAULT"))) {
            return;
        }
        customizer.addSamplerCustomizer((configured, config) -> new HealthProbeSampler(configured));
    }
}

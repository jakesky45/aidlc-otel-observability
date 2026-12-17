package fixture;

import fixture.sampler.HealthProbeCustomizer;
import io.opentelemetry.sdk.autoconfigure.spi.AutoConfigurationCustomizerProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** With the Spring Boot starter: the starter provides OpenTelemetry; add the health sampler. */
@Configuration(proxyBeanMethods = false)
@ConditionalOnClass(name = "io.opentelemetry.instrumentation.spring.autoconfigure.OpenTelemetryAutoConfiguration")
class StarterTelemetry {

    @Bean
    static AutoConfigurationCustomizerProvider healthProbeSampler() {
        return new HealthProbeCustomizer();
    }
}

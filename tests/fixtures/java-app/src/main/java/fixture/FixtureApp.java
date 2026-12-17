package fixture;

import io.opentelemetry.api.OpenTelemetry;
import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.common.Attributes;
import io.opentelemetry.api.metrics.LongCounter;
import io.opentelemetry.api.trace.SpanKind;
import io.opentelemetry.context.Context;
import io.opentelemetry.sdk.autoconfigure.spi.AutoConfigurationCustomizerProvider;
import io.opentelemetry.sdk.trace.data.LinkData;
import io.opentelemetry.sdk.trace.samplers.Sampler;
import io.opentelemetry.sdk.trace.samplers.SamplingResult;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Test fixture of the otel-observability plugin. It meets this contract:
 * J1 POST /items (entry span, correlated log), J2 GET /items/{id} (entry span),
 * J3 /actuator/health (no span), the alerting counter fixture.items.rejected
 * (reason=full) exported from startup at 0.
 *
 * FIXTURE_FAULT switches on one code fault:
 *   uncorrelated-logs  J1 logs on a new thread, outside the request's trace
 *   traced-health      health probes are traced
 *   no-zero-init       the alerting counter is not recorded at startup
 * The run configuration faults (wrong service name, no entry spans) are set
 * in the verify plans, not here.
 */
@SpringBootApplication
@RestController
public class FixtureApp {

    static final String FAULT = System.getenv().getOrDefault("FIXTURE_FAULT", "none");
    static final Attributes FULL = Attributes.of(AttributeKey.stringKey("reason"), "full");
    private static final Logger LOG = LoggerFactory.getLogger(FixtureApp.class);

    private final Map<String, String> items = new ConcurrentHashMap<>();
    private final LongCounter rejected;

    public FixtureApp(OpenTelemetry openTelemetry) {
        rejected = openTelemetry.getMeter("fixture").counterBuilder("fixture.items.rejected")
                .setDescription("Item creations rejected").setUnit("{item}").build();
        if (!FAULT.equals("no-zero-init")) {
            rejected.add(0, FULL); // alerting: the alarm has data before the first rejection
        }
    }

    public static void main(String[] args) {
        SpringApplication.run(FixtureApp.class, args);
    }

    record NewItem(String name) {}

    @PostMapping("/items")
    ResponseEntity<Map<String, String>> create(@RequestBody NewItem item) {
        if (item.name() == null || item.name().isBlank()) {
            rejected.add(1, FULL);
            return ResponseEntity.badRequest().build();
        }
        String id = UUID.randomUUID().toString();
        items.put(id, item.name());
        if (FAULT.equals("uncorrelated-logs")) {
            Thread t = new Thread(() -> LOG.info("item created id={}", id));
            t.start();
        } else {
            LOG.info("item created id={}", id);
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("id", id));
    }

    @GetMapping("/items/{id}")
    ResponseEntity<Map<String, String>> get(@PathVariable String id) {
        String name = items.get(id);
        return name == null ? ResponseEntity.notFound().build() : ResponseEntity.ok(Map.of("id", id, "name", name));
    }

    /** Leaves health probes out of traces, unless the traced-health fault is on. */
    @Bean
    static AutoConfigurationCustomizerProvider healthProbeSampler() {
        return customizer -> customizer.addSamplerCustomizer((configured, config) ->
                FAULT.equals("traced-health") ? configured : new Sampler() {
                    @Override
                    public SamplingResult shouldSample(Context parent, String traceId, String name,
                            SpanKind kind, Attributes attributes, List<LinkData> links) {
                        String path = attributes.get(AttributeKey.stringKey("url.path"));
                        if (kind == SpanKind.SERVER && path != null && path.startsWith("/actuator/health")) {
                            return SamplingResult.drop();
                        }
                        return configured.shouldSample(parent, traceId, name, kind, attributes, links);
                    }

                    @Override
                    public String getDescription() {
                        return "HealthProbeSampler";
                    }
                });
    }
}

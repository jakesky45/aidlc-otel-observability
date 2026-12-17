package fixture.sampler;

import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.common.Attributes;
import io.opentelemetry.api.trace.SpanKind;
import io.opentelemetry.context.Context;
import io.opentelemetry.sdk.trace.data.LinkData;
import io.opentelemetry.sdk.trace.samplers.Sampler;
import io.opentelemetry.sdk.trace.samplers.SamplingResult;
import java.util.List;

/** Drops SERVER spans under /actuator/health; every other span goes to the configured sampler. */
public final class HealthProbeSampler implements Sampler {

    static final AttributeKey<String> URL_PATH = AttributeKey.stringKey("url.path");
    static final String PREFIX = "/actuator/health";

    private final Sampler delegate;

    public HealthProbeSampler(Sampler delegate) {
        this.delegate = delegate;
    }

    @Override
    public SamplingResult shouldSample(Context parent, String traceId, String name, SpanKind kind,
            Attributes attributes, List<LinkData> links) {
        String path = attributes.get(URL_PATH);
        if (kind == SpanKind.SERVER && path != null && path.startsWith(PREFIX)) {
            return SamplingResult.drop();
        }
        return delegate.shouldSample(parent, traceId, name, kind, attributes, links);
    }

    @Override
    public String getDescription() {
        return "HealthProbeSampler{" + delegate.getDescription() + "}";
    }
}

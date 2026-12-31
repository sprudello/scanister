package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

class ClientIpResolverTest {

  private AuthProperties properties;
  private ClientIpResolver resolver;

  @BeforeEach
  void setUp() {
    properties = new AuthProperties();
    resolver = new ClientIpResolver(properties);
  }

  @Test
  void defaultUsesRemoteAddrAndIgnoresSpoofedHeaders() {
    MockHttpServletRequest request = new MockHttpServletRequest();
    request.setRemoteAddr("10.1.2.3");
    request.addHeader("X-Forwarded-For", "1.2.3.4, 5.6.7.8");
    request.addHeader("X-Real-IP", "9.9.9.9");

    assertThat(resolver.resolve(request)).isEqualTo("10.1.2.3");
  }

  @Test
  void trustedProxyUsesFirstForwardedForEntry() {
    properties.setTrustProxyHeaders(true);
    MockHttpServletRequest request = new MockHttpServletRequest();
    request.setRemoteAddr("10.1.2.3");
    request.addHeader("X-Forwarded-For", " 1.2.3.4 , 5.6.7.8");

    assertThat(resolver.resolve(request)).isEqualTo("1.2.3.4");
  }

  @Test
  void trustedProxyFallsBackToRealIp() {
    properties.setTrustProxyHeaders(true);
    MockHttpServletRequest request = new MockHttpServletRequest();
    request.setRemoteAddr("10.1.2.3");
    request.addHeader("X-Real-IP", " 9.9.9.9 ");

    assertThat(resolver.resolve(request)).isEqualTo("9.9.9.9");
  }

  @Test
  void trustedProxyPrefersForwardedForOverRealIp() {
    properties.setTrustProxyHeaders(true);
    MockHttpServletRequest request = new MockHttpServletRequest();
    request.setRemoteAddr("10.1.2.3");
    request.addHeader("X-Forwarded-For", "1.2.3.4");
    request.addHeader("X-Real-IP", "9.9.9.9");

    assertThat(resolver.resolve(request)).isEqualTo("1.2.3.4");
  }

  @Test
  void invalidHeaderValuesFallBackToRemoteAddr() {
    properties.setTrustProxyHeaders(true);

    MockHttpServletRequest spoofed = new MockHttpServletRequest();
    spoofed.setRemoteAddr("10.1.2.3");
    spoofed.addHeader("X-Forwarded-For", "evil example.com; drop");
    spoofed.addHeader("X-Real-IP", "also evil");
    assertThat(resolver.resolve(spoofed)).isEqualTo("10.1.2.3");

    MockHttpServletRequest tooLong = new MockHttpServletRequest();
    tooLong.setRemoteAddr("10.1.2.3");
    tooLong.addHeader("X-Forwarded-For", "a".repeat(65));
    assertThat(resolver.resolve(tooLong)).isEqualTo("10.1.2.3");

    MockHttpServletRequest ipv6 = new MockHttpServletRequest();
    ipv6.setRemoteAddr("10.1.2.3");
    ipv6.addHeader("X-Forwarded-For", "2001:db8::1");
    assertThat(resolver.resolve(ipv6)).isEqualTo("2001:db8::1");
  }

  @Test
  void ipv4MappedIpv6IsCanonicalised() {
    properties.setTrustProxyHeaders(true);
    MockHttpServletRequest request = new MockHttpServletRequest();
    request.setRemoteAddr("10.1.2.3");
    request.addHeader("X-Forwarded-For", "::ffff:192.0.2.1");
    String resolved = resolver.resolve(request);
    assertThat(resolved).isNotEqualTo("10.1.2.3");
    // Equivalent spellings collapse to the same canonical key.
    MockHttpServletRequest hex = new MockHttpServletRequest();
    hex.setRemoteAddr("10.1.2.3");
    hex.addHeader("X-Forwarded-For", "::ffff:c000:201");
    assertThat(resolver.resolve(hex)).isEqualTo(resolved);
  }

  @Test
  void rejectsHostnamesLeadingDotsOutOfRangeAndLeadingZeros() {
    properties.setTrustProxyHeaders(true);
    for (String bad : new String[] {".abc:def", "example.com", "999.1.1.1", "010.0.0.1", "1.2.3"}) {
      MockHttpServletRequest request = new MockHttpServletRequest();
      request.setRemoteAddr("10.1.2.3");
      request.addHeader("X-Forwarded-For", bad);
      assertThat(resolver.resolve(request)).as(bad).isEqualTo("10.1.2.3");
    }
    MockHttpServletRequest ok = new MockHttpServletRequest();
    ok.setRemoteAddr("10.1.2.3");
    ok.addHeader("X-Forwarded-For", "192.0.2.1");
    assertThat(resolver.resolve(ok)).isEqualTo("192.0.2.1");
  }

  @Test
  void mappedIpv6DottedQuadSuffixMustBeStrictIpv4() {
    properties.setTrustProxyHeaders(true);
    for (String bad : new String[] {"::ffff:010.0.0.1", "::ffff:999.0.0.1", "::ffff:192.0.2"}) {
      MockHttpServletRequest request = new MockHttpServletRequest();
      request.setRemoteAddr("10.1.2.3");
      request.addHeader("X-Forwarded-For", bad);
      assertThat(resolver.resolve(request)).as(bad).isEqualTo("10.1.2.3");
    }
    MockHttpServletRequest ok = new MockHttpServletRequest();
    ok.setRemoteAddr("10.1.2.3");
    ok.addHeader("X-Forwarded-For", "::ffff:192.0.2.1");
    // Valid mapped form collapses to the plain IPv4 canonical key.
    assertThat(resolver.resolve(ok)).isEqualTo("192.0.2.1");
  }

  @Test
  void trustedProxyWithBlankHeadersFallsBackToRemoteAddr() {
    properties.setTrustProxyHeaders(true);
    MockHttpServletRequest request = new MockHttpServletRequest();
    request.setRemoteAddr("10.1.2.3");
    request.addHeader("X-Forwarded-For", "");
    request.addHeader("X-Real-IP", "  ");

    assertThat(resolver.resolve(request)).isEqualTo("10.1.2.3");
  }
}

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
  void trustedProxyWithBlankHeadersFallsBackToRemoteAddr() {
    properties.setTrustProxyHeaders(true);
    MockHttpServletRequest request = new MockHttpServletRequest();
    request.setRemoteAddr("10.1.2.3");
    request.addHeader("X-Forwarded-For", "");
    request.addHeader("X-Real-IP", "  ");

    assertThat(resolver.resolve(request)).isEqualTo("10.1.2.3");
  }
}

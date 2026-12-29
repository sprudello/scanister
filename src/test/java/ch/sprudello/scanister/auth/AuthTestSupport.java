package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.webauthn4j.converter.util.ObjectConverter;
import com.webauthn4j.data.AuthenticatorAssertionResponse;
import com.webauthn4j.data.AuthenticatorAttestationResponse;
import com.webauthn4j.data.PublicKeyCredential;
import com.webauthn4j.data.PublicKeyCredentialCreationOptions;
import com.webauthn4j.data.PublicKeyCredentialRequestOptions;
import com.webauthn4j.data.client.Origin;
import com.webauthn4j.data.extension.client.AuthenticationExtensionClientOutput;
import com.webauthn4j.data.extension.client.RegistrationExtensionClientOutput;
import com.webauthn4j.test.authenticator.webauthn.NoneAttestationAuthenticator;
import com.webauthn4j.test.authenticator.webauthn.WebAuthnAuthenticatorAdaptor;
import com.webauthn4j.test.client.ClientPlatform;
import jakarta.servlet.http.Cookie;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/** Shared helpers for the invite/recovery/admin integration tests. */
final class AuthTestSupport {

  static final ObjectConverter CONVERTER = new ObjectConverter();
  static final Origin ORIGIN = new Origin("http://localhost:24751");

  private AuthTestSupport() {}

  /** A registered user with a live session and the authenticator used to register. */
  record TestSession(String token, String userId, NoneAttestationAuthenticator authenticator) {}

  static ClientPlatform newClient(NoneAttestationAuthenticator authenticator) {
    WebAuthnAuthenticatorAdaptor adaptor = new WebAuthnAuthenticatorAdaptor(authenticator);
    return new ClientPlatform(ORIGIN, adaptor);
  }

  static String toPublicKeyJson(String optionsJson) {
    Object publicKey = JsonPath.read(optionsJson, "$.publicKey");
    try {
      return CONVERTER.getJsonMapper().writeValueAsString(publicKey);
    } catch (RuntimeException e) {
      throw new IllegalStateException("Cannot serialize public key options", e);
    }
  }

  static Cookie sessionCookie(String token) {
    return new Cookie(SessionService.COOKIE_NAME, token);
  }

  static String sessionToken(String setCookieHeader) {
    assertThat(setCookieHeader).isNotNull();
    String prefix = SessionService.COOKIE_NAME + "=";
    int start = setCookieHeader.indexOf(prefix);
    assertThat(start).isNotNegative();
    int end = setCookieHeader.indexOf(';', start);
    return end == -1
        ? setCookieHeader.substring(start + prefix.length())
        : setCookieHeader.substring(start + prefix.length(), end);
  }

  /** Builds the registration credential JSON for a fresh authenticator and options. */
  static String registrationJson(NoneAttestationAuthenticator authenticator, String optionsJson) {
    String publicKey = toPublicKeyJson(optionsJson);
    try {
      PublicKeyCredentialCreationOptions options =
          CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialCreationOptions.class);
      ClientPlatform client = newClient(authenticator);
      PublicKeyCredential<AuthenticatorAttestationResponse, RegistrationExtensionClientOutput>
          cred = client.create(options);
      return CredentialJson.registration(cred);
    } catch (Exception e) {
      throw new IllegalStateException("Cannot create registration credential", e);
    }
  }

  /** Runs a full passkey login for the given authenticator and returns the session token. */
  static String login(MockMvc mockMvc, NoneAttestationAuthenticator authenticator)
      throws Exception {
    MvcResult optionsResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/options")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"purpose\":\"authentication\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String publicKey = toPublicKeyJson(optionsResult.getResponse().getContentAsString());
    PublicKeyCredentialRequestOptions requestOptions =
        CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialRequestOptions.class);

    ClientPlatform client = newClient(authenticator);
    PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
        assertion = client.get(requestOptions);

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + CredentialJson.assertion(assertion) + "}"))
            .andExpect(status().isOk())
            .andReturn();
    return sessionToken(completeResult.getResponse().getHeader("Set-Cookie"));
  }
}

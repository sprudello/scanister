package ch.sprudello.scanister.auth;

import com.webauthn4j.converter.util.ObjectConverter;
import com.webauthn4j.data.AuthenticatorAssertionResponse;
import com.webauthn4j.data.AuthenticatorAttestationResponse;
import com.webauthn4j.data.PublicKeyCredential;
import com.webauthn4j.data.extension.client.AuthenticationExtensionClientOutput;
import com.webauthn4j.data.extension.client.RegistrationExtensionClientOutput;
import java.util.LinkedHashMap;
import java.util.Map;

/** Builds the JSON credential payloads the backend expects from a real WebAuthn client. */
final class CredentialJson {

  private static final ObjectConverter CONVERTER = new ObjectConverter();

  private CredentialJson() {}

  static String registration(
      PublicKeyCredential<AuthenticatorAttestationResponse, RegistrationExtensionClientOutput>
          cred) {
    Map<String, Object> response = new LinkedHashMap<>();
    response.put("clientDataJSON", Crypto.base64Url(cred.getResponse().getClientDataJSON()));
    response.put("attestationObject", Crypto.base64Url(cred.getResponse().getAttestationObject()));

    Map<String, Object> credential = new LinkedHashMap<>();
    credential.put("id", cred.getId());
    credential.put("rawId", Crypto.base64Url(cred.getRawId()));
    credential.put("type", cred.getType());
    credential.put("response", response);
    credential.put("clientExtensionResults", Map.of());

    return writeJson(credential);
  }

  static String assertion(
      PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
          cred) {
    Map<String, Object> response = new LinkedHashMap<>();
    response.put("clientDataJSON", Crypto.base64Url(cred.getResponse().getClientDataJSON()));
    response.put("authenticatorData", Crypto.base64Url(cred.getResponse().getAuthenticatorData()));
    response.put("signature", Crypto.base64Url(cred.getResponse().getSignature()));
    byte[] userHandle = cred.getResponse().getUserHandle();
    if (userHandle != null) {
      response.put("userHandle", Crypto.base64Url(userHandle));
    }

    Map<String, Object> credential = new LinkedHashMap<>();
    credential.put("id", cred.getId());
    credential.put("rawId", Crypto.base64Url(cred.getRawId()));
    credential.put("type", cred.getType());
    credential.put("response", response);
    credential.put("clientExtensionResults", Map.of());

    return writeJson(credential);
  }

  private static String writeJson(Map<String, Object> value) {
    try {
      return CONVERTER.getJsonMapper().writeValueAsString(value);
    } catch (RuntimeException e) {
      throw new IllegalStateException("Cannot serialize credential JSON", e);
    }
  }
}

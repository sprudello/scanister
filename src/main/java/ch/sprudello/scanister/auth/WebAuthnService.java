package ch.sprudello.scanister.auth;

import com.webauthn4j.WebAuthnManager;
import com.webauthn4j.converter.AttestedCredentialDataConverter;
import com.webauthn4j.converter.util.ObjectConverter;
import com.webauthn4j.credential.CredentialRecordImpl;
import com.webauthn4j.data.AttestationConveyancePreference;
import com.webauthn4j.data.AuthenticationData;
import com.webauthn4j.data.AuthenticationParameters;
import com.webauthn4j.data.AuthenticatorSelectionCriteria;
import com.webauthn4j.data.PublicKeyCredentialCreationOptions;
import com.webauthn4j.data.PublicKeyCredentialDescriptor;
import com.webauthn4j.data.PublicKeyCredentialParameters;
import com.webauthn4j.data.PublicKeyCredentialRequestOptions;
import com.webauthn4j.data.PublicKeyCredentialRpEntity;
import com.webauthn4j.data.PublicKeyCredentialType;
import com.webauthn4j.data.PublicKeyCredentialUserEntity;
import com.webauthn4j.data.RegistrationData;
import com.webauthn4j.data.RegistrationParameters;
import com.webauthn4j.data.ResidentKeyRequirement;
import com.webauthn4j.data.UserVerificationRequirement;
import com.webauthn4j.data.attestation.authenticator.AttestedCredentialData;
import com.webauthn4j.data.attestation.statement.COSEAlgorithmIdentifier;
import com.webauthn4j.data.client.Origin;
import com.webauthn4j.data.client.challenge.DefaultChallenge;
import com.webauthn4j.server.ServerProperty;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@Service
public class WebAuthnService {

  private final AuthProperties props;
  private final ObjectConverter objectConverter = new ObjectConverter();
  private final WebAuthnManager manager =
      WebAuthnManager.createNonStrictWebAuthnManager(objectConverter);

  public record WebAuthnSettings(String rpId, Set<Origin> origins, String primaryOrigin) {}

  public record OptionsPayload(String challenge, String jsonBody) {}

  public record VerifiedRegistration(
      String credentialIdB64Url, String publicKeyBase64, String algorithm, long signCount) {}

  public record VerifiedAuthentication(String credentialIdB64Url, long signCount) {}

  public WebAuthnService(AuthProperties props) {
    this.props = props;
  }

  public WebAuthnSettings settings(HttpServletRequest request) {
    String publicOrigin = trimToNull(props.getPublicOrigin());
    List<String> allowedConfig = parseCommaList(props.getWebauthnAllowedOrigins());
    String rpIdConfig = trimToNull(props.getWebauthnRpId());

    List<String> allowedStrings;
    String rpId;

    if (publicOrigin != null) {
      allowedStrings = allowedConfig.isEmpty() ? List.of(publicOrigin) : allowedConfig;

      boolean publicOriginAllowed = false;
      for (String allowed : allowedStrings) {
        if (publicOrigin.equals(allowed)) {
          publicOriginAllowed = true;
          break;
        }
      }
      if (!publicOriginAllowed) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "WEBAUTHN_ORIGIN_NOT_ALLOWED", "Invalid WebAuthn origin");
      }

      validateOrigins(allowedStrings);

      rpId = rpIdConfig != null ? rpIdConfig : URI.create(publicOrigin).getHost();
      validateRpId(rpId, allowedStrings);
    } else if (!allowedConfig.isEmpty()) {
      if (rpIdConfig == null) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "WEBAUTHN_CONFIG_INVALID", "WebAuthn configuration is invalid");
      }
      allowedStrings = allowedConfig;
      validateOrigins(allowedStrings);
      rpId = rpIdConfig;
      validateRpId(rpId, allowedStrings);
    } else {
      String serverName = request.getServerName();
      if (!isLocalHost(serverName)) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "WEBAUTHN_CONFIG_INVALID", "WebAuthn is not configured");
      }

      String scheme = request.getScheme();
      int port = request.getServerPort();
      boolean defaultPort =
          ("http".equals(scheme) && port == 80) || ("https".equals(scheme) && port == 443);
      String candidateOrigin = scheme + "://" + serverName + (defaultPort ? "" : ":" + port);

      validateOrigins(List.of(candidateOrigin));

      if (rpIdConfig != null) {
        rpId = rpIdConfig;
        validateRpId(rpId, List.of(candidateOrigin));
      } else {
        rpId = serverName;
      }
      allowedStrings = List.of(candidateOrigin);
    }

    Set<Origin> origins = new HashSet<>();
    for (String origin : allowedStrings) {
      try {
        origins.add(new Origin(origin));
      } catch (Exception e) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "WEBAUTHN_CONFIG_INVALID", "WebAuthn configuration is invalid");
      }
    }

    String primaryOrigin = allowedStrings.get(0);
    return new WebAuthnSettings(rpId, origins, primaryOrigin);
  }

  private static String trimToNull(String value) {
    if (value == null) {
      return null;
    }
    String trimmed = value.trim();
    return trimmed.isEmpty() ? null : trimmed;
  }

  private static List<String> parseCommaList(String value) {
    List<String> result = new ArrayList<>();
    if (value != null && !value.isBlank()) {
      for (String part : value.split(",")) {
        String trimmed = part.trim();
        if (!trimmed.isEmpty()) {
          result.add(trimmed);
        }
      }
    }
    return result;
  }

  private static boolean isLocalHost(String host) {
    return "localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host) || "[::1]".equals(host);
  }

  private static void validateOrigins(List<String> origins) {
    for (String origin : origins) {
      URI uri;
      try {
        uri = URI.create(origin);
      } catch (Exception e) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "WEBAUTHN_CONFIG_INVALID", "WebAuthn configuration is invalid");
      }
      String scheme = uri.getScheme();
      String host = uri.getHost();
      if (!"https".equals(scheme)) {
        if (host == null || !isLocalHost(host)) {
          throw new ApiException(
              HttpStatus.BAD_REQUEST,
              "WEBAUTHN_CONFIG_INVALID",
              "WebAuthn configuration is invalid");
        }
      }
    }
  }

  private static void validateRpId(String rpId, List<String> allowedOrigins) {
    if (rpId == null || rpId.isBlank()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "WEBAUTHN_CONFIG_INVALID", "WebAuthn configuration is invalid");
    }
    for (String origin : allowedOrigins) {
      try {
        String host = URI.create(origin).getHost();
        if (host == null) {
          throw new ApiException(
              HttpStatus.BAD_REQUEST,
              "WEBAUTHN_CONFIG_INVALID",
              "WebAuthn configuration is invalid");
        }
        if (!host.equalsIgnoreCase(rpId) && !host.endsWith("." + rpId)) {
          throw new ApiException(
              HttpStatus.BAD_REQUEST,
              "WEBAUTHN_CONFIG_INVALID",
              "WebAuthn configuration is invalid");
        }
      } catch (ApiException e) {
        throw e;
      } catch (Exception e) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "WEBAUTHN_CONFIG_INVALID", "WebAuthn configuration is invalid");
      }
    }
  }

  public byte[] newUserHandle() {
    byte[] bytes = new byte[16];
    SecureRandom random = new SecureRandom();
    random.nextBytes(bytes);
    return bytes;
  }

  public byte[] userHandleFor(String userId) {
    try {
      UUID uuid = UUID.fromString(userId);
      long most = uuid.getMostSignificantBits();
      long least = uuid.getLeastSignificantBits();
      byte[] bytes = new byte[16];
      for (int i = 0; i < 8; i++) {
        bytes[i] = (byte) (most >>> (56 - i * 8));
      }
      for (int i = 0; i < 8; i++) {
        bytes[8 + i] = (byte) (least >>> (56 - i * 8));
      }
      return bytes;
    } catch (IllegalArgumentException e) {
      return userId.getBytes(StandardCharsets.UTF_8);
    }
  }

  public OptionsPayload registrationOptions(
      WebAuthnSettings settings,
      byte[] userHandle,
      String displayName,
      List<PasskeyRepository.PasskeyRecord> excludePasskeys) {
    byte[] challengeBytes = new byte[32];
    SecureRandom random = new SecureRandom();
    random.nextBytes(challengeBytes);
    String challengeB64 = Crypto.base64Url(challengeBytes);
    DefaultChallenge challenge = new DefaultChallenge(challengeB64);

    PublicKeyCredentialRpEntity rp = new PublicKeyCredentialRpEntity(settings.rpId(), "Scanister");
    PublicKeyCredentialUserEntity user =
        new PublicKeyCredentialUserEntity(userHandle, displayName, displayName);

    List<PublicKeyCredentialParameters> params = new ArrayList<>();
    params.add(
        new PublicKeyCredentialParameters(
            PublicKeyCredentialType.PUBLIC_KEY, COSEAlgorithmIdentifier.ES256));
    params.add(
        new PublicKeyCredentialParameters(
            PublicKeyCredentialType.PUBLIC_KEY, COSEAlgorithmIdentifier.RS256));

    List<PublicKeyCredentialDescriptor> excludeCredentials = new ArrayList<>();
    for (PasskeyRepository.PasskeyRecord passkey : excludePasskeys) {
      byte[] credIdBytes = Crypto.fromBase64Url(passkey.credentialId());
      excludeCredentials.add(
          new PublicKeyCredentialDescriptor(PublicKeyCredentialType.PUBLIC_KEY, credIdBytes, null));
    }

    AuthenticatorSelectionCriteria authenticatorSelection =
        new AuthenticatorSelectionCriteria(
            null, ResidentKeyRequirement.REQUIRED, UserVerificationRequirement.REQUIRED);

    AttestationConveyancePreference attestation = AttestationConveyancePreference.NONE;

    PublicKeyCredentialCreationOptions options =
        new PublicKeyCredentialCreationOptions(
            rp,
            user,
            challenge,
            params,
            300000L,
            excludeCredentials,
            authenticatorSelection,
            attestation,
            null);

    JsonNode node = objectConverter.getJsonMapper().valueToTree(options);
    ObjectNode root = objectConverter.getJsonMapper().createObjectNode();
    root.set("publicKey", node);
    String json = objectConverter.getJsonMapper().writeValueAsString(root);

    return new OptionsPayload(challengeB64, json);
  }

  public OptionsPayload authenticationOptions(WebAuthnSettings settings) {
    byte[] challengeBytes = new byte[32];
    SecureRandom random = new SecureRandom();
    random.nextBytes(challengeBytes);
    String challengeB64 = Crypto.base64Url(challengeBytes);
    DefaultChallenge challenge = new DefaultChallenge(challengeB64);

    PublicKeyCredentialRequestOptions options =
        new PublicKeyCredentialRequestOptions(
            challenge,
            300000L,
            settings.rpId(),
            List.of(),
            UserVerificationRequirement.REQUIRED,
            null);

    JsonNode node = objectConverter.getJsonMapper().valueToTree(options);
    ObjectNode root = objectConverter.getJsonMapper().createObjectNode();
    root.set("publicKey", node);
    String json = objectConverter.getJsonMapper().writeValueAsString(root);

    return new OptionsPayload(challengeB64, json);
  }

  public String extractChallenge(String credentialJson, boolean registration) {
    try {
      byte[] value;
      if (registration) {
        var parsed = manager.parseRegistrationResponseJSON(credentialJson);
        value = parsed.getCollectedClientData().getChallenge().getValue();
      } else {
        var parsed = manager.parseAuthenticationResponseJSON(credentialJson);
        value = parsed.getCollectedClientData().getChallenge().getValue();
      }
      return Crypto.base64Url(value);
    } catch (Exception e) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "INVALID_CREDENTIAL", "Invalid passkey response");
    }
  }

  public VerifiedRegistration verifyRegistration(
      WebAuthnSettings settings, String challenge, String credentialJson) {
    try {
      ServerProperty serverProperty =
          new ServerProperty(settings.origins(), settings.rpId(), new DefaultChallenge(challenge));

      List<PublicKeyCredentialParameters> params = new ArrayList<>();
      params.add(
          new PublicKeyCredentialParameters(
              PublicKeyCredentialType.PUBLIC_KEY, COSEAlgorithmIdentifier.ES256));
      params.add(
          new PublicKeyCredentialParameters(
              PublicKeyCredentialType.PUBLIC_KEY, COSEAlgorithmIdentifier.RS256));

      RegistrationParameters registrationParams =
          new RegistrationParameters(serverProperty, params, true, true);
      RegistrationData data =
          manager.verifyRegistrationResponseJSON(credentialJson, registrationParams);

      AttestedCredentialData attested =
          data.getAttestationObject().getAuthenticatorData().getAttestedCredentialData();
      if (attested == null) {
        throw new ApiException(
            HttpStatus.UNAUTHORIZED, "REGISTRATION_FAILED", "Passkey registration failed");
      }

      byte[] credId = attested.getCredentialId();
      String credentialIdB64Url = Crypto.base64Url(credId);

      AttestedCredentialDataConverter converter =
          new AttestedCredentialDataConverter(objectConverter);
      byte[] publicKeyBytes = converter.convert(attested);
      String publicKeyBase64 = Base64.getEncoder().encodeToString(publicKeyBytes);

      long algValue = attested.getCOSEKey().getAlgorithm().getValue();
      String algorithm;
      if (algValue == -7L) {
        algorithm = "ES256";
      } else if (algValue == -257L) {
        algorithm = "RS256";
      } else if (algValue == -8L) {
        algorithm = "EdDSA";
      } else {
        algorithm = String.valueOf(algValue);
      }

      long signCount = data.getAttestationObject().getAuthenticatorData().getSignCount();

      return new VerifiedRegistration(credentialIdB64Url, publicKeyBase64, algorithm, signCount);
    } catch (ApiException e) {
      throw e;
    } catch (Exception e) {
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "REGISTRATION_FAILED", "Passkey registration failed");
    }
  }

  public VerifiedAuthentication verifyAuthentication(
      WebAuthnSettings settings,
      String challenge,
      String credentialJson,
      PasskeyRepository.PasskeyRecord passkey) {
    try {
      AttestedCredentialDataConverter converter =
          new AttestedCredentialDataConverter(objectConverter);
      byte[] publicKeyBytes = Base64.getDecoder().decode(passkey.publicKey());
      AttestedCredentialData attested = converter.convert(publicKeyBytes);

      CredentialRecordImpl record =
          new CredentialRecordImpl(
              null, null, null, null, passkey.signCount(), attested, null, null, null, null);

      ServerProperty serverProperty =
          new ServerProperty(settings.origins(), settings.rpId(), new DefaultChallenge(challenge));

      AuthenticationParameters authParams =
          new AuthenticationParameters(serverProperty, record, null, true, true);
      AuthenticationData authData =
          manager.verifyAuthenticationResponseJSON(credentialJson, authParams);

      byte[] credId = authData.getCredentialId();
      if (credId == null || !Crypto.base64Url(credId).equals(passkey.credentialId())) {
        throw new ApiException(
            HttpStatus.UNAUTHORIZED, "AUTHENTICATION_FAILED", "Passkey authentication failed");
      }

      long newSignCount = authData.getAuthenticatorData().getSignCount();
      if (passkey.signCount() > 0 && newSignCount <= passkey.signCount()) {
        throw new ApiException(
            HttpStatus.UNAUTHORIZED, "AUTHENTICATION_FAILED", "Passkey authentication failed");
      }
      if (newSignCount < 0) {
        throw new ApiException(
            HttpStatus.UNAUTHORIZED, "AUTHENTICATION_FAILED", "Passkey authentication failed");
      }

      return new VerifiedAuthentication(passkey.credentialId(), newSignCount);
    } catch (ApiException e) {
      throw e;
    } catch (Exception e) {
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "AUTHENTICATION_FAILED", "Passkey authentication failed");
    }
  }
}

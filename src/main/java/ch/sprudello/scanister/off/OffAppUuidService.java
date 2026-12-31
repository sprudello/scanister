package ch.sprudello.scanister.off;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Service;

/**
 * Derives a stable per-member {@code app_uuid} as hex HMAC-SHA256 over the user id with a random
 * 32-byte install salt stored once in {@code app_metadata}. The salt and derived values are never
 * exposed or logged.
 */
@Service
public class OffAppUuidService {

  public static final String SALT_KEY = "off_app_uuid_salt";

  private final AppMetadataRepository repository;
  private final SecureRandom secureRandom = new SecureRandom();

  public OffAppUuidService(AppMetadataRepository repository) {
    this.repository = repository;
  }

  public synchronized String appUuidFor(String userId) {
    byte[] salt = saltBytes();
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(salt, "HmacSHA256"));
      byte[] digest = mac.doFinal(userId.getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(digest);
    } catch (Exception e) {
      throw new IllegalStateException("Cannot derive app_uuid", e);
    }
  }

  private byte[] saltBytes() {
    Optional<String> stored = repository.findValue(SALT_KEY);
    if (stored.isPresent()) {
      byte[] decoded = decodeSalt(stored.get());
      if (decoded == null) {
        // Fail closed: regenerating would silently change every member's
        // app_uuid. Leave the stored value untouched and surface an error.
        throw new IllegalStateException("Stored off_app_uuid_salt is corrupt");
      }
      return decoded;
    }
    byte[] salt = new byte[32];
    secureRandom.nextBytes(salt);
    repository.upsert(SALT_KEY, Base64.getUrlEncoder().withoutPadding().encodeToString(salt));
    // Re-read so a concurrent creator's salt wins deterministically.
    Optional<String> reread = repository.findValue(SALT_KEY);
    if (reread.isPresent()) {
      byte[] decoded = decodeSalt(reread.get());
      if (decoded != null) {
        return decoded;
      }
    }
    return salt;
  }

  private static byte[] decodeSalt(String value) {
    try {
      byte[] decoded = Base64.getUrlDecoder().decode(value);
      return decoded.length == 32 ? decoded : null;
    } catch (IllegalArgumentException e) {
      return null;
    }
  }
}

package ch.sprudello.scanister.account;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import com.webauthn4j.converter.util.ObjectConverter;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Member account self-deletion (E9-S1). The request body is never logged. */
@RestController
@RequestMapping("/api/account")
public class AccountController {

  private final AccountDeletionService deletionService;
  private final ObjectConverter objectConverter = new ObjectConverter();

  public AccountController(AccountDeletionService deletionService) {
    this.deletionService = deletionService;
  }

  @DeleteMapping
  public ResponseEntity<Void> deleteAccount(
      @RequestBody(required = false) String rawBody, HttpServletRequest request) {
    AuthUser caller = AuthContext.require(request);
    Map<String, Object> body = parseBody(rawBody);
    Object confirmation = body.get("confirmDisplayName");
    if (!(confirmation instanceof String confirmed) || !confirmed.equals(caller.displayName())) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "CONFIRMATION_MISMATCH",
          "Confirmation must exactly match your display name");
    }
    deletionService.deleteUser(caller.id());
    return ResponseEntity.noContent().build();
  }

  @SuppressWarnings("unchecked")
  private Map<String, Object> parseBody(String raw) {
    if (raw == null || raw.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body is required");
    }
    try {
      Object parsed = objectConverter.getJsonMapper().readValue(raw, Object.class);
      if (parsed instanceof Map<?, ?> map) {
        return (Map<String, Object>) map;
      }
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body must be a JSON object");
    } catch (ApiException e) {
      throw e;
    } catch (Exception e) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Invalid JSON body");
    }
  }
}

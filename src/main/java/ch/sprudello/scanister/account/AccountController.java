package ch.sprudello.scanister.account;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.common.JsonBody;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Member account self-deletion (E9-S1). The request body is never logged. */
@RestController
@RequestMapping("/api/account")
public class AccountController {

  private final AccountDeletionService deletionService;

  public AccountController(AccountDeletionService deletionService) {
    this.deletionService = deletionService;
  }

  @DeleteMapping
  public ResponseEntity<Void> deleteAccount(HttpServletRequest request) throws IOException {
    AuthUser caller = AuthContext.require(request);
    String rawBody = JsonBody.readBounded(request, JsonBody.MAX_BODY_BYTES);
    if (rawBody.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body is required");
    }
    Map<String, Object> body = JsonBody.parse(rawBody);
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
}

package ch.sprudello.scanister.auth;

import java.io.PrintStream;
import java.util.Optional;
import org.springframework.stereotype.Component;

@Component
public class RecoveryCli {

  private final UserRepository userRepository;
  private final RecoveryTokenService recoveryTokenService;

  public RecoveryCli(UserRepository userRepository, RecoveryTokenService recoveryTokenService) {
    this.userRepository = userRepository;
    this.recoveryTokenService = recoveryTokenService;
  }

  public int run(String displayName, PrintStream out, PrintStream err) {
    if (displayName == null || displayName.isBlank()) {
      err.println("Usage: --create-recovery-link <admin-display-name>");
      return 2;
    }
    String trimmed = displayName.trim();
    Optional<UserRepository.UserRecord> userOpt =
        userRepository.findByDisplayNameIgnoreCase(trimmed);
    if (userOpt.isEmpty()) {
      err.println("No active admin found with display name: " + trimmed);
      return 2;
    }
    UserRepository.UserRecord user = userOpt.get();
    if (!"ADMIN".equals(user.role()) || user.disabledAt() != null || user.deletedAt() != null) {
      err.println("No active admin found with display name: " + trimmed);
      return 2;
    }
    RecoveryTokenService.CreatedToken created;
    try {
      created =
          recoveryTokenService.create(user.id(), user.id(), recoveryTokenService.defaultBaseUrl());
    } catch (ApiException e) {
      err.println(e.getMessage());
      return 2;
    }
    out.println(created.url());
    out.flush();
    return 0;
  }
}

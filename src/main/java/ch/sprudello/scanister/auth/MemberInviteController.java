package ch.sprudello.scanister.auth;

import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/invites")
public class MemberInviteController {

  private final InviteService inviteService;

  public MemberInviteController(InviteService inviteService) {
    this.inviteService = inviteService;
  }

  @PostMapping
  public ResponseEntity<Map<String, Object>> createInvite(HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    InviteService.CreatedInvite created =
        inviteService.create(user.id(), inviteService.baseUrl(request));

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("id", created.id());
    body.put("token", created.token());
    body.put("url", created.url());
    body.put("expiresAt", Timestamps.format(created.expiresAt()));
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
  }
}

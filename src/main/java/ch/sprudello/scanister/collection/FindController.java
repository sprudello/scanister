package ch.sprudello.scanister.collection;

import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.common.JsonBody;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Find endpoints (E1-S7). */
@RestController
@RequestMapping("/api/finds")
public class FindController {

  private final FindService findService;

  public FindController(FindService findService) {
    this.findService = findService;
  }

  @PostMapping
  public ResponseEntity<Map<String, Object>> createFind(
      @RequestBody(required = false) String rawBody, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = JsonBody.parse(rawBody);

    String editionId = JsonBody.strictString(body, "editionId");
    String photoId = JsonBody.strictString(body, "photoId");
    String clientFoundAt = JsonBody.strictString(body, "clientFoundAt");
    String placeText = JsonBody.strictString(body, "placeText");
    String placeCountry = JsonBody.strictString(body, "placeCountry");

    Map<String, Object> find =
        findService.createFind(user, editionId, photoId, clientFoundAt, placeText, placeCountry);
    return ResponseEntity.ok(find);
  }
}

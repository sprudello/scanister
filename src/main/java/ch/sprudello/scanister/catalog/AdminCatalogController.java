package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Admin-only edition soft delete/restore endpoints and the deleted editions list (E3-S5). */
@RestController
@RequestMapping("/api/admin/editions")
public class AdminCatalogController {

  private final AdminCatalogService service;

  public AdminCatalogController(AdminCatalogService service) {
    this.service = service;
  }

  @PostMapping("/{id}/delete")
  public ResponseEntity<Map<String, Object>> delete(
      @PathVariable String id, HttpServletRequest request) {
    AuthUser admin = AuthContext.requireAdmin(request);
    return ResponseEntity.ok(service.deleteEdition(id, admin.id()));
  }

  @PostMapping("/{id}/restore")
  public ResponseEntity<Map<String, Object>> restore(
      @PathVariable String id, HttpServletRequest request) {
    AuthUser admin = AuthContext.requireAdmin(request);
    return ResponseEntity.ok(service.restoreEdition(id, admin.id()));
  }

  @GetMapping("/deleted")
  public ResponseEntity<List<Map<String, Object>>> deleted(HttpServletRequest request) {
    AuthContext.requireAdmin(request);
    return ResponseEntity.ok(service.listDeleted());
  }
}

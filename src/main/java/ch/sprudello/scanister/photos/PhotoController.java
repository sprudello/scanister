package ch.sprudello.scanister.photos;

import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.auth.Timestamps;
import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/photos")
public class PhotoController {

  private final PhotoService photoService;

  public PhotoController(PhotoService photoService) {
    this.photoService = photoService;
  }

  @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  public ResponseEntity<Map<String, Object>> upload(
      @RequestParam(value = "editionId", required = false) String editionId,
      @RequestParam(value = "file", required = false) MultipartFile file,
      @RequestParam(value = "preview", required = false) MultipartFile preview,
      HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);

    PhotoRepository.PhotoRecord record = photoService.upload(editionId, file, preview, user.id());

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("id", record.id());
    body.put("editionId", record.editionId());
    body.put("userId", record.userId());
    body.put("bytes", record.bytes());
    body.put("previewBytes", record.previewBytes());
    body.put("width", record.width());
    body.put("height", record.height());
    body.put("isTitle", record.isTitle());
    body.put("createdAt", Timestamps.format(record.createdAt()));
    return ResponseEntity.ok(body);
  }

  @GetMapping("/{id}")
  public ResponseEntity<byte[]> getFull(@PathVariable String id, HttpServletRequest request) {
    AuthContext.require(request);
    byte[] bytes = photoService.loadBytes(id, false);
    return imageResponse(bytes);
  }

  @GetMapping("/{id}/preview")
  public ResponseEntity<byte[]> getPreview(@PathVariable String id, HttpServletRequest request) {
    AuthContext.require(request);
    byte[] bytes = photoService.loadBytes(id, true);
    return imageResponse(bytes);
  }

  private ResponseEntity<byte[]> imageResponse(byte[] bytes) {
    return ResponseEntity.ok()
        .contentType(MediaType.IMAGE_JPEG)
        .header("Cache-Control", "private, max-age=300")
        .header("X-Content-Type-Options", "nosniff")
        .body(bytes);
  }
}
